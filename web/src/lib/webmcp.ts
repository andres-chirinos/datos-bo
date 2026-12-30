import type { CoreCatalogData } from "./catalogClient";
import { scrubLayer1TextEs } from "./humanLabels";
import { buildBundlePath } from "./routing";
import type { CatalogSearchEngine } from "./searchEngine";

export interface WebMcpJsonSchema {
  type: "object";
  properties: Record<
    string,
    {
      type: string;
      description: string;
      enum?: string[];
    }
  >;
  required?: string[];
  additionalProperties?: boolean;
}

export interface WebMcpToolDefinition<TInput = Record<string, unknown>> {
  name: string;
  description: string;
  inputSchema: WebMcpJsonSchema;
  execute: (input: TInput) => Promise<unknown> | unknown;
}

interface NavigatorModelContext {
  registerTool?: (tool: WebMcpToolDefinition) => void | (() => void);
  unregisterTool?: (name: string) => void;
  provideContext?: (context: { tools: WebMcpToolDefinition[] }) => void;
  clearContext?: () => void;
}

interface NavigatorWithModelContext extends Navigator {
  modelContext?: NavigatorModelContext;
}

function resolveCatalogBaseUrl(catalog: CoreCatalogData): string {
  const raw =
    catalog.config?.catalog_url || "https://www.andreschirinos.com/datos-bo";
  return raw
    .trim()
    .replace(
      /^https?:\/\/andreschirinos\.com(?=\/|$)/i,
      "https://www.andreschirinos.com"
    )
    .replace(/\/+$/, "");
}

function clampLimit(raw: unknown, fallback = 20, max = 50): number {
  const n = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return Math.min(Math.floor(n), max);
}

function normalizeText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

