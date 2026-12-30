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

    # Compact hierarchical llms.txt (< 20 KB) with zero bare relative .md links
    assert len(llms_bytes) < 20 * 1024, f"llms.txt too large: {len(llms_bytes)} bytes"
    assert not re.search(r"\]\([^h][^)]*\.md\)", llms_text)
    assert "https://datos-bolivia.github.io/catalogo-datamesh/catalog_manifest.json" in llms_text
    assert "https://datos-bolivia.github.io/catalogo-datamesh/join_graph.json" in llms_text
    assert "https://datos-bolivia.github.io/catalogo-datamesh/.well-known/odkn.json" in llms_text
    assert "https://datos-bolivia.github.io/catalogo-datamesh/.well-known/agent-skills.json" in llms_text
    assert "https://datos-bolivia.github.io/catalogo-datamesh/api/index.json" in llms_text
    assert "https://datos-bolivia.github.io/catalogo-datamesh/llms-full.txt" in llms_text
    assert "https://datos-bolivia.github.io/catalogo-datamesh/index.md" in llms_text
    assert "https://datos-bolivia.github.io/catalogo-datamesh/catalogo.md" in llms_text
    assert "https://mcp-datos-bo.andreschirinos.com/mcp" in llms_text
    # Canonical /paquetes/<bundle>.md URLs (zero legacy #/concepto/ or #/buscador links)
    assert "#/concepto/" not in llms_text
    assert "/#/buscador" not in llms_text
    assert "#/concepto/" not in llms_full_text
    assert "/paquetes/ine-dpa.md" in llms_text
    assert "/paquetes/ine-dpa/crosswalks/nombres_a_ine" in llms_full_text

    # llms-full.txt preserves Tier-2 documentation content (much larger than compact llms.txt)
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


def test_portal_config_canonical_url_environment_dashboards_and_webp_previews() -> None:
    cfg = json.loads((REPO_ROOT / "config" / "portal.config.json").read_text(encoding="utf-8"))
    assert cfg["catalog_url"] == "https://www.andreschirinos.com/datos-bo"

    dashboards = cfg.get("environment_dashboards")
    assert isinstance(dashboards, list) and len(dashboards) >= 15
    kinds = {d["kind"] for d in dashboards}
    assert kinds == {"federated_odkn", "ecosystem"}
    ids = {d["id"] for d in dashboards}
    for req_id in ("datos-bo-stats", "obscd", "ine-data", "bcb-data", "seprec-data", "obs-organo-judicial", "portales-mp"):
        assert req_id in ids

    forbidden_jargon = re.compile(
        r"\b(?:ODKN|DSSE|ODRL|TLP:CLEAR|TLP:GREEN|L[0-3]|bbox|drift_status)\b",
        re.IGNORECASE,
    )
    for d in dashboards:
        assert str(d["dashboard_url"]).startswith("https://")
        for fld in ("title", "description", "institution", "coverage"):
            if d.get(fld):
                assert not forbidden_jargon.search(str(d[fld])), f"Jargon leak in {d['id']}.{fld}: {d[fld]}"
        prev = str(d.get("preview_image") or "")
        assert prev.startswith("dashboards/") and prev.endswith(".webp")
        webp_file = REPO_ROOT / "config" / prev
        assert webp_file.is_file(), f"Missing preview file {webp_file}"
        raw = webp_file.read_bytes()
        assert raw[:4] == b"RIFF" and raw[8:12] == b"WEBP" and len(raw) > 2000


