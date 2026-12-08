export interface TableEntry {
  ndjson: string;
  csv: string | null;
  rows: number;
  sha256: string;
}

export interface PackEntry {
  path: string;
  bundle_slug: string;
  item_count: number;
  bytes: number;
  sha256: string;
}

export interface BundleManifestEntry {
  bundle_slug: string;
  bundle_id: string;
  title: string;
  concept_count: number;
  doc_packs: string[];
  preview_packs: string[];
}

export interface CatalogManifest {
  catalog_format_version: string;
  schema_version: string;
  generated_at: string;
  min_trust: string;
  max_tlp: string;
  bundles: BundleManifestEntry[];
  tables: {
    catalog_nodes: TableEntry;
    catalog_edges: TableEntry;
    catalog_variables: TableEntry;
    bundle_summaries: TableEntry;
  };
  packs: {
    docs: PackEntry[];
    previews: PackEntry[];
  };
}

export interface BundleSummaryRow {
  bundle_slug: string;
  bundle_id: string;
  title: string;
  description: string;
  base_uri: string | null;
  did: string | null;
  concept_count: number;
  dataset_count: number;
  variable_count: number;
  crosswalk_count: number;
  verified_count: number;
  signed_count: number;
  tlp_clear_count: number;
  tlp_green_count: number;
  restricted_tier_count: number;
  overview_markdown?: string;
}

export interface CatalogNodeRow {
  node_key: string;
  bundle_slug: string;
  concept_id: string;
  rel_path: string;
  title: string;
  summary: string;
  okf_type: string;
  odkn_category: string;
  status: string;
  effective_tlp: string;
  access_rights: "PUBLIC" | "RESTRICTED" | "NON_PUBLIC";
  access_tier_hint: "L0" | "L1" | "L2" | "L3" | null;
  access_kinds_pipe: string;
  auth_schemes_pipe: string;
  has_odrl_policy: boolean;
  allow_external_llm_context: boolean;
  trust_tier: string;
  crypto_tier: string;
  crypto_verified: boolean;
  origin_verified: boolean;
  primary_signer_role: string | null;
  primary_signer_subject: string | null;
  is_stale: boolean;
  drift_status: string;
  primary_media_type: string | null;
  temporal_start: string | null;
  temporal_end: string | null;
  periodicity: string | null;
  bbox_west: number | null;
  bbox_south: number | null;
  bbox_east: number | null;
  bbox_north: number | null;
  tags_pipe: string;
  doc_pack: string;
  preview_pack: string | null;
}

export interface CatalogEdgeRow {
  edge_id: string;
  bundle_slug: string;
  source_node_key: string;
  edge_kind: string;
  predicate: string;
  target_kind: "internal" | "sibling_bundle" | "external_iri";
  target_node_key: string | null;
  target_iri: string | null;
  target_label: string | null;
}

export interface CatalogVariableRow {
  variable_row_key: string;
  bundle_slug: string;
  owner_node_key: string;
  owner_concept_id: string;
  contract_path: string;
  contract_standard: string;
  resource_name: string;
  field_name: string;
  field_type: string;
  required: boolean;
  title: string;
  description: string;
  variable_node_key: string | null;
  classification_node_key: string | null;
  effective_tlp: string;
}

export interface CodeBlockItem {
  lang: string;
  ordinal: number;
  code: string;
}

export interface SanitizedAccessResource {
  id: string;
  access_kind: string;
  auth_scheme?: string | null;
  distribution_ref?: string | null;
  contract_ref?: string | null;
  connector_id?: string | null;
  max_bytes_hint?: number | null;
}

export interface SanitizedAccessDescriptor {
  schema_version?: string;
  concept_id?: string;
  resources?: SanitizedAccessResource[];
}

export interface SanitizedGovernanceHint {
  schema_version?: string;
  concept_id?: string;
  authoritative?: boolean;
  access_tier_hint?: string | null;
  odrl_policy_ref?: { ref?: string | null; media_type?: string | null } | null;
  client_guardrails?: {
    allow_external_llm_context?: boolean;
  };
}

export interface DistributionEntry {
  name?: string;
  path?: string;
  ref?: string;
  media_type?: string;
  sha256?: string;
  byte_size?: number;
}

export interface InlineCrosswalkWarning {
  crosswalk_node_key: string;
  title: string;
  classification_node_key: string;
  non_bijective_cardinalities: string[];
  valid_from: string | null;
  valid_to: string | null;
}

export interface InlineRuleRef {
  rule_node_key: string;
  title: string;
}

export interface DocItem {
  node_key: string;
  bundle_slug: string;
  concept_id: string;
  title: string;
  okf_type: string;
  odkn_category: string;
  markdown_body: string;
  synthesized_schema_md: string | null;
  code_blocks: CodeBlockItem[];
  distributions: DistributionEntry[];
  contracts: Record<string, unknown>[];
  access_descriptor: SanitizedAccessDescriptor | null;
  governance_hint: SanitizedGovernanceHint | null;
  observed_profile: Record<string, unknown> | null;
  inline_variables: CatalogVariableRow[];
  inline_crosswalk_warnings: InlineCrosswalkWarning[];
  inline_rules: InlineRuleRef[];
  extensions: Record<string, unknown>;
}

export interface DocPack {
  pack_kind: "docs";
  bundle_slug: string;
  items: Record<string, DocItem>;
}

export interface PreviewColumn {
  name: string;
  logical_type: string;
}

export interface PreviewItem {
  node_key: string;
  source_rel_path: string;
  columns: PreviewColumn[];
  rows: string[][];
  rows_sampled: number;
  truncated: boolean;
}

export interface PreviewPack {
  pack_kind: "previews";
  bundle_slug: string;
  items: Record<string, PreviewItem>;
}

export interface PortalConfig {
  site_title: string;
  site_tagline?: string;
  site_subtitle: string;
  organization: string;
  catalog_url?: string;
  repository_url: string;
  doi_url: string;
  locale: string;
  featured_concept_keys: string[];
  featured_view_keys: string[];
  map: {
    tile_url: string;
    attribution: string;
    default_center: [number, number];
    default_zoom: number;
  };
  vistas: {
    max_remote_bytes: number;
    query_timeout_ms: number;
    max_rows: number;
    max_share_url_bytes: number;
  };
}

export interface ExternalFederationNode {
  id: string;
  title: string;
  repo: string;
  sha?: string;
  subpath?: string;
  status: "active" | "pending";
  notes?: string;
}

export interface FederationStatus {
  generated_at: string;
  local_only: boolean;
  local_bundles: string[];
  active_external: ExternalFederationNode[];
  pending_external: ExternalFederationNode[];
}
