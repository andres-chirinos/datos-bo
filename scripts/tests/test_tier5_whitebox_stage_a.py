"""Tier-5 white-box tests for Stage-A compiler, enrichment, topic indexer, and static HTML shells."""

from __future__ import annotations

import csv
import hashlib
import importlib.util
import json
import math
import re
import sys
import xml.etree.ElementTree as ET
from pathlib import Path
from typing import Any

import pytest

REPO_ROOT = Path(__file__).resolve().parents[2]
COMPILED_DIR = REPO_ROOT / "web" / "public"


def _load_script_module(name: str):
    scripts_dir = str(REPO_ROOT / "scripts")
    sdk_dir = str(REPO_ROOT / "packages" / "datos-bo" / "src")
    for p in (scripts_dir, sdk_dir):
        if p not in sys.path:
            sys.path.insert(0, p)
    spec = importlib.util.spec_from_file_location(name, REPO_ROOT / "scripts" / f"{name}.py")
    assert spec and spec.loader
    mod = importlib.util.module_from_spec(spec)
    sys.modules[name] = mod
    spec.loader.exec_module(mod)
    return mod


def test_t5_static_shells_unicode_separators_html_entities_and_root_base_path(tmp_path: Path) -> None:
    gen = _load_script_module("generate_static_shells")
    adv_payload = {
        "@context": gen.JSONLD_CONTEXT,
        "@type": "Dataset",
        "name": "Serie </script><!-- \u2028 y \u2029 & \"comillas\" 'simples'",
    }
    serialized = gen.serialize_jsonld_for_html(adv_payload)
    assert "</script>" not in serialized.lower()
    assert "<!--" not in serialized
    assert "\u2028" not in serialized and "\u2029" not in serialized
    assert "\\u2028" in serialized and "\\u2029" in serialized
    assert json.loads(serialized)["name"] == adv_payload["name"]

    with pytest.raises(ValueError):
        gen.serialize_jsonld_for_html({"bad_nan": float("nan")})

    pub = tmp_path / "pub"
    dist = tmp_path / "dist_root"
    (pub / "tables").mkdir(parents=True)
    (pub / "packs").mkdir(parents=True)
    dist.mkdir(parents=True)

    (pub / "portal.config.json").write_text(
        json.dumps({"site_title": 'Datos & "Bolivia"', "catalog_url": "http://andreschirinos.com/datos-bo/"}),
        encoding="utf-8",
    )
    (pub / "tables" / "bundle_summaries.ndjson").write_text(
        json.dumps(
            {
                "bundle_slug": "adv-bundle",
                "title": "Paquete \u2028 'A' & \"B\" </script>",
                "description": "Descripción con entidades <tag> & comillas para verificar escape HTML y JSON-LD.",
                "license": "CC0-1.0",
            }
        )
        + "\n",
        encoding="utf-8",
    )
    (pub / "tables" / "catalog_nodes.ndjson").write_text("", encoding="utf-8")
    (dist / "index.html").write_text(
        '<!doctype html><html lang="es"><head><link rel="stylesheet" href="/datos-bo/theme.css"></head>'
        '<body><div id="root"></div><script type="module" src="/datos-bo/assets/app.js"></script></body></html>',
        encoding="utf-8",
    )

    summary = gen.generate_static_shells(public_dir=pub, dist_dir=dist, base_path="/")
    assert summary["base_path"] == "/"
    assert summary["catalog_url"] == "https://www.andreschirinos.com/datos-bo"

    b_html = (dist / "paquetes" / "adv-bundle" / "index.html").read_text(encoding="utf-8")
    assert 'href="/theme.css"' in b_html
    assert 'src="/assets/app.js"' in b_html
    assert 'src="/spa-restore.js"' in b_html
    assert "&quot;Bolivia&quot;" in b_html or "Datos &amp;" in b_html

    restore_js = (dist / "spa-restore.js").read_text(encoding="utf-8")
    redirect_js = (dist / "spa-redirect.js").read_text(encoding="utf-8")
    assert 'saved.charAt(0) === "/" && saved.charAt(1) !== "/"' in restore_js
    assert '.replace(/^\\/+/, "/")' in redirect_js