def test_owid_view_packs_full_resolution_and_bolivia_cartography() -> None:
    import csv

    if not (COMPILED_DIR / "catalog_manifest.json").is_file():
        pytest.skip("compiled catalog not present in web/public")

    bc = _load_build_catalog()
    nodes = bc._read_ndjson(COMPILED_DIR / "tables" / "catalog_nodes.ndjson")
    view_nodes = [n for n in nodes if n.get("okf_type") == "View"]
    assert len(view_nodes) >= 35  # 25 local + >= 12 curated federated views

    fed_status = json.loads((COMPILED_DIR / "federation_status.json").read_text(encoding="utf-8"))
    is_federated = not bool(fed_status.get("local_only"))

    required_keys = {
        "node_key",
        "bundle_slug",
        "view_path",
        "title",
        "subtitle",
        "chart_kind",
        "map_level",
        "unit",
        "time_field",
        "entity_field",
        "value_fields",
        "columns",
        "rows",
        "key_insights",
        "methodology_notes",
        "sources_summary",
        "sql_query",
    }

    loaded_packs: dict[str, dict] = {}
    for vn in view_nodes:
        bslug = vn["bundle_slug"]
        if bslug not in loaded_packs:
            pack_path = COMPILED_DIR / "packs" / f"views-{bslug}.json"
            assert pack_path.is_file(), f"Missing OWID view pack {pack_path}"
            loaded_packs[bslug] = json.loads(pack_path.read_text(encoding="utf-8"))
        payload = loaded_packs[bslug].get(vn["node_key"])
        assert payload is not None, f"Missing {vn['node_key']} in views-{bslug}.json"
        assert required_keys.issubset(payload.keys())
        assert payload["view_path"].startswith("views/") and not payload["view_path"].endswith(".md")
        col_names = {c["name"] for c in payload["columns"]}
        if not payload["rows"]:
            assert payload["map_level"] is None
            assert payload["time_field"] is None
            assert payload["entity_field"] is None
            assert payload.get("entity_code_field") is None
        else:
            if payload["entity_field"] is not None:
                assert payload["entity_field"] in col_names
            if payload["time_field"] is not None:
                assert payload["time_field"] in col_names
            assert (payload["map_level"] is not None) == (payload.get("entity_code_field") == "codigo_ine"), (
                f"map_level / entity_code_field mismatch on {vn['node_key']}: "
                f"map_level={payload['map_level']!r}, entity_code_field={payload.get('entity_code_field')!r}"
            )

    # Verify manifest["packs"] schema invariance (no extra "views" key in catalog_manifest.json)
    manifest = json.loads((COMPILED_DIR / "catalog_manifest.json").read_text(encoding="utf-8"))
    assert set(manifest["packs"].keys()).issubset({"docs", "previews"})

    view_previews = json.loads((COMPILED_DIR / "view_previews.json").read_text(encoding="utf-8"))["items"]
    assert view_previews["bo-mortalidad:views/evolucion_decesos_mensual"]["map_level"] is None
    assert view_previews["elecciones-bolivia:views/resultados_nacionales_2020"]["map_level"] is None
    assert loaded_packs["bo-mortalidad"]["bo-mortalidad:views/evolucion_decesos_mensual"]["map_level"] is None
    assert loaded_packs["elecciones-bolivia"]["elecciones-bolivia:views/resultados_nacionales_2020"]["map_level"] is None

    if is_federated:
        # Every single View across all packs MUST be ready with >= 2 columns and >= 1 row (38/38 ready!)
        for vn in view_nodes:
            v_payload = loaded_packs[vn["bundle_slug"]][vn["node_key"]]
            assert v_payload["status"] == "ready", f"Non-ready view {vn['node_key']}: {v_payload['status']}"
            assert len(v_payload["columns"]) >= 2, f"Expected >= 2 columns on {vn['node_key']}"
            assert len(v_payload["rows"]) >= 1, f"Expected >= 1 row on {vn['node_key']}"
            assert (v_payload["map_level"] is not None) == (v_payload.get("entity_code_field") == "codigo_ine")

        anh_view = loaded_packs["anh-dispatch-reports"]["anh-dispatch-reports:views/despacho_combustibles_departamento"]
        assert anh_view["status"] == "ready"
        assert anh_view["map_level"] == "departamento"
        assert anh_view["entity_code_field"] == "codigo_ine"
        assert {r["codigo_ine"] for r in anh_view["rows"]} == {f"{i:02d}" for i in range(1, 10)}

        # Full-resolution untruncated series & municipal counts
        rin = loaded_packs["bcb-semanal"]["bcb-semanal:views/evolucion_rin"]
        assert len(rin["rows"]) > 200
        ipc = loaded_packs["indicadores-inflacion"]["indicadores-inflacion:views/inflacion_mensual"]
        assert len(ipc["rows"]) > 48
        fx = loaded_packs["dolares"]["dolares:views/tipo_cambio"]
        assert len(fx["rows"]) > 100
        muni_mort = loaded_packs["ine-dpa"]["ine-dpa:views/cruce_mortalidad_municipios"]
        assert muni_mort["map_level"] == "municipio"
        assert len(muni_mort["rows"]) >= 300
        assert all(len(str(r["codigo_ine"])) == 6 for r in muni_mort["rows"][:20])

        for fed_view_bundle, fed_view_key in (
            ("ine-dpa", "ine-dpa:views/seguridad_ciudadana_departamentos_obscd"),
            ("ine-dpa", "ine-dpa:views/nacidos_vivos_municipios_snis"),
            ("catalogo-ine", "catalogo-ine:views/balanza_comercial_historica_bocomex"),
            ("catalogo-ine", "catalogo-ine:views/estudios_microdatos_anda_ine"),
            ("ine-dpa", "ine-dpa:views/mercado_inmobiliario_departamentos"),
            ("oil-stations", "oil-stations:views/despacho_mayorista_combustibles_ypfb"),
            ("universities-institutes", "universities-institutes:views/produccion_cientifica_anual_ciencia"),
            ("bcb-semanal", "bcb-semanal:views/bolivianizacion_sistema_financiero_bcb"),
            ("ine-dpa", "ine-dpa:views/empresas_registradas_departamentos_seprec"),
            ("ine-dpa", "ine-dpa:views/feminicidios_departamentos_organo_judicial"),
        ):
            fp = loaded_packs[fed_view_bundle][fed_view_key]
            assert fp["status"] == "ready", f"Expected ready status for {fed_view_key}, got {fp['status']}"
            assert len(fp["rows"]) >= 4

    # Verify authentic 9-department and 343-municipality Bolivia cartography
    dept_geo = json.loads((COMPILED_DIR / "geo" / "bolivia_departamentos.json").read_text(encoding="utf-8"))
    assert dept_geo["feature_count"] == 9
    assert {f["codigo"] for f in dept_geo["features"]} == {f"{i:02d}" for i in range(1, 10)}
    for f in dept_geo["features"]:
        assert f["vertex_count"] >= 10
        assert f["svg_path"].startswith("M ") and f["svg_path"].endswith("Z")
        assert f["svg_path"].count("L ") > 50

    muni_geo = json.loads((COMPILED_DIR / "geo" / "bolivia_municipios.json").read_text(encoding="utf-8"))
    assert muni_geo["feature_count"] == 343
    with (REPO_ROOT / "knowledge" / "bundles" / "ine-dpa" / "municipios.csv").open(encoding="utf-8") as fh:
        dpa_muni_codes = {row["codigo_ine"].strip() for row in csv.DictReader(fh)}
    assert {f["codigo"] for f in muni_geo["features"]} == dpa_muni_codes
    assert muni_geo["total_vertices"] > 10000
    assert min(f["vertex_count"] for f in muni_geo["features"]) >= 10


