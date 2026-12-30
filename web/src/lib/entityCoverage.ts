import type {
  AttributionsIndex,
  BundleSummaryRow,
  CatalogNodeRow,
  CoverageMode,
  JoinGraph,
  JoinGraphClassification,
  JoinGraphClassificationDataset,
  JoinGraphClassificationView,
  JoinGraphConcept,
  JoinGraphPair,
  SharedEntityRecord,
  ViewPreviewBundle,
  ViewPreviewItem,
} from "../types/catalog";
import { describeJoinModeEs, scrubLayer1TextEs } from "./humanLabels";
import {
  buildCanonicalNodePath,
  buildCanonicalNodePathFromKey,
  buildSharedEntityPath,
} from "./routing";
import { foldSpanish } from "./searchEngine";
import type { SharedConceptOption } from "./semanticJoins";

export interface EntityClassificationSummary {
  key: string;
  title: string;
  shortLabel: string;
  bundleSlug: string;
  conceptCount: number;
  datasetCount: number;
  viewCount: number;
}

export interface ConceptDatasetCoverage {
  node_key: string;
  bundle_slug: string;
  title: string;
  okf_type: string;
  field_name: string;
  resource_name: string | null;
  predicate: string;
  mode: string;
  crosswalk_node_key: string | null;
  coverage_mode: CoverageMode;
  observed_rows: number | null;
}

export interface ConceptSituationCounts {
  observedDatasets: number;
  declaredDatasets: number;
  totalDatasets: number;
  totalObservedRows: number;
  totalViews: number;
  crossDatasetViews: number;
}

export interface ConceptSituation {
  classificationKey: string;
  classificationTitle: string;
  classificationShortLabel: string;
  concept: JoinGraphConcept;
  datasets: ConceptDatasetCoverage[];
  views: JoinGraphClassificationView[];
  counts: ConceptSituationCounts;
  datasetPresenceByNodeKey: Map<string, ConceptDatasetCoverage>;
  matchingNodeKeys: Set<string>;
}

export interface ViewClassificationBadge {
  classificationKey: string;
  shortLabel: string;
  isCrossDataset: boolean;
  sourceNodeKeys: string[];
}

const CLASSIFICATION_PRIORITY: Record<string, number> = {
  "ine-dpa:municipios": 1,
  "ine-dpa:departamentos": 2,
  "ine-dpa:provincias": 3,
  "datos-gob-bo:classifications/entidades_publicas": 4,
  "dolares:classifications/monedas": 5,
  "anh-dispatch-reports:classifications/combustibles": 6,
};

export function shortClassificationLabel(clsKey: string, title?: string): string {
  const k = clsKey.toLowerCase();
  if (k.endsWith(":municipios") || k.endsWith("/municipios")) return "Municipios";
  if (k.endsWith(":departamentos") || k.endsWith("/departamentos")) return "Departamentos";
  if (k.endsWith(":provincias") || k.endsWith("/provincias")) return "Provincias";
  if (k.endsWith("/entidades_publicas") || k.endsWith(":entidades_publicas")) {
    return "Entidades públicas";
  }
  if (k.endsWith("/monedas") || k.endsWith(":monedas")) return "Monedas";
  if (k.endsWith("/combustibles") || k.endsWith(":combustibles")) return "Combustibles";
  if (title) {
    const cleaned = title.replace(/\s*\([^)]*\)\s*/g, "").trim();
    if (cleaned.length > 0 && cleaned.length <= 36) return cleaned;
    return cleaned.slice(0, 34).trimEnd() + "…";
  }
  const suffix = clsKey.split(/[:/]/).pop() || clsKey;
  return suffix.charAt(0).toUpperCase() + suffix.slice(1);
}

function deriveFallbackDatasetsFromPairs(
  joinGraph: JoinGraph,
  clsKey: string
): JoinGraphClassificationDataset[] {
  const byKey = new Map<string, JoinGraphClassificationDataset>();
  for (const p of joinGraph.pairs || []) {
    if (p.classification !== clsKey) continue;
    if (!byKey.has(p.source_node_key)) {
      byKey.set(p.source_node_key, {
        node_key: p.source_node_key,
        bundle_slug: p.source_node_key.split(":")[0] || "",
        title: p.source_node_key,
        okf_type: "Dataset",
        field_name: p.source_field || "",
        resource_name: null,
        predicate: p.mode === "exact" ? "skos:exactMatch" : "skos:closeMatch",
        mode: p.mode,
        crosswalk_node_key: p.left_crosswalk_node_key ?? null,
        coverage_mode: "declared",
      });
    }
    if (!byKey.has(p.target_node_key)) {
      byKey.set(p.target_node_key, {
        node_key: p.target_node_key,
        bundle_slug: p.target_node_key.split(":")[0] || "",
        title: p.target_title || p.target_node_key,
        okf_type: "Dataset",
        field_name: p.target_field || "",
        resource_name: null,
        predicate: p.mode === "exact" ? "skos:exactMatch" : "skos:closeMatch",
        mode: p.mode,
        crosswalk_node_key: p.right_crosswalk_node_key ?? null,
        coverage_mode: "declared",
      });
    }
  }
  return Array.from(byKey.values());
}