def test_t5_static_shells_full_exhaustive_jsonld_defined_term_and_sitemap_parity(tmp_path: Path) -> None:
    assert (COMPILED_DIR / "catalog_manifest.json").is_file(), "Expected compiled catalog in web/public"

    gen = _load_script_module("generate_static_shells")
    dist = tmp_path / "dist_all"
    dist.mkdir(parents=True)
    web_index = REPO_ROOT / "web" / "index.html"
    if web_index.is_file():
        (dist / "index.html").write_text(web_index.read_text(encoding="utf-8"), encoding="utf-8")

    summary = gen.generate_static_shells(public_dir=COMPILED_DIR, dist_dir=dist, base_path="/datos-bo")
    shell_files = sorted(dist.rglob("index.html"))
    assert len(shell_files) == summary["shells_written"] == summary["sitemap_urls"]

    titles: set[str] = set()
    canonicals: set[str] = set()
    dataset_count = 0
    defined_term_count = 0

    def _walk_no_is_part_of_on_defined_term(obj: Any, rel_path: str) -> None:
        nonlocal defined_term_count
        if isinstance(obj, dict):
            raw_t = obj.get("@type")
            types = [raw_t] if isinstance(raw_t, str) else (raw_t if isinstance(raw_t, list) else [])
            if "DefinedTerm" in types:
                defined_term_count += 1
                assert "isPartOf" not in obj, f"DefinedTerm has forbidden isPartOf in {rel_path}"
                term_set = obj.get("inDefinedTermSet")
                assert isinstance(term_set, dict) and term_set.get("@type") == "DefinedTermSet"
                assert isinstance(term_set.get("isPartOf"), dict)
            for val in obj.values():
                _walk_no_is_part_of_on_defined_term(val, rel_path)
        elif isinstance(obj, list):
            for item in obj:
                _walk_no_is_part_of_on_defined_term(item, rel_path)

    for sp in shell_files:
        rel = sp.relative_to(dist).as_posix()
        txt = sp.read_text(encoding="utf-8")
        t_m = re.search(r"<title>(.*?)</title>", txt, re.DOTALL)
        c_m = re.search(r'<link rel="canonical" href="([^"]+)"', txt)
        ld_m = re.findall(r'<script type="application/ld\+json">(.*?)</script>', txt, re.DOTALL)
        assert t_m and c_m and len(ld_m) == 1, f"Malformed head tags in {rel}"
        assert 'name="citation_title"' in txt, f"Missing citation_title in {rel}"
        assert 'name="DC.title"' in txt, f"Missing DC.title in {rel}"
        assert 'property="og:image:width" content="1200"' in txt, f"Missing og:image:width in {rel}"
        assert 'property="og:image:height" content="630"' in txt, f"Missing og:image:height in {rel}"
        assert 'name="robots" content="index, follow, max-image-preview:large, max-snippet:-1"' in txt, f"Missing robots index/follow in {rel}"
        assert 'content="noindex"' not in txt, f"Unexpected noindex in {rel}"
        titles.add(t_m.group(1))
        canonicals.add(c_m.group(1))
        ld = json.loads(ld_m[0])
        if ld.get("@type") == "Dataset":
            dataset_count += 1
            assert ld.get("additionalType") in ("dcat:Dataset", ["dcat:Catalog", "dcat:DatasetSeries"])
            assert isinstance(ld.get("isPartOf"), dict)
        _walk_no_is_part_of_on_defined_term(ld, rel)

    assert len(titles) == len(shell_files)
    assert len(canonicals) == len(shell_files)
    assert dataset_count >= 20
    assert defined_term_count >= 50

    tree = ET.fromstring((dist / "sitemap.xml").read_text(encoding="utf-8"))
    ns = "{http://www.sitemaps.org/schemas/sitemap/0.9}"
    sitemap_locs = {el.text or "" for el in tree.findall(f"{ns}url/{ns}loc")}
    assert sitemap_locs == canonicals


