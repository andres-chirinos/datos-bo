"""Post-export catalog enrichment for BundleSummaryRow and DocItem.wiki_meta (Feature F6)."""

from __future__ import annotations

import hashlib
import json
import re
import subprocess
import urllib.parse
from collections.abc import Mapping
from pathlib import Path
from typing import Any

import yaml
from datos_bo.catalog import (
    _build_canonical_netloc,
    _is_safe_https_url,
    _parse_public_http_url,
)

SHA40_RE = re.compile(r"^[0-9a-f]{40}$")
_FILE_EXT_RE = re.compile(
    r"\.(?:html?|xhtml|php|aspx?|json|xml|txt|pdf|webp|png|jpe?g|svg)$",
    re.IGNORECASE,
)
_WIKIDATA_QID_RE = re.compile(
    r"(?:^|[\s/:#])(?:wd:|wikidata:|https?://(?:www\.)?wikidata\.org/(?:wiki|entity)/)(Q[1-9]\d*)\b",
    re.IGNORECASE,
)
_BARE_QID_RE = re.compile(r"^(?:wd:|wikidata:)?(Q[1-9]\d*)$", re.IGNORECASE)
_DOI_RE = re.compile(r"\b(10\.\d{4,9}/[-._;()/:A-Z0-9]+)", re.IGNORECASE)
_INLINE_FOOTNOTE_DEF_RE = re.compile(r"^\[\^([^\]]+)\]:\s*(.+)$")
_MD_LINK_RE = re.compile(r"\[([^\]]+)\]\((https?://[^)\s]+)\)")
_RAW_BBOX_OR_COORD_RE = re.compile(r"-\d+\.\d+|\bbbox\b", re.IGNORECASE)

CANONICAL_CONCEPT_GROUP_ORDER: tuple[str, ...] = (
    "Dataset",
    "View",
    "Concept",
    "Classification",
    "Crosswalk",
    "Variable",
    "Attested Computation",
    "Metric",
    "Rule",
    "Service",
)

DEFAULT_LOCAL_TO_EXPANDED: dict[str, str] = {
    "bcb-semanal": "bcb-data",
    "catalogo-ine": "ine-data",
    "anh-dispatch-reports": "bo-combustible",
    "geobolivia-geoserver": "geodatos",
    "delitos-fiscalia": "obscd",
    "universities-institutes": "ciencia",
    "air-quality": "air-quality-lapaz",
}
DEFAULT_EXPANDED_TO_LOCAL: dict[str, str] = {v: k for k, v in DEFAULT_LOCAL_TO_EXPANDED.items()}

OKF_TYPE_LABELS_ES: dict[str, str] = {
    "Dataset": "Conjunto de datos",
    "View": "Gráfica precalculada",
    "Concept": "Concepto de dominio",
    "Classification": "Clasificador oficial",
    "Crosswalk": "Pasarela de armonización",
    "Variable": "Variable estadística",
    "Attested Computation": "Cómputo verificado",
    "Computation": "Cómputo verificado",
    "Metric": "Indicador o métrica",
    "Rule": "Regla de calidad",
    "Service": "Servicio de datos",
    "API Endpoint": "Servicio o interfaz pública",
    "DataService": "Servicio de datos",
    "Attester": "Entidad verificadora",
}

PREDICATE_LABELS_ES: dict[str, str] = {
    "skos:exactMatch": "Equivalencia exacta",
    "skos:closeMatch": "Equivalencia aproximada",
    "skos:broader": "Concepto más amplio",
    "skos:narrower": "Concepto más específico",
    "skos:related": "Concepto relacionado",
    "skos:relatedMatch": "Correspondencia relacionada",
    "dct:conformsTo": "Conforme al clasificador o estándar",
    "owl:sameAs": "Misma entidad que",
    "schema:sameAs": "Misma entidad que",
}

LOGICAL_TYPE_ES: dict[str, str] = {
    "string": "Texto",
    "integer": "Entero",
    "int": "Entero",
    "bigint": "Entero largo",
    "number": "Numérico decimal",
    "float": "Numérico decimal",
    "double": "Numérico decimal",
    "decimal": "Numérico decimal",
    "numeric": "Numérico decimal",
    "boolean": "Booleano (sí/no)",
    "bool": "Booleano (sí/no)",
    "date": "Fecha",
    "datetime": "Fecha y hora",
    "timestamp": "Marca temporal",
    "year": "Año",
    "yearmonth": "Año y mes",
    "object": "Objeto estructurado",
    "array": "Lista de valores",
    "geojson": "Geometría geográfica",
}

ROLE_LABELS_ES: dict[str, str] = {
    "publisher": "Institución publicadora",
    "curator": "Curaduría técnica",
    "custodian": "Custodio oficial",
    "contributor": "Organización colaboradora",
    "author": "Autoría",
}

PERIODICITY_ES: dict[str, str] = {
    "P1D": "Diaria",
    "PT15M": "Cada 15 minutos",
    "PT1H": "Horaria",
    "P1W": "Semanal",
    "P7D": "Semanal",
    "P1M": "Mensual",
    "P3M": "Trimestral",
    "P6M": "Semestral",
    "P1Y": "Anual",
    "P10Y": "Decenal / censal",
    "IRREGULAR": "Actualización continua o por evento",
    "CONTINUOUS": "Continua",
    "DAILY": "Diaria",
    "WEEKLY": "Semanal",
    "MONTHLY": "Mensual",
    "QUARTERLY": "Trimestral",
    "ANNUAL": "Anual",
    "YEARLY": "Anual",
}

BOLIVIA_DEPT_COORDS: tuple[tuple[str, float, float], ...] = (
    ("Chuquisaca", -19.0332, -65.2627),
    ("La Paz", -16.5000, -68.1500),
    ("Cochabamba", -17.3895, -66.1568),
    ("Oruro", -17.9647, -67.1060),
    ("Potosí", -19.5836, -65.7531),
    ("Tarija", -21.5355, -64.7296),
    ("Santa Cruz", -17.7833, -63.1821),
    ("Beni", -14.8333, -64.9000),
    ("Pando", -11.0267, -68.7692),
)


def _is_safe_http_uri(uri: str) -> bool:
    parsed = urllib.parse.urlparse(uri)
    return parsed.scheme in ("http", "https") and bool(parsed.netloc) and parsed.username is None


_MD_FULL_LINK_RE = re.compile(r"\[([^\]]+)\]\(([^)\s]+)\)")
_BARE_HTTP_URL_RE = re.compile(r"https?://[^\s)>`\"']+")
_BOLIVIA_BBOX_ARRAY_RE = re.compile(
    r"\[\s*-6\d\.\d+\s*,\s*-[12]\d\.\d+\s*,\s*-5\d\.\d+\s*,\s*-(?:9|1\d)\.\d+\s*\]"
)

_LAYER1_REPLACEMENTS: tuple[tuple[re.Pattern[str], str], ...] = (
    (re.compile(r"\bCKAN-ODKN\b", re.IGNORECASE), "CKAN"),
    (re.compile(r"`?ckanext-odkn`?", re.IGNORECASE), "extensión CKAN"),
    (re.compile(r"\(\s*`?github\.com/andres-chirinos/odkn`?\s*\)", re.IGNORECASE), ""),
    (re.compile(r"\bdatos-bo\s+y\s+odkn\b", re.IGNORECASE), "datos-bo y su motor de validación"),
    (
        re.compile(r"Open\s+Data\s+Knowledge\s+Network\s*\(\s*ODKN[^)]*\)", re.IGNORECASE),
        "Red Abierta de Datos",
    ),
    (
        re.compile(r"Open\s+Knowledge\s+Format\s*\(\s*OKF[^)]*\)", re.IGNORECASE),
        "Formato de Conocimiento Abierto",
    ),
    (
        re.compile(
            r"(?:el\s+)?(?:est[aá]ndar|formato)\s+"
            r"(?:\*\*)?(?:ODKN|OKF)(?:\s*v?\d+(?:\.\d+)?(?:/v?\d+(?:\.\d+)?)?)?(?:\*\*)?"
            r"(?:\s*(?:[/y+]|sobre)\s*(?:\*\*)?(?:OKF|ODKN)(?:\s*v?\d+(?:\.\d+)?(?:/v?\d+(?:\.\d+)?)?)?(?:\*\*)?)?",
            re.IGNORECASE,
        ),
        "el estándar de datos abiertos",
    ),
    (
        re.compile(
            r"(?:\*\*)?(?:ODKN|OKF)\s*v?\d+(?:\.\d+)?(?:/v?\d+(?:\.\d+)?)?(?:\*\*)?"
            r"\s*(?:[/y+]|sobre)\s*"
            r"(?:\*\*)?(?:OKF|ODKN)\s*v?\d+(?:\.\d+)?(?:/v?\d+(?:\.\d+)?)?(?:\*\*)?"
            r"(?:\s*\(\s*OKF\s*v?\d+(?:\.\d+)?\s*\))?",
            re.IGNORECASE,
        ),
        "estándar de datos abiertos",
    ),
    (
        re.compile(
            r"(?:ODKN\s*v?\d+(?:\.\d+)?(?:/v?\d+(?:\.\d+)?)?\s*\(\s*OKF\s*v?\d+(?:\.\d+)?\s*\))"
            r"|\b(?:ODKN/OKF|OKF/ODKN)(?:\s*v?\d+(?:\.\d+)?)?\b",
            re.IGNORECASE,
        ),
        "estándar de datos abiertos",
    ),
    (
        re.compile(
            r"\s*[—–-]\s*Paquete\s+de\s+Conocimiento\s+ODKN(?:\s*\([^)]*\))?",
            re.IGNORECASE,
        ),
        "",
    ),
    (
        re.compile(
            r"\s*\(\s*(?:ODKN|OKF)(?:\s*v?\d+(?:\.\d+)?(?:/v?\d+(?:\.\d+)?)?)?\s*\)",
            re.IGNORECASE,
        ),
        "",
    ),
    (
        re.compile(
            r"\b(?:paquete|bundle)\s+ODKN(?:\s*v?\d+(?:\.\d+)?(?:/v?\d+(?:\.\d+)?)?)?\b",
            re.IGNORECASE,
        ),
        "paquete de datos abiertos",
    ),
    (
        re.compile(
            r"\bcat[aá]logo(?:\s+federado)?\s+ODKN(?:\s*v?\d+(?:\.\d+)?(?:/v?\d+(?:\.\d+)?)?)?\b",
            re.IGNORECASE,
        ),
        "catálogo de datos abiertos",
    ),
    (
        re.compile(
            r"\b(?:hub\s+federado)\s+ODKN(?:\s*v?\d+(?:\.\d+)?(?:/v?\d+(?:\.\d+)?)?)?\b",
            re.IGNORECASE,
        ),
        "catálogo federado de datos abiertos",
    ),
    (
        re.compile(r"\bODKN(?:\s*v?\d+(?:\.\d+)?(?:/v?\d+(?:\.\d+)?)?)?\b", re.IGNORECASE),
        "datos abiertos",
    ),
    (re.compile(r"\bOKF\s*v?\d+(?:\.\d+)?\b", re.IGNORECASE), "formato abierto"),
    (re.compile(r"\bx-odkn\b", re.IGNORECASE), "metadatos estructurados"),
    (
        re.compile(
            r"\b(?:atestaci[oó]n|sobre\s+criptogr[aá]fico|firma(?:\s+criptogr[aá]fica)?)\s+DSSE\b",
            re.IGNORECASE,
        ),
        "firma digital criptográfica",
    ),
    (re.compile(r"\bDSSE\b", re.IGNORECASE), "firma digital"),
    (re.compile(r"\bODRL\b", re.IGNORECASE), "política de acceso"),
    (re.compile(r"\bFIRST\s+TLP(?:\s+2\.0)?\b", re.IGNORECASE), "clasificación de difusión"),
    (re.compile(r"\bTLP\s*[:_-]\s*CLEAR\b", re.IGNORECASE), "acceso público abierto"),
    (re.compile(r"\bTLP\s*[:_-]\s*GREEN\b", re.IGNORECASE), "acceso comunitario"),
    (
        re.compile(r"\bTLP\s*[:_-]\s*AMBER(?:\+STRICT)?\b", re.IGNORECASE),
        "acceso institucional restringido",
    ),
    (re.compile(r"\bTLP\s*[:_-]\s*RED\b", re.IGNORECASE), "acceso confidencial"),
    (re.compile(r"\bL0\s*[–/-]\s*L3\b", re.IGNORECASE), "acceso público a restringido"),
    (
        re.compile(r"(?:[Nn]ivel(?:es)?(?:\s+Dataspace)?\s+)?\bL0\b"),
        "acceso público abierto",
    ),
    (
        re.compile(r"(?:[Nn]ivel(?:es)?(?:\s+Dataspace)?\s+)?\bL1\b"),
        "acceso comunitario",
    ),
    (
        re.compile(r"(?:[Nn]ivel(?:es)?(?:\s+Dataspace)?\s+)?\bL2\b"),
        "acceso institucional",
    ),
    (
        re.compile(r"(?:[Nn]ivel(?:es)?(?:\s+Dataspace)?\s+)?\bL3\b"),
        "acceso restringido",
    ),
    (re.compile(r"\b(?:drift_status|schema_drift)\b", re.IGNORECASE), "estado de verificación"),
    (re.compile(r"\btrust_tier\b", re.IGNORECASE), "nivel de confianza"),
    (re.compile(r"\bokf_type\b", re.IGNORECASE), "tipo de recurso"),
    (re.compile(r"\bbundle_slug\b", re.IGNORECASE), "identificador de paquete"),
    (re.compile(r"\bnode_key\b", re.IGNORECASE), "clave de concepto"),
    (re.compile(r"\boverview_markdown\b", re.IGNORECASE), "resumen descriptivo"),
    (re.compile(r"\bcolumna\s+`?bbox`?\b", re.IGNORECASE), "columna de extensión geográfica"),
    (_BOLIVIA_BBOX_ARRAY_RE, "extensión territorial de Bolivia"),
    (re.compile(r"\bbbox\b", re.IGNORECASE), "extensión geográfica"),
)


