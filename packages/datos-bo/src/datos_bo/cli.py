"""Thin Datos Bolivia CLI over the country-agnostic odkn SDK and static catalog."""

from __future__ import annotations

import json
import sys

import click
import yaml
from odkn.models import SEVERITY_ERROR

from .catalog import open_datos_bo_catalog
from .mcp_server import DatosBoMCPServer
from .presets import bolivia_default_trust_config, create_bolivia_client


@click.group()
def main() -> None:
    """Datos Bolivia (`datos-bo`) CLI sobre ODKN v0.3."""


@main.command("trust-preset")
@click.option("--adsib-ca", default="", help="Path to ADSIB Firma Digital Bolivia CA PEM bundle")
@click.option("--agetic-jwks", default="", help="Path to AGETIC Ciudadanía Digital JWKS JSON")
def trust_preset_cmd(adsib_ca: str, agetic_jwks: str) -> None:
    """Print the Bolivia NodeTrustConfig YAML preset to stdout."""
    cfg = bolivia_default_trust_config(adsib_ca_bundle=adsib_ca, agetic_jwks=agetic_jwks)
    click.echo(yaml.safe_dump(cfg.to_dict(), sort_keys=False))


@main.command("validate")
@click.argument("bundle_path")
@click.option("--min-trust", default="discovery", help="Minimum trust profile")
@click.option("--verify", is_flag=True, help="Run offline verification with Bolivia preset")
@click.option("--json", "as_json", is_flag=True, help="Output findings as JSON")
def validate_cmd(bundle_path: str, min_trust: str, verify: bool, as_json: bool) -> None:
    """Validate a Bolivian ODKN bundle offline."""
    client = create_bolivia_client(min_trust=min_trust)
    findings = client.validate(bundle_path, verify=verify)
    if as_json:
        click.echo(json.dumps([f.to_dict() for f in findings], indent=2))
    else:
        for f in findings:
            click.echo(f"[{f.severity}] {f.code} ({f.path}): {f.message}")
    if any(f.severity == SEVERITY_ERROR for f in findings):
        sys.exit(1)


@main.command("verify")
@click.argument("bundle_path")
@click.option("--concept", "concept_id", default="", help="Concept ID to verify")
@click.option("--all", "verify_all", is_flag=True, help="Verify all concepts")
@click.option("--min-trust", default="discovery", help="Minimum trust profile")
def verify_cmd(bundle_path: str, concept_id: str, verify_all: bool, min_trust: str) -> None:
    """Verify a Bolivian ODKN bundle with the Bolivia preset."""
    if bool(concept_id) == bool(verify_all):
        raise click.ClickException("specify exactly one of --concept or --all")
    client = create_bolivia_client(min_trust=min_trust)
    verifier = client.open(bundle_path)
    if concept_id:
        res = verifier.verify_concept(concept_id)
        click.echo(json.dumps(res.to_dict(), indent=2))
        sys.exit(0 if res.ok else 1)
    results = verifier.verify_all()
    click.echo(json.dumps([r.to_dict() for r in results], indent=2))
    sys.exit(0 if all(r.ok for r in results) else 1)


@main.group("catalog")
def catalog_group() -> None:
    """Consultar, cargar y cruzar datasets del catálogo de Datos Bolivia."""


@catalog_group.command("info")
@click.option("--source", default=None, help="Directorio local o URL HTTPS del catálogo Datos Bolivia")
@click.option("--json", "as_json", is_flag=True, help="Salida JSON")
def catalog_info_cmd(source: str | None, as_json: bool) -> None:
    """Muestra resumen del manifiesto compilado de Datos Bolivia."""
    cat = open_datos_bo_catalog(source)
    m = cat.manifest()
    summary = {
        "source": cat.source_label,
        "catalog_format_version": m["catalog_format_version"],
        "generated_at": m["generated_at"],
        "bundles": len(m["bundles"]),
        "concepts": m["tables"]["catalog_nodes"]["rows"],
        "edges": m["tables"]["catalog_edges"]["rows"],
        "variables": m["tables"]["catalog_variables"]["rows"],
    }
    if as_json:
        click.echo(json.dumps(summary, indent=2, ensure_ascii=False))
    else:
        click.echo(
            f"Datos Bolivia ({summary['source']}) · formato {summary['catalog_format_version']} · "
            f"{summary['bundles']} bundles · {summary['concepts']} conceptos · {summary['variables']} variables"
        )


