import fs from "node:fs";
import path from "node:path";
import { act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CoreCatalogData } from "../lib/catalogClient";
import * as entityCoverageMod from "../lib/entityCoverage";
import {
  DEPT_INE_TO_ISO_BO,
  buildCrossBundleEntityProfile,
  findConceptByCodeOrQuery,
  getClassificationDatasets,
  getClassificationMatchingNodeKeys,
  getClassificationViews,
  getConceptSituation,
  getDepartmentChildMunicipalities,
  joinGraphConceptsToSharedOptions,
  searchConceptsInClassification,
  sortEntityCoverageMatrix,
} from "../lib/entityCoverage";
import {
  bundleRoleAnchorId,
  bundleRoleHeadingEs,
  normalizeExternalHref,
  normalizeUrlDisplayText,
  prepareArticleMarkdown,
  rewriteArticleMarkdownHref,
  scrubLayer1PreservingEdgesEs,
  stripYamlFrontmatter,
} from "../lib/markdownArticle";
import BundleDetailPageDefault, {
  BundleDetailPage,
} from "../pages/BundleDetailPage";
import ConceptDetailPageDefault, {
  ConceptDetailPage,
} from "../pages/ConceptDetailPage";
import SharedEntityDetailPageDefault, {
  SharedEntityDetailPage,
} from "../pages/SharedEntityDetailPage";
import {
  METADATA_BOX_TITLES,
  computeDefaultMetadataOpenBox,
} from "../components/concept/StructuredMetadataBoxes";
import type {
  BundleSummaryRow,
  CatalogNodeRow,
  DocItem,
  JoinGraph,
  SharedEntityRecord,
} from "../types/catalog";

