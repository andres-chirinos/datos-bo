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
import io
import ipaddress
import json
import math
import os
import re
import shutil
import socket
import subprocess
import sys
import urllib.error
import urllib.parse
import urllib.request
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import yaml

REPO_ROOT = Path(__file__).resolve().parents[1]
SHA40_RE = re.compile(r"^[0-9a-f]{40}$")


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
    subprocess.run(
        ["git", "-C", str(clone_dir), "fetch", "--depth=1", "--no-tags", "origin", sha],
        check=True,
    )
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


def preflight_validate(odkn_cmd: list[str], bundle_dirs: list[Path], env: dict[str, str]) -> list[dict[str, Any]]:
    results: list[dict[str, Any]] = []
    failed: list[str] = []
    for bdir in bundle_dirs:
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
                "bundle_id": bdir.name,
                "errors": len(errs),
                "warnings": len(warns),
                "warning_codes": sorted({str(w.get("code") or "") for w in warns if w.get("code")}),
                "ok": len(errs) == 0 and proc.returncode == 0,
            }
        )
        if errs or proc.returncode != 0:
            failed.append(bdir.name)
            sys.stderr.write(f"[FAIL] {bdir.name}: {len(errs)} error(s)\n")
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


def _assert_public_https_url(url: str) -> None:
    parsed = urllib.parse.urlparse(url)
    if parsed.scheme != "https" or not parsed.hostname:
        raise ValueError(f"Non-HTTPS or missing host: {url}")
    host = parsed.hostname.strip().lower()
    if host in ("localhost", "localhost.localdomain") or host.endswith(".local"):
        raise ValueError(f"Blocked local hostname: {host}")
    try:
        infos = socket.getaddrinfo(host, parsed.port or 443, type=socket.SOCK_STREAM)
    except socket.gaierror as exc:
        raise ValueError(f"DNS resolution failed for {host}") from exc
    if not infos:
        raise ValueError(f"No IP addresses resolved for {host}")
    for info in infos:
        raw_ip = ipaddress.ip_address(info[4][0])
        ip = getattr(raw_ip, "ipv4_mapped", None) or raw_ip
        if (
            not ip.is_global
            or ip.is_multicast
            or ip.is_reserved
            or ip.is_private
            or ip.is_loopback
            or ip.is_link_local
            or ip.is_unspecified
        ):
            raise ValueError(f"Blocked non-public IP {raw_ip} for {host}")


class _SafePublicRedirectHandler(urllib.request.HTTPRedirectHandler):
    def redirect_request(
        self,
        req: urllib.request.Request,
        fp: Any,
        code: int,
        msg: str,
        headers: Any,
        newurl: str,
    ) -> urllib.request.Request | None:
        resolved = urllib.parse.urljoin(req.full_url, newurl)
        _assert_public_https_url(resolved)
        return super().redirect_request(req, fp, code, msg, headers, resolved)


def _prioritize_distributions(
    dists: list[dict[str, Any]],
    preferred_table: str | None,
) -> list[dict[str, Any]]:
    if not preferred_table:
        return dists
    needle = re.sub(r"[^a-z0-9]+", "_", preferred_table.lower()).strip("_")
    if not needle or needle == "dataset":
        return dists

    def score(d: dict[str, Any]) -> int:
        name = re.sub(r"[^a-z0-9]+", "_", str(d.get("name") or "").lower()).strip("_")
        ref = str(d.get("ref") or d.get("path") or "").lower()
        stem = re.sub(r"[^a-z0-9]+", "_", Path(urllib.parse.urlparse(ref).path).stem.lower()).strip("_")
        if needle in (name, stem):
            return 0
        if needle in name or needle in stem:
            return 1
        return 2

    return sorted(dists, key=score)


def _downsample(items: list[dict[str, Any]], max_points: int = 36) -> list[dict[str, Any]]:
    if len(items) <= max_points:
        return items
    step = (len(items) - 1) / (max_points - 1)
    return [items[round(i * step)] for i in range(max_points)]


