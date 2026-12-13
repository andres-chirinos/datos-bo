"""Unit tests for scripts/build_catalog.py (join_graph.json and llms.txt generation)."""

from __future__ import annotations

import hashlib
import importlib.util
import json
import re
import shutil
from pathlib import Path

import pytest

REPO_ROOT = Path(__file__).resolve().parents[2]
COMPILED_DIR = REPO_ROOT / "web" / "public"


def _load_build_catalog():
    spec = importlib.util.spec_from_file_location("build_catalog", REPO_ROOT / "scripts" / "build_catalog.py")
    assert spec and spec.loader
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def test_precompute_join_graph_schema_and_concepts() -> None:
    if not (COMPILED_DIR / "catalog_manifest.json").is_file():
        pytest.skip("compiled catalog not present in web/public")

    bc = _load_build_catalog()
    jg = bc.precompute_join_graph(COMPILED_DIR, clock="2026-12-08T00:00:00Z")

    assert jg["schema_version"] == "1.0.0"
    assert jg["generated_at"] == "2026-12-08T00:00:00Z"
    assert "ine-dpa:departamentos" in jg["classifications"]

    dpa_cls = jg["classifications"]["ine-dpa:departamentos"]
    assert dpa_cls["bundle_slug"] == "ine-dpa"
    assert isinstance(dpa_cls["datasets"], list) and len(dpa_cls["datasets"]) >= 1
    assert isinstance(dpa_cls["views"], list) and len(dpa_cls["views"]) >= 1
    assert any(d["node_key"] == "ine-dpa:departamentos" and d["coverage_mode"] == "observed" for d in dpa_cls["datasets"])

    dpa_concepts = dpa_cls["concepts"]
    la_paz = next((c for c in dpa_concepts if c["code"] == "02"), None)
    assert la_paz is not None
    assert la_paz["label"] == "Departamento de La Paz"
    assert isinstance(la_paz["present_in"], list) and len(la_paz["present_in"]) >= 1
    assert any(p["node_key"] == "ine-dpa:departamentos" and p["coverage_mode"] == "observed" and p["observed_rows"] == 1 for p in la_paz["present_in"])
    assert isinstance(la_paz["view_node_keys"], list)
    assert la_paz["coverage"]["observed_datasets"] >= 1
    assert la_paz["coverage"]["total_datasets"] == len(la_paz["present_in"])
    assert la_paz["coverage"]["total_views"] == len(la_paz["view_node_keys"])

    # Both directed orientations exist for delitos-fiscalia <-> ine-dpa:departamentos
    fwd = next(
        (
            p
            for p in jg["pairs"]
            if p["source_node_key"] == "delitos-fiscalia:dataset"
            and p["target_node_key"] == "ine-dpa:departamentos"
            and p["classification"] == "ine-dpa:departamentos"
        ),
        None,
    )
    rev = next(
        (
            p
            for p in jg["pairs"]
            if p["source_node_key"] == "ine-dpa:departamentos"
            and p["target_node_key"] == "delitos-fiscalia:dataset"
            and p["classification"] == "ine-dpa:departamentos"
        ),
        None,
    )
    assert fwd is not None and rev is not None
    assert fwd["mode"] == "crosswalk"
    assert fwd["left_crosswalk_node_key"] == "ine-dpa:crosswalks/nombres_a_ine"
    assert "WITH left_ctx AS (" in fwd["cte_sql"]
    assert "{{CONCEPT_CODE_SQL}}" in fwd["cte_concept_sql_template"]
    assert "{{CONCEPT_LABEL_SQL}}" in fwd["cte_concept_sql_template"]
    assert "{{CONCEPT_CODE_SQL}}" in fwd["raw_concept_sql_template"]


