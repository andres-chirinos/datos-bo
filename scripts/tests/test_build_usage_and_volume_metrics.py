"""Unit and integration tests for scripts/build_usage_and_volume_metrics.py (R2-M1)."""

from __future__ import annotations

import importlib.util
import json
import sys
from pathlib import Path

import pytest

REPO_ROOT = Path(__file__).resolve().parents[2]
COMPILED_DIR = REPO_ROOT / "web" / "public"
STATS_SNAPSHOT = REPO_ROOT.parent / "datos-bo-stats" / "data" / "processed" / "catalog_ecosystem_snapshot.json"


def _load_metrics_module():
    spec = importlib.util.spec_from_file_location(
        "build_usage_and_volume_metrics",
        REPO_ROOT / "scripts" / "build_usage_and_volume_metrics.py",
    )
    assert spec and spec.loader
    mod = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = mod
    spec.loader.exec_module(mod)
    return mod


def test_compile_catalog_ecosystem_blocks_synthetic(tmp_path: Path) -> None:
    mod = _load_metrics_module()
    pub = tmp_path / "public"
    (pub / "tables").mkdir(parents=True)
    (pub / "packs").mkdir(parents=True)

    (pub / "tables" / "bundle_summaries.ndjson").write_text(
        "\n".join(
            [
                json.dumps({"bundle_slug": "ine-dpa", "title": "DPA Bolivia", "license": "CC-BY-4.0", "dashboard_url": "https://www.andreschirinos.com/ine/"}),
                json.dumps({"bundle_slug": "censo-2024", "title": "Censo 2024", "license": "CC0-1.0"}),
                json.dumps({"bundle_slug": "sin-lic", "title": "Sin Licencia", "license": "NOASSERTION"}),
            ]
        )
        + "\n",
        encoding="utf-8",
    )
    (pub / "tables" / "catalog_nodes.ndjson").write_text(
        "\n".join(
            [
                json.dumps({"node_key": "ine-dpa:departamentos", "bundle_slug": "ine-dpa", "okf_type": "Classification", "title": "Departamentos", "summary": "9 deptos", "effective_tlp": "TLP:CLEAR", "crypto_verified": False}),
                json.dumps({"node_key": "ine-dpa:views/v1", "bundle_slug": "ine-dpa", "okf_type": "View", "title": "Mapa", "summary": "Vista", "effective_tlp": "TLP:CLEAR", "crypto_verified": False}),
                json.dumps({"node_key": "censo-2024:poblacion", "bundle_slug": "censo-2024", "okf_type": "Dataset", "title": "Población", "summary": "Censo", "effective_tlp": "TLP:CLEAR", "crypto_verified": True}),
                json.dumps({"node_key": "sin-lic:datos", "bundle_slug": "sin-lic", "okf_type": "Dataset", "title": "Datos", "summary": "", "effective_tlp": "TLP:GREEN", "crypto_verified": False}),
            ]
        )
        + "\n",
        encoding="utf-8",
    )
    (pub / "tables" / "catalog_edges.ndjson").write_text(
        json.dumps({"source_node_key": "censo-2024:poblacion", "target_node_key": "ine-dpa:departamentos", "edge_type": "relation"}) + "\n",
        encoding="utf-8",
    )
    (pub / "tables" / "catalog_variables.ndjson").write_text(
        "\n".join(
            [
                json.dumps({"bundle_slug": "censo-2024", "owner_node_key": "censo-2024:poblacion", "field_name": "depto", "description": "Código departamento"}),
                json.dumps({"bundle_slug": "censo-2024", "owner_node_key": "censo-2024:poblacion", "field_name": "pob", "description": ""}),
            ]
        )
        + "\n",
        encoding="utf-8",
    )
    (pub / "federation_status.json").write_text(
        json.dumps(
            {
                "local_bundles": ["ine-dpa", "sin-lic"],
                "preflight_summary": [
                    {"bundle": "ine-dpa", "ok": True, "warnings": 0},
                    {"bundle": "censo-2024", "ok": True, "warnings": 1},
                    {"bundle": "sin-lic", "ok": True, "warnings": 0},
                ],
            }
        ),
        encoding="utf-8",
    )
    (pub / "attributions_index.json").write_text(
        json.dumps(
            {
                "by_bundle": {
                    "ine-dpa": [
                        {"name": "Instituto Nacional de Estadística (INE)", "role": "publisher", "uri": "https://www.ine.gob.bo"},
                        {"name": "Andrés Chirinos", "role": "curator", "uri": "https://github.com/andres-chirinos"},
                    ],
                    "censo-2024": [
                        {"name": "INE", "role": "publisher"},
                        {"name": "Andres Chirinos", "role": "curator"},
                    ],
                }
            }
        ),
        encoding="utf-8",
    )
    (pub / "join_graph.json").write_text(
        json.dumps(
            {
                "classifications": {
                    "ine-dpa:departamentos": {
                        "title": "Departamentos de Bolivia",
                        "concepts": [
                            {
                                "code": "02",
                                "present_in": [
                                    {"bundle_slug": "ine-dpa", "node_key": "ine-dpa:departamentos"},
                                    {"bundle_slug": "censo-2024", "node_key": "censo-2024:poblacion"},
                                ],
                            }
                        ],
                    }
                },
                "pairs": [
                    {
                        "source_node_key": "censo-2024:poblacion",
                        "target_node_key": "ine-dpa:departamentos",
                        "classification": "ine-dpa:departamentos",
                    }
                ],
            }
        ),
        encoding="utf-8",
    )
    vq_index = {
        "totals": {
            "effective_rows": 1000,
            "byte_size": 50000,
            "nodes_with_schema": 2,
            "nodes_with_download": 2,
            "nodes_with_profile": 1,
            "nodes_drift_ok": 1,
        },
        "by_bundle": {
            "ine-dpa": {"effective_rows": 200, "byte_size": 10000},
            "censo-2024": {"effective_rows": 800, "byte_size": 40000},
        },
        "by_node": {
            "ine-dpa:departamentos": {"quality_score": 4},
            "ine-dpa:views/v1": {"quality_score": 2},
            "censo-2024:poblacion": {"quality_score": 3},
            "sin-lic:datos": {"quality_score": 0},
        },
    }
    usage_data = {
        "snapshot_date": "2026-12-29",
        "summary": {"repos_tracked": 2, "repos_available": 2, "stars_sum": 15},
        "repos": [
            {
                "repo_id": "andres-chirinos/censo-2024",
                "owner": "andres-chirinos",
                "bundle_ids": "censo-2024",
                "pushed_date": "2026-12-20",
                "license_spdx": "CC0-1.0",
                "stars": 10,
                "forks": 2,
                "release_downloads": 50,
                "unique_external_actors": 4,
            },
            {
                "repo_id": "datosbolivia/ine-dpa",
                "owner": "datosbolivia",
                "bundle_ids": "ine-dpa",
                "pushed_date": "2025-01-01",
                "license_spdx": "NOASSERTION",
                "stars": 5,
                "forks": 1,
                "release_downloads": 0,
                "unique_external_actors": 2,
            },
        ],
    }

    blocks = mod.compile_catalog_ecosystem_blocks(pub, vq_index=vq_index, usage_data=usage_data)

    # 1. Quality
    q = blocks["quality"]
    assert q["bundles_total"] == 3
    assert q["bundles_validated_ok"] == 3
    assert q["bundles_with_warnings"] == 1
    assert q["bundles_with_explicit_license"] == 2
    assert q["bundles_with_dashboard"] == 1
    assert q["nodes_total"] == 4
    assert q["nodes_with_summary"] == 3
    assert q["nodes_verified_signature"] == 1
    assert q["nodes_public_open"] == 3
    assert q["variables_total"] == 2
    assert q["variables_documented"] == 1
    assert q["repos_active_90d"] == 1
    assert q["repos_with_license"] == 1
    bucket_map = {b["score"]: b["nodes"] for b in q["quality_score_buckets"]}
    assert bucket_map == {4: 1, 3: 1, 2: 1, 1: 0, 0: 1}

    # 2. Package participation
    pp = blocks["package_participation"]
    assert pp["totals"]["bundles"] == 3
    assert pp["totals"]["nodes"] == 4
    assert pp["totals"]["effective_rows"] == 1000
    censo_row = next(it for it in pp["items"] if it["bundle_slug"] == "censo-2024")
    assert censo_row["share_rows_pct"] == 80.0
    assert censo_row["stars"] == 10
    assert censo_row["release_downloads"] == 50
    assert censo_row["kind"] == "federated"

    # 3. Relationship graph
    rg = blocks["relationship_graph"]
    assert rg["stats"]["connected_bundles"] == 2
    assert rg["stats"]["edges_count"] == 1
    assert rg["stats"]["direct_cross_edges"] == 1
    assert rg["edges"][0]["direct_links"] == 1
    assert rg["edges"][0]["join_pairs"] == 1
    assert rg["edges"][0]["shared_classifications"] == ["ine-dpa:departamentos"]
    assert rg["bridging_entities"][0]["bundle_count"] == 2

    # 4. Institutions & authors (normalized duplicates: INE + Andres Chirinos)
    ia = blocks["institutions_and_authors"]
    assert ia["totals"]["unique_publishers"] == 1
    assert ia["publishers"][0]["name"] == "INE"
    assert ia["publishers"][0]["bundles_count"] == 2
    assert ia["totals"]["unique_curators"] == 1
    assert ia["curators"][0]["name"] == "Andres Chirinos"
    assert ia["curators"][0]["bundles_count"] == 2
    assert ia["totals"]["unique_repo_owners"] == 2


