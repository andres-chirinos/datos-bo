import type {
  AttributionsIndex,
  BundleSummaryRow,
  CatalogEdgeRow,
  CatalogManifest,
  CatalogNodeRow,
  CatalogVariableRow,
  DocItem,
  DocPack,
  FederationStatus,
  JoinGraph,
  PortalConfig,
  PreviewItem,
  PreviewPack,
  ViewPreviewBundle,
} from "../types/catalog";

const EXPECTED_MAJOR = "1";

function assetUrl(relPath: string, versionHash?: string): string {
  const base = import.meta.env.BASE_URL || "./";
  const cleanBase = base.endsWith("/") ? base : `${base}/`;
  const cleanRel = relPath.replace(/^\/+/, "");
  const suffix = versionHash ? `?v=${versionHash.slice(0, 12)}` : "";
  return `${cleanBase}${cleanRel}${suffix}`;
}

export function parseNdjson<T>(raw: string): T[] {
  const rows: T[] = [];
  for (const line of raw.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    rows.push(JSON.parse(trimmed) as T);
  }
  return rows;
}

export interface CoreCatalogData {
  config: PortalConfig;
  manifest: CatalogManifest;
  bundles: BundleSummaryRow[];
  nodes: CatalogNodeRow[];
  federation: FederationStatus | null;
  viewPreviews: ViewPreviewBundle | null;
  attributionsIndex: AttributionsIndex | null;
}

const docPackCache = new Map<string, Promise<DocPack>>();
const previewPackCache = new Map<string, Promise<PreviewPack>>();
let variablesCache: Promise<CatalogVariableRow[]> | null = null;
let edgesCache: Promise<CatalogEdgeRow[]> | null = null;
let joinGraphCache: Promise<JoinGraph | null> | null = null;
let coreCache: Promise<CoreCatalogData> | null = null;

async function fetchJson<T>(url: string, label: string): Promise<T> {
  const res = await fetch(url, { cache: "no-cache" });
  if (!res.ok) {
    throw new Error(`Error cargando ${label} (${res.status} ${res.statusText})`);
  }
  return (await res.json()) as T;
}

async function fetchText(url: string, label: string): Promise<string> {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Error cargando ${label} (${res.status} ${res.statusText})`);
  }
  return await res.text();
}

export function loadCoreCatalog(): Promise<CoreCatalogData> {
  if (coreCache) return coreCache;
  coreCache = (async () => {
    const [config, manifest, federation, viewPreviews, attributionsIndex] = await Promise.all([
      fetchJson<PortalConfig>(assetUrl("portal.config.json"), "portal.config.json"),
      fetchJson<CatalogManifest>(assetUrl("catalog_manifest.json"), "catalog_manifest.json"),
      fetchJson<FederationStatus>(assetUrl("federation_status.json"), "federation_status.json").catch(
        () => null
      ),
      fetchJson<ViewPreviewBundle>(assetUrl("view_previews.json"), "view_previews.json").catch(
        () => null
      ),
      fetchJson<AttributionsIndex>(
        assetUrl("attributions_index.json"),
        "attributions_index.json"
      ).catch(() => null),
    ]);

    const major = String(manifest.catalog_format_version || "").split(".")[0];
    if (major !== EXPECTED_MAJOR) {
      throw new Error(
        `Versión de catálogo incompatible: ${manifest.catalog_format_version} (esperada ${EXPECTED_MAJOR}.x)`
      );
    }

    const [bundlesRaw, nodesRaw] = await Promise.all([
      fetchText(
        assetUrl(manifest.tables.bundle_summaries.ndjson, manifest.tables.bundle_summaries.sha256),
        "bundle_summaries.ndjson"
      ),
      fetchText(
        assetUrl(manifest.tables.catalog_nodes.ndjson, manifest.tables.catalog_nodes.sha256),
        "catalog_nodes.ndjson"
      ),
    ]);

    return {
      config,
      manifest,
      bundles: parseNdjson<BundleSummaryRow>(bundlesRaw),
      nodes: parseNdjson<CatalogNodeRow>(nodesRaw),
      federation,
      viewPreviews,
      attributionsIndex,
    };
  })();
  return coreCache;
}

export function loadCatalogVariables(manifest: CatalogManifest): Promise<CatalogVariableRow[]> {
  if (variablesCache) return variablesCache;
  variablesCache = fetchText(
    assetUrl(manifest.tables.catalog_variables.ndjson, manifest.tables.catalog_variables.sha256),
    "catalog_variables.ndjson"
  ).then((raw) => parseNdjson<CatalogVariableRow>(raw));
  return variablesCache;
}

export function loadCatalogEdges(manifest: CatalogManifest): Promise<CatalogEdgeRow[]> {
  if (edgesCache) return edgesCache;
  edgesCache = fetchText(
    assetUrl(manifest.tables.catalog_edges.ndjson, manifest.tables.catalog_edges.sha256),
    "catalog_edges.ndjson"
  ).then((raw) => parseNdjson<CatalogEdgeRow>(raw));
  return edgesCache;
}

export function loadJoinGraph(manifest?: CatalogManifest): Promise<JoinGraph | null> {
  if (joinGraphCache) return joinGraphCache;
  const versionTag = manifest?.tables?.catalog_nodes?.sha256;
  joinGraphCache = fetchJson<JoinGraph>(
    assetUrl("join_graph.json", versionTag),
    "join_graph.json"
  ).catch(() => null);
  return joinGraphCache;
}

export function loadDocItem(manifest: CatalogManifest, node: CatalogNodeRow): Promise<DocItem | null> {
  const packPath = node.doc_pack;
  if (!packPath) return Promise.resolve(null);
  let p = docPackCache.get(packPath);
  if (!p) {
    const meta = manifest.packs.docs.find((x) => x.path === packPath);
    p = fetchJson<DocPack>(assetUrl(packPath, meta?.sha256), packPath);
    docPackCache.set(packPath, p);
  }
  return p.then((pack) => pack.items[node.node_key] ?? null);
}

export function loadPreviewItem(
  manifest: CatalogManifest,
  node: CatalogNodeRow
): Promise<PreviewItem | null> {
  const packPath = node.preview_pack;
  if (!packPath) return Promise.resolve(null);
  let p = previewPackCache.get(packPath);
  if (!p) {
    const meta = manifest.packs.previews.find((x) => x.path === packPath);
    p = fetchJson<PreviewPack>(assetUrl(packPath, meta?.sha256), packPath);
    previewPackCache.set(packPath, p);
  }
  return p.then((pack) => pack.items[node.node_key] ?? null);
}

export function publicDiscoveryUrl(relPath: string): string {
  return assetUrl(relPath);
}