def test_rewrite_llms_txt_absolute_encoded_urls_and_sha256_parity(tmp_path: Path) -> None:
    if not (COMPILED_DIR / "catalog_manifest.json").is_file():
        pytest.skip("compiled catalog not present in web/public")

    bc = _load_build_catalog()
    out_dir = tmp_path / "public"
    out_dir.mkdir()
    shutil.copy2(COMPILED_DIR / "catalog_manifest.json", out_dir / "catalog_manifest.json")

    portal_cfg = {
        "site_title": "Datos Bolivia — Test",
        "catalog_url": "https://datos-bolivia.github.io/catalogo-datamesh/",
        "mcp_url": "https://mcp-datos-bo.andreschirinos.com/mcp",
    }
    bc.rewrite_llms_txt(COMPILED_DIR, out_dir, portal_cfg)

    llms_bytes = (out_dir / "llms.txt").read_bytes()
    llms_text = llms_bytes.decode("utf-8")
    llms_full_bytes = (out_dir / "llms-full.txt").read_bytes()
    llms_full_text = llms_full_bytes.decode("utf-8")

    # Zero bare relative .md links
    assert not re.search(r"\]\([^h][^)]*\.md\)", llms_text)
    assert "https://datos-bolivia.github.io/catalogo-datamesh/catalog_manifest.json" in llms_text
    assert "https://datos-bolivia.github.io/catalogo-datamesh/join_graph.json" in llms_text
    assert "https://mcp-datos-bo.andreschirinos.com/mcp" in llms_text
    # Slash-containing node_keys MUST be percent-encoded (%2F) for React Router concepto/:nodeKey
    assert "%2F" in llms_text
    assert "/#/concepto/ine-dpa%3Acrosswalks%2Fnombres_a_ine" in llms_text

    # llms-full.txt preserves Tier-2 documentation content (much larger than short llms.txt)
    assert len(llms_full_text) > len(llms_text) * 2

    # catalog_manifest.json discovery sha256 matches written bytes exactly
    mf = json.loads((out_dir / "catalog_manifest.json").read_text(encoding="utf-8"))
    assert mf["discovery"]["llms_txt"]["sha256"] == hashlib.sha256(llms_bytes).hexdigest()
    assert mf["discovery"]["llms_full_txt"]["sha256"] == hashlib.sha256(llms_full_bytes).hexdigest()

    # Unsafe http:// mcp_url is omitted without crashing offline
    bc.rewrite_llms_txt(COMPILED_DIR, out_dir, {**portal_cfg, "mcp_url": "http://evil.local/mcp"})
    assert "http://evil.local/mcp" not in (out_dir / "llms.txt").read_text(encoding="utf-8")


def test_remote_csv_admission_encoding_delimiter_and_caching(monkeypatch: pytest.MonkeyPatch) -> None:
    import io

    bc = _load_build_catalog()
    latin1_semi = "departamento;valor\nPotosí;123.5\nÑuflo de Chávez;45\n".encode("latin-1")

    calls = 0

    class _FakeResp:
        def __init__(self, body: bytes, content_type: str = "text/csv") -> None:
            self._buf = io.BytesIO(body)
            self.headers = {"Content-Type": content_type}

        def read(self, size: int = -1) -> bytes:
            return self._buf.read(size)

        def __enter__(self):
            return self

        def __exit__(self, *_a):
            return None

    class _FakeOpener:
        def open(self, req, timeout=10):
            nonlocal calls
            calls += 1
            if "html" in req.full_url:
                return _FakeResp(b"<!doctype html><html>login</html>", "text/html")
            return _FakeResp(latin1_semi)

    monkeypatch.setattr(bc, "_assert_public_https_url", lambda url, **_kw: url)
    monkeypatch.setattr(bc.urllib.request, "build_opener", lambda *_a, **_kw: _FakeOpener())

    node = {"node_key": "demo:dataset", "bundle_slug": "demo", "access_tier_hint": "L0", "access_rights": "PUBLIC"}
    doc = {
        "distributions": [
            {"ref": "https://example.org/html_page.csv", "media_type": "text/csv"},
            {"ref": "https://example.org/data.csv", "media_type": "text/csv"},
        ]
    }
    cache: dict[str, tuple[bytes | None, str]] = {}
    rows, origin = bc._load_source_csv_rows(node, doc, {}, local_only=False, remote_cache=cache)
    assert origin == "remote_csv"
    assert len(rows) == 2
    assert rows[0]["departamento"] == "Potosí"
    assert rows[1]["departamento"] == "Ñuflo de Chávez"
    assert calls == 2

    # Second load hits remote_cache with zero additional HTTP calls
    rows2, origin2 = bc._load_source_csv_rows(node, doc, {}, local_only=False, remote_cache=cache)
    assert origin2 == "remote_csv" and len(rows2) == 2
    assert calls == 2


