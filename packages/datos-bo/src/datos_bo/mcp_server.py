"""Pure Python stdlib MCP (Model Context Protocol) stdio server for Datos Bolivia."""

from __future__ import annotations

import json
import sys
import urllib.parse
from pathlib import Path
from typing import Any, TextIO

from ._version import __version__
from .catalog import (
    DEFAULT_CATALOG_URL,
    DatosBoCatalogClient,
    _is_safe_https_url,
    _normalize_record_value,
    is_node_mcp_allowed,
    normalize_catalog_url,
)

SUPPORTED_PROTOCOL_VERSIONS = ("2025-06-18", "2025-03-26", "2024-11-05")
DEFAULT_PROTOCOL_VERSION = "2025-06-18"
MAX_STDIN_FRAME_BYTES = 65_536
MAX_PAYLOAD_BYTES = 16_384
MAX_BODY_BYTES = 4_096

_TRUNCATION_ARRAY_KEYS = ("results", "variables", "pairs", "rows", "shared_concepts", "distributions")


def _truncate_utf8(text: str, max_bytes: int) -> tuple[str, bool]:
    encoded = text.encode("utf-8")
    if len(encoded) <= max_bytes:
        return text, False
    cut = encoded[:max_bytes].decode("utf-8", errors="ignore")
    return cut, True


def _serialize_bounded_json(payload: dict[str, Any], max_bytes: int = MAX_PAYLOAD_BYTES) -> str:
    """Serialize payload to valid UTF-8 JSON <= max_bytes by trimming primary arrays."""
    data = _normalize_record_value(dict(payload))
    if isinstance(data.get("markdown_body"), str):
        body, was_cut = _truncate_utf8(data["markdown_body"], MAX_BODY_BYTES)
        data["markdown_body"] = body
        if was_cut:
            data["truncated"] = True

    serialized = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
    if len(serialized.encode("utf-8")) <= max_bytes:
        return serialized

    data["truncated"] = True
    for key in _TRUNCATION_ARRAY_KEYS:
        arr = data.get(key)
        if not isinstance(arr, list):
            continue
        items = list(arr)
        data[key] = items
        while items:
            items.pop()
            if "row_count" in data and key == "rows":
                data["row_count"] = len(items)
            serialized = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
            if len(serialized.encode("utf-8")) <= max_bytes:
                return serialized

    if isinstance(data.get("markdown_body"), str) and data["markdown_body"]:
        data["markdown_body"] = ""
        serialized = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
        if len(serialized.encode("utf-8")) <= max_bytes:
            return serialized

    return json.dumps(
        {"truncated": True, "error": "payload_exceeds_limit"},
        ensure_ascii=False,
        separators=(",", ":"),
    )


def _clamp_int(val: Any, *, default: int, lo: int, hi: int, name: str) -> int:
    if val is None:
        return default
    if isinstance(val, bool) or not isinstance(val, int):
        raise TypeError(f"{name} debe ser entero")
    if val < lo or val > hi:
        raise TypeError(f"{name} debe estar entre {lo} y {hi}")
    return val


def _require_str(args: dict[str, Any], name: str) -> str:
    val = args.get(name)
    if not isinstance(val, str) or not val.strip():
        raise TypeError(f"{name} es requerido y debe ser una cadena no vacía")
    return val.strip()


def _optional_str(args: dict[str, Any], name: str) -> str | None:
    val = args.get(name)
    if val is None:
        return None
    if not isinstance(val, str):
        raise TypeError(f"{name} debe ser una cadena")
    clean = val.strip()
    return clean or None


def _optional_bool(args: dict[str, Any], name: str, *, default: bool) -> bool:
    val = args.get(name)
    if val is None:
        return default
    if not isinstance(val, bool):
        raise TypeError(f"{name} debe ser booleano")
    return val


def _validate_allowed_keys(args: dict[str, Any], allowed: set[str]) -> None:
    extra = sorted(set(args.keys()) - allowed)
    if extra:
        raise TypeError(f"parámetros no permitidos: {', '.join(extra)}")


