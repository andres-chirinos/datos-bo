import MiniSearch from "minisearch";
import type {
  AttributionsIndex,
  BundleSummaryRow,
  CatalogNodeRow,
  CatalogVariableRow,
  DeclaredAttribution,
  PreflightBundleResult,
} from "../types/catalog";

export type SearchItemKind = "bundle" | "concept";
export type DriftBucket = "ok" | "unknown" | "drift";

export interface UnifiedSearchDoc {
  id: string;
  kind: SearchItemKind;
  entity_type: string; // "Bundle" | okf_type ("Dataset", "View", "Classification", "Variable", etc.)
  bundle_slug: string;
  title: string;
  summary: string;
  tags: string[];
  attributions: DeclaredAttribution[];
  author_names: string[];
  author_roles: string[];
  effective_tlp: string;
  access_tier_hint: string;
  access_rights: string;
  odkn_category: string;
  // Observed validation & profiling signals
  validation_status: "clean" | "warnings";
  freshness: "current" | "stale";
  drift_bucket: DriftBucket;
  trust_tier: string;
  has_observed_profile: boolean;
  has_preview: boolean;
  crypto_verified: boolean;
  allow_llm: boolean;
  has_odrl: boolean;
  // Declared completeness signals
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
  entityType?: string;
  bundleSlug?: string;
  accessTier?: string;
  accessRights?: string;
  tlp?: string;
  author?: string;
  role?: string;
  validationStatus?: string;
  freshness?: string;
  driftBucket?: string;
  trustTier?: string;
  // Declared completeness
  hasContract?: boolean;
  hasTemporal?: boolean;
  hasBbox?: boolean;
  hasDeclaredAttributions?: boolean;
  hasClassification?: boolean;
  directL0?: boolean;
  // Observed completeness & governance
  hasObservedProfile?: boolean;
  hasPreview?: boolean;
  cryptoVerified?: boolean;
  allowLlm?: boolean;
  hasOdrl?: boolean;
}

