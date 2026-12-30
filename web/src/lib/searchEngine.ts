import MiniSearch from "minisearch";
import type {
  AttributionsIndex,
  BundleSummaryRow,
  CatalogNodeRow,
  CatalogVariableRow,
  DeclaredAttribution,
  EnvironmentDashboardEntry,
  JoinGraph,
  PreflightBundleResult,
  SharedEntityRecord,
} from "../types/catalog";
import {
  describeEntityTypeEs,
  describeLifecycleEs as humanDescribeLifecycleEs,
  describePeriodicityEs as humanDescribePeriodicityEs,
  scrubLayer1TextEs,
} from "./humanLabels";
import {
  buildBundlePath,
  buildCanonicalNodePath,
  buildSharedEntityPathFromClassificationKey,
} from "./routing";

export type SearchItemKind = "bundle" | "concept";
export type DriftBucket = "ok" | "unknown" | "drift";
export type LifecycleState = "live" | "snapshot" | "stale" | "archived" | "unspecified";
export type VariableDimension =
  | "classification"
  | "temporal"
  | "geo"
  | "numeric"
  | "categorical";

export interface UnifiedSearchDoc {
  id: string;
  kind: SearchItemKind;
  entity_type: string; // "Bundle" | okf_type ("Dataset", "View", "Classification", "Variable", etc.)
  bundle_slug: string;
  bundle_title: string;
  title: string;
  summary: string;
  tags: string[];
  aliases: string[];
  identifier_tokens_text: string;
  identifier_search_text: string;
  attributions: DeclaredAttribution[];
  author_names: string[];
  author_roles: string[];
  effective_tlp: string;
  access_tier_hint: string;
  access_rights: string;
  odkn_category: string;
  status: string;
  lifecycle_state: LifecycleState;
  periodicity: string | null;
  temporal_start: string | null;
  temporal_end: string | null;
  temporal_start_year: number | null;
  temporal_end_year: number | null;
  validation_status: "clean" | "warnings";
  freshness: "current" | "stale";
  drift_bucket: DriftBucket;
  trust_tier: string;
  has_observed_profile: boolean;
  has_preview: boolean;
  crypto_verified: boolean;
  allow_llm: boolean;
  has_odrl: boolean;
  has_contract: boolean;
  has_temporal: boolean;
  has_bbox: boolean;
  has_declared_attributions: boolean;
  has_classification: boolean;
  direct_l0: boolean;
  route: string;
  node?: CatalogNodeRow;
  bundle?: BundleSummaryRow;
}

export interface SearchFacets {
  entity_type: Record<string, number>;
  bundle_slug: Record<string, number>;
  access_tier_hint: Record<string, number>;
  access_rights: Record<string, number>;
  effective_tlp: Record<string, number>;
  authors: Record<string, number>;
  roles: Record<string, number>;
  lifecycle_state: Record<string, number>;
  periodicity: Record<string, number>;
  status: Record<string, number>;
  year_bounds: { min: number | null; max: number | null };
  validation_status: Record<string, number>;
  freshness: Record<string, number>;
  drift_bucket: Record<string, number>;
  trust_tier: Record<string, number>;
  declared_counts: {
    hasContract: number;
    hasTemporal: number;
    hasBbox: number;
    hasDeclaredAttributions: number;
    hasClassification: number;
    directL0: number;
  };
  observed_counts: {
    hasObservedProfile: number;
    hasPreview: number;
    cryptoVerified: number;
    allowLlm: number;
    hasOdrl: number;
  };
}

export interface SearchFilters {
  kind?: SearchItemKind;
  entityType?: string;
  bundleSlug?: string;
  tag?: string;
  accessTier?: string;
  accessRights?: string;
  tlp?: string;
  author?: string;
  role?: string;
  lifecycle?: string;
  periodicity?: string;
  status?: string;
  yearFrom?: number;
  yearTo?: number;
  validationStatus?: string;
  freshness?: string;
  driftBucket?: string;
  trustTier?: string;
  hasContract?: boolean;
  hasTemporal?: boolean;
  hasBbox?: boolean;
  hasDeclaredAttributions?: boolean;
  hasClassification?: boolean;
  directL0?: boolean;
  hasObservedProfile?: boolean;
  hasPreview?: boolean;
  cryptoVerified?: boolean;
  allowLlm?: boolean;
  hasOdrl?: boolean;
  allowedNodeKeys?: Set<string>;
}

export type OmniboxHitCategory =
  | "shared_entity"
  | "chart"
  | "dashboard"
  | "bundle"
  | "concept";

export interface OmniboxHit {
  id: string;
  category: OmniboxHitCategory;
  title: string;
  subtitle: string;
  route: string;
  packageLabel: string;
  typeLabelEs: string;
  badgeText: string;
  code?: string;
  matchedAlias?: string;
}

interface InternalOmniboxEntry {
  id: string;
  category: OmniboxHitCategory;
  title: string;
  titleFolded: string;
  subtitle: string;
  subtitleFolded: string;
  route: string;
  packageLabel: string;
  packageFolded: string;
  typeLabelEs: string;
  badgeText: string;
  code?: string;
  codeFolded: string;
  aliases: string[];
  aliasesFolded: string[];
  staticSearchTailFolded: string;
  searchBlobFolded: string;
  nodeKey?: string;
  priorityBoost: number;
}