TOOL_DEFINITIONS: list[dict[str, Any]] = [
    {
        "name": "catalog_search",
        "description": "Busca datasets, vistas, clasificaciones, crosswalks y bundles públicos en Datos Bolivia (insensible a acentos). Permite filtrar por clasificación y concepto/municipio específico.",
        "inputSchema": {
            "type": "object",
            "additionalProperties": False,
            "properties": {
                "query": {"type": "string", "description": "Texto de búsqueda en español (opcional)."},
                "entity_type": {
                    "type": "string",
                    "description": "Tipo ODKN opcional (Bundle, Dataset, View, Classification, Crosswalk, Concept, Variable).",
                },
                "bundle_slug": {"type": "string", "description": "Filtrar por bundle_slug específico."},
                "classification": {
                    "type": "string",
                    "description": "Clasificación ODKN opcional para filtrar por entidad (ej. ine-dpa:municipios, ine-dpa:departamentos).",
                },
                "concept": {
                    "type": "string",
                    "description": "Concepto o entidad específica dentro de classification (ej. 'Municipio de La Paz', 'La Paz', '020101').",
                },
                "limit": {"type": "integer", "minimum": 1, "maximum": 25, "default": 10},
            },
        },
    },
    {
        "name": "catalog_get_concept",
        "description": "Obtiene metadatos, distribuciones públicas (L0/L1), cobertura temporal/espacial, perfil observado y documentación opcional de un concepto.",
        "inputSchema": {
            "type": "object",
            "additionalProperties": False,
            "required": ["node_key"],
            "properties": {
                "node_key": {"type": "string", "description": "Identificador node_key o slug de bundle."},
                "include_body": {"type": "boolean", "default": False},
            },
        },
    },
    {
        "name": "catalog_discover_variables",
        "description": "Descubre variables transversales del catálogo, lista conceptos compartidos por clasificación y consulta en qué datasets y vistas aparece una entidad o municipio.",
        "inputSchema": {
            "type": "object",
            "additionalProperties": False,
            "properties": {
                "query": {"type": "string", "description": "Subcadena a buscar en nombre o descripción."},
                "bundle_slug": {"type": "string"},
                "classification": {"type": "string", "description": "Clasificación ODKN (ej. ine-dpa:departamentos, ine-dpa:municipios)."},
                "concept": {
                    "type": "string",
                    "description": "Entidad o concepto específico dentro de classification (ej. 'La Paz', '020101', 'BOB') para consultar cobertura en datasets y vistas.",
                },
                "limit": {"type": "integer", "minimum": 1, "maximum": 50, "default": 25},
            },
        },
    },
    {
        "name": "catalog_joinable",
        "description": "Lista datasets semánticamente cruzables con node_key vía clasificaciones compartidas y Crosswalks verificados.",
        "inputSchema": {
            "type": "object",
            "additionalProperties": False,
            "required": ["node_key"],
            "properties": {
                "node_key": {"type": "string"},
                "classification": {"type": "string"},
                "strict_only": {"type": "boolean", "default": True},
            },
        },
    },
    {
        "name": "catalog_join_sql",
        "description": "Genera SQL DuckDB reproducible (CTE pre-agregado WITH left_ctx, right_ctx por defecto) resolviendo conceptos humanos vía Crosswalks.",
        "inputSchema": {
            "type": "object",
            "additionalProperties": False,
            "required": ["left", "right", "on"],
            "properties": {
                "left": {"type": "string"},
                "right": {"type": "string"},
                "on": {"type": "string", "description": "Clasificación compartida (ej. ine-dpa:departamentos)."},
                "concept": {"type": "string", "description": "Nombre humano o código (ej. 'Departamento de La Paz')."},
                "strategy": {"type": "string", "enum": ["aggregated", "raw"], "default": "aggregated"},
                "allow_close_match": {"type": "boolean", "default": False},
            },
        },
    },
    {
        "name": "catalog_get_preview",
        "description": "Devuelve métricas precalculadas (Views), filas de vista previa compilada o estado remote_deferred con URL L0 directa.",
        "inputSchema": {
            "type": "object",
            "additionalProperties": False,
            "required": ["node_key"],
            "properties": {
                "node_key": {"type": "string"},
                "limit": {"type": "integer", "minimum": 1, "maximum": 50, "default": 20},
            },
        },
    },
    {
        "name": "catalog_load_data",
        "description": "Descarga y carga localmente filas acotadas de un dataset o clasificación pública con verificación SSRF y límite de 50 MiB.",
        "inputSchema": {
            "type": "object",
            "additionalProperties": False,
            "required": ["node_key"],
            "properties": {
                "node_key": {"type": "string"},
                "resource": {"type": "string"},
                "limit": {"type": "integer", "minimum": 1, "maximum": 50, "default": 25},
            },
        },
    },
    {
        "name": "catalog_join_data",
        "description": "Ejecuta localmente un cruce semántico verificado entre dos datasets públicos y devuelve filas acotadas junto al SQL.",
        "inputSchema": {
            "type": "object",
            "additionalProperties": False,
            "required": ["left", "right", "on"],
            "properties": {
                "left": {"type": "string"},
                "right": {"type": "string"},
                "on": {"type": "string"},
                "concept": {"type": "string"},
                "how": {"type": "string", "enum": ["inner", "left"], "default": "inner"},
                "allow_close_match": {"type": "boolean", "default": False},
                "limit": {"type": "integer", "minimum": 1, "maximum": 50, "default": 25},
            },
        },
    },
]