def _scrub_single_segment_es(seg: str) -> str:
    out = seg
    for rx, repl in _LAYER1_REPLACEMENTS:
        out = rx.sub(repl, out)
    out = re.sub(r"\(\s*\)", "", out)
    out = re.sub(r"[ \t]{2,}", " ", out)
    out = re.sub(r"\s+([,.;:)])", r"\1", out)
    return out


def _scrub_markdown_line_es(line: str) -> str:
    lead_ws_m = re.match(r"^([ \t]*)", line)
    lead_ws = lead_ws_m.group(1) if lead_ws_m else ""
    rest = line[len(lead_ws) :]
    slots: list[str] = []

    def _stash_md_link(m: re.Match[str]) -> str:
        lbl = m.group(1)
        target = m.group(2)
        unwrapped_lbl = lbl.strip().strip("`").strip()
        if unwrapped_lbl.startswith(("http://", "https://")):
            clean_lbl = "Enlace al catálogo web"
        elif unwrapped_lbl.startswith(("/.well-known/", "/odkn/")):
            clean_lbl = "Punto de servicio público"
        else:
            clean_lbl = _scrub_single_segment_es(lbl).strip() or "Recurso"
        idx = len(slots)
        slots.append(f"[{clean_lbl}]({target})")
        return f"\x00SLOT{idx}\x00"

    step1 = _MD_FULL_LINK_RE.sub(_stash_md_link, rest)

    def _stash_bare_url(m: re.Match[str]) -> str:
        u = m.group(0)
        if re.search(r"/odkn\b|-l[0-3]\b", u, re.IGNORECASE):
            parsed_u = urllib.parse.urlparse(u)
            host_lbl = parsed_u.hostname or "origen"
            idx = len(slots)
            slots.append(f"[Recurso en {host_lbl}]({u})")
            return f"\x00SLOT{idx}\x00"
        idx = len(slots)
        slots.append(u)
        return f"\x00SLOT{idx}\x00"

    step2 = _BARE_HTTP_URL_RE.sub(_stash_bare_url, step1)
    cleaned_rest = _scrub_single_segment_es(step2).rstrip()
    for idx, val in enumerate(slots):
        cleaned_rest = cleaned_rest.replace(f"\x00SLOT{idx}\x00", val)
    return f"{lead_ws}{cleaned_rest}" if cleaned_rest else ""


def scrub_layer1_text_es(text: str | None, *, is_markdown: bool = False) -> str:
    """Translate raw Layer-1 technical tokens to plain Spanish while preserving URLs and fenced code blocks."""
    raw = str(text or "")
    if not raw:
        return ""

    if not is_markdown:
        url_slots: list[str] = []

        def _stash_plain_url(m: re.Match[str]) -> str:
            idx = len(url_slots)
            url_slots.append(m.group(0))
            return f"\x00URL{idx}\x00"

        protected = _BARE_HTTP_URL_RE.sub(_stash_plain_url, raw)
        cleaned = _scrub_single_segment_es(protected).strip()
        for idx, u in enumerate(url_slots):
            cleaned = cleaned.replace(f"\x00URL{idx}\x00", u)
        return " ".join(cleaned.split()).strip()

    out_lines: list[str] = []
    in_fence = False
    for line in raw.splitlines():
        stripped = line.strip()
        if stripped.startswith(("```", "~~~")):
            in_fence = not in_fence
            out_lines.append(line)
            continue
        if in_fence:
            out_lines.append(line)
            continue
        out_lines.append(_scrub_markdown_line_es(line))

    return "\n".join(out_lines).strip()


def canonical_node_route_path(node: Mapping[str, Any]) -> str:
    """Return app-relative canonical route `/paquetes/<bundle>/<ruta>` (no base_path, no `.md`)."""
    slug = str(node.get("bundle_slug") or "").strip()
    raw_rel = str(node.get("rel_path") or "").strip()
    rel_no_md = re.sub(r"\.md$", "", raw_rel, flags=re.IGNORECASE).strip("/")
    if not rel_no_md:
        rel_no_md = str(node.get("concept_id") or "").strip("/")
    if str(node.get("okf_type") or "") == "View" and rel_no_md and not rel_no_md.startswith("views/"):
        rel_no_md = f"views/{rel_no_md}"
    enc_slug = urllib.parse.quote(slug, safe="")
    enc_parts = "/".join(
        urllib.parse.quote(p, safe="")
        for p in rel_no_md.split("/")
        if p and p not in (".", "..")
    )
    return f"/paquetes/{enc_slug}/{enc_parts}" if enc_parts else f"/paquetes/{enc_slug}"


_NON_DASHBOARD_HOSTS = frozenset(
    {"github.com", "www.github.com", "api.github.com", "raw.githubusercontent.com"}
)


def normalize_dashboard_url_https(raw_url: str | None) -> str | None:
    """Normalize a public dashboard URL to HTTPS (and www.andreschirinos.com when applicable)."""
    if not raw_url or not isinstance(raw_url, str):
        return None
    try:
        parsed = _parse_public_http_url(raw_url, allow_http=True)
    except ValueError:
        return None

    host = parsed.host
    if host in _NON_DASHBOARD_HOSTS:
        return None

    orig_scheme = parsed.scheme
    scheme = orig_scheme
    path = parsed.path or "/"
    if host in ("andreschirinos.com", "www.andreschirinos.com"):
        scheme = "https"
        host = "www.andreschirinos.com"
        last_seg = path.rsplit("/", 1)[-1]
        if path != "/" and not path.endswith("/") and not _FILE_EXT_RE.search(last_seg):
            path = f"{path}/"

    if scheme != "https":
        return None

    netloc = _build_canonical_netloc(host, parsed.port, scheme=scheme, orig_scheme=orig_scheme)
    candidate = urllib.parse.urlunsplit((scheme, netloc, path, parsed.query, ""))
    return candidate if _is_safe_https_url(candidate) else None


def _parse_frontmatter_and_body(path: Path) -> tuple[dict[str, Any], str]:
    if not path.is_file():
        return {}, ""
    text = path.read_text(encoding="utf-8", errors="replace")
    if not text.startswith("---"):
        return {}, text.strip()
    lines = text.splitlines()
    if not lines or lines[0].strip() != "---":
        return {}, text.strip()
    for idx in range(1, len(lines)):
        if lines[idx].strip() in ("---", "..."):
            try:
                parsed = yaml.safe_load("\n".join(lines[1:idx]))
            except yaml.YAMLError:
                parsed = {}
            fm = parsed if isinstance(parsed, dict) else {}
            body = "\n".join(lines[idx + 1 :]).strip()
            return fm, body
    return {}, text.strip()


def _resolve_local_git_head_sha(repo_root: Path) -> str | None:
    try:
        out = subprocess.check_output(
            ["git", "-C", str(repo_root), "rev-parse", "HEAD"],
            text=True,
            stderr=subprocess.DEVNULL,
        ).strip().lower()
    except (OSError, subprocess.SubprocessError):
        return None
    return out if SHA40_RE.fullmatch(out) else None


def _map_concept_group_role(node: Mapping[str, Any]) -> str:
    okf_type = str(node.get("okf_type") or "Concept").strip()
    odkn_cat = str(node.get("odkn_category") or "").strip().lower()
    if okf_type in ("Dataset", "View", "Concept", "Classification", "Crosswalk", "Variable", "Metric", "Rule"):
        return okf_type
    if okf_type in ("Attested Computation", "Computation"):
        return "Attested Computation"
    if okf_type in ("Service", "API Endpoint", "DataService") or odkn_cat == "service":
        return "Service"
    return "Concept"


def _format_bytes_es(num_bytes: float | None) -> str | None:
    if num_bytes is None:
        return None
    try:
        val = int(num_bytes)
    except (TypeError, ValueError):
        return None
    if val < 0:
        return None
    if val < 1024:
        return f"{val} bytes"
    if val < 1024 * 1024:
        return f"{val / 1024.0:.1f} KB"
    return f"{val / (1024.0 * 1024.0):.2f} MB"


def _human_format_label(media_type: str, target: str) -> str:
    mt = media_type.lower()
    tl = urllib.parse.urlparse(target).path.lower()
    if tl.endswith(".parquet") or "parquet" in mt:
        return "Parquet"
    if tl.endswith(".geojson") or "geo+json" in mt:
        return "GeoJSON"
    if tl.endswith(".csv") or "csv" in mt:
        return "CSV"
    if tl.endswith(".tsv") or "tab-separated" in mt:
        return "TSV"
    if tl.endswith((".xlsx", ".xls")) or "spreadsheet" in mt or "excel" in mt:
        return "Excel"
    if tl.endswith(".pdf") or "pdf" in mt:
        return "PDF"
    if tl.endswith(".zip") or "zip" in mt:
        return "ZIP"
    if tl.endswith((".ndjson", ".jsonl")) or "ndjson" in mt:
        return "NDJSON"
    if tl.endswith(".json") or "json" in mt:
        return "JSON"
    return "Datos"