def test_t5_llms_txt_canonical_www_normalization_and_governance_filtering(tmp_path: Path) -> None:
    bc = _load_script_module("build_catalog")
    exp = tmp_path / "export"
    pub = tmp_path / "public"
    (exp / "tables").mkdir(parents=True)
    (exp / "packs").mkdir(parents=True)
    pub.mkdir(parents=True)

    (exp / "tables" / "bundle_summaries.ndjson").write_text(
        "\n".join(
            [
                json.dumps({"bundle_slug": "open-b", "title": "Paquete Abierto", "description": "Público."}),
                json.dumps({"bundle_slug": "mixed-b", "title": "Paquete Mixto", "description": "Con nodo L2."}),
            ]
        )
        + "\n",
        encoding="utf-8",
    )
    (exp / "tables" / "catalog_nodes.ndjson").write_text(
        "\n".join(
            [
                json.dumps(
                    {
                        "node_key": "open-b:concepts/c1",
                        "bundle_slug": "open-b",
                        "rel_path": "concepts/c1.md",
                        "okf_type": "Concept",
                        "title": "Concepto Público",
                        "summary": "Visible para asistentes.",
                        "access_tier_hint": "L0",
                        "access_rights": "PUBLIC",
                        "allow_external_llm_context": True,
                        "doc_pack": "packs/docs-open-000.json",
                    }
                ),
                json.dumps(
                    {
                        "node_key": "mixed-b:restricted_l2",
                        "bundle_slug": "mixed-b",
                        "rel_path": "restricted_l2.md",
                        "okf_type": "Dataset",
                        "title": "Secreto Institucional",
                        "access_tier_hint": "L2",
                        "access_rights": "NON_PUBLIC",
                        "allow_external_llm_context": False,
                    }
                ),
            ]
        )
        + "\n",
        encoding="utf-8",
    )
    (exp / "packs" / "docs-open-000.json").write_text(
        json.dumps({"items": {"open-b:concepts/c1": {"markdown_body": "Texto completo del concepto."}}}),
        encoding="utf-8",
    )
    (pub / "catalog_manifest.json").write_text(
        json.dumps({"discovery": {"llms_txt": {"sha256": ""}, "llms_full_txt": {"sha256": ""}}}),
        encoding="utf-8",
    )

    bc.rewrite_llms_txt(
        exp,
        pub,
        {"site_title": "Datos Bolivia", "catalog_url": "http://andreschirinos.com/datos-bo/"},
    )
    llms_txt = (pub / "llms.txt").read_text(encoding="utf-8")
    llms_full = (pub / "llms-full.txt").read_text(encoding="utf-8")

    assert "https://www.andreschirinos.com/datos-bo/paquetes/open-b.md" in llms_txt
    assert "https://www.andreschirinos.com/datos-bo/paquetes/open-b/concepts/c1" in llms_full
    assert "http://andreschirinos.com" not in llms_txt
    assert "https://andreschirinos.com/" not in llms_txt
    assert "mixed-b" not in llms_txt and "Secreto Institucional" not in llms_full

    mf = json.loads((pub / "catalog_manifest.json").read_text(encoding="utf-8"))
    assert mf["discovery"]["llms_txt"]["sha256"] == hashlib.sha256((pub / "llms.txt").read_bytes()).hexdigest()
    assert mf["discovery"]["llms_full_txt"]["sha256"] == hashlib.sha256((pub / "llms-full.txt").read_bytes()).hexdigest()


