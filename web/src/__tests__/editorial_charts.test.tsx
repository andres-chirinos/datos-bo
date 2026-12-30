import fs from "node:fs";
import path from "node:path";
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as GraficasPageMod from "../pages/GraficasPage";
import { GraficasPage } from "../pages/GraficasPage";
import * as GraficaDetailPageMod from "../pages/GraficaDetailPage";
import { GraficaDetailPage } from "../pages/GraficaDetailPage";
import type { CoreCatalogData } from "../lib/catalogClient";
import {
  buildDisambiguatedRows,
  clampChartTimeParam,
  computeSafeCrossSectionalPctMap,
  computeSafeRelativeChangePct,
  extractOrderedTimeDomain,
  formatChartColumnLabelEs,
  formatSignedPctEs,
  parseChartEntitiesParam,
  parseChartModeParam,
  parseChartTabParam,
  resolveCanonicalTerritoryCode,
  serializeChartEntitiesParam,
  serializeChartModeParam,
  serializeChartTabParam,
  serializeChartTimeParam,
  type ChartEntityOption,
} from "../lib/chartUrlState";
import {
  buildLayer1CleanReproducibleSnippets,
  buildChartCsv,
  buildChartMetadataJson,
  buildStandaloneBakedSvg,
  encodeValidPngRgba,
  rasterizeSvgToPngBlob,
} from "../lib/chartExport";
import type {
  BoliviaDepartamentosGeo,
  BoliviaMunicipiosGeo,
  BundleSummaryRow,
  CatalogNodeRow,
  FullPrecomputedViewPayload,
  OwidPrecomputedViewPack,
} from "../types/catalog";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

const PUBLIC_DIR = path.resolve(__dirname, "../../public");
const REAL_DEPARTAMENTOS_GEO: BoliviaDepartamentosGeo = JSON.parse(
  fs.readFileSync(path.join(PUBLIC_DIR, "geo/bolivia_departamentos.json"), "utf-8")
);
const REAL_MUNICIPIOS_GEO: BoliviaMunicipiosGeo = JSON.parse(
  fs.readFileSync(path.join(PUBLIC_DIR, "geo/bolivia_municipios.json"), "utf-8")
);

function makeNode(
  overrides: Partial<CatalogNodeRow> &
    Pick<CatalogNodeRow, "node_key" | "bundle_slug" | "concept_id" | "rel_path" | "title">
): CatalogNodeRow {
  return {
    summary: "Resumen editorial verificado de datos públicos.",
    okf_type: "View",
    odkn_category: "View",
    status: "active",
    effective_tlp: "TLP:CLEAR",
    access_rights: "PUBLIC",
    access_tier_hint: "L0",
    access_kinds_pipe: "direct_download",
    auth_schemes_pipe: "",
    has_odrl_policy: false,
    allow_external_llm_context: true,
    trust_tier: "verified",
    crypto_tier: "hash_verified",
    crypto_verified: true,
    origin_verified: true,
    primary_signer_role: null,
    primary_signer_subject: null,
    is_stale: false,
    drift_status: "none",
    primary_media_type: "text/csv",
    temporal_start: null,
    temporal_end: null,
    periodicity: null,
    bbox_west: null,
    bbox_south: null,
    bbox_east: null,
    bbox_north: null,
    tags_pipe: "bolivia|estadisticas",
    doc_pack: "packs/docs-test-000.json",
    preview_pack: null,
    ...overrides,
  };
}

function makeBundle(
  overrides: Partial<BundleSummaryRow> & Pick<BundleSummaryRow, "bundle_slug" | "title">
): BundleSummaryRow {
  return {
    bundle_id: `did:web:datos-bo:${overrides.bundle_slug}`,
    description: "Paquete institucional de datos abiertos de Bolivia.",
    base_uri: `https://www.andreschirinos.com/datos-bo/paquetes/${overrides.bundle_slug}`,
    did: null,
    concept_count: 6,
    variable_count: 14,
    license: "CC-BY-4.0",
    commit_sha: null,
    git_main_sha: null,
    ...overrides,
  };
}

