#!/usr/bin/env python3
"""Deterministic fail-closed ODKN catalog build pipeline for catalogo-datamesh.

Flow:
1. Read bundles.yaml (local bundles + SHA-pinned active external repos).
2. Stage local + active external bundles (unless --local-only) into .build/staging/ with safety checks.
3. Run per-bundle `odkn validate --check-crosswalk --json` pre-flight (fail-closed on any error).
4. Run `odkn catalog export --no-default-trust-config` into .build/export/ + .build/audit-report.json.
5. Publish compiled artifacts + flattened root discovery files + portal config into web/public/.
"""

from __future__ import annotations

import argparse
import csv
import hashlib
import http.client
import io
import json
import math
import os
import re
import shutil
import subprocess
import sys
import tempfile
import urllib.error
import urllib.parse
import urllib.request
from datetime import UTC, date, datetime
from pathlib import Path
from typing import Any

import yaml

REPO_ROOT = Path(__file__).resolve().parents[1]
_DATOS_BO_SRC = REPO_ROOT / "packages" / "datos-bo" / "src"
if _DATOS_BO_SRC.is_dir() and str(_DATOS_BO_SRC) not in sys.path:
    sys.path.insert(0, str(_DATOS_BO_SRC))
_SCRIPTS_DIR = REPO_ROOT / "scripts"
if _SCRIPTS_DIR.is_dir() and str(_SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(_SCRIPTS_DIR))

from catalog_enrichment import (
    PERIODICITY_ES,
    build_doc_labels_index,
    canonical_node_route_path,
    enrich_bundles_and_docs,
    normalize_dashboard_url_https,
    scrub_layer1_text_es,
)
from datos_bo.catalog import (
    DEFAULT_CATALOG_URL,
    DatosBoCatalogClient,
    _assert_public_https_url,
    _classification_code_width,
    _decode_csv_bytes,
    _detect_csv_delimiter,
    _fold_spanish,
    _is_safe_https_url,
    _normalize_join_key,
    _read_bounded,
    _safe_alias,
    _SafePublicRedirectHandler,
    is_node_mcp_allowed,
    normalize_catalog_url,
)

SHA40_RE = re.compile(r"^[0-9a-f]{40}$")
SCHEMA_VERSION = "1.0.0"
MAX_JOIN_GRAPH_PAIRS = 1500
DEFAULT_REMOTE_MAX_BYTES = 64 * 1024 * 1024  # 64 MiB per remote tabular asset (admits cartera-creditos 46.7 MB)
DEFAULT_REMOTE_TIMEOUT = 25.0
MAX_PARQUET_SCAN_ROWS = 600_000
MAX_OWID_VIEW_ROWS = 20_000
_SQL_KEYWORDS_AFTER_FROM = frozenset(
    {"select", "lateral", "unnest", "values", "range", "generate_series", "table", "only"}
)
_LEADING_ZERO_CODE_RE = re.compile(r"^0\d+$")
_INTEGER_RE = re.compile(r"^[+-]?\d+$")
_NUMERIC_LOGICAL_TYPES = frozenset(
    {"integer", "int", "bigint", "number", "float", "double", "decimal", "numeric"}
)
_BUNDLE_SLUG_RE = re.compile(r"^[a-z0-9][a-z0-9_-]{0,62}$")
_NON_SLUG_RE = re.compile(r"[^a-z0-9_-]+")


def _parse_markdown_frontmatter(path: Path) -> dict[str, Any]:
    """Parse YAML frontmatter from a Markdown file, returning {} if absent or invalid."""
    if not path.is_file():
        return {}
    text = path.read_text(encoding="utf-8")
    if not text.startswith("---"):
        return {}
    lines = text.splitlines()
    if not lines or lines[0].strip() != "---":
        return {}
    for idx in range(1, len(lines)):
        if lines[idx].strip() == "---":
            try:
                parsed = yaml.safe_load("\n".join(lines[1:idx]))
            except yaml.YAMLError:
                return {}
            return parsed if isinstance(parsed, dict) else {}
    return {}


def _slugify_bundle_candidate(raw: str) -> str:
    cleaned = _NON_SLUG_RE.sub("-", raw.strip().lower()).strip("-_")
    if not cleaned:
        return ""
    if not cleaned[0].isalnum():
        cleaned = cleaned.lstrip("-_")
    return cleaned[:63]


def _derive_local_bundle_slug(bdir: Path) -> str:
    """Derive bundle_slug matching odkn.domain.catalog_rules.derive_bundle_slug for local bundles."""
    fm = _parse_markdown_frontmatter(bdir / "index.md")
    xodkn = fm.get("x-odkn")
    if isinstance(xodkn, dict):
        did = xodkn.get("did")
        if isinstance(did, str) and did.strip():
            cand = _slugify_bundle_candidate(did.strip().rsplit(":", 1)[-1])
            if cand and _BUNDLE_SLUG_RE.fullmatch(cand):
                return cand
        base_uri = xodkn.get("base_uri")
        if isinstance(base_uri, str) and base_uri.strip():
            parts = [p for p in base_uri.strip().rstrip("/").split("/") if p]
            if parts:
                cand = _slugify_bundle_candidate(parts[-1])
                if cand and _BUNDLE_SLUG_RE.fullmatch(cand):
                    return cand
    cand = _slugify_bundle_candidate(bdir.name)
    if cand and _BUNDLE_SLUG_RE.fullmatch(cand):
        return cand
    raise RuntimeError(f"cannot derive valid bundle_slug for local bundle {bdir}")


def resolve_odkn_cmd(python_bin: str | None) -> list[str]:
    if python_bin:
        return [python_bin, "-m", "odkn"]
    return [sys.executable, "-m", "odkn"]


def resolve_clock(explicit_now: str | None) -> str:
    if explicit_now:
        return explicit_now
    sde = os.environ.get("SOURCE_DATE_EPOCH", "").strip()
    if sde:
        dt = datetime.fromtimestamp(int(sde), tz=UTC)
        return dt.strftime("%Y-%m-%dT%H:%M:%SZ")
    return datetime.now(tz=UTC).replace(microsecond=0).strftime("%Y-%m-%dT%H:%M:%SZ")


def check_no_symlinks_and_size(root: Path, max_size_mb: float) -> int:
    total_bytes = 0
    limit = int(max_size_mb * 1024 * 1024)
    for p in root.rglob("*"):
        if p.is_symlink():
            raise RuntimeError(f"forbidden symlink in federated bundle: {p}")
        if p.is_file():
            total_bytes += p.stat().st_size
            if total_bytes > limit:
                raise RuntimeError(f"federated bundle {root.name!r} exceeds {max_size_mb} MB limit")
    return total_bytes


def fetch_external_bundle(entry: dict[str, Any], staging_root: Path) -> Path:
    bid = str(entry["id"]).strip()
    repo = str(entry["repo"]).strip()
    sha = str(entry.get("sha") or "").strip().lower()
    subpath = str(entry.get("subpath") or "").strip().strip("/")
    max_mb = float(entry.get("max_size_mb") or 50)

    if not SHA40_RE.fullmatch(sha):
        raise RuntimeError(f"external active bundle {bid!r} must pin a 40-char commit SHA, got {sha!r}")

    clone_dir = staging_root / "_clones" / bid
    if clone_dir.exists():
        shutil.rmtree(clone_dir)
    clone_dir.mkdir(parents=True, exist_ok=True)

    subprocess.run(["git", "init", "-q", str(clone_dir)], check=True)
    subprocess.run(["git", "-C", str(clone_dir), "remote", "add", "origin", repo], check=True)
    if subpath:
        if ".." in Path(subpath).parts:
            raise RuntimeError(f"invalid subpath {subpath!r} for external bundle {bid!r}")
        subprocess.run(["git", "-C", str(clone_dir), "sparse-checkout", "init", "--cone"], check=True)
        subprocess.run(["git", "-C", str(clone_dir), "sparse-checkout", "set", subpath], check=True)
        fetch_cmd = [
            "git",
            "-C",
            str(clone_dir),
            "fetch",
            "--filter=blob:none",
            "--depth=1",
            "--no-tags",
            "origin",
            sha,
        ]
    else:
        fetch_cmd = ["git", "-C", str(clone_dir), "fetch", "--depth=1", "--no-tags", "origin", sha]
    subprocess.run(fetch_cmd, check=True)
    subprocess.run(
        ["git", "-C", str(clone_dir), "checkout", "--detach", "-q", "FETCH_HEAD"],
        check=True,
    )
    resolved_sha = subprocess.check_output(
        ["git", "-C", str(clone_dir), "rev-parse", "HEAD"], text=True
    ).strip().lower()
    if resolved_sha != sha:
        raise RuntimeError(f"SHA mismatch for {bid!r}: expected {sha}, got {resolved_sha}")

    src_bundle = (clone_dir / subpath).resolve() if subpath else clone_dir.resolve()
    if clone_dir.resolve() not in (src_bundle, *src_bundle.parents):
        raise RuntimeError(f"subpath {subpath!r} escapes cloned repo for {bid!r}")
    if not (src_bundle / "index.md").is_file():
        raise RuntimeError(f"external bundle {bid!r} missing index.md at {src_bundle}")

    dst = staging_root / "bundles" / bid
    if dst.exists():
        raise RuntimeError(f"bundle ID collision between local and external bundle: {bid!r}")
    shutil.copytree(src_bundle, dst, ignore=shutil.ignore_patterns(".git"))
    check_no_symlinks_and_size(dst, max_mb)
    return dst


def preflight_validate(
    odkn_cmd: list[str],
    bundle_dirs: list[Path],
    env: dict[str, str],
    bundle_slugs: list[str] | None = None,
) -> list[dict[str, Any]]:
    results: list[dict[str, Any]] = []
    failed: list[str] = []
    for idx, bdir in enumerate(bundle_dirs):
        bundle_id = bundle_slugs[idx] if bundle_slugs and idx < len(bundle_slugs) else bdir.name
        proc = subprocess.run(
            [*odkn_cmd, "validate", str(bdir), "--check-crosswalk", "--json"],
            capture_output=True,
            text=True,
            env=env,
            check=False,
        )
        findings = json.loads(proc.stdout) if proc.stdout.strip() else []
        errs = [f for f in findings if f.get("severity") == "error"]
        warns = [f for f in findings if f.get("severity") != "error"]
        results.append(
            {
                "bundle_id": bundle_id,
                "errors": len(errs),
                "warnings": len(warns),
                "warning_codes": sorted({str(w.get("code") or "") for w in warns if w.get("code")}),
                "ok": len(errs) == 0 and proc.returncode == 0,
            }
        )
        if errs or proc.returncode != 0:
            failed.append(bundle_id)
            sys.stderr.write(f"[FAIL] {bundle_id}: {len(errs)} error(s)\n")
            for f in errs[:5]:
                sys.stderr.write(f"  - {f.get('code')} ({f.get('path', '')}): {f.get('message')}\n")
    if failed:
        raise RuntimeError(f"Pre-flight validation failed for {len(failed)} bundle(s): {', '.join(failed)}")
    return results


def _read_ndjson(path: Path) -> list[dict[str, Any]]:
    if not path.is_file():
        return []
    rows: list[dict[str, Any]] = []
    for line in path.read_text(encoding="utf-8").splitlines():
        clean = line.strip()
        if clean:
            rows.append(json.loads(clean))
    return rows


def _to_float(raw: Any) -> float | None:
    if raw is None:
        return None
    s = str(raw).strip().replace(",", "")
    if not s:
        return None
    try:
        val = float(s)
    except ValueError:
        return None
    return val if math.isfinite(val) else None


def _is_safe_http_uri(uri: str) -> bool:
    parsed = urllib.parse.urlparse(uri)
    return parsed.scheme in ("http", "https") and bool(parsed.netloc)


def _prioritize_distributions(
    dists: list[dict[str, Any]],
    preferred_table: str | None,
    access_descriptor: dict[str, Any] | None = None,
) -> list[dict[str, Any]]:
    if not preferred_table:
        return dists
    needle = re.sub(r"[^a-z0-9]+", "_", preferred_table.lower()).strip("_")
    if not needle or needle == "dataset":
        return dists

    acc_match_refs: set[str] = set()
    if isinstance(access_descriptor, dict):
        for res in access_descriptor.get("resources") or []:
            if not isinstance(res, dict):
                continue
            rid = re.sub(r"[^a-z0-9]+", "_", str(res.get("id") or "").lower()).strip("_")
            dref = str(res.get("distribution_ref") or "").strip()
            if rid and dref and (rid == needle or needle in rid or rid in needle):
                acc_match_refs.add(dref)

    needle_tokens = {tok for tok in needle.split("_") if len(tok) >= 3}

    def score(d: dict[str, Any]) -> int:
        raw_ref = str(d.get("ref") or "").strip()
        raw_path = str(d.get("path") or "").strip()
        if raw_ref in acc_match_refs or raw_path in acc_match_refs:
            return -1
        name = re.sub(r"[^a-z0-9]+", "_", str(d.get("name") or "").lower()).strip("_")
        ref = (raw_ref or raw_path).lower()
        p_path = Path(urllib.parse.urlparse(ref).path)
        stem = re.sub(r"[^a-z0-9]+", "_", p_path.stem.lower()).strip("_")
        parent_stem = re.sub(
            r"[^a-z0-9]+", "_", f"{p_path.parent.name}_{p_path.stem}".lower()
        ).strip("_")
        if needle in (name, stem, parent_stem):
            return 0
        if (name and needle in name) or (stem and needle in stem) or (parent_stem and needle in parent_stem):
            return 1
        if (name and name in needle) or (stem and stem in needle) or (parent_stem and parent_stem in needle):
            return 2
        cand_tokens = {tok for tok in f"{name}_{parent_stem}".split("_") if len(tok) >= 3}
        if needle_tokens and (needle_tokens & cand_tokens):
            return 3
        return 4

    return sorted(dists, key=score)


def _downsample(items: list[dict[str, Any]], max_points: int = 36) -> list[dict[str, Any]]:
    if len(items) <= max_points:
        return items
    step = (len(items) - 1) / (max_points - 1)
    return [items[round(i * step)] for i in range(max_points)]


def _parse_csv_bytes_to_dicts(raw: bytes) -> list[dict[str, str]]:
    """Parse raw CSV bytes with UTF-8/latin-1 decoding and automatic delimiter sniffing."""
    text = _decode_csv_bytes(raw)
    delim = _detect_csv_delimiter(text)
    reader = csv.DictReader(io.StringIO(text), delimiter=delim)
    rows: list[dict[str, str]] = []
    for row in reader:
        clean = {
            k.strip(): (v if v is not None else "")
            for k, v in row.items()
            if k is not None and k.strip()
        }
        if clean:
            rows.append(clean)
    return rows


def _parse_parquet_bytes_to_dicts(raw: bytes, *, max_rows: int = MAX_PARQUET_SCAN_ROWS) -> list[dict[str, str]]:
    """Parse Parquet bytes to string-keyed dict rows using DuckDB when available."""
    try:
        import duckdb
    except ImportError:
        return []
    con = duckdb.connect(":memory:")
    tmp_path: Path | None = None
    try:
        with tempfile.NamedTemporaryFile(suffix=".parquet", delete=False) as tmp:
            tmp.write(raw)
            tmp_path = Path(tmp.name)
        rel = con.read_parquet(str(tmp_path)).limit(max_rows)
        cols = [str(c) for c in rel.columns]
        rows: list[dict[str, str]] = []
        for rec in rel.fetchall():
            rows.append(
                {
                    cols[i]: (
                        rec[i].isoformat()
                        if isinstance(rec[i], (date, datetime))
                        else ("" if rec[i] is None else str(rec[i]))
                    )
                    for i in range(len(cols))
                }
            )
        return rows
    except Exception as exc:  # noqa: BLE001
        sys.stderr.write(f"[tabular-loader] parquet parse failed: {exc}\n")
        return []
    finally:
        con.close()
        if tmp_path is not None:
            tmp_path.unlink(missing_ok=True)


def _resolve_local_parquet_paths(
    source_node: dict[str, Any],
    source_doc: dict[str, Any],
    bundle_dirs_by_slug: dict[str, Path],
    *,
    preferred_table: str | None = None,
) -> list[Path]:
    """Return local .parquet distribution paths inside bundle_dir (supporting multi-year partitioned datasets like bo-comex)."""
    if source_node.get("access_tier_hint") in ("L2", "L3") or source_node.get("access_rights") == "NON_PUBLIC":
        return []
    slug = str(source_node.get("bundle_slug") or "")
    bdir = bundle_dirs_by_slug.get(slug)
    if bdir is None:
        return []
    raw_dists = [d for d in (source_doc.get("distributions") or []) if isinstance(d, dict)]
    dists = _prioritize_distributions(
        raw_dists,
        preferred_table,
        access_descriptor=source_doc.get("access_descriptor")
        if isinstance(source_doc.get("access_descriptor"), dict)
        else None,
    )
    concept_rel = Path(str(source_node.get("rel_path") or "dataset.md"))
    resolved_parquets: list[Path] = []
    first_parent: Path | None = None
    for d in dists:
        rel_path = str(d.get("path") or "").strip()
        if not rel_path:
            continue
        cand = (bdir / concept_rel.parent / rel_path).resolve()
        if not cand.is_file():
            cand = (bdir / rel_path.lstrip("/")).resolve()
        if bdir.resolve() in (cand, *cand.parents) and cand.is_file() and cand.suffix.lower() == ".parquet":
            if first_parent is None:
                first_parent = cand.parent
                resolved_parquets.append(cand)
            elif cand.parent == first_parent and cand not in resolved_parquets:
                resolved_parquets.append(cand)
    return resolved_parquets


def _load_source_csv_rows(
    source_node: dict[str, Any],
    source_doc: dict[str, Any],
    bundle_dirs_by_slug: dict[str, Path],
    *,
    local_only: bool,
    preferred_table: str | None = None,
    max_bytes: int = DEFAULT_REMOTE_MAX_BYTES,
    timeout: float = DEFAULT_REMOTE_TIMEOUT,
    remote_cache: dict[str, tuple[bytes | None, str]] | None = None,
) -> tuple[list[dict[str, str]], str]:
    """Load tabular rows for build-time precomputation (local disk first, optional L0 HTTPS when online)."""
    if source_node.get("access_tier_hint") in ("L2", "L3") or source_node.get("access_rights") == "NON_PUBLIC":
        return [], "restricted"

    dists = _prioritize_distributions(
        [d for d in (source_doc.get("distributions") or []) if isinstance(d, dict)],
        preferred_table,
        access_descriptor=source_doc.get("access_descriptor")
        if isinstance(source_doc.get("access_descriptor"), dict)
        else None,
    )
    slug = str(source_node.get("bundle_slug") or "")
    bdir = bundle_dirs_by_slug.get(slug)

    # 1. Local CSV / Parquet asset inside bundle directory
    for d in dists:
        rel_path = str(d.get("path") or "").strip()
        if rel_path and bdir is not None:
            concept_rel = Path(str(source_node.get("rel_path") or "dataset.md"))
            cand = (bdir / concept_rel.parent / rel_path).resolve()
            if not cand.is_file():
                cand = (bdir / rel_path.lstrip("/")).resolve()
            if bdir.resolve() in (cand, *cand.parents) and cand.is_file():
                suffix = cand.suffix.lower()
                if suffix == ".csv":
                    return _parse_csv_bytes_to_dicts(cand.read_bytes()), "local_csv"
                if suffix == ".parquet":
                    rows = _parse_parquet_bytes_to_dicts(cand.read_bytes())
                    if rows:
                        return rows, "local_parquet"

    # 2. Remote L0 HTTPS CSV / Parquet when not --local-only (SSRF-hardened public IP + redirect check)
    if not local_only:
        opener = urllib.request.build_opener(
            _SafePublicRedirectHandler(allow_http=False, allow_proxy_dns=True)
        )
        for d in dists:
            ref = str(d.get("ref") or "").strip()
            mt = str(d.get("media_type") or "").lower()
            parsed = urllib.parse.urlparse(ref)
            if not ref.startswith("https://"):
                continue
            path_l = parsed.path.lower()
            if path_l.endswith(".zip") or "zip" in mt or "kaggle.com" in parsed.netloc.lower():
                continue
            is_parquet_hint = path_l.endswith(".parquet") or "parquet" in mt
            is_csv_hint = path_l.endswith((".csv", ".tsv")) or "csv" in mt or "tab-separated" in mt
            if not (is_csv_hint or is_parquet_hint):
                continue

            raw: bytes | None = None
            ctype = ""
            if remote_cache is not None and ref in remote_cache:
                raw, ctype = remote_cache[ref]
            else:
                try:
                    _assert_public_https_url(ref, allow_proxy_dns=True)
                    req = urllib.request.Request(
                        ref,
                        headers={
                            "User-Agent": "datos-bo-catalog-builder/1.0",
                            "Accept": "text/csv, application/octet-stream, text/plain;q=0.9, */*;q=0.5",
                        },
                    )
                    with opener.open(req, timeout=timeout) as resp:
                        ctype = str(resp.headers.get("Content-Type") or "").lower()
                        raw = _read_bounded(resp, max_bytes)
                    head = raw[:512].lstrip().lower()
                    if (
                        "text/html" in ctype
                        or head.startswith((b"<!doctype", b"<html"))
                        or "zip" in ctype
                        or raw.startswith(b"PK\x03\x04")
                    ):
                        raw = None
                except (
                    OSError,
                    urllib.error.URLError,
                    http.client.HTTPException,
                    TimeoutError,
                    ValueError,
                ) as exc:
                    sys.stderr.write(f"[view-preview] skip remote {ref}: {exc}\n")
                    raw = None
                if remote_cache is not None:
                    remote_cache[ref] = (raw, ctype)

            if not raw:
                continue
            if is_parquet_hint or "parquet" in ctype or raw.startswith(b"PAR1"):
                rows = _parse_parquet_bytes_to_dicts(raw)
                if rows:
                    return rows, "remote_parquet"
                continue
            rows = _parse_csv_bytes_to_dicts(raw)
            if rows:
                return rows, "remote_csv"

    return [], "remote_deferred"


