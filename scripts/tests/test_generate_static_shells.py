"""Unit and integration tests for scripts/generate_static_shells.py (Feature F7)."""

from __future__ import annotations

import importlib.util
import json
import re
import sys
import xml.etree.ElementTree as ET
from pathlib import Path

import pytest

REPO_ROOT = Path(__file__).resolve().parents[2]
COMPILED_DIR = REPO_ROOT / "web" / "public"


def _load_shell_generator():
    spec = importlib.util.spec_from_file_location(
        "generate_static_shells",
        REPO_ROOT / "scripts" / "generate_static_shells.py",
    )
    assert spec and spec.loader
    mod = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = mod
    spec.loader.exec_module(mod)
    return mod


def _extract_single_jsonld(html_text: str) -> dict:
    matches = re.findall(
        r'<script\s+type="application/ld\+json">(.*?)</script>',
        html_text,
        flags=re.IGNORECASE | re.DOTALL,
    )
    assert len(matches) == 1, f"Expected exactly 1 JSON-LD block, found {len(matches)}"
    return json.loads(matches[0])


def _assert_no_inline_executable_scripts(html_text: str, path_label: str) -> None:
    for m in re.finditer(r"<script\b([^>]*)>(.*?)</script>", html_text, flags=re.IGNORECASE | re.DOTALL):
        attrs, body = m.group(1), m.group(2)
        if re.search(r'\btype=("|\')application/ld\+json\1', attrs, flags=re.IGNORECASE):
            continue
        assert re.search(r'\bsrc=("|\')[^"\']+\1', attrs, flags=re.IGNORECASE), (
            f"Inline executable <script> violates CSP script-src 'self' in {path_label}: {attrs}"
        )
        assert body.strip() == "", f"Non-empty body inside external <script src=...> in {path_label}"


