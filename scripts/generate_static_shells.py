#!/usr/bin/env python3
"""Post-Vite-build static SEO/FAIR HTML shell, Schema.org/DCAT v3 JSON-LD, sitemap.xml & 404.html generator."""

from __future__ import annotations

import argparse
import html
import json
import re
import shutil
import sys
import urllib.parse
import xml.sax.saxutils
from collections.abc import Mapping
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parents[1]
_SCRIPTS_DIR = REPO_ROOT / "scripts"
if _SCRIPTS_DIR.is_dir() and str(_SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(_SCRIPTS_DIR))
_DATOS_BO_SRC = REPO_ROOT / "packages" / "datos-bo" / "src"
if _DATOS_BO_SRC.is_dir() and str(_DATOS_BO_SRC) not in sys.path:
    sys.path.insert(0, str(_DATOS_BO_SRC))

from catalog_enrichment import canonical_node_route_path, scrub_layer1_text_es

DEFAULT_CATALOG_URL = "https://www.andreschirinos.com/datos-bo"

JSONLD_CONTEXT: dict[str, str] = {
    "@vocab": "https://schema.org/",
    "dcat": "http://www.w3.org/ns/dcat#",
    "dct": "http://purl.org/dc/terms/",
    "skos": "http://www.w3.org/2004/02/skos/core#",
    "xkos": "http://rdf-vocabulary.ddialliance.org/xkos#",
    "spdx": "http://spdx.org/rdf/terms#",
    "prov": "http://www.w3.org/ns/prov#",
}

FALLBACK_DEPARTMENTS: tuple[tuple[str, str, list[str]], ...] = (
    ("01", "Chuquisaca", ["Departamento de Chuquisaca", "CHQ", "Sucre"]),
    ("02", "La Paz", ["Departamento de La Paz", "LPZ"]),
    ("03", "Cochabamba", ["Departamento de Cochabamba", "CBB"]),
    ("04", "Oruro", ["Departamento de Oruro", "ORU"]),
    ("05", "Potosí", ["Departamento de Potosí", "PTS", "Potosi"]),
    ("06", "Tarija", ["Departamento de Tarija", "TJA"]),
    ("07", "Santa Cruz", ["Departamento de Santa Cruz", "SCZ", "Santa Cruz de la Sierra"]),
    ("08", "Beni", ["Departamento de Beni", "El Beni", "BEN", "Trinidad"]),
    ("09", "Pando", ["Departamento de Pando", "PND", "Cobija"]),
)

FALLBACK_HTML_TEMPLATE = """<!doctype html>
<html lang="es">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Datos Bolivia</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="./assets/app.js"></script>
  </body>
</html>
"""

_FORBIDDEN_ROOT_ENGINE_RE = re.compile(r"\b(?:duckdb(?:-wasm)?|vega(?:-lite)?|leaflet)\b", re.IGNORECASE)


def _normalize_base_path(raw_base: str | None) -> str:
    cleaned = str(raw_base or "").strip().strip("/")
    return f"/{cleaned}" if cleaned else ""


def _normalize_catalog_url(raw_url: str | None) -> str:
    raw = str(raw_url or DEFAULT_CATALOG_URL).strip().rstrip("/")
    parsed = urllib.parse.urlsplit(raw)
    scheme = parsed.scheme.lower() or "https"
    host = (parsed.hostname or "").strip().lower()
    if host in ("andreschirinos.com", "www.andreschirinos.com"):
        scheme = "https"
        netloc = f"www.andreschirinos.com:{parsed.port}" if parsed.port else "www.andreschirinos.com"
    else:
        netloc = parsed.netloc
    path = (parsed.path or "").rstrip("/")
    return urllib.parse.urlunsplit((scheme, netloc, path, "", "")).rstrip("/")


def _read_ndjson(path: Path) -> list[dict[str, Any]]:
    if not path.is_file():
        return []
    return [
        json.loads(line)
        for line in path.read_text(encoding="utf-8").splitlines()
        if line.strip()
    ]


def _scrub_shell_copy(text: str, *, allow_lab_terms: bool = False) -> str:
    out = " ".join(str(text or "").split())
    if not allow_lab_terms:
        out = _FORBIDDEN_ROOT_ENGINE_RE.sub("motor analítico", out)
    out = scrub_layer1_text_es(out)
    out = re.sub(r"\bCrosswalks?\b", "pasarela de armonización", out, flags=re.IGNORECASE)
    out = re.sub(r"\bskos:exactMatch\b", "correspondencia exacta", out, flags=re.IGNORECASE)
    out = re.sub(r"\bskos:closeMatch\b", "correspondencia aproximada", out, flags=re.IGNORECASE)
    return " ".join(out.split()).strip()