def test_enrich_bundles_overview_markdown_concept_groups_and_manifest_sha256() -> None:
    if not (COMPILED_DIR / "catalog_manifest.json").is_file():
        pytest.skip("compiled catalog not present in web/public")

    bc = _load_build_catalog()
    bundles_bytes = (COMPILED_DIR / "tables" / "bundle_summaries.ndjson").read_bytes()
    nodes_bytes = (COMPILED_DIR / "tables" / "catalog_nodes.ndjson").read_bytes()
    manifest = json.loads((COMPILED_DIR / "catalog_manifest.json").read_text(encoding="utf-8"))
    assert manifest["tables"]["bundle_summaries"]["sha256"] == hashlib.sha256(bundles_bytes).hexdigest()
    assert manifest["tables"]["catalog_nodes"]["sha256"] == hashlib.sha256(nodes_bytes).hexdigest()

    bundle_rows = bc._read_ndjson(COMPILED_DIR / "tables" / "bundle_summaries.ndjson")
    node_rows = bc._read_ndjson(COMPILED_DIR / "tables" / "catalog_nodes.ndjson")
    assert manifest["tables"]["bundle_summaries"]["rows"] == len(bundle_rows)
    assert manifest["tables"]["catalog_nodes"]["rows"] == len(node_rows)
    by_slug = {r["bundle_slug"]: r for r in bundle_rows}
    compiled_slugs = set(by_slug.keys())

    for slug, row in by_slug.items():
        assert isinstance(row.get("node_count"), int) and row["node_count"] == row["concept_count"] > 0
        assert isinstance(row.get("overview_markdown"), str) and len(row["overview_markdown"].strip()) > 0
        assert not row["overview_markdown"].lstrip().startswith("---"), f"Frontmatter leak in {slug}"
        assert row.get("repo_url") and str(row["repo_url"]).startswith("https://")
        assert not str(row["repo_url"]).endswith(".git")
        assert row.get("commit_sha") and re.fullmatch(r"[0-9a-f]{40}", str(row["commit_sha"]))

        groups = row.get("concept_groups")
        assert isinstance(groups, dict)
        total_grouped = sum(len(items) for items in groups.values())
        assert total_grouped == row["concept_count"], f"Count mismatch on {slug}: {total_grouped} != {row['concept_count']}"
        for items in groups.values():
            for it in items:
                assert not it["relative_path"].endswith(".md")

        if row.get("expanded_bundle_slug"):
            assert row["expanded_bundle_slug"] in compiled_slugs
        if row.get("related_bundle_slug"):
            assert row["related_bundle_slug"] in compiled_slugs

    assert (
        by_slug["datos-bo-stats"].get("dashboard_url")
        == "https://www.andreschirinos.com/datos-bo-stats/"
    )

    fed_status = json.loads((COMPILED_DIR / "federation_status.json").read_text(encoding="utf-8"))
    if not fed_status.get("local_only"):
        assert by_slug["bcb-semanal"]["expanded_bundle_slug"] == "bcb-data"
        assert by_slug["bcb-data"]["related_bundle_slug"] == "bcb-semanal"
        assert by_slug["catalogo-ine"]["expanded_bundle_slug"] == "ine-data"
        assert by_slug["ine-data"]["related_bundle_slug"] == "catalogo-ine"
        assert by_slug["obscd"]["dashboard_url"] == "https://www.andreschirinos.com/obscd/"