export function foldSpanish(text: string): string {
  return String(text || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

export function splitPipe(pipe: string | null | undefined): string[] {
  if (!pipe) return [];
  return pipe
    .split("|")
    .map((s) => s.trim())
    .filter(Boolean);
}

export function extractNodeIdentifierSearchFields(
  node: Pick<CatalogNodeRow, "node_key" | "bundle_slug" | "concept_id" | "rel_path"> & {
    relative_path?: string | null;
  }
): { tokensText: string; searchTextFolded: string } {
  const tokenSet = new Set<string>();
  const phraseSet = new Set<string>();
  const rawCandidates = [
    node.concept_id,
    typeof node.rel_path === "string" ? node.rel_path.replace(/\.md$/i, "") : "",
    typeof node.relative_path === "string"
      ? node.relative_path.replace(/\.md$/i, "")
      : "",
    node.node_key,
    node.bundle_slug,
  ];

  for (const raw of rawCandidates) {
    if (!raw) continue;
    const trimmed = foldSpanish(String(raw).trim()).replace(/^\/+|\/+$/g, "");
    if (!trimmed) continue;
    phraseSet.add(trimmed);
    const leaf = trimmed.split(/[/:]+/).filter(Boolean).pop();
    if (leaf) phraseSet.add(leaf);
    for (const part of trimmed.split(/[\/_:\-\s.]+/)) {
      const tok = part.trim();
      if (tok) tokenSet.add(tok);
    }
  }

  const tokensText = Array.from(tokenSet).join(" ");
  const searchTextFolded = `${Array.from(phraseSet).join(" ")} ${tokensText}`.trim();
  return { tokensText, searchTextFolded };
}

export function humanizeIdentifierFallbackEs(raw: string | null | undefined): string {
  const leaf =
    String(raw || "")
      .replace(/\.md$/i, "")
      .split(/[/:]+/)
      .filter(Boolean)
      .pop() || "";
  const preScrubbed = scrubLayer1TextEs(
    leaf.replace(
      /(?:^|[_-])(drift_status|schema_drift|trust_tier|okf_type|bundle_slug|node_key|overview_markdown|is_stale|fue_reparado|esquema_taxonomico)(?=[_-]|$)/gi,
      (_m, token: string) => ` ${scrubLayer1TextEs(token)} `
    )
  );
  const spaced = preScrubbed.replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim();
  const scrubbed = scrubLayer1TextEs(spaced).trim();
  if (!scrubbed) return "Recurso";
  return scrubbed.charAt(0).toUpperCase() + scrubbed.slice(1);
}

export function normalizeDriftBucket(status: string | null | undefined): DriftBucket {
  const s = (status || "").trim().toLowerCase();
  if (s === "ok" || s === "none") return "ok";
  if (!s || s === "unknown" || s === "skipped_deprecated") return "unknown";
  return "drift";
}

export function parseIsoYear(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const m = String(iso).trim().match(/^(\d{4})/);
  if (!m) return null;
  const y = Number(m[1]);
  return Number.isFinite(y) && y >= 1800 && y <= 2200 ? y : null;
}

export function computeLifecycleState(node: {
  status?: string | null;
  is_stale?: boolean;
  temporal_start?: string | null;
  temporal_end?: string | null;
  periodicity?: string | null;
}): LifecycleState {
  const st = (node.status || "active").trim().toLowerCase();
  if (st === "deprecated" || st === "archived" || st === "retired" || st === "inactive") {
    return "archived";
  }
  if (node.is_stale) {
    return "stale";
  }
  const hasStart = Boolean(node.temporal_start);
  const hasEnd = Boolean(node.temporal_end);
  const hasPer = Boolean(node.periodicity);
  if (hasEnd) {
    return "snapshot";
  }
  if (hasPer || hasStart) {
    return "live";
  }
  return "unspecified";
}

export function describePeriodicityEs(code: string | null | undefined): string {
  return humanDescribePeriodicityEs(code);
}

export function describeLifecycleEs(state: string): string {
  return humanDescribeLifecycleEs(state);
}

export function classifyVariableDimension(v: CatalogVariableRow): VariableDimension {
  if (v.classification_node_key) return "classification";
  const ft = (v.field_type || "string").toLowerCase();
  const name = foldSpanish(`${v.field_name} ${v.title || ""}`).replace(/[_\-/]+/g, " ");
  if (
    ft === "date" ||
    ft === "datetime" ||
    /\b(fecha|anio|annio|ano|year|mes|month|trimestre|periodo|timestamp|hora)\b/.test(name)
  ) {
    return "temporal";
  }
  if (
    ft === "geojson" ||
    /\b(lat|latitud|latitude|lon|lng|longitud|longitude|geom|geometry|wkt|coord|departamento|municipio|provincia|distrito|ubicacion)\b/.test(
      name
    )
  ) {
    return "geo";
  }
  if (
    ft === "number" ||
    ft === "integer" ||
    ft === "int" ||
    ft === "bigint" ||
    ft === "float" ||
    ft === "double" ||
    ft === "decimal" ||
    ft === "numeric"
  ) {
    return "numeric";
  }
  return "categorical";
}

function safeFuzzyForTerm(term: string): number | false {
  return term.length >= 3 && term.length <= 32 ? 0.2 : false;
}

export class CatalogSearchEngine {
  private readonly docs: UnifiedSearchDoc[];
  private readonly byId: Map<string, UnifiedSearchDoc>;
  private readonly docByNodeKey: Map<string, UnifiedSearchDoc>;
  private readonly bundlesBySlug: Map<string, BundleSummaryRow>;
  private readonly nodesByKey: Map<string, CatalogNodeRow>;
  private mini: MiniSearch<UnifiedSearchDoc> | null = null;

  private baseOmniboxEntries: InternalOmniboxEntry[] = [];
  private readonly baseOmniboxEntryByNodeKey = new Map<string, InternalOmniboxEntry>();
  private dashboardOmniboxEntries: InternalOmniboxEntry[] = [];
  private sharedEntityMap = new Map<string, SharedEntityRecord>();
  private sharedEntityOmniboxEntries: InternalOmniboxEntry[] = [];
  private miniSearchDirty = false;
  public revision = 0;

  constructor(
    bundles: BundleSummaryRow[],
    nodes: CatalogNodeRow[],
    preflightSummary: PreflightBundleResult[] = [],
    attributionsIndex: AttributionsIndex | null = null
  ) {
    this.bundlesBySlug = new Map(bundles.map((b) => [b.bundle_slug, b]));
    this.nodesByKey = new Map(nodes.map((n) => [n.node_key, n]));

    const preflightBySlug = new Map(preflightSummary.map((p) => [p.bundle_id, p]));
    const nodesBySlug = new Map<string, CatalogNodeRow[]>();
    for (const n of nodes) {
      const list = nodesBySlug.get(n.bundle_slug) || [];
      list.push(n);
      nodesBySlug.set(n.bundle_slug, list);
    }

    const validationFor = (slug: string): "clean" | "warnings" => {
      const pf = preflightBySlug.get(slug);
      return pf && pf.warnings > 0 ? "warnings" : "clean";
    };

    const conceptDocs: UnifiedSearchDoc[] = nodes.map((n) => {
      const qEntry =
        attributionsIndex?.by_node && Object.hasOwn(attributionsIndex.by_node, n.node_key)
          ? attributionsIndex.by_node[n.node_key]
          : undefined;
      const attrs = Array.isArray(qEntry?.attributions) ? qEntry.attributions : [];
      const idSearch = extractNodeIdentifierSearchFields(n);
      const driftBucket = normalizeDriftBucket(n.drift_status);
      const startYear = parseIsoYear(n.temporal_start);
      const endYear = parseIsoYear(n.temporal_end);
      const lifecycleState = computeLifecycleState(n);
      const parentBundle = this.bundlesBySlug.get(n.bundle_slug);
      return {
        id: `concept:${n.node_key}`,
        kind: "concept",
        entity_type: n.okf_type || "Concept",
        bundle_slug: n.bundle_slug,
        bundle_title: scrubLayer1TextEs(parentBundle?.title) || n.bundle_slug,
        title:
          n.title ||
          humanizeIdentifierFallbackEs(n.concept_id || n.rel_path || n.node_key),
        summary: n.summary || "",
        tags: splitPipe(n.tags_pipe),
        aliases: [],
        identifier_tokens_text: idSearch.tokensText,
        identifier_search_text: idSearch.searchTextFolded,
        attributions: attrs,
        author_names: Array.from(new Set(attrs.map((a) => a.name))),
        author_roles: Array.from(new Set(attrs.map((a) => a.role))),
        effective_tlp: n.effective_tlp || "TLP:CLEAR",
        access_tier_hint: n.access_tier_hint || "L0",
        access_rights: n.access_rights || "PUBLIC",
        odkn_category: n.odkn_category || "generic",
        status: (n.status || "active").toLowerCase(),
        lifecycle_state: lifecycleState,
        periodicity: n.periodicity || null,
        temporal_start: n.temporal_start || null,
        temporal_end: n.temporal_end || null,
        temporal_start_year: startYear,
        temporal_end_year: endYear,
        validation_status: validationFor(n.bundle_slug),
        freshness: n.is_stale ? "stale" : "current",
        drift_bucket: driftBucket,
        trust_tier: n.trust_tier || "unverified",
        has_observed_profile: Boolean(qEntry?.has_observed_profile) || driftBucket === "ok",
        has_preview: n.preview_pack !== null,
        crypto_verified: Boolean(n.crypto_verified),
        allow_llm: Boolean(n.allow_external_llm_context),
        has_odrl: Boolean(n.has_odrl_policy),
        has_contract: Boolean(qEntry?.has_contract),
        has_temporal: Boolean(n.temporal_start || n.temporal_end),
        has_bbox: n.bbox_west !== null && n.bbox_south !== null,
        has_declared_attributions: attrs.length > 0,
        has_classification: Boolean(qEntry?.has_classification),
        direct_l0: Boolean(qEntry?.direct_l0),
        route: buildCanonicalNodePath(n),
        node: n,
      };
    });

    const conceptDocsBySlug = new Map<string, UnifiedSearchDoc[]>();
    for (const c of conceptDocs) {
      const list = conceptDocsBySlug.get(c.bundle_slug) || [];
      list.push(c);
      conceptDocsBySlug.set(c.bundle_slug, list);
    }

    const bundleDocs: UnifiedSearchDoc[] = bundles.map((b) => {
      const slug = b.bundle_slug;
      const bNodes = nodesBySlug.get(slug) || [];
      const bConceptDocs = conceptDocsBySlug.get(slug) || [];
      const rawBundleAttrs =
        attributionsIndex?.by_bundle && Object.hasOwn(attributionsIndex.by_bundle, slug)
          ? attributionsIndex.by_bundle[slug]
          : undefined;
      const attrs = Array.isArray(rawBundleAttrs) ? rawBundleAttrs : [];
      const slugFolded = foldSpanish(slug);
      const slugTokensText = Array.from(
        new Set(slugFolded.split(/[\/_:\-\s.]+/).filter(Boolean))
      ).join(" ");

      const strictestTier = bNodes.some((n) => n.access_tier_hint === "L3")
        ? "L3"
        : bNodes.some((n) => n.access_tier_hint === "L2")
          ? "L2"
          : bNodes.some((n) => n.access_tier_hint === "L1")
            ? "L1"
            : "L0";
      const strictestRights = bNodes.some((n) => n.access_rights === "NON_PUBLIC")
        ? "NON_PUBLIC"
        : bNodes.some((n) => n.access_rights === "RESTRICTED")
          ? "RESTRICTED"
          : "PUBLIC";
      const hasRestricted =
        strictestTier === "L2" || strictestTier === "L3" || strictestRights === "NON_PUBLIC";
      const strictestTlp = bNodes.some((n) => n.effective_tlp === "TLP:RED")
        ? "TLP:RED"
        : bNodes.some((n) => n.effective_tlp === "TLP:AMBER")
          ? "TLP:AMBER"
          : bNodes.some((n) => n.effective_tlp === "TLP:GREEN")
            ? "TLP:GREEN"
            : "TLP:CLEAR";
      const anyDrift = bConceptDocs.some((c) => c.drift_bucket === "drift");
      const anyOkProfile = bConceptDocs.some((c) => c.drift_bucket === "ok");
      const driftBucket: DriftBucket = anyDrift ? "drift" : anyOkProfile ? "ok" : "unknown";

      const highestTrust = bNodes.some((n) => n.trust_tier === "signed")
        ? "signed"
        : bNodes.some((n) => n.trust_tier === "verified")
          ? "verified"
          : bNodes[0]?.trust_tier || "unverified";

      const startYears = bConceptDocs
        .map((c) => c.temporal_start_year)
        .filter((y): y is number => y !== null);
      const endYears = bConceptDocs
        .map((c) => c.temporal_end_year)
        .filter((y): y is number => y !== null);
      const hasOpenSeries = bConceptDocs.some(
        (c) => c.temporal_start_year !== null && c.temporal_end_year === null
      );
      const bundleStartYear = startYears.length > 0 ? Math.min(...startYears) : null;
      const bundleEndYear =
        hasOpenSeries || endYears.length === 0 ? null : Math.max(...endYears);
      const bundlePeriodicity =
        bConceptDocs.find((c) => c.periodicity)?.periodicity || null;
      const bundleLifecycle: LifecycleState = bConceptDocs.some(
        (c) => c.lifecycle_state === "live"
      )
        ? "live"
        : bConceptDocs.some((c) => c.lifecycle_state === "stale")
          ? "stale"
          : bConceptDocs.some((c) => c.lifecycle_state === "snapshot")
            ? "snapshot"
            : bConceptDocs.length > 0 &&
                bConceptDocs.every((c) => c.lifecycle_state === "archived")
              ? "archived"
              : "unspecified";
      const bundleStatus =
        bNodes.length > 0 &&
        bNodes.every((n) => (n.status || "active").trim().toLowerCase() !== "active")
          ? (bNodes[0].status || "archived").trim().toLowerCase()
          : "active";

      return {
        id: `bundle:${slug}`,
        kind: "bundle",
        entity_type: "Bundle",
        bundle_slug: slug,
        bundle_title: scrubLayer1TextEs(b.title) || humanizeIdentifierFallbackEs(slug),
        title: b.title || humanizeIdentifierFallbackEs(slug),
        summary: b.description || "",
        tags: [slug, "bundle", "fuente", "paquete"],
        aliases: [slug],
        identifier_tokens_text: slugTokensText,
        identifier_search_text: `${slugFolded} ${slugTokensText}`.trim(),
        attributions: attrs,
        author_names: Array.from(new Set(attrs.map((a) => a.name))),
        author_roles: Array.from(new Set(attrs.map((a) => a.role))),
        effective_tlp: b.exported_tlp_ceiling || strictestTlp,
        access_tier_hint: strictestTier,
        access_rights: strictestRights,
        odkn_category: "bundle",
        status: bundleStatus,
        lifecycle_state: bundleLifecycle,
        periodicity: bundlePeriodicity,
        temporal_start: bundleStartYear ? `${bundleStartYear}-01-01` : null,
        temporal_end: bundleEndYear ? `${bundleEndYear}-12-31` : null,
        temporal_start_year: bundleStartYear,
        temporal_end_year: bundleEndYear,
        validation_status: validationFor(slug),
        freshness: bNodes.some((n) => n.is_stale) ? "stale" : "current",
        drift_bucket: driftBucket,
        trust_tier: highestTrust,
        has_observed_profile: bConceptDocs.some((c) => c.has_observed_profile),
        has_preview: bConceptDocs.some((c) => c.has_preview),
        crypto_verified: bNodes.some((n) => n.crypto_verified),
        allow_llm:
          bNodes.length === 0
            ? !hasRestricted
            : bNodes.every((n) => n.allow_external_llm_context),
        has_odrl: bNodes.some((n) => n.has_odrl_policy),
        has_contract: bConceptDocs.some((c) => c.has_contract),
        has_temporal: bConceptDocs.some((c) => c.has_temporal),
        has_bbox: bConceptDocs.some((c) => c.has_bbox),
        has_declared_attributions: attrs.length > 0,
        has_classification: bConceptDocs.some((c) => c.has_classification),
        direct_l0: bConceptDocs.some((c) => c.direct_l0),
        route: buildBundlePath(slug),
        bundle: b,
      };
    });

    this.docs = [...bundleDocs, ...conceptDocs];
    this.byId = new Map(this.docs.map((d) => [d.id, d]));
    this.docByNodeKey = new Map(
      conceptDocs
        .filter((d): d is UnifiedSearchDoc & { node: CatalogNodeRow } => Boolean(d.node))
        .map((d) => [d.node.node_key, d])
    );

    this.initBaseOmniboxEntries();
  }

  private ensureMiniSearch(): MiniSearch<UnifiedSearchDoc> {
    if (!this.mini) {
      this.mini = this.createMiniSearchInstance();
      this.mini.addAll(this.docs);
      this.miniSearchDirty = false;
    }
    return this.mini;
  }

  private createMiniSearchInstance(): MiniSearch<UnifiedSearchDoc> {
    return new MiniSearch<UnifiedSearchDoc>({
      fields: [
        "title",
        "aliasesText",
        "summary",
        "entity_type",
        "bundle_slug",
        "tagsText",
        "authorsText",
        "identifierTokensText",
      ],
      storeFields: ["id"],
      extractField: (doc, fieldName) => {
        if (fieldName === "tagsText") return doc.tags.join(" ");
        if (fieldName === "aliasesText") return doc.aliases.join(" ");
        if (fieldName === "authorsText") return doc.author_names.join(" ");
        if (fieldName === "identifierTokensText") return doc.identifier_tokens_text;
        const val = doc[fieldName as keyof UnifiedSearchDoc];
        return typeof val === "string" ? val : "";
      },
      processTerm: (term) => foldSpanish(term),
      searchOptions: {
        combineWith: "AND",
        prefix: true,
        fuzzy: safeFuzzyForTerm,
        boost: {
          title: 4.5,
          aliasesText: 4,
          authorsText: 3,
          tagsText: 2.5,
          identifierTokensText: 2.4,
          entity_type: 2,
          bundle_slug: 2,
          summary: 1,
        },
      },
    });
  }

  private initBaseOmniboxEntries(): void {
    const entries: InternalOmniboxEntry[] = [];
    this.baseOmniboxEntryByNodeKey.clear();

    for (const d of this.docs) {
      if (d.kind === "bundle") {
        const cleanTitle =
          scrubLayer1TextEs(d.title) || humanizeIdentifierFallbackEs(d.bundle_slug);
        const cleanSub =
          scrubLayer1TextEs(d.summary) ||
          `${d.bundle?.concept_count ?? 0} conceptos verificados`;
        const packageLabel = cleanTitle;
        const typeLabelEs = "Paquete de datos";
        const aliases = d.aliases;
        const aliasesFolded = aliases.map(foldSpanish);
        const titleFolded = foldSpanish(cleanTitle);
        const subtitleFolded = foldSpanish(cleanSub);
        const packageFolded = foldSpanish(packageLabel);
        const staticSearchTailFolded = `${d.tags.map(foldSpanish).join(" ")} ${d.author_names.map(foldSpanish).join(" ")} ${subtitleFolded} ${d.identifier_search_text}`;
        entries.push({
          id: d.id,
          category: "bundle",
          title: cleanTitle,
          titleFolded,
          subtitle: cleanSub,
          subtitleFolded,
          route: d.route,
          packageLabel,
          packageFolded,
          typeLabelEs,
          badgeText: `${packageLabel} · ${typeLabelEs}`,
          codeFolded: "",
          aliases,
          aliasesFolded,
          staticSearchTailFolded,
          searchBlobFolded: `${titleFolded} ${aliasesFolded.join(" ")} ${staticSearchTailFolded}`,
          priorityBoost: 20,
        });
      } else {
        const isChart = d.entity_type === "View";
        const cleanTitle =
          scrubLayer1TextEs(d.title) ||
          humanizeIdentifierFallbackEs(
            d.node?.concept_id || d.node?.rel_path || d.node?.node_key
          ) ||
          "Recurso";
        const cleanSub =
          scrubLayer1TextEs(d.summary) ||
          (d.author_names.length > 0 ? d.author_names.join(", ") : d.bundle_title);
        const packageLabel =
          scrubLayer1TextEs(d.bundle_title) || humanizeIdentifierFallbackEs(d.bundle_slug);
        const typeLabelEs = isChart
          ? "Gráfica precalculada"
          : describeEntityTypeEs(d.entity_type);
        const aliases = d.aliases;
        const aliasesFolded = aliases.map(foldSpanish);
        const titleFolded = foldSpanish(cleanTitle);
        const subtitleFolded = foldSpanish(cleanSub);
        const packageFolded = foldSpanish(packageLabel);
        const staticSearchTailFolded = `${packageFolded} ${d.tags.map(foldSpanish).join(" ")} ${d.author_names.map(foldSpanish).join(" ")} ${subtitleFolded} ${d.identifier_search_text}`;
        const nodeKey = d.node?.node_key;
        const entry: InternalOmniboxEntry = {
          id: d.id,
          category: isChart ? "chart" : "concept",
          title: cleanTitle,
          titleFolded,
          subtitle: cleanSub,
          subtitleFolded,
          route: d.route,
          packageLabel,
          packageFolded,
          typeLabelEs,
          badgeText: `${packageLabel} · ${typeLabelEs}`,
          codeFolded: "",
          aliases,
          aliasesFolded,
          staticSearchTailFolded,
          searchBlobFolded: `${titleFolded} ${aliasesFolded.join(" ")} ${staticSearchTailFolded}`,
          nodeKey,
          priorityBoost: isChart ? 30 : d.entity_type === "Dataset" ? 22 : 12,
        };
        entries.push(entry);
        if (nodeKey) {
          this.baseOmniboxEntryByNodeKey.set(nodeKey, entry);
        }
      }
    }
    this.baseOmniboxEntries = entries;
  }

  /**
   * Attaches `x-odkn.labels` multilingual aliases (`pref_label` / `alt_label`)
   * in `O(|batch|)` time (`< 0.3 ms` per shard) using pre-cached `cleanTitle` /
   * `cleanSub` / `baseOmniboxEntryByNodeKey`, rebuilding `MiniSearch` only once
   * when `rebuildMiniSearch !== false` (default `true` for unit-test compatibility).
   */
  hydrateNodeAliases(
    aliasesByNodeKey: Record<string, string[]>,
    options: { rebuildMiniSearch?: boolean } = {}
  ): void {
    const { rebuildMiniSearch = true } = options;
    let changed = false;

    for (const [nodeKey, rawAliases] of Object.entries(aliasesByNodeKey)) {
      const doc = this.docByNodeKey.get(nodeKey);
      if (!doc || !Array.isArray(rawAliases) || rawAliases.length === 0) continue;
      const merged = Array.from(
        new Set([...doc.aliases, ...rawAliases.map((a) => a.trim()).filter(Boolean)])
      );
      if (merged.length !== doc.aliases.length) {
        doc.aliases = merged;
        changed = true;
        this.miniSearchDirty = true;

        const omniboxEntry = this.baseOmniboxEntryByNodeKey.get(nodeKey);
        if (omniboxEntry) {
          const aliasesFolded = merged.map(foldSpanish);
          omniboxEntry.aliases = merged;
          omniboxEntry.aliasesFolded = aliasesFolded;
          omniboxEntry.searchBlobFolded = `${omniboxEntry.titleFolded} ${aliasesFolded.join(" ")} ${omniboxEntry.staticSearchTailFolded}`;
        }
      }
    }

    let miniRebuilt = false;
    if (rebuildMiniSearch !== false && this.miniSearchDirty && this.mini !== null) {
      this.mini = this.createMiniSearchInstance();
      this.mini.addAll(this.docs);
      this.miniSearchDirty = false;
      miniRebuilt = true;
    }

    if (changed || miniRebuilt) {
      this.revision += 1;
    }
  }

  setEnvironmentDashboards(dashboards: EnvironmentDashboardEntry[]): void {
    const entries: InternalOmniboxEntry[] = [];
    for (const dash of dashboards) {
      if (!dash?.dashboard_url) {
        continue;
      }
      const cleanTitle = scrubLayer1TextEs(dash.title) || dash.id;
      const visibleHostPath = dash.dashboard_url
        .replace(/^https?:\/\//i, "")
        .replace(/\/+$/, "");
      const cleanDesc = scrubLayer1TextEs(dash.description);
      const subtitle = cleanDesc
        ? `${visibleHostPath} · ${cleanDesc}`
        : visibleHostPath;
      const parentBundle = dash.bundle_slug
        ? this.bundlesBySlug.get(dash.bundle_slug)
        : undefined;
      const packageLabel = parentBundle
        ? scrubLayer1TextEs(parentBundle.title)
        : scrubLayer1TextEs(dash.institution) || "Ecosistema abierto";
      const typeLabelEs =
        dash.kind === "federated_odkn" ? "Tablero federado" : "Tablero del entorno";
      const aliases = [
        dash.id,
        visibleHostPath,
        dash.institution || "",
        dash.bundle_slug || "",
      ].filter(Boolean);
      const aliasesFolded = aliases.map(foldSpanish);
      const titleFolded = foldSpanish(cleanTitle);
      const subtitleFolded = foldSpanish(subtitle);
      const packageFolded = foldSpanish(packageLabel);

      const staticSearchTailFolded = `${packageFolded} ${subtitleFolded}`;

      entries.push({
        id: `dashboard:${dash.id}`,
        category: "dashboard",
        title: cleanTitle,
        titleFolded,
        subtitle,
        subtitleFolded,
        route: `/tableros?q=${encodeURIComponent(dash.id)}`,
        packageLabel,
        packageFolded,
        typeLabelEs,
        badgeText: `${packageLabel} · ${typeLabelEs}`,
        codeFolded: "",
        aliases,
        aliasesFolded,
        staticSearchTailFolded,
        searchBlobFolded: `${titleFolded} ${aliasesFolded.join(" ")} ${staticSearchTailFolded}`,
        priorityBoost: 24,
      });
    }
    this.dashboardOmniboxEntries = entries;
    this.revision += 1;
  }

  setSharedEntities(entities: SharedEntityRecord[]): void {
    for (const ent of entities) {
      this.sharedEntityMap.set(ent.id, ent);
    }
    this.rebuildSharedEntityEntries();
    this.revision += 1;
  }

  mergeJoinGraphEntities(joinGraph: JoinGraph | null): void {
    if (!joinGraph?.classifications) return;
    let changed = false;

    for (const [clsKey, cls] of Object.entries(joinGraph.classifications)) {
      const colonIdx = clsKey.indexOf(":");
      if (colonIdx <= 0) continue;
      const bundleSlug = cls.bundle_slug || clsKey.slice(0, colonIdx);
      const bundleTitle =
        scrubLayer1TextEs(this.bundlesBySlug.get(bundleSlug)?.title) || bundleSlug;
      const clsNode = this.nodesByKey.get(clsKey);
      const clsPath = (clsNode?.rel_path || clsNode?.concept_id || clsKey.slice(colonIdx + 1))
        .replace(/\.md$/i, "")
        .replace(/^\/+|\/+$/g, "");

      for (const concept of cls.concepts || []) {
        const code = String(concept.code || "").trim();
        if (!code) continue;
        const entityId = `entity:${clsKey}:${code}`;
        const existing = this.sharedEntityMap.get(entityId);
        if (existing) {
          const mergedAliases = Array.from(
            new Set([
              ...existing.aliases,
              ...(concept.aliases || []),
              concept.canonical_name,
              concept.label,
            ].filter(Boolean))
          );
          if (mergedAliases.length !== existing.aliases.length) {
            existing.aliases = mergedAliases;
            changed = true;
          }
          continue;
        }

        // Only index primary shared classifications in Omnibox to keep results crisp
        const isPrimaryCls =
          clsKey === "ine-dpa:departamentos" ||
          clsKey === "ine-dpa:municipios" ||
          clsKey === "ine-dpa:provincias" ||
          clsKey === "datos-gob-bo:classifications/entidades_publicas";
        if (!isPrimaryCls) continue;

        const route = buildSharedEntityPathFromClassificationKey(
          clsKey,
          code,
          this.nodesByKey
        );
        if (!route) continue;

        const entityKind = clsKey.endsWith(":departamentos")
          ? "departamento"
          : clsKey.endsWith(":municipios")
            ? "municipio"
            : clsKey.includes("entidades_publicas")
              ? "institucion"
              : "clasificador_item";
        const typeLabelEs =
          entityKind === "departamento"
            ? "Departamento"
            : entityKind === "municipio"
              ? "Municipio"
              : entityKind === "institucion"
                ? "Institución pública"
                : scrubLayer1TextEs(cls.title) || "Entidad compartida";

        this.sharedEntityMap.set(entityId, {
          id: entityId,
          classification_key: clsKey,
          bundle_slug: bundleSlug,
          bundle_title: bundleTitle,
          classification_path: clsPath,
          code,
          name: concept.canonical_name || concept.label || code,
          display_title: `${concept.label || concept.canonical_name || code} (${code})`,
          entity_kind: entityKind,
          type_label_es: typeLabelEs,
          subtitle: `${scrubLayer1TextEs(cls.title)} · Código oficial ${code}`,
          aliases: Array.from(
            new Set(
              [code, concept.canonical_name, concept.label, ...(concept.aliases || [])].filter(
                Boolean
              )
            )
          ),
          route,
        });
        changed = true;
      }
    }

    if (changed) {
      this.rebuildSharedEntityEntries();
      this.revision += 1;
    }
  }

  private rebuildSharedEntityEntries(): void {
    const entries: InternalOmniboxEntry[] = [];
    for (const ent of this.sharedEntityMap.values()) {
      const cleanPkg = scrubLayer1TextEs(ent.bundle_title) || ent.bundle_slug;
      const aliasesFolded = ent.aliases.map(foldSpanish);
      const titleFolded = foldSpanish(ent.display_title);
      const nameFolded = foldSpanish(ent.name);
      const subtitleFolded = foldSpanish(ent.subtitle);
      const packageFolded = foldSpanish(cleanPkg);
      const codeFolded = foldSpanish(ent.code);
      const boost =
        ent.entity_kind === "departamento"
          ? 38
          : ent.entity_kind === "institucion"
            ? 36
            : ent.entity_kind === "municipio"
              ? 32
              : 18;
      const staticSearchTailFolded = `${subtitleFolded} ${packageFolded}`;
      entries.push({
        id: ent.id,
        category: "shared_entity",
        title: ent.display_title,
        titleFolded: nameFolded || titleFolded,
        subtitle: ent.subtitle,
        subtitleFolded,
        route: ent.route,
        packageLabel: cleanPkg,
        packageFolded,
        typeLabelEs: ent.type_label_es,
        badgeText: `${cleanPkg} · ${ent.type_label_es}`,
        code: ent.code,
        codeFolded,
        aliases: ent.aliases,
        aliasesFolded,
        staticSearchTailFolded,
        searchBlobFolded: `${titleFolded} ${nameFolded} ${codeFolded} ${aliasesFolded.join(" ")} ${staticSearchTailFolded}`,
        priorityBoost: boost,
      });
    }
    this.sharedEntityOmniboxEntries = entries;
  }

  getSharedEntities(): SharedEntityRecord[] {
    return Array.from(this.sharedEntityMap.values());
  }

  searchOmnibox(rawQuery: string, limit = 30): OmniboxHit[] {
    const safeRaw = String(rawQuery || "").trim().slice(0, 160);
    const q = foldSpanish(safeRaw);

    const allEntries: InternalOmniboxEntry[] = [
      ...this.sharedEntityOmniboxEntries,
      ...this.dashboardOmniboxEntries,
      ...this.baseOmniboxEntries,
    ];

    if (!q) {
      const curated: InternalOmniboxEntry[] = [];
      const pick = (pred: (e: InternalOmniboxEntry) => boolean, maxCount: number) => {
        let count = 0;
        for (const e of allEntries) {
          if (count >= maxCount) break;
          if (pred(e) && !curated.some((c) => c.id === e.id)) {
            curated.push(e);
            count += 1;
          }
        }
      };
      pick((e) => e.category === "shared_entity" && e.code === "02", 1);
      pick((e) => e.category === "shared_entity" && e.code === "020101", 1);
      pick((e) => e.category === "shared_entity" && e.code === "INE", 1);
      pick((e) => e.category === "chart", 4);
      pick((e) => e.category === "dashboard", 3);
      pick((e) => e.category === "bundle", 3);
      pick((e) => e.category === "concept", 3);
      return curated.slice(0, limit).map((e) => this.toOmniboxHit(e));
    }

    const tokens = q.split(/[\s_/:.-]+/).filter(Boolean);
    const miniScores = new Map<string, number>();
    try {
      for (const r of this.ensureMiniSearch().search(safeRaw, { combineWith: "AND" })) {
        miniScores.set(r.id, r.score);
      }
    } catch {
      // Regex/punctuation-only query safe guard
    }

    const scored: Array<{
      entry: InternalOmniboxEntry;
      score: number;
      matchedAlias?: string;
    }> = [];

    for (const entry of allEntries) {
      let score = 0;
      let matchedAlias: string | undefined;

      // Tier A: Exact official code match ("02", "05", "020101", "050101", "090503", "INE")
      if (entry.codeFolded && entry.codeFolded === q) {
        score = 1200 + entry.priorityBoost;
      } else if (entry.titleFolded === q) {
        // Tier B1: Exact title match
        score = 1080 + entry.priorityBoost;
      } else {
        const exactAliasIdx = entry.aliasesFolded.findIndex((a) => a === q);
        if (exactAliasIdx >= 0) {
          // Tier B2: Exact x-odkn.labels / entity alias match
          score = 1050 + entry.priorityBoost;
          matchedAlias = entry.aliases[exactAliasIdx];
        } else if (
          entry.titleFolded.startsWith(q) ||
          (entry.codeFolded && entry.codeFolded.startsWith(q))
        ) {
          // Tier C1: Prefix match on title or code
          score = 920 + entry.priorityBoost;
        } else {
          const prefixAliasIdx = entry.aliasesFolded.findIndex((a) => a.startsWith(q));
          if (prefixAliasIdx >= 0) {
            // Tier C2: Prefix match on alias
            score = 890 + entry.priorityBoost;
            matchedAlias = entry.aliases[prefixAliasIdx];
          } else if (
            tokens.length > 0 &&
            tokens.every((tok) => entry.searchBlobFolded.includes(tok))
          ) {
            // Tier D: All query tokens contained across title + aliases + code + subtitle + package
            score = 750 + entry.priorityBoost;
            const subAliasIdx = entry.aliasesFolded.findIndex((a) => a.includes(q));
            if (subAliasIdx >= 0 && !entry.titleFolded.includes(q)) {
              matchedAlias = entry.aliases[subAliasIdx];
            }
          } else {
            const mScore = miniScores.get(entry.id);
            if (mScore !== undefined) {
              // Tier E: MiniSearch fuzzy / summary fallback
              score = 400 + Math.min(250, mScore * 10) + entry.priorityBoost;
            }
          }
        }
      }

      if (score > 0) {
        scored.push({ entry, score, matchedAlias });
      }
    }

    scored.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return a.entry.title.localeCompare(b.entry.title, "es");
    });

    return scored
      .slice(0, limit)
      .map(({ entry, matchedAlias }) => this.toOmniboxHit(entry, matchedAlias));
  }

  private toOmniboxHit(
    entry: InternalOmniboxEntry,
    matchedAlias?: string
  ): OmniboxHit {
    return {
      id: entry.id,
      category: entry.category,
      title: entry.title,
      subtitle: entry.subtitle,
      route: entry.route,
      packageLabel: entry.packageLabel,
      typeLabelEs: entry.typeLabelEs,
      badgeText: entry.badgeText,
      ...(entry.code ? { code: entry.code } : {}),
      ...(matchedAlias ? { matchedAlias } : {}),
    };
  }

  search(query: string, filters: SearchFilters = {}): {
    hits: UnifiedSearchDoc[];
    facets: SearchFacets;
    total: number;
  } {
    const cleanQ = String(query || "").trim().slice(0, 160);
    let candidates: UnifiedSearchDoc[];
    if (!cleanQ) {
      candidates = this.docs;
    } else {
      let miniHits: UnifiedSearchDoc[] = [];
      try {
        const rawResults = this.ensureMiniSearch().search(cleanQ, { combineWith: "AND" });
        const topScore = rawResults[0]?.score ?? 0;
        const scoreFloor = rawResults.length > 40 ? topScore * 0.08 : 0;
        miniHits = rawResults
          .filter((r) => r.score >= scoreFloor)
          .map((r) => this.byId.get(r.id))
          .filter((d): d is UnifiedSearchDoc => d !== undefined);
      } catch {
        miniHits = [];
      }
      if (miniHits.length > 0) {
        candidates = miniHits;
      } else {
        const foldedNeedle = foldSpanish(cleanQ);
        const fallbackTokens = foldedNeedle.split(/[\s_/:.-]+/).filter(Boolean);
        candidates = foldedNeedle
          ? this.docs.filter(
              (d) =>
                foldSpanish(d.title).includes(foldedNeedle) ||
                d.aliases.some((a) => foldSpanish(a).includes(foldedNeedle)) ||
                foldSpanish(d.bundle_slug).includes(foldedNeedle) ||
                d.identifier_search_text.includes(foldedNeedle) ||
                (fallbackTokens.length > 0 &&
                  fallbackTokens.every((tok) => d.identifier_search_text.includes(tok)))
            )
          : [];
      }
    }

    const authorNeedle = filters.author ? foldSpanish(filters.author) : "";
    const roleNeedle = filters.role ? filters.role.toLowerCase() : "";
    const tagNeedle = filters.tag ? foldSpanish(filters.tag) : "";

    const matchesAuthorRole = (
      d: UnifiedSearchDoc,
      checkAuthor: boolean,
      checkRole: boolean
    ): boolean => {
      if (checkAuthor && checkRole && authorNeedle && roleNeedle) {
        return d.attributions.some(
          (a) => foldSpanish(a.name) === authorNeedle && a.role.toLowerCase() === roleNeedle
        );
      }
      if (checkAuthor && authorNeedle) {
        return d.author_names.some((n) => foldSpanish(n) === authorNeedle);
      }
      if (checkRole && roleNeedle) {
        return d.author_roles.some((r) => r.toLowerCase() === roleNeedle);
      }
      return true;
    };

    const matchesFilter = (
      d: UnifiedSearchDoc,
      omitKey?: keyof SearchFilters | "yearRange"
    ): boolean => {
      if (omitKey !== "kind" && filters.kind && d.kind !== filters.kind) {
        return false;
      }
      if (omitKey !== "entityType" && filters.entityType && d.entity_type !== filters.entityType) {
        return false;
      }
      if (omitKey !== "bundleSlug" && filters.bundleSlug && d.bundle_slug !== filters.bundleSlug) {
        return false;
      }
      if (
        omitKey !== "tag" &&
        tagNeedle &&
        !d.tags.some((t) => foldSpanish(t) === tagNeedle)
      ) {
        return false;
      }
      if (omitKey !== "accessTier" && filters.accessTier && d.access_tier_hint !== filters.accessTier) {
        return false;
      }
      if (omitKey !== "accessRights" && filters.accessRights && d.access_rights !== filters.accessRights) {
        return false;
      }
      if (omitKey !== "tlp" && filters.tlp && d.effective_tlp !== filters.tlp) {
        return false;
      }
      if (!matchesAuthorRole(d, omitKey !== "author", omitKey !== "role")) {
        return false;
      }
      if (omitKey !== "lifecycle" && filters.lifecycle && d.lifecycle_state !== filters.lifecycle) {
        return false;
      }
      if (omitKey !== "periodicity" && filters.periodicity && d.periodicity !== filters.periodicity) {
        return false;
      }
      if (omitKey !== "status" && filters.status && d.status !== filters.status) {
        return false;
      }
      if (
        omitKey !== "yearFrom" &&
        omitKey !== "yearTo" &&
        omitKey !== "yearRange" &&
        filters.yearFrom !== undefined &&
        filters.yearTo !== undefined &&
        filters.yearFrom > filters.yearTo
      ) {
        return false;
      }
      if (omitKey !== "yearFrom" && omitKey !== "yearRange" && filters.yearFrom !== undefined) {
        if (d.temporal_start_year === null && d.temporal_end_year === null) return false;
        const docEnd = d.temporal_end_year ?? 9999;
        if (docEnd < filters.yearFrom) return false;
      }
      if (omitKey !== "yearTo" && omitKey !== "yearRange" && filters.yearTo !== undefined) {
        if (d.temporal_start_year === null && d.temporal_end_year === null) return false;
        const docStart = d.temporal_start_year ?? d.temporal_end_year!;
        if (docStart > filters.yearTo) return false;
      }
      if (
        omitKey !== "validationStatus" &&
        filters.validationStatus &&
        d.validation_status !== filters.validationStatus
      ) {
        return false;
      }
      if (omitKey !== "freshness" && filters.freshness && d.freshness !== filters.freshness) {
        return false;
      }
      if (omitKey !== "driftBucket" && filters.driftBucket && d.drift_bucket !== filters.driftBucket) {
        return false;
      }
      if (omitKey !== "trustTier" && filters.trustTier && d.trust_tier !== filters.trustTier) {
        return false;
      }
      if (omitKey !== "hasContract" && filters.hasContract && !d.has_contract) return false;
      if (omitKey !== "hasTemporal" && filters.hasTemporal && !d.has_temporal) return false;
      if (omitKey !== "hasBbox" && filters.hasBbox && !d.has_bbox) return false;
      if (
        omitKey !== "hasDeclaredAttributions" &&
        filters.hasDeclaredAttributions &&
        !d.has_declared_attributions
      ) {
        return false;
      }
      if (omitKey !== "hasClassification" && filters.hasClassification && !d.has_classification) {
        return false;
      }
      if (omitKey !== "directL0" && filters.directL0 && !d.direct_l0) return false;
      if (omitKey !== "hasObservedProfile" && filters.hasObservedProfile && !d.has_observed_profile) {
        return false;
      }
      if (omitKey !== "hasPreview" && filters.hasPreview && !d.has_preview) return false;
      if (omitKey !== "cryptoVerified" && filters.cryptoVerified && !d.crypto_verified) return false;
      if (omitKey !== "allowLlm" && filters.allowLlm && !d.allow_llm) return false;
      if (omitKey !== "hasOdrl" && filters.hasOdrl && !d.has_odrl) return false;
      if (omitKey !== "allowedNodeKeys" && filters.allowedNodeKeys) {
        if (!d.node || !filters.allowedNodeKeys.has(d.node.node_key)) return false;
      }
      return true;
    };

    const hits = candidates.filter((d) => matchesFilter(d));

    const facets: SearchFacets = {
      entity_type: {},
      bundle_slug: {},
      access_tier_hint: {},
      access_rights: {},
      effective_tlp: {},
      authors: {},
      roles: {},
      lifecycle_state: {},
      periodicity: {},
      status: {},
      year_bounds: { min: null, max: null },
      validation_status: {},
      freshness: {},
      drift_bucket: {},
      trust_tier: {},
      declared_counts: {
        hasContract: 0,
        hasTemporal: 0,
        hasBbox: 0,
        hasDeclaredAttributions: 0,
        hasClassification: 0,
        directL0: 0,
      },
      observed_counts: {
        hasObservedProfile: 0,
        hasPreview: 0,
        cryptoVerified: 0,
        allowLlm: 0,
        hasOdrl: 0,
      },
    };

    const incFacet = (bucket: Record<string, number>, key: string) => {
      bucket[key] = (Object.hasOwn(bucket, key) ? bucket[key] : 0) + 1;
    };

    for (const d of candidates) {
      if (matchesFilter(d, "entityType")) {
        incFacet(facets.entity_type, d.entity_type);
      }
      if (matchesFilter(d, "bundleSlug")) {
        incFacet(facets.bundle_slug, d.bundle_slug);
      }
      if (matchesFilter(d, "accessTier")) {
        incFacet(facets.access_tier_hint, d.access_tier_hint);
      }
      if (matchesFilter(d, "accessRights")) {
        incFacet(facets.access_rights, d.access_rights);
      }
      if (matchesFilter(d, "tlp")) {
        incFacet(facets.effective_tlp, d.effective_tlp);
      }
      if (matchesFilter(d, "author")) {
        const names = roleNeedle
          ? Array.from(
              new Set(
                d.attributions.filter((a) => a.role.toLowerCase() === roleNeedle).map((a) => a.name)
              )
            )
          : d.author_names;
        for (const nm of names) {
          incFacet(facets.authors, nm);
        }
      }
      if (matchesFilter(d, "role")) {
        const roles = authorNeedle
          ? Array.from(
              new Set(
                d.attributions
                  .filter((a) => foldSpanish(a.name) === authorNeedle)
                  .map((a) => a.role)
              )
            )
          : d.author_roles;
        for (const r of roles) {
          incFacet(facets.roles, r);
        }
      }
      if (matchesFilter(d, "lifecycle")) {
        incFacet(facets.lifecycle_state, d.lifecycle_state);
      }
      if (matchesFilter(d, "periodicity") && d.periodicity) {
        incFacet(facets.periodicity, d.periodicity);
      }
      if (matchesFilter(d, "status")) {
        incFacet(facets.status, d.status);
      }
      if (matchesFilter(d, "yearRange")) {
        const effectiveStart = d.temporal_start_year ?? d.temporal_end_year;
        if (effectiveStart !== null) {
          if (facets.year_bounds.min === null || effectiveStart < facets.year_bounds.min) {
            facets.year_bounds.min = effectiveStart;
          }
        }
        const effectiveEnd = d.temporal_end_year ?? d.temporal_start_year;
        if (effectiveEnd !== null) {
          if (facets.year_bounds.max === null || effectiveEnd > facets.year_bounds.max) {
            facets.year_bounds.max = effectiveEnd;
          }
        }
      }
      if (matchesFilter(d, "validationStatus")) {
        incFacet(facets.validation_status, d.validation_status);
      }
      if (matchesFilter(d, "freshness")) {
        incFacet(facets.freshness, d.freshness);
      }
      if (matchesFilter(d, "driftBucket")) {
        incFacet(facets.drift_bucket, d.drift_bucket);
      }
      if (matchesFilter(d, "trustTier")) {
        incFacet(facets.trust_tier, d.trust_tier);
      }
      if (matchesFilter(d, "hasContract") && d.has_contract) facets.declared_counts.hasContract++;
      if (matchesFilter(d, "hasTemporal") && d.has_temporal) facets.declared_counts.hasTemporal++;
      if (matchesFilter(d, "hasBbox") && d.has_bbox) facets.declared_counts.hasBbox++;
      if (matchesFilter(d, "hasDeclaredAttributions") && d.has_declared_attributions) {
        facets.declared_counts.hasDeclaredAttributions++;
      }
      if (matchesFilter(d, "hasClassification") && d.has_classification) {
        facets.declared_counts.hasClassification++;
      }
      if (matchesFilter(d, "directL0") && d.direct_l0) facets.declared_counts.directL0++;

      if (matchesFilter(d, "hasObservedProfile") && d.has_observed_profile) {
        facets.observed_counts.hasObservedProfile++;
      }
      if (matchesFilter(d, "hasPreview") && d.has_preview) facets.observed_counts.hasPreview++;
      if (matchesFilter(d, "cryptoVerified") && d.crypto_verified) facets.observed_counts.cryptoVerified++;
      if (matchesFilter(d, "allowLlm") && d.allow_llm) facets.observed_counts.allowLlm++;
      if (matchesFilter(d, "hasOdrl") && d.has_odrl) facets.observed_counts.hasOdrl++;
    }

    return { hits, facets, total: hits.length };
  }
}

export class VariableSearchEngine {
  private readonly rows: CatalogVariableRow[];
  private readonly byKey: Map<string, CatalogVariableRow>;
  private mini: MiniSearch<CatalogVariableRow> | null = null;

  constructor(rows: CatalogVariableRow[]) {
    this.rows = rows;
    this.byKey = new Map(rows.map((r) => [r.variable_row_key, r]));
  }

  private ensureMiniSearch(): MiniSearch<CatalogVariableRow> {
    if (!this.mini) {
      const mini = new MiniSearch<CatalogVariableRow>({
        idField: "variable_row_key",
        fields: [
          "field_name",
          "title",
          "description",
          "resource_name",
          "bundle_slug",
          "classification_node_key",
        ],
        processTerm: (term) => foldSpanish(term),
        searchOptions: {
          prefix: true,
          fuzzy: safeFuzzyForTerm,
          boost: {
            field_name: 4,
            title: 3,
            classification_node_key: 2.5,
            bundle_slug: 2,
            description: 1,
          },
        },
      });
      mini.addAll(this.rows);
      this.mini = mini;
    }
    return this.mini;
  }

  search(
    query: string,
    opts: {
      bundleSlug?: string;
      fieldType?: string;
      onlyClassified?: boolean;
      classificationKey?: string;
      dimension?: VariableDimension;
    } = {}
  ): CatalogVariableRow[] {
    const cleanQ = String(query || "").trim().slice(0, 160);
    let base: CatalogVariableRow[];
    if (!cleanQ) {
      base = this.rows;
    } else {
      let miniHits: CatalogVariableRow[] = [];
      try {
        miniHits = this.ensureMiniSearch()
          .search(cleanQ)
          .map((r) => this.byKey.get(r.id))
          .filter((v): v is CatalogVariableRow => v !== undefined);
      } catch {
        miniHits = [];
      }
      if (miniHits.length > 0) {
        base = miniHits;
      } else {
        const needle = foldSpanish(cleanQ);
        base = needle
          ? this.rows.filter(
              (r) =>
                foldSpanish(r.field_name).includes(needle) ||
                foldSpanish(r.title).includes(needle) ||
                foldSpanish(r.description).includes(needle)
            )
          : [];
      }
    }

    return base.filter((v) => {
      if (opts.bundleSlug && v.bundle_slug !== opts.bundleSlug) return false;
      if (opts.fieldType && (v.field_type || "string") !== opts.fieldType) return false;
      if (opts.onlyClassified && !v.classification_node_key) return false;
      if (opts.classificationKey && v.classification_node_key !== opts.classificationKey) {
        return false;
      }
      if (opts.dimension && classifyVariableDimension(v) !== opts.dimension) return false;
      return true;
    });
  }
}