@catalog_group.command("search")
@click.argument("query")
@click.option("--source", default=None, help="Directorio local o URL HTTPS del catálogo")
@click.option("--type", "entity_type", default=None, help="Filtrar por tipo (Bundle, Dataset, View, Classification...)")
@click.option("--bundle", "bundle_slug", default=None, help="Filtrar por bundle_slug")
@click.option("--json", "as_json", is_flag=True, help="Salida JSON")
def catalog_search_cmd(
    query: str,
    source: str | None,
    entity_type: str | None,
    bundle_slug: str | None,
    as_json: bool,
) -> None:
    """Busca bundles y conceptos en Datos Bolivia (sin sensibilidad a acentos)."""
    cat = open_datos_bo_catalog(source)
    hits = cat.search(query, entity_type=entity_type, bundle_slug=bundle_slug)
    if as_json:
        click.echo(json.dumps(hits, indent=2, ensure_ascii=False))
    else:
        for h in hits:
            key = h.get("node_key") or h.get("bundle_slug")
            click.echo(f"[{h['entity_type']}] {key} — {h.get('title')}")


@catalog_group.command("views")
@click.option("--source", default=None, help="Directorio local o URL HTTPS del catálogo")
@click.option("--json", "as_json", is_flag=True, help="Salida JSON")
def catalog_views_cmd(source: str | None, as_json: bool) -> None:
    """Lista las vistas analíticas (type: View) publicadas en Datos Bolivia."""
    cat = open_datos_bo_catalog(source)
    views_list = cat.views()
    if as_json:
        click.echo(json.dumps(views_list, indent=2, ensure_ascii=False))
    else:
        for v in views_list:
            click.echo(f"{v['node_key']} — {v['title']}")


@catalog_group.command("variables")
@click.option("--source", default=None, help="Directorio local o URL HTTPS del catálogo")
@click.option("--bundle", "bundle_slug", default=None, help="Filtrar por bundle_slug")
@click.option("--classification", default=None, help="Filtrar por clasificación (ej. ine-dpa:departamentos)")
@click.option("--classified", "only_classified", is_flag=True, help="Solo variables enlazadas a una clasificación")
@click.option("--json", "as_json", is_flag=True, help="Salida JSON")
def catalog_variables_cmd(
    source: str | None,
    bundle_slug: str | None,
    classification: str | None,
    only_classified: bool,
    as_json: bool,
) -> None:
    """Lista variables transversales del catálogo (opcionalmente clasificadas)."""
    cat = open_datos_bo_catalog(source)
    items = cat.variables(
        bundle_slug=bundle_slug,
        classification=classification,
        only_classified=only_classified,
    )
    if as_json:
        click.echo(json.dumps(items, indent=2, ensure_ascii=False))
    else:
        for v in items:
            cls_tag = f" -> {v['classification_node_key']}" if v.get("classification_node_key") else ""
            click.echo(f"{v['owner_node_key']}.{v['field_name']} ({v.get('field_type', 'string')}){cls_tag}")


@catalog_group.command("show")
@click.argument("node_key")
@click.option("--source", default=None, help="Directorio local o URL HTTPS del catálogo")
def catalog_show_cmd(node_key: str, source: str | None) -> None:
    """Muestra la ficha completa (doc_pack) de un concepto por node_key."""
    cat = open_datos_bo_catalog(source)
    try:
        doc = cat.get_doc(node_key)
    except ValueError as exc:
        raise click.ClickException(str(exc)) from exc
    if doc is None:
        raise click.ClickException(f"concepto no encontrado: {node_key}")
    click.echo(json.dumps(doc, indent=2, ensure_ascii=False))


