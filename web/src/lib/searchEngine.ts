import MiniSearch from "minisearch";
import type { BundleSummaryRow, CatalogNodeRow, CatalogVariableRow } from "../types/catalog";

export type SearchItemKind = "bundle" | "concept";

export interface UnifiedSearchDoc {
  id: string;
  kind: SearchItemKind;
  entity_type: string; // "Bundle" | okf_type ("Dataset", "View", "Classification", "Variable", etc.)
  bundle_slug: string;
  title: string;
  summary: string;
  tags: string[];
  effective_tlp: string;
  access_tier_hint: string;
  access_rights: string;
  odkn_category: string;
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
}

export interface SearchFilters {
  entityType?: string;
  bundleSlug?: string;
  accessTier?: string;
  accessRights?: string;
  tlp?: string;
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

export class CatalogSearchEngine {
  private readonly docs: UnifiedSearchDoc[];
  private readonly byId: Map<string, UnifiedSearchDoc>;
  private readonly mini: MiniSearch<UnifiedSearchDoc>;

  constructor(bundles: BundleSummaryRow[], nodes: CatalogNodeRow[]) {
    const bundleDocs: UnifiedSearchDoc[] = bundles.map((b) => ({
      id: `bundle:${b.bundle_slug}`,
      kind: "bundle",
      entity_type: "Bundle",
      bundle_slug: b.bundle_slug,
      title: b.title || b.bundle_slug,
      summary: b.description || "",
      tags: [b.bundle_slug, "bundle", "nodo"],
      effective_tlp: b.tlp_green_count > 0 ? "TLP:GREEN" : "TLP:CLEAR",
      access_tier_hint: b.restricted_tier_count > 0 ? "L2" : "L0",
      access_rights: b.restricted_tier_count > 0 ? "RESTRICTED" : "PUBLIC",
      odkn_category: "bundle",
      route: `/explorar?bundle=${encodeURIComponent(b.bundle_slug)}`,
      bundle: b,
    }));

    const conceptDocs: UnifiedSearchDoc[] = nodes.map((n) => ({
      id: `concept:${n.node_key}`,
      kind: "concept",
      entity_type: n.okf_type || "Concept",
      bundle_slug: n.bundle_slug,
      title: n.title || n.concept_id,
      summary: n.summary || "",
      tags: splitPipe(n.tags_pipe),
      effective_tlp: n.effective_tlp || "TLP:CLEAR",
      access_tier_hint: n.access_tier_hint || "L0",
      access_rights: n.access_rights || "PUBLIC",
      odkn_category: n.odkn_category || "generic",
      route:
        n.okf_type === "View"
          ? `/vistas?view=${encodeURIComponent(n.node_key)}`
          : `/concepto/${encodeURIComponent(n.node_key)}`,
      node: n,
    }));

    this.docs = [...bundleDocs, ...conceptDocs];
    this.byId = new Map(this.docs.map((d) => [d.id, d]));

    this.mini = new MiniSearch<UnifiedSearchDoc>({
      fields: ["title", "summary", "entity_type", "bundle_slug", "tagsText"],
      storeFields: ["id"],
      extractField: (doc, fieldName) => {
        if (fieldName === "tagsText") return doc.tags.join(" ");
        const val = doc[fieldName as keyof UnifiedSearchDoc];
        return typeof val === "string" ? val : "";
      },
      processTerm: (term) => foldSpanish(term),
      searchOptions: {
        prefix: true,
        fuzzy: 0.2,
        boost: { title: 4, tagsText: 2.5, entity_type: 2, bundle_slug: 2, summary: 1 },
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
      return true;
    };

    const hits = candidates.filter((d) => matchesFilter(d));

    const facets: SearchFacets = {
      entity_type: {},
      bundle_slug: {},
      access_tier_hint: {},
      access_rights: {},
      effective_tlp: {},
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
          .map((r) => this.byKey.get(String(r.id)))
          .filter((v): v is CatalogVariableRow => v !== undefined)
      : this.rows;

    return base.filter((v) => {
      if (opts.bundleSlug && v.bundle_slug !== opts.bundleSlug) return false;
      if (opts.fieldType && v.field_type !== opts.fieldType) return false;
      if (opts.onlyClassified && !v.classification_node_key) return false;
      return true;
    });
  }
}
