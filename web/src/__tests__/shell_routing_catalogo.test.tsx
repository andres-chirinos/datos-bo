import fs from "node:fs";
import path from "node:path";
import { act, type ComponentType } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App, AppRoutes, InstitutionalBootShell } from "../App";
import { CitationDrawer } from "../components/CitationDrawer";
import { CommandPaletteModal } from "../components/CommandPaletteModal";
import {
  cleanGitHubRepoUrl,
  DashboardCard,
  formatVisibleDashboardUrl,
  mergeEnvironmentDashboards,
  normalizeDashboardUrl,
} from "../components/DashboardCard";
import { Layout, PRIMARY_NAV_ITEMS } from "../components/Layout";
import type { CoreCatalogData } from "../lib/catalogClient";
import {
  extractOdknLabelAliases,
  loadSharedEntitiesBootstrap,
} from "../lib/catalogClient";
import { buildCitations } from "../lib/citations";
import {
  describeAccessTierEs,
  describeEntityTypeEs,
  describePeriodicityEs,
  describePredicateEs,
  describeTerritorialCoverageEs,
  describeTrustTierEs,
  scrubLayer1TextEs,
} from "../lib/humanLabels";
import {
  applyBootUrlNormalization,
  buildBundlePath,
  buildSharedEntityPath,
  canonicalNodeRoute,
  isSafeSameOriginAppPath,
  resolveActiveBasename,
  resolveBundleSubroute,
  resolveLegacyHashToAppTarget,
  resolveLegacyRouteTarget,
  resolvePaqueteRoute,
  SPA_REDIRECT_STORAGE_KEY,
} from "../lib/routing";
import { CatalogSearchEngine } from "../lib/searchEngine";
import { CatalogoPage, parseCatalogoTab } from "../pages/CatalogoPage";
import { DocumentacionPage } from "../pages/DocumentacionPage";
import * as GraficasPageMod from "../pages/GraficasPage";
import { HomePage } from "../pages/HomePage";
import { TablerosPage } from "../pages/TablerosPage";
import { VariablesPage } from "../pages/VariablesPage";
import type {
  BundleSummaryRow,
  CatalogNodeRow,
  EnvironmentDashboardEntry,
  SharedEntityRecord,
} from "../types/catalog";

function resolveWave3Page<P>(
  mod: Record<string, unknown>,
  namedExport: string
): ComponentType<P> {
  const candidate = mod.default ?? mod[namedExport];
  if (!candidate) {
    throw new Error(`Wave-3 page module missing export: ${namedExport}`);
  }
  return candidate as ComponentType<P>;
}

const GraficasPage = resolveWave3Page<{ catalog: CoreCatalogData }>(
  GraficasPageMod as unknown as Record<string, unknown>,
  "GraficasPage"
);

