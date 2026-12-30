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


_FORBIDDEN_VISIBLE_TERMS: tuple[tuple[re.Pattern[str], str], ...] = (
    (re.compile(r"\b(?:data\s*commons|datacommons)\b", re.IGNORECASE), "catálogo público"),
    (re.compile(r"\bowid\b", re.IGNORECASE), "gráficas abiertas"),
    (re.compile(r"\bwikipedia\b", re.IGNORECASE), "enciclopedia abierta"),
    (re.compile(r"\bwikidata\b", re.IGNORECASE), "base semántica"),
)

_STATIC_ROLE_GROUPS: tuple[tuple[str, str], ...] = (
    ("View", "Gráficas precalculadas"),
    ("Dataset", "Conjuntos de datos"),
    ("Concept", "Conceptos"),
    ("Classification", "Clasificadores oficiales"),
    ("Crosswalk", "Pasarelas de armonización"),
    ("Variable", "Variables estadísticas"),
    ("Attested Computation", "Cómputos verificados"),
    ("Computation", "Cómputos verificados"),
    ("Metric", "Indicadores y métricas"),
    ("Rule", "Reglas de calidad"),
    ("Service", "Servicios de datos"),
    ("API Endpoint", "Servicios e interfaces públicas"),
    ("DataService", "Servicios de datos"),
)
_STATIC_ROLE_LABELS: dict[str, str] = dict(_STATIC_ROLE_GROUPS)
_STATIC_SHELL_START = "<!-- static-shell:start -->"
_STATIC_SHELL_END = "<!-- static-shell:end -->"


def _scrub_shell_copy(text: str, *, allow_lab_terms: bool = False) -> str:
    out = " ".join(str(text or "").split())
    if not allow_lab_terms:
        out = _FORBIDDEN_ROOT_ENGINE_RE.sub("motor analítico", out)
    out = scrub_layer1_text_es(out)
    out = re.sub(r"\bCrosswalks?\b", "pasarela de armonización", out, flags=re.IGNORECASE)
    out = re.sub(r"\bskos:exactMatch\b", "correspondencia exacta", out, flags=re.IGNORECASE)
    out = re.sub(r"\bskos:closeMatch\b", "correspondencia aproximada", out, flags=re.IGNORECASE)
    for rx, repl in _FORBIDDEN_VISIBLE_TERMS:
        out = rx.sub(repl, out)
    return " ".join(out.split()).strip()


def _is_safe_static_href(url: str) -> bool:
    parsed = urllib.parse.urlsplit(url.strip())
    return parsed.scheme.lower() in ("http", "https") and bool(parsed.netloc)


def _render_static_header(clean_base: str, site_title: str) -> str:
    esc_site = html.escape(site_title, quote=True)
    base = html.escape(clean_base, quote=True)
    return (
        "<header>"
        f'<a href="{base}/">{esc_site}</a>'
        '<nav aria-label="Menú principal">'
        f'<a href="{base}/">Inicio</a> '
        f'<a href="{base}/graficas">Gráficas</a> '
        f'<a href="{base}/tableros">Tableros</a> '
        f'<a href="{base}/catalogo">Catálogo</a> '
        f'<a href="{base}/acerca">Acerca</a>'
        "</nav>"
        f'<form action="{base}/catalogo" method="get" '
        'toolname="buscar_catalogo_datos_bo" '
        'tooldescription="Busca paquetes de datos, conjuntos de datos, gráficas, variables y conceptos públicos en el catálogo de Datos Bolivia." '
        'toolautosubmit>'
        '<label for="static-search-q">Buscar en el catálogo</label>'
        '<input id="static-search-q" name="q" type="search" '
        'toolparamdescription="Texto o término de búsqueda en español (por ejemplo: reservas, censo 2024, inflación, municipios)." />'
        '<button type="submit">Buscar</button>'
        "</form>"
        "</header>"
    )


def _render_static_breadcrumbs(items: list[tuple[str, str | None]]) -> str:
    parts: list[str] = []
    for label, href in items:
        esc_lbl = html.escape(label, quote=True)
        if href:
            esc_href = html.escape(href, quote=True)
            parts.append(f'<li><a href="{esc_href}">{esc_lbl}</a></li>')
        else:
            parts.append(f'<li aria-current="page">{esc_lbl}</li>')
    return f'<nav aria-label="Ruta de acceso"><ol>{"".join(parts)}</ol></nav>'


def _render_static_footer(clean_base: str, site_title: str) -> str:
    esc_site = html.escape(site_title, quote=True)
    base = html.escape(clean_base, quote=True)
    return (
        "<footer>"
        f"<p>{esc_site} — Datos públicos abiertos de Bolivia.</p>"
        "<nav aria-label=\"Recursos de descubrimiento\">"
        f'<a href="{base}/sitemap.xml">Mapa del sitio</a> '
        f'<a href="{base}/llms.txt">Índice para agentes</a> '
        f'<a href="{base}/api/index.json">API estática</a>'
        "</nav>"
        "</footer>"
    )


def _render_inline_md_safe(
    text: str,
    *,
    bundle_slug: str,
    clean_base: str,
    allow_lab_terms: bool = False,
) -> str:
    """Convert inline Markdown links/code/emphasis into XSS-safe HTML with relative .md link rewriting."""
    enc_slug = urllib.parse.quote(bundle_slug, safe="")
    out_parts: list[str] = []
    pos = 0
    link_re = re.compile(r"\[([^\]]+)\]\(([^)\s]+)\)")
    for m in link_re.finditer(text):
        if m.start() > pos:
            chunk = _scrub_shell_copy(text[pos : m.start()], allow_lab_terms=allow_lab_terms)
            if chunk:
                out_parts.append(html.escape(chunk, quote=False))
        raw_lbl = _scrub_shell_copy(m.group(1), allow_lab_terms=allow_lab_terms) or "Enlace"
        raw_href = m.group(2).strip()
        esc_lbl = html.escape(raw_lbl, quote=False)
        if _is_safe_static_href(raw_href):
            esc_href = html.escape(raw_href, quote=True)
            out_parts.append(f'<a href="{esc_href}" rel="noopener noreferrer">{esc_lbl}</a>')
        elif not re.match(r"^[a-zA-Z][a-zA-Z0-9+.-]*:", raw_href):
            rel_clean = raw_href.split("#", 1)[0].split("?", 1)[0].strip()
            rel_clean = re.sub(r"^\./", "", rel_clean).lstrip("/")
            rel_clean = re.sub(r"\.md$", "", rel_clean, flags=re.IGNORECASE).strip("/")
            parts = [
                urllib.parse.quote(seg, safe="")
                for seg in rel_clean.split("/")
                if seg and seg not in (".", "..")
            ]
            if bundle_slug and parts:
                target_href = f"{clean_base}/paquetes/{enc_slug}/{'/'.join(parts)}"
            elif bundle_slug:
                target_href = f"{clean_base}/paquetes/{enc_slug}"
            else:
                target_href = f"{clean_base}/catalogo"
            out_parts.append(f'<a href="{html.escape(target_href, quote=True)}">{esc_lbl}</a>')
        else:
            out_parts.append(esc_lbl)
        pos = m.end()
    if pos < len(text):
        tail = _scrub_shell_copy(text[pos:], allow_lab_terms=allow_lab_terms)
        if tail:
            out_parts.append(html.escape(tail, quote=False))
    return "".join(out_parts).strip()


