import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import type { CoreCatalogData } from "../lib/catalogClient";
import { CatalogSearchEngine } from "../lib/searchEngine";
import {
  buildWebMcpTools,
  CANONICAL_OFFLINE_MCP_TOOL_NAMES,
  InvalidParamsError,
  LEGACY_ALIAS_MCP_TOOL_NAMES,
  MAX_BODY_BYTES,
  MAX_PAYLOAD_BYTES,
  registerEarlyWebMcpTools,
  registerWebMcpTools,
  registerWebMcpToolsEarly,
  serializeBoundedJson,
  ToolDomainError,
  type DocumentModelContext,
  type WebMcpRegisterOptions,
  type WebMcpToolDefinition,
} from "../lib/webmcp";
import { utf8ByteLength } from "../lib/offlineMcpEngine";
import { Layout } from "../components/Layout";
import { TypesenseSearchBox } from "../components/TypesenseSearchBox";

const mountedRoots: Array<{ root: Root; host: HTMLDivElement }> = [];

const ALL_EXPECTED_TOOL_NAMES = [
  ...CANONICAL_OFFLINE_MCP_TOOL_NAMES,
  ...LEGACY_ALIAS_MCP_TOOL_NAMES,
];

function mountReact(el: React.ReactElement): HTMLDivElement {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  act(() => {
    root.render(el);
  });
  mountedRoots.push({ root, host });
  return host;
}