class DatosBoMCPServer:
    """Stateless stdio JSON-RPC 2.0 MCP server over DatosBoCatalogClient (fail-closed)."""

    def __init__(
        self,
        source: str | Path | None = None,
        *,
        client: DatosBoCatalogClient | None = None,
        portal_base_url: str | None = None,
    ) -> None:
        self.client = (
            client
            if client is not None
            else DatosBoCatalogClient(source, enforce_llm_context=True)
        )
        raw_base = normalize_catalog_url(portal_base_url) if portal_base_url else self._resolve_portal_base_url()
        self._portal_base_url = (raw_base if _is_safe_https_url(raw_base) else DEFAULT_CATALOG_URL).rstrip("/")

    def _resolve_portal_base_url(self) -> str:
        if self.client._base_url:
            norm_client_url = normalize_catalog_url(self.client._base_url)
            if _is_safe_https_url(norm_client_url):
                return norm_client_url
        cfg = self.client._read_optional_json("portal.config.json")
        cfg_url = cfg.get("catalog_url")
        if isinstance(cfg_url, str) and cfg_url.strip():
            norm_cfg_url = normalize_catalog_url(cfg_url)
            if _is_safe_https_url(norm_cfg_url):
                return norm_cfg_url
        return DEFAULT_CATALOG_URL

    def _concept_url(self, node_key: str) -> str:
        raw = str(node_key or "").strip()
        if ":" in raw:
            slug, rel = raw.split(":", 1)
        else:
            slug, rel = raw, ""
        okf_type = ""
        try:
            node = self.client.resolve_node(raw)
            slug = str(node.get("bundle_slug") or slug).strip()
            okf_type = str(node.get("okf_type") or "").strip()
            node_rel = str(node.get("rel_path") or "").strip()
            if node_rel:
                rel = node_rel[:-3] if node_rel.lower().endswith(".md") else node_rel
            elif not rel:
                rel = str(node.get("concept_id") or "").strip()
        except (KeyError, PermissionError, ValueError, OSError):
            if rel.lower().endswith(".md"):
                rel = rel[:-3]
        rel = rel.strip("/")
        if okf_type == "View" and rel and not rel.startswith("views/"):
            rel = f"views/{rel}"
        enc_slug = urllib.parse.quote(slug.strip("/"), safe="")
        parts = [
            urllib.parse.quote(seg, safe="")
            for seg in rel.split("/")
            if seg and seg not in (".", "..")
        ]
        if parts:
            return f"{self._portal_base_url}/paquetes/{enc_slug}/{'/'.join(parts)}"
        return f"{self._portal_base_url}/paquetes/{enc_slug}"

    def _bundle_url(self, bundle_slug: str) -> str:
        return f"{self._portal_base_url}/paquetes/{urllib.parse.quote(str(bundle_slug or '').strip(), safe='')}"

    def _coverage_dict(self, node: dict[str, Any]) -> dict[str, Any]:
        bbox_vals = (
            node.get("bbox_west"),
            node.get("bbox_south"),
            node.get("bbox_east"),
            node.get("bbox_north"),
        )
        bbox = list(bbox_vals) if all(v is not None for v in bbox_vals) else None
        return {
            "temporal_start": node.get("temporal_start"),
            "temporal_end": node.get("temporal_end"),
            "periodicity": node.get("periodicity"),
            "bbox": bbox,
        }

    # ── Tool Implementations ──────────────────────────────────────────────────

    def _tool_catalog_search(self, args: dict[str, Any]) -> dict[str, Any]:
        _validate_allowed_keys(args, {"query", "entity_type", "bundle_slug", "classification", "concept", "limit"})
        query = _optional_str(args, "query") or ""
        entity_type = _optional_str(args, "entity_type")
        bundle_slug = _optional_str(args, "bundle_slug")
        classification = _optional_str(args, "classification")
        concept = _optional_str(args, "concept")
        limit = _clamp_int(args.get("limit"), default=10, lo=1, hi=25, name="limit")

        if concept and not classification:
            raise TypeError("classification es requerido cuando se especifica concept")

        entity_coverage: dict[str, Any] | None = None
        allowed_concept_keys: set[str] | None = None
        allowed_bundle_slugs: set[str] | None = None
        if classification:
            if concept:
                entity_coverage = self.client.concept_coverage(classification, concept)
                allowed_concept_keys = {
                    str(d["node_key"]) for d in entity_coverage["datasets"]
                } | {
                    str(v["node_key"]) for v in entity_coverage["views"]
                }
                allowed_bundle_slugs = {
                    str(d.get("bundle_slug") or "") for d in entity_coverage["datasets"] if d.get("bundle_slug")
                } | {
                    str(v.get("bundle_slug") or "") for v in entity_coverage["views"] if v.get("bundle_slug")
                }
            else:
                cls_cov = self.client.classification_coverage(classification)
                allowed_concept_keys = {
                    str(d["node_key"]) for d in cls_cov["datasets"]
                } | {
                    str(v["node_key"]) for v in cls_cov["views"]
                }
                allowed_bundle_slugs = {
                    str(d.get("bundle_slug") or "") for d in cls_cov["datasets"] if d.get("bundle_slug")
                } | {
                    str(v.get("bundle_slug") or "") for v in cls_cov["views"] if v.get("bundle_slug")
                }

        if query:
            raw_hits = self.client.search(query, entity_type=entity_type, bundle_slug=bundle_slug)
        elif entity_type == "Bundle":
            raw_hits = [
                {"kind": "bundle", "entity_type": "Bundle", **b}
                for b in self.client.bundles()
                if not bundle_slug or b.get("bundle_slug") == bundle_slug
            ]
        else:
            raw_hits = [
                {"kind": "concept", "entity_type": n.get("okf_type"), **n}
                for n in sorted(
                    self.client.nodes(okf_type=entity_type, bundle_slug=bundle_slug),
                    key=lambda x: str(x.get("node_key") or ""),
                )
            ]

        if allowed_concept_keys is not None and allowed_bundle_slugs is not None:
            filtered_hits: list[dict[str, Any]] = []
            for item in raw_hits:
                if item.get("kind") == "bundle" or item.get("entity_type") == "Bundle":
                    if str(item.get("bundle_slug") or "") in allowed_bundle_slugs:
                        filtered_hits.append(item)
                elif str(item.get("node_key") or "") in allowed_concept_keys:
                    filtered_hits.append(item)
            raw_hits = filtered_hits

        total = len(raw_hits)
        sliced = raw_hits[:limit]
        results: list[dict[str, Any]] = []
        for item in sliced:
            if item.get("kind") == "bundle" or item.get("entity_type") == "Bundle":
                slug = str(item.get("bundle_slug") or "")
                results.append(
                    {
                        "node_key": slug,
                        "bundle_slug": slug,
                        "entity_type": "Bundle",
                        "title": item.get("title") or slug,
                        "summary": item.get("description") or "",
                        "url": self._bundle_url(slug),
                    }
                )
            else:
                nk = str(item.get("node_key") or "")
                results.append(
                    {
                        "node_key": nk,
                        "bundle_slug": item.get("bundle_slug") or "",
                        "entity_type": item.get("entity_type") or item.get("okf_type") or "",
                        "title": item.get("title") or nk,
                        "summary": item.get("summary") or "",
                        "url": self._concept_url(nk),
                    }
                )
        out: dict[str, Any] = {"total": total, "truncated": total > limit, "results": results}
        if entity_coverage is not None:
            out["entity_coverage"] = {
                "classification": entity_coverage["classification"],
                "concept": entity_coverage["concept"],
                "coverage": entity_coverage["coverage"],
            }
        return out

    def _tool_catalog_get_concept(self, args: dict[str, Any]) -> dict[str, Any]:
        _validate_allowed_keys(args, {"node_key", "include_body"})
        target = _require_str(args, "node_key")
        include_body = _optional_bool(args, "include_body", default=False)

        merged = self.client.get(target)
        if not is_node_mcp_allowed(merged):
            raise PermissionError(f"{merged.get('node_key')!r} no disponible para contexto LLM")

        node_key = str(merged["node_key"])
        public_dists: list[dict[str, Any]] = []
        for d in merged.get("distributions") or []:
            if not isinstance(d, dict):
                continue
            ref = str(d.get("ref") or "").strip()
            path = str(d.get("path") or "").strip()
            if ref and not _is_safe_https_url(ref):
                continue
            public_dists.append(
                {
                    "name": d.get("name"),
                    "ref": ref or None,
                    "path": path or None,
                    "media_type": d.get("media_type"),
                }
            )

        out: dict[str, Any] = {
            "node_key": node_key,
            "bundle_slug": merged.get("bundle_slug"),
            "entity_type": merged.get("okf_type"),
            "title": merged.get("title"),
            "summary": merged.get("summary"),
            "url": self._concept_url(node_key),
            "access_tier_hint": merged.get("access_tier_hint") or "L0",
            "access_rights": merged.get("access_rights"),
            "distributions": public_dists,
            "coverage": self._coverage_dict(merged),
            "observed_profile": merged.get("observed_profile") or merged.get("drift_status"),
            "truncated": False,
        }
        if include_body:
            body = str(merged.get("markdown_body") or "")
            out["markdown_body"] = body
        return out

    def _tool_catalog_discover_variables(self, args: dict[str, Any]) -> dict[str, Any]:
        _validate_allowed_keys(args, {"query", "bundle_slug", "classification", "concept", "limit"})
        query = _optional_str(args, "query")
        bundle_slug = _optional_str(args, "bundle_slug")
        classification = _optional_str(args, "classification")
        concept = _optional_str(args, "concept")
        limit = _clamp_int(args.get("limit"), default=25, lo=1, hi=50, name="limit")

        if concept and not classification:
            raise TypeError("classification es requerido cuando se especifica concept")

        rows = self.client.variables(
            query=query,
            bundle_slug=bundle_slug,
            classification=classification,
        )
        total = len(rows)
        variables = [
            {
                "owner_node_key": v.get("owner_node_key"),
                "bundle_slug": v.get("bundle_slug"),
                "name": v.get("field_name"),
                "label": v.get("label"),
                "data_type": v.get("field_type"),
                "unit": v.get("unit"),
                "classification_ref": v.get("classification_node_key"),
            }
            for v in rows[:limit]
        ]
        out: dict[str, Any] = {
            "total": total,
            "truncated": total > limit,
            "variables": variables,
        }
        if classification:
            if concept:
                out["entity_coverage"] = self.client.concept_coverage(classification, concept)
            else:
                cls_cov = self.client.classification_coverage(classification)
                out["classification_summary"] = {
                    "classification": classification,
                    "title": cls_cov["title"],
                    "dataset_count": len(cls_cov["datasets"]),
                    "view_count": len(cls_cov["views"]),
                    "concept_count": len(cls_cov["concepts"]),
                }
                out["shared_concepts"] = [
                    {
                        "code": c.get("code"),
                        "canonical_name": c.get("canonical_name"),
                        "label": c.get("label"),
                        "aliases": list(c.get("aliases") or [])[:5],
                        **(
                            {"coverage": c["coverage"]}
                            if isinstance(c.get("coverage"), dict)
                            else {}
                        ),
                    }
                    for c in cls_cov["concepts"][:limit]
                ]
        return out

    def _tool_catalog_joinable(self, args: dict[str, Any]) -> dict[str, Any]:
        _validate_allowed_keys(args, {"node_key", "classification", "strict_only"})
        node_key = _require_str(args, "node_key")
        classification = _optional_str(args, "classification")
        strict_only = _optional_bool(args, "strict_only", default=True)

        node = self.client.resolve_node(node_key)
        peers = self.client.joinable(str(node["node_key"]), on=classification)
        if strict_only:
            peers = [p for p in peers if p.get("strict_allowed")]
        pairs = [
            {
                "target_node_key": p["target_node_key"],
                "target_title": p.get("target_title"),
                "classification": p["classification"],
                "mode": p["mode"],
                "strict_allowed": p["strict_allowed"],
                "source_field": p["source_field"],
                "target_field": p["target_field"],
                "left_crosswalk_node_key": p.get("left_crosswalk_node_key"),
                "right_crosswalk_node_key": p.get("right_crosswalk_node_key"),
                "non_bijective_cardinalities": p.get("non_bijective_cardinalities") or [],
            }
            for p in peers
        ]
        return {"node_key": str(node["node_key"]), "truncated": False, "pairs": pairs}

    def _tool_catalog_join_sql(self, args: dict[str, Any]) -> dict[str, Any]:
        _validate_allowed_keys(args, {"left", "right", "on", "concept", "strategy", "allow_close_match"})
        left = _require_str(args, "left")
        right = _require_str(args, "right")
        on = _require_str(args, "on")
        concept = _optional_str(args, "concept")
        strategy = _optional_str(args, "strategy") or "aggregated"
        if strategy not in ("aggregated", "raw"):
            raise TypeError("strategy debe ser 'aggregated' o 'raw'")
        allow_close_match = _optional_bool(args, "allow_close_match", default=False)

        plan = self.client._plan_join(left, right, on=on, allow_close_match=allow_close_match)
        resolved = self.client.resolve_classification_concept(on, concept) if concept else None
        sql = self.client.join_sql(
            left,
            right,
            on=on,
            allow_close_match=allow_close_match,
            strategy=strategy,  # type: ignore[arg-type]
            concept=concept,
        )
        non_bij = sorted(
            set((plan.get("left_crosswalk") or {}).get("non_bijective_cardinalities") or [])
            | set((plan.get("right_crosswalk") or {}).get("non_bijective_cardinalities") or [])
        )
        out: dict[str, Any] = {
            "left": str(plan["left_node"]["node_key"]),
            "right": str(plan["right_node"]["node_key"]),
            "on": on,
            "mode": plan["mode"],
            "strategy": strategy,
            "non_bijective_cardinalities": non_bij,
            "sql": sql,
        }
        if resolved is not None:
            out["resolved_concept"] = {
                "code": resolved["code"],
                "label": resolved["label"],
            }
        return out

    def _tool_catalog_get_preview(self, args: dict[str, Any]) -> dict[str, Any]:
        _validate_allowed_keys(args, {"node_key", "limit"})
        target = _require_str(args, "node_key")
        limit = _clamp_int(args.get("limit"), default=20, lo=1, hi=50, name="limit")

        node = self.client.resolve_node(target)
        node_key = str(node["node_key"])
        if str(node.get("okf_type") or "") == "View":
            vp = self.client.view_previews()
            views_map = (
                vp.get("items")
                if isinstance(vp.get("items"), dict)
                else (vp.get("views") if isinstance(vp.get("views"), dict) else vp)
            )
            entry = views_map.get(node_key) if isinstance(views_map, dict) else None
            if entry is not None:
                return {
                    "status": "ok",
                    "kind": "view",
                    "node_key": node_key,
                    "metrics": entry,
                    "truncated": False,
                }

        prev = self.client.get_preview(node_key)
        if prev is not None and prev.get("rows"):
            all_rows = self.client._rows_from_preview(prev)
            cols = [str(c["name"]) for c in (prev.get("columns") or [])]
            return {
                "status": "ok",
                "kind": "table_preview",
                "node_key": node_key,
                "columns": cols,
                "rows": all_rows[:limit],
                "truncated": bool(prev.get("truncated")) or len(all_rows) > limit,
            }

        # Public L0 dataset without local preview -> explicit remote_deferred with direct HTTPS L0 URL
        doc = self.client.get_doc(node_key) or {}
        l0_url: str | None = None
        for d in doc.get("distributions") or []:
            if isinstance(d, dict):
                ref = str(d.get("ref") or "").strip()
                if _is_safe_https_url(ref):
                    l0_url = ref
                    break
        return {
            "status": "remote_deferred",
            "node_key": node_key,
            "l0_url": l0_url,
            "hint": "Sin vista previa compilada; usa catalog_load_data para descargar filas acotadas localmente.",
        }

    def _tool_catalog_load_data(self, args: dict[str, Any]) -> dict[str, Any]:
        _validate_allowed_keys(args, {"node_key", "resource", "limit"})
        target = _require_str(args, "node_key")
        resource = _optional_str(args, "resource")
        limit = _clamp_int(args.get("limit"), default=25, lo=1, hi=50, name="limit")

        node = self.client.resolve_node(target)
        node_key = str(node["node_key"])
        fetched = self.client.load(node_key, resource=resource, limit=limit + 1, format="records")
        truncated = len(fetched) > limit
        rows = fetched[:limit]
        return {
            "node_key": node_key,
            "resource": resource,
            "row_count": len(rows),
            "truncated": truncated,
            "rows": rows,
        }

    def _tool_catalog_join_data(self, args: dict[str, Any]) -> dict[str, Any]:
        _validate_allowed_keys(args, {"left", "right", "on", "concept", "how", "allow_close_match", "limit"})
        left = _require_str(args, "left")
        right = _require_str(args, "right")
        on = _require_str(args, "on")
        concept = _optional_str(args, "concept")
        how = _optional_str(args, "how") or "inner"
        if how not in ("inner", "left"):
            raise TypeError("how debe ser 'inner' o 'left'")
        allow_close_match = _optional_bool(args, "allow_close_match", default=False)
        limit = _clamp_int(args.get("limit"), default=25, lo=1, hi=50, name="limit")

        resolved = self.client.resolve_classification_concept(on, concept) if concept else None
        sql = self.client.join_sql(
            left,
            right,
            on=on,
            how=how,
            allow_close_match=allow_close_match,
            strategy="raw",
            concept=concept,
        )
        fetched = self.client.join(
            left,
            right,
            on=on,
            how=how,
            allow_close_match=allow_close_match,
            concept=concept,
            limit=limit + 1,
            format="records",
        )
        truncated = len(fetched) > limit
        rows = fetched[:limit]
        out: dict[str, Any] = {
            "left": str(self.client.resolve_node(left)["node_key"]),
            "right": str(self.client.resolve_node(right)["node_key"]),
            "on": on,
            "row_count": len(rows),
            "truncated": truncated,
            "sql": sql,
            "rows": rows,
        }
        if resolved is not None:
            out["resolved_concept"] = {"code": resolved["code"], "label": resolved["label"]}
        return out

    # ── JSON-RPC 2.0 Dispatch ─────────────────────────────────────────────────

    def _error_response(self, req_id: Any, code: int, message: str) -> dict[str, Any]:
        return {"jsonrpc": "2.0", "id": req_id, "error": {"code": code, "message": message}}

    def handle_message(self, raw_line: str) -> dict[str, Any] | None:
        """Process one JSON-RPC 2.0 line. Returns response dict or None for notifications."""
        if len(raw_line.encode("utf-8")) > MAX_STDIN_FRAME_BYTES:
            return self._error_response(None, -32600, "Frame exceeds 65536-byte limit")
        try:
            msg = json.loads(raw_line)
        except json.JSONDecodeError as exc:
            return self._error_response(None, -32700, f"Parse error: {exc.msg}")

        if isinstance(msg, list):
            return self._error_response(None, -32600, "Batch requests are not supported")
        if not isinstance(msg, dict) or msg.get("jsonrpc") != "2.0" or not isinstance(msg.get("method"), str):
            req_id = msg.get("id") if isinstance(msg, dict) else None
            return self._error_response(req_id, -32600, "Invalid Request")

        # Notifications have no "id" member -> emit zero bytes
        if "id" not in msg:
            return None

        req_id = msg["id"]
        method = msg["method"]
        params = msg.get("params")
        if params is None:
            params = {}
        if not isinstance(params, dict):
            return self._error_response(req_id, -32602, "params must be a JSON object")

        if method == "initialize":
            req_ver = params.get("protocolVersion")
            negotiated = (
                req_ver
                if isinstance(req_ver, str) and req_ver in SUPPORTED_PROTOCOL_VERSIONS
                else DEFAULT_PROTOCOL_VERSION
            )
            return {
                "jsonrpc": "2.0",
                "id": req_id,
                "result": {
                    "protocolVersion": negotiated,
                    "capabilities": {"tools": {}},
                    "serverInfo": {"name": "datos-bo-mcp", "version": __version__},
                },
            }

        if method == "ping":
            return {"jsonrpc": "2.0", "id": req_id, "result": {}}

        if method == "tools/list":
            return {"jsonrpc": "2.0", "id": req_id, "result": {"tools": TOOL_DEFINITIONS}}

        if method == "tools/call":
            tool_name = params.get("name")
            arguments = params.get("arguments")
            if not isinstance(tool_name, str) or not tool_name:
                return self._error_response(req_id, -32602, "tools/call requires string 'name'")
            if arguments is None:
                arguments = {}
            if not isinstance(arguments, dict):
                return self._error_response(req_id, -32602, "tools/call 'arguments' must be an object")

            handlers = {
                "catalog_search": self._tool_catalog_search,
                "catalog_get_concept": self._tool_catalog_get_concept,
                "catalog_discover_variables": self._tool_catalog_discover_variables,
                "catalog_joinable": self._tool_catalog_joinable,
                "catalog_join_sql": self._tool_catalog_join_sql,
                "catalog_get_preview": self._tool_catalog_get_preview,
                "catalog_load_data": self._tool_catalog_load_data,
                "catalog_join_data": self._tool_catalog_join_data,
            }
            handler = handlers.get(tool_name)
            if handler is None:
                return self._error_response(req_id, -32601, f"Unknown tool: {tool_name}")

            try:
                payload = handler(arguments)
                text = _serialize_bounded_json(payload)
                return {
                    "jsonrpc": "2.0",
                    "id": req_id,
                    "result": {
                        "content": [{"type": "text", "text": text}],
                        "isError": False,
                    },
                }
            except TypeError as exc:
                return self._error_response(req_id, -32602, str(exc))
            except (KeyError, ValueError, PermissionError, FileNotFoundError, ImportError) as exc:
                err_text = _serialize_bounded_json(
                    {"error": type(exc).__name__, "message": str(exc)}
                )
                return {
                    "jsonrpc": "2.0",
                    "id": req_id,
                    "result": {
                        "content": [{"type": "text", "text": err_text}],
                        "isError": True,
                    },
                }
            except Exception as exc:  # pragma: no cover
                return self._error_response(req_id, -32603, f"Internal error: {exc}")

        return self._error_response(req_id, -32601, f"Method not found: {method}")

    def serve_stdio(
        self,
        stdin: TextIO | None = None,
        stdout: TextIO | None = None,
        stderr: TextIO | None = None,
    ) -> None:
        """Run synchronous newline-delimited JSON-RPC 2.0 loop over stdio."""
        in_stream = stdin or sys.stdin
        out_stream = stdout or sys.stdout
        err_stream = stderr or sys.stderr
        print(
            f"[datos-bo-mcp {__version__}] listening on stdio (source={self.client.source_label})",
            file=err_stream,
            flush=True,
        )
        for raw_line in in_stream:
            stripped = raw_line.strip()
            if not stripped:
                continue
            resp = self.handle_message(stripped)
            if resp is not None:
                out_stream.write(json.dumps(resp, ensure_ascii=False, separators=(",", ":")) + "\n")
                out_stream.flush()