// Enable React 19 act() environment in Vitest jsdom
(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

const FORBIDDEN_LAYER1_RE =
  /\b(?:ODKN|DSSE|ODRL|TLP:CLEAR|TLP:GREEN|TLP:AMBER|TLP:RED|drift_status|schema_drift|trust_tier|okf_type|bundle_slug|node_key|overview_markdown|x-odkn|bbox)\b|\bL0\s*[–-]\s*L3\b|\[\s*-6[0-9]\.\d+\s*,\s*-(?:9|1[0-9]|2[0-3])\.\d+/;

function collectLayer1VisibleText(root: HTMLElement): string {
  const chunks: string[] = [];
  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const val = node.nodeValue || "";
      if (val.trim()) chunks.push(val);
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as HTMLElement;
    const tag = el.tagName.toUpperCase();
    if (
      tag === "SCRIPT" ||
      tag === "STYLE" ||
      tag === "SVG" ||
      tag === "NOSCRIPT"
    ) {
      return;
    }
    if (
      el.hasAttribute("hidden") ||
      el.getAttribute("aria-hidden") === "true" ||
      (tag === "DIALOG" && !el.hasAttribute("open"))
    ) {
      return;
    }
    if (
      el.querySelector("h1") === null &&
      (el.getAttribute("data-layer") === "2" ||
        /^[1-4]$/.test(el.getAttribute("data-wikidata-box") || ""))
    ) {
      return;
    }
    for (const child of Array.from(el.childNodes)) {
      walk(child);
    }
  };
  walk(root);
  return chunks.join(" ");
}

let activeRoots: Array<{ root: Root; host: HTMLDivElement }> = [];

async function mountInRouter(
  initialUrl: string,
  routePath: string,
  element: ReactElement
): Promise<HTMLDivElement> {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  activeRoots.push({ root, host });

  await act(async () => {
    root.render(
      <MemoryRouter initialEntries={[initialUrl]}>
        <Routes>
          <Route path={routePath} element={element} />
          <Route
            path="*"
            element={<div data-route-fallback="true">Ruta navegada</div>}
          />
        </Routes>
      </MemoryRouter>
    );
  });

  await act(async () => {
    await Promise.resolve();
  });

  return host;
}

afterEach(() => {
  for (const { root, host } of activeRoots) {
    act(() => {
      root.unmount();
    });
    host.remove();
  }
  activeRoots = [];
  vi.restoreAllMocks();
});

function makeBaseNode(
  overrides: Partial<CatalogNodeRow> &
    Pick<CatalogNodeRow, "node_key" | "bundle_slug" | "concept_id" | "rel_path" | "title" | "okf_type">
): CatalogNodeRow {
  return {
    summary: "Recurso público verificado para análisis territorial e institucional.",
    odkn_category: "data",
    status: "active",
    effective_tlp: "TLP:CLEAR",
    access_rights: "PUBLIC",
    access_tier_hint: "L0",
    access_kinds_pipe: "direct_file",
    auth_schemes_pipe: "",
    has_odrl_policy: false,
    allow_external_llm_context: true,
    trust_tier: "verified",
    crypto_tier: "verified",
    crypto_verified: true,
    origin_verified: true,
    primary_signer_role: "curator",
    primary_signer_subject: "did:web:www.andreschirinos.com:datos-bo",
    is_stale: false,
    drift_status: "ok",
    primary_media_type: "text/csv",
    temporal_start: "2012",
    temporal_end: "2025",
    periodicity: "P1Y",
    bbox_west: -69.64,
    bbox_south: -22.9,
    bbox_east: -57.45,
    bbox_north: -9.67,
    tags_pipe: "bolivia|oficial",
    doc_pack: `packs/docs-${overrides.bundle_slug}-000.json`,
    preview_pack: null,
    ...overrides,
  };
}

function buildM4CatalogFixture(): {
  catalog: CoreCatalogData;
  sharedEntities: SharedEntityRecord[];
  joinGraph: JoinGraph;
  digitalCitizenshipDoc: DocItem;
  departamentosDatasetDoc: DocItem;
} {
  const bundles: BundleSummaryRow[] = [
    {
      bundle_slug: "ine-dpa",
      bundle_id: "did:web:datos.bo:ine-dpa",
      title: "División Político-Administrativa (INE)",
      description: "Padrón territorial oficial de los 9 departamentos y 343 municipios de Bolivia.",
      base_uri: "https://www.andreschirinos.com/datos-bo/paquetes/ine-dpa",
      did: "did:web:datos.bo:ine-dpa",
      concept_count: 4,
      variable_count: 14,
      repo_url: "https://github.com/andres-chirinos/datos-bo.git",
      commit_sha: "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678",
      license: "CC-BY-4.0",
      exported_tlp_ceiling: "TLP:CLEAR",
      overview_markdown:
        "---\nokf_version: '0.3'\nx-odkn:\n  tlp_ceiling: TLP:CLEAR\n---\n# Padrón Oficial INE DPA\n\nConsulta [Departamentos](departamentos.md), [Municipios](./municipios.md#estructura), [Índice de clasificaciones](classifications/index.md) y el estándar ODKN con TLP:CLEAR.",
      concept_groups: {
        Classification: [
          {
            node_key: "ine-dpa:departamentos",
            relative_path: "departamentos.md",
            title: "Departamentos de Bolivia",
            okf_type: "Classification",
            summary: "Los 9 departamentos oficiales.",
          },
          {
            node_key: "ine-dpa:municipios",
            relative_path: "municipios.md",
            title: "Municipios de Bolivia",
            okf_type: "Classification",
            summary: "Los 343 municipios oficiales.",
          },
        ],
        Crosswalk: [
          {
            node_key: "ine-dpa:crosswalks/iso_departamentos",
            relative_path: "crosswalks/iso_departamentos.md",
            title: "Pasarela INE a ISO 3166-2",
            okf_type: "Crosswalk",
            summary: "Equivalencia departamental.",
          },
        ],
        View: [
          {
            node_key: "ine-dpa:views/mapa_departamentos",
            relative_path: "views/mapa_departamentos.md",
            title: "Población por departamento",
            okf_type: "View",
            summary: "Mapa departamental.",
          },
          {
            node_key: "ine-dpa:views/nacidos_vivos_municipios_snis",
            relative_path: "views/nacidos_vivos_municipios_snis.md",
            title: "Nacidos vivos por municipio",
            okf_type: "View",
            summary: "Mapa municipal SNIS.",
          },
        ],
      },
    },
    {
      bundle_slug: "agetic-data",
      bundle_id: "did:web:datos.bo:agetic-data",
      title: "Gobierno Electrónico y Ciudadanía Digital",
      description: "Conceptos y registros de transformación digital pública.",
      base_uri: null,
      did: null,
      concept_count: 2,
      variable_count: 8,
      repo_url: "https://github.com/andres-chirinos/agetic-data",
      commit_sha: "99aa00bb11cc22dd33ee44ff5566778899aabbcc",
      license: "CC-BY-4.0",
      exported_tlp_ceiling: "TLP:CLEAR",
      overview_markdown: "# Gobierno Electrónico\n\nRevisa [Ciudadanía Digital](concepts/digital_citizenship.md).",
    },
    {
      bundle_slug: "bcb-semanal",
      bundle_id: "did:web:datos.bo:bcb-semanal",
      title: "Reservas Internacionales BCB (Resumen)",
      description: "Serie semanal curada del Banco Central de Bolivia.",
      base_uri: null,
      did: null,
      concept_count: 2,
      variable_count: 6,
      repo_url: "https://github.com/andres-chirinos/datos-bo",
      commit_sha: "8830db25da58e3a85af8944520c7d6cb309581a2",
      dashboard_url: "https://www.andreschirinos.com/bcb-data/",
      expanded_bundle_slug: "bcb-data",
      related_bundle_slug: "bcb-data",
      license: "CC-BY-4.0",
      overview_markdown: "# Reservas BCB\n\nSerie semanal conectada a [dataset](dataset.md).",
    },
    {
      bundle_slug: "bcb-data",
      bundle_id: "did:web:datos.bo:bcb-data",
      title: "Estadísticas Monetarias Completas BCB",
      description: "Repositorio federado completo del Banco Central de Bolivia.",
      base_uri: null,
      did: null,
      concept_count: 10,
      variable_count: 42,
      repo_url: "https://github.com/andres-chirinos/bcb-data.git",
      commit_sha: "1b878c63f0e1d2c3b4a5968778695a4b3c2d1e0f",
      dashboard_url: "https://www.andreschirinos.com/bcb-data/",
      related_bundle_slug: "bcb-semanal",
      license: "CC-BY-4.0",
      overview_markdown: "# BCB Completo\n\nRepositorio externo completo.",
    },
    {
      bundle_slug: "datos-bo-stats",
      bundle_id: "did:web:datos.bo:datos-bo-stats",
      title: "Métricas Operativas del Portal",
      description: "Estadísticas públicas de adopción, repositorios y salud del ecosistema.",
      base_uri: null,
      did: null,
      concept_count: 1,
      variable_count: 4,
      repo_url: "https://github.com/andres-chirinos/datos-bo-stats",
      commit_sha: "445566778899aabbccddeeff0011223344556677",
      dashboard_url: "https://www.andreschirinos.com/datos-bo-stats/",
      license: "CC-BY-4.0",
      overview_markdown: "# Métricas Operativas\n\nSeguimiento diario.",
    },
    {
      bundle_slug: "datos-gob-bo",
      bundle_id: "did:web:datos.bo:datos-gob-bo",
      title: "Catálogo Nacional de Datos Abiertos",
      description: "Directorio de instituciones públicas bolivianas.",
      base_uri: null,
      did: null,
      concept_count: 2,
      variable_count: 10,
      repo_url: "https://github.com/andres-chirinos/datos-bo",
      commit_sha: "11223344556677889900aabbccddeeff11223344",
      license: "CC-BY-4.0",
      overview_markdown: "# Datos Abiertos\n\nEntidades públicas productoras.",
    },
    {
      bundle_slug: "obscd",
      bundle_id: "did:web:datos.bo:obscd",
      title: "Observatorio Boliviano de Seguridad Ciudadana",
      description: "Estadísticas departamentales de seguridad.",
      base_uri: null,
      did: null,
      concept_count: 2,
      variable_count: 12,
      repo_url: "https://github.com/andres-chirinos/obscd",
      commit_sha: "abcdef0123456789abcdef0123456789abcdef01",
      dashboard_url: "https://www.andreschirinos.com/obscd/",
      license: "CC-BY-4.0",
      overview_markdown: "# Seguridad Ciudadana\n\nSeries departamentales.",
    },
    {
      bundle_slug: "meteorologia-bolivia",
      bundle_id: "did:web:datos.bo:meteorologia-bolivia",
      title: "Red Meteorológica de Bolivia",
      description: "Estaciones climatológicas e hidrometeorológicas.",
      base_uri: null,
      did: null,
      concept_count: 1,
      variable_count: 9,
      repo_url: "https://github.com/andres-chirinos/datos-bo",
      commit_sha: "fedcba9876543210fedcba9876543210fedcba98",
      license: "CC-BY-4.0",
      overview_markdown: "# Meteorología\n\nEstaciones SENAMHI.",
    },
  ];

  const nodes: CatalogNodeRow[] = [
    makeBaseNode({
      node_key: "ine-dpa:departamentos",
      bundle_slug: "ine-dpa",
      concept_id: "departamentos",
      rel_path: "departamentos.md",
      title: "Departamentos de Bolivia",
      okf_type: "Classification",
    }),
    makeBaseNode({
      node_key: "ine-dpa:municipios",
      bundle_slug: "ine-dpa",
      concept_id: "municipios",
      rel_path: "municipios.md",
      title: "Municipios de Bolivia",
      okf_type: "Classification",
    }),
    makeBaseNode({
      node_key: "ine-dpa:crosswalks/iso_departamentos",
      bundle_slug: "ine-dpa",
      concept_id: "crosswalks/iso_departamentos",
      rel_path: "crosswalks/iso_departamentos.md",
      title: "Pasarela INE a ISO 3166-2",
      okf_type: "Crosswalk",
    }),
    makeBaseNode({
      node_key: "ine-dpa:views/mapa_departamentos",
      bundle_slug: "ine-dpa",
      concept_id: "views/mapa_departamentos",
      rel_path: "views/mapa_departamentos.md",
      title: "Población por departamento",
      okf_type: "View",
    }),
    makeBaseNode({
      node_key: "ine-dpa:views/nacidos_vivos_municipios_snis",
      bundle_slug: "ine-dpa",
      concept_id: "views/nacidos_vivos_municipios_snis",
      rel_path: "views/nacidos_vivos_municipios_snis.md",
      title: "Nacidos vivos por municipio",
      okf_type: "View",
    }),
    makeBaseNode({
      node_key: "agetic-data:concepts/digital_citizenship",
      bundle_slug: "agetic-data",
      concept_id: "concepts/digital_citizenship",
      rel_path: "concepts/digital_citizenship.md",
      title: "Ciudadanía Digital",
      okf_type: "Concept",
    }),
    makeBaseNode({
      node_key: "agetic-data:datasets/registros_ciudadania",
      bundle_slug: "agetic-data",
      concept_id: "datasets/registros_ciudadania",
      rel_path: "datasets/registros_ciudadania.md",
      title: "Registros de Ciudadanía Digital",
      okf_type: "Dataset",
    }),
    makeBaseNode({
      node_key: "bcb-semanal:dataset",
      bundle_slug: "bcb-semanal",
      concept_id: "dataset",
      rel_path: "dataset.md",
      title: "Serie Semanal de Reservas Internacionales",
      okf_type: "Dataset",
      periodicity: "P7D",
    }),
    makeBaseNode({
      node_key: "bcb-semanal:views/evolucion_rin",
      bundle_slug: "bcb-semanal",
      concept_id: "views/evolucion_rin",
      rel_path: "views/evolucion_rin.md",
      title: "Evolución de las Reservas Internacionales Netas",
      okf_type: "View",
    }),
    makeBaseNode({
      node_key: "datos-gob-bo:classifications/entidades_publicas",
      bundle_slug: "datos-gob-bo",
      concept_id: "classifications/entidades_publicas",
      rel_path: "classifications/entidades_publicas.md",
      title: "Entidades Públicas de Bolivia",
      okf_type: "Classification",
    }),
    makeBaseNode({
      node_key: "datos-gob-bo:dataset",
      bundle_slug: "datos-gob-bo",
      concept_id: "dataset",
      rel_path: "dataset.md",
      title: "Inventario de Conjuntos Publicados",
      okf_type: "Dataset",
    }),
    makeBaseNode({
      node_key: "obscd:datasets/obscd_dossier",
      bundle_slug: "obscd",
      concept_id: "datasets/obscd_dossier",
      rel_path: "datasets/obscd_dossier.md",
      title: "Dossier Departamental de Seguridad Ciudadana",
      okf_type: "Dataset",
    }),
    makeBaseNode({
      node_key: "meteorologia-bolivia:dataset",
      bundle_slug: "meteorologia-bolivia",
      concept_id: "dataset",
      rel_path: "dataset.md",
      title: "Series Climatológicas de Estaciones",
      okf_type: "Dataset",
    }),
  ];

  const catalog: CoreCatalogData = {
    config: {
      site_title: "Datos Bolivia",
      site_subtitle: "Portal federado de datos abiertos",
      organization: "Datos Bolivia",
      catalog_url: "https://www.andreschirinos.com/datos-bo",
      repository_url: "https://github.com/andres-chirinos/datos-bo",
      doi_url: "https://doi.org/10.5281/zenodo.18907447",
      locale: "es-BO",
      featured_concept_keys: [],
      featured_view_keys: [],
      environment_dashboards: [
        {
          id: "bcb-data",
          title: "Observatorio Monetario BCB",
          description: "Tablero interactivo del Banco Central.",
          dashboard_url: "https://www.andreschirinos.com/bcb-data/",
          repo_url: "https://github.com/andres-chirinos/bcb-data",
          bundle_slug: "bcb-data",
          kind: "federated_odkn",
          institution: "BCB",
          coverage: "Nacional · Bolivia",
        },
        {
          id: "obscd",
          title: "Observatorio de Seguridad Ciudadana",
          description: "Tablero departamental de seguridad.",
          dashboard_url: "https://www.andreschirinos.com/obscd/",
          repo_url: "https://github.com/andres-chirinos/obscd",
          bundle_slug: "obscd",
          kind: "federated_odkn",
          institution: "Ministerio Público",
          coverage: "Nacional · 9 departamentos",
        },
      ],
      source_institutions: [
        { name: "INE", full_name: "Instituto Nacional de Estadística" },
        {
          name: "SENAMHI",
          full_name: "Servicio Nacional de Meteorología e Hidrología",
        },
      ],
      map: {
        tile_url: "",
        attribution: "",
        default_center: [-16.5, -64.5],
        default_zoom: 5,
      },
      vistas: {
        max_remote_bytes: 50_000_000,
        query_timeout_ms: 15_000,
        max_rows: 10_000,
        max_share_url_bytes: 4096,
      },
    },
    manifest: {
      catalog_format_version: "1.0.0",
      generated_at: "2026-12-28T00:00:00Z",
      min_trust: "discovery",
      max_tlp: "TLP:CLEAR",
      bundles: [],
      tables: {
        catalog_nodes: {
          ndjson: "tables/catalog_nodes.ndjson",
          csv: null,
          rows: nodes.length,
          sha256: "00",
        },
        catalog_edges: {
          ndjson: "tables/catalog_edges.ndjson",
          csv: null,
          rows: 0,
          sha256: "00",
        },
        catalog_variables: {
          ndjson: "tables/catalog_variables.ndjson",
          csv: null,
          rows: 0,
          sha256: "00",
        },
        bundle_summaries: {
          ndjson: "tables/bundle_summaries.ndjson",
          csv: null,
          rows: bundles.length,
          sha256: "00",
        },
      },
      packs: { docs: [], previews: [] },
    },
    bundles,
    nodes,
    federation: {
      generated_at: "2026-12-28T00:00:00Z",
      local_only: false,
      local_bundles: ["ine-dpa", "bcb-semanal", "datos-gob-bo", "meteorologia-bolivia"],
      active_external: [
        {
          id: "bcb-data",
          title: "Estadísticas Monetarias Completas BCB",
          repo: "https://github.com/andres-chirinos/bcb-data",
          sha: "1b878c63f0e1d2c3b4a5968778695a4b3c2d1e0f",
          subpath: "knowledge",
          status: "active",
        },
        {
          id: "obscd",
          title: "Observatorio Boliviano de Seguridad Ciudadana",
          repo: "https://github.com/andres-chirinos/obscd",
          sha: "abcdef0123456789abcdef0123456789abcdef01",
          subpath: "odkn",
          status: "active",
        },
      ],
      pending_external: [],
    },
    viewPreviews: {
      generated_at: "2026-12-28T00:00:00Z",
      items: {
        "ine-dpa:views/mapa_departamentos": {
          view_key: "ine-dpa:views/mapa_departamentos",
          bundle_slug: "ine-dpa",
          view_path: "views/mapa_departamentos",
          source_node_key: "ine-dpa:departamentos",
          classification: "ine-dpa:departamentos",
          map_level: "departamento",
          status: "ready",
          chart_kind: "map",
          x_title: "Departamento",
          y_title: "Población",
          bars: [{ label: "La Paz", value: 3022566 }],
          series: [],
        },
        "ine-dpa:views/nacidos_vivos_municipios_snis": {
          view_key: "ine-dpa:views/nacidos_vivos_municipios_snis",
          bundle_slug: "ine-dpa",
          view_path: "views/nacidos_vivos_municipios_snis",
          source_node_key: "ine-dpa:municipios",
          source_bundle_slugs: ["ine-dpa", "snis"],
          classification: "ine-dpa:municipios",
          map_level: "municipio",
          status: "ready",
          chart_kind: "map",
          x_title: "Municipio",
          y_title: "Nacidos vivos",
          bars: [{ label: "Nuestra Señora de La Paz", value: 14210 }],
          series: [],
        },
        "bcb-semanal:views/evolucion_rin": {
          view_key: "bcb-semanal:views/evolucion_rin",
          bundle_slug: "bcb-semanal",
          view_path: "views/evolucion_rin",
          source_node_key: "bcb-semanal:dataset",
          source_bundle_slugs: ["bcb-semanal", "bcb-data"],
          status: "ready",
          chart_kind: "line",
          x_title: "Fecha",
          y_title: "Millones USD",
          bars: [],
          series: [
            {
              name: "RIN",
              points: [
                { x: "2023", y: 1709 },
                { x: "2024", y: 1976 },
              ],
            },
          ],
        },
      },
    },
    attributionsIndex: {
      generated_at: "2026-12-28T00:00:00Z",
      by_bundle: {
        "ine-dpa": [
          { name: "Instituto Nacional de Estadística (INE)", role: "publisher" },
        ],
        "agetic-data": [{ name: "AGETIC", role: "publisher" }],
        "bcb-semanal": [{ name: "Banco Central de Bolivia (BCB)", role: "publisher" }],
        "bcb-data": [{ name: "Banco Central de Bolivia (BCB)", role: "publisher" }],
        "datos-bo-stats": [{ name: "Andres Chirinos", role: "curator" }],
        "datos-gob-bo": [{ name: "AGETIC", role: "publisher" }],
        obscd: [{ name: "Ministerio Público", role: "publisher" }],
        "meteorologia-bolivia": [
          {
            name: "Servicio Nacional de Meteorología e Hidrología (SENAMHI)",
            role: "publisher",
          },
        ],
      },
      by_node: {
        "agetic-data:concepts/digital_citizenship": {
          attributions: [{ name: "AGETIC", role: "publisher" }],
          has_contract: false,
          has_observed_profile: false,
          has_classification: false,
          direct_l0: true,
        },
        "bcb-semanal:dataset": {
          attributions: [{ name: "Banco Central de Bolivia (BCB)", role: "publisher" }],
          has_contract: true,
          has_observed_profile: true,
          has_classification: false,
          direct_l0: true,
        },
        "meteorologia-bolivia:dataset": {
          attributions: [
            {
              name: "Servicio Nacional de Meteorología e Hidrología (SENAMHI)",
              role: "publisher",
            },
          ],
          has_contract: true,
          has_observed_profile: true,
          has_classification: false,
          direct_l0: true,
        },
      },
    },
  };

  const digitalCitizenshipDoc: DocItem = {
    node_key: "agetic-data:concepts/digital_citizenship",
    bundle_slug: "agetic-data",
    concept_id: "concepts/digital_citizenship",
    markdown_body: [
      "# Título Diferente en Encabezado Markdown",
      "",
      "La ciudadanía digital habilita trámites electrónicos en Bolivia[^ley1080] y se integra con [Registros de Ciudadanía](../datasets/registros_ciudadania.md#variables) y con el [Índice del paquete](../index.md).",
      "",
      "# Sección Secundaria con H1 Interno",
      "",
      "En el ecosistema OKF / ODKN bajo TLP:CLEAR y bbox `[-69.095556, -22.770556, -57.823889, -10.888889]` se documenta en Wikidata (https://www.wikidata.org/entity/Q131303207).",
      "",
      "| Componente | Cobertura | Vigencia | Estado |",
      "| --- | --- | --- | --- |",
      "| Identidad única | Nacional | 2018-2025 | Activo |",
      "| Notificación electrónica | 9 departamentos | 2019-2025 | Activo |",
    ].join("\n"),
    code_blocks: [],
    distributions: [],
    contracts: [],
    access_descriptor: null,
    governance_hint: null,
    observed_profile: null,
    inline_variables: [],
    inline_crosswalk_warnings: [],
    inline_rules: [],
    labels: {
      pref_label: { es: "Ciudadanía Digital", en: "Digital citizenship" },
      alt_label: ["Ciudadano Digital", "E-citizenship"],
    },
    wiki_meta: {
      labels: {
        pref_label: { es: "Ciudadanía Digital", en: "Digital citizenship" },
        alt_label: ["Ciudadano Digital", "E-citizenship"],
      },
      wikidata_qid: "Q131303207",
      territorial_label: "Nacional · Bolivia",
      sources: [
        {
          id: "ley1080",
          title: "Ley N.º 1080 de Ciudadanía Digital",
          resource: "../datasets/registros_ciudadania.md",
          url: "https://www.agetic.gob.bo/ciudadania-digital",
          doi: "10.5281/zenodo.18907447",
        },
      ],
      statements: {
        semantic: [
          {
            property_id: "skos:exactMatch",
            property_label: "Equivalencia exacta",
            value: "https://www.wikidata.org/entity/Q131303207",
            value_label: "Ciudadanía digital en Wikidata",
            href: "https://www.wikidata.org/entity/Q131303207",
            qid: "Q131303207",
          },
        ],
        distributions: [],
        schema_contracts: [],
        provenance_governance: [
          {
            property_id: "dct:publisher",
            property_label: "Institución publicadora",
            value: "AGETIC",
            value_label: "Agencia de Gobierno Electrónico y Tecnologías de Información y Comunicación",
          },
        ],
      },
    },
    extensions: {},
  };

  const departamentosDatasetDoc: DocItem = {
    node_key: "bcb-semanal:dataset",
    bundle_slug: "bcb-semanal",
    concept_id: "dataset",
    markdown_body:
      "# Reservas Internacionales Netas\n\nSerie histórica semanal del Banco Central[^bcb_fuente].\n\n[^bcb_fuente]: Boletín estadístico semanal del Banco Central de Bolivia.",
    code_blocks: [],
    distributions: [
      {
        name: "reservas_semanales.csv",
        path: "/data/reservas_semanales.csv",
        ref: "https://raw.githubusercontent.com/andres-chirinos/datos-bo/main/reservas_semanales.csv",
        format: "csv",
        media_type: "text/csv",
        byte_size: 49152,
        sha256: "75ae7d49c1a2b3d4e5f60718293a4b5c6d7e8f90123456789abcdef012345678",
      },
    ],
    contracts: [],
    access_descriptor: null,
    governance_hint: { has_odrl_policy: false },
    observed_profile: {
      status: "ok",
      checked_at: "2026-12-27",
      distributions: [
        {
          target_ref: "/data/reservas_semanales.csv",
          target_sha256:
            "75ae7d49c1a2b3d4e5f60718293a4b5c6d7e8f90123456789abcdef012345678",
          observed_profile: { row_count: 1024, byte_size: 49152 },
        },
      ],
    },
    inline_variables: [
      {
        variable_row_key: "bcb-semanal:dataset:fecha_corte",
        bundle_slug: "bcb-semanal",
        owner_node_key: "bcb-semanal:dataset",
        owner_concept_id: "dataset",
        contract_path: "/datapackage.yaml",
        contract_standard: "tableschema/2.0",
        resource_name: "reservas",
        field_name: "fecha_corte",
        field_type: "date",
        required: true,
        title: "Fecha de corte semanal",
        description: "Viernes de cierre de cada semana monetaria.",
        variable_node_key: null,
        classification_node_key: null,
        effective_tlp: "TLP:CLEAR",
      },
      {
        variable_row_key: "bcb-semanal:dataset:cod_depto",
        bundle_slug: "bcb-semanal",
        owner_node_key: "bcb-semanal:dataset",
        owner_concept_id: "dataset",
        contract_path: "/datapackage.yaml",
        contract_standard: "tableschema/2.0",
        resource_name: "reservas",
        field_name: "cod_depto",
        field_type: "string",
        required: false,
        title: "Código departamental",
        description: "Clasificador departamental oficial.",
        variable_node_key: null,
        classification_node_key: "ine-dpa:departamentos",
        effective_tlp: "TLP:CLEAR",
      },
    ],
    inline_crosswalk_warnings: [
      {
        crosswalk_node_key: "ine-dpa:crosswalks/iso_departamentos",
        title: "Pasarela INE a ISO 3166-2",
        classification_node_key: "ine-dpa:departamentos",
        non_bijective_cardinalities: ["1:1"],
        valid_from: "2012",
        valid_to: null,
      },
    ],
    inline_rules: [],
    wiki_meta: {
      territorial_label: "Nacional · 9 departamentos",
      statements: {
        semantic: [
          {
            property_id: "dct:identifier",
            property_label: "Identificador del conjunto",
            value: "bcb-semanal:dataset",
            value_label: "Serie Semanal de Reservas Internacionales",
            href: "/paquetes/bcb-semanal/dataset",
          },
        ],
        distributions: [
          {
            property_id: "dcat:distribution",
            property_label: "Archivo de distribución",
            value: "reservas_semanales.csv",
            value_label: "reservas_semanales.csv (CSV)",
            href: "https://raw.githubusercontent.com/andres-chirinos/datos-bo/main/reservas_semanales.csv",
            qualifiers: [
              {
                label: "Suma de verificación SHA-256",
                value:
                  "75ae7d49c1a2b3d4e5f60718293a4b5c6d7e8f90123456789abcdef012345678",
              },
              { label: "Tamaño", value: "48.0 KB" },
            ],
            references: [
              {
                label: "Huella observada",
                sha256:
                  "75ae7d49c1a2b3d4e5f60718293a4b5c6d7e8f90123456789abcdef012345678",
              },
            ],
          },
        ],
        schema_contracts: [
          {
            property_id: "dct:conformsTo",
            property_label: "Esquema tabular",
            value: "tableschema/2.0",
            value_label: "Frictionless Table Schema 2.0",
          },
        ],
        provenance_governance: [],
      },
    },
    extensions: {},
  };

  const sharedEntities: SharedEntityRecord[] = [
    {
      id: "entity:ine-dpa:departamentos:02",
      classification_key: "ine-dpa:departamentos",
      bundle_slug: "ine-dpa",
      bundle_title: "División Político-Administrativa (INE)",
      classification_path: "departamentos",
      code: "02",
      name: "La Paz",
      display_title: "Departamento de La Paz (02)",
      entity_kind: "departamento",
      type_label_es: "Departamento",
      subtitle: "Código oficial INE 02 · Capital: La Paz · Sigla LPZ",
      aliases: ["02", "2", "La Paz", "LPZ"],
      route: "/paquetes/ine-dpa/departamentos/02",
      sigla: "LPZ",
      capital: "La Paz",
      poblacion_2024: 3022566,
      superficie_km2: 133985,
    },
    {
      id: "entity:ine-dpa:departamentos:09",
      classification_key: "ine-dpa:departamentos",
      bundle_slug: "ine-dpa",
      bundle_title: "División Político-Administrativa (INE)",
      classification_path: "departamentos",
      code: "09",
      name: "Pando",
      display_title: "Departamento de Pando (09)",
      entity_kind: "departamento",
      type_label_es: "Departamento",
      subtitle: "Código oficial INE 09 · Capital: Cobija · Sigla PND",
      aliases: ["09", "9", "Pando", "PND"],
      route: "/paquetes/ine-dpa/departamentos/09",
      sigla: "PND",
      capital: "Cobija",
      poblacion_2024: 130761,
      superficie_km2: 63827,
    },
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
      subtitle: "Municipio de La Paz · Prov. Murillo · Código INE 020101",
      aliases: ["020101", "La Paz", "Nuestra Señora de La Paz"],
      route: "/paquetes/ine-dpa/municipios/020101",
      parent_department_code: "02",
      parent_department_name: "La Paz",
      parent_province_code: "0201",
      parent_province_name: "Murillo",
      poblacion_2024: 757431,
    },
    {
      id: "entity:ine-dpa:municipios:090503",
      classification_key: "ine-dpa:municipios",
      bundle_slug: "ine-dpa",
      bundle_title: "División Político-Administrativa (INE)",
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
      parent_province_code: "0905",
      parent_province_name: "Federico Román",
      poblacion_2024: 2347,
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
      subtitle: "Sigla INE · Sector Estadísticas · Nivel Nacional",
      aliases: ["INE", "Instituto Nacional de Estadística"],
      route: "/paquetes/datos-gob-bo/classifications/entidades_publicas/INE",
      sigla: "INE",
      sector: "Planificación y Estadísticas",
      nivel: "Nacional",
    },
    {
      id: "entity:datos-gob-bo:classifications/entidades_publicas:SENAMHI",
      classification_key: "datos-gob-bo:classifications/entidades_publicas",
      bundle_slug: "datos-gob-bo",
      bundle_title: "Catálogo Nacional de Datos Abiertos",
      classification_path: "classifications/entidades_publicas",
      code: "SENAMHI",
      name: "Servicio Nacional de Meteorología e Hidrología",
      display_title: "Servicio Nacional de Meteorología e Hidrología (SENAMHI)",
      entity_kind: "institucion",
      type_label_es: "Institución pública",
      subtitle: "Institución pública fuente · Sigla SENAMHI",
      aliases: ["SENAMHI", "Servicio Nacional de Meteorología e Hidrología"],
      route: "/paquetes/datos-gob-bo/classifications/entidades_publicas/SENAMHI",
      sigla: "SENAMHI",
    },
  ];

  const joinGraph: JoinGraph = {
    schema_version: "1.0.0",
    classifications: {
      "ine-dpa:departamentos": {
        title: "Departamentos de Bolivia",
        bundle_slug: "ine-dpa",
        concepts: [
          {
            code: "02",
            canonical_name: "La Paz",
            label: "La Paz",
            aliases: ["LPZ"],
            present_in: [
              {
                node_key: "bcb-semanal:dataset",
                bundle_slug: "bcb-semanal",
                title: "Serie Semanal de Reservas Internacionales",
                field_name: "cod_depto",
                coverage_mode: "observed",
                observed_rows: 520,
              },
              {
                node_key: "agetic-data:datasets/registros_ciudadania",
                bundle_slug: "agetic-data",
                title: "Registros de Ciudadanía Digital",
                field_name: "departamento_id",
                coverage_mode: "declared",
                observed_rows: null,
              },
            ],
            view_node_keys: ["ine-dpa:views/mapa_departamentos"],
          },
        ],
        datasets: [
          {
            node_key: "bcb-semanal:dataset",
            bundle_slug: "bcb-semanal",
            title: "Serie Semanal de Reservas Internacionales",
            field_name: "cod_depto",
            mode: "exact",
            coverage_mode: "observed",
          },
          {
            node_key: "agetic-data:datasets/registros_ciudadania",
            bundle_slug: "agetic-data",
            title: "Registros de Ciudadanía Digital",
            field_name: "departamento_id",
            mode: "crosswalk",
            coverage_mode: "declared",
          },
        ],
        views: [
          {
            node_key: "ine-dpa:views/mapa_departamentos",
            bundle_slug: "ine-dpa",
            title: "Población por departamento",
            source_node_keys: ["ine-dpa:departamentos"],
            is_cross_dataset: false,
          },
        ],
      },
      "obscd:classifications/dim_territorios": {
        title: "Territorios ISO 3166-2 (OBSCD)",
        bundle_slug: "obscd",
        concepts: [
          {
            code: "BO-L",
            canonical_name: "La Paz",
            label: "La Paz",
            aliases: [],
            present_in: [
              {
                node_key: "obscd:datasets/obscd_dossier",
                bundle_slug: "obscd",
                title: "Dossier Departamental de Seguridad Ciudadana",
                field_name: "codigo_iso",
                coverage_mode: "observed",
                observed_rows: 1840,
              },
            ],
          },
        ],
        datasets: [
          {
            node_key: "obscd:datasets/obscd_dossier",
            bundle_slug: "obscd",
            title: "Dossier Departamental de Seguridad Ciudadana",
            field_name: "codigo_iso",
            mode: "crosswalk",
            coverage_mode: "observed",
          },
        ],
      },
      "ine-dpa:municipios": {
        title: "Municipios de Bolivia",
        bundle_slug: "ine-dpa",
        concepts: [
          {
            code: "020101",
            canonical_name: "Nuestra Señora de La Paz",
            label: "Nuestra Señora de La Paz",
            aliases: ["La Paz"],
            present_in: [
              {
                node_key: "agetic-data:datasets/registros_ciudadania",
                bundle_slug: "agetic-data",
                title: "Registros de Ciudadanía Digital",
                field_name: "codigo_municipio",
                coverage_mode: "observed",
                observed_rows: 18420,
              },
            ],
            // Deliberately put a departmental view BEFORE the municipal choropleth view in raw array
            // to verify M4 sorts exact `map_level === "municipio"` views FIRST!
            view_node_keys: [
              "ine-dpa:views/mapa_departamentos",
              "ine-dpa:views/nacidos_vivos_municipios_snis",
            ],
          },
          {
            code: "090503",
            canonical_name: "Santos Mercado",
            label: "Santos Mercado",
            aliases: [],
            present_in: [
              {
                node_key: "ine-dpa:municipios",
                bundle_slug: "ine-dpa",
                title: "Municipios de Bolivia",
                field_name: "codigo_ine",
                coverage_mode: "observed",
                observed_rows: 1,
              },
            ],
            view_node_keys: ["ine-dpa:views/nacidos_vivos_municipios_snis"],
          },
        ],
      },
      "datos-gob-bo:classifications/entidades_publicas": {
        title: "Entidades Públicas de Bolivia",
        bundle_slug: "datos-gob-bo",
        concepts: [
          {
            code: "INE",
            canonical_name: "Instituto Nacional de Estadística",
            label: "Instituto Nacional de Estadística",
            aliases: ["INE"],
            present_in: [
              {
                node_key: "datos-gob-bo:dataset",
                bundle_slug: "datos-gob-bo",
                title: "Inventario de Conjuntos Publicados",
                field_name: "sigla_entidad",
                coverage_mode: "observed",
                observed_rows: 96,
              },
            ],
          },
        ],
      },
    },
    pairs: [],
  };

  return {
    catalog,
    sharedEntities,
    joinGraph,
    digitalCitizenshipDoc,
    departamentosDatasetDoc,
  };
}