class _TabularSourceLoader:
    """Shared per-build cache for Tier-2 docs, previews, and local/remote tabular distributions."""

    def __init__(
        self,
        export_dir: Path,
        bundle_dirs: list[Path],
        *,
        local_only: bool,
        max_bytes: int = DEFAULT_REMOTE_MAX_BYTES,
        timeout: float = DEFAULT_REMOTE_TIMEOUT,
        bundle_dirs_by_slug: dict[str, Path] | None = None,
    ) -> None:
        self.export_dir = export_dir
        self.bundle_dirs_by_slug = (
            dict(bundle_dirs_by_slug)
            if bundle_dirs_by_slug is not None
            else {b.name: b for b in bundle_dirs}
        )
        self.local_only = local_only
        self.max_bytes = max_bytes
        self.timeout = timeout
        self.remote_cache: dict[str, tuple[bytes | None, str]] = {}
        self._rows_cache: dict[tuple[str, str], tuple[list[dict[str, str]], str]] = {}
        self._doc_cache: dict[str, dict[str, Any]] = {}
        self._preview_cache: dict[str, dict[str, Any]] = {}
        self._view_exec_cache: dict[str, dict[str, Any]] = {}

    def resolve_local_parquets(
        self,
        node: dict[str, Any],
        *,
        preferred_table: str | None = None,
    ) -> list[Path]:
        doc = self.get_doc(node)
        return _resolve_local_parquet_paths(
            node,
            doc,
            self.bundle_dirs_by_slug,
            preferred_table=preferred_table,
        )

    def get_doc(self, node: dict[str, Any]) -> dict[str, Any]:
        pack_path = str(node.get("doc_pack") or "")
        if not pack_path:
            return {}
        if pack_path not in self._doc_cache:
            full = self.export_dir / pack_path
            self._doc_cache[pack_path] = (
                json.loads(full.read_text(encoding="utf-8")) if full.is_file() else {}
            )
        return dict(self._doc_cache[pack_path].get("items", {}).get(str(node["node_key"]), {}))

    def get_preview(self, node: dict[str, Any]) -> dict[str, Any] | None:
        pack_path = str(node.get("preview_pack") or "")
        if not pack_path:
            return None
        if pack_path not in self._preview_cache:
            full = self.export_dir / pack_path
            self._preview_cache[pack_path] = (
                json.loads(full.read_text(encoding="utf-8")) if full.is_file() else {}
            )
        item = self._preview_cache[pack_path].get("items", {}).get(str(node["node_key"]))
        return dict(item) if isinstance(item, dict) else None

    def load_rows(
        self,
        node: dict[str, Any],
        *,
        preferred_table: str | None = None,
        allow_non_truncated_preview: bool = False,
    ) -> tuple[list[dict[str, str]], str]:
        cache_key = (str(node["node_key"]), str(preferred_table or ""))
        if cache_key in self._rows_cache:
            rows, origin = self._rows_cache[cache_key]
            if rows or not allow_non_truncated_preview:
                return rows, origin
        doc = self.get_doc(node)
        rows, origin = _load_source_csv_rows(
            node,
            doc,
            self.bundle_dirs_by_slug,
            local_only=self.local_only,
            preferred_table=preferred_table,
            max_bytes=self.max_bytes,
            timeout=self.timeout,
            remote_cache=self.remote_cache,
        )
        if not rows and allow_non_truncated_preview and origin != "restricted":
            prev = self.get_preview(node)
            if prev and prev.get("rows") and not prev.get("truncated"):
                cols = [str(c["name"]) for c in (prev.get("columns") or [])]
                prev_rows: list[dict[str, str]] = []
                for raw_r in prev.get("rows") or []:
                    prev_rows.append(
                        {
                            cols[i]: ("" if i >= len(raw_r) or raw_r[i] is None else str(raw_r[i]))
                            for i in range(len(cols))
                        }
                    )
                if prev_rows:
                    rows, origin = prev_rows, "local_preview"
        self._rows_cache[cache_key] = (rows, origin)
        return rows, origin

    def load_rows_for_field(
        self,
        node: dict[str, Any],
        field_name: str,
        *,
        preferred_table: str | None = None,
    ) -> tuple[list[dict[str, str]], str]:
        """Load rows ensuring field_name is present, checking sibling distributions if needed."""
        rows, origin = self.load_rows(
            node,
            preferred_table=preferred_table,
            allow_non_truncated_preview=True,
        )
        if rows and field_name in rows[0]:
            return rows, origin
        doc = self.get_doc(node)
        for d in doc.get("distributions") or []:
            if not isinstance(d, dict):
                continue
            ref = str(d.get("ref") or d.get("path") or "").strip()
            if not ref:
                continue
            p_path = Path(urllib.parse.urlparse(ref).path)
            cand_pref = str(d.get("name") or f"{p_path.parent.name}_{p_path.stem}").strip()
            if not cand_pref or cand_pref == (preferred_table or ""):
                continue
            cand_rows, cand_origin = self.load_rows(node, preferred_table=cand_pref)
            if cand_rows and field_name in cand_rows[0]:
                return cand_rows, cand_origin
        return rows, origin


def _parse_view_sql_metadata(sql_code: str) -> dict[str, Any]:
    """Parse ODKN SQL header directives and physical table identifiers (excluding CTEs)."""

    def _header(pattern: str) -> str:
        m = re.search(pattern, sql_code, flags=re.IGNORECASE | re.MULTILINE)
        return m.group(1).strip() if m else ""

    left_key = _header(r"^--\s*(?:source|left):\s*([^\s(]+)")
    right_key = _header(r"^--\s*right:\s*([^\s(]+)")
    classification = _header(r"^--\s*classification:\s*([^\s(]+)")
    cw_left_key = _header(r"^--\s*cw_left:\s*([^\s(]+)")
    cw_right_key = _header(r"^--\s*cw_right:\s*([^\s(]+)")
    cw_generic_key = _header(r"^--\s*crosswalk:\s*([^\s(]+)")

    # Strip line/block comments, single-quoted literals, and expression-level FROM(...) functions
    no_comments = re.sub(r"--[^\n]*", " ", sql_code)
    no_comments = re.sub(r"/\*.*?\*/", " ", no_comments, flags=re.DOTALL)
    no_strings = re.sub(r"'(?:''|[^'])*'", "''", no_comments)
    no_expr_from = re.sub(
        r"\b(?:EXTRACT|TRIM|SUBSTRING|OVERLAY|POSITION)\s*\([^()]*\)",
        " ",
        no_strings,
        flags=re.IGNORECASE,
    )

    cte_names = {
        (m.group(1) or m.group(2)).lower()
        for m in re.finditer(
            r"(?:\bWITH(?:\s+RECURSIVE)?|,)\s*(?:\"([^\"]+)\"|([a-zA-Z_][a-zA-Z0-9_]*))\s+AS\s*\(",
            no_expr_from,
            flags=re.IGNORECASE,
        )
    }

    referenced_tables: list[str] = []
    seen_tables: set[str] = set()
    for m in re.finditer(
        r"\b(?:FROM|JOIN)\s+(?:\"([^\"]+)\"|`([^`]+)`|([a-zA-Z_][a-zA-Z0-9_-]*))",
        no_expr_from,
        flags=re.IGNORECASE,
    ):
        tbl = (m.group(1) or m.group(2) or m.group(3) or "").strip()
        tbl_l = tbl.lower()
        if not tbl or tbl_l in cte_names or tbl_l in _SQL_KEYWORDS_AFTER_FROM:
            continue
        if tbl not in seen_tables:
            seen_tables.add(tbl)
            referenced_tables.append(tbl)

    source_node_keys: list[str] = []
    for k in (left_key, right_key):
        if k and k not in source_node_keys:
            source_node_keys.append(k)

    return {
        "left_key": left_key,
        "right_key": right_key,
        "source_node_keys": source_node_keys,
        "classification": classification or None,
        "cw_left_key": cw_left_key or None,
        "cw_right_key": cw_right_key or None,
        "cw_generic_key": cw_generic_key or None,
        "referenced_tables": referenced_tables,
    }


def _infer_duckdb_column_cast(
    col_name: str,
    rows: list[dict[str, str]],
    declared_type: str | None,
    *,
    all_varchar: bool,
) -> str:
    quoted = '"' + col_name.replace('"', '""') + '"'
    if all_varchar:
        return f"CAST({quoted} AS VARCHAR) AS {quoted}"

    samples = [str(r.get(col_name) or "").strip() for r in rows[:200]]
    non_empty = [s for s in samples if s != ""]
    has_leading_zero = any(_LEADING_ZERO_CODE_RE.match(s) for s in non_empty)

    if declared_type:
        dt = declared_type.lower()
        if dt in ("integer", "int", "bigint"):
            if has_leading_zero:
                return f"CAST({quoted} AS VARCHAR) AS {quoted}"
            return f"TRY_CAST({quoted} AS BIGINT) AS {quoted}"
        if dt in ("number", "float", "double", "decimal", "numeric"):
            return f"TRY_CAST(REPLACE({quoted}, ',', '') AS DOUBLE) AS {quoted}"
        if dt in ("boolean", "bool"):
            return f"TRY_CAST({quoted} AS BOOLEAN) AS {quoted}"
        return f"CAST({quoted} AS VARCHAR) AS {quoted}"

    if not non_empty or has_leading_zero:
        return f"CAST({quoted} AS VARCHAR) AS {quoted}"
    if all(_INTEGER_RE.match(s) for s in non_empty[:50]):
        return f"TRY_CAST({quoted} AS BIGINT) AS {quoted}"
    if all(_to_float(s) is not None for s in non_empty[:50]):
        return f"TRY_CAST(REPLACE({quoted}, ',', '') AS DOUBLE) AS {quoted}"
    return f"CAST({quoted} AS VARCHAR) AS {quoted}"


def _execute_view_sql_duckdb(
    sql_code: str,
    table_specs: list[tuple[Any, ...]],
) -> list[dict[str, Any]] | None:
    """Execute a View's SQL query in an isolated in-memory DuckDB instance."""
    try:
        import duckdb
    except ImportError:
        return None

    con = duckdb.connect(":memory:")
    temp_paths: list[Path] = []
    registered: set[str] = set()
    try:
        for spec_tuple in table_specs:
            aliases = spec_tuple[0]
            rows = spec_tuple[1]
            doc = spec_tuple[2]
            all_varchar = bool(spec_tuple[3])
            parquet_paths: list[Path] = list(spec_tuple[4] or []) if len(spec_tuple) >= 5 else []

            clean_aliases = [a for a in aliases if a and a not in registered]
            if not clean_aliases:
                continue
            primary = clean_aliases[0]
            q_primary = '"' + primary.replace('"', '""') + '"'
            if parquet_paths:
                pq_list_sql = ", ".join("'" + str(p).replace("'", "''") + "'" for p in parquet_paths)
                con.sql(
                    f"CREATE OR REPLACE VIEW {q_primary} AS "
                    f"SELECT * FROM read_parquet([{pq_list_sql}], union_by_name=true)"
                )
            elif not rows:
                con.sql(f"CREATE OR REPLACE TABLE {q_primary} (empty VARCHAR); DELETE FROM {q_primary};")
            else:
                fieldnames = list(rows[0].keys())
                with tempfile.NamedTemporaryFile(
                    mode="w", suffix=".csv", encoding="utf-8", newline="", delete=False
                ) as tmp:
                    writer = csv.DictWriter(tmp, fieldnames=fieldnames)
                    writer.writeheader()
                    for row in rows:
                        writer.writerow({k: ("" if row.get(k) is None else row.get(k)) for k in fieldnames})
                    tmp_path = Path(tmp.name)
                temp_paths.append(tmp_path)

                col_types = {
                    str(v["field_name"]): str(v.get("field_type") or "string")
                    for v in (doc.get("inline_variables") or [])
                    if isinstance(v, dict) and v.get("field_name")
                }
                projections = ", ".join(
                    _infer_duckdb_column_cast(
                        col, rows, col_types.get(col), all_varchar=all_varchar
                    )
                    for col in fieldnames
                )
                escaped_path = str(tmp_path).replace("'", "''")
                raw_tmp = f'"__raw_csv_{len(registered)}"'
                con.sql(
                    f"CREATE OR REPLACE TEMP TABLE {raw_tmp} AS "
                    f"SELECT * FROM read_csv('{escaped_path}', header=true, all_varchar=true, quote='\"', escape='\"')"
                )
                con.sql(
                    f"CREATE OR REPLACE TABLE {q_primary} AS "
                    f"SELECT {projections} FROM {raw_tmp}"
                )
            registered.add(primary)
            for extra in clean_aliases[1:]:
                if extra in registered:
                    continue
                q_extra = '"' + extra.replace('"', '""') + '"'
                con.sql(f"CREATE OR REPLACE VIEW {q_extra} AS SELECT * FROM {q_primary}")
                registered.add(extra)

        rel = con.sql(sql_code)
        if rel is None:
            return []
        cols = [str(c) for c in rel.columns]
        out: list[dict[str, Any]] = []
        for rec in rel.fetchall():
            row_dict: dict[str, Any] = {}
            for i, col in enumerate(cols):
                val = rec[i]
                if isinstance(val, (date, datetime)):
                    row_dict[col] = val.isoformat()
                else:
                    row_dict[col] = val
            out.append(row_dict)
        return out
    except Exception as exc:  # noqa: BLE001
        sys.stderr.write(f"[view-preview] duckdb sql fallback: {exc}\n")
        return None
    finally:
        con.close()
        for p in temp_paths:
            p.unlink(missing_ok=True)


def _extract_geo_points_from_geojson(geojson_code: str) -> list[dict[str, Any]]:
    """Fallback geo point extraction from an inline GeoJSON FeatureCollection."""
    if not geojson_code.strip():
        return []
    try:
        gj = json.loads(geojson_code)
    except ValueError:
        return []
    feats = gj.get("features") if isinstance(gj, dict) else None
    if not isinstance(feats, list):
        return []
    out: list[dict[str, Any]] = []
    for f in feats:
        if not isinstance(f, dict):
            continue
        geom = f.get("geometry")
        props = f.get("properties") if isinstance(f.get("properties"), dict) else {}
        if not isinstance(geom, dict) or geom.get("type") != "Point":
            continue
        coords = geom.get("coordinates")
        if not isinstance(coords, list) or len(coords) < 2:
            continue
        lon = _to_float(coords[0])
        lat = _to_float(coords[1])
        if lon is None or lat is None:
            continue
        label = str(
            props.get("departamento")
            or props.get("nombre")
            or props.get("label")
            or props.get("name")
            or ""
        ).strip()
        val: float | None = None
        for k, v in props.items():
            if k in ("lat", "lon", "lng", "latitude", "longitude"):
                continue
            fv = _to_float(v)
            if fv is not None:
                val = fv
                break
        if label and val is not None:
            pt: dict[str, Any] = {
                "label": label,
                "lat": round(lat, 4),
                "lon": round(lon, 4),
                "value": round(val, 2),
            }
            cap = str(props.get("capital") or "").strip()
            if cap:
                pt["capital"] = cap
            out.append(pt)
    out.sort(key=lambda p: (-float(p["value"]), str(p["label"])))
    return out