def test_precompute_view_previews_cross_dataset_cte_duckdb(monkeypatch: pytest.MonkeyPatch) -> None:
    if not (COMPILED_DIR / "catalog_manifest.json").is_file():
        pytest.skip("compiled catalog not present in web/public")
    assert importlib.util.find_spec("duckdb") is not None, (
        "duckdb is required to precompute multi-dataset CTE views (install datos-bo[dev,duckdb])"
    )

    bc = _load_build_catalog()
    bundle_dirs = sorted(
        p for p in (REPO_ROOT / "knowledge" / "bundles").iterdir() if p.is_dir() and (p / "index.md").is_file()
    )
    delitos_csv = b"caso,hecho_departamento\n1,LA PAZ\n2,LA PAZ\n3,POTOSI\n4,SANTA CRUZ\n"
    real_load = bc._load_source_csv_rows

    def _mock_load(source_node, source_doc, bundle_dirs_by_slug, **kwargs):
        if source_node.get("node_key") == "delitos-fiscalia:dataset":
            return bc._parse_csv_bytes_to_dicts(delitos_csv), "remote_csv"
        return real_load(source_node, source_doc, bundle_dirs_by_slug, **kwargs)

    monkeypatch.setattr(bc, "_load_source_csv_rows", _mock_load)
    previews = bc.precompute_view_previews(
        COMPILED_DIR,
        bundle_dirs,
        local_only=True,
        clock="2026-12-08T00:00:00Z",
    )
    cruce = previews["items"].get("ine-dpa:views/cruce_delitos_departamentos")
    assert cruce is not None
    assert cruce["status"] == "ready"
    assert cruce["source_node_keys"] == ["ine-dpa:departamentos", "delitos-fiscalia:dataset"]
    assert cruce["classification"] == "ine-dpa:departamentos"
    assert len(cruce["bars"]) >= 3
    by_label = {b["label"]: b["value"] for b in cruce["bars"]}
    assert by_label["Potosí"] > 0 and by_label["La Paz"] > 0


def test_count_concept_occurrences_zero_padding_and_dots() -> None:
    bc = _load_build_catalog()
    rows_mun = [{"cod_ine": "10101"}, {"cod_ine": "20101"}, {"cod_ine": "020101"}]
    counts_mun = bc._count_concept_occurrences(
        rows_mun,
        field_name="cod_ine",
        field_type="integer",
        width=6,
        code_by_norm={"010101": "010101", "020101": "020101"},
        unique_alias_to_code={},
        cw_rows=None,
    )
    assert counts_mun == {"010101": 1, "020101": 2}

    rows_dep = [{"departamento": "la.paz"}, {"departamento": "SANTA CRUZ"}, {"departamento": "potosi"}]
    counts_dep = bc._count_concept_occurrences(
        rows_dep,
        field_name="departamento",
        field_type="string",
        width=2,
        code_by_norm={"02": "02", "05": "05", "07": "07"},
        unique_alias_to_code={"la paz": "02", "potosi": "05", "santa cruz": "07"},
        cw_rows=None,
    )
    assert counts_dep == {"02": 1, "05": 1, "07": 1}