def test_generate_static_shells_synthetic_xss_idempotency_and_schema_org(tmp_path: Path) -> None:
    gen = _load_shell_generator()
    pub = tmp_path / "public"
    dist = tmp_path / "dist"
    (pub / "tables").mkdir(parents=True)
    (pub / "packs").mkdir(parents=True)
    dist.mkdir(parents=True)

    (pub / "portal.config.json").write_text(
        json.dumps(
            {
                "site_title": "Datos Bolivia",
                "catalog_url": "https://andreschirinos.com/datos-bo",
                "environment_dashboards": [
                    {
                        "id": "obscd",
                        "title": "Observatorio OBSCD",
                        "dashboard_url": "https://www.andreschirinos.com/obscd/",
                    }
                ],
            }
        ),
        encoding="utf-8",
    )
    (pub / "tables" / "bundle_summaries.ndjson").write_text(
        "\n".join(
            [
                json.dumps(
                    {
                        "bundle_slug": "ine-dpa",
                        "title": "Clasificador Territorial INE",
                        "description": "Clasificador oficial de departamentos y municipios.",
                        "license": "CC-BY-4.0",
                        "base_uri": "https://datos.bo/bundles/ine-dpa",
                    }
                ),
                json.dumps(
                    {
                        "bundle_slug": "xss-bundle",
                        "title": 'Paquete </script><script>alert("xss")</script>',
                        "description": "Prueba de escape seguro & comillas.",
                        "license": "CC-BY-4.0",
                    }
                ),
            ]
        )
        + "\n",
        encoding="utf-8",
    )
    (pub / "tables" / "catalog_nodes.ndjson").write_text(
        "\n".join(
            [
                json.dumps(
                    {
                        "node_key": "xss-bundle:dataset",
                        "bundle_slug": "xss-bundle",
                        "concept_id": "dataset",
                        "rel_path": "dataset.md",
                        "okf_type": "Dataset",
                        "title": 'Dataset </script><script>alert(1)</script> & "datos"',
                        "summary": "Resumen con etiqueta </script> y caracteres especiales.",
                        "doc_pack": "packs/docs-xss-000.json",
                        "temporal_start": "2020-01-01",
                        "temporal_end": "2025-12-31",
                        "bbox_west": -69.6,
                        "bbox_south": -22.9,
                        "bbox_east": -57.4,
                        "bbox_north": -9.6,
                    }
                ),
                json.dumps(
                    {
                        "node_key": "ine-dpa:concepts/territorio",
                        "bundle_slug": "ine-dpa",
                        "concept_id": "concepts/territorio",
                        "rel_path": "concepts/territorio.md",
                        "okf_type": "Concept",
                        "title": "Territorio Oficial",
                        "summary": "Unidad político-administrativa oficial de Bolivia.",
                        "doc_pack": "packs/docs-xss-000.json",
                    }
                ),
                json.dumps(
                    {
                        "node_key": "ine-dpa:views/mapa_departamentos",
                        "bundle_slug": "ine-dpa",
                        "concept_id": "views/mapa_departamentos",
                        "rel_path": "views/mapa_departamentos.md",
                        "okf_type": "View",
                        "title": "Población por Departamento",
                        "summary": "Comparación poblacional departamental.",
                        "doc_pack": "packs/docs-xss-000.json",
                    }
                ),
            ]
        )
        + "\n",
        encoding="utf-8",
    )
    (pub / "packs" / "docs-xss-000.json").write_text(
        json.dumps(
            {
                "items": {
                    "xss-bundle:dataset": {
                        "distributions": [
                            {
                                "name": "tabla.csv",
                                "ref": "https://example.org/tabla.csv",
                                "media_type": "text/csv",
                                "sha256": "a" * 64,
                            }
                        ],
                        "inline_variables": [{"field_name": "monto", "description": "Monto en bolivianos"}],
                        "wiki_meta": {"territorial_label": "Nacional · 9 departamentos"},
                    },
                    "ine-dpa:concepts/territorio": {
                        "wiki_meta": {"wikidata_qid": "Q750", "territorial_label": "Nacional · Bolivia"}
                    },
                }
            }
        ),
        encoding="utf-8",
    )

    (dist / "index.html").write_text(
        """<!doctype html>
<html lang="es">
  <head>
    <meta charset="UTF-8" />
    <link rel="stylesheet" href="./theme.css" />
    <title>Old Title</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="./assets/index-abc.js"></script>
  </body>
</html>
""",
        encoding="utf-8",
    )

    res1 = gen.generate_static_shells(public_dir=pub, dist_dir=dist, base_path="/datos-bo")
    snap1 = {p.relative_to(dist).as_posix(): p.read_bytes() for p in dist.rglob("*") if p.is_file()}

    # Second run MUST be 100% byte-identical (idempotent!)
    res2 = gen.generate_static_shells(public_dir=pub, dist_dir=dist, base_path="/datos-bo")
    snap2 = {p.relative_to(dist).as_posix(): p.read_bytes() for p in dist.rglob("*") if p.is_file()}
    assert res1 == res2
    assert snap1 == snap2

    # 1. XSS breakout impossible & canonical www. normalization
    ds_html = (dist / "paquetes" / "xss-bundle" / "dataset" / "index.html").read_text(encoding="utf-8")
    assert "</script><script>" not in ds_html.lower()
    ds_ld = _extract_single_jsonld(ds_html)
    assert ds_ld["@type"] == "Dataset"
    assert ds_ld["additionalType"] == "dcat:Dataset"
    assert ds_ld["isPartOf"]["@id"] == "https://www.andreschirinos.com/datos-bo/paquetes/xss-bundle"
    assert "citation" not in ds_ld
    assert ds_ld["distribution"][0]["spdx:checksum"]["spdx:checksumValue"] == "a" * 64

    # 2. Semantic concept obeys WebPage -> DefinedTerm (NO isPartOf on DefinedTerm!) -> DefinedTermSet -> isPartOf
    sem_html = (dist / "paquetes" / "ine-dpa" / "concepts" / "territorio" / "index.html").read_text(encoding="utf-8")
    sem_ld = _extract_single_jsonld(sem_html)
    assert sem_ld["@type"] == "WebPage"
    assert sem_ld["mainEntity"]["@type"] == "DefinedTerm"
    assert "isPartOf" not in sem_ld["mainEntity"]
    assert sem_ld["mainEntity"]["inDefinedTermSet"]["@type"] == "DefinedTermSet"
    assert (
        sem_ld["mainEntity"]["inDefinedTermSet"]["isPartOf"]["@id"]
        == "https://www.andreschirinos.com/datos-bo/paquetes/ine-dpa"
    )

    # 3. Nested shells rewrite ./assets/... to /datos-bo/assets/... and have 0 inline scripts
    for code in [f"{i:02d}" for i in range(1, 10)]:
        dept_p = dist / "paquetes" / "ine-dpa" / "departamentos" / code / "index.html"
        assert dept_p.is_file()
        d_html = dept_p.read_text(encoding="utf-8")
        assert 'src="./' not in d_html and 'href="./' not in d_html
        assert 'src="/datos-bo/assets/index-abc.js"' in d_html
        _assert_no_inline_executable_scripts(d_html, str(dept_p))
        d_ld = _extract_single_jsonld(d_html)
        assert d_ld["@type"] == "WebPage"
        assert d_ld["mainEntity"]["@type"] == "DefinedTerm"
        assert "isPartOf" not in d_ld["mainEntity"]

    # 4. CSP-clean 404.html + root zero-WASM guard
    html_404 = (dist / "404.html").read_text(encoding="utf-8")
    _assert_no_inline_executable_scripts(html_404, "404.html")
    assert 'src="/datos-bo/spa-redirect.js"' in html_404
    assert (dist / "spa-redirect.js").is_file()
    assert (dist / "spa-restore.js").is_file()

    root_html = (dist / "index.html").read_text(encoding="utf-8")
    _assert_no_inline_executable_scripts(root_html, "index.html")
    assert not re.search(r"duckdb|vega|leaflet", root_html, re.IGNORECASE)