export function buildWebMcpTools(
  catalog: CoreCatalogData,
  searchEngine: CatalogSearchEngine
): WebMcpToolDefinition[] {
  const baseUrl = resolveCatalogBaseUrl(catalog);

  const searchCatalogTool: WebMcpToolDefinition = {
    name: "search_catalog",
    description:
      "Busca paquetes de datos, conjuntos de datos, gráficas, variables y conceptos públicos en el catálogo de Datos Bolivia.",
    inputSchema: {
      type: "object",
      properties: {
        query: {
          type: "string",
          description: "Texto o término de búsqueda en español o identificador.",
        },
        type: {
          type: "string",
          description:
            "Filtro opcional por tipo de entidad (por ejemplo: Bundle, Dataset, View, Concept, Variable, Classification, Crosswalk).",
        },
        limit: {
          type: "number",
          description: "Número máximo de resultados a devolver (predeterminado: 20, máximo: 50).",
        },
      },
      required: ["query"],
      additionalProperties: false,
    },
    execute: (input) => {
      const query = String(input?.query ?? "").trim();
      const rawType = typeof input?.type === "string" ? input.type.trim() : "";
      const limit = clampLimit(input?.limit, 20, 50);

      const result = searchEngine.search(
        query,
        rawType ? { entityType: rawType } : {}
      );

      return {
        query,
        type_filter: rawType || null,
        total: result.total,
        returned: Math.min(result.hits.length, limit),
        items: result.hits.slice(0, limit).map((hit) => ({
          id: hit.id,
          kind: hit.kind,
          entity_type: hit.entity_type,
          bundle_slug: hit.bundle_slug,
          bundle_title: scrubLayer1TextEs(hit.bundle_title),
          title: scrubLayer1TextEs(hit.title),
          summary: scrubLayer1TextEs(hit.summary),
          route: hit.route,
          url: `${baseUrl}${hit.route}`,
          markdown_url: `${baseUrl}${hit.route}.md`,
        })),
      };
    },
  };

  const listBundlesTool: WebMcpToolDefinition = {
    name: "list_bundles",
    description:
      "Lista los paquetes de datos públicos disponibles en Datos Bolivia, con filtros opcionales por tema/dominio o calidad mínima.",
    inputSchema: {
      type: "object",
      properties: {
        domain: {
          type: "string",
          description:
            "Palabra clave o dominio temático opcional (ej. salud, economia, territorio, energia, justicia).",
        },
        min_quality: {
          type: "number",
          description:
            "Filtro opcional de calidad mínima (0 a 100) basada en cobertura de esquemas, descargas y perfiles verificados.",
        },
        limit: {
          type: "number",
          description: "Número máximo de paquetes a devolver (predeterminado: 50, máximo: 100).",
        },
      },
      additionalProperties: false,
    },
    execute: (input) => {
      const domainNeedle =
        typeof input?.domain === "string" ? normalizeText(input.domain) : "";
      const minQualityRaw =
        typeof input?.min_quality === "number"
          ? input.min_quality
          : Number(input?.min_quality);
      const hasMinQuality =
        input?.min_quality !== undefined &&
        input?.min_quality !== null &&
        Number.isFinite(minQualityRaw);
      const limit = clampLimit(input?.limit, 50, 100);

      const vqByBundle = catalog.volumeQuality?.by_bundle ?? {};

      const enriched = catalog.bundles.map((bundle) => {
        const vq = vqByBundle[bundle.bundle_slug];
        const totalNodes = Math.max(vq?.node_count ?? bundle.concept_count ?? 1, 1);
        const qualityScore = vq
          ? Math.round(
              ((vq.nodes_with_download +
                vq.nodes_with_schema +
                vq.nodes_with_profile +
                vq.nodes_drift_ok) /
                (4 * totalNodes)) *
                100
            )
          : null;
        const route = buildBundlePath(bundle.bundle_slug);
        return {
          bundle_slug: bundle.bundle_slug,
          title: scrubLayer1TextEs(bundle.title) || bundle.bundle_slug,
          description: scrubLayer1TextEs(bundle.description || ""),
          license: bundle.license || "CC-BY-4.0",
          concept_count: bundle.concept_count,
          variable_count: bundle.variable_count,
          quality_score: qualityScore,
          effective_rows: vq?.effective_rows ?? null,
          route,
          url: `${baseUrl}${route}`,
          markdown_url: `${baseUrl}${route}.md`,
          dashboard_url: bundle.dashboard_url || null,
        };
      });

      const filtered = enriched.filter((item) => {
        if (domainNeedle) {
          const hay = normalizeText(
            `${item.bundle_slug} ${item.title} ${item.description}`
          );
          if (!hay.includes(domainNeedle)) return false;
        }
        if (hasMinQuality) {
          if (item.quality_score === null || item.quality_score < minQualityRaw) {
            return false;
          }
        }
        return true;
      });

      return {
        domain_filter: domainNeedle || null,
        min_quality_filter: hasMinQuality ? minQualityRaw : null,
        total: filtered.length,
        items: filtered.slice(0, limit),
      };
    },
  };

  const getBundleSummaryTool: WebMcpToolDefinition = {
    name: "get_bundle_summary",
    description:
      "Devuelve el resumen estructurado de un paquete de datos específico de Datos Bolivia a partir de su identificador (slug).",
    inputSchema: {
      type: "object",
      properties: {
        slug: {
          type: "string",
          description:
            "Identificador único del paquete (por ejemplo: ine-dpa, bcb-semanal, censo-2024).",
        },
      },
      required: ["slug"],
      additionalProperties: false,
    },
    execute: (input) => {
      const slug = String(input?.slug ?? "").trim().toLowerCase();
      const bundle = catalog.bundles.find(
        (b) => b.bundle_slug.toLowerCase() === slug
      );
      if (!bundle) {
        return {
          found: false,
          slug,
          error: `No se encontró el paquete '${slug}'.`,
        };
      }

      const route = buildBundlePath(bundle.bundle_slug);
      const nodes = catalog.nodes.filter(
        (n) => n.bundle_slug === bundle.bundle_slug
      );
      const countsByType: Record<string, number> = {};
      for (const n of nodes) {
        const t = n.okf_type || "Concept";
        countsByType[t] = (countsByType[t] || 0) + 1;
      }

      const attributions =
        catalog.attributionsIndex?.by_bundle?.[bundle.bundle_slug] ?? [];
      const volumeQuality =
        catalog.volumeQuality?.by_bundle?.[bundle.bundle_slug] ?? null;

      return {
        found: true,
        bundle_slug: bundle.bundle_slug,
        title: scrubLayer1TextEs(bundle.title) || bundle.bundle_slug,
        description: scrubLayer1TextEs(bundle.description || ""),
        license: bundle.license || "CC-BY-4.0",
        concept_count: bundle.concept_count,
        variable_count: bundle.variable_count,
        counts_by_type: countsByType,
        attributions: attributions.map((a) => ({
          name: scrubLayer1TextEs(a.name),
          role: a.role,
          uri: a.uri || null,
        })),
        volume_quality: volumeQuality,
        route,
        url: `${baseUrl}${route}`,
        markdown_url: `${baseUrl}${route}.md`,
        repo_url: bundle.repo_url || null,
        dashboard_url: bundle.dashboard_url || null,
        sample_nodes: nodes.slice(0, 20).map((n) => ({
          node_key: n.node_key,
          title: scrubLayer1TextEs(n.title),
          type: n.okf_type,
          summary: scrubLayer1TextEs(n.summary || ""),
        })),
      };
    },
  };

  const getUsageStatsTool: WebMcpToolDefinition = {
    name: "get_usage_stats",
    description:
      "Devuelve las métricas globales del catálogo Datos Bolivia: total de paquetes, recursos por tipo, cobertura verificada y estadísticas de adopción.",
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
    execute: () => {
      const countsByType: Record<string, number> = {};
      for (const n of catalog.nodes) {
        const t = n.okf_type || "Concept";
        countsByType[t] = (countsByType[t] || 0) + 1;
      }

      return {
        site_title:
          scrubLayer1TextEs(catalog.config?.site_title || "Datos Bolivia") ||
          "Datos Bolivia",
        catalog_url: baseUrl,
        generated_at: catalog.manifest?.generated_at || null,
        totals: {
          bundles: catalog.bundles.length,
          nodes: catalog.nodes.length,
          views: countsByType["View"] || 0,
          datasets: countsByType["Dataset"] || 0,
          variables: catalog.bundles.reduce(
            (acc, b) => acc + (b.variable_count || 0),
            0
          ),
          counts_by_type: countsByType,
        },
        usage_metrics: catalog.usageMetrics?.summary ?? null,
        usage_snapshot_date: catalog.usageMetrics?.snapshot_date ?? null,
        volume_quality_totals: catalog.volumeQuality?.totals ?? null,
        endpoints: {
          api_index: `${baseUrl}/api/index.json`,
          api_bundles: `${baseUrl}/api/bundles.json`,
          api_stats: `${baseUrl}/api/stats.json`,
          llms_txt: `${baseUrl}/llms.txt`,
          agent_skills: `${baseUrl}/.well-known/agent-skills.json`,
        },
      };
    },
  };

  return [
    searchCatalogTool,
    listBundlesTool,
    getBundleSummaryTool,
    getUsageStatsTool,
  ];
}