describe("M4 — markdownWiki.ts preprocessing, Layer-1 scrubbing & deterministic link rewriter", () => {
  it("strips YAML frontmatter while preserving body horizontal rules and code blocks", () => {
    const raw = [
      "---",
      "okf_version: '0.3'",
      "x-odkn:",
      "  tlp_ceiling: TLP:CLEAR",
      "---",
      "# Encabezado Principal",
      "",
      "Párrafo introductorio.",
      "",
      "---",
      "",
      "```python",
      "# comentario python que no es H1",
      "x = 42",
      "```",
    ].join("\n");

    const stripped = stripYamlFrontmatter(raw);
    expect(stripped).not.toContain("okf_version");
    expect(stripped).toContain("\n---\n");

    const prepared = prepareArticleMarkdown(raw);
    expect(prepared.markdown).not.toContain("# Encabezado Principal");
    expect(prepared.markdown).toContain("# comentario python que no es H1");
    expect(prepared.toc).toEqual([]);
  });

  it("deduplicates differing leading # H1s, demotes secondary # H1s to ##, and preserves multi-section # Uso Analítico headers", () => {
    const docWithTwoH1s = [
      "# Nombre de Provincia (meteorologia-bolivia)",
      "",
      "Texto descriptivo.",
      "",
      "# Computation",
      "",
      "### Validación Regional",
      "",
      "Detalle adicional.",
    ].join("\n");

    const prep1 = prepareArticleMarkdown(docWithTwoH1s);
    expect(prep1.markdown).not.toContain("Nombre de Provincia");
    expect(prep1.markdown).toContain("## Computation");
    expect(prep1.toc).toEqual([
      { id: "computation", text: "Computation", level: 2 },
      { id: "validacion-regional", text: "Validación Regional", level: 3 },
    ]);

    const multiSectionDoc = [
      "# Uso Analítico",
      "Consulta de estaciones.",
      "# Joins",
      "Cruces territoriales.",
    ].join("\n");
    const prep2 = prepareArticleMarkdown(multiSectionDoc);
    expect(prep2.markdown).toContain("## Uso Analítico");
    expect(prep2.markdown).toContain("## Joins");
    expect(prep2.toc.map((t) => t.id)).toEqual(["uso-analitico", "joins"]);
  });

  it("extracts inline [^id] footnotes backed ONLY by wiki_meta.sources as well as inline [^id]: definitions", () => {
    const { catalog } = buildM4CatalogFixture();
    const nodesByKey = new Map(catalog.nodes.map((n) => [n.node_key, n]));

    const rawMd =
      "# NANDINA\n\nClasificación arancelaria[^ine_portal] armonizada[^regla_local].\n\n[^regla_local]: Norma técnica de correlación aduanera.";

    const prepared = prepareArticleMarkdown(rawMd, {
      wikiSources: [
        {
          id: "ine_portal",
          title: "Portal de Comercio Exterior INE",
          resource: "../datasets/registros_ciudadania.md",
          url: "https://andreschirinos.com/bo-comex",
          doi: "10.5281/zenodo.22986311",
        },
      ],
      linkContext: {
        currentBundleSlug: "agetic-data",
        currentRelativePath: "concepts/digital_citizenship.md",
        nodesByKey,
      },
    });

    expect(prepared.footnotes).toHaveLength(2);
    expect(prepared.footnotes[0].number).toBe(1);
    expect(prepared.footnotes[0].title).toBe("Portal de Comercio Exterior INE");
    expect(prepared.footnotes[0].resourceHref).toBe(
      "/paquetes/agetic-data/datasets/registros_ciudadania"
    );
    expect(prepared.footnotes[0].externalUrl).toBe(
      "https://www.andreschirinos.com/bo-comex"
    );
    expect(prepared.footnotes[0].doiUrl).toBe(
      "https://doi.org/10.5281/zenodo.22986311"
    );
    expect(prepared.footnotes[1].number).toBe(2);
    expect(prepared.footnotes[1].title).toContain(
      "Norma técnica de correlación aduanera"
    );
    expect(prepared.markdown).not.toContain("[^ine_portal]");
    expect(prepared.markdown).toContain("[1](#__wiki-fn-1-0)");
  });

  it("rewrites relative .md, ../index.md, folder/index.md, and repo .csv links while preserving external & #anchor links (including all 41 real Stage-A bundle overviews)", () => {
    const { catalog } = buildM4CatalogFixture();
    const nodesByKey = new Map(catalog.nodes.map((n) => [n.node_key, n]));
    const bcbDataBundle = catalog.bundles.find((b) => b.bundle_slug === "bcb-data")!;

    const ctx = {
      currentBundleSlug: "agetic-data",
      currentRelativePath: "concepts/digital_citizenship.md",
      nodesByKey,
      currentBundle: catalog.bundles.find((b) => b.bundle_slug === "agetic-data")!,
      federation: catalog.federation,
    };

    expect(
      rewriteArticleMarkdownHref(
        "../datasets/registros_ciudadania.md#variables",
        ctx
      )
    ).toEqual({
      href: "/paquetes/agetic-data/datasets/registros_ciudadania#variables",
      isExternal: false,
      isAnchor: false,
    });

    expect(rewriteArticleMarkdownHref("../index.md", ctx)).toEqual({
      href: "/paquetes/agetic-data",
      isExternal: false,
      isAnchor: false,
    });

    expect(rewriteArticleMarkdownHref("../datasets/index.md", ctx)).toEqual({
      href: `/paquetes/agetic-data#${bundleRoleAnchorId("Dataset")}`,
      isExternal: false,
      isAnchor: false,
    });

    expect(
      rewriteArticleMarkdownHref("https://www.wikidata.org/entity/Q131303207", ctx)
    ).toEqual({
      href: "https://www.wikidata.org/entity/Q131303207",
      isExternal: true,
      isAnchor: false,
    });

    expect(rewriteArticleMarkdownHref("#resumen-estructurado", ctx)).toEqual({
      href: "#resumen-estructurado",
      isExternal: false,
      isAnchor: true,
    });

    // Relative .csv inside SHA-pinned external federated bundle with subpath: "knowledge"
    const csvLink = rewriteArticleMarkdownHref("../data/series_long.csv", {
      currentBundleSlug: "bcb-data",
      currentRelativePath: "datasets/estadisticas.md",
      nodesByKey,
      currentBundle: bcbDataBundle,
      federation: catalog.federation,
    });
    expect(csvLink.isExternal).toBe(true);
    expect(csvLink.href).toBe(
      "https://github.com/andres-chirinos/bcb-data/blob/1b878c63f0e1d2c3b4a5968778695a4b3c2d1e0f/knowledge/data/series_long.csv"
    );

    // Real Stage-A corpus verification across all 41 bundle_summaries.ndjson overview_markdown narratives
    const summariesPath = path.resolve(
      __dirname,
      "../../public/tables/bundle_summaries.ndjson"
    );
    const nodesPath = path.resolve(
      __dirname,
      "../../public/tables/catalog_nodes.ndjson"
    );
    if (fs.existsSync(summariesPath) && fs.existsSync(nodesPath)) {
      const realBundles = fs
        .readFileSync(summariesPath, "utf-8")
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line) as BundleSummaryRow);
      const realNodes = fs
        .readFileSync(nodesPath, "utf-8")
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line) as CatalogNodeRow);
      const realNodesByKey = new Map(realNodes.map((n) => [n.node_key, n]));

      expect(realBundles.length).toBeGreaterThanOrEqual(40);

      let rewrittenCount = 0;
      const leftoverMdHrefs: string[] = [];
      const mdLinkRe = /\[[^\]]+\]\(([^)\s]+)\)/g;

      for (const b of realBundles) {
        const bNodes = realNodes.filter((n) => n.bundle_slug === b.bundle_slug);
        let match: RegExpExecArray | null;
        const text = b.overview_markdown || "";
        while ((match = mdLinkRe.exec(text)) !== null) {
          const res = rewriteArticleMarkdownHref(match[1], {
            currentBundleSlug: b.bundle_slug,
            currentRelativePath: "index.md",
            nodesByKey: realNodesByKey,
            bundleNodes: bNodes,
            currentBundle: b,
          });
          rewrittenCount += 1;
          if (!res.isExternal && /\.mdx?(?:$|[?#])/i.test(res.href)) {
            leftoverMdHrefs.push(`${b.bundle_slug}: ${match[1]} -> ${res.href}`);
          }
        }
      }

      expect(rewrittenCount).toBeGreaterThan(200);
      expect(leftoverMdHrefs).toEqual([]);
    }
  });

  it("scrubs all Layer-1 forbidden jargon tokens and raw Bolivia bbox arrays while preserving edge whitespace", () => {
    const dirty =
      " El estándar ODKN y x-odkn.coverage.spatial con TLP:CLEAR (L0–L3), DSSE, ODRL, drift_status y bbox [-69.095556, -22.770556, -57.823889, -10.888889] ";
    const cleaned = scrubLayer1PreservingEdgesEs(dirty);

    expect(cleaned.startsWith(" ")).toBe(true);
    expect(cleaned.endsWith(" ")).toBe(true);
    expect(FORBIDDEN_LAYER1_RE.test(cleaned)).toBe(false);
    expect(bundleRoleHeadingEs("Classification")).toBe("Clasificaciones");
    expect(bundleRoleHeadingEs("Crosswalk")).toBe("Pasarelas de equivalencia");
  });
});