function makeRichCatalog(): CoreCatalogData {
  return {
    config: {
      site_title: "Datos Bolivia",
      site_subtitle: "Portal público",
      organization: "Datos Bolivia",
      catalog_url: "https://www.andreschirinos.com/datos-bo",
      repository_url: "https://github.com/andres-chirinos/datos-bo",
      doi_url: "https://doi.org/10.5281/zenodo.22986311",
      locale: "es-BO",
      featured_concept_keys: [],
      featured_view_keys: ["bcb-semanal:views/evolucion_rin"],
      source_institutions: [],
      supporters: [],
      map: {
        tile_url: "",
        attribution: "",
        default_center: [-16.5, -64.5],
        default_zoom: 5,
      },
      vistas: {
        max_remote_bytes: 10_000_000,
        query_timeout_ms: 5000,
        max_rows: 1000,
        max_share_url_bytes: 4096,
      },
    },
    manifest: {
      catalog_format_version: "1.0.0",
      generated_at: "2026-12-30T00:00:00Z",
      min_trust: "unverified",
      max_tlp: "TLP:CLEAR",
      bundles: [],
      tables: {
        catalog_nodes: {
          ndjson: "tables/catalog_nodes.ndjson",
          csv: null,
          rows: 5,
          sha256: "abc1234567890",
        },
        catalog_edges: {
          ndjson: "tables/catalog_edges.ndjson",
          csv: null,
          rows: 0,
          sha256: "def4567890123",
        },
        catalog_variables: {
          ndjson: "tables/catalog_variables.ndjson",
          csv: null,
          rows: 3,
          sha256: "ghi7890123456",
        },
        bundle_summaries: {
          ndjson: "tables/bundle_summaries.ndjson",
          csv: null,
          rows: 3,
          sha256: "jkl0123456789",
        },
      },
      packs: {
        docs: [
          {
            path: "packs/docs-ine-dpa-000.json",
            bundle_slug: "ine-dpa",
            bytes: 1024,
            sha256: "docsha1111111111",
          },
          {
            path: "packs/docs-bcb-semanal-000.json",
            bundle_slug: "bcb-semanal",
            bytes: 1024,
            sha256: "docsha2222222222",
          },
        ],
        previews: [
          {
            path: "packs/previews-ine-dpa-000.json",
            bundle_slug: "ine-dpa",
            bytes: 512,
            sha256: "prevsha111111111",
          },
        ],
      },
    },
    bundles: [
      {
        bundle_slug: "ine-dpa",
        bundle_id: "ine-dpa",
        title: "División Político-Administrativa (INE)",
        description: "Departamentos y municipios oficiales de Bolivia.",
        base_uri: null,
        did: null,
        concept_count: 2,
        variable_count: 5,
        license: "CC-BY-4.0",
        commit_sha: "abcdef1234567890",
      },
      {
        bundle_slug: "bcb-semanal",
        bundle_id: "bcb-semanal",
        title: "Indicadores Semanales del BCB",
        description: "Reservas internacionales netas y liquidez financiera.",
        base_uri: null,
        did: null,
        concept_count: 2,
        variable_count: 4,
        license: "CC-BY-4.0",
        commit_sha: "1234567890abcdef",
      },
      {
        bundle_slug: "privado-interno",
        bundle_id: "privado-interno",
        title: "Paquete Restringido",
        description: "No permitido para agentes externos.",
        base_uri: null,
        did: null,
        concept_count: 1,
        variable_count: 1,
        license: "CC-BY-4.0",
      },
    ],
    nodes: [
      {
        node_key: "ine-dpa:departamentos",
        bundle_slug: "ine-dpa",
        concept_id: "departamentos",
        rel_path: "departamentos.md",
        title: "Departamentos de Bolivia",
        summary: "Clasificador oficial de los 9 departamentos.",
        okf_type: "Classification",
        odkn_category: "classification",
        status: "active",
        access_rights: "PUBLIC",
        access_tier_hint: "L0",
        access_kinds_pipe: "direct",
        auth_schemes_pipe: "",
        effective_tlp: "TLP:CLEAR",
        trust_tier: "machine-confirmed",
        crypto_tier: "none",
        origin_verified: false,
        primary_signer_role: null,
        primary_signer_subject: null,
        primary_media_type: "text/csv",
        drift_status: "ok",
        is_stale: false,
        crypto_verified: false,
        allow_external_llm_context: true,
        has_odrl_policy: false,
        tags_pipe: "geoespacial|territorio",
        temporal_start: "2012-01-01",
        temporal_end: "2026-12-31",
        periodicity: "anual",
        bbox_west: -69.64,
        bbox_south: -22.9,
        bbox_east: -57.45,
        bbox_north: -9.67,
        doc_pack: "packs/docs-ine-dpa-000.json",
        preview_pack: "packs/previews-ine-dpa-000.json",
      },
      {
        node_key: "ine-dpa:poblacion_depto",
        bundle_slug: "ine-dpa",
        concept_id: "poblacion_depto",
        rel_path: "poblacion_depto.md",
        title: "Población por Departamento",
        summary: "Censo y proyecciones demográficas departamentales.",
        okf_type: "Dataset",
        odkn_category: "dataset",
        status: "active",
        access_rights: "PUBLIC",
        access_tier_hint: "L0",
        access_kinds_pipe: "direct",
        auth_schemes_pipe: "",
        effective_tlp: "TLP:CLEAR",
        trust_tier: "machine-confirmed",
        crypto_tier: "none",
        origin_verified: false,
        primary_signer_role: null,
        primary_signer_subject: null,
        primary_media_type: "text/csv",
        drift_status: "ok",
        is_stale: false,
        crypto_verified: false,
        allow_external_llm_context: true,
        has_odrl_policy: false,
        tags_pipe: "demografia|territorio",
        temporal_start: "2024-01-01",
        temporal_end: "2024-12-31",
        periodicity: "decenal",
        bbox_west: null,
        bbox_south: null,
        bbox_east: null,
        bbox_north: null,
        doc_pack: "packs/docs-ine-dpa-000.json",
        preview_pack: null,
      },
      {
        node_key: "bcb-semanal:dataset",
        bundle_slug: "bcb-semanal",
        concept_id: "dataset",
        rel_path: "dataset.md",
        title: "Serie Semanal de Reservas Internacionales",
        summary: "Indicadores monetarios y reservas del Banco Central de Bolivia.",
        okf_type: "Dataset",
        odkn_category: "dataset",
        status: "active",
        access_rights: "PUBLIC",
        access_tier_hint: "L0",
        access_kinds_pipe: "direct",
        auth_schemes_pipe: "",
        effective_tlp: "TLP:CLEAR",
        trust_tier: "machine-confirmed",
        crypto_tier: "none",
        origin_verified: false,
        primary_signer_role: null,
        primary_signer_subject: null,
        primary_media_type: "text/csv",
        drift_status: "ok",
        is_stale: false,
        crypto_verified: false,
        allow_external_llm_context: true,
        has_odrl_policy: false,
        tags_pipe: "economia|finanzas",
        temporal_start: "2010-01-01",
        temporal_end: "2026-12-15",
        periodicity: "semanal",
        bbox_west: null,
        bbox_south: null,
        bbox_east: null,
        bbox_north: null,
        doc_pack: "packs/docs-bcb-semanal-000.json",
        preview_pack: null,
      },
      {
        node_key: "bcb-semanal:views/evolucion_rin",
        bundle_slug: "bcb-semanal",
        concept_id: "evolucion_rin",
        rel_path: "views/evolucion_rin.md",
        title: "Evolución de las Reservas Internacionales Netas",
        summary: "Serie semanal precalculada de RIN en millones de USD.",
        okf_type: "View",
        odkn_category: "view",
        status: "active",
        access_rights: "PUBLIC",
        access_tier_hint: "L0",
        access_kinds_pipe: "direct",
        auth_schemes_pipe: "",
        effective_tlp: "TLP:CLEAR",
        trust_tier: "machine-confirmed",
        crypto_tier: "none",
        origin_verified: false,
        primary_signer_role: null,
        primary_signer_subject: null,
        primary_media_type: "application/json",
        drift_status: "ok",
        is_stale: false,
        crypto_verified: false,
        allow_external_llm_context: true,
        has_odrl_policy: false,
        tags_pipe: "economia|reservas|bcb",
        temporal_start: "2015-01-01",
        temporal_end: "2026-12-15",
        periodicity: "semanal",
        bbox_west: null,
        bbox_south: null,
        bbox_east: null,
        bbox_north: null,
        doc_pack: "packs/docs-bcb-semanal-000.json",
        preview_pack: null,
      },
      {
        node_key: "privado-interno:secreto",
        bundle_slug: "privado-interno",
        concept_id: "secreto",
        rel_path: "secreto.md",
        title: "Registro Interno Restringido",
        summary: "Dato con acceso restringido L2.",
        okf_type: "Dataset",
        odkn_category: "dataset",
        status: "active",
        access_rights: "RESTRICTED",
        access_tier_hint: "L2",
        access_kinds_pipe: "restricted",
        auth_schemes_pipe: "",
        effective_tlp: "TLP:AMBER",
        trust_tier: "unverified",
        crypto_tier: "none",
        origin_verified: false,
        primary_signer_role: null,
        primary_signer_subject: null,
        primary_media_type: "text/csv",
        drift_status: "ok",
        is_stale: false,
        crypto_verified: false,
        allow_external_llm_context: false,
        has_odrl_policy: true,
        tags_pipe: "interno",
        temporal_start: null,
        temporal_end: null,
        periodicity: null,
        bbox_west: null,
        bbox_south: null,
        bbox_east: null,
        bbox_north: null,
        doc_pack: "",
        preview_pack: null,
      },
    ],
    federation: null,
    viewPreviews: {
      schema_version: "1.0.0",
      generated_at: "2026-12-30T00:00:00Z",
      items: {
        "bcb-semanal:views/evolucion_rin": {
          view_key: "bcb-semanal:views/evolucion_rin",
          bundle_slug: "bcb-semanal",
          view_path: "views/evolucion_rin",
          source_node_key: "bcb-semanal:dataset",
          status: "ok",
          chart_kind: "line",
          x_title: "Fecha",
          y_title: "RIN (Millones USD)",
          unit: "Millones USD",
          bars: [],
          series: [
            {
              name: "RIN Total",
              points: [
                { x: "2025-01-01", y: 1976 },
                { x: "2026-01-01", y: 2150 },
              ],
            },
            {
              name: "Oro",
              points: [
                { x: "2025-01-01", y: 1800 },
                { x: "2026-01-01", y: 1920 },
              ],
            },
          ],
        },
      },
    },
    attributionsIndex: {
      generated_at: "2026-12-30T00:00:00Z",
      by_node: {
        "bcb-semanal:views/evolucion_rin": {
          attributions: [
            { name: "Banco Central de Bolivia (BCB)", role: "publisher" },
          ],
          has_contract: true,
          has_observed_profile: true,
          has_classification: false,
          direct_l0: true,
        },
      },
      by_bundle: {
        "ine-dpa": [
          { name: "Instituto Nacional de Estadística (INE)", role: "publisher" },
        ],
        "bcb-semanal": [
          { name: "Banco Central de Bolivia (BCB)", role: "publisher" },
        ],
      },
    },
    usageMetrics: {
      source_bundle: "datos-bo-stats",
      source_repo: "andres-chirinos/datos-bo-stats",
      generated_at: "2026-12-30T00:00:00Z",
      snapshot_date: "2026-12-30",
      summary: {
        repos_tracked: 10,
        unique_external_actors: 25,
        unique_actors_all: 30,
        stars_sum: 40,
        forks_sum: 12,
        bots_excluded: 3,
        github_views_total: 1000,
        github_views_unique: 500,
        github_clones_total: 200,
        github_clones_unique: 80,
        pypi_downloads_total: 350,
        zenodo_downloads_total: 120,
        zenodo_views_total: 400,
      },
      daily_series: [],
    },
    volumeQuality: null,
  };
}