/**
 * Registers Datos Bolivia structured tools on `navigator.modelContext` (WebMCP)
 * when supported by the browser, and returns a cleanup callback for unmount.
 * Gracefully no-ops in browsers or test environments without WebMCP support.
 */
export function registerWebMcpTools(
  catalog: CoreCatalogData,
  searchEngine: CatalogSearchEngine
): () => void {
  if (typeof navigator === "undefined") {
    return () => {};
  }

  const nav = navigator as NavigatorWithModelContext;
  const modelContext = nav.modelContext;
  if (!modelContext || typeof modelContext !== "object") {
    return () => {};
  }

  const tools = buildWebMcpTools(catalog, searchEngine);
  const disposers: Array<() => void> = [];
  let usedProvideContext = false;

  try {
    if (typeof modelContext.registerTool === "function") {
      for (const tool of tools) {
        const maybeDispose = modelContext.registerTool(tool);
        if (typeof maybeDispose === "function") {
          disposers.push(maybeDispose);
        } else if (typeof modelContext.unregisterTool === "function") {
          const unregister = modelContext.unregisterTool.bind(modelContext);
          disposers.push(() => unregister(tool.name));
        }
      }
    } else if (typeof modelContext.provideContext === "function") {
      modelContext.provideContext({ tools });
      usedProvideContext = true;
    }
  } catch {
    // Non-fatal: ignore browser WebMCP registration failures
  }

  return () => {
    for (const dispose of disposers) {
      try {
        dispose();
      } catch {
        // Ignore cleanup errors
      }
    }
    if (usedProvideContext && typeof modelContext.clearContext === "function") {
      try {
        modelContext.clearContext();
      } catch {
        // Ignore cleanup errors
      }
    }
  };
}