def test_enrich_docs_wiki_meta_labels_qid_sources_territorial_and_4_statement_boxes() -> None:
    if not (COMPILED_DIR / "catalog_manifest.json").is_file():
        pytest.skip("compiled catalog not present in web/public")

    manifest = json.loads((COMPILED_DIR / "catalog_manifest.json").read_text(encoding="utf-8"))
    doc_entries = manifest["packs"]["docs"]
    assert len(doc_entries) >= 27

    all_docs: dict[str, dict] = {}
    for entry in doc_entries:
        pack_file = COMPILED_DIR / entry["path"]
        raw_bytes = pack_file.read_bytes()
        assert entry["sha256"] == hashlib.sha256(raw_bytes).hexdigest(), f"SHA mismatch on {entry['path']}"
        assert entry["bytes"] == len(raw_bytes), f"Byte count mismatch on {entry['path']}"
        pack_json = json.loads(raw_bytes.decode("utf-8"))
        for nk, doc_item in pack_json.get("items", {}).items():
            wm = doc_item.get("wiki_meta")
            assert isinstance(wm, dict), f"Missing wiki_meta on {nk}"
            assert not re.search(
                r"-\d+\.\d+|\bbbox\b",
                str(wm.get("territorial_label") or ""),
                re.IGNORECASE,
            )
            stmts = wm.get("statements")
            assert isinstance(stmts, dict)
            assert set(stmts.keys()) == {"semantic", "distributions", "schema_contracts", "provenance_governance"}
            for box_items in stmts.values():
                for st in box_items:
                    assert not re.search(r"(?:^|[\s\[,])-\d{1,2}\.\d{2,}", str(st.get("value_label") or ""))
            all_docs[nk] = doc_item

    # Identity Wikidata Q-IDs extracted accurately
    eq_wm = all_docs["sismos:concepts/earthquake"]["wiki_meta"]
    assert eq_wm["wikidata_qid"] == "Q7944"
    assert eq_wm["labels"].get("pref_label")

    ag_wm = all_docs["agetic-data:concepts/digital_citizenship"]["wiki_meta"]
    assert ag_wm["wikidata_qid"] == "Q131303207"
    assert ag_wm["labels"]["alt_label"] == ["Ciudadano Digital", "E-citizenship"]

    # Anti-Q750 false-identity trap: dct:spatial -> Q750 MUST NOT pollute wikidata_qid
    dgb_wm = all_docs["datos-gob-bo:dataset"]["wiki_meta"]
    assert dgb_wm["wikidata_qid"] is None
    assert any(
        s.get("property_id") == "dct:spatial" and s.get("qid") == "Q750"
        for s in dgb_wm["statements"]["provenance_governance"]
    )

    # Footnote sources[] extraction
    anh_var_wm = all_docs["anh-dispatch-reports:variables/departamento"]["wiki_meta"]
    src_ids = {s["id"] for s in anh_var_wm["sources"]}
    assert {"contrato-local", "clasificador-ine"}.issubset(src_ids)

    # Territorial labels & Crosswalk cardinality/validity statement
    assert all_docs["ine-dpa:departamentos"]["wiki_meta"]["territorial_label"] == "Nacional · 9 departamentos"
    assert all_docs["ine-dpa:municipios"]["wiki_meta"]["territorial_label"] == "Municipal · 339 municipios"

    cw_sem = all_docs["ine-dpa:crosswalks/nombres_a_ine"]["wiki_meta"]["statements"]["semantic"]
    assert any(s.get("property_id") == "xkos:correspondence" and "1:1" in s.get("value_label", "") for s in cw_sem)


