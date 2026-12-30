import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter, useNavigate } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AppRoutes } from "../App";
import { mergeEnvironmentDashboards } from "../components/DashboardCard";
import { resolveSpaDocumentTitle } from "../components/Layout";
import type { CoreCatalogData } from "../lib/catalogClient";
import { CatalogSearchEngine } from "../lib/searchEngine";
import type {
  BundleSummaryRow,
  CatalogNodeRow,
  JoinGraph,
  SharedEntityRecord,
} from "../types/catalog";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

function buildWhiteBoxCatalogFixture(): {
  catalog: CoreCatalogData;
  searchEngine: CatalogSearchEngine;
  sharedEntities: SharedEntityRecord[];
  joinGraph: JoinGraph;
} {
  const bundles: BundleSummaryRow[] = [
    {
      bundle_slug: "ine-dpa",
      bundle_id: "did:web:datos.bo:ine-dpa",
      title: "División Político-Administrativa (INE)",
      description: "Clasificador territorial oficial de Bolivia.",
      base_uri: "https://www.andreschirinos.com/datos-bo/paquetes/ine-dpa",
      did: "did:web:datos.bo:ine-dpa",
      concept_count: 3,
      variable_count: 10,
      commit_sha: "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678",
      license: "CC-BY-4.0",
    },
    {
      bundle_slug: "bcb-semanal",
      bundle_id: "did:web:datos.bo:bcb-semanal",
      title: "Reservas Internacionales BCB",
      description: "Series semanales monetarias del Banco Central de Bolivia.",
      base_uri: "https://www.andreschirinos.com/datos-bo/paquetes/bcb-semanal",
      did: "did:web:datos.bo:bcb-semanal",
      concept_count: 2,
      variable_count: 6,
      commit_sha: "8830db25da58e3a85af8944520c7d6cb309581a2",
      license: "CC-BY-4.0",
    },
  ];

  const baseNode = {
    odkn_category: "data",
    status: "active",
    effective_tlp: "TLP:CLEAR",
    access_rights: "PUBLIC" as const,
    access_tier_hint: "L0" as const,
    access_kinds_pipe: "tabular-descriptor",
    auth_schemes_pipe: "",
    has_odrl_policy: false,
    allow_external_llm_context: true,
    trust_tier: "verified",
    crypto_tier: "ed25519",
    crypto_verified: true,
    origin_verified: true,
    primary_signer_role: null,
    primary_signer_subject: null,
    is_stale: false,
    drift_status: "ok",
    primary_media_type: "text/csv",
    temporal_start: "2018-01-01",
    temporal_end: null,
    periodicity: "P1M",
    bbox_west: -69.6,
    bbox_south: -22.9,
    bbox_east: -57.5,
    bbox_north: -9.7,
    tags_pipe: "bolivia",
    doc_pack: "packs/docs-ine-dpa-000.json",
    preview_pack: null,
  };

  const nodes: CatalogNodeRow[] = [
    {
      ...baseNode,
      node_key: "ine-dpa:departamentos",
      bundle_slug: "ine-dpa",
      concept_id: "departamentos",
      rel_path: "departamentos.md",
      title: "Departamentos de Bolivia",
      summary: "Clasificador oficial de los 9 departamentos.",
      okf_type: "Classification",
    },
    {
      ...baseNode,
      node_key: "ine-dpa:municipios",
      bundle_slug: "ine-dpa",
      concept_id: "municipios",
      rel_path: "municipios.md",
      title: "Municipios de Bolivia",
      summary: "Clasificador oficial de los 343 municipios.",
      okf_type: "Classification",
    },
    {
      ...baseNode,
      node_key: "ine-dpa:provincias",
      bundle_slug: "ine-dpa",
      concept_id: "provincias",
      rel_path: "provincias.md",
      title: "Provincias de Bolivia",
      summary: "Clasificador oficial de las 112 provincias.",
      okf_type: "Classification",
    },
    {
      ...baseNode,
      node_key: "bcb-semanal:dataset",
      bundle_slug: "bcb-semanal",
      concept_id: "dataset",
      rel_path: "dataset.md",
      title: "Serie Semanal de Reservas Internacionales Netas",
      summary: "Evolución histórica de divisas y oro.",
      okf_type: "Dataset",
    },
    {
      ...baseNode,
      node_key: "bcb-semanal:views/evolucion_rin",
      bundle_slug: "bcb-semanal",
      concept_id: "views/evolucion_rin",
      rel_path: "views/evolucion_rin.md",
      title: "Evolución de Reservas Internacionales (BCB)",
      summary: "Gráfica precalculada semanal.",
      okf_type: "View",
    },
  ];

  const catalog: CoreCatalogData = {
    config: {
      site_title: "Datos Bolivia",
      site_tagline: "Investigación y datos públicos abiertos",
      site_subtitle: "Portal abierto de estadísticas y gráficas precalculadas.",
      organization: "Datos Bolivia",
      catalog_url: "https://andreschirinos.com/datos-bo/",
      mcp_url: "https://mcp.andreschirinos.com/mcp",
      repository_url: "https://github.com/andres-chirinos/datos-bo",
      doi_url: "https://doi.org/10.5281/zenodo.22986311",
      locale: "es-BO",
      featured_concept_keys: ["bcb-semanal:dataset"],
      featured_view_keys: ["bcb-semanal:views/evolucion_rin"],
      environment_dashboards: [],
      supporters: [],
      source_institutions: [],
      map: {
        tile_url: "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
        attribution: "OpenStreetMap",
        default_center: [-16.5, -64.8],
        default_zoom: 5,
      },
      vistas: {
        max_remote_bytes: 25_000_000,
        query_timeout_ms: 10_000,
        max_rows: 1000,
        max_share_url_bytes: 4000,
      },
    },
    manifest: {
      catalog_format_version: "1.0.0",
      odkn_version: "0.5.0",
      okf_schema_version: "0.3",
      generated_at: "2026-12-28T00:00:00Z",
      min_trust: "discovery",
      max_tlp: "TLP:CLEAR",
      bundles: [],
      tables: {
        catalog_nodes: {
          ndjson: "tables/catalog_nodes.ndjson",
          csv: null,
          rows: nodes.length,
          sha256: "f7e08dbfbad678ae0ab02c0b685089ee34e8b58ab1f8944b823d65798430e1e4",
        },
        catalog_edges: {
          ndjson: "tables/catalog_edges.ndjson",
          csv: null,
          rows: 0,
          sha256: "1111111111111111111111111111111111111111111111111111111111111111",
        },
        catalog_variables: {
          ndjson: "tables/catalog_variables.ndjson",
          csv: null,
          rows: 16,
          sha256: "2222222222222222222222222222222222222222222222222222222222222222",
        },
        bundle_summaries: {
          ndjson: "tables/bundle_summaries.ndjson",
          csv: null,
          rows: bundles.length,
          sha256: "3333333333333333333333333333333333333333333333333333333333333333",
        },
      },
      packs: { docs: [], previews: [] },
    },
    bundles,
    nodes,
    federation: null,
    viewPreviews: { generated_at: "2026-12-28T00:00:00Z", items: {} },
    attributionsIndex: { generated_at: "2026-12-28T00:00:00Z", by_node: {}, by_bundle: {} },
  };

  const sharedEntities: SharedEntityRecord[] = [
    {
      id: "entity:ine-dpa:municipios:020101",
      classification_key: "ine-dpa:municipios",
      bundle_slug: "ine-dpa",
      bundle_title: "División Político-Administrativa (INE)",
      classification_path: "municipios",
      code: "020101",
      name: "Nuestra Señora de La Paz",
      display_title: "Nuestra Señora de La Paz (020101)",
      entity_kind: "municipio",
      type_label_es: "Municipio",
      subtitle: "Municipio de La Paz · Código INE 020101",
      aliases: ["020101", "La Paz"],
      route: "/paquetes/ine-dpa/municipios/020101",
      parent_department_code: "02",
      parent_department_name: "La Paz",
    },
  ];

  const joinGraph: JoinGraph = {
    generated_at: "2026-12-28T00:00:00Z",
    classifications: {
      "ine-dpa:provincias": {
        bundle_slug: "ine-dpa",
        title: "Provincias de Bolivia",
        concepts: [
          {
            code: "0201",
            canonical_name: "Murillo",
            label: "Provincia Murillo",
            aliases: ["Murillo"],
            present_in: [],
          },
        ],
        datasets: [],
        views: [],
      },
    },
    pairs: [],
  };

  const searchEngine = new CatalogSearchEngine(catalog.bundles, catalog.nodes, [], null);
  searchEngine.setEnvironmentDashboards(
    mergeEnvironmentDashboards(catalog.config, catalog.bundles)
  );
  searchEngine.setSharedEntities(sharedEntities);

  return { catalog, searchEngine, sharedEntities, joinGraph };
}

