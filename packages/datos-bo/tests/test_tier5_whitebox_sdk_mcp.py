"""Tier-5 white-box tests for datos-bo Python SDK, Parquet/SQL JSON safety, search parity, and MCP server."""

from __future__ import annotations

import hashlib
import json
from pathlib import Path

import duckdb
import pytest
from click.testing import CliRunner

from datos_bo.catalog import DatosBoCatalogClient, normalize_catalog_url, open_datos_bo_catalog
from datos_bo.cli import main as datos_bo_cli
from datos_bo.mcp_server import DatosBoMCPServer

REPO_ROOT = Path(__file__).resolve().parents[3]
COMPILED_CATALOG_DIR = REPO_ROOT / "web" / "public"


def test_t5_sdk_and_mcp_canonical_www_catalog_url_normalization(monkeypatch: pytest.MonkeyPatch) -> None:
    assert normalize_catalog_url("http://andreschirinos.com/datos-bo/") == "https://www.andreschirinos.com/datos-bo"
    assert normalize_catalog_url("https://andreschirinos.com/datos-bo") == "https://www.andreschirinos.com/datos-bo"
    assert normalize_catalog_url("https://andreschirinos.com./datos-bo/") == "https://www.andreschirinos.com/datos-bo"
    assert normalize_catalog_url("https://example.gob.bo/catalogo/") == "https://example.gob.bo/catalogo"

    client = open_datos_bo_catalog("https://andreschirinos.com/datos-bo/")
    assert client.source_label == "https://www.andreschirinos.com/datos-bo"

    monkeypatch.setenv("DATOS_BO_CATALOG_URL", "http://andreschirinos.com/datos-bo/")
    env_client = open_datos_bo_catalog()
    assert env_client.source_label == "https://www.andreschirinos.com/datos-bo"
    monkeypatch.delenv("DATOS_BO_CATALOG_URL", raising=False)

    assert (COMPILED_CATALOG_DIR / "catalog_manifest.json").is_file()
    mcp = DatosBoMCPServer(source=COMPILED_CATALOG_DIR, portal_base_url="http://andreschirinos.com/datos-bo/")
    assert mcp._bundle_url("ine-dpa") == "https://www.andreschirinos.com/datos-bo/paquetes/ine-dpa"