def test_t5_index_github_topic_subpath_fallback_bom_frontmatter_and_git_stripping(tmp_path: Path) -> None:
    idx = _load_script_module("index_github_topic")

    bom_md = "\ufeff---\ntitle: Bundle con BOM\nx-odkn:\n  did: did:web:example.org:bom\n...\n# Cuerpo\n"
    fm = idx.parse_frontmatter_text(bom_md)
    assert fm.get("title") == "Bundle con BOM"
    assert idx.is_odkn_bundle_frontmatter(fm) is True

    sha_old = "a" * 40
    sha_new = "b" * 40
    bundles_yaml = tmp_path / "bundles.yaml"
    bundles_yaml.write_text(
        "schema_version: 1\nlocal_dir: knowledge/bundles\nexternal:\n"
        f'  - id: dual-idx\n    title: Dual Index\n    repo: https://github.com/org/dual-idx.git\n'
        f'    sha: "{sha_old}"\n    subpath: ""\n    status: active\n    max_size_mb: 50\n',
        encoding="utf-8",
    )

    class _DualSubpathClient:
        def search_topic_repositories(self, *_a: Any, **_kw: Any):
            return [
                idx.RepoCandidate(
                    full_name="org/dual-idx",
                    owner="org",
                    name="dual-idx",
                    html_url="https://github.com/org/dual-idx",
                    clone_url="https://github.com/org/dual-idx.git",
                    description="Dual",
                    default_branch="main",
                )
            ]

        def get_branch_head_sha(self, *_a: Any) -> str:
            return sha_new

        def list_index_md_subpaths(self, *_a: Any) -> list[str]:
            return ["", "odkn"]

        def get_raw_file(self, _full: str, file_path: str, _sha: str) -> str | None:
            if file_path in ("index.md", "odkn/index.md"):
                return "---\ntitle: Dual\nx-odkn:\n  did: did:web:example.org:dual\n---\n"
            return None

    attempted: list[str] = []

    def _probe(*, subpath: str, **_kw: Any):
        attempted.append(subpath)
        if subpath == "odkn":
            return idx.ProbeResult(ok=True, size_mb=5.0, exported_concepts=8, title="Dual Migrated")
        return idx.ProbeResult(ok=False, error_summary="stale root bundle failed odkn validate")

    rep = idx.sync_topic_sources(
        client=_DualSubpathClient(),
        bundles_config_path=bundles_yaml,
        probe_fn=_probe,
        now_iso="2026-12-29T00:00:00Z",
    )
    assert rep.changed is True
    assert attempted == ["", "odkn"]
    assert rep.outcomes[0].action == "updated_sha"
    assert rep.outcomes[0].subpath == "odkn"


def test_t5_build_catalog_owid_full_res_jargon_scrubbing_and_cartography_bijection(tmp_path: Path) -> None:
    bc = _load_script_module("build_catalog")

    scrubbed = bc._scrub_layer1_jargon_es(
        "Validado con DSSE, ODRL, TLP:CLEAR, L0–L3, drift_status, x-odkn y [-69.6, -22.9, -57.4, -9.6] en DuckDB-WASM."
    )
    for forbidden in ("DSSE", "ODRL", "TLP:CLEAR", "L0", "L3", "drift_status", "x-odkn", "-69.6", "DuckDB"):
        assert forbidden.lower() not in scrubbed.lower(), f"Unscrubbed token {forbidden!r} in {scrubbed!r}"

    exp = tmp_path / "export"
    bdir = tmp_path / "bundles" / "demo"
    (exp / "tables").mkdir(parents=True)
    (exp / "packs").mkdir(parents=True)
    (bdir / "views").mkdir(parents=True)

    csv_lines = ["anio,entidad,valor"]
    entities = [f"Departamento Histórico {i:02d}" for i in range(1, 13)]
    for yr in range(2015, 2026):
        for ent_idx, ent in enumerate(entities):
            csv_lines.append(f"{yr},{ent},{100 + yr - 2015 + ent_idx * 10}")
    (bdir / "serie.csv").write_text("\n".join(csv_lines) + "\n", encoding="utf-8")

    (exp / "tables" / "catalog_nodes.ndjson").write_text(
        "\n".join(
            [
                json.dumps(
                    {
                        "node_key": "demo:dataset",
                        "bundle_slug": "demo",
                        "rel_path": "dataset.md",
                        "okf_type": "Dataset",
                        "title": "Serie Demo",
                        "access_tier_hint": "L0",
                        "access_rights": "PUBLIC",
                        "doc_pack": "packs/docs-demo-000.json",
                    }
                ),
                json.dumps(
                    {
                        "node_key": "demo:views/serie_larga",
                        "bundle_slug": "demo",
                        "rel_path": "views/serie_larga.md",
                        "okf_type": "View",
                        "title": "Serie Completa sin Recorte",
                        "summary": "Serie con más de 120 filas y etiquetas largas.",
                        "doc_pack": "packs/docs-demo-000.json",
                    }
                ),
            ]
        )
        + "\n",
        encoding="utf-8",
    )
    (exp / "packs" / "docs-demo-000.json").write_text(
        json.dumps(
            {
                "items": {
                    "demo:dataset": {"distributions": [{"path": "serie.csv", "media_type": "text/csv"}]},
                    "demo:views/serie_larga": {
                        "code_blocks": [
                            {
                                "lang": "sql",
                                "code": "-- source: demo:dataset\nSELECT anio, entidad, valor FROM dataset ORDER BY anio, entidad;",
                            },
                            {
                                "lang": "vega-lite",
                                "code": json.dumps(
                                    {
                                        "mark": "line",
                                        "encoding": {
                                            "x": {"field": "anio", "type": "temporal", "title": "Año"},
                                            "y": {"field": "valor", "type": "quantitative", "title": "Índice"},
                                            "color": {"field": "entidad", "type": "nominal", "title": "Entidad"},
                                        },
                                    }
                                ),
                            },
                        ]
                    },
                }
            }
        ),
        encoding="utf-8",
    )

    packs = bc.precompute_owid_view_packs(
        exp,
        [bdir],
        local_only=True,
        clock="2026-12-29T00:00:00Z",
    )
    vp = packs["demo"]["demo:views/serie_larga"]
    assert vp["status"] == "ready"
    assert len(vp["rows"]) == 11 * 12
    exported_entities = {r["entidad"] for r in vp["rows"]}
    assert len(exported_entities) == 12
    assert all(len(e) > 20 for e in exported_entities)

    dept_src = json.loads((REPO_ROOT / "scripts" / "data" / "bolivia_departamentos.json").read_text(encoding="utf-8"))
    muni_src = json.loads((REPO_ROOT / "scripts" / "data" / "bolivia_municipios.json").read_text(encoding="utf-8"))
    with (REPO_ROOT / "knowledge" / "bundles" / "ine-dpa" / "departamentos.csv").open(encoding="utf-8") as fd:
        dpa_depts = {r["codigo_ine"].strip().zfill(2) for r in csv.DictReader(fd)}
    with (REPO_ROOT / "knowledge" / "bundles" / "ine-dpa" / "municipios.csv").open(encoding="utf-8") as fm_f:
        dpa_munis = {r["codigo_ine"].strip().zfill(6) for r in csv.DictReader(fm_f)}

    assert {f["codigo"] for f in dept_src["features"]} == dpa_depts
    assert {f["codigo"] for f in muni_src["features"]} == dpa_munis
    for coll in (dept_src, muni_src):
        for feat in coll["features"]:
            assert all(math.isfinite(c) for c in feat["centroid"])
            assert all(math.isfinite(b) for b in feat["bbox_xy"])