def test_generate_static_shells_against_compiled_public_catalog(tmp_path: Path) -> None:
    if not (COMPILED_DIR / "catalog_manifest.json").is_file():
        pytest.skip("compiled catalog not present in web/public")

    gen = _load_shell_generator()
    dist = tmp_path / "dist_full"
    dist.mkdir(parents=True)
    web_index = REPO_ROOT / "web" / "index.html"
    if web_index.is_file():
        (dist / "index.html").write_text(web_index.read_text(encoding="utf-8"), encoding="utf-8")

    summary = gen.generate_static_shells(public_dir=COMPILED_DIR, dist_dir=dist, base_path="/datos-bo")
    assert summary["catalog_url"] == "https://www.andreschirinos.com/datos-bo"
    assert summary["shells_written"] == summary["sitemap_urls"]
    assert summary["shells_written"] >= 140

    # All 7 primary routes exist
    for rel in (
        "index.html",
        "graficas/index.html",
        "tableros/index.html",
        "catalogo/index.html",
        "acerca/index.html",
        "laboratorio/index.html",
        "documentacion/index.html",
        "404.html",
        "sitemap.xml",
        "llms.txt",
        "llms-full.txt",
    ):
        assert (dist / rel).is_file(), f"Missing {rel}"

    # Zero WASM/chart engine strings in root index.html
    root_html = (dist / "index.html").read_text(encoding="utf-8")
    assert not re.search(r"duckdb|vega|leaflet", root_html, re.IGNORECASE)

    # Validate sitemap.xml XML structure & canonical www. URLs
    tree = ET.fromstring((dist / "sitemap.xml").read_text(encoding="utf-8"))
    locs = [el.text or "" for el in tree.findall("{http://www.sitemaps.org/schemas/sitemap/0.9}url/{http://www.sitemaps.org/schemas/sitemap/0.9}loc")]
    assert len(locs) == summary["sitemap_urls"]
    assert len(set(locs)) == len(locs)
    for u in locs:
        assert u.startswith("https://www.andreschirinos.com/datos-bo/")
        assert "#/" not in u

    # Sample pairwise uniqueness of <title> & canonical URLs across 12 diverse shells
    sample_shells = [
        dist / "index.html",
        dist / "graficas" / "index.html",
        dist / "tableros" / "index.html",
        dist / "catalogo" / "index.html",
        dist / "acerca" / "index.html",
        dist / "paquetes" / "ine-dpa" / "index.html",
        dist / "paquetes" / "ine-dpa" / "departamentos" / "index.html",
        dist / "paquetes" / "ine-dpa" / "departamentos" / "02" / "index.html",
        dist / "paquetes" / "ine-dpa" / "departamentos" / "07" / "index.html",
        dist / "paquetes" / "bcb-semanal" / "dataset" / "index.html",
        dist / "paquetes" / "bcb-semanal" / "views" / "evolucion_rin" / "index.html",
        dist / "paquetes" / "sismos" / "concepts" / "earthquake" / "index.html",
    ]
    seen_titles: set[str] = set()
    seen_canonicals: set[str] = set()
    for sp in sample_shells:
        assert sp.is_file(), f"Expected shell {sp}"
        txt = sp.read_text(encoding="utf-8")
        _assert_no_inline_executable_scripts(txt, str(sp))
        t_m = re.search(r"<title>(.*?)</title>", txt, re.DOTALL)
        c_m = re.search(r'<link rel="canonical" href="([^"]+)"', txt)
        assert t_m and c_m
        seen_titles.add(t_m.group(1))
        seen_canonicals.add(c_m.group(1))
        ld = _extract_single_jsonld(txt)
        if isinstance(ld.get("mainEntity"), dict) and ld["mainEntity"].get("@type") == "DefinedTerm":
            assert "isPartOf" not in ld["mainEntity"]
    assert len(seen_titles) == len(sample_shells)
    assert len(seen_canonicals) == len(sample_shells)

    # Rich semantic static HTML indexability checks across ALL 41 packages + companion routes
    forbidden_visible_re = re.compile(
        r"\b(?:datacommons|data\s*commons|owid|wikipedia|wikidata|odkn|dsse|odrl|drift_status|bundle_slug|node_key|overview_markdown)\b|TLP:",
        re.IGNORECASE,
    )
    bundles_rows = [
        json.loads(line)
        for line in (COMPILED_DIR / "tables" / "bundle_summaries.ndjson").read_text(encoding="utf-8").splitlines()
        if line.strip()
    ]
    assert len(bundles_rows) >= 41
    for b in bundles_rows:
        slug = b["bundle_slug"]
        pkg_html = (dist / "paquetes" / slug / "index.html").read_text(encoding="utf-8")
        _assert_no_inline_executable_scripts(pkg_html, f"paquetes/{slug}/index.html")
        assert '<link rel="ard" href="/datos-bo/.well-known/ard.json" />' in pkg_html
        assert 'data-static-shell="true"' in pkg_html
        assert 'toolname="buscar_catalogo_datos_bo"' in pkg_html
        assert 'toolparamdescription=' in pkg_html
        m_root = re.search(
            r'<!-- static-shell:start -->(.*?)<!-- static-shell:end -->',
            pkg_html,
            flags=re.DOTALL,
        )
        assert m_root, f"Missing static shell body in paquetes/{slug}/index.html"
        root_inner = m_root.group(1)
        assert len(re.findall(r"<h1\b", root_inner, flags=re.IGNORECASE)) == 1
        assert "<dl>" in root_inner and "<article>" in root_inner
        assert f'href="/datos-bo/paquetes/{slug}/' in root_inner
        visible_text = re.sub(r"<[^>]+>", " ", root_inner)
        m_bad = forbidden_visible_re.search(visible_text)
        assert m_bad is None, f"Forbidden term {m_bad.group(0)!r} in visible static body of paquetes/{slug}/index.html"

    # Companion /catalogo/index.html lists all packages and /index.html has Declarative WebMCP form
    cat_html = (dist / "catalogo" / "index.html").read_text(encoding="utf-8")
    for b in bundles_rows:
        assert f'href="/datos-bo/paquetes/{b["bundle_slug"]}"' in cat_html
    assert 'toolname="buscar_catalogo_datos_bo"' in root_html
    assert '<link rel="ard" href="/datos-bo/.well-known/ard.json" />' in root_html

    # OG 1200x630 social card copied and referenced across shells + defer spa-restore.js
    og_png = dist / "logos" / "og-datos-bolivia.png"
    assert og_png.is_file(), "Missing dist/logos/og-datos-bolivia.png"
    assert '<meta property="og:image" content="https://www.andreschirinos.com/datos-bo/logos/og-datos-bolivia.png" />' in root_html
    assert '<meta property="og:image:width" content="1200" />' in root_html
    assert '<meta property="og:image:height" content="630" />' in root_html
    assert '<meta property="og:image:alt"' in root_html
    assert '<meta name="twitter:image" content="https://www.andreschirinos.com/datos-bo/logos/og-datos-bolivia.png" />' in root_html
    assert '<script defer src="/datos-bo/spa-restore.js"></script>' in root_html

    # Universal Academic & Agent Citability meta tags + robots index/follow on sampled diverse shells
    for sp in sample_shells:
        txt = sp.read_text(encoding="utf-8")
        assert '<meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1" />' in txt
        assert 'content="noindex"' not in txt
        for meta_name in (
            "citation_title",
            "citation_author",
            "citation_publication_date",
            "citation_online_date",
            "citation_publisher",
            "citation_language",
            "citation_public_url",
            "citation_doi",
            "DC.title",
            "DC.creator",
            "DC.publisher",
            "DC.language",
            "DC.rights",
            "DC.identifier",
        ):
            assert f'name="{meta_name}"' in txt, f"Missing meta {meta_name} in {sp}"

    # Every single .md mirror contains standardized APA + BibTeX + provenance citation section
    md_files = sorted(dist.rglob("*.md"))
    assert len(md_files) == summary["markdown_mirrors_written"] == summary["shells_written"]
    for md_p in md_files:
        md_txt = md_p.read_text(encoding="utf-8")
        assert "## Cómo citar / Citation" in md_txt, f"Missing citation heading in {md_p}"
        assert "**APA:**" in md_txt, f"Missing APA line in {md_p}"
        assert "@misc{" in md_txt, f"Missing BibTeX entry in {md_p}"
        assert "**Licencia y procedencia:**" in md_txt, f"Missing provenance block in {md_p}"

    # 404.html stays lightweight (empty #root, noindex, synchronous spa-redirect.js)
    html_404 = (dist / "404.html").read_text(encoding="utf-8")
    assert '<div id="root"></div>' in html_404
    assert 'name="robots" content="noindex"' in html_404
    assert '<script src="/datos-bo/spa-redirect.js"></script>' in html_404