function getOwnClassification(
  joinGraph: JoinGraph | null | undefined,
  clsKey: string
): JoinGraphClassification | undefined {
  const map = joinGraph?.classifications;
  if (!map || typeof clsKey !== "string" || !Object.hasOwn(map, clsKey)) {
    return undefined;
  }
  return map[clsKey];
}

export function getClassificationDatasets(
  joinGraph: JoinGraph | null,
  clsKey: string
): JoinGraphClassificationDataset[] {
  const cls = getOwnClassification(joinGraph, clsKey);
  if (!cls || !joinGraph) return [];
  if (Array.isArray(cls.datasets) && cls.datasets.length > 0) {
    return cls.datasets;
  }
  return deriveFallbackDatasetsFromPairs(joinGraph, clsKey);
}

export function getClassificationViews(
  joinGraph: JoinGraph | null,
  clsKey: string
): JoinGraphClassificationView[] {
  const cls = getOwnClassification(joinGraph, clsKey);
  if (!cls) return [];
  return Array.isArray(cls.views) ? cls.views : [];
}

export function listEntityClassifications(
  joinGraph: JoinGraph | null
): EntityClassificationSummary[] {
  if (!joinGraph?.classifications) return [];
  const items: EntityClassificationSummary[] = Object.entries(joinGraph.classifications)
    .filter(([, cls]) => Array.isArray(cls.concepts) && cls.concepts.length > 0)
    .map(([key, cls]) => {
      const datasets = getClassificationDatasets(joinGraph, key);
      const views = getClassificationViews(joinGraph, key);
      return {
        key,
        title: cls.title || key,
        shortLabel: shortClassificationLabel(key, cls.title),
        bundleSlug: cls.bundle_slug || key.split(":")[0] || "",
        conceptCount: cls.concepts.length,
        datasetCount: datasets.length,
        viewCount: views.length,
      };
    });

  items.sort((a, b) => {
    const pa = Object.hasOwn(CLASSIFICATION_PRIORITY, a.key)
      ? CLASSIFICATION_PRIORITY[a.key]
      : 99;
    const pb = Object.hasOwn(CLASSIFICATION_PRIORITY, b.key)
      ? CLASSIFICATION_PRIORITY[b.key]
      : 99;
    if (pa !== pb) return pa - pb;
    if (a.datasetCount !== b.datasetCount) return b.datasetCount - a.datasetCount;
    return a.shortLabel.localeCompare(b.shortLabel);
  });

  return items;
}

function normalizeConceptCodeForMatch(clsKey: string, code: string): string {
  const clean = code.trim().toUpperCase();
  if (/^\d+$/.test(clean)) {
    if (clsKey.endsWith(":departamentos")) return clean.padStart(2, "0");
    if (clsKey.endsWith(":provincias")) return clean.padStart(4, "0");
    if (clsKey.endsWith(":municipios")) return clean.padStart(6, "0");
  }
  return clean;
}

export function findConceptByCodeOrQuery(
  joinGraph: JoinGraph | null,
  clsKey: string,
  codeOrQuery: string
): JoinGraphConcept | null {
  const cls = getOwnClassification(joinGraph, clsKey);
  if (!cls || !Array.isArray(cls.concepts) || !codeOrQuery.trim()) return null;

  const targetCode = normalizeConceptCodeForMatch(clsKey, codeOrQuery);
  const exactCode = cls.concepts.find(
    (c) => normalizeConceptCodeForMatch(clsKey, c.code) === targetCode
  );
  if (exactCode) return exactCode;

  const folded = foldSpanish(codeOrQuery.trim());
  const exactName = cls.concepts.find(
    (c) =>
      foldSpanish(c.canonical_name) === folded ||
      foldSpanish(c.label) === folded ||
      (c.aliases || []).some((al) => foldSpanish(al) === folded)
  );
  return exactName || null;
}