def _extract_chart_preview_from_rows(
    rows: list[dict[str, Any]],
    *,
    chart_kind: str,
    x_field: str,
    y_field: str,
    c_field: str,
    x_title: str,
    y_title: str,
    size_field: str = "",
    theta_field: str = "",
    label_field: str = "",
    theta_title: str = "",
    geojson_code: str = "",
) -> dict[str, Any]:
    """Convert executed SQL (or raw CSV) rows into compact SVG-ready payloads for all chart kinds."""
    if chart_kind == "map":
        cat_field = label_field or (y_field if y_field else x_field)
        val_field = x_field if (y_field and y_field == cat_field) else (y_field or x_field)
        unit_label = x_title if val_field == x_field else y_title
        geo_points: list[dict[str, Any]] = []
        for r in rows:
            lat = _to_float(r.get("lat") if "lat" in r else r.get("latitude"))
            lon = _to_float(r.get("lon") if "lon" in r else r.get("longitude"))
            lbl = str(r.get(cat_field) if r.get(cat_field) is not None else "").strip()
            val = _to_float(r.get(val_field))
            if lat is None or lon is None or not lbl or val is None:
                continue
            item: dict[str, Any] = {
                "label": lbl,
                "lat": round(lat, 4),
                "lon": round(lon, 4),
                "value": round(val, 2),
            }
            cap = str(r.get("capital") or "").strip()
            if cap:
                item["capital"] = cap
            sigla = str(r.get("sigla") or "").strip()
            if sigla:
                item["sigla"] = sigla
            geo_points.append(item)
        if not geo_points and geojson_code:
            geo_points = _extract_geo_points_from_geojson(geojson_code)
        geo_points.sort(key=lambda p: (-float(p["value"]), str(p["label"])))
        bars = [{"label": p["label"], "value": p["value"]} for p in geo_points[:9]]
        return {
            "bars": bars,
            "series": [],
            "geo_points": geo_points[:24],
            "unit": unit_label,
            "has_data": bool(geo_points),
        }

    if chart_kind == "donut":
        val_field = theta_field or x_field or y_field
        cat_field = c_field or label_field or (y_field if val_field != y_field else x_field)
        unit_label = theta_title or x_title or y_title
        totals: dict[str, float] = {}
        for r in rows:
            lbl = str(r.get(cat_field) if r.get(cat_field) is not None else "").strip()
            val = _to_float(r.get(val_field))
            if lbl and val is not None and val > 0:
                totals[lbl] = totals.get(lbl, 0.0) + val
        ranked = sorted(totals.items(), key=lambda kv: (-kv[1], kv[0]))
        total_val = sum(v for _, v in ranked)
        if len(ranked) > 6:
            top = ranked[:5]
            other_sum = sum(v for _, v in ranked[5:])
            if other_sum > 0:
                top.append(("Otros", other_sum))
            ranked = top
        slices = [
            {
                "label": k,
                "value": round(v, 2),
                "pct": round((v / total_val) * 100.0, 1) if total_val > 0 else 0.0,
            }
            for k, v in ranked
        ]
        bars = [{"label": s["label"], "value": s["value"]} for s in slices]
        return {
            "bars": bars,
            "series": [],
            "slices": slices,
            "total_value": round(total_val, 2),
            "unit": unit_label,
            "has_data": bool(slices),
        }

    if chart_kind == "scatter":
        points: list[dict[str, Any]] = []
        inferred_label = label_field or c_field
        if not inferred_label and rows:
            skip_cols = {x_field, y_field, size_field}
            for col in rows[0]:
                if col not in skip_cols:
                    sample_v = rows[0].get(col)
                    if sample_v is not None and _to_float(sample_v) is None and str(sample_v).strip():
                        inferred_label = col
                        break
        for idx, r in enumerate(rows):
            xv = _to_float(r.get(x_field))
            yv = _to_float(r.get(y_field))
            if xv is None or yv is None:
                continue
            lbl = (
                str(r.get(inferred_label)).strip()
                if inferred_label and r.get(inferred_label) is not None
                else f"#{idx + 1}"
            )
            pt: dict[str, Any] = {
                "label": lbl or f"#{idx + 1}",
                "x": round(xv, 2),
                "y": round(yv, 2),
            }
            if size_field:
                sv = _to_float(r.get(size_field))
                if sv is not None:
                    pt["size"] = round(sv, 2)
            if c_field and c_field != inferred_label and r.get(c_field) is not None:
                grp = str(r.get(c_field)).strip()
                if grp:
                    pt["group"] = grp
            points.append(pt)
        points.sort(
            key=lambda p: (
                -float(p.get("size", p["y"])),
                -float(p["y"]),
                str(p["label"]),
            )
        )
        points = points[:24]
        return {
            "bars": [],
            "series": [],
            "points": points,
            "unit": y_title or x_title,
            "has_data": len(points) >= 2,
        }

    if chart_kind in ("hbar", "bar"):
        cat_field = y_field if chart_kind == "hbar" else x_field
        val_field = x_field if chart_kind == "hbar" else y_field
        unit_label = x_title if chart_kind == "hbar" else y_title
        totals = {}
        for r in rows:
            lbl = str(r.get(cat_field) if r.get(cat_field) is not None else "").strip()
            val = _to_float(r.get(val_field))
            if lbl and val is not None:
                totals[lbl] = totals.get(lbl, 0.0) + val
        bars = [
            {"label": k, "value": round(v, 2)}
            for k, v in sorted(totals.items(), key=lambda kv: (-kv[1], kv[0]))[:9]
        ]
        return {
            "bars": bars,
            "series": [],
            "unit": unit_label,
            "has_data": bool(bars),
        }

    grouped: dict[str, list[dict[str, Any]]] = {}
    for r in rows:
        xv = str(r.get(x_field) if r.get(x_field) is not None else "").strip()
        yv = _to_float(r.get(y_field))
        if not xv or yv is None:
            continue
        raw_g = r.get(c_field) if c_field else None
        gname = str(raw_g).strip() if raw_g is not None and str(raw_g).strip() else (y_title or "Serie")
        grouped.setdefault(gname, []).append({"x": xv, "y": round(yv, 4)})
    series_out: list[dict[str, Any]] = []
    for sname, pts in sorted(grouped.items(), key=lambda kv: (-len(kv[1]), kv[0]))[:4]:
        pts_sorted = sorted(pts, key=lambda p: p["x"])
        series_out.append({"name": sname, "points": _downsample(pts_sorted, max_points=48)})
    return {
        "bars": [],
        "series": series_out,
        "unit": y_title,
        "has_data": bool(series_out),
    }


def _resolve_vega_preview_spec(vega: dict[str, Any], geojson_code: str) -> dict[str, str]:
    """Derive chart_kind and encoding fields/titles from a View's Vega-Lite & GeoJSON specs."""
    mark_raw = vega.get("mark")
    mark_type = (
        str(mark_raw.get("type") or "bar").strip().lower()
        if isinstance(mark_raw, dict)
        else str(mark_raw or "bar").strip().lower()
    )
    enc = vega.get("encoding") if isinstance(vega.get("encoding"), dict) else {}
    x_enc = enc.get("x") if isinstance(enc.get("x"), dict) else {}
    y_enc = enc.get("y") if isinstance(enc.get("y"), dict) else {}
    c_enc = enc.get("color") if isinstance(enc.get("color"), dict) else {}
    s_enc = enc.get("size") if isinstance(enc.get("size"), dict) else {}
    t_enc = enc.get("theta") if isinstance(enc.get("theta"), dict) else {}

    x_field = str(x_enc.get("field") or "")
    y_field = str(y_enc.get("field") or "")
    c_field = str(c_enc.get("field") or "")
    size_field = str(s_enc.get("field") or "")
    theta_field = str(t_enc.get("field") or "")

    label_field = ""
    tooltip_enc = enc.get("tooltip")
    if isinstance(tooltip_enc, list):
        for titem in tooltip_enc:
            if isinstance(titem, dict) and titem.get("field") and titem.get("type") in ("nominal", "ordinal", None):
                cand = str(titem["field"]).strip()
                if cand and cand not in (x_field, y_field, size_field, theta_field):
                    label_field = cand
                    break

    x_title = str(x_enc.get("title") or x_field)
    y_title = str(y_enc.get("title") or y_field)
    size_title = str(s_enc.get("title") or size_field)
    theta_title = str(t_enc.get("title") or theta_field)

    if geojson_code.strip() and _extract_geo_points_from_geojson(geojson_code):
        chart_kind = "map"
    elif mark_type == "area":
        chart_kind = "area"
    elif mark_type == "line":
        chart_kind = "line"
    elif mark_type in ("point", "circle", "square"):
        chart_kind = "scatter"
    elif mark_type == "arc":
        chart_kind = "donut"
    elif y_enc.get("type") in ("nominal", "ordinal"):
        chart_kind = "hbar"
    else:
        chart_kind = "bar"

    return {
        "chart_kind": chart_kind,
        "x_field": x_field,
        "y_field": y_field,
        "c_field": c_field,
        "size_field": size_field,
        "theta_field": theta_field,
        "label_field": label_field,
        "x_title": x_title,
        "y_title": y_title,
        "size_title": size_title,
        "theta_title": theta_title,
    }


def _finalize_preview_entry(
    base_entry: dict[str, Any],
    extracted: dict[str, Any],
    *,
    origin: str,
    size_title: str = "",
) -> dict[str, Any]:
    entry: dict[str, Any] = {
        **base_entry,
        "status": "ready" if extracted["has_data"] else "empty",
        "origin": origin,
        "unit": extracted["unit"],
        "bars": extracted["bars"],
        "series": extracted["series"],
    }
    if extracted.get("points"):
        entry["points"] = extracted["points"]
    if size_title:
        entry["size_title"] = size_title
    if extracted.get("slices"):
        entry["slices"] = extracted["slices"]
    if "total_value" in extracted:
        entry["total_value"] = extracted["total_value"]
    if extracted.get("geo_points"):
        entry["geo_points"] = extracted["geo_points"]
    return entry


_ISO_DEPT_TO_DPA: dict[str, str] = {
    "BO-H": "01",
    "BO-L": "02",
    "BO-C": "03",
    "BO-O": "04",
    "BO-P": "05",
    "BO-T": "06",
    "BO-S": "07",
    "BO-B": "08",
    "BO-N": "09",
}

_CODE_STRING_COLS = frozenset(
    {
        "codigo_ine",
        "codigo_ine_dep",
        "codigo_ine_departamento",
        "codigo_ine_municipio",
        "ine_dpa_codigo",
        "department_code",
        "municipio_codigo",
        "cod_mun",
        "cod_ine",
        "codigo_provincia",
        "codigo_departamento",
        "ambito_iso",
    }
)

_TEMPORAL_COL_NAMES = frozenset(
    {"fecha", "fecha_iso", "timestamp", "anio", "year", "gestion", "mes", "periodo", "date"}
)


def _build_dpa_territorial_resolvers() -> tuple[dict[str, str], set[str]]:
    """Build (dept_token_to_2digit_code, valid_6digit_muni_codes) from knowledge/bundles/ine-dpa/."""
    dpa_dir = REPO_ROOT / "knowledge" / "bundles" / "ine-dpa"
    dept_lookup: dict[str, str] = {k.lower(): v for k, v in _ISO_DEPT_TO_DPA.items()}
    for i in range(1, 10):
        code2 = f"{i:02d}"
        dept_lookup[code2] = code2
        dept_lookup[str(i)] = code2

    dep_csv = dpa_dir / "departamentos.csv"
    if dep_csv.is_file():
        for row in _parse_csv_bytes_to_dicts(dep_csv.read_bytes()):
            code = str(row.get("codigo_ine") or "").strip().zfill(2)
            if len(code) == 2 and code.isdigit():
                for fld in ("departamento", "sigla", "capital"):
                    tok = _fold_spanish(str(row.get(fld) or ""))
                    if tok:
                        dept_lookup[tok] = code

    cw_csv = dpa_dir / "crosswalks" / "nombres_a_ine.csv"
    if cw_csv.is_file():
        for row in _parse_csv_bytes_to_dicts(cw_csv.read_bytes()):
            src = _fold_spanish(str(row.get("source_code") or ""))
            tgt = str(row.get("target_code") or "").strip().zfill(2)
            if src and len(tgt) == 2 and tgt.isdigit():
                dept_lookup[src] = tgt

    muni_codes: set[str] = set()
    mun_csv = dpa_dir / "municipios.csv"
    if mun_csv.is_file():
        for row in _parse_csv_bytes_to_dicts(mun_csv.read_bytes()):
            mc = str(row.get("codigo_ine") or "").strip().zfill(6)
            if len(mc) == 6 and mc.isdigit():
                muni_codes.add(mc)
    return dept_lookup, muni_codes


def _detect_map_level_and_enrich_rows(
    raw_rows: list[dict[str, Any]],
    *,
    chart_kind: str,
    cls_key: str | None,
    dept_lookup: dict[str, str],
    muni_codes: set[str],
) -> tuple[str | None, list[dict[str, Any]]]:
    """Auto-detect map_level ('departamento' | 'municipio' | None) and enrich canonical codigo_ine on rows."""
    if not raw_rows:
        return None, []

    cols = list(raw_rows[0].keys())
    cols_lower = {c.lower(): c for c in cols}
    map_level: str | None = None

    muni_code_col = next(
        (
            cols_lower[k]
            for k in ("codigo_ine_municipio", "municipio_codigo", "cod_mun")
            if k in cols_lower
        ),
        None,
    )
    if cls_key == "ine-dpa:municipios" or muni_code_col is not None:
        map_level = "municipio"
    elif "codigo_ine" in cols_lower:
        c_col = cols_lower["codigo_ine"]
        samples = [
            str(r.get(c_col) or "").strip()
            for r in raw_rows[:50]
            if r.get(c_col) is not None and str(r.get(c_col)).strip()
        ]
        if samples and all(s.isdigit() and 5 <= len(s) <= 6 for s in samples):
            map_level = "municipio"
        elif samples and all(s.isdigit() and 1 <= len(s) <= 2 for s in samples):
            map_level = "departamento"

    if map_level is None:
        if (
            chart_kind == "map"
            or cls_key == "ine-dpa:departamentos"
            or any(
                k in cols_lower
                for k in (
                    "codigo_ine_departamento",
                    "codigo_ine_dep",
                    "ine_dpa_codigo",
                    "department_code",
                    "ambito_iso",
                )
            )
        ):
            map_level = "departamento"
        elif "departamento" in cols_lower and "municipio" not in cols_lower and "ciudad" not in cols_lower:
            dep_col = cols_lower["departamento"]
            matched_depts = {
                dept_lookup[_fold_spanish(str(r.get(dep_col) or ""))]
                for r in raw_rows[:50]
                if _fold_spanish(str(r.get(dep_col) or "")) in dept_lookup
            }
            if len(matched_depts) >= 3:
                map_level = "departamento"

    enriched: list[dict[str, Any]] = []
    for r in raw_rows[:MAX_OWID_VIEW_ROWS]:
        clean_row: dict[str, Any] = {}
        for k, v in r.items():
            kl = k.lower()
            if v is None:
                clean_row[k] = None
            elif kl in _CODE_STRING_COLS or kl in _TEMPORAL_COL_NAMES:
                s_val = str(v).strip()
                clean_row[k] = s_val if s_val != "" else None
            elif isinstance(v, bool | int):
                clean_row[k] = v
            elif isinstance(v, float):
                clean_row[k] = round(v, 4) if math.isfinite(v) else None
            else:
                s_val = str(v).strip()
                if s_val == "":
                    clean_row[k] = None
                elif _LEADING_ZERO_CODE_RE.match(s_val):
                    clean_row[k] = s_val
                elif _INTEGER_RE.match(s_val):
                    clean_row[k] = int(s_val)
                else:
                    fv = _to_float(s_val)
                    clean_row[k] = round(fv, 4) if (fv is not None and re.fullmatch(r"[+-]?\d+(?:\.\d+)?", s_val.replace(",", ""))) else s_val

        if map_level == "municipio":
            raw_mc = (
                clean_row.get("codigo_ine")
                or (clean_row.get(muni_code_col) if muni_code_col else None)
                or clean_row.get("cod_ine")
            )
            if raw_mc is not None:
                s_mc = str(raw_mc).strip()
                if s_mc.isdigit():
                    pad_mc = s_mc.zfill(6)
                    if not muni_codes or pad_mc in muni_codes or len(pad_mc) == 6:
                        clean_row["codigo_ine"] = pad_mc
        elif map_level == "departamento":
            resolved_dc: str | None = None
            for cand_col in (
                "codigo_ine",
                "codigo_ine_departamento",
                "codigo_ine_dep",
                "ine_dpa_codigo",
                "department_code",
                "ambito_iso",
                "departamento",
            ):
                actual_col = cols_lower.get(cand_col)
                if not actual_col:
                    continue
                val = clean_row.get(actual_col)
                if val is None:
                    continue
                s_v = str(val).strip()
                if not s_v:
                    continue
                if s_v.isdigit() and 1 <= int(s_v) <= 9:
                    resolved_dc = f"{int(s_v):02d}"
                    break
                low = s_v.lower()
                if low in dept_lookup:
                    resolved_dc = dept_lookup[low]
                    break
                folded = _fold_spanish(s_v)
                if folded in dept_lookup:
                    resolved_dc = dept_lookup[folded]
                    break
            if resolved_dc:
                clean_row["codigo_ine"] = resolved_dc

        enriched.append(clean_row)

    if map_level == "departamento":
        has_valid_code = any(
            isinstance(r.get("codigo_ine"), str)
            and len(r["codigo_ine"]) == 2
            and r["codigo_ine"].isdigit()
            and 1 <= int(r["codigo_ine"]) <= 9
            for r in enriched
        )
    elif map_level == "municipio":
        has_valid_code = any(
            isinstance(r.get("codigo_ine"), str)
            and len(r["codigo_ine"]) == 6
            and r["codigo_ine"].isdigit()
            and (not muni_codes or r["codigo_ine"] in muni_codes)
            for r in enriched
        )
    else:
        has_valid_code = False

    has_lat_lon = (
        chart_kind == "map"
        and any(k in cols_lower for k in ("lat", "latitude"))
        and any(k in cols_lower for k in ("lon", "lng", "longitude"))
    )
    if map_level is not None and not has_valid_code and not has_lat_lon:
        map_level = None

    return map_level, enriched


def _humanize_column_label(col_name: str, explicit_titles: dict[str, str]) -> str:
    if col_name in explicit_titles and explicit_titles[col_name].strip():
        return explicit_titles[col_name].strip()
    known = {
        "codigo_ine": "Código INE",
        "codigo_provincia": "Código provincial INE",
        "codigo_departamento": "Código departamental INE",
        "departamento": "Departamento",
        "municipio": "Municipio",
        "municipio_etiqueta": "Municipio",
        "provincia": "Provincia",
        "provincia_etiqueta": "Provincia",
        "ciudad": "Ciudad",
        "sigla": "Sigla",
        "capital": "Capital",
        "poblacion_2024": "Población Censo 2024",
        "superficie_km2": "Superficie (km²)",
        "fecha": "Fecha",
        "timestamp": "Fecha",
        "anio": "Año",
        "mes": "Mes",
    }
    if col_name.lower() in known:
        return known[col_name.lower()]
    cleaned = col_name.replace("_", " ").strip()
    return cleaned[:1].upper() + cleaned[1:] if cleaned else col_name


def _scrub_layer1_jargon_es(text: str) -> str:
    out = re.sub(r"\bCrosswalks?\b", "pasarela de armonización", text, flags=re.IGNORECASE)
    out = re.sub(r"\bskos:exactMatch\b", "correspondencia exacta", out, flags=re.IGNORECASE)
    out = re.sub(r"\bskos:closeMatch\b", "correspondencia aproximada", out, flags=re.IGNORECASE)
    out = re.sub(r"\bDuckDB(?:-WASM)?\b", "motor analítico tabular", out, flags=re.IGNORECASE)
    out = re.sub(r"\bdistribuci[oó]n\s+L[0-3]\b", "distribución pública abierta", out, flags=re.IGNORECASE)
    return scrub_layer1_text_es(out)


