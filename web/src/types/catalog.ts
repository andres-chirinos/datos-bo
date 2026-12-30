export interface TableEntry {
  ndjson: string;
  csv: string | null;
  csv_sha256?: string | null;
  rows: number;
  sha256: string;
}

export interface PackEntry {
  path: string;
  bundle_slug: string;
  count?: number;
  item_count?: number;
  bytes: number;
  sha256: string;
}

export interface BundleManifestEntry {
  bundle_slug: string;
  bundle_id: string;
  title: string;
  concept_count: number;
  overview_markdown?: string;
  snapshot_valid_end?: string | null;
  doc_packs?: string[];
  preview_packs?: string[];
}

export interface CatalogManifest {
  catalog_format_version: string;
  odkn_version?: string;
  okf_schema_version?: string;
  schema_version?: string;
  generated_at: string;
  min_trust: string;
  max_tlp: string;
  exported_tlp_ceiling?: string;
  discovery?: Record<string, unknown>;
  table_schemas?: Record<string, unknown>;
  bundles: BundleManifestEntry[];
  tables: {
    catalog_nodes: TableEntry;
    catalog_edges: TableEntry;
    catalog_variables: TableEntry;
    bundle_summaries: TableEntry;
    bundle_summaries_lite?: TableEntry;
  };
  packs: {
    docs: PackEntry[];
    previews: PackEntry[];
  };
}

export interface BundleConceptGroupItem {
  node_key: string;
  relative_path: string;
  title: string;
  okf_type: string;
  summary?: string;
}

export interface BundleSummaryRow {
  bundle_slug: string;
  bundle_id: string;
  title: string;
  description: string;
  base_uri: string | null;
  did: string | null;
  concept_count: number;
  node_count?: number;
  edge_count?: number;
  variable_count: number;
  license?: string | null;
  exported_tlp_ceiling?: string | null;
  okf_version?: string | null;
  min_trust_applied?: string | null;
  last_drift_run_at?: string | null;
  git_main_sha?: string | null;
  snapshot_valid_end?: string | null;
  overview_markdown?: string;
  repo_url?: string | null;
  commit_sha?: string | null;
  dashboard_url?: string | null;
  dashboard_title?: string | null;
  dashboard_preview?: string | null;
  expanded_bundle_slug?: string | null;
  related_bundle_slug?: string | null;
  concept_groups?: Record<string, BundleConceptGroupItem[]>;
  // Optional legacy rollup fields for backward-compatible test fixtures
  dataset_count?: number;
  crosswalk_count?: number;
  verified_count?: number;
  signed_count?: number;
  tlp_clear_count?: number;
  tlp_green_count?: number;
  restricted_tier_count?: number;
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
  has_odrl_policy?: boolean;
  odrl_policy_sha256?: string | null;
  client_guardrails?: {
    allow_external_llm_context?: boolean;
  };
  enforcement?: {
    pdp_uri?: string;
    auth_schemes?: string[];
    challenge_contract?: string;
  } | null;
}

