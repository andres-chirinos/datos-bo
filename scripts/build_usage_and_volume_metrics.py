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
                        "license_spdx": (r.get("license_spdx") or "").strip(),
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


_ENTITY_NORMALIZATION_MAP: dict[str, str] = {
    "ine": "INE",
    "instituto nacional de estadística": "INE",
    "instituto nacional de estadistica": "INE",
    "instituto nacional de estadística (ine)": "INE",
    "instituto nacional de estadistica (ine)": "INE",
    "bcb": "BCB",
    "banco central de bolivia": "BCB",
    "banco central de bolivia (bcb)": "BCB",
    "anh": "ANH",
    "agencia nacional de hidrocarburos": "ANH",
    "agencia nacional de hidrocarburos (anh)": "ANH",
    "asfi": "ASFI",
    "autoridad de supervisión del sistema financiero": "ASFI",
    "autoridad de supervision del sistema financiero": "ASFI",
    "autoridad de supervisión del sistema financiero (asfi)": "ASFI",
    "agetic": "AGETIC",
    "agencia de gobierno electrónico y tecnologías de información y comunicación (agetic)": "AGETIC",
    "snis": "SNIS-VE",
    "snis-ve": "SNIS-VE",
    "servicio nacional de información en salud (snis-ve)": "SNIS-VE",
    "andrés chirinos": "Andres Chirinos",
    "andres chirinos": "Andres Chirinos",
}

_QUALITY_BUCKET_LABELS: tuple[tuple[int, str], ...] = (
    (4, "4/4 Completo"),
    (3, "3/4 Alto"),
    (2, "2/4 Estándar"),
    (1, "1/4 Básico"),
    (0, "0/4 Documental"),
)


def _normalize_entity_name(raw_name: str) -> str:
    cleaned = " ".join(str(raw_name or "").split()).strip()
    if not cleaned:
        return ""
    return _ENTITY_NORMALIZATION_MAP.get(cleaned.lower(), cleaned)


def _read_ndjson_rows(path: pathlib.Path) -> list[dict[str, Any]]:
    if not path.is_file():
        return []
    return [
        json.loads(line)
        for line in path.read_text(encoding="utf-8").splitlines()
        if line.strip()
    ]


def _read_json_file(path: pathlib.Path) -> dict[str, Any]:
    if not path.is_file():
        return {}
    data = json.loads(path.read_text(encoding="utf-8"))
    return data if isinstance(data, dict) else {}


def _pct(part: int | float, total: int | float, digits: int = 2) -> float:
    if not total or total <= 0:
        return 0.0
    return round((float(part) * 100.0) / float(total), digits)