def _human_contract_standard_es(std: str) -> str:
    s = std.strip().lower()
    if "datapackage" in s or "tableschema" in s:
        return "Esquema Tabular Frictionless"
    if "odcs" in s:
        return "Contrato Abierto de Datos"
    if "openapi" in s:
        return "Especificación de Servicio Web (OpenAPI)"
    if "jsonschema" in s:
        return "Esquema JSON"
    if "parquet" in s:
        return "Esquema Columnar Parquet"
    if "dcat" in s:
        return " Vocabulario de Catálogo de Datos (DCAT)".strip()
    return std or "Contrato de esquema"


def _human_license_es(raw_license: str | None) -> tuple[str, str | None]:
    lic = str(raw_license or "CC-BY-4.0").strip()
    up = lic.upper()
    if up in ("CC-BY-4.0", "CC BY 4.0"):
        return (
            "Creative Commons Atribución 4.0 Internacional (CC BY 4.0)",
            "https://creativecommons.org/licenses/by/4.0/",
        )
    if up in ("CC0-1.0", "CC0"):
        return (
            "Dominio Público Creative Commons (CC0 1.0)",
            "https://creativecommons.org/publicdomain/zero/1.0/",
        )
    if up in ("CC-BY-SA-4.0", "CC BY-SA 4.0"):
        return (
            "Creative Commons Atribución-CompartirIgual 4.0 (CC BY-SA 4.0)",
            "https://creativecommons.org/licenses/by-sa/4.0/",
        )
    if "MIT" in up:
        return ("Licencia Abierta MIT", "https://opensource.org/licenses/MIT")
    return (lic, None)


def _normalize_labels(doc_item: Mapping[str, Any], fm: Mapping[str, Any]) -> dict[str, Any]:
    raw_labels = doc_item.get("labels")
    if not isinstance(raw_labels, Mapping) or not raw_labels:
        xodkn = fm.get("x-odkn")
        if isinstance(xodkn, Mapping) and isinstance(xodkn.get("labels"), Mapping):
            raw_labels = xodkn["labels"]
        elif isinstance(fm.get("labels"), Mapping):
            raw_labels = fm["labels"]
        else:
            raw_labels = {}

    out: dict[str, Any] = {}
    raw_pref = raw_labels.get("pref_label") if "pref_label" in raw_labels else raw_labels.get("prefLabel")
    if isinstance(raw_pref, str) and raw_pref.strip():
        out["pref_label"] = raw_pref.strip()
    elif isinstance(raw_pref, Mapping):
        clean_pref = {
            str(k).strip(): str(v).strip()
            for k, v in raw_pref.items()
            if str(k).strip() and v is not None and str(v).strip()
        }
        if clean_pref:
            out["pref_label"] = clean_pref

    raw_alt = (
        raw_labels.get("alt_label")
        if "alt_label" in raw_labels
        else (raw_labels.get("altLabel") if "altLabel" in raw_labels else raw_labels.get("aliases"))
    )
    if isinstance(raw_alt, str) and raw_alt.strip():
        out["alt_label"] = [raw_alt.strip()]
    elif isinstance(raw_alt, list):
        seen: list[str] = []
        for item in raw_alt:
            if item is not None and str(item).strip():
                s = str(item).strip()
                if s not in seen:
                    seen.append(s)
        if seen:
            out["alt_label"] = seen
    elif isinstance(raw_alt, Mapping):
        clean_alt: dict[str, list[str]] = {}
        for k, v in raw_alt.items():
            lang = str(k).strip()
            if not lang:
                continue
            vals: list[str] = []
            if isinstance(v, str) and v.strip():
                vals.append(v.strip())
            elif isinstance(v, list):
                for x in v:
                    if x is not None and str(x).strip():
                        sx = str(x).strip()
                        if sx not in vals:
                            vals.append(sx)
            if vals:
                clean_alt[lang] = vals
        if clean_alt:
            out["alt_label"] = clean_alt

    return out


def _extract_qid_from_target(raw_target: str | None) -> str | None:
    text = str(raw_target or "").strip()
    if not text:
        return None
    m = _WIKIDATA_QID_RE.search(text)
    if m:
        return m.group(1).upper()
    if text.lower().startswith(("wd:q", "wikidata:q")):
        m2 = _BARE_QID_RE.fullmatch(text)
        if m2:
            return m2.group(1).upper()
    return None


def _extract_identity_wikidata_qid(
    out_edges: list[dict[str, Any]],
    fm: Mapping[str, Any],
) -> str | None:
    """Extract concept's own Wikidata Q-ID strictly from identity/equivalence predicates (never dct:spatial!)."""
    xodkn = fm.get("x-odkn")
    raw_rels = xodkn.get("relations") if isinstance(xodkn, Mapping) else None
    rel_list = [r for r in raw_rels if isinstance(r, Mapping)] if isinstance(raw_rels, list) else []

    # Priority 1: skos:exactMatch / owl:sameAs / schema:sameAs
    exact_preds = ("skos:exactmatch", "owl:sameas", "schema:sameas")
    for e in out_edges:
        pred = str(e.get("predicate") or "").strip().lower()
        if pred in exact_preds:
            qid = _extract_qid_from_target(str(e.get("target_iri") or e.get("target_node_key") or ""))
            if qid:
                return qid
    for r in rel_list:
        pred = str(r.get("predicate") or r.get("relation") or "").strip().lower()
        if pred in exact_preds:
            qid = _extract_qid_from_target(str(r.get("ref") or r.get("target") or r.get("iri") or ""))
            if qid:
                return qid

    # Priority 2: skos:closeMatch
    for e in out_edges:
        if str(e.get("predicate") or "").strip().lower() == "skos:closematch":
            qid = _extract_qid_from_target(str(e.get("target_iri") or e.get("target_node_key") or ""))
            if qid:
                return qid
    for r in rel_list:
        if str(r.get("predicate") or r.get("relation") or "").strip().lower() == "skos:closematch":
            qid = _extract_qid_from_target(str(r.get("ref") or r.get("target") or r.get("iri") or ""))
            if qid:
                return qid

    # Priority 3: explicit x-datos-bo.wikidata_qid or top-level wikidata_qid
    xdb = fm.get("x-datos-bo")
    for cand in (
        xdb.get("wikidata_qid") if isinstance(xdb, Mapping) else None,
        fm.get("wikidata_qid"),
    ):
        if isinstance(cand, str) and cand.strip():
            m = _BARE_QID_RE.fullmatch(cand.strip())
            if m:
                return m.group(1).upper()
    return None


def _extract_clean_doi(*texts: str | None) -> str | None:
    for t in texts:
        if not t:
            continue
        m = _DOI_RE.search(str(t))
        if m:
            return m.group(1).rstrip(".,);]")
    return None


def _extract_sources(
    node: Mapping[str, Any],
    doc_item: Mapping[str, Any],
    fm: Mapping[str, Any],
    nodes_by_bundle_and_rel: Mapping[tuple[str, str], Mapping[str, Any]],
) -> list[dict[str, str]]:
    slug = str(node.get("bundle_slug") or "")
    is_restricted = (
        node.get("access_tier_hint") in ("L2", "L3") or node.get("access_rights") == "NON_PUBLIC"
    )
    sources_by_id: dict[str, dict[str, str]] = {}
    order: list[str] = []

    raw_sources = fm.get("sources")
    if isinstance(raw_sources, list):
        for entry in raw_sources:
            if not isinstance(entry, Mapping):
                continue
            sid = str(entry.get("id") or "").strip()
            if not sid:
                continue
            item: dict[str, str] = {"id": sid}
            title = str(entry.get("title") or entry.get("label") or entry.get("name") or "").strip()
            if title:
                item["title"] = title

            raw_res = str(entry.get("resource") or "").strip()
            if raw_res and not is_restricted:
                clean_rel = raw_res.lstrip("/")
                if clean_rel.lower().endswith(".md"):
                    target_node = nodes_by_bundle_and_rel.get((slug, clean_rel))
                    if target_node is not None and not (
                        target_node.get("access_tier_hint") in ("L2", "L3")
                        or target_node.get("access_rights") == "NON_PUBLIC"
                    ):
                        item["resource"] = raw_res
                else:
                    item["resource"] = raw_res

            raw_url = str(entry.get("url") or entry.get("uri") or entry.get("ref") or "").strip()
            if raw_url and _is_safe_http_uri(raw_url):
                item["url"] = raw_url

            doi = _extract_clean_doi(str(entry.get("doi") or ""), raw_url, title)
            if doi:
                item["doi"] = doi
                if "url" not in item:
                    item["url"] = f"https://doi.org/{doi}"

            if sid not in sources_by_id:
                order.append(sid)
            sources_by_id[sid] = item

    # Scan markdown_body outside fenced code blocks for `[^id]: ...` definitions
    body = str(doc_item.get("markdown_body") or "")
    in_fence = False
    for line in body.splitlines():
        stripped = line.strip()
        if stripped.startswith(("```", "~~~")):
            in_fence = not in_fence
            continue
        if in_fence:
            continue
        m = _INLINE_FOOTNOTE_DEF_RE.match(stripped)
        if not m:
            continue
        fn_id = m.group(1).strip()
        raw_def = m.group(2).strip()
        if not fn_id or not raw_def:
            continue
        found_url: str | None = None
        link_match = _MD_LINK_RE.search(raw_def)
        if link_match and _is_safe_http_uri(link_match.group(2)):
            found_url = link_match.group(2)
        else:
            url_tok = re.search(r"(https?://[^\s)>]+)", raw_def)
            if url_tok and _is_safe_http_uri(url_tok.group(1).rstrip(".,;")):
                found_url = url_tok.group(1).rstrip(".,;")
        clean_text = _MD_LINK_RE.sub(r"\1", raw_def).strip()
        doi = _extract_clean_doi(raw_def)

        if fn_id in sources_by_id:
            existing = sources_by_id[fn_id]
            if "title" not in existing and clean_text:
                existing["title"] = clean_text
            if "url" not in existing and found_url:
                existing["url"] = found_url
            if "doi" not in existing and doi:
                existing["doi"] = doi
                if "url" not in existing:
                    existing["url"] = f"https://doi.org/{doi}"
        else:
            new_src: dict[str, str] = {"id": fn_id, "title": clean_text}
            if found_url:
                new_src["url"] = found_url
            if doi:
                new_src["doi"] = doi
                if "url" not in new_src:
                    new_src["url"] = f"https://doi.org/{doi}"
            order.append(fn_id)
            sources_by_id[fn_id] = new_src

    return [sources_by_id[sid] for sid in order]