export interface DistributionEntry {
  name?: string;
  path?: string;
  ref?: string;
  format?: string;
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

export interface ObservedDistributionProfile {
  target_ref?: string;
  target_sha256?: string;
  observed_profile?: {
    profiled_at?: string;
    row_count?: number;
    byte_size?: number;
    observed_temporal?: Record<string, unknown>;
    checks?: Record<string, unknown>[];
  };
}

export interface ObservedProfileEnvelope {
  status?: string;
  checked_at?: string;
  distributions?: ObservedDistributionProfile[];
}

export interface VerifiedAttributionItem {
  provider_id?: string;
  role?: string;
  status?: string;
  subject_id?: string | null;
  trusted_by_node?: boolean;
}

export interface DeclaredAttribution {
  name: string;
  role: string;
  uri?: string;
}

export interface NodeQualityAndAttributionEntry {
  attributions: DeclaredAttribution[];
  has_contract: boolean;
  has_observed_profile: boolean;
  has_classification: boolean;
  direct_l0: boolean;
}

export interface AttributionsIndex {
  schema_version?: string;
  generated_at: string;
  by_node: Record<string, NodeQualityAndAttributionEntry>;
  by_bundle: Record<string, DeclaredAttribution[]>;
}

export interface OdknLabelsMap {
  pref_label?: Record<string, string> | string;
  alt_label?: Record<string, string[] | string> | string[];
  [key: string]: unknown;
}

export interface WikiSourceRef {
  id: string;
  title?: string;
  resource?: string;
  url?: string;
  doi?: string;
}

export interface WikidataQualifier {
  label: string;
  value: string;
}

export interface WikidataReference {
  label: string;
  url?: string;
  sha256?: string;
}

export interface WikidataStatement {
  property_id: string;
  property_label: string;
  value: string;
  value_label: string;
  href?: string;
  node_key?: string;
  qid?: string;
  qualifiers?: WikidataQualifier[];
  references?: WikidataReference[];
}

export interface StructuredMetadataBoxes {
  semantic: WikidataStatement[];
  distributions: WikidataStatement[];
  schema_contracts: WikidataStatement[];
  provenance_governance: WikidataStatement[];
}

export interface DocWikiMeta {
  labels?: OdknLabelsMap;
  wikidata_qid?: string | null;
  sources?: WikiSourceRef[];
  territorial_label?: string;
  statements?: StructuredMetadataBoxes;
}

export interface DocItem {
  node_key: string;
  bundle_slug: string;
  concept_id: string;
  title?: string;
  okf_type?: string;
  odkn_category?: string;
  markdown_body: string;
  synthesized_schema_markdown?: string | null;
  synthesized_schema_md?: string | null;
  code_blocks: CodeBlockItem[];
  distributions: DistributionEntry[];
  contracts: Record<string, unknown>[];
  computation?: Record<string, unknown> | null;
  attributions?: VerifiedAttributionItem[];
  access_descriptor: SanitizedAccessDescriptor | null;
  governance_hint: SanitizedGovernanceHint | null;
  observed_profile: ObservedProfileEnvelope | null;
  inline_variables: CatalogVariableRow[];
  inline_crosswalk_warnings: InlineCrosswalkWarning[];
  inline_rules: InlineRuleRef[];
  labels?: OdknLabelsMap;
  wiki_meta?: DocWikiMeta;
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
  distribution_path?: string;
  source_rel_path?: string;
  sha256?: string;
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

export interface SupporterEntry {
  name: string;
  role: string;
  description: string;
  url?: string;
  logo_path?: string;
}

export interface SourceInstitutionEntry {
  name: string;
  full_name?: string;
  logo_path?: string;
}

export type EnvironmentDashboardKind = "federated_odkn" | "ecosystem";

export interface EnvironmentDashboardEntry {
  id: string;
  title: string;
  description: string;
  dashboard_url: string;
  repo_url?: string | null;
  bundle_slug?: string | null;
  kind: EnvironmentDashboardKind;
  institution?: string | null;
  coverage?: string | null;
  preview_image?: string | null;
}

export interface PortalConfig {
  site_title: string;
  site_tagline?: string;
  site_subtitle: string;
  organization: string;
  catalog_url?: string;
  mcp_url?: string;
  repository_url: string;
  doi_url: string;
  locale: string;
  featured_concept_keys: string[];
  featured_view_keys: string[];
  environment_dashboards?: EnvironmentDashboardEntry[];
  supporters?: SupporterEntry[];
  source_institutions?: SourceInstitutionEntry[];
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
  dashboard_url?: string | null;
  dashboard_title?: string | null;
  dashboard_preview?: string | null;
  related_bundle_slug?: string | null;
}

export interface PreflightBundleResult {
  bundle_id: string;
  errors: number;
  warnings: number;
  warning_codes?: string[];
  ok: boolean;
}

export interface FederationStatus {
  generated_at: string;
  local_only: boolean;
  local_bundles: string[];
  active_external: ExternalFederationNode[];
  pending_external: ExternalFederationNode[];
  preflight_summary?: PreflightBundleResult[];
}

export interface ViewPreviewBar {
  label: string;
  value: number;
}

export interface ViewPreviewSeries {
  name: string;
  points: Array<{ x: string; y: number }>;
}

export interface ViewPreviewScatterPoint {
  label: string;
  x: number;
  y: number;
  size?: number;
  group?: string;
}

export interface ViewPreviewSlice {
  label: string;
  value: number;
  pct: number;
}

export interface ViewPreviewGeoPoint {
  label: string;
  capital?: string;
  sigla?: string;
  lat: number;
  lon: number;
  value: number;
}

export type ViewPreviewChartKind =
  | "hbar"
  | "bar"
  | "line"
  | "area"
  | "scatter"
  | "donut"
  | "map";

export type OwidMapLevel = "departamento" | "municipio";

export interface ViewPreviewItem {
  view_key: string;
  bundle_slug?: string;
  view_path?: string;
  source_node_key: string;
  source_node_keys?: string[];
  source_bundle_slugs?: string[];
  classification?: string | null;
  map_level?: OwidMapLevel | null;
  status: string;
  origin?: string;
  chart_kind: ViewPreviewChartKind;
  x_title: string;
  y_title: string;
  size_title?: string;
  unit?: string;
  total_value?: number;
  bars: ViewPreviewBar[];
  series: ViewPreviewSeries[];
  points?: ViewPreviewScatterPoint[];
  slices?: ViewPreviewSlice[];
  geo_points?: ViewPreviewGeoPoint[];
}

export interface ViewPreviewBundle {
  schema_version?: string;
  generated_at: string;
  items: Record<string, ViewPreviewItem>;
}

export type OwidColumnType = "number" | "string" | "temporal";

export interface PrecomputedViewColumn {
  name: string;
  label: string;
  type: OwidColumnType;
}

export interface OwidViewSourceSummary {
  producer: string;
  title?: string;
  url?: string;
  periodicity?: string;
  updated_at?: string;
}

export interface FullPrecomputedViewPayload {
  node_key: string;
  bundle_slug: string;
  view_path: string;
  title: string;
  subtitle: string;
  status: string;
  chart_kind: ViewPreviewChartKind;
  classification?: string | null;
  map_level?: OwidMapLevel | null;
  unit?: string;
  time_field?: string | null;
  entity_field?: string | null;
  entity_code_field?: string | null;
  value_fields: string[];
  columns: PrecomputedViewColumn[];
  rows: Array<Record<string, string | number | null>>;
  key_insights: string[];
  methodology_notes?: string;
  sources_summary: OwidViewSourceSummary[];
  source_node_keys?: string[];
  source_bundle_slugs?: string[];
  sql_query: string;
}

/** Direct map `node_key -> FullPrecomputedViewPayload` stored in `packs/views-<bundle>.json` */
export type OwidPrecomputedViewPack = Record<string, FullPrecomputedViewPayload>;

export interface GeoJsonGeometry {
  type: "Polygon" | "MultiPolygon";
  coordinates: number[][][] | number[][][][];
}

export interface BoliviaDepartmentProperties {
  codigo: string;
  codigo_ine: string;
  nombre: string;
  departamento: string;
  sigla: string;
  capital: string;
  superficie_km2: number;
  poblacion_2024: number;
}

export interface BoliviaMunicipalityProperties {
  codigo: string;
  codigo_ine: string;
  nombre: string;
  municipio: string;
  codigo_departamento: string;
  departamento: string;
  codigo_provincia: string;
  provincia: string;
  poblacion_2024: number;
}

export interface BoliviaDepartmentFeature {
  type: "Feature";
  id: string;
  codigo: string;
  codigo_ine: string;
  nombre: string;
  sigla: string;
  capital: string;
  superficie_km2: number;
  poblacion_2024: number;
  centroid: [number, number];
  label_xy: [number, number];
  bbox_xy: [number, number, number, number];
  vertex_count: number;
  svg_path: string;
  path: string;
  properties: BoliviaDepartmentProperties;
  geometry: GeoJsonGeometry;
}

export interface BoliviaMunicipalityFeature {
  type: "Feature";
  id: string;
  codigo: string;
  codigo_ine: string;
  nombre: string;
  codigo_departamento: string;
  departamento: string;
  codigo_provincia: string;
  provincia: string;
  poblacion_2024: number;
  centroid: [number, number];
  label_xy: [number, number];
  bbox_xy: [number, number, number, number];
  vertex_count: number;
  svg_path: string;
  path: string;
  properties: BoliviaMunicipalityProperties;
  geometry: GeoJsonGeometry;
}

export interface BoliviaCartographyCollection<L extends OwidMapLevel, F> {
  type: "FeatureCollection";
  schema_version: string;
  level: L;
  source: string;
  source_sha256?: string;
  crs: string;
  bbox: [number, number, number, number];
  view_box: string;
  viewBox: string;
  width: number;
  height: number;
  feature_count: number;
  total_vertices: number;
  features: F[];
}

export type BoliviaDepartamentosGeo = BoliviaCartographyCollection<
  "departamento",
  BoliviaDepartmentFeature
>;

export type BoliviaMunicipiosGeo = BoliviaCartographyCollection<
  "municipio",
  BoliviaMunicipalityFeature
>;

export type SharedEntityKind =
  | "departamento"
  | "municipio"
  | "institucion"
  | "clasificador_item";

export interface SharedEntityRecord {
  id: string;
  classification_key: string;
  bundle_slug: string;
  bundle_title: string;
  classification_path: string;
  code: string;
  name: string;
  display_title: string;
  entity_kind: SharedEntityKind;
  type_label_es: string;
  subtitle: string;
  aliases: string[];
  route: string;
  parent_department_code?: string;
  parent_department_name?: string;
  parent_province_code?: string;
  parent_province_name?: string;
  sigla?: string;
  capital?: string;
  poblacion_2024?: number;
  superficie_km2?: number;
  sector?: string;
  nivel?: string;
}

export type CoverageMode = "observed" | "declared";

export interface JoinGraphClassificationDataset {
  node_key: string;
  bundle_slug: string;
  title: string;
  okf_type?: string;
  field_name?: string;
  resource_name?: string | null;
  predicate?: string;
  mode?: "exact" | "crosswalk" | "close_match_approx" | string;
  crosswalk_node_key?: string | null;
  coverage_mode?: CoverageMode;
}

export interface JoinGraphClassificationView {
  node_key: string;
  bundle_slug: string;
  title: string;
  source_node_keys: string[];
  is_cross_dataset?: boolean;
}

export interface JoinGraphConceptPresence {
  node_key: string;
  bundle_slug?: string;
  title?: string;
  field_name?: string;
  coverage_mode: CoverageMode;
  observed_rows: number | null;
}

export interface JoinGraphConceptCoverage {
  observed_datasets: number;
  declared_datasets: number;
  total_datasets: number;
  total_observed_rows?: number;
  total_views: number;
}

export interface JoinGraphConcept {
  code: string;
  canonical_name: string;
  label: string;
  aliases: string[];
  present_in?: JoinGraphConceptPresence[];
  view_node_keys?: string[];
  coverage?: JoinGraphConceptCoverage;
}

export interface JoinGraphClassification {
  title: string;
  bundle_slug?: string;
  concepts: JoinGraphConcept[];
  datasets?: JoinGraphClassificationDataset[];
  views?: JoinGraphClassificationView[];
}

export interface JoinGraphPair {
  classification: string;
  source_node_key: string;
  target_node_key: string;
  target_title?: string;
  source_field?: string;
  target_field?: string;
  mode: string;
  strict_allowed: boolean;
  left_crosswalk_node_key?: string | null;
  right_crosswalk_node_key?: string | null;
  left_metric_field?: string | null;
  right_metric_field?: string | null;
  non_bijective_cardinalities?: string[];
  cte_sql?: string;
  cte_concept_sql_template?: string;
  raw_sql?: string;
  raw_concept_sql_template?: string;
}

export interface JoinGraph {
  schema_version?: string;
  generated_at?: string;
  classifications: Record<string, JoinGraphClassification>;
  pairs?: JoinGraphPair[];
}

export interface UsageMetricsDailyPoint {
  date: string;
  github_views: number;
  github_clones: number;
  pypi_downloads: number;
  zenodo_downloads?: number;
  zenodo_views?: number;
}

export interface UsageMetricsRepoRow {
  repo_id: string;
  owner: string;
  url: string;
  ecosystem_role: string;
  role_label: string;
  federation_status?: string;
  bundle_ids?: string;
  extraction_status: string;
  has_pages: boolean;
  language: string;
  pushed_date: string;
  stars: number;
  forks: number;
  release_downloads: number;
  views_14d: number;
  clones_14d: number;
  unique_contributors?: number;
  unique_external_actors?: number;
}

export interface UsageMetricsRoleBreakdown {
  role: string;
  label: string;
  repos_tracked: number;
  repos_available: number;
  stars_sum: number;
  forks_sum: number;
  release_downloads_sum: number;
  unique_external_actors: number;
  bots_excluded: number;
}

export interface UsageMetricsHealth {
  concepts_checked: number;
  drifted_count: number;
  error_count: number;
  drift_run_at: string;
  zero_silent_drops_verified: boolean;
  has_personal_data: boolean;
  anomalies_count: number;
  parquet_tables_total: number;
  parquet_tables_verified: number;
  observed_rows_total: number;
  observed_bytes_total: number;
  role_breakdown?: UsageMetricsRoleBreakdown[];
}

export interface UsageMetricsSummary {
  repos_tracked: number;
  repos_available?: number;
  unique_external_actors: number;
  unique_actors_all: number;
  unique_forkers?: number;
  unique_contributors?: number;
  unique_issue_pr_authors?: number;
  multi_repo_external_actors_2plus?: number;
  multi_repo_external_actors_3plus?: number;
  stars_sum: number;
  forks_sum: number;
  watchers_sum?: number;
  release_downloads_sum?: number;
  bots_excluded: number;
  github_views_total: number;
  github_views_unique: number;
  github_clones_total: number;
  github_clones_unique: number;
  github_traffic_available?: boolean;
  pypi_downloads_total: number;
  pypi_by_package?: Record<string, number>;
  zenodo_downloads_total: number;
  zenodo_views_total: number;
  zenodo_doi?: string;
}

export interface UsageMetricsQualityLicenseRow {
  license: string;
  bundles: number;
  pct: number;
}

export interface UsageMetricsQualityBucket {
  score: number;
  label: string;
  nodes: number;
}

export interface UsageMetricsQuality {
  bundles_total: number;
  bundles_validated_ok: number;
  bundles_with_warnings: number;
  bundles_with_explicit_license: number;
  bundles_with_dashboard: number;
  nodes_total: number;
  nodes_with_summary: number;
  nodes_with_schema: number;
  nodes_with_download: number;
  nodes_with_observed_profile: number;
  nodes_drift_ok: number;
  nodes_verified_signature: number;
  nodes_public_open: number;
  variables_total: number;
  variables_documented: number;
  repos_available: number;
  repos_tracked: number;
  repos_active_90d: number;
  repos_with_license: number;
  licenses_distribution: UsageMetricsQualityLicenseRow[];
  quality_score_buckets: UsageMetricsQualityBucket[];
}

export interface UsageMetricsPackageParticipationItem {
  bundle_slug: string;
  title: string;
  kind: "local" | "federated" | string;
  publisher: string;
  curator: string;
  nodes: number;
  datasets: number;
  variables: number;
  views: number;
  effective_rows: number;
  byte_size: number;
  stars: number;
  release_downloads: number;
  quality_avg: number;
  share_nodes_pct: number;
  share_datasets_pct: number;
  share_variables_pct: number;
  share_rows_pct: number;
  share_bytes_pct: number;
}

export interface UsageMetricsPackageParticipation {
  totals: {
    bundles: number;
    nodes: number;
    datasets: number;
    variables: number;
    views: number;
    effective_rows: number;
    byte_size: number;
    stars: number;
  };
  items: UsageMetricsPackageParticipationItem[];
}

export interface UsageMetricsRelationshipNode {
  id: string;
  label: string;
  kind: "local" | "federated" | string;
  degree: number;
  node_count: number;
  publisher: string;
}

export interface UsageMetricsRelationshipEdge {
  source: string;
  target: string;
  weight: number;
  direct_links: number;
  join_pairs: number;
  shared_classifications: string[];
}

export interface UsageMetricsBridgingEntity {
  classification_key: string;
  label: string;
  bundle_count: number;
  bundles: string[];
}

export interface UsageMetricsRelationshipGraph {
  stats: {
    connected_bundles: number;
    total_bundles: number;
    edges_count: number;
    shared_classifications: number;
    direct_cross_edges: number;
  };
  nodes: UsageMetricsRelationshipNode[];
  edges: UsageMetricsRelationshipEdge[];
  bridging_entities: UsageMetricsBridgingEntity[];
}

export interface UsageMetricsInstitutionRow {
  name: string;
  uri?: string | null;
  bundles_count: number;
  nodes_count: number;
  datasets_count: number;
  variables_count: number;
  effective_rows: number;
  byte_size?: number;
  bundle_slugs: string[];
}

export interface UsageMetricsRepoOwnerRow {
  owner: string;
  url: string;
  repos_count: number;
  stars_sum: number;
  forks_sum: number;
  release_downloads_sum: number;
  unique_external_actors: number;
}

export interface UsageMetricsInstitutionsAndAuthors {
  totals: {
    unique_publishers: number;
    unique_curators: number;
    unique_repo_owners: number;
  };
  publishers: UsageMetricsInstitutionRow[];
  curators: UsageMetricsInstitutionRow[];
  repo_owners: UsageMetricsRepoOwnerRow[];
}

export interface UsageMetricsData {
  source_bundle: string;
  source_repo: string;
  dashboard_url?: string;
  generated_at: string;
  snapshot_date: string;
  summary: UsageMetricsSummary;
  health?: UsageMetricsHealth;
  daily_series: UsageMetricsDailyPoint[];
  repos?: UsageMetricsRepoRow[];
  quality?: UsageMetricsQuality;
  package_participation?: UsageMetricsPackageParticipation;
  relationship_graph?: UsageMetricsRelationshipGraph;
  institutions_and_authors?: UsageMetricsInstitutionsAndAuthors;
}

export interface NodeVolumeQuality {
  observed_rows: number;
  declared_rows: number;
  effective_rows: number;
  rows_source: "observed" | "declared" | null;
  byte_size: number;
  has_observed_profile: boolean;
  drift_ok: boolean;
  has_verified_download: boolean;
  has_schema: boolean;
  quality_score: number;
}

export interface BundleVolumeQuality {
  observed_rows: number;
  declared_rows: number;
  effective_rows: number;
  byte_size: number;
  nodes_with_profile: number;
  nodes_drift_ok: number;
  nodes_with_download: number;
  nodes_with_schema: number;
  node_count: number;
}

export interface VolumeQualityIndex {
  generated_at: string;
  totals: {
    observed_rows: number;
    declared_rows: number;
    effective_rows: number;
    byte_size: number;
    nodes_with_profile: number;
    nodes_drift_ok: number;
    nodes_with_download: number;
    nodes_with_schema: number;
    total_nodes: number;
  };
  by_bundle: Record<string, BundleVolumeQuality>;
  by_node: Record<string, NodeVolumeQuality>;
}