def serialize_jsonld_for_html(payload: Mapping[str, Any]) -> str:
    """Serialize JSON-LD escaping `<`, `>`, `&`, U+2028, and U+2029 so `</script>` breakout is impossible."""
    raw = json.dumps(payload, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
    return (
        raw.replace("&", "\\u0026")
        .replace("<", "\\u003c")
        .replace(">", "\\u003e")
        .replace("\u2028", "\\u2028")
        .replace("\u2029", "\\u2029")
    )


def normalize_template_asset_urls(raw_html: str, clean_base: str) -> str:
    """Rewrite `./<asset>` and `/datos-bo/<asset>` references to `<clean_base>/<asset>` for nested shells."""
    prefix = clean_base  # e.g. "/datos-bo" or ""
    rewritten = re.sub(
        r'\b(href|src)=("|\')\./([^"\']+)\2',
        lambda m: f'{m.group(1)}={m.group(2)}{prefix}/{m.group(3)}{m.group(2)}',
        raw_html,
    )
    rewritten = re.sub(
        r'\b(href|src)=("|\')/datos-bo/(assets/|theme\.css|portal\.config\.json|catalog_manifest\.json|view_previews\.json|fonts/|logos/|dashboards/|geo/|spa-restore\.js|spa-redirect\.js)([^"\']*)\2',
        lambda m: f'{m.group(1)}={m.group(2)}{prefix}/{m.group(3)}{m.group(4)}{m.group(2)}',
        rewritten,
    )
    return rewritten


def _strip_managed_head_tags(raw_html: str) -> str:
    """Idempotently strip previously injected SEO/JSON-LD/SPA-helper tags before re-injecting."""
    cleaned = re.sub(r"[ \t]*<title\b[^>]*>.*?</title>[ \t]*\r?\n?", "", raw_html, flags=re.IGNORECASE | re.DOTALL)
    cleaned = re.sub(
        r'[ \t]*<meta\b[^>]*\bname=("|\')(?:description|robots|twitter:[^"\']+)\1[^>]*/?>[ \t]*\r?\n?',
        "",
        cleaned,
        flags=re.IGNORECASE,
    )
    cleaned = re.sub(
        r'[ \t]*<meta\b[^>]*\bproperty=("|\')og:[^"\']+\1[^>]*/?>[ \t]*\r?\n?',
        "",
        cleaned,
        flags=re.IGNORECASE,
    )
    cleaned = re.sub(
        r'[ \t]*<link\b[^>]*\brel=("|\')canonical\1[^>]*/?>[ \t]*\r?\n?',
        "",
        cleaned,
        flags=re.IGNORECASE,
    )
    cleaned = re.sub(
        r'[ \t]*<script\b[^>]*\btype=("|\')application/ld\+json\1[^>]*>.*?</script>[ \t]*\r?\n?',
        "",
        cleaned,
        flags=re.IGNORECASE | re.DOTALL,
    )
    cleaned = re.sub(
        r'[ \t]*<script\b[^>]*\bsrc=("|\')[^"\']*spa-(?:restore|redirect)\.js\1[^>]*>\s*</script>[ \t]*\r?\n?',
        "",
        cleaned,
        flags=re.IGNORECASE,
    )
    return cleaned


def render_shell_html(
    base_template: str,
    *,
    clean_base: str,
    site_title: str,
    title: str,
    description: str,
    canonical_url: str | None,
    og_type: str = "website",
    jsonld: Mapping[str, Any] | None = None,
    spa_helper_js: str | None = "spa-restore.js",
    noindex: bool = False,
) -> str:
    """Render a complete static HTML shell with exactly 1 <title>, 1 canonical, and 1 JSON-LD block."""
    doc = _strip_managed_head_tags(base_template)
    esc_site = html.escape(site_title, quote=True)
    esc_title = html.escape(title, quote=True)
    esc_desc = html.escape(description, quote=True)

    head_lines = [
        f"    <title>{esc_title}</title>",
        f'    <meta name="description" content="{esc_desc}" />',
    ]
    if noindex:
        head_lines.append('    <meta name="robots" content="noindex" />')
    if canonical_url:
        esc_canon = html.escape(canonical_url, quote=True)
        head_lines.extend(
            [
                f'    <link rel="canonical" href="{esc_canon}" />',
                f'    <meta property="og:site_name" content="{esc_site}" />',
                '    <meta property="og:locale" content="es_BO" />',
                f'    <meta property="og:type" content="{html.escape(og_type, quote=True)}" />',
                f'    <meta property="og:title" content="{esc_title}" />',
                f'    <meta property="og:description" content="{esc_desc}" />',
                f'    <meta property="og:url" content="{esc_canon}" />',
                '    <meta name="twitter:card" content="summary_large_image" />',
                f'    <meta name="twitter:title" content="{esc_title}" />',
                f'    <meta name="twitter:description" content="{esc_desc}" />',
            ]
        )
    if jsonld is not None:
        safe_ld = serialize_jsonld_for_html(jsonld)
        head_lines.append(f'    <script type="application/ld+json">{safe_ld}</script>')

    injection = "\n".join(head_lines) + "\n"
    if re.search(r"</head>", doc, flags=re.IGNORECASE):
        doc = re.sub(r"[ \t]*</head>", lambda _m: f"{injection}  </head>", doc, count=1, flags=re.IGNORECASE)
    else:
        doc = injection + doc

    if spa_helper_js:
        helper_tag = f'<script src="{clean_base}/{spa_helper_js}"></script>'
        if re.search(r'<script\b[^>]*\btype=("|\')module\1', doc, flags=re.IGNORECASE):
            doc = re.sub(
                r'([ \t]*)(<script\b[^>]*\btype=("|\')module\3)',
                lambda m: f"{m.group(1)}{helper_tag}\n{m.group(1)}{m.group(2)}",
                doc,
                count=1,
                flags=re.IGNORECASE,
            )
        elif re.search(r"</body>", doc, flags=re.IGNORECASE):
            doc = re.sub(r"[ \t]*</body>", lambda _m: f"    {helper_tag}\n  </body>", doc, count=1, flags=re.IGNORECASE)

    return doc


def _build_spa_redirect_js(clean_base: str) -> str:
    escaped_base = json.dumps(clean_base)
    return (
        "(function () {\n"
        f"  var basePath = {escaped_base};\n"
        "  var loc = window.location;\n"
        '  var path = (loc.pathname || "/").replace(/^\\/+/, "/");\n'
        '  var hasBase = basePath && (path === basePath || path.indexOf(basePath + "/") === 0);\n'
        '  var rootPath = hasBase ? basePath + "/" : "/";\n'
        "  if (\n"
        "    path === basePath ||\n"
        "    path === rootPath ||\n"
        '    path === "/404.html" ||\n'
        '    path.slice(-9) === "/404.html"\n'
        "  ) {\n"
        "    return;\n"
        "  }\n"
        '  var target = path + (loc.search || "") + (loc.hash || "");\n'
        "  try {\n"
        '    var guardKey = "datos_bo_spa_redirect_guard";\n'
        "    if (sessionStorage.getItem(guardKey) === target) {\n"
        "      sessionStorage.removeItem(guardKey);\n"
        "      return;\n"
        "    }\n"
        '    sessionStorage.setItem("datos_bo_spa_redirect", target);\n'
        "    sessionStorage.setItem(guardKey, target);\n"
        "  } catch (_err) {\n"
        "    return;\n"
        "  }\n"
        "  loc.replace(rootPath);\n"
        "})();\n"
    )


def _build_spa_restore_js() -> str:
    return (
        "(function () {\n"
        "  try {\n"
        '    var saved = sessionStorage.getItem("datos_bo_spa_redirect");\n'
        '    sessionStorage.removeItem("datos_bo_spa_redirect_guard");\n'
        "    if (saved) {\n"
        '      sessionStorage.removeItem("datos_bo_spa_redirect");\n'
        '      if (saved.charAt(0) === "/" && saved.charAt(1) !== "/") {\n'
        '        window.history.replaceState(null, "", saved);\n'
        "      }\n"
        "    }\n"
        "  } catch (_err) {}\n"
        "})();\n"
    )


def _license_url_for_code(raw_lic: str | None) -> str:
    up = str(raw_lic or "CC-BY-4.0").strip().upper()
    if up in ("CC0-1.0", "CC0"):
        return "https://creativecommons.org/publicdomain/zero/1.0/"
    if up in ("CC-BY-SA-4.0", "CC BY-SA 4.0"):
        return "https://creativecommons.org/licenses/by-sa/4.0/"
    if "MIT" in up:
        return "https://opensource.org/licenses/MIT"
    return "https://creativecommons.org/licenses/by/4.0/"


def _ensure_min_description(summary: str, fallback_context: str) -> str:
    clean = summary.strip()
    if len(clean) >= 55:
        return clean
    if clean:
        return f"{clean.rstrip('.')} — {fallback_context}"
    return fallback_context


def generate_static_shells(
    *,
    public_dir: Path,
    dist_dir: Path,
    base_path: str = "/datos-bo",
    catalog_url: str | None = None,
) -> dict[str, Any]:
    """Generate static HTML shells, JSON-LD, sitemap.xml, 404.html, and SPA helper scripts into dist_dir."""
    clean_base = _normalize_base_path(base_path)
    dist_dir.mkdir(parents=True, exist_ok=True)

    portal_cfg_path = public_dir / "portal.config.json"
    portal_cfg: dict[str, Any] = (
        json.loads(portal_cfg_path.read_text(encoding="utf-8")) if portal_cfg_path.is_file() else {}
    )
    resolved_catalog_url = _normalize_catalog_url(catalog_url or portal_cfg.get("catalog_url"))
    site_title = _scrub_shell_copy(str(portal_cfg.get("site_title") or "Datos Bolivia")) or "Datos Bolivia"
    doi_url = str(portal_cfg.get("doi_url") or "https://doi.org/10.5281/zenodo.22986311").strip()

    # Read raw Vite template before mutating dist_dir/index.html
    dist_index_path = dist_dir / "index.html"
    raw_template = (
        dist_index_path.read_text(encoding="utf-8") if dist_index_path.is_file() else FALLBACK_HTML_TEMPLATE
    )
    normalized_template = normalize_template_asset_urls(raw_template, clean_base)

    # Sync discovery/root JSON artifacts from public_dir if absent (e.g. standalone shell runs)
    for root_file in (
        ".nojekyll",
        "catalog_manifest.json",
        "catalog.jsonld",
        "join_graph.json",
        "portal.config.json",
        "view_previews.json",
        "attributions_index.json",
        "federation_status.json",
        "llms.txt",
        "llms-full.txt",
    ):
        src_f = public_dir / root_file
        dst_f = dist_dir / root_file
        if src_f.is_file() and (not dst_f.is_file() or root_file in ("llms.txt", "llms-full.txt")):
            shutil.copy2(src_f, dst_f)
    if (public_dir / ".well-known").is_dir() and not (dist_dir / ".well-known").exists():
        shutil.copytree(public_dir / ".well-known", dist_dir / ".well-known")

    # Emit CSP-safe external SPA redirect/restore scripts
    (dist_dir / "spa-redirect.js").write_text(_build_spa_redirect_js(clean_base), encoding="utf-8")
    (dist_dir / "spa-restore.js").write_text(_build_spa_restore_js(), encoding="utf-8")

    # Load catalog tables & doc packs
    bundles = _read_ndjson(public_dir / "tables" / "bundle_summaries.ndjson")
    nodes = _read_ndjson(public_dir / "tables" / "catalog_nodes.ndjson")
    bundles_by_slug = {str(b.get("bundle_slug") or ""): b for b in bundles if b.get("bundle_slug")}

    attributions_path = public_dir / "attributions_index.json"
    attributions_idx: dict[str, Any] = (
        json.loads(attributions_path.read_text(encoding="utf-8")) if attributions_path.is_file() else {}
    )
    attrs_by_node = attributions_idx.get("by_node") if isinstance(attributions_idx.get("by_node"), dict) else {}
    attrs_by_bundle = attributions_idx.get("by_bundle") if isinstance(attributions_idx.get("by_bundle"), dict) else {}

    doc_pack_cache: dict[str, dict[str, Any]] = {}

    def _get_doc(node: Mapping[str, Any]) -> dict[str, Any]:
        pack_rel = str(node.get("doc_pack") or "").strip()
        if not pack_rel:
            return {}
        if pack_rel not in doc_pack_cache:
            pf = public_dir / pack_rel
            doc_pack_cache[pack_rel] = json.loads(pf.read_text(encoding="utf-8")) if pf.is_file() else {}
        return dict((doc_pack_cache[pack_rel].get("items") or {}).get(str(node.get("node_key") or ""), {}))

    sitemap_urls: list[str] = []
    seen_sitemap: set[str] = set()
    written_shells = 0

    def _write_route_shell(
        app_route: str,
        *,
        title: str,
        description: str,
        jsonld: Mapping[str, Any],
        og_type: str = "website",
    ) -> None:
        nonlocal written_shells
        clean_route = "/" + app_route.strip("/") if app_route.strip("/") else "/"
        if clean_route == "/":
            out_file = dist_dir / "index.html"
            canonical_url = f"{resolved_catalog_url}/"
        else:
            decoded_parts = [
                urllib.parse.unquote(seg)
                for seg in clean_route.strip("/").split("/")
                if seg and seg not in (".", "..")
            ]
            out_file = dist_dir.joinpath(*decoded_parts, "index.html")
            canonical_url = f"{resolved_catalog_url}{clean_route}"

        out_file.parent.mkdir(parents=True, exist_ok=True)
        html_doc = render_shell_html(
            normalized_template,
            clean_base=clean_base,
            site_title=site_title,
            title=title,
            description=description,
            canonical_url=canonical_url,
            og_type=og_type,
            jsonld=jsonld,
            spa_helper_js="spa-restore.js",
            noindex=False,
        )
        out_file.write_text(html_doc, encoding="utf-8")
        written_shells += 1
        if canonical_url not in seen_sitemap:
            seen_sitemap.add(canonical_url)
            sitemap_urls.append(canonical_url)

    # ── 1. Primary Top-Level Routes (7 routes) ─────────────────────────────────
    root_url = f"{resolved_catalog_url}/"
    root_desc = _scrub_shell_copy(
        str(
            portal_cfg.get("site_subtitle")
            or "Explora gráficas precalculadas, tableros del entorno, paquetes de datos públicos y conceptos verificados de Bolivia."
        )
    )
    root_jsonld: dict[str, Any] = {
        "@context": JSONLD_CONTEXT,
        "@type": "DataCatalog",
        "additionalType": "dcat:Catalog",
        "@id": root_url,
        "url": root_url,
        "name": site_title,
        "description": root_desc,
        "inLanguage": "es",
        "identifier": doi_url,
        "license": "https://creativecommons.org/licenses/by/4.0/",
        "spatialCoverage": {
            "@type": "Country",
            "name": "Bolivia",
            "sameAs": "https://www.wikidata.org/entity/Q750",
        },
    }
    _write_route_shell(
        "/",
        title=f"{site_title} — Portal Institucional de Datos Abiertos, Gráficas y Conceptos",
        description=root_desc,
        jsonld=root_jsonld,
    )

    top_subpages: list[tuple[str, str, str, str]] = [
        (
            "/graficas",
            "CollectionPage",
            f"Gráficas Precalculadas e Indicadores de Bolivia | {site_title}",
            "Galería interactiva de gráficas precalculadas, series históricas, mapas departamentales y municipales y descargas abiertas de Bolivia.",
        ),
        (
            "/tableros",
            "CollectionPage",
            f"Tableros del Entorno y Observatorios Públicos | {site_title}",
            "Directorio verificado de tableros web y observatorios cívicos de datos abiertos del ecosistema boliviano con enlaces públicos directos.",
        ),
        (
            "/catalogo",
            "CollectionPage",
            f"Catálogo de Conceptos, Paquetes, Variables y Cruces | {site_title}",
            "Buscador facetado de conceptos, paquetes de datos, variables estadísticas y mapa de cruces territoriales e institucionales de Bolivia.",
        ),
        (
            "/acerca",
            "AboutPage",
            f"Acerca del Portal Institucional y Colaboraciones | {site_title}",
            "Misión institucional, instituciones públicas fuente, apoyo académico DataUMSA, estándares de verificación y conexión para investigación.",
        ),
        (
            "/laboratorio",
            "WebPage",
            f"Laboratorio de Consultas y Cruces Tabulares | {site_title}",
            "Entorno interactivo bajo demanda para cruzar conjuntos de datos públicos y ejecutar consultas analíticas reproducibles en el navegador.",
        ),
        (
            "/documentacion",
            "WebPage",
            f"Documentación Técnica, Librería Python y Conexión IA | {site_title}",
            "Guía de integración programática con la librería Python datos-bo, interfaz de línea de comandos y protocolo de contexto para asistentes.",
        ),
    ]

    env_dashboards = [
        d for d in (portal_cfg.get("environment_dashboards") or []) if isinstance(d, Mapping) and d.get("dashboard_url")
    ]
    for route_p, schema_t, page_title, page_desc in top_subpages:
        page_url = f"{resolved_catalog_url}{route_p}"
        short_name = page_title.split("—")[0].split("|")[0].strip()
        sub_ld: dict[str, Any] = {
            "@context": JSONLD_CONTEXT,
            "@type": schema_t,
            "@id": page_url,
            "url": page_url,
            "name": short_name,
            "description": page_desc,
            "inLanguage": "es",
            "isPartOf": {"@type": "DataCatalog", "@id": root_url, "name": site_title},
            "breadcrumb": {
                "@type": "BreadcrumbList",
                "itemListElement": [
                    {"@type": "ListItem", "position": 1, "name": "Inicio", "item": root_url},
                    {"@type": "ListItem", "position": 2, "name": short_name, "item": page_url},
                ],
            },
        }
        if route_p == "/tableros" and env_dashboards:
            sub_ld["hasPart"] = [
                {
                    "@type": "WebApplication",
                    "name": _scrub_shell_copy(str(d.get("title") or d.get("id") or "Tablero")),
                    "url": str(d["dashboard_url"]),
                    "applicationCategory": "PublicDataDashboard",
                }
                for d in env_dashboards
            ]
        _write_route_shell(route_p, title=page_title, description=page_desc, jsonld=sub_ld)

    # ── 2. All Active Bundles (/paquetes/<bundle>) ─────────────────────────────
    nodes_by_bundle: dict[str, list[dict[str, Any]]] = {}
    for n in nodes:
        nodes_by_bundle.setdefault(str(n.get("bundle_slug") or ""), []).append(n)

    for b in sorted(bundles, key=lambda x: str(x.get("bundle_slug") or "")):
        slug = str(b.get("bundle_slug") or "").strip()
        if not slug:
            continue
        enc_slug = urllib.parse.quote(slug, safe="")
        b_route = f"/paquetes/{enc_slug}"
        b_url = f"{resolved_catalog_url}{b_route}"
        b_title = _scrub_shell_copy(str(b.get("title") or slug)) or slug
        b_desc = _ensure_min_description(
            _scrub_shell_copy(str(b.get("description") or "")),
            f"Paquete de datos abiertos y conceptos verificados ({slug}) en {site_title}.",
        )
        b_lic = _license_url_for_code(str(b.get("license") or "CC-BY-4.0"))

        b_creators: list[dict[str, str]] = []
        for attr in attrs_by_bundle.get(slug) or []:
            if isinstance(attr, Mapping) and attr.get("name"):
                c_obj: dict[str, str] = {
                    "@type": "Organization",
                    "name": _scrub_shell_copy(str(attr["name"])),
                }
                if attr.get("uri"):
                    c_obj["url"] = str(attr["uri"])
                b_creators.append(c_obj)

        b_datasets_ld: list[dict[str, str]] = []
        for dn in nodes_by_bundle.get(slug, []):
            if str(dn.get("okf_type") or "") == "Dataset":
                d_url = f"{resolved_catalog_url}{canonical_node_route_path(dn)}"
                b_datasets_ld.append(
                    {
                        "@type": "Dataset",
                        "@id": d_url,
                        "url": d_url,
                        "name": _scrub_shell_copy(str(dn.get("title") or dn.get("node_key") or "")),
                    }
                )

        b_ld: dict[str, Any] = {
            "@context": JSONLD_CONTEXT,
            "@type": "DataCatalog",
            "additionalType": ["dcat:Catalog", "dcat:DatasetSeries"],
            "@id": b_url,
            "url": b_url,
            "dct:identifier": slug,
            "name": b_title,
            "description": b_desc,
            "inLanguage": "es",
            "license": b_lic,
            "isPartOf": {"@type": "DataCatalog", "@id": root_url, "name": site_title},
            "breadcrumb": {
                "@type": "BreadcrumbList",
                "itemListElement": [
                    {"@type": "ListItem", "position": 1, "name": "Inicio", "item": root_url},
                    {"@type": "ListItem", "position": 2, "name": "Catálogo", "item": f"{resolved_catalog_url}/catalogo"},
                    {"@type": "ListItem", "position": 3, "name": b_title, "item": b_url},
                ],
            },
        }
        if b_creators:
            b_ld["creator"] = b_creators
        if b_datasets_ld:
            b_ld["dataset"] = b_datasets_ld[:50]

        _write_route_shell(
            b_route,
            title=f"{b_title} — Paquete de Datos ({slug}) | {site_title}",
            description=b_desc,
            jsonld=b_ld,
        )

    # Detect duplicate concept titles within the same bundle to guarantee 100% unique <title> tags
    title_counts_per_bundle: dict[tuple[str, str], int] = {}
    for n in nodes:
        bs = str(n.get("bundle_slug") or "")
        nt = _scrub_shell_copy(str(n.get("title") or n.get("node_key") or ""))
        key = (bs, nt.lower())
        title_counts_per_bundle[key] = title_counts_per_bundle.get(key, 0) + 1

    # ── 3. All Markdown Concepts & OWID Precalculated Views ────────────────────
    for n in sorted(nodes, key=lambda x: str(x.get("node_key") or "")):
        nk = str(n.get("node_key") or "").strip()
        slug = str(n.get("bundle_slug") or "").strip()
        if not nk or not slug:
            continue
        okf_type = str(n.get("okf_type") or "Concept").strip()
        b_row = bundles_by_slug.get(slug) or {}
        b_title = _scrub_shell_copy(str(b_row.get("title") or slug)) or slug
        b_url = f"{resolved_catalog_url}/paquetes/{urllib.parse.quote(slug, safe='')}"
        n_route = canonical_node_route_path(n)
        n_url = f"{resolved_catalog_url}{n_route}"

        raw_title = _scrub_shell_copy(str(n.get("title") or nk)) or nk
        concept_id = str(n.get("concept_id") or "").strip("/")
        disambig = f" ({concept_id})" if title_counts_per_bundle.get((slug, raw_title.lower()), 0) > 1 and concept_id else ""
        n_desc = _ensure_min_description(
            _scrub_shell_copy(str(n.get("summary") or "")),
            f"Recurso verificado del paquete {b_title} ({nk}) en {site_title}.",
        )
        n_lic = _license_url_for_code(str(b_row.get("license") or "CC-BY-4.0"))

        doc = _get_doc(n)
        wiki_meta = doc.get("wiki_meta") if isinstance(doc.get("wiki_meta"), Mapping) else {}
        territorial_label = str(wiki_meta.get("territorial_label") or "Nacional · Bolivia")
        wikidata_qid = str(wiki_meta.get("wikidata_qid") or "").strip() or None

        is_restricted = (
            n.get("access_tier_hint") in ("L2", "L3") or n.get("access_rights") == "NON_PUBLIC"
        )

        # Creators / publishers
        n_creators: list[dict[str, str]] = []
        node_attrs = (attrs_by_node.get(nk) or {}).get("attributions") or attrs_by_bundle.get(slug) or []
        for attr in node_attrs:
            if isinstance(attr, Mapping) and attr.get("name"):
                c_item: dict[str, str] = {
                    "@type": "Organization",
                    "name": _scrub_shell_copy(str(attr["name"])),
                }
                if attr.get("uri"):
                    c_item["url"] = str(attr["uri"])
                n_creators.append(c_item)
        if not n_creators:
            n_creators.append({"@type": "Organization", "name": site_title, "url": root_url})

        if okf_type == "View":
            view_ld: dict[str, Any] = {
                "@context": JSONLD_CONTEXT,
                "@type": "WebPage",
                "@id": n_url,
                "url": n_url,
                "name": raw_title,
                "description": n_desc,
                "inLanguage": "es",
                "isPartOf": {
                    "@type": "DataCatalog",
                    "additionalType": "dcat:Catalog",
                    "@id": b_url,
                    "name": b_title,
                },
                "breadcrumb": {
                    "@type": "BreadcrumbList",
                    "itemListElement": [
                        {"@type": "ListItem", "position": 1, "name": "Inicio", "item": root_url},
                        {"@type": "ListItem", "position": 2, "name": "Gráficas", "item": f"{resolved_catalog_url}/graficas"},
                        {"@type": "ListItem", "position": 3, "name": b_title, "item": b_url},
                        {"@type": "ListItem", "position": 4, "name": raw_title, "item": n_url},
                    ],
                },
                "mainEntity": {
                    "@type": "Dataset",
                    "additionalType": "dcat:Dataset",
                    "@id": f"{n_url}#indicator",
                    "identifier": nk,
                    "dct:identifier": nk,
                    "name": raw_title,
                    "description": n_desc,
                    "inLanguage": "es",
                    "isAccessibleForFree": True,
                    "license": n_lic,
                    "creator": n_creators,
                    "isPartOf": {
                        "@type": "DataCatalog",
                        "additionalType": "dcat:Catalog",
                        "@id": b_url,
                        "name": b_title,
                    },
                },
            }
            _write_route_shell(
                n_route,
                title=f"{raw_title}{disambig} — Gráfica y Datos ({b_title}) | {site_title}",
                description=n_desc,
                jsonld=view_ld,
                og_type="article",
            )
            continue

        if okf_type == "Dataset":
            ds_ld: dict[str, Any] = {
                "@context": JSONLD_CONTEXT,
                "@type": "Dataset",
                "additionalType": "dcat:Dataset",
                "@id": n_url,
                "url": n_url,
                "identifier": nk,
                "dct:identifier": nk,
                "name": raw_title,
                "description": n_desc,
                "inLanguage": "es",
                "isAccessibleForFree": not is_restricted,
                "license": n_lic,
                "isPartOf": {
                    "@type": "DataCatalog",
                    "additionalType": "dcat:Catalog",
                    "@id": b_url,
                    "name": b_title,
                },
                "includedInDataCatalog": {
                    "@type": "DataCatalog",
                    "@id": root_url,
                    "name": site_title,
                },
                "creator": n_creators,
            }

            t_start = str(n.get("temporal_start") or "").strip()
            t_end = str(n.get("temporal_end") or "").strip()
            if t_start or t_end:
                ds_ld["temporalCoverage"] = f"{t_start or '..'}/{t_end or '..'}"

            spatial_obj: dict[str, Any] = {"@type": "Place", "name": territorial_label}
            bw, bs, be, bn = (
                n.get("bbox_west"),
                n.get("bbox_south"),
                n.get("bbox_east"),
                n.get("bbox_north"),
            )
            if all(isinstance(v, int | float) for v in (bw, bs, be, bn)):
                spatial_obj["geo"] = {
                    "@type": "GeoShape",
                    "box": f"{bs} {bw} {bn} {be}",
                }
            ds_ld["spatialCoverage"] = spatial_obj

            inline_vars = [v for v in (doc.get("inline_variables") or []) if isinstance(v, Mapping) and v.get("field_name")]
            if inline_vars:
                ds_ld["variableMeasured"] = [
                    {
                        "@type": "PropertyValue",
                        "name": str(v["field_name"]),
                        **(
                            {"description": _scrub_shell_copy(str(v.get("description") or v.get("title") or ""))}
                            if (v.get("description") or v.get("title"))
                            else {}
                        ),
                    }
                    for v in inline_vars[:80]
                ]

            dist_list_ld: list[dict[str, Any]] = []
            for d in doc.get("distributions") or []:
                if not isinstance(d, Mapping):
                    continue
                d_ref = str(d.get("ref") or "").strip()
                d_path = str(d.get("path") or "").strip()
                d_name = str(d.get("title") or d.get("name") or Path(d_ref or d_path or "datos").name).strip()
                d_mt = str(d.get("media_type") or "application/octet-stream").strip()
                d_sha = str(d.get("sha256") or "").strip()
                dl_item: dict[str, Any] = {
                    "@type": "DataDownload",
                    "additionalType": "dcat:Distribution",
                    "name": d_name,
                    "encodingFormat": d_mt,
                }
                if d_ref.startswith("https://") and not is_restricted:
                    dl_item["contentUrl"] = d_ref
                if re.fullmatch(r"[0-9a-fA-F]{64}", d_sha):
                    dl_item["spdx:checksum"] = {
                        "@type": "spdx:Checksum",
                        "spdx:algorithm": "spdx:checksumAlgorithm_sha256",
                        "spdx:checksumValue": d_sha.lower(),
                    }
                dist_list_ld.append(dl_item)
            if dist_list_ld:
                ds_ld["distribution"] = dist_list_ld

            _write_route_shell(
                n_route,
                title=f"{raw_title}{disambig} — {b_title} | {site_title}",
                description=n_desc,
                jsonld=ds_ld,
                og_type="article",
            )
            continue

        # Semantic Concept (Concept, Variable, Classification, Crosswalk, Rule, Metric, Attested Computation, Service, etc.)
        # Strict Schema.org rule: WebPage -> mainEntity: DefinedTerm (NO isPartOf on DefinedTerm!) -> inDefinedTermSet: DefinedTermSet -> isPartOf: Bundle
        base_uri = str(b_row.get("base_uri") or "").strip()
        term_iri = f"{base_uri.rstrip('/')}/{concept_id}" if (base_uri and concept_id) else f"{n_url}#term"
        if okf_type in ("Service", "API Endpoint", "DataService"):
            term_add_type: str | list[str] = ["skos:Concept", "dcat:DataService"]
        elif okf_type == "Classification":
            term_add_type = ["skos:Concept", "skos:ConceptScheme"]
        else:
            term_add_type = "skos:Concept"

        defined_term: dict[str, Any] = {
            "@type": "DefinedTerm",
            "additionalType": term_add_type,
            "@id": term_iri,
            "name": raw_title,
            "termCode": nk,
            "description": n_desc,
            "inDefinedTermSet": {
                "@type": "DefinedTermSet",
                "additionalType": "skos:ConceptScheme",
                "@id": f"{b_url}#vocabulary",
                "name": b_title,
                "isPartOf": {
                    "@type": "DataCatalog",
                    "additionalType": "dcat:Catalog",
                    "@id": b_url,
                    "name": b_title,
                },
            },
        }
        if wikidata_qid:
            wd_entity = f"https://www.wikidata.org/entity/{wikidata_qid}"
            defined_term["sameAs"] = wd_entity
            defined_term["skos:exactMatch"] = wd_entity

        sem_ld: dict[str, Any] = {
            "@context": JSONLD_CONTEXT,
            "@type": "WebPage",
            "@id": n_url,
            "url": n_url,
            "name": raw_title,
            "description": n_desc,
            "inLanguage": "es",
            "isPartOf": {
                "@type": "DataCatalog",
                "additionalType": "dcat:Catalog",
                "@id": b_url,
                "name": b_title,
            },
            "breadcrumb": {
                "@type": "BreadcrumbList",
                "itemListElement": [
                    {"@type": "ListItem", "position": 1, "name": "Inicio", "item": root_url},
                    {"@type": "ListItem", "position": 2, "name": "Catálogo", "item": f"{resolved_catalog_url}/catalogo"},
                    {"@type": "ListItem", "position": 3, "name": b_title, "item": b_url},
                    {"@type": "ListItem", "position": 4, "name": raw_title, "item": n_url},
                ],
            },
            "mainEntity": defined_term,
        }
        _write_route_shell(
            n_route,
            title=f"{raw_title}{disambig} — {b_title} | {site_title}",
            description=n_desc,
            jsonld=sem_ld,
            og_type="article",
        )

    # ── 4. All 9 Bolivia Departments (/paquetes/ine-dpa/departamentos/01..09) ──
    jg_path = public_dir / "join_graph.json"
    jg_data: dict[str, Any] = json.loads(jg_path.read_text(encoding="utf-8")) if jg_path.is_file() else {}
    jg_dept_concepts = (
        ((jg_data.get("classifications") or {}).get("ine-dpa:departamentos") or {}).get("concepts") or []
    )
    jg_dept_by_code = {
        str(c.get("code") or "").strip().zfill(2): c
        for c in jg_dept_concepts
        if isinstance(c, Mapping) and c.get("code")
    }

    dpa_bundle_row = bundles_by_slug.get("ine-dpa") or {}
    dpa_bundle_title = _scrub_shell_copy(
        str(dpa_bundle_row.get("title") or "Clasificador Territorial INE - DPA Bolivia")
    )
    dpa_bundle_url = f"{resolved_catalog_url}/paquetes/ine-dpa"
    dpa_cls_url = f"{resolved_catalog_url}/paquetes/ine-dpa/departamentos"

    for dept_code, fallback_name, fallback_aliases in FALLBACK_DEPARTMENTS:
        jg_c = jg_dept_by_code.get(dept_code) or {}
        dept_name = _scrub_shell_copy(str(jg_c.get("canonical_name") or fallback_name)) or fallback_name
        raw_aliases = jg_c.get("aliases") if isinstance(jg_c.get("aliases"), list) else fallback_aliases
        aliases = [str(a).strip() for a in raw_aliases if str(a).strip() and str(a).strip() != dept_name]

        dept_route = f"/paquetes/ine-dpa/departamentos/{dept_code}"
        dept_url = f"{resolved_catalog_url}{dept_route}"
        dept_title = f"Departamento de {dept_name} (Código INE {dept_code}) — Clasificador Territorial | {site_title}"
        dept_desc = (
            f"Perfil estadístico, gráficas precalculadas y cobertura de conjuntos de datos públicos "
            f"para el Departamento de {dept_name} (código oficial INE {dept_code}), Bolivia."
        )

        dept_term: dict[str, Any] = {
            "@type": "DefinedTerm",
            "additionalType": ["AdministrativeArea", "skos:Concept"],
            "@id": f"{dept_url}#entity",
            "name": f"Departamento de {dept_name}",
            "termCode": dept_code,
            "description": dept_desc,
            "inDefinedTermSet": {
                "@type": "DefinedTermSet",
                "additionalType": "skos:ConceptScheme",
                "@id": f"{dpa_cls_url}#vocabulary",
                "name": "Departamentos de Bolivia (INE DPA)",
                "isPartOf": {
                    "@type": "DataCatalog",
                    "additionalType": "dcat:Catalog",
                    "@id": dpa_bundle_url,
                    "name": dpa_bundle_title,
                },
            },
        }
        if aliases:
            dept_term["alternateName"] = aliases

        dept_ld: dict[str, Any] = {
            "@context": JSONLD_CONTEXT,
            "@type": "WebPage",
            "@id": dept_url,
            "url": dept_url,
            "name": f"Departamento de {dept_name}",
            "description": dept_desc,
            "inLanguage": "es",
            "isPartOf": {
                "@type": "DataCatalog",
                "additionalType": "dcat:Catalog",
                "@id": dpa_bundle_url,
                "name": dpa_bundle_title,
            },
            "breadcrumb": {
                "@type": "BreadcrumbList",
                "itemListElement": [
                    {"@type": "ListItem", "position": 1, "name": "Inicio", "item": root_url},
                    {"@type": "ListItem", "position": 2, "name": dpa_bundle_title, "item": dpa_bundle_url},
                    {"@type": "ListItem", "position": 3, "name": "Departamentos", "item": dpa_cls_url},
                    {
                        "@type": "ListItem",
                        "position": 4,
                        "name": f"Departamento de {dept_name} ({dept_code})",
                        "item": dept_url,
                    },
                ],
            },
            "mainEntity": dept_term,
        }
        _write_route_shell(dept_route, title=dept_title, description=dept_desc, jsonld=dept_ld, og_type="article")

    # ── 5. 404.html SPA Router Fallback (CSP-clean external spa-redirect.js) ───
    not_found_html = render_shell_html(
        normalized_template,
        clean_base=clean_base,
        site_title=site_title,
        title=f"{site_title} — Portal Abierto de Datos Públicos",
        description=root_desc,
        canonical_url=None,
        jsonld=None,
        spa_helper_js="spa-redirect.js",
        noindex=True,
    )
    (dist_dir / "404.html").write_text(not_found_html, encoding="utf-8")

    # ── 6. sitemap.xml ─────────────────────────────────────────────────────────
    xml_lines = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ]
    for loc_url in sitemap_urls:
        xml_lines.append(f"  <url><loc>{xml.sax.saxutils.escape(loc_url)}</loc></url>")
    xml_lines.append("</urlset>\n")
    (dist_dir / "sitemap.xml").write_text("\n".join(xml_lines), encoding="utf-8")

    return {
        "shells_written": written_shells,
        "sitemap_urls": len(sitemap_urls),
        "catalog_url": resolved_catalog_url,
        "base_path": clean_base or "/",
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Generate static SEO/FAIR HTML shells, Schema.org/DCAT v3 JSON-LD, sitemap.xml, and 404.html."
    )
    parser.add_argument("--public-dir", type=Path, default=REPO_ROOT / "web" / "public")
    parser.add_argument("--dist-dir", type=Path, default=REPO_ROOT / "web" / "dist")
    parser.add_argument("--base-path", default="/datos-bo")
    parser.add_argument("--catalog-url", default=None)
    args = parser.parse_args(argv)

    summary = generate_static_shells(
        public_dir=args.public_dir,
        dist_dir=args.dist_dir,
        base_path=args.base_path,
        catalog_url=args.catalog_url,
    )
    print(json.dumps(summary, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