let activeRoot: Root | null = null;
let activeHost: HTMLDivElement | null = null;
const originalFetch = globalThis.fetch;
const originalScrollTo = window.scrollTo;

afterEach(() => {
  if (activeRoot) {
    act(() => {
      activeRoot!.unmount();
    });
    activeRoot = null;
  }
  if (activeHost) {
    activeHost.remove();
    activeHost = null;
  }
  document.head.querySelectorAll('link[rel="canonical"]').forEach((el) => el.remove());
  document.title = "";
  globalThis.fetch = originalFetch;
  window.scrollTo = originalScrollTo;
});

beforeEach(() => {
  const { joinGraph } = buildWhiteBoxCatalogFixture();
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (url.includes("join_graph.json")) {
      return new Response(JSON.stringify(joinGraph), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    if (url.includes("bolivia_municipios.json")) {
      return new Response(
        JSON.stringify({
          features: [
            {
              codigo: "020101",
              nombre: "Nuestra Señora de La Paz",
              departamento: "La Paz",
              codigo_departamento: "02",
              provincia: "Murillo",
              codigo_provincia: "0201",
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    return new Response(JSON.stringify({ features: [], items: {}, classifications: {} }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  }) as typeof globalThis.fetch;
});

describe("M5-P2 White-Box Seam 1 — SPA Canonical, Document Title & Scroll Restoration State Machine", () => {
  it("computes Layer-1 clean Spanish document titles across all top-level, bundle, concept, OWID view, shared-entity, and 404 routes", () => {
    const { catalog } = buildWhiteBoxCatalogFixture();
    expect(resolveSpaDocumentTitle("/", catalog)).toContain("Datos Bolivia");
    expect(resolveSpaDocumentTitle("/graficas", catalog)).toMatch(/Gráficas/i);
    expect(resolveSpaDocumentTitle("/tableros", catalog)).toMatch(/Tableros/i);
    expect(resolveSpaDocumentTitle("/catalogo", catalog)).toMatch(/Catálogo/i);
    expect(resolveSpaDocumentTitle("/acerca", catalog)).toMatch(/Acerca/i);
    expect(resolveSpaDocumentTitle("/laboratorio", catalog)).toMatch(/Laboratorio/i);
    expect(resolveSpaDocumentTitle("/documentacion", catalog)).toMatch(/Documentación/i);
    expect(resolveSpaDocumentTitle("/paquetes/bcb-semanal", catalog)).toContain(
      "Reservas Internacionales BCB | Datos Bolivia"
    );
    expect(resolveSpaDocumentTitle("/paquetes/bcb-semanal/dataset", catalog)).toContain(
      "Serie Semanal de Reservas Internacionales Netas | Datos Bolivia"
    );
    expect(
      resolveSpaDocumentTitle("/paquetes/bcb-semanal/views/evolucion_rin", catalog)
    ).toBe("Evolución de Reservas Internacionales (BCB) | Datos Bolivia");
    expect(
      resolveSpaDocumentTitle("/paquetes/ine-dpa/municipios/020101", catalog)
    ).toContain("020101 — Municipios de Bolivia | Datos Bolivia");
    expect(resolveSpaDocumentTitle("/ruta-no-registrada-999", catalog)).toBe(
      "Página no encontrada | Datos Bolivia"
    );
  });

  it(
    "synchronizes <link rel='canonical'> (stripping query params & normalizing www.), updates document.title across multi-hop SPA navigation, and resets scrollTo(0, 0) on PUSH transitions without hash",
    async () => {
      const { catalog, searchEngine } = buildWhiteBoxCatalogFixture();
      const scrollCalls: Array<[number, number]> = [];
      const scrollStub = Object.assign(
        ((x?: number | ScrollToOptions, y?: number) => {
          if (typeof x === "object" && x !== null) {
            scrollCalls.push([Number(x.left ?? 0), Number(x.top ?? 0)]);
          } else {
            scrollCalls.push([Number(x ?? 0), Number(y ?? 0)]);
          }
        }) as typeof window.scrollTo,
        {
          mock: { calls: scrollCalls },
          clear() {
            scrollCalls.length = 0;
          },
        }
      );
      window.scrollTo = scrollStub;

      const existingCanon = document.createElement("link");
      existingCanon.setAttribute("rel", "canonical");
      existingCanon.setAttribute(
        "href",
        "https://www.andreschirinos.com/datos-bo/paquetes/agetic-data/concepts/digital_citizenship"
      );
      document.head.appendChild(existingCanon);
      document.title = "Ciudadanía Digital — Estadísticas AGETIC | Datos Bolivia";

      let navFn: ReturnType<typeof useNavigate> | null = null;
      function NavHarness() {
        navFn = useNavigate();
        return <AppRoutes catalog={catalog} searchEngine={searchEngine} />;
      }

      activeHost = document.createElement("div");
      document.body.appendChild(activeHost);
      activeRoot = createRoot(activeHost);

      await act(async () => {
        activeRoot!.render(
          <MemoryRouter initialEntries={["/catalogo?q=censo"]}>
            <NavHarness />
          </MemoryRouter>
        );
        await Promise.resolve();
      });

      expect(document.head.querySelectorAll('link[rel="canonical"]').length).toBe(1);
      expect(
        document.head.querySelector('link[rel="canonical"]')?.getAttribute("href")
      ).toBe("https://www.andreschirinos.com/datos-bo/catalogo");
      expect(document.title).toMatch(/Catálogo/i);
      expect(scrollCalls).toEqual([]);

      await act(async () => {
        navFn!("/paquetes/bcb-semanal/views/evolucion_rin?tab=mapa&mode=relative");
        await Promise.resolve();
      });
      expect(document.head.querySelectorAll('link[rel="canonical"]').length).toBe(1);
      expect(
        document.head.querySelector('link[rel="canonical"]')?.getAttribute("href")
      ).toBe(
        "https://www.andreschirinos.com/datos-bo/paquetes/bcb-semanal/views/evolucion_rin"
      );
      expect(document.title).toContain("Evolución de Reservas Internacionales (BCB)");
      expect(scrollCalls).toEqual([[0, 0]]);
      scrollStub.clear();

      await act(async () => {
        navFn!("/paquetes/bcb-semanal");
        await Promise.resolve();
      });
      expect(
        document.head.querySelector('link[rel="canonical"]')?.getAttribute("href")
      ).toBe("https://www.andreschirinos.com/datos-bo/paquetes/bcb-semanal");
      expect(document.title).toBe(
        "Reservas Internacionales BCB | Datos Bolivia"
      );
      expect(scrollCalls).toEqual([[0, 0]]);
      scrollStub.clear();

      await act(async () => {
        navFn!("/paquetes/ine-dpa#grupo-Classification");
        await Promise.resolve();
      });
      expect(
        document.head.querySelector('link[rel="canonical"]')?.getAttribute("href")
      ).toBe("https://www.andreschirinos.com/datos-bo/paquetes/ine-dpa");
      expect(document.title).toBe(
        "División Político-Administrativa (INE) | Datos Bolivia"
      );
      expect(scrollCalls).toEqual([]);

      await act(async () => {
        navFn!("/paquetes/ine-dpa/municipios/020101");
        await Promise.resolve();
      });
      const deadline = Date.now() + 3000;
      while (
        !document.title.includes("Nuestra Señora de La Paz (020101)") &&
        Date.now() < deadline
      ) {
        await act(async () => {
          await new Promise((r) => setTimeout(r, 20));
        });
      }
      expect(
        document.head.querySelector('link[rel="canonical"]')?.getAttribute("href")
      ).toBe(
        "https://www.andreschirinos.com/datos-bo/paquetes/ine-dpa/municipios/020101"
      );
      expect(document.title).toContain("Nuestra Señora de La Paz (020101)");
    },
    20_000
  );

  it(
    "preserves exact pre-rendered cold-shell <title> and <link rel='canonical'> untouched when initial mount matches pre-rendered route",
    async () => {
      const { catalog, searchEngine } = buildWhiteBoxCatalogFixture();
      const coldCanon = document.createElement("link");
      coldCanon.setAttribute("rel", "canonical");
      coldCanon.setAttribute(
        "href",
        "https://www.andreschirinos.com/datos-bo/paquetes/bcb-semanal"
      );
      document.head.appendChild(coldCanon);
      const exactPreRenderedTitle =
        "Reservas Internacionales BCB — Paquete de Datos (bcb-semanal) | Datos Bolivia";
      document.title = exactPreRenderedTitle;

      activeHost = document.createElement("div");
      document.body.appendChild(activeHost);
      activeRoot = createRoot(activeHost);

      await act(async () => {
        activeRoot!.render(
          <MemoryRouter initialEntries={["/paquetes/bcb-semanal"]}>
            <AppRoutes catalog={catalog} searchEngine={searchEngine} />
          </MemoryRouter>
        );
        await Promise.resolve();
      });

      expect(document.title).toBe(exactPreRenderedTitle);
      expect(
        document.head.querySelector('link[rel="canonical"]')?.getAttribute("href")
      ).toBe("https://www.andreschirinos.com/datos-bo/paquetes/bcb-semanal");
    },
    20_000
  );
});