def precompute_view_previews(
    export_dir: Path,
    bundle_dirs: list[Path],
    *,
    local_only: bool,
    clock: str,
    loader: _TabularSourceLoader | None = None,
) -> dict[str, Any]:
    """Pre-process real chart data for published `type: View` cards on Inicio & /graficas (0 KB WASM)."""
    nodes = _read_ndjson(export_dir / "tables" / "catalog_nodes.ndjson")
    nodes_by_key = {str(n["node_key"]): n for n in nodes}
    data_loader = loader or _TabularSourceLoader(export_dir, bundle_dirs, local_only=local_only)
    dept_lookup, muni_codes = _build_dpa_territorial_resolvers()
    client: DatosBoCatalogClient | None = None

    def _get_client() -> DatosBoCatalogClient:
        nonlocal client
        if client is None:
            bundles_root = bundle_dirs[0].parent if bundle_dirs else (REPO_ROOT / "knowledge" / "bundles")
            client = DatosBoCatalogClient(
                export_dir,
                enforce_llm_context=False,
                local_bundles_root=bundles_root,
                local_bundle_dirs=data_loader.bundle_dirs_by_slug,
            )
        return client

    def _load_crosswalk_table(cw_key: str) -> tuple[list[dict[str, str]], dict[str, Any]]:
        cw_node = nodes_by_key.get(cw_key)
        if not cw_node:
            return [], {}
        rows, _ = data_loader.load_rows(cw_node, allow_non_truncated_preview=True)
        return rows, data_loader.get_doc(cw_node)

    items: dict[str, Any] = {}
    for view_node in [n for n in nodes if n.get("okf_type") == "View"]:
        vkey = str(view_node["node_key"])
        vslug = str(view_node.get("bundle_slug") or "")
        raw_rel = str(view_node.get("rel_path") or "").strip()
        view_rel_no_ext = re.sub(r"\.md$", "", raw_rel, flags=re.IGNORECASE).lstrip("/") or str(
            view_node.get("concept_id") or ""
        ).lstrip("/")
        if view_rel_no_ext and not view_rel_no_ext.startswith("views/"):
            view_rel_no_ext = f"views/{view_rel_no_ext}"

        vdoc = data_loader.get_doc(view_node)
        blocks = vdoc.get("code_blocks") or []
        sql_code = next((str(b.get("code") or "") for b in blocks if b.get("lang") == "sql"), "")
        vega_code = next((str(b.get("code") or "") for b in blocks if b.get("lang") == "vega-lite"), "")
        geojson_code = next((str(b.get("code") or "") for b in blocks if b.get("lang") == "geojson"), "")

        meta = _parse_view_sql_metadata(sql_code)
        src_key = meta["left_key"]
        right_key = meta["right_key"]
        cls_key = meta["classification"]
        src_node = nodes_by_key.get(src_key)
        right_node = nodes_by_key.get(right_key) if right_key else None

        try:
            vega = json.loads(vega_code) if vega_code.strip() else {}
        except ValueError:
            vega = {}

        spec = _resolve_vega_preview_spec(vega, geojson_code)
        chart_kind = spec["chart_kind"]
        source_bundle_slugs = sorted({k.split(":", 1)[0] for k in meta["source_node_keys"] if ":" in k})

        base_entry: dict[str, Any] = {
            "view_key": vkey,
            "bundle_slug": vslug,
            "view_path": view_rel_no_ext,
            "source_node_key": src_key,
            "source_node_keys": meta["source_node_keys"],
            "source_bundle_slugs": source_bundle_slugs,
            "chart_kind": chart_kind,
            "x_title": spec["x_title"],
            "y_title": spec["y_title"],
        }
        if cls_key:
            base_entry["classification"] = cls_key

        if not src_node or (right_key and not right_node):
            map_level, _ = _detect_map_level_and_enrich_rows(
                [], chart_kind=chart_kind, cls_key=cls_key, dept_lookup=dept_lookup, muni_codes=muni_codes
            )
            base_entry["map_level"] = map_level
            items[vkey] = {**base_entry, "status": "no_source", "series": [], "bars": []}
            data_loader._view_exec_cache[vkey] = {
                "rows": [],
                "status": "no_source",
                "origin": "no_source",
                "map_level": map_level,
                "spec": spec,
                "meta": meta,
                "vega": vega,
                "sql_code": sql_code,
            }
            continue

        ref_tables = meta["referenced_tables"]
        non_cw_tables = [t for t in ref_tables if t.lower() not in ("cw_left", "cw_right", "cw", "crosswalk")]
        cw_tables = [t for t in ref_tables if t.lower() in ("cw_left", "cw_right", "cw", "crosswalk")]

        if right_node is None:
            # Single-table view
            preferred_table = non_cw_tables[0] if non_cw_tables else None
            src_parquets = data_loader.resolve_local_parquets(src_node, preferred_table=preferred_table)
            if src_parquets:
                src_rows: list[dict[str, str]] = []
                origin = "local_parquet"
            else:
                src_rows, origin = data_loader.load_rows(src_node, preferred_table=preferred_table)
                if not src_rows:
                    map_level, _ = _detect_map_level_and_enrich_rows(
                        [], chart_kind=chart_kind, cls_key=cls_key, dept_lookup=dept_lookup, muni_codes=muni_codes
                    )
                    base_entry["map_level"] = map_level
                    items[vkey] = {**base_entry, "status": origin, "series": [], "bars": []}
                    data_loader._view_exec_cache[vkey] = {
                        "rows": [],
                        "status": origin,
                        "origin": origin,
                        "map_level": map_level,
                        "spec": spec,
                        "meta": meta,
                        "vega": vega,
                        "sql_code": sql_code,
                    }
                    continue

            src_doc = data_loader.get_doc(src_node)
            left_aliases: list[str] = []
            for a in [*non_cw_tables, "dataset", _safe_alias(str(src_node.get("bundle_slug") or ""))]:
                if a and a not in left_aliases:
                    left_aliases.append(a)

            single_specs: list[tuple[Any, ...]] = [
                (left_aliases, src_rows, src_doc, False, src_parquets)
            ]
            if cw_tables:
                cw_key = meta["cw_generic_key"] or meta["cw_left_key"] or meta["cw_right_key"]
                if not cw_key and cls_key:
                    fb_cw = _get_client()._find_eligible_crosswalk(cls_key, "string")
                    if fb_cw:
                        cw_key = str(fb_cw["crosswalk_node_key"])
                if cw_key:
                    cw_rows, cw_doc = _load_crosswalk_table(cw_key)
                    single_specs.append((cw_tables, cw_rows, cw_doc, True))

            exec_rows = _execute_view_sql_duckdb(sql_code, single_specs)
            chart_rows: list[dict[str, Any]] = exec_rows if exec_rows is not None else list(src_rows)
            map_level, enriched_rows = _detect_map_level_and_enrich_rows(
                chart_rows,
                chart_kind=chart_kind,
                cls_key=cls_key,
                dept_lookup=dept_lookup,
                muni_codes=muni_codes,
            )
            base_entry["map_level"] = map_level
            extracted = _extract_chart_preview_from_rows(
                chart_rows,
                chart_kind=chart_kind,
                x_field=spec["x_field"],
                y_field=spec["y_field"],
                c_field=spec["c_field"],
                x_title=spec["x_title"],
                y_title=spec["y_title"],
                size_field=spec["size_field"],
                theta_field=spec["theta_field"],
                label_field=spec["label_field"],
                theta_title=spec["theta_title"],
                geojson_code=geojson_code,
            )
            final_entry = _finalize_preview_entry(
                base_entry,
                extracted,
                origin=origin,
                size_title=spec["size_title"],
            )
            items[vkey] = final_entry
            data_loader._view_exec_cache[vkey] = {
                "rows": enriched_rows,
                "status": final_entry["status"],
                "origin": origin,
                "map_level": map_level,
                "spec": spec,
                "meta": meta,
                "vega": vega,
                "sql_code": sql_code,
            }
            continue

        # Multi-table cross-dataset view (left + right + optional crosswalks)
        l_slug_alias = _safe_alias(str(src_node.get("bundle_slug") or "left"))
        r_slug_alias = _safe_alias(str(right_node.get("bundle_slug") or "right"))
        if r_slug_alias == l_slug_alias:
            r_slug_alias = f"{r_slug_alias}_right"

        left_tbl_names: list[str] = []
        right_tbl_names: list[str] = []
        for t in non_cw_tables:
            tl = _safe_alias(t).lower()
            if tl == l_slug_alias.lower() or tl in str(src_node.get("concept_id") or "").lower():
                left_tbl_names.append(t)
            elif tl == r_slug_alias.lower() or tl in str(right_node.get("concept_id") or "").lower():
                right_tbl_names.append(t)
            elif not left_tbl_names:
                left_tbl_names.append(t)
            else:
                right_tbl_names.append(t)

        plan_for_view: dict[str, Any] | None = None
        if cls_key:
            try:
                plan_for_view = _get_client()._plan_join(src_key, right_key, on=cls_key, allow_close_match=True)
            except (KeyError, ValueError, PermissionError):
                plan_for_view = None

        left_pref = left_tbl_names[0] if left_tbl_names else None
        right_pref = right_tbl_names[0] if right_tbl_names else None
        if plan_for_view is not None:
            if not left_pref or _safe_alias(left_pref).lower() == l_slug_alias.lower():
                left_res = str((plan_for_view.get("left_var") or {}).get("resource_name") or "").strip()
                if left_res:
                    left_pref = left_res
            if not right_pref or _safe_alias(right_pref).lower() == r_slug_alias.lower():
                right_res = str((plan_for_view.get("right_var") or {}).get("resource_name") or "").strip()
                if right_res:
                    right_pref = right_res

        left_parquets = data_loader.resolve_local_parquets(src_node, preferred_table=left_pref)
        if left_parquets:
            left_rows: list[dict[str, str]] = []
            left_origin = "local_parquet"
        else:
            left_rows, left_origin = data_loader.load_rows(src_node, preferred_table=left_pref)

        right_parquets = data_loader.resolve_local_parquets(right_node, preferred_table=right_pref)
        if right_parquets:
            right_rows: list[dict[str, str]] = []
            right_origin = "local_parquet"
        else:
            right_rows, right_origin = data_loader.load_rows(right_node, preferred_table=right_pref)

        if (not left_parquets and not left_rows) or (not right_parquets and not right_rows):
            missing_status = (
                "restricted"
                if "restricted" in (left_origin, right_origin)
                else "remote_deferred"
            )
            map_level, _ = _detect_map_level_and_enrich_rows(
                [], chart_kind=chart_kind, cls_key=cls_key, dept_lookup=dept_lookup, muni_codes=muni_codes
            )
            base_entry["map_level"] = map_level
            items[vkey] = {**base_entry, "status": missing_status, "series": [], "bars": []}
            data_loader._view_exec_cache[vkey] = {
                "rows": [],
                "status": missing_status,
                "origin": missing_status,
                "map_level": map_level,
                "spec": spec,
                "meta": meta,
                "vega": vega,
                "sql_code": sql_code,
            }
            continue

        left_aliases = list(dict.fromkeys([*left_tbl_names, l_slug_alias]))
        right_aliases = list(dict.fromkeys([*right_tbl_names, r_slug_alias]))
        table_specs: list[tuple[Any, ...]] = [
            (left_aliases, left_rows, data_loader.get_doc(src_node), False, left_parquets),
            (right_aliases, right_rows, data_loader.get_doc(right_node), False, right_parquets),
        ]

        if cw_tables:
            cw_left_key = meta["cw_left_key"]
            cw_right_key = meta["cw_right_key"]
            cw_generic_key = meta["cw_generic_key"]
            if cls_key and (not cw_left_key or not cw_right_key):
                if plan_for_view is not None:
                    if not cw_left_key and plan_for_view.get("left_crosswalk"):
                        cw_left_key = str(plan_for_view["left_crosswalk"]["crosswalk_node_key"])
                    if not cw_right_key and plan_for_view.get("right_crosswalk"):
                        cw_right_key = str(plan_for_view["right_crosswalk"]["crosswalk_node_key"])
                if not (cw_left_key or cw_right_key or cw_generic_key):
                    fb_cw = _get_client()._find_eligible_crosswalk(cls_key, "string")
                    if fb_cw:
                        cw_generic_key = str(fb_cw["crosswalk_node_key"])

            if cw_left_key:
                cw_rows, cw_doc = _load_crosswalk_table(cw_left_key)
                aliases_l = ["cw_left"] + (["cw", "crosswalk"] if not cw_right_key and not cw_generic_key else [])
                table_specs.append((aliases_l, cw_rows, cw_doc, True))
            if cw_right_key:
                cw_rows, cw_doc = _load_crosswalk_table(cw_right_key)
                aliases_r = ["cw_right"] + (["cw", "crosswalk"] if not cw_left_key and not cw_generic_key else [])
                table_specs.append((aliases_r, cw_rows, cw_doc, True))
            if cw_generic_key:
                cw_rows, cw_doc = _load_crosswalk_table(cw_generic_key)
                gen_aliases = [
                    t
                    for t in cw_tables
                    if t not in ("cw_left" if cw_left_key else "", "cw_right" if cw_right_key else "")
                ]
                if not gen_aliases:
                    gen_aliases = ["cw", "crosswalk"]
                table_specs.append((gen_aliases, cw_rows, cw_doc, True))

        exec_rows = _execute_view_sql_duckdb(sql_code, table_specs)
        if exec_rows is None:
            map_level, _ = _detect_map_level_and_enrich_rows(
                [], chart_kind=chart_kind, cls_key=cls_key, dept_lookup=dept_lookup, muni_codes=muni_codes
            )
            base_entry["map_level"] = map_level
            items[vkey] = {**base_entry, "status": "sql_error", "series": [], "bars": []}
            data_loader._view_exec_cache[vkey] = {
                "rows": [],
                "status": "sql_error",
                "origin": "sql_error",
                "map_level": map_level,
                "spec": spec,
                "meta": meta,
                "vega": vega,
                "sql_code": sql_code,
            }
            continue

        map_level, enriched_rows = _detect_map_level_and_enrich_rows(
            exec_rows,
            chart_kind=chart_kind,
            cls_key=cls_key,
            dept_lookup=dept_lookup,
            muni_codes=muni_codes,
        )
        base_entry["map_level"] = map_level
        extracted = _extract_chart_preview_from_rows(
            exec_rows,
            chart_kind=chart_kind,
            x_field=spec["x_field"],
            y_field=spec["y_field"],
            c_field=spec["c_field"],
            x_title=spec["x_title"],
            y_title=spec["y_title"],
            size_field=spec["size_field"],
            theta_field=spec["theta_field"],
            label_field=spec["label_field"],
            theta_title=spec["theta_title"],
            geojson_code=geojson_code,
        )
        combined_origin = (
            "remote_csv"
            if any(o.startswith("remote_") for o in (left_origin, right_origin))
            else "local_csv"
        )
        final_entry = _finalize_preview_entry(
            base_entry,
            extracted,
            origin=combined_origin,
            size_title=spec["size_title"],
        )
        items[vkey] = final_entry
        data_loader._view_exec_cache[vkey] = {
            "rows": enriched_rows,
            "status": final_entry["status"],
            "origin": combined_origin,
            "map_level": map_level,
            "spec": spec,
            "meta": meta,
            "vega": vega,
            "sql_code": sql_code,
        }

    return {"schema_version": SCHEMA_VERSION, "generated_at": clock, "items": items}


def precompute_owid_view_packs(
    export_dir: Path,
    bundle_dirs: list[Path],
    *,
    local_only: bool,
    clock: str,
    loader: _TabularSourceLoader | None = None,
    attributions_index: dict[str, Any] | None = None,
) -> dict[str, dict[str, Any]]:
    """Emit full-resolution precalculated OWID view packs `packs/views-<bundle>.json` (Feature F4)."""
    nodes = _read_ndjson(export_dir / "tables" / "catalog_nodes.ndjson")
    nodes_by_key = {str(n["node_key"]): n for n in nodes}
    data_loader = loader or _TabularSourceLoader(export_dir, bundle_dirs, local_only=local_only)

    view_nodes = [n for n in nodes if n.get("okf_type") == "View"]
    if view_nodes and not data_loader._view_exec_cache:
        precompute_view_previews(
            export_dir,
            bundle_dirs,
            local_only=local_only,
            clock=clock,
            loader=data_loader,
        )

    attrs_by_node = (
        attributions_index.get("by_node")
        if isinstance(attributions_index, dict) and isinstance(attributions_index.get("by_node"), dict)
        else {}
    )
    packs_by_bundle: dict[str, dict[str, Any]] = {}

    for view_node in sorted(view_nodes, key=lambda x: str(x.get("node_key") or "")):
        vkey = str(view_node["node_key"])
        vslug = str(view_node.get("bundle_slug") or "")
        raw_rel = str(view_node.get("rel_path") or "").strip()
        view_path = re.sub(r"\.md$", "", raw_rel, flags=re.IGNORECASE).lstrip("/") or str(
            view_node.get("concept_id") or ""
        ).lstrip("/")
        if view_path and not view_path.startswith("views/"):
            view_path = f"views/{view_path}"

        vdoc = data_loader.get_doc(view_node)
        bdir = data_loader.bundle_dirs_by_slug.get(vslug)
        fm: dict[str, Any] = {}
        if bdir is not None and raw_rel:
            src_md = (bdir / raw_rel.lstrip("/")).resolve()
            if bdir.resolve() in (src_md, *src_md.parents) and src_md.is_file():
                fm = _parse_markdown_frontmatter(src_md)

        cached = data_loader._view_exec_cache.get(vkey) or {}
        rows: list[dict[str, Any]] = list(cached.get("rows") or [])
        status_str = str(cached.get("status") or "no_source")
        map_level: str | None = cached.get("map_level")
        spec: dict[str, str] = dict(cached.get("spec") or {})
        meta: dict[str, Any] = dict(cached.get("meta") or {"source_node_keys": [], "classification": None})
        vega: dict[str, Any] = dict(cached.get("vega") or {})
        sql_code = str(cached.get("sql_code") or "").strip()

        chart_kind = spec.get("chart_kind") or "bar"
        x_field = spec.get("x_field") or ""
        y_field = spec.get("y_field") or ""
        c_field = spec.get("c_field") or ""
        size_field = spec.get("size_field") or ""
        theta_field = spec.get("theta_field") or ""
        label_field = spec.get("label_field") or ""
        x_title = spec.get("x_title") or x_field
        y_title = spec.get("y_title") or y_field
        size_title = spec.get("size_title") or size_field
        theta_title = spec.get("theta_title") or theta_field

        enc = vega.get("encoding") if isinstance(vega.get("encoding"), dict) else {}
        x_enc = enc.get("x") if isinstance(enc.get("x"), dict) else {}
        c_enc = enc.get("color") if isinstance(enc.get("color"), dict) else {}

        explicit_col_titles: dict[str, str] = {}
        for fld, ttl in (
            (x_field, x_title),
            (y_field, y_title),
            (c_field, str(c_enc.get("title") or "")),
            (size_field, size_title),
            (theta_field, theta_title),
        ):
            if fld and ttl:
                explicit_col_titles[fld] = ttl
        if isinstance(enc.get("tooltip"), list):
            for t_it in enc["tooltip"]:
                if isinstance(t_it, dict) and t_it.get("field") and t_it.get("title"):
                    explicit_col_titles[str(t_it["field"])] = str(t_it["title"])

        row_cols = list(dict.fromkeys(k for r in rows for k in r)) if rows else []

        # Determine time_field, entity_field, unit, and primary value_field
        time_field: str | None = None
        if rows:
            if x_field and x_field in row_cols and (chart_kind in ("line", "area") or x_enc.get("type") == "temporal"):
                time_field = x_field
            else:
                for col in row_cols:
                    if col.lower() in _TEMPORAL_COL_NAMES:
                        time_field = col
                        break

        entity_field: str | None = None
        if rows:
            if chart_kind in ("line", "area"):
                if c_field and c_field in row_cols:
                    entity_field = c_field
            elif chart_kind == "hbar":
                cand_ef = y_field or c_field or None
                entity_field = cand_ef if (cand_ef and cand_ef in row_cols) else None
            elif chart_kind == "bar":
                cand_ef = (x_field if x_field != time_field else c_field) or None
                entity_field = cand_ef if (cand_ef and cand_ef in row_cols) else None
            elif chart_kind == "donut":
                cand_ef = c_field or label_field or (y_field if theta_field != y_field else x_field) or None
                entity_field = cand_ef if (cand_ef and cand_ef in row_cols) else None
            elif chart_kind == "scatter":
                cand_ef = label_field or c_field or None
                entity_field = cand_ef if (cand_ef and cand_ef in row_cols) else None
                if not entity_field:
                    for col in row_cols:
                        if col not in (x_field, y_field, size_field, "codigo_ine"):
                            v0 = rows[0].get(col)
                            if isinstance(v0, str) and v0.strip():
                                entity_field = col
                                break
            elif chart_kind == "map":
                cand_ef = label_field or y_field or x_field or None
                entity_field = cand_ef if (cand_ef and cand_ef in row_cols) else None

            if not entity_field and map_level in ("departamento", "municipio"):
                for cand_e in ("municipio_etiqueta", "municipio", "departamento", "ciudad"):
                    if cand_e in row_cols:
                        entity_field = cand_e
                        break

        if chart_kind == "donut":
            primary_val = theta_field or x_field or y_field
            unit_label = theta_title or x_title or y_title
        elif chart_kind in ("hbar", "map"):
            primary_val = x_field if (y_field and y_field == (entity_field or y_field)) else (y_field or x_field)
            unit_label = x_title if primary_val == x_field else y_title
        elif chart_kind == "scatter":
            primary_val = y_field or x_field
            unit_label = y_title or x_title
        else:
            primary_val = y_field or x_field
            unit_label = y_title or x_title

        columns_meta: list[dict[str, str]] = []
        numeric_cols: list[str] = []
        coord_skip = {"lat", "lon", "lng", "latitude", "longitude"}
        for col in row_cols:
            cl = col.lower()
            if col == time_field or cl in _TEMPORAL_COL_NAMES:
                ctype = "temporal"
            elif cl in _CODE_STRING_COLS:
                ctype = "string"
            else:
                non_null = [r.get(col) for r in rows[:100] if r.get(col) is not None]
                if non_null and all(isinstance(v, int | float) and not isinstance(v, bool) for v in non_null):
                    ctype = "number"
                    if cl not in coord_skip:
                        numeric_cols.append(col)
                else:
                    ctype = "string"
            columns_meta.append(
                {
                    "name": col,
                    "label": _humanize_column_label(col, explicit_col_titles),
                    "type": ctype,
                }
            )

        value_fields: list[str] = []
        if primary_val and primary_val in numeric_cols:
            value_fields.append(primary_val)
        if chart_kind == "scatter" and x_field and x_field in numeric_cols and x_field not in value_fields:
            value_fields.append(x_field)
        for nc in numeric_cols:
            if nc not in value_fields:
                value_fields.append(nc)

        if not rows:
            map_level = None
            time_field = None
            entity_field = None
            entity_code_field = None
        else:
            entity_code_field = (
                "codigo_ine"
                if (
                    map_level in ("departamento", "municipio")
                    and "codigo_ine" in row_cols
                    and any(r.get("codigo_ine") for r in rows)
                )
                else None
            )
            if entity_code_field is None:
                map_level = None

        # Editorial key_insights ("Lo que debes saber sobre estos datos") & methodology_notes
        xdb = fm.get("x-datos-bo") if isinstance(fm.get("x-datos-bo"), dict) else {}
        raw_insights = xdb.get("key_insights")
        key_insights: list[str] = []
        if isinstance(raw_insights, list):
            key_insights = [_scrub_layer1_jargon_es(str(it).strip()) for it in raw_insights if str(it).strip()]

        clean_subtitle = _scrub_layer1_jargon_es(
            str(view_node.get("summary") or fm.get("description") or vega.get("description") or "")
        )

        if not key_insights:
            if clean_subtitle:
                key_insights.append(clean_subtitle)
            if rows and time_field:
                t_vals = sorted(
                    {str(r.get(time_field)).strip() for r in rows if r.get(time_field) is not None and str(r.get(time_field)).strip()}
                )
                if len(t_vals) >= 2:
                    key_insights.append(
                        f"Cobertura temporal precalculada: {t_vals[0]} a {t_vals[-1]} ({len(rows)} registros verificados)."
                    )
            elif rows and entity_field:
                e_count = len({str(r.get(entity_field)) for r in rows if r.get(entity_field) is not None})
                key_insights.append(
                    f"Cobertura desagregada sobre {e_count} entidades registradas ({len(rows)} filas totales sin recortes de miniatura)."
                )
            if rows and value_fields:
                vf0 = value_fields[0]
                vf_lbl = _humanize_column_label(vf0, explicit_col_titles)
                ranked_rows = [
                    r for r in rows if isinstance(r.get(vf0), int | float) and not isinstance(r.get(vf0), bool)
                ]
                if ranked_rows:
                    top_r = max(ranked_rows, key=lambda r: float(r[vf0]))
                    top_val = top_r[vf0]
                    top_ctx = (
                        str(top_r.get(entity_field) or top_r.get(time_field) or "").strip()
                        if (entity_field or time_field)
                        else ""
                    )
                    ctx_suffix = f" ({top_ctx})" if top_ctx else ""
                    key_insights.append(f"Valor máximo observado en {vf_lbl}: {top_val}{ctx_suffix}.")

        raw_meth = str(xdb.get("methodology_notes") or "").strip()
        if not raw_meth:
            body_lines: list[str] = []
            in_fence = False
            for ln in str(vdoc.get("markdown_body") or "").splitlines():
                st = ln.strip()
                if st.startswith(("```", "~~~")):
                    in_fence = not in_fence
                    continue
                if in_fence or not st or st.startswith("#"):
                    continue
                body_lines.append(re.sub(r"`([^`]+)`", r"\1", st))
            raw_meth = " ".join(body_lines).strip()
        methodology_notes = _scrub_layer1_jargon_es(raw_meth or clean_subtitle)

        # Sources summary
        sources_summary: list[dict[str, str]] = []
        seen_producers: set[str] = set()
        src_nodes = [nodes_by_key[sk] for sk in (meta.get("source_node_keys") or []) if sk in nodes_by_key]
        primary_src = src_nodes[0] if src_nodes else view_node
        raw_per = str(primary_src.get("periodicity") or "").strip()
        per_human = PERIODICITY_ES.get(raw_per.upper(), raw_per) if raw_per else ""
        upd_at = str(primary_src.get("temporal_end") or primary_src.get("last_drift_run_at") or "").strip()

        node_attrs = (attrs_by_node.get(vkey) or {}).get("attributions") or []
        for attr in node_attrs:
            if not isinstance(attr, dict) or not attr.get("name"):
                continue
            pname = str(attr["name"]).strip()
            if not pname or pname in seen_producers:
                continue
            seen_producers.add(pname)
            s_entry: dict[str, str] = {"producer": pname}
            if primary_src.get("title"):
                s_entry["title"] = str(primary_src["title"])
            if attr.get("uri") and _is_safe_http_uri(str(attr["uri"])):
                s_entry["url"] = str(attr["uri"])
            if per_human:
                s_entry["periodicity"] = per_human
            if upd_at:
                s_entry["updated_at"] = upd_at
            sources_summary.append(s_entry)

        if not sources_summary:
            fb_entry: dict[str, str] = {
                "producer": str(primary_src.get("bundle_slug") or vslug),
                "title": str(primary_src.get("title") or view_node.get("title") or vkey),
            }
            if per_human:
                fb_entry["periodicity"] = per_human
            if upd_at:
                fb_entry["updated_at"] = upd_at
            sources_summary.append(fb_entry)

        source_bundle_slugs = sorted({k.split(":", 1)[0] for k in (meta.get("source_node_keys") or []) if ":" in k})
        payload: dict[str, Any] = {
            "node_key": vkey,
            "bundle_slug": vslug,
            "view_path": view_path,
            "title": str(view_node.get("title") or vkey),
            "subtitle": clean_subtitle,
            "chart_kind": chart_kind,
            "map_level": map_level,
            "unit": unit_label,
            "time_field": time_field,
            "entity_field": entity_field,
            "entity_code_field": entity_code_field,
            "value_fields": value_fields,
            "columns": columns_meta,
            "rows": rows,
            "key_insights": key_insights,
            "methodology_notes": methodology_notes,
            "sources_summary": sources_summary,
            "sql_query": sql_code,
            "source_node_keys": list(meta.get("source_node_keys") or []),
            "source_bundle_slugs": source_bundle_slugs,
            "classification": meta.get("classification"),
            "status": status_str,
        }
        packs_by_bundle.setdefault(vslug, {})[vkey] = payload

    packs_dir = export_dir / "packs"
    packs_dir.mkdir(parents=True, exist_ok=True)
    for bslug, bviews in packs_by_bundle.items():
        out_file = packs_dir / f"views-{bslug}.json"
        out_file.write_text(
            json.dumps(bviews, ensure_ascii=False, separators=(",", ":"), allow_nan=False, sort_keys=True) + "\n",
            encoding="utf-8",
        )
    return packs_by_bundle


