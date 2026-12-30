/**
 * Offline client-side read-only WebMCP engine for Datos Bolivia.
 *
 * Implements full wire-contract parity with `andres-chirinos/datos-bo-mcp-worker`
 * (6 catalog tools + 16 KiB valid-JSON bounded truncation + fail-closed ODKN
 * governance) plus 3 static precomputed chart & universal citation tools
 * (`list_charts`, `get_chart_data`, `get_citation`).
 *
 * Zero backend worker required. Zero DuckDB/WASM imports.
 */

import type {
  BundleSummaryRow,
  CatalogNodeRow,
  CatalogVariableRow,
  DocItem,
  DocPack,
  FullPrecomputedViewPayload,
  JoinGraph,
  JoinGraphConcept,
  PreviewItem,
  PreviewPack,
  ViewPreviewBundle,
  ViewPreviewItem,
} from "../types/catalog";
import { assetUrl, parseNdjson, type CoreCatalogData } from "./catalogClient";
import { buildCitations, normalizeCanonicalCatalogUrl } from "./citations";
import { scrubLayer1TextEs } from "./humanLabels";
import { buildBundlePath, buildCanonicalNodePath } from "./routing";

export const MAX_PAYLOAD_BYTES = 16_384;
export const MAX_BODY_BYTES = 4_096;

const MAX_CACHE_ENTRIES = 64;

const TRUNCATION_ARRAY_KEYS = [
  "results",
  "variables",
  "pairs",
  "rows",
  "points",
  "series",
  "charts",
  "shared_concepts",
  "distributions",
] as const;

export class InvalidParamsError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidParamsError";
  }
}

export class ToolDomainError extends Error {
  public readonly errorType: string;

  constructor(errorType: string, message: string) {
    super(message);
    this.name = "ToolDomainError";
    this.errorType = errorType;
  }
}

export interface OfflineMcpStoreOptions {
  fetchImpl?: typeof fetch;
  assetBaseUrl?: string;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8");

export function utf8ByteLength(text: string): number {
  return encoder.encode(text).byteLength;
}

export function truncateUtf8(
  text: string,
  maxBytes: number
): { text: string; truncated: boolean } {
  const bytes = encoder.encode(text);
  if (bytes.byteLength <= maxBytes) {
    return { text, truncated: false };
  }
  const sliced = decoder.decode(bytes.slice(0, maxBytes)).replace(/\uFFFD+$/, "");
  return { text: sliced, truncated: true };
}

/**
 * Serializes a tool payload to valid JSON guaranteed not to exceed `maxBytes`
 * (default 16 KiB). Truncates `markdown_body` to 4 KiB first, then pops from
 * recognized array keys in deterministic order while setting `truncated: true`.
 */
export function serializeBoundedJson(
  payload: Record<string, unknown>,
  maxBytes = MAX_PAYLOAD_BYTES
): string {
  const data: Record<string, unknown> = { ...payload };
  if (typeof data.markdown_body === "string") {
    const res = truncateUtf8(data.markdown_body, MAX_BODY_BYTES);
    data.markdown_body = res.text;
    if (res.truncated) data.truncated = true;
  }

  let serialized = JSON.stringify(data);
  if (utf8ByteLength(serialized) <= maxBytes) return serialized;

  data.truncated = true;
  for (const key of TRUNCATION_ARRAY_KEYS) {
    const arr = data[key];
    if (!Array.isArray(arr)) continue;
    const copy = [...arr];
    data[key] = copy;
    while (copy.length > 0) {
      copy.pop();
      serialized = JSON.stringify(data);
      if (utf8ByteLength(serialized) <= maxBytes) return serialized;
    }
  }

  if (typeof data.markdown_body === "string" && data.markdown_body.length > 0) {
    data.markdown_body = "";
    serialized = JSON.stringify(data);
    if (utf8ByteLength(serialized) <= maxBytes) return serialized;
  }

  if (Array.isArray(data.key_insights) && data.key_insights.length > 0) {
    data.key_insights = [];
    serialized = JSON.stringify(data);
    if (utf8ByteLength(serialized) <= maxBytes) return serialized;
  }

  return JSON.stringify({ truncated: true, error: "payload_exceeds_limit" });
}

export function boundToolPayload(
  payload: Record<string, unknown>,
  maxBytes = MAX_PAYLOAD_BYTES
): Record<string, unknown> {
  return JSON.parse(serializeBoundedJson(payload, maxBytes)) as Record<string, unknown>;
}

export function isNodeMcpAllowed(node: CatalogNodeRow): boolean {
  if (node.allow_external_llm_context !== true) return false;
  const tier = node.access_tier_hint ?? "L0";
  if (tier !== "L0" && tier !== "L1") return false;
  return node.access_rights === "PUBLIC";
}

export function isSafeHttpsUrl(raw: unknown): raw is string {
  if (typeof raw !== "string") return false;
  const trimmed = raw.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return (
      parsed.protocol === "https:" &&
      Boolean(parsed.hostname) &&
      !parsed.username &&
      !parsed.password
    );
  } catch {
    return false;
  }
}