def test_derive_local_bundle_slug_and_publisher_fallback(tmp_path: Path) -> None:
    bc = _load_build_catalog()

    # 1. Local slug derivation follows ODKN precedence (did -> base_uri -> dirname)
    b_did = tmp_path / "dir-one"
    b_did.mkdir()
    (b_did / "index.md").write_text(
        "---\ntitle: One\nx-odkn:\n  did: did:web:example.org:custom-slug\n  base_uri: https://example.org/ignored/\n---\n",
        encoding="utf-8",
    )
    assert bc._derive_local_bundle_slug(b_did) == "custom-slug"

    b_uri = tmp_path / "dir-two"
    b_uri.mkdir()
    (b_uri / "index.md").write_text(
        "---\ntitle: Two\nx-odkn:\n  base_uri: https://example.org/repo/odkn/\n---\n",
        encoding="utf-8",
    )
    assert bc._derive_local_bundle_slug(b_uri) == "odkn"

    # 2. Publisher fallback from x-odkn.metadata[].publisher when x-datos-bo.attributions is absent
    ext_bundle = tmp_path / "obscd"
    (ext_bundle / "datasets").mkdir(parents=True)
    (ext_bundle / "datasets" / "obscd_dossier.md").write_text(
        "---\ntype: Dataset\ntitle: OBSCD\nx-odkn:\n  metadata:\n    - path: /datasets/datapackage.yaml\n      publisher:\n        name: OBSCD\n        ref: https://obscd.mingobierno.gob.bo/node/350\n---\n",
        encoding="utf-8",
    )

    export_dir = tmp_path / "export"
    (export_dir / "tables").mkdir(parents=True)
    (export_dir / "packs").mkdir(parents=True)
    (export_dir / "tables" / "catalog_nodes.ndjson").write_text(
        "\n".join(
            [
                json.dumps(
                    {
                        "node_key": "obscd:datasets/obscd_dossier",
                        "bundle_slug": "obscd",
                        "okf_type": "Dataset",
                        "rel_path": "datasets/obscd_dossier.md",
                        "doc_pack": "packs/docs-obscd-000.json",
                        "access_rights": "PUBLIC",
                        "access_tier_hint": "L0",
                    }
                ),
                json.dumps(
                    {
                        "node_key": "obscd:concepts/territorio",
                        "bundle_slug": "obscd",
                        "okf_type": "Concept",
                        "rel_path": "concepts/territorio.md",
                        "doc_pack": "packs/docs-obscd-000.json",
                        "access_rights": "PUBLIC",
                        "access_tier_hint": None,
                    }
                ),
            ]
        )
        + "\n",
        encoding="utf-8",
    )
    (export_dir / "tables" / "catalog_variables.ndjson").write_text("", encoding="utf-8")
    (export_dir / "packs" / "docs-obscd-000.json").write_text(
        json.dumps(
            {
                "items": {
                    "obscd:datasets/obscd_dossier": {"extensions": {}, "distributions": []},
                    "obscd:concepts/territorio": {"extensions": {}, "distributions": []},
                }
            }
        ),
        encoding="utf-8",
    )

    idx = bc.precompute_attributions_and_quality_index(
        export_dir,
        clock="2026-12-12T00:00:00Z",
        bundle_dirs_by_slug={"obscd": ext_bundle},
        fallback_attrs_by_bundle={
            "obscd": [{"name": "Ignored Fallback", "role": "curator"}],
            "inmobiliaria-bo": [{"name": "Andres Chirinos", "role": "curator", "uri": "https://github.com/andres-chirinos/inmobiliaria-bo"}],
        },
    )
    expected = [{"name": "OBSCD", "role": "publisher", "uri": "https://obscd.mingobierno.gob.bo/node/350"}]
    assert idx["by_bundle"]["obscd"] == expected
    assert idx["by_node"]["obscd:datasets/obscd_dossier"]["attributions"] == expected
    assert idx["by_node"]["obscd:concepts/territorio"]["attributions"] == expected
    assert idx["by_bundle"]["inmobiliaria-bo"] == [
        {"name": "Andres Chirinos", "role": "curator", "uri": "https://github.com/andres-chirinos/inmobiliaria-bo"}
    ]