describe("M4 — entityCoverage.ts backward compatibility & cross-bundle shared entity helpers", () => {
  it("preserves all 12 legacy exported functions while adding M4 cross-bundle profile & Spanish collator helpers", () => {
    const requiredLegacyFunctions = [
      "shortClassificationLabel",
      "getClassificationDatasets",
      "getClassificationViews",
      "listEntityClassifications",
      "findConceptByCodeOrQuery",
      "searchConceptsInClassification",
      "getConceptSituation",
      "getClassificationMatchingNodeKeys",
      "getViewsForClassificationOrConcept",
      "getClassificationBadgesForView",
      "getJoinPairsForConcept",
      "joinGraphConceptsToSharedOptions",
    ] as const;

    for (const fnName of requiredLegacyFunctions) {
      expect(typeof entityCoverageMod[fnName]).toBe("function");
    }
    expect(DEPT_INE_TO_ISO_BO["02"]).toBe("BO-L");
    expect(DEPT_INE_TO_ISO_BO["09"]).toBe("BO-N");
  });

  it("merges ISO BO-* sibling departmental datasets, attribution-published institution datasets, and sorts exact map_level OWID views first", () => {
    const { catalog, sharedEntities, joinGraph } = buildM4CatalogFixture();

    // 1. Department 02 merges `ine-dpa:departamentos` ("02") + `obscd:classifications/dim_territorios` ("BO-L")
    const dept02Bootstrap = sharedEntities.find((e) => e.code === "02")!;
    const dept02Sit = getConceptSituation(
      joinGraph,
      "ine-dpa:departamentos",
      "02"
    );
    const dept02Profile = buildCrossBundleEntityProfile({
      classificationKey: "ine-dpa:departamentos",
      entityCode: "02",
      bootstrapEntity: dept02Bootstrap,
      allBootstrapEntities: sharedEntities,
      situation: dept02Sit,
      joinGraph,
      bundles: catalog.bundles,
      nodes: catalog.nodes,
      viewPreviews: catalog.viewPreviews,
      attributionsIndex: catalog.attributionsIndex,
    });

    expect(dept02Profile.datasets.map((d) => d.node_key)).toContain(
      "obscd:datasets/obscd_dossier"
    );
    expect(dept02Profile.counts.totalDatasets).toBe(3);
    expect(dept02Profile.childMunicipalities.map((m) => m.code)).toEqual([
      "020101",
    ]);

    // 2. Municipality 020101 sorts `map_level === "municipio"` view FIRST ahead of departmental view
    const muniBootstrap = sharedEntities.find((e) => e.code === "020101")!;
    const muniSit = getConceptSituation(
      joinGraph,
      "ine-dpa:municipios",
      "020101"
    );
    const muniProfile = buildCrossBundleEntityProfile({
      classificationKey: "ine-dpa:municipios",
      entityCode: "020101",
      bootstrapEntity: muniBootstrap,
      allBootstrapEntities: sharedEntities,
      situation: muniSit,
      joinGraph,
      bundles: catalog.bundles,
      nodes: catalog.nodes,
      viewPreviews: catalog.viewPreviews,
      attributionsIndex: catalog.attributionsIndex,
    });

    expect(muniProfile.chartViews.length).toBeGreaterThanOrEqual(2);
    expect(muniProfile.chartViews[0].node_key).toBe(
      "ine-dpa:views/nacidos_vivos_municipios_snis"
    );
    expect(muniProfile.chartViews[0].entity_deep_link).toBe(
      "/paquetes/ine-dpa/views/nacidos_vivos_municipios_snis?entities=020101"
    );

    // 3. Bootstrap-only institution SENAMHI (absent from join_graph.json) resolves datasets via attributionsIndex
    const senamhiBootstrap = sharedEntities.find((e) => e.code === "SENAMHI")!;
    const senamhiProfile = buildCrossBundleEntityProfile({
      classificationKey: "datos-gob-bo:classifications/entidades_publicas",
      entityCode: "SENAMHI",
      bootstrapEntity: senamhiBootstrap,
      allBootstrapEntities: sharedEntities,
      situation: null,
      joinGraph,
      bundles: catalog.bundles,
      nodes: catalog.nodes,
      viewPreviews: catalog.viewPreviews,
      attributionsIndex: catalog.attributionsIndex,
    });

    expect(senamhiProfile.publishedBundles.map((b) => b.bundle_slug)).toContain(
      "meteorologia-bolivia"
    );
    expect(senamhiProfile.datasets.map((d) => d.node_key)).toContain(
      "meteorologia-bolivia:dataset"
    );

    // 4. Sortable matrix helper handles Spanish collation and observed row ordering
    const sortedByTitleAsc = sortEntityCoverageMatrix(
      dept02Profile.datasets,
      "title",
      "ascending"
    );
    expect(sortedByTitleAsc[0].title).toBe(
      "Dossier Departamental de Seguridad Ciudadana"
    );
    expect(
      getDepartmentChildMunicipalities("09", sharedEntities, joinGraph)[0].code
    ).toBe("090503");
  });
});