export function foldSpanish(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

function escapeSqlLiteral(val: string): string {
  return `'${val.replace(/'/g, "''")}'`;
}

function validateAllowedKeys(args: Record<string, unknown>, allowed: string[]): void {
  const allowedSet = new Set(allowed);
  const extra = Object.keys(args).filter((k) => !allowedSet.has(k));
  if (extra.length > 0) {
    throw new InvalidParamsError(`parámetros no permitidos: ${extra.join(", ")}`);
  }
}

function requireStr(args: Record<string, unknown>, name: string): string {
  const val = args[name];
  if (typeof val !== "string" || !val.trim()) {
    throw new InvalidParamsError(`${name} es requerido y debe ser una cadena no vacía`);
  }
  return val.trim();
}

function optionalStr(args: Record<string, unknown>, name: string): string | null {
  const val = args[name];
  if (val === undefined || val === null) return null;
  if (typeof val !== "string") {
    throw new InvalidParamsError(`${name} debe ser una cadena`);
  }
  const clean = val.trim();
  return clean || null;
}

function optionalBool(
  args: Record<string, unknown>,
  name: string,
  fallback: boolean
): boolean {
  const val = args[name];
  if (val === undefined || val === null) return fallback;
  if (typeof val !== "boolean") {
    throw new InvalidParamsError(`${name} debe ser booleano`);
  }
  return val;
}

function clampInt(
  raw: unknown,
  fallback: number,
  min: number,
  max: number,
  name: string
): number {
  if (raw === undefined || raw === null) return fallback;
  if (typeof raw !== "number" || !Number.isInteger(raw)) {
    throw new InvalidParamsError(`${name} debe ser entero`);
  }
  if (raw < min || raw > max) {
    throw new InvalidParamsError(`${name} debe estar entre ${min} y ${max}`);
  }
  return raw;
}

function resolveCatalogBaseUrl(catalog: CoreCatalogData): string {
  return normalizeCanonicalCatalogUrl(catalog.config?.catalog_url);
}

type ViewPreviewsShape = {
  schema_version?: string;
  generated_at?: string;
  items?: Record<string, ViewPreviewItem>;
  views?: Record<string, ViewPreviewItem>;
};

type VariableRowCompat = CatalogVariableRow & {
  label?: string | null;
  unit?: string | null;
};

/**
 * Self-contained client-side catalog store with in-memory LRU caching over
 * static JSON/NDJSON portal artifacts. Enforces fail-closed ODKN governance.
 */
export class OfflineMcpStore {
  public readonly catalog: CoreCatalogData;
  public readonly catalogBaseUrl: string;
  private readonly fetchImpl?: typeof fetch;
  private readonly assetBaseUrl?: string;
  private readonly cache = new Map<string, unknown>();

  constructor(catalog: CoreCatalogData, options?: OfflineMcpStoreOptions) {
    this.catalog = catalog;
    this.catalogBaseUrl = resolveCatalogBaseUrl(catalog);
    this.fetchImpl = options?.fetchImpl;
    this.assetBaseUrl = options?.assetBaseUrl?.replace(/\/+$/, "");
  }

  private getCached<T>(key: string): T | undefined {
    if (!this.cache.has(key)) return undefined;
    const val = this.cache.get(key) as T;
    this.cache.delete(key);
    this.cache.set(key, val);
    return val;
  }

  private setCached<T>(key: string, value: T): T {
    if (this.cache.size >= MAX_CACHE_ENTRIES && !this.cache.has(key)) {
      const oldest = this.cache.keys().next().value;
      if (oldest !== undefined) this.cache.delete(oldest);
    }
    this.cache.set(key, value);
    return value;
  }

  private resolveStaticUrl(relPath: string, sha256?: string): string {
    const clean = relPath.replace(/^\/+/, "");
    if (this.assetBaseUrl) {
      const suffix = sha256 ? `?v=${sha256.slice(0, 12)}` : "";
      return `${this.assetBaseUrl}/${clean}${suffix}`;
    }
    return assetUrl(clean, sha256);
  }

  private async fetchText(
    relPath: string,
    optional = false,
    sha256?: string
  ): Promise<string | null> {
    const clean = relPath.replace(/^\/+/, "");
    const cacheKey = `text:${clean}`;
    if (this.cache.has(cacheKey)) {
      return this.getCached<string | null>(cacheKey) ?? null;
    }

    const doFetch = this.fetchImpl ?? globalThis.fetch;
    if (typeof doFetch !== "function") {
      if (optional) return this.setCached(cacheKey, null);
      throw new Error(`fetch no disponible para cargar ${clean}`);
    }

    const url = this.resolveStaticUrl(clean, sha256);
    const resp = await doFetch(url, {
      headers: { Accept: "application/json, text/plain;q=0.9" },
    });
    if (resp.status === 404 && optional) {
      return this.setCached(cacheKey, null);
    }
    if (!resp.ok) {
      throw new Error(`Error al cargar artefacto estático (${resp.status}) para ${clean}`);
    }
    const text = await resp.text();
    return this.setCached(cacheKey, text);
  }

  getAllRawNodes(): CatalogNodeRow[] {
    return this.catalog.nodes;
  }

  getAllowedNodes(): CatalogNodeRow[] {
    const cached = this.getCached<CatalogNodeRow[]>("allowed_nodes");
    if (cached) return cached;
    return this.setCached(
      "allowed_nodes",
      this.catalog.nodes.filter((n) => isNodeMcpAllowed(n))
    );
  }

  getAllowedNodeKeys(): Set<string> {
    const cached = this.getCached<Set<string>>("allowed_node_keys");
    if (cached) return cached;
    return this.setCached(
      "allowed_node_keys",
      new Set(this.getAllowedNodes().map((n) => n.node_key))
    );
  }

  getAllowedBundles(): BundleSummaryRow[] {
    const cached = this.getCached<BundleSummaryRow[]>("allowed_bundles");
    if (cached) return cached;
    const byBundle = new Map<string, CatalogNodeRow[]>();
    for (const n of this.catalog.nodes) {
      const list = byBundle.get(n.bundle_slug) ?? [];
      list.push(n);
      byBundle.set(n.bundle_slug, list);
    }
    const allowed = this.catalog.bundles.filter((b) => {
      const children = byBundle.get(b.bundle_slug) ?? [];
      return children.length > 0 && children.every((c) => isNodeMcpAllowed(c));
    });
    return this.setCached("allowed_bundles", allowed);
  }

  async getAllowedVariables(): Promise<VariableRowCompat[]> {
    const cached = this.getCached<VariableRowCompat[]>("allowed_variables");
    if (cached) return cached;
    const table = this.catalog.manifest?.tables?.catalog_variables;
    if (!table?.ndjson) {
      return this.setCached("allowed_variables", []);
    }
    const raw = await this.fetchText(table.ndjson, true, table.sha256);
    if (!raw) return this.setCached("allowed_variables", []);
    const allVars = parseNdjson<VariableRowCompat>(raw);
    const allowedKeys = this.getAllowedNodeKeys();
    return this.setCached(
      "allowed_variables",
      allVars.filter((v) => allowedKeys.has(v.owner_node_key))
    );
  }

  async getJoinGraph(): Promise<JoinGraph> {
    const cached = this.getCached<JoinGraph>("join_graph");
    if (cached) return cached;
    const versionTag = this.catalog.manifest?.tables?.catalog_nodes?.sha256;
    const raw = await this.fetchText("join_graph.json", true, versionTag);
    if (!raw) {
      return this.setCached("join_graph", {
        schema_version: "1.0.0",
        generated_at: this.catalog.manifest?.generated_at ?? "",
        classifications: {},
        pairs: [],
      });
    }
    const parsed = JSON.parse(raw) as JoinGraph;
    const allowedKeys = this.getAllowedNodeKeys();
    const filtered: JoinGraph = {
      ...parsed,
      classifications: parsed.classifications ?? {},
      pairs: (parsed.pairs ?? []).filter(
        (p) => allowedKeys.has(p.source_node_key) && allowedKeys.has(p.target_node_key)
      ),
    };
    return this.setCached("join_graph", filtered);
  }

  async getViewPreviews(): Promise<ViewPreviewsShape> {
    const cached = this.getCached<ViewPreviewsShape>("view_previews");
    if (cached) return cached;
    if (this.catalog.viewPreviews) {
      return this.setCached("view_previews", this.catalog.viewPreviews as ViewPreviewBundle);
    }
    const raw = await this.fetchText("view_previews.json", true);
    if (!raw) return this.setCached("view_previews", {});
    const parsed = JSON.parse(raw) as ViewPreviewsShape;
    return this.setCached("view_previews", parsed);
  }

  async getDocItem(node: CatalogNodeRow): Promise<DocItem | null> {
    if (!node.doc_pack) return null;
    const cacheKey = `doc_pack:${node.doc_pack}`;
    let pack = this.getCached<DocPack | null>(cacheKey);
    if (pack === undefined) {
      const meta = this.catalog.manifest?.packs?.docs?.find((d) => d.path === node.doc_pack);
      const raw = await this.fetchText(node.doc_pack, true, meta?.sha256);
      pack = raw ? (JSON.parse(raw) as DocPack) : null;
      this.setCached(cacheKey, pack);
    }
    return pack?.items?.[node.node_key] ?? null;
  }

  async getPreviewItem(node: CatalogNodeRow): Promise<PreviewItem | null> {
    if (!node.preview_pack) return null;
    const cacheKey = `preview_pack:${node.preview_pack}`;
    let pack = this.getCached<PreviewPack | null>(cacheKey);
    if (pack === undefined) {
      const meta = this.catalog.manifest?.packs?.previews?.find(
        (p) => p.path === node.preview_pack
      );
      const raw = await this.fetchText(node.preview_pack, true, meta?.sha256);
      pack = raw ? (JSON.parse(raw) as PreviewPack) : null;
      this.setCached(cacheKey, pack);
    }
    return pack?.items?.[node.node_key] ?? null;
  }

  async getPrecomputedView(
    nodeKey: string
  ): Promise<FullPrecomputedViewPayload | null> {
    const colonIdx = nodeKey.indexOf(":");
    if (colonIdx <= 0) return null;
    const bundleSlug = nodeKey.slice(0, colonIdx).trim();
    if (!bundleSlug) return null;

    const cacheKey = `view_pack:${bundleSlug}`;
    let pack = this.getCached<Record<string, FullPrecomputedViewPayload> | null>(cacheKey);
    if (pack === undefined) {
      const versionTag = this.catalog.manifest?.tables?.catalog_nodes?.sha256;
      const raw = await this.fetchText(`packs/views-${bundleSlug}.json`, true, versionTag);
      if (!raw) {
        pack = null;
      } else {
        const parsed = JSON.parse(raw) as Record<string, unknown>;
        if (
          parsed &&
          typeof parsed === "object" &&
          "items" in parsed &&
          parsed.items &&
          typeof parsed.items === "object" &&
          !("node_key" in parsed)
        ) {
          pack = parsed.items as Record<string, FullPrecomputedViewPayload>;
        } else {
          pack = parsed as Record<string, FullPrecomputedViewPayload>;
        }
      }
      this.setCached(cacheKey, pack);
    }
    return pack?.[nodeKey] ?? null;
  }
}

const storeByCatalog = new WeakMap<CoreCatalogData, OfflineMcpStore>();

export function getOrCreateOfflineMcpStore(
  catalog: CoreCatalogData,
  options?: OfflineMcpStoreOptions
): OfflineMcpStore {
  if (options?.fetchImpl || options?.assetBaseUrl) {
    return new OfflineMcpStore(catalog, options);
  }
  const existing = storeByCatalog.get(catalog);
  if (existing) return existing;
  const created = new OfflineMcpStore(catalog);
  storeByCatalog.set(catalog, created);
  return created;
}

function resolveAllowedNode(store: OfflineMcpStore, target: string): CatalogNodeRow {
  const clean = target.trim();
  const allNodes = store.getAllRawNodes();

  const gate = (node: CatalogNodeRow): CatalogNodeRow => {
    if (!isNodeMcpAllowed(node)) {
      throw new ToolDomainError(
        "PermissionError",
        `${node.node_key} bloqueado por gobernanza LLM/acceso`
      );
    }
    return node;
  };

  const exact = allNodes.find((n) => n.node_key === clean);
  if (exact) return gate(exact);

  const slug = clean.replace(/_/g, "-").toLowerCase();
  const inBundle = allNodes.filter((n) => n.bundle_slug === slug);
  if (inBundle.length === 0) {
    throw new ToolDomainError("KeyError", `dataset o concepto no encontrado: ${target}`);
  }
  const ds = inBundle.find((n) => n.node_key === `${slug}:dataset`);
  if (ds) return gate(ds);

  const primary = inBundle.filter(
    (n) => n.okf_type === "Dataset" || n.okf_type === "Classification"
  );
  if (primary.length === 1) return gate(primary[0]);

  const choices = inBundle
    .map((n) => n.node_key)
    .sort()
    .join(", ");
  throw new ToolDomainError(
    "ValueError",
    `referencia ambigua "${target}" para bundle "${slug}"; usa node_key exacto: ${choices}`
  );
}

function resolveAllowedViewNode(store: OfflineMcpStore, target: string): CatalogNodeRow {
  const clean = target.trim();
  const allNodes = store.getAllRawNodes();

  const gate = (node: CatalogNodeRow): CatalogNodeRow => {
    if (!isNodeMcpAllowed(node)) {
      throw new ToolDomainError(
        "PermissionError",
        `${node.node_key} bloqueado por gobernanza LLM/acceso`
      );
    }
    if (node.okf_type !== "View") {
      throw new ToolDomainError(
        "ValueError",
        `${node.node_key} no es una gráfica/vista precalculada (tipo: ${node.okf_type || "desconocido"})`
      );
    }
    return node;
  };

  const exact = allNodes.find((n) => n.node_key === clean);
  if (exact) return gate(exact);

  // Support shorthand `<bundle>:<slug>` -> `<bundle>:views/<slug>`
  if (clean.includes(":")) {
    const [bSlug, rest] = clean.split(":", 2);
    const withViews = `${bSlug}:views/${rest.replace(/^views\//, "")}`;
    const byViews = allNodes.find((n) => n.node_key === withViews);
    if (byViews) return gate(byViews);
  }

  // Support matching by view slug suffix (`views/<slug>` or `<slug>`)
  const folded = foldSpanish(clean);
  const viewMatches = allNodes.filter(
    (n) =>
      n.okf_type === "View" &&
      (foldSpanish(n.concept_id) === folded ||
        foldSpanish(n.rel_path.replace(/\.md$/i, "")) === folded ||
        foldSpanish(n.node_key).endsWith(`/views/${folded}`) ||
        foldSpanish(n.node_key).endsWith(`:views/${folded}`))
  );
  if (viewMatches.length === 1) return gate(viewMatches[0]);
  if (viewMatches.length > 1) {
    throw new ToolDomainError(
      "ValueError",
      `referencia de gráfica ambigua "${target}"; usa node_key exacto: ${viewMatches
        .map((n) => n.node_key)
        .sort()
        .join(", ")}`
    );
  }

  throw new ToolDomainError("KeyError", `gráfica o vista no encontrada: ${target}`);
}

function resolveConcept(
  classificationKey: string,
  concepts: JoinGraphConcept[],
  wantRaw: string
): JoinGraphConcept {
  const want = foldSpanish(wantRaw);
  const width = classificationKey.endsWith(":departamentos")
    ? 2
    : classificationKey.endsWith(":municipios")
      ? 6
      : 0;
  const wantPadded = width > 0 && /^\d+$/.test(want) ? want.padStart(width, "0") : want;

  for (const item of concepts) {
    const candidates = new Set<string>([
      foldSpanish(item.code),
      foldSpanish(item.canonical_name),
      foldSpanish(item.label),
      ...(item.aliases ?? []).map((a) => foldSpanish(a)),
    ]);
    if (candidates.has(want) || candidates.has(wantPadded)) {
      return item;
    }
  }

  const sample = concepts
    .slice(0, 10)
    .map((c) => c.label)
    .join(", ");
  throw new ToolDomainError(
    "ValueError",
    `concepto "${wantRaw}" no encontrado en "${classificationKey}". Ejemplos válidos: ${sample}`
  );
}

function canonicalConceptUrl(baseUrl: string, node: CatalogNodeRow): string {
  return `${baseUrl}${buildCanonicalNodePath(node)}`;
}

function canonicalBundleUrl(baseUrl: string, slug: string): string {
  return `${baseUrl}${buildBundlePath(slug)}`;
}

function extractSnapshotDate(catalog: CoreCatalogData): string | null {
  const raw = catalog.usageMetrics?.snapshot_date || catalog.manifest?.generated_at || null;
  if (!raw) return null;
  return raw.slice(0, 10);
}

function extractAuthorsForResource(
  catalog: CoreCatalogData,
  bundleSlug: string,
  nodeKey?: string | null
): string[] {
  const nodeAttrs = nodeKey ? catalog.attributionsIndex?.by_node?.[nodeKey]?.attributions : null;
  const bundleAttrs = catalog.attributionsIndex?.by_bundle?.[bundleSlug] ?? [];
  const chosen = nodeAttrs && nodeAttrs.length > 0 ? nodeAttrs : bundleAttrs;
  const names = chosen
    .map((a) => scrubLayer1TextEs(a.name).trim())
    .filter(Boolean);
  return names.length > 0 ? Array.from(new Set(names)) : ["Datos Bolivia"];
}

function extractSourceDoi(doc: DocItem | null): string | null {
  const sources = doc?.wiki_meta?.sources;
  if (!Array.isArray(sources)) return null;
  for (const src of sources) {
    if (src && typeof src.doi === "string" && src.doi.trim()) {
      return src.doi.trim();
    }
  }
  return null;
}

function buildResourceCitationPayload(
  catalog: CoreCatalogData,
  params: {
    kind: "bundle" | "view" | "concept";
    bundle: BundleSummaryRow | null;
    bundleSlug: string;
    node?: CatalogNodeRow | null;
    doc?: DocItem | null;
    titleOverride?: string;
  }
) {
  const baseUrl = resolveCatalogBaseUrl(catalog);
  const { kind, bundle, bundleSlug, node, doc, titleOverride } = params;
  const canonicalPath = node ? buildCanonicalNodePath(node) : buildBundlePath(bundleSlug);
  const authors = extractAuthorsForResource(catalog, bundleSlug, node?.node_key);
  const snapshotDate = extractSnapshotDate(catalog);
  const year = snapshotDate ? Number(snapshotDate.slice(0, 4)) : 2026;
  const license = bundle?.license || "CC-BY-4.0";
  const sourceDoi = extractSourceDoi(doc ?? null);
  const built = buildCitations({
    kind,
    title:
      titleOverride ||
      (node ? scrubLayer1TextEs(node.title) || node.node_key : scrubLayer1TextEs(bundle?.title || bundleSlug)),
    canonicalPath,
    bundleSlug,
    bundleTitle: bundle?.title || bundleSlug,
    nodeKey: node?.node_key,
    okfType: node?.okf_type,
    authors,
    year,
    catalogUrl: baseUrl,
    doiUrl: catalog.config?.doi_url,
    sourceDoi,
    commitSha: bundle?.commit_sha ?? bundle?.git_main_sha ?? null,
    license,
    docPackPath: node?.doc_pack ?? null,
    distributions: doc?.distributions,
  });

  return {
    kind,
    bundle_slug: bundleSlug,
    node_key: node?.node_key ?? null,
    title:
      titleOverride ||
      (node ? scrubLayer1TextEs(node.title) || node.node_key : scrubLayer1TextEs(bundle?.title || bundleSlug)),
    canonical_url: built.canonicalUrl,
    doi: built.doi,
    doi_url: built.doiUrl,
    license,
    snapshot_date: snapshotDate,
    authors,
    fixity: {
      commit_sha: built.commitSha,
      sha256: built.sha256,
      label: built.fixityLabel,
    },
    apa: built.apaEs,
    bibtex: built.bibtex,
    csl_json: JSON.parse(built.cslJson) as Record<string, unknown>,
  };
}

/**
 * Dispatches any of the 9 canonical offline WebMCP tools against `OfflineMcpStore`
 * and enforces the 16 KiB valid-JSON payload ceiling on every response.
 */
export async function dispatchOfflineMcpTool(
  store: OfflineMcpStore,
  name: string,
  args: Record<string, unknown> = {}
): Promise<Record<string, unknown>> {
  const baseUrl = store.catalogBaseUrl;

  if (name === "catalog_search") {
    validateAllowedKeys(args, ["query", "entity_type", "bundle_slug", "limit"]);
    const query = optionalStr(args, "query") ?? "";
    const entityType = optionalStr(args, "entity_type");
    const bundleSlug = optionalStr(args, "bundle_slug");
    const limit = clampInt(args.limit, 10, 1, 25, "limit");
    const tokens = foldSpanish(query).split(/\s+/).filter(Boolean);
    const entityTypeLower = entityType?.toLowerCase() ?? null;

    const hits: Array<{ score: number; title: string; item: Record<string, unknown> }> = [];

    if (!entityTypeLower || entityTypeLower === "bundle") {
      const bundles = store.getAllowedBundles();
      for (const b of bundles) {
        if (bundleSlug && b.bundle_slug !== bundleSlug) continue;
        const hay = foldSpanish(`${b.title ?? ""} ${b.description ?? ""} ${b.bundle_slug}`);
        if (tokens.every((t) => hay.includes(t))) {
          const titleF = foldSpanish(b.title ?? b.bundle_slug);
          const score = 10 + tokens.filter((t) => titleF.includes(t)).length * 3;
          hits.push({
            score,
            title: b.title ?? b.bundle_slug,
            item: {
              node_key: b.bundle_slug,
              bundle_slug: b.bundle_slug,
              entity_type: "Bundle",
              title: b.title ?? b.bundle_slug,
              summary: b.description ?? "",
              url: canonicalBundleUrl(baseUrl, b.bundle_slug),
            },
          });
        }
      }
    }

    if (entityTypeLower !== "bundle" && entityTypeLower !== "variable") {
      const nodes = store.getAllowedNodes();
      for (const n of nodes) {
        if (entityTypeLower && (n.okf_type ?? "").toLowerCase() !== entityTypeLower) continue;
        if (bundleSlug && n.bundle_slug !== bundleSlug) continue;
        const hay = foldSpanish(
          `${n.title ?? ""} ${n.summary ?? ""} ${n.bundle_slug} ${n.okf_type ?? ""} ${n.tags_pipe ?? ""}`
        );
        if (tokens.every((t) => hay.includes(t))) {
          const titleF = foldSpanish(n.title ?? n.node_key);
          const score = 5 + tokens.filter((t) => titleF.includes(t)).length * 4;
          hits.push({
            score,
            title: n.title ?? n.node_key,
            item: {
              node_key: n.node_key,
              bundle_slug: n.bundle_slug,
              entity_type: n.okf_type ?? "",
              title: n.title ?? n.node_key,
              summary: n.summary ?? "",
              url: canonicalConceptUrl(baseUrl, n),
            },
          });
        }
      }
    }

    if (entityTypeLower === "variable") {
      const vars = await store.getAllowedVariables();
      const nodesByKey = new Map(store.getAllowedNodes().map((n) => [n.node_key, n]));
      for (const v of vars) {
        if (bundleSlug && v.bundle_slug !== bundleSlug) continue;
        const label = v.label ?? v.title ?? v.field_name;
        const hay = foldSpanish(
          `${v.field_name} ${label} ${v.description ?? ""} ${v.owner_node_key} ${v.classification_node_key ?? ""}`
        );
        if (tokens.every((t) => hay.includes(t))) {
          const ownerNode = nodesByKey.get(v.owner_node_key);
          const titleF = foldSpanish(`${v.field_name} ${label}`);
          const score = 4 + tokens.filter((t) => titleF.includes(t)).length * 4;
          hits.push({
            score,
            title: label,
            item: {
              node_key: v.variable_node_key || `${v.owner_node_key}#${v.field_name}`,
              bundle_slug: v.bundle_slug,
              entity_type: "Variable",
              title: label,
              summary: v.description ?? "",
              url: ownerNode
                ? canonicalConceptUrl(baseUrl, ownerNode)
                : canonicalBundleUrl(baseUrl, v.bundle_slug),
            },
          });
        }
      }
    }

    if (tokens.length === 0) {
      hits.sort((a, b) => String(a.item.node_key).localeCompare(String(b.item.node_key)));
    } else {
      hits.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title));
    }

    return boundToolPayload({
      total: hits.length,
      truncated: hits.length > limit,
      results: hits.slice(0, limit).map((h) => h.item),
    });
  }

  if (name === "catalog_get_concept") {
    validateAllowedKeys(args, ["node_key", "include_body"]);
    const target = requireStr(args, "node_key");
    const includeBody = optionalBool(args, "include_body", false);
    const node = resolveAllowedNode(store, target);
    const doc = await store.getDocItem(node);

    const rawDists = Array.isArray(doc?.distributions) ? doc.distributions : [];
    const distributions = rawDists
      .filter((d) => Boolean(d && typeof d === "object"))
      .filter((d) => !d.ref || isSafeHttpsUrl(d.ref))
      .map((d) => ({
        name: d.name ?? null,
        ref: typeof d.ref === "string" && d.ref.trim() ? d.ref.trim() : null,
        path: typeof d.path === "string" && d.path.trim() ? d.path.trim() : null,
        media_type: d.media_type ?? null,
      }));

    const bbox =
      node.bbox_west != null &&
      node.bbox_south != null &&
      node.bbox_east != null &&
      node.bbox_north != null
        ? [node.bbox_west, node.bbox_south, node.bbox_east, node.bbox_north]
        : null;

    const out: Record<string, unknown> = {
      node_key: node.node_key,
      bundle_slug: node.bundle_slug,
      entity_type: node.okf_type ?? "",
      title: node.title ?? node.node_key,
      summary: node.summary ?? "",
      url: canonicalConceptUrl(baseUrl, node),
      access_tier_hint: node.access_tier_hint ?? "L0",
      access_rights: node.access_rights ?? "PUBLIC",
      distributions,
      coverage: {
        temporal_start: node.temporal_start ?? null,
        temporal_end: node.temporal_end ?? null,
        periodicity: node.periodicity ?? null,
        bbox,
      },
      observed_profile: doc?.observed_profile ?? node.drift_status ?? null,
      truncated: false,
    };
    if (includeBody) {
      out.markdown_body = typeof doc?.markdown_body === "string" ? doc.markdown_body : "";
    }
    return boundToolPayload(out);
  }

  if (name === "catalog_discover_variables") {
    validateAllowedKeys(args, ["query", "bundle_slug", "classification", "limit"]);
    const query = optionalStr(args, "query");
    const bundleSlug = optionalStr(args, "bundle_slug");
    const classification = optionalStr(args, "classification");
    const limit = clampInt(args.limit, 25, 1, 50, "limit");

    const qTokens = query ? foldSpanish(query).split(/\s+/).filter(Boolean) : [];
    const vars = await store.getAllowedVariables();
    const matched = vars.filter((v) => {
      if (bundleSlug && v.bundle_slug !== bundleSlug) return false;
      if (classification && v.classification_node_key !== classification) return false;
      if (qTokens.length > 0) {
        const label = v.label ?? v.title ?? "";
        const hay = foldSpanish(
          `${v.field_name} ${label} ${v.description ?? ""} ${v.owner_node_key} ${v.classification_node_key ?? ""}`
        );
        if (!qTokens.every((t) => hay.includes(t))) return false;
      }
      return true;
    });

    const out: Record<string, unknown> = {
      total: matched.length,
      truncated: matched.length > limit,
      variables: matched.slice(0, limit).map((v) => ({
        owner_node_key: v.owner_node_key,
        bundle_slug: v.bundle_slug,
        name: v.field_name,
        label: v.label ?? v.title ?? null,
        data_type: v.field_type ?? null,
        unit: v.unit ?? null,
        classification_ref: v.classification_node_key ?? null,
      })),
    };

    if (classification) {
      const jg = await store.getJoinGraph();
      const clsEntry = jg.classifications[classification];
      if (clsEntry) {
        out.shared_concepts = clsEntry.concepts;
      }
    }
    return boundToolPayload(out);
  }

  if (name === "catalog_joinable") {
    validateAllowedKeys(args, ["node_key", "classification", "strict_only"]);
    const target = requireStr(args, "node_key");
    const classification = optionalStr(args, "classification");
    const strictOnly = optionalBool(args, "strict_only", true);

    const node = resolveAllowedNode(store, target);
    const jg = await store.getJoinGraph();
    const pairs = (jg.pairs ?? [])
      .filter((p) => p.source_node_key === node.node_key)
      .filter((p) => !classification || p.classification === classification)
      .filter((p) => !strictOnly || p.strict_allowed)
      .map((p) => ({
        target_node_key: p.target_node_key,
        target_title: p.target_title ?? p.target_node_key,
        classification: p.classification,
        mode: p.mode,
        strict_allowed: p.strict_allowed,
        source_field: p.source_field ?? null,
        target_field: p.target_field ?? null,
        left_crosswalk_node_key: p.left_crosswalk_node_key ?? null,
        right_crosswalk_node_key: p.right_crosswalk_node_key ?? null,
        non_bijective_cardinalities: p.non_bijective_cardinalities ?? [],
      }));

    return boundToolPayload({ node_key: node.node_key, truncated: false, pairs });
  }

  if (name === "catalog_join_sql") {
    validateAllowedKeys(args, [
      "left",
      "right",
      "on",
      "concept",
      "strategy",
      "allow_close_match",
    ]);
    const leftRaw = requireStr(args, "left");
    const rightRaw = requireStr(args, "right");
    const on = requireStr(args, "on");
    const concept = optionalStr(args, "concept");
    const strategy = optionalStr(args, "strategy") ?? "aggregated";
    if (strategy !== "aggregated" && strategy !== "raw") {
      throw new InvalidParamsError("strategy debe ser 'aggregated' o 'raw'");
    }
    const allowCloseMatch = optionalBool(args, "allow_close_match", false);

    const leftNode = resolveAllowedNode(store, leftRaw);
    const rightNode = resolveAllowedNode(store, rightRaw);
    const jg = await store.getJoinGraph();

    const pair = (jg.pairs ?? []).find(
      (p) =>
        p.source_node_key === leftNode.node_key &&
        p.target_node_key === rightNode.node_key &&
        p.classification === on
    );
    if (!pair) {
      throw new ToolDomainError(
        "ValueError",
        `no existe un cruce registrado entre ${leftNode.node_key} y ${rightNode.node_key} sobre ${on}`
      );
    }
    if (!pair.strict_allowed && !allowCloseMatch) {
      throw new ToolDomainError(
        "ValueError",
        `Cruce estricto bloqueado sobre ${on}: falta un Crosswalk verificado. Pasa allow_close_match=true explícitamente.`
      );
    }

    let sql: string;
    let resolvedConcept: { code: string; label: string } | undefined;

    if (concept) {
      const clsEntry = jg.classifications[on];
      const concepts = clsEntry?.concepts ?? [];
      const resolved = resolveConcept(on, concepts, concept);
      resolvedConcept = { code: resolved.code, label: resolved.label };
      const template =
        strategy === "aggregated"
          ? pair.cte_concept_sql_template ?? pair.cte_sql ?? ""
          : pair.raw_concept_sql_template ?? pair.raw_sql ?? "";
      sql = template
        .replaceAll("{{CONCEPT_CODE_SQL}}", escapeSqlLiteral(resolved.code))
        .replaceAll("{{CONCEPT_LABEL_SQL}}", escapeSqlLiteral(resolved.label));
    } else {
      sql =
        strategy === "aggregated"
          ? pair.cte_sql ?? ""
          : pair.raw_sql ?? "";
    }

    return boundToolPayload({
      left: pair.source_node_key,
      right: pair.target_node_key,
      on: pair.classification,
      mode: pair.mode,
      strategy,
      ...(resolvedConcept ? { resolved_concept: resolvedConcept } : {}),
      non_bijective_cardinalities: pair.non_bijective_cardinalities ?? [],
      sql,
      truncated: false,
    });
  }

  if (name === "catalog_get_preview") {
    validateAllowedKeys(args, ["node_key", "limit"]);
    const target = requireStr(args, "node_key");
    const limit = clampInt(args.limit, 20, 1, 50, "limit");
    const node = resolveAllowedNode(store, target);

    if (node.okf_type === "View") {
      const vp = await store.getViewPreviews();
      const map = vp.items ?? vp.views ?? {};
      const entry = map[node.node_key];
      if (entry !== undefined) {
        return boundToolPayload({
          status: "ok",
          kind: "view",
          node_key: node.node_key,
          metrics: entry,
          truncated: false,
        });
      }
    }

    const prev = await store.getPreviewItem(node);
    if (prev && Array.isArray(prev.rows) && prev.rows.length > 0) {
      const cols = (prev.columns ?? []).map((c) => c.name);
      const records = prev.rows.slice(0, limit).map((row) => {
        const obj: Record<string, unknown> = {};
        for (let i = 0; i < cols.length; i += 1) {
          obj[cols[i]] = row[i] ?? null;
        }
        return obj;
      });
      return boundToolPayload({
        status: "ok",
        kind: "table_preview",
        node_key: node.node_key,
        columns: cols,
        rows: records,
        truncated: Boolean(prev.truncated) || prev.rows.length > limit,
      });
    }

    const doc = await store.getDocItem(node);
    const rawDists = Array.isArray(doc?.distributions) ? doc.distributions : [];
    let l0Url: string | null = null;
    for (const d of rawDists) {
      if (d && typeof d === "object" && isSafeHttpsUrl(d.ref)) {
        l0Url = d.ref.trim();
        break;
      }
    }

    return boundToolPayload({
      status: "remote_deferred",
      node_key: node.node_key,
      l0_url: l0Url,
      hint: "Sin vista previa compilada; usa la URL L0 directa o el cliente datos-bo para descargar filas completas.",
      truncated: false,
    });
  }

  if (name === "list_charts") {
    validateAllowedKeys(args, ["query", "bundle_slug", "topic", "chart_kind", "limit"]);
    const query = optionalStr(args, "query") ?? "";
    const bundleSlug = optionalStr(args, "bundle_slug");
    const topic = optionalStr(args, "topic");
    const chartKind = optionalStr(args, "chart_kind")?.toLowerCase() ?? null;
    const limit = clampInt(args.limit, 25, 1, 50, "limit");

    const qTokens = query ? foldSpanish(query).split(/\s+/).filter(Boolean) : [];
    const topicFolded = topic ? foldSpanish(topic) : null;

    const bundlesBySlug = new Map(store.catalog.bundles.map((b) => [b.bundle_slug, b]));
    const vp = await store.getViewPreviews();
    const previewMap = vp.items ?? vp.views ?? {};

    const viewNodes = store
      .getAllowedNodes()
      .filter((n) => n.okf_type === "View");

    const charts: Array<{ score: number; title: string; item: Record<string, unknown> }> = [];

    for (const node of viewNodes) {
      if (bundleSlug && node.bundle_slug !== bundleSlug) continue;
      const preview = previewMap[node.node_key];
      const kind = preview?.chart_kind ?? null;
      if (chartKind && (kind ?? "").toLowerCase() !== chartKind) continue;

      const topics = (node.tags_pipe || "")
        .split("|")
        .map((t) => t.trim())
        .filter(Boolean);
      const bundle = bundlesBySlug.get(node.bundle_slug);
      const bundleTitle = scrubLayer1TextEs(bundle?.title || node.bundle_slug);
      const title = scrubLayer1TextEs(node.title) || node.node_key;
      const summary = scrubLayer1TextEs(node.summary || "");

      if (topicFolded) {
        const topicHay = foldSpanish(
          `${topics.join(" ")} ${node.bundle_slug} ${bundleTitle} ${title} ${summary}`
        );
        if (!topicHay.includes(topicFolded)) continue;
      }

      if (qTokens.length > 0) {
        const hay = foldSpanish(
          `${title} ${summary} ${node.node_key} ${node.bundle_slug} ${bundleTitle} ${topics.join(" ")} ${kind ?? ""}`
        );
        if (!qTokens.every((t) => hay.includes(t))) continue;
      }

      const titleFolded = foldSpanish(title);
      const score =
        (preview ? 5 : 1) + qTokens.filter((t) => titleFolded.includes(t)).length * 4;

      charts.push({
        score,
        title,
        item: {
          node_key: node.node_key,
          bundle_slug: node.bundle_slug,
          bundle_title: bundleTitle,
          title,
          summary,
          chart_kind: kind,
          unit: preview?.unit ?? null,
          topics,
          temporal_start: node.temporal_start ?? null,
          temporal_end: node.temporal_end ?? null,
          periodicity: node.periodicity ?? null,
          classification: preview?.classification ?? null,
          map_level: preview?.map_level ?? null,
          url: canonicalConceptUrl(baseUrl, node),
          precomputed_pack_url: `${baseUrl}/packs/views-${encodeURIComponent(node.bundle_slug)}.json`,
        },
      });
    }

    if (qTokens.length === 0) {
      charts.sort((a, b) =>
        String(a.item.node_key).localeCompare(String(b.item.node_key))
      );
    } else {
      charts.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title));
    }

    return boundToolPayload({
      total: charts.length,
      truncated: charts.length > limit,
      charts: charts.slice(0, limit).map((c) => c.item),
    });
  }

  if (name === "get_chart_data") {
    validateAllowedKeys(args, ["node_key", "entity", "limit"]);
    const target = requireStr(args, "node_key");
    const entityFilter = optionalStr(args, "entity");
    const entityFolded = entityFilter ? foldSpanish(entityFilter) : null;
    const limit = clampInt(args.limit, 100, 1, 200, "limit");

    const node = resolveAllowedViewNode(store, target);
    const bundle =
      store.catalog.bundles.find((b) => b.bundle_slug === node.bundle_slug) ?? null;

    const [fullView, vp, doc] = await Promise.all([
      store.getPrecomputedView(node.node_key),
      store.getViewPreviews(),
      store.getDocItem(node),
    ]);

    const previewMap = vp.items ?? vp.views ?? {};
    const preview = previewMap[node.node_key] ?? null;

    if (!fullView && !preview) {
      throw new ToolDomainError(
        "KeyError",
        `no existen datos precalculados estáticos para la gráfica ${node.node_key}`
      );
    }

    let rows: Array<Record<string, string | number | null>> = [];
    if (fullView && Array.isArray(fullView.rows)) {
      rows = fullView.rows;
      if (entityFolded) {
        rows = rows.filter((r) =>
          Object.values(r).some((v) => v !== null && foldSpanish(String(v)).includes(entityFolded))
        );
      }
    }

    let series = preview?.series ?? [];
    if (entityFolded && series.length > 0) {
      series = series.filter((s) => foldSpanish(s.name).includes(entityFolded));
    }

    let points: Array<Record<string, unknown>> = [];
    if (preview?.bars && preview.bars.length > 0) {
      points = preview.bars.map((b) => ({ label: b.label, value: b.value }));
    } else if (preview?.points && preview.points.length > 0) {
      points = preview.points.map((p) => ({ ...p }));
    } else if (preview?.slices && preview.slices.length > 0) {
      points = preview.slices.map((s) => ({ ...s }));
    } else if (preview?.geo_points && preview.geo_points.length > 0) {
      points = preview.geo_points.map((g) => ({ ...g }));
    }
    if (entityFolded && points.length > 0) {
      points = points.filter((p) =>
        Object.values(p).some((v) => v !== null && foldSpanish(String(v)).includes(entityFolded))
      );
    }

    const totalRows = rows.length;
    const totalPoints = points.length;
    const slicedRows = rows.slice(0, limit);
    const slicedPoints = points.slice(0, limit);

    const sources =
      fullView?.sources_summary && fullView.sources_summary.length > 0
        ? fullView.sources_summary.map((s) => ({
            producer: scrubLayer1TextEs(s.producer),
            title: s.title ? scrubLayer1TextEs(s.title) : null,
            url: s.url && isSafeHttpsUrl(s.url) ? s.url : null,
            periodicity: s.periodicity ?? null,
            updated_at: s.updated_at ?? null,
          }))
        : extractAuthorsForResource(store.catalog, node.bundle_slug, node.node_key).map(
            (producer) => ({
              producer,
              title: null,
              url: null,
              periodicity: node.periodicity ?? null,
              updated_at: extractSnapshotDate(store.catalog),
            })
          );

    const title = scrubLayer1TextEs(fullView?.title || node.title || node.node_key);
    const citation = buildResourceCitationPayload(store.catalog, {
      kind: "view",
      bundle,
      bundleSlug: node.bundle_slug,
      node,
      doc,
      titleOverride: title,
    });

    return boundToolPayload({
      status: "ok",
      node_key: node.node_key,
      bundle_slug: node.bundle_slug,
      title,
      subtitle: scrubLayer1TextEs(fullView?.subtitle || node.summary || ""),
      chart_kind: fullView?.chart_kind ?? preview?.chart_kind ?? null,
      unit: fullView?.unit ?? preview?.unit ?? null,
      x_title: preview?.x_title ?? fullView?.time_field ?? null,
      y_title: preview?.y_title ?? fullView?.value_fields?.[0] ?? null,
      columns: fullView?.columns ?? [],
      rows: slicedRows,
      series,
      points: slicedPoints,
      key_insights: (fullView?.key_insights ?? []).map((k) => scrubLayer1TextEs(k)),
      sources,
      url: canonicalConceptUrl(baseUrl, node),
      citation: {
        apa: citation.apa,
        bibtex: citation.bibtex,
        canonical_url: citation.canonical_url,
        doi: citation.doi,
        license: citation.license,
        snapshot_date: citation.snapshot_date,
      },
      truncated: totalRows > limit || totalPoints > limit,
    });
  }

  if (name === "get_citation") {
    validateAllowedKeys(args, ["target", "node_key", "bundle_slug"]);
    const target =
      optionalStr(args, "target") ??
      optionalStr(args, "node_key") ??
      optionalStr(args, "bundle_slug");

    if (!target) {
      throw new InvalidParamsError(
        "target (o node_key / bundle_slug) es requerido y debe ser una cadena no vacía"
      );
    }

    const allNodes = store.getAllRawNodes();
    const exactNode = allNodes.find((n) => n.node_key === target);
    if (exactNode) {
      if (!isNodeMcpAllowed(exactNode)) {
        throw new ToolDomainError(
          "PermissionError",
          `${exactNode.node_key} bloqueado por gobernanza LLM/acceso`
        );
      }
      const bundle =
        store.catalog.bundles.find((b) => b.bundle_slug === exactNode.bundle_slug) ?? null;
      const doc = await store.getDocItem(exactNode);
      const kind = exactNode.okf_type === "View" ? "view" : "concept";
      const citation = buildResourceCitationPayload(store.catalog, {
        kind,
        bundle,
        bundleSlug: exactNode.bundle_slug,
        node: exactNode,
        doc,
      });
      return boundToolPayload({ target, ...citation, truncated: false });
    }

    // Check bundle match (exact slug, normalized slug)
    const normalizedSlug = target.replace(/_/g, "-").toLowerCase();
    const rawBundle = store.catalog.bundles.find(
      (b) => b.bundle_slug.toLowerCase() === normalizedSlug
    );
    if (rawBundle) {
      const allowedBundles = store.getAllowedBundles();
      const isAllowed = allowedBundles.some((b) => b.bundle_slug === rawBundle.bundle_slug);
      if (!isAllowed) {
        throw new ToolDomainError(
          "PermissionError",
          `paquete ${rawBundle.bundle_slug} bloqueado por gobernanza LLM/acceso`
        );
      }
      const citation = buildResourceCitationPayload(store.catalog, {
        kind: "bundle",
        bundle: rawBundle,
        bundleSlug: rawBundle.bundle_slug,
      });
      return boundToolPayload({ target, ...citation, truncated: false });
    }

    throw new ToolDomainError(
      "KeyError",
      `paquete, concepto o gráfica no encontrado para citar: ${target}`
    );
  }

  throw new ToolDomainError("MethodNotFound", `Unknown tool: ${name}`);
}
