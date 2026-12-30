import { act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { loadDocLabelsIndex, type CoreCatalogData } from "../lib/catalogClient";
import {
  CatalogSearchEngine,
  VariableSearchEngine,
} from "../lib/searchEngine";
import type {
  BundleSummaryRow,
  CatalogManifest,
  CatalogNodeRow,
  CatalogVariableRow,
  UsageMetricsData,
} from "../types/catalog";
import { ExplorePage } from "../pages/ExplorePage";
import { EcosystemMetricsDashboard } from "../components/EcosystemMetricsDashboard";

const mountedRoots: Array<{ root: Root; host: HTMLDivElement }> = [];

function mountReact(el: ReactElement): HTMLDivElement {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  act(() => {
    root.render(el);
  });
  mountedRoots.push({ root, host });
  return host;
}

function makeManifest(): CatalogManifest {
  return {
    catalog_format_version: "1.0.0",
    generated_at: "2026-12-30T00:00:00Z",
    min_trust: "unverified",
    max_tlp: "TLP:CLEAR",
    bundles: [],
    tables: {
      catalog_nodes: {
        ndjson: "tables/catalog_nodes.ndjson",
        csv: null,
        rows: 50,
        sha256: "abc123456789",
      },
      catalog_edges: {
        ndjson: "tables/catalog_edges.ndjson",
        csv: null,
        rows: 0,
        sha256: "def123456789",
      },
      catalog_variables: {
        ndjson: "tables/catalog_variables.ndjson",
        csv: null,
        rows: 60,
        sha256: "ghi123456789",
      },
      bundle_summaries: {
        ndjson: "tables/bundle_summaries.ndjson",
        csv: null,
        rows: 1,
        sha256: "jkl123456789",
      },
    },
    packs: {
      docs: [
        {
          path: "packs/docs-ine-dpa-000.json",
          bundle_slug: "ine-dpa",
          bytes: 1000,
          sha256: "docsha123456",
        },
      ],
      previews: [],
    },
  };
}

function makeNodes(count: number): CatalogNodeRow[] {
  return Array.from({ length: count }, (_, idx) => ({
    node_key: `ine-dpa:concept_${idx + 1}`,
    bundle_slug: "ine-dpa",
    concept_id: `concept_${idx + 1}`,
    rel_path: `concepts/concept_${idx + 1}.md`,
    title: `Indicador territorial ${idx + 1}`,
    summary: `Resumen público del indicador ${idx + 1}`,
    okf_type: "Concept",
    odkn_category: "concept",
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
    primary_media_type: null,
    drift_status: "ok",
    is_stale: false,
    crypto_verified: false,
    allow_external_llm_context: true,
    has_odrl_policy: false,
    tags_pipe: "geoespacial",
    temporal_start: null,
    temporal_end: null,
    periodicity: null,
    bbox_west: null,
    bbox_south: null,
    bbox_east: null,
    bbox_north: null,
    doc_pack: "packs/docs-ine-dpa-000.json",
    preview_pack: null,
  }));
}

function makeBundles(): BundleSummaryRow[] {
  return [
    {
      bundle_slug: "ine-dpa",
      bundle_id: "ine-dpa",
      title: "División Político-Administrativa (INE)",
      description: "Departamentos y municipios oficiales.",
      base_uri: null,
      did: null,
      concept_count: 50,
      variable_count: 60,
      license: "CC-BY-4.0",
    },
  ];
}

describe("Catalog performance optimizations", () => {
  afterEach(() => {
    while (mountedRoots.length > 0) {
      const item = mountedRoots.pop()!;
      act(() => {
        item.root.unmount();
      });
      item.host.remove();
    }
    vi.restoreAllMocks();
  });

  it("lazy-builds MiniSearch in CatalogSearchEngine and VariableSearchEngine only on non-empty query", () => {
    const bundles = makeBundles();
    const nodes = makeNodes(10);
    const engine = new CatalogSearchEngine(bundles, nodes);

    expect((engine as unknown as { mini: unknown }).mini).toBeNull();
    expect(engine.search("").total).toBe(11);
    expect((engine as unknown as { mini: unknown }).mini).toBeNull();

    engine.hydrateNodeAliases({
      "ine-dpa:concept_1": ["Alias Especial Bolivia"],
    });
    expect((engine as unknown as { mini: unknown }).mini).toBeNull();

    const res = engine.search("Alias Especial Bolivia");
    expect((engine as unknown as { mini: unknown }).mini).not.toBeNull();
    expect(res.total).toBeGreaterThanOrEqual(1);

    const varRows: CatalogVariableRow[] = [
      {
        variable_row_key: "ine-dpa:ds:col_depto",
        bundle_slug: "ine-dpa",
        owner_node_key: "ine-dpa:ds",
        owner_concept_id: "ds",
        resource_name: "departamentos.csv",
        field_name: "codigo_departamento",
        title: "Código de departamento",
        description: "Código oficial INE",
        field_type: "string",
        classification_node_key: "ine-dpa:departamentos",
        contract_path: "",
        contract_standard: "",
        required: true,
        variable_node_key: null,
        effective_tlp: "TLP:CLEAR",
      },
    ];
    const vEngine = new VariableSearchEngine(varRows);
    expect((vEngine as unknown as { mini: unknown }).mini).toBeNull();
    expect(vEngine.search("")).toHaveLength(1);
    expect((vEngine as unknown as { mini: unknown }).mini).toBeNull();
    expect(vEngine.search("departamento")).toHaveLength(1);
    expect((vEngine as unknown as { mini: unknown }).mini).not.toBeNull();
  });

  it("loads doc_labels_index.json in a single request instead of scanning packs/docs-*.json shards", async () => {
    const manifest = makeManifest();
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          "ine-dpa:concept_1": ["Chukiyawu", "La Paz"],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    const batches: Array<Record<string, string[]>> = [];
    const result = await loadDocLabelsIndex(manifest, (b) => batches.push(b));

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(String(fetchSpy.mock.calls[0]?.[0])).toContain("doc_labels_index.json");
    expect(result["ine-dpa:concept_1"]).toEqual(["Chukiyawu", "La Paz"]);
    expect(batches).toHaveLength(1);
  });

  it("paginates ExplorePage to 36 initial cards and reveals remaining on Mostrar más", () => {
    const bundles = makeBundles();
    const nodes = makeNodes(50);
    const catalog: CoreCatalogData = {
      config: {
        site_title: "Datos Bolivia",
        site_subtitle: "Portal",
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
      manifest: makeManifest(),
      bundles,
      nodes,
      federation: null,
      viewPreviews: null,
      attributionsIndex: null,
    };
    const engine = new CatalogSearchEngine(bundles, nodes);

    const host = mountReact(
      <MemoryRouter initialEntries={["/catalogo?tab=conceptos"]}>
        <ExplorePage catalog={catalog} searchEngine={engine} embeddedInCatalogo />
      </MemoryRouter>
    );

    expect(host.querySelectorAll("article")).toHaveLength(36);
    const loadMoreBtn = Array.from(host.querySelectorAll("button")).find((b) =>
      /Mostrar más \(\+14\)/i.test(b.textContent || "")
    )!;
    expect(loadMoreBtn).toBeTruthy();

    act(() => {
      loadMoreBtn.click();
    });

    expect(host.querySelectorAll("article")).toHaveLength(50);
  });
});

describe("EcosystemMetricsDashboard enriched Bloques 4-7", () => {
  afterEach(() => {
    while (mountedRoots.length > 0) {
      const item = mountedRoots.pop()!;
      act(() => {
        item.root.unmount();
      });
      item.host.remove();
    }
  });

  const sampleUsage: UsageMetricsData = {
    source_bundle: "datos-bo-stats",
    source_repo: "andres-chirinos/datos-bo-stats",
    generated_at: "2026-12-30T00:00:00Z",
    snapshot_date: "2026-12-29",
    summary: {
      repos_tracked: 31,
      repos_available: 30,
      unique_external_actors: 12,
      unique_actors_all: 15,
      stars_sum: 27,
      forks_sum: 8,
      bots_excluded: 3,
      github_views_total: 0,
      github_views_unique: 0,
      github_clones_total: 0,
      github_clones_unique: 0,
      pypi_downloads_total: 420,
      zenodo_downloads_total: 15,
      zenodo_views_total: 44,
    },
    daily_series: [
      {
        date: "2026-12-29",
        github_views: 0,
        github_clones: 0,
        pypi_downloads: 42,
      },
    ],
    quality: {
      bundles_total: 41,
      bundles_validated_ok: 41,
      bundles_with_warnings: 0,
      bundles_with_explicit_license: 38,
      bundles_with_dashboard: 20,
      nodes_total: 1225,
      nodes_with_summary: 1225,
      nodes_with_schema: 795,
      nodes_with_download: 796,
      nodes_with_observed_profile: 130,
      nodes_drift_ok: 104,
      nodes_verified_signature: 0,
      nodes_public_open: 1222,
      variables_total: 15414,
      variables_documented: 13872,
      repos_available: 30,
      repos_tracked: 31,
      repos_active_90d: 23,
      repos_with_license: 7,
      licenses_distribution: [
        { license: "CC-BY-4.0", bundles: 37, pct: 90.2 },
      ],
      quality_score_buckets: [
        { score: 4, label: "4/4 Completo", nodes: 101 },
        { score: 2, label: "2/4 Estándar", nodes: 695 },
      ],
    },
    package_participation: {
      totals: {
        bundles: 2,
        nodes: 653,
        datasets: 606,
        variables: 5882,
        views: 2,
        effective_rows: 12500,
        byte_size: 115000000,
        stars: 10,
      },
      items: [
        {
          bundle_slug: "snis",
          title: "Sistema Nacional de Información en Salud (SNIS)",
          kind: "federated",
          publisher: "Ministerio de Salud",
          curator: "",
          nodes: 630,
          datasets: 601,
          variables: 5818,
          views: 0,
          effective_rows: 0,
          byte_size: 110722080,
          stars: 0,
          release_downloads: 0,
          quality_avg: 1.91,
          share_nodes_pct: 96.5,
          share_datasets_pct: 99.2,
          share_variables_pct: 98.9,
          share_rows_pct: 0,
          share_bytes_pct: 96.3,
        },
        {
          bundle_slug: "ine-dpa",
          title: "Clasificador Territorial INE",
          kind: "local",
          publisher: "INE",
          curator: "Datos Bolivia",
          nodes: 23,
          datasets: 5,
          variables: 64,
          views: 2,
          effective_rows: 12500,
          byte_size: 4277920,
          stars: 10,
          release_downloads: 0,
          quality_avg: 3.2,
          share_nodes_pct: 3.5,
          share_datasets_pct: 0.8,
          share_variables_pct: 1.1,
          share_rows_pct: 100,
          share_bytes_pct: 3.7,
        },
      ],
    },
    relationship_graph: {
      stats: {
        connected_bundles: 2,
        total_bundles: 41,
        edges_count: 1,
        shared_classifications: 1,
        direct_cross_edges: 1,
      },
      nodes: [
        {
          id: "ine-dpa",
          label: "Clasificador Territorial INE",
          kind: "local",
          degree: 1,
          node_count: 23,
          publisher: "INE",
        },
        {
          id: "censo-2024",
          label: "Censo Nacional 2024",
          kind: "local",
          degree: 1,
          node_count: 12,
          publisher: "INE",
        },
      ],
      edges: [
        {
          source: "censo-2024",
          target: "ine-dpa",
          weight: 5,
          direct_links: 2,
          join_pairs: 3,
          shared_classifications: ["ine-dpa:departamentos"],
        },
      ],
      bridging_entities: [
        {
          classification_key: "ine-dpa:departamentos",
          label: "Departamentos de Bolivia",
          bundle_count: 13,
          bundles: ["censo-2024", "ine-dpa"],
        },
      ],
    },
    institutions_and_authors: {
      totals: {
        unique_publishers: 1,
        unique_curators: 1,
        unique_repo_owners: 1,
      },
      publishers: [
        {
          name: "INE",
          uri: "https://www.ine.gob.bo/",
          bundles_count: 7,
          nodes_count: 87,
          datasets_count: 12,
          variables_count: 1104,
          effective_rows: 28,
          bundle_slugs: ["ine-dpa", "censo-2024"],
        },
      ],
      curators: [
        {
          name: "Andres Chirinos",
          uri: "https://github.com/andres-chirinos",
          bundles_count: 10,
          nodes_count: 215,
          datasets_count: 40,
          variables_count: 6285,
          effective_rows: 41576,
          bundle_slugs: ["datos-bo-stats"],
        },
      ],
      repo_owners: [
        {
          owner: "andres-chirinos",
          url: "https://github.com/andres-chirinos",
          repos_count: 19,
          stars_sum: 10,
          forks_sum: 3,
          release_downloads_sum: 144,
          unique_external_actors: 10,
        },
      ],
    },
  };

  it("renders Bloques 4-7 with interactive metric switcher, SVG graph selection, and actor tabs", () => {
    const host = mountReact(
      <MemoryRouter>
        <EcosystemMetricsDashboard usage={sampleUsage} />
      </MemoryRouter>
    );

    expect(host.textContent).toContain("Bloque 4 · Métricas de calidad");
    expect(host.textContent).toContain("Validación sin errores");
    expect(host.textContent).toContain("CC-BY-4.0");

    expect(host.textContent).toContain("Bloque 5 · Participación de paquetes");
    const varsBtn = Array.from(host.querySelectorAll("button")).find(
      (b) => b.textContent?.trim() === "Variables"
    )!;
    act(() => {
      varsBtn.click();
    });
    expect(varsBtn.getAttribute("aria-pressed")).toBe("true");

    expect(host.textContent).toContain(
      "Bloque 6 · Grafo de relaciones entre paquetes y entidades"
    );
    const censoNode = host.querySelector<SVGGElement>(
      'g[role="button"][aria-label*="Censo Nacional 2024"]'
    )!;
    expect(censoNode).not.toBeNull();
    act(() => {
      censoNode.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(censoNode.getAttribute("aria-pressed")).toBe("true");

    expect(host.textContent).toContain(
      "Bloque 7 · Instituciones, curadores y propietarios"
    );
    expect(host.textContent).toContain("INE");

    const curatorsTab = Array.from(host.querySelectorAll('[role="tab"]')).find(
      (b) => b.textContent?.trim() === "Curadores y autores"
    ) as HTMLButtonElement;
    act(() => {
      curatorsTab.click();
    });
    expect(host.textContent).toContain("Andres Chirinos");

    const ownersTab = Array.from(host.querySelectorAll('[role="tab"]')).find(
      (b) => b.textContent?.trim() === "Propietarios de repositorios"
    ) as HTMLButtonElement;
    act(() => {
      ownersTab.click();
    });
    expect(host.textContent).toContain("andres-chirinos");
  });
});
