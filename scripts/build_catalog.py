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
)

SHA40_RE = re.compile(r"^[0-9a-f]{40}$")
SCHEMA_VERSION = "1.0.0"
MAX_JOIN_GRAPH_PAIRS = 1500
DEFAULT_REMOTE_MAX_BYTES = 64 * 1024 * 1024  # 64 MiB per remote tabular asset (admits cartera-creditos 46.7 MB)
DEFAULT_REMOTE_TIMEOUT = 25.0
MAX_PARQUET_SCAN_ROWS = 600_000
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
    table_specs: list[tuple[list[str], list[dict[str, str]], dict[str, Any], bool]],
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
        for aliases, rows, doc, all_varchar in table_specs:
            clean_aliases = [a for a in aliases if a and a not in registered]
            if not clean_aliases:
                continue
            primary = clean_aliases[0]
            q_primary = '"' + primary.replace('"', '""') + '"'
            if not rows:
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
                con.sql(
                    f"CREATE OR REPLACE TABLE {q_primary} AS "
                    f"SELECT {projections} FROM read_csv('{escaped_path}', header=true, all_varchar=true, quote='\"', escape='\"')"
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


def precompute_view_previews(
    export_dir: Path,
    bundle_dirs: list[Path],
    *,
    local_only: bool,
    clock: str,
    loader: _TabularSourceLoader | None = None,
) -> dict[str, Any]:
    """Pre-process real chart data for published `type: View` cards on Inicio (0 KB WASM).

    Executes single-table AND multi-table cross-dataset CTE Views with DuckDB when available,
    admitting local CSV/Parquet assets and public L0 HTTPS distributions (when not --local-only),
    and emits compact SVG-ready payloads for line, area, map, scatter, donut, bar, and hbar charts.
    """
    nodes = _read_ndjson(export_dir / "tables" / "catalog_nodes.ndjson")
    nodes_by_key = {str(n["node_key"]): n for n in nodes}
    data_loader = loader or _TabularSourceLoader(export_dir, bundle_dirs, local_only=local_only)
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

        base_entry: dict[str, Any] = {
            "view_key": vkey,
            "source_node_key": src_key,
            "source_node_keys": meta["source_node_keys"],
            "chart_kind": chart_kind,
            "x_title": spec["x_title"],
            "y_title": spec["y_title"],
        }
        if cls_key:
            base_entry["classification"] = cls_key

        if not src_node or (right_key and not right_node):
            items[vkey] = {**base_entry, "status": "no_source", "series": [], "bars": []}
            continue

        ref_tables = meta["referenced_tables"]
        non_cw_tables = [t for t in ref_tables if t.lower() not in ("cw_left", "cw_right", "cw", "crosswalk")]
        cw_tables = [t for t in ref_tables if t.lower() in ("cw_left", "cw_right", "cw", "crosswalk")]

        if right_node is None:
            # Single-table view
            preferred_table = non_cw_tables[0] if non_cw_tables else None
            src_rows, origin = data_loader.load_rows(src_node, preferred_table=preferred_table)
            if not src_rows:
                items[vkey] = {**base_entry, "status": origin, "series": [], "bars": []}
                continue

            src_doc = data_loader.get_doc(src_node)
            left_aliases: list[str] = []
            for a in [*non_cw_tables, "dataset", _safe_alias(str(src_node.get("bundle_slug") or ""))]:
                if a and a not in left_aliases:
                    left_aliases.append(a)

            single_specs: list[tuple[list[str], list[dict[str, str]], dict[str, Any], bool]] = [
                (left_aliases, src_rows, src_doc, False)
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
            chart_rows: list[dict[str, Any]] = exec_rows if exec_rows is not None else src_rows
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
            items[vkey] = _finalize_preview_entry(
                base_entry,
                extracted,
                origin=origin,
                size_title=spec["size_title"],
            )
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

        left_rows, left_origin = data_loader.load_rows(src_node, preferred_table=left_pref)
        right_rows, right_origin = data_loader.load_rows(right_node, preferred_table=right_pref)
        if not left_rows or not right_rows:
            missing_status = (
                "restricted"
                if "restricted" in (left_origin, right_origin)
                else "remote_deferred"
            )
            items[vkey] = {**base_entry, "status": missing_status, "series": [], "bars": []}
            continue

        left_aliases = list(dict.fromkeys([*left_tbl_names, l_slug_alias]))
        right_aliases = list(dict.fromkeys([*right_tbl_names, r_slug_alias]))
        table_specs: list[tuple[list[str], list[dict[str, str]], dict[str, Any], bool]] = [
            (left_aliases, left_rows, data_loader.get_doc(src_node), False),
            (right_aliases, right_rows, data_loader.get_doc(right_node), False),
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
                # Fallback: pick any verified string crosswalk linked to cls_key if still unresolved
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
                gen_aliases = [t for t in cw_tables if t not in ("cw_left" if cw_left_key else "", "cw_right" if cw_right_key else "")]
                if not gen_aliases:
                    gen_aliases = ["cw", "crosswalk"]
                table_specs.append((gen_aliases, cw_rows, cw_doc, True))

        exec_rows = _execute_view_sql_duckdb(sql_code, table_specs)
        if exec_rows is None:
            items[vkey] = {**base_entry, "status": "sql_error", "series": [], "bars": []}
            continue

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
        items[vkey] = _finalize_preview_entry(
            base_entry,
            extracted,
            origin=combined_origin,
            size_title=spec["size_title"],
        )

    return {"schema_version": SCHEMA_VERSION, "generated_at": clock, "items": items}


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
            counts[code] = counts.get(code, 0) + 1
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
                ds_rows, _ds_origin = data_loader.load_rows_for_field(
                    owner_node,
                    field_name,
                    preferred_table=resource_name,
                )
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

    owner_keys = sorted({str(v["owner_node_key"]) for v in all_vars if v.get("owner_node_key")})
    pairs: list[dict[str, Any]] = []
    for src_key in owner_keys:
        src_node = nodes_by_key.get(src_key)
        if not src_node or src_node.get("okf_type") == "Crosswalk":
            continue
        for peer in client.joinable(src_key):
            if len(pairs) >= max_pairs:
                break
            tgt_key = str(peer["target_node_key"])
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


def rewrite_llms_txt(
    export_dir: Path,
    public_dir: Path,
    portal_config: dict[str, Any],
) -> None:
    """Regenerate llms.txt and llms-full.txt with absolute URLs, governance filtering, and SHA-256 parity."""
    base_url = str(portal_config.get("catalog_url") or DEFAULT_CATALOG_URL).strip().rstrip("/")
    site_title = str(portal_config.get("site_title") or "Datos Bolivia — Catálogo ODKN").strip()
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

    header_lines = [
        f"# {site_title}",
        "",
        "> Catálogo estático Open Data Knowledge Network (ODKN) de datos públicos de Bolivia.",
        "",
        "## Artefactos e Índices Públicos",
        "",
        f"- [Manifiesto del Catálogo (`catalog_manifest.json`)]({base_url}/catalog_manifest.json)",
        f"- [Nodos y Conceptos (`tables/catalog_nodes.ndjson`)]({base_url}/tables/catalog_nodes.ndjson)",
        f"- [Variables Transversales (`tables/catalog_variables.ndjson`)]({base_url}/tables/catalog_variables.ndjson)",
        f"- [Resumen de Bundles (`tables/bundle_summaries.ndjson`)]({base_url}/tables/bundle_summaries.ndjson)",
        f"- [Grafo de Cruces Semánticos (`join_graph.json`)]({base_url}/join_graph.json)",
        f"- [Métricas Precalculadas de Vistas (`view_previews.json`)]({base_url}/view_previews.json)",
        f"- [Índice de Atribuciones y Calidad (`attributions_index.json`)]({base_url}/attributions_index.json)",
        f"- [Contexto Completo para LLMs (`llms-full.txt`)]({base_url}/llms-full.txt)",
    ]
    if mcp_url:
        header_lines.append(f"- [Servidor MCP Remoto (Streamable HTTP)]({mcp_url})")
    header_lines.append("")

    short_lines = list(header_lines)
    full_lines = list(header_lines)

    for b in sorted(allowed_bundles, key=lambda x: str(x.get("bundle_slug") or "")):
        slug = str(b["bundle_slug"])
        b_title = str(b.get("title") or slug)
        b_desc = str(b.get("description") or "").strip()
        bundle_url = f"{base_url}/#/buscador?bundle={urllib.parse.quote(slug, safe='')}"
        short_lines.append(f"## {b_title} (`{slug}`)")
        if b_desc:
            short_lines.append(f"> {b_desc}")
        short_lines.append(f"- [Explorar bundle en el catálogo]({bundle_url})")

        full_lines.append(f"## {b_title} (`{slug}`)")
        if b_desc:
            full_lines.append(f"> {b_desc}")
        full_lines.append(f"- [Explorar bundle en el catálogo]({bundle_url})")
        full_lines.append("")

        b_nodes = [
            n
            for n in nodes_by_bundle.get(slug, [])
            if is_node_mcp_allowed(n) and str(n.get("bundle_slug") or "") in allowed_bundle_slugs
        ]
        for n in sorted(b_nodes, key=lambda x: str(x.get("node_key") or "")):
            nk = str(n["node_key"])
            title = str(n.get("title") or nk)
            okf_type = str(n.get("okf_type") or "Concept")
            summary = str(n.get("summary") or "").strip()
            concept_url = f"{base_url}/#/concepto/{urllib.parse.quote(nk, safe='')}"
            suffix = f": {summary}" if summary else ""
            short_lines.append(f"- [{title}]({concept_url}) (`{okf_type}`, `{nk}`){suffix}")

            full_lines.append(f"### {title} (`{nk}`)")
            full_lines.append(f"- Tipo: `{okf_type}` · URL: {concept_url}")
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
        short_lines.append("")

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
            json.dumps(manifest, ensure_ascii=False, indent=2, allow_nan=False, sort_keys=True) + "\n",
            encoding="utf-8",
        )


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
        "catalog_manifest.json",
        "catalog.jsonld",
        "llms.txt",
        "llms-full.txt",
        "federation_status.json",
        "view_previews.json",
        "attributions_index.json",
        "join_graph.json",
        "logos",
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

    # Flatten discovery/* to web root so /.well-known/odkn.json relative links resolve cleanly
    disc = export_dir / "discovery"
    if (disc / ".well-known").is_dir():
        shutil.copytree(disc / ".well-known", public_dir / ".well-known")
    for fname in ("catalog.jsonld", "llms.txt", "llms-full.txt"):
        src_f = disc / fname
        if src_f.is_file():
            shutil.copy2(src_f, public_dir / fname)

    # Copy fork-owned config, theme & logos + federation status + precomputed indices + .nojekyll
    cfg_path = REPO_ROOT / "config" / "portal.config.json"
    shutil.copy2(cfg_path, public_dir / "portal.config.json")
    shutil.copy2(REPO_ROOT / "config" / "theme.css", public_dir / "theme.css")
    logos_dir = REPO_ROOT / "config" / "logos"
    if logos_dir.is_dir():
        shutil.copytree(logos_dir, public_dir / "logos")
    (public_dir / "federation_status.json").write_text(
        json.dumps(federation_status, ensure_ascii=False, indent=2, allow_nan=False, sort_keys=True) + "\n",
        encoding="utf-8",
    )
    (public_dir / "view_previews.json").write_text(
        json.dumps(view_previews, ensure_ascii=False, indent=2, allow_nan=False, sort_keys=True) + "\n",
        encoding="utf-8",
    )
    (public_dir / "attributions_index.json").write_text(
        json.dumps(attributions_index, ensure_ascii=False, indent=2, allow_nan=False, sort_keys=True) + "\n",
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
            active_external.append(
                {
                    "id": ext_id,
                    "title": ext.get("title") or ext_id,
                    "repo": ext["repo"],
                    "sha": ext.get("sha", ""),
                    "subpath": ext.get("subpath", ""),
                    "status": "active",
                }
            )
        else:
            pending_external.append(
                {
                    "id": ext["id"],
                    "title": ext.get("title") or ext["id"],
                    "repo": ext["repo"],
                    "subpath": ext.get("subpath", ""),
                    "status": "pending",
                    "notes": ext.get("notes", ""),
                }
            )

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