describe("M4 — BundleDetailPage (/paquetes/:bundleSlug)", () => {
  it("exports both named and default BundleDetailPage and renders overview_markdown, Infobox, sibling link, DashboardCard, OWID charts, role groups, and 0 Layer-1 jargon", async () => {
    expect(BundleDetailPage).toBe(BundleDetailPageDefault);
    const { catalog } = buildM4CatalogFixture();

    // 1. Test ine-dpa: full overview_markdown with rewritten .md links, role groups, OWID charts, 0 DashboardCard
    const ineHost = await mountInRouter(
      "/paquetes/ine-dpa",
      "/paquetes/:bundleSlug",
      <BundleDetailPage catalog={catalog} />
    );

    expect(ineHost.querySelectorAll("h1")).toHaveLength(1);
    expect(ineHost.querySelector("h1")?.textContent).toBe(
      "División Político-Administrativa (INE)"
    );

    const mdAnchors = Array.from(ineHost.querySelectorAll("a")).filter((a) =>
      /\.mdx?(?:$|[?#])/i.test(a.getAttribute("href") || "")
    );
    expect(mdAnchors).toHaveLength(0);

    const rewrittenMuniLink = ineHost.querySelector(
      'a[href="/paquetes/ine-dpa/municipios#estructura"]'
    );
    expect(rewrittenMuniLink).not.toBeNull();
    expect(ineHost.querySelector("#grupo-Classification")).not.toBeNull();
    expect(ineHost.querySelector("#grupo-Crosswalk")).not.toBeNull();
    expect(ineHost.textContent).toContain("Clasificaciones");
    expect(ineHost.textContent).toContain("Pasarelas de equivalencia");

    const cleanRepoAnchor = ineHost.querySelector(
      'aside a[href="https://github.com/andres-chirinos/datos-bo"]'
    );
    expect(cleanRepoAnchor).not.toBeNull();
    expect(FORBIDDEN_LAYER1_RE.test(collectLayer1VisibleText(ineHost))).toBe(
      false
    );

    // 2. Test federated external bundle bcb-data: resolves DashboardCard, bidirectional sibling link to bcb-semanal, AND federated OWID chart hosted on bcb-semanal
    const bcbHost = await mountInRouter(
      "/paquetes/bcb-data",
      "/paquetes/:bundleSlug",
      <BundleDetailPage catalog={catalog} />
    );
    expect(bcbHost.querySelectorAll("h1")).toHaveLength(1);
    expect(
      bcbHost.querySelector('a[href="/paquetes/bcb-semanal"]')
    ).not.toBeNull();
    expect(
      bcbHost.querySelector('a[href="/paquetes/bcb-semanal/views/evolucion_rin"]')
    ).not.toBeNull();
    expect(bcbHost.textContent).toContain("www.andreschirinos.com/bcb-data");

    // 3. Test datos-bo-stats: renders DashboardCard + 3 interactive ecosystem blocks, and Unknown bundle renders clean 404
    const statsCatalog = {
      ...catalog,
      usageMetrics: {
        source_bundle: "datos-bo-stats",
        source_repo: "https://github.com/andres-chirinos/datos-bo-stats",
        dashboard_url: "https://www.andreschirinos.com/datos-bo-stats/",
        generated_at: "2026-12-29T15:00:00Z",
        snapshot_date: "2026-12-29",
        summary: {
          repos_tracked: 31,
          repos_available: 30,
          unique_external_actors: 18,
          unique_actors_all: 19,
          stars_sum: 27,
          forks_sum: 15,
          bots_excluded: 2,
          github_views_total: 120,
          github_views_unique: 45,
          github_clones_total: 32,
          github_clones_unique: 14,
          pypi_downloads_total: 432,
          zenodo_downloads_total: 19,
          zenodo_views_total: 24,
        },
        health: {
          concepts_checked: 8,
          drifted_count: 0,
          error_count: 0,
          drift_run_at: "2026-12-29T15:08:40Z",
          zero_silent_drops_verified: true,
          has_personal_data: false,
          anomalies_count: 2,
          parquet_tables_total: 8,
          parquet_tables_verified: 8,
          observed_rows_total: 305,
          observed_bytes_total: 42000,
        },
        daily_series: [
          {
            date: "2026-12-28",
            github_views: 60,
            github_clones: 16,
            pypi_downloads: 8,
            zenodo_downloads: 19,
            zenodo_views: 23,
          },
          {
            date: "2026-12-29",
            github_views: 60,
            github_clones: 16,
            pypi_downloads: 12,
            zenodo_downloads: 19,
            zenodo_views: 24,
          },
        ],
        repos: [
          {
            repo_id: "datosbolivia/elecciones2025",
            owner: "datosbolivia",
            url: "https://github.com/datosbolivia/elecciones2025",
            ecosystem_role: "local_bundle_upstream",
            role_label: "Repositorio Upstream de Bundle Local",
            extraction_status: "ok",
            has_pages: true,
            language: "Jupyter Notebook",
            pushed_date: "2026-09-30",
            stars: 11,
            forks: 8,
            release_downloads: 0,
            views_14d: 0,
            clones_14d: 0,
          },
        ],
      },
    };
    const statsHost = await mountInRouter(
      "/paquetes/datos-bo-stats",
      "/paquetes/:bundleSlug",
      <BundleDetailPage catalog={statsCatalog} />
    );
    expect(statsHost.querySelectorAll("h1")).toHaveLength(1);
    expect(statsHost.textContent).toContain("Abrir tablero");
    expect(statsHost.textContent).toContain("Evolución temporal");
    expect(statsHost.textContent).toContain("CSV");
    expect(statsHost.textContent).toContain("PNG");
    expect(statsHost.textContent).toContain("SVG");
    expect(statsHost.textContent).toContain("datosbolivia/elecciones2025");
    expect(statsHost.textContent).toContain("bots excluidos");

    const notFoundHost = await mountInRouter(
      "/paquetes/paquete-inexistente-999",
      "/paquetes/:bundleSlug",
      <BundleDetailPage catalog={catalog} />
    );
    expect(notFoundHost.querySelectorAll("h1")).toHaveLength(1);
    expect(notFoundHost.querySelector("h1")?.textContent).toMatch(
      /no encontrado/i
    );
  });
});

describe("M4 — ConceptDetailPage (/paquetes/:bundleSlug/*) 3-Zone Wikipedia + 4-Box Wikidata", () => {
  it("renders 3-zone Wikipedia view, single <h1> deduplication, x-odkn.labels aliases, Koesten 4-block summary, [popover] footnotes (both fallback & native anti-double-toggle), and 9-row human Infobox", async () => {
    expect(ConceptDetailPage).toBe(ConceptDetailPageDefault);
    const { catalog, digitalCitizenshipDoc } = buildM4CatalogFixture();

    const host = await mountInRouter(
      "/paquetes/agetic-data/concepts/digital_citizenship",
      "/paquetes/:bundleSlug/*",
      <ConceptDetailPage
        catalog={catalog}
        initialDoc={digitalCitizenshipDoc}
      />
    );

    // Strictly ONE <h1> despite two `# Heading` lines inside markdown_body
    expect(host.querySelectorAll("h1")).toHaveLength(1);
    expect(host.querySelector("h1")?.textContent).toBe("Ciudadanía Digital");

    // Multilingual / alias subtitle from x-odkn.labels
    expect(host.textContent).toContain("También conocido como:");
    expect(host.textContent).toContain("Digital citizenship");
    expect(host.textContent).toContain("E-citizenship");

    // 4-block Koesten plain-language summary rendered as semantic <dl> (0 nested <p>) so article p:first is 68ch prose
    const koestenBox = host.querySelector("#resumen-estructurado") as HTMLElement;
    expect(koestenBox).not.toBeNull();
    expect(koestenBox.querySelectorAll("dt")).toHaveLength(4);
    expect(koestenBox.querySelectorAll("dd")).toHaveLength(4);
    expect(koestenBox.querySelectorAll("p")).toHaveLength(0);
    expect(host.querySelector("p")).toBe(host.querySelector("article p"));
    expect(host.querySelector("article p")?.textContent).toContain(
      "La ciudadanía digital habilita trámites electrónicos en Bolivia"
    );
    expect(host.textContent).toContain("Alcance y granularidad");
    expect(host.textContent).toContain("Contenido temático");
    expect(host.textContent).toContain("Procedencia y limitaciones");
    expect(host.textContent).toContain("Usos y cruces posibles");

    // Wide table wrapped in keyboard-scrollable region + rewritten internal links
    expect(
      host.querySelector('article div[role="region"][tabindex="0"] table')
    ).not.toBeNull();
    expect(
      host.querySelector(
        'article a[href="/paquetes/agetic-data/datasets/registros_ciudadania#variables"]'
      )
    ).not.toBeNull();
    expect(
      host.querySelector('article a[href="/paquetes/agetic-data"]')
    ).not.toBeNull();

    // Right-rail human ConceptSummaryBox: 9 rows, Q131303207 link, 0 raw bbox, 0 Layer-1 jargon
    const infobox = host.querySelector(
      'aside[aria-label="Ficha institucional del concepto"]'
    ) as HTMLElement;
    expect(infobox).not.toBeNull();
    const dtCount = infobox.querySelectorAll("dt").length;
    expect(dtCount).toBeGreaterThanOrEqual(8);
    expect(dtCount).toBeLessThanOrEqual(10);
    expect(infobox.textContent).toContain("Q131303207");
    expect(infobox.textContent).toContain("Nacional · Bolivia");
    expect(infobox.textContent).not.toContain("-69.64");
    expect(FORBIDDEN_LAYER1_RE.test(collectLayer1VisibleText(host))).toBe(false);

    // Interactive footnote [popover] trigger & card (jsdom fallback open + Escape dismiss)
    const fnButton = host.querySelector(
      'button[role="doc-noteref"][popovertarget]'
    ) as HTMLButtonElement;
    expect(fnButton).not.toBeNull();
    const popId = fnButton.getAttribute("popovertarget")!;
    const popCard = document.getElementById(popId) as HTMLElement;
    expect(popCard).not.toBeNull();
    expect(popCard.getAttribute("popover")).toBe("auto");
    expect(popCard.hasAttribute("hidden")).toBe(true);

    act(() => {
      fnButton.click();
    });
    expect(popCard.getAttribute("data-popover-open")).toBe("true");
    expect(popCard.hasAttribute("hidden")).toBe(false);
    expect(popCard.textContent).toContain("Ley N.º 1080 de Ciudadanía Digital");

    act(() => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    });
    expect(popCard.hasAttribute("hidden")).toBe(true);

    // Verify native Popover API anti-double-toggle guard: when showPopover exists, onClick MUST NOT call togglePopover()
    const toggleSpy = vi.fn();
    (popCard as HTMLElement & { showPopover?: () => void; togglePopover?: () => void }).showPopover =
      vi.fn();
    (popCard as HTMLElement & { togglePopover?: () => void }).togglePopover =
      toggleSpy;
    act(() => {
      fnButton.click();
    });
    expect(toggleSpy).not.toHaveBeenCalled();

    // Pure semantic Concept defaults to Box 1 open, Boxes 2/3/4 collapsed with hidden="until-found" and graceful Spanish notices
    const box1Panel = host.querySelector(
      'section[data-wikidata-box="1"] div[role="region"]'
    ) as HTMLElement;
    const box2Panel = host.querySelector(
      'section[data-wikidata-box="2"] div[role="region"]'
    ) as HTMLElement;
    expect(box1Panel.hasAttribute("hidden")).toBe(false);
    expect(box2Panel.getAttribute("hidden")).toBe("until-found");
    expect(box2Panel.textContent).toContain(
      "No aplica — Sin distribuciones descargables"
    );
  });

  it("opens Box 3 by default on Dataset, keeps Box 2 collapsed with hidden='until-found', auto-reveals Box 2 on beforematch for SHA-256, and sorts Box 3 variables", async () => {
    const { catalog, departamentosDatasetDoc } = buildM4CatalogFixture();

    expect(
      computeDefaultMetadataOpenBox("Dataset", departamentosDatasetDoc)
    ).toBe(3);
    expect(
      computeDefaultMetadataOpenBox("Dataset", {
        ...departamentosDatasetDoc,
        inline_variables: [],
        wiki_meta: {
          statements: {
            semantic: [],
            distributions: departamentosDatasetDoc.wiki_meta!.statements!.distributions,
            schema_contracts: [],
            provenance_governance: [],
          },
        },
      })
    ).toBe(2);
    expect(computeDefaultMetadataOpenBox("Classification", null)).toBe(1);
    expect(computeDefaultMetadataOpenBox("Attested Computation", null)).toBe(4);

    const host = await mountInRouter(
      "/paquetes/bcb-semanal/dataset",
      "/paquetes/:bundleSlug/*",
      <ConceptDetailPage
        catalog={catalog}
        initialDoc={departamentosDatasetDoc}
      />
    );

    // Verify all 4 verbatim Spanish Wikidata box headings exist
    for (const num of [1, 2, 3, 4] as const) {
      const boxSec = host.querySelector(
        `section[data-layer="2"][data-wikidata-box="${num}"]`
      );
      expect(boxSec).not.toBeNull();
      expect(boxSec?.querySelector("h2")?.textContent).toContain(
        METADATA_BOX_TITLES[num]
      );
    }

    const box2Btn = host.querySelector(
      'section[data-wikidata-box="2"] h2 button'
    ) as HTMLButtonElement;
    const box2Panel = host.querySelector(
      'section[data-wikidata-box="2"] div[role="region"]'
    ) as HTMLElement;
    const box3Btn = host.querySelector(
      'section[data-wikidata-box="3"] h2 button'
    ) as HTMLButtonElement;
    const box3Panel = host.querySelector(
      'section[data-wikidata-box="3"] div[role="region"]'
    ) as HTMLElement;

    // Dataset starts with Box 3 open and Box 2 collapsed via hidden="until-found"
    expect(box3Btn.getAttribute("aria-expanded")).toBe("true");
    expect(box3Panel.hasAttribute("hidden")).toBe(false);
    expect(box2Btn.getAttribute("aria-expanded")).toBe("false");
    expect(box2Panel.getAttribute("hidden")).toBe("until-found");
    expect(box2Panel.textContent).toContain(
      "75ae7d49c1a2b3d4e5f60718293a4b5c6d7e8f90123456789abcdef012345678"
    );

    // Firing native `beforematch` on collapsed Box 2 auto-reveals Box 2 and syncs aria-expanded="true"
    act(() => {
      box2Panel.dispatchEvent(new Event("beforematch", { bubbles: true }));
    });
    expect(box2Btn.getAttribute("aria-expanded")).toBe("true");
    expect(box2Panel.hasAttribute("hidden")).toBe(false);

    // Sortable variable table in Box 3 toggles aria-sort on <th scope="col">
    const fieldTh = box3Panel.querySelector(
      "thead th:first-child"
    ) as HTMLTableCellElement;
    const fieldSortBtn = fieldTh.querySelector("button") as HTMLButtonElement;
    expect(fieldTh.getAttribute("aria-sort")).toBe("ascending");
    act(() => {
      fieldSortBtn.click();
    });
    expect(fieldTh.getAttribute("aria-sort")).toBe("descending");

    // Layer 2 Box 4 houses technical governance tokens (TLP:CLEAR, bbox [-69.64, -22.9, -57.45, -9.67]) while Layer 1 stays clean
    const box4Panel = host.querySelector(
      'section[data-wikidata-box="4"] div[role="region"]'
    ) as HTMLElement;
    expect(box4Panel.textContent).toContain("[-69.64, -22.9, -57.45, -9.67]");
    expect(box4Panel.textContent).toContain("TLP:CLEAR");
    expect(FORBIDDEN_LAYER1_RE.test(collectLayer1VisibleText(host))).toBe(false);
  });

  it("renders clean Spanish institutional 404 with parent bundle recovery link on unknown concept subpaths", async () => {
    const { catalog } = buildM4CatalogFixture();
    const host = await mountInRouter(
      "/paquetes/ine-dpa/concepts/nodo_inexistente_999",
      "/paquetes/:bundleSlug/*",
      <ConceptDetailPage catalog={catalog} />
    );

    expect(host.querySelectorAll("h1")).toHaveLength(1);
    expect(host.querySelector("h1")?.textContent).toMatch(/no encontrado/i);
    expect(host.querySelector('a[href="/paquetes/ine-dpa"]')).not.toBeNull();
  });
});

describe("M4 — SharedEntityDetailPage (/paquetes/:bundleSlug/:classificationPath/:entityCode)", () => {
  it("renders Department 02 (LPZ), Municipality 020101, sparse boundary Municipality 090503, Institutions INE & SENAMHI, sortable coverage matrix, and clean 404 for unknown codes", async () => {
    expect(SharedEntityDetailPage).toBe(SharedEntityDetailPageDefault);
    const { catalog, sharedEntities, joinGraph } = buildM4CatalogFixture();

    // 1. Department 02 (La Paz / LPZ)
    const deptHost = await mountInRouter(
      "/paquetes/ine-dpa/departamentos/02",
      "/paquetes/:bundleSlug/*",
      <SharedEntityDetailPage
        catalog={catalog}
        initialEntities={sharedEntities}
        initialJoinGraph={joinGraph}
      />
    );

    expect(deptHost.querySelectorAll("h1")).toHaveLength(1);
    expect(deptHost.querySelector("h1")?.textContent).toBe(
      "Departamento de La Paz (02)"
    );
    expect(deptHost.textContent).toMatch(/\b02\b/);
    expect(deptHost.textContent).toMatch(/\bLPZ\b/);
    expect(
      deptHost.querySelector('a[href="/paquetes/ine-dpa/municipios/020101"]')
    ).not.toBeNull();
    expect(
      deptHost.querySelector(
        'a[href="/paquetes/ine-dpa/views/mapa_departamentos?entities=02"]'
      )
    ).not.toBeNull();

    // Sortable dataset coverage matrix with th[aria-sort] and SQL Lab CTAs
    const coverageTable = deptHost.querySelector(
      'div[role="region"][aria-label="Matriz de cobertura de conjuntos de datos"] table'
    ) as HTMLTableElement;
    expect(coverageTable).not.toBeNull();
    expect(coverageTable.querySelectorAll("tbody tr")).toHaveLength(3);
    expect(
      coverageTable.querySelector('a[href*="/laboratorio?dataset="]')
    ).not.toBeNull();

    const titleTh = coverageTable.querySelector(
      "thead th:first-child"
    ) as HTMLTableCellElement;
    act(() => {
      (titleTh.querySelector("button") as HTMLButtonElement).click();
    });
    expect(titleTh.getAttribute("aria-sort")).toBe("ascending");
    expect(FORBIDDEN_LAYER1_RE.test(collectLayer1VisibleText(deptHost))).toBe(
      false
    );

    // 2. Sparse boundary Municipality 090503 (Santos Mercado, Pando) -> parent Department 09 link
    const sparseMuniHost = await mountInRouter(
      "/paquetes/ine-dpa/municipios/090503",
      "/paquetes/:bundleSlug/*",
      <SharedEntityDetailPage
        catalog={catalog}
        initialEntities={sharedEntities}
        initialJoinGraph={joinGraph}
      />
    );
    expect(sparseMuniHost.querySelectorAll("h1")).toHaveLength(1);
    expect(sparseMuniHost.querySelector("h1")?.textContent).toContain(
      "Santos Mercado (090503)"
    );
    expect(sparseMuniHost.textContent).toContain("Federico Román (0905)");
    expect(
      sparseMuniHost.querySelector(
        'a[href="/paquetes/ine-dpa/departamentos/09"]'
      )
    ).not.toBeNull();

    // 3. Bootstrap-only Public Institution SENAMHI
    const senamhiHost = await mountInRouter(
      "/paquetes/datos-gob-bo/classifications/entidades_publicas/SENAMHI",
      "/paquetes/:bundleSlug/*",
      <SharedEntityDetailPage
        catalog={catalog}
        initialEntities={sharedEntities}
        initialJoinGraph={joinGraph}
      />
    );
    expect(senamhiHost.querySelectorAll("h1")).toHaveLength(1);
    expect(senamhiHost.querySelector("h1")?.textContent).toContain("SENAMHI");
    expect(
      senamhiHost.querySelector('a[href="/paquetes/meteorologia-bolivia"]')
    ).not.toBeNull();
    expect(
      senamhiHost.querySelector(
        'a[href="/paquetes/meteorologia-bolivia/dataset"]'
      )
    ).not.toBeNull();

    // 4. Out-of-range entity code 999999 renders clean Spanish not-found with recovery links
    const invalidHost = await mountInRouter(
      "/paquetes/ine-dpa/municipios/999999",
      "/paquetes/:bundleSlug/*",
      <SharedEntityDetailPage
        catalog={catalog}
        initialEntities={sharedEntities}
        initialJoinGraph={joinGraph}
      />
    );
    expect(invalidHost.querySelectorAll("h1")).toHaveLength(1);
    expect(invalidHost.querySelector("h1")?.textContent).toMatch(
      /no encontrado/i
    );
    expect(
      invalidHost.querySelector('a[href="/paquetes/ine-dpa/municipios"]')
    ).not.toBeNull();
  });
});

describe("M4 Iteration 2 Surgical Regressions ([M4-FIX-1] .. [M4-FIX-5])", () => {
  it("[M4-FIX-1] tokenizes mid-line word[^id]: and [link](...)[^id]: citations positioned immediately before a sentence colon into [popover] triggers + cards with 0 raw [^id] leaks", async () => {
    const { catalog, digitalCitizenshipDoc } = buildM4CatalogFixture();

    const colonCitationDoc: DocItem = {
      ...digitalCitizenshipDoc,
      markdown_body: [
        "# Regla de Corroboración Institucional",
        "",
        "1. **Directorio institucional**[^fuente_inst]: contraste obligatorio contra padrón oficial.",
        "2. Véase también [Registros de Ciudadanía](../datasets/registros_ciudadania.md)[^fuente_unid]: integración verificada sin duplicados.",
        "3. En código en línea `ejemplo[^no_tocar]: literal` se conserva intacto.",
        "",
        "[^fuente_unid]: Clasificador técnico de unidades institucionales.",
      ].join("\n"),
      wiki_meta: {
        ...digitalCitizenshipDoc.wiki_meta,
        sources: [
          {
            id: "fuente_inst",
            title: "Padrón Institucional Verificado",
            url: "https://www.agetic.gob.bo/padron",
          },
        ],
      },
    };

    const host = await mountInRouter(
      "/paquetes/agetic-data/concepts/digital_citizenship",
      "/paquetes/:bundleSlug/*",
      <ConceptDetailPage catalog={catalog} initialDoc={colonCitationDoc} />
    );

    const articleEl = host.querySelector("#articulo-documental") as HTMLElement;
    expect(articleEl).not.toBeNull();

    // Both mid-line citations before colons MUST render interactive doc-noteref [popover] buttons
    const noterefBtns = Array.from(
      articleEl.querySelectorAll('button[role="doc-noteref"][popovertarget]')
    );
    expect(noterefBtns).toHaveLength(2);
    expect(noterefBtns.map((b) => b.textContent?.trim())).toEqual([
      "[1]",
      "[2]",
    ]);

    // Zero raw [^fuente_inst] or [^fuente_unid] markers leaked outside inline <code>
    const proseWithoutInlineCode = Array.from(articleEl.querySelectorAll("li"))
      .slice(0, 2)
      .map((li) => li.textContent || "")
      .join(" ");
    expect(proseWithoutInlineCode).not.toMatch(/\[\^[^\]]+\]/);
    expect(proseWithoutInlineCode).toContain("Directorio institucional");
    expect(proseWithoutInlineCode).toContain(": contraste obligatorio");
    expect(proseWithoutInlineCode).toContain(": integración verificada");

    // Inline backtick code span remains untouched
    const codeSpan = articleEl.querySelector("li code");
    expect(codeSpan?.textContent).toBe("ejemplo[^no_tocar]: literal");

    // Both popover cards exist in top-layer pool with matching IDs and source titles
    const pop1 = document.getElementById(
      noterefBtns[0].getAttribute("popovertarget")!
    );
    const pop2 = document.getElementById(
      noterefBtns[1].getAttribute("popovertarget")!
    );
    expect(pop1?.textContent).toContain("Padrón Institucional Verificado");
    expect(pop2?.textContent).toContain(
      "Clasificador técnico de unidades institucionales"
    );
  });

  it("[M4-FIX-2] normalizes bare https://andreschirinos.com/... URLs to canonical https://www.andreschirinos.com/... across StructuredMetadataBoxes and ConceptSummaryBox", async () => {
    expect(normalizeExternalHref("https://andreschirinos.com/datos-bo/")).toBe(
      "https://www.andreschirinos.com/datos-bo/"
    );
    expect(normalizeExternalHref("http://andreschirinos.com/obscd")).toBe(
      "https://www.andreschirinos.com/obscd"
    );
    expect(
      normalizeUrlDisplayText("https://andreschirinos.com/datos-bo/paquetes")
    ).toBe("https://www.andreschirinos.com/datos-bo/paquetes");

    const { catalog, departamentosDatasetDoc } = buildM4CatalogFixture();
    const bareDomainDoc: DocItem = {
      ...departamentosDatasetDoc,
      distributions: [
        {
          name: "metricas_portal.csv",
          path: "/data/metricas_portal.csv",
          ref: "https://andreschirinos.com/datos-bo-stats/data/metricas_portal.csv",
          format: "csv",
          media_type: "text/csv",
          byte_size: 2048,
          sha256:
            "1111222233334444555566667777888899990000aaaabbbbccccddddeeeeffff",
        },
      ],
      wiki_meta: {
        territorial_label: "Nacional · Bolivia",
        statements: {
          semantic: [
            {
              property_id: "foaf:page",
              property_label: "Portal relacionado",
              value: "https://andreschirinos.com/datos-bo/",
              value_label: "https://andreschirinos.com/datos-bo/",
              href: "https://andreschirinos.com/datos-bo/",
              qualifiers: [
                {
                  label: "Espejo público",
                  value: "https://andreschirinos.com/datos-bo/catalogo",
                },
              ],
              references: [
                {
                  label: "https://andreschirinos.com/datos-bo/acerca",
                  url: "https://andreschirinos.com/datos-bo/acerca",
                },
              ],
            },
          ],
          distributions: [],
          schema_contracts: [],
          provenance_governance: [],
        },
      },
    };

    const host = await mountInRouter(
      "/paquetes/bcb-semanal/dataset",
      "/paquetes/:bundleSlug/*",
      <ConceptDetailPage catalog={catalog} initialDoc={bareDomainDoc} />
    );

    const allHrefs = Array.from(host.querySelectorAll("a"))
      .map((a) => a.getAttribute("href") || "")
      .filter(Boolean);

    // Zero bare non-www andreschirinos.com hrefs anywhere in Infobox or 4 Wikidata boxes
    const bareHrefs = allHrefs.filter((h) =>
      /^https?:\/\/andreschirinos\.com(?:\/|$)/i.test(h)
    );
    expect(bareHrefs).toEqual([]);
    expect(allHrefs).toContain("https://www.andreschirinos.com/datos-bo/");
    expect(allHrefs).toContain(
      "https://www.andreschirinos.com/datos-bo/acerca"
    );
    expect(allHrefs).toContain(
      "https://www.andreschirinos.com/datos-bo-stats/data/metricas_portal.csv"
    );
    expect(host.textContent).not.toMatch(
      /https?:\/\/andreschirinos\.com(?:\/|\b)/i
    );
    expect(host.textContent).toContain(
      "https://www.andreschirinos.com/datos-bo/catalogo"
    );
  });

  it("[M4-FIX-3] resets BundleDetailPage directoryFilter on cross-bundle SPA navigation from a >16-node filtered bundle to a <=16-node sibling bundle", async () => {
    const { catalog } = buildM4CatalogFixture();

    // Create a 20-node federated bundle (> 16 nodes so filter input renders) cross-linked to 2-node bcb-semanal (<= 16 nodes)
    const extraBcbDataNodes: CatalogNodeRow[] = Array.from(
      { length: 20 },
      (_, idx) =>
        makeBaseNode({
          node_key: `bcb-data:datasets/serie_${idx + 1}`,
          bundle_slug: "bcb-data",
          concept_id: `datasets/serie_${idx + 1}`,
          rel_path: `datasets/serie_${idx + 1}.md`,
          title:
            idx === 0
              ? "Encuesta Monetaria Exclusiva"
              : `Indicador Financiero ${idx + 1}`,
          okf_type: "Dataset",
        })
    );

    const enrichedCatalog: CoreCatalogData = {
      ...catalog,
      bundles: catalog.bundles.map((b) =>
        b.bundle_slug === "bcb-data"
          ? {
              ...b,
              concept_count: 20,
              related_bundle_slug: "bcb-semanal",
              concept_groups: undefined,
            }
          : b
      ),
      nodes: [...catalog.nodes, ...extraBcbDataNodes],
    };

    const host = await mountInRouter(
      "/paquetes/bcb-data",
      "/paquetes/:bundleSlug",
      <BundleDetailPage catalog={enrichedCatalog} />
    );

    const filterInput = host.querySelector(
      'input[aria-label="Filtrar recursos dentro del paquete"]'
    ) as HTMLInputElement;
    expect(filterInput).not.toBeNull();
    expect(host.querySelectorAll("#grupo-Dataset li")).toHaveLength(20);

    // Filter down to 1 matching item on >16-node bcb-data
    const nativeInputValueSetter = Object.getOwnPropertyDescriptor(
      window.HTMLInputElement.prototype,
      "value"
    )!.set!;
    await act(async () => {
      nativeInputValueSetter.call(filterInput, "Exclusiva");
      filterInput.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(host.querySelectorAll("#grupo-Dataset li")).toHaveLength(1);

    // Click sibling cross-link to navigate via SPA router to <=16-node /paquetes/bcb-semanal (2 nodes, neither matches "Exclusiva")
    const siblingLink = host.querySelector(
      'header a[href="/paquetes/bcb-semanal"]'
    ) as HTMLAnchorElement;
    expect(siblingLink).not.toBeNull();

    await act(async () => {
      siblingLink.dispatchEvent(
        new MouseEvent("click", {
          bubbles: true,
          cancelable: true,
          button: 0,
        })
      );
    });

    // Target <=16-node bundle MUST show all 2 of its resources with 0 stale filter leak!
    expect(host.querySelector("h1")?.textContent).toBe(
      "Reservas Internacionales BCB (Resumen)"
    );
    expect(
      host.querySelector(
        'input[aria-label="Filtrar recursos dentro del paquete"]'
      )
    ).toBeNull();
    const targetItems = host.querySelectorAll(
      'section[aria-labelledby="bundle-concept-directory-heading"] ul li'
    );
    expect(targetItems).toHaveLength(2);
    expect(host.textContent).not.toContain(
      "No hay recursos en este paquete que coincidan con el filtro"
    );
  });

  it("[M4-FIX-4] contains unbroken long/XSS/jargon-shaped unknown codes and slugs inside min-w-0 overflow-hidden + data-layer='2' break-all wrappers with single <h1> and 0 Layer-1 jargon", async () => {
    const { catalog, sharedEntities, joinGraph } = buildM4CatalogFixture();

    // 1. SharedEntityDetailPage not-found with XSS-shaped & technical-jargon-bearing unbroken entityCode
    const adversarialCode =
      "<script>window.__xss=1</script>_ODKN_TLP:CLEAR_drift_status_bbox_extremadamente_largo_1234567890";
    const entity404Host = await mountInRouter(
      `/paquetes/datos-gob-bo/classifications/entidades_publicas/${encodeURIComponent(adversarialCode)}`,
      "/paquetes/:bundleSlug/*",
      <SharedEntityDetailPage
        catalog={catalog}
        initialEntities={sharedEntities}
        initialJoinGraph={joinGraph}
      />
    );

    expect(entity404Host.querySelectorAll("h1")).toHaveLength(1);
    expect(entity404Host.querySelectorAll("script")).toHaveLength(0);
    const entitySheet = entity404Host.querySelector(
      ".editorial-sheet"
    ) as HTMLElement;
    expect(entitySheet.className).toContain("min-w-0");
    expect(entitySheet.className).toContain("overflow-hidden");
    const isolatedEntityCode = entity404Host.querySelector(
      'p code[data-layer="2"]'
    ) as HTMLElement;
    expect(isolatedEntityCode).not.toBeNull();
    expect(isolatedEntityCode.className).toContain("break-all");
    expect(isolatedEntityCode.textContent).toBe(adversarialCode);
    expect(
      FORBIDDEN_LAYER1_RE.test(collectLayer1VisibleText(entity404Host))
    ).toBe(false);

    // 2. BundleDetailPage & ConceptDetailPage not-found with 85-char unbroken jargon-bearing slug
    const longUnknownBundle =
      "paquete_inexistente_ODKN_DSSE_TLP_CLEAR_sin_espacios_extremadamente_largo_1234567890";
    const bundle404Host = await mountInRouter(
      `/paquetes/${encodeURIComponent(longUnknownBundle)}`,
      "/paquetes/:bundleSlug",
      <BundleDetailPage catalog={catalog} />
    );
    expect(bundle404Host.querySelectorAll("h1")).toHaveLength(1);
    expect(
      bundle404Host.querySelector(".editorial-sheet")?.className
    ).toContain("overflow-hidden");
    expect(
      bundle404Host.querySelector('p code[data-layer="2"]')?.textContent
    ).toBe(longUnknownBundle);
    expect(
      FORBIDDEN_LAYER1_RE.test(collectLayer1VisibleText(bundle404Host))
    ).toBe(false);

    const concept404Host = await mountInRouter(
      `/paquetes/ine-dpa/concepts/${encodeURIComponent(longUnknownBundle)}`,
      "/paquetes/:bundleSlug/*",
      <ConceptDetailPage catalog={catalog} />
    );
    expect(concept404Host.querySelectorAll("h1")).toHaveLength(1);
    expect(
      concept404Host.querySelector(".editorial-sheet")?.className
    ).toContain("overflow-hidden");
    expect(
      concept404Host.querySelector('p code[data-layer="2"]')?.textContent
    ).toContain(longUnknownBundle);
    expect(
      FORBIDDEN_LAYER1_RE.test(collectLayer1VisibleText(concept404Host))
    ).toBe(false);
  });

  it("[M4-FIX-5] hardens plain-object dictionary lookups against Object.prototype keys (__proto__, constructor, toString, valueOf, hasOwnProperty) without TypeError crashes", async () => {
    const { catalog, sharedEntities, joinGraph } = buildM4CatalogFixture();
    const nodesByKey = new Map(catalog.nodes.map((n) => [n.node_key, n]));
    const ctx = {
      currentBundleSlug: "agetic-data",
      currentRelativePath: "concepts/digital_citizenship.md",
      nodesByKey,
      currentBundle: catalog.bundles.find(
        (b) => b.bundle_slug === "agetic-data"
      )!,
      federation: catalog.federation,
    };

    const protoKeys = [
      "__proto__",
      "constructor",
      "toString",
      "valueOf",
      "hasOwnProperty",
    ] as const;

    for (const key of protoKeys) {
      // 1. markdownWiki.ts helpers
      const heading = bundleRoleHeadingEs(key);
      expect(typeof heading).toBe("string");
      expect(heading.length).toBeGreaterThan(0);

      const anchor = bundleRoleAnchorId(key);
      expect(typeof anchor).toBe("string");
      expect(anchor.startsWith("grupo-")).toBe(true);

      const rootDirIdxLink = rewriteArticleMarkdownHref(`${key}/index.md`, {
        ...ctx,
        currentRelativePath: "index.md",
      });
      expect(rootDirIdxLink.href).toBe("/paquetes/agetic-data");
      expect(rootDirIdxLink.isExternal).toBe(false);

      const parentDirIdxLink = rewriteArticleMarkdownHref(`../${key}/index.md`, ctx);
      expect(parentDirIdxLink.href).toBe("/paquetes/agetic-data");
      expect(parentDirIdxLink.isExternal).toBe(false);

      const subDocLink = rewriteArticleMarkdownHref(`../${key}/archivo.md`, ctx);
      expect(subDocLink.href).toBe("/paquetes/agetic-data");
      expect(subDocLink.isExternal).toBe(false);

      // 2. entityCoverage.ts legacy & M4 exports
      expect(getClassificationDatasets(joinGraph, key)).toEqual([]);
      expect(getClassificationViews(joinGraph, key)).toEqual([]);
      expect(findConceptByCodeOrQuery(joinGraph, key, "02")).toBeNull();
      expect(
        findConceptByCodeOrQuery(joinGraph, "ine-dpa:departamentos", key)
      ).toBeNull();
      expect(searchConceptsInClassification(joinGraph, key, "La Paz")).toEqual(
        []
      );
      expect(getConceptSituation(joinGraph, key, "02")).toBeNull();
      expect(
        getConceptSituation(joinGraph, "ine-dpa:departamentos", key)
      ).toBeNull();
      expect(getClassificationMatchingNodeKeys(joinGraph, key).size).toBe(0);
      expect(joinGraphConceptsToSharedOptions(joinGraph, key)).toEqual([]);

      const profile = buildCrossBundleEntityProfile({
        classificationKey: key,
        entityCode: key,
        bootstrapEntity: null,
        allBootstrapEntities: sharedEntities,
        situation: null,
        joinGraph,
        bundles: catalog.bundles,
        nodes: catalog.nodes,
        viewPreviews: catalog.viewPreviews,
        attributionsIndex: catalog.attributionsIndex,
      });
      expect(profile.datasets).toEqual([]);
      expect(profile.chartViews).toEqual([]);
    }

    // 3. Component-level routing through SharedEntityDetailPage & BundleDetailPage with `constructor` key
    const protoEntityHost = await mountInRouter(
      "/paquetes/ine-dpa/departamentos/constructor",
      "/paquetes/:bundleSlug/*",
      <SharedEntityDetailPage
        catalog={catalog}
        initialEntities={sharedEntities}
        initialJoinGraph={joinGraph}
      />
    );
    expect(protoEntityHost.querySelectorAll("h1")).toHaveLength(1);
    expect(protoEntityHost.querySelector("h1")?.textContent).toMatch(
      /no encontrado/i
    );

    const protoBundleHost = await mountInRouter(
      "/paquetes/constructor",
      "/paquetes/:bundleSlug",
      <BundleDetailPage catalog={catalog} />
    );
    expect(protoBundleHost.querySelectorAll("h1")).toHaveLength(1);
    expect(protoBundleHost.querySelector("h1")?.textContent).toMatch(
      /no encontrado/i
    );
  });
});