function buildOwidTestFixtures(): {
  catalog: CoreCatalogData;
  packsByBundle: Record<string, OwidPrecomputedViewPack>;
} {
  const bundles: BundleSummaryRow[] = [
    makeBundle({
      bundle_slug: "bcb-semanal",
      title: "Indicadores Monetarios del Banco Central de Bolivia",
      commit_sha: "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678",
    }),
    makeBundle({
      bundle_slug: "ine-dpa",
      title: "División Político Administrativa INE",
      commit_sha: null,
      git_main_sha: null,
    }),
    makeBundle({
      bundle_slug: "delitos-fiscalia",
      title: "Registros de Denuncias del Ministerio Público",
      commit_sha: "99887766554433221100ffeeddccbbaa12345678",
    }),
    makeBundle({
      bundle_slug: "obscd",
      title: "Observatorio Boliviano de Seguridad Ciudadana",
      commit_sha: "11223344556677889900aabbccddeeff00112233",
    }),
    makeBundle({
      bundle_slug: "snis",
      title: "Sistema Nacional de Información en Salud",
      commit_sha: "22334455667788990011aabbccddeeff11223344",
    }),
    makeBundle({
      bundle_slug: "universities-institutes",
      title: "Universidades e Institutos Científicos de Bolivia",
    }),
    makeBundle({
      bundle_slug: "ciencia",
      title: "Observatorio de Producción Científica en Bolivia",
    }),
  ];

  const nodes: CatalogNodeRow[] = [
    makeNode({
      node_key: "bcb-semanal:dataset",
      bundle_slug: "bcb-semanal",
      concept_id: "dataset",
      rel_path: "dataset.md",
      title: "Serie histórica de Reservas Internacionales Netas",
      okf_type: "Dataset",
      periodicity: "P1M",
      temporal_start: "2018-01-01",
      temporal_end: "2024-12-01",
    }),
    makeNode({
      node_key: "bcb-semanal:views/evolucion_rin",
      bundle_slug: "bcb-semanal",
      concept_id: "views/evolucion_rin",
      rel_path: "views/evolucion_rin.md",
      title: "Evolución de Reservas Internacionales Netas del BCB",
      summary: "Composición histórica de divisas y oro en millones de USD mediante Crosswalk verificable.",
      okf_type: "View",
    }),
    makeNode({
      node_key: "ine-dpa:departamentos",
      bundle_slug: "ine-dpa",
      concept_id: "departamentos",
      rel_path: "departamentos.md",
      title: "Clasificador Oficial de los 9 Departamentos",
      okf_type: "Classification",
    }),
    makeNode({
      node_key: "ine-dpa:views/feminicidios_departamentos_organo_judicial",
      bundle_slug: "ine-dpa",
      concept_id: "views/feminicidios_departamentos_organo_judicial",
      rel_path: "views/feminicidios_departamentos_organo_judicial.md",
      title: "Causas penales departamentales registradas",
      summary: "Serie anual por departamento en los 9 departamentos de Bolivia.",
      okf_type: "View",
    }),
    makeNode({
      node_key: "ine-dpa:views/nacidos_vivos_municipios_snis",
      bundle_slug: "ine-dpa",
      concept_id: "views/nacidos_vivos_municipios_snis",
      rel_path: "views/nacidos_vivos_municipios_snis.md",
      title: "Nacidos vivos registrados por municipio",
      summary: "Cobertura municipal en municipios de Bolivia según registros de salud.",
      okf_type: "View",
    }),
    makeNode({
      node_key: "ine-dpa:views/mapa_departamentos",
      bundle_slug: "ine-dpa",
      concept_id: "views/mapa_departamentos",
      rel_path: "views/mapa_departamentos.md",
      title: "Población censal por departamento en Bolivia",
      summary: "Distribución territorial oficial en los 9 departamentos.",
      okf_type: "View",
    }),
    makeNode({
      node_key: "delitos-fiscalia:views/delitos_ciudades_capitales_obscd",
      bundle_slug: "delitos-fiscalia",
      concept_id: "views/delitos_ciudades_capitales_obscd",
      rel_path: "views/delitos_ciudades_capitales_obscd.md",
      title: "Denuncias registradas en ciudades capitales",
      summary: "Comparación por ciudad capital a partir del paquete federado OBSCD.",
      okf_type: "View",
    }),
    makeNode({
      node_key: "universities-institutes:views/instituciones_cientificas_bolivia_ciencia",
      bundle_slug: "universities-institutes",
      concept_id: "views/instituciones_cientificas_bolivia_ciencia",
      rel_path: "views/instituciones_cientificas_bolivia_ciencia.md",
      title: "Instituciones científicas e impacto académico en Bolivia",
      summary: "Producción científica y citas recibidas por institución y departamento.",
      okf_type: "View",
    }),
  ];

  // Build > 50 monthly points for `bcb-semanal:views/evolucion_rin`
  const rinRows: Array<Record<string, string | number | null>> = [];
  for (let year = 2019; year <= 2023; year += 1) {
    for (let m = 1; m <= 12; m += 1) {
      const fecha = `${year}-${String(m).padStart(2, "0")}-01`;
      const step = (year - 2019) * 12 + m;
      rinRows.push(
        { fecha, tipo: "Divisas", valor: 4200 - step * 35 },
        { fecha, tipo: "Oro", valor: 1600 + step * 14 }
      );
    }
  }

  // Zero-baseline departamental time-series (`Tarija` and `Pando` start at 0 in 2021!)
  const deptSeriesRows: Array<Record<string, string | number | null>> = [
    { anio: "2021", codigo_ine: "01", departamento: "Chuquisaca", casos: 5 },
    { anio: "2022", codigo_ine: "01", departamento: "Chuquisaca", casos: 7 },
    { anio: "2023", codigo_ine: "01", departamento: "Chuquisaca", casos: 6 },
    { anio: "2021", codigo_ine: "02", departamento: "La Paz", casos: 30 },
    { anio: "2022", codigo_ine: "02", departamento: "La Paz", casos: 27 },
    { anio: "2023", codigo_ine: "02", departamento: "La Paz", casos: 33 },
    { anio: "2021", codigo_ine: "03", departamento: "Cochabamba", casos: 18 },
    { anio: "2022", codigo_ine: "03", departamento: "Cochabamba", casos: 21 },
    { anio: "2023", codigo_ine: "03", departamento: "Cochabamba", casos: 19 },
    { anio: "2021", codigo_ine: "04", departamento: "Oruro", casos: 6 },
    { anio: "2022", codigo_ine: "04", departamento: "Oruro", casos: 8 },
    { anio: "2023", codigo_ine: "04", departamento: "Oruro", casos: 7 },
    { anio: "2021", codigo_ine: "05", departamento: "Potosí", casos: 9 },
    { anio: "2022", codigo_ine: "05", departamento: "Potosí", casos: 10 },
    { anio: "2023", codigo_ine: "05", departamento: "Potosí", casos: 8 },
    { anio: "2021", codigo_ine: "06", departamento: "Tarija", casos: 0 },
    { anio: "2022", codigo_ine: "06", departamento: "Tarija", casos: 4 },
    { anio: "2023", codigo_ine: "06", departamento: "Tarija", casos: 3 },
    { anio: "2021", codigo_ine: "07", departamento: "Santa Cruz", casos: 25 },
    { anio: "2022", codigo_ine: "07", departamento: "Santa Cruz", casos: 29 },
    { anio: "2023", codigo_ine: "07", departamento: "Santa Cruz", casos: 31 },
    { anio: "2021", codigo_ine: "08", departamento: "Beni", casos: 4 },
    { anio: "2022", codigo_ine: "08", departamento: "Beni", casos: 5 },
    { anio: "2023", codigo_ine: "08", departamento: "Beni", casos: 4 },
    { anio: "2021", codigo_ine: "09", departamento: "Pando", casos: 0 },
    { anio: "2022", codigo_ine: "09", departamento: "Pando", casos: 0 },
    { anio: "2023", codigo_ine: "09", departamento: "Pando", casos: 2 },
  ];

  // Municipal view covering 340 of the 343 real municipalities (leaving 3 as "Sin datos")
  const muniRows = REAL_MUNICIPIOS_GEO.features.slice(0, 340).map((f, idx) => ({
    codigo_ine: f.codigo,
    municipio_etiqueta: `${f.nombre} (${f.departamento})`,
    nacidos_vivos_2024: (idx + 1) * 15,
  }));

  const deptMapRows = REAL_DEPARTAMENTOS_GEO.features.map((f) => ({
    codigo_ine: f.codigo,
    departamento: f.nombre,
    poblacion_2024: f.poblacion_2024,
    superficie_km2: f.superficie_km2,
  }));

  const cienciaMultiRows: Array<Record<string, string | number | null>> = [
    {
      codigo_ine: "02",
      institucion: "Universidad Mayor de San Andrés",
      citas_acumuladas: 120000,
      publicaciones: 4100,
      indice_h_estimado: 92,
    },
    {
      codigo_ine: "02",
      institucion: "Universidad Católica Boliviana La Paz",
      citas_acumuladas: 62000,
      publicaciones: 1800,
      indice_h_estimado: 64,
    },
    {
      codigo_ine: "03",
      institucion: "Universidad Mayor de San Simón",
      citas_acumuladas: 75134,
      publicaciones: 2650,
      indice_h_estimado: 78,
    },
    {
      codigo_ine: "07",
      institucion: "Universidad Autónoma Gabriel René Moreno",
      citas_acumuladas: 64000,
      publicaciones: 1920,
      indice_h_estimado: 66,
    },
  ];

  const packsByBundle: Record<string, OwidPrecomputedViewPack> = {
    "bcb-semanal": {
      "bcb-semanal:views/evolucion_rin": {
        node_key: "bcb-semanal:views/evolucion_rin",
        bundle_slug: "bcb-semanal",
        view_path: "views/evolucion_rin",
        title: "Evolución de Reservas Internacionales Netas del BCB",
        subtitle: "Saldos mensuales de divisas y reservas de oro en millones de USD.",
        status: "ready",
        chart_kind: "line",
        map_level: null,
        unit: "Millones USD",
        time_field: "fecha",
        entity_field: "tipo",
        entity_code_field: null,
        value_fields: ["valor"],
        columns: [
          { name: "fecha", label: "Fecha", type: "temporal" },
          { name: "tipo", label: "Componente", type: "string" },
          { name: "valor", label: "Saldo musd", type: "number" },
        ],
        rows: rinRows,
        key_insights: [
          "Las reservas de oro aumentaron su participación relativa frente a las divisas líquidas.",
          "La serie mensual abarca 60 cortes continuos verificados del Banco Central de Bolivia.",
        ],
        methodology_notes:
          "Compilado a partir de boletines monetarios oficiales del BCB mediante Crosswalk armonizado.",
        sources_summary: [
          {
            producer: "Banco Central de Bolivia (BCB)",
            title: "Estadísticas Semanales y Mensuales RIN",
            url: "https://www.bcb.gob.bo",
            periodicity: "P1M",
          },
        ],
        source_node_keys: ["bcb-semanal:dataset"],
        source_bundle_slugs: ["bcb-semanal"],
        sql_query: "SELECT fecha, tipo, valor FROM rin ORDER BY fecha",
      },
    },
    "ine-dpa": {
      "ine-dpa:views/feminicidios_departamentos_organo_judicial": {
        node_key: "ine-dpa:views/feminicidios_departamentos_organo_judicial",
        bundle_slug: "ine-dpa",
        view_path: "views/feminicidios_departamentos_organo_judicial",
        title: "Causas penales departamentales registradas",
        subtitle: "Evolución anual en los 9 departamentos con línea base cero en Tarija y Pando.",
        status: "ready",
        chart_kind: "line",
        classification: "ine-dpa:departamentos",
        map_level: "departamento",
        unit: "Causas registradas",
        time_field: "anio",
        entity_field: "departamento",
        entity_code_field: "codigo_ine",
        value_fields: ["casos"],
        columns: [
          { name: "anio", label: "Anio", type: "temporal" },
          { name: "codigo_ine", label: "Codigo ine", type: "string" },
          { name: "departamento", label: "Departamento", type: "string" },
          { name: "casos", label: "Causas registradas", type: "number" },
        ],
        rows: deptSeriesRows,
        key_insights: [
          "La Paz, Santa Cruz y Cochabamba concentran la mayor carga procesal anual.",
          "Chuquisaca, Oruro y Potosí mantienen registros continuos comparables.",
        ],
        methodology_notes: "Registros anuales verificados por código departamental oficial INE.",
        sources_summary: [
          {
            producer: "Órgano Judicial de Bolivia",
            title: "Anuario Estadístico Judicial",
            periodicity: "P1Y",
          },
        ],
        source_node_keys: ["ine-dpa:departamentos"],
        source_bundle_slugs: ["ine-dpa"],
        sql_query: "SELECT anio, codigo_ine, departamento, casos FROM causas",
      },
      "ine-dpa:views/nacidos_vivos_municipios_snis": {
        node_key: "ine-dpa:views/nacidos_vivos_municipios_snis",
        bundle_slug: "ine-dpa",
        view_path: "views/nacidos_vivos_municipios_snis",
        title: "Nacidos vivos registrados por municipio",
        subtitle: "Distribución municipal verificada con clasificador oficial de 6 dígitos INE.",
        status: "ready",
        chart_kind: "hbar",
        classification: "ine-dpa:municipios",
        map_level: "municipio",
        unit: "Nacidos vivos (2024)",
        time_field: null,
        entity_field: "municipio_etiqueta",
        entity_code_field: "codigo_ine",
        value_fields: ["nacidos_vivos_2024"],
        columns: [
          { name: "codigo_ine", label: "Código INE", type: "string" },
          { name: "municipio_etiqueta", label: "Municipio", type: "string" },
          { name: "nacidos_vivos_2024", label: "Nacidos vivos", type: "number" },
        ],
        rows: muniRows,
        key_insights: [
          "Cobertura desagregada a escala de los municipios oficiales de Bolivia.",
          "Permite inspección cartográfica directa sin carga de motores analíticos pesados.",
        ],
        methodology_notes: "Armonización territorial municipal mediante códigos de 6 dígitos.",
        sources_summary: [
          {
            producer: "Ministerio de Salud y Deportes (SNIS)",
            title: "Registros administrativos de nacimientos",
            periodicity: "P1Y",
          },
        ],
        source_node_keys: ["ine-dpa:departamentos"],
        source_bundle_slugs: ["snis", "ine-dpa"],
        sql_query: "SELECT codigo_ine, municipio_etiqueta, nacidos_vivos_2024 FROM snis_muni",
      },
      "ine-dpa:views/mapa_departamentos": {
        node_key: "ine-dpa:views/mapa_departamentos",
        bundle_slug: "ine-dpa",
        view_path: "views/mapa_departamentos",
        title: "Población censal por departamento en Bolivia",
        subtitle: "Población y superficie oficial por departamento.",
        status: "ready",
        chart_kind: "map",
        classification: "ine-dpa:departamentos",
        map_level: "departamento",
        unit: "Habitantes",
        time_field: null,
        entity_field: "departamento",
        entity_code_field: "codigo_ine",
        value_fields: ["poblacion_2024", "superficie_km2"],
        columns: [
          { name: "codigo_ine", label: "Código INE", type: "string" },
          { name: "departamento", label: "Departamento", type: "string" },
          { name: "poblacion_2024", label: "Poblacion 2024", type: "number" },
          { name: "superficie_km2", label: "Superficie (km²)", type: "number" },
        ],
        rows: deptMapRows,
        key_insights: [
          "Santa Cruz, La Paz y Cochabamba reúnen más de dos tercios de la población nacional.",
        ],
        methodology_notes: "Cartografía oficial departamental INE.",
        sources_summary: [
          {
            producer: "Instituto Nacional de Estadística (INE)",
            periodicity: "P1Y",
          },
        ],
        source_node_keys: ["ine-dpa:departamentos"],
        source_bundle_slugs: ["ine-dpa"],
        sql_query: "SELECT * FROM dpa_depts",
      },
      "ine-dpa:views/cruce_elecciones_provincias": {
        node_key: "ine-dpa:views/cruce_elecciones_provincias",
        bundle_slug: "ine-dpa",
        view_path: "views/cruce_elecciones_provincias",
        title: "Participación electoral por provincia en Bolivia",
        subtitle: "Padrón y votos emitidos en las 112 provincias.",
        status: "ready",
        chart_kind: "hbar",
        classification: "ine-dpa:provincias",
        map_level: null,
        unit: "Electores inscritos",
        time_field: null,
        entity_field: "provincia_etiqueta",
        entity_code_field: null,
        value_fields: ["inscritos"],
        columns: [
          { name: "provincia_etiqueta", label: "Provincia", type: "string" },
          { name: "inscritos", label: "Inscritos", type: "number" },
        ],
        rows: [
          { provincia_etiqueta: "Murillo (La Paz)", inscritos: 1280000 },
          { provincia_etiqueta: "Andrés Ibáñez (Santa Cruz)", inscritos: 1410000 },
        ],
        key_insights: ["Concentración metropolitana en Murillo y Andrés Ibáñez."],
        sources_summary: [
          { producer: "Órgano Electoral Plurinacional (OEP)", periodicity: "P1Y" },
        ],
        sql_query: "SELECT provincia_etiqueta, inscritos FROM provincias_oep",
      },
      "ine-dpa:views/evolucion_nacidos_vivos_snis": {
        node_key: "ine-dpa:views/evolucion_nacidos_vivos_snis",
        bundle_slug: "ine-dpa",
        view_path: "views/evolucion_nacidos_vivos_snis",
        title: "Evolución nacional de nacidos vivos registrados",
        subtitle: "Serie nacional verificada del SNIS.",
        status: "ready",
        chart_kind: "line",
        map_level: null,
        unit: "Nacidos vivos",
        time_field: "anio",
        entity_field: "lugar",
        entity_code_field: null,
        value_fields: ["nacidos_vivos"],
        columns: [
          { name: "anio", label: "Año", type: "temporal" },
          { name: "lugar", label: "Lugar", type: "string" },
          { name: "nacidos_vivos", label: "Nacidos vivos", type: "number" },
        ],
        rows: [
          { anio: "2022", lugar: "Establecimiento de salud", nacidos_vivos: 215000 },
          { anio: "2023", lugar: "Establecimiento de salud", nacidos_vivos: 218400 },
        ],
        key_insights: ["Atención institucional mayoritaria a escala nacional."],
        sources_summary: [{ producer: "SNIS-VE", periodicity: "P1Y" }],
        sql_query: "SELECT anio, lugar, nacidos_vivos FROM snis_nacional",
      },
    },
    "universities-institutes": {
      "universities-institutes:views/instituciones_cientificas_bolivia_ciencia": {
        node_key:
          "universities-institutes:views/instituciones_cientificas_bolivia_ciencia",
        bundle_slug: "universities-institutes",
        view_path: "views/instituciones_cientificas_bolivia_ciencia",
        title: "Instituciones científicas e impacto académico en Bolivia",
        subtitle: "Citas acumuladas frente a publicaciones indexadas por institución.",
        status: "ready",
        chart_kind: "scatter",
        map_level: "departamento",
        unit: "Citas recibidas",
        time_field: null,
        entity_field: "institucion",
        entity_code_field: "codigo_ine",
        value_fields: ["citas_acumuladas", "publicaciones", "indice_h_estimado"],
        columns: [
          { name: "codigo_ine", label: "Código INE", type: "string" },
          { name: "institucion", label: "Institucion", type: "string" },
          { name: "citas_acumuladas", label: "Citas acumuladas", type: "number" },
          { name: "publicaciones", label: "Publicaciones", type: "number" },
          { name: "indice_h_estimado", label: "Índice h", type: "number" },
        ],
        rows: cienciaMultiRows,
        key_insights: [
          "Múltiples universidades del departamento de La Paz se agregan en el mapa departamental.",
        ],
        methodology_notes: "Catálogo abierto de instituciones académicas bolivianas.",
        sources_summary: [{ producer: "OpenAlex / ROR", periodicity: "P1Y" }],
        source_bundle_slugs: ["ciencia"],
        sql_query: "SELECT * FROM ciencia_instituciones",
      },
    },
  };

  const catalog: CoreCatalogData = {
    config: {
      site_title: "Datos Bolivia",
      site_tagline: "Portal federado de datos públicos abiertos",
      site_subtitle: "Repositorio abierto de indicadores públicos verificados",
      organization: "Datos Bolivia",
      catalog_url: "https://www.andreschirinos.com/datos-bo",
      repository_url: "https://github.com/andres-chirinos/datos-bo",
      doi_url: "https://doi.org/10.5281/zenodo.22986311",
      locale: "es-BO",
      featured_concept_keys: [],
      featured_view_keys: ["bcb-semanal:views/evolucion_rin"],
      supporters: [],
      source_institutions: [],
      environment_dashboards: [],
      map: {
        tile_url: "",
        attribution: "INE Bolivia",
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
      min_trust: "unverified",
      max_tlp: "TLP:CLEAR",
      bundles: [],
      tables: {
        bundle_summaries: {
          ndjson: "tables/bundle_summaries.ndjson",
          csv: null,
          sha256: "deadbeef1234567890abcdef1234567890abcdef1234567890abcdef12345678",
          rows: bundles.length,
        },
        catalog_nodes: {
          ndjson: "tables/catalog_nodes.ndjson",
          csv: null,
          sha256: "feedface1234567890abcdef1234567890abcdef1234567890abcdef12345678",
          rows: nodes.length,
        },
        catalog_edges: {
          ndjson: "tables/catalog_edges.ndjson",
          csv: null,
          sha256: "cafebabe1234567890abcdef1234567890abcdef1234567890abcdef12345678",
          rows: 0,
        },
        catalog_variables: {
          ndjson: "tables/catalog_variables.ndjson",
          csv: null,
          sha256: "00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff",
          rows: 0,
        },
      },
      packs: { docs: [], previews: [] },
    },
    bundles,
    nodes,
    federation: null,
    attributionsIndex: {
      generated_at: "2026-12-28T00:00:00Z",
      by_node: {
        "bcb-semanal:views/evolucion_rin": {
          attributions: [{ name: "Banco Central de Bolivia (BCB)", role: "publisher" }],
          has_contract: true,
          has_observed_profile: true,
          has_classification: false,
          direct_l0: true,
        },
        "delitos-fiscalia:views/delitos_ciudades_capitales_obscd": {
          attributions: [
            { name: "Ministerio Público", role: "publisher" },
            { name: "Andres Chirinos", role: "curator" },
          ],
          has_contract: true,
          has_observed_profile: true,
          has_classification: false,
          direct_l0: true,
        },
        "ine-dpa:views/nacidos_vivos_municipios_snis": {
          attributions: [{ name: "Ministerio de Salud y Deportes (SNIS)", role: "publisher" }],
          has_contract: true,
          has_observed_profile: true,
          has_classification: true,
          direct_l0: true,
        },
        "ine-dpa:views/mapa_departamentos": {
          attributions: [{ name: "Instituto Nacional de Estadística (INE)", role: "publisher" }],
          has_contract: true,
          has_observed_profile: true,
          has_classification: true,
          direct_l0: true,
        },
      },
      by_bundle: {},
    },
    viewPreviews: {
      generated_at: "2026-12-28T00:00:00Z",
      items: {
        "bcb-semanal:views/evolucion_rin": {
          view_key: "bcb-semanal:views/evolucion_rin",
          bundle_slug: "bcb-semanal",
          view_path: "views/evolucion_rin",
          source_node_key: "bcb-semanal:dataset",
          source_node_keys: ["bcb-semanal:dataset"],
          source_bundle_slugs: ["bcb-semanal"],
          map_level: null,
          status: "ready",
          chart_kind: "line",
          x_title: "Fecha",
          y_title: "Millones USD",
          unit: "Millones USD",
          bars: [],
          series: [
            {
              name: "Bolivianización de Depósitos",
              points: [
                { x: "2021-01-01", y: 3900 },
                { x: "2023-12-01", y: 2100 },
              ],
            },
          ],
        },
        "ine-dpa:views/feminicidios_departamentos_organo_judicial": {
          view_key: "ine-dpa:views/feminicidios_departamentos_organo_judicial",
          bundle_slug: "ine-dpa",
          view_path: "views/feminicidios_departamentos_organo_judicial",
          source_node_key: "ine-dpa:departamentos",
          source_node_keys: ["ine-dpa:departamentos"],
          source_bundle_slugs: ["ine-dpa"],
          map_level: "departamento",
          status: "ready",
          chart_kind: "line",
          x_title: "Año",
          y_title: "Causas",
          unit: "Causas",
          bars: [],
          series: [
            {
              name: "Chuquisaca",
              points: [
                { x: "2021", y: 5 },
                { x: "2023", y: 6 },
              ],
            },
            {
              name: "Cochabamba",
              points: [
                { x: "2021", y: 18 },
                { x: "2023", y: 19 },
              ],
            },
            {
              name: "Santa Cruz",
              points: [
                { x: "2021", y: 25 },
                { x: "2023", y: 31 },
              ],
            },
          ],
        },
        "ine-dpa:views/nacidos_vivos_municipios_snis": {
          view_key: "ine-dpa:views/nacidos_vivos_municipios_snis",
          bundle_slug: "ine-dpa",
          view_path: "views/nacidos_vivos_municipios_snis",
          source_node_key: "ine-dpa:departamentos",
          source_node_keys: ["ine-dpa:departamentos"],
          source_bundle_slugs: ["snis", "ine-dpa"],
          map_level: "municipio",
          status: "ready",
          chart_kind: "hbar",
          x_title: "Nacidos vivos",
          y_title: "Municipio",
          unit: "Nacidos vivos",
          bars: [
            { label: "Santa Cruz de la Sierra (Santa Cruz)", value: 32500 },
            { label: "Cochabamba (Cochabamba)", value: 14900 },
            { label: "Sucre (Chuquisaca)", value: 7200 },
          ],
          series: [],
        },
        "ine-dpa:views/mapa_departamentos": {
          view_key: "ine-dpa:views/mapa_departamentos",
          bundle_slug: "ine-dpa",
          view_path: "views/mapa_departamentos",
          source_node_key: "ine-dpa:departamentos",
          source_node_keys: ["ine-dpa:departamentos"],
          source_bundle_slugs: ["ine-dpa"],
          map_level: "departamento",
          status: "ready",
          chart_kind: "map",
          x_title: "Departamento",
          y_title: "Población 2024",
          unit: "Habitantes",
          bars: REAL_DEPARTAMENTOS_GEO.features.map((f) => ({
            label: f.nombre,
            value: f.poblacion_2024,
          })),
          series: [],
        },
        "delitos-fiscalia:views/delitos_ciudades_capitales_obscd": {
          view_key: "delitos-fiscalia:views/delitos_ciudades_capitales_obscd",
          bundle_slug: "delitos-fiscalia",
          view_path: "views/delitos_ciudades_capitales_obscd",
          source_node_key: "delitos-fiscalia:dataset",
          source_node_keys: ["delitos-fiscalia:dataset"],
          source_bundle_slugs: ["obscd"],
          map_level: null,
          status: "ready",
          chart_kind: "hbar",
          x_title: "Denuncias",
          y_title: "Ciudad",
          unit: "Denuncias",
          bars: [
            { label: "Santa Cruz", value: 31200 },
            { label: "Cochabamba", value: 16400 },
            { label: "Chuquisaca", value: 4800 },
          ],
          series: [],
        },
        "universities-institutes:views/instituciones_cientificas_bolivia_ciencia": {
          view_key:
            "universities-institutes:views/instituciones_cientificas_bolivia_ciencia",
          bundle_slug: "universities-institutes",
          view_path: "views/instituciones_cientificas_bolivia_ciencia",
          source_node_key: "universities-institutes:dataset",
          source_node_keys: ["universities-institutes:dataset"],
          source_bundle_slugs: ["ciencia"],
          map_level: "departamento",
          status: "ready",
          chart_kind: "scatter",
          x_title: "Publicaciones",
          y_title: "Citas recibidas",
          unit: "Citas",
          bars: [],
          series: [],
          points: [
            { label: "Universidad Mayor de San Andrés", x: 4100, y: 120000 },
            { label: "Universidad Mayor de San Simón", x: 2650, y: 75134 },
          ],
        },
      },
    },
  };

  return { catalog, packsByBundle };
}

let activeRoot: Root | null = null;
let activeHost: HTMLDivElement | null = null;

function LocationProbe() {
  const loc = useLocation();
  return (
    <output data-location-probe="true" hidden>
      {`${loc.pathname}${loc.search}`}
    </output>
  );
}

async function mountWithRouter(
  initialUrl: string,
  routesElement: React.ReactElement
): Promise<HTMLDivElement> {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  activeHost = host;
  activeRoot = root;

  await act(async () => {
    root.render(
      <MemoryRouter initialEntries={[initialUrl]}>
        <LocationProbe />
        {routesElement}
      </MemoryRouter>
    );
  });

  // Flush microtasks for cached/mocked async loaders
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });

  return host;
}

