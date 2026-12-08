"""Pre-configured client to consume, load, and semantically join Datos Bolivia ODKN datasets."""

from __future__ import annotations

import csv
import hashlib
import io
import json
import os
import re
import tempfile
import unicodedata
import urllib.parse
import urllib.request
from collections.abc import Mapping
from pathlib import Path
from typing import Any

DEFAULT_CATALOG_URL = "https://datos-bolivia.github.io/catalogo-datamesh"
EXPECTED_CATALOG_MAJOR = "1"
_NON_BIJECTIVE_CARDINALITIES = frozenset({"1:N", "N:1", "M:N", "1:0", "0:1"})
_NUMERIC_TYPES = frozenset({"integer", "int", "number", "float", "double", "decimal", "bigint", "numeric"})
_SAFE_SQL_IDENT_RE = re.compile(r"[^a-zA-Z0-9_]")


def _fold_spanish(text: str) -> str:
    nfd = unicodedata.normalize("NFD", text)
    return "".join(ch for ch in nfd if unicodedata.category(ch) != "Mn").lower().strip()


def _parse_ndjson(raw: bytes) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    for line in raw.decode("utf-8").splitlines():
        clean = line.strip()
        if clean:
            rows.append(json.loads(clean))
    return rows


def _cast_value(val: str, logical_type: str) -> Any:
    if val == "":
        return None
    lt = logical_type.lower()
    try:
        if lt in ("integer", "int"):
            return int(val)
        if lt in ("number", "float", "double"):
            return float(val)
        if lt in ("boolean", "bool"):
            return val.strip().lower() in ("true", "1", "yes")
    except ValueError:
        return val
    return val


def _sql_ident(name: str) -> str:
    return '"' + name.replace('"', '""') + '"'


def _safe_alias(name: str) -> str:
    clean = _SAFE_SQL_IDENT_RE.sub("_", name).strip("_")
    if not clean:
        return "tbl"
    return f"t_{clean}" if clean[0].isdigit() else clean


def _normalize_join_key(value: Any, *, field_type: str, target_width: int = 0) -> str | None:
    if value is None:
        return None
    raw = str(value).strip()
    if not raw:
        return None
    if field_type.lower() in _NUMERIC_TYPES or (target_width > 0 and raw.isdigit()):
        # Handle float strings like "2.0" cleanly
        if re.fullmatch(r"\d+\.0+", raw):
            raw = raw.split(".", 1)[0]
        return raw.zfill(target_width) if target_width > 0 and raw.isdigit() else raw
    return _fold_spanish(raw)


def _format_rows(rows: list[dict[str, Any]], *, fmt: str, as_df: bool) -> Any:
    target_fmt = "pandas" if as_df else fmt.lower()
    if target_fmt == "records":
        return rows
    if target_fmt == "pandas":
        try:
            import pandas as pd
        except ImportError as exc:
            raise ImportError(
                'pandas no está instalado. Instala con: pip install "datos-bo[pandas]"'
            ) from exc
        return pd.DataFrame(rows)
    if target_fmt == "polars":
        try:
            import polars as pl
        except ImportError as exc:
            raise ImportError(
                'polars no está instalado. Instala con: pip install "datos-bo[polars]"'
            ) from exc
        return pl.DataFrame(rows)
    raise ValueError(f"formato no soportado {fmt!r}; usa 'records', 'pandas' o 'polars'")


def resolve_default_catalog_source() -> str | Path:
    """Resolve default Datos Bolivia catalog source: env var -> local compiled dir -> public URL."""
    env_url = os.environ.get("DATOS_BO_CATALOG_URL", "").strip()
    if env_url:
        return env_url
    parents = Path(__file__).resolve().parents
    if len(parents) > 4:
        pkg_repo_root = parents[4]
        for cand in (pkg_repo_root / "web" / "public", pkg_repo_root / "web" / "dist"):
            if (cand / "catalog_manifest.json").is_file():
                return cand
    return DEFAULT_CATALOG_URL