def _load_source_csv_rows(
    source_node: dict[str, Any],
    source_doc: dict[str, Any],
    bundle_dirs_by_slug: dict[str, Path],
    *,
    local_only: bool,
    preferred_table: str | None = None,
    max_bytes: int = 15 * 1024 * 1024,
) -> tuple[list[dict[str, str]], str]:
    """Load CSV rows for homepage chart pre-processing (local disk first, optional L0 HTTPS when online)."""
    if source_node.get("access_tier_hint") in ("L2", "L3") or source_node.get("access_rights") == "NON_PUBLIC":
        return [], "restricted"

    dists = _prioritize_distributions(
        [d for d in (source_doc.get("distributions") or []) if isinstance(d, dict)],
        preferred_table,
    )
    slug = str(source_node.get("bundle_slug") or "")
    bdir = bundle_dirs_by_slug.get(slug)

    # 1. Local CSV asset inside bundle directory
    for d in dists:
        rel_path = str(d.get("path") or "").strip()
        if rel_path and bdir is not None:
            concept_rel = Path(str(source_node.get("rel_path") or "dataset.md"))
            cand = (bdir / concept_rel.parent / rel_path).resolve()
            if not cand.is_file():
                cand = (bdir / rel_path.lstrip("/")).resolve()
            if bdir.resolve() in (cand, *cand.parents) and cand.is_file() and cand.suffix.lower() == ".csv":
                text = cand.read_text(encoding="utf-8-sig", errors="replace")
                return list(csv.DictReader(io.StringIO(text))), "local_csv"

    # 2. Remote L0 HTTPS CSV when not --local-only (SSRF-hardened public IP + redirect check)
    if not local_only:
        opener = urllib.request.build_opener(_SafePublicRedirectHandler)
        for d in dists:
            ref = str(d.get("ref") or "").strip()
            mt = str(d.get("media_type") or "").lower()
            parsed = urllib.parse.urlparse(ref)
            if not ref.startswith("https://"):
                continue
            if parsed.path.lower().endswith(".zip") or "kaggle.com" in parsed.netloc.lower():
                continue
            if not (parsed.path.lower().endswith(".csv") or "csv" in mt):
                continue
            try:
                _assert_public_https_url(ref)
                req = urllib.request.Request(ref, headers={"User-Agent": "datos-bo-catalog-builder/1.0"})
                with opener.open(req, timeout=10) as resp:
                    ctype = str(resp.headers.get("Content-Type") or "").lower()
                    raw = resp.read(max_bytes + 1)
                if len(raw) > max_bytes or "text/html" in ctype or raw[:64].lstrip().lower().startswith((b"<!doctype", b"<html")):
                    continue
                text = raw.decode("utf-8-sig", errors="replace")
                return list(csv.DictReader(io.StringIO(text))), "remote_csv"
            except (OSError, urllib.error.URLError, ValueError) as exc:
                sys.stderr.write(f"[view-preview] skip remote {ref}: {exc}\n")
                continue

    return [], "remote_deferred"