function currentProbeUrl(host: HTMLElement): string {
  return host.querySelector('[data-location-probe="true"]')?.textContent || "";
}

describe("M3 — owidUrlState.ts URL State, Clamping, Disambiguation & Zero-Baseline Math", () => {
  it("parses bilingual inbound ?tab= and ?mode= aliases and serializes canonical Spanish outbound values", () => {
    expect(parseChartTabParam(null)).toBe("grafico");
    expect(parseChartTabParam("chart")).toBe("grafico");
    expect(parseChartTabParam("Gráfico")).toBe("grafico");
    expect(parseChartTabParam("map")).toBe("mapa");
    expect(parseChartTabParam("MAPA")).toBe("mapa");
    expect(parseChartTabParam("table")).toBe("tabla");
    expect(parseChartTabParam("sources")).toBe("fuentes");
    expect(parseChartTabParam("download")).toBe("descargar");
    expect(parseChartTabParam("bogus_tab_999")).toBe("grafico");

    expect(serializeChartTabParam("grafico")).toBe("");
    expect(serializeChartTabParam("tabla")).toBe("tabla");
    expect(serializeChartTabParam("mapa")).toBe("mapa");
    expect(serializeChartTabParam("fuentes")).toBe("fuentes");
    expect(serializeChartTabParam("descargar")).toBe("descargar");

    expect(parseChartModeParam("relative")).toBe("relative");
    expect(parseChartModeParam("rel")).toBe("relative");
    expect(parseChartModeParam("porcentaje")).toBe("relative");
    expect(parseChartModeParam("unknown_mode")).toBe("absolute");
    expect(serializeChartModeParam("absolute")).toBe("");
    expect(serializeChartModeParam("relative")).toBe("relative");
  });

  it("sorts temporal domains deterministically and clamps out-of-bounds or malformed ?time=1700..3050 without NaN", () => {
    const rows = [
      { fecha: "2022-06-01", valor: 10 },
      { fecha: "2019-01-01", valor: 20 },
      { fecha: "2020-12-01", valor: 15 },
      { fecha: "2024-03-01", valor: 30 },
    ];
    const domain = extractOrderedTimeDomain(rows, "fecha");
    expect(domain).toEqual([
      "2019-01-01",
      "2020-12-01",
      "2022-06-01",
      "2024-03-01",
    ]);

    const clampedWide = clampChartTimeParam("1700..3050", domain);
    expect(clampedWide.startIdx).toBe(0);
    expect(clampedWide.endIdx).toBe(3);
    expect(clampedWide.startTime).toBe("2019-01-01");
    expect(clampedWide.endTime).toBe("2024-03-01");

    const clampedMid = clampChartTimeParam("2020..2022", domain);
    expect(clampedMid.startTime).toBe("2020-12-01");
    expect(clampedMid.endTime).toBe("2022-06-01");
    expect(serializeChartTimeParam(clampedMid.startIdx, clampedMid.endIdx, domain)).toBe(
      "2020-12-01..2022-06-01"
    );

    const clampedBogus = clampChartTimeParam("bogus..nan", domain);
    expect(clampedBogus.startIdx).toBe(0);
    expect(clampedBogus.endIdx).toBe(3);
  });

  it("disambiguates composite entity rows (distrito x combustible) and parses comma/tilde ?entities= with invalid fallback", () => {
    const ypfbPayload: FullPrecomputedViewPayload = {
      node_key: "oil-stations:views/despacho_mayorista_combustibles_ypfb",
      bundle_slug: "oil-stations",
      view_path: "views/despacho_mayorista_combustibles_ypfb",
      title: "Despacho mayorista de combustibles",
      subtitle: "Por distrito y tipo de combustible",
      status: "ready",
      chart_kind: "hbar",
      unit: "Miles de litros",
      time_field: null,
      entity_field: "distrito",
      entity_code_field: null,
      value_fields: ["miles_litros"],
      columns: [
        { name: "distrito", label: "Distrito", type: "string" },
        { name: "combustible", label: "Combustible", type: "string" },
        { name: "miles_litros", label: "Miles de litros", type: "number" },
      ],
      rows: [
        { distrito: "Santa Cruz", combustible: "Gasolina", miles_litros: 7864 },
        { distrito: "Santa Cruz", combustible: "Diesel", miles_litros: 4478 },
        { distrito: "La Paz", combustible: "Gasolina", miles_litros: 5120 },
      ],
      key_insights: [],
      sources_summary: [],
      sql_query: "SELECT * FROM ypfb",
    };

    const { rows, entities } = buildDisambiguatedRows(ypfbPayload);
    expect(rows.map((r) => r.entityLabel)).toEqual([
      "Santa Cruz · Gasolina",
      "Santa Cruz · Diesel",
      "La Paz · Gasolina",
    ]);
    expect(new Set(rows.map((r) => r.entityKey)).size).toBe(3);

    // Matching raw entity "Santa Cruz" selects both Gasolina and Diesel rows
    const matchedSC = parseChartEntitiesParam("Santa Cruz", entities);
    expect(matchedSC).toEqual(["Santa Cruz · Gasolina", "Santa Cruz · Diesel"]);

    // Both `,` and `~` delimiters work, and completely invalid tokens fall back to `[]` (all active)
    const deptEntities = [
      { key: "La Paz", label: "La Paz", rawEntity: "La Paz", rawCode: "02" },
      { key: "Potosí", label: "Potosí", rawEntity: "Potosí", rawCode: "05" },
      { key: "Santa Cruz", label: "Santa Cruz", rawEntity: "Santa Cruz", rawCode: "07" },
    ];
    expect(parseChartEntitiesParam("potosi~07", deptEntities)).toEqual([
      "Potosí",
      "Santa Cruz",
    ]);
    expect(parseChartEntitiesParam("La Paz,05", deptEntities)).toEqual([
      "La Paz",
      "Potosí",
    ]);
    expect(parseChartEntitiesParam("INVALID_99", deptEntities)).toEqual([]);
  });

  it("guards zero, negative, and null baselines against NaN% / Infinity% and resolves INE DPA codes accurately", () => {
    expect(computeSafeRelativeChangePct(0, 3)).toBeNull();
    expect(computeSafeRelativeChangePct(0, 0)).toBeNull();
    expect(computeSafeRelativeChangePct(null, 15)).toBeNull();
    expect(computeSafeRelativeChangePct(20, 30)).toBeCloseTo(50, 5);
    expect(computeSafeRelativeChangePct(-10, -5)).toBeCloseTo(50, 5);
    expect(formatSignedPctEs(computeSafeRelativeChangePct(0, 3))).toBe("—");
    expect(formatSignedPctEs(computeSafeRelativeChangePct(20, 25))).not.toContain("NaN");

    const allZeros = computeSafeCrossSectionalPctMap([0, 0, null]);
    expect(allZeros.every((x) => x.pct === null)).toBe(true);

    expect(
      resolveCanonicalTerritoryCode(
        { departamento: "El Beni" },
        "departamento",
        "codigo_ine",
        "departamento",
        REAL_DEPARTAMENTOS_GEO.features
      )
    ).toBe("08");
    expect(
      resolveCanonicalTerritoryCode(
        { codigo_ine: 20101 },
        "municipio",
        "codigo_ine",
        "municipio_etiqueta",
        REAL_MUNICIPIOS_GEO.features
      )
    ).toBe("020101");
    expect(formatChartColumnLabelEs({ name: "saldo_musd", label: "Saldo comercial musd" })).toBe(
      "Saldo comercial (millones USD)"
    );
  });

  it("returns null deterministically on Object.prototype property collisions in resolveCanonicalTerritoryCode across departamento and municipio", () => {
    const protoPayloads = [
      "Constructor",
      "constructor",
      "__proto__",
      "toString",
      "valueOf",
      "hasOwnProperty",
    ];

    for (const token of protoPayloads) {
      const deptRes = resolveCanonicalTerritoryCode(
        { departamento: token },
        "departamento",
        "codigo_ine",
        "departamento",
        REAL_DEPARTAMENTOS_GEO.features
      );
      expect(deptRes).toBeNull();

      const deptNoFeaturesRes = resolveCanonicalTerritoryCode(
        { nombre: `Departamento de ${token}` },
        "departamento"
      );
      expect(deptNoFeaturesRes).toBeNull();

      const muniRes = resolveCanonicalTerritoryCode(
        { municipio_etiqueta: token, codigo_ine: token },
        "municipio",
        "codigo_ine",
        "municipio_etiqueta",
        REAL_MUNICIPIOS_GEO.features
      );
      expect(muniRes).toBeNull();
    }

    // Also guard when entityCodeField / entityField itself names an Object.prototype key
    expect(
      resolveCanonicalTerritoryCode(
        { otro: "valor" },
        "departamento",
        "constructor",
        "toString",
        REAL_DEPARTAMENTOS_GEO.features
      )
    ).toBeNull();

    // Verify CSV export also omits Object.prototype properties when a column is missing on a row
    expect(
      buildChartCsv([{ name: "constructor" }, { name: "valor" }], [{ valor: 42 }])
    ).toBe("constructor,valor\n,42");

    // Confirm genuine Bolivian department names still resolve cleanly via the Map lookup
    expect(
      resolveCanonicalTerritoryCode(
        { departamento: "Departamento de Chuquisaca" },
        "departamento"
      )
    ).toBe("01");
  });

  it("serializes ?entities= with ~ and round-trips comma-containing entity names alongside legacy comma-delimited URLs", () => {
    const geoProtocolEntities: ChartEntityOption[] = [
      { key: "wfs", label: "wfs", rawEntity: "wfs", rawCode: "" },
      { key: "wms", label: "wms", rawEntity: "wms", rawCode: "" },
      { key: "wfs,wms", label: "wfs,wms", rawEntity: "wfs,wms", rawCode: "" },
    ];

    // Deselecting "wms" serializes with `~` and keeps both "wfs" and "wfs,wms" intact
    const serNoWms = serializeChartEntitiesParam(
      ["wfs", "wfs,wms"],
      geoProtocolEntities
    );
    expect(serNoWms).toBe("wfs~wfs,wms");
    expect(parseChartEntitiesParam(serNoWms, geoProtocolEntities)).toEqual([
      "wfs",
      "wfs,wms",
    ]);

    // Selecting "wfs" and "wms" (excluding "wfs,wms") does NOT match "wfs,wms"
    const serNoCombined = serializeChartEntitiesParam(
      ["wfs", "wms"],
      geoProtocolEntities
    );
    expect(serNoCombined).toBe("wfs~wms");
    expect(parseChartEntitiesParam(serNoCombined, geoProtocolEntities)).toEqual([
      "wfs",
      "wms",
    ]);

    // Selecting ONLY "wfs,wms" emits "wfs,wms" (no `~`) and round-trips back to ["wfs,wms"]!
    const serOnlyCombined = serializeChartEntitiesParam(
      ["wfs,wms"],
      geoProtocolEntities
    );
    expect(serOnlyCombined).toBe("wfs,wms");
    expect(parseChartEntitiesParam(serOnlyCombined, geoProtocolEntities)).toEqual([
      "wfs,wms",
    ]);

    // Comma-containing Bolivian university & ministry names
    const usfx =
      "Universidad Mayor, Real y Pontificia de San Francisco Xavier de Chuquisaca";
    const minTrabajo = "Ministerio de Trabajo, Empleo y Previsión Social";
    const instEntities: ChartEntityOption[] = [
      {
        key: "Universidad Mayor de San Andrés",
        label: "Universidad Mayor de San Andrés",
        rawEntity: "Universidad Mayor de San Andrés",
        rawCode: "02",
      },
      { key: usfx, label: usfx, rawEntity: usfx, rawCode: "01" },
      { key: minTrabajo, label: minTrabajo, rawEntity: minTrabajo, rawCode: "02" },
      {
        key: "Universidad Mayor de San Simón",
        label: "Universidad Mayor de San Simón",
        rawEntity: "Universidad Mayor de San Simón",
        rawCode: "03",
      },
    ];

    const serInst = serializeChartEntitiesParam([usfx, minTrabajo], instEntities);
    expect(serInst).toBe(`${usfx}~${minTrabajo}`);
    expect(parseChartEntitiesParam(serInst, instEntities)).toEqual([
      usfx,
      minTrabajo,
    ]);
    expect(parseChartEntitiesParam(usfx, instEntities)).toEqual([usfx]);
    expect(
      parseChartEntitiesParam(
        `Universidad Mayor de San Andrés,${usfx}`,
        instEntities
      )
    ).toEqual(["Universidad Mayor de San Andrés", usfx]);

    // Legacy comma-delimited department names & padded INE codes remain 100% backward compatible
    const deptEntities: ChartEntityOption[] = [
      { key: "La Paz", label: "La Paz", rawEntity: "La Paz", rawCode: "02" },
      { key: "Cochabamba", label: "Cochabamba", rawEntity: "Cochabamba", rawCode: "03" },
      { key: "Santa Cruz", label: "Santa Cruz", rawEntity: "Santa Cruz", rawCode: "07" },
    ];
    expect(parseChartEntitiesParam("La Paz,Santa Cruz", deptEntities)).toEqual([
      "La Paz",
      "Santa Cruz",
    ]);
    expect(parseChartEntitiesParam("02,07", deptEntities)).toEqual([
      "La Paz",
      "Santa Cruz",
    ]);
  });

  it("round-trips case- and accent-colliding entities across single, pair, deselect-one, and all 38 Stage-A views while resolving 10,000-char hostile ?entities= in < 100 ms", () => {
    const collidingKeys = [
      "SANTA CRUZ",
      "Santa Cruz",
      "Santa cruz",
      "LA PAZ",
      "La Paz",
      "POTOSI",
      "Potosí",
      "Potosi",
      "COCHABAMBA",
      "Cochabamba",
      "TRINIDAD",
      "Trinidad",
      "ORURO",
      "Oruro",
      "SUCRE",
      "Sucre",
    ];
    const collidingEntities: ChartEntityOption[] = collidingKeys.map((k) => ({
      key: k,
      label: k,
      rawEntity: k,
      rawCode: "",
    }));

    const roundTripFailures: string[] = [];

    // 1. Every single-entity (1), pair (2), and deselect-one (N - 1) subset must round-trip 100% identically
    for (let i = 0; i < collidingKeys.length; i += 1) {
      const single = [collidingKeys[i]];
      const singleParsed = parseChartEntitiesParam(
        serializeChartEntitiesParam(single, collidingEntities),
        collidingEntities
      );
      if (singleParsed.join("|") !== single.join("|")) {
        roundTripFailures.push(`single:${collidingKeys[i]} -> ${singleParsed.join(",")}`);
      }

      const deselectOne = collidingKeys.filter((_, idx) => idx !== i);
      const deselectParsed = parseChartEntitiesParam(
        serializeChartEntitiesParam(deselectOne, collidingEntities),
        collidingEntities
      );
      if (deselectParsed.join("|") !== deselectOne.join("|")) {
        roundTripFailures.push(
          `deselectOne:${collidingKeys[i]} -> len=${deselectParsed.length}`
        );
      }

      for (let j = i + 1; j < collidingKeys.length; j += 1) {
        const pair = [collidingKeys[i], collidingKeys[j]];
        const pairParsed = parseChartEntitiesParam(
          serializeChartEntitiesParam(pair, collidingEntities),
          collidingEntities
        );
        if (pairParsed.join("|") !== pair.join("|")) {
          roundTripFailures.push(
            `pair:${pair.join("~")} -> ${pairParsed.join("~")}`
          );
        }
      }
    }
    expect(roundTripFailures).toEqual([]);

    // 2. Folded and composite rawEntity fallbacks remain intact when 0 exact key/label matches exist
    const accentOnlyEntities: ChartEntityOption[] = [
      { key: "La Paz", label: "La Paz", rawEntity: "La Paz", rawCode: "02" },
      { key: "Potosí", label: "Potosí", rawEntity: "Potosí", rawCode: "05" },
      { key: "Santa Cruz", label: "Santa Cruz", rawEntity: "Santa Cruz", rawCode: "07" },
    ];
    expect(parseChartEntitiesParam("potosi", accentOnlyEntities)).toEqual(["Potosí"]);

    const compositeEntities: ChartEntityOption[] = [
      {
        key: "Santa Cruz · Gasolina",
        label: "Santa Cruz · Gasolina",
        rawEntity: "Santa Cruz",
        rawCode: "",
      },
      {
        key: "Santa Cruz · Diesel",
        label: "Santa Cruz · Diesel",
        rawEntity: "Santa Cruz",
        rawCode: "",
      },
      {
        key: "La Paz · Gasolina",
        label: "La Paz · Gasolina",
        rawEntity: "La Paz",
        rawCode: "",
      },
    ];
    expect(parseChartEntitiesParam("Santa Cruz", compositeEntities)).toEqual([
      "Santa Cruz · Gasolina",
      "Santa Cruz · Diesel",
    ]);

    // 3. Full Stage-A corpus sweep across all 18 `web/public/packs/views-*.json` files (38/38 views)
    const packsDir = path.join(PUBLIC_DIR, "packs");
    const viewPackFiles = fs
      .readdirSync(packsDir)
      .filter((f) => f.startsWith("views-") && f.endsWith(".json"))
      .sort();
    expect(viewPackFiles.length).toBe(18);

    let totalViewsChecked = 0;
    let totalCorpusRoundTrips = 0;
    const corpusFailures: string[] = [];

    for (const fileName of viewPackFiles) {
      const pack = JSON.parse(
        fs.readFileSync(path.join(packsDir, fileName), "utf-8")
      ) as OwidPrecomputedViewPack;
      for (const [nodeKey, viewPayload] of Object.entries(pack)) {
        totalViewsChecked += 1;
        const { entities } = buildDisambiguatedRows(viewPayload);
        if (entities.length < 2) continue;

        const allKeys = entities.map((e) => e.key);
        for (let i = 0; i < allKeys.length; i += 1) {
          const single = [allKeys[i]];
          const parsedSingle = parseChartEntitiesParam(
            serializeChartEntitiesParam(single, entities),
            entities
          );
          totalCorpusRoundTrips += 1;
          if (parsedSingle.length !== 1 || parsedSingle[0] !== allKeys[i]) {
            corpusFailures.push(`${nodeKey} single[${allKeys[i]}]`);
          }

          const withoutOne = allKeys.filter((_, idx) => idx !== i);
          const parsedWithoutOne = parseChartEntitiesParam(
            serializeChartEntitiesParam(withoutOne, entities),
            entities
          );
          totalCorpusRoundTrips += 1;
          if (
            parsedWithoutOne.length !== withoutOne.length ||
            parsedWithoutOne.some((k, idx) => k !== withoutOne[idx])
          ) {
            corpusFailures.push(`${nodeKey} deselect[${allKeys[i]}]`);
          }
        }
      }
    }

    expect(totalViewsChecked).toBe(38);
    expect(totalCorpusRoundTrips).toBeGreaterThan(2000);
    expect(corpusFailures).toEqual([]);

    // 4. Algorithmic O(|entities| + |uniqueTokens|) performance on 10,000+ char hostile query strings
    const muni342: ChartEntityOption[] = REAL_MUNICIPIOS_GEO.features
      .slice(0, 342)
      .map((f) => ({
        key: f.nombre,
        label: f.nombre,
        rawEntity: f.nombre,
        rawCode: f.codigo,
      }));
    expect(muni342.length).toBe(342);

    const repeatedTilde10k = "x~".repeat(5000);
    const uniqueTilde38k = Array.from({ length: 5000 }, (_, i) => `tok${i}`).join("~");
    const repeatedComma10k = "x,".repeat(5000);
    const uniqueComma38k = Array.from({ length: 5000 }, (_, i) => `tok${i}`).join(",");

    // Warm V8 JIT once before timing
    parseChartEntitiesParam("x~y", muni342);

    const t0 = performance.now();
    expect(parseChartEntitiesParam(repeatedTilde10k, muni342)).toEqual([]);
    expect(parseChartEntitiesParam(uniqueTilde38k, muni342)).toEqual([]);
    expect(parseChartEntitiesParam(repeatedComma10k, muni342)).toEqual([]);
    expect(parseChartEntitiesParam(uniqueComma38k, muni342)).toEqual([]);
    const elapsedMs = performance.now() - t0;
    expect(elapsedMs).toBeLessThan(100);
  }, 20_000);
});