export function searchConceptsInClassification(
  joinGraph: JoinGraph | null,
  clsKey: string,
  query: string,
  limit = 60
): JoinGraphConcept[] {
  const cls = getOwnClassification(joinGraph, clsKey);
  if (!cls || !Array.isArray(cls.concepts)) return [];

  const clean = query.trim();
  if (!clean) {
    return [...cls.concepts]
      .sort((a, b) => {
        const aObs = a.coverage?.observed_datasets ?? 0;
        const bObs = b.coverage?.observed_datasets ?? 0;
        if (aObs !== bObs) return bObs - aObs;
        const aRows = a.coverage?.total_observed_rows ?? 0;
        const bRows = b.coverage?.total_observed_rows ?? 0;
        if (aRows !== bRows) return bRows - aRows;
        const aTot = a.coverage?.total_datasets ?? a.present_in?.length ?? 0;
        const bTot = b.coverage?.total_datasets ?? b.present_in?.length ?? 0;
        if (aTot !== bTot) return bTot - aTot;
        return a.canonical_name.localeCompare(b.canonical_name);
      })
      .slice(0, limit);
  }

  const needle = foldSpanish(clean);
  const scored: Array<{ concept: JoinGraphConcept; score: number }> = [];

  for (const c of cls.concepts) {
    const codeFolded = foldSpanish(c.code);
    const nameFolded = foldSpanish(c.canonical_name);
    const labelFolded = foldSpanish(c.label);
    const aliasesFolded = (c.aliases || []).map((al) => foldSpanish(al));

    let score = 0;
    if (codeFolded === needle || nameFolded === needle || labelFolded === needle) {
      score = 100;
    } else if (aliasesFolded.some((al) => al === needle)) {
      score = 92;
    } else if (nameFolded.startsWith(needle) || codeFolded.startsWith(needle)) {
      score = 80;
    } else if (labelFolded.startsWith(needle) || aliasesFolded.some((al) => al.startsWith(needle))) {
      score = 70;
    } else if (
      nameFolded.includes(needle) ||
      labelFolded.includes(needle) ||
      codeFolded.includes(needle) ||
      aliasesFolded.some((al) => al.includes(needle))
    ) {
      score = 50;
    }

    if (score > 0) {
      const obsBoost = Math.min((c.coverage?.observed_datasets ?? 0) * 1.5, 9);
      scored.push({ concept: c, score: score + obsBoost });
    }
  }

  scored.sort((a, b) => {
    if (a.score !== b.score) return b.score - a.score;
    return a.concept.canonical_name.localeCompare(b.concept.canonical_name);
  });

  return scored.slice(0, limit).map((x) => x.concept);
}

export function getConceptSituation(
  joinGraph: JoinGraph | null,
  clsKey: string,
  conceptCode: string
): ConceptSituation | null {
  const cls = getOwnClassification(joinGraph, clsKey);
  if (!cls) return null;
  const concept = findConceptByCodeOrQuery(joinGraph, clsKey, conceptCode);
  if (!concept) return null;

  const clsDatasets = getClassificationDatasets(joinGraph, clsKey);
  const clsDatasetByKey = new Map(clsDatasets.map((d) => [d.node_key, d]));

  const datasets: ConceptDatasetCoverage[] = [];
  if (Array.isArray(concept.present_in)) {
    const seen = new Set<string>();
    for (const p of concept.present_in) {
      if (!p.node_key || seen.has(p.node_key)) continue;
      seen.add(p.node_key);
      const meta = clsDatasetByKey.get(p.node_key);
      datasets.push({
        node_key: p.node_key,
        bundle_slug: p.bundle_slug || meta?.bundle_slug || p.node_key.split(":")[0] || "",
        title: p.title || meta?.title || p.node_key,
        okf_type: meta?.okf_type || "Dataset",
        field_name: p.field_name || meta?.field_name || "",
        resource_name: meta?.resource_name ?? null,
        predicate: meta?.predicate || "skos:closeMatch",
        mode: meta?.mode || "exact",
        crosswalk_node_key: meta?.crosswalk_node_key ?? null,
        coverage_mode: p.coverage_mode === "observed" ? "observed" : "declared",
        observed_rows:
          typeof p.observed_rows === "number" && Number.isFinite(p.observed_rows)
            ? p.observed_rows
            : null,
      });
    }
  } else {
    // Graceful fallback for legacy join_graph.json without per-concept present_in
    for (const d of clsDatasets) {
      datasets.push({
        node_key: d.node_key,
        bundle_slug: d.bundle_slug,
        title: d.title,
        okf_type: d.okf_type || "Dataset",
        field_name: d.field_name || "",
        resource_name: d.resource_name ?? null,
        predicate: d.predicate || "skos:closeMatch",
        mode: d.mode || "exact",
        crosswalk_node_key: d.crosswalk_node_key ?? null,
        coverage_mode: d.coverage_mode === "observed" ? "observed" : "declared",
        observed_rows: null,
      });
    }
  }

  datasets.sort((a, b) => {
    if (a.coverage_mode !== b.coverage_mode) {
      return a.coverage_mode === "observed" ? -1 : 1;
    }
    const ar = a.observed_rows ?? -1;
    const br = b.observed_rows ?? -1;
    if (ar !== br) return br - ar;
    return a.title.localeCompare(b.title);
  });

  const allClsViews = getClassificationViews(joinGraph, clsKey);
  const viewByKey = new Map(allClsViews.map((v) => [v.node_key, v]));
  const presentKeys = new Set(datasets.map((d) => d.node_key));

  let views: JoinGraphClassificationView[] = [];
  if (Array.isArray(concept.view_node_keys)) {
    const seenV = new Set<string>();
    for (const vk of concept.view_node_keys) {
      if (seenV.has(vk)) continue;
      seenV.add(vk);
      const v = viewByKey.get(vk);
      if (v) {
        views.push(v);
      } else {
        views.push({
          node_key: vk,
          bundle_slug: vk.split(":")[0] || "",
          title: vk,
          source_node_keys: [],
          is_cross_dataset: false,
        });
      }
    }
  } else {
    views = allClsViews.filter(
      (v) =>
        v.source_node_keys.length === 0 ||
        v.source_node_keys.some((src) => presentKeys.has(src))
    );
  }

  views.sort((a, b) => {
    const aCross = Boolean(a.is_cross_dataset || (a.source_node_keys?.length ?? 0) > 1);
    const bCross = Boolean(b.is_cross_dataset || (b.source_node_keys?.length ?? 0) > 1);
    if (aCross !== bCross) return aCross ? -1 : 1;
    return a.title.localeCompare(b.title);
  });

  const observedDatasets = datasets.filter((d) => d.coverage_mode === "observed").length;
  const declaredDatasets = datasets.filter((d) => d.coverage_mode === "declared").length;
  const totalObservedRows = datasets.reduce((acc, d) => acc + (d.observed_rows ?? 0), 0);
  const crossDatasetViews = views.filter(
    (v) => Boolean(v.is_cross_dataset || (v.source_node_keys?.length ?? 0) > 1)
  ).length;

  const datasetPresenceByNodeKey = new Map(datasets.map((d) => [d.node_key, d]));
  const matchingNodeKeys = new Set<string>();
  for (const d of datasets) matchingNodeKeys.add(d.node_key);
  for (const v of views) matchingNodeKeys.add(v.node_key);

  return {
    classificationKey: clsKey,
    classificationTitle: cls.title || clsKey,
    classificationShortLabel: shortClassificationLabel(clsKey, cls.title),
    concept,
    datasets,
    views,
    counts: {
      observedDatasets,
      declaredDatasets,
      totalDatasets: datasets.length,
      totalObservedRows:
        typeof concept.coverage?.total_observed_rows === "number"
          ? concept.coverage.total_observed_rows
          : totalObservedRows,
      totalViews: views.length,
      crossDatasetViews,
    },
    datasetPresenceByNodeKey,
    matchingNodeKeys,
  };
}