@catalog_group.command("load")
@click.argument("target")
@click.option("--source", default=None, help="Directorio local o URL HTTPS del catálogo")
@click.option("--resource", default=None, help="Nombre o ID del recurso específico")
@click.option("--limit", type=int, default=20, help="Máximo de filas a mostrar")
@click.option("--preview", "use_preview", is_flag=True, help="Usar muestra local compilada")
@click.option("--json", "as_json", is_flag=True, help="Salida JSON")
def catalog_load_cmd(
    target: str,
    source: str | None,
    resource: str | None,
    limit: int,
    use_preview: bool,
    as_json: bool,
) -> None:
    """Carga filas tabulares de un dataset o clasificación en 1 comando."""
    cat = open_datos_bo_catalog(source)
    try:
        rows = cat.load(target, resource=resource, limit=limit, preview=use_preview)
    except (KeyError, ValueError, PermissionError, FileNotFoundError, ImportError) as exc:
        raise click.ClickException(str(exc)) from exc
    if as_json:
        click.echo(json.dumps(rows, indent=2, ensure_ascii=False))
    else:
        click.echo(f"{len(rows)} fila(s) cargada(s) desde {target}")
        for r in rows[:limit]:
            click.echo(json.dumps(r, ensure_ascii=False))


@catalog_group.command("joinable")
@click.argument("target")
@click.option("--source", default=None, help="Directorio local o URL HTTPS del catálogo")
@click.option("--on", "classification", default=None, help="Filtrar por clasificación (ej. ine-dpa:departamentos)")
@click.option("--json", "as_json", is_flag=True, help="Salida JSON")
def catalog_joinable_cmd(
    target: str,
    source: str | None,
    classification: str | None,
    as_json: bool,
) -> None:
    """Lista datasets compatibles para cruce semántico con target."""
    cat = open_datos_bo_catalog(source)
    try:
        items = cat.joinable(target, on=classification)
    except (KeyError, ValueError) as exc:
        raise click.ClickException(str(exc)) from exc
    if as_json:
        click.echo(json.dumps(items, indent=2, ensure_ascii=False))
    else:
        for it in items:
            cw = f" via {it['crosswalk_node_key']}" if it["crosswalk_node_key"] else ""
            click.echo(
                f"[{it['mode']}] {it['target_node_key']} ({it['source_field']} <-> {it['target_field']} "
                f"en {it['classification']}{cw})"
            )


@catalog_group.command("join")
@click.argument("left")
@click.argument("right")
@click.option("--on", "classification", required=True, help="Clasificación compartida (ej. ine-dpa:departamentos)")
@click.option("--source", default=None, help="Directorio local o URL HTTPS del catálogo")
@click.option("--how", default="inner", type=click.Choice(["inner", "left"]))
@click.option("--allow-close-match", is_flag=True, help="Permitir cruce aproximado en skos:closeMatch sin Crosswalk")
@click.option("--sql-only", is_flag=True, help="Imprimir solo el SQL DuckDB generado sin descargar datos")
@click.option("--limit", type=int, default=20, help="Máximo de filas a emitir")
@click.option("--preview", "use_preview", is_flag=True, help="Usar muestras locales compiladas")
def catalog_join_cmd(
    left: str,
    right: str,
    classification: str,
    source: str | None,
    how: str,
    allow_close_match: bool,
    sql_only: bool,
    limit: int,
    use_preview: bool,
) -> None:
    """Cruza semánticamente dos datasets de Datos Bolivia (o genera su SQL DuckDB)."""
    cat = open_datos_bo_catalog(source)
    try:
        if sql_only:
            click.echo(
                cat.join_sql(left, right, on=classification, how=how, allow_close_match=allow_close_match)
            )
            return
        rows = cat.join(
            left,
            right,
            on=classification,
            how=how,
            allow_close_match=allow_close_match,
            limit=limit,
            preview=use_preview,
        )
    except (KeyError, ValueError, PermissionError, FileNotFoundError, ImportError) as exc:
        raise click.ClickException(str(exc)) from exc
    click.echo(json.dumps(rows, indent=2, ensure_ascii=False))


@main.command("mcp")
@click.option(
    "--source",
    default=None,
    help="Directorio local o URL HTTPS del catálogo (por defecto: DATOS_BO_CATALOG_URL -> web/public|dist -> catálogo oficial)",
)
def mcp_cmd(source: str | None) -> None:
    """Inicia el servidor MCP (Model Context Protocol) local por stdio (JSON-RPC 2.0)."""
    server = DatosBoMCPServer(source=source)
    server.serve_stdio()


if __name__ == "__main__":
    main()