// Enable React 19 act() environment in Vitest jsdom
(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

const FORBIDDEN_LAYER1_REGEX =
  /\b(ODKN|ODKN-E014|OKF|ODCS|DSSE|ODRL|TLP:CLEAR|TLP:GREEN|TLP:AMBER|TLP:RED|FIRST TLP|drift_status|is_stale|Crosswalk|crosswalks|skos:exactMatch|skos:closeMatch|prov:used|bbox)\b|\((?:L[0-3]|P1[DWMY]|PT1H)\)/;

function buildTestFixtures(): {
  catalog: CoreCatalogData;
  searchEngine: CatalogSearchEngine;
  sharedEntities: SharedEntityRecord[];
} {
  const bundles: BundleSummaryRow[] = [
    {
      bundle_slug: "ine-dpa",
      bundle_id: "did:web:datos.bo:ine-dpa",
      title: "División Político-Administrativa de Bolivia",
      description: "Clasificador territorial oficial de departamentos y municipios.",
      base_uri: "https://www.andreschirinos.com/datos-bo/paquetes/ine-dpa",
      did: "did:web:datos.bo:ine-dpa",
      concept_count: 4,
      variable_count: 12,
      commit_sha: "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678",
      license: "CC-BY-4.0",
      overview_markdown: "# División Político-Administrativa\n\nPadrón territorial oficial de Bolivia.",
    },
    {
      bundle_slug: "bcb-semanal",
      bundle_id: "did:web:datos.bo:bcb-semanal",
      title: "Reservas Internacionales BCB",
      description: "Indicadores semanales de reservas internacionales del Banco Central.",
      base_uri: "https://www.andreschirinos.com/datos-bo/paquetes/bcb-semanal",
      did: "did:web:datos.bo:bcb-semanal",
      concept_count: 2,
      variable_count: 6,
      commit_sha: "8830db25da58e3a85af8944520c7d6cb309581a2",
      dashboard_url: "https://www.andreschirinos.com/bcb-data/",
      expanded_bundle_slug: "bcb-data",
      license: "CC-BY-4.0",
    },
    {
      bundle_slug: "bcb-data",
      bundle_id: "did:web:datos.bo:bcb-data",
      title: " Estadísticas Monetarias Completas BCB",
      description: "Paquete federado ampliado del Banco Central de Bolivia.",
      base_uri: "https://www.andreschirinos.com/bcb-data",
      did: null,
      concept_count: 18,
      variable_count: 94,
      commit_sha: "1b878c63f0e1d2c3b4a5968778695a4b3c2d1e0f",
      repo_url: "https://github.com/andres-chirinos/bcb-data.git",
      dashboard_url: "https://www.andreschirinos.com/bcb-data/",
      related_bundle_slug: "bcb-semanal",
      license: "CC-BY-4.0",
    },
    {
      bundle_slug: "agetic-data",
      bundle_id: "did:web:datos.bo:agetic-data",
      title: "Gobierno Electrónico y Ciudadanía Digital",
      description: "Registros públicos de transformación digital en Bolivia.",
      base_uri: null,
      did: null,
      concept_count: 3,
      variable_count: 15,
      commit_sha: "99aa00bb11cc22dd33ee44ff5566778899aabbcc",
      license: "CC-BY-4.0",
    },
    {
      bundle_slug: "datos-gob-bo",
      bundle_id: "did:web:datos.bo:datos-gob-bo",
      title: "Catálogo Nacional de Datos Abiertos",
      description: "Inventario institucional de entidades públicas productoras.",
      base_uri: null,
      did: null,
      concept_count: 2,
      variable_count: 10,
      commit_sha: "7766554433221100ffeeddccbbaa998877665544",
      license: "CC-BY-4.0",
    },
    {
      bundle_slug: "snis",
      bundle_id: "did:web:datos.bo:snis",
      title: "Sistema Nacional de Información en Salud",
      description: "Indicadores municipales de establecimientos y vigilancia en salud.",
      base_uri: null,
      did: null,
      concept_count: 5,
      variable_count: 40,
      commit_sha: "1234567890abcdef1234567890abcdef12345678",
    },
    {
      bundle_slug: "datos-bo-stats",
      bundle_id: "did:web:datos.bo:datos-bo-stats",
      title: "Estadísticas Internas de Repositorios",
      description: "Métricas operativas sin tablero visual.",
      base_uri: null,
      did: null,
      concept_count: 2,
      variable_count: 8,
      commit_sha: "abcdefabcdefabcdefabcdefabcdefabcdefabcd",
      dashboard_url: null,
    },
    {
      bundle_slug: "delitos-fiscalia",
      bundle_id: "did:web:datos.bo:delitos-fiscalia",
      title: "Registros Fiscales del Ministerio Público",
      description: "Series departamentales de denuncias penales.",
      base_uri: null,
      did: null,
      concept_count: 2,
      variable_count: 11,
      commit_sha: "fedcbafedcbafedcbafedcbafedcbafedcbafedc",
      dashboard_url: "https://www.andreschirinos.com/portales.mp.gob.bo/",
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
    tags_pipe: "economia|territorio",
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
      summary: "Padrón de 343 municipios con código oficial de 6 dígitos.",
      okf_type: "Classification",
    },
    {
      ...baseNode,
      node_key: "bcb-semanal:dataset",
      bundle_slug: "bcb-semanal",
      concept_id: "dataset",
      rel_path: "dataset.md",
      title: "Serie Semanal de Reservas Internacionales Netas",
      summary: "Evolución de oro y divisas del Banco Central.",
      okf_type: "Dataset",
      periodicity: "P1W",
    },
    {
      ...baseNode,
      node_key: "bcb-semanal:views/evolucion_rin",
      bundle_slug: "bcb-semanal",
      concept_id: "views/evolucion_rin",
      rel_path: "views/evolucion_rin.md",
      title: "Evolución de las Reservas Internacionales",
      summary: "Gráfica semanal precalculada de reservas en millones de USD.",
      okf_type: "View",
    },
    {
      ...baseNode,
      node_key: "agetic-data:concepts/digital_citizenship",
      bundle_slug: "agetic-data",
      concept_id: "concepts/digital_citizenship",
      rel_path: "concepts/digital_citizenship.md",
      title: "Ciudadanía Digital en Bolivia",
      summary: "Identidad digital para trámites ante entidades estatales.",
      okf_type: "Concept",
      tags_pipe: "gobierno-digital",
    },
    {
      ...baseNode,
      node_key: "datos-gob-bo:classifications/entidades_publicas",
      bundle_slug: "datos-gob-bo",
      concept_id: "classifications/entidades_publicas",
      rel_path: "classifications/entidades_publicas.md",
      title: "Entidades Públicas de Bolivia",
      summary: "Directorio codificado de ministerios e institutos públicos.",
      okf_type: "Classification",
    },
    {
      ...baseNode,
      node_key: "snis:referencias/municipios/readme",
      bundle_slug: "snis",
      concept_id: "referencias/municipios/readme",
      rel_path: "referencias/municipios/readme.md",
      title: "Referencia Municipal de Salud",
      summary: "Clasificación municipal de establecimientos de salud.",
      okf_type: "Classification",
    },
    {
      ...baseNode,
      node_key: "datos-bo-stats:classifications/repositorios_datos_bo",
      bundle_slug: "datos-bo-stats",
      concept_id: "classifications/repositorios_datos_bo",
      rel_path: "classifications/repositorios_datos_bo.md",
      title: "Repositorios Federados",
      summary: "Listado técnico de repositorios monitoreados.",
      okf_type: "Classification",
    },
  ];

  const environmentDashboards: EnvironmentDashboardEntry[] = [
    {
      id: "bcb-data",
      title: "Observatorio Monetario BCB",
      description: "Series monetarias, reservas y liquidez con actualización continua.",
      dashboard_url: "https://andreschirinos.com/bcb-data/",
      repo_url: "https://github.com/andres-chirinos/bcb-data.git",
      bundle_slug: "bcb-data",
      kind: "federated_odkn",
      institution: "BCB",
      coverage: "Nacional · Bolivia",
      preview_image: "dashboards/bcb-data.webp",
    },
    {
      id: "portales-mp",
      title: "Portales del Ministerio Público",
      description: "Explorador editorial de estadísticas fiscales departamentales.",
      dashboard_url: "https://www.andreschirinos.com/portales.mp.gob.bo/",
      repo_url: "https://github.com/andres-chirinos/portales-mp.git",
      bundle_slug: "delitos-fiscalia",
      kind: "ecosystem",
      institution: "Ministerio Público",
      coverage: "Nacional · 9 departamentos",
      preview_image: "dashboards/portales-mp.webp",
    },
    {
      id: "atlas-parlamentario",
      title: "Atlas Parlamentario Boliviano",
      description: "Seguimiento legislativo independiente sin paquete federado aún.",
      dashboard_url: "https://www.andreschirinos.com/atlas-parlamentario/",
      repo_url: "https://github.com/andres-chirinos/atlas-parlamentario",
      bundle_slug: null,
      kind: "ecosystem",
      institution: "Asamblea Legislativa",
      coverage: "Nacional",
      preview_image: "dashboards/atlas-parlamentario.webp",
    },
    {
      id: "datos-bo-stats",
      title: "Telemetría sin interfaz pública",
      description: "Debe excluirse estrictamente del directorio de tableros.",
      dashboard_url: "https://www.andreschirinos.com/datos-bo-stats/",
      bundle_slug: "datos-bo-stats",
      kind: "federated_odkn",
    },
  ];

  const catalog: CoreCatalogData = {
    config: {
      site_title: "Datos Bolivia",
      site_tagline: "Investigación y datos públicos abiertos",
      site_subtitle: "Portal abierto de estadísticas, paquetes verificados y gráficas precalculadas.",
      organization: "Comunidad Datos Bolivia",
      catalog_url: "https://www.andreschirinos.com/datos-bo",
      mcp_url: "https://mcp.andreschirinos.com/mcp",
      repository_url: "https://github.com/andres-chirinos/datos-bo",
      doi_url: "https://doi.org/10.5281/zenodo.22986311",
      locale: "es-BO",
      featured_concept_keys: ["bcb-semanal:dataset", "ine-dpa:departamentos"],
      featured_view_keys: ["bcb-semanal:views/evolucion_rin"],
      environment_dashboards: environmentDashboards,
      supporters: [
        {
          name: "DataUMSA",
          role: "Respaldo académico",
          description: "Iniciativa universitaria de ciencia de datos abiertos.",
          logo_path: "logos/dataumsa.svg",
        },
      ],
      source_institutions: [
        {
          name: "INE",
          full_name: "Instituto Nacional de Estadística",
          logo_path: "logos/ine.webp",
        },
        {
          name: "BCB",
          full_name: "Banco Central de Bolivia",
          logo_path: "logos/bcb.webp",
        },
      ],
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
      generated_at: "2026-12-27T18:00:00Z",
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
          rows: 12,
          sha256: "1111111111111111111111111111111111111111111111111111111111111111",
        },
        catalog_variables: {
          ndjson: "tables/catalog_variables.ndjson",
          csv: null,
          rows: 186,
          sha256: "2222222222222222222222222222222222222222222222222222222222222222",
        },
        bundle_summaries: {
          ndjson: "tables/bundle_summaries.ndjson",
          csv: null,
          rows: bundles.length,
          sha256: "3333333333333333333333333333333333333333333333333333333333333333",
        },
      },
      packs: {
        docs: [],
        previews: [],
      },
    },
    bundles,
    nodes,
    federation: {
      generated_at: "2026-12-27T18:00:00Z",
      local_only: false,
      local_bundles: ["ine-dpa", "bcb-semanal"],
      active_external: [
        {
          id: "bcb-data",
          title: "Estadísticas Monetarias Completas BCB",
          repo: "https://github.com/andres-chirinos/bcb-data.git",
          sha: "1b878c63f0e1d2c3b4a5968778695a4b3c2d1e0f",
          status: "active",
        },
      ],
      pending_external: [
        {
          id: "archivo-asamblea",
          title: "Archivo Histórico Asamblea",
          repo: "https://github.com/andres-chirinos/archivo-asamblea.git",
          status: "pending",
          notes: "bloqueado en odkn catalog export (ODKN-E014) por BOM UTF-8",
        },
      ],
    },
    viewPreviews: {
      generated_at: "2026-12-27T18:00:00Z",
      items: {
        "bcb-semanal:views/evolucion_rin": {
          view_key: "bcb-semanal:views/evolucion_rin",
          source_node_key: "bcb-semanal:dataset",
          status: "ready",
          chart_kind: "line",
          x_title: "Fecha",
          y_title: "Millones USD",
          unit: "M USD",
          bars: [],
          series: [
            {
              name: "RIN",
              points: [
                { x: "2023-01", y: 3796 },
                { x: "2024-01", y: 1709 },
                { x: "2025-01", y: 1976 },
              ],
            },
          ],
        },
      },
    },
    attributionsIndex: {
      generated_at: "2026-12-27T18:00:00Z",
      by_node: {
        "bcb-semanal:dataset": {
          attributions: [{ name: "BCB", role: "publisher" }],
          has_contract: true,
          has_observed_profile: true,
          has_classification: false,
          direct_l0: true,
        },
        "ine-dpa:departamentos": {
          attributions: [{ name: "INE", role: "publisher" }],
          has_contract: true,
          has_observed_profile: true,
          has_classification: true,
          direct_l0: true,
        },
      },
      by_bundle: {
        "bcb-semanal": [{ name: "BCB", role: "publisher" }],
        "ine-dpa": [{ name: "INE", role: "publisher" }],
      },
    },
  };

  const sharedEntities: SharedEntityRecord[] = [
    {
      id: "entity:ine-dpa:departamentos:02",
      classification_key: "ine-dpa:departamentos",
      bundle_slug: "ine-dpa",
      bundle_title: "División Político-Administrativa de Bolivia",
      classification_path: "departamentos",
      code: "02",
      name: "La Paz",
      display_title: "Departamento de La Paz (02)",
      entity_kind: "departamento",
      type_label_es: "Departamento",
      subtitle: "Código oficial INE 02 · Capital: Nuestra Señora de La Paz",
      aliases: ["02", "2", "La Paz", "Departamento de La Paz", "LPZ"],
      route: "/paquetes/ine-dpa/departamentos/02",
    },
    {
      id: "entity:ine-dpa:departamentos:05",
      classification_key: "ine-dpa:departamentos",
      bundle_slug: "ine-dpa",
      bundle_title: "División Político-Administrativa de Bolivia",
      classification_path: "departamentos",
      code: "05",
      name: "Potosí",
      display_title: "Departamento de Potosí (05)",
      entity_kind: "departamento",
      type_label_es: "Departamento",
      subtitle: "Código oficial INE 05 · Capital: Potosí",
      aliases: ["05", "5", "Potosí", "Departamento de Potosí", "PTS"],
      route: "/paquetes/ine-dpa/departamentos/05",
    },
    {
      id: "entity:ine-dpa:municipios:020101",
      classification_key: "ine-dpa:municipios",
      bundle_slug: "ine-dpa",
      bundle_title: "División Político-Administrativa de Bolivia",
      classification_path: "municipios",
      code: "020101",
      name: "Nuestra Señora de La Paz",
      display_title: "Nuestra Señora de La Paz (020101)",
      entity_kind: "municipio",
      type_label_es: "Municipio",
      subtitle: "Municipio de La Paz · Prov. Murillo · Código INE 020101",
      aliases: ["020101", "Nuestra Señora de La Paz", "La Paz"],
      route: "/paquetes/ine-dpa/municipios/020101",
      parent_department_code: "02",
      parent_department_name: "La Paz",
    },
    {
      id: "entity:ine-dpa:municipios:050101",
      classification_key: "ine-dpa:municipios",
      bundle_slug: "ine-dpa",
      bundle_title: "División Político-Administrativa de Bolivia",
      classification_path: "municipios",
      code: "050101",
      name: "Potosí",
      display_title: "Potosí (050101)",
      entity_kind: "municipio",
      type_label_es: "Municipio",
      subtitle: "Municipio de Potosí · Prov. Tomás Frías · Código INE 050101",
      aliases: ["050101", "Potosí", "Villa Imperial de Potosí"],
      route: "/paquetes/ine-dpa/municipios/050101",
      parent_department_code: "05",
      parent_department_name: "Potosí",
    },
    {
      id: "entity:ine-dpa:municipios:090503",
      classification_key: "ine-dpa:municipios",
      bundle_slug: "ine-dpa",
      bundle_title: "División Político-Administrativa de Bolivia",
      classification_path: "municipios",
      code: "090503",
      name: "Santos Mercado",
      display_title: "Santos Mercado (090503)",
      entity_kind: "municipio",
      type_label_es: "Municipio",
      subtitle: "Municipio de Pando · Prov. Federico Román · Código INE 090503",
      aliases: ["090503", "Santos Mercado"],
      route: "/paquetes/ine-dpa/municipios/090503",
      parent_department_code: "09",
      parent_department_name: "Pando",
    },
    {
      id: "entity:datos-gob-bo:classifications/entidades_publicas:INE",
      classification_key: "datos-gob-bo:classifications/entidades_publicas",
      bundle_slug: "datos-gob-bo",
      bundle_title: "Catálogo Nacional de Datos Abiertos",
      classification_path: "classifications/entidades_publicas",
      code: "INE",
      name: "Instituto Nacional de Estadística",
      display_title: "Instituto Nacional de Estadística (INE)",
      entity_kind: "institucion",
      type_label_es: "Institución pública",
      subtitle: "Sigla INE · Estadísticas oficiales",
      aliases: ["INE", "Instituto Nacional de Estadística"],
      route: "/paquetes/datos-gob-bo/classifications/entidades_publicas/INE",
    },
  ];

  const searchEngine = new CatalogSearchEngine(
    catalog.bundles,
    catalog.nodes,
    [],
    catalog.attributionsIndex
  );
  searchEngine.setEnvironmentDashboards(
    mergeEnvironmentDashboards(catalog.config, catalog.bundles)
  );
  searchEngine.setSharedEntities(sharedEntities);
  searchEngine.hydrateNodeAliases({
    "agetic-data:concepts/digital_citizenship": [
      "Digital citizenship",
      "Ciudadano Digital",
      "E-citizenship",
    ],
  });

  return { catalog, searchEngine, sharedEntities };
}