function createStaticArtifactFetch(overrides: Record<string, string> = {}) {
  const variablesNdjson = [
    JSON.stringify({
      variable_row_key: "v1",
      bundle_slug: "ine-dpa",
      owner_node_key: "ine-dpa:poblacion_depto",
      owner_concept_id: "poblacion_depto",
      contract_path: "schema.json",
      contract_standard: "frictionless",
      resource_name: "poblacion",
      field_name: "codigo_departamento",
      field_type: "string",
      required: true,
      title: "Código de Departamento",
      description: "Código oficial INE de 2 dígitos para el departamento.",
      variable_node_key: null,
      classification_node_key: "ine-dpa:departamentos",
      effective_tlp: "TLP:CLEAR",
    }),
    JSON.stringify({
      variable_row_key: "v2",
      bundle_slug: "bcb-semanal",
      owner_node_key: "bcb-semanal:dataset",
      owner_concept_id: "dataset",
      contract_path: "schema.json",
      contract_standard: "frictionless",
      resource_name: "rin",
      field_name: "rin_millones_usd",
      field_type: "number",
      required: true,
      title: "Reservas Internacionales Netas",
      description: "Saldo semanal de reservas internacionales en millones de dólares.",
      variable_node_key: null,
      classification_node_key: null,
      unit: "Millones USD",
      effective_tlp: "TLP:CLEAR",
    }),
    JSON.stringify({
      variable_row_key: "v3",
      bundle_slug: "privado-interno",
      owner_node_key: "privado-interno:secreto",
      owner_concept_id: "secreto",
      contract_path: "schema.json",
      contract_standard: "frictionless",
      resource_name: "secreto",
      field_name: "clave_interna",
      field_type: "string",
      required: true,
      title: "Clave Privada",
      description: "No debe exponerse.",
      variable_node_key: null,
      classification_node_key: "ine-dpa:departamentos",
      effective_tlp: "TLP:AMBER",
    }),
  ].join("\n");

  const joinGraph = {
    schema_version: "1.0.0",
    generated_at: "2026-12-30T00:00:00Z",
    classifications: {
      "ine-dpa:departamentos": {
        title: "Departamentos de Bolivia",
        concepts: [
          {
            code: "01",
            canonical_name: "Chuquisaca",
            label: "Departamento de Chuquisaca",
            aliases: ["CHQ", "Sucre"],
          },
          {
            code: "02",
            canonical_name: "La Paz",
            label: "Departamento de La Paz",
            aliases: ["LPZ", "La Paz"],
          },
        ],
      },
    },
    pairs: [
      {
        source_node_key: "ine-dpa:poblacion_depto",
        target_node_key: "bcb-semanal:dataset",
        target_title: "Serie Semanal de Reservas Internacionales",
        classification: "ine-dpa:departamentos",
        mode: "crosswalk",
        strict_allowed: true,
        source_field: "codigo_departamento",
        target_field: "depto_id",
        left_crosswalk_node_key: null,
        right_crosswalk_node_key: "bcb-semanal:cw_deptos",
        non_bijective_cardinalities: [],
        cte_sql:
          "WITH left_ctx AS (SELECT * FROM poblacion_depto), right_ctx AS (SELECT * FROM bcb_semanal) SELECT * FROM left_ctx JOIN right_ctx USING (codigo_departamento);",
        raw_sql:
          "SELECT * FROM poblacion_depto l JOIN bcb_semanal r ON l.codigo_departamento = r.depto_id;",
        cte_concept_sql_template:
          "WITH left_ctx AS (SELECT * FROM poblacion_depto WHERE codigo_departamento = {{CONCEPT_CODE_SQL}}), right_ctx AS (SELECT * FROM bcb_semanal WHERE label = {{CONCEPT_LABEL_SQL}}) SELECT * FROM left_ctx JOIN right_ctx USING (codigo_departamento);",
        raw_concept_sql_template:
          "SELECT * FROM poblacion_depto WHERE codigo_departamento = {{CONCEPT_CODE_SQL}};",
      },
      {
        source_node_key: "ine-dpa:poblacion_depto",
        target_node_key: "ine-dpa:departamentos",
        target_title: "Departamentos de Bolivia",
        classification: "ine-dpa:departamentos",
        mode: "close_match_approx",
        strict_allowed: false,
        source_field: "codigo_departamento",
        target_field: "codigo",
        left_crosswalk_node_key: null,
        right_crosswalk_node_key: null,
        non_bijective_cardinalities: ["many_to_one"],
        cte_sql: "WITH left_ctx AS (SELECT 1), right_ctx AS (SELECT 1) SELECT * FROM left_ctx;",
        raw_sql: "SELECT 1;",
        cte_concept_sql_template: "SELECT {{CONCEPT_CODE_SQL}};",
        raw_concept_sql_template: "SELECT {{CONCEPT_CODE_SQL}};",
      },
    ],
  };

  const docsIneDpa = {
    pack_kind: "docs",
    bundle_slug: "ine-dpa",
    items: {
      "ine-dpa:departamentos": {
        node_key: "ine-dpa:departamentos",
        bundle_slug: "ine-dpa",
        concept_id: "departamentos",
        markdown_body: "Documentación oficial de los 9 departamentos de Bolivia.\n" + "x".repeat(5000),
        distributions: [
          {
            name: "departamentos.csv",
            ref: "https://raw.githubusercontent.com/datos-bo/ine-dpa/main/departamentos.csv",
            media_type: "text/csv",
            sha256: "1234567890abcdef1234567890abcdef",
          },
          {
            name: "inseguro.csv",
            ref: "http://insecure.example.com/bad.csv",
            media_type: "text/csv",
          },
        ],
        observed_profile: { status: "ok", checked_at: "2026-12-30T00:00:00Z" },
      },
      "ine-dpa:poblacion_depto": {
        node_key: "ine-dpa:poblacion_depto",
        bundle_slug: "ine-dpa",
        concept_id: "poblacion_depto",
        markdown_body: "Censo departamental.",
        distributions: [
          {
            name: "poblacion.parquet",
            ref: "https://raw.githubusercontent.com/datos-bo/ine-dpa/main/poblacion.parquet",
            media_type: "application/vnd.apache.parquet",
          },
        ],
        observed_profile: { status: "ok" },
      },
    },
  };

  const docsBcb = {
    pack_kind: "docs",
    bundle_slug: "bcb-semanal",
    items: {
      "bcb-semanal:views/evolucion_rin": {
        node_key: "bcb-semanal:views/evolucion_rin",
        bundle_slug: "bcb-semanal",
        concept_id: "evolucion_rin",
        markdown_body: "Vista editorial de RIN.",
        distributions: [],
        wiki_meta: {
          sources: [
            {
              id: "bcb-rin",
              title: "Informe Semanal BCB",
              doi: "10.5281/zenodo.99999999",
            },
          ],
        },
      },
    },
  };

  const previewsIneDpa = {
    pack_kind: "previews",
    bundle_slug: "ine-dpa",
    items: {
      "ine-dpa:departamentos": {
        node_key: "ine-dpa:departamentos",
        columns: [
          { name: "codigo", logical_type: "string" },
          { name: "nombre", logical_type: "string" },
        ],
        rows: [
          ["01", "Chuquisaca"],
          ["02", "La Paz"],
          ["03", "Cochabamba"],
        ],
        rows_sampled: 3,
        truncated: false,
      },
    },
  };

  const viewsBcb = {
    "bcb-semanal:views/evolucion_rin": {
      node_key: "bcb-semanal:views/evolucion_rin",
      bundle_slug: "bcb-semanal",
      view_path: "views/evolucion_rin",
      title: "Evolución de las Reservas Internacionales Netas",
      subtitle: "Saldo semanal reportado por el Banco Central de Bolivia",
      status: "ok",
      chart_kind: "line",
      unit: "Millones USD",
      time_field: "fecha",
      entity_field: "componente",
      value_fields: ["monto_musd"],
      columns: [
        { name: "fecha", label: "Fecha", type: "temporal" },
        { name: "componente", label: "Componente", type: "string" },
        { name: "monto_musd", label: "Millones USD", type: "number" },
      ],
      rows: [
        { fecha: "2025-01-01", componente: "RIN Total", monto_musd: 1976 },
        { fecha: "2026-01-01", componente: "RIN Total", monto_musd: 2150 },
        { fecha: "2026-01-01", componente: "Oro", monto_musd: 1920 },
      ],
      key_insights: [
        "Las reservas internacionales superaron 2.150 millones USD en enero de 2026.",
      ],
      sources_summary: [
        {
          producer: "Banco Central de Bolivia (BCB)",
          title: "Reporte Semanal de Reservas",
          url: "https://www.bcb.gob.bo/",
          periodicity: "semanal",
          updated_at: "2026-12-15",
        },
      ],
      sql_query: "SELECT fecha, componente, monto_musd FROM rin;",
    },
  };

  const fixtures: Record<string, string> = {
    "tables/catalog_variables.ndjson": variablesNdjson,
    "join_graph.json": JSON.stringify(joinGraph),
    "packs/docs-ine-dpa-000.json": JSON.stringify(docsIneDpa),
    "packs/docs-bcb-semanal-000.json": JSON.stringify(docsBcb),
    "packs/previews-ine-dpa-000.json": JSON.stringify(previewsIneDpa),
    "packs/views-bcb-semanal.json": JSON.stringify(viewsBcb),
    ...overrides,
  };

  const fetchSpy = vi.fn(async (input: RequestInfo | URL) => {
    const rawUrl = String(input);
    const cleanPath = rawUrl
      .replace(/^https?:\/\/[^/]+/, "")
      .replace(/\?.*$/, "")
      .replace(/^\/+/, "");
    const matchKey = Object.keys(fixtures).find(
      (k) => cleanPath === k || cleanPath.endsWith(`/${k}`)
    );
    if (!matchKey) {
      return new Response("Not found", { status: 404 });
    }
    return new Response(fixtures[matchKey], {
      status: 200,
      headers: { "Content-Type": "application/json; charset=utf-8" },
    });
  });

  return fetchSpy as unknown as typeof fetch & ReturnType<typeof vi.fn>;
}