describe("M3 — owidExport.ts CSV, Metadata JSON, Baked Standalone SVG, RFC-2083 PNG & Clean Snippets", () => {
  it("builds Filtered CSV strictly shorter than Full CSV with identical header, valid .metadata.json, baked 1200x800 .svg, valid RFC-2083 .png, and jargon-free snippets", async () => {
    const { catalog, packsByBundle } = buildOwidTestFixtures();
    const payload = packsByBundle["bcb-semanal"]["bcb-semanal:views/evolucion_rin"];
    const bundle = catalog.bundles[0];
    const filteredSlice = payload.rows.slice(0, 24);

    const fullCsv = buildChartCsv(payload.columns, payload.rows);
    const filtCsv = buildChartCsv(payload.columns, filteredSlice);
    const fullLines = fullCsv.split(/\r?\n/).filter(Boolean);
    const filtLines = filtCsv.split(/\r?\n/).filter(Boolean);

    expect(filtLines[0]).toBe("fecha,tipo,valor");
    expect(filtLines[0]).toBe(fullLines[0]);
    expect(filtLines.length).toBe(25);
    expect(fullLines.length).toBe(121);
    expect(filtLines.length).toBeLessThan(fullLines.length);

    const metaRaw = buildChartMetadataJson({
      payload,
      bundle,
      canonicalPath: "/paquetes/bcb-semanal/views/evolucion_rin",
      catalogUrl: catalog.config.catalog_url,
      doiUrl: catalog.config.doi_url,
      sha256: catalog.manifest.tables.catalog_nodes.sha256,
      authors: ["Banco Central de Bolivia (BCB)"],
      filteredRowCount: filteredSlice.length,
      activeState: {
        tab: "descargar",
        mode: "relative",
        startTime: "2019-01-01",
        endTime: "2019-12-01",
        selectedEntities: ["Divisas"],
        metric: "valor",
      },
    });
    const meta = JSON.parse(metaRaw) as Record<string, unknown>;
    expect(meta.canonical_url).toBe(
      "https://www.andreschirinos.com/datos-bo/paquetes/bcb-semanal/views/evolucion_rin"
    );
    expect(meta.doi).toBe("10.5281/zenodo.22986311");
    expect(meta.row_count_filtered).toBe(24);
    expect(meta.row_count_full).toBe(120);
    expect(String(meta.methodology_notes)).not.toMatch(/Crosswalk/i);

    const svgXml = buildStandaloneBakedSvg({
      payload,
      filteredRows: filteredSlice,
      bundleTitle: bundle.title,
      producersLabel: "Banco Central de Bolivia (BCB)",
      licenseLabel: bundle.license,
      canonicalUrl:
        "https://www.andreschirinos.com/datos-bo/paquetes/bcb-semanal/views/evolucion_rin",
      activeTab: "grafico",
      mode: "absolute",
      metric: "valor",
      startTime: "2019-01-01",
      endTime: "2019-12-01",
    });
    expect(svgXml).toContain('xmlns="http://www.w3.org/2000/svg"');
    expect(svgXml).toContain('width="1200" height="800"');
    expect(svgXml).toContain("<text");
    expect(svgXml).toMatch(/Reservas Internacionales Netas/i);
    expect(svgXml).toMatch(/Fuente:.*Banco Central de Bolivia.*Datos Bolivia/i);
    expect(svgXml).not.toContain("var(--");

    // Verify RFC-2083 PNG signature, dimensions, and byte size > 1024
    const pngBlob = await rasterizeSvgToPngBlob(svgXml, 1200, 800);
    expect(pngBlob.size).toBeGreaterThan(1024);
    const pngBuf = await new Promise<Uint8Array>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
      reader.onerror = () => reject(reader.error);
      reader.readAsArrayBuffer(pngBlob);
    });
    expect(pngBuf.byteLength).toBe(pngBlob.size);
    expect(pngBuf.byteLength).toBeGreaterThan(1024);
    expect(Array.from(pngBuf.slice(0, 8))).toEqual([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    ]);
    // Direct encoder verification on custom 8x6 buffer
    const miniPng = encodeValidPngRgba(8, 6, new Uint8Array(8 * 6 * 4).fill(200));
    expect(String.fromCharCode(...miniPng.slice(12, 16))).toBe("IHDR");
    expect(String.fromCharCode(...miniPng.slice(miniPng.length - 8, miniPng.length - 4))).toBe(
      "IEND"
    );

    const snippets = buildLayer1CleanReproducibleSnippets({
      title: payload.title,
      canonicalPath: "/paquetes/bcb-semanal/views/evolucion_rin",
      bundleSlug: "bcb-semanal",
      bundleTitle: bundle.title,
      viewKey: payload.node_key,
      catalogUrl: catalog.config.catalog_url,
    });
    expect(snippets.pythonSnippet).toContain("import datos_bo as db");
    expect(snippets.rSnippet).toContain("library(jsonlite)");
    expect(`${snippets.pythonSnippet}\n${snippets.rSnippet}`).not.toMatch(
      /\b(?:bundle_slug|node_key|okf_type|ODKN|DSSE|ODRL|bbox)\b|TLP:CLEAR/i
    );
  }, 20_000);
});

