#!/usr/bin/env python3
"""Compile real ecosystem usage metrics (from datos-bo-stats) and unified
data-volume / quality indices (declared + observed rows, bytes, quality flags)
into static JSON files under `web/public/`.
"""

from __future__ import annotations

import argparse
import csv
import json
import pathlib
import subprocess
import tempfile
from collections import defaultdict
from datetime import datetime, timezone
from typing import Any


def _to_int(val: Any) -> int:
    if val is None or val == "":
        return 0
    if isinstance(val, bool):
        return 0
    if isinstance(val, (int, float)):
        return int(val)
    try:
        return int(float(str(val).strip()))
    except (ValueError, TypeError):
        return 0


def _read_csv_rows(path: pathlib.Path) -> list[dict[str, str]]:
    if not path.exists():
        return []
    with path.open("r", encoding="utf-8-sig", newline="") as f:
        return list(csv.DictReader(f))


def compile_usage_metrics(stats_repo_dir: pathlib.Path | None = None) -> dict[str, Any]:
    """Read datos-bo-stats CSVs from a local checkout or shallow clone."""
    tmp_ctx = None
    try:
        if stats_repo_dir is None or not stats_repo_dir.exists():
            tmp_ctx = tempfile.TemporaryDirectory()
            stats_repo_dir = pathlib.Path(tmp_ctx.name) / "datos-bo-stats"
            subprocess.run(
                [
                    "git",
                    "clone",
                    "--depth",
                    "1",
                    "https://github.com/andres-chirinos/datos-bo-stats.git",
                    str(stats_repo_dir),
                ],
                check=True,
                capture_output=True,
                timeout=60,
            )

        ds_dir = stats_repo_dir / "knowledge" / "datasets"
        cls_dir = stats_repo_dir / "knowledge" / "classifications"
        drift_path = stats_repo_dir / "knowledge" / ".odkn" / "drift" / "_run.json"
        recon_path = stats_repo_dir / "data" / "processed" / "reconciliation_report.json"

        reach_rows = _read_csv_rows(ds_dir / "ecosystem_reach_snapshots.csv")
        traffic_rows = _read_csv_rows(ds_dir / "traffic_daily.csv")
        ext_rows = _read_csv_rows(ds_dir / "external_distributions_daily.csv")
        repo_rows = _read_csv_rows(ds_dir / "repo_metrics_snapshots.csv")
        roles_rows = _read_csv_rows(cls_dir / "ecosystem_roles.csv")

        drift = (
            json.loads(drift_path.read_text(encoding="utf-8"))
            if drift_path.exists()
            else {}
        )
        recon = (
            json.loads(recon_path.read_text(encoding="utf-8"))
            if recon_path.exists()
            else {}
        )
        role_labels = {
            (r.get("code") or "").strip(): (r.get("label") or "").strip()
            for r in roles_rows
            if (r.get("code") or "").strip()
        }

        # Latest ecosystem-wide snapshot
        eco_rows = [
            r for r in reach_rows if (r.get("scope_type") or "").strip().lower() == "ecosystem"
        ]
        eco_rows.sort(key=lambda r: r.get("snapshot_date") or "")
        latest_eco = eco_rows[-1] if eco_rows else {}
        latest_eco_date = (latest_eco.get("snapshot_date") or "").strip()

        # Breakdown by ecosystem role on latest snapshot date
        role_breakdown: list[dict[str, Any]] = []
        for r in reach_rows:
            if (
                (r.get("scope_type") or "").strip().lower() == "ecosystem_role"
                and (r.get("snapshot_date") or "").strip() == latest_eco_date
            ):
                code = (r.get("scope_code") or "").strip()
                role_breakdown.append(
                    {
                        "role": code,
                        "label": role_labels.get(code, code),
                        "repos_tracked": _to_int(r.get("repos_tracked")),
                        "repos_available": _to_int(r.get("repos_available")),
                        "stars_sum": _to_int(r.get("stars_sum")),
                        "forks_sum": _to_int(r.get("forks_sum")),
                        "release_downloads_sum": _to_int(r.get("release_downloads_sum")),
                        "unique_external_actors": _to_int(r.get("unique_external_actors_dedup")),
                        "bots_excluded": _to_int(r.get("bots_excluded_count")),
                    }
                )
        role_breakdown.sort(key=lambda x: (-x["repos_tracked"], x["role"]))

        # Daily GitHub traffic totals across tracked repositories
        traffic_by_date: dict[str, dict[str, int]] = defaultdict(
            lambda: {"views_total": 0, "views_unique": 0, "clones_total": 0, "clones_unique": 0}
        )
        traffic_has_values = False
        for r in traffic_rows:
            d = (r.get("traffic_date") or "").strip()
            if not d:
                continue
            vt = _to_int(r.get("views_total"))
            ct = _to_int(r.get("clones_total"))
            if vt > 0 or ct > 0:
                traffic_has_values = True
            traffic_by_date[d]["views_total"] += vt
            traffic_by_date[d]["views_unique"] += _to_int(r.get("views_unique"))
            traffic_by_date[d]["clones_total"] += ct
            traffic_by_date[d]["clones_unique"] += _to_int(r.get("clones_unique"))

        github_views_total = sum(v["views_total"] for v in traffic_by_date.values())
        github_views_unique = sum(v["views_unique"] for v in traffic_by_date.values())
        github_clones_total = sum(v["clones_total"] for v in traffic_by_date.values())
        github_clones_unique = sum(v["clones_unique"] for v in traffic_by_date.values())

        # Per-repository ranking from latest snapshot in repo_metrics_snapshots
        repos_ranking: list[dict[str, Any]] = []
        if repo_rows:
            latest_repo_date = max((r.get("snapshot_date") or "") for r in repo_rows)
            latest_repos = [
                r for r in repo_rows if (r.get("snapshot_date") or "") == latest_repo_date
            ]
            if github_views_total == 0:
                github_views_total = sum(
                    _to_int(r.get("traffic_views_14d_total")) for r in latest_repos
                )
                github_views_unique = sum(
                    _to_int(r.get("traffic_views_14d_unique")) for r in latest_repos
                )
            if github_clones_total == 0:
                github_clones_total = sum(
                    _to_int(r.get("traffic_clones_14d_total")) for r in latest_repos
                )
                github_clones_unique = sum(
                    _to_int(r.get("traffic_clones_14d_unique")) for r in latest_repos
                )

            for r in latest_repos:
                repo_id = (r.get("repo_id") or r.get("declared_repo_id") or "").strip()
                if not repo_id:
                    continue
                role = (r.get("ecosystem_role") or "").strip()
                repos_ranking.append(
                    {
                        "repo_id": repo_id,
                        "owner": (r.get("owner") or repo_id.split("/")[0]).strip(),
                        "url": f"https://github.com/{repo_id}",
                        "ecosystem_role": role,
                        "role_label": role_labels.get(role, role),
                        "federation_status": (r.get("federation_status") or "").strip(),
                        "bundle_ids": (r.get("bundle_ids") or "").strip(),
                        "extraction_status": (r.get("extraction_status") or "").strip() or "ok",
                        "has_pages": (r.get("has_pages") or "").strip().lower() == "true",
                        "language": (r.get("language") or "").strip() or "—",
                        "pushed_date": (r.get("pushed_date") or "").strip() or "",
                        "stars": _to_int(r.get("stars_total")),
                        "forks": _to_int(r.get("forks_total")),
                        "release_downloads": _to_int(r.get("release_downloads_total")),
                        "views_14d": _to_int(r.get("traffic_views_14d_total")),
                        "clones_14d": _to_int(r.get("traffic_clones_14d_total")),
                        "unique_contributors": _to_int(r.get("unique_contributors")),
                        "unique_external_actors": _to_int(r.get("unique_external_actors")),
                    }
                )
            repos_ranking.sort(
                key=lambda x: (
                    -x["stars"],
                    -x["forks"],
                    -x["release_downloads"],
                    x["repo_id"].lower(),
                )
            )

        # External distributions (PyPI daily + Zenodo cumulative)
        pypi_by_date: dict[str, int] = defaultdict(int)
        pypi_by_package: dict[str, int] = defaultdict(int)
        zenodo_by_date: dict[str, dict[str, int]] = {}
        zenodo_doi = ""
        zenodo_latest_downloads = 0
        zenodo_latest_views = 0
        zenodo_latest_date = ""
        for r in ext_rows:
            ch = (r.get("channel") or "").strip().lower()
            d = (r.get("metric_date") or "").strip()
            if ch == "pypi":
                dl = _to_int(r.get("downloads_without_mirrors")) or _to_int(
                    r.get("downloads_with_mirrors")
                )
                if d:
                    pypi_by_date[d] += dl
                pkg = (r.get("asset_id") or "pypi").strip()
                pypi_by_package[pkg] += dl
            elif ch == "zenodo":
                dl = _to_int(r.get("downloads_without_mirrors")) or _to_int(
                    r.get("downloads_unique")
                )
                vw = _to_int(r.get("views_total"))
                if d:
                    zenodo_by_date[d] = {"downloads": dl, "views": vw}
                if r.get("version_or_doi"):
                    zenodo_doi = str(r.get("version_or_doi")).strip()
                if d >= zenodo_latest_date:
                    zenodo_latest_date = d
                    zenodo_latest_downloads = dl
                    zenodo_latest_views = vw

        pypi_downloads_total = sum(pypi_by_date.values())

        # Full daily evolution series across PyPI, GitHub traffic, and Zenodo
        all_dates = sorted(
            set(traffic_by_date.keys()) | set(pypi_by_date.keys()) | set(zenodo_by_date.keys())
        )
        daily_series = [
            {
                "date": d,
                "github_views": traffic_by_date[d]["views_total"] if d in traffic_by_date else 0,
                "github_clones": traffic_by_date[d]["clones_total"] if d in traffic_by_date else 0,
                "pypi_downloads": pypi_by_date.get(d, 0),
                "zenodo_downloads": zenodo_by_date.get(d, {}).get("downloads", 0),
                "zenodo_views": zenodo_by_date.get(d, {}).get("views", 0),
            }
            for d in all_dates
        ]

        # Observed volume & parity from datos-bo-stats CSVs
        observed_rows_total = 0
        observed_bytes_total = 0
        for csv_path in sorted(
            list(ds_dir.glob("*.csv"))
            + list(cls_dir.glob("*.csv"))
            + list((stats_repo_dir / "knowledge" / "crosswalks").glob("*.csv"))
        ):
            observed_bytes_total += csv_path.stat().st_size
            with csv_path.open("r", encoding="utf-8-sig", newline="") as f:
                observed_rows_total += max(0, sum(1 for _ in f) - 1)

        parquet_parity = recon.get("parquet_parity") or {}
        parquet_verified = sum(
            1
            for v in parquet_parity.values()
            if isinstance(v, dict) and v.get("parity_verified")
        )

        return {
            "source_bundle": "datos-bo-stats",
            "source_repo": "https://github.com/andres-chirinos/datos-bo-stats",
            "dashboard_url": "https://www.andreschirinos.com/datos-bo-stats/",
            "generated_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "snapshot_date": latest_eco_date or zenodo_latest_date or "",
            "summary": {
                "repos_tracked": _to_int(latest_eco.get("repos_tracked")),
                "repos_available": _to_int(latest_eco.get("repos_available"))
                or sum(1 for r in repos_ranking if r["extraction_status"] == "ok"),
                "unique_external_actors": _to_int(latest_eco.get("unique_external_actors_dedup")),
                "unique_actors_all": _to_int(latest_eco.get("unique_actors_all_dedup")),
                "unique_forkers": _to_int(latest_eco.get("unique_forkers_dedup")),
                "unique_contributors": _to_int(latest_eco.get("unique_contributors_dedup")),
                "unique_issue_pr_authors": _to_int(
                    latest_eco.get("unique_issue_pr_authors_dedup")
                ),
                "multi_repo_external_actors_2plus": _to_int(
                    latest_eco.get("multi_repo_external_actors_2plus")
                ),
                "multi_repo_external_actors_3plus": _to_int(
                    latest_eco.get("multi_repo_external_actors_3plus")
                ),
                "stars_sum": _to_int(latest_eco.get("stars_sum")),
                "forks_sum": _to_int(latest_eco.get("forks_sum")),
                "watchers_sum": _to_int(latest_eco.get("watchers_sum")),
                "release_downloads_sum": _to_int(latest_eco.get("release_downloads_sum")),
                "bots_excluded": _to_int(latest_eco.get("bots_excluded_count")),
                "github_views_total": github_views_total,
                "github_views_unique": github_views_unique,
                "github_clones_total": github_clones_total,
                "github_clones_unique": github_clones_unique,
                "github_traffic_available": traffic_has_values,
                "pypi_downloads_total": pypi_downloads_total,
                "pypi_by_package": dict(sorted(pypi_by_package.items())),
                "zenodo_downloads_total": zenodo_latest_downloads,
                "zenodo_views_total": zenodo_latest_views,
                "zenodo_doi": zenodo_doi or "10.5281/zenodo.22986311",
            },
            "health": {
                "concepts_checked": _to_int(drift.get("concepts_checked")),
                "drifted_count": _to_int(drift.get("drifted_count")),
                "error_count": _to_int(drift.get("error_count")),
                "drift_run_at": drift.get("run_at") or "",
                "zero_silent_drops_verified": bool(
                    recon.get("zero_silent_drops_verified", True)
                ),
                "has_personal_data": bool(
                    (recon.get("privacy_guarantee") or {}).get("has_personal_data", False)
                ),
                "anomalies_count": len(recon.get("anomalies") or []),
                "parquet_tables_total": len(parquet_parity),
                "parquet_tables_verified": parquet_verified,
                "observed_rows_total": observed_rows_total,
                "observed_bytes_total": observed_bytes_total,
                "role_breakdown": role_breakdown,
            },
            "daily_series": daily_series,
            "repos": repos_ranking,
        }
    finally:
        if tmp_ctx is not None:
            tmp_ctx.cleanup()