describe("WebMCP imperative & declarative compliance", () => {
  afterEach(() => {
    while (mountedRoots.length > 0) {
      const item = mountedRoots.pop()!;
      act(() => {
        item.root.unmount();
      });
      item.host.remove();
    }
    delete (document as unknown as { modelContext?: unknown }).modelContext;
    delete (navigator as unknown as { modelContext?: unknown }).modelContext;
  });

  it("registers all 9 canonical offline tools + 4 legacy aliases on document.modelContext with AbortSignal and waitForToolsUntil", async () => {
    const registered: Array<{
      tool: WebMcpToolDefinition;
      options?: WebMcpRegisterOptions;
    }> = [];
    const waitForToolsUntil = vi.fn();

    const docContext: DocumentModelContext = {
      registerTool: vi.fn((tool, options) => {
        registered.push({ tool, options });
        return Promise.resolve();
      }),
      waitForToolsUntil,
    };

    Object.defineProperty(document, "modelContext", {
      value: docContext,
      configurable: true,
      writable: true,
    });

    const catalog = makeRichCatalog();
    const engine = new CatalogSearchEngine(catalog.bundles, catalog.nodes);
    const cleanupFn = registerWebMcpTools(catalog, engine);

    expect(registered).toHaveLength(ALL_EXPECTED_TOOL_NAMES.length);
    expect(registered.map((r) => r.tool.name)).toEqual(ALL_EXPECTED_TOOL_NAMES);

    for (const { tool, options } of registered) {
      expect(tool.annotations).toEqual({
        readOnlyHint: true,
        untrustedContentHint: false,
        consequentialHint: false,
      });
      expect(options?.signal).toBeInstanceOf(AbortSignal);
      expect(options?.signal?.aborted).toBe(false);
    }

    expect(waitForToolsUntil).toHaveBeenCalledTimes(1);

    cleanupFn();
    expect(registered[0].options?.signal?.aborted).toBe(true);
  });

  it("supports early boot registration (and registerEarlyWebMcpTools alias) before loadCoreCatalog resolves", async () => {
    const registered: WebMcpToolDefinition[] = [];
    Object.defineProperty(document, "modelContext", {
      value: {
        registerTool: vi.fn((tool: WebMcpToolDefinition) => {
          registered.push(tool);
          return Promise.resolve();
        }),
        waitForToolsUntil: vi.fn(),
      } satisfies DocumentModelContext,
      configurable: true,
      writable: true,
    });

    let resolveCatalog!: (v: {
      catalog: CoreCatalogData;
      searchEngine: CatalogSearchEngine;
    }) => void;
    const deferred = new Promise<{
      catalog: CoreCatalogData;
      searchEngine: CatalogSearchEngine;
    }>((res) => {
      resolveCatalog = res;
    });

    expect(registerEarlyWebMcpTools).toBe(registerWebMcpToolsEarly);
    const cleanupFn = registerWebMcpToolsEarly(() => deferred);

    expect(registered).toHaveLength(ALL_EXPECTED_TOOL_NAMES.length);
    const searchTool = registered.find((t) => t.name === "catalog_search")!;
    const execPromise = Promise.resolve(
      searchTool.execute({ query: "departamentos", limit: 5 })
    );

    const catalog = makeRichCatalog();
    const searchEngine = new CatalogSearchEngine(catalog.bundles, catalog.nodes);
    resolveCatalog({ catalog, searchEngine });

    const result = (await execPromise) as {
      total: number;
      results: Array<{ bundle_slug: string; title: string }>;
    };
    expect(result.total).toBeGreaterThanOrEqual(1);
    expect(result.results[0]?.bundle_slug).toBe("ine-dpa");

    cleanupFn();
  });

  it("gracefully falls back to legacy navigator.modelContext when document.modelContext is absent", () => {
    const unregisterTool = vi.fn();
    const registerTool = vi.fn();
    Object.defineProperty(navigator, "modelContext", {
      value: { registerTool, unregisterTool },
      configurable: true,
      writable: true,
    });

    const catalog = makeRichCatalog();
    const engine = new CatalogSearchEngine(catalog.bundles, catalog.nodes);
    const cleanupFn = registerWebMcpTools(catalog, engine);

    expect(registerTool).toHaveBeenCalledTimes(ALL_EXPECTED_TOOL_NAMES.length);
    cleanupFn();
    expect(unregisterTool).toHaveBeenCalledTimes(ALL_EXPECTED_TOOL_NAMES.length);
  });

  it("calls document.modelContext.waitForToolsUntil even when registerTool returns void synchronously", () => {
    const waitForToolsUntil = vi.fn();
    const registerTool = vi.fn(() => undefined);

    Object.defineProperty(document, "modelContext", {
      value: {
        registerTool,
        waitForToolsUntil,
      } satisfies DocumentModelContext,
      configurable: true,
      writable: true,
    });

    const catalog = makeRichCatalog();
    const engine = new CatalogSearchEngine(catalog.bundles, catalog.nodes);
    const cleanupFn = registerWebMcpTools(catalog, engine);

    expect(registerTool).toHaveBeenCalledTimes(ALL_EXPECTED_TOOL_NAMES.length);
    expect(waitForToolsUntil).toHaveBeenCalledTimes(1);

    cleanupFn();
  });

  it("renders Declarative WebMCP attributes on TypesenseSearchBox and responds to agentInvoked submit", async () => {
    const catalog = makeRichCatalog();
    const engine = new CatalogSearchEngine(catalog.bundles, catalog.nodes);

    const host = mountReact(
      React.createElement(
        MemoryRouter,
        null,
        React.createElement(TypesenseSearchBox, { engine })
      )
    );

    const input = host.querySelector<HTMLInputElement>("#main-search-input")!;
    expect(input).not.toBeNull();
    expect(input.getAttribute("name")).toBe("q");
    expect(input.getAttribute("toolparamdescription")).toContain(
      "Texto o término de búsqueda"
    );

    const form = input.closest("form")!;
    expect(form.getAttribute("method")).toBe("get");
    expect(form.getAttribute("action")).toContain("catalogo");
    expect(form.getAttribute("toolname")).toBe("buscar_catalogo_datos_bo");
    expect(form.getAttribute("tooldescription")).toContain("Datos Bolivia");
    expect(form.hasAttribute("toolautosubmit")).toBe(true);

    act(() => {
      const setter = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value"
      )?.set;
      setter?.call(input, "departamentos");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });

    let capturedPromise: Promise<unknown> | null = null;
    const submitEv = new Event("submit", { bubbles: true, cancelable: true });
    Object.defineProperty(submitEv, "agentInvoked", { value: true });
    Object.defineProperty(submitEv, "respondWith", {
      value: (p: Promise<unknown>) => {
        capturedPromise = p;
      },
    });

    act(() => {
      form.dispatchEvent(submitEv);
    });

    expect(capturedPromise).not.toBeNull();
    const payload = (await capturedPromise!) as {
      query: string;
      total: number;
      items: Array<{ bundle_slug: string }>;
    };
    expect(payload.query).toBe("departamentos");
    expect(payload.total).toBeGreaterThanOrEqual(1);
    expect(payload.items[0]?.bundle_slug).toBe("ine-dpa");
  });

  it("mounts Declarative WebMCP search form in the live Layout DOM and responds to agentInvoked", async () => {
    const catalog = makeRichCatalog();
    const engine = new CatalogSearchEngine(catalog.bundles, catalog.nodes);

    mountReact(
      React.createElement(
        MemoryRouter,
        { initialEntries: ["/"] },
        React.createElement(Layout, { catalog, searchEngine: engine })
      )
    );

    const input = document.querySelector<HTMLInputElement>(
      'form[toolname="buscar_catalogo_datos_bo"] input[name="q"][toolparamdescription]'
    );
    expect(input).not.toBeNull();
    expect(input!.id).toBe("footer-webmcp-search-q");

    const form = input!.closest("form")!;
    expect(form.getAttribute("method")).toBe("get");
    expect(form.getAttribute("action")).toContain("catalogo");
    expect(form.getAttribute("tooldescription")).toContain("Datos Bolivia");
    expect(form.hasAttribute("toolautosubmit")).toBe(true);

    act(() => {
      const setter = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value"
      )?.set;
      setter?.call(input!, "departamentos");
      input!.dispatchEvent(new Event("input", { bubbles: true }));
    });

    let capturedPromise: Promise<unknown> | null = null;
    const submitEv = new Event("submit", { bubbles: true, cancelable: true });
    Object.defineProperty(submitEv, "agentInvoked", { value: true });
    Object.defineProperty(submitEv, "respondWith", {
      value: (p: Promise<unknown>) => {
        capturedPromise = p;
      },
    });

    act(() => {
      form.dispatchEvent(submitEv);
    });

    expect(capturedPromise).not.toBeNull();
    const payload = (await capturedPromise!) as {
      query: string;
      total: number;
      items: Array<{ bundle_slug: string }>;
    };
    expect(payload.query).toBe("departamentos");
    expect(payload.total).toBeGreaterThanOrEqual(1);
    expect(payload.items[0]?.bundle_slug).toBe("ine-dpa");
  });
});