def precompute_attributions_and_quality_index(
    export_dir: Path,
    *,
    clock: str,
    bundle_dirs_by_slug: dict[str, Path] | None = None,
    fallback_attrs_by_bundle: dict[str, list[dict[str, str]]] | None = None,
) -> dict[str, Any]:
    """Compile a compact Tier-1 index of declared attributions and declared/observed completeness flags.

    Reads already-exported (IPI-checked) Tier-2 `packs/docs-*.json` and `tables/catalog_variables.ndjson`
    so `Buscador` and `Explorador` can run dynamic OpenAlex-style author+role and completeness filters
    without fetching all Tier-2 doc packs on initial load.
    """
    nodes = _read_ndjson(export_dir / "tables" / "catalog_nodes.ndjson")
    variables = _read_ndjson(export_dir / "tables" / "catalog_variables.ndjson")

    classified_owners = {
        str(v["owner_node_key"])
        for v in variables
        if v.get("owner_node_key") and v.get("classification_node_key")
    }
    schema_owners = {str(v["owner_node_key"]) for v in variables if v.get("owner_node_key")}

    doc_cache: dict[str, dict[str, Any]] = {}

    def get_doc(node: dict[str, Any]) -> dict[str, Any]:
        pack_path = str(node.get("doc_pack") or "")
        if not pack_path:
            return {}
        if pack_path not in doc_cache:
            full = export_dir / pack_path
            doc_cache[pack_path] = json.loads(full.read_text(encoding="utf-8")) if full.is_file() else {}
        return dict(doc_cache[pack_path].get("items", {}).get(str(node["node_key"]), {}))

    def is_direct_l0(node: dict[str, Any], doc: dict[str, Any]) -> bool:
        if node.get("access_tier_hint") in ("L2", "L3") or node.get("access_rights") == "NON_PUBLIC":
            return False
        for d in doc.get("distributions") or []:
            if not isinstance(d, dict):
                continue
            rel = str(d.get("path") or "").strip().lower()
            ref = str(d.get("ref") or "").strip()
            mt = str(d.get("media_type") or "").lower()
            if rel.endswith((".csv", ".parquet")):
                return True
            if ref.startswith("https://"):
                parsed = urllib.parse.urlparse(ref)
                if "kaggle.com" in parsed.netloc.lower() or parsed.path.lower().endswith(".zip"):
                    continue
                if parsed.path.lower().endswith((".csv", ".parquet")) or "csv" in mt or "parquet" in mt:
                    return True
        return False

    by_node: dict[str, Any] = {}
    bundle_primary_attrs: dict[str, list[dict[str, str]]] = {}
    bundle_primary_rank: dict[str, int] = {}

    # First pass: collect explicit concept-level attributions & quality flags
    for n in nodes:
        nk = str(n["node_key"])
        slug = str(n["bundle_slug"])
        doc = get_doc(n)
        ext = doc.get("extensions") or {}
        datos_bo_ext = ext.get("x-datos-bo") if isinstance(ext, dict) else None
        raw_attrs = datos_bo_ext.get("attributions") if isinstance(datos_bo_ext, dict) else None
        attrs: list[dict[str, str]] = []
        if isinstance(raw_attrs, list):
            for entry in raw_attrs:
                if not isinstance(entry, dict):
                    continue
                name = str(entry.get("name") or "").strip()
                role = str(entry.get("role") or "contributor").strip().lower()
                if not name:
                    continue
                item = {"name": name, "role": role}
                uri = str(entry.get("uri") or "").strip()
                if uri and _is_safe_http_uri(uri):
                    item["uri"] = uri
                attrs.append(item)

        # Fallback for standard ODKN bundles without x-datos-bo.attributions: read x-odkn.metadata[].publisher
        if not attrs and bundle_dirs_by_slug and slug in bundle_dirs_by_slug:
            bdir = bundle_dirs_by_slug[slug]
            rel_path = str(n.get("rel_path") or "").strip()
            if rel_path:
                src_md = (bdir / rel_path.lstrip("/")).resolve()
                if bdir.resolve() in (src_md, *src_md.parents) and src_md.is_file():
                    fm = _parse_markdown_frontmatter(src_md)
                    xodkn = fm.get("x-odkn")
                    meta_list = xodkn.get("metadata") if isinstance(xodkn, dict) else None
                    if isinstance(meta_list, list):
                        seen_pub: set[str] = set()
                        for meta_entry in meta_list:
                            if not isinstance(meta_entry, dict):
                                continue
                            pub = meta_entry.get("publisher")
                            if not isinstance(pub, dict):
                                continue
                            pub_name = str(pub.get("name") or "").strip()
                            if not pub_name or pub_name in seen_pub:
                                continue
                            seen_pub.add(pub_name)
                            pub_item: dict[str, str] = {"name": pub_name, "role": "publisher"}
                            pub_ref = str(pub.get("ref") or pub.get("uri") or "").strip()
                            if pub_ref and _is_safe_http_uri(pub_ref):
                                pub_item["uri"] = pub_ref
                            attrs.append(pub_item)

        if attrs:
            rank = (
                2
                if nk.endswith((":dataset", ":departamentos"))
                else 1
                if n.get("okf_type") in ("Dataset", "Classification")
                else 0
            )
            if rank > bundle_primary_rank.get(slug, -1):
                bundle_primary_attrs[slug] = attrs
                bundle_primary_rank[slug] = rank

        has_contract = bool(doc.get("contracts")) or nk in schema_owners
        has_observed_profile = bool(doc.get("observed_profile"))
        has_classification = nk in classified_owners
        by_node[nk] = {
            "attributions": attrs,
            "has_contract": has_contract,
            "has_observed_profile": has_observed_profile,
            "has_classification": has_classification,
            "direct_l0": is_direct_l0(n, doc),
        }

    if fallback_attrs_by_bundle:
        for slug, fb_attrs in fallback_attrs_by_bundle.items():
            if slug not in bundle_primary_attrs and fb_attrs:
                bundle_primary_attrs[slug] = fb_attrs

    # Second pass: inherit bundle primary attributions for child concepts without explicit overrides
    for n in nodes:
        nk = str(n["node_key"])
        slug = str(n["bundle_slug"])
        if not by_node[nk]["attributions"] and slug in bundle_primary_attrs:
            by_node[nk]["attributions"] = bundle_primary_attrs[slug]

    return {
        "schema_version": SCHEMA_VERSION,
        "generated_at": clock,
        "by_node": by_node,
        "by_bundle": bundle_primary_attrs,
    }


def _discover_local_bundle_dirs(export_dir: Path) -> list[Path]:
    for anc in (export_dir.resolve(), *export_dir.resolve().parents):
        cand = anc / "knowledge" / "bundles"
        if cand.is_dir():
            return sorted(p for p in cand.iterdir() if p.is_dir() and (p / "index.md").is_file())
    return []


def _count_concept_occurrences(
    rows: list[dict[str, str]],
    *,
    field_name: str,
    field_type: str,
    width: int,
    code_by_norm: dict[str, str],
    unique_alias_to_code: dict[str, str],
    cw_rows: list[dict[str, Any]] | None,
) -> dict[str, int]:
    """Count exact observed rows per canonical classification code for one dataset column."""
    cw_map: dict[str, list[str]] = {}
    if cw_rows:
        for r in cw_rows:
            src = _fold_spanish(str(r.get("source_code") or ""))
            raw_tgt = str(r.get("target_code") or "").strip()
            if not src or not raw_tgt:
                continue
            tgt_norm = raw_tgt.zfill(width) if width > 0 and raw_tgt.isdigit() else _fold_spanish(raw_tgt)
            canonical_code = code_by_norm.get(tgt_norm)
            if not canonical_code:
                continue
            bucket = cw_map.setdefault(src, [])
            if canonical_code not in bucket:
                bucket.append(canonical_code)

    counts: dict[str, int] = {}
    for row in rows:
        raw_val = row.get(field_name)
        if raw_val is None:
            continue
        raw_str = str(raw_val).strip()
        if not raw_str:
            continue
        weight = int(row.get("__weight") or 1)

        matched_codes: list[str] = []
        folded = _fold_spanish(raw_str)
        folded_spaced = re.sub(r"[._-]+", " ", folded).strip()
        if cw_map:
            matched_codes = cw_map.get(folded) or cw_map.get(folded_spaced) or []
        if not matched_codes:
            norm = _normalize_join_key(raw_str, field_type=field_type, target_width=width)
            if norm is not None:
                direct = code_by_norm.get(norm)
                if direct:
                    matched_codes = [direct]
        if not matched_codes and folded:
            aliased = unique_alias_to_code.get(folded) or unique_alias_to_code.get(folded_spaced)
            if aliased:
                matched_codes = [aliased]

        for code in matched_codes:
            counts[code] = counts.get(code, 0) + weight
    return counts