def test_t5_parquet_and_sql_temporal_decimal_nan_json_serialization(tmp_path: Path) -> None:
    pq_file = tmp_path / "sample.parquet"
    con = duckdb.connect(":memory:")
    try:
        con.sql(
            "COPY ("
            "SELECT DATE '2025-03-15' AS fecha, "
            "TIMESTAMP '2025-03-15 14:30:00' AS marca_ts, "
            "1234.56::DECIMAL(12,2) AS monto_bs, "
            "CAST('NaN' AS DOUBLE) AS ratio_nan, "
            "'La Paz' AS departamento"
            f") TO '{pq_file}' (FORMAT PARQUET)"
        )
    finally:
        con.close()

    cat_dir = tmp_path / "cat"
    b_dir = tmp_path / "knowledge" / "bundles" / "pq-demo"
    (cat_dir / "tables").mkdir(parents=True)
    (cat_dir / "packs").mkdir(parents=True)
    b_dir.mkdir(parents=True)
    pq_bytes = pq_file.read_bytes()
    (b_dir / "sample.parquet").write_bytes(pq_bytes)

    pq_sha = hashlib.sha256(pq_bytes).hexdigest()
    nodes_bytes = (
        json.dumps(
            {
                "node_key": "pq-demo:dataset",
                "bundle_slug": "pq-demo",
                "rel_path": "dataset.md",
                "okf_type": "Dataset",
                "title": "Dataset Parquet con Fechas y Decimales",
                "access_tier_hint": "L0",
                "access_rights": "PUBLIC",
                "allow_external_llm_context": True,
                "doc_pack": "packs/docs-pq-000.json",
            }
        )
        + "\n"
    ).encode("utf-8")
    empty_bytes = b""
    bundles_bytes = (json.dumps({"bundle_slug": "pq-demo", "title": "PQ Demo"}) + "\n").encode("utf-8")
    doc_bytes = json.dumps(
        {
            "items": {
                "pq-demo:dataset": {
                    "distributions": [
                        {"path": "sample.parquet", "media_type": "application/vnd.apache.parquet", "sha256": pq_sha}
                    ]
                }
            }
        }
    ).encode("utf-8")

    (cat_dir / "tables" / "catalog_nodes.ndjson").write_bytes(nodes_bytes)
    (cat_dir / "tables" / "catalog_edges.ndjson").write_bytes(empty_bytes)
    (cat_dir / "tables" / "catalog_variables.ndjson").write_bytes(empty_bytes)
    (cat_dir / "tables" / "bundle_summaries.ndjson").write_bytes(bundles_bytes)
    (cat_dir / "packs" / "docs-pq-000.json").write_bytes(doc_bytes)
    (cat_dir / "catalog_manifest.json").write_text(
        json.dumps(
            {
                "catalog_format_version": "1.0.0",
                "generated_at": "2026-12-29T00:00:00Z",
                "bundles": [{"bundle_slug": "pq-demo"}],
                "tables": {
                    "catalog_nodes": {
                        "ndjson": "tables/catalog_nodes.ndjson",
                        "sha256": hashlib.sha256(nodes_bytes).hexdigest(),
                        "rows": 1,
                    },
                    "catalog_edges": {
                        "ndjson": "tables/catalog_edges.ndjson",
                        "sha256": hashlib.sha256(empty_bytes).hexdigest(),
                        "rows": 0,
                    },
                    "catalog_variables": {
                        "ndjson": "tables/catalog_variables.ndjson",
                        "sha256": hashlib.sha256(empty_bytes).hexdigest(),
                        "rows": 0,
                    },
                    "bundle_summaries": {
                        "ndjson": "tables/bundle_summaries.ndjson",
                        "sha256": hashlib.sha256(bundles_bytes).hexdigest(),
                        "rows": 1,
                    },
                },
                "packs": {
                    "docs": [{"path": "packs/docs-pq-000.json", "sha256": hashlib.sha256(doc_bytes).hexdigest()}],
                    "previews": [],
                },
            }
        ),
        encoding="utf-8",
    )

    client = DatosBoCatalogClient(cat_dir, local_bundles_root=tmp_path / "knowledge" / "bundles")
    rows = client.load("pq-demo:dataset")
    assert len(rows) == 1
    assert rows[0]["fecha"] == "2025-03-15"
    assert rows[0]["marca_ts"].startswith("2025-03-15T14:30:00")
    assert rows[0]["monto_bs"] == 1234.56
    assert rows[0]["ratio_nan"] is None
    assert json.loads(json.dumps(rows, allow_nan=False))[0]["departamento"] == "La Paz"

    sql_rows = client.sql(
        "SELECT DATE '2026-01-01' AS d, 99.95::DECIMAL(8,2) AS m, CAST('NaN' AS DOUBLE) AS n"
    )
    assert sql_rows == [{"d": "2026-01-01", "m": 99.95, "n": None}]

    mcp = DatosBoMCPServer(client=client)
    resp = mcp.handle_message(
        json.dumps(
            {
                "jsonrpc": "2.0",
                "id": 1,
                "method": "tools/call",
                "params": {"name": "catalog_load_data", "arguments": {"node_key": "pq-demo:dataset", "limit": 5}},
            }
        )
    )
    assert resp is not None and resp["result"]["isError"] is False
    mcp_data = json.loads(resp["result"]["content"][0]["text"])
    assert mcp_data["row_count"] == 1
    assert mcp_data["rows"][0]["fecha"] == "2025-03-15"
    assert mcp_data["rows"][0]["monto_bs"] == 1234.56

    runner = CliRunner()
    cli_res = runner.invoke(datos_bo_cli, ["catalog", "load", "pq-demo:dataset", "--source", str(cat_dir), "--json"])
    assert cli_res.exit_code == 0
    assert json.loads(cli_res.output)[0]["fecha"] == "2025-03-15"