export function getClassificationMatchingNodeKeys(
  joinGraph: JoinGraph | null,
  clsKey: string,
  conceptCode?: string
): Set<string> {
  if (!joinGraph || !clsKey) return new Set();
  if (conceptCode) {
    const situation = getConceptSituation(joinGraph, clsKey, conceptCode);
    if (situation) return situation.matchingNodeKeys;
  }
  const keys = new Set<string>();
  if (getOwnClassification(joinGraph, clsKey)) {
    keys.add(clsKey);
  }
  for (const d of getClassificationDatasets(joinGraph, clsKey)) {
    keys.add(d.node_key);
  }
  for (const v of getClassificationViews(joinGraph, clsKey)) {
    keys.add(v.node_key);
  }
  return keys;
}

export function getViewsForClassificationOrConcept(
  joinGraph: JoinGraph | null,
  clsKey: string,
  conceptCode?: string
): JoinGraphClassificationView[] {
  if (!joinGraph || !clsKey) return [];
  if (conceptCode) {
    const situation = getConceptSituation(joinGraph, clsKey, conceptCode);
    if (situation) return situation.views;
  }
  return getClassificationViews(joinGraph, clsKey);
}

export function getClassificationBadgesForView(
  joinGraph: JoinGraph | null,
  viewNodeKey: string
): ViewClassificationBadge[] {
  if (!joinGraph?.classifications) return [];
  const badges: ViewClassificationBadge[] = [];
  for (const [clsKey, cls] of Object.entries(joinGraph.classifications)) {
    const match = (cls.views || []).find((v) => v.node_key === viewNodeKey);
    if (match) {
      badges.push({
        classificationKey: clsKey,
        shortLabel: shortClassificationLabel(clsKey, cls.title),
        isCrossDataset: Boolean(match.is_cross_dataset || (match.source_node_keys?.length ?? 0) > 1),
        sourceNodeKeys: match.source_node_keys || [],
      });
    }
  }
  return badges;
}

export function getJoinPairsForConcept(
  joinGraph: JoinGraph | null,
  clsKey: string,
  conceptCode: string
): JoinGraphPair[] {
  if (!joinGraph?.pairs) return [];
  const situation = getConceptSituation(joinGraph, clsKey, conceptCode);
  if (!situation) return [];
  const presentKeys = new Set(situation.datasets.map((d) => d.node_key));
  const seen = new Set<string>();
  const out: JoinGraphPair[] = [];
  for (const p of joinGraph.pairs) {
    if (p.classification !== clsKey) continue;
    if (!presentKeys.has(p.source_node_key) || !presentKeys.has(p.target_node_key)) continue;
    const canonicalPair = [p.source_node_key, p.target_node_key].sort().join("::");
    if (seen.has(canonicalPair)) continue;
    seen.add(canonicalPair);
    out.push(p);
  }
  out.sort((a, b) => {
    if (a.strict_allowed !== b.strict_allowed) return a.strict_allowed ? -1 : 1;
    return a.source_node_key.localeCompare(b.source_node_key);
  });
  return out;
}