def precompute_join_graph(
    export_dir: Path,
    *,
    clock: str,
    max_pairs: int = MAX_JOIN_GRAPH_PAIRS,
    bundle_dirs: list[Path] | None = None,
    local_only: bool = True,
    loader: _TabularSourceLoader | None = None,
) -> dict[str, Any]:
    """Precompute versioned join_graph.json with entity/municipality dataset & view coverage."""
    resolved_bundle_dirs = bundle_dirs if bundle_dirs is not None else _discover_local_bundle_dirs(export_dir)
    data_loader = loader or _TabularSourceLoader(
        export_dir,
        resolved_bundle_dirs,
        local_only=local_only,
    )
    bundles_root = (
        resolved_bundle_dirs[0].parent
        if resolved_bundle_dirs
        else (REPO_ROOT / "knowledge" / "bundles")
    )
    client = DatosBoCatalogClient(
        export_dir,
        enforce_llm_context=True,
        local_bundles_root=bundles_root,
        local_bundle_dirs=data_loader.bundle_dirs_by_slug,
    )
    nodes_by_key = {str(n["node_key"]): n for n in client.nodes()}
    all_vars = client.variables(only_classified=True)
    all_edges = client.edges()

    # Pre-index public View nodes -> their source_node_keys and explicit classification
    view_meta_list: list[dict[str, Any]] = []
    edges_by_source: dict[str, list[dict[str, Any]]] = {}
    for e in all_edges:
        edges_by_source.setdefault(str(e.get("source_node_key") or ""), []).append(e)

    for vnode in sorted(
        (n for n in nodes_by_key.values() if n.get("okf_type") == "View"),
        key=lambda x: str(x["node_key"]),
    ):
        vkey = str(vnode["node_key"])
        vdoc = data_loader.get_doc(vnode)
        blocks = vdoc.get("code_blocks") or []
        sql_code = next((str(b.get("code") or "") for b in blocks if b.get("lang") == "sql"), "")
        sql_meta = _parse_view_sql_metadata(sql_code)
        src_keys = list(sql_meta["source_node_keys"])
        for edge in edges_by_source.get(vkey, []):
            tgt = str(edge.get("target_node_key") or "")
            if (
                edge.get("predicate") == "prov:wasDerivedFrom"
                and tgt
                and tgt in nodes_by_key
                and tgt not in src_keys
            ):
                src_keys.append(tgt)
        view_meta_list.append(
            {
                "node_key": vkey,
                "bundle_slug": str(vnode.get("bundle_slug") or ""),
                "title": str(vnode.get("title") or vkey),
                "source_node_keys": src_keys,
                "is_cross_dataset": len(src_keys) > 1 or bool(sql_meta["right_key"]),
                "explicit_classification": sql_meta["classification"],
            }
        )

    cls_keys = sorted(
        {
            str(v["classification_node_key"])
            for v in all_vars
            if v.get("classification_node_key")
        }
        | {
            str(n["node_key"])
            for n in nodes_by_key.values()
            if n.get("okf_type") == "Classification"
        }
    )

    classifications: dict[str, Any] = {}
    jg_duck_con: Any = None
    for ck in cls_keys:
        c_node = nodes_by_key.get(ck)
        width = _classification_code_width(ck)
        raw_concepts = client.extract_classification_concepts(ck)

        # Build canonical lookup indices for fast concept matching across datasets
        code_by_norm: dict[str, str] = {}
        alias_candidates: dict[str, set[str]] = {}
        for c in raw_concepts:
            code = str(c["code"]).strip()
            norm_code = code.zfill(width) if width > 0 and code.isdigit() else _fold_spanish(code)
            code_by_norm[norm_code] = code
            code_by_norm[_fold_spanish(code)] = code
            for cand in [
                str(c.get("canonical_name") or ""),
                str(c.get("label") or ""),
                *(str(a) for a in (c.get("aliases") or [])),
            ]:
                fc = _fold_spanish(cand)
                if fc:
                    alias_candidates.setdefault(fc, set()).add(code)
        unique_alias_to_code = {
            alias: next(iter(codes))
            for alias, codes in alias_candidates.items()
            if len(codes) == 1
        }

        # Collect linked public datasets/classifications for this classification
        cls_datasets: list[dict[str, Any]] = []
        observed_counts_by_dataset: dict[str, dict[str, int]] = {}
        seen_owners: set[str] = set()
        cls_vars = sorted(
            (v for v in all_vars if str(v.get("classification_node_key") or "") == ck),
            key=lambda x: (str(x.get("owner_node_key") or ""), str(x.get("field_name") or "")),
        )
        for v in cls_vars:
            owner_key = str(v.get("owner_node_key") or "")
            if not owner_key or owner_key in seen_owners:
                continue
            owner_node = nodes_by_key.get(owner_key)
            if not owner_node or owner_node.get("okf_type") == "Crosswalk":
                continue
            # Avoid cross-resource pollution when sibling Classifications share one datapackage.json
            if owner_node.get("okf_type") == "Classification" and owner_key != ck:
                continue
            seen_owners.add(owner_key)

            field_name = str(v.get("field_name") or "")
            field_type = str(v.get("field_type") or "string")
            resource_name = str(v.get("resource_name") or "").strip() or None
            pred = client._predicate_for_variable(v.get("variable_node_key"), ck)
            cw_info = (
                client._find_eligible_crosswalk(ck, field_type)
                if pred != "skos:exactMatch"
                else None
            )
            mode = (
                "exact"
                if pred == "skos:exactMatch"
                else ("crosswalk" if cw_info else "close_match_approx")
            )
            cw_key = str(cw_info["crosswalk_node_key"]) if cw_info else None

            coverage_mode = "declared"
            if raw_concepts and field_name:
                ds_rows: list[dict[str, Any]] = []
                local_pqs = data_loader.resolve_local_parquets(owner_node, preferred_table=resource_name)
                if local_pqs:
                    try:
                        import duckdb

                        if jg_duck_con is None:
                            jg_duck_con = duckdb.connect(":memory:")
                        pq_sql = ", ".join("'" + str(p).replace("'", "''") + "'" for p in local_pqs)
                        q_fld = '"' + field_name.replace('"', '""') + '"'
                        grouped_rel = jg_duck_con.sql(
                            f"SELECT CAST({q_fld} AS VARCHAR) AS v, COUNT(*) AS c "
                            f"FROM read_parquet([{pq_sql}], union_by_name=true) "
                            f"WHERE {q_fld} IS NOT NULL GROUP BY 1"
                        )
                        ds_rows = [{field_name: str(v), "__weight": str(c)} for v, c in grouped_rel.fetchall()]
                    except Exception:  # noqa: BLE001
                        ds_rows = []
                if not ds_rows:
                    loaded_rows, _ds_origin = data_loader.load_rows_for_field(
                        owner_node,
                        field_name,
                        preferred_table=resource_name,
                    )
                    ds_rows = list(loaded_rows)
                if ds_rows and field_name in ds_rows[0]:
                    counts = _count_concept_occurrences(
                        ds_rows,
                        field_name=field_name,
                        field_type=field_type,
                        width=width,
                        code_by_norm=code_by_norm,
                        unique_alias_to_code=unique_alias_to_code,
                        cw_rows=cw_info["rows"] if cw_info else None,
                    )
                    if counts:
                        coverage_mode = "observed"
                        observed_counts_by_dataset[owner_key] = counts

            cls_datasets.append(
                {
                    "node_key": owner_key,
                    "bundle_slug": str(owner_node.get("bundle_slug") or ""),
                    "title": str(owner_node.get("title") or owner_key),
                    "okf_type": str(owner_node.get("okf_type") or "Dataset"),
                    "field_name": field_name,
                    "resource_name": resource_name,
                    "predicate": pred,
                    "mode": mode,
                    "crosswalk_node_key": cw_key,
                    "coverage_mode": coverage_mode,
                }
            )

        linked_dataset_keys = {d["node_key"] for d in cls_datasets}
        cls_views: list[dict[str, Any]] = []
        for vm in view_meta_list:
            if (
                vm["explicit_classification"] == ck
                or ck in vm["source_node_keys"]
                or any(sk in linked_dataset_keys for sk in vm["source_node_keys"])
            ):
                cls_views.append(
                    {
                        "node_key": vm["node_key"],
                        "bundle_slug": vm["bundle_slug"],
                        "title": vm["title"],
                        "source_node_keys": vm["source_node_keys"],
                        "is_cross_dataset": vm["is_cross_dataset"],
                    }
                )

        # Build per-concept presence and coverage rollups
        enriched_concepts: list[dict[str, Any]] = []
        for c in raw_concepts:
            code = str(c["code"]).strip()
            present_in: list[dict[str, Any]] = []
            for ds in cls_datasets:
                dk = ds["node_key"]
                if ds["coverage_mode"] == "observed":
                    cnt = observed_counts_by_dataset.get(dk, {}).get(code, 0)
                    if cnt > 0:
                        present_in.append(
                            {
                                "node_key": dk,
                                "bundle_slug": ds["bundle_slug"],
                                "title": ds["title"],
                                "field_name": ds["field_name"],
                                "coverage_mode": "observed",
                                "observed_rows": cnt,
                            }
                        )
                else:
                    present_in.append(
                        {
                            "node_key": dk,
                            "bundle_slug": ds["bundle_slug"],
                            "title": ds["title"],
                            "field_name": ds["field_name"],
                            "coverage_mode": "declared",
                            "observed_rows": None,
                        }
                    )

            present_in.sort(
                key=lambda item: (
                    0 if item["coverage_mode"] == "observed" else 1,
                    -(int(item["observed_rows"] or 0)),
                    str(item["node_key"]),
                )
            )
            present_keys = {str(p["node_key"]) for p in present_in}
            concept_view_keys = sorted(
                v["node_key"]
                for v in cls_views
                if (
                    any(sk in present_keys for sk in v["source_node_keys"])
                    or not v["source_node_keys"]
                )
            )
            obs_ds_count = sum(1 for p in present_in if p["coverage_mode"] == "observed")
            decl_ds_count = len(present_in) - obs_ds_count
            total_obs_rows = sum(int(p["observed_rows"] or 0) for p in present_in)

            enriched_concepts.append(
                {
                    "code": code,
                    "canonical_name": c["canonical_name"],
                    "label": c["label"],
                    "aliases": c["aliases"],
                    "present_in": present_in,
                    "view_node_keys": concept_view_keys,
                    "coverage": {
                        "observed_datasets": obs_ds_count,
                        "declared_datasets": decl_ds_count,
                        "total_datasets": len(present_in),
                        "total_observed_rows": total_obs_rows,
                        "total_views": len(concept_view_keys),
                    },
                }
            )

        classifications[ck] = {
            "title": (c_node.get("title") if c_node else None) or ck,
            "bundle_slug": (c_node.get("bundle_slug") if c_node else None) or ck.split(":", 1)[0],
            "datasets": cls_datasets,
            "views": cls_views,
            "concepts": enriched_concepts,
        }

    if jg_duck_con is not None:
        jg_duck_con.close()

    raw_owner_keys = sorted({str(v["owner_node_key"]) for v in all_vars if v.get("owner_node_key")})
    owners_per_bundle: dict[str, int] = {}
    for ok in raw_owner_keys:
        bs = ok.split(":", 1)[0] if ":" in ok else ok
        owners_per_bundle[bs] = owners_per_bundle.get(bs, 0) + 1
    mega_bundles = {bs for bs, cnt in owners_per_bundle.items() if cnt > 30}

    # Process standard/core bundles before mega-bundles (>30 datasets like snis) and cap mega-bundle fanout
    owner_keys: list[str] = []
    mega_src_seen: dict[str, int] = {}
    for ok in sorted(raw_owner_keys, key=lambda k: (1 if k.split(":", 1)[0] in mega_bundles else 0, k)):
        bs = ok.split(":", 1)[0] if ":" in ok else ok
        if bs in mega_bundles:
            if mega_src_seen.get(bs, 0) >= 8:
                continue
            mega_src_seen[bs] = mega_src_seen.get(bs, 0) + 1
        owner_keys.append(ok)

    pairs: list[dict[str, Any]] = []
    for src_key in owner_keys:
        src_node = nodes_by_key.get(src_key)
        if not src_node or src_node.get("okf_type") == "Crosswalk":
            continue
        mega_tgt_seen: dict[str, int] = {}
        for peer in client.joinable(src_key):
            if len(pairs) >= max_pairs:
                break
            tgt_key = str(peer["target_node_key"])
            tgt_bs = tgt_key.split(":", 1)[0] if ":" in tgt_key else tgt_key
            if tgt_bs in mega_bundles:
                if mega_tgt_seen.get(tgt_bs, 0) >= 4:
                    continue
                mega_tgt_seen[tgt_bs] = mega_tgt_seen.get(tgt_bs, 0) + 1
            cls_key = str(peer["classification"])
            plan = client._plan_join(src_key, tgt_key, on=cls_key, allow_close_match=True)
            left_metric = client.pick_primary_metric_field(
                src_key,
                str(plan["left_var"].get("resource_name") or "") or None,
                str(peer["source_field"]),
            )
            right_metric = client.pick_primary_metric_field(
                tgt_key,
                str(plan["right_var"].get("resource_name") or "") or None,
                str(peer["target_field"]),
            )
            cte_sql = client.join_sql(
                src_key, tgt_key, on=cls_key, allow_close_match=True, strategy="aggregated"
            )
            raw_sql = client.join_sql(
                src_key, tgt_key, on=cls_key, allow_close_match=True, strategy="raw"
            )
            cte_concept_tpl = client.join_sql(
                src_key,
                tgt_key,
                on=cls_key,
                allow_close_match=True,
                strategy="aggregated",
                _concept_placeholders=True,
            )
            raw_concept_tpl = client.join_sql(
                src_key,
                tgt_key,
                on=cls_key,
                allow_close_match=True,
                strategy="raw",
                _concept_placeholders=True,
            )
            pairs.append(
                {
                    "source_node_key": src_key,
                    "target_node_key": tgt_key,
                    "target_title": peer.get("target_title") or tgt_key,
                    "classification": cls_key,
                    "mode": peer["mode"],
                    "strict_allowed": bool(peer["strict_allowed"]),
                    "source_field": peer["source_field"],
                    "target_field": peer["target_field"],
                    "left_crosswalk_node_key": peer.get("left_crosswalk_node_key"),
                    "right_crosswalk_node_key": peer.get("right_crosswalk_node_key"),
                    "non_bijective_cardinalities": peer.get("non_bijective_cardinalities") or [],
                    "left_metric_field": left_metric,
                    "right_metric_field": right_metric,
                    "cte_sql": cte_sql,
                    "raw_sql": raw_sql,
                    "cte_concept_sql_template": cte_concept_tpl,
                    "raw_concept_sql_template": raw_concept_tpl,
                }
            )
        if len(pairs) >= max_pairs:
            break

    return {
        "schema_version": SCHEMA_VERSION,
        "generated_at": clock,
        "classifications": classifications,
        "pairs": pairs,
    }


def build_robots_txt(catalog_url: str) -> str:
    """Build explicit robots.txt welcoming search, academic, and AI crawlers with Content-Signal."""
    base_url = normalize_catalog_url(catalog_url)
    lines = [
        "# Datos Bolivia — Open Public Data Portal",
        f"# llms.txt: {base_url}/llms.txt",
        f"# agent-skills: {base_url}/.well-known/agent-skills.json",
        "",
        "User-agent: *",
        "Allow: /",
        "Content-Signal: ai-train=yes, search=yes, ai-input=yes",
        "",
    ]
    for bot in (
        "GPTBot",
        "OAI-SearchBot",
        "ClaudeBot",
        "PerplexityBot",
        "Google-Extended",
        "CCBot",
        "Applebot-Extended",
    ):
        lines.extend(
            [
                f"User-agent: {bot}",
                "Allow: /",
                "",
            ]
        )
    lines.append(f"Sitemap: {base_url}/sitemap_index.xml")
    lines.append("")
    return "\n".join(lines)


def _truncate_text(text: str, max_len: int = 140) -> str:
    clean = " ".join(str(text or "").split()).strip()
    if len(clean) <= max_len:
        return clean
    cut = clean[: max_len - 1].rsplit(" ", 1)[0].rstrip(".,;:- ")
    return f"{cut}…" if cut else clean[: max_len - 1] + "…"


def rewrite_llms_txt(
    export_dir: Path,
    public_dir: Path,
    portal_config: dict[str, Any],
) -> None:
    """Regenerate compact hierarchical llms.txt (< 20 KB) and full llms-full.txt with SHA-256 parity."""
    base_url = normalize_catalog_url(str(portal_config.get("catalog_url") or DEFAULT_CATALOG_URL))
    site_title = scrub_layer1_text_es(str(portal_config.get("site_title") or "Datos Bolivia")).strip() or "Datos Bolivia"
    mcp_url_raw = str(portal_config.get("mcp_url") or "").strip()
    mcp_url = mcp_url_raw if _is_safe_https_url(mcp_url_raw) else ""

    bundles_all = _read_ndjson(export_dir / "tables" / "bundle_summaries.ndjson")
    nodes_all = _read_ndjson(export_dir / "tables" / "catalog_nodes.ndjson")

    nodes_by_bundle: dict[str, list[dict[str, Any]]] = {}
    for n in nodes_all:
        nodes_by_bundle.setdefault(str(n.get("bundle_slug") or ""), []).append(n)

    allowed_bundles = [
        b
        for b in bundles_all
        if (b_nodes := nodes_by_bundle.get(str(b.get("bundle_slug") or ""), []))
        and all(is_node_mcp_allowed(n) for n in b_nodes)
    ]
    allowed_bundle_slugs = {str(b["bundle_slug"]) for b in allowed_bundles}

    # Cache Tier-2 doc packs so llms-full.txt preserves full markdown_body & synthesized_schema_markdown
    doc_pack_cache: dict[str, dict[str, Any]] = {}

    def _get_doc(node: dict[str, Any]) -> dict[str, Any]:
        pack_path = str(node.get("doc_pack") or "")
        if not pack_path:
            return {}
        if pack_path not in doc_pack_cache:
            full_path = export_dir / pack_path
            doc_pack_cache[pack_path] = (
                json.loads(full_path.read_text(encoding="utf-8")) if full_path.is_file() else {}
            )
        return dict(doc_pack_cache[pack_path].get("items", {}).get(str(node["node_key"]), {}))

    doi_url = str(portal_config.get("doi_url") or "https://doi.org/10.5281/zenodo.22986311").strip()
    repo_url_raw = str(portal_config.get("repository_url") or "https://github.com/andres-chirinos/datos-bo").strip().rstrip("/")
    short_lines = [
        f"# {site_title}",
        "",
        "> Portal abierto de datos públicos, estadísticas verificadas, gráficas precalculadas y documentación estructurada de Bolivia.",
        "",
        "## Secciones Principales (Espejos Markdown)",
        "",
        f"- [Inicio]({base_url}/index.md): Resumen ejecutivo y acceso directo al portal.",
        f"- [Catálogo]({base_url}/catalogo.md): Buscador facetado de paquetes, conjuntos de datos, variables y conceptos.",
        f"- [Gráficas]({base_url}/graficas.md): Galería de series históricas y mapas departamentales y municipales.",
        f"- [Tableros]({base_url}/tableros.md): Directorio de tableros web y observatorios cívicos de Bolivia.",
        f"- [Acerca]({base_url}/acerca.md): Misión institucional, fuentes públicas y estándares de verificación.",
        f"- [Documentación]({base_url}/documentacion.md): Guía de integración con Python, CLI y protocolo MCP.",
        "",
        "## Descubrimiento e Interfaces para Agentes",
        "",
        f"- [Capacidades para Agentes (`/.well-known/agent-skills.json`)]({base_url}/.well-known/agent-skills.json)",
        f"- [Descubrimiento de Recursos (`/.well-known/ard.json`)]({base_url}/.well-known/ard.json)",
        f"- [Manifiesto de Federación (`/.well-known/odkn.json`)]({base_url}/.well-known/odkn.json)",
        f"- [API Estática — Índice (`/api/index.json`)]({base_url}/api/index.json)",
        f"- [API Estática — Paquetes (`/api/bundles.json`)]({base_url}/api/bundles.json)",
        f"- [API Estática — Gráficas Precalculadas (`/api/charts.json`)]({base_url}/api/charts.json)",
        f"- [API Estática — Estadísticas (`/api/stats.json`)]({base_url}/api/stats.json)",
        f"- [Manifiesto del Catálogo (`catalog_manifest.json`)]({base_url}/catalog_manifest.json)",
        f"- [Grafo de Cruces Semánticos (`join_graph.json`)]({base_url}/join_graph.json)",
        f"- [Índice de Mapas del Sitio (`sitemap_index.xml`)]({base_url}/sitemap_index.xml)",
        f"- [Contexto Completo para Ingestión Masiva (`llms-full.txt`)]({base_url}/llms-full.txt)",
    ]
    if mcp_url:
        short_lines.append(f"- [Servidor MCP Remoto (Streamable HTTP)]({mcp_url})")
    short_lines.extend(
        [
            "",
            "## Herramientas WebMCP Offline (9)",
            "",
            "- `catalog_search`, `catalog_get_concept`, `catalog_discover_variables`, `catalog_joinable`, `catalog_join_sql`, `catalog_get_preview`, `list_charts`, `get_chart_data`, `get_citation` (vía `document.modelContext` + formulario declarativo `buscar_catalogo_datos_bo`).",
            "",
            "## Citación Universal y Procedencia",
            "",
            f"- Metadatos académicos (`citation_*` y Dublin Core `DC.*`) en todas las páginas HTML; bloques APA y BibTeX en cada espejo `.md`.",
            f"- DOI del portal: {doi_url} · `CITATION.cff`: {repo_url_raw}/blob/main/CITATION.cff · Licencia: CC-BY-4.0.",
            "",
            f"## Paquetes de Datos ({len(allowed_bundles)})",
            "",
        ]
    )

    full_header_lines = [
        f"# {site_title}",
        "",
        "> Catálogo estático abierto de datos públicos, documentación y esquemas verificados de Bolivia.",
        "",
        "## Artefactos e Índices Públicos",
        "",
        f"- [Índice Compacto (`llms.txt`)]({base_url}/llms.txt)",
        f"- [Capacidades para Agentes (`/.well-known/agent-skills.json`)]({base_url}/.well-known/agent-skills.json)",
        f"- [Manifiesto de Federación (`/.well-known/odkn.json`)]({base_url}/.well-known/odkn.json)",
        f"- [API Estática (`api/index.json`)]({base_url}/api/index.json)",
        f"- [Manifiesto del Catálogo (`catalog_manifest.json`)]({base_url}/catalog_manifest.json)",
        f"- [Nodos y Conceptos (`tables/catalog_nodes.ndjson`)]({base_url}/tables/catalog_nodes.ndjson)",
        f"- [Variables Transversales (`tables/catalog_variables.ndjson`)]({base_url}/tables/catalog_variables.ndjson)",
        f"- [Resumen de Paquetes (`tables/bundle_summaries.ndjson`)]({base_url}/tables/bundle_summaries.ndjson)",
        f"- [Grafo de Cruces Semánticos (`join_graph.json`)]({base_url}/join_graph.json)",
        f"- [Métricas Precalculadas de Vistas (`view_previews.json`)]({base_url}/view_previews.json)",
        f"- [Índice de Atribuciones y Calidad (`attributions_index.json`)]({base_url}/attributions_index.json)",
    ]
    if mcp_url:
        full_header_lines.append(f"- [Servidor MCP Remoto (Streamable HTTP)]({mcp_url})")
    full_header_lines.append("")

    full_lines = list(full_header_lines)

    for b in sorted(allowed_bundles, key=lambda x: str(x.get("bundle_slug") or "")):
        slug = str(b["bundle_slug"])
        enc_slug = urllib.parse.quote(slug, safe="")
        b_title = scrub_layer1_text_es(str(b.get("title") or slug)).strip() or slug
        b_desc = scrub_layer1_text_es(str(b.get("description") or "")).strip()
        bundle_url = f"{base_url}/paquetes/{enc_slug}"
        bundle_md_url = f"{base_url}/paquetes/{enc_slug}.md"

        b_nodes = [
            n
            for n in nodes_by_bundle.get(slug, [])
            if is_node_mcp_allowed(n) and str(n.get("bundle_slug") or "") in allowed_bundle_slugs
        ]
        short_desc = _truncate_text(b_desc, 130)
        desc_suffix = f": {short_desc}" if short_desc else ""
        short_lines.append(f"- [{b_title}]({bundle_md_url}) (`{slug}`, {len(b_nodes)} recursos){desc_suffix}")

        full_lines.append(f"## {b_title} (`{slug}`)")
        if b_desc:
            full_lines.append(f"> {b_desc}")
        full_lines.append(f"- [Explorar paquete en el portal]({bundle_url}) · [Espejo Markdown]({bundle_md_url})")
        full_lines.append("")

        for n in sorted(b_nodes, key=lambda x: str(x.get("node_key") or "")):
            nk = str(n["node_key"])
            title = str(n.get("title") or nk)
            okf_type = str(n.get("okf_type") or "Concept")
            summary = str(n.get("summary") or "").strip()
            concept_url = f"{base_url}{canonical_node_route_path(n)}"

            full_lines.append(f"### {title} (`{nk}`)")
            full_lines.append(f"- Tipo: `{okf_type}` · URL: {concept_url} · Markdown: {concept_url}.md")
            if summary:
                full_lines.append(f"- Resumen: {summary}")
            doc = _get_doc(n)
            body = str(doc.get("markdown_body") or "").strip()
            schema_md = str(doc.get("synthesized_schema_markdown") or "").strip()
            if body:
                full_lines.append("")
                full_lines.append(body)
            if schema_md:
                full_lines.append("")
                full_lines.append(schema_md)
            full_lines.append("")

    llms_bytes = ("\n".join(short_lines).rstrip() + "\n").encode("utf-8")
    llms_full_bytes = ("\n".join(full_lines).rstrip() + "\n").encode("utf-8")
    (public_dir / "llms.txt").write_bytes(llms_bytes)
    (public_dir / "llms-full.txt").write_bytes(llms_full_bytes)

    manifest_path = public_dir / "catalog_manifest.json"
    if manifest_path.is_file():
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        discovery = manifest.get("discovery")
        if isinstance(discovery, dict):
            if isinstance(discovery.get("llms_txt"), dict):
                discovery["llms_txt"]["sha256"] = hashlib.sha256(llms_bytes).hexdigest()
            if isinstance(discovery.get("llms_full_txt"), dict):
                discovery["llms_full_txt"]["sha256"] = hashlib.sha256(llms_full_bytes).hexdigest()
        manifest_path.write_text(
            json.dumps(manifest, ensure_ascii=False, separators=(",", ":"), allow_nan=False, sort_keys=True) + "\n",
            encoding="utf-8",
        )


