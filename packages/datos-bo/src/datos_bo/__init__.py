"""Extensión Python simple (1–2 líneas) de ODKN para Datos Bolivia."""

from __future__ import annotations

from collections.abc import Mapping
from pathlib import Path
from typing import Any, Literal

from ._version import __version__
from .catalog import (
    DEFAULT_CATALOG_URL,
    DEFAULT_MAX_REMOTE_BYTES,
    DatosBoCatalogClient,
    normalize_catalog_url,
    open_datos_bo_catalog,
    resolve_default_catalog_source,
)
from .mcp_server import DatosBoMCPServer
from .presets import (
    BOLIVIA_OFFICIAL_CUSTODIANS,
    bolivia_default_trust_config,
    bolivia_provider_registry,
    create_bolivia_client,
)
from .providers import (
    CIUDADANIA_DIGITAL_PROVIDER_ID,
    DATOS_BO_COMMUNITY_PROVIDER_ID,
    FIRMA_DIGITAL_PROVIDER_ID,
    CiudadaniaDigitalBOProvider,
    DatosBoCommunityProvider,
    FirmaDigitalBOProvider,
)

_DEFAULT_CLIENT: DatosBoCatalogClient | None = None


def _client() -> DatosBoCatalogClient:
    global _DEFAULT_CLIENT
    if _DEFAULT_CLIENT is None:
        _DEFAULT_CLIENT = open_datos_bo_catalog()
    return _DEFAULT_CLIENT


def configure(
    source: str | Path | None = None,
    *,
    verify_hashes: bool = True,
    timeout: float = 20.0,
    enforce_llm_context: bool = False,
    max_remote_bytes: int = DEFAULT_MAX_REMOTE_BYTES,
) -> DatosBoCatalogClient:
    """Configure (or reset when source=None) the default Datos Bolivia catalog client."""
    global _DEFAULT_CLIENT
    _DEFAULT_CLIENT = open_datos_bo_catalog(
        source,
        verify_hashes=verify_hashes,
        timeout=timeout,
        enforce_llm_context=enforce_llm_context,
        max_remote_bytes=max_remote_bytes,
    )
    return _DEFAULT_CLIENT


def bundles() -> list[dict[str, Any]]:
    """List all compiled bundles in Datos Bolivia."""
    return _client().bundles()


def nodes(
    *,
    okf_type: str | None = None,
    bundle_slug: str | None = None,
    access_tier: str | None = None,
    access_rights: str | None = None,
) -> list[dict[str, Any]]:
    """List catalog concepts with optional filters."""
    return _client().nodes(
        okf_type=okf_type,
        bundle_slug=bundle_slug,
        access_tier=access_tier,
        access_rights=access_rights,
    )


def views(*, bundle_slug: str | None = None) -> list[dict[str, Any]]:
    """List analytical views (type: View) published in Datos Bolivia."""
    return _client().views(bundle_slug=bundle_slug)


def variables(
    *,
    bundle_slug: str | None = None,
    classification: str | None = None,
    classification_node_key: str | None = None,
    only_classified: bool = False,
) -> list[dict[str, Any]]:
    """List variables across the catalog (filterable by classification like 'ine-dpa:departamentos')."""
    return _client().variables(
        bundle_slug=bundle_slug,
        classification=classification,
        classification_node_key=classification_node_key,
        only_classified=only_classified,
    )


def search(
    query: str,
    *,
    entity_type: str | None = None,
    bundle_slug: str | None = None,
) -> list[dict[str, Any]]:
    """Search bundles and concepts in Spanish (accent-insensitive)."""
    return _client().search(query, entity_type=entity_type, bundle_slug=bundle_slug)


def get(target: str) -> dict[str, Any]:
    """Return full metadata + documentation for a dataset slug or node_key."""
    return _client().get(target)


def load(
    target: str,
    *,
    resource: str | None = None,
    filters: Mapping[str, Any] | None = None,
    limit: int | None = None,
    preview: bool = False,
    format: str = "records",
    as_df: bool = False,
) -> Any:
    """Load tabular rows (or pandas/polars DataFrame) from a Datos Bolivia dataset in 1 line."""
    return _client().load(
        target,
        resource=resource,
        filters=filters,
        limit=limit,
        preview=preview,
        format=format,
        as_df=as_df,
    )


def preview(target: str, *, limit: int = 20, as_df: bool = False) -> Any:
    """Quickly inspect compiled local preview rows without remote network requests."""
    return _client().preview(target, limit=limit, as_df=as_df)


def sql(
    query: str,
    *,
    tables: Mapping[str, str] | None = None,
    preview: bool = False,
    format: str = "records",
    as_df: bool = False,
) -> Any:
    """Run DuckDB SQL over catalog datasets (requires optional extra datos-bo[duckdb])."""
    return _client().sql(query, tables=tables, preview=preview, format=format, as_df=as_df)


def joinable(target: str, *, on: str | None = None) -> list[dict[str, Any]]:
    """List datasets semantically joinable with target via shared ODKN classifications."""
    return _client().joinable(target, on=on)


def join_sql(
    left: str,
    right: str,
    *,
    on: str,
    how: str = "inner",
    allow_close_match: bool = False,
    strategy: Literal["raw", "aggregated"] = "raw",
    concept: str | None = None,
) -> str:
    """Generate deterministic DuckDB SQL JOIN (raw or pre-aggregated CTE with optional concept filter)."""
    return _client().join_sql(
        left,
        right,
        on=on,
        how=how,
        allow_close_match=allow_close_match,
        strategy=strategy,
        concept=concept,
    )


def join(
    left: str,
    right: str,
    *,
    on: str,
    how: str = "inner",
    allow_close_match: bool = False,
    concept: str | None = None,
    left_resource: str | None = None,
    right_resource: str | None = None,
    limit: int | None = None,
    preview: bool = False,
    format: str = "records",
    as_df: bool = False,
) -> Any:
    """Join two Datos Bolivia datasets semantically on a shared classification in 1 line."""
    return _client().join(
        left,
        right,
        on=on,
        how=how,
        allow_close_match=allow_close_match,
        concept=concept,
        left_resource=left_resource,
        right_resource=right_resource,
        limit=limit,
        preview=preview,
        format=format,
        as_df=as_df,
    )


__all__ = [
    "BOLIVIA_OFFICIAL_CUSTODIANS",
    "CIUDADANIA_DIGITAL_PROVIDER_ID",
    "DATOS_BO_COMMUNITY_PROVIDER_ID",
    "DEFAULT_CATALOG_URL",
    "DEFAULT_MAX_REMOTE_BYTES",
    "FIRMA_DIGITAL_PROVIDER_ID",
    "CiudadaniaDigitalBOProvider",
    "DatosBoCatalogClient",
    "DatosBoCommunityProvider",
    "DatosBoMCPServer",
    "FirmaDigitalBOProvider",
    "__version__",
    "bolivia_default_trust_config",
    "bolivia_provider_registry",
    "bundles",
    "configure",
    "create_bolivia_client",
    "get",
    "join",
    "join_sql",
    "joinable",
    "load",
    "nodes",
    "normalize_catalog_url",
    "open_datos_bo_catalog",
    "preview",
    "resolve_default_catalog_source",
    "search",
    "sql",
    "variables",
    "views",
]