def _markdown_to_safe_static_html(
    md_text: str,
    bundle_slug: str,
    clean_base: str,
    *,
    allow_lab_terms: bool = False,
    max_blocks: int = 80,
) -> str:
    """Zero-dependency, XSS-safe Markdown-to-HTML converter for static indexable shells."""
    if not md_text or not md_text.strip():
        return ""
    blocks: list[str] = []
    para_lines: list[str] = []
    list_tag: str | None = None
    list_items: list[str] = []
    in_fence = False
    skipped_first_h1 = False

    def _flush_para() -> None:
        if not para_lines:
            return
        rendered = _render_inline_md_safe(
            " ".join(para_lines),
            bundle_slug=bundle_slug,
            clean_base=clean_base,
            allow_lab_terms=allow_lab_terms,
        )
        para_lines.clear()
        if rendered:
            blocks.append(f"<p>{rendered}</p>")

    def _flush_list() -> None:
        nonlocal list_tag
        if list_tag and list_items:
            blocks.append(f"<{list_tag}>{''.join(list_items)}</{list_tag}>")
        list_tag = None
        list_items.clear()

    for raw_line in md_text.splitlines():
        if len(blocks) >= max_blocks:
            break
        line = raw_line.strip()
        if line.startswith(("```", "~~~")):
            _flush_para()
            _flush_list()
            in_fence = not in_fence
            continue
        if in_fence:
            continue
        if not line:
            _flush_para()
            _flush_list()
            continue
        if re.match(r"^[-*_]{3,}$", line):
            _flush_para()
            _flush_list()
            continue
        h_m = re.match(r"^(#{1,6})\s+(.+)$", line)
        if h_m:
            _flush_para()
            _flush_list()
            level = len(h_m.group(1))
            if level == 1 and not skipped_first_h1 and not blocks:
                skipped_first_h1 = True
                continue
            tag_lvl = min(max(level, 2), 4)
            h_txt = _scrub_shell_copy(h_m.group(2).strip("#").strip(), allow_lab_terms=allow_lab_terms)
            if h_txt:
                blocks.append(f"<h{tag_lvl}>{html.escape(h_txt, quote=False)}</h{tag_lvl}>")
            continue
        ul_m = re.match(r"^[-*+]\s+(.+)$", line)
        if ul_m:
            _flush_para()
            if list_tag != "ul":
                _flush_list()
                list_tag = "ul"
            item_html = _render_inline_md_safe(
                ul_m.group(1),
                bundle_slug=bundle_slug,
                clean_base=clean_base,
                allow_lab_terms=allow_lab_terms,
            )
            if item_html:
                list_items.append(f"<li>{item_html}</li>")
            continue
        ol_m = re.match(r"^\d+\.\s+(.+)$", line)
        if ol_m:
            _flush_para()
            if list_tag != "ol":
                _flush_list()
                list_tag = "ol"
            item_html = _render_inline_md_safe(
                ol_m.group(1),
                bundle_slug=bundle_slug,
                clean_base=clean_base,
                allow_lab_terms=allow_lab_terms,
            )
            if item_html:
                list_items.append(f"<li>{item_html}</li>")
            continue
        if line.startswith("|") and line.endswith("|"):
            # Skip raw markdown tables to keep static HTML compact and clean
            _flush_para()
            _flush_list()
            continue
        _flush_list()
        para_lines.append(re.sub(r"^>\s*", "", line))

    _flush_para()
    _flush_list()
    return "".join(blocks)


def _render_package_static_html(
    *,
    clean_base: str,
    site_title: str,
    slug: str,
    b_title: str,
    b_desc: str,
    b_lic: str,
    b_creators: list[dict[str, str]],
    b_nodes: list[dict[str, Any]],
    b_vars: list[dict[str, Any]],
    overview_markdown: str,
    temporal_coverage: str | None,
    dashboard_url: str | None,
    repo_url: str | None,
) -> str:
    enc_slug = urllib.parse.quote(slug, safe="")
    n_datasets = sum(1 for n in b_nodes if str(n.get("okf_type") or "") == "Dataset")
    n_views = sum(1 for n in b_nodes if str(n.get("okf_type") or "") == "View")

    creator_links: list[str] = []
    for c in b_creators:
        cname = html.escape(c.get("name") or "", quote=False)
        curl = str(c.get("url") or "").strip()
        if cname:
            if _is_safe_static_href(curl):
                creator_links.append(f'<a href="{html.escape(curl, quote=True)}" rel="noopener noreferrer">{cname}</a>')
            else:
                creator_links.append(cname)

    dl_rows: list[str] = []
    if creator_links:
        dl_rows.append(f"<dt>Publicadores y fuentes</dt><dd>{', '.join(creator_links)}</dd>")
    dl_rows.append(f'<dt>Licencia</dt><dd><a href="{html.escape(b_lic, quote=True)}" rel="noopener noreferrer">{html.escape(b_lic, quote=False)}</a></dd>')
    cov_text = f"Bolivia ({temporal_coverage})" if temporal_coverage else "Bolivia"
    dl_rows.append(f"<dt>Cobertura</dt><dd>{html.escape(cov_text, quote=False)}</dd>")
    dl_rows.append(
        "<dt>Contenido del paquete</dt>"
        f"<dd>{len(b_nodes)} recursos · {n_datasets} conjuntos de datos · {n_views} gráficas precalculadas · {len(b_vars)} variables</dd>"
    )
    if dashboard_url and _is_safe_static_href(dashboard_url):
        esc_du = html.escape(dashboard_url, quote=True)
        dl_rows.append(f'<dt>Tablero web público</dt><dd><a href="{esc_du}" rel="noopener noreferrer">{esc_du}</a></dd>')
    if repo_url and _is_safe_static_href(repo_url):
        esc_ru = html.escape(repo_url, quote=True)
        dl_rows.append(f'<dt>Repositorio fuente</dt><dd><a href="{esc_ru}" rel="noopener noreferrer">{esc_ru}</a></dd>')
    md_href = html.escape(f"{clean_base}/paquetes/{enc_slug}.md", quote=True)
    dl_rows.append(f'<dt>Versión Markdown</dt><dd><a href="{md_href}">Descargar resumen en Markdown</a></dd>')

    overview_html = _markdown_to_safe_static_html(overview_markdown, slug, clean_base)

    # Group resources by human Spanish role
    grouped: dict[str, list[dict[str, Any]]] = {}
    for n in b_nodes:
        t = str(n.get("okf_type") or "Concept").strip()
        label = _STATIC_ROLE_LABELS.get(t, "Otros recursos")
        grouped.setdefault(label, []).append(n)

    ordered_labels = list(dict.fromkeys([lbl for _, lbl in _STATIC_ROLE_GROUPS] + list(grouped.keys())))
    dir_sections: list[str] = []
    for role_lbl in ordered_labels:
        items = grouped.get(role_lbl) or []
        if not items:
            continue
        li_parts: list[str] = []
        for item in sorted(items, key=lambda x: str(x.get("title") or x.get("node_key") or "").lower()):
            it_title = _scrub_shell_copy(str(item.get("title") or item.get("concept_id") or "Recurso")) or "Recurso"
            it_href = html.escape(f"{clean_base}{canonical_node_route_path(item)}", quote=True)
            it_sum = _scrub_shell_copy(str(item.get("summary") or ""))
            suffix = f" — {html.escape(it_sum, quote=False)}" if it_sum else ""
            li_parts.append(f'<li><a href="{it_href}">{html.escape(it_title, quote=False)}</a>{suffix}</li>')
        dir_sections.append(
            f"<section><h2>{html.escape(role_lbl, quote=False)} ({len(items)})</h2><ul>{''.join(li_parts)}</ul></section>"
        )

    # Top variables summary (<= 40)
    var_items_html: list[str] = []
    seen_vars: set[str] = set()
    for vr in b_vars:
        fname = _scrub_shell_copy(str(vr.get("field_name") or "").strip())
        if not fname or fname.lower() in seen_vars:
            continue
        seen_vars.add(fname.lower())
        vdesc = _scrub_shell_copy(str(vr.get("description") or vr.get("title") or ""))
        suffix = f": {html.escape(vdesc, quote=False)}" if vdesc else ""
        var_items_html.append(f"<li><code>{html.escape(fname, quote=False)}</code>{suffix}</li>")
        if len(var_items_html) >= 40:
            break
    vars_section = (
        f"<section><h2>Variables principales ({len(var_items_html)})</h2><ul>{''.join(var_items_html)}</ul></section>"
        if var_items_html
        else ""
    )

    header = _render_static_header(clean_base, site_title)
    crumbs = _render_static_breadcrumbs(
        [
            ("Inicio", f"{clean_base}/"),
            ("Catálogo", f"{clean_base}/catalogo"),
            (b_title, None),
        ]
    )
    footer = _render_static_footer(clean_base, site_title)
    return (
        f"{header}{crumbs}"
        "<main><article>"
        f"<h1>{html.escape(b_title, quote=False)}</h1>"
        f"<p>{html.escape(b_desc, quote=False)}</p>"
        f"<dl>{''.join(dl_rows)}</dl>"
        f"{f'<section>{overview_html}</section>' if overview_html else ''}"
        f"{''.join(dir_sections)}"
        f"{vars_section}"
        "</article></main>"
        f"{footer}"
    )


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
        r'\b(href|src)=("|\')/datos-bo/(assets/|theme\.css|portal\.config\.json|catalog_manifest\.json|view_previews\.json|doc_labels_index\.json|tables/|fonts/|logos/|dashboards/|geo/|spa-restore\.js|spa-redirect\.js|\.well-known/)([^"\']*)\2',
        lambda m: f'{m.group(1)}={m.group(2)}{prefix}/{m.group(3)}{m.group(4)}{m.group(2)}',
        rewritten,
    )
    return rewritten