export function joinGraphConceptsToSharedOptions(
  joinGraph: JoinGraph | null,
  clsKey: string
): SharedConceptOption[] {
  const cls = getOwnClassification(joinGraph, clsKey);
  if (!cls || !Array.isArray(cls.concepts)) return [];
  return cls.concepts.map((c) => ({
    code: c.code,
    canonicalName: c.canonical_name,
    label: c.label,
    aliases: Array.isArray(c.aliases) ? c.aliases : [],
    classificationKey: clsKey,
  }));
}

// ============================================================================
// Milestone M4 Additive Cross-Bundle Shared Entity Helpers (F17)
// ============================================================================

export const DEPT_INE_TO_ISO_BO: Readonly<Record<string, string>> = {
  "01": "BO-H",
  "02": "BO-L",
  "03": "BO-C",
  "04": "BO-O",
  "05": "BO-P",
  "06": "BO-T",
  "07": "BO-S",
  "08": "BO-B",
  "09": "BO-N",
};

const ES_BO_COLLATOR = new Intl.Collator("es-BO", {
  numeric: true,
  sensitivity: "base",
});

export type EntityMatrixSortColumn = "title" | "bundle" | "mode" | "coverage";
export type EntityMatrixSortDirection = "ascending" | "descending";

export interface SharedEntityMatrixRow {
  node_key: string;
  bundle_slug: string;
  bundle_title: string;
  title: string;
  okf_type: string;
  field_name: string;
  mode: string;
  mode_label_es: string;
  coverage_mode: CoverageMode;
  observed_rows: number | null;
  canonical_path: string;
}

export interface SharedEntityOwidViewCard {
  node_key: string;
  bundle_slug: string;
  bundle_title: string;
  title: string;
  summary: string;
  canonical_path: string;
  entity_deep_link: string;
  preview?: ViewPreviewItem;
  is_exact_level_match: boolean;
  is_direct_concept_view: boolean;
  is_cross_dataset: boolean;
}

export interface DepartmentChildMunicipality {
  code: string;
  name: string;
  province_code?: string;
  province_name?: string;
  poblacion_2024?: number;
  route: string;
}

export interface CrossBundleEntityProfile {
  resolvedCode: string;
  datasets: SharedEntityMatrixRow[];
  chartViews: SharedEntityOwidViewCard[];
  childMunicipalities: DepartmentChildMunicipality[];
  publishedBundles: BundleSummaryRow[];
  counts: {
    observedDatasets: number;
    declaredDatasets: number;
    totalDatasets: number;
    totalObservedRows: number;
    distinctBundles: number;
    totalChartViews: number;
  };
}

export interface BuildCrossBundleEntityProfileArgs {
  classificationKey: string;
  entityCode: string;
  bootstrapEntity?: SharedEntityRecord | null;
  allBootstrapEntities?: readonly SharedEntityRecord[];
  situation?: ConceptSituation | null;
  joinGraph: JoinGraph | null;
  bundles: readonly BundleSummaryRow[];
  nodes: readonly CatalogNodeRow[];
  viewPreviews?: ViewPreviewBundle | null;
  attributionsIndex?: AttributionsIndex | null;
}

function describeMatrixJoinModeEs(mode: string): string {
  if (mode === "attributed_publisher") {
    return "Publicado por la institución";
  }
  return describeJoinModeEs(mode);
}

function matchesInstitutionAttributionName(
  attributionName: string,
  shortAcronyms: ReadonlySet<string>,
  longPhrases: readonly string[]
): boolean {
  const foldedAttr = foldSpanish(attributionName)
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  if (!foldedAttr) return false;

  const words = new Set(foldedAttr.split(/\s+/).filter(Boolean));
  for (const acr of shortAcronyms) {
    if (words.has(acr)) return true;
  }
  for (const phrase of longPhrases) {
    if (foldedAttr.includes(phrase)) return true;
  }
  return false;
}

export function getDepartmentChildMunicipalities(
  departmentCode: string,
  allBootstrapEntities?: readonly SharedEntityRecord[],
  joinGraph?: JoinGraph | null
): DepartmentChildMunicipality[] {
  const paddedDept = departmentCode.trim().padStart(2, "0");
  if (!/^\d{2}$/.test(paddedDept)) return [];

  const byCode = new Map<string, DepartmentChildMunicipality>();

  for (const ent of allBootstrapEntities || []) {
    if (
      ent.entity_kind === "municipio" &&
      (ent.parent_department_code === paddedDept || ent.code.startsWith(paddedDept))
    ) {
      byCode.set(ent.code, {
        code: ent.code,
        name: ent.name,
        province_code: ent.parent_province_code,
        province_name: ent.parent_province_name,
        poblacion_2024: ent.poblacion_2024,
        route: ent.route || buildSharedEntityPath("ine-dpa", "municipios", ent.code),
      });
    }
  }

  if (byCode.size === 0) {
    const muniCls = getOwnClassification(joinGraph, "ine-dpa:municipios");
    for (const c of Array.isArray(muniCls?.concepts) ? muniCls.concepts : []) {
      const code = c.code.trim().padStart(6, "0");
      if (code.startsWith(paddedDept) && !byCode.has(code)) {
        byCode.set(code, {
          code,
          name: c.label || c.canonical_name || code,
          route: buildSharedEntityPath("ine-dpa", "municipios", code),
        });
      }
    }
  }

  return Array.from(byCode.values()).sort((a, b) =>
    ES_BO_COLLATOR.compare(a.code, b.code)
  );
}