class DatosBoCatalogClient:
    """Consumes, loads, and semantically joins Datos Bolivia static catalog datasets."""

    def __init__(
        self,
        source: str | Path | None = None,
        *,
        verify_hashes: bool = True,
        timeout: float = 20.0,
    ) -> None:
        resolved = source if source is not None else resolve_default_catalog_source()
        self.verify_hashes = verify_hashes
        self.timeout = timeout
        if isinstance(resolved, str) and resolved.startswith(("https://", "http://")):
            self._base_url: str | None = resolved.rstrip("/")
            self._base_dir: Path | None = None
        else:
            self._base_url = None
            self._base_dir = Path(resolved)

        self._manifest_cache: dict[str, Any] | None = None
        self._table_cache: dict[str, list[dict[str, Any]]] = {}
        self._pack_cache: dict[str, dict[str, Any]] = {}

    @property
    def source_label(self) -> str:
        return self._base_url if self._base_url is not None else str(self._base_dir)

    def _local_bundles_root(self) -> Path | None:
        if self._base_dir is None:
            return None
        for anc in (self._base_dir, *self._base_dir.parents):
            cand = anc / "knowledge" / "bundles"
            if cand.is_dir():
                return cand
        return None

    def _read_bytes(self, rel_path: str, expected_sha256: str | None = None) -> bytes:
        clean_rel = rel_path.lstrip("/")
        if self._base_dir is not None:
            target = (self._base_dir / clean_rel).resolve()
            if self._base_dir.resolve() not in (target, *target.parents):
                raise ValueError(f"path traversal rejected: {rel_path!r}")
            raw = target.read_bytes()
        else:
            assert self._base_url is not None
            suffix = f"?v={expected_sha256[:12]}" if expected_sha256 else ""
            url = f"{self._base_url}/{clean_rel}{suffix}"
            req = urllib.request.Request(url, headers={"User-Agent": "datos-bo/0.2.0"})
            with urllib.request.urlopen(req, timeout=self.timeout) as resp:
                raw = resp.read()

        if self.verify_hashes and expected_sha256:
            actual = hashlib.sha256(raw).hexdigest()
            if actual.lower() != expected_sha256.lower():
                raise ValueError(
                    f"SHA-256 mismatch for {clean_rel!r}: expected {expected_sha256}, got {actual}"
                )
        return raw

    def manifest(self) -> dict[str, Any]:
        if self._manifest_cache is None:
            data = json.loads(self._read_bytes("catalog_manifest.json").decode("utf-8"))
            ver = str(data.get("catalog_format_version") or "")
            if ver.split(".", 1)[0] != EXPECTED_CATALOG_MAJOR:
                raise ValueError(
                    f"unsupported catalog_format_version {ver!r}; expected {EXPECTED_CATALOG_MAJOR}.x"
                )
            self._manifest_cache = data
        return self._manifest_cache

    def _load_table(self, name: str) -> list[dict[str, Any]]:
        if name not in self._table_cache:
            entry = self.manifest()["tables"][name]
            raw = self._read_bytes(entry["ndjson"], entry.get("sha256"))
            self._table_cache[name] = _parse_ndjson(raw)
        return self._table_cache[name]

    def bundles(self) -> list[dict[str, Any]]:
        return list(self._load_table("bundle_summaries"))

    def nodes(
        self,
        *,
        okf_type: str | None = None,
        bundle_slug: str | None = None,
        access_tier: str | None = None,
        access_rights: str | None = None,
    ) -> list[dict[str, Any]]:
        rows = self._load_table("catalog_nodes")
        out: list[dict[str, Any]] = []
        for r in rows:
            if okf_type and str(r.get("okf_type", "")).lower() != okf_type.lower():
                continue
            if bundle_slug and r.get("bundle_slug") != bundle_slug:
                continue
            if access_tier and (r.get("access_tier_hint") or "L0") != access_tier:
                continue
            if access_rights and r.get("access_rights") != access_rights:
                continue
            out.append(r)
        return out

    def views(self, *, bundle_slug: str | None = None) -> list[dict[str, Any]]:
        return self.nodes(okf_type="View", bundle_slug=bundle_slug)

    def edges(
        self,
        *,
        node_key: str | None = None,
        target_kind: str | None = None,
    ) -> list[dict[str, Any]]:
        rows = self._load_table("catalog_edges")
        out: list[dict[str, Any]] = []
        for e in rows:
            if node_key and e.get("source_node_key") != node_key and e.get("target_node_key") != node_key:
                continue
            if target_kind and e.get("target_kind") != target_kind:
                continue
            out.append(e)
        return out

    def variables(
        self,
        *,
        bundle_slug: str | None = None,
        classification: str | None = None,
        classification_node_key: str | None = None,
        only_classified: bool = False,
    ) -> list[dict[str, Any]]:
        eff_class = classification or classification_node_key
        rows = self._load_table("catalog_variables")
        out: list[dict[str, Any]] = []
        for v in rows:
            if bundle_slug and v.get("bundle_slug") != bundle_slug:
                continue
            if eff_class and v.get("classification_node_key") != eff_class:
                continue
            if only_classified and not v.get("classification_node_key"):
                continue
            out.append(v)
        return out

    def search(
        self,
        query: str,
        *,
        entity_type: str | None = None,
        bundle_slug: str | None = None,
    ) -> list[dict[str, Any]]:
        """Accent-insensitive Spanish search across both bundles and concepts."""
        tokens = [t for t in _fold_spanish(query).split() if t]
        results: list[tuple[int, dict[str, Any]]] = []

        if entity_type in (None, "", "Bundle"):
            for b in self.bundles():
                if bundle_slug and b.get("bundle_slug") != bundle_slug:
                    continue
                hay = _fold_spanish(f"{b.get('title', '')} {b.get('description', '')} {b.get('bundle_slug', '')}")
                if all(tok in hay for tok in tokens):
                    title_f = _fold_spanish(str(b.get("title", "")))
                    score = 10 + sum(3 for tok in tokens if tok in title_f)
                    results.append((score, {"kind": "bundle", "entity_type": "Bundle", **b}))

        if entity_type != "Bundle":
            for n in self.nodes(okf_type=entity_type, bundle_slug=bundle_slug):
                hay = _fold_spanish(
                    f"{n.get('title', '')} {n.get('summary', '')} {n.get('bundle_slug', '')} "
                    f"{n.get('okf_type', '')} {n.get('tags_pipe', '')}"
                )
                if all(tok in hay for tok in tokens):
                    title_f = _fold_spanish(str(n.get("title", "")))
                    score = 5 + sum(4 for tok in tokens if tok in title_f)
                    results.append((score, {"kind": "concept", "entity_type": n.get("okf_type"), **n}))

        results.sort(key=lambda pair: (-pair[0], str(pair[1].get("title", ""))))
        return [item for _, item in results]

    def resolve_node(self, target: str) -> dict[str, Any]:
        """Resolve an exact node_key or shorthand bundle slug deterministically."""
        clean = target.strip()
        all_nodes = self._load_table("catalog_nodes")
        for n in all_nodes:
            if n.get("node_key") == clean:
                return n

        # Shorthand bundle slug: prefer `<slug>:dataset`, else unique Dataset/Classification in bundle
        slug = clean.replace("_", "-").lower()
        in_bundle = [n for n in all_nodes if n.get("bundle_slug") == slug]
        if not in_bundle:
            raise KeyError(f"dataset o concepto no encontrado en el catálogo: {target!r}")

        for n in in_bundle:
            if n.get("node_key") == f"{slug}:dataset":
                return n

        primary = [n for n in in_bundle if n.get("okf_type") in ("Dataset", "Classification")]
        if len(primary) == 1:
            return primary[0]

        choices = ", ".join(sorted(str(n["node_key"]) for n in in_bundle))
        raise ValueError(
            f"referencia ambigua {target!r} para el bundle {slug!r}; especifica el node_key exacto: {choices}"
        )

    def _load_pack(self, kind: str, pack_path: str) -> dict[str, Any]:
        if pack_path not in self._pack_cache:
            entries = self.manifest()["packs"][kind]
            entry = next((e for e in entries if e.get("path") == pack_path), None)
            if self.verify_hashes and entry is None:
                raise ValueError(f"pack {pack_path!r} no declarado en catalog_manifest.json")
            sha = entry.get("sha256") if entry else None
            self._pack_cache[pack_path] = json.loads(self._read_bytes(pack_path, sha).decode("utf-8"))
        return self._pack_cache[pack_path]

    def get_doc(self, target: str) -> dict[str, Any] | None:
        try:
            node = self.resolve_node(target)
        except KeyError:
            return None
        if not node.get("doc_pack"):
            return None
        pack = self._load_pack("docs", str(node["doc_pack"]))
        return pack.get("items", {}).get(str(node["node_key"]))

    def get_preview(self, target: str) -> dict[str, Any] | None:
        try:
            node = self.resolve_node(target)
        except KeyError:
            return None
        if not node.get("preview_pack"):
            return None
        pack = self._load_pack("previews", str(node["preview_pack"]))
        return pack.get("items", {}).get(str(node["node_key"]))

    def get(self, target: str) -> dict[str, Any]:
        """Return merged Tier-1 metadata + Tier-2 doc_item for a node_key or bundle slug."""
        node = self.resolve_node(target)
        doc = self.get_doc(str(node["node_key"])) or {}
        return {**node, **doc}

    def get_distributions(self, target: str) -> list[dict[str, Any]]:
        doc = self.get_doc(target)
        if not doc:
            return []
        return list(doc.get("distributions") or [])

    def resolve_distribution(
        self,
        node: Mapping[str, Any],
        doc: Mapping[str, Any],
        *,
        resource: str | None = None,
        resource_name: str | None = None,
    ) -> dict[str, Any] | None:
        """Resolve target distribution entry using access_descriptor resource_name or explicit resource selector."""
        dists = [d for d in (doc.get("distributions") or []) if isinstance(d, Mapping)]
        acc = doc.get("access_descriptor")
        acc_resources = [r for r in (acc.get("resources") or []) if isinstance(r, Mapping)] if isinstance(acc, Mapping) else []

        def _match_ref(ref_str: str) -> dict[str, Any]:
            for d in dists:
                if d.get("ref") == ref_str or d.get("path") == ref_str:
                    return dict(d)
            if ref_str.startswith(("https://", "http://")):
                return {"ref": ref_str, "name": resource_name or resource or ""}
            return {"path": ref_str, "name": resource_name or resource or ""}

        # 1. Explicit resource selector (by access_descriptor id, distribution name, filename, or URL)
        want = (resource or resource_name or "").strip()
        if want:
            for r in acc_resources:
                if str(r.get("id") or "") == want and r.get("distribution_ref"):
                    return _match_ref(str(r["distribution_ref"]))
            for d in dists:
                cand_name = str(d.get("name") or "")
                cand_path = str(d.get("path") or "")
                cand_ref = str(d.get("ref") or "")
                if want in (cand_name, cand_path, cand_ref) or cand_ref.endswith("/" + want) or cand_path.endswith("/" + want):
                    return dict(d)
            if resource:
                avail = [str(r.get("id") or r.get("distribution_ref")) for r in acc_resources] or [
                    str(d.get("name") or d.get("path") or d.get("ref")) for d in dists
                ]
                raise KeyError(
                    f"recurso {resource!r} no encontrado en {node.get('node_key')!r}; disponibles: {avail}"
                )

        if dists:
            return dict(dists[0])
        if acc_resources and acc_resources[0].get("distribution_ref"):
            return _match_ref(str(acc_resources[0]["distribution_ref"]))
        return None

    def _rows_from_preview(self, preview_item: Mapping[str, Any]) -> list[dict[str, Any]]:
        cols = preview_item.get("columns") or []
        col_names = [str(c["name"]) for c in cols]
        col_types = [str(c.get("logical_type") or "string") for c in cols]
        rows: list[dict[str, Any]] = []
        for raw_row in preview_item.get("rows") or []:
            rec: dict[str, Any] = {}
            for i, name in enumerate(col_names):
                cell = str(raw_row[i]) if i < len(raw_row) and raw_row[i] is not None else ""
                rec[name] = _cast_value(cell, col_types[i])
            rows.append(rec)
        return rows

    def _parse_csv_bytes(self, raw: bytes, col_types: Mapping[str, str] | None = None) -> list[dict[str, Any]]:
        text = raw.decode("utf-8-sig", errors="replace")
        reader = csv.DictReader(io.StringIO(text))
        rows: list[dict[str, Any]] = []
        for row in reader:
            clean_row: dict[str, Any] = {}
            for k, v in row.items():
                if k is None:
                    continue
                lt = (col_types or {}).get(k, "string")
                clean_row[k] = _cast_value(v or "", lt)
            rows.append(clean_row)
        return rows

    def _read_parquet_bytes(self, raw: bytes) -> list[dict[str, Any]]:
        try:
            import duckdb

            con = duckdb.connect(":memory:")
            tmp_path: Path | None = None
            try:
                with tempfile.NamedTemporaryFile(suffix=".parquet", delete=False) as tmp:
                    tmp.write(raw)
                    tmp_path = Path(tmp.name)
                rel = con.read_parquet(str(tmp_path))
                cols = rel.columns
                return [dict(zip(cols, r, strict=False)) for r in rel.fetchall()]
            finally:
                con.close()
                if tmp_path is not None:
                    tmp_path.unlink(missing_ok=True)
        except ImportError:
            pass
        try:
            import polars as pl

            return pl.read_parquet(io.BytesIO(raw)).to_dicts()
        except ImportError:
            pass
        try:
            import pandas as pd

            return pd.read_parquet(io.BytesIO(raw)).to_dict(orient="records")
        except ImportError as exc:
            raise ImportError(
                'Cargar archivos .parquet requiere un motor opcional. Instala con: pip install "datos-bo[duckdb]"'
            ) from exc

    def _download_remote_distribution(self, url: str, *, media_type: str = "") -> tuple[bytes, str]:
        parsed_path = urllib.parse.urlparse(url).path.lower()
        if parsed_path.endswith(".zip") or "zip" in media_type.lower():
            raise ValueError(
                f"Distribución en archivo .zip remoto no soportada directamente en load(): {url}. "
                "Descarga el archivo y extrae el CSV deseado localmente."
            )
        req = urllib.request.Request(url, headers={"User-Agent": "datos-bo/0.2.0"})
        with urllib.request.urlopen(req, timeout=self.timeout) as resp:
            ctype = str(resp.headers.get("Content-Type") or "").lower()
            raw = resp.read()
        if "zip" in ctype or raw.startswith(b"PK\x03\x04"):
            raise ValueError(
                f"Distribución en archivo .zip remoto no soportada directamente en load(): {url}. "
                "Descarga el archivo y extrae el CSV deseado localmente."
            )
        head = raw[:512].lstrip().lower()
        if "text/html" in ctype or head.startswith((b"<!doctype html", b"<html")):
            raise ValueError(
                f"La URL devolvió HTML en lugar de datos tabulares (posible bloqueo de login/Kaggle): {url}"
            )
        return raw, ctype

    def _apply_filters_and_limit(
        self,
        rows: list[dict[str, Any]],
        filters: Mapping[str, Any] | None,
        limit: int | None,
    ) -> list[dict[str, Any]]:
        out = rows
        if filters:
            filtered: list[dict[str, Any]] = []
            for r in out:
                ok = True
                for k, expected in filters.items():
                    actual = r.get(k)
                    if str(actual) != str(expected):
                        ok = False
                        break
                if ok:
                    filtered.append(r)
            out = filtered
        if limit is not None:
            if limit < 0:
                raise ValueError("limit debe ser >= 0")
            out = out[:limit]
        return out

    def load(
        self,
        target: str,
        *,
        resource: str | None = None,
        resource_name: str | None = None,
        filters: Mapping[str, Any] | None = None,
        limit: int | None = None,
        preview: bool = False,
        format: str = "records",
        as_df: bool = False,
    ) -> Any:
        """Load tabular data from Datos Bolivia in 1 line with fail-closed TLP/Dataspace & SHA-256 checks."""
        node = self.resolve_node(target)
        tier = node.get("access_tier_hint")
        rights = node.get("access_rights")
        if tier in ("L2", "L3") or rights == "NON_PUBLIC":
            raise PermissionError(
                f"{node['node_key']!r} es solo de descubrimiento ({tier or rights}); "
                "no permite descarga directa de filas."
            )

        node_key = str(node["node_key"])
        doc = self.get_doc(node_key) or {}
        col_types = {
            str(v["field_name"]): str(v.get("field_type") or "string")
            for v in (doc.get("inline_variables") or [])
            if isinstance(v, Mapping) and v.get("field_name")
        }

        if preview:
            prev = self.get_preview(node_key)
            if prev is None:
                raise ValueError(f"{node_key!r} no tiene vista previa local compilada en preview_pack.")
            rows = self._apply_filters_and_limit(self._rows_from_preview(prev), filters, limit)
            return _format_rows(rows, fmt=format, as_df=as_df)

        dist = self.resolve_distribution(node, doc, resource=resource, resource_name=resource_name)
        if dist is None:
            raise ValueError(f"{node_key!r} no declara distribuciones tabulares cargables.")

        ref = str(dist.get("ref") or "").strip()
        rel_path = str(dist.get("path") or "").strip()
        media_type = str(dist.get("media_type") or "").lower()

        if rel_path and not ref:
            # Local bundle asset: read full file from knowledge/bundles/<slug>/ if available, verifying SHA-256
            bundles_root = self._local_bundles_root()
            if bundles_root is not None:
                bundle_dir = bundles_root / str(node["bundle_slug"])
                concept_rel = Path(str(node.get("rel_path") or "dataset.md"))
                cand = (bundle_dir / concept_rel.parent / rel_path).resolve()
                if not cand.is_file():
                    cand = (bundle_dir / rel_path.lstrip("/")).resolve()
                if bundle_dir.resolve() not in (cand, *cand.parents):
                    raise ValueError(f"ruta local fuera del bundle: {rel_path!r}")
                if cand.is_file():
                    raw = cand.read_bytes()
                    expected_sha = str(dist.get("sha256") or "").strip()
                    if self.verify_hashes and expected_sha:
                        actual_sha = hashlib.sha256(raw).hexdigest()
                        if actual_sha.lower() != expected_sha.lower():
                            raise ValueError(
                                f"SHA-256 mismatch en {cand}: esperado {expected_sha}, obtenido {actual_sha}"
                            )
                    if "parquet" in media_type or cand.suffix.lower() == ".parquet":
                        rows = self._read_parquet_bytes(raw)
                    else:
                        rows = self._parse_csv_bytes(raw, col_types)
                    rows = self._apply_filters_and_limit(rows, filters, limit)
                    return _format_rows(rows, fmt=format, as_df=as_df)

            # Remote HTTPS user without local knowledge/bundles/: permit ONLY non-truncated preview_pack
            prev = self.get_preview(node_key)
            if prev is not None:
                if prev.get("truncated"):
                    raise ValueError(
                        f"{node_key!r} solo tiene muestra truncada ({prev.get('rows_sampled')} filas) en este origen; "
                        "pasa preview=True explícitamente o usa el repositorio local para el archivo completo."
                    )
                rows = self._apply_filters_and_limit(self._rows_from_preview(prev), filters, limit)
                return _format_rows(rows, fmt=format, as_df=as_df)

            raise FileNotFoundError(f"distribución local {rel_path!r} no disponible para {node_key!r}")

        if not ref.startswith(("https://", "http://")):
            raise ValueError(f"distribución no soportada para {node_key!r}: {dist!r}")

        raw, ctype = self._download_remote_distribution(ref, media_type=media_type)
        expected_sha = str(dist.get("sha256") or "").strip()
        if self.verify_hashes and expected_sha:
            actual_sha = hashlib.sha256(raw).hexdigest()
            if actual_sha.lower() != expected_sha.lower():
                raise ValueError(
                    f"SHA-256 mismatch en descarga remota {ref}: esperado {expected_sha}, obtenido {actual_sha}"
                )
        ref_path = urllib.parse.urlparse(ref).path.lower()
        if "parquet" in media_type or "parquet" in ctype or ref_path.endswith(".parquet") or raw.startswith(b"PAR1"):
            rows = self._read_parquet_bytes(raw)
        else:
            rows = self._parse_csv_bytes(raw, col_types)

        rows = self._apply_filters_and_limit(rows, filters, limit)
        return _format_rows(rows, fmt=format, as_df=as_df)

    def preview(self, target: str, *, limit: int = 20, as_df: bool = False) -> Any:
        """Return quick local preview rows without downloading remote files."""
        return self.load(target, limit=limit, preview=True, as_df=as_df)

    def sql(
        self,
        query: str,
        *,
        tables: Mapping[str, str] | None = None,
        preview: bool = False,
        format: str = "records",
        as_df: bool = False,
    ) -> Any:
        """Execute DuckDB SQL over one or more catalog datasets registered as named tables."""
        try:
            import duckdb
        except ImportError as exc:
            raise ImportError(
                'sql() requiere duckdb. Instala con: pip install "datos-bo[duckdb]"'
            ) from exc

        con = duckdb.connect(":memory:")
        temp_paths: list[Path] = []
        seen_aliases: set[str] = set()
        try:
            for alias, target in (tables or {}).items():
                safe = _safe_alias(alias)
                if safe in seen_aliases:
                    raise ValueError(f"alias de tabla duplicado tras sanitizar: {safe!r}")
                seen_aliases.add(safe)
                rows = self.load(target, preview=preview, format="records")
                if not rows:
                    con.sql(f'CREATE OR REPLACE TABLE "{safe}" (empty VARCHAR); DELETE FROM "{safe}";')
                    continue
                fieldnames = list(rows[0].keys())
                with tempfile.NamedTemporaryFile(
                    mode="w", suffix=".csv", encoding="utf-8", newline="", delete=False
                ) as tmp:
                    writer = csv.DictWriter(tmp, fieldnames=fieldnames)
                    writer.writeheader()
                    for row in rows:
                        writer.writerow({k: ("" if row.get(k) is None else row.get(k)) for k in fieldnames})
                    tmp_path = Path(tmp.name)
                temp_paths.append(tmp_path)
                rel_csv = con.read_csv(str(tmp_path), header=True)
                con.register(safe, rel_csv)
            rel = con.sql(query)
            if rel is None:
                return _format_rows([], fmt=format, as_df=as_df)
            seen_cols: dict[str, int] = {}
            cols: list[str] = []
            for raw_col in rel.columns:
                count = seen_cols.get(raw_col, 0) + 1
                seen_cols[raw_col] = count
                cols.append(raw_col if count == 1 else f"{raw_col}_{count}")
            out_rows = [dict(zip(cols, r, strict=False)) for r in rel.fetchall()]
            return _format_rows(out_rows, fmt=format, as_df=as_df)
        finally:
            con.close()
            for p in temp_paths:
                p.unlink(missing_ok=True)

    # ── Semantic Joins & Verified Crosswalks ───────────────────────────────────────

    def _predicate_for_variable(self, variable_node_key: str | None, classification_node_key: str) -> str:
        if not variable_node_key:
            return "skos:closeMatch"
        preds = [
            str(e.get("predicate") or "")
            for e in self._load_table("catalog_edges")
            if e.get("source_node_key") == variable_node_key
            and e.get("target_node_key") == classification_node_key
        ]
        if "skos:exactMatch" in preds:
            return "skos:exactMatch"
        if "skos:closeMatch" in preds:
            return "skos:closeMatch"
        for p in preds:
            if p.startswith("skos:"):
                return p
        return preds[0] if preds else "skos:closeMatch"

    def _find_eligible_crosswalk(
        self,
        classification_node_key: str,
        field_type: str,
    ) -> dict[str, Any] | None:
        """Locate a verified Crosswalk linked to classification_node_key compatible with field_type."""
        is_numeric_col = field_type.lower() in _NUMERIC_TYPES
        cw_nodes = [n for n in self._load_table("catalog_nodes") if n.get("okf_type") == "Crosswalk"]
        if not cw_nodes:
            return None

        edges = self._load_table("catalog_edges")
        linked_cws = {
            str(e["source_node_key"])
            for e in edges
            if e.get("target_node_key") == classification_node_key
        }
        for cw in cw_nodes:
            if (
                cw.get("access_tier_hint") in ("L2", "L3")
                or cw.get("access_rights") == "NON_PUBLIC"
            ):
                continue
            cw_key = str(cw["node_key"])
            if cw_key not in linked_cws:
                continue
            # Inspect sample/source_code domain so string-name crosswalks NEVER bind to integer ID columns
            rows = self._load_crosswalk_rows(cw_key)
            if not rows:
                continue
            codes = [
                str(r["source_code"]).strip()
                for r in rows
                if r.get("source_code") is not None and str(r["source_code"]).strip() != ""
            ]
            cw_is_numeric = bool(codes) and all(c.isdigit() for c in codes)
            if is_numeric_col and not cw_is_numeric:
                continue
            if not is_numeric_col and cw_is_numeric:
                continue
            non_bij = sorted(
                {
                    str(r.get("cardinality") or "").strip()
                    for r in rows
                    if str(r.get("cardinality") or "").strip() in _NON_BIJECTIVE_CARDINALITIES
                }
            )
            return {
                "crosswalk_node_key": cw_key,
                "title": cw.get("title") or cw_key,
                "non_bijective_cardinalities": non_bij,
                "rows": rows,
            }
        return None

    def _load_crosswalk_rows(self, cw_node_key: str) -> list[dict[str, Any]]:
        try:
            return list(self.load(cw_node_key, format="records"))
        except FileNotFoundError:
            prev = self.get_preview(cw_node_key)
            if prev is not None and not prev.get("truncated"):
                return self._rows_from_preview(prev)
            return []

    def _plan_join(
        self,
        left: str,
        right: str,
        *,
        on: str,
        allow_close_match: bool = False,
    ) -> dict[str, Any]:
        left_node = self.resolve_node(left)
        right_node = self.resolve_node(right)
        left_key = str(left_node["node_key"])
        right_key = str(right_node["node_key"])

        all_vars = self.variables(classification=on)
        left_vars = [v for v in all_vars if v.get("owner_node_key") == left_key]
        right_vars = [v for v in all_vars if v.get("owner_node_key") == right_key]

        if not left_vars:
            raise ValueError(f"{left_key!r} no tiene ninguna variable clasificada con {on!r}")
        if not right_vars:
            raise ValueError(f"{right_key!r} no tiene ninguna variable clasificada con {on!r}")

        lv, rv = left_vars[0], right_vars[0]
        l_pred = self._predicate_for_variable(lv.get("variable_node_key"), on)
        r_pred = self._predicate_for_variable(rv.get("variable_node_key"), on)

        l_cw = self._find_eligible_crosswalk(on, str(lv.get("field_type") or "string")) if l_pred != "skos:exactMatch" else None
        r_cw = self._find_eligible_crosswalk(on, str(rv.get("field_type") or "string")) if r_pred != "skos:exactMatch" else None

        unbridged: list[str] = []
        if l_pred != "skos:exactMatch" and l_cw is None:
            unbridged.append(f"{left_key}.{lv['field_name']} ({lv.get('field_type')}, {l_pred})")
        if r_pred != "skos:exactMatch" and r_cw is None:
            unbridged.append(f"{right_key}.{rv['field_name']} ({rv.get('field_type')}, {r_pred})")

        if unbridged and not allow_close_match:
            raise ValueError(
                f"Cruce estricto bloqueado sobre {on!r}: falta un Crosswalk verificado compatible para "
                f"{', '.join(unbridged)}. Publica un Crosswalk o pasa allow_close_match=True explícitamente."
            )

        mode = "exact"
        if unbridged:
            mode = "close_match_approx"
        elif l_cw or r_cw:
            mode = "crosswalk"

        return {
            "classification": on,
            "mode": mode,
            "left_node": left_node,
            "right_node": right_node,
            "left_var": lv,
            "right_var": rv,
            "left_predicate": l_pred,
            "right_predicate": r_pred,
            "left_crosswalk": l_cw,
            "right_crosswalk": r_cw,
        }

    def joinable(self, target: str, *, on: str | None = None) -> list[dict[str, Any]]:
        """List all catalog datasets that share a semantic classification with target."""
        node = self.resolve_node(target)
        src_key = str(node["node_key"])
        all_vars = self.variables(classification=on, only_classified=True)
        src_vars = [v for v in all_vars if v.get("owner_node_key") == src_key]
        if not src_vars:
            return []

        nodes_by_key = {str(n["node_key"]): n for n in self._load_table("catalog_nodes")}
        suggestions: list[dict[str, Any]] = []
        seen: set[tuple[str, str]] = set()

        for sv in src_vars:
            cls_key = str(sv["classification_node_key"])
            s_pred = self._predicate_for_variable(sv.get("variable_node_key"), cls_key)
            s_cw = self._find_eligible_crosswalk(cls_key, str(sv.get("field_type") or "string")) if s_pred != "skos:exactMatch" else None

            for tv in all_vars:
                t_key = str(tv["owner_node_key"])
                if t_key == src_key or str(tv["classification_node_key"]) != cls_key:
                    continue
                t_node = nodes_by_key.get(t_key, {})
                if (
                    not t_node
                    or t_node.get("okf_type") == "Crosswalk"
                    or t_node.get("access_tier_hint") in ("L2", "L3")
                    or t_node.get("access_rights") == "NON_PUBLIC"
                ):
                    continue
                pair = (t_key, cls_key)
                if pair in seen:
                    continue
                seen.add(pair)
                t_pred = self._predicate_for_variable(tv.get("variable_node_key"), cls_key)
                t_cw = self._find_eligible_crosswalk(cls_key, str(tv.get("field_type") or "string")) if t_pred != "skos:exactMatch" else None

                unbridged = (s_pred != "skos:exactMatch" and s_cw is None) or (
                    t_pred != "skos:exactMatch" and t_cw is None
                )
                if unbridged:
                    mode = "close_match_requires_opt_in"
                elif s_cw or t_cw:
                    mode = "crosswalk"
                else:
                    mode = "exact"

                suggestions.append(
                    {
                        "target_node_key": t_key,
                        "target_title": t_node.get("title") or t_key,
                        "classification": cls_key,
                        "mode": mode,
                        "strict_allowed": not unbridged,
                        "source_field": sv["field_name"],
                        "target_field": tv["field_name"],
                        "source_predicate": s_pred,
                        "target_predicate": t_pred,
                        "crosswalk_node_key": (s_cw or t_cw or {}).get("crosswalk_node_key"),
                    }
                )

        suggestions.sort(key=lambda s: (0 if s["strict_allowed"] else 1, s["classification"], s["target_node_key"]))
        return suggestions

    def join_sql(
        self,
        left: str,
        right: str,
        *,
        on: str,
        how: str = "inner",
        allow_close_match: bool = False,
    ) -> str:
        """Generate deterministic DuckDB SQL JOIN (1-hop normalized or 2-hop verified Crosswalk)."""
        if how not in ("inner", "left"):
            raise ValueError(f"how={how!r} no soportado; usa 'inner' o 'left'")
        join_kw = "LEFT JOIN" if how == "left" else "JOIN"

        plan = self._plan_join(left, right, on=on, allow_close_match=allow_close_match)
        l_tbl = _safe_alias(str(plan["left_node"]["bundle_slug"]))
        r_tbl = _safe_alias(str(plan["right_node"]["bundle_slug"]))
        if l_tbl == r_tbl:
            r_tbl = f"{r_tbl}_right"

        lf = _sql_ident(str(plan["left_var"]["field_name"]))
        rf = _sql_ident(str(plan["right_var"]["field_name"]))
        l_type = str(plan["left_var"].get("field_type") or "string").lower()
        r_type = str(plan["right_var"].get("field_type") or "string").lower()
        width = 2 if on.endswith(":departamentos") else (6 if on.endswith(":municipios") else 0)

        def _norm_expr(alias: str, col: str, ftype: str) -> str:
            if width > 0 and ftype in _NUMERIC_TYPES:
                return f"LPAD(CAST(COALESCE(TRY_CAST({alias}.{col} AS BIGINT), {alias}.{col}) AS VARCHAR), {width}, '0')"
            if ftype in _NUMERIC_TYPES:
                return f"CAST(COALESCE(TRY_CAST({alias}.{col} AS BIGINT), {alias}.{col}) AS VARCHAR)"
            return f"UPPER(TRIM(CAST({alias}.{col} AS VARCHAR)))"

        l_cw = plan["left_crosswalk"]
        r_cw = plan["right_crosswalk"]

        header = (
            f"-- source: {plan['left_node']['node_key']} ({plan['left_predicate']})\n"
            f"-- right: {plan['right_node']['node_key']} ({plan['right_predicate']})\n"
            f"-- classification: {on} (mode={plan['mode']})\n"
        )
        if l_cw and not r_cw:
            return (
                f"{header}"
                f"SELECT a.*, b.*\n"
                f'FROM "{l_tbl}" a\n'
                f'{join_kw} "cw_left" cw_left ON UPPER(TRIM(CAST(a.{lf} AS VARCHAR))) = UPPER(TRIM(CAST(cw_left.source_code AS VARCHAR)))\n'
                f'{join_kw} "{r_tbl}" b ON {_norm_expr("b", rf, r_type)} = CAST(cw_left.target_code AS VARCHAR);'
            )
        if r_cw and not l_cw:
            return (
                f"{header}"
                f"SELECT a.*, b.*\n"
                f'FROM "{l_tbl}" a\n'
                f'{join_kw} "cw_right" cw_right ON {_norm_expr("a", lf, l_type)} = CAST(cw_right.target_code AS VARCHAR)\n'
                f'{join_kw} "{r_tbl}" b ON UPPER(TRIM(CAST(b.{rf} AS VARCHAR))) = UPPER(TRIM(CAST(cw_right.source_code AS VARCHAR)));'
            )
        if l_cw and r_cw:
            return (
                f"{header}"
                f"SELECT a.*, b.*\n"
                f'FROM "{l_tbl}" a\n'
                f'{join_kw} "cw_left" cw_left ON UPPER(TRIM(CAST(a.{lf} AS VARCHAR))) = UPPER(TRIM(CAST(cw_left.source_code AS VARCHAR)))\n'
                f'{join_kw} "cw_right" cw_right ON CAST(cw_left.target_code AS VARCHAR) = CAST(cw_right.target_code AS VARCHAR)\n'
                f'{join_kw} "{r_tbl}" b ON UPPER(TRIM(CAST(b.{rf} AS VARCHAR))) = UPPER(TRIM(CAST(cw_right.source_code AS VARCHAR)));'
            )
        return (
            f"{header}"
            f"SELECT a.*, b.*\n"
            f'FROM "{l_tbl}" a\n'
            f'{join_kw} "{r_tbl}" b ON {_norm_expr("a", lf, l_type)} = {_norm_expr("b", rf, r_type)};'
        )

    def join(
        self,
        left: str,
        right: str,
        *,
        on: str,
        how: str = "inner",
        allow_close_match: bool = False,
        left_resource: str | None = None,
        right_resource: str | None = None,
        limit: int | None = None,
        preview: bool = False,
        format: str = "records",
        as_df: bool = False,
    ) -> Any:
        """Semantically join two catalog datasets on a shared classification (strict by default)."""
        if how not in ("inner", "left"):
            raise ValueError(f"how={how!r} no soportado; usa 'inner' o 'left'")
        if limit is not None and limit < 0:
            raise ValueError("limit debe ser >= 0")

        plan = self._plan_join(left, right, on=on, allow_close_match=allow_close_match)
        lv = plan["left_var"]
        rv = plan["right_var"]
        l_rows: list[dict[str, Any]] = self.load(
            str(plan["left_node"]["node_key"]),
            resource=left_resource,
            resource_name=str(lv.get("resource_name") or "") or None,
            preview=preview,
            format="records",
        )
        r_rows: list[dict[str, Any]] = self.load(
            str(plan["right_node"]["node_key"]),
            resource=right_resource,
            resource_name=str(rv.get("resource_name") or "") or None,
            preview=preview,
            format="records",
        )

        width = 2 if on.endswith(":departamentos") else (6 if on.endswith(":municipios") else 0)
        l_field = str(lv["field_name"])
        r_field = str(rv["field_name"])
        l_type = str(lv.get("field_type") or "string")
        r_type = str(rv.get("field_type") or "string")

        def _build_cw_map(cw_info: Mapping[str, Any] | None) -> dict[str, list[str]]:
            if not cw_info:
                return {}
            # Deduplicate normalized (accent-folded) source_code -> target_code so POTOSI/POTOSÍ never double rows
            mapping: dict[str, list[str]] = {}
            for row in cw_info["rows"]:
                raw_src = row.get("source_code")
                raw_tgt = row.get("target_code")
                if raw_src is None or raw_tgt is None:
                    continue
                src = _fold_spanish(str(raw_src))
                tgt = str(raw_tgt).strip()
                if not src or not tgt:
                    continue
                bucket = mapping.setdefault(src, [])
                if tgt not in bucket:
                    bucket.append(tgt)
            return mapping

        l_cw_map = _build_cw_map(plan["left_crosswalk"])
        r_cw_map = _build_cw_map(plan["right_crosswalk"])

        def _resolve_keys(val: Any, ftype: str, cw_map: dict[str, list[str]]) -> list[str]:
            if cw_map:
                if val is None:
                    return []
                folded = _fold_spanish(str(val))
                return cw_map.get(folded, [])
            norm = _normalize_join_key(val, field_type=ftype, target_width=width)
            return [norm] if norm is not None else []

        # Index right side
        right_index: dict[str, list[dict[str, Any]]] = {}
        for rr in r_rows:
            for k in _resolve_keys(rr.get(r_field), r_type, r_cw_map):
                right_index.setdefault(k, []).append(rr)

        def _unique_right_key(merged: dict[str, Any], rk: str) -> str:
            if rk not in merged:
                return rk
            cand = f"{rk}_right"
            idx = 2
            while cand in merged:
                cand = f"{rk}_right_{idx}"
                idx += 1
            return cand

        right_cols = list(r_rows[0].keys()) if r_rows else []
        joined: list[dict[str, Any]] = []
        for lr in l_rows:
            matched_rows: list[dict[str, Any]] = []
            seen_ids: set[int] = set()
            for k in _resolve_keys(lr.get(l_field), l_type, l_cw_map):
                for rr in right_index.get(k, []):
                    if id(rr) not in seen_ids:
                        seen_ids.add(id(rr))
                        matched_rows.append(rr)
            if matched_rows:
                for rr in matched_rows:
                    merged = dict(lr)
                    for rk, rv_val in rr.items():
                        merged[_unique_right_key(merged, rk)] = rv_val
                    joined.append(merged)
            elif how == "left":
                merged = dict(lr)
                for rk in right_cols:
                    merged[_unique_right_key(merged, rk)] = None
                joined.append(merged)

        if limit is not None:
            joined = joined[:limit]
        return _format_rows(joined, fmt=format, as_df=as_df)


def open_datos_bo_catalog(
    source: str | Path | None = None,
    *,
    verify_hashes: bool = True,
    timeout: float = 20.0,
) -> DatosBoCatalogClient:
    """Open a DatosBoCatalogClient configured for the Datos Bolivia static catalog."""
    return DatosBoCatalogClient(source, verify_hashes=verify_hashes, timeout=timeout)