def compile_volume_and_quality_index(public_dir: pathlib.Path) -> dict[str, Any]:
    """Compute declared vs observed rows, byte sizes, and human quality flags
    for every node, aggregated per bundle and globally across the portal.
    """
    manifest = json.loads((public_dir / "catalog_manifest.json").read_text(encoding="utf-8"))
    nodes_path = public_dir / manifest["tables"]["catalog_nodes"]["ndjson"]
    vars_path = public_dir / manifest["tables"]["catalog_variables"]["ndjson"]

    nodes = [
        json.loads(line)
        for line in nodes_path.read_text(encoding="utf-8").splitlines()
        if line.strip()
    ]
    var_count_by_node: dict[str, int] = defaultdict(int)
    for line in vars_path.read_text(encoding="utf-8").splitlines():
        if not line.strip():
            continue
        row = json.loads(line)
        nk = row.get("owner_node_key") or row.get("node_key")
        if nk:
            var_count_by_node[nk] += 1

    # Scan all compiled doc packs for distributions and observed profiles
    doc_metrics: dict[str, dict[str, Any]] = {}
    for pack_path in sorted((public_dir / "packs").glob("docs-*.json")):
        payload = json.loads(pack_path.read_text(encoding="utf-8"))
        items = payload.get("items", payload) if isinstance(payload, dict) else {}
        if not isinstance(items, dict):
            continue
        for node_key, doc in items.items():
            if not isinstance(doc, dict):
                continue
            observed_rows = 0
            observed_bytes = 0
            has_observed_profile = False
            op = doc.get("observed_profile")
            if isinstance(op, dict):
                if op.get("status") == "ok":
                    has_observed_profile = True
                for d_item in op.get("distributions") or []:
                    inner = d_item.get("observed_profile") if isinstance(d_item, dict) else None
                    if isinstance(inner, dict):
                        rc = _to_int(inner.get("row_count") or inner.get("rows"))
                        bs = _to_int(inner.get("byte_size") or inner.get("bytes"))
                        if rc > 0:
                            observed_rows += rc
                            has_observed_profile = True
                        if bs > 0:
                            observed_bytes += bs

            declared_rows = 0
            declared_bytes = 0
            has_verified_download = False
            distributions = doc.get("distributions") or []
            for dist in distributions:
                if not isinstance(dist, dict):
                    continue
                rc = _to_int(dist.get("row_count") or dist.get("rows"))
                bs = _to_int(dist.get("byte_size") or dist.get("bytes"))
                if rc > 0:
                    declared_rows += rc
                if bs > 0:
                    declared_bytes += bs
                if dist.get("sha256") or dist.get("ref") or dist.get("access_url"):
                    has_verified_download = True

            # Fallback declared rows from wiki_meta statements if present
            if declared_rows == 0:
                wm = doc.get("wiki_meta")
                if isinstance(wm, dict):
                    for k in ("declared_rows", "row_count", "rows"):
                        v = _to_int(wm.get(k))
                        if v > 0:
                            declared_rows = v
                            break

            doc_metrics[node_key] = {
                "observed_rows": observed_rows,
                "declared_rows": declared_rows,
                "byte_size": max(declared_bytes, observed_bytes),
                "has_observed_profile": has_observed_profile,
                "has_verified_download": has_verified_download,
            }

    by_node: dict[str, dict[str, Any]] = {}
    by_bundle_acc: dict[str, dict[str, int]] = defaultdict(
        lambda: {
            "observed_rows": 0,
            "declared_rows": 0,
            "effective_rows": 0,
            "byte_size": 0,
            "nodes_with_profile": 0,
            "nodes_drift_ok": 0,
            "nodes_with_download": 0,
            "nodes_with_schema": 0,
            "node_count": 0,
        }
    )

    total_observed_rows = 0
    total_declared_rows = 0
    total_effective_rows = 0
    total_bytes = 0
    total_with_profile = 0
    total_drift_ok = 0
    total_with_download = 0
    total_with_schema = 0

    for n in nodes:
        nk = str(n.get("node_key") or "")
        bslug = str(n.get("bundle_slug") or "")
        dm = doc_metrics.get(nk, {})
        obs_r = int(dm.get("observed_rows", 0))
        decl_r = int(dm.get("declared_rows", 0))
        eff_r = obs_r if obs_r > 0 else decl_r
        rows_source = "observed" if obs_r > 0 else ("declared" if decl_r > 0 else None)
        b_size = int(dm.get("byte_size", 0))

        has_obs = bool(dm.get("has_observed_profile")) or str(n.get("trust_tier") or "") == "machine-confirmed"
        drift_ok = str(n.get("drift_status") or "").lower() == "ok"
        has_dl = bool(dm.get("has_verified_download"))
        has_schema = var_count_by_node.get(nk, 0) > 0
        q_score = int(has_obs) + int(drift_ok) + int(has_dl) + int(has_schema)

        by_node[nk] = {
            "observed_rows": obs_r,
            "declared_rows": decl_r,
            "effective_rows": eff_r,
            "rows_source": rows_source,
            "byte_size": b_size,
            "has_observed_profile": has_obs,
            "drift_ok": drift_ok,
            "has_verified_download": has_dl,
            "has_schema": has_schema,
            "quality_score": q_score,
        }

        acc = by_bundle_acc[bslug]
        acc["observed_rows"] += obs_r
        acc["declared_rows"] += decl_r
        acc["effective_rows"] += eff_r
        acc["byte_size"] += b_size
        acc["nodes_with_profile"] += int(has_obs)
        acc["nodes_drift_ok"] += int(drift_ok)
        acc["nodes_with_download"] += int(has_dl)
        acc["nodes_with_schema"] += int(has_schema)
        acc["node_count"] += 1

        total_observed_rows += obs_r
        total_declared_rows += decl_r
        total_effective_rows += eff_r
        total_bytes += b_size
        total_with_profile += int(has_obs)
        total_drift_ok += int(drift_ok)
        total_with_download += int(has_dl)
        total_with_schema += int(has_schema)

    return {
        "generated_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "totals": {
            "observed_rows": total_observed_rows,
            "declared_rows": total_declared_rows,
            "effective_rows": total_effective_rows,
            "byte_size": total_bytes,
            "nodes_with_profile": total_with_profile,
            "nodes_drift_ok": total_drift_ok,
            "nodes_with_download": total_with_download,
            "nodes_with_schema": total_with_schema,
            "total_nodes": len(nodes),
        },
        "by_bundle": dict(by_bundle_acc),
        "by_node": by_node,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Build usage_metrics.json and volume_quality_index.json")
    parser.add_argument("--public-dir", default="web/public", help="Output public directory")
    parser.add_argument("--stats-dir", default="", help="Optional local datos-bo-stats checkout")
    args = parser.parse_args()

    pub = pathlib.Path(args.public_dir)
    stats_dir = pathlib.Path(args.stats_dir) if args.stats_dir else None

    usage = compile_usage_metrics(stats_dir)
    (pub / "usage_metrics.json").write_text(
        json.dumps(usage, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )

    vq = compile_volume_and_quality_index(pub)
    (pub / "volume_quality_index.json").write_text(
        json.dumps(vq, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8"
    )

    print(
        json.dumps(
            {
                "usage_summary": usage["summary"],
                "daily_points": len(usage["daily_series"]),
                "volume_totals": vq["totals"],
            },
            ensure_ascii=False,
            indent=2,
        )
    )


if __name__ == "__main__":
    main()