def test_t5_sdk_and_mcp_search_discovers_concept_ids_node_keys_and_rel_paths() -> None:
    assert (COMPILED_CATALOG_DIR / "catalog_manifest.json").is_file(), "Expected compiled catalog in web/public"

    cat = open_datos_bo_catalog(COMPILED_CATALOG_DIR)
    for query, expected_key in (
        ("digital_citizenship", "agetic-data:concepts/digital_citizenship"),
        ("evolucion_rin", "bcb-semanal:views/evolucion_rin"),
        ("nombres_a_ine", "ine-dpa:crosswalks/nombres_a_ine"),
        ("ine-dpa:departamentos", "ine-dpa:departamentos"),
    ):
        hits = cat.search(query)
        assert any(h.get("node_key") == expected_key for h in hits), f"Expected {expected_key} for query {query!r}"

    mcp = DatosBoMCPServer(source=COMPILED_CATALOG_DIR)
    resp = mcp.handle_message(
        json.dumps(
            {
                "jsonrpc": "2.0",
                "id": 7,
                "method": "tools/call",
                "params": {"name": "catalog_search", "arguments": {"query": "digital_citizenship", "limit": 5}},
            }
        )
    )
    assert resp is not None and resp["result"]["isError"] is False
    payload = json.loads(resp["result"]["content"][0]["text"])
    assert any(r["node_key"] == "agetic-data:concepts/digital_citizenship" for r in payload["results"])


def test_t5_mcp_concept_url_view_prefix_concept_id_fallback_and_shorthand(tmp_path: Path) -> None:
    cat_dir = tmp_path / "cat_urls"
    (cat_dir / "tables").mkdir(parents=True)
    nodes_bytes = (
        "\n".join(
            [
                json.dumps(
                    {
                        "node_key": "demo:root_chart",
                        "bundle_slug": "demo",
                        "concept_id": "root_chart",
                        "rel_path": "root_chart.md",
                        "okf_type": "View",
                        "title": "Gráfica Raíz",
                        "access_tier_hint": "L0",
                        "access_rights": "PUBLIC",
                        "allow_external_llm_context": True,
                    }
                ),
                json.dumps(
                    {
                        "node_key": "demo:dataset",
                        "bundle_slug": "demo",
                        "concept_id": "dataset",
                        "rel_path": "",
                        "okf_type": "Dataset",
                        "title": "Dataset Demo",
                        "access_tier_hint": "L0",
                        "access_rights": "PUBLIC",
                        "allow_external_llm_context": True,
                    }
                ),
            ]
        )
        + "\n"
    ).encode("utf-8")
    empty_b = b""
    bundles_b = (json.dumps({"bundle_slug": "demo", "title": "Demo"}) + "\n").encode("utf-8")
    (cat_dir / "tables" / "catalog_nodes.ndjson").write_bytes(nodes_bytes)
    (cat_dir / "tables" / "catalog_edges.ndjson").write_bytes(empty_b)
    (cat_dir / "tables" / "catalog_variables.ndjson").write_bytes(empty_b)
    (cat_dir / "tables" / "bundle_summaries.ndjson").write_bytes(bundles_b)
    (cat_dir / "catalog_manifest.json").write_text(
        json.dumps(
            {
                "catalog_format_version": "1.0.0",
                "generated_at": "2026-12-29T00:00:00Z",
                "bundles": [{"bundle_slug": "demo"}],
                "tables": {
                    "catalog_nodes": {
                        "ndjson": "tables/catalog_nodes.ndjson",
                        "sha256": hashlib.sha256(nodes_bytes).hexdigest(),
                        "rows": 2,
                    },
                    "catalog_edges": {
                        "ndjson": "tables/catalog_edges.ndjson",
                        "sha256": hashlib.sha256(empty_b).hexdigest(),
                        "rows": 0,
                    },
                    "catalog_variables": {
                        "ndjson": "tables/catalog_variables.ndjson",
                        "sha256": hashlib.sha256(empty_b).hexdigest(),
                        "rows": 0,
                    },
                    "bundle_summaries": {
                        "ndjson": "tables/bundle_summaries.ndjson",
                        "sha256": hashlib.sha256(bundles_b).hexdigest(),
                        "rows": 1,
                    },
                },
                "packs": {"docs": [], "previews": []},
            }
        ),
        encoding="utf-8",
    )

    mcp = DatosBoMCPServer(source=cat_dir)
    assert mcp._concept_url("demo:root_chart") == "https://www.andreschirinos.com/datos-bo/paquetes/demo/views/root_chart"
    assert mcp._concept_url("demo") == "https://www.andreschirinos.com/datos-bo/paquetes/demo/dataset"
    assert mcp._concept_url("unknown:../escape/concept.md") == "https://www.andreschirinos.com/datos-bo/paquetes/unknown/escape/concept"
    assert mcp._bundle_url("demo") == "https://www.andreschirinos.com/datos-bo/paquetes/demo"
    assert "#/concepto/" not in mcp._concept_url("demo:root_chart")