describe("Offline WebMCP Engine — 9 canonical tools & 16 KiB truncation", () => {
  function getToolMap(fetchImpl = createStaticArtifactFetch()) {
    const catalog = makeRichCatalog();
    const searchEngine = new CatalogSearchEngine(catalog.bundles, catalog.nodes);
    const tools = buildWebMcpTools(catalog, searchEngine, {
      fetchImpl,
      assetBaseUrl: "https://static.test/datos-bo",
    });
    const byName = new Map(tools.map((t) => [t.name, t]));
    return { byName, fetchImpl };
  }

  it("1. catalog_search performs accent-insensitive search and enforces fail-closed governance", async () => {
    const { byName } = getToolMap();
    const tool = byName.get("catalog_search")!;

    // Accent-insensitive query ("poblacion" matches "Población por Departamento")
    const res = (await tool.execute({ query: "poblacion", entity_type: "Dataset" })) as {
      total: number;
      truncated: boolean;
      results: Array<{ node_key: string; entity_type: string; url: string }>;
    };
    expect(res.total).toBe(1);
    expect(res.truncated).toBe(false);
    expect(res.results[0].node_key).toBe("ine-dpa:poblacion_depto");
    expect(res.results[0].url).toBe(
      "https://www.andreschirinos.com/datos-bo/paquetes/ine-dpa/poblacion_depto"
    );

    // Governance gate hides restricted bundle and L2 node
    const blocked = (await tool.execute({ query: "restringido" })) as {
      total: number;
      results: unknown[];
    };
    expect(blocked.total).toBe(0);
    expect(blocked.results).toEqual([]);

    // Variable search mode
    const varRes = (await tool.execute({
      query: "reservas",
      entity_type: "Variable",
    })) as { total: number; results: Array<{ entity_type: string; bundle_slug: string }> };
    expect(varRes.total).toBe(1);
    expect(varRes.results[0].entity_type).toBe("Variable");
    expect(varRes.results[0].bundle_slug).toBe("bcb-semanal");

    // Rejects unknown parameters
    await expect(tool.execute({ unknown_param: 1 })).rejects.toThrow(InvalidParamsError);
  });

  it("2. catalog_get_concept returns safe HTTPS distributions, bbox, observed_profile, and 4 KiB bounded markdown_body", async () => {
    const { byName } = getToolMap();
    const tool = byName.get("catalog_get_concept")!;

    const res = (await tool.execute({
      node_key: "ine-dpa:departamentos",
      include_body: true,
    })) as {
      node_key: string;
      distributions: Array<{ name: string; ref: string }>;
      coverage: { bbox: number[] | null; periodicity: string | null };
      markdown_body: string;
      truncated: boolean;
    };

    expect(res.node_key).toBe("ine-dpa:departamentos");
    // Only HTTPS distribution survives (http:// insecure URL is filtered out)
    expect(res.distributions).toHaveLength(1);
    expect(res.distributions[0].ref).toMatch(/^https:\/\//);
    expect(res.coverage.bbox).toEqual([-69.64, -22.9, -57.45, -9.67]);
    expect(res.coverage.periodicity).toBe("anual");
    expect(utf8ByteLength(res.markdown_body)).toBeLessThanOrEqual(MAX_BODY_BYTES);
    expect(res.truncated).toBe(true);

    // Blocked node throws PermissionError
    await expect(
      tool.execute({ node_key: "privado-interno:secreto" })
    ).rejects.toMatchObject({ name: "ToolDomainError", errorType: "PermissionError" });

    // Missing node throws KeyError
    await expect(
      tool.execute({ node_key: "no-existe:nada" })
    ).rejects.toMatchObject({ name: "ToolDomainError", errorType: "KeyError" });
  });

  it("3. catalog_discover_variables filters by query/classification and attaches shared_concepts from join_graph.json", async () => {
    const { byName } = getToolMap();
    const tool = byName.get("catalog_discover_variables")!;

    const res = (await tool.execute({
      classification: "ine-dpa:departamentos",
    })) as {
      total: number;
      variables: Array<{ owner_node_key: string; name: string }>;
      shared_concepts: Array<{ code: string; label: string }>;
    };

    // Excludes restricted privado-interno:secreto variable
    expect(res.total).toBe(1);
    expect(res.variables[0].owner_node_key).toBe("ine-dpa:poblacion_depto");
    expect(res.variables[0].name).toBe("codigo_departamento");
    expect(res.shared_concepts).toHaveLength(2);
    expect(res.shared_concepts[1].code).toBe("02");
  });

  it("4. catalog_joinable lists semantically joinable datasets and respects strict_only", async () => {
    const { byName } = getToolMap();
    const tool = byName.get("catalog_joinable")!;

    const strictRes = (await tool.execute({
      node_key: "ine-dpa:poblacion_depto",
    })) as { pairs: Array<{ target_node_key: string; strict_allowed: boolean }> };
    expect(strictRes.pairs).toHaveLength(1);
    expect(strictRes.pairs[0].target_node_key).toBe("bcb-semanal:dataset");
    expect(strictRes.pairs[0].strict_allowed).toBe(true);

    const allRes = (await tool.execute({
      node_key: "ine-dpa:poblacion_depto",
      strict_only: false,
    })) as { pairs: Array<{ target_node_key: string }> };
    expect(allRes.pairs).toHaveLength(2);
  });

  it("5. catalog_join_sql generates CTE DuckDB SQL with human concept resolution and strict-mode enforcement", async () => {
    const { byName } = getToolMap();
    const tool = byName.get("catalog_join_sql")!;

    const res = (await tool.execute({
      left: "ine-dpa:poblacion_depto",
      right: "bcb-semanal",
      on: "ine-dpa:departamentos",
      concept: "2",
    })) as {
      strategy: string;
      resolved_concept: { code: string; label: string };
      sql: string;
    };

    expect(res.strategy).toBe("aggregated");
    expect(res.resolved_concept).toEqual({
      code: "02",
      label: "Departamento de La Paz",
    });
    expect(res.sql).toContain("WITH left_ctx");
    expect(res.sql).toContain("'02'");
    expect(res.sql).toContain("'Departamento de La Paz'");

    // Non-strict pair blocked without allow_close_match
    await expect(
      tool.execute({
        left: "ine-dpa:poblacion_depto",
        right: "ine-dpa:departamentos",
        on: "ine-dpa:departamentos",
      })
    ).rejects.toThrow(ToolDomainError);

    // Allowed when allow_close_match=true
    const approx = (await tool.execute({
      left: "ine-dpa:poblacion_depto",
      right: "ine-dpa:departamentos",
      on: "ine-dpa:departamentos",
      allow_close_match: true,
      strategy: "raw",
    })) as { mode: string; strategy: string; sql: string };
    expect(approx.mode).toBe("close_match_approx");
    expect(approx.strategy).toBe("raw");
    expect(approx.sql).toBe("SELECT 1;");
  });

  it("6. catalog_get_preview handles View metrics, compiled table_preview rows, and remote_deferred L0 URLs", async () => {
    const { byName } = getToolMap();
    const tool = byName.get("catalog_get_preview")!;

    // View metrics
    const viewRes = (await tool.execute({
      node_key: "bcb-semanal:views/evolucion_rin",
    })) as { status: string; kind: string; metrics: { chart_kind: string } };
    expect(viewRes.status).toBe("ok");
    expect(viewRes.kind).toBe("view");
    expect(viewRes.metrics.chart_kind).toBe("line");

    // Table preview with limit truncation
    const tableRes = (await tool.execute({
      node_key: "ine-dpa:departamentos",
      limit: 2,
    })) as {
      status: string;
      kind: string;
      columns: string[];
      rows: Array<{ codigo: string; nombre: string }>;
      truncated: boolean;
    };
    expect(tableRes.status).toBe("ok");
    expect(tableRes.kind).toBe("table_preview");
    expect(tableRes.columns).toEqual(["codigo", "nombre"]);
    expect(tableRes.rows).toHaveLength(2);
    expect(tableRes.rows[1].nombre).toBe("La Paz");
    expect(tableRes.truncated).toBe(true);

    // Remote deferred with direct HTTPS L0 URL
    const deferredRes = (await tool.execute({
      node_key: "ine-dpa:poblacion_depto",
    })) as { status: string; l0_url: string };
    expect(deferredRes.status).toBe("remote_deferred");
    expect(deferredRes.l0_url).toBe(
      "https://raw.githubusercontent.com/datos-bo/ine-dpa/main/poblacion.parquet"
    );
  });

  it("7. list_charts returns precomputed charts with metadata, topics, temporal coverage, and canonical URLs", async () => {
    const { byName } = getToolMap();
    const tool = byName.get("list_charts")!;

    const res = (await tool.execute({ topic: "economia", chart_kind: "line" })) as {
      total: number;
      charts: Array<{
        node_key: string;
        bundle_slug: string;
        chart_kind: string;
        unit: string;
        topics: string[];
        temporal_start: string;
        url: string;
        precomputed_pack_url: string;
      }>;
    };

    expect(res.total).toBe(1);
    expect(res.charts[0].node_key).toBe("bcb-semanal:views/evolucion_rin");
    expect(res.charts[0].chart_kind).toBe("line");
    expect(res.charts[0].unit).toBe("Millones USD");
    expect(res.charts[0].topics).toContain("economia");
    expect(res.charts[0].temporal_start).toBe("2015-01-01");
    expect(res.charts[0].url).toBe(
      "https://www.andreschirinos.com/datos-bo/paquetes/bcb-semanal/views/evolucion_rin"
    );
    expect(res.charts[0].precomputed_pack_url).toBe(
      "https://www.andreschirinos.com/datos-bo/packs/views-bcb-semanal.json"
    );
  });

  it("8. get_chart_data retrieves offline precomputed view rows, series, unit, sources, citation, and caches static packs", async () => {
    const fetchSpy = createStaticArtifactFetch();
    const { byName } = getToolMap(fetchSpy);
    const tool = byName.get("get_chart_data")!;

    const res = (await tool.execute({
      node_key: "bcb-semanal:views/evolucion_rin",
      entity: "oro",
    })) as {
      status: string;
      node_key: string;
      unit: string;
      rows: Array<{ componente: string; monto_musd: number }>;
      series: Array<{ name: string }>;
      sources: Array<{ producer: string }>;
      citation: {
        apa: string;
        bibtex: string;
        canonical_url: string;
        doi: string;
        license: string;
      };
    };

    expect(res.status).toBe("ok");
    expect(res.node_key).toBe("bcb-semanal:views/evolucion_rin");
    expect(res.unit).toBe("Millones USD");
    expect(res.rows).toHaveLength(1);
    expect(res.rows[0].componente).toBe("Oro");
    expect(res.series).toHaveLength(1);
    expect(res.series[0].name).toBe("Oro");
    expect(res.sources[0].producer).toBe("Banco Central de Bolivia (BCB)");
    expect(res.citation.license).toBe("CC-BY-4.0");
    expect(res.citation.doi).toBe("10.5281/zenodo.99999999");
    expect(res.citation.apa).toContain("Datos Bolivia");
    expect(res.citation.bibtex).toContain("@misc{");

    // Second call hits in-memory cache (0 additional fetch calls)
    const callsAfterFirst = fetchSpy.mock.calls.length;
    await tool.execute({ node_key: "evolucion_rin" });
    expect(fetchSpy.mock.calls.length).toBe(callsAfterFirst);
  });

  it("9. get_citation generates APA, BibTeX, and CSL-JSON with canonical URL, DOI, CC-BY-4.0, and snapshot date for bundles, concepts, and charts", async () => {
    const { byName } = getToolMap();
    const tool = byName.get("get_citation")!;

    // Bundle citation
    const bundleCit = (await tool.execute({ target: "ine-dpa" })) as {
      kind: string;
      canonical_url: string;
      doi: string;
      license: string;
      snapshot_date: string;
      apa: string;
      bibtex: string;
      csl_json: { type: string; DOI: string; URL: string; rights: string };
    };
    expect(bundleCit.kind).toBe("bundle");
    expect(bundleCit.canonical_url).toBe(
      "https://www.andreschirinos.com/datos-bo/paquetes/ine-dpa"
    );
    expect(bundleCit.doi).toBe("10.5281/zenodo.22986311");
    expect(bundleCit.license).toBe("CC-BY-4.0");
    expect(bundleCit.snapshot_date).toBe("2026-12-30");
    expect(bundleCit.apa).toContain("Instituto Nacional de Estadística (INE)");
    expect(bundleCit.bibtex).toContain("@dataset{");
    expect(bundleCit.csl_json.type).toBe("dataset");
    expect(bundleCit.csl_json.rights).toBe("CC-BY-4.0");

    // Chart/view citation with source DOI
    const viewCit = (await tool.execute({
      node_key: "bcb-semanal:views/evolucion_rin",
    })) as {
      kind: string;
      doi: string;
      canonical_url: string;
      csl_json: { DOI: string };
    };
    expect(viewCit.kind).toBe("view");
    expect(viewCit.doi).toBe("10.5281/zenodo.99999999");
    expect(viewCit.csl_json.DOI).toBe("10.5281/zenodo.99999999");
    expect(viewCit.canonical_url).toBe(
      "https://www.andreschirinos.com/datos-bo/paquetes/bcb-semanal/views/evolucion_rin"
    );

    // Concept citation with SHA-256 fixity
    const conceptCit = (await tool.execute({
      target: "ine-dpa:departamentos",
    })) as {
      kind: string;
      fixity: { commit_sha: string | null; sha256: string | null };
    };
    expect(conceptCit.kind).toBe("concept");
    expect(conceptCit.fixity.commit_sha).toBe("abcdef1234567890");
    expect(conceptCit.fixity.sha256).toBe("1234567890abcdef1234567890abcdef");

    // Blocked resource throws PermissionError
    await expect(tool.execute({ target: "privado-interno" })).rejects.toMatchObject({
      name: "ToolDomainError",
      errorType: "PermissionError",
    });
  });

  it("enforces 16 KiB valid-JSON payload truncation on oversized results and precomputed chart data", async () => {
    // Direct serializeBoundedJson check
    const hugePayload = {
      truncated: false,
      rows: Array.from({ length: 400 }, (_, i) => ({
        idx: i,
        label: `Departamento_${i}_${"áéíóú".repeat(12)}`,
        value: i * 100,
      })),
    };
    const serialized = serializeBoundedJson(hugePayload);
    expect(utf8ByteLength(serialized)).toBeLessThanOrEqual(MAX_PAYLOAD_BYTES);
    const parsed = JSON.parse(serialized) as { truncated: boolean; rows: unknown[] };
    expect(parsed.truncated).toBe(true);
    expect(parsed.rows.length).toBeGreaterThan(0);
    expect(parsed.rows.length).toBeLessThan(400);

    // End-to-end get_chart_data with > 16 KiB static precomputed rows
    const hugeViewPack = {
      "bcb-semanal:views/evolucion_rin": {
        node_key: "bcb-semanal:views/evolucion_rin",
        bundle_slug: "bcb-semanal",
        view_path: "views/evolucion_rin",
        title: "Evolución RIN Masiva",
        subtitle: "Serie extensa",
        status: "ok",
        chart_kind: "line",
        unit: "Millones USD",
        value_fields: ["monto_musd"],
        columns: [{ name: "fecha", label: "Fecha", type: "temporal" }],
        rows: Array.from({ length: 200 }, (_, i) => ({
          fecha: `2026-01-${String((i % 28) + 1).padStart(2, "0")}`,
          descripcion: `Observación semanal detallada número ${i} ${"datos ".repeat(20)}`,
          monto_musd: 2000 + i,
        })),
        key_insights: [],
        sources_summary: [],
        sql_query: "SELECT 1;",
      },
    };
    const fetchSpy = createStaticArtifactFetch({
      "packs/views-bcb-semanal.json": JSON.stringify(hugeViewPack),
    });
    const { byName } = getToolMap(fetchSpy);
    const chartRes = (await byName.get("get_chart_data")!.execute({
      node_key: "bcb-semanal:views/evolucion_rin",
      limit: 200,
    })) as { truncated: boolean; rows: unknown[] };

    expect(chartRes.truncated).toBe(true);
    expect(utf8ByteLength(JSON.stringify(chartRes))).toBeLessThanOrEqual(
      MAX_PAYLOAD_BYTES
    );
    expect(chartRes.rows.length).toBeLessThan(200);
  });
});