def test_extract_chart_preview_multi_chart_kinds() -> None:
    bc = _load_build_catalog()

    # 1. Area time series
    area_spec = bc._resolve_vega_preview_spec(
        {
            "mark": {"type": "area", "line": True},
            "encoding": {
                "x": {"field": "fecha", "type": "temporal", "title": "Mes"},
                "y": {"field": "ipc", "type": "quantitative", "title": "IPC (%)"},
            },
        },
        "",
    )
    assert area_spec["chart_kind"] == "area"
    area_out = bc._extract_chart_preview_from_rows(
        [{"fecha": "2024-01-01", "ipc": "3.1"}, {"fecha": "2024-02-01", "ipc": "4.2"}],
        chart_kind="area",
        x_field="fecha",
        y_field="ipc",
        c_field="",
        x_title="Mes",
        y_title="IPC (%)",
    )
    assert area_out["has_data"] is True
    assert len(area_out["series"]) == 1 and len(area_out["series"][0]["points"]) == 2

    # 2. Bubble scatter plot
    scatter_spec = bc._resolve_vega_preview_spec(
        {
            "mark": {"type": "circle"},
            "encoding": {
                "x": {"field": "pob", "type": "quantitative", "title": "Población"},
                "y": {"field": "cartera", "type": "quantitative", "title": "Cartera"},
                "size": {"field": "per_cap", "type": "quantitative", "title": "Per cápita"},
                "tooltip": [{"field": "dep", "type": "nominal"}],
            },
        },
        "",
    )
    assert scatter_spec["chart_kind"] == "scatter"
    assert scatter_spec["label_field"] == "dep"
    scatter_out = bc._extract_chart_preview_from_rows(
        [
            {"dep": "Santa Cruz", "pob": "3115386", "cartera": "8368", "per_cap": "2686"},
            {"dep": "La Paz", "pob": "3022566", "cartera": "4681", "per_cap": "1548"},
        ],
        chart_kind="scatter",
        x_field="pob",
        y_field="cartera",
        c_field="",
        x_title="Población",
        y_title="Cartera",
        size_field="per_cap",
        label_field="dep",
    )
    assert scatter_out["has_data"] is True
    assert scatter_out["points"][0]["label"] == "Santa Cruz"
    assert scatter_out["points"][0]["size"] == 2686.0

    # 3. Donut composition (excludes 0-vote entries and computes percentages)
    donut_spec = bc._resolve_vega_preview_spec(
        {
            "mark": {"type": "arc", "innerRadius": 64},
            "encoding": {
                "theta": {"field": "votos", "type": "quantitative", "title": "Votos"},
                "color": {"field": "partido", "type": "nominal", "title": "Partido"},
            },
        },
        "",
    )
    assert donut_spec["chart_kind"] == "donut"
    donut_out = bc._extract_chart_preview_from_rows(
        [
            {"partido": "A", "votos": "600"},
            {"partido": "B", "votos": "400"},
            {"partido": "C", "votos": "0"},
        ],
        chart_kind="donut",
        x_field="",
        y_field="",
        c_field="partido",
        x_title="",
        y_title="",
        theta_field="votos",
        theta_title="Votos",
    )
    assert donut_out["has_data"] is True
    assert donut_out["total_value"] == 1000.0
    assert [(s["label"], s["pct"]) for s in donut_out["slices"]] == [("A", 60.0), ("B", 40.0)]

    # 4. Geographic map (Bolivia points from SQL lat/lon + GeoJSON detection)
    gj = json.dumps(
        {
            "type": "FeatureCollection",
            "features": [
                {
                    "type": "Feature",
                    "properties": {"departamento": "Santa Cruz", "poblacion_2024": 3115386},
                    "geometry": {"type": "Point", "coordinates": [-63.1821, -17.7833]},
                }
            ],
        }
    )
    map_spec = bc._resolve_vega_preview_spec(
        {
            "mark": {"type": "bar"},
            "encoding": {
                "y": {"field": "departamento", "type": "nominal"},
                "x": {"field": "poblacion_2024", "type": "quantitative", "title": "Población 2024"},
            },
        },
        gj,
    )
    assert map_spec["chart_kind"] == "map"
    map_out = bc._extract_chart_preview_from_rows(
        [
            {"departamento": "Santa Cruz", "sigla": "SCZ", "capital": "Santa Cruz de la Sierra", "lat": "-17.7833", "lon": "-63.1821", "poblacion_2024": "3115386"},
            {"departamento": "La Paz", "sigla": "LPZ", "capital": "La Paz", "lat": "-16.5", "lon": "-68.15", "poblacion_2024": "3022566"},
        ],
        chart_kind="map",
        x_field="poblacion_2024",
        y_field="departamento",
        c_field="",
        x_title="Población 2024",
        y_title="Departamento",
        geojson_code=gj,
    )
    assert map_out["has_data"] is True
    assert len(map_out["geo_points"]) == 2
    assert map_out["geo_points"][0]["sigla"] == "SCZ"
    assert len(map_out["bars"]) == 2


def test_fetch_external_bundle_uses_sparse_checkout_for_subpath(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    import subprocess

    bc = _load_build_catalog()
    sha = "8" * 40
    recorded_cmds: list[list[str]] = []

    def _fake_run(cmd, *args, **kwargs):
        recorded_cmds.append(list(cmd))
        # Simulate checked-out subpath directory on checkout
        if "checkout" in cmd:
            target = tmp_path / "_clones" / "geodatos" / "bundles" / "catalogo"
            target.mkdir(parents=True, exist_ok=True)
            (target / "index.md").write_text("---\ntitle: Geodatos\n---\n", encoding="utf-8")
        stdout = f"{sha}\n" if "rev-parse" in cmd else ""
        return subprocess.CompletedProcess(cmd, 0, stdout=stdout)

    monkeypatch.setattr(bc.subprocess, "run", _fake_run)

    out_path = bc.fetch_external_bundle(
        {
            "id": "geodatos",
            "repo": "https://github.com/andres-chirinos/geodatos.git",
            "sha": sha,
            "subpath": "bundles/catalogo",
            "max_size_mb": 50,
        },
        tmp_path,
    )
    assert out_path == tmp_path / "bundles" / "geodatos"
    assert (out_path / "index.md").is_file()
    assert any(cmd[-3:] == ["sparse-checkout", "init", "--cone"] for cmd in recorded_cmds)
    assert any(cmd[-3:] == ["sparse-checkout", "set", "bundles/catalogo"] for cmd in recorded_cmds)
    assert any("--filter=blob:none" in cmd and "fetch" in cmd for cmd in recorded_cmds)

    # Rejects path traversal in subpath
    with pytest.raises(RuntimeError, match="invalid subpath"):
        bc.fetch_external_bundle(
            {
                "id": "bad",
                "repo": "https://github.com/andres-chirinos/geodatos.git",
                "sha": sha,
                "subpath": "../outside",
                "max_size_mb": 50,
            },
            tmp_path,
        )