def test_compiled_usage_metrics_and_exported_snapshot() -> None:
    usage_path = COMPILED_DIR / "usage_metrics.json"
    if not usage_path.is_file():
        pytest.skip("web/public/usage_metrics.json not present")

    raw_usage = usage_path.read_text(encoding="utf-8")
    assert "\n  " not in raw_usage, "usage_metrics.json should be compact JSON"
    usage = json.loads(raw_usage)

    for key in ("quality", "package_participation", "relationship_graph", "institutions_and_authors"):
        assert key in usage, f"Missing {key} in usage_metrics.json"

    assert usage["quality"]["bundles_total"] >= 41
    assert usage["quality"]["nodes_total"] >= 1200
    assert usage["package_participation"]["totals"]["bundles"] >= 41
    assert len(usage["package_participation"]["items"]) == usage["package_participation"]["totals"]["bundles"]
    assert usage["relationship_graph"]["stats"]["edges_count"] >= 50
    assert any(e["join_pairs"] > 0 for e in usage["relationship_graph"]["edges"])
    assert len(usage["relationship_graph"]["bridging_entities"]) >= 5
    assert usage["institutions_and_authors"]["totals"]["unique_publishers"] >= 20
    assert usage["institutions_and_authors"]["totals"]["unique_repo_owners"] >= 4

    if STATS_SNAPSHOT.is_file():
        snap = json.loads(STATS_SNAPSHOT.read_text(encoding="utf-8"))
        assert snap["quality"]["bundles_total"] == usage["quality"]["bundles_total"]
        assert snap["relationship_graph"]["stats"] == usage["relationship_graph"]["stats"]
        assert snap["institutions_and_authors"]["totals"] == usage["institutions_and_authors"]["totals"]