describe("M3 — GraficasPage (/graficas) Federated Bundles, Untruncated SVGs & Synchronous Filtering", () => {
  beforeEach(() => {
    const { packsByBundle } = buildOwidTestFixtures();
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("bolivia_departamentos.json")) {
        return new Response(JSON.stringify(REAL_DEPARTAMENTOS_GEO), { status: 200 });
      }
      if (url.includes("bolivia_municipios.json")) {
        return new Response(JSON.stringify(REAL_MUNICIPIOS_GEO), { status: 200 });
      }
      for (const [slug, pack] of Object.entries(packsByBundle)) {
        if (url.includes(`views-${slug}.json`)) {
          return new Response(JSON.stringify(pack), { status: 200 });
        }
      }
      return new Response("Not Found", { status: 404 });
    });
  });

  afterEach(async () => {
    if (activeRoot) {
      await act(async () => {
        activeRoot?.unmount();
      });
      activeRoot = null;
    }
    if (activeHost) {
      activeHost.remove();
      activeHost = null;
    }
    vi.restoreAllMocks();
  });

  it("exports both named and default GraficasPage, renders untruncated >8-char SVG labels and real 9-dept map paths, and filters by federated source_bundle_slugs", async () => {
    expect(GraficasPageMod.GraficasPage).toBe(GraficasPage);
    expect(GraficasPageMod.default).toBe(GraficasPage);

    const { catalog } = buildOwidTestFixtures();
    const host = await mountWithRouter(
      "/graficas",
      <Routes>
        <Route path="/graficas" element={<GraficasPage catalog={catalog} />} />
      </Routes>
    );

    expect(host.querySelectorAll("h1").length).toBe(1);
    expect(host.querySelector("h1")?.textContent).toBe("Gráficas");
    expect(host.querySelectorAll("article.editorial-sheet").length).toBe(6);

    // Anti-8-character truncation verification on SVG <text> nodes
    const allSvgText = Array.from(host.querySelectorAll("article svg text"))
      .map((el) => el.textContent || "")
      .join(" | ");
    expect(allSvgText).toContain("Chuquisaca");
    expect(allSvgText).toContain("Cochabamba");
    expect(allSvgText).toContain("Santa Cruz");
    expect(allSvgText).not.toContain("Chuquis…");
    expect(allSvgText).not.toContain("Cochaba…");

    // Map card renders real 9-department <path> geometry (0 <circle> bubbles)
    const mapSvg = host.querySelector(
      'svg[aria-label*="Población censal por departamento"]'
    );
    expect(mapSvg).not.toBeNull();
    expect(mapSvg!.querySelectorAll("path").length).toBeGreaterThanOrEqual(9);
    expect(mapSvg!.querySelectorAll("circle").length).toBe(0);

    // Package <select> includes federated source_bundle_slugs (`obscd`, `snis`, `ciencia`)
    const pkgSelect = host.querySelector(
      'select[aria-label="Filtrar gráficas por paquete"]'
    ) as HTMLSelectElement;
    const optionValues = Array.from(pkgSelect.options).map((o) => o.value);
    expect(optionValues).toContain("obscd");
    expect(optionValues).toContain("snis");
    expect(optionValues).toContain("ciencia");

    // Filtering by federated slug `obscd` matches `delitos-fiscalia:views/delitos_ciudades_capitales_obscd`
    await act(async () => {
      pkgSelect.value = "obscd";
      pkgSelect.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(host.querySelectorAll("article.editorial-sheet").length).toBe(1);
    expect(currentProbeUrl(host)).toContain("bundle=obscd");

    // Search with zero match shows Spanish empty state & `Limpiar filtros` restores all 6 cards
    const searchInput = host.querySelector(
      'input[aria-label="Buscar gráficas precalculadas"]'
    ) as HTMLInputElement;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value"
      )?.set;
      setter?.call(searchInput, "consulta_inexistente_xyz_999");
      searchInput.dispatchEvent(new Event("input", { bubbles: true }));
      searchInput.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(host.querySelectorAll("article.editorial-sheet").length).toBe(0);
    expect(host.textContent).toMatch(/No se encontraron gráficas precalculadas/i);

    const resetBtn = Array.from(host.querySelectorAll("button")).find((b) =>
      /Limpiar filtros/i.test(b.textContent || "")
    );
    expect(resetBtn).toBeDefined();
    await act(async () => {
      resetBtn!.click();
    });
    expect(host.querySelectorAll("article.editorial-sheet").length).toBe(6);
  }, 20_000);
});