def precompute_view_previews(
    export_dir: Path,
    bundle_dirs: list[Path],
    *,
    local_only: bool,
    clock: str,
) -> dict[str, Any]:
    """Pre-process real chart series for published `type: View` cards on Inicio (0 KB WASM)."""
    nodes = _read_ndjson(export_dir / "tables" / "catalog_nodes.ndjson")
    nodes_by_key = {str(n["node_key"]): n for n in nodes}
    bundle_dirs_by_slug = {b.name: b for b in bundle_dirs}

    doc_cache: dict[str, dict[str, Any]] = {}

    def get_doc(node: dict[str, Any]) -> dict[str, Any]:
        pack_path = str(node.get("doc_pack") or "")
        if not pack_path:
            return {}
        if pack_path not in doc_cache:
            full = export_dir / pack_path
            doc_cache[pack_path] = json.loads(full.read_text(encoding="utf-8")) if full.is_file() else {}
        return dict(doc_cache[pack_path].get("items", {}).get(str(node["node_key"]), {}))

    items: dict[str, Any] = {}
    for view_node in [n for n in nodes if n.get("okf_type") == "View"]:
        vkey = str(view_node["node_key"])
        vdoc = get_doc(view_node)
        blocks = vdoc.get("code_blocks") or []
        sql_code = next((str(b.get("code") or "") for b in blocks if b.get("lang") == "sql"), "")
        vega_code = next((str(b.get("code") or "") for b in blocks if b.get("lang") == "vega-lite"), "")

        src_match = re.search(r"^--\s*(?:source|left):\s*([^\s(]+)", sql_code, flags=re.IGNORECASE | re.MULTILINE)
        src_key = src_match.group(1).strip() if src_match else ""
        src_node = nodes_by_key.get(src_key)

        try:
            vega = json.loads(vega_code) if vega_code.strip() else {}
        except ValueError:
            vega = {}

        mark_raw = vega.get("mark")
        mark_type = mark_raw.get("type") if isinstance(mark_raw, dict) else str(mark_raw or "bar")
        enc = vega.get("encoding") if isinstance(vega.get("encoding"), dict) else {}
        x_enc = enc.get("x") if isinstance(enc.get("x"), dict) else {}
        y_enc = enc.get("y") if isinstance(enc.get("y"), dict) else {}
        c_enc = enc.get("color") if isinstance(enc.get("color"), dict) else {}

        x_field = str(x_enc.get("field") or "")
        y_field = str(y_enc.get("field") or "")
        c_field = str(c_enc.get("field") or "")
        x_title = str(x_enc.get("title") or x_field)
        y_title = str(y_enc.get("title") or y_field)

        chart_kind = "line" if mark_type in ("line", "area") else ("hbar" if y_enc.get("type") == "nominal" else "bar")

        if not src_node:
            items[vkey] = {
                "view_key": vkey,
                "source_node_key": src_key,
                "status": "no_source",
                "chart_kind": chart_kind,
                "x_title": x_title,
                "y_title": y_title,
                "series": [],
                "bars": [],
            }
            continue

        src_doc = get_doc(src_node)
        from_match = re.search(r"\bFROM\s+[\"`]?([a-zA-Z0-9_-]+)[\"`]?", sql_code, flags=re.IGNORECASE)
        preferred_table = from_match.group(1) if from_match else None
        rows, origin = _load_source_csv_rows(
            src_node,
            src_doc,
            bundle_dirs_by_slug,
            local_only=local_only,
            preferred_table=preferred_table,
        )
        if not rows:
            items[vkey] = {
                "view_key": vkey,
                "source_node_key": src_key,
                "status": origin,
                "chart_kind": chart_kind,
                "x_title": x_title,
                "y_title": y_title,
                "series": [],
                "bars": [],
            }
            continue

        if chart_kind in ("hbar", "bar"):
            cat_field = y_field if chart_kind == "hbar" else x_field
            val_field = x_field if chart_kind == "hbar" else y_field
            unit_label = x_title if chart_kind == "hbar" else y_title
            totals: dict[str, float] = {}
            for r in rows:
                lbl = str(r.get(cat_field) or "").strip()
                val = _to_float(r.get(val_field))
                if lbl and val is not None:
                    totals[lbl] = totals.get(lbl, 0.0) + val
            bars = [
                {"label": k, "value": round(v, 2)}
                for k, v in sorted(totals.items(), key=lambda kv: (-kv[1], kv[0]))[:9]
            ]
            items[vkey] = {
                "view_key": vkey,
                "source_node_key": src_key,
                "status": "ready" if bars else "empty",
                "origin": origin,
                "chart_kind": chart_kind,
                "x_title": x_title,
                "y_title": y_title,
                "unit": unit_label,
                "bars": bars,
                "series": [],
            }
        else:
            grouped: dict[str, list[dict[str, Any]]] = {}
            for r in rows:
                xv = str(r.get(x_field) or "").strip()
                yv = _to_float(r.get(y_field))
                if not xv or yv is None:
                    continue
                gname = str(r.get(c_field) or y_title or "Serie").strip() if c_field else (y_title or "Serie")
                grouped.setdefault(gname, []).append({"x": xv, "y": round(yv, 4)})
            # Keep top 3 largest series, sorted chronologically and downsampled for crisp SVG
            series_out: list[dict[str, Any]] = []
            for sname, pts in sorted(grouped.items(), key=lambda kv: (-len(kv[1]), kv[0]))[:3]:
                pts_sorted = sorted(pts, key=lambda p: p["x"])
                series_out.append({"name": sname, "points": _downsample(pts_sorted, max_points=36)})
            items[vkey] = {
                "view_key": vkey,
                "source_node_key": src_key,
                "status": "ready" if series_out else "empty",
                "origin": origin,
                "chart_kind": "line",
                "x_title": x_title,
                "y_title": y_title,
                "unit": y_title,
                "bars": [],
                "series": series_out,
            }

    return {"generated_at": clock, "items": items}