def compile_catalog_ecosystem_blocks(
    public_dir: pathlib.Path,
    *,
    vq_index: dict[str, Any] | None = None,
    usage_data: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Compute quality, package_participation, relationship_graph, and institutions_and_authors
    from compiled catalog artifacts in `public_dir` and ecosystem stats in `usage_data`.
    """
    bundles = _read_ndjson_rows(public_dir / "tables" / "bundle_summaries.ndjson")
    nodes = _read_ndjson_rows(public_dir / "tables" / "catalog_nodes.ndjson")
    edges = _read_ndjson_rows(public_dir / "tables" / "catalog_edges.ndjson")
    variables = _read_ndjson_rows(public_dir / "tables" / "catalog_variables.ndjson")

    vq = vq_index if isinstance(vq_index, dict) else _read_json_file(public_dir / "volume_quality_index.json")
    attributions = _read_json_file(public_dir / "attributions_index.json")
    join_graph = _read_json_file(public_dir / "join_graph.json")
    view_previews = _read_json_file(public_dir / "view_previews.json")
    fed_status = _read_json_file(public_dir / "federation_status.json")
    usage = usage_data if isinstance(usage_data, dict) else {}

    local_bundle_ids = set(str(x) for x in (fed_status.get("local_bundles") or []))
    preflight_summary = fed_status.get("preflight_summary")
    preflight_entries = preflight_summary if isinstance(preflight_summary, list) else []

    bundles_by_slug = {
        str(b.get("bundle_slug") or "").strip(): b
        for b in bundles
        if str(b.get("bundle_slug") or "").strip()
    }
    known_slugs = set(bundles_by_slug.keys())

    # Index nodes, datasets, views, variables, quality scores by bundle
    nodes_by_bundle: dict[str, int] = defaultdict(int)
    datasets_by_bundle: dict[str, int] = defaultdict(int)
    views_by_bundle: dict[str, int] = defaultdict(int)
    vars_by_bundle: dict[str, int] = defaultdict(int)
    q_scores_by_bundle: dict[str, list[int]] = defaultdict(list)
    q_bucket_counts: dict[int, int] = {s: 0 for s, _ in _QUALITY_BUCKET_LABELS}

    vq_by_node = vq.get("by_node") if isinstance(vq.get("by_node"), dict) else {}
    vq_by_bundle = vq.get("by_bundle") if isinstance(vq.get("by_bundle"), dict) else {}
    vq_totals = vq.get("totals") if isinstance(vq.get("totals"), dict) else {}

    nodes_with_summary = 0
    nodes_verified_signature = 0
    nodes_public_open = 0
    node_title_by_key: dict[str, str] = {}

    for n in nodes:
        nk = str(n.get("node_key") or "").strip()
        slug = str(n.get("bundle_slug") or "").strip()
        okf_type = str(n.get("okf_type") or "").strip()
        if nk:
            node_title_by_key[nk] = str(n.get("title") or nk).strip()
        if slug:
            nodes_by_bundle[slug] += 1
            if okf_type == "Dataset":
                datasets_by_bundle[slug] += 1
            elif okf_type == "View":
                views_by_bundle[slug] += 1
        if str(n.get("summary") or "").strip():
            nodes_with_summary += 1
        if bool(n.get("crypto_verified")):
            nodes_verified_signature += 1
        if str(n.get("effective_tlp") or "").strip().upper() == "TLP:CLEAR":
            nodes_public_open += 1
        node_vq = vq_by_node.get(nk) if isinstance(vq_by_node.get(nk), dict) else {}
        q_score = _to_int(node_vq.get("quality_score"))
        q_score = min(4, max(0, q_score))
        q_bucket_counts[q_score] += 1
        if slug:
            q_scores_by_bundle[slug].append(q_score)

    # Also cross-check view count from view_previews if any view is listed there
    vp_items = view_previews.get("items") if isinstance(view_previews.get("items"), dict) else {}
    if vp_items and sum(views_by_bundle.values()) == 0:
        for vp in vp_items.values():
            if isinstance(vp, dict):
                s = str(vp.get("bundle_slug") or "").strip()
                if s:
                    views_by_bundle[s] += 1

    variables_documented = 0
    for v in variables:
        slug = str(v.get("bundle_slug") or "").strip()
        if slug:
            vars_by_bundle[slug] += 1
        if str(v.get("description") or "").strip() or str(v.get("title") or "").strip():
            variables_documented += 1

    # Repo stats mapped to bundle_slugs
    repos_list = usage.get("repos") if isinstance(usage.get("repos"), list) else []
    usage_summary = usage.get("summary") if isinstance(usage.get("summary"), dict) else {}
    stars_by_bundle: dict[str, int] = defaultdict(int)
    dl_by_bundle: dict[str, int] = defaultdict(int)

    snap_date_str = str(usage.get("snapshot_date") or "").strip()
    try:
        ref_dt = datetime.strptime(snap_date_str[:10], "%Y-%m-%d").replace(tzinfo=timezone.utc)
    except ValueError:
        ref_dt = datetime.now(timezone.utc)

    repos_active_90d = 0
    repos_with_license = 0
    for repo in repos_list:
        if not isinstance(repo, dict):
            continue
        pushed = str(repo.get("pushed_date") or "").strip()
        if len(pushed) >= 10:
            try:
                pdt = datetime.strptime(pushed[:10], "%Y-%m-%d").replace(tzinfo=timezone.utc)
                if (ref_dt - pdt).days <= 90:
                    repos_active_90d += 1
            except ValueError:
                pass
        lic_spdx = str(repo.get("license_spdx") or "").strip().upper()
        if lic_spdx and lic_spdx not in ("NOASSERTION", "NONE", "UNKNOWN", "—"):
            repos_with_license += 1

        raw_bids = str(repo.get("bundle_ids") or "").strip()
        if raw_bids:
            matched_slugs = [
                tok.strip()
                for tok in raw_bids.replace(";", ",").replace("|", ",").split(",")
                if tok.strip() in known_slugs
            ]
            for ms in set(matched_slugs):
                stars_by_bundle[ms] += _to_int(repo.get("stars"))
                dl_by_bundle[ms] += _to_int(repo.get("release_downloads"))

    # Primary publisher & curator per bundle from attributions_index
    attrs_by_bundle = attributions.get("by_bundle") if isinstance(attributions.get("by_bundle"), dict) else {}
    primary_pub_by_bundle: dict[str, str] = {}
    primary_cur_by_bundle: dict[str, str] = {}
    for slug in known_slugs:
        entries = attrs_by_bundle.get(slug) if isinstance(attrs_by_bundle.get(slug), list) else []
        for ent in entries:
            if not isinstance(ent, dict):
                continue
            role = str(ent.get("role") or "").strip().lower()
            norm_name = _normalize_entity_name(str(ent.get("name") or ""))
            if not norm_name:
                continue
            if role in ("publisher", "custodian") and slug not in primary_pub_by_bundle:
                primary_pub_by_bundle[slug] = norm_name
            elif role in ("curator", "author", "contributor") and slug not in primary_cur_by_bundle:
                primary_cur_by_bundle[slug] = norm_name

    # ── 1. Quality block ───────────────────────────────────────────────────────
    bundles_total = len(bundles_by_slug)
    if preflight_entries:
        bundles_validated_ok = sum(1 for e in preflight_entries if isinstance(e, dict) and e.get("ok"))
        bundles_with_warnings = sum(
            1 for e in preflight_entries if isinstance(e, dict) and _to_int(e.get("warnings")) > 0
        )
    else:
        bundles_validated_ok = bundles_total
        bundles_with_warnings = 0

    license_counts: dict[str, int] = defaultdict(int)
    bundles_with_explicit_license = 0
    bundles_with_dashboard = 0
    for b in bundles_by_slug.values():
        raw_lic = str(b.get("license") or "").strip()
        if raw_lic and raw_lic.upper() not in ("NOASSERTION", "UNKNOWN", "NONE"):
            bundles_with_explicit_license += 1
            license_counts[raw_lic] += 1
        else:
            license_counts[raw_lic or "Sin especificar"] += 1
        if str(b.get("dashboard_url") or "").strip():
            bundles_with_dashboard += 1

    licenses_distribution = [
        {
            "license": lic,
            "bundles": cnt,
            "pct": _pct(cnt, bundles_total, 1),
        }
        for lic, cnt in sorted(license_counts.items(), key=lambda kv: (-kv[1], kv[0].lower()))
    ]
    quality_score_buckets = [
        {"score": score, "label": label, "nodes": q_bucket_counts[score]}
        for score, label in _QUALITY_BUCKET_LABELS
    ]

    quality_block: dict[str, Any] = {
        "bundles_total": bundles_total,
        "bundles_validated_ok": bundles_validated_ok,
        "bundles_with_warnings": bundles_with_warnings,
        "bundles_with_explicit_license": bundles_with_explicit_license,
        "bundles_with_dashboard": bundles_with_dashboard,
        "nodes_total": len(nodes),
        "nodes_with_summary": nodes_with_summary,
        "nodes_with_schema": _to_int(vq_totals.get("nodes_with_schema")),
        "nodes_with_download": _to_int(vq_totals.get("nodes_with_download")),
        "nodes_with_observed_profile": _to_int(vq_totals.get("nodes_with_profile")),
        "nodes_drift_ok": _to_int(vq_totals.get("nodes_drift_ok")),
        "nodes_verified_signature": nodes_verified_signature,
        "nodes_public_open": nodes_public_open,
        "variables_total": len(variables),
        "variables_documented": variables_documented,
        "repos_available": _to_int(usage_summary.get("repos_available")),
        "repos_tracked": _to_int(usage_summary.get("repos_tracked")) or len(repos_list),
        "repos_active_90d": repos_active_90d,
        "repos_with_license": repos_with_license,
        "licenses_distribution": licenses_distribution,
        "quality_score_buckets": quality_score_buckets,
    }

    # ── 2. Package participation block ─────────────────────────────────────────
    total_nodes = sum(nodes_by_bundle.values()) or len(nodes)
    total_datasets = sum(datasets_by_bundle.values())
    total_variables = sum(vars_by_bundle.values()) or len(variables)
    total_views = sum(views_by_bundle.values())
    total_eff_rows = _to_int(vq_totals.get("effective_rows"))
    total_bytes = _to_int(vq_totals.get("byte_size"))
    total_stars = _to_int(usage_summary.get("stars_sum")) or sum(
        _to_int(r.get("stars")) for r in repos_list if isinstance(r, dict)
    )

    participation_items: list[dict[str, Any]] = []
    for slug, b in bundles_by_slug.items():
        b_vq = vq_by_bundle.get(slug) if isinstance(vq_by_bundle.get(slug), dict) else {}
        b_nodes_cnt = nodes_by_bundle.get(slug, 0)
        b_ds_cnt = datasets_by_bundle.get(slug, 0)
        b_var_cnt = vars_by_bundle.get(slug, 0)
        b_view_cnt = views_by_bundle.get(slug, 0)
        b_rows = _to_int(b_vq.get("effective_rows"))
        b_bytes = _to_int(b_vq.get("byte_size"))
        scores = q_scores_by_bundle.get(slug) or []
        q_avg = round(sum(scores) / len(scores), 2) if scores else 0.0
        kind = "local" if slug in local_bundle_ids else "federated"
        participation_items.append(
            {
                "bundle_slug": slug,
                "title": str(b.get("title") or slug).strip(),
                "kind": kind,
                "publisher": primary_pub_by_bundle.get(slug, ""),
                "curator": primary_cur_by_bundle.get(slug, ""),
                "nodes": b_nodes_cnt,
                "datasets": b_ds_cnt,
                "variables": b_var_cnt,
                "views": b_view_cnt,
                "effective_rows": b_rows,
                "byte_size": b_bytes,
                "stars": stars_by_bundle.get(slug, 0),
                "release_downloads": dl_by_bundle.get(slug, 0),
                "quality_avg": q_avg,
                "share_nodes_pct": _pct(b_nodes_cnt, total_nodes),
                "share_datasets_pct": _pct(b_ds_cnt, total_datasets),
                "share_variables_pct": _pct(b_var_cnt, total_variables),
                "share_rows_pct": _pct(b_rows, total_eff_rows),
                "share_bytes_pct": _pct(b_bytes, total_bytes),
            }
        )
    participation_items.sort(key=lambda x: (-x["nodes"], -x["variables"], x["bundle_slug"]))

    package_participation_block: dict[str, Any] = {
        "totals": {
            "bundles": bundles_total,
            "nodes": total_nodes,
            "datasets": total_datasets,
            "variables": total_variables,
            "views": total_views,
            "effective_rows": total_eff_rows,
            "byte_size": total_bytes,
            "stars": total_stars,
        },
        "items": participation_items,
    }

    # ── 3. Relationship graph block ────────────────────────────────────────────
    pair_direct: dict[tuple[str, str], int] = defaultdict(int)
    for e in edges:
        src = str(e.get("source_node_key") or "").strip()
        dst = str(e.get("target_node_key") or "").strip()
        if ":" not in src or ":" not in dst:
            continue
        sb = src.split(":", 1)[0]
        db = dst.split(":", 1)[0]
        if sb and db and sb != db and sb in known_slugs and db in known_slugs:
            pair = (sb, db) if sb < db else (db, sb)
            pair_direct[pair] += 1

    pair_join_counts: dict[tuple[str, str], int] = defaultdict(int)
    pair_shared_cls: dict[tuple[str, str], set[str]] = defaultdict(set)
    bridging_entities: list[dict[str, Any]] = []

    jg_classifications = (
        join_graph.get("classifications")
        if isinstance(join_graph.get("classifications"), dict)
        else {}
    )
    for cls_key, cls_obj in jg_classifications.items():
        if not isinstance(cls_obj, dict):
            continue
        cls_bundles: set[str] = set()
        for concept in cls_obj.get("concepts") or []:
            if not isinstance(concept, dict):
                continue
            for p in concept.get("present_in") or []:
                if not isinstance(p, dict):
                    continue
                bslug = str(p.get("bundle_slug") or "").strip()
                if not bslug:
                    nk = str(p.get("node_key") or "").strip()
                    if ":" in nk:
                        bslug = nk.split(":", 1)[0]
                if bslug in known_slugs:
                    cls_bundles.add(bslug)
        if len(cls_bundles) >= 2:
            sorted_b = sorted(cls_bundles)
            cls_label = (
                str(cls_obj.get("title") or cls_obj.get("label") or "").strip()
                or node_title_by_key.get(cls_key, cls_key)
            )
            bridging_entities.append(
                {
                    "classification_key": cls_key,
                    "label": cls_label,
                    "bundle_count": len(sorted_b),
                    "bundles": sorted_b,
                }
            )
            for i in range(len(sorted_b)):
                for j in range(i + 1, len(sorted_b)):
                    pair = (sorted_b[i], sorted_b[j])
                    pair_shared_cls[pair].add(cls_key)

    for jp in join_graph.get("pairs") or join_graph.get("join_pairs") or []:
        if not isinstance(jp, dict):
            continue
        la = str(jp.get("source_bundle") or jp.get("left_bundle") or "").strip()
        rb = str(jp.get("target_bundle") or jp.get("right_bundle") or "").strip()
        if not la:
            lnk = str(jp.get("source_node_key") or jp.get("left_node_key") or "").strip()
            la = lnk.split(":", 1)[0] if ":" in lnk else ""
        if not rb:
            rnk = str(jp.get("target_node_key") or jp.get("right_node_key") or "").strip()
            rb = rnk.split(":", 1)[0] if ":" in rnk else ""
        if la and rb and la != rb and la in known_slugs and rb in known_slugs:
            pair = (la, rb) if la < rb else (rb, la)
            pair_join_counts[pair] += 1
            ck = str(jp.get("classification") or jp.get("classification_key") or "").strip()
            if ck:
                pair_shared_cls[pair].add(ck)

    all_pairs = set(pair_direct.keys()) | set(pair_shared_cls.keys()) | set(pair_join_counts.keys())
    graph_edges: list[dict[str, Any]] = []
    degree_by_bundle: dict[str, int] = defaultdict(int)
    for a, b in sorted(all_pairs):
        dl = pair_direct.get((a, b), 0)
        jp_cnt = pair_join_counts.get((a, b), 0)
        s_cls = sorted(pair_shared_cls.get((a, b), set()))
        weight = dl + (jp_cnt if jp_cnt > 0 else len(s_cls))
        if weight <= 0:
            continue
        degree_by_bundle[a] += 1
        degree_by_bundle[b] += 1
        graph_edges.append(
            {
                "source": a,
                "target": b,
                "weight": weight,
                "direct_links": dl,
                "join_pairs": jp_cnt,
                "shared_classifications": s_cls,
            }
        )
    graph_edges.sort(key=lambda x: (-x["weight"], x["source"], x["target"]))
    bridging_entities.sort(key=lambda x: (-x["bundle_count"], x["classification_key"]))

    graph_nodes: list[dict[str, Any]] = [
        {
            "id": slug,
            "label": str(b.get("title") or slug).strip(),
            "kind": "local" if slug in local_bundle_ids else "federated",
            "degree": degree_by_bundle.get(slug, 0),
            "node_count": nodes_by_bundle.get(slug, 0),
            "publisher": primary_pub_by_bundle.get(slug, ""),
        }
        for slug, b in bundles_by_slug.items()
    ]
    graph_nodes.sort(key=lambda x: (-x["degree"], -x["node_count"], x["id"]))

    relationship_graph_block: dict[str, Any] = {
        "stats": {
            "connected_bundles": sum(1 for gn in graph_nodes if gn["degree"] > 0),
            "total_bundles": bundles_total,
            "edges_count": len(graph_edges),
            "shared_classifications": len(bridging_entities),
            "direct_cross_edges": sum(1 for ge in graph_edges if ge["direct_links"] > 0),
        },
        "nodes": graph_nodes,
        "edges": graph_edges,
        "bridging_entities": bridging_entities,
    }

    # ── 4. Institutions and authors block ──────────────────────────────────────
    pub_acc: dict[str, dict[str, Any]] = {}
    cur_acc: dict[str, dict[str, Any]] = {}

    def _add_actor(
        bucket: dict[str, dict[str, Any]],
        name: str,
        uri: str,
        slug: str,
    ) -> None:
        rec = bucket.get(name)
        if rec is None:
            rec = {
                "name": name,
                "uri": uri,
                "bundle_slugs": set(),
            }
            bucket[name] = rec
        elif not rec["uri"] and uri:
            rec["uri"] = uri
        rec["bundle_slugs"].add(slug)

    for slug in sorted(known_slugs):
        entries = attrs_by_bundle.get(slug) if isinstance(attrs_by_bundle.get(slug), list) else []
        for ent in entries:
            if not isinstance(ent, dict):
                continue
            role = str(ent.get("role") or "").strip().lower()
            norm_name = _normalize_entity_name(str(ent.get("name") or ""))
            if not norm_name:
                continue
            uri = str(ent.get("uri") or "").strip()
            if role in ("publisher", "custodian"):
                _add_actor(pub_acc, norm_name, uri, slug)
            elif role in ("curator", "author", "contributor"):
                _add_actor(cur_acc, norm_name, uri, slug)

    def _finalize_actors(bucket: dict[str, dict[str, Any]], *, include_bytes: bool) -> list[dict[str, Any]]:
        rows_out: list[dict[str, Any]] = []
        for rec in bucket.values():
            slugs_sorted = sorted(rec["bundle_slugs"])
            n_sum = sum(nodes_by_bundle.get(s, 0) for s in slugs_sorted)
            d_sum = sum(datasets_by_bundle.get(s, 0) for s in slugs_sorted)
            v_sum = sum(vars_by_bundle.get(s, 0) for s in slugs_sorted)
            r_sum = sum(
                _to_int((vq_by_bundle.get(s) or {}).get("effective_rows"))
                for s in slugs_sorted
            )
            b_sum = sum(
                _to_int((vq_by_bundle.get(s) or {}).get("byte_size"))
                for s in slugs_sorted
            )
            item: dict[str, Any] = {
                "name": rec["name"],
                "uri": rec["uri"],
                "bundles_count": len(slugs_sorted),
                "nodes_count": n_sum,
                "datasets_count": d_sum,
                "variables_count": v_sum,
                "effective_rows": r_sum,
                "bundle_slugs": slugs_sorted,
            }
            if include_bytes:
                item["byte_size"] = b_sum
            rows_out.append(item)
        rows_out.sort(key=lambda x: (-x["bundles_count"], -x["nodes_count"], x["name"].lower()))
        return rows_out

    publishers_list = _finalize_actors(pub_acc, include_bytes=True)
    curators_list = _finalize_actors(cur_acc, include_bytes=False)

    owners_acc: dict[str, dict[str, Any]] = {}
    for repo in repos_list:
        if not isinstance(repo, dict):
            continue
        owner = str(repo.get("owner") or "").strip()
        if not owner:
            continue
        rec = owners_acc.get(owner)
        if rec is None:
            rec = {
                "owner": owner,
                "url": f"https://github.com/{owner}",
                "repos_count": 0,
                "stars_sum": 0,
                "forks_sum": 0,
                "release_downloads_sum": 0,
                "unique_external_actors": 0,
            }
            owners_acc[owner] = rec
        rec["repos_count"] += 1
        rec["stars_sum"] += _to_int(repo.get("stars"))
        rec["forks_sum"] += _to_int(repo.get("forks"))
        rec["release_downloads_sum"] += _to_int(repo.get("release_downloads"))
        rec["unique_external_actors"] += _to_int(repo.get("unique_external_actors"))

    repo_owners_list = sorted(
        owners_acc.values(),
        key=lambda x: (-x["repos_count"], -x["stars_sum"], x["owner"].lower()),
    )

    institutions_and_authors_block: dict[str, Any] = {
        "totals": {
            "unique_publishers": len(publishers_list),
            "unique_curators": len(curators_list),
            "unique_repo_owners": len(repo_owners_list),
        },
        "publishers": publishers_list,
        "curators": curators_list,
        "repo_owners": repo_owners_list,
    }

    return {
        "generated_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "quality": quality_block,
        "package_participation": package_participation_block,
        "relationship_graph": relationship_graph_block,
        "institutions_and_authors": institutions_and_authors_block,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Build usage_metrics.json and volume_quality_index.json")
    parser.add_argument("--public-dir", default="web/public", help="Output public directory")
    parser.add_argument("--stats-dir", default="", help="Optional local datos-bo-stats checkout")
    parser.add_argument(
        "--export-catalog-snapshot",
        default="",
        help="Optional path to write the catalog-derived ecosystem snapshot JSON (for datos-bo-stats).",
    )
    args = parser.parse_args()

    pub = pathlib.Path(args.public_dir)
    stats_dir = pathlib.Path(args.stats_dir) if args.stats_dir else None

    vq = compile_volume_and_quality_index(pub)
    (pub / "volume_quality_index.json").write_text(
        json.dumps(vq, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8"
    )

    usage = compile_usage_metrics(stats_dir)
    eco_blocks = compile_catalog_ecosystem_blocks(pub, vq_index=vq, usage_data=usage)
    usage["quality"] = eco_blocks["quality"]
    usage["package_participation"] = eco_blocks["package_participation"]
    usage["relationship_graph"] = eco_blocks["relationship_graph"]
    usage["institutions_and_authors"] = eco_blocks["institutions_and_authors"]

    (pub / "usage_metrics.json").write_text(
        json.dumps(usage, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8"
    )

    if args.export_catalog_snapshot:
        snap_path = pathlib.Path(args.export_catalog_snapshot)
        snap_path.parent.mkdir(parents=True, exist_ok=True)
        snap_path.write_text(
            json.dumps(eco_blocks, ensure_ascii=False, separators=(",", ":")) + "\n",
            encoding="utf-8",
        )

    print(
        json.dumps(
            {
                "usage_summary": usage["summary"],
                "daily_points": len(usage["daily_series"]),
                "volume_totals": vq["totals"],
                "quality_bundles": eco_blocks["quality"]["bundles_total"],
                "graph_edges": eco_blocks["relationship_graph"]["stats"]["edges_count"],
                "publishers": eco_blocks["institutions_and_authors"]["totals"]["unique_publishers"],
            },
            ensure_ascii=False,
            indent=2,
        )
    )


if __name__ == "__main__":
    main()