def _derive_territorial_label(
    node: Mapping[str, Any],
    fm: Mapping[str, Any],
    *,
    out_edges: list[dict[str, Any]],
    vars_by_owner: Mapping[str, list[dict[str, Any]]],
    vars_by_var_node: Mapping[str, list[dict[str, Any]]],
    view_previews_items: Mapping[str, Mapping[str, Any]],
    obs_muni_by_dataset: Mapping[str, tuple[int, str | None]],
    obs_dept_by_dataset: Mapping[str, tuple[int, str | None]],
    bundles_with_dept_cls: set[str],
) -> str:
    nk = str(node.get("node_key") or "")
    slug = str(node.get("bundle_slug") or "")

    xdb = fm.get("x-datos-bo")
    if isinstance(xdb, Mapping):
        explicit = str(xdb.get("territorial_label") or "").strip()
        if explicit and not _RAW_BBOX_OR_COORD_RE.search(explicit):
            return explicit

    if slug == "datos-abiertos-lapaz":
        return "Municipal · La Paz"

    edge_targets = {str(e.get("target_node_key") or "") for e in out_edges if e.get("target_node_key")}
    if nk == "ine-dpa:municipios" or "ine-dpa:municipios" in edge_targets:
        return "Municipal · 339 municipios"
    if nk == "ine-dpa:provincias" or "ine-dpa:provincias" in edge_targets:
        return "Provincial · 113 provincias"
    if nk == "ine-dpa:departamentos" or "ine-dpa:departamentos" in edge_targets:
        return "Nacional · 9 departamentos"

    linked_cls: set[str] = set()
    for v in vars_by_owner.get(nk, []):
        if v.get("classification_node_key"):
            linked_cls.add(str(v["classification_node_key"]))
    for v in vars_by_var_node.get(nk, []):
        if v.get("classification_node_key"):
            linked_cls.add(str(v["classification_node_key"]))
    if str(node.get("okf_type") or "") == "View":
        vp = view_previews_items.get(nk) or {}
        if vp.get("classification"):
            linked_cls.add(str(vp["classification"]))
        if vp.get("map_level") == "municipio":
            linked_cls.add("ine-dpa:municipios")
        elif vp.get("map_level") == "departamento":
            linked_cls.add("ine-dpa:departamentos")
        for sk in vp.get("source_node_keys") or []:
            for v in vars_by_owner.get(str(sk), []):
                if v.get("classification_node_key"):
                    linked_cls.add(str(v["classification_node_key"]))

    muni_cls_markers = {"ine-dpa:municipios", "obscd:classifications/dim_municipios"}
    dept_cls_markers = {
        "ine-dpa:departamentos",
        "ciencia:classifications/bolivia-departments",
        "inmobiliaria-bo:classifications/departamentos",
        "obscd:classifications/dim_territorios",
        "seprec-data:classifications/departamentos-seprec",
        "obs-organo-judicial:classifications/departamentos_judiciales",
    }

    if (linked_cls & muni_cls_markers) or (slug == "snis" and node.get("okf_type") == "Dataset"):
        obs_m, single_m_name = obs_muni_by_dataset.get(nk, (0, None))
        if obs_m == 1 and single_m_name:
            lbl = f"Municipal · {single_m_name}"
        elif 2 <= obs_m < 339:
            lbl = f"Municipal · {obs_m} municipios"
        else:
            lbl = "Municipal · 339 municipios"
        return lbl

    if "ine-dpa:provincias" in linked_cls:
        return "Provincial · 113 provincias"

    if (linked_cls & dept_cls_markers) or any("departament" in c for c in linked_cls):
        obs_d, single_d_name = obs_dept_by_dataset.get(nk, (0, None))
        if obs_d == 1 and single_d_name:
            lbl = f"Departamental · {single_d_name}"
        elif 2 <= obs_d <= 8:
            lbl = f"Departamental · {obs_d} departamentos"
        else:
            lbl = "Nacional · 9 departamentos"
        return lbl

    bw = node.get("bbox_west")
    bs = node.get("bbox_south")
    be = node.get("bbox_east")
    bn = node.get("bbox_north")
    if all(isinstance(v, int | float) for v in (bw, bs, be, bn)):
        fw, fs, fe, fn = float(bw), float(bs), float(be), float(bn)
        if fw <= -67.0 and fe >= -59.0 and fs <= -21.0 and fn >= -11.5:
            return "Nacional · 9 departamentos" if slug in bundles_with_dept_cls else "Nacional · Bolivia"
        clat = 0.5 * (fs + fn)
        clon = 0.5 * (fw + fe)
        nearest_dept = min(
            BOLIVIA_DEPT_COORDS,
            key=lambda item: (item[1] - clat) ** 2 + (item[2] - clon) ** 2,
        )[0]
        return f"Departamental · {nearest_dept}"

    if slug in bundles_with_dept_cls and node.get("okf_type") in ("Dataset", "View"):
        return "Nacional · 9 departamentos"
    return "Nacional · Bolivia"


