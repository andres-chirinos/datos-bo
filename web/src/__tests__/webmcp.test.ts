import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import type { CoreCatalogData } from "../lib/catalogClient";
import { CatalogSearchEngine } from "../lib/searchEngine";
import {
  registerWebMcpTools,
  registerWebMcpToolsEarly,
  type DocumentModelContext,
  type WebMcpRegisterOptions,
  type WebMcpToolDefinition,
} from "../lib/webmcp";
import { Layout } from "../components/Layout";
import { TypesenseSearchBox } from "../components/TypesenseSearchBox";

const mountedRoots: Array<{ root: Root; host: HTMLDivElement }> = [];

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

function makeMinimalCatalog(): CoreCatalogData {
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
      featured_view_keys: [],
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
          rows: 1,
          sha256: "abc123",
        },
        catalog_edges: {
          ndjson: "tables/catalog_edges.ndjson",
          csv: null,
          rows: 0,
          sha256: "def456",
        },
        catalog_variables: {
          ndjson: "tables/catalog_variables.ndjson",
          csv: null,
          rows: 0,
          sha256: "ghi789",
        },
        bundle_summaries: {
          ndjson: "tables/bundle_summaries.ndjson",
          csv: null,
          rows: 1,
          sha256: "jkl012",
        },
      },
      packs: { docs: [], previews: [] },
    },
    bundles: [
      {
        bundle_slug: "ine-dpa",
        bundle_id: "ine-dpa",
        title: "División Político-Administrativa (INE)",
        description: "Departamentos y municipios oficiales de Bolivia.",
        base_uri: null,
        did: null,
        concept_count: 1,
        variable_count: 5,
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
        temporal_start: null,
        temporal_end: null,
        periodicity: null,
        bbox_west: null,
        bbox_south: null,
        bbox_east: null,
        bbox_north: null,
        doc_pack: "packs/docs-ine-dpa-000.json",
        preview_pack: null,
      },
    ],
    federation: null,
    viewPreviews: null,
    attributionsIndex: null,
    usageMetrics: null,
    volumeQuality: null,
  };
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

  it("registers all 4 read-only tools on document.modelContext with AbortSignal and waitForToolsUntil", async () => {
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

    const catalog = makeMinimalCatalog();
    const engine = new CatalogSearchEngine(catalog.bundles, catalog.nodes);
    const cleanupFn = registerWebMcpTools(catalog, engine);

    expect(registered).toHaveLength(4);
    expect(registered.map((r) => r.tool.name)).toEqual([
      "search_catalog",
      "list_bundles",
      "get_bundle_summary",
      "get_usage_stats",
    ]);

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

  it("supports early boot registration before loadCoreCatalog resolves and lazily awaits catalog on execute", async () => {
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

    const cleanupFn = registerWebMcpToolsEarly(() => deferred);

    expect(registered).toHaveLength(4);
    const searchTool = registered.find((t) => t.name === "search_catalog")!;
    const execPromise = Promise.resolve(
      searchTool.execute({ query: "departamentos", limit: 5 })
    );

    const catalog = makeMinimalCatalog();
    const searchEngine = new CatalogSearchEngine(catalog.bundles, catalog.nodes);
    resolveCatalog({ catalog, searchEngine });

    const result = (await execPromise) as {
      total: number;
      items: Array<{ bundle_slug: string; title: string }>;
    };
    expect(result.total).toBeGreaterThanOrEqual(1);
    expect(result.items[0]?.bundle_slug).toBe("ine-dpa");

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

    const catalog = makeMinimalCatalog();
    const engine = new CatalogSearchEngine(catalog.bundles, catalog.nodes);
    const cleanupFn = registerWebMcpTools(catalog, engine);

    expect(registerTool).toHaveBeenCalledTimes(4);
    cleanupFn();
    expect(unregisterTool).toHaveBeenCalledTimes(4);
  });

  it("renders Declarative WebMCP attributes on TypesenseSearchBox and responds to agentInvoked submit", async () => {
    const catalog = makeMinimalCatalog();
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

    const catalog = makeMinimalCatalog();
    const engine = new CatalogSearchEngine(catalog.bundles, catalog.nodes);
    const cleanupFn = registerWebMcpTools(catalog, engine);

    expect(registerTool).toHaveBeenCalledTimes(4);
    expect(waitForToolsUntil).toHaveBeenCalledTimes(1);

    cleanupFn();
  });

  it("mounts Declarative WebMCP search form in the live Layout DOM and responds to agentInvoked", async () => {
    const catalog = makeMinimalCatalog();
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