let mountedRoot: Root | null = null;
let mountedContainer: HTMLDivElement | null = null;

async function mountElementAsync(ui: React.ReactElement): Promise<HTMLDivElement> {
  mountedContainer = document.createElement("div");
  document.body.appendChild(mountedContainer);
  mountedRoot = createRoot(mountedContainer);
  await act(async () => {
    mountedRoot!.render(ui);
    await Promise.resolve();
    await Promise.resolve();
  });
  return mountedContainer;
}

function mountElement(ui: React.ReactElement): HTMLDivElement {
  mountedContainer = document.createElement("div");
  document.body.appendChild(mountedContainer);
  mountedRoot = createRoot(mountedContainer);
  act(() => {
    mountedRoot!.render(ui);
  });
  return mountedContainer;
}

afterEach(() => {
  if (mountedRoot) {
    act(() => {
      mountedRoot!.unmount();
    });
    mountedRoot = null;
  }
  if (mountedContainer) {
    mountedContainer.remove();
    mountedContainer = null;
  }
  vi.restoreAllMocks();
});

beforeEach(() => {
  // Stub background fetches so Layout's background hydrators never hit real network in unit tests
  vi.spyOn(globalThis, "fetch").mockResolvedValue(
    new Response(JSON.stringify({ features: [], items: {}, classifications: {} }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    })
  );
});

describe("F8 — Self-Hosted Authentic .woff2 Fonts & Layer-1 Zero Technical Jargon", () => {
  it("bundles 10 authentic Latin .woff2 binaries with valid b'wOF2' magic headers in web/src/assets/fonts/", () => {
    const fontsDir = path.resolve(__dirname, "../assets/fonts");
    const expectedFiles = [
      "playfair-display-latin-400-italic.woff2",
      "playfair-display-latin-500-normal.woff2",
      "playfair-display-latin-600-normal.woff2",
      "playfair-display-latin-700-normal.woff2",
      "lato-latin-400-normal.woff2",
      "lato-latin-400-italic.woff2",
      "lato-latin-700-normal.woff2",
      "jetbrains-mono-latin-400-normal.woff2",
      "jetbrains-mono-latin-500-normal.woff2",
      "jetbrains-mono-latin-700-normal.woff2",
    ];

    for (const file of expectedFiles) {
      const fullPath = path.join(fontsDir, file);
      expect(fs.existsSync(fullPath)).toBe(true);
      const buf = fs.readFileSync(fullPath);
      expect(buf.subarray(0, 4).toString("ascii")).toBe("wOF2");
      expect(buf.byteLength).toBeGreaterThan(15_000);
    }
  });

  it("translates all governance, periodicity, predicate, territorial, and prose strings without leaking Layer-1 technical jargon", () => {
    expect(describeAccessTierEs("L0", "PUBLIC").label).toBe("Datos públicos abiertos");
    expect(describeTrustTierEs("verified", true).label).toBe("Verificado con firma digital");
    expect(describeEntityTypeEs("Crosswalk")).toBe("Pasarela de armonización");
    expect(describePeriodicityEs("P1M")).toBe("Mensual");
    expect(describePeriodicityEs("P7D")).toBe("Semanal");
    expect(describePeriodicityEs("R/P7D")).toBe("Semanal");
    expect(describePeriodicityEs("P30D")).toBe("Cada 30 días");
    expect(describePeriodicityEs("PT15M")).toBe("Cada 15 minutos");
    expect(describePredicateEs("skos:exactMatch")).toBe("Equivalencia exacta");
    expect(
      describeTerritorialCoverageEs({
        bbox_west: -69.6,
        bbox_south: -22.9,
        bbox_east: -57.5,
        bbox_north: -9.7,
        title: "Indicadores por departamento",
      })
    ).toBe("Nacional · 9 departamentos");

    const scrubbed = scrubLayer1TextEs(
      "Bloqueado en odkn catalog export (ODKN-E014) con x-odkn.labels, TLP:CLEAR, TLP - GREEN, DSSE, ODRL, L0–L3, drift_status, schema_drift, trust_tier, okf_type, bundle_slug, node_key, overview_markdown, skos:closeMatch, Crosswalks (P7D), punto [ -63.1821, -17.7833 ] y bbox [-69.6, -22.9, -57.5, -9.7]."
    );
    expect(scrubbed).not.toMatch(FORBIDDEN_LAYER1_REGEX);
    expect(scrubbed).not.toContain("x-odkn");
    expect(scrubbed).not.toContain("-69.6");
    expect(scrubbed).not.toContain("-63.1821");
    expect(scrubbed).toContain("datos públicos abiertos");
  });
});