def _strip_managed_head_tags(raw_html: str) -> str:
    """Idempotently strip previously injected SEO/JSON-LD/ARD/citation/SPA-helper tags before re-injecting."""
    cleaned = re.sub(r"[ \t]*<title\b[^>]*>.*?</title>[ \t]*\r?\n?", "", raw_html, flags=re.IGNORECASE | re.DOTALL)
    cleaned = re.sub(
        r'[ \t]*<meta\b[^>]*\bname=("|\')(?:description|robots|twitter:[^"\']+|citation_[^"\']+|DC\.[^"\']+)\1[^>]*/?>[ \t]*\r?\n?',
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
        r'[ \t]*<link\b[^>]*\brel=("|\')(?:canonical|ard)\1[^>]*/?>[ \t]*\r?\n?',
        "",
        cleaned,
        flags=re.IGNORECASE,
    )
    cleaned = re.sub(
        r'[ \t]*<link\b[^>]*\brel=("|\')alternate\1[^>]*\btype=("|\')text/markdown\2[^>]*/?>[ \t]*\r?\n?',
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


def _strip_managed_root_body(raw_html: str) -> str:
    """Idempotently strip previously injected static shell HTML inside <div id=\"root\">."""
    cleaned = re.sub(
        re.escape(_STATIC_SHELL_START) + r".*?" + re.escape(_STATIC_SHELL_END),
        "",
        raw_html,
        flags=re.DOTALL,
    )
    return cleaned


def _extract_bare_doi(raw_doi: str | None) -> str | None:
    """Normalize a DOI URL or string into bare identifier form (e.g. 10.5281/zenodo.22986311)."""
    val = str(raw_doi or "").strip()
    if not val:
        return None
    val = re.sub(r"^https?://(?:dx\.)?doi\.org/", "", val, flags=re.IGNORECASE)
    val = re.sub(r"^doi:\s*", "", val, flags=re.IGNORECASE).strip()
    return val if val.startswith("10.") else None


def _bibtex_escape(value: str) -> str:
    cleaned = " ".join(str(value or "").split())
    return cleaned.replace("{", "(").replace("}", ")")


def _build_bibtex_key(key_hint: str, year: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "_", str(key_hint or "portal").lower()).strip("_")
    slug = slug[:48] or "portal"
    yr = re.sub(r"[^0-9]", "", str(year or "2026"))[:4] or "2026"
    return f"datos_bo_{slug}_{yr}"


def _build_citation_markdown(
    *,
    title: str,
    authors: list[str],
    publisher: str,
    canonical_url: str,
    snapshot_date: str,
    license_code: str,
    license_url: str,
    doi: str | None = None,
    key_hint: str = "portal",
) -> str:
    """Build a standardized Spanish/English academic & agent citation section for Markdown mirrors."""
    clean_title = _scrub_shell_copy(title) or publisher
    clean_authors = [a for a in (_scrub_shell_copy(x) for x in authors) if a] or [publisher]
    author_apa = ", ".join(clean_authors)
    author_bib = " and ".join(f"{{{_bibtex_escape(a)}}}" for a in clean_authors)
    year = snapshot_date[:4] if len(snapshot_date) >= 4 else "2026"
    doi_suffix = f" https://doi.org/{doi}" if doi else ""
    apa_line = f"{author_apa} ({year}). *{clean_title}*. {publisher}. {canonical_url}{doi_suffix}"

    bib_key = _build_bibtex_key(key_hint, year)
    bib_lines = [
        f"@misc{{{bib_key},",
        f"  author       = {{{author_bib}}},",
        f"  title        = {{{{{_bibtex_escape(clean_title)}}}}},",
        f"  year         = {{{year}}},",
        f"  publisher    = {{{_bibtex_escape(publisher)}}},",
        f"  howpublished = {{\\url{{{canonical_url}}}}},",
        f"  url          = {{{canonical_url}}},",
    ]
    if doi:
        bib_lines.append(f"  doi          = {{{doi}}},")
    bib_lines.append(f"  note         = {{Licencia: {_bibtex_escape(license_code)} ({license_url}); captura: {snapshot_date}}}")
    bib_lines.append("}")

    lines = [
        "",
        "## Cómo citar / Citation",
        "",
        f"**APA:** {apa_line}",
        "",
        "**BibTeX:**",
        "```bibtex",
        *bib_lines,
        "```",
        "",
        "**Licencia y procedencia:**",
        f"- Licencia: `{license_code}` ({license_url})",
        f"- URL canónica: {canonical_url}",
        f"- Fecha de captura: {snapshot_date}",
    ]
    if doi:
        lines.append(f"- DOI: https://doi.org/{doi}")
    return "\n".join(lines)


def render_shell_html(
    base_template: str,
    *,
    clean_base: str,
    site_title: str,
    title: str,
    description: str,
    canonical_url: str | None,
    og_type: str = "website",
    og_image: str | None = None,
    og_image_width: int = 1200,
    og_image_height: int = 630,
    og_image_alt: str | None = None,
    markdown_alternate_url: str | None = None,
    jsonld: Mapping[str, Any] | None = None,
    spa_helper_js: str | None = "spa-restore.js",
    noindex: bool = False,
    body_html: str = "",
    citation_title: str | None = None,
    citation_authors: list[str] | None = None,
    citation_date: str | None = None,
    citation_doi: str | None = None,
    citation_license: str | None = None,
) -> str:
    """Render a complete static HTML shell with 1 <title>, 1 canonical, 1 JSON-LD, academic meta tags, and static #root HTML."""
    doc = _strip_managed_root_body(_strip_managed_head_tags(base_template))
    esc_site = html.escape(site_title, quote=True)
    esc_title = html.escape(title, quote=True)
    esc_desc = html.escape(description, quote=True)
    esc_ard = html.escape(f"{clean_base}/.well-known/ard.json", quote=True)

    head_lines = [
        f"    <title>{esc_title}</title>",
        f'    <meta name="description" content="{esc_desc}" />',
        f'    <link rel="ard" href="{esc_ard}" />',
    ]
    if noindex:
        head_lines.append('    <meta name="robots" content="noindex" />')
    else:
        head_lines.append('    <meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1" />')
    if canonical_url:
        esc_canon = html.escape(canonical_url, quote=True)
        head_lines.append(f'    <link rel="canonical" href="{esc_canon}" />')
        if markdown_alternate_url:
            esc_md = html.escape(markdown_alternate_url, quote=True)
            head_lines.append(f'    <link rel="alternate" type="text/markdown" href="{esc_md}" />')
        head_lines.extend(
            [
                f'    <meta property="og:site_name" content="{esc_site}" />',
                '    <meta property="og:locale" content="es_BO" />',
                f'    <meta property="og:type" content="{html.escape(og_type, quote=True)}" />',
                f'    <meta property="og:title" content="{esc_title}" />',
                f'    <meta property="og:description" content="{esc_desc}" />',
                f'    <meta property="og:url" content="{esc_canon}" />',
            ]
        )
        if og_image:
            esc_img = html.escape(og_image, quote=True)
            esc_alt = html.escape(og_image_alt or title, quote=True)
            head_lines.extend(
                [
                    f'    <meta property="og:image" content="{esc_img}" />',
                    f'    <meta property="og:image:width" content="{int(og_image_width)}" />',
                    f'    <meta property="og:image:height" content="{int(og_image_height)}" />',
                    f'    <meta property="og:image:alt" content="{esc_alt}" />',
                ]
            )
        head_lines.extend(
            [
                '    <meta name="twitter:card" content="summary_large_image" />',
                f'    <meta name="twitter:title" content="{esc_title}" />',
                f'    <meta name="twitter:description" content="{esc_desc}" />',
            ]
        )
        if og_image:
            esc_img = html.escape(og_image, quote=True)
            esc_alt = html.escape(og_image_alt or title, quote=True)
            head_lines.extend(
                [
                    f'    <meta name="twitter:image" content="{esc_img}" />',
                    f'    <meta name="twitter:image:alt" content="{esc_alt}" />',
                ]
            )
        if not noindex:
            c_title = html.escape(citation_title or title, quote=True)
            c_authors = [a.strip() for a in (citation_authors or []) if str(a).strip()] or [site_title]
            c_date = html.escape(citation_date or "2026-12-30", quote=True)
            c_lic = html.escape(citation_license or "https://creativecommons.org/licenses/by/4.0/", quote=True)
            c_doi = _extract_bare_doi(citation_doi)
            # Highwire Press / Google Scholar / Zotero meta tags
            head_lines.append(f'    <meta name="citation_title" content="{c_title}" />')
            for auth in c_authors:
                head_lines.append(f'    <meta name="citation_author" content="{html.escape(auth, quote=True)}" />')
            head_lines.extend(
                [
                    f'    <meta name="citation_publication_date" content="{c_date}" />',
                    f'    <meta name="citation_online_date" content="{c_date}" />',
                    f'    <meta name="citation_publisher" content="{esc_site}" />',
                    '    <meta name="citation_language" content="es" />',
                    f'    <meta name="citation_public_url" content="{esc_canon}" />',
                ]
            )
            if c_doi:
                head_lines.append(f'    <meta name="citation_doi" content="{html.escape(c_doi, quote=True)}" />')
            # Dublin Core meta tags
            head_lines.append(f'    <meta name="DC.title" content="{c_title}" />')
            for auth in c_authors:
                head_lines.append(f'    <meta name="DC.creator" content="{html.escape(auth, quote=True)}" />')
            head_lines.extend(
                [
                    f'    <meta name="DC.publisher" content="{esc_site}" />',
                    '    <meta name="DC.language" content="es" />',
                    f'    <meta name="DC.rights" content="{c_lic}" />',
                    f'    <meta name="DC.date" content="{c_date}" />',
                    f'    <meta name="DC.identifier" content="{esc_canon}" />',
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

    if body_html:
        wrapped_body = (
            f"{_STATIC_SHELL_START}"
            f'<div data-static-shell="true" class="static-seo-shell">{body_html}</div>'
            f"{_STATIC_SHELL_END}"
        )
        doc = re.sub(
            r'<div\s+id=("|\')root\1\s*>\s*</div>',
            lambda _m: f'<div id="root">{wrapped_body}</div>',
            doc,
            count=1,
            flags=re.IGNORECASE,
        )

    if spa_helper_js:
        defer_attr = " defer" if spa_helper_js == "spa-restore.js" else ""
        helper_tag = f'<script{defer_attr} src="{clean_base}/{spa_helper_js}"></script>'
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


def _build_robots_txt(resolved_catalog_url: str) -> str:
    """Build explicit robots.txt welcoming search, academic, and AI crawlers with Content-Signal."""
    lines = [
        "# Datos Bolivia — Open Public Data Portal",
        f"# llms.txt: {resolved_catalog_url}/llms.txt",
        f"# agent-skills: {resolved_catalog_url}/.well-known/agent-skills.json",
        "",
        "User-agent: *",
        "Allow: /",
        "Content-Signal: ai-train=yes, search=yes, ai-input=yes",
        "",
    ]
    for bot in (
        "GPTBot",
        "OAI-SearchBot",
        "ClaudeBot",
        "PerplexityBot",
        "Google-Extended",
        "CCBot",
        "Applebot-Extended",
    ):
        lines.extend(
            [
                f"User-agent: {bot}",
                "Allow: /",
                "",
            ]
        )
    lines.append(f"Sitemap: {resolved_catalog_url}/sitemap_index.xml")
    lines.append("")
    return "\n".join(lines)


def _render_urlset_xml(urls: list[str]) -> str:
    xml_lines = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ]
    for loc_url in urls:
        xml_lines.append(f"  <url><loc>{xml.sax.saxutils.escape(loc_url)}</loc></url>")
    xml_lines.append("</urlset>\n")
    return "\n".join(xml_lines)


def _render_sitemap_index_xml(entries: list[tuple[str, str | None]]) -> str:
    xml_lines = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ]
    for loc_url, lastmod in entries:
        esc_loc = xml.sax.saxutils.escape(loc_url)
        if lastmod:
            esc_mod = xml.sax.saxutils.escape(lastmod)
            xml_lines.append(f"  <sitemap><loc>{esc_loc}</loc><lastmod>{esc_mod}</lastmod></sitemap>")
        else:
            xml_lines.append(f"  <sitemap><loc>{esc_loc}</loc></sitemap>")
    xml_lines.append("</sitemapindex>\n")
    return "\n".join(xml_lines)


def _sync_tree_files(src_dir: Path, dst_dir: Path) -> None:
    if not src_dir.is_dir():
        return
    for src_file in sorted(src_dir.rglob("*")):
        if not src_file.is_file():
            continue
        rel = src_file.relative_to(src_dir)
        dst_file = dst_dir / rel
        dst_file.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(src_file, dst_file)


def generate_static_shells(
    *,
    public_dir: Path,
    dist_dir: Path,
    base_path: str = "/datos-bo",
    catalog_url: str | None = None,
) -> dict[str, Any]:
    """Generate static HTML shells, JSON-LD, Markdown mirrors, segmented sitemaps, robots.txt, and 404.html."""
    clean_base = _normalize_base_path(base_path)
    dist_dir.mkdir(parents=True, exist_ok=True)

    portal_cfg_path = public_dir / "portal.config.json"
    portal_cfg: dict[str, Any] = (
        json.loads(portal_cfg_path.read_text(encoding="utf-8")) if portal_cfg_path.is_file() else {}
    )
    resolved_catalog_url = _normalize_catalog_url(catalog_url or portal_cfg.get("catalog_url"))
    site_title = _scrub_shell_copy(str(portal_cfg.get("site_title") or "Datos Bolivia")) or "Datos Bolivia"
    doi_url = str(portal_cfg.get("doi_url") or "https://doi.org/10.5281/zenodo.22986311").strip()
    portal_doi = _extract_bare_doi(doi_url)
    default_og_image = f"{resolved_catalog_url}/logos/og-datos-bolivia.png"

    manifest_path = public_dir / "catalog_manifest.json"
    manifest_data: dict[str, Any] = (
        json.loads(manifest_path.read_text(encoding="utf-8")) if manifest_path.is_file() else {}
    )
    sitemap_lastmod_raw = str(manifest_data.get("generated_at") or "").strip()
    sitemap_lastmod = sitemap_lastmod_raw[:10] if len(sitemap_lastmod_raw) >= 10 else None
    snapshot_date = sitemap_lastmod or "2026-12-30"

    # Read raw Vite template before mutating dist_dir/index.html
    dist_index_path = dist_dir / "index.html"
    raw_template = (
        dist_index_path.read_text(encoding="utf-8") if dist_index_path.is_file() else FALLBACK_HTML_TEMPLATE
    )
    normalized_template = _strip_managed_root_body(normalize_template_asset_urls(raw_template, clean_base))

    # Sync discovery/root JSON artifacts from public_dir if absent (e.g. standalone shell runs)
    for root_file in (
        ".nojekyll",
        "catalog_manifest.json",
        "catalog.jsonld",
        "doc_labels_index.json",
        "join_graph.json",
        "portal.config.json",
        "view_previews.json",
        "attributions_index.json",
        "federation_status.json",
        "usage_metrics.json",
        "volume_quality_index.json",
        "llms.txt",
        "llms-full.txt",
    ):
        src_f = public_dir / root_file
        dst_f = dist_dir / root_file
        if src_f.is_file() and (not dst_f.is_file() or root_file in ("llms.txt", "llms-full.txt")):
            shutil.copy2(src_f, dst_f)
    _sync_tree_files(public_dir / ".well-known", dist_dir / ".well-known")
    _sync_tree_files(public_dir / "api", dist_dir / "api")
    _sync_tree_files(public_dir / "logos", dist_dir / "logos")
    og_src = REPO_ROOT / "config" / "logos" / "og-datos-bolivia.png"
    og_dst = dist_dir / "logos" / "og-datos-bolivia.png"
    if og_src.is_file() and not og_dst.is_file():
        og_dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(og_src, og_dst)

    # Emit CSP-safe external SPA redirect/restore scripts
    (dist_dir / "spa-redirect.js").write_text(_build_spa_redirect_js(clean_base), encoding="utf-8")
    (dist_dir / "spa-restore.js").write_text(_build_spa_restore_js(), encoding="utf-8")

    # Load catalog tables & doc packs
    bundles = _read_ndjson(public_dir / "tables" / "bundle_summaries.ndjson")
    nodes = _read_ndjson(public_dir / "tables" / "catalog_nodes.ndjson")
    variables = _read_ndjson(public_dir / "tables" / "catalog_variables.ndjson")
    bundles_by_slug = {str(b.get("bundle_slug") or ""): b for b in bundles if b.get("bundle_slug")}
    vars_by_bundle: dict[str, list[dict[str, Any]]] = {}
    for v in variables:
        vars_by_bundle.setdefault(str(v.get("bundle_slug") or ""), []).append(v)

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
    sitemap_buckets: dict[str, list[str]] = {
        "paginas": [],
        "paquetes": [],
        "graficas": [],
        "conceptos": [],
    }
    seen_bucket_urls: dict[str, set[str]] = {k: set() for k in sitemap_buckets}
    written_shells = 0
    written_md_mirrors = 0

    def _write_route_shell(
        app_route: str,
        *,
        title: str,
        description: str,
        jsonld: Mapping[str, Any],
        og_type: str = "website",
        sitemap_bucket: str = "paginas",
        markdown_content: str | None = None,
        body_html: str = "",
        citation_title: str | None = None,
        citation_authors: list[str] | None = None,
        citation_license_code: str = "CC-BY-4.0",
        citation_license_url: str = "https://creativecommons.org/licenses/by/4.0/",
        citation_doi: str | None = None,
        citation_key_hint: str | None = None,
    ) -> None:
        nonlocal written_shells, written_md_mirrors
        clean_route = "/" + app_route.strip("/") if app_route.strip("/") else "/"
        if clean_route == "/":
            out_file = dist_dir / "index.html"
            md_file = dist_dir / "index.md"
            canonical_url = f"{resolved_catalog_url}/"
            md_url = f"{resolved_catalog_url}/index.md"
        else:
            decoded_parts = [
                urllib.parse.unquote(seg)
                for seg in clean_route.strip("/").split("/")
                if seg and seg not in (".", "..")
            ]
            out_file = dist_dir.joinpath(*decoded_parts, "index.html")
            md_file = dist_dir.joinpath(*decoded_parts[:-1], f"{decoded_parts[-1]}.md")
            canonical_url = f"{resolved_catalog_url}{clean_route}"
            md_url = f"{resolved_catalog_url}{clean_route}.md"

        resolved_cit_title = citation_title or title
        resolved_cit_authors = [a for a in (citation_authors or []) if str(a).strip()] or [site_title]
        resolved_cit_doi = _extract_bare_doi(citation_doi) or portal_doi
        resolved_key_hint = citation_key_hint or (clean_route.strip("/") or "portal")

        if markdown_content is not None:
            citation_md = _build_citation_markdown(
                title=resolved_cit_title,
                authors=resolved_cit_authors,
                publisher=site_title,
                canonical_url=canonical_url,
                snapshot_date=snapshot_date,
                license_code=citation_license_code,
                license_url=citation_license_url,
                doi=resolved_cit_doi,
                key_hint=resolved_key_hint,
            )
            full_md = markdown_content.rstrip() + "\n\n" + citation_md.lstrip("\n").rstrip() + "\n"
            md_file.parent.mkdir(parents=True, exist_ok=True)
            md_file.write_text(full_md, encoding="utf-8")
            written_md_mirrors += 1

        out_file.parent.mkdir(parents=True, exist_ok=True)
        html_doc = render_shell_html(
            normalized_template,
            clean_base=clean_base,
            site_title=site_title,
            title=title,
            description=description,
            canonical_url=canonical_url,
            og_type=og_type,
            og_image=default_og_image,
            og_image_width=1200,
            og_image_height=630,
            og_image_alt=f"{resolved_cit_title} — {site_title}",
            markdown_alternate_url=md_url if markdown_content is not None else None,
            jsonld=jsonld,
            spa_helper_js="spa-restore.js",
            noindex=False,
            body_html=body_html,
            citation_title=resolved_cit_title,
            citation_authors=resolved_cit_authors,
            citation_date=snapshot_date,
            citation_doi=resolved_cit_doi,
            citation_license=citation_license_url,
        )
        out_file.write_text(html_doc, encoding="utf-8")
        written_shells += 1
        if canonical_url not in seen_sitemap:
            seen_sitemap.add(canonical_url)
            sitemap_urls.append(canonical_url)
        bucket_key = sitemap_bucket if sitemap_bucket in sitemap_buckets else "paginas"
        if canonical_url not in seen_bucket_urls[bucket_key]:
            seen_bucket_urls[bucket_key].add(canonical_url)
            sitemap_buckets[bucket_key].append(canonical_url)

    # Pre-group nodes by bundle for richer bundle JSON-LD & Markdown mirrors
    nodes_by_bundle: dict[str, list[dict[str, Any]]] = {}
    for n in nodes:
        nodes_by_bundle.setdefault(str(n.get("bundle_slug") or ""), []).append(n)
    view_nodes_all = [n for n in nodes if str(n.get("okf_type") or "") == "View"]
    env_dashboards = [
        d for d in (portal_cfg.get("environment_dashboards") or []) if isinstance(d, Mapping) and d.get("dashboard_url")
    ]

    # ── 1. Primary Top-Level Routes (7 routes) ─────────────────────────────────
    root_url = f"{resolved_catalog_url}/"
    root_desc = _scrub_shell_copy(
        str(
            portal_cfg.get("site_subtitle")
            or "Explora gráficas precalculadas, tableros del entorno, paquetes de datos públicos y conceptos verificados de Bolivia."
        )
    )
    org_id = f"{root_url}#organization"
    root_jsonld: dict[str, Any] = {
        "@context": JSONLD_CONTEXT,
        "@graph": [
            {
                "@type": "Organization",
                "@id": org_id,
                "name": site_title,
                "url": root_url,
                "logo": default_og_image,
            },
            {
                "@type": "WebSite",
                "@id": f"{root_url}#website",
                "url": root_url,
                "name": site_title,
                "description": root_desc,
                "inLanguage": "es",
                "publisher": {"@id": org_id},
                "potentialAction": {
                    "@type": "SearchAction",
                    "target": {
                        "@type": "EntryPoint",
                        "urlTemplate": f"{resolved_catalog_url}/catalogo?q={{search_term_string}}",
                    },
                    "query-input": "required name=search_term_string",
                },
            },
            {
                "@type": "DataCatalog",
                "additionalType": "dcat:Catalog",
                "@id": root_url,
                "url": root_url,
                "name": site_title,
                "description": root_desc,
                "inLanguage": "es",
                "identifier": doi_url,
                "license": "https://creativecommons.org/licenses/by/4.0/",
                "publisher": {"@id": org_id},
                "spatialCoverage": {
                    "@type": "Country",
                    "name": "Bolivia",
                },
            },
        ],
    }

    home_md_lines = [
        f"# {site_title}",
        "",
        f"> {root_desc}",
        "",
        f"- URL canónica: {root_url}",
        f"- Paquetes de datos: {len(bundles)}",
        f"- Recursos indexados: {len(nodes)}",
        f"- Gráficas precalculadas: {len(view_nodes_all)}",
        f"- Índice compacto para agentes: {resolved_catalog_url}/llms.txt",
        f"- Capacidades para agentes: {resolved_catalog_url}/.well-known/agent-skills.json",
        f"- API estática: {resolved_catalog_url}/api/index.json",
        "",
        "## Secciones",
        "",
        f"- [Catálogo]({resolved_catalog_url}/catalogo.md)",
        f"- [Gráficas]({resolved_catalog_url}/graficas.md)",
        f"- [Tableros]({resolved_catalog_url}/tableros.md)",
        f"- [Acerca]({resolved_catalog_url}/acerca.md)",
        f"- [Documentación]({resolved_catalog_url}/documentacion.md)",
    ]
    home_pkg_links = "".join(
        f'<li><a href="{html.escape(f"{clean_base}/paquetes/{urllib.parse.quote(str(b.get("bundle_slug") or ""), safe="")}", quote=True)}">'
        f'{html.escape(_scrub_shell_copy(str(b.get("title") or b.get("bundle_slug") or "")), quote=False)}</a></li>'
        for b in sorted(bundles, key=lambda x: str(x.get("bundle_slug") or ""))[:16]
        if b.get("bundle_slug")
    )
    home_body_html = (
        f"{_render_static_header(clean_base, site_title)}"
        "<main>"
        f"<h1>{html.escape(site_title, quote=False)}</h1>"
        f"<p>{html.escape(root_desc, quote=False)}</p>"
        f"<p>{len(bundles)} paquetes de datos · {len(nodes)} recursos indexados · {len(view_nodes_all)} gráficas precalculadas</p>"
        "<section><h2>Secciones principales</h2><ul>"
        f'<li><a href="{html.escape(f"{clean_base}/catalogo", quote=True)}">Catálogo de datos públicos</a></li>'
        f'<li><a href="{html.escape(f"{clean_base}/graficas", quote=True)}">Gráficas precalculadas</a></li>'
        f'<li><a href="{html.escape(f"{clean_base}/tableros", quote=True)}">Tableros del entorno</a></li>'
        f'<li><a href="{html.escape(f"{clean_base}/acerca", quote=True)}">Acerca del portal</a></li>'
        f'<li><a href="{html.escape(f"{clean_base}/documentacion", quote=True)}">Documentación programática</a></li>'
        "</ul></section>"
        f"{f'<section><h2>Paquetes destacados</h2><ul>{home_pkg_links}</ul></section>' if home_pkg_links else ''}"
        "</main>"
        f"{_render_static_footer(clean_base, site_title)}"
    )
    _write_route_shell(
        "/",
        title=site_title,
        description=root_desc,
        jsonld=root_jsonld,
        sitemap_bucket="paginas",
        markdown_content="\n".join(home_md_lines),
        body_html=home_body_html,
    )

    top_subpages: list[tuple[str, str, str, str]] = [
        (
            "/graficas",
            "CollectionPage",
            f"Gráficas | {site_title}",
            "Galería interactiva de gráficas precalculadas, series históricas, mapas departamentales y municipales y descargas abiertas de Bolivia.",
        ),
        (
            "/tableros",
            "CollectionPage",
            f"Tableros | {site_title}",
            "Directorio verificado de tableros web y observatorios cívicos de datos abiertos del ecosistema boliviano con enlaces públicos directos.",
        ),
        (
            "/catalogo",
            "CollectionPage",
            f"Catálogo | {site_title}",
            "Buscador facetado de conceptos, paquetes de datos, variables estadísticas y mapa de cruces territoriales e institucionales de Bolivia.",
        ),
        (
            "/acerca",
            "AboutPage",
            f"Acerca | {site_title}",
            "Misión institucional, instituciones públicas fuente, apoyo académico DataUMSA, estándares de verificación y conexión para investigación.",
        ),
        (
            "/laboratorio",
            "WebPage",
            f"Laboratorio SQL | {site_title}",
            "Entorno interactivo bajo demanda para cruzar conjuntos de datos públicos y ejecutar consultas analíticas reproducibles en el navegador.",
        ),
        (
            "/documentacion",
            "WebPage",
            f"Documentación | {site_title}",
            "Guía de integración programática con la librería Python datos-bo, interfaz de línea de comandos y protocolo de contexto para asistentes.",
        ),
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

        md_lines = [
            f"# {short_name} — {site_title}",
            "",
            f"> {page_desc}",
            "",
            f"- URL canónica: {page_url}",
            "",
        ]
        sub_extra_html = ""
        if route_p == "/catalogo":
            md_lines.append(f"## Paquetes de Datos ({len(bundles)})")
            md_lines.append("")
            cat_items_html: list[str] = []
            for b in sorted(bundles, key=lambda x: str(x.get("bundle_slug") or "")):
                bslug = str(b.get("bundle_slug") or "").strip()
                if not bslug:
                    continue
                bt = _scrub_shell_copy(str(b.get("title") or bslug)) or bslug
                bdesc_short = _scrub_shell_copy(str(b.get("description") or ""))
                enc_s = urllib.parse.quote(bslug, safe="")
                md_lines.append(f"- [{bt}]({resolved_catalog_url}/paquetes/{enc_s}.md) (`{bslug}`)")
                href_b = html.escape(f"{clean_base}/paquetes/{enc_s}", quote=True)
                suf = f" — {html.escape(bdesc_short, quote=False)}" if bdesc_short else ""
                cat_items_html.append(f'<li><a href="{href_b}">{html.escape(bt, quote=False)}</a>{suf}</li>')
            sub_extra_html = f"<section><h2>Paquetes de datos ({len(cat_items_html)})</h2><ul>{''.join(cat_items_html)}</ul></section>"
        elif route_p == "/graficas":
            md_lines.append(f"## Gráficas Precalculadas ({len(view_nodes_all)})")
            md_lines.append("")
            graf_items_html: list[str] = []
            for vn in sorted(view_nodes_all, key=lambda x: str(x.get("node_key") or "")):
                vt = _scrub_shell_copy(str(vn.get("title") or vn.get("node_key") or ""))
                vr = canonical_node_route_path(vn)
                md_lines.append(f"- [{vt}]({resolved_catalog_url}{vr}.md) (`{vn.get('bundle_slug')}`)")
                graf_items_html.append(
                    f'<li><a href="{html.escape(f"{clean_base}{vr}", quote=True)}">{html.escape(vt, quote=False)}</a></li>'
                )
            sub_extra_html = f"<section><h2>Gráficas precalculadas ({len(graf_items_html)})</h2><ul>{''.join(graf_items_html)}</ul></section>"
        elif route_p == "/tableros" and env_dashboards:
            md_lines.append(f"## Tableros y Observatorios ({len(env_dashboards)})")
            md_lines.append("")
            tab_items_html: list[str] = []
            for d in env_dashboards:
                dt = _scrub_shell_copy(str(d.get("title") or d.get("id") or "Tablero"))
                d_url = str(d["dashboard_url"])
                md_lines.append(f"- [{dt}]({d_url})")
                if _is_safe_static_href(d_url):
                    tab_items_html.append(
                        f'<li><a href="{html.escape(d_url, quote=True)}" rel="noopener noreferrer">{html.escape(dt, quote=False)}</a></li>'
                    )
            sub_extra_html = f"<section><h2>Tableros y observatorios ({len(tab_items_html)})</h2><ul>{''.join(tab_items_html)}</ul></section>"
        elif route_p == "/documentacion":
            md_lines.extend(
                [
                    "## Interfaces Programáticas y para Agentes",
                    "",
                    f"- [Índice para LLMs (`llms.txt`)]({resolved_catalog_url}/llms.txt)",
                    f"- [Contexto completo (`llms-full.txt`)]({resolved_catalog_url}/llms-full.txt)",
                    f"- [Capacidades para agentes (`/.well-known/agent-skills.json`)]({resolved_catalog_url}/.well-known/agent-skills.json)",
                    f"- [Manifiesto de federación (`/.well-known/odkn.json`)]({resolved_catalog_url}/.well-known/odkn.json)",
                    f"- [API estática (`/api/index.json`)]({resolved_catalog_url}/api/index.json)",
                ]
            )
            sub_extra_html = (
                "<section><h2>Interfaces programáticas y para agentes</h2><ul>"
                f'<li><a href="{html.escape(f"{clean_base}/llms.txt", quote=True)}">Índice para asistentes (llms.txt)</a></li>'
                f'<li><a href="{html.escape(f"{clean_base}/.well-known/agent-skills.json", quote=True)}">Capacidades WebMCP</a></li>'
                f'<li><a href="{html.escape(f"{clean_base}/.well-known/ard.json", quote=True)}">Descubrimiento de recursos (ARD)</a></li>'
                f'<li><a href="{html.escape(f"{clean_base}/api/index.json", quote=True)}">API estática JSON</a></li>'
                "</ul></section>"
            )
        elif route_p == "/acerca":
            md_lines.extend(
                [
                    "## Referencias Institucionales",
                    "",
                    f"- DOI: {doi_url}",
                    f"- Licencia por defecto: https://creativecommons.org/licenses/by/4.0/",
                    f"- Paquetes federados: {len(bundles)}",
                    f"- Recursos verificados: {len(nodes)}",
                ]
            )
            sub_extra_html = (
                "<section><h2>Referencias institucionales</h2><dl>"
                f'<dt>DOI</dt><dd><a href="{html.escape(doi_url, quote=True)}" rel="noopener noreferrer">{html.escape(doi_url, quote=False)}</a></dd>'
                f"<dt>Paquetes federados</dt><dd>{len(bundles)}</dd>"
                f"<dt>Recursos verificados</dt><dd>{len(nodes)}</dd>"
                "</dl></section>"
            )

        sub_body_html = (
            f"{_render_static_header(clean_base, site_title)}"
            f"{_render_static_breadcrumbs([('Inicio', f'{clean_base}/'), (short_name, None)])}"
            "<main>"
            f"<h1>{html.escape(short_name, quote=False)}</h1>"
            f"<p>{html.escape(page_desc, quote=False)}</p>"
            f"{sub_extra_html}"
            "</main>"
            f"{_render_static_footer(clean_base, site_title)}"
        )

        _write_route_shell(
            route_p,
            title=page_title,
            description=page_desc,
            jsonld=sub_ld,
            sitemap_bucket="paginas",
            markdown_content="\n".join(md_lines),
            body_html=sub_body_html,
        )

    # ── 2. All Active Bundles (/paquetes/<bundle>) ─────────────────────────────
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
        if not b_creators:
            b_creators.append({"@type": "Organization", "name": site_title, "url": root_url})

        b_nodes = nodes_by_bundle.get(slug, [])
        b_datasets_ld: list[dict[str, str]] = []
        b_distributions_ld: list[dict[str, Any]] = []
        seen_dist_urls: set[str] = set()
        t_starts: list[str] = []
        t_ends: list[str] = []

        for dn in b_nodes:
            ts = str(dn.get("temporal_start") or "").strip()
            te = str(dn.get("temporal_end") or "").strip()
            if ts:
                t_starts.append(ts)
            if te:
                t_ends.append(te)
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
                is_dn_restricted = (
                    dn.get("access_tier_hint") in ("L2", "L3") or dn.get("access_rights") == "NON_PUBLIC"
                )
                if not is_dn_restricted and len(b_distributions_ld) < 30:
                    dn_doc = _get_doc(dn)
                    for d_entry in dn_doc.get("distributions") or []:
                        if not isinstance(d_entry, Mapping):
                            continue
                        d_ref = str(d_entry.get("ref") or "").strip()
                        d_path = str(d_entry.get("path") or "").strip()
                        d_name = str(d_entry.get("title") or d_entry.get("name") or Path(d_ref or d_path or "datos").name).strip()
                        d_mt = str(d_entry.get("media_type") or "application/octet-stream").strip()
                        dedup_key = d_ref or f"{dn.get('node_key')}:{d_name}"
                        if dedup_key in seen_dist_urls:
                            continue
                        seen_dist_urls.add(dedup_key)
                        dl: dict[str, Any] = {
                            "@type": "DataDownload",
                            "additionalType": "dcat:Distribution",
                            "name": d_name,
                            "encodingFormat": d_mt,
                        }
                        if d_ref.startswith("https://"):
                            dl["contentUrl"] = d_ref
                        b_distributions_ld.append(dl)
                        if len(b_distributions_ld) >= 30:
                            break

        b_vars_ld: list[dict[str, Any]] = []
        seen_var_names: set[str] = set()
        for v_row in vars_by_bundle.get(slug, []):
            fname = str(v_row.get("field_name") or "").strip()
            if not fname or fname in seen_var_names:
                continue
            seen_var_names.add(fname)
            v_desc = _scrub_shell_copy(str(v_row.get("description") or v_row.get("title") or ""))
            b_vars_ld.append(
                {
                    "@type": "PropertyValue",
                    "name": fname,
                    **({"description": v_desc} if v_desc else {}),
                }
            )
            if len(b_vars_ld) >= 50:
                break

        b_ld: dict[str, Any] = {
            "@context": JSONLD_CONTEXT,
            "@type": "Dataset",
            "additionalType": ["dcat:Catalog", "dcat:DatasetSeries"],
            "@id": b_url,
            "url": b_url,
            "dct:identifier": slug,
            "name": b_title,
            "description": b_desc,
            "inLanguage": "es",
            "license": b_lic,
            "creator": b_creators,
            "spatialCoverage": {
                "@type": "Country",
                "name": "Bolivia",
            },
            "isPartOf": {"@type": "DataCatalog", "@id": root_url, "name": site_title},
            "includedInDataCatalog": {"@type": "DataCatalog", "@id": root_url, "name": site_title},
            "breadcrumb": {
                "@type": "BreadcrumbList",
                "itemListElement": [
                    {"@type": "ListItem", "position": 1, "name": "Inicio", "item": root_url},
                    {"@type": "ListItem", "position": 2, "name": "Catálogo", "item": f"{resolved_catalog_url}/catalogo"},
                    {"@type": "ListItem", "position": 3, "name": b_title, "item": b_url},
                ],
            },
        }
        if t_starts or t_ends:
            b_ld["temporalCoverage"] = f"{min(t_starts) if t_starts else '..'}/{max(t_ends) if t_ends else '..'}"
        if b_vars_ld:
            b_ld["variableMeasured"] = b_vars_ld
        if b_distributions_ld:
            b_ld["distribution"] = b_distributions_ld
        if b_datasets_ld:
            b_ld["hasPart"] = b_datasets_ld[:50]

        b_md_lines = [
            f"# {b_title}",
            "",
            f"> {b_desc}",
            "",
            f"- Identificador: `{slug}`",
            f"- URL canónica: {b_url}",
            f"- Licencia: {b_lic}",
            f"- Recursos: {len(b_nodes)}",
        ]
        if b_creators:
            b_md_lines.append(f"- Fuentes / Creadores: {', '.join(c['name'] for c in b_creators)}")
        if b.get("repo_url"):
            b_md_lines.append(f"- Repositorio: {b['repo_url']}")
        if b.get("dashboard_url"):
            b_md_lines.append(f"- Tablero web: {b['dashboard_url']}")
        if b_nodes:
            b_md_lines.extend(["", "## Recursos del Paquete", ""])
            for bn in sorted(b_nodes, key=lambda x: str(x.get("node_key") or "")):
                bn_title = _scrub_shell_copy(str(bn.get("title") or bn.get("node_key") or ""))
                bn_type = str(bn.get("okf_type") or "Concept")
                bn_route = canonical_node_route_path(bn)
                bn_sum = _scrub_shell_copy(str(bn.get("summary") or ""))
                suffix = f": {bn_sum}" if bn_sum else ""
                b_md_lines.append(f"- [{bn_title}]({resolved_catalog_url}{bn_route}.md) (`{bn_type}`){suffix}")

        bundle_body_html = _render_package_static_html(
            clean_base=clean_base,
            site_title=site_title,
            slug=slug,
            b_title=b_title,
            b_desc=b_desc,
            b_lic=b_lic,
            b_creators=b_creators,
            b_nodes=b_nodes,
            b_vars=vars_by_bundle.get(slug, []),
            overview_markdown=str(b.get("overview_markdown") or ""),
            temporal_coverage=b_ld.get("temporalCoverage"),
            dashboard_url=str(b.get("dashboard_url") or "").strip() or None,
            repo_url=str(b.get("repo_url") or "").strip() or None,
        )

        _write_route_shell(
            b_route,
            title=f"{b_title} | {site_title}",
            description=b_desc,
            jsonld=b_ld,
            sitemap_bucket="paquetes",
            markdown_content="\n".join(b_md_lines),
            body_html=bundle_body_html,
            citation_title=b_title,
            citation_authors=[c["name"] for c in b_creators if c.get("name")],
            citation_license_code=str(b.get("license") or "CC-BY-4.0"),
            citation_license_url=b_lic,
            citation_doi=str(b.get("doi") or "").strip() or None,
            citation_key_hint=slug,
        )

    # Detect duplicate concept titles within the same bundle to guarantee 100% unique <title> tags
    title_counts_per_bundle: dict[tuple[str, str], int] = {}
    for n in nodes:
        bs = str(n.get("bundle_slug") or "")
        nt = _scrub_shell_copy(str(n.get("title") or n.get("node_key") or ""))
        key = (bs, nt.lower())
        title_counts_per_bundle[key] = title_counts_per_bundle.get(key, 0) + 1

    # ── 3. All Markdown Concepts, Datasets & Precalculated Views ───────────────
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
        external_qid = str(wiki_meta.get("wikidata_qid") or "").strip() or None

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

        # Build clean Markdown mirror for this node
        node_md_lines = [
            f"# {raw_title}",
            "",
            f"> {n_desc}",
            "",
            f"- Identificador: `{nk}`",
            f"- Tipo: `{okf_type}`",
            f"- Paquete: [{b_title}]({b_url}.md)",
            f"- URL canónica: {n_url}",
            f"- Licencia: {n_lic}",
            f"- Cobertura territorial: {territorial_label}",
            f"- Fuentes: {', '.join(c['name'] for c in n_creators)}",
        ]
        t_start = str(n.get("temporal_start") or "").strip()
        t_end = str(n.get("temporal_end") or "").strip()
        if t_start or t_end:
            node_md_lines.append(f"- Cobertura temporal: {t_start or '..'} / {t_end or '..'}")

        md_body = str(doc.get("markdown_body") or "").strip()
        if md_body:
            node_md_lines.extend(["", md_body])

        node_type_label = _STATIC_ROLE_LABELS.get(okf_type, "Recurso")
        enc_node_slug = urllib.parse.quote(slug, safe="")
        node_body_excerpt = _markdown_to_safe_static_html(md_body[:2400], slug, clean_base, max_blocks=16) if md_body else ""
        node_creators_txt = ", ".join(c["name"] for c in n_creators if c.get("name"))
        node_body_html = (
            f"{_render_static_header(clean_base, site_title)}"
            f"{_render_static_breadcrumbs([('Inicio', f'{clean_base}/'), ('Catálogo', f'{clean_base}/catalogo'), (b_title, f'{clean_base}/paquetes/{enc_node_slug}'), (raw_title, None)])}"
            "<main><article>"
            f"<h1>{html.escape(raw_title, quote=False)}</h1>"
            f"<p>{html.escape(n_desc, quote=False)}</p>"
            "<dl>"
            f"<dt>Tipo de recurso</dt><dd>{html.escape(node_type_label, quote=False)}</dd>"
            f'<dt>Paquete</dt><dd><a href="{html.escape(f"{clean_base}/paquetes/{enc_node_slug}", quote=True)}">{html.escape(b_title, quote=False)}</a></dd>'
            f"<dt>Cobertura territorial</dt><dd>{html.escape(_scrub_shell_copy(territorial_label), quote=False)}</dd>"
            f"{f'<dt>Fuentes</dt><dd>{html.escape(node_creators_txt, quote=False)}</dd>' if node_creators_txt else ''}"
            f'<dt>Licencia</dt><dd><a href="{html.escape(n_lic, quote=True)}" rel="noopener noreferrer">{html.escape(n_lic, quote=False)}</a></dd>'
            f'<dt>Versión Markdown</dt><dd><a href="{html.escape(f"{clean_base}{n_route}.md", quote=True)}">Descargar en Markdown</a></dd>'
            "</dl>"
            f"{f'<section>{node_body_excerpt}</section>' if node_body_excerpt else ''}"
            "</article></main>"
            f"{_render_static_footer(clean_base, site_title)}"
        )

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
                    "additionalType": ["dcat:Dataset", "CreativeWork"],
                    "@id": f"{n_url}#indicator",
                    "identifier": nk,
                    "dct:identifier": nk,
                    "name": raw_title,
                    "description": n_desc,
                    "inLanguage": "es",
                    "isAccessibleForFree": True,
                    "license": n_lic,
                    "creator": n_creators,
                    "spatialCoverage": {
                        "@type": "Place",
                        "name": territorial_label,
                    },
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
                sitemap_bucket="graficas",
                markdown_content="\n".join(node_md_lines),
                body_html=node_body_html,
                citation_title=raw_title,
                citation_authors=[c["name"] for c in n_creators if c.get("name")],
                citation_license_code=str(b_row.get("license") or "CC-BY-4.0"),
                citation_license_url=n_lic,
                citation_doi=str(b_row.get("doi") or "").strip() or None,
                citation_key_hint=nk,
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
                "breadcrumb": {
                    "@type": "BreadcrumbList",
                    "itemListElement": [
                        {"@type": "ListItem", "position": 1, "name": "Inicio", "item": root_url},
                        {"@type": "ListItem", "position": 2, "name": "Catálogo", "item": f"{resolved_catalog_url}/catalogo"},
                        {"@type": "ListItem", "position": 3, "name": b_title, "item": b_url},
                        {"@type": "ListItem", "position": 4, "name": raw_title, "item": n_url},
                    ],
                },
            }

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
                node_md_lines.extend(["", "## Distribuciones", ""])
                for dl_item in dist_list_ld[:30]:
                    if dl_item.get("contentUrl"):
                        node_md_lines.append(
                            f"- [{dl_item['name']}]({dl_item['contentUrl']}) (`{dl_item['encodingFormat']}`)"
                        )
                    else:
                        node_md_lines.append(f"- {dl_item['name']} (`{dl_item['encodingFormat']}`)")

            _write_route_shell(
                n_route,
                title=f"{raw_title}{disambig} — {b_title} | {site_title}",
                description=n_desc,
                jsonld=ds_ld,
                og_type="article",
                sitemap_bucket="conceptos",
                markdown_content="\n".join(node_md_lines),
                body_html=node_body_html,
                citation_title=raw_title,
                citation_authors=[c["name"] for c in n_creators if c.get("name")],
                citation_license_code=str(b_row.get("license") or "CC-BY-4.0"),
                citation_license_url=n_lic,
                citation_doi=str(b_row.get("doi") or "").strip() or None,
                citation_key_hint=nk,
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
        if external_qid:
            ext_entity = f"https://www.wikidata.org/entity/{external_qid}"
            defined_term["sameAs"] = ext_entity
            defined_term["skos:exactMatch"] = ext_entity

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
            sitemap_bucket="conceptos",
            markdown_content="\n".join(node_md_lines),
            body_html=node_body_html,
            citation_title=raw_title,
            citation_authors=[c["name"] for c in n_creators if c.get("name")],
            citation_license_code=str(b_row.get("license") or "CC-BY-4.0"),
            citation_license_url=n_lic,
            citation_doi=str(b_row.get("doi") or "").strip() or None,
            citation_key_hint=nk,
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
        dept_md_lines = [
            f"# Departamento de {dept_name} (Código INE {dept_code})",
            "",
            f"> {dept_desc}",
            "",
            f"- Código oficial INE: `{dept_code}`",
            f"- Clasificador: [{dpa_bundle_title}]({dpa_bundle_url}.md)",
            f"- URL canónica: {dept_url}",
        ]
        if aliases:
            dept_md_lines.append(f"- Denominaciones alternativas: {', '.join(aliases)}")

        aliases_txt = ", ".join(aliases)
        dept_body_html = (
            f"{_render_static_header(clean_base, site_title)}"
            f"{_render_static_breadcrumbs([('Inicio', f'{clean_base}/'), (dpa_bundle_title, f'{clean_base}/paquetes/ine-dpa'), ('Departamentos', f'{clean_base}/paquetes/ine-dpa/departamentos'), (f'Departamento de {dept_name}', None)])}"
            "<main><article>"
            f"<h1>Departamento de {html.escape(dept_name, quote=False)} (Código INE {html.escape(dept_code, quote=False)})</h1>"
            f"<p>{html.escape(dept_desc, quote=False)}</p>"
            "<dl>"
            f"<dt>Código oficial INE</dt><dd>{html.escape(dept_code, quote=False)}</dd>"
            f'<dt>Clasificador</dt><dd><a href="{html.escape(f"{clean_base}/paquetes/ine-dpa", quote=True)}">{html.escape(dpa_bundle_title, quote=False)}</a></dd>'
            f"{f'<dt>Denominaciones alternativas</dt><dd>{html.escape(aliases_txt, quote=False)}</dd>' if aliases_txt else ''}"
            "</dl>"
            "</article></main>"
            f"{_render_static_footer(clean_base, site_title)}"
        )

        _write_route_shell(
            dept_route,
            title=dept_title,
            description=dept_desc,
            jsonld=dept_ld,
            og_type="article",
            sitemap_bucket="conceptos",
            markdown_content="\n".join(dept_md_lines),
            body_html=dept_body_html,
            citation_title=f"Departamento de {dept_name} (Código INE {dept_code})",
            citation_authors=["Instituto Nacional de Estadística (INE)", site_title],
            citation_license_code=str(dpa_bundle_row.get("license") or "CC-BY-4.0"),
            citation_license_url=_license_url_for_code(str(dpa_bundle_row.get("license") or "CC-BY-4.0")),
            citation_key_hint=f"ine_dpa_departamento_{dept_code}",
        )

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

    # ── 6. Segmented Sitemaps (sitemap_index.xml + sitemaps/*.xml) & legacy sitemap.xml ──
    sitemaps_dir = dist_dir / "sitemaps"
    sitemaps_dir.mkdir(parents=True, exist_ok=True)
    sitemap_index_entries: list[tuple[str, str | None]] = []
    for bucket_name in ("paginas", "paquetes", "graficas", "conceptos"):
        bucket_urls = sitemap_buckets[bucket_name]
        (sitemaps_dir / f"{bucket_name}.xml").write_text(_render_urlset_xml(bucket_urls), encoding="utf-8")
        sitemap_index_entries.append((f"{resolved_catalog_url}/sitemaps/{bucket_name}.xml", sitemap_lastmod))

    (dist_dir / "sitemap_index.xml").write_text(_render_sitemap_index_xml(sitemap_index_entries), encoding="utf-8")
    (dist_dir / "sitemap.xml").write_text(_render_urlset_xml(sitemap_urls), encoding="utf-8")

    # ── 7. Explicit AI & Search-Friendly robots.txt ───────────────────────────
    (dist_dir / "robots.txt").write_text(_build_robots_txt(resolved_catalog_url), encoding="utf-8")

    return {
        "shells_written": written_shells,
        "markdown_mirrors_written": written_md_mirrors,
        "sitemap_urls": len(sitemap_urls),
        "sitemaps": {k: len(v) for k, v in sitemap_buckets.items()},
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