def _license_url_for_code_api(raw_lic: str | None) -> str:
    up = str(raw_lic or "CC-BY-4.0").strip().upper()
    if up in ("CC0-1.0", "CC0"):
        return "https://creativecommons.org/publicdomain/zero/1.0/"
    if up in ("CC-BY-SA-4.0", "CC BY-SA 4.0"):
        return "https://creativecommons.org/licenses/by-sa/4.0/"
    if "MIT" in up:
        return "https://opensource.org/licenses/MIT"
    return "https://creativecommons.org/licenses/by/4.0/"


def _extract_bare_doi_api(raw_doi: str | None) -> str | None:
    val = str(raw_doi or "").strip()
    if not val:
        return None
    val = re.sub(r"^https?://(?:dx\.)?doi\.org/", "", val, flags=re.IGNORECASE)
    val = re.sub(r"^doi:\s*", "", val, flags=re.IGNORECASE).strip()
    return val if val.startswith("10.") else None


def _build_structured_citation(
    *,
    title: str,
    authors: list[str],
    publisher: str,
    url: str,
    snapshot_date: str,
    license_code: str,
    doi: str | None,
    key_hint: str,
) -> dict[str, Any]:
    clean_title = scrub_layer1_text_es(title).strip() or publisher
    clean_authors = [a for a in (scrub_layer1_text_es(x).strip() for x in authors) if a] or [publisher]
    year = snapshot_date[:4] if len(snapshot_date) >= 4 else "2026"
    lic_code = str(license_code or "CC-BY-4.0").strip() or "CC-BY-4.0"
    lic_url = _license_url_for_code_api(lic_code)
    bare_doi = _extract_bare_doi_api(doi)
    doi_url = f"https://doi.org/{bare_doi}" if bare_doi else None

    author_apa = ", ".join(clean_authors)
    apa = f"{author_apa} ({year}). {clean_title}. {publisher}. {url}" + (f" {doi_url}" if doi_url else "")

    slug_key = re.sub(r"[^a-z0-9]+", "_", str(key_hint or "portal").lower()).strip("_")[:48] or "portal"
    bib_key = f"datos_bo_{slug_key}_{year}"
    esc = lambda s: " ".join(str(s or "").split()).replace("{", "(").replace("}", ")")
    author_bib = " and ".join(f"{{{esc(a)}}}" for a in clean_authors)
    bib_lines = [
        f"@misc{{{bib_key},",
        f"  author       = {{{author_bib}}},",
        f"  title        = {{{{{esc(clean_title)}}}}},",
        f"  year         = {{{year}}},",
        f"  publisher    = {{{esc(publisher)}}},",
        f"  howpublished = {{\\url{{{url}}}}},",
        f"  url          = {{{url}}},",
    ]
    if bare_doi:
        bib_lines.append(f"  doi          = {{{bare_doi}}},")
    bib_lines.append(f"  note         = {{Licencia: {esc(lic_code)} ({lic_url}); captura: {snapshot_date}}}")
    bib_lines.append("}")

    return {
        "title": clean_title,
        "authors": clean_authors,
        "publisher": publisher,
        "year": year,
        "date": snapshot_date,
        "url": url,
        "doi": bare_doi,
        "doi_url": doi_url,
        "license": lic_code,
        "license_url": lic_url,
        "apa": apa,
        "bibtex": "\n".join(bib_lines),
    }


def generate_agent_discovery_artifacts(
    export_dir: Path,
    public_dir: Path,
    portal_config: dict[str, Any],
    *,
    attributions_index: dict[str, Any] | None = None,
    clock: str | None = None,
) -> dict[str, Any]:
    """Generate /.well-known/agent-skills.json, /.well-known/ard.json, static /api/*.json endpoints, and robots.txt."""
    base_url = normalize_catalog_url(str(portal_config.get("catalog_url") or DEFAULT_CATALOG_URL))
    site_title = scrub_layer1_text_es(str(portal_config.get("site_title") or "Datos Bolivia")).strip() or "Datos Bolivia"
    site_subtitle = scrub_layer1_text_es(
        str(
            portal_config.get("site_subtitle")
            or "Portal abierto de datos públicos, estadísticas verificadas y documentación estructurada de Bolivia."
        )
    )
    mcp_url_raw = str(portal_config.get("mcp_url") or "").strip()
    mcp_url = mcp_url_raw if _is_safe_https_url(mcp_url_raw) else None
    doi_url = str(portal_config.get("doi_url") or "https://doi.org/10.5281/zenodo.22986311").strip()
    portal_doi = _extract_bare_doi_api(doi_url)
    repo_url_raw = str(portal_config.get("repository_url") or "https://github.com/andres-chirinos/datos-bo").strip().rstrip("/")

    manifest_path = public_dir / "catalog_manifest.json"
    if not manifest_path.is_file():
        manifest_path = export_dir / "catalog_manifest.json"
    manifest = json.loads(manifest_path.read_text(encoding="utf-8")) if manifest_path.is_file() else {}
    generated_at = str(clock or manifest.get("generated_at") or "")
    snapshot_date = generated_at[:10] if len(generated_at) >= 10 else "2026-12-30"

    bundles = _read_ndjson(export_dir / "tables" / "bundle_summaries.ndjson")
    nodes = _read_ndjson(export_dir / "tables" / "catalog_nodes.ndjson")
    variables = _read_ndjson(export_dir / "tables" / "catalog_variables.ndjson")

    if attributions_index is None:
        attr_path = public_dir / "attributions_index.json"
        attributions_index = json.loads(attr_path.read_text(encoding="utf-8")) if attr_path.is_file() else {}
    attrs_by_bundle = attributions_index.get("by_bundle") if isinstance(attributions_index, dict) else {}
    attrs_by_node = attributions_index.get("by_node") if isinstance(attributions_index, dict) else {}

    usage_path = public_dir / "usage_metrics.json"
    usage_metrics = json.loads(usage_path.read_text(encoding="utf-8")) if usage_path.is_file() else None
    vq_path = public_dir / "volume_quality_index.json"
    volume_quality = json.loads(vq_path.read_text(encoding="utf-8")) if vq_path.is_file() else None
    vq_by_bundle = (volume_quality or {}).get("by_bundle") if isinstance(volume_quality, dict) else {}

    vp_path = public_dir / "view_previews.json"
    if not vp_path.is_file():
        vp_path = export_dir / "view_previews.json"
    view_previews_raw = json.loads(vp_path.read_text(encoding="utf-8")) if vp_path.is_file() else {}
    view_previews_items = (
        view_previews_raw.get("items") if isinstance(view_previews_raw.get("items"), dict) else {}
    )

    counts_by_type: dict[str, int] = {}
    nodes_by_bundle: dict[str, list[dict[str, Any]]] = {}
    bundles_by_slug: dict[str, dict[str, Any]] = {}
    for b in bundles:
        bslug = str(b.get("bundle_slug") or "").strip()
        if bslug:
            bundles_by_slug[bslug] = b
    for n in nodes:
        t = str(n.get("okf_type") or "Concept")
        counts_by_type[t] = counts_by_type.get(t, 0) + 1
        nodes_by_bundle.setdefault(str(n.get("bundle_slug") or ""), []).append(n)

    # 1. Static /api/ directory
    api_dir = public_dir / "api"
    api_dir.mkdir(parents=True, exist_ok=True)

    api_bundles_items: list[dict[str, Any]] = []
    for b in sorted(bundles, key=lambda x: str(x.get("bundle_slug") or "")):
        slug = str(b.get("bundle_slug") or "").strip()
        if not slug:
            continue
        enc_slug = urllib.parse.quote(slug, safe="")
        b_nodes = nodes_by_bundle.get(slug, [])
        b_type_counts: dict[str, int] = {}
        for bn in b_nodes:
            bt = str(bn.get("okf_type") or "Concept")
            b_type_counts[bt] = b_type_counts.get(bt, 0) + 1
        b_attrs = [
            {
                "name": scrub_layer1_text_es(str(a.get("name") or "")),
                "role": str(a.get("role") or "publisher"),
                **({"uri": str(a["uri"])} if a.get("uri") else {}),
            }
            for a in (attrs_by_bundle.get(slug) or [])
            if isinstance(a, dict) and a.get("name")
        ]
        b_vq = vq_by_bundle.get(slug) if isinstance(vq_by_bundle, dict) else None
        b_title = scrub_layer1_text_es(str(b.get("title") or slug)) or slug
        b_lic = str(b.get("license") or "CC-BY-4.0")
        b_url = f"{base_url}/paquetes/{enc_slug}"
        b_authors = [a["name"] for a in b_attrs if a.get("name")] or [site_title]
        b_citation = _build_structured_citation(
            title=b_title,
            authors=b_authors,
            publisher=site_title,
            url=b_url,
            snapshot_date=snapshot_date,
            license_code=b_lic,
            doi=str(b.get("doi") or "").strip() or portal_doi,
            key_hint=slug,
        )
        api_bundles_items.append(
            {
                "bundle_slug": slug,
                "title": b_title,
                "description": scrub_layer1_text_es(str(b.get("description") or "")),
                "license": b_lic,
                "concept_count": int(b.get("concept_count") or len(b_nodes)),
                "variable_count": int(b.get("variable_count") or 0),
                "counts_by_type": dict(sorted(b_type_counts.items())),
                "url": b_url,
                "markdown_url": f"{base_url}/paquetes/{enc_slug}.md",
                "repo_url": b.get("repo_url") or None,
                "dashboard_url": b.get("dashboard_url") or None,
                "attributions": b_attrs,
                "volume_quality": b_vq,
                "citation": b_citation,
            }
        )

    # 1b. Precomputed editorial charts index (/api/charts.json)
    api_charts_items: list[dict[str, Any]] = []
    for vn in sorted(
        (n for n in nodes if str(n.get("okf_type") or "") == "View"),
        key=lambda x: str(x.get("node_key") or ""),
    ):
        nk = str(vn.get("node_key") or "").strip()
        bslug = str(vn.get("bundle_slug") or "").strip()
        if not nk or not bslug:
            continue
        b_row = bundles_by_slug.get(bslug) or {}
        b_title = scrub_layer1_text_es(str(b_row.get("title") or bslug)) or bslug
        b_lic = str(b_row.get("license") or "CC-BY-4.0")
        c_title = scrub_layer1_text_es(str(vn.get("title") or nk)) or nk
        c_summary = scrub_layer1_text_es(str(vn.get("summary") or ""))
        c_route = canonical_node_route_path(vn)
        c_url = f"{base_url}{c_route}"
        c_md_url = f"{c_url}.md"
        raw_tags = [t.strip() for t in str(vn.get("tags_pipe") or "").split("|") if t.strip()]
        clean_tags = [scrub_layer1_text_es(t) for t in raw_tags if scrub_layer1_text_es(t)]
        topic = clean_tags[0] if clean_tags else b_title
        vp_entry = view_previews_items.get(nk) if isinstance(view_previews_items.get(nk), dict) else {}
        data_file = f"packs/views-{bslug}.json"
        node_attrs = (attrs_by_node.get(nk) or {}).get("attributions") or attrs_by_bundle.get(bslug) or []
        c_authors = [
            scrub_layer1_text_es(str(a.get("name") or ""))
            for a in node_attrs
            if isinstance(a, dict) and a.get("name")
        ] or [site_title]
        c_citation = _build_structured_citation(
            title=c_title,
            authors=c_authors,
            publisher=site_title,
            url=c_url,
            snapshot_date=snapshot_date,
            license_code=b_lic,
            doi=str(b_row.get("doi") or "").strip() or portal_doi,
            key_hint=nk,
        )
        concept_id = str(vn.get("concept_id") or "").strip("/")
        api_charts_items.append(
            {
                "id": nk,
                "slug": f"{bslug}/{concept_id}" if concept_id else nk,
                "title": c_title,
                "summary": c_summary,
                "bundle_slug": bslug,
                "bundle_title": b_title,
                "topic": topic,
                "tags": clean_tags,
                "chart_kind": vp_entry.get("chart_kind") or None,
                "unit": vp_entry.get("unit") or None,
                "map_level": vp_entry.get("map_level") or None,
                "status": vp_entry.get("status") or "ready",
                "url": c_url,
                "markdown_url": c_md_url,
                "data_file": data_file,
                "data_url": f"{base_url}/{data_file}",
                "citation": c_citation,
            }
        )

    portal_citation = _build_structured_citation(
        title=site_title,
        authors=[site_title],
        publisher=site_title,
        url=f"{base_url}/",
        snapshot_date=snapshot_date,
        license_code="CC-BY-4.0",
        doi=portal_doi,
        key_hint="portal",
    )

    api_index_payload: dict[str, Any] = {
        "schema_version": SCHEMA_VERSION,
        "name": site_title,
        "description": site_subtitle,
        "catalog_url": base_url,
        "generated_at": generated_at,
        "citation": portal_citation,
        "counts": {
            "bundles": len(api_bundles_items),
            "nodes": len(nodes),
            "views": counts_by_type.get("View", 0),
            "charts": len(api_charts_items),
            "datasets": counts_by_type.get("Dataset", 0),
            "variables": len(variables),
        },
        "endpoints": {
            "index": f"{base_url}/api/index.json",
            "bundles": f"{base_url}/api/bundles.json",
            "charts": f"{base_url}/api/charts.json",
            "stats": f"{base_url}/api/stats.json",
            "catalog_manifest": f"{base_url}/catalog_manifest.json",
            "join_graph": f"{base_url}/join_graph.json",
            "view_previews": f"{base_url}/view_previews.json",
            "llms_txt": f"{base_url}/llms.txt",
            "llms_full_txt": f"{base_url}/llms-full.txt",
            "odkn_manifest": f"{base_url}/.well-known/odkn.json",
            "agent_skills": f"{base_url}/.well-known/agent-skills.json",
            "ard": f"{base_url}/.well-known/ard.json",
            "sitemap_index": f"{base_url}/sitemap_index.xml",
            **({"mcp_server": mcp_url} if mcp_url else {}),
        },
    }

    api_bundles_payload: dict[str, Any] = {
        "schema_version": SCHEMA_VERSION,
        "catalog_url": base_url,
        "generated_at": generated_at,
        "total": len(api_bundles_items),
        "bundles": api_bundles_items,
    }

    api_charts_payload: dict[str, Any] = {
        "schema_version": SCHEMA_VERSION,
        "catalog_url": base_url,
        "generated_at": generated_at,
        "total": len(api_charts_items),
        "charts": api_charts_items,
    }

    api_stats_payload: dict[str, Any] = {
        "schema_version": SCHEMA_VERSION,
        "catalog_url": base_url,
        "generated_at": generated_at,
        "catalog": {
            "bundles": len(api_bundles_items),
            "nodes": len(nodes),
            "charts": len(api_charts_items),
            "variables": len(variables),
            "counts_by_type": dict(sorted(counts_by_type.items())),
        },
        "usage_metrics": usage_metrics.get("summary") if isinstance(usage_metrics, dict) else None,
        "usage_snapshot_date": usage_metrics.get("snapshot_date") if isinstance(usage_metrics, dict) else None,
        "volume_quality": volume_quality.get("totals") if isinstance(volume_quality, dict) else None,
    }

    (api_dir / "index.json").write_text(
        json.dumps(api_index_payload, ensure_ascii=False, indent=2, allow_nan=False, sort_keys=True) + "\n",
        encoding="utf-8",
    )
    (api_dir / "bundles.json").write_text(
        json.dumps(api_bundles_payload, ensure_ascii=False, indent=2, allow_nan=False, sort_keys=True) + "\n",
        encoding="utf-8",
    )
    (api_dir / "charts.json").write_text(
        json.dumps(api_charts_payload, ensure_ascii=False, indent=2, allow_nan=False, sort_keys=True) + "\n",
        encoding="utf-8",
    )
    (api_dir / "stats.json").write_text(
        json.dumps(api_stats_payload, ensure_ascii=False, indent=2, allow_nan=False, sort_keys=True) + "\n",
        encoding="utf-8",
    )

    # 2. /.well-known/agent-skills.json
    well_known_dir = public_dir / ".well-known"
    well_known_dir.mkdir(parents=True, exist_ok=True)
    agent_skills_payload: dict[str, Any] = {
        "schema_version": "1.0.0",
        "name": site_title,
        "description": site_subtitle,
        "catalog_url": base_url,
        "generated_at": generated_at,
        "content_signal": {
            "ai_train": True,
            "search": True,
            "ai_input": True,
        },
        "citations": {
            "doi": portal_doi,
            "doi_url": doi_url,
            "citation_cff": f"{repo_url_raw}/blob/main/CITATION.cff",
            "html_meta_standards": ["Highwire Press (citation_*)", "Dublin Core (DC.*)"],
            "markdown_formats": ["APA", "BibTeX"],
            "license": "CC-BY-4.0",
            "license_url": "https://creativecommons.org/licenses/by/4.0/",
        },
        "discovery": {
            "llms_txt": f"{base_url}/llms.txt",
            "llms_full_txt": f"{base_url}/llms-full.txt",
            "odkn_manifest": f"{base_url}/.well-known/odkn.json",
            "ard": f"{base_url}/.well-known/ard.json",
            "catalog_manifest": f"{base_url}/catalog_manifest.json",
            "sitemap_index": f"{base_url}/sitemap_index.xml",
            "robots_txt": f"{base_url}/robots.txt",
            **({"mcp_server": mcp_url} if mcp_url else {}),
        },
        "markdown_mirrors": {
            "enabled": True,
            "media_type": "text/markdown",
            "link_relation": "alternate",
            "includes_citation_block": True,
            "routes": {
                "home": f"{base_url}/index.md",
                "sections": [
                    f"{base_url}/catalogo.md",
                    f"{base_url}/graficas.md",
                    f"{base_url}/tableros.md",
                    f"{base_url}/acerca.md",
                    f"{base_url}/documentacion.md",
                ],
                "bundle_template": f"{base_url}/paquetes/{{slug}}.md",
                "concept_template": f"{base_url}/paquetes/{{slug}}/{{path}}.md",
            },
        },
        "api_endpoints": {
            "index": f"{base_url}/api/index.json",
            "bundles": f"{base_url}/api/bundles.json",
            "charts": f"{base_url}/api/charts.json",
            "stats": f"{base_url}/api/stats.json",
        },
        "webmcp": {
            "api": "document.modelContext",
            "offline_capable": True,
            "declarative_forms": ["buscar_catalogo_datos_bo"],
            "tools": [
                {
                    "name": "catalog_search",
                    "description": "Search packages, datasets, charts, variables, and concepts in Datos Bolivia offline.",
                    "parameters": ["query", "type", "bundle_slug", "limit"],
                },
                {
                    "name": "catalog_get_concept",
                    "description": "Retrieve detailed structured metadata, distributions, and provenance for a concept node_key.",
                    "parameters": ["node_key"],
                },
                {
                    "name": "catalog_discover_variables",
                    "description": "Search statistical variables and schema fields across all federated public data packages.",
                    "parameters": ["query", "bundle_slug", "limit"],
                },
                {
                    "name": "catalog_joinable",
                    "description": "Discover datasets joinable via official Bolivian territorial or institutional classifications.",
                    "parameters": ["bundle_slug", "classification", "limit"],
                },
                {
                    "name": "catalog_join_sql",
                    "description": "Generate a deterministic SQL join template linking two catalog datasets across a shared classification.",
                    "parameters": ["left_node_key", "right_node_key", "classification"],
                },
                {
                    "name": "catalog_get_preview",
                    "description": "Retrieve a compact tabular preview (columns and sample rows) for an open dataset.",
                    "parameters": ["node_key", "limit"],
                },
                {
                    "name": "list_charts",
                    "description": "List precomputed editorial charts and maps with topic, bundle, canonical URL, and data file path.",
                    "parameters": ["query", "bundle_slug", "chart_kind", "limit"],
                },
                {
                    "name": "get_chart_data",
                    "description": "Retrieve precomputed chart series, bars, or map points directly from static JSON packs.",
                    "parameters": ["view_key"],
                },
                {
                    "name": "get_citation",
                    "description": "Generate APA, BibTeX, and provenance citation metadata for the portal, a package, a chart, or a concept.",
                    "parameters": ["target", "format"],
                },
            ],
        },
        "skills": [
            {
                "id": "catalog-search",
                "name": "Búsqueda en el catálogo público de Bolivia",
                "description": "Consultar paquetes, conjuntos de datos, gráficas y conceptos mediante la API estática o WebMCP offline.",
                "entrypoint": f"{base_url}/api/bundles.json",
            },
            {
                "id": "precomputed-charts",
                "name": "Gráficas y mapas precalculados",
                "description": "Listar y consumir series históricas, rankings y mapas territoriales precalculados en formato JSON.",
                "entrypoint": f"{base_url}/api/charts.json",
            },
            {
                "id": "markdown-navigation",
                "name": "Navegación Markdown sin HTML",
                "description": "Leer espejos Markdown limpios con bloques de citación APA y BibTeX a través de llms.txt o rel=alternate.",
                "entrypoint": f"{base_url}/llms.txt",
            },
            {
                "id": "academic-citations",
                "name": "Citación académica y procedencia verificada",
                "description": "Extraer citas APA, BibTeX, DOI y licencias CC-BY-4.0 desde API estática, espejos .md o metadatos citation_*.",
                "entrypoint": f"{base_url}/api/index.json",
            },
            {
                "id": "catalog-statistics",
                "name": "Métricas y cobertura del catálogo",
                "description": "Consultar totales de paquetes, recursos por tipo, cobertura verificada y estadísticas de uso.",
                "entrypoint": f"{base_url}/api/stats.json",
            },
        ],
    }
    (well_known_dir / "agent-skills.json").write_text(
        json.dumps(agent_skills_payload, ensure_ascii=False, indent=2, allow_nan=False, sort_keys=True) + "\n",
        encoding="utf-8",
    )

    # 2b. /.well-known/ard.json (Agentic Resource Discovery v0.91)
    ard_payload: dict[str, Any] = {
        "version": "0.91",
        "entries": [
            {
                "identifier": "urn:air:andreschirinos.com:datos-bo:portal",
                "displayName": site_title,
                "type": "website",
                "url": f"{base_url}/",
            },
            {
                "identifier": "urn:air:andreschirinos.com:datos-bo:catalog",
                "displayName": f"Catálogo de Datos Públicos — {site_title}",
                "type": "catalog",
                "url": f"{base_url}/catalogo",
            },
            {
                "identifier": "urn:air:andreschirinos.com:datos-bo:charts",
                "displayName": f"Gráficas Precalculadas — {site_title}",
                "type": "collection",
                "url": f"{base_url}/graficas",
            },
            {
                "identifier": "urn:air:andreschirinos.com:datos-bo:llms-txt",
                "displayName": f"Índice compacto para agentes (llms.txt) — {site_title}",
                "type": "llms-txt",
                "url": f"{base_url}/llms.txt",
            },
            {
                "identifier": "urn:air:andreschirinos.com:datos-bo:agent-skills",
                "displayName": f"Capacidades y herramientas WebMCP (9 offline) — {site_title}",
                "type": "agent-skills",
                "url": f"{base_url}/.well-known/agent-skills.json",
            },
            {
                "identifier": "urn:air:andreschirinos.com:datos-bo:api-index",
                "displayName": f"API estática JSON — {site_title}",
                "type": "api",
                "url": f"{base_url}/api/index.json",
            },
            {
                "identifier": "urn:air:andreschirinos.com:datos-bo:api-charts",
                "displayName": f"API estática de gráficas precalculadas — {site_title}",
                "type": "api",
                "url": f"{base_url}/api/charts.json",
            },
        ],
    }
    (well_known_dir / "ard.json").write_text(
        json.dumps(ard_payload, ensure_ascii=False, indent=2, allow_nan=False, sort_keys=True) + "\n",
        encoding="utf-8",
    )

    # 3. robots.txt
    (public_dir / "robots.txt").write_text(build_robots_txt(base_url), encoding="utf-8")

    return {
        "bundles": len(api_bundles_items),
        "charts": len(api_charts_items),
        "nodes": len(nodes),
        "agent_skills": str(well_known_dir / "agent-skills.json"),
        "ard": str(well_known_dir / "ard.json"),
        "api_dir": str(api_dir),
    }