export function foldSpanish(text: string): string {
  return text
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

export function normalizeDriftBucket(status: string | null | undefined): DriftBucket {
  const s = (status || "").trim().toLowerCase();
  if (s === "ok" || s === "none") return "ok";
  if (!s || s === "unknown" || s === "skipped_deprecated") return "unknown";
  return "drift";
}

export class CatalogSearchEngine {
  private readonly docs: UnifiedSearchDoc[];
  private readonly byId: Map<string, UnifiedSearchDoc>;
  private readonly mini: MiniSearch<UnifiedSearchDoc>;

  constructor(
    bundles: BundleSummaryRow[],
    nodes: CatalogNodeRow[],
    preflightSummary: PreflightBundleResult[] = [],
    attributionsIndex: AttributionsIndex | null = null
  ) {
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
      const qEntry = attributionsIndex?.by_node?.[n.node_key];
      const attrs = qEntry?.attributions || [];
      const driftBucket = normalizeDriftBucket(n.drift_status);
      return {
        id: `concept:${n.node_key}`,
        kind: "concept",
        entity_type: n.okf_type || "Concept",
        bundle_slug: n.bundle_slug,
        title: n.title || n.concept_id,
        summary: n.summary || "",
        tags: splitPipe(n.tags_pipe),
        attributions: attrs,
        author_names: Array.from(new Set(attrs.map((a) => a.name))),
        author_roles: Array.from(new Set(attrs.map((a) => a.role))),
        effective_tlp: n.effective_tlp || "TLP:CLEAR",
        access_tier_hint: n.access_tier_hint || "L0",
        access_rights: n.access_rights || "PUBLIC",
        odkn_category: n.odkn_category || "generic",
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
        // Views open on their ConceptDetailPage (0 KB WASM) with CTA into Explorador
        route: `/concepto/${encodeURIComponent(n.node_key)}`,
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
      const attrs = attributionsIndex?.by_bundle?.[slug] || [];

      const hasRestricted = bNodes.some(
        (n) =>
          n.access_tier_hint === "L2" ||
          n.access_tier_hint === "L3" ||
          n.access_rights === "NON_PUBLIC"
      );
      const hasTlpGreen = bNodes.some((n) => n.effective_tlp === "TLP:GREEN");
      const anyDrift = bConceptDocs.some((c) => c.drift_bucket === "drift");
      const anyOkProfile = bConceptDocs.some((c) => c.drift_bucket === "ok");
      const driftBucket: DriftBucket = anyDrift ? "drift" : anyOkProfile ? "ok" : "unknown";

      const highestTrust = bNodes.some((n) => n.trust_tier === "signed")
        ? "signed"
        : bNodes.some((n) => n.trust_tier === "verified")
          ? "verified"
          : bNodes[0]?.trust_tier || "unverified";

      return {
        id: `bundle:${slug}`,
        kind: "bundle",
        entity_type: "Bundle",
        bundle_slug: slug,
        title: b.title || slug,
        summary: b.description || "",
        tags: [slug, "bundle", "fuente"],
        attributions: attrs,
        author_names: Array.from(new Set(attrs.map((a) => a.name))),
        author_roles: Array.from(new Set(attrs.map((a) => a.role))),
        effective_tlp: b.exported_tlp_ceiling || (hasTlpGreen ? "TLP:GREEN" : "TLP:CLEAR"),
        access_tier_hint: hasRestricted ? "L2" : "L0",
        access_rights: hasRestricted ? "RESTRICTED" : "PUBLIC",
        odkn_category: "bundle",
        validation_status: validationFor(slug),
        freshness: bNodes.some((n) => n.is_stale) ? "stale" : "current",
        drift_bucket: driftBucket,
        trust_tier: highestTrust,
        has_observed_profile: bConceptDocs.some((c) => c.has_observed_profile),
        has_preview: bConceptDocs.some((c) => c.has_preview),
        crypto_verified: bNodes.some((n) => n.crypto_verified),
        allow_llm: bNodes.length === 0 ? !hasRestricted : bNodes.every((n) => n.allow_external_llm_context),
        has_odrl: bNodes.some((n) => n.has_odrl_policy),
        has_contract: bConceptDocs.some((c) => c.has_contract),
        has_temporal: bConceptDocs.some((c) => c.has_temporal),
        has_bbox: bConceptDocs.some((c) => c.has_bbox),
        has_declared_attributions: attrs.length > 0,
        has_classification: bConceptDocs.some((c) => c.has_classification),
        direct_l0: bConceptDocs.some((c) => c.direct_l0),
        route: `/buscador?bundle=${encodeURIComponent(slug)}`,
        bundle: b,
      };
    });

    this.docs = [...bundleDocs, ...conceptDocs];
    this.byId = new Map(this.docs.map((d) => [d.id, d]));

    this.mini = new MiniSearch<UnifiedSearchDoc>({
      fields: ["title", "summary", "entity_type", "bundle_slug", "tagsText", "authorsText"],
      storeFields: ["id"],
      extractField: (doc, fieldName) => {
        if (fieldName === "tagsText") return doc.tags.join(" ");
        if (fieldName === "authorsText") return doc.author_names.join(" ");
        const val = doc[fieldName as keyof UnifiedSearchDoc];
        return typeof val === "string" ? val : "";
      },
      processTerm: (term) => foldSpanish(term),
      searchOptions: {
        prefix: true,
        fuzzy: 0.2,
        boost: { title: 4, authorsText: 3, tagsText: 2.5, entity_type: 2, bundle_slug: 2, summary: 1 },
      },
    });
    this.mini.addAll(this.docs);
  }

  search(query: string, filters: SearchFilters = {}): {
    hits: UnifiedSearchDoc[];
    facets: SearchFacets;
    total: number;
  } {
    const cleanQ = query.trim();
    const candidates: UnifiedSearchDoc[] = cleanQ
      ? this.mini
          .search(cleanQ)
          .map((r) => this.byId.get(r.id))
          .filter((d): d is UnifiedSearchDoc => d !== undefined)
      : this.docs;

    const authorNeedle = filters.author ? foldSpanish(filters.author) : "";
    const roleNeedle = filters.role ? filters.role.toLowerCase() : "";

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

    const matchesFilter = (d: UnifiedSearchDoc, omitKey?: keyof SearchFilters): boolean => {
      if (omitKey !== "entityType" && filters.entityType && d.entity_type !== filters.entityType) {
        return false;
      }
      if (omitKey !== "bundleSlug" && filters.bundleSlug && d.bundle_slug !== filters.bundleSlug) {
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

    for (const d of candidates) {
      if (matchesFilter(d, "entityType")) {
        facets.entity_type[d.entity_type] = (facets.entity_type[d.entity_type] ?? 0) + 1;
      }
      if (matchesFilter(d, "bundleSlug")) {
        facets.bundle_slug[d.bundle_slug] = (facets.bundle_slug[d.bundle_slug] ?? 0) + 1;
      }
      if (matchesFilter(d, "accessTier")) {
        facets.access_tier_hint[d.access_tier_hint] = (facets.access_tier_hint[d.access_tier_hint] ?? 0) + 1;
      }
      if (matchesFilter(d, "accessRights")) {
        facets.access_rights[d.access_rights] = (facets.access_rights[d.access_rights] ?? 0) + 1;
      }
      if (matchesFilter(d, "tlp")) {
        facets.effective_tlp[d.effective_tlp] = (facets.effective_tlp[d.effective_tlp] ?? 0) + 1;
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
          facets.authors[nm] = (facets.authors[nm] ?? 0) + 1;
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
          facets.roles[r] = (facets.roles[r] ?? 0) + 1;
        }
      }
      if (matchesFilter(d, "validationStatus")) {
        facets.validation_status[d.validation_status] =
          (facets.validation_status[d.validation_status] ?? 0) + 1;
      }
      if (matchesFilter(d, "freshness")) {
        facets.freshness[d.freshness] = (facets.freshness[d.freshness] ?? 0) + 1;
      }
      if (matchesFilter(d, "driftBucket")) {
        facets.drift_bucket[d.drift_bucket] = (facets.drift_bucket[d.drift_bucket] ?? 0) + 1;
      }
      if (matchesFilter(d, "trustTier")) {
        facets.trust_tier[d.trust_tier] = (facets.trust_tier[d.trust_tier] ?? 0) + 1;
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
  private readonly mini: MiniSearch<CatalogVariableRow>;

  constructor(rows: CatalogVariableRow[]) {
    this.rows = rows;
    this.byKey = new Map(rows.map((r) => [r.variable_row_key, r]));
    this.mini = new MiniSearch<CatalogVariableRow>({
      idField: "variable_row_key",
      fields: ["field_name", "title", "description", "resource_name", "bundle_slug", "classification_node_key"],
      processTerm: (term) => foldSpanish(term),
      searchOptions: {
        prefix: true,
        fuzzy: 0.2,
        boost: { field_name: 4, title: 3, classification_node_key: 2.5, bundle_slug: 2, description: 1 },
      },
    });
    this.mini.addAll(rows);
  }

  search(
    query: string,
    opts: { bundleSlug?: string; fieldType?: string; onlyClassified?: boolean } = {}
  ): CatalogVariableRow[] {
    const cleanQ = query.trim();
    const base = cleanQ
      ? this.mini
          .search(cleanQ)
          .map((r) => this.byKey.get(r.id))
          .filter((v): v is CatalogVariableRow => v !== undefined)
      : this.rows;

    return base.filter((v) => {
      if (opts.bundleSlug && v.bundle_slug !== opts.bundleSlug) return false;
      if (opts.fieldType && (v.field_type || "string") !== opts.fieldType) return false;
      if (opts.onlyClassified && !v.classification_node_key) return false;
      return true;
    });
  }
}