def test_zero_layer1_technical_jargon_across_bundles_nodes_and_wikidata_labels() -> None:
    if not (COMPILED_DIR / "catalog_manifest.json").is_file():
        pytest.skip("compiled catalog not present in web/public")

    # Also verify Makefile wires `build: catalog` (never clobbering web/public with `build: catalog-local`)
    makefile_text = (REPO_ROOT / "Makefile").read_text(encoding="utf-8")
    assert re.search(r"^build:\s+catalog\s*$", makefile_text, re.MULTILINE)
    assert not re.search(r"^build:\s+catalog-local\b", makefile_text, re.MULTILINE)

    bc = _load_build_catalog()
    layer1_jargon_re = re.compile(
        r"\bCKAN-ODKN\b"
        r"|\b(?:ODKN|DSSE|ODRL)\b"
        r"|\bx-odkn\b"
        r"|\bOKF\s*v0\.\d+\b"
        r"|\bTLP\s*[:_-]\s*(?:CLEAR|GREEN|AMBER|RED)(?:\+STRICT)?\b"
        r"|\bL0\s*[–/-]\s*L3\b"
        r"|\bL[0-3]\b"
        r"|\b(?:drift_status|schema_drift|trust_tier|okf_type|bundle_slug|node_key|overview_markdown)\b"
        r"|\bbbox\b"
        r"|-\d{2}\.\d{2,}\s*,\s*-\d{1,2}\.\d{2,}",
        re.IGNORECASE,
    )

    def _visible_markdown_without_fences_or_link_targets(md: str) -> str:
        lines_out: list[str] = []
        in_fence = False
        for ln in md.splitlines():
            if ln.strip().startswith(("```", "~~~")):
                in_fence = not in_fence
                continue
            if not in_fence:
                # Keep visible link labels `[label](url)` -> `label`, stripping raw URL target `(url)`
                visible = re.sub(r"\[([^\]]+)\]\(([^)\s]+)\)", r"\1", ln)
                lines_out.append(visible)
        return "\n".join(lines_out)

    # 1. All bundle_summaries.ndjson rows
    bundle_rows = bc._read_ndjson(COMPILED_DIR / "tables" / "bundle_summaries.ndjson")
    assert len(bundle_rows) >= 27
    for b in bundle_rows:
        slug = b["bundle_slug"]
        for fld in ("title", "description", "dashboard_title"):
            val = str(b.get(fld) or "")
            m = layer1_jargon_re.search(val)
            assert m is None, f"Layer-1 jargon {m.group(0)!r} in bundle_summaries[{slug}].{fld}: {val}"
        vis_ov = _visible_markdown_without_fences_or_link_targets(str(b.get("overview_markdown") or ""))
        m_ov = layer1_jargon_re.search(vis_ov)
        assert m_ov is None, f"Layer-1 jargon {m_ov.group(0)!r} in bundle_summaries[{slug}].overview_markdown"
        for grp_name, grp_items in (b.get("concept_groups") or {}).items():
            for it in grp_items:
                for sub_fld in ("title", "summary"):
                    s_val = str(it.get(sub_fld) or "")
                    m_cg = layer1_jargon_re.search(s_val)
                    assert m_cg is None, (
                        f"Layer-1 jargon {m_cg.group(0)!r} in concept_groups[{slug}][{grp_name}].{sub_fld}: {s_val}"
                    )

    # 2. All catalog_nodes.ndjson rows
    node_rows = bc._read_ndjson(COMPILED_DIR / "tables" / "catalog_nodes.ndjson")
    assert len(node_rows) >= 130
    for n in node_rows:
        nk = n["node_key"]
        for fld in ("title", "summary"):
            val = str(n.get(fld) or "")
            m = layer1_jargon_re.search(val)
            assert m is None, f"Layer-1 jargon {m.group(0)!r} in catalog_nodes[{nk}].{fld}: {val}"

    # 3. All DocItem.title & WikidataStatement.{property_label, value_label} across all doc pack shards
    manifest = json.loads((COMPILED_DIR / "catalog_manifest.json").read_text(encoding="utf-8"))
    for entry in manifest["packs"]["docs"]:
        pack = json.loads((COMPILED_DIR / entry["path"]).read_text(encoding="utf-8"))
        for nk, doc_item in (pack.get("items") or {}).items():
            if doc_item.get("title"):
                m_dt = layer1_jargon_re.search(str(doc_item["title"]))
                assert m_dt is None, f"Layer-1 jargon {m_dt.group(0)!r} in DocItem[{nk}].title: {doc_item['title']}"
            wm = doc_item.get("wiki_meta") or {}
            for box_name, stmts in (wm.get("statements") or {}).items():
                for st in stmts:
                    for fld in ("property_label", "value_label"):
                        val = str(st.get(fld) or "")
                        m_st = layer1_jargon_re.search(val)
                        assert m_st is None, (
                            f"Layer-1 jargon {m_st.group(0)!r} in {nk} [{box_name}].{fld}: {val}"
                        )