describe("F9 — BrowserRouter Basename, 404.html Restoration, Legacy Redirects & Collision-Free /paquetes/* Dispatch", () => {
  it("resolves active BrowserRouter basename cleanly across /datos-bo/ production subpath and root / jsdom", () => {
    expect(resolveActiveBasename("/datos-bo/catalogo", "/datos-bo/")).toBe("/datos-bo");
    expect(resolveActiveBasename("/datos-bo", "/datos-bo/")).toBe("/datos-bo");
    expect(resolveActiveBasename("/", "/datos-bo/")).toBe("/");
    expect(resolveActiveBasename("/paquetes/ine-dpa", "/")).toBe("/");
  });

  it("maps all legacy hash and flat URLs to canonical hierarchical routes while preserving query parameters", () => {
    expect(resolveLegacyHashToAppTarget("#/concepto/ine-dpa%3Adepartamentos")).toBe(
      "/paquetes/ine-dpa/departamentos"
    );
    expect(
      resolveLegacyHashToAppTarget("#/concepto/bcb-semanal%3Aviews%2Fevolucion_rin")
    ).toBe("/paquetes/bcb-semanal/views/evolucion_rin");
    expect(resolveLegacyRouteTarget("/concepto/bcb-semanal:dataset")).toBe(
      "/paquetes/bcb-semanal/dataset"
    );
    expect(
      resolveLegacyHashToAppTarget("#/buscador?q=inflacion&bundle=ine-dpa&author=INE")
    ).toBe("/catalogo?q=inflacion&bundle=ine-dpa&author=INE");
    expect(resolveLegacyRouteTarget("/explorar", "?mode=grafo&q=salud")).toBe(
      "/catalogo?tab=cruces&q=salud"
    );
    expect(resolveLegacyHashToAppTarget("#/fuentes")).toBe("/catalogo?tab=paquetes");
    expect(resolveLegacyRouteTarget("/nodos")).toBe("/catalogo?tab=paquetes");
    expect(
      resolveLegacyHashToAppTarget("#/variables?classification=ine-dpa%3Amunicipios")
    ).toBe("/catalogo?tab=variables&classification=ine-dpa%3Amunicipios");
    expect(resolveLegacyHashToAppTarget("#/explorador?sql=SELECT+1")).toBe(
      "/laboratorio?sql=SELECT+1"
    );
    expect(resolveLegacyRouteTarget("/vistas", "?view=bcb-semanal:views/evolucion_rin")).toBe(
      "/laboratorio?view=bcb-semanal%3Aviews%2Fevolucion_rin"
    );
    expect(resolveLegacyHashToAppTarget("#/acerca")).toBe("/acerca");
    expect(resolveLegacyHashToAppTarget("#/documentacion")).toBe("/documentacion");
  });

  it("restores 404.html sessionStorage redirects and rewrites legacy hashes via replaceState without growing history", () => {
    const startLen = window.history.length;
    window.history.replaceState(null, "", "/datos-bo/");
    window.sessionStorage.setItem(
      SPA_REDIRECT_STORAGE_KEY,
      "/datos-bo/paquetes/ine-dpa/municipios/020101"
    );

    applyBootUrlNormalization(window, "/datos-bo/");
    expect(window.location.pathname).toBe("/datos-bo/paquetes/ine-dpa/municipios/020101");
    expect(window.sessionStorage.getItem(SPA_REDIRECT_STORAGE_KEY)).toBeNull();
    expect(window.history.length).toBe(startLen);

    // Reject protocol-relative and WHATWG leading-backslash open-redirect attempts without SecurityError
    window.history.replaceState(null, "", "/datos-bo/#/buscador?q=censo");
    window.sessionStorage.setItem(SPA_REDIRECT_STORAGE_KEY, "//evil.example/phish");
    applyBootUrlNormalization(window, "/datos-bo/");
    expect(window.location.pathname).toBe("/datos-bo/catalogo");
    expect(window.location.search).toBe("?q=censo");
    expect(window.location.hash).toBe("");
    expect(window.history.length).toBe(startLen);

    expect(isSafeSameOriginAppPath("/\\evil.example/phish")).toBe(false);
    expect(isSafeSameOriginAppPath("//evil.example/phish")).toBe(false);
    expect(isSafeSameOriginAppPath("/\t/evil.example/phish")).toBe(false);
    expect(isSafeSameOriginAppPath("/paquetes/ine-dpa/municipios/020101")).toBe(true);
    expect(resolveLegacyHashToAppTarget("#/\\evil.example/phish")).toBeNull();
    expect(resolveLegacyHashToAppTarget("#//evil.example/phish")).toBeNull();
    expect(resolveLegacyRouteTarget("/\\evil.example/phish")).toBeNull();

    window.history.replaceState(null, "", "/#/\\evil.example/phish");
    window.sessionStorage.setItem(SPA_REDIRECT_STORAGE_KEY, "/\\evil.example/phish");
    expect(() => applyBootUrlNormalization(window, "/")).not.toThrow();
    expect(window.location.pathname).toBe("/");
    expect(window.location.hash).toBe("");

    // Reset window URL for subsequent tests
    window.history.replaceState(null, "", "/");
  });

  it("dispatches /paquetes/:bundleSlug/* without collisions across views, concepts, 1-/2-/3-segment classifications, %2F codes, and boundary codes 99/999999", () => {
    const { catalog } = buildTestFixtures();
    const bundlesBySlug = new Map(catalog.bundles.map((b) => [b.bundle_slug, b]));
    const nodesByKey = new Map(catalog.nodes.map((n) => [n.node_key, n]));

    expect(canonicalNodeRoute(catalog.nodes[3])).toBe(
      "/paquetes/bcb-semanal/views/evolucion_rin"
    );
    expect(buildBundlePath("ine-dpa")).toBe("/paquetes/ine-dpa");
    expect(
      buildSharedEntityPath("datos-gob-bo", "classifications/entidades_publicas", "INE")
    ).toBe("/paquetes/datos-gob-bo/classifications/entidades_publicas/INE");

    const bundleRes = resolveBundleSubroute({
      bundleSlug: "ine-dpa",
      splat: "",
      bundlesBySlug,
      nodesByKey,
    });
    expect(bundleRes.kind).toBe("bundle");

    const viewRes = resolveBundleSubroute({
      bundleSlug: "bcb-semanal",
      splat: "views/evolucion_rin",
      bundlesBySlug,
      nodesByKey,
    });
    expect(viewRes.kind).toBe("view");
    if (viewRes.kind === "view") {
      expect(viewRes.nodeKey).toBe("bcb-semanal:views/evolucion_rin");
    }

    // Classification node itself resolves to `concept`, while `/<code >` resolves to `shared_entity`
    const clsSelfRes = resolveBundleSubroute({
      bundleSlug: "ine-dpa",
      splat: "departamentos",
      bundlesBySlug,
      nodesByKey,
    });
    expect(clsSelfRes.kind).toBe("concept");

    const deptBoundaryRes = resolveBundleSubroute({
      bundleSlug: "ine-dpa",
      splat: "departamentos/99",
      rawAppPathname: "/paquetes/ine-dpa/departamentos/99",
      bundlesBySlug,
      nodesByKey,
    });
    expect(deptBoundaryRes.kind).toBe("shared_entity");
    if (deptBoundaryRes.kind === "shared_entity") {
      expect(deptBoundaryRes.classificationKey).toBe("ine-dpa:departamentos");
      expect(deptBoundaryRes.entityCode).toBe("99");
    }

    const muniBoundaryRes = resolveBundleSubroute({
      bundleSlug: "ine-dpa",
      splat: "municipios/999999",
      rawAppPathname: "/paquetes/ine-dpa/municipios/999999",
      bundlesBySlug,
      nodesByKey,
    });
    expect(muniBoundaryRes.kind).toBe("shared_entity");
    if (muniBoundaryRes.kind === "shared_entity") {
      expect(muniBoundaryRes.entityCode).toBe("999999");
    }

    // 2-segment classification
    const instRes = resolveBundleSubroute({
      bundleSlug: "datos-gob-bo",
      splat: "classifications/entidades_publicas/INE",
      rawAppPathname: "/paquetes/datos-gob-bo/classifications/entidades_publicas/INE",
      bundlesBySlug,
      nodesByKey,
    });
    expect(instRes.kind).toBe("shared_entity");
    if (instRes.kind === "shared_entity") {
      expect(instRes.classificationPath).toBe("classifications/entidades_publicas");
      expect(instRes.entityCode).toBe("INE");
    }

    // 3-segment classification
    const snisRes = resolveBundleSubroute({
      bundleSlug: "snis",
      splat: "referencias/municipios/readme/020101",
      rawAppPathname: "/paquetes/snis/referencias/municipios/readme/020101",
      bundlesBySlug,
      nodesByKey,
    });
    expect(snisRes.kind).toBe("shared_entity");
    if (snisRes.kind === "shared_entity") {
      expect(snisRes.classificationPath).toBe("referencias/municipios/readme");
      expect(snisRes.entityCode).toBe("020101");
    }

    // %2F-encoded slash inside entity code
    const slashCodeRes = resolveBundleSubroute({
      bundleSlug: "datos-bo-stats",
      splat: "classifications/repositorios_datos_bo/andres-chirinos/datos-bo",
      rawAppPathname:
        "/paquetes/datos-bo-stats/classifications/repositorios_datos_bo/andres-chirinos%2Fdatos-bo",
      bundlesBySlug,
      nodesByKey,
    });
    expect(slashCodeRes.kind).toBe("shared_entity");
    if (slashCodeRes.kind === "shared_entity") {
      expect(slashCodeRes.entityCode).toBe("andres-chirinos/datos-bo");
    }

    // Unknown bundle / unknown concept
    expect(
      resolvePaqueteRoute({
        bundleSlug: "paquete-fantasma",
        bundles: catalog.bundles,
        nodes: catalog.nodes,
      }).kind
    ).toBe("unknown_bundle");
    expect(
      resolvePaqueteRoute({
        bundleSlug: "bcb-semanal",
        splat: "concepto_inexistente_xyz",
        bundles: catalog.bundles,
        nodes: catalog.nodes,
      }).kind
    ).toBe("unknown_concept");
  });

  it("redirects flat legacy routes inside <AppRoutes /> with replace semantics", async () => {
    const { catalog, searchEngine } = buildTestFixtures();
    let observedLocation = "";
    function Probe() {
      const loc = useLocation();
      observedLocation = `${loc.pathname}${loc.search}`;
      return null;
    }

    const container = await mountElementAsync(
      <MemoryRouter initialEntries={["/buscador?q=reservas&author=BCB"]}>
        <Probe />
        <AppRoutes catalog={catalog} searchEngine={searchEngine} />
      </MemoryRouter>
    );

    expect(observedLocation).toBe("/catalogo?q=reservas&author=BCB");
    expect(container.querySelector("h1")?.textContent).toBe("Catálogo");
  });
});

describe("F10 — Strict 5-Entry Institutional Navbar, Inicio 4 Blocks & Relocated AiQuickConnectBar", () => {
  it("renders strictly 5 primary nav links in exact order, mobile-visible ⌘K trigger, relocated AiQuickConnectBar in footer, and 0 Layer-1 jargon", async () => {
    const { catalog, searchEngine } = buildTestFixtures();
    expect(PRIMARY_NAV_ITEMS.map((i) => i.label)).toEqual([
      "Inicio",
      "Gráficas",
      "Tableros",
      "Catálogo",
      "Acerca",
    ]);

    const container = await mountElementAsync(
      <MemoryRouter initialEntries={["/"]}>
        <Layout catalog={catalog} searchEngine={searchEngine} />
      </MemoryRouter>
    );

    const header = container.querySelector("header")!;
    const navLinks = Array.from(header.querySelectorAll("nav a"));
    expect(navLinks.map((a) => a.textContent?.trim())).toEqual([
      "Inicio",
      "Gráficas",
      "Tableros",
      "Catálogo",
      "Acerca",
    ]);

    // Brand is outside <nav>, has no "| ODKN", and ⌘K button is visible across viewports (no `hidden md:flex`)
    expect(header.textContent).not.toContain("ODKN");
    const omniboxBtn = header.querySelector('button[aria-label*="⌘K"]') as HTMLButtonElement;
    expect(omniboxBtn).not.toBeNull();
    expect(omniboxBtn.className).not.toContain("hidden");
    expect(omniboxBtn.querySelector("kbd")?.textContent).toBe("⌘K");

    // Footer houses relocated AiQuickConnectBar with visible MCP label plus /laboratorio and /documentacion links
    const footer = container.querySelector("footer")!;
    expect(footer.textContent).toContain("Conectar IA / MCP:");
    expect(footer.textContent).toContain("Copiar MCP");
    expect(footer.querySelector('a[href="/laboratorio"]')).not.toBeNull();
    expect(footer.querySelector('a[href="/documentacion"]')).not.toBeNull();
    expect(container.textContent || "").not.toMatch(FORBIDDEN_LAYER1_REGEX);
  });

  it("organizes HomePage into strictly 4 clean ordered <section> blocks with zero AiQuickConnectBar or /graficas anchors in Hero", () => {
    const { catalog, searchEngine } = buildTestFixtures();
    const container = mountElement(
      <MemoryRouter initialEntries={["/"]}>
        <HomePage catalog={catalog} searchEngine={searchEngine} />
      </MemoryRouter>
    );

    const sections = Array.from(container.querySelectorAll(":scope > div > section"));
    expect(sections.length).toBe(4);

    // Block 1: Hero without AiQuickConnectBar and without /graficas or /tableros anchors polluting Block 2/3 locators
    expect(sections[0].querySelector("h1")?.textContent).toBe("Datos Bolivia");
    expect(sections[0].textContent).not.toContain("Conectar IA");
    expect(sections[0].textContent).not.toContain("Copiar MCP");
    expect(sections[0].querySelector('a[href*="/graficas"]')).toBeNull();
    expect(sections[0].querySelector('a[href*="/views/"]')).toBeNull();
    expect(sections[0].querySelector('a[href*="/tableros"]')).toBeNull();
    expect(sections[0].querySelectorAll("dl dt").length).toBeGreaterThanOrEqual(5);
    expect(sections[0].textContent).toContain("DataUMSA");
    expect(sections[0].textContent).toContain("Paquetes");
    expect(sections[0].textContent).toContain("Gráficas");

    // Block 2: Featured OWID Precalculated Charts
    expect(sections[1].querySelector("h2")?.textContent).toBe("Gráficas destacadas");
    expect(
      sections[1].querySelector('a[href="/paquetes/bcb-semanal/views/evolucion_rin"]')
    ).not.toBeNull();

    // Block 3: Featured Environment Dashboards with visible URLs & 0 iframes
    expect(sections[2].querySelector("h2")?.textContent).toBe("Tableros del entorno");
    expect(sections[2].querySelectorAll("iframe").length).toBe(0);
    expect(
      sections[2].querySelector('a[href*="www.andreschirinos.com/bcb-data"]')
    ).not.toBeNull();
    expect(
      sections[2].querySelector('a[href*="www.andreschirinos.com/datos-bo-stats"]')
    ).not.toBeNull();

    // Block 4: Featured Bundles & Concepts
    expect(sections[3].querySelector("h2")?.textContent).toBe(
      "Paquetes y conceptos destacados"
    );
    expect(container.textContent || "").not.toMatch(FORBIDDEN_LAYER1_REGEX);
  });
});