def _build_statements(
    *,
    node: Mapping[str, Any],
    doc_item: Mapping[str, Any],
    fm: Mapping[str, Any],
    bundle_row: Mapping[str, Any],
    bundle_dir: Path | None,
    nodes_by_key: Mapping[str, Mapping[str, Any]],
    out_edges: list[dict[str, Any]],
    vars_by_var_node: Mapping[str, list[dict[str, Any]]],
    attributions_by_node: Mapping[str, Any],
    view_previews_items: Mapping[str, Mapping[str, Any]],
    wikidata_qid: str | None,
    territorial_label: str,
    sources: list[dict[str, str]],
    loader: Any | None,
) -> dict[str, list[dict[str, Any]]]:
    nk = str(node.get("node_key") or "")
    okf_type = str(node.get("okf_type") or "Concept")
    is_restricted = (
        node.get("access_tier_hint") in ("L2", "L3") or node.get("access_rights") == "NON_PUBLIC"
    )
    bundle_title = str(bundle_row.get("title") or node.get("bundle_slug") or "")
    bundle_base_uri = str(bundle_row.get("base_uri") or "").strip()
    bundle_did = str(bundle_row.get("did") or "").strip()
    concept_id = str(node.get("concept_id") or "").strip("/")

    semantic: list[dict[str, Any]] = []
    distributions: list[dict[str, Any]] = []
    schema_contracts: list[dict[str, Any]] = []
    provenance_governance: list[dict[str, Any]] = []

    # ── Box 1: semantic ────────────────────────────────────────────────────────
    canon_uri = f"{bundle_base_uri.rstrip('/')}/{concept_id}" if (bundle_base_uri and concept_id) else nk
    id_quals = [
        {"label": "Paquete", "value": bundle_title},
        {"label": "Tipo de recurso", "value": OKF_TYPE_LABELS_ES.get(okf_type, okf_type)},
    ]
    if bundle_did:
        id_quals.append({"label": "Identificador descentralizado", "value": bundle_did})
    semantic.append(
        {
            "property_id": "dct:identifier",
            "property_label": "Identificador canónico",
            "value": canon_uri,
            "value_label": nk,
            "href": canonical_node_route_path(node),
            "node_key": nk,
            "qualifiers": id_quals,
        }
    )

    seen_sem: set[tuple[str, str]] = set()
    for e in out_edges:
        pred = str(e.get("predicate") or "").strip()
        if not pred or pred in ("prov:wasDerivedFrom", "prov:used", "dct:spatial"):
            continue
        tgt_nk = str(e.get("target_node_key") or "").strip()
        tgt_iri = str(e.get("target_iri") or "").strip()
        dedup_key = (pred, tgt_nk or tgt_iri)
        if not dedup_key[1] or dedup_key in seen_sem:
            continue
        seen_sem.add(dedup_key)
        prop_lbl = PREDICATE_LABELS_ES.get(pred, "Relación semántica")

        if tgt_nk and tgt_nk in nodes_by_key:
            tgt_node = nodes_by_key[tgt_nk]
            semantic.append(
                {
                    "property_id": pred,
                    "property_label": prop_lbl,
                    "value": tgt_nk,
                    "value_label": str(tgt_node.get("title") or tgt_nk),
                    "href": canonical_node_route_path(tgt_node),
                    "node_key": tgt_nk,
                    "qualifiers": [{"label": "Paquete destino", "value": str(tgt_node.get("bundle_slug") or "")}],
                }
            )
        elif tgt_iri:
            qid = _extract_qid_from_target(tgt_iri)
            expanded_iri = f"https://www.wikidata.org/entity/{qid}" if qid else tgt_iri
            raw_lbl = str(e.get("target_label") or "").strip()
            if qid:
                v_lbl = f"{raw_lbl} ({qid})" if (raw_lbl and qid not in raw_lbl) else (raw_lbl or f"Entidad Wikidata ({qid})")
            else:
                v_lbl = raw_lbl or tgt_iri
            stmt: dict[str, Any] = {
                "property_id": pred,
                "property_label": prop_lbl,
                "value": expanded_iri,
                "value_label": v_lbl,
            }
            if _is_safe_http_uri(expanded_iri):
                stmt["href"] = expanded_iri
            if qid:
                stmt["qid"] = qid
            semantic.append(stmt)

    # Include un-exported external CURIE relations from frontmatter x-odkn.relations
    xodkn = fm.get("x-odkn")
    raw_rels = xodkn.get("relations") if isinstance(xodkn, Mapping) else None
    if isinstance(raw_rels, list):
        for r in raw_rels:
            if not isinstance(r, Mapping):
                continue
            pred = str(r.get("predicate") or r.get("relation") or "").strip()
            ref_val = str(r.get("ref") or r.get("target") or r.get("iri") or "").strip()
            if not pred or not ref_val or pred in ("prov:wasDerivedFrom", "prov:used", "dct:spatial"):
                continue
            qid = _extract_qid_from_target(ref_val)
            expanded_iri = f"https://www.wikidata.org/entity/{qid}" if qid else ref_val
            if (pred, ref_val) in seen_sem or (pred, expanded_iri) in seen_sem:
                continue
            seen_sem.add((pred, expanded_iri))
            raw_lbl = str(r.get("title") or r.get("label") or "").strip()
            v_lbl = (
                f"{raw_lbl} ({qid})"
                if (qid and raw_lbl and qid not in raw_lbl)
                else (f"Entidad Wikidata ({qid})" if qid else (raw_lbl or ref_val))
            )
            stmt = {
                "property_id": pred,
                "property_label": PREDICATE_LABELS_ES.get(pred, "Relación semántica"),
                "value": expanded_iri,
                "value_label": v_lbl,
            }
            if _is_safe_http_uri(expanded_iri):
                stmt["href"] = expanded_iri
            if qid:
                stmt["qid"] = qid
            semantic.append(stmt)

    if wikidata_qid and not any(s.get("qid") == wikidata_qid for s in semantic):
        wd_url = f"https://www.wikidata.org/entity/{wikidata_qid}"
        semantic.append(
            {
                "property_id": "skos:exactMatch",
                "property_label": "Entidad en Wikidata",
                "value": wd_url,
                "value_label": f"Wikidata ({wikidata_qid})",
                "href": wd_url,
                "qid": wikidata_qid,
            }
        )

    if okf_type == "Crosswalk" and not is_restricted and loader is not None:
        cw_rows, _ = loader.load_rows(dict(node), allow_non_truncated_preview=True)
        if cw_rows:
            cards = sorted(
                {str(r.get("cardinality") or "").strip() for r in cw_rows if str(r.get("cardinality") or "").strip()}
            ) or ["1:1"]
            vfs = [str(r.get("valid_from") or "").strip() for r in cw_rows if str(r.get("valid_from") or "").strip()]
            vts = [str(r.get("valid_to") or "").strip() for r in cw_rows if str(r.get("valid_to") or "").strip()]
            rules = sorted(
                {str(r.get("rule_ref") or "").strip() for r in cw_rows if str(r.get("rule_ref") or "").strip()}
            )
            min_vf = min(vfs) if vfs else "origen"
            max_vt = max(vts) if vts else "actualidad"
            cw_quals = [
                {"label": "Cardinalidad", "value": ", ".join(cards)},
                {"label": "Vigencia", "value": f"[{min_vf}, {max_vt})"},
                {"label": "Pares verificados", "value": str(len(cw_rows))},
            ]
            if rules:
                cw_quals.append({"label": "Regla documental", "value": ", ".join(rules)})
            semantic.append(
                {
                    "property_id": "xkos:correspondence",
                    "property_label": "Alcance de equivalencias (pasarela)",
                    "value": ",".join(cards),
                    "value_label": f"Cardinalidad {', '.join(cards)} · {len(cw_rows)} correspondencias",
                    "qualifiers": cw_quals,
                }
            )

    for w in doc_item.get("inline_crosswalk_warnings") or []:
        if not isinstance(w, Mapping):
            continue
        cw_nk = str(w.get("crosswalk_node_key") or "").strip()
        if not cw_nk:
            continue
        cw_title = str(w.get("title") or cw_nk)
        non_bij = [str(c) for c in (w.get("non_bijective_cardinalities") or []) if c]
        vf = str(w.get("valid_from") or "").strip() or "origen"
        vt = str(w.get("valid_to") or "").strip() or "actualidad"
        cw_stmt: dict[str, Any] = {
            "property_id": "xkos:correspondence",
            "property_label": "Pasarela de armonización aplicable",
            "value": cw_nk,
            "value_label": cw_title,
            "node_key": cw_nk,
            "qualifiers": [
                {"label": "Clasificador", "value": str(w.get("classification_node_key") or "—")},
                {"label": "Cardinalidad", "value": ", ".join(non_bij) if non_bij else "1:1"},
                {"label": "Vigencia", "value": f"[{vf}, {vt})"},
            ],
        }
        if cw_nk in nodes_by_key:
            cw_stmt["href"] = canonical_node_route_path(nodes_by_key[cw_nk])
        semantic.append(cw_stmt)

    # ── Box 2: distributions ───────────────────────────────────────────────────
    obs_prof = doc_item.get("observed_profile")
    obs_dists = (
        [od for od in (obs_prof.get("distributions") or []) if isinstance(od, Mapping)]
        if isinstance(obs_prof, Mapping)
        else []
    )
    for d in doc_item.get("distributions") or []:
        if not isinstance(d, Mapping):
            continue
        raw_ref = str(d.get("ref") or "").strip()
        raw_path = str(d.get("path") or "").strip()
        raw_target = raw_ref or raw_path
        mt = str(d.get("media_type") or "").strip()
        matched_obs = next(
            (
                od
                for od in obs_dists
                if (raw_target and str(od.get("target_ref") or "") == raw_target)
                or (d.get("sha256") and str(od.get("target_sha256") or "") == str(d.get("sha256")))
            ),
            None,
        )
        inner_obs = (
            matched_obs.get("observed_profile")
            if isinstance(matched_obs, Mapping) and isinstance(matched_obs.get("observed_profile"), Mapping)
            else {}
        )
        byte_size = d.get("byte_size") or inner_obs.get("byte_size")
        if byte_size is None and raw_path and bundle_dir is not None:
            rel_p = Path(str(node.get("rel_path") or "dataset.md"))
            cand = (bundle_dir / rel_p.parent / raw_path).resolve()
            if not cand.is_file():
                cand = (bundle_dir / raw_path.lstrip("/")).resolve()
            if bundle_dir.resolve() in (cand, *cand.parents) and cand.is_file():
                byte_size = cand.stat().st_size

        sha256 = str(d.get("sha256") or (matched_obs or {}).get("target_sha256") or "").strip() or None
        fmt_lbl = _human_format_label(mt, raw_target)
        fallback_name = Path(urllib.parse.urlparse(raw_target).path).name if raw_target else "recurso"
        disp_name = str(d.get("title") or d.get("name") or fallback_name or "recurso").strip()

        quals: list[dict[str, str]] = []
        if mt:
            quals.append({"label": "Tipo MIME", "value": mt})
        size_lbl = _format_bytes_es(byte_size)
        if size_lbl:
            quals.append({"label": "Tamaño", "value": size_lbl})
        if sha256:
            quals.append({"label": "Suma de verificación SHA-256", "value": sha256})
        access_mode = (
            "Acceso restringido (solo metadatos)"
            if is_restricted
            else ("Descarga directa HTTPS" if raw_ref.startswith("https://") else "Archivo empaquetado en repositorio")
        )
        quals.append({"label": "Modo de acceso", "value": access_mode})

        href = raw_ref if (raw_ref and _is_safe_http_uri(raw_ref) and not is_restricted) else None
        dist_stmt: dict[str, Any] = {
            "property_id": "dcat:distribution",
            "property_label": "Archivo o distribución de datos",
            "value": raw_target or disp_name,
            "value_label": f"{disp_name} ({fmt_lbl})",
            "qualifiers": quals,
        }
        if href:
            dist_stmt["href"] = href
        if href or sha256:
            ref_obj: dict[str, str] = {"label": disp_name}
            if href:
                ref_obj["url"] = href
            if sha256:
                ref_obj["sha256"] = sha256
            dist_stmt["references"] = [ref_obj]
        distributions.append(dist_stmt)

    if not distributions:
        raw_res = str(fm.get("resource") or "").strip()
        if raw_res and _is_safe_http_uri(raw_res) and not is_restricted:
            distributions.append(
                {
                    "property_id": "dcat:endpointURL",
                    "property_label": "Punto de acceso del servicio",
                    "value": raw_res,
                    "value_label": raw_res,
                    "href": raw_res,
                }
            )

    # ── Box 3: schema_contracts ────────────────────────────────────────────────
    for c in doc_item.get("contracts") or []:
        if not isinstance(c, Mapping):
            continue
        c_path = str(c.get("path") or c.get("ref") or "datapackage.yaml").strip()
        std = str(c.get("standard") or "datapackage/2.0").strip()
        c_sha = str(c.get("sha256") or "").strip() or None
        c_quals = [{"label": "Estándar técnico", "value": std}]
        if c_sha:
            c_quals.append({"label": "Suma de verificación SHA-256", "value": c_sha})
        c_stmt: dict[str, Any] = {
            "property_id": "dct:conformsTo",
            "property_label": "Contrato técnico de esquema",
            "value": c_path,
            "value_label": f"{c_path} ({_human_contract_standard_es(std)})",
            "qualifiers": c_quals,
        }
        if c_sha:
            c_stmt["references"] = [{"label": c_path, "sha256": c_sha}]
        schema_contracts.append(c_stmt)

    raw_res_fm = str(fm.get("resource") or "").strip()
    if okf_type == "Variable" and "#" in raw_res_fm:
        frag = raw_res_fm.split("#", 1)[1].strip()
        schema_contracts.append(
            {
                "property_id": "odkn:contractBinding",
                "property_label": "Campo vinculado en contrato",
                "value": raw_res_fm,
                "value_label": frag or raw_res_fm,
                "qualifiers": [{"label": "Referencia de contrato", "value": raw_res_fm}],
            }
        )

    combined_vars: list[Mapping[str, Any]] = []
    seen_var_fields: set[tuple[str, str]] = set()
    for v in [*(doc_item.get("inline_variables") or []), *(vars_by_var_node.get(nk, []))]:
        if not isinstance(v, Mapping) or not v.get("field_name"):
            continue
        v_key = (str(v.get("resource_name") or ""), str(v.get("field_name") or ""))
        if v_key in seen_var_fields:
            continue
        seen_var_fields.add(v_key)
        combined_vars.append(v)

    for v in combined_vars:
        fname = str(v["field_name"]).strip()
        ftype = str(v.get("field_type") or "string").strip().lower()
        ftype_es = LOGICAL_TYPE_ES.get(ftype, ftype or "Texto")
        vtitle = str(v.get("title") or "").strip()
        vdesc = str(v.get("description") or "").strip()
        res_name = str(v.get("resource_name") or "").strip()
        cls_nk = str(v.get("classification_node_key") or "").strip()
        var_nk = str(v.get("variable_node_key") or "").strip()
        owner_nk = str(v.get("owner_node_key") or "").strip()

        if okf_type == "Variable":
            linked_nk = cls_nk or (owner_nk if owner_nk != nk else "")
        else:
            linked_nk = (var_nk if var_nk and var_nk != nk else "") or cls_nk

        if fname.lower() == "bbox" and (not vtitle or vtitle.lower() == "bbox"):
            v_lbl = f"Extensión geográfica ({ftype_es})"
        else:
            v_lbl = (
                f"{fname} — {vtitle}"
                if (vtitle and vtitle.lower() != fname.lower())
                else f"{fname} ({ftype_es})"
            )
        v_quals = [
            {"label": "Tipo de dato", "value": ftype_es},
            {"label": "Requerido", "value": "Obligatorio" if v.get("required") else "Opcional"},
        ]
        if res_name:
            v_quals.append({"label": "Tabla o recurso", "value": res_name})
        if cls_nk:
            cls_title = str((nodes_by_key.get(cls_nk) or {}).get("title") or cls_nk)
            v_quals.append({"label": "Clasificador oficial", "value": f"{cls_title} ({cls_nk})"})
        if vdesc:
            v_quals.append({"label": "Descripción", "value": vdesc})

        v_stmt: dict[str, Any] = {
            "property_id": "odkn:variable",
            "property_label": "Variable medida",
            "value": fname,
            "value_label": v_lbl,
            "qualifiers": v_quals,
        }
        if linked_nk and linked_nk in nodes_by_key:
            v_stmt["node_key"] = linked_nk
            v_stmt["href"] = canonical_node_route_path(nodes_by_key[linked_nk])
        schema_contracts.append(v_stmt)

    for r in doc_item.get("inline_rules") or []:
        if not isinstance(r, Mapping):
            continue
        r_nk = str(r.get("rule_node_key") or "").strip()
        if not r_nk:
            continue
        r_stmt: dict[str, Any] = {
            "property_id": "odkn:validationRule",
            "property_label": "Regla de validación aplicada",
            "value": r_nk,
            "value_label": str(r.get("title") or r_nk),
            "node_key": r_nk,
        }
        if r_nk in nodes_by_key:
            r_stmt["href"] = canonical_node_route_path(nodes_by_key[r_nk])
        schema_contracts.append(r_stmt)

    # ── Box 4: provenance_governance ───────────────────────────────────────────
    node_attr_entry = attributions_by_node.get(nk) or {}
    for attr in node_attr_entry.get("attributions") or []:
        if not isinstance(attr, Mapping) or not attr.get("name"):
            continue
        aname = str(attr["name"]).strip()
        arole = str(attr.get("role") or "contributor").strip().lower()
        if arole == "publisher":
            p_id, p_lbl = "dct:publisher", "Institución fuente"
        elif arole == "curator":
            p_id, p_lbl = "dct:contributor", "Curaduría técnica"
        elif arole == "custodian":
            p_id, p_lbl = "dcat:contactPoint", "Custodio de datos"
        else:
            p_id, p_lbl = "dct:creator", "Organización colaboradora"
        a_stmt: dict[str, Any] = {
            "property_id": p_id,
            "property_label": p_lbl,
            "value": aname,
            "value_label": aname,
            "qualifiers": [{"label": "Rol", "value": ROLE_LABELS_ES.get(arole, arole)}],
        }
        auri = str(attr.get("uri") or "").strip()
        if auri and _is_safe_http_uri(auri):
            a_stmt["href"] = auri
        provenance_governance.append(a_stmt)

    # Operational lineage (prov:wasDerivedFrom / prov:used + View SQL source_node_keys)
    seen_prov: set[str] = set()
    for e in out_edges:
        pred = str(e.get("predicate") or "").strip()
        if pred not in ("prov:wasDerivedFrom", "prov:used"):
            continue
        tgt_nk = str(e.get("target_node_key") or "").strip()
        tgt_iri = str(e.get("target_iri") or "").strip()
        key = tgt_nk or tgt_iri
        if not key or key in seen_prov:
            continue
        seen_prov.add(key)
        p_lbl = "Fuente de origen (linaje)" if pred == "prov:wasDerivedFrom" else "Insumo utilizado"
        if tgt_nk and tgt_nk in nodes_by_key:
            tnode = nodes_by_key[tgt_nk]
            provenance_governance.append(
                {
                    "property_id": pred,
                    "property_label": p_lbl,
                    "value": tgt_nk,
                    "value_label": str(tnode.get("title") or tgt_nk),
                    "href": canonical_node_route_path(tnode),
                    "node_key": tgt_nk,
                }
            )
        elif tgt_iri:
            raw_prov_lbl = str(e.get("target_label") or "").strip()
            if raw_prov_lbl:
                prov_val_lbl = scrub_layer1_text_es(raw_prov_lbl)
            else:
                parsed_tgt = urllib.parse.urlparse(tgt_iri)
                if parsed_tgt.hostname and re.search(
                    r"\b(?:odkn|dsse|odrl|bbox|l[0-3])\b|tlp:",
                    tgt_iri,
                    re.IGNORECASE,
                ):
                    prov_val_lbl = f"Recurso origen en {parsed_tgt.hostname}"
                else:
                    prov_val_lbl = tgt_iri
            p_stmt: dict[str, Any] = {
                "property_id": pred,
                "property_label": p_lbl,
                "value": tgt_iri,
                "value_label": prov_val_lbl,
            }
            if _is_safe_http_uri(tgt_iri):
                p_stmt["href"] = tgt_iri
            provenance_governance.append(p_stmt)

    if okf_type == "View":
        vp = view_previews_items.get(nk) or {}
        for sk in vp.get("source_node_keys") or []:
            sk_str = str(sk).strip()
            if sk_str and sk_str not in seen_prov and sk_str in nodes_by_key:
                seen_prov.add(sk_str)
                tnode = nodes_by_key[sk_str]
                provenance_governance.append(
                    {
                        "property_id": "prov:wasDerivedFrom",
                        "property_label": "Fuente de origen (linaje)",
                        "value": sk_str,
                        "value_label": str(tnode.get("title") or sk_str),
                        "href": canonical_node_route_path(tnode),
                        "node_key": sk_str,
                    }
                )

    t_start = str(node.get("temporal_start") or "").strip()
    t_end = str(node.get("temporal_end") or "").strip()
    per = str(node.get("periodicity") or "").strip()
    if t_start or t_end or per:
        per_es = PERIODICITY_ES.get(per.upper(), per) if per else ""
        if t_start or t_end:
            v_lbl = f"{t_start or 'inicio'} – {t_end or 'actualidad'}"
        else:
            v_lbl = f"Actualización {per_es.lower()}"
        t_quals: list[dict[str, str]] = []
        if per_es:
            t_quals.append({"label": "Periodicidad", "value": per_es})
        if per and per != per_es:
            t_quals.append({"label": "Código ISO-8601", "value": per})
        provenance_governance.append(
            {
                "property_id": "dct:temporal",
                "property_label": "Cobertura temporal",
                "value": f"{t_start}/{t_end}" if (t_start or t_end) else per,
                "value_label": v_lbl,
                "qualifiers": t_quals,
            }
        )

    has_q750 = any(
        str(e.get("predicate") or "") == "dct:spatial"
        and _extract_qid_from_target(str(e.get("target_iri") or "")) == "Q750"
        for e in out_edges
    )
    sp_quals: list[dict[str, str]] = []
    bw, bs, be, bn = (
        node.get("bbox_west"),
        node.get("bbox_south"),
        node.get("bbox_east"),
        node.get("bbox_north"),
    )
    if all(isinstance(v, int | float) for v in (bw, bs, be, bn)):
        sp_quals.append(
            {
                "label": "Coordenadas límite (Oeste, Sur, Este, Norte)",
                "value": f"[{bw}, {bs}, {be}, {bn}]",
            }
        )
        sp_quals.append({"label": "Sistema geodésico", "value": "WGS 84 (EPSG:4326)"})
    sp_stmt: dict[str, Any] = {
        "property_id": "dct:spatial",
        "property_label": "Cobertura territorial",
        "value": "Q750" if has_q750 else territorial_label,
        "value_label": territorial_label,
    }
    if sp_quals:
        sp_stmt["qualifiers"] = sp_quals
    if has_q750:
        sp_stmt["qid"] = "Q750"
        sp_stmt["href"] = "https://www.wikidata.org/entity/Q750"
    provenance_governance.append(sp_stmt)

    # Quality & observed vs declared profile
    drift_raw = str(node.get("drift_status") or "unknown").strip().lower()
    total_obs_rows: int | None = None
    for od in obs_dists:
        inner = od.get("observed_profile")
        if isinstance(inner, Mapping) and isinstance(inner.get("row_count"), int):
            total_obs_rows = (total_obs_rows or 0) + int(inner["row_count"])
    if drift_raw == "ok":
        q_lbl = (
            f"Verificado sin desviaciones · {total_obs_rows:,} filas observadas".replace(",", ".")
            if total_obs_rows is not None
            else "Esquema y sumas verificados sin desviaciones"
        )
    elif drift_raw == "drifted":
        q_lbl = "Desviación detectada frente al contrato declarado"
    elif drift_raw == "network_error":
        q_lbl = "Origen remoto no disponible durante el perfilado"
    elif drift_raw == "skipped_deprecated":
        q_lbl = "Corte histórico archivado"
    else:
        q_lbl = "Metadatos declarados (sin perfilado local)"
    q_quals = [
        {"label": "Variables declaradas", "value": str(len(combined_vars))},
        {"label": "Contratos declarados", "value": str(len(doc_item.get("contracts") or []))},
        {"label": "Código técnico de perfilado", "value": drift_raw},
    ]
    if isinstance(obs_prof, Mapping) and obs_prof.get("checked_at"):
        q_quals.append({"label": "Fecha de perfilado", "value": str(obs_prof["checked_at"])})
    provenance_governance.append(
        {
            "property_id": "dqv:hasQualityMeasurement",
            "property_label": "Estado de calidad y perfilado",
            "value": drift_raw,
            "value_label": q_lbl,
            "qualifiers": q_quals,
        }
    )

    # Digital signatures & verification
    crypto_verified = bool(node.get("crypto_verified")) or bool(doc_item.get("attributions"))
    trust_tier = str(node.get("trust_tier") or "discovery").strip()
    crypto_tier = str(node.get("crypto_tier") or "none").strip()
    if crypto_verified:
        ver_lbl = "Verificado con firma digital criptográfica"
    elif trust_tier in ("human-reviewed", "institutional"):
        ver_lbl = "Revisado documentalmente por curador humano"
    else:
        ver_lbl = "Validación estructural automática"
    ver_quals = [
        {"label": "Nivel de revisión", "value": trust_tier},
        {"label": "Verificación criptográfica", "value": crypto_tier},
    ]
    signer = str(node.get("primary_signer_subject") or "").strip()
    if signer:
        ver_quals.append({"label": "Firmante", "value": signer})
    if crypto_verified:
        ver_quals.append({"label": "Mecanismo", "value": "Ed25519 · Sobre criptográfico DSSE"})
    provenance_governance.append(
        {
            "property_id": "sec:proof",
            "property_label": "Estado de verificación",
            "value": "verified" if crypto_verified else trust_tier,
            "value_label": ver_lbl,
            "qualifiers": ver_quals,
        }
    )

    # Access rights & public sharing (clean Layer-1 value_label, technical codes in qualifiers)
    tier = str(node.get("access_tier_hint") or "L0").strip().upper()
    rights = str(node.get("access_rights") or "PUBLIC").strip().upper()
    tlp = str(node.get("tlp") or "TLP:CLEAR").strip().upper()
    llm_ok = bool(node.get("allow_external_llm_context", True))
    if tier == "L3" or (rights == "NON_PUBLIC" and tier != "L2"):
        acc_lbl = "Ficha pública de metadatos (acceso restringido)"
    elif tier == "L2":
        acc_lbl = "Ficha pública de metadatos (acceso institucional bajo autorización)"
    elif tier == "L1" or rights == "RESTRICTED":
        acc_lbl = "Acceso comunitario con registro"
    elif tlp == "TLP:GREEN":
        acc_lbl = "Datos públicos abiertos (difusión comunitaria)"
    else:
        acc_lbl = "Datos públicos abiertos"
    acc_quals = [
        {"label": "Consulta por asistentes de IA", "value": "Permitido" if llm_ok else "No permitido"},
        {"label": "Clasificación técnica", "value": f"{tier} · {rights} · {tlp}"},
    ]
    if node.get("has_odrl_policy") and node.get("policy_sha256"):
        acc_quals.append({"label": "Política formal (SHA-256)", "value": str(node["policy_sha256"])})
    provenance_governance.append(
        {
            "property_id": "dct:accessRights",
            "property_label": "Condiciones de acceso",
            "value": f"{tier}:{rights}:{tlp}",
            "value_label": acc_lbl,
            "qualifiers": acc_quals,
        }
    )

    # License
    raw_lic = str(fm.get("license") or bundle_row.get("license") or ("CC-BY-4.0" if rights == "PUBLIC" else "")).strip()
    if raw_lic:
        lic_lbl, lic_href = _human_license_es(raw_lic)
        lic_stmt: dict[str, Any] = {
            "property_id": "dct:license",
            "property_label": "Licencia de reutilización",
            "value": raw_lic,
            "value_label": lic_lbl,
        }
        if lic_href:
            lic_stmt["href"] = lic_href
        provenance_governance.append(lic_stmt)

    # Documentary references (sources[] / footnotes / DOIs)
    for src in sources:
        src_title = str(src.get("title") or src.get("resource") or src["id"]).strip()
        src_stmt: dict[str, Any] = {
            "property_id": "dct:source",
            "property_label": "Fuente documental",
            "value": str(src.get("doi") or src.get("url") or src.get("resource") or src["id"]),
            "value_label": src_title,
            "qualifiers": [{"label": "Nota al pie", "value": f"[^{src['id']}]"}],
        }
        if src.get("doi"):
            src_stmt["qualifiers"].append({"label": "DOI", "value": src["doi"]})
        if src.get("url") and _is_safe_http_uri(src["url"]):
            src_stmt["href"] = src["url"]
            src_stmt["references"] = [{"label": src_title, "url": src["url"]}]
        provenance_governance.append(src_stmt)

    for box_list in (semantic, distributions, schema_contracts, provenance_governance):
        for st_obj in box_list:
            if isinstance(st_obj.get("property_label"), str):
                st_obj["property_label"] = scrub_layer1_text_es(st_obj["property_label"])
            if isinstance(st_obj.get("value_label"), str):
                val_lbl_str = st_obj["value_label"]
                if val_lbl_str.startswith(("http://", "https://")) and re.search(
                    r"\b(?:odkn|dsse|odrl|bbox|l[0-3])\b|tlp:",
                    val_lbl_str,
                    re.IGNORECASE,
                ):
                    p_host = urllib.parse.urlparse(val_lbl_str).hostname or "origen externo"
                    st_obj["value_label"] = f"Recurso externo en {p_host}"
                else:
                    st_obj["value_label"] = scrub_layer1_text_es(val_lbl_str)

    return {
        "semantic": semantic,
        "distributions": distributions,
        "schema_contracts": schema_contracts,
        "provenance_governance": provenance_governance,
    }