def test_t5_catalog_enrichment_frontmatter_strip_footnotes_qid_and_sibling_guards(tmp_path: Path) -> None:
    ce = _load_script_module("catalog_enrichment")
    exp = tmp_path / "export"
    b_loc = tmp_path / "bundles" / "bcb-semanal"
    (exp / "tables").mkdir(parents=True)
    (exp / "packs").mkdir(parents=True)
    (b_loc / "concepts").mkdir(parents=True)

    (b_loc / "index.md").write_text(
        "---\ntitle: BCB Semanal ODKN\nlicense: CC-BY-4.0\n...\nNarrativa limpia del paquete BCB sin frontmatter.\n",
        encoding="utf-8",
    )
    (b_loc / "concepts" / "rin.md").write_text(
        "---\n"
        "type: Concept\n"
        "title: Reservas Internacionales Netas\n"
        "sources:\n"
        "  - id: ley-1670\n"
        "    title: Ley 1670 del BCB\n"
        "    url: https://www.bcb.gob.bo/ley1670\n"
        "x-odkn:\n"
        "  labels:\n"
        "    pref_label:\n"
        "      es: Reservas Internacionales Netas\n"
        "      en: Net International Reserves\n"
        "    alt_label:\n"
        "      - RIN\n"
        "  relations:\n"
        "    - predicate: dct:spatial\n"
        "      ref: wd:Q750\n"
        "    - predicate: skos:exactMatch\n"
        "      ref: https://www.wikidata.org/entity/Q1785237\n"
        "---\n"
        "Artículo con nota legal[^ley-1670] y referencia científica[^paper-rin].\n\n"
        "[^paper-rin]: Estudio BCB 10.5281/zenodo.999999\n",
        encoding="utf-8",
    )

    (exp / "tables" / "bundle_summaries.ndjson").write_text(
        json.dumps({"bundle_slug": "bcb-semanal", "title": "BCB Semanal ODKN", "concept_count": 1}) + "\n",
        encoding="utf-8",
    )
    (exp / "tables" / "catalog_nodes.ndjson").write_text(
        json.dumps(
            {
                "node_key": "bcb-semanal:concepts/rin",
                "bundle_slug": "bcb-semanal",
                "concept_id": "concepts/rin",
                "rel_path": "concepts/rin.md",
                "okf_type": "Concept",
                "title": "Reservas Internacionales Netas (ODKN)",
                "summary": "Concepto monetario TLP:CLEAR.",
                "bbox_west": -69.6,
                "bbox_south": -22.9,
                "bbox_east": -57.4,
                "bbox_north": -9.6,
                "doc_pack": "packs/docs-bcb-000.json",
            }
        )
        + "\n",
        encoding="utf-8",
    )
    (exp / "tables" / "catalog_edges.ndjson").write_text(
        json.dumps(
            {
                "source_node_key": "bcb-semanal:concepts/rin",
                "predicate": "dct:spatial",
                "target_iri": "https://www.wikidata.org/entity/Q750",
            }
        )
        + "\n",
        encoding="utf-8",
    )
    (exp / "tables" / "catalog_variables.ndjson").write_text("", encoding="utf-8")
    doc_rel = "packs/docs-bcb-000.json"
    (exp / doc_rel).write_text(
        json.dumps(
            {
                "items": {
                    "bcb-semanal:concepts/rin": {
                        "title": "Reservas Internacionales Netas (ODKN)",
                        "markdown_body": (
                            "Artículo con nota legal[^ley-1670] y referencia científica[^paper-rin].\n\n"
                            "[^paper-rin]: Estudio BCB 10.5281/zenodo.999999\n"
                        ),
                    }
                }
            }
        ),
        encoding="utf-8",
    )
    (exp / "catalog_manifest.json").write_text(
        json.dumps(
            {
                "bundles": [
                    {
                        "bundle_slug": "bcb-semanal",
                        "overview_markdown": "---\ntitle: Raw Frontmatter\n---\nNarrativa limpia del paquete BCB.",
                    }
                ],
                "tables": {
                    "bundle_summaries": {"ndjson": "tables/bundle_summaries.ndjson", "sha256": "", "rows": 1},
                    "catalog_nodes": {"ndjson": "tables/catalog_nodes.ndjson", "sha256": "", "rows": 1},
                },
                "packs": {"docs": [{"path": doc_rel, "sha256": "", "bytes": 0}]},
            }
        ),
        encoding="utf-8",
    )

    res = ce.enrich_bundles_and_docs(
        exp,
        bundle_dirs_by_slug={"bcb-semanal": b_loc},
        bundles_cfg={
            "local": {
                "bcb-semanal": {
                    "expanded_bundle_slug": "bcb-data",
                    "repo_url": "https://github.com/andres-chirinos/bcb-data.git",
                }
            }
        },
        portal_config={"catalog_url": "https://www.andreschirinos.com/datos-bo"},
        attributions_index={},
        local_head_sha="c" * 40,
    )
    assert res["enriched_bundles"] == 1 and res["enriched_docs"] == 1

    b_out = json.loads((exp / "tables" / "bundle_summaries.ndjson").read_text(encoding="utf-8").strip())
    assert not b_out["overview_markdown"].startswith("---")
    assert "Narrativa limpia" in b_out["overview_markdown"]
    assert b_out["repo_url"] == "https://github.com/andres-chirinos/bcb-data"
    assert b_out["expanded_bundle_slug"] is None

    doc_out = json.loads((exp / doc_rel).read_text(encoding="utf-8"))["items"]["bcb-semanal:concepts/rin"]
    wm = doc_out["wiki_meta"]
    assert wm["wikidata_qid"] == "Q1785237"
    assert wm["labels"]["alt_label"] == ["RIN"]
    assert wm["territorial_label"] == "Nacional · Bolivia"
    src_by_id = {s["id"]: s for s in wm["sources"]}
    assert src_by_id["ley-1670"]["url"] == "https://www.bcb.gob.bo/ley1670"
    assert src_by_id["paper-rin"]["doi"] == "10.5281/zenodo.999999"
    assert src_by_id["paper-rin"]["url"] == "https://doi.org/10.5281/zenodo.999999"