def publish_to_public(
    export_dir: Path,
    public_dir: Path,
    federation_status: dict[str, Any],
    view_previews: dict[str, Any],
    attributions_index: dict[str, Any],
    join_graph: dict[str, Any] | None = None,
    portal_config: dict[str, Any] | None = None,
) -> None:
    public_dir.mkdir(parents=True, exist_ok=True)
    # Clean previously generated catalog artifacts while keeping any static user icons/assets intact
    for rel in (
        ".nojekyll",
        ".well-known",
        "api",
        "robots.txt",
        "catalog_manifest.json",
        "catalog.jsonld",
        "doc_labels_index.json",
        "llms.txt",
        "llms-full.txt",
        "federation_status.json",
        "view_previews.json",
        "attributions_index.json",
        "join_graph.json",
        "logos",
        "dashboards",
        "geo",
        "portal.config.json",
        "theme.css",
        "tables",
        "packs",
    ):
        target = public_dir / rel
        if target.is_symlink():
            target.unlink()
        elif target.is_dir():
            shutil.rmtree(target)
        elif target.exists():
            target.unlink()

    shutil.copy2(export_dir / "catalog_manifest.json", public_dir / "catalog_manifest.json")
    shutil.copytree(export_dir / "tables", public_dir / "tables")
    shutil.copytree(export_dir / "packs", public_dir / "packs")

    src_doc_labels = export_dir / "doc_labels_index.json"
    if src_doc_labels.is_file():
        shutil.copy2(src_doc_labels, public_dir / "doc_labels_index.json")
    else:
        doc_labels_idx = build_doc_labels_index(public_dir)
        (public_dir / "doc_labels_index.json").write_text(
            json.dumps(doc_labels_idx, ensure_ascii=False, separators=(",", ":"), allow_nan=False, sort_keys=True)
            + "\n",
            encoding="utf-8",
        )

    # Flatten discovery/* to web root so /.well-known/odkn.json relative links resolve cleanly
    disc = export_dir / "discovery"
    if (disc / ".well-known").is_dir():
        shutil.copytree(disc / ".well-known", public_dir / ".well-known")
    for fname in ("catalog.jsonld", "llms.txt", "llms-full.txt"):
        src_f = disc / fname
        if src_f.is_file():
            shutil.copy2(src_f, public_dir / fname)

    # Copy fork-owned config, theme, logos, dashboard thumbnails & Bolivia cartography
    cfg_path = REPO_ROOT / "config" / "portal.config.json"
    shutil.copy2(cfg_path, public_dir / "portal.config.json")
    shutil.copy2(REPO_ROOT / "config" / "theme.css", public_dir / "theme.css")
    logos_dir = REPO_ROOT / "config" / "logos"
    if logos_dir.is_dir():
        shutil.copytree(logos_dir, public_dir / "logos")
    dashboards_dir = REPO_ROOT / "config" / "dashboards"
    if dashboards_dir.is_dir():
        shutil.copytree(dashboards_dir, public_dir / "dashboards")
    geo_src_dir = REPO_ROOT / "scripts" / "data"
    if geo_src_dir.is_dir():
        geo_files = [
            geo_src_dir / fname
            for fname in ("bolivia_departamentos.json", "bolivia_municipios.json")
            if (geo_src_dir / fname).is_file()
        ]
        if geo_files:
            geo_dst = public_dir / "geo"
            geo_dst.mkdir(parents=True, exist_ok=True)
            for gf in geo_files:
                shutil.copy2(gf, geo_dst / gf.name)

    (public_dir / "federation_status.json").write_text(
        json.dumps(federation_status, ensure_ascii=False, separators=(",", ":"), allow_nan=False, sort_keys=True) + "\n",
        encoding="utf-8",
    )
    (public_dir / "view_previews.json").write_text(
        json.dumps(view_previews, ensure_ascii=False, separators=(",", ":"), allow_nan=False, sort_keys=True) + "\n",
        encoding="utf-8",
    )
    (public_dir / "attributions_index.json").write_text(
        json.dumps(attributions_index, ensure_ascii=False, separators=(",", ":"), allow_nan=False, sort_keys=True) + "\n",
        encoding="utf-8",
    )
    if join_graph is not None:
        (public_dir / "join_graph.json").write_text(
            json.dumps(join_graph, ensure_ascii=False, separators=(",", ":"), allow_nan=False, sort_keys=True) + "\n",
            encoding="utf-8",
        )
    resolved_cfg = (
        portal_config
        if portal_config is not None
        else (json.loads(cfg_path.read_text(encoding="utf-8")) if cfg_path.is_file() else {})
    )
    rewrite_llms_txt(export_dir, public_dir, resolved_cfg)
    generate_agent_discovery_artifacts(
        export_dir,
        public_dir,
        resolved_cfg,
        attributions_index=attributions_index,
        clock=federation_status.get("generated_at"),
    )
    (public_dir / ".nojekyll").write_text("", encoding="utf-8")


def main() -> int:
    parser = argparse.ArgumentParser(description="Build ODKN static catalog artifacts for catalogo-datamesh.")
    parser.add_argument("--bundles-config", type=Path, default=REPO_ROOT / "bundles.yaml")
    parser.add_argument("--public-dir", type=Path, default=REPO_ROOT / "web" / "public")
    parser.add_argument("--build-dir", type=Path, default=REPO_ROOT / ".build")
    parser.add_argument("--local-only", action="store_true", help="Skip fetching active external repos.")
    parser.add_argument("--min-trust", default="discovery")
    parser.add_argument("--max-tlp", default="TLP:CLEAR")
    parser.add_argument(
        "--acknowledge-static-exposure",
        action="store_true",
        help="Required when --max-tlp TLP:GREEN to acknowledge publishing TLP:GREEN discovery metadata in static artifacts.",
    )
    parser.add_argument("--now", default=None, help="Explicit RFC 3339 UTC timestamp.")
    parser.add_argument("--python", dest="python_bin", default=None, help="Python interpreter with odkn installed.")
    args = parser.parse_args()

    cfg = yaml.safe_load(args.bundles_config.read_text(encoding="utf-8")) or {}
    local_dir = REPO_ROOT / str(cfg.get("local_dir") or "knowledge/bundles")
    external_entries: list[dict[str, Any]] = list(cfg.get("external") or [])

    build_dir: Path = args.build_dir
    staging_dir = build_dir / "staging"
    export_dir = build_dir / "export"
    audit_report = build_dir / "audit-report.json"

    if staging_dir.exists():
        shutil.rmtree(staging_dir)
    (staging_dir / "bundles").mkdir(parents=True, exist_ok=True)

    bundle_dirs: list[Path] = []
    bundle_slugs: list[str] = []
    bundle_dirs_by_slug: dict[str, Path] = {}
    local_ids: list[str] = []
    for b in sorted(p for p in local_dir.iterdir() if p.is_dir() and (p / "index.md").is_file()):
        slug = _derive_local_bundle_slug(b)
        if slug in bundle_dirs_by_slug:
            raise RuntimeError(f"bundle slug collision among local bundles: {slug!r}")
        bundle_dirs.append(b)
        bundle_slugs.append(slug)
        bundle_dirs_by_slug[slug] = b
        local_ids.append(b.name)

    active_external: list[dict[str, Any]] = []
    pending_external: list[dict[str, Any]] = []
    external_fallback_attrs: dict[str, list[dict[str, str]]] = {}
    for ext in external_entries:
        status = str(ext.get("status") or "pending").strip().lower()
        if status == "active":
            ext_id = str(ext["id"]).strip()
            if not _BUNDLE_SLUG_RE.fullmatch(ext_id):
                raise RuntimeError(f"invalid external bundle id {ext_id!r}; expected ^[a-z0-9][a-z0-9_-]{{0,62}}$")
            if not args.local_only:
                if ext_id in bundle_dirs_by_slug:
                    raise RuntimeError(f"bundle slug collision between local and external bundle: {ext_id!r}")
                ext_dir = fetch_external_bundle(ext, staging_dir)
                bundle_dirs.append(ext_dir)
                bundle_slugs.append(ext_id)
                bundle_dirs_by_slug[ext_id] = ext_dir
                raw_ext_attrs = ext.get("attributions")
                if isinstance(raw_ext_attrs, list):
                    parsed_ext_attrs: list[dict[str, str]] = []
                    for entry in raw_ext_attrs:
                        if not isinstance(entry, dict):
                            continue
                        name = str(entry.get("name") or "").strip()
                        role = str(entry.get("role") or "curator").strip().lower()
                        if not name:
                            continue
                        item: dict[str, str] = {"name": name, "role": role}
                        uri = str(entry.get("uri") or "").strip()
                        if uri and _is_safe_http_uri(uri):
                            item["uri"] = uri
                        parsed_ext_attrs.append(item)
                    if parsed_ext_attrs:
                        external_fallback_attrs[ext_id] = parsed_ext_attrs
            act_entry: dict[str, Any] = {
                "id": ext_id,
                "title": ext.get("title") or ext_id,
                "repo": ext["repo"],
                "sha": ext.get("sha", ""),
                "subpath": ext.get("subpath", ""),
                "status": "active",
            }
            norm_du = normalize_dashboard_url_https(str(ext.get("dashboard_url") or ""))
            if norm_du:
                act_entry["dashboard_url"] = norm_du
            for opt_k in ("dashboard_title", "dashboard_preview", "expanded_bundle_slug", "related_bundle_slug"):
                if ext.get(opt_k):
                    act_entry[opt_k] = ext[opt_k]
            active_external.append(act_entry)
        else:
            pend_entry: dict[str, Any] = {
                "id": ext["id"],
                "title": ext.get("title") or ext["id"],
                "repo": ext["repo"],
                "subpath": ext.get("subpath", ""),
                "status": "pending",
                "notes": ext.get("notes", ""),
            }
            norm_pdu = normalize_dashboard_url_https(str(ext.get("dashboard_url") or ""))
            if norm_pdu:
                pend_entry["dashboard_url"] = norm_pdu
            for opt_k in ("dashboard_title", "dashboard_preview"):
                if ext.get(opt_k):
                    pend_entry[opt_k] = ext[opt_k]
            pending_external.append(pend_entry)

    odkn_cmd = resolve_odkn_cmd(args.python_bin)
    env = dict(os.environ)

    # 1. Per-bundle fail-closed pre-flight validation
    preflight = preflight_validate(odkn_cmd, bundle_dirs, env, bundle_slugs=bundle_slugs)

    # 2. Compile via odkn catalog export (pinning explicit bundle slugs so external subpaths like `odkn` use their id)
    clock = resolve_clock(args.now)
    slug_args: list[str] = []
    for slug in bundle_slugs:
        slug_args.extend(["--bundle-slug", slug])
    export_cmd = [
        *odkn_cmd,
        "catalog",
        "export",
        *[str(b) for b in bundle_dirs],
        *slug_args,
        "--min-trust",
        args.min_trust,
        "--max-tlp",
        args.max_tlp,
        *(["--acknowledge-static-exposure"] if args.acknowledge_static_exposure else []),
        "--no-default-trust-config",
        "--now",
        clock,
        "--audit-report",
        str(audit_report),
        "-o",
        str(export_dir),
        "--json",
    ]
    proc = subprocess.run(export_cmd, capture_output=True, text=True, env=env, check=False)
    if proc.returncode != 0:
        sys.stderr.write(proc.stderr or proc.stdout)
        return proc.returncode

    report = json.loads(proc.stdout)
    federation_status = {
        "generated_at": clock,
        "local_only": bool(args.local_only),
        "local_bundles": local_ids,
        "active_external": active_external,
        "pending_external": pending_external,
        "preflight_summary": preflight,
    }
    shared_loader = _TabularSourceLoader(
        export_dir,
        bundle_dirs,
        local_only=bool(args.local_only),
        bundle_dirs_by_slug=bundle_dirs_by_slug,
    )
    view_previews = precompute_view_previews(
        export_dir,
        bundle_dirs,
        local_only=bool(args.local_only),
        clock=clock,
        loader=shared_loader,
    )
    attributions_index = precompute_attributions_and_quality_index(
        export_dir,
        clock=clock,
        bundle_dirs_by_slug=bundle_dirs_by_slug,
        fallback_attrs_by_bundle=external_fallback_attrs,
    )
    precompute_owid_view_packs(
        export_dir,
        bundle_dirs,
        local_only=bool(args.local_only),
        clock=clock,
        loader=shared_loader,
        attributions_index=attributions_index,
    )
    join_graph = precompute_join_graph(
        export_dir,
        clock=clock,
        bundle_dirs=bundle_dirs,
        local_only=bool(args.local_only),
        loader=shared_loader,
    )
    portal_cfg_path = REPO_ROOT / "config" / "portal.config.json"
    portal_config = (
        json.loads(portal_cfg_path.read_text(encoding="utf-8"))
        if portal_cfg_path.is_file()
        else {}
    )
    enrich_bundles_and_docs(
        export_dir,
        bundle_dirs_by_slug=bundle_dirs_by_slug,
        bundles_cfg=cfg,
        portal_config=portal_config,
        attributions_index=attributions_index,
        join_graph=join_graph,
        view_previews=view_previews,
        loader=shared_loader,
        repo_root=REPO_ROOT,
    )
    publish_to_public(
        export_dir,
        args.public_dir,
        federation_status,
        view_previews,
        attributions_index,
        join_graph=join_graph,
        portal_config=portal_config,
    )
    print(json.dumps(report, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