describe("F11 — /tableros Environment Dashboards Two-Pass Deduplication & DashboardCard", () => {
  it("deduplicates by canonical URL, includes datos-bo-stats, normalizes www., strips .git, and preserves ecosystem vs federated badges", () => {
    const { catalog } = buildTestFixtures();
    const merged = mergeEnvironmentDashboards(catalog.config, catalog.bundles);

    expect(merged.map((d) => d.id)).toEqual([
      "bcb-data",
      "portales-mp",
      "atlas-parlamentario",
      "datos-bo-stats",
    ]);
    expect(merged.some((d) => d.id === "datos-bo-stats")).toBe(true);

    const bcb = merged.find((d) => d.id === "bcb-data")!;
    expect(bcb.dashboard_url).toBe("https://www.andreschirinos.com/bcb-data/");
    expect(bcb.repo_url).toBe("https://github.com/andres-chirinos/bcb-data");
    expect(bcb.kind).toBe("federated_odkn");

    // delitos-fiscalia shares portales.mp.gob.bo URL but MUST NOT overwrite ecosystem kind
    const mp = merged.find((d) => d.id === "portales-mp")!;
    expect(mp.kind).toBe("ecosystem");
    expect(formatVisibleDashboardUrl(mp.dashboard_url)).toBe(
      "www.andreschirinos.com/portales.mp.gob.bo"
    );
    expect(normalizeDashboardUrl("https://github.com/andres-chirinos/datos-bo")).toBeNull();
    expect(cleanGitHubRepoUrl("https://github.com/andres-chirinos/obscd.git")).toBe(
      "https://github.com/andres-chirinos/obscd"
    );
  });

  it("renders visible URL pills, copies full https:// URL to clipboard, renders 0 iframes, and omits /paquetes/null on ecosystem cards", async () => {
    const { catalog } = buildTestFixtures();
    const writeTextSpy = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText: writeTextSpy } });

    const container = mountElement(
      <MemoryRouter initialEntries={["/tableros"]}>
        <TablerosPage catalog={catalog} />
      </MemoryRouter>
    );

    expect(container.querySelector("h1")?.textContent).toBe("Tableros del entorno");
    expect(container.querySelectorAll("iframe").length).toBe(0);
    expect(container.textContent).toContain("Paquete federado + Tablero");
    expect(container.textContent).toContain("Tablero del ecosistema");
    expect(container.querySelector('a[href*="/paquetes/null"]')).toBeNull();
    expect(container.querySelector('a[href*="/paquetes/undefined"]')).toBeNull();

    // Ecosystem card without bundle_slug verifies zero package link
    const standalone = mergeEnvironmentDashboards(catalog.config, catalog.bundles).find(
      (d) => d.id === "atlas-parlamentario"
    )!;
    const cardEl = mountElement(
      <MemoryRouter>
        <DashboardCard item={standalone} />
      </MemoryRouter>
    );
    expect(cardEl.querySelector('a[href^="/paquetes/"]')).toBeNull();
    const openLink = cardEl.querySelector('a[target="_blank"]')!;
    expect(openLink.getAttribute("rel")).toContain("noopener");

    const copyBtn = Array.from(cardEl.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Copiar URL")
    )!;
    await act(async () => {
      copyBtn.click();
    });
    expect(writeTextSpy).toHaveBeenCalledWith(
      "https://www.andreschirinos.com/atlas-parlamentario/"
    );
    expect(cardEl.textContent).toContain("URL copiada");
  });
});

describe("F12 — /catalogo (0 KB WASM) Default Paquetes, Strict 4 Tabs & Regex-Safe Search", () => {
  it("opens on Paquetes by default, exposes strictly 4 tabs (no 5th SQL tab), and falls back cleanly on invalid ?tab=sql", () => {
    expect(parseCatalogoTab(null)).toBe("paquetes");
    expect(parseCatalogoTab("sql")).toBe("paquetes");
    expect(parseCatalogoTab("inexistente_999")).toBe("paquetes");
    expect(parseCatalogoTab("conceptos")).toBe("conceptos");
    expect(parseCatalogoTab("paquetes")).toBe("paquetes");
    expect(parseCatalogoTab("variables")).toBe("variables");
    expect(parseCatalogoTab("cruces")).toBe("cruces");

    const { catalog, searchEngine } = buildTestFixtures();
    const container = mountElement(
      <MemoryRouter initialEntries={["/catalogo?tab=sql"]}>
        <CatalogoPage catalog={catalog} searchEngine={searchEngine} />
      </MemoryRouter>
    );

    const tabs = Array.from(container.querySelectorAll('[role="tablist"] [role="tab"]'));
    expect(tabs.length).toBe(4);
    expect(tabs.map((t) => t.textContent?.replace(/\d+/g, "").trim())).toEqual([
      "Paquetes",
      "Conceptos",
      "Variables",
      "Mapa de cruces",
    ]);
    expect(tabs[0].getAttribute("aria-selected")).toBe("true");
    // Contextual SQL CTA exists outside tablist
    expect(container.querySelector('a[href="/laboratorio"]')?.textContent).toContain(
      "Cruzar en Laboratorio SQL"
    );
    expect(container.textContent || "").not.toMatch(FORBIDDEN_LAYER1_REGEX);
  });

  it("handles regex metacharacter queries without throwing, renders Spanish empty state + Limpiar filtros, and hides ODKN-E014 on Paquetes tab", () => {
    const { catalog, searchEngine } = buildTestFixtures();
    const container = mountElement(
      <MemoryRouter
        initialEntries={[`/catalogo?tab=conceptos&q=${encodeURIComponent("[([*+?^${}()|\\")}`]}
      >
        <CatalogoPage catalog={catalog} searchEngine={searchEngine} />
      </MemoryRouter>
    );

    expect(container.textContent).toContain(
      "No se encontraron conceptos con los criterios seleccionados."
    );
    const resetBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Limpiar filtros")
    )!;
    expect(resetBtn).not.toBeUndefined();

    act(() => {
      resetBtn.click();
    });
    expect(container.textContent).toContain("Ciudadanía Digital en Bolivia");

    // Switch to Paquetes tab and confirm pending_external ODKN-E014 notes never leak
    const paquetesTab = Array.from(
      container.querySelectorAll('[role="tablist"] [role="tab"]')
    )[1] as HTMLButtonElement;
    act(() => {
      paquetesTab.click();
    });
    expect(paquetesTab.getAttribute("aria-selected")).toBe("true");
    expect(container.textContent).toContain("Reservas Internacionales BCB");
    expect(container.textContent).not.toContain("ODKN-E014");
    expect(container.textContent || "").not.toMatch(FORBIDDEN_LAYER1_REGEX);
  });
});