def precompute_attributions_and_quality_index(export_dir: Path, *, clock: str) -> dict[str, Any]:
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

    # Second pass: inherit bundle primary attributions for child concepts without explicit overrides
    for n in nodes:
        nk = str(n["node_key"])
        slug = str(n["bundle_slug"])
        if not by_node[nk]["attributions"] and slug in bundle_primary_attrs:
            by_node[nk]["attributions"] = bundle_primary_attrs[slug]

    return {
        "generated_at": clock,
        "by_node": by_node,
        "by_bundle": bundle_primary_attrs,
    }


def publish_to_public(
    export_dir: Path,
    public_dir: Path,
    federation_status: dict[str, Any],
    view_previews: dict[str, Any],
    attributions_index: dict[str, Any],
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
    shutil.copy2(REPO_ROOT / "config" / "portal.config.json", public_dir / "portal.config.json")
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
    (public_dir / ".nojekyll").write_text("", encoding="utf-8")


def main() -> int:
    parser = argparse.ArgumentParser(description="Build ODKN static catalog artifacts for catalogo-datamesh.")
    parser.add_argument("--bundles-config", type=Path, default=REPO_ROOT / "bundles.yaml")
    parser.add_argument("--public-dir", type=Path, default=REPO_ROOT / "web" / "public")
    parser.add_argument("--build-dir", type=Path, default=REPO_ROOT / ".build")
    parser.add_argument("--local-only", action="store_true", help="Skip fetching active external repos.")
    parser.add_argument("--min-trust", default="discovery")
    parser.add_argument("--max-tlp", default="TLP:CLEAR")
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
    local_ids: list[str] = []
    for b in sorted(p for p in local_dir.iterdir() if p.is_dir() and (p / "index.md").is_file()):
        bundle_dirs.append(b)
        local_ids.append(b.name)

    active_external: list[dict[str, Any]] = []
    pending_external: list[dict[str, Any]] = []
    for ext in external_entries:
        status = str(ext.get("status") or "pending").strip().lower()
        if status == "active":
            if not args.local_only:
                ext_dir = fetch_external_bundle(ext, staging_dir)
                bundle_dirs.append(ext_dir)
            active_external.append(
                {
                    "id": ext["id"],
                    "title": ext.get("title") or ext["id"],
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
    preflight = preflight_validate(odkn_cmd, bundle_dirs, env)

    # 2. Compile via odkn catalog export
    clock = resolve_clock(args.now)
    export_cmd = [
        *odkn_cmd,
        "catalog",
        "export",
        *[str(b) for b in bundle_dirs],
        "--min-trust",
        args.min_trust,
        "--max-tlp",
        args.max_tlp,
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
    view_previews = precompute_view_previews(
        export_dir,
        bundle_dirs,
        local_only=bool(args.local_only),
        clock=clock,
    )
    attributions_index = precompute_attributions_and_quality_index(export_dir, clock=clock)
    publish_to_public(export_dir, args.public_dir, federation_status, view_previews, attributions_index)
    print(json.dumps(report, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