def test_agent_discovery_artifacts_skills_api_and_robots(tmp_path: Path) -> None:
    if not (COMPILED_DIR / "catalog_manifest.json").is_file():
        pytest.skip("compiled catalog not present in web/public")

    bc = _load_build_catalog()
    out_dir = tmp_path / "public"
    out_dir.mkdir()
    for fname in (
        "catalog_manifest.json",
        "attributions_index.json",
        "usage_metrics.json",
        "volume_quality_index.json",
        "view_previews.json",
    ):
        src = COMPILED_DIR / fname
        if src.is_file():
            shutil.copy2(src, out_dir / fname)

    portal_cfg = json.loads((COMPILED_DIR / "portal.config.json").read_text(encoding="utf-8"))
    summary = bc.generate_agent_discovery_artifacts(COMPILED_DIR, out_dir, portal_cfg)
    assert summary["bundles"] >= 40
    assert summary["charts"] >= 30
    assert summary["nodes"] >= 1000

    # 1. /.well-known/agent-skills.json
    skills_path = out_dir / ".well-known" / "agent-skills.json"
    assert skills_path.is_file()
    skills = json.loads(skills_path.read_text(encoding="utf-8"))
    assert skills["content_signal"] == {"ai_train": True, "search": True, "ai_input": True}
    assert skills["discovery"]["llms_txt"].endswith("/llms.txt")
    assert skills["discovery"]["odkn_manifest"].endswith("/.well-known/odkn.json")
    assert skills["discovery"]["ard"].endswith("/.well-known/ard.json")
    assert skills["discovery"]["sitemap_index"].endswith("/sitemap_index.xml")
    assert skills["api_endpoints"]["charts"].endswith("/api/charts.json")
    assert skills["citations"]["doi"] == "10.5281/zenodo.22986311"
    assert "Highwire Press (citation_*)" in skills["citations"]["html_meta_standards"]
    assert set(skills["citations"]["markdown_formats"]) == {"APA", "BibTeX"}
    assert skills["markdown_mirrors"]["enabled"] is True
    assert skills["markdown_mirrors"]["media_type"] == "text/markdown"
    assert skills["markdown_mirrors"]["includes_citation_block"] is True
    assert skills["webmcp"]["api"] == "document.modelContext"
    assert skills["webmcp"]["offline_capable"] is True
    assert "buscar_catalogo_datos_bo" in skills["webmcp"]["declarative_forms"]
    webmcp_names = {t["name"] for t in skills["webmcp"]["tools"]}
    assert webmcp_names == {
        "catalog_search",
        "catalog_get_concept",
        "catalog_discover_variables",
        "catalog_joinable",
        "catalog_join_sql",
        "catalog_get_preview",
        "list_charts",
        "get_chart_data",
        "get_citation",
    }

    # 1b. /.well-known/ard.json (ARD v0.91)
    ard_path = out_dir / ".well-known" / "ard.json"
    assert ard_path.is_file()
    ard = json.loads(ard_path.read_text(encoding="utf-8"))
    assert ard["version"] == "0.91"
    ard_ids = {e["identifier"] for e in ard["entries"]}
    assert {
        "urn:air:andreschirinos.com:datos-bo:portal",
        "urn:air:andreschirinos.com:datos-bo:catalog",
        "urn:air:andreschirinos.com:datos-bo:charts",
        "urn:air:andreschirinos.com:datos-bo:llms-txt",
        "urn:air:andreschirinos.com:datos-bo:agent-skills",
        "urn:air:andreschirinos.com:datos-bo:api-index",
        "urn:air:andreschirinos.com:datos-bo:api-charts",
    }.issubset(ard_ids)
    for entry in ard["entries"]:
        assert entry["displayName"]
        assert entry["type"]
        assert entry["url"].startswith("https://www.andreschirinos.com/datos-bo")

    # 2. Static /api/ JSON endpoints (index, bundles, charts, stats) + structured citations
    api_index = json.loads((out_dir / "api" / "index.json").read_text(encoding="utf-8"))
    api_bundles = json.loads((out_dir / "api" / "bundles.json").read_text(encoding="utf-8"))
    api_charts = json.loads((out_dir / "api" / "charts.json").read_text(encoding="utf-8"))
    api_stats = json.loads((out_dir / "api" / "stats.json").read_text(encoding="utf-8"))
    assert api_index["counts"]["bundles"] == api_bundles["total"] == api_stats["catalog"]["bundles"]
    assert api_index["counts"]["charts"] == api_charts["total"] == api_stats["catalog"]["charts"]
    assert api_index["counts"]["nodes"] == api_stats["catalog"]["nodes"]
    assert api_index["endpoints"]["charts"].endswith("/api/charts.json")
    assert api_index["citation"]["doi"] == "10.5281/zenodo.22986311"
    assert "@misc{" in api_index["citation"]["bibtex"]
    assert api_bundles["bundles"][0]["markdown_url"].endswith(".md")
    assert api_bundles["bundles"][0]["citation"]["apa"]
    assert "@misc{" in api_bundles["bundles"][0]["citation"]["bibtex"]
    assert api_charts["total"] >= 30
    first_chart = api_charts["charts"][0]
    for fld in ("id", "slug", "title", "bundle_slug", "topic", "url", "data_file", "citation"):
        assert first_chart.get(fld), f"Missing chart field {fld}"
    assert first_chart["data_file"].startswith("packs/views-")
    assert "@misc{" in first_chart["citation"]["bibtex"]

    # 3. robots.txt
    robots_txt = (out_dir / "robots.txt").read_text(encoding="utf-8")
    assert "Content-Signal: ai-train=yes, search=yes, ai-input=yes" in robots_txt
    assert "Sitemap: https://www.andreschirinos.com/datos-bo/sitemap_index.xml" in robots_txt
    assert "# llms.txt: https://www.andreschirinos.com/datos-bo/llms.txt" in robots_txt
    for bot in ("GPTBot", "OAI-SearchBot", "ClaudeBot", "PerplexityBot", "Google-Extended", "CCBot", "Applebot-Extended"):
        assert f"User-agent: {bot}" in robots_txt