describe("F13 — Omnibox ⌘K (<dialog closedby='any'>), Shared Entities & FORCE11 Citations", () => {
  it("indexes bundles, OWID charts, dashboards, concepts (x-odkn.labels aliases + accent folding), and shared entities (02, 020101, 050101, 090503, INE) with [Paquete] · [Tipo] badges", () => {
    const { searchEngine } = buildTestFixtures();

    expect(
      extractOdknLabelAliases({
        pref_label: { es: "Ciudadanía Digital", en: "Digital citizenship" },
        alt_label: ["Ciudadano Digital", "E-citizenship"],
      })
    ).toEqual([
      "Ciudadanía Digital",
      "Digital citizenship",
      "Ciudadano Digital",
      "E-citizenship",
    ]);

    const deptHits = searchEngine.searchOmnibox("02");
    expect(deptHits[0].route).toBe("/paquetes/ine-dpa/departamentos/02");
    expect(deptHits[0].badgeText).toBe(
      "División Político-Administrativa de Bolivia · Departamento"
    );

    const muniHits = searchEngine.searchOmnibox("020101");
    expect(muniHits[0].route).toBe("/paquetes/ine-dpa/municipios/020101");
    expect(muniHits[0].badgeText).toContain("· Municipio");

    const pandoBoundaryHits = searchEngine.searchOmnibox("090503");
    expect(pandoBoundaryHits[0].route).toBe("/paquetes/ine-dpa/municipios/090503");
    expect(pandoBoundaryHits[0].title).toContain("Santos Mercado");

    // Accent-folded search "potosi" finds Potosí (05 & 050101)
    const potosiHits = searchEngine.searchOmnibox("potosi");
    expect(potosiHits.some((h) => h.route === "/paquetes/ine-dpa/departamentos/05")).toBe(
      true
    );
    expect(
      potosiHits.some((h) => h.route === "/paquetes/ine-dpa/municipios/050101")
    ).toBe(true);

    // Public institution INE
    const ineHits = searchEngine.searchOmnibox("INE");
    expect(ineHits[0].route).toBe(
      "/paquetes/datos-gob-bo/classifications/entidades_publicas/INE"
    );
    expect(ineHits[0].badgeText).toContain("· Institución pública");

    // Multilingual x-odkn.labels alias match
    const aliasHits = searchEngine.searchOmnibox("e-citizenship");
    expect(aliasHits[0].route).toBe(
      "/paquetes/agetic-data/concepts/digital_citizenship"
    );
    expect(aliasHits[0].badgeText).toBe(
      "Gobierno Electrónico y Ciudadanía Digital · Concepto de dominio"
    );

    // Every hit carries a clean `[Paquete] · [Tipo]` badge free of forbidden jargon
    for (const h of searchEngine.searchOmnibox("")) {
      expect(h.badgeText).toContain(" · ");
      expect(h.badgeText).not.toMatch(FORBIDDEN_LAYER1_REGEX);
    }
  });

  it("opens native <dialog closedby='any'> via showModal() without body overflow mutation and navigates via ArrowDown + Enter", () => {
    const { searchEngine } = buildTestFixtures();
    const onClose = vi.fn();
    let currentPath = "/";
    function LocationObserver() {
      const loc = useLocation();
      currentPath = loc.pathname;
      return null;
    }

    const container = mountElement(
      <MemoryRouter initialEntries={["/"]}>
        <LocationObserver />
        <CommandPaletteModal
          isOpen={true}
          onClose={onClose}
          searchEngine={searchEngine}
        />
      </MemoryRouter>
    );

    const dialog = container.querySelector("dialog")!;
    expect(dialog).not.toBeNull();
    expect(dialog.getAttribute("closedby")).toBe("any");
    expect(dialog.getAttribute("role")).toBeNull();
    expect(dialog.getAttribute("aria-modal")).toBeNull();
    expect(document.body.style.overflow).toBe("");

    const input = dialog.querySelector('input[type="search"]') as HTMLInputElement;
    expect(input).not.toBeNull();

    act(() => {
      const setter = Object.getOwnPropertyDescriptor(
        window.HTMLInputElement.prototype,
        "value"
      )?.set;
      setter?.call(input, "020101");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });

    act(() => {
      input.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })
      );
    });

    expect(currentPath).toBe("/paquetes/ine-dpa/municipios/020101");
    expect(onClose).toHaveBeenCalled();
  });

  it("generates FORCE11 Spanish APA, balanced-brace BibTeX, JSON.parse-valid CSL-JSON, Zenodo DOI + SHA fixity, and dynamic Python/R snippets", async () => {
    const cit = buildCitations({
      kind: "concept",
      title: "Reservas Internacionales {Serie Oficial",
      canonicalPath: "/paquetes/bcb-semanal/dataset",
      bundleSlug: "bcb-semanal",
      bundleTitle: "Reservas Internacionales BCB",
      nodeKey: "bcb-semanal:dataset",
      okfType: "Dataset",
      authors: ["Banco Central de Bolivia"],
      year: 2026,
      catalogUrl: "https://andreschirinos.com/datos-bo",
      doiUrl: "https://doi.org/10.5281/zenodo.22986311",
      commitSha: "8830db25da58e3a85af8944520c7d6cb309581a2",
      sha256: "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
      distributions: [
        {
          name: "rin",
          ref: "https://www.andreschirinos.com/datos-bo/data/rin.csv",
          media_type: "text/csv",
          sha256: "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
        },
      ],
    });

    // Canonical www. normalization + Zenodo DOI + cryptographic hex fixity
    expect(cit.canonicalUrl).toBe(
      "https://www.andreschirinos.com/datos-bo/paquetes/bcb-semanal/dataset"
    );
    expect(cit.apaEs).toContain("10.5281/zenodo.22986311");
    expect(cit.apaEs).toContain("8830db25da58");
    expect(cit.apaEs).toContain("e3b0c44298fc1c14");
    expect(cit.apaEs).not.toMatch(FORBIDDEN_LAYER1_REGEX);

    // Character-by-character BibTeX brace balance check (even with unbalanced `{` in raw title!)
    let depth = 0;
    for (const ch of cit.bibtex) {
      if (ch === "{") depth += 1;
      else if (ch === "}") depth -= 1;
      expect(depth).toBeGreaterThanOrEqual(0);
    }
    expect(depth).toBe(0);
    expect(cit.bibtex).toContain("8830db25da58e3a85af8944520c7d6cb309581a2");

    // Valid CSL-JSON object
    const parsedCsl = JSON.parse(cit.cslJson) as Record<string, unknown>;
    expect(parsedCsl.DOI).toBe("10.5281/zenodo.22986311");
    expect(parsedCsl.URL).toBe(
      "https://www.andreschirinos.com/datos-bo/paquetes/bcb-semanal/dataset"
    );
    expect(parsedCsl.version).toBe("8830db25da58e3a85af8944520c7d6cb309581a2");

    // Dynamic Python (datos_bo) & R interpolation
    expect(cit.pythonSnippet).toContain('import datos_bo as db');
    expect(cit.pythonSnippet).toContain('db.load("bcb-semanal:dataset", as_df=True)');
    expect(cit.rSnippet).toContain("bcb-semanal:dataset");
    expect(cit.rSnippet).toContain("read.csv(");

    // Interactive CitationDrawer 1-click copy & hidden="until-found" inactive panels
    const writeTextSpy = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText: writeTextSpy } });

    const drawerEl = mountElement(
      <CitationDrawer
        citation={{
          kind: "view",
          title: "Evolución RIN",
          canonicalPath: "/paquetes/bcb-semanal/views/evolucion_rin",
          bundleSlug: "bcb-semanal",
          bundleTitle: "Reservas Internacionales BCB",
          nodeKey: "bcb-semanal:views/evolucion_rin",
          commitSha: "8830db25da58e3a85af8944520c7d6cb309581a2",
        }}
      />
    );

    const toggleBtn = drawerEl.querySelector("button")!;
    expect(toggleBtn.textContent).toContain("Citar este recurso");
    act(() => {
      toggleBtn.click();
    });

    const openSection = drawerEl.querySelector('section[data-citation="true"]')!;
    expect(openSection).not.toBeNull();
    expect(openSection.getAttribute("aria-label")).toContain("Citar este recurso");
    // Inside the single outer .editorial-sheet div, there are ZERO nested inner divs
    const drawerSheet = openSection.querySelector(":scope > div.editorial-sheet")!;
    expect(drawerSheet).not.toBeNull();
    expect(drawerSheet.querySelectorAll("div").length).toBe(0);

    const hiddenPanels = drawerEl.querySelectorAll('[role="tabpanel"][hidden="until-found"]');
    expect(hiddenPanels.length).toBe(4);

    // Select CSL-JSON tab, then click the drawer's first /Copiar/i button -> must copy valid CSL-JSON
    const cslTab = Array.from(drawerSheet.querySelectorAll('[role="tab"]')).find((b) =>
      b.textContent?.includes("CSL-JSON")
    ) as HTMLButtonElement;
    expect(cslTab).not.toBeUndefined();
    act(() => {
      cslTab.click();
    });

    const firstCopyBtn = Array.from(drawerSheet.querySelectorAll("button")).find((b) =>
      /Copiar/i.test(b.textContent || "")
    ) as HTMLButtonElement;
    expect(firstCopyBtn.textContent).toContain("Copiar CSL-JSON");
    await act(async () => {
      firstCopyBtn.click();
    });
    expect(writeTextSpy).toHaveBeenCalledTimes(1);
    const copiedCsl = JSON.parse(String(writeTextSpy.mock.calls[0][0])) as Record<
      string,
      unknown
    >;
    expect(copiedCsl.DOI).toBe("10.5281/zenodo.22986311");
    expect(firstCopyBtn.textContent).toContain("Copiar CSL-JSON");

    // Select BibTeX tab, then click the drawer's first /Copiar/i button -> must copy BibTeX
    const bibTab = Array.from(drawerSheet.querySelectorAll('[role="tab"]')).find((b) =>
      b.textContent?.includes("BibTeX")
    ) as HTMLButtonElement;
    act(() => {
      bibTab.click();
    });
    await act(async () => {
      firstCopyBtn.click();
    });
    expect(writeTextSpy).toHaveBeenCalledTimes(2);
    expect(String(writeTextSpy.mock.calls[1][0])).toContain("@misc{");
  });

  it("enforces AND omnibox semantics, live re-renders CommandPaletteModal on progressive alias hydration, and deduplicates Ministerio Público onto official MP", async () => {
    const { catalog } = buildTestFixtures();
    catalog.config.source_institutions = [
      ...(catalog.config.source_institutions || []),
      {
        name: "Ministerio Público",
        full_name: "Fiscalía General del Estado",
        logo_path: "logos/mp.webp",
      },
    ];
    catalog.manifest.packs.previews = [
      {
        path: "packs/previews-datos-gob-bo-000.json",
        bundle_slug: "datos-gob-bo",
        sha256: "4444444444444444444444444444444444444444444444444444444444444444",
        bytes: 512,
      },
    ];

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("previews-datos-gob-bo-000.json")) {
        return new Response(
          JSON.stringify({
            items: {
              "datos-gob-bo:classifications/entidades_publicas": {
                columns: [
                  { name: "codigo", type: "string" },
                  { name: "nombre", type: "string" },
                  { name: "sigla", type: "string" },
                ],
                rows: [
                  ["INE", "Instituto Nacional de Estadística", "INE"],
                  ["MP", "Ministerio Público (Fiscalía General del Estado)", "MP"],
                ],
              },
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response(JSON.stringify({ features: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });

    const freshEngine = new CatalogSearchEngine(
      catalog.bundles,
      catalog.nodes,
      [],
      catalog.attributionsIndex
    );
    const bootstrappedEntities = await loadSharedEntitiesBootstrap(catalog);
    freshEngine.setSharedEntities(bootstrappedEntities);

    // Ministerio Público from portal.config.json merges onto official MP without duplicate entity
    const mpInstEntities = bootstrappedEntities.filter(
      (e) =>
        e.entity_kind === "institucion" &&
        e.aliases.some((a) => a.toLowerCase().includes("ministerio público"))
    );
    expect(mpInstEntities.length).toBe(1);
    expect(mpInstEntities[0].code).toBe("MP");

    const mpHits = freshEngine.searchOmnibox("Ministerio Público");
    expect(mpHits[0].route).toBe(
      "/paquetes/datos-gob-bo/classifications/entidades_publicas/MP"
    );

    // Non-existent snake_case query must return 0 hits under AND semantics (never match "entidad" via OR)
    expect(freshEngine.searchOmnibox("zz_entidad_inexistente_999")).toEqual([]);

    // Technical concept_id slug ("digital_citizenship") matches immediately before alias hydration without leaking matchedAlias
    const preHydrationIdHits = freshEngine.searchOmnibox("digital_citizenship");
    expect(preHydrationIdHits.length).toBe(1);
    expect(preHydrationIdHits[0].route).toBe(
      "/paquetes/agetic-data/concepts/digital_citizenship"
    );
    expect(preHydrationIdHits[0].matchedAlias).toBeUndefined();

    // Open CommandPaletteModal BEFORE x-odkn.labels-only alias ("Ciberciudadanía") is hydrated, then hydrate live
    const onClose = vi.fn();
    const container = mountElement(
      <MemoryRouter initialEntries={["/"]}>
        <CommandPaletteModal
          isOpen={true}
          onClose={onClose}
          searchEngine={freshEngine}
          hydrationVersion={0}
        />
      </MemoryRouter>
    );

    const input = container.querySelector('dialog input[type="search"]') as HTMLInputElement;
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(
        window.HTMLInputElement.prototype,
        "value"
      )?.set;
      setter?.call(input, "Ciberciudadanía");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(container.textContent).toContain("No se encontraron recursos ni entidades");

    // Progressive alias hydration resolves while dialog stays open -> live update without typing again!
    act(() => {
      freshEngine.hydrateNodeAliases({
        "agetic-data:concepts/digital_citizenship": [
          "E-citizenship",
          "Ciudadano Digital",
          "Ciberciudadanía",
        ],
      });
      mountedRoot!.render(
        <MemoryRouter initialEntries={["/"]}>
          <CommandPaletteModal
            isOpen={true}
            onClose={onClose}
            searchEngine={freshEngine}
            hydrationVersion={1}
          />
        </MemoryRouter>
      );
    });
    expect(container.textContent).toContain("Ciudadanía Digital en Bolivia");
    expect(container.textContent).toContain("Ciberciudadanía");
    expect(freshEngine.searchOmnibox("E-citizenship")[0].matchedAlias).toBe("E-citizenship");
  });

  it("places #main-search-input first inside <main> on /catalogo, scopes VariablesPage as data-layer='2', renders <article> hairline cards on /graficas, and sanitizes empty-title/brace/newline citations", async () => {
    const { catalog, searchEngine } = buildTestFixtures();

    // 1. /catalogo primary search input MUST be the first search input inside <main>
    const catContainer = await mountElementAsync(
      <MemoryRouter initialEntries={["/catalogo"]}>
        <AppRoutes catalog={catalog} searchEngine={searchEngine} />
      </MemoryRouter>
    );
    const mainEl = catContainer.querySelector("main")!;
    const firstSearch = mainEl.querySelector('input[type="search"]');
    const mainSearch = mainEl.querySelector("#main-search-input");
    expect(mainSearch).not.toBeNull();
    expect(firstSearch).toBe(mainSearch);

    // 2. /graficas renders semantic <article> surface cards (compatible with Wave-3 M3 drop-in replacement)
    const grafContainer = await mountElementAsync(
      <MemoryRouter initialEntries={["/graficas"]}>
        <GraficasPage catalog={catalog} />
      </MemoryRouter>
    );
    expect(grafContainer.querySelector("h1")?.textContent).toMatch(/Gr[aá]ficas/i);
    expect(grafContainer.querySelectorAll("article").length).toBeGreaterThanOrEqual(1);

    // 3. /documentacion exposes visible MCP tab & AiQuickConnectBar MCP buttons + semantic <article> cards
    const docContainer = mountElement(
      <MemoryRouter initialEntries={["/documentacion"]}>
        <DocumentacionPage catalog={catalog} />
      </MemoryRouter>
    );
    expect(docContainer.textContent).toContain("Copiar MCP");
    expect(docContainer.textContent).toContain("4. Conectores MCP e IA");
    expect(docContainer.querySelectorAll("section article.editorial-sheet").length).toBeGreaterThanOrEqual(3);

    // 4. VariablesPage marks physical variable schema container with data-layer="2"
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          variable_row_key: "var-bbox-1",
          bundle_slug: "ine-dpa",
          owner_node_key: "ine-dpa:departamentos",
          owner_concept_id: "departamentos",
          contract_path: "datapackage.yaml",
          contract_standard: "datapackage",
          resource_name: "departamentos",
          field_name: "bbox",
          field_type: "string",
          title: "Caja delimitadora",
          description: "Extensión geográfica",
          unit: null,
          classification_node_key: null,
          required: false,
        }) + "\n",
        { status: 200, headers: { "Content-Type": "application/x-ndjson" } }
      )
    );
    const varContainer = await mountElementAsync(
      <MemoryRouter initialEntries={["/catalogo?tab=variables"]}>
        <VariablesPage catalog={catalog} embeddedInCatalogo />
      </MemoryRouter>
    );
    expect(varContainer.querySelector('[data-layer="2"] table')).not.toBeNull();

    // 5. buildCitations empty-title scrubber fallback + brace/newline safety in Python & R snippets
    const advCit = buildCitations({
      kind: "bundle",
      title: "",
      bundleTitle: "Observatorio ODKN con TLP:GREEN y drift_status L0-L3",
      bundleSlug: "test{unbalanced\ninjected",
      canonicalPath: "/paquetes/obscd",
      authors: ["Equipo ODKN TLP:CLEAR"],
    });
    expect(advCit.apaEs).not.toMatch(FORBIDDEN_LAYER1_REGEX);
    expect(advCit.pythonSnippet).not.toContain("test{unbalanced\ninjected");
    expect(advCit.pythonSnippet).toContain(
      'print(f"{len(nodos)} recursos en", "test{unbalanced injected")'
    );
    expect(advCit.rSnippet).toContain('"test{unbalanced injected"');
  });

  it("renders InstitutionalBootShell synchronously inside <App /> before async catalog resolution and transitions cleanly to hydrated routes", async () => {
    const { catalog } = buildTestFixtures();
    const activeBase = resolveActiveBasename();
    window.history.replaceState({}, "", activeBase === "/" ? "/" : `${activeBase}/`);

    let releaseConfigFetch: (() => void) | null = null;
    const configGate = new Promise<void>((resolve) => {
      releaseConfigFetch = resolve;
    });

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (url.includes("portal.config.json")) {
        await configGate;
        return new Response(JSON.stringify(catalog.config), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.includes("catalog_manifest.json")) {
        return new Response(JSON.stringify(catalog.manifest), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.includes("federation_status.json")) {
        return new Response(JSON.stringify(catalog.federation), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.includes("view_previews.json")) {
        return new Response(JSON.stringify(catalog.viewPreviews), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.includes("attributions_index.json")) {
        return new Response(JSON.stringify(catalog.attributionsIndex), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.includes("bundle_summaries.ndjson")) {
        const ndjson = catalog.bundles.map((b) => JSON.stringify(b)).join("\n") + "\n";
        return new Response(ndjson, {
          status: 200,
          headers: { "Content-Type": "application/x-ndjson" },
        });
      }
      if (url.includes("catalog_nodes.ndjson")) {
        const ndjson = catalog.nodes.map((n) => JSON.stringify(n)).join("\n") + "\n";
        return new Response(ndjson, {
          status: 200,
          headers: { "Content-Type": "application/x-ndjson" },
        });
      }
      return new Response("{}", { status: 200 });
    });

    // Synchronous mount BEFORE loadCoreCatalog() resolves
    const appContainer = mountElement(<App />);
    const bootHeader = appContainer.querySelector("header");
    expect(bootHeader).not.toBeNull();
    expect(bootHeader?.className).toContain("bg-white/95");
    expect(bootHeader?.className).toContain("border-b");
    expect(bootHeader?.className).toContain("border-[var(--dm-border)]");

    const bootNavLinks = Array.from(appContainer.querySelectorAll("header nav a")).map((a) =>
      a.textContent?.trim()
    );
    expect(bootNavLinks).toEqual(["Inicio", "Gráficas", "Tableros", "Catálogo", "Acerca"]);
    expect(appContainer.querySelectorAll("h1").length).toBe(1);
    expect(appContainer.querySelector("h1")?.textContent?.trim()).toBe("Datos Bolivia");
    expect(appContainer.querySelectorAll("main section").length).toBe(4);
    expect(appContainer.querySelectorAll("main article.editorial-sheet").length).toBe(4);
    expect(appContainer.textContent || "").not.toMatch(FORBIDDEN_LAYER1_REGEX);

    // Release pending catalog fetch and verify seamless transition to hydrated HomePage
    await act(async () => {
      releaseConfigFetch?.();
      await Promise.resolve();
      await Promise.resolve();
      await new Promise((r) => setTimeout(r, 15));
    });

    expect(appContainer.textContent).toContain("Con el apoyo y colaboración de");
    expect(appContainer.querySelectorAll("h1").length).toBe(1);
    fetchSpy.mockRestore();

    // Also verify route-matched InstitutionalBootShell heading on /tableros
    const tablerosBoot = mountElement(
      <MemoryRouter initialEntries={["/tableros"]}>
        <InstitutionalBootShell />
      </MemoryRouter>
    );
    expect(tablerosBoot.querySelector("h1")?.textContent?.trim()).toBe("Tableros del entorno");
    expect(tablerosBoot.querySelectorAll("main article.editorial-sheet").length).toBe(1);
  });

  it("renders semantic <article> surface cards across all 4 tabs of DocumentacionPage", () => {
    const { catalog } = buildTestFixtures();

    const tabExpectations: Array<{ url: string; minArticles: number; expectedText: string }> = [
      { url: "/documentacion", minArticles: 3, expectedText: "Instalación rápida de" },
      {
        url: "/documentacion?tab=artefactos",
        minArticles: 1,
        expectedText: "Archivos estáticos publicados por el compilador",
      },
      {
        url: "/documentacion?tab=replicar",
        minArticles: 5,
        expectedText: "Replicar este portal para otra institución en 4 pasos",
      },
      {
        url: "/documentacion?tab=ia",
        minArticles: 3,
        expectedText: "Protocolo abierto de contexto para asistentes",
      },
    ];

    for (const item of tabExpectations) {
      const container = mountElement(
        <MemoryRouter initialEntries={[item.url]}>
          <DocumentacionPage catalog={catalog} />
        </MemoryRouter>
      );
      expect(container.querySelector("header.editorial-sheet h1")?.textContent?.trim()).toBe(
        "Documentación"
      );
      const articles = container.querySelectorAll("section article");
      expect(articles.length).toBeGreaterThanOrEqual(item.minArticles);
      expect(container.querySelectorAll("section article.editorial-sheet").length).toBeGreaterThanOrEqual(1);
      expect(container.textContent).toContain(item.expectedText);
    }
  });

  it("hydrates node aliases incrementally in O(|batch|) with { rebuildMiniSearch: false } and rebuilds MiniSearch cleanly via miniSearchDirty", () => {
    const { catalog } = buildTestFixtures();
    const engine = new CatalogSearchEngine(
      catalog.bundles,
      catalog.nodes,
      [],
      catalog.attributionsIndex
    );

    const rev0 = engine.revision;
    // Technical concept_id tokens match pre-hydration, whereas x-odkn.labels-only aliases ("Ciberciudadanía") start at 0 hits
    expect(engine.search("digital_citizenship", { kind: "concept" }).total).toBe(1);
    expect(engine.searchOmnibox("Ciberciudadanía")).toEqual([]);
    expect(engine.search("Ciberciudadanía", { kind: "concept" }).total).toBe(0);

    // Batch 1 & Batch 2 with { rebuildMiniSearch: false }: Omnibox matches immediately in O(|batch|) while MiniSearch defers rebuild
    engine.hydrateNodeAliases(
      {
        "agetic-data:concepts/digital_citizenship": [
          "E-citizenship",
          "Ciudadano Digital",
          "Ciberciudadanía",
        ],
      },
      { rebuildMiniSearch: false }
    );
    const rev1 = engine.revision;
    expect(rev1).toBeGreaterThan(rev0);

    const omniboxBatchHits = engine.searchOmnibox("E-citizenship");
    expect(omniboxBatchHits.length).toBeGreaterThanOrEqual(1);
    expect(omniboxBatchHits[0].route).toBe("/paquetes/agetic-data/concepts/digital_citizenship");
    expect(omniboxBatchHits[0].matchedAlias).toBe("E-citizenship");
    expect(engine.searchOmnibox("Ciberciudadanía")[0]?.matchedAlias).toBe("Ciberciudadanía");
    // Multi-field MiniSearch query combining newly hydrated alias token ("ciberciudadanía") + summary ("trámites") stays 0 until MiniSearch rebuilds
    expect(engine.search("ciberciudadanía trámites", { kind: "concept" }).total).toBe(0);

    // Final completion call with identical already-merged map and { rebuildMiniSearch: true } MUST rebuild MiniSearch once via miniSearchDirty!
    engine.hydrateNodeAliases(
      {
        "agetic-data:concepts/digital_citizenship": [
          "E-citizenship",
          "Ciudadano Digital",
          "Ciberciudadanía",
        ],
      },
      { rebuildMiniSearch: true }
    );
    expect(engine.revision).toBeGreaterThan(rev1);

    const fullFacetedSearch = engine.search("ciberciudadanía trámites", { kind: "concept" });
    expect(fullFacetedSearch.total).toBe(1);
    expect(fullFacetedSearch.hits[0].route).toBe(
      "/paquetes/agetic-data/concepts/digital_citizenship"
    );
    expect(engine.searchOmnibox("digital_citizenship")[0]?.matchedAlias).toBeUndefined();
  });

  it("uses <h2> inside CommandPaletteModal (preserving single-<h1> invariant) and does not echo raw query tokens in empty state", async () => {
    const { catalog, searchEngine } = buildTestFixtures();
    const container = await mountElementAsync(
      <MemoryRouter initialEntries={["/tableros"]}>
        <AppRoutes catalog={catalog} searchEngine={searchEngine} />
      </MemoryRouter>
    );

    // Page + always-mounted <dialog> together must contain strictly ONE <h1> in the entire document
    expect(container.querySelectorAll("h1").length).toBe(1);
    expect(container.querySelectorAll("dialog h1").length).toBe(0);
    expect(container.querySelectorAll("dialog h2").length).toBe(1);

    // Open CommandPaletteModal and enter an unmatched query token: empty state must NOT echo the raw token
    const triggerBtn = container.querySelector(
      'header button[aria-label*="búsqueda rápida" i]'
    ) as HTMLButtonElement;
    expect(triggerBtn).not.toBeNull();
    act(() => {
      triggerBtn.click();
    });

    const dialogInput = container.querySelector(
      'dialog input[type="search"]'
    ) as HTMLInputElement;
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(
        window.HTMLInputElement.prototype,
        "value"
      )?.set;
      setter?.call(dialogInput, "token_no_existente_090599");
      dialogInput.dispatchEvent(new Event("input", { bubbles: true }));
    });

    const emptyParagraph = container.querySelector("dialog p");
    expect(emptyParagraph?.textContent?.trim()).toBe(
      "No se encontraron recursos ni entidades para la consulta ingresada."
    );
    expect(emptyParagraph?.textContent).not.toContain("token_no_existente_090599");
    expect(container.querySelectorAll("h1").length).toBe(1);
  });

  it(
    "resolves snake_case concept_id query 'name_province' in /catalogo and CommandPaletteModal without exposing raw snake_case or alias jargon in Layer 1",
    async () => {
      const { catalog } = buildTestFixtures();
      const metBundle: BundleSummaryRow = {
        ...catalog.bundles[0],
        bundle_slug: "meteorologia-bolivia",
        bundle_id: "did:web:datos.bo:meteorologia-bolivia",
        title: "Meteorología Bolivia",
        description: "Observaciones meteorológicas diarias por provincia.",
      };
      const nameProvinceNode: CatalogNodeRow = {
        ...catalog.nodes[0],
        node_key: "meteorologia-bolivia:variables/name_province",
        bundle_slug: "meteorologia-bolivia",
        concept_id: "variables/name_province",
        rel_path: "variables/name_province.md",
        title: "Nombre de Provincia (meteorologia-bolivia)",
        summary: "Variable local enlazada a provincias del clasificador territorial.",
        okf_type: "Variable",
        tags_pipe: "dpa|ine|provincias|variable",
      };

      const extendedCatalog: CoreCatalogData = {
        ...catalog,
        bundles: [...catalog.bundles, metBundle],
        nodes: [...catalog.nodes, nameProvinceNode],
      };
      const extendedEngine = new CatalogSearchEngine(
        extendedCatalog.bundles,
        extendedCatalog.nodes,
        [],
        extendedCatalog.attributionsIndex
      );

      // 1. /catalogo faceted search DOM integration (T4-J03 Step 1 exact path)
      const catContainer = await mountElementAsync(
        <MemoryRouter initialEntries={["/catalogo?tab=conceptos"]}>
          <CatalogoPage catalog={extendedCatalog} searchEngine={extendedEngine} />
        </MemoryRouter>
      );
      const searchInput = catContainer.querySelector("#main-search-input") as HTMLInputElement;
      expect(searchInput).not.toBeNull();
      act(() => {
        const setter = Object.getOwnPropertyDescriptor(
          window.HTMLInputElement.prototype,
          "value"
        )?.set;
        setter?.call(searchInput, "name_province");
        searchInput.dispatchEvent(new Event("input", { bubbles: true }));
      });

      const cardLink = catContainer.querySelector(
        'a[href="/paquetes/meteorologia-bolivia/variables/name_province"]'
      );
      expect(cardLink).not.toBeNull();
      const cardEl = cardLink?.closest("article") || catContainer;
      expect(cardEl.textContent).toContain("Nombre de Provincia");
      expect(cardEl.textContent || "").not.toMatch(FORBIDDEN_LAYER1_REGEX);
      expect(cardEl.textContent).not.toContain("variables/name_province");

      // 2. CommandPaletteModal ⌘K DOM integration
      const omniContainer = mountElement(
        <MemoryRouter initialEntries={["/"]}>
          <CommandPaletteModal
            isOpen={true}
            onClose={() => {}}
            searchEngine={extendedEngine}
            hydrationVersion={0}
          />
        </MemoryRouter>
      );
      const omniInput = omniContainer.querySelector(
        'dialog input[type="search"]'
      ) as HTMLInputElement;
      act(() => {
        const setter = Object.getOwnPropertyDescriptor(
          window.HTMLInputElement.prototype,
          "value"
        )?.set;
        setter?.call(omniInput, "name_province");
        omniInput.dispatchEvent(new Event("input", { bubbles: true }));
      });

      expect(omniContainer.textContent).toContain("Nombre de Provincia (meteorologia-bolivia)");
      expect(omniContainer.textContent).toContain("Meteorología Bolivia · Variable estadística");
      expect(omniContainer.textContent).not.toContain("(alias:");
      expect(omniContainer.textContent).not.toContain("variables/name_province");
      expect(omniContainer.textContent || "").not.toMatch(FORBIDDEN_LAYER1_REGEX);
    },
    20_000
  );
});