export function sortEntityCoverageMatrix(
  rows: readonly SharedEntityMatrixRow[],
  column: EntityMatrixSortColumn,
  direction: EntityMatrixSortDirection
): SharedEntityMatrixRow[] {
  const factor = direction === "ascending" ? 1 : -1;
  return [...rows].sort((a, b) => {
    if (column === "coverage") {
      const aTier = a.coverage_mode === "observed" ? 1 : 0;
      const bTier = b.coverage_mode === "observed" ? 1 : 0;
      if (aTier !== bTier) return factor * (aTier - bTier);
      const aRows = a.observed_rows ?? -1;
      const bRows = b.observed_rows ?? -1;
      if (aRows !== bRows) return factor * (aRows - bRows);
      return ES_BO_COLLATOR.compare(a.title, b.title);
    }
    if (column === "bundle") {
      const cmp = ES_BO_COLLATOR.compare(a.bundle_title, b.bundle_title);
      if (cmp !== 0) return factor * cmp;
      return ES_BO_COLLATOR.compare(a.title, b.title);
    }
    if (column === "mode") {
      const cmp = ES_BO_COLLATOR.compare(a.mode_label_es, b.mode_label_es);
      if (cmp !== 0) return factor * cmp;
      return ES_BO_COLLATOR.compare(a.title, b.title);
    }
    return factor * ES_BO_COLLATOR.compare(a.title, b.title);
  });
}