def test_compact_catalog_artifacts_doc_labels_index_and_bundle_summaries_lite() -> None:
    if not (COMPILED_DIR / "catalog_manifest.json").is_file():
        pytest.skip("compiled catalog not present in web/public")

    bc = _load_build_catalog()
    manifest = json.loads((COMPILED_DIR / "catalog_manifest.json").read_text(encoding="utf-8"))

    # 1. doc_labels_index.json exists, is compact, and covers >= 800 nodes
    doc_labels_path = COMPILED_DIR / "doc_labels_index.json"
    assert doc_labels_path.is_file()
    raw_labels = doc_labels_path.read_text(encoding="utf-8")
    assert "\n  " not in raw_labels
    doc_labels = json.loads(raw_labels)
    assert isinstance(doc_labels, dict)
    assert len(doc_labels) >= 800
    for nk, aliases in list(doc_labels.items())[:25]:
        assert isinstance(nk, str) and ":" in nk
        assert isinstance(aliases, list) and len(aliases) > 0
        assert all(isinstance(a, str) and a.strip() for a in aliases)

    # 2. tables/bundle_summaries_lite.ndjson omits concept_groups while bundle_summaries.ndjson stays intact
    full_rows = bc._read_ndjson(COMPILED_DIR / "tables" / "bundle_summaries.ndjson")
    lite_path = COMPILED_DIR / "tables" / "bundle_summaries_lite.ndjson"
    assert lite_path.is_file()
    lite_bytes = lite_path.read_bytes()
    lite_rows = bc._read_ndjson(lite_path)
    assert len(lite_rows) == len(full_rows) >= 40
    assert any("concept_groups" in r for r in full_rows)
    assert all("concept_groups" not in r for r in lite_rows)
    assert all("overview_markdown" in r for r in lite_rows)
    assert len(lite_bytes) < (COMPILED_DIR / "tables" / "bundle_summaries.ndjson").stat().st_size * 0.3

    lite_meta = manifest["tables"]["bundle_summaries_lite"]
    assert lite_meta["ndjson"] == "tables/bundle_summaries_lite.ndjson"
    assert lite_meta["rows"] == len(lite_rows)
    assert lite_meta["sha256"] == hashlib.sha256(lite_bytes).hexdigest()

    # 3. Root JSON artifacts are compact
    for fname in (
        "view_previews.json",
        "attributions_index.json",
        "federation_status.json",
        "catalog_manifest.json",
        "doc_labels_index.json",
    ):
        txt = (COMPILED_DIR / fname).read_text(encoding="utf-8")
        assert "\n  " not in txt, f"{fname} should be compact JSON without indent=2 whitespace"