def test_t5_mcp_jsonrpc_protocol_bounds_invalid_params_and_error_isolation() -> None:
    assert (COMPILED_CATALOG_DIR / "catalog_manifest.json").is_file(), "Expected compiled catalog in web/public"

    mcp = DatosBoMCPServer(source=COMPILED_CATALOG_DIR)

    over_resp = mcp.handle_message('{"jsonrpc":"2.0","id":1,"method":"ping","pad":"' + ("x" * 70_000) + '"}')
    assert over_resp is not None and over_resp["error"]["code"] == -32600

    bad_params = mcp.handle_message(json.dumps({"jsonrpc": "2.0", "id": 2, "method": "tools/call", "params": [1, 2]}))
    assert bad_params is not None and bad_params["error"]["code"] == -32602

    bad_args = mcp.handle_message(
        json.dumps({"jsonrpc": "2.0", "id": 3, "method": "tools/call", "params": {"name": "catalog_search", "arguments": "bad"}})
    )
    assert bad_args is not None and bad_args["error"]["code"] == -32602

    for invalid_arg in ({"limit": True}, {"limit": 0}, {"limit": 999}, {"extra_forbidden": "1"}):
        r = mcp.handle_message(
            json.dumps(
                {
                    "jsonrpc": "2.0",
                    "id": 4,
                    "method": "tools/call",
                    "params": {"name": "catalog_search", "arguments": invalid_arg},
                }
            )
        )
        assert r is not None and r["error"]["code"] == -32602

    unk_tool = mcp.handle_message(
        json.dumps({"jsonrpc": "2.0", "id": 5, "method": "tools/call", "params": {"name": "nonexistent_tool", "arguments": {}}})
    )
    assert unk_tool is not None and unk_tool["error"]["code"] == -32601

    unk_node = mcp.handle_message(
        json.dumps(
            {
                "jsonrpc": "2.0",
                "id": 6,
                "method": "tools/call",
                "params": {"name": "catalog_get_concept", "arguments": {"node_key": "no-existe:fantasma"}},
            }
        )
    )
    assert unk_node is not None and unk_node["result"]["isError"] is True
    assert json.loads(unk_node["result"]["content"][0]["text"])["error"] == "KeyError"


def test_t5_sdk_bundle_shorthand_unique_primary_ambiguous_and_traversal_guards() -> None:
    assert (COMPILED_CATALOG_DIR / "catalog_manifest.json").is_file(), "Expected compiled catalog in web/public"

    cat = open_datos_bo_catalog(COMPILED_CATALOG_DIR)

    resolved = cat.resolve_node("bcb_semanal")
    assert resolved["node_key"] == "bcb-semanal:dataset"

    with pytest.raises(ValueError, match="referencia ambigua"):
        cat.resolve_node("ine-dpa")

    with pytest.raises(KeyError):
        cat.resolve_node("bundle-inexistente-999")

    with pytest.raises(ValueError, match="path traversal"):
        cat._read_bytes("../index.html")