def enrich_bundles_and_docs(
    export_dir: Path,
    *,
    bundle_dirs_by_slug: Mapping[str, Path],
    bundles_cfg: Mapping[str, Any],
    portal_config: Mapping[str, Any],
    attributions_index: Mapping[str, Any],
    join_graph: Mapping[str, Any] | None = None,
    view_previews: Mapping[str, Any] | None = None,
    loader: Any | None = None,
    local_head_sha: str | None = None,
    repo_root: Path | None = None,
) -> dict[str, Any]:
    """Enrich tables/bundle_summaries.ndjson and all packs/docs-*.json shards, updating catalog_manifest.json hashes."""
    manifest_path = export_dir / "catalog_manifest.json"
    manifest: dict[str, Any] = (
        json.loads(manifest_path.read_text(encoding="utf-8")) if manifest_path.is_file() else {}
    )
    manifest_bundles_by_slug = {
        str(b.get("bundle_slug") or ""): b
        for b in (manifest.get("bundles") or [])
        if isinstance(b, Mapping) and b.get("bundle_slug")
    }

    bundles_table_path = export_dir / "tables" / "bundle_summaries.ndjson"
    nodes_table_path = export_dir / "tables" / "catalog_nodes.ndjson"
    edges_table_path = export_dir / "tables" / "catalog_edges.ndjson"
    vars_table_path = export_dir / "tables" / "catalog_variables.ndjson"

    def _read_ndjson(path: Path) -> list[dict[str, Any]]:
        if not path.is_file():
            return []
        return [
            json.loads(line)
            for line in path.read_text(encoding="utf-8").splitlines()
            if line.strip()
        ]

    bundle_rows = _read_ndjson(bundles_table_path)
    nodes = _read_ndjson(nodes_table_path)
    edges = _read_ndjson(edges_table_path)
    variables = _read_ndjson(vars_table_path)

    resolved_root = repo_root or Path(__file__).resolve().parents[1]
    resolved_head_sha = local_head_sha or _resolve_local_git_head_sha(resolved_root)

    ext_by_id: dict[str, Mapping[str, Any]] = {}
    for ext in bundles_cfg.get("external") or []:
        if isinstance(ext, Mapping) and ext.get("id"):
            ext_by_id[str(ext["id"]).strip()] = ext

    local_cfg_by_slug: dict[str, Mapping[str, Any]] = {}
    raw_local_cfg = bundles_cfg.get("local")
    if isinstance(raw_local_cfg, Mapping):
        for k, v in raw_local_cfg.items():
            if isinstance(v, Mapping):
                local_cfg_by_slug[str(k).strip()] = v

    env_dash_by_slug: dict[str, Mapping[str, Any]] = {}
    for d in portal_config.get("environment_dashboards") or []:
        if isinstance(d, Mapping) and d.get("bundle_slug"):
            bslug = str(d["bundle_slug"]).strip()
            if bslug and bslug not in env_dash_by_slug:
                env_dash_by_slug[bslug] = d

    compiled_slugs = {str(r.get("bundle_slug") or "") for r in bundle_rows if r.get("bundle_slug")}
    nodes_by_bundle: dict[str, list[dict[str, Any]]] = {}
    nodes_by_key: dict[str, dict[str, Any]] = {}
    nodes_by_bundle_and_rel: dict[tuple[str, str], dict[str, Any]] = {}
    for n in nodes:
        nk = str(n.get("node_key") or "")
        bs = str(n.get("bundle_slug") or "")
        rel = str(n.get("rel_path") or "").lstrip("/")
        if nk:
            nodes_by_key[nk] = n
        if bs:
            nodes_by_bundle.setdefault(bs, []).append(n)
        if bs and rel:
            nodes_by_bundle_and_rel[(bs, rel)] = n

    portal_repo = re.sub(
        r"\.git$",
        "",
        str(portal_config.get("repository_url") or "https://github.com/andres-chirinos/datos-bo").strip(),
    ).rstrip("/")

    # ── 0. Scrub Layer-1 human title & summary on catalog_nodes.ndjson ─────────
    for n in nodes:
        if isinstance(n.get("title"), str):
            n["title"] = scrub_layer1_text_es(n["title"])
        if isinstance(n.get("summary"), str):
            n["summary"] = scrub_layer1_text_es(n["summary"])

    if nodes:
        nodes_ndjson_bytes = (
            "\n".join(
                json.dumps(n, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
                for n in nodes
            )
            + "\n"
        ).encode("utf-8")
        nodes_table_path.write_bytes(nodes_ndjson_bytes)
        if isinstance(manifest.get("tables"), dict) and isinstance(
            manifest["tables"].get("catalog_nodes"), dict
        ):
            manifest["tables"]["catalog_nodes"]["sha256"] = hashlib.sha256(nodes_ndjson_bytes).hexdigest()
            manifest["tables"]["catalog_nodes"]["rows"] = len(nodes)

    # ── 1. Enrich BundleSummaryRow ─────────────────────────────────────────────
    bundle_rows_by_slug: dict[str, dict[str, Any]] = {}
    for row in bundle_rows:
        slug = str(row.get("bundle_slug") or "").strip()
        bdir = bundle_dirs_by_slug.get(slug)
        idx_fm, idx_body = _parse_frontmatter_and_body(bdir / "index.md") if bdir else ({}, "")
        idx_xdb = idx_fm.get("x-datos-bo") if isinstance(idx_fm.get("x-datos-bo"), Mapping) else {}
        ext_meta = ext_by_id.get(slug)
        loc_meta = local_cfg_by_slug.get(slug) or {}
        env_dash = env_dash_by_slug.get(slug) or {}

        # node_count parity alongside concept_count (PROJECT.md § Interface Contracts)
        concept_cnt = (
            int(row["concept_count"])
            if isinstance(row.get("concept_count"), int)
            else len(nodes_by_bundle.get(slug, []))
        )
        row["concept_count"] = concept_cnt
        row["node_count"] = concept_cnt

        # Clean Layer-1 human title & description (preferring clean bundles.yaml title on external bundles)
        preferred_ext_title = str(ext_meta.get("title") or "").strip() if ext_meta is not None else ""
        raw_btitle = preferred_ext_title or str(row.get("title") or slug).strip()
        row["title"] = scrub_layer1_text_es(raw_btitle) or slug
        row["description"] = scrub_layer1_text_es(str(row.get("description") or ""))

        # license
        lic = str(idx_fm.get("license") or row.get("license") or "").strip()
        if not lic and str(row.get("exported_tlp_ceiling") or "") == "TLP:CLEAR":
            lic = "CC-BY-4.0"
        row["license"] = lic or None

        # overview_markdown (strip YAML frontmatter, inherit manifest anti-oracle scrubbing, scrub Layer-1 jargon)
        mf_b = manifest_bundles_by_slug.get(slug)
        mf_ov = mf_b.get("overview_markdown") if isinstance(mf_b, Mapping) else None
        if isinstance(mf_ov, str) and mf_ov.strip():
            overview = mf_ov.strip()
        else:
            overview = idx_body
        if overview.startswith("---"):
            # Extra safety strip in case manifest overview contained raw frontmatter
            lines = overview.splitlines()
            for i in range(1, len(lines)):
                if lines[i].strip() in ("---", "..."):
                    overview = "\n".join(lines[i + 1 :]).strip()
                    break
        clean_overview = scrub_layer1_text_es(overview, is_markdown=True)
        row["overview_markdown"] = clean_overview
        if isinstance(mf_b, dict):
            mf_b["title"] = row["title"]
            if "overview_markdown" in mf_b:
                mf_b["overview_markdown"] = clean_overview

        # repo_url & commit_sha
        if ext_meta is not None:
            raw_repo = re.sub(r"\.git$", "", str(ext_meta.get("repo") or "").strip()).rstrip("/")
            row["repo_url"] = raw_repo if _is_safe_https_url(raw_repo) else None
            ext_sha = str(ext_meta.get("sha") or "").strip().lower()
            row["commit_sha"] = ext_sha if SHA40_RE.fullmatch(ext_sha) else None
        else:
            loc_repo = re.sub(r"\.git$", "", str(loc_meta.get("repo_url") or "").strip()).rstrip("/")
            if loc_repo and _is_safe_https_url(loc_repo):
                row["repo_url"] = loc_repo
            elif bdir is not None and _is_safe_https_url(portal_repo):
                row["repo_url"] = f"{portal_repo}/tree/main/knowledge/bundles/{bdir.name}"
            else:
                row["repo_url"] = None
            row_sha = str(row.get("git_main_sha") or "").strip().lower()
            row["commit_sha"] = row_sha if SHA40_RE.fullmatch(row_sha) else resolved_head_sha

        # dashboard_url, dashboard_title, dashboard_preview
        raw_dash_url = (
            (ext_meta.get("dashboard_url") if ext_meta else None)
            or loc_meta.get("dashboard_url")
            or idx_xdb.get("dashboard_url")
            or env_dash.get("dashboard_url")
        )
        dash_url = normalize_dashboard_url_https(str(raw_dash_url or ""))
        row["dashboard_url"] = dash_url
        if dash_url:
            raw_dtitle = (
                (ext_meta.get("dashboard_title") if ext_meta else None)
                or loc_meta.get("dashboard_title")
                or idx_xdb.get("dashboard_title")
                or env_dash.get("title")
            )
            row["dashboard_title"] = scrub_layer1_text_es(str(raw_dtitle).strip()) if raw_dtitle else None
            raw_dprev = (
                (ext_meta.get("dashboard_preview") if ext_meta else None)
                or loc_meta.get("dashboard_preview")
                or idx_xdb.get("dashboard_preview")
                or env_dash.get("preview_image")
            )
            clean_prev = re.sub(r"^\.?/+", "", str(raw_dprev or "").strip())
            row["dashboard_preview"] = clean_prev or None
        else:
            row["dashboard_title"] = None
            row["dashboard_preview"] = None

        # expanded_bundle_slug & related_bundle_slug (strictly guarded by compiled_slugs!)
        cand_exp = str(
            (ext_meta.get("expanded_bundle_slug") if ext_meta else None)
            or loc_meta.get("expanded_bundle_slug")
            or idx_xdb.get("expanded_bundle_slug")
            or DEFAULT_LOCAL_TO_EXPANDED.get(slug)
            or ""
        ).strip()
        row["expanded_bundle_slug"] = cand_exp if (cand_exp and cand_exp != slug and cand_exp in compiled_slugs) else None

        cand_rel = str(
            (ext_meta.get("related_bundle_slug") if ext_meta else None)
            or loc_meta.get("related_bundle_slug")
            or idx_xdb.get("related_bundle_slug")
            or cand_exp
            or DEFAULT_EXPANDED_TO_LOCAL.get(slug)
            or ""
        ).strip()
        row["related_bundle_slug"] = cand_rel if (cand_rel and cand_rel != slug and cand_rel in compiled_slugs) else None

        # concept_groups ordered by CANONICAL_CONCEPT_GROUP_ORDER
        grouped_buckets: dict[str, list[dict[str, Any]]] = {g: [] for g in CANONICAL_CONCEPT_GROUP_ORDER}
        for n in nodes_by_bundle.get(slug, []):
            role = _map_concept_group_role(n)
            raw_rel = str(n.get("rel_path") or "").strip()
            rel_no_md = re.sub(r"\.md$", "", raw_rel, flags=re.IGNORECASE).lstrip("/")
            if not rel_no_md:
                rel_no_md = str(n.get("concept_id") or "").lstrip("/")
            grouped_buckets[role].append(
                {
                    "node_key": str(n.get("node_key") or ""),
                    "relative_path": rel_no_md,
                    "title": scrub_layer1_text_es(str(n.get("title") or n.get("node_key") or "")),
                    "okf_type": str(n.get("okf_type") or "Concept"),
                    "summary": scrub_layer1_text_es(str(n.get("summary") or "")),
                }
            )
        concept_groups: dict[str, list[dict[str, Any]]] = {}
        for g in CANONICAL_CONCEPT_GROUP_ORDER:
            items = grouped_buckets[g]
            if items:
                items.sort(key=lambda it: (it["title"].lower(), it["relative_path"]))
                concept_groups[g] = items
        row["concept_groups"] = concept_groups
        bundle_rows_by_slug[slug] = row

    if bundle_rows:
        ndjson_bytes = (
            "\n".join(
                json.dumps(r, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
                for r in bundle_rows
            )
            + "\n"
        ).encode("utf-8")
        bundles_table_path.write_bytes(ndjson_bytes)
        lite_rows = [{k: v for k, v in r.items() if k != "concept_groups"} for r in bundle_rows]
        lite_bytes = (
            "\n".join(
                json.dumps(r, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
                for r in lite_rows
            )
            + "\n"
        ).encode("utf-8")
        bundles_lite_path = export_dir / "tables" / "bundle_summaries_lite.ndjson"
        bundles_lite_path.write_bytes(lite_bytes)
        if isinstance(manifest.get("tables"), dict):
            if isinstance(manifest["tables"].get("bundle_summaries"), dict):
                manifest["tables"]["bundle_summaries"]["sha256"] = hashlib.sha256(ndjson_bytes).hexdigest()
                manifest["tables"]["bundle_summaries"]["rows"] = len(bundle_rows)
            manifest["tables"]["bundle_summaries_lite"] = {
                "ndjson": "tables/bundle_summaries_lite.ndjson",
                "rows": len(lite_rows),
                "sha256": hashlib.sha256(lite_bytes).hexdigest(),
            }

    # ── 2. Pre-index edges, variables, and observed territorial counts for DocItem.wiki_meta ──
    edges_by_source: dict[str, list[dict[str, Any]]] = {}
    for e in edges:
        edges_by_source.setdefault(str(e.get("source_node_key") or ""), []).append(e)

    vars_by_owner: dict[str, list[dict[str, Any]]] = {}
    vars_by_var_node: dict[str, list[dict[str, Any]]] = {}
    bundles_with_dept_cls: set[str] = set()
    for v in variables:
        owner = str(v.get("owner_node_key") or "")
        vnk = str(v.get("variable_node_key") or "")
        ck = str(v.get("classification_node_key") or "")
        if owner:
            vars_by_owner.setdefault(owner, []).append(v)
            if ck == "ine-dpa:departamentos" and ":" in owner:
                bundles_with_dept_cls.add(owner.split(":", 1)[0])
        if vnk:
            vars_by_var_node.setdefault(vnk, []).append(v)

    def _compute_observed_counts(cls_key: str) -> dict[str, tuple[int, str | None]]:
        if not isinstance(join_graph, Mapping):
            return {}
        cls_obj = (join_graph.get("classifications") or {}).get(cls_key)
        if not isinstance(cls_obj, Mapping):
            return {}
        ds_entity_names: dict[str, list[str]] = {}
        for c in cls_obj.get("concepts") or []:
            if not isinstance(c, Mapping):
                continue
            cname = str(c.get("canonical_name") or c.get("label") or c.get("code") or "").strip()
            for p in c.get("present_in") or []:
                if isinstance(p, Mapping) and p.get("coverage_mode") == "observed" and p.get("node_key"):
                    ds_entity_names.setdefault(str(p["node_key"]), []).append(cname)
        return {
            dk: (len(names), names[0] if len(names) == 1 else None)
            for dk, names in ds_entity_names.items()
        }

    obs_muni_by_dataset = _compute_observed_counts("ine-dpa:municipios")
    obs_dept_by_dataset = _compute_observed_counts("ine-dpa:departamentos")
    view_previews_items = (
        view_previews.get("items")
        if isinstance(view_previews, Mapping) and isinstance(view_previews.get("items"), Mapping)
        else {}
    )
    attributions_by_node = (
        attributions_index.get("by_node")
        if isinstance(attributions_index, Mapping) and isinstance(attributions_index.get("by_node"), Mapping)
        else {}
    )

    # Collect all doc pack shards from manifest["packs"]["docs"] (or fallback glob in synthetic tests)
    manifest_doc_entries: list[dict[str, Any]] = []
    if isinstance(manifest.get("packs"), Mapping) and isinstance(manifest["packs"].get("docs"), list):
        manifest_doc_entries = [e for e in manifest["packs"]["docs"] if isinstance(e, dict) and e.get("path")]

    pack_paths_to_entry: list[tuple[Path, dict[str, Any] | None]] = []
    if manifest_doc_entries:
        for entry in manifest_doc_entries:
            p = export_dir / str(entry["path"])
            if p.is_file():
                pack_paths_to_entry.append((p, entry))
    elif (export_dir / "packs").is_dir():
        for p in sorted((export_dir / "packs").glob("docs-*.json")):
            pack_paths_to_entry.append((p, None))

    enriched_docs_count = 0
    doc_labels_index: dict[str, list[str]] = {}
    for pack_file, mf_entry in pack_paths_to_entry:
        pack_data = json.loads(pack_file.read_text(encoding="utf-8"))
        items = pack_data.get("items")
        if not isinstance(items, dict):
            continue
        for nk, doc_item in items.items():
            if not isinstance(doc_item, dict):
                continue
            node = nodes_by_key.get(nk) or {
                "node_key": nk,
                "bundle_slug": nk.split(":", 1)[0] if ":" in nk else "",
                "concept_id": nk.split(":", 1)[1] if ":" in nk else nk,
                "okf_type": "Concept",
            }
            slug = str(node.get("bundle_slug") or "")
            bdir = bundle_dirs_by_slug.get(slug)
            rel_path = str(node.get("rel_path") or "").lstrip("/")
            fm: dict[str, Any] = {}
            if bdir is not None and rel_path:
                src_md = (bdir / rel_path).resolve()
                if bdir.resolve() in (src_md, *src_md.parents) and src_md.is_file():
                    fm, _ = _parse_frontmatter_and_body(src_md)

            out_edges = edges_by_source.get(nk, [])
            labels = _normalize_labels(doc_item, fm)
            wikidata_qid = _extract_identity_wikidata_qid(out_edges, fm)
            sources = _extract_sources(node, doc_item, fm, nodes_by_bundle_and_rel)
            territorial_label = _derive_territorial_label(
                node,
                fm,
                out_edges=out_edges,
                vars_by_owner=vars_by_owner,
                vars_by_var_node=vars_by_var_node,
                view_previews_items=view_previews_items,
                obs_muni_by_dataset=obs_muni_by_dataset,
                obs_dept_by_dataset=obs_dept_by_dataset,
                bundles_with_dept_cls=bundles_with_dept_cls,
            )
            if _RAW_BBOX_OR_COORD_RE.search(territorial_label):
                territorial_label = "Nacional · Bolivia"

            statements = _build_statements(
                node=node,
                doc_item=doc_item,
                fm=fm,
                bundle_row=bundle_rows_by_slug.get(slug, {}),
                bundle_dir=bdir,
                nodes_by_key=nodes_by_key,
                out_edges=out_edges,
                vars_by_var_node=vars_by_var_node,
                attributions_by_node=attributions_by_node,
                view_previews_items=view_previews_items,
                wikidata_qid=wikidata_qid,
                territorial_label=territorial_label,
                sources=sources,
                loader=loader,
            )

            if isinstance(doc_item.get("title"), str):
                doc_item["title"] = scrub_layer1_text_es(doc_item["title"])
            if isinstance(doc_item.get("summary"), str):
                doc_item["summary"] = scrub_layer1_text_es(doc_item["summary"])

            doc_item["wiki_meta"] = {
                "labels": labels,
                "wikidata_qid": wikidata_qid,
                "sources": sources,
                "territorial_label": territorial_label,
                "statements": statements,
            }
            flat_aliases = extract_flat_label_aliases(labels)
            if flat_aliases:
                doc_labels_index[nk] = flat_aliases
            enriched_docs_count += 1

        pack_bytes = (
            json.dumps(pack_data, ensure_ascii=False, separators=(",", ":"), allow_nan=False, sort_keys=True)
            + "\n"
        ).encode("utf-8")
        pack_file.write_bytes(pack_bytes)
        if mf_entry is not None:
            mf_entry["sha256"] = hashlib.sha256(pack_bytes).hexdigest()
            mf_entry["bytes"] = len(pack_bytes)

    doc_labels_bytes = (
        json.dumps(doc_labels_index, ensure_ascii=False, separators=(",", ":"), allow_nan=False, sort_keys=True)
        + "\n"
    ).encode("utf-8")
    (export_dir / "doc_labels_index.json").write_bytes(doc_labels_bytes)

    if manifest and manifest_path.is_file():
        manifest_path.write_text(
            json.dumps(manifest, ensure_ascii=False, separators=(",", ":"), allow_nan=False, sort_keys=True) + "\n",
            encoding="utf-8",
        )

    return {
        "enriched_bundles": len(bundle_rows),
        "enriched_docs": enriched_docs_count,
        "updated_doc_packs": len(pack_paths_to_entry),
        "doc_labels_count": len(doc_labels_index),
    }


def extract_flat_label_aliases(labels: Any) -> list[str]:
    """Flatten normalized x-odkn.labels (pref_label / alt_label / hidden_label) into deduplicated string[]."""
    if not isinstance(labels, Mapping):
        return []
    seen: set[str] = set()
    out: list[str] = []

    def _push(val: Any) -> None:
        if isinstance(val, str):
            trimmed = val.strip()
            if not trimmed:
                return
            key = trimmed.lower()
            if key not in seen:
                seen.add(key)
                out.append(trimmed)
            return
        if isinstance(val, list):
            for item in val:
                _push(item)
            return
        if isinstance(val, Mapping):
            for v in val.values():
                _push(v)

    _push(labels.get("pref_label"))
    _push(labels.get("alt_label"))
    _push(labels.get("hidden_label"))
    return out


def build_doc_labels_index(root_dir: Path) -> dict[str, list[str]]:
    """Build { node_key: string[] } of normalized x-odkn.labels aliases across all packs/docs-*.json."""
    packs_dir = root_dir / "packs"
    if not packs_dir.is_dir():
        return {}
    index: dict[str, list[str]] = {}
    for pack_path in sorted(packs_dir.glob("docs-*.json")):
        payload = json.loads(pack_path.read_text(encoding="utf-8"))
        items = payload.get("items") if isinstance(payload, Mapping) else None
        if not isinstance(items, Mapping):
            continue
        for nk, doc in items.items():
            if not isinstance(doc, Mapping):
                continue
            wm = doc.get("wiki_meta") if isinstance(doc.get("wiki_meta"), Mapping) else {}
            labels = wm.get("labels") if isinstance(wm.get("labels"), Mapping) else doc.get("labels")
            aliases = extract_flat_label_aliases(labels)
            if aliases:
                index[str(nk)] = aliases
    return index