def test_static_shells_rich_seo_segmented_sitemaps_and_markdown_mirrors(tmp_path: Path) -> None:
    import xml.etree.ElementTree as ET

    if not (COMPILED_DIR / "catalog_manifest.json").is_file():
        pytest.skip("compiled catalog not present in web/public")

    spec = importlib.util.spec_from_file_location(
        "generate_static_shells",
        REPO_ROOT / "scripts" / "generate_static_shells.py",
    )
    assert spec and spec.loader
    gen = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(gen)

    dist = tmp_path / "dist_seo"
    dist.mkdir()
    summary = gen.generate_static_shells(public_dir=COMPILED_DIR, dist_dir=dist, base_path="/datos-bo")

    assert summary["markdown_mirrors_written"] == summary["shells_written"]
    assert summary["sitemaps"]["paginas"] == 7
    assert summary["sitemaps"]["paquetes"] >= 40
    assert summary["sitemaps"]["graficas"] >= 35
    assert summary["sitemaps"]["conceptos"] >= 1100

    # 1. Segmented sitemaps + sitemap_index.xml
    sm_ns = "{http://www.sitemaps.org/schemas/sitemap/0.9}"
    idx_tree = ET.fromstring((dist / "sitemap_index.xml").read_text(encoding="utf-8"))
    idx_locs = [el.text or "" for el in idx_tree.findall(f"{sm_ns}sitemap/{sm_ns}loc")]
    assert len(idx_locs) == 4
    for seg in ("paginas", "paquetes", "graficas", "conceptos"):
        seg_path = dist / "sitemaps" / f"{seg}.xml"
        assert seg_path.is_file()
        assert any(loc.endswith(f"/sitemaps/{seg}.xml") for loc in idx_locs)
        seg_tree = ET.fromstring(seg_path.read_text(encoding="utf-8"))
        seg_urls = seg_tree.findall(f"{sm_ns}url/{sm_ns}loc")
        assert len(seg_urls) == summary["sitemaps"][seg]

    # 2. Home JSON-LD (@graph: Organization + WebSite with SearchAction + DataCatalog) + og:image + rel=alternate .md
    home_html = (dist / "index.html").read_text(encoding="utf-8")
    assert '<link rel="alternate" type="text/markdown" href="https://www.andreschirinos.com/datos-bo/index.md" />' in home_html
    assert 'property="og:image"' in home_html
    assert 'name="twitter:image"' in home_html
    home_ld_match = re.search(r'<script type="application/ld\+json">(.*?)</script>', home_html, re.DOTALL)
    assert home_ld_match
    home_ld = json.loads(home_ld_match.group(1))
    graph_types = {item["@type"] for item in home_ld["@graph"]}
    assert {"Organization", "WebSite", "DataCatalog"}.issubset(graph_types)
    website_node = next(item for item in home_ld["@graph"] if item["@type"] == "WebSite")
    assert website_node["potentialAction"]["@type"] == "SearchAction"

    # 3. Bundle JSON-LD (Dataset + spatialCoverage + BreadcrumbList) + Markdown mirror
    bundle_html = (dist / "paquetes" / "ine-dpa" / "index.html").read_text(encoding="utf-8")
    assert '<link rel="alternate" type="text/markdown" href="https://www.andreschirinos.com/datos-bo/paquetes/ine-dpa.md" />' in bundle_html
    bundle_ld_match = re.search(r'<script type="application/ld\+json">(.*?)</script>', bundle_html, re.DOTALL)
    assert bundle_ld_match
    bundle_ld = json.loads(bundle_ld_match.group(1))
    assert bundle_ld["@type"] == "Dataset"
    assert bundle_ld["spatialCoverage"]["name"] == "Bolivia"
    assert bundle_ld["breadcrumb"]["@type"] == "BreadcrumbList"
    assert (dist / "paquetes" / "ine-dpa.md").is_file()

    # 4. Top-level Markdown mirrors + robots.txt
    for md_rel in ("index.md", "catalogo.md", "graficas.md", "tableros.md", "acerca.md", "documentacion.md"):
        assert (dist / md_rel).is_file(), f"Missing {md_rel}"
    robots_txt = (dist / "robots.txt").read_text(encoding="utf-8")
    assert "Content-Signal: ai-train=yes, search=yes, ai-input=yes" in robots_txt
    assert "Sitemap: https://www.andreschirinos.com/datos-bo/sitemap_index.xml" in robots_txt