describe("M3 — GraficaDetailPage (/paquetes/:bundle/views/*) 5-Tab Grapher, Choropleths, Table & Data Page", () => {
  let requestedUrls: string[] = [];

  beforeEach(() => {
    requestedUrls = [];
    const { packsByBundle } = buildOwidTestFixtures();
    vi.spyOn(globalThis, "fetch").mockImplementation(
      async (input: RequestInfo | URL) => {
        const url = String(input);
        requestedUrls.push(url);
        if (url.includes("bolivia_departamentos.json")) {
          return new Response(JSON.stringify(REAL_DEPARTAMENTOS_GEO), {
            status: 200,
          });
        }
        if (url.includes("bolivia_municipios.json")) {
          return new Response(JSON.stringify(REAL_MUNICIPIOS_GEO), {
            status: 200,
          });
        }
        for (const [slug, pack] of Object.entries(packsByBundle)) {
          if (url.includes(`views-${slug}.json`)) {
            return new Response(JSON.stringify(pack), { status: 200 });
          }
        }
        return new Response("Not Found", { status: 404 });
      }
    );
  });

  afterEach(async () => {
    if (activeRoot) {
      await act(async () => {
        activeRoot?.unmount();
      });
      activeRoot = null;
    }
    if (activeHost) {
      activeHost.remove();
      activeHost = null;
    }
    vi.restoreAllMocks();
  });

  it("guards unknown view slugs BEFORE calling loadPrecomputedView (0 404 fetches) and renders clean Spanish not-found view", async () => {
    expect(GraficaDetailPageMod.GraficaDetailPage).toBe(GraficaDetailPage);
    expect(GraficaDetailPageMod.default).toBe(GraficaDetailPage);

    const { catalog } = buildOwidTestFixtures();
    const host = await mountWithRouter(
      "/paquetes/ine-dpa/views/vista_inexistente_999",
      <Routes>
        <Route
          path="/paquetes/:bundleSlug/views/*"
          element={<GraficaDetailPage catalog={catalog} />}
        />
      </Routes>
    );

    expect(host.querySelector("h1")?.textContent).toBe("Gráfica no encontrada");
    expect(
      host.querySelector('a[href="/paquetes/ine-dpa"]')?.textContent
    ).toMatch(/División Político Administrativa INE/);
    const viewPackCalls = requestedUrls.filter((u) => u.includes("views-"));
    expect(viewPackCalls.length).toBe(0);
  }, 20_000);

  it("mounts 5 tabs as first tablist, 4 imperative hidden='until-found' panels, syncs beforematch on Fuentes, handles national map notice, and narrows Filtered CSV via range slider", async () => {
    const { catalog } = buildOwidTestFixtures();
    const host = await mountWithRouter(
      "/paquetes/bcb-semanal/views/evolucion_rin",
      <Routes>
        <Route
          path="/paquetes/:bundleSlug/views/*"
          element={<GraficaDetailPage catalog={catalog} />}
        />
      </Routes>
    );

    // Single <h1> and 5-tab first tablist
    expect(host.querySelectorAll("h1").length).toBe(1);
    const firstTablist = host.querySelector('[role="tablist"]')!;
    const tabs = Array.from(firstTablist.querySelectorAll('[role="tab"]'));
    expect(tabs.map((t) => t.textContent)).toEqual([
      "Gráfico",
      "Mapa",
      "Tabla",
      "Fuentes",
      "Descargar",
    ]);
    expect(tabs[0].getAttribute("aria-selected")).toBe("true");

    // Exactly 4 `[role="tabpanel"][hidden="until-found"]` elements; index 2 is `Fuentes`
    const hiddenPanels = Array.from(
      host.querySelectorAll('[role="tabpanel"][hidden="until-found"]')
    );
    expect(hiddenPanels.length).toBe(4);
    expect((hiddenPanels[2].textContent || "").trim().length).toBeGreaterThan(20);
    expect(hiddenPanels[2].textContent).toContain("Banco Central de Bolivia");

    // Dispatching native `beforematch` on hiddenPanels[2] selects `Fuentes` and updates URL `?tab=fuentes`
    await act(async () => {
      hiddenPanels[2].dispatchEvent(new Event("beforematch", { bubbles: true }));
    });
    expect(tabs[3].getAttribute("aria-selected")).toBe("true");
    expect(hiddenPanels[2].hasAttribute("hidden")).toBe(false);
    expect(currentProbeUrl(host)).toContain("tab=fuentes");

    // National indicator (`map_level: null`) `Mapa` tab shows graceful Spanish notice
    await act(async () => {
      (tabs[1] as HTMLButtonElement).click();
    });
    expect(currentProbeUrl(host)).toContain("tab=mapa");
    const visibleMapaPanel = host.querySelector('[role="tabpanel"]:not([hidden])')!;
    expect(visibleMapaPanel.textContent).toMatch(
      /nacional sin desagregación coroplética/i
    );

    // Switch back to `Gráfico` and move first `<input type="range">` slider to midpoint
    await act(async () => {
      (tabs[0] as HTMLButtonElement).click();
    });
    const firstSlider = host.querySelector(
      '[role="tabpanel"]:not([hidden]) input[type="range"]'
    ) as HTMLInputElement;
    expect(firstSlider).not.toBeNull();
    const maxIdx = Number(firstSlider.max);
    expect(maxIdx).toBe(59); // 60 monthly time points (> 48!)

    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value"
      )?.set;
      setter?.call(firstSlider, "30");
      firstSlider.dispatchEvent(new Event("input", { bubbles: true }));
      firstSlider.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(currentProbeUrl(host)).toContain("time=2021-07-01..2023-12-01");

    // Switch to `Descargar` and verify Filtered CSV < Full CSV row count indicator & 5 triggers
    await act(async () => {
      (tabs[4] as HTMLButtonElement).click();
    });
    const downloadPanel = host.querySelector('[role="tabpanel"]:not([hidden])')!;
    expect(downloadPanel.textContent).toContain("60 filas");
    expect(downloadPanel.textContent).toContain("120 filas");
    expect(downloadPanel.querySelectorAll("button").length).toBeGreaterThanOrEqual(5);

    // Below-chart Editorial Data Page sections + FORCE11 CitationDrawer SHA fixity + /laboratorio CTA
    const h2Texts = Array.from(host.querySelectorAll("h2")).map(
      (h) => h.textContent || ""
    );
    expect(h2Texts).toContain("Lo que debes saber sobre estos datos");
    expect(h2Texts).toContain("Fuentes y procesamiento");
    expect(h2Texts).toContain("Conceptos y gráficas relacionadas del paquete");
    expect(host.textContent).not.toMatch(/\bCrosswalk\b/);

    const citeBtn = Array.from(host.querySelectorAll("button")).find((b) =>
      /Citar este recurso/i.test(b.textContent || "")
    );
    expect(citeBtn).toBeDefined();
    await act(async () => {
      citeBtn!.click();
    });
    const citationSection = host.querySelector('[data-citation="true"]')!;
    expect(citationSection.textContent).toContain("10.5281/zenodo.22986311");
    expect(citationSection.textContent).toContain("a1b2c3d4e5f6");

    const labLink = host.querySelector('a[href*="/laboratorio?view="]');
    expect(labLink).not.toBeNull();
  }, 20_000);

  it("renders 9-department choropleth with 0 <circle>, guards zero-baseline Tarija/Pando in relative % mode, and sorts Tabla via Intl.Collator('es-BO') with single th[aria-sort]", async () => {
    const { catalog } = buildOwidTestFixtures();
    const host = await mountWithRouter(
      "/paquetes/ine-dpa/views/feminicidios_departamentos_organo_judicial?tab=mapa&mode=relative",
      <Routes>
        <Route
          path="/paquetes/:bundleSlug/views/*"
          element={<GraficaDetailPage catalog={catalog} />}
        />
      </Routes>
    );

    // Mapa tab active from `?tab=mapa`: renders all 9 authentic department <path> polygons and 0 <circle>
    const mapaPanel = host.querySelector('[role="tabpanel"]:not([hidden])')!;
    const deptPaths = mapaPanel.querySelectorAll("svg path[data-code]");
    expect(deptPaths.length).toBe(9);
    expect(mapaPanel.querySelectorAll("svg circle").length).toBe(0);
    expect(mapaPanel.textContent).not.toMatch(/bbox|-68\.\d+/i);

    // Switch to `Tabla` (`?mode=relative` active): zero-baseline Tarija & Pando render "—", NEVER NaN% or Infinity%
    const tabs = Array.from(
      host.querySelector('[role="tablist"]')!.querySelectorAll('[role="tab"]')
    ) as HTMLButtonElement[];
    await act(async () => {
      tabs[2].click();
    });
    expect(currentProbeUrl(host)).toContain("tab=tabla");
    expect(currentProbeUrl(host)).toContain("mode=relative");

    const tablaPanel = host.querySelector('[role="tabpanel"]:not([hidden])')!;
    expect(tablaPanel.textContent).not.toMatch(/NaN%|Infinity%|NaN|Infinity/);
    expect(tablaPanel.textContent).toContain("Chuquisaca");
    expect(tablaPanel.textContent).toContain("Cochabamba");
    expect(tablaPanel.textContent).toContain("Santa Cruz");

    // Initially 0 `th[aria-sort]`; 1st click on "Departamento" sets `ascending` (count === 1); 2nd click toggles to `descending`
    const table = tablaPanel.querySelector("table")!;
    expect(table.querySelectorAll("thead th[aria-sort]").length).toBe(0);

    const deptSortBtn = Array.from(
      table.querySelectorAll("thead th button")
    ).find((b) => (b.textContent || "").includes("Departamento")) as HTMLButtonElement;
    expect(deptSortBtn).toBeDefined();

    await act(async () => {
      deptSortBtn.click();
    });
    expect(table.querySelectorAll("thead th[aria-sort]").length).toBe(1);
    expect(deptSortBtn.closest("th")?.getAttribute("aria-sort")).toBe("ascending");
    const firstAscDept = table.querySelector("tbody tr td:nth-child(3)")?.textContent;
    expect(firstAscDept).toBe("Beni");

    await act(async () => {
      deptSortBtn.click();
    });
    expect(table.querySelectorAll("thead th[aria-sort]").length).toBe(1);
    expect(deptSortBtn.closest("th")?.getAttribute("aria-sort")).toBe("descending");
    const firstDescDept = table.querySelector("tbody tr td:nth-child(3)")?.textContent;
    expect(firstDescDept).toBe("Tarija");

    // Local bundle without commit_sha still provides catalog SHA-256 fixity in CitationDrawer
    const citeBtn = Array.from(host.querySelectorAll("button")).find((b) =>
      /Citar este recurso/i.test(b.textContent || "")
    )!;
    await act(async () => {
      citeBtn.click();
    });
    const strippedCitation = (
      host.querySelector('[data-citation="true"]')?.textContent || ""
    ).replace(/10\.5281\/zenodo\.22986311/g, "");
    expect(strippedCitation).toMatch(/\bfeedface12345678\b/i);
  }, 20_000);

  it("renders all 343 municipality polygons in BoliviaChoroplethMap (with Sin datos styling and 0 <circle>) and aggregates multi-row department views", async () => {
    const { catalog } = buildOwidTestFixtures();
    const host = await mountWithRouter(
      "/paquetes/ine-dpa/views/nacidos_vivos_municipios_snis?tab=mapa",
      <Routes>
        <Route
          path="/paquetes/:bundleSlug/views/*"
          element={<GraficaDetailPage catalog={catalog} />}
        />
      </Routes>
    );

    const mapaPanel = host.querySelector('[role="tabpanel"]:not([hidden])')!;
    const muniPaths = mapaPanel.querySelectorAll("svg path[data-code]");
    expect(muniPaths.length).toBe(343);
    expect(mapaPanel.querySelectorAll("svg circle").length).toBe(0);
    const sinDatosPaths = Array.from(muniPaths).filter(
      (p) => p.getAttribute("fill") === "#eae7df"
    );
    expect(sinDatosPaths.length).toBe(3);

    // Unmount and verify multi-row-per-department aggregation (`120000 + 62000 = 182000` for La Paz "02")
    await act(async () => {
      activeRoot?.unmount();
      activeRoot = null;
    });
    activeHost?.remove();
    activeHost = null;

    const host2 = await mountWithRouter(
      "/paquetes/universities-institutes/views/instituciones_cientificas_bolivia_ciencia?tab=mapa",
      <Routes>
        <Route
          path="/paquetes/:bundleSlug/views/*"
          element={<GraficaDetailPage catalog={catalog} />}
        />
      </Routes>
    );
    const cienciaMapa = host2.querySelector('[role="tabpanel"]:not([hidden])')!;
    expect(cienciaMapa.querySelectorAll("svg path[data-code]").length).toBe(9);
    expect(cienciaMapa.querySelectorAll("svg circle").length).toBe(0);
    expect(cienciaMapa.textContent).toMatch(/182[.,]000/);
    expect(cienciaMapa.textContent).toContain("Agregado de 2 registros verificados");
  }, 20_000);

  it("toggles comma-containing entity pills (wfs,wms) and 47-institution checkboxes (USFX & Ministerio de Trabajo) cleanly without collateral deselection", async () => {
    const { catalog, packsByBundle } = buildOwidTestFixtures();

    const usfx =
      "Universidad Mayor, Real y Pontificia de San Francisco Xavier de Chuquisaca";
    const minTrabajo = "Ministerio de Trabajo, Empleo y Previsión Social";

    // Add uncached 3-pill protocol view ("geobolivia-geoserver") and 47-institution view ("tramites-bo")
    catalog.bundles.push(
      makeBundle({
        bundle_slug: "geobolivia-geoserver",
        title: "Infraestructura de Datos Espaciales GeoBolivia",
      }),
      makeBundle({
        bundle_slug: "tramites-bo",
        title: "Directorio de Trámites e Instituciones Públicas",
      })
    );
    catalog.nodes.push(
      makeNode({
        node_key: "geobolivia-geoserver:views/capas_geobolivia",
        bundle_slug: "geobolivia-geoserver",
        concept_id: "views/capas_geobolivia",
        rel_path: "views/capas_geobolivia.md",
        title: "Capas y Servicios Geoespaciales en GeoBolivia",
        okf_type: "View",
      }),
      makeNode({
        node_key: "tramites-bo:views/actividad_tramites_por_entidad",
        bundle_slug: "tramites-bo",
        concept_id: "views/actividad_tramites_por_entidad",
        rel_path: "views/actividad_tramites_por_entidad.md",
        title: "Actividad de trámites e instituciones registradas",
        okf_type: "View",
      })
    );
    packsByBundle["geobolivia-geoserver"] = {
      "geobolivia-geoserver:views/capas_geobolivia": {
        node_key: "geobolivia-geoserver:views/capas_geobolivia",
        bundle_slug: "geobolivia-geoserver",
        view_path: "views/capas_geobolivia",
        title: "Capas y Servicios Geoespaciales en GeoBolivia",
        subtitle: "Distribución por protocolo OGC",
        status: "ready",
        chart_kind: "hbar",
        map_level: null,
        unit: "Recursos",
        time_field: null,
        entity_field: "protocols",
        entity_code_field: null,
        value_fields: ["num_resources"],
        columns: [
          { name: "protocols", label: "Protocolo OGC", type: "string" },
          { name: "num_resources", label: "Recursos", type: "number" },
        ],
        rows: [
          { protocols: "wfs", num_resources: 120 },
          { protocols: "wms", num_resources: 44 },
          { protocols: "wfs,wms", num_resources: 13944 },
        ],
        key_insights: ["Protocolos OGC verificados."],
        sources_summary: [{ producer: "GeoBolivia", periodicity: "P1M" }],
        sql_query: "SELECT protocols, num_resources FROM capas",
      },
    };

    const fortySevenRows: Array<Record<string, string | number | null>> = [
      {
        entidad: "Universidad Mayor de San Andrés",
        tramites_unicos: 185,
      },
      {
        entidad: usfx,
        tramites_unicos: 142,
      },
      {
        entidad: minTrabajo,
        tramites_unicos: 96,
      },
    ];
    for (let i = 4; i <= 47; i += 1) {
      fortySevenRows.push({
        entidad: `Entidad Pública Boliviana ${i}`,
        tramites_unicos: i * 5,
      });
    }
    packsByBundle["tramites-bo"] = {
      "tramites-bo:views/actividad_tramites_por_entidad": {
        node_key: "tramites-bo:views/actividad_tramites_por_entidad",
        bundle_slug: "tramites-bo",
        view_path: "views/actividad_tramites_por_entidad",
        title: "Actividad de trámites e instituciones registradas",
        subtitle: "Trámites únicos publicados por institución pública y académica",
        status: "ready",
        chart_kind: "hbar",
        map_level: null,
        unit: "Trámites únicos",
        time_field: null,
        entity_field: "entidad",
        entity_code_field: null,
        value_fields: ["tramites_unicos"],
        columns: [
          { name: "entidad", label: "Entidad", type: "string" },
          { name: "tramites_unicos", label: "Trámites únicos", type: "number" },
        ],
        rows: fortySevenRows,
        key_insights: ["Cobertura institucional abierta en Bolivia."],
        sources_summary: [{ producer: "AGETIC", periodicity: "P1M" }],
        sql_query: "SELECT entidad, tramites_unicos FROM tramites",
      },
    };

    vi.restoreAllMocks();
    vi.spyOn(globalThis, "fetch").mockImplementation(
      async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("bolivia_departamentos.json")) {
          return new Response(JSON.stringify(REAL_DEPARTAMENTOS_GEO), { status: 200 });
        }
        if (url.includes("bolivia_municipios.json")) {
          return new Response(JSON.stringify(REAL_MUNICIPIOS_GEO), { status: 200 });
        }
        for (const [slug, pack] of Object.entries(packsByBundle)) {
          if (url.includes(`views-${slug}.json`)) {
            return new Response(JSON.stringify(pack), { status: 200 });
          }
        }
        return new Response("Not Found", { status: 404 });
      }
    );

    // 1. Test 3-pill view: deselecting "wms" keeps "wfs" and "wfs,wms" pressed and uses `~`
    const host = await mountWithRouter(
      "/paquetes/geobolivia-geoserver/views/capas_geobolivia",
      <Routes>
        <Route
          path="/paquetes/:bundleSlug/views/*"
          element={<GraficaDetailPage catalog={catalog} />}
        />
      </Routes>
    );

    const findPill = (exactLabel: string) =>
      Array.from(
        host.querySelectorAll('[role="tabpanel"]:not([hidden]) button')
      ).find((b) => (b.textContent || "").trim() === exactLabel) as HTMLButtonElement;

    expect(findPill("wfs").getAttribute("aria-pressed")).toBe("true");
    expect(findPill("wms").getAttribute("aria-pressed")).toBe("true");
    expect(findPill("wfs,wms").getAttribute("aria-pressed")).toBe("true");

    await act(async () => {
      findPill("wms").click();
    });
    expect(findPill("wms").getAttribute("aria-pressed")).toBe("false");
    expect(findPill("wfs").getAttribute("aria-pressed")).toBe("true");
    expect(findPill("wfs,wms").getAttribute("aria-pressed")).toBe("true");
    expect(decodeURIComponent(currentProbeUrl(host))).toContain(
      "entities=wfs~wfs,wms"
    );

    // Deselecting "wfs" leaves ONLY "wfs,wms" selected (`?entities=wfs%2Cwms`)
    await act(async () => {
      findPill("wfs").click();
    });
    expect(findPill("wfs").getAttribute("aria-pressed")).toBe("false");
    expect(findPill("wms").getAttribute("aria-pressed")).toBe("false");
    expect(findPill("wfs,wms").getAttribute("aria-pressed")).toBe("true");
    expect(currentProbeUrl(host)).toContain("entities=wfs%2Cwms");

    // 2. Test 47-institution <details> checkbox filter
    await act(async () => {
      activeRoot?.unmount();
      activeRoot = null;
    });
    activeHost?.remove();
    activeHost = null;

    const host47 = await mountWithRouter(
      "/paquetes/tramites-bo/views/actividad_tramites_por_entidad",
      <Routes>
        <Route
          path="/paquetes/:bundleSlug/views/*"
          element={<GraficaDetailPage catalog={catalog} />}
        />
      </Routes>
    );

    const summaryEl = host47.querySelector("details summary")!;
    expect(summaryEl.textContent).toContain("todas las 47");

    const findCheckbox = (instLabel: string): HTMLInputElement => {
      const lbl = Array.from(host47.querySelectorAll("details label")).find(
        (el) => (el.textContent || "").trim() === instLabel
      );
      expect(lbl).toBeDefined();
      return lbl!.querySelector('input[type="checkbox"]') as HTMLInputElement;
    };

    expect(findCheckbox("Universidad Mayor de San Andrés").checked).toBe(true);
    expect(findCheckbox(usfx).checked).toBe(true);
    expect(findCheckbox(minTrabajo).checked).toBe(true);

    // Unchecking 1 institution leaves 46 of 47 selected (both USFX and Min. Trabajo stay checked!)
    await act(async () => {
      findCheckbox("Universidad Mayor de San Andrés").click();
    });
    expect(summaryEl.textContent).toContain("46 de 47 seleccionadas");
    expect(findCheckbox("Universidad Mayor de San Andrés").checked).toBe(false);
    expect(findCheckbox(usfx).checked).toBe(true);
    expect(findCheckbox(minTrabajo).checked).toBe(true);
    expect(decodeURIComponent(currentProbeUrl(host47))).toContain("~");

    // Unchecking and re-checking USFX directly works cleanly in both directions
    await act(async () => {
      findCheckbox(usfx).click();
    });
    expect(summaryEl.textContent).toContain("45 de 47 seleccionadas");
    expect(findCheckbox(usfx).checked).toBe(false);

    await act(async () => {
      findCheckbox(usfx).click();
    });
    expect(summaryEl.textContent).toContain("46 de 47 seleccionadas");
    expect(findCheckbox(usfx).checked).toBe(true);
  }, 20_000);

  it("navigates live across departamento -> null -> municipio -> null -> departamento OWID views in a single MemoryRouter with 0 hook errors and clean state resets", async () => {
    const { catalog } = buildOwidTestFixtures();

    // Add two `map_level: null` views inside `ine-dpa` so sibling related-view `<Link>`s span all 3 map_levels
    catalog.nodes.push(
      makeNode({
        node_key: "ine-dpa:views/cruce_elecciones_provincias",
        bundle_slug: "ine-dpa",
        concept_id: "views/cruce_elecciones_provincias",
        rel_path: "views/cruce_elecciones_provincias.md",
        title: "Participación electoral por provincia en Bolivia",
        summary: "Cobertura provincial agregada sin coroplético municipal.",
        okf_type: "View",
      }),
      makeNode({
        node_key: "ine-dpa:views/evolucion_nacidos_vivos_snis",
        bundle_slug: "ine-dpa",
        concept_id: "views/evolucion_nacidos_vivos_snis",
        rel_path: "views/evolucion_nacidos_vivos_snis.md",
        title: "Evolución nacional de nacidos vivos registrados",
        summary: "Serie histórica nacional por modalidad de atención.",
        okf_type: "View",
      })
    );

    const consoleErrors: unknown[][] = [];
    const errSpy = vi.spyOn(console, "error").mockImplementation((...args) => {
      consoleErrors.push(args);
    });

    try {
      // Step 1: Start on `departamento` view (`?tab=mapa`)
      const host = await mountWithRouter(
        "/paquetes/ine-dpa/views/feminicidios_departamentos_organo_judicial?tab=mapa",
        <Routes>
          <Route
            path="/paquetes/:bundleSlug/views/*"
            element={<GraficaDetailPage catalog={catalog} />}
          />
        </Routes>
      );

      const clickRelatedViewLink = async (hrefSuffix: string) => {
        const link = Array.from(host.querySelectorAll("a")).find((a) =>
          (a.getAttribute("href") || "").endsWith(hrefSuffix)
        ) as HTMLAnchorElement | undefined;
        expect(link).toBeDefined();
        await act(async () => {
          link!.dispatchEvent(
            new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 })
          );
        });
        await act(async () => {
          await Promise.resolve();
          await Promise.resolve();
        });
      };

      const clickTab = async (tabIdx: number) => {
        const tabs = Array.from(
          host.querySelector('[role="tablist"]')!.querySelectorAll('[role="tab"]')
        ) as HTMLButtonElement[];
        await act(async () => {
          tabs[tabIdx].click();
        });
        await act(async () => {
          await Promise.resolve();
          await Promise.resolve();
        });
      };

      expect(host.querySelector("h1")?.textContent).toBe(
        "Causas penales departamentales registradas"
      );
      expect(
        host
          .querySelector('[role="tabpanel"]:not([hidden])')!
          .querySelectorAll("svg path[data-code]").length
      ).toBe(9);

      // Step 2: `departamento` -> `null` (`cruce_elecciones_provincias`, payload hydrated!)
      await clickRelatedViewLink(
        "/paquetes/ine-dpa/views/cruce_elecciones_provincias"
      );
      expect(host.querySelector("h1")?.textContent).toBe(
        "Participación electoral por provincia en Bolivia"
      );
      expect(host.textContent).toContain(
        "Concentración metropolitana en Murillo y Andrés Ibáñez."
      );
      await clickTab(1); // Mapa tab
      expect(
        host.querySelector('[role="tabpanel"]:not([hidden])')?.textContent
      ).toMatch(/nacional sin desagregación coroplética/i);

      // Step 3: `null` -> `municipio` (`nacidos_vivos_municipios_snis`)
      await clickRelatedViewLink(
        "/paquetes/ine-dpa/views/nacidos_vivos_municipios_snis"
      );
      expect(host.querySelector("h1")?.textContent).toBe(
        "Nacidos vivos registrados por municipio"
      );
      await clickTab(1); // Mapa tab -> all 343 municipality polygons
      const muniPanel = host.querySelector('[role="tabpanel"]:not([hidden])')!;
      expect(muniPanel.querySelectorAll("svg path[data-code]").length).toBe(343);
      expect(muniPanel.querySelectorAll("svg circle").length).toBe(0);

      // Step 4: `municipio` -> `null` (`evolucion_nacidos_vivos_snis`, payload hydrated!)
      await clickRelatedViewLink(
        "/paquetes/ine-dpa/views/evolucion_nacidos_vivos_snis"
      );
      expect(host.querySelector("h1")?.textContent).toBe(
        "Evolución nacional de nacidos vivos registrados"
      );
      expect(host.textContent).toContain(
        "Atención institucional mayoritaria a escala nacional."
      );
      await clickTab(1); // Mapa tab -> national notice
      expect(
        host.querySelector('[role="tabpanel"]:not([hidden])')?.textContent
      ).toMatch(/nacional sin desagregación coroplética/i);

      // Step 5: `null` -> `departamento` (`mapa_departamentos`)
      await clickRelatedViewLink("/paquetes/ine-dpa/views/mapa_departamentos");
      expect(host.querySelector("h1")?.textContent).toBe(
        "Población censal por departamento en Bolivia"
      );
      await clickTab(1); // Mapa tab -> all 9 department polygons
      const deptPanel = host.querySelector('[role="tabpanel"]:not([hidden])')!;
      expect(deptPanel.querySelectorAll("svg path[data-code]").length).toBe(9);
      expect(deptPanel.querySelectorAll("svg circle").length).toBe(0);

      expect(consoleErrors).toEqual([]);
    } finally {
      errSpy.mockRestore();
    }
  }, 20_000);

  it("unchecks and re-checks case- and accent-colliding CNDC checkboxes (SANTA CRUZ, LA PAZ, Potosí) on GraficaDetailPage without collateral deselection and narrows Filtered CSV", async () => {
    const { catalog, packsByBundle } = buildOwidTestFixtures();

    const realDespachoPack = JSON.parse(
      fs.readFileSync(
        path.join(PUBLIC_DIR, "packs/views-despacho-carga.json"),
        "utf-8"
      )
    ) as OwidPrecomputedViewPack;

    catalog.bundles.push(
      makeBundle({
        bundle_slug: "despacho-carga",
        title: "Despacho de Carga y Operación Eléctrica Nacional (CNDC)",
      })
    );
    catalog.nodes.push(
      makeNode({
        node_key: "despacho-carga:views/eventos_electricos",
        bundle_slug: "despacho-carga",
        concept_id: "views/eventos_electricos",
        rel_path: "views/eventos_electricos.md",
        title: "Potencia Desconectada por Área Eléctrica (CNDC)",
        okf_type: "View",
      })
    );
    packsByBundle["despacho-carga"] = realDespachoPack;

    vi.restoreAllMocks();
    vi.spyOn(globalThis, "fetch").mockImplementation(
      async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("bolivia_departamentos.json")) {
          return new Response(JSON.stringify(REAL_DEPARTAMENTOS_GEO), { status: 200 });
        }
        if (url.includes("bolivia_municipios.json")) {
          return new Response(JSON.stringify(REAL_MUNICIPIOS_GEO), { status: 200 });
        }
        for (const [slug, pack] of Object.entries(packsByBundle)) {
          if (url.includes(`views-${slug}.json`)) {
            return new Response(JSON.stringify(pack), { status: 200 });
          }
        }
        return new Response("Not Found", { status: 404 });
      }
    );

    const host = await mountWithRouter(
      "/paquetes/despacho-carga/views/eventos_electricos",
      <Routes>
        <Route
          path="/paquetes/:bundleSlug/views/*"
          element={<GraficaDetailPage catalog={catalog} />}
        />
      </Routes>
    );

    const summaryEl = host.querySelector("details summary")!;
    expect(summaryEl.textContent).toContain("todas las 26");

    const findCheckbox = (areaLabel: string): HTMLInputElement => {
      const lbl = Array.from(host.querySelectorAll("details label")).find(
        (el) => (el.textContent || "").trim() === areaLabel
      );
      expect(lbl).toBeDefined();
      return lbl!.querySelector('input[type="checkbox"]') as HTMLInputElement;
    };

    expect(findCheckbox("SANTA CRUZ").checked).toBe(true);
    expect(findCheckbox("Santa Cruz").checked).toBe(true);
    expect(findCheckbox("Santa cruz").checked).toBe(true);
    expect(findCheckbox("LA PAZ").checked).toBe(true);
    expect(findCheckbox("La Paz").checked).toBe(true);
    expect(findCheckbox("POTOSI").checked).toBe(true);
    expect(findCheckbox("Potosí").checked).toBe(true);
    expect(findCheckbox("Potosi").checked).toBe(true);

    // 1. Clicking "SANTA CRUZ" unchecks ONLY "SANTA CRUZ" while keeping "Santa Cruz" and "Santa cruz" checked
    await act(async () => {
      findCheckbox("SANTA CRUZ").click();
    });
    expect(summaryEl.textContent).toContain("25 de 26 seleccionadas");
    expect(findCheckbox("SANTA CRUZ").checked).toBe(false);
    expect(findCheckbox("Santa Cruz").checked).toBe(true);
    expect(findCheckbox("Santa cruz").checked).toBe(true);

    // Verify Filtered CSV row count narrows to 25 < 26 on `Descargar` tab
    const tabs = Array.from(
      host.querySelector('[role="tablist"]')!.querySelectorAll('[role="tab"]')
    ) as HTMLButtonElement[];
    await act(async () => {
      tabs[4].click();
    });
    const downloadPanel = host.querySelector('[role="tabpanel"]:not([hidden])')!;
    expect(downloadPanel.textContent).toContain("25 filas");
    expect(downloadPanel.textContent).toContain("26 filas");

    // 2. Switch back to `Gráfico` and uncheck "LA PAZ" (24/26) and "Potosí" (23/26)
    await act(async () => {
      tabs[0].click();
    });
    await act(async () => {
      findCheckbox("LA PAZ").click();
    });
    expect(summaryEl.textContent).toContain("24 de 26 seleccionadas");
    expect(findCheckbox("LA PAZ").checked).toBe(false);
    expect(findCheckbox("La Paz").checked).toBe(true);

    await act(async () => {
      findCheckbox("Potosí").click();
    });
    expect(summaryEl.textContent).toContain("23 de 26 seleccionadas");
    expect(findCheckbox("Potosí").checked).toBe(false);
    expect(findCheckbox("POTOSI").checked).toBe(true);
    expect(findCheckbox("Potosi").checked).toBe(true);

    // 3. Re-checking all 3 restores all 26 entities and clears `?entities=`
    await act(async () => {
      findCheckbox("Potosí").click();
    });
    await act(async () => {
      findCheckbox("LA PAZ").click();
    });
    await act(async () => {
      findCheckbox("SANTA CRUZ").click();
    });
    expect(summaryEl.textContent).toContain("todas las 26");
    expect(findCheckbox("SANTA CRUZ").checked).toBe(true);
    expect(findCheckbox("LA PAZ").checked).toBe(true);
    expect(findCheckbox("Potosí").checked).toBe(true);
    expect(currentProbeUrl(host)).not.toContain("entities=");
  }, 20_000);
});