export function buildCrossBundleEntityProfile(
  args: BuildCrossBundleEntityProfileArgs
): CrossBundleEntityProfile {
  const {
    classificationKey,
    entityCode,
    bootstrapEntity,
    allBootstrapEntities,
    situation,
    joinGraph,
    bundles,
    nodes,
    viewPreviews,
    attributionsIndex,
  } = args;

  const resolvedCode =
    bootstrapEntity?.code ||
    situation?.concept.code ||
    normalizeConceptCodeForMatch(classificationKey, entityCode);

  const bundlesBySlug = new Map(bundles.map((b) => [b.bundle_slug, b]));
  const nodesByKey = new Map(nodes.map((n) => [n.node_key, n]));

  const datasetMap = new Map<string, ConceptDatasetCoverage>();
  const directViewKeys = new Set<string>();
  const crossViewKeys = new Set<string>();

  const mergeSituation = (sit: ConceptSituation | null | undefined) => {
    if (!sit) return;
    for (const ds of sit.datasets) {
      const existing = datasetMap.get(ds.node_key);
      if (!existing) {
        datasetMap.set(ds.node_key, { ...ds });
      } else {
        if (existing.coverage_mode !== "observed" && ds.coverage_mode === "observed") {
          existing.coverage_mode = "observed";
        }
        if (
          ds.observed_rows !== null &&
          (existing.observed_rows === null || ds.observed_rows > existing.observed_rows)
        ) {
          existing.observed_rows = ds.observed_rows;
        }
      }
    }
    for (const v of sit.views) {
      directViewKeys.add(v.node_key);
      if (v.is_cross_dataset || (v.source_node_keys?.length ?? 0) > 1) {
        crossViewKeys.add(v.node_key);
      }
    }
  };

  mergeSituation(situation);

  const isDepartment =
    classificationKey === "ine-dpa:departamentos" ||
    bootstrapEntity?.entity_kind === "departamento";
  const isMunicipality =
    classificationKey === "ine-dpa:municipios" ||
    bootstrapEntity?.entity_kind === "municipio";
  const isInstitution =
    classificationKey === "datos-gob-bo:classifications/entidades_publicas" ||
    bootstrapEntity?.entity_kind === "institucion";

  // 1. Merge sibling federated departmental / municipal classifications (incl. ISO BO-* on obscd)
  if (isDepartment && joinGraph?.classifications) {
    const paddedDept = resolvedCode.trim().padStart(2, "0");
    const intDept = String(Number(paddedDept));
    const isoBo = Object.hasOwn(DEPT_INE_TO_ISO_BO, paddedDept)
      ? DEPT_INE_TO_ISO_BO[paddedDept]
      : undefined;
    const candidateCodes = [paddedDept, intDept, isoBo].filter(
      (c): c is string => Boolean(c)
    );

    for (const otherClsKey of Object.keys(joinGraph.classifications)) {
      if (otherClsKey === classificationKey) continue;
      if (
        !/(?:^|[:/_])(?:departamentos|departamentos_ine_dpa|dim_territorios)(?:$|[_/])/i.test(
          otherClsKey
        )
      ) {
        continue;
      }
      for (const cand of candidateCodes) {
        const siblingSit = getConceptSituation(joinGraph, otherClsKey, cand);
        if (siblingSit && siblingSit.concept.code.toUpperCase() === cand.toUpperCase()) {
          mergeSituation(siblingSit);
          break;
        }
      }
    }
  } else if (isMunicipality && joinGraph?.classifications) {
    const paddedMuni = resolvedCode.trim().padStart(6, "0");
    for (const otherClsKey of Object.keys(joinGraph.classifications)) {
      if (otherClsKey === classificationKey) continue;
      if (!/(?:^|[:/_])municipios(?:$|[_/])/i.test(otherClsKey)) continue;
      const siblingSit = getConceptSituation(joinGraph, otherClsKey, paddedMuni);
      if (siblingSit) {
        mergeSituation(siblingSit);
      }
    }
  }

  // 2. Merge publisher/curator attributions for public source institutions (incl. SENAMHI, MEFP, CNDC, GeoBolivia)
  const publishedBundleSlugs = new Set<string>();
  const publishedBundles: BundleSummaryRow[] = [];

  if (isInstitution) {
    const rawCandidates = [
      resolvedCode,
      bootstrapEntity?.sigla,
      bootstrapEntity?.name,
      situation?.concept.canonical_name,
      situation?.concept.label,
      ...(bootstrapEntity?.aliases || []),
      ...(situation?.concept.aliases || []),
    ].filter((s): s is string => Boolean(s && s.trim()));

    const shortAcronyms = new Set<string>();
    const longPhrases: string[] = [];

    for (const raw of rawCandidates) {
      const cleaned = foldSpanish(raw)
        .replace(/[^a-z0-9]+/g, " ")
        .trim();
      if (!cleaned) continue;
      if (!cleaned.includes(" ") && cleaned.length >= 2 && cleaned.length <= 12) {
        shortAcronyms.add(cleaned);
      }
      if (cleaned.length >= 8) {
        longPhrases.push(cleaned);
      }
    }

    const byBundleMap = attributionsIndex?.by_bundle;
    for (const b of bundles) {
      const bundleAttrs =
        byBundleMap && Object.hasOwn(byBundleMap, b.bundle_slug)
          ? byBundleMap[b.bundle_slug]
          : [];
      if (
        bundleAttrs.some((a) =>
          matchesInstitutionAttributionName(a.name, shortAcronyms, longPhrases)
        )
      ) {
        publishedBundleSlugs.add(b.bundle_slug);
        publishedBundles.push(b);
      }
    }

    const byNodeMap = attributionsIndex?.by_node;
    for (const n of nodes) {
      if (n.okf_type !== "Dataset" && n.okf_type !== "Tabular Resource") {
        continue;
      }
      const nodeAttrEntry =
        byNodeMap && Object.hasOwn(byNodeMap, n.node_key)
          ? byNodeMap[n.node_key]
          : undefined;
      const nodeAttrs = nodeAttrEntry?.attributions || [];
      const matchesNode =
        publishedBundleSlugs.has(n.bundle_slug) ||
        nodeAttrs.some((a) =>
          matchesInstitutionAttributionName(a.name, shortAcronyms, longPhrases)
        );
      if (!matchesNode) continue;

      if (!publishedBundleSlugs.has(n.bundle_slug)) {
        const b = bundlesBySlug.get(n.bundle_slug);
        if (b) {
          publishedBundleSlugs.add(b.bundle_slug);
          publishedBundles.push(b);
        }
      }

      if (!datasetMap.has(n.node_key)) {
        datasetMap.set(n.node_key, {
          node_key: n.node_key,
          bundle_slug: n.bundle_slug,
          title: n.title,
          okf_type: n.okf_type,
          field_name: "",
          resource_name: null,
          predicate: "dct:publisher",
          mode: "attributed_publisher",
          crosswalk_node_key: null,
          coverage_mode: nodeAttrEntry?.has_observed_profile ? "observed" : "declared",
          observed_rows: null,
        });
      }
    }

    publishedBundles.sort((a, b) => ES_BO_COLLATOR.compare(a.title, b.title));
  }

  // 3. Build normalized matrix rows
  const rawMatrixRows: SharedEntityMatrixRow[] = [];
  for (const ds of datasetMap.values()) {
    const node = nodesByKey.get(ds.node_key);
    const bundleSlug = node?.bundle_slug || ds.bundle_slug || ds.node_key.split(":")[0] || "";
    const bundleObj = bundlesBySlug.get(bundleSlug);
    const canonicalPath = node
      ? buildCanonicalNodePath(node)
      : buildCanonicalNodePathFromKey(ds.node_key, nodesByKey) || "/catalogo";

    rawMatrixRows.push({
      node_key: ds.node_key,
      bundle_slug: bundleSlug,
      bundle_title: scrubLayer1TextEs(bundleObj?.title) || bundleSlug,
      title: scrubLayer1TextEs(node?.title || ds.title) || ds.node_key,
      okf_type: node?.okf_type || ds.okf_type || "Dataset",
      field_name: ds.field_name || "",
      mode: ds.mode || "exact",
      mode_label_es: describeMatrixJoinModeEs(ds.mode || "exact"),
      coverage_mode: ds.coverage_mode,
      observed_rows: ds.observed_rows,
      canonical_path: canonicalPath,
    });
  }

  const datasets = sortEntityCoverageMatrix(rawMatrixRows, "coverage", "descending");

  // 4. Resolve OWID precalculated views featuring this entity (exact map_level / classification sorted FIRST!)
  const candidateViewKeys = new Set<string>(directViewKeys);
  const previewMap = viewPreviews?.items || {};

  for (const [vk, preview] of Object.entries(previewMap)) {
    if (preview.status && preview.status !== "ready") continue;
    if (isDepartment) {
      if (
        preview.map_level === "departamento" ||
        preview.classification === "ine-dpa:departamentos"
      ) {
        candidateViewKeys.add(vk);
      }
    } else if (isMunicipality) {
      if (
        preview.map_level === "municipio" ||
        preview.classification === "ine-dpa:municipios"
      ) {
        candidateViewKeys.add(vk);
      }
    } else if (isInstitution) {
      if (
        preview.classification === classificationKey ||
        (preview.bundle_slug && publishedBundleSlugs.has(preview.bundle_slug)) ||
        (preview.source_bundle_slugs || []).some((s) => publishedBundleSlugs.has(s))
      ) {
        candidateViewKeys.add(vk);
      }
    } else if (preview.classification === classificationKey) {
      candidateViewKeys.add(vk);
    }
  }

  const chartViews: SharedEntityOwidViewCard[] = [];
  for (const vk of candidateViewKeys) {
    const viewNode = nodesByKey.get(vk);
    const preview = Object.hasOwn(previewMap, vk) ? previewMap[vk] : undefined;
    if (!viewNode && !preview) continue;

    const viewBundleSlug =
      viewNode?.bundle_slug || preview?.bundle_slug || vk.split(":")[0] || "";
    const viewBundle = bundlesBySlug.get(viewBundleSlug);
    const canonicalPath = viewNode
      ? buildCanonicalNodePath(viewNode)
      : preview?.view_path
        ? `/paquetes/${encodeURIComponent(viewBundleSlug)}/${preview.view_path.replace(/^\/+/, "")}`
        : buildCanonicalNodePathFromKey(vk, nodesByKey) || "/graficas";

    const isExactLevelMatch = Boolean(
      (isMunicipality &&
        (preview?.map_level === "municipio" ||
          preview?.classification === "ine-dpa:municipios")) ||
        (isDepartment &&
          (preview?.map_level === "departamento" ||
            preview?.classification === "ine-dpa:departamentos")) ||
        (!isMunicipality &&
          !isDepartment &&
          preview?.classification === classificationKey)
    );

    const isCross = Boolean(
      crossViewKeys.has(vk) ||
        (preview?.source_node_keys && preview.source_node_keys.length > 1) ||
        vk.includes("cruce_")
    );

    chartViews.push({
      node_key: vk,
      bundle_slug: viewBundleSlug,
      bundle_title: scrubLayer1TextEs(viewBundle?.title) || viewBundleSlug,
      title: scrubLayer1TextEs(viewNode?.title || preview?.y_title || vk),
      summary: scrubLayer1TextEs(viewNode?.summary || ""),
      canonical_path: canonicalPath,
      entity_deep_link: `${canonicalPath}?entities=${encodeURIComponent(resolvedCode)}`,
      preview,
      is_exact_level_match: isExactLevelMatch,
      is_direct_concept_view: directViewKeys.has(vk),
      is_cross_dataset: isCross,
    });
  }

  chartViews.sort((a, b) => {
    if (a.is_exact_level_match !== b.is_exact_level_match) {
      return a.is_exact_level_match ? -1 : 1;
    }
    if (a.is_direct_concept_view !== b.is_direct_concept_view) {
      return a.is_direct_concept_view ? -1 : 1;
    }
    if (a.is_cross_dataset !== b.is_cross_dataset) {
      return a.is_cross_dataset ? -1 : 1;
    }
    return ES_BO_COLLATOR.compare(a.title, b.title);
  });

  const childMunicipalities = isDepartment
    ? getDepartmentChildMunicipalities(resolvedCode, allBootstrapEntities, joinGraph)
    : [];

  const observedDatasets = datasets.filter((d) => d.coverage_mode === "observed").length;
  const declaredDatasets = datasets.filter((d) => d.coverage_mode === "declared").length;
  const totalObservedRows = datasets.reduce(
    (acc, d) => acc + (d.observed_rows ?? 0),
    0
  );
  const distinctBundles = new Set(datasets.map((d) => d.bundle_slug).filter(Boolean)).size;

  return {
    resolvedCode,
    datasets,
    chartViews,
    childMunicipalities,
    publishedBundles,
    counts: {
      observedDatasets,
      declaredDatasets,
      totalDatasets: datasets.length,
      totalObservedRows,
      distinctBundles,
      totalChartViews: chartViews.length,
    },
  };
}
