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
import json
import os
import re
import shutil
import subprocess
import sys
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
        )
        findings = json.loads(proc.stdout) if proc.stdout.strip() else []
        errs = [f for f in findings if f.get("severity") == "error"]
        warns = [f for f in findings if f.get("severity") != "error"]
        results.append(
            {
                "bundle_id": bdir.name,
                "errors": len(errs),
                "warnings": len(warns),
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


def publish_to_public(
    export_dir: Path,
    public_dir: Path,
    federation_status: dict[str, Any],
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
        "portal.config.json",
        "theme.css",
        "tables",
        "packs",
    ):
        target = public_dir / rel
        if target.is_dir():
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

    # Copy fork-owned config & theme + federation status + .nojekyll
    shutil.copy2(REPO_ROOT / "config" / "portal.config.json", public_dir / "portal.config.json")
    shutil.copy2(REPO_ROOT / "config" / "theme.css", public_dir / "theme.css")
    (public_dir / "federation_status.json").write_text(
        json.dumps(federation_status, ensure_ascii=False, indent=2) + "\n",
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
    proc = subprocess.run(export_cmd, capture_output=True, text=True, env=env)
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
    publish_to_public(export_dir, args.public_dir, federation_status)
    print(json.dumps(report, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
