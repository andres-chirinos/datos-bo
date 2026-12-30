import type {
  AttributionsIndex,
  BoliviaDepartamentosGeo,
  BoliviaMunicipiosGeo,
  BundleSummaryRow,
  CatalogEdgeRow,
  CatalogManifest,
  CatalogNodeRow,
  CatalogVariableRow,
  DocItem,
  DocPack,
  FederationStatus,
  FullPrecomputedViewPayload,
  JoinGraph,
  OdknLabelsMap,
  OwidPrecomputedViewPack,
  PortalConfig,
  PreviewItem,
  PreviewPack,
  SharedEntityRecord,
  UsageMetricsData,
  ViewPreviewBundle,
  VolumeQualityIndex,
} from "../types/catalog";
import {
  buildSharedEntityPath,
  resolveActiveBasename,
} from "./routing";

const EXPECTED_MAJOR = "1";
const MAX_CACHED_DOC_PACKS = 12;

export function assetUrl(relPath: string, versionHash?: string): string {
  const activeBase =
    typeof window !== "undefined"
      ? resolveActiveBasename(window.location.pathname, import.meta.env.BASE_URL || "/")
      : resolveActiveBasename("/", import.meta.env.BASE_URL || "/");
  const prefix = activeBase === "/" ? "/" : `${activeBase.replace(/\/+$/, "")}/`;
  const cleanRel = relPath.replace(/^\/+/, "");
  const suffix = versionHash ? `?v=${versionHash.slice(0, 12)}` : "";
  return `${prefix}${cleanRel}${suffix}`;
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
  usageMetrics?: UsageMetricsData | null;
  volumeQuality?: VolumeQualityIndex | null;
  nodesLoaded?: boolean;
}

const docPackCache = new Map<string, Promise<DocPack>>();
const previewPackCache = new Map<string, Promise<PreviewPack>>();
const owidViewPackCache = new Map<string, Promise<OwidPrecomputedViewPack | null>>();
let variablesCache: Promise<CatalogVariableRow[]> | null = null;
let edgesCache: Promise<CatalogEdgeRow[]> | null = null;
let joinGraphCache: Promise<JoinGraph | null> | null = null;
let departamentosGeoCache: Promise<BoliviaDepartamentosGeo> | null = null;
let municipiosGeoCache: Promise<BoliviaMunicipiosGeo> | null = null;
let nodesCache: Promise<CatalogNodeRow[]> | null = null;
let federationCache: Promise<FederationStatus | null> | null = null;
let attributionsCache: Promise<AttributionsIndex | null> | null = null;
interface DocLabelsIndexState {
  promise: Promise<Record<string, string[]>>;
  hydrated: Record<string, string[]>;
  listeners: Set<(batch: Record<string, string[]>) => void>;
}
const docLabelsIndexCache = new WeakMap<CatalogManifest, DocLabelsIndexState>();
const sharedEntitiesBootstrapCache = new WeakMap<
  CoreCatalogData,
  Promise<SharedEntityRecord[]>
>();
let fastCoreCache: Promise<CoreCatalogData> | null = null;
let secondaryDataCache: Promise<{
  viewPreviews: ViewPreviewBundle | null;
  usageMetrics: UsageMetricsData | null;
  volumeQuality: VolumeQualityIndex | null;
}> | null = null;
let coreCache: Promise<CoreCatalogData> | null = null;

async function fetchJson<T>(url: string, label: string): Promise<T> {
  const res = url.includes("?v=")
    ? await fetch(url)
    : await fetch(url, { cache: "no-cache" });
  if (!res.ok) {
    throw new Error(`Error cargando ${label} (${res.status} ${res.statusText})`);
  }
  return (await res.json()) as T;
}

async function fetchText(url: string, label: string): Promise<string> {
  const res = url.includes("?v=")
    ? await fetch(url)
    : await fetch(url, { cache: "no-cache" });
  if (!res.ok) {
    throw new Error(`Error cargando ${label} (${res.status} ${res.statusText})`);
  }
  return await res.text();
}

function loadSecondaryData() {
  if (secondaryDataCache) return secondaryDataCache;
  secondaryDataCache = Promise.all([
    fetchJson<ViewPreviewBundle>(assetUrl("view_previews.json"), "view_previews.json").catch(
      () => null
    ),
    fetchJson<UsageMetricsData>(assetUrl("usage_metrics.json"), "usage_metrics.json").catch(
      () => null
    ),
    fetchJson<VolumeQualityIndex>(
      assetUrl("volume_quality_index.json"),
      "volume_quality_index.json"
    ).catch(() => null),
  ]).then(([viewPreviews, usageMetrics, volumeQuality]) => ({
    viewPreviews,
    usageMetrics,
    volumeQuality,
  }));
  return secondaryDataCache;
}

/**
 * Ultra-lightweight critical-path boot loader: awaits ONLY the 3 `<link rel="preload">` core files
 * (`portal.config.json`, `catalog_manifest.json`, `tables/bundle_summaries_lite.ndjson` — ~30 KB gzip)
 * so Home and Catalogo render their LCP Hero/Header immediately on Mobile Slow 4G.
 */
export function loadFastCoreCatalog(): Promise<CoreCatalogData> {
  if (coreCache) return coreCache;
  if (fastCoreCache) return fastCoreCache;
  fastCoreCache = (async () => {
    const manifestPromise = fetchJson<CatalogManifest>(
      assetUrl("catalog_manifest.json"),
      "catalog_manifest.json"
    );

    const parallelLiteBundlesPromise = fetchText(
      assetUrl("tables/bundle_summaries_lite.ndjson"),
      "bundle_summaries_lite.ndjson"
    ).catch(() => null);

    const bundlesTablePromise = manifestPromise.then(async (manifest) => {
      const major = String(manifest.catalog_format_version || "").split(".")[0];
      if (major !== EXPECTED_MAJOR) {
        throw new Error(
          `Versión de catálogo incompatible: ${manifest.catalog_format_version} (esperada ${EXPECTED_MAJOR}.x)`
        );
      }

      const parallelLiteRaw = await parallelLiteBundlesPromise;
      const liteEntry = manifest.tables.bundle_summaries_lite;
      const useParallelLite =
        Boolean(liteEntry) &&
        parallelLiteRaw !== null &&
        liteEntry?.ndjson === "tables/bundle_summaries_lite.ndjson";

      const bundlesRaw = useParallelLite
        ? parallelLiteRaw!
        : liteEntry
          ? await fetchText(
              assetUrl(liteEntry.ndjson, liteEntry.sha256),
              "bundle_summaries_lite.ndjson"
            ).catch(() =>
              fetchText(
                assetUrl(
                  manifest.tables.bundle_summaries.ndjson,
                  manifest.tables.bundle_summaries.sha256
                ),
                "bundle_summaries.ndjson"
              )
            )
          : await fetchText(
              assetUrl(
                manifest.tables.bundle_summaries.ndjson,
                manifest.tables.bundle_summaries.sha256
              ),
              "bundle_summaries.ndjson"
            );

      return {
        manifest,
        bundles: parseNdjson<BundleSummaryRow>(bundlesRaw),
      };
    });

    const [config, tables] = await Promise.all([
      fetchJson<PortalConfig>(assetUrl("portal.config.json"), "portal.config.json"),
      bundlesTablePromise,
    ]);

    return {
      config,
      manifest: tables.manifest,
      bundles: tables.bundles,
      nodes: [],
      federation: null,
      viewPreviews: null,
      attributionsIndex: null,
      usageMetrics: null,
      volumeQuality: null,
      nodesLoaded: false,
    };
  })().catch((err) => {
    fastCoreCache = null;
    throw err;
  });
  return fastCoreCache;
}

/**
 * Streams secondary Home metrics (`view_previews.json`, `usage_metrics.json`, `volume_quality_index.json`)
 * right after first paint without blocking LCP.
 */
export async function hydrateSecondaryCatalogData(
  base: CoreCatalogData
): Promise<CoreCatalogData> {
  if (base.viewPreviews && base.usageMetrics && base.volumeQuality) {
    return base;
  }
  const sec = await loadSecondaryData();
  return {
    ...base,
    viewPreviews: base.viewPreviews ?? sec.viewPreviews,
    usageMetrics: base.usageMetrics ?? sec.usageMetrics,
    volumeQuality: base.volumeQuality ?? sec.volumeQuality,
  };
}

export function loadCatalogNodes(manifest: CatalogManifest): Promise<CatalogNodeRow[]> {
  if (nodesCache) return nodesCache;
  nodesCache = fetchText(
    assetUrl(manifest.tables.catalog_nodes.ndjson, manifest.tables.catalog_nodes.sha256),
    "catalog_nodes.ndjson"
  )
    .then((raw) => parseNdjson<CatalogNodeRow>(raw))
    .catch((err) => {
      nodesCache = null;
      throw err;
    });
  return nodesCache;
}

function loadFederationStatus(): Promise<FederationStatus | null> {
  if (federationCache) return federationCache;
  federationCache = fetchJson<FederationStatus>(
    assetUrl("federation_status.json"),
    "federation_status.json"
  ).catch(() => null);
  return federationCache;
}

function loadAttributionsIndex(): Promise<AttributionsIndex | null> {
  if (attributionsCache) return attributionsCache;
  attributionsCache = fetchJson<AttributionsIndex>(
    assetUrl("attributions_index.json"),
    "attributions_index.json"
  ).catch(() => null);
  return attributionsCache;
}

/**
 * Hydrates a fast catalog with `tables/catalog_nodes.ndjson`, `federation_status.json`,
 * `attributions_index.json`, and secondary metrics on-demand (cached singleton).
 */
export function hydrateFullCatalog(base: CoreCatalogData): Promise<CoreCatalogData> {
  if (base.nodesLoaded || base.nodes.length > 0) {
    return Promise.resolve(base);
  }
  if (coreCache) return coreCache;
  coreCache = (async () => {
    const [nodes, federation, attributionsIndex, sec] = await Promise.all([
      loadCatalogNodes(base.manifest),
      loadFederationStatus(),
      loadAttributionsIndex(),
      loadSecondaryData(),
    ]);
    return {
      ...base,
      nodes,
      federation: base.federation ?? federation,
      attributionsIndex: base.attributionsIndex ?? attributionsIndex,
      viewPreviews: base.viewPreviews ?? sec.viewPreviews,
      usageMetrics: base.usageMetrics ?? sec.usageMetrics,
      volumeQuality: base.volumeQuality ?? sec.volumeQuality,
      nodesLoaded: true,
    };
  })().catch((err) => {
    coreCache = null;
    throw err;
  });
  return coreCache;
}

export function loadCoreCatalog(): Promise<CoreCatalogData> {
  if (coreCache) return coreCache;
  coreCache = (async () => {
    const parallelNodesPromise =
      !fastCoreCache && !nodesCache
        ? fetchText(assetUrl("tables/catalog_nodes.ndjson"), "catalog_nodes.ndjson").catch(
            () => null
          )
        : Promise.resolve(null);
    const federationPromise = loadFederationStatus();
    const attributionsPromise = loadAttributionsIndex();
    const secondaryPromise = loadSecondaryData();

    const fast = await loadFastCoreCatalog();
    const parallelNodesRaw = await parallelNodesPromise;

    let nodes: CatalogNodeRow[];
    if (
      parallelNodesRaw !== null &&
      fast.manifest.tables.catalog_nodes.ndjson === "tables/catalog_nodes.ndjson"
    ) {
      nodes = parseNdjson<CatalogNodeRow>(parallelNodesRaw);
      nodesCache = Promise.resolve(nodes);
    } else {
      nodes = await loadCatalogNodes(fast.manifest);
    }

    const [federation, attributionsIndex, sec] = await Promise.all([
      federationPromise,
      attributionsPromise,
      secondaryPromise,
    ]);

    return {
      ...fast,
      nodes,
      federation: fast.federation ?? federation,
      attributionsIndex: fast.attributionsIndex ?? attributionsIndex,
      viewPreviews: fast.viewPreviews ?? sec.viewPreviews,
      usageMetrics: fast.usageMetrics ?? sec.usageMetrics,
      volumeQuality: fast.volumeQuality ?? sec.volumeQuality,
      nodesLoaded: true,
    };
  })().catch((err) => {
    coreCache = null;
    throw err;
  });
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
  if (p) {
    // Refresh LRU position
    docPackCache.delete(packPath);
    docPackCache.set(packPath, p);
  } else {
    if (docPackCache.size >= MAX_CACHED_DOC_PACKS) {
      const oldestKey = docPackCache.keys().next().value;
      if (oldestKey !== undefined) {
        docPackCache.delete(oldestKey);
      }
    }
    const meta = manifest.packs.docs.find((x) => x.path === packPath);
    p = fetchJson<DocPack>(assetUrl(packPath, meta?.sha256), packPath).catch((err) => {
      docPackCache.delete(packPath);
      throw err;
    });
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

export function loadPrecomputedViewPack(
  bundleSlug: string,
  manifest?: CatalogManifest
): Promise<OwidPrecomputedViewPack | null> {
  const cleanSlug = bundleSlug.trim();
  if (!cleanSlug) return Promise.resolve(null);
  const existing = owidViewPackCache.get(cleanSlug);
  if (existing) return existing;

  const versionTag = manifest?.tables?.catalog_nodes?.sha256;
  const packPath = `packs/views-${cleanSlug}.json`;
  const promise = fetchJson<Record<string, unknown>>(
    assetUrl(packPath, versionTag),
    packPath
  )
    .then((raw) => {
      if (!raw || typeof raw !== "object") return null;
      if (
        "items" in raw &&
        raw.items &&
        typeof raw.items === "object" &&
        !("node_key" in raw)
      ) {
        return raw.items as OwidPrecomputedViewPack;
      }
      return raw as unknown as OwidPrecomputedViewPack;
    })
    .catch(() => null);

  owidViewPackCache.set(cleanSlug, promise);
  return promise;
}

export async function loadPrecomputedView(
  nodeKey: string,
  manifest?: CatalogManifest
): Promise<FullPrecomputedViewPayload | null> {
  const colonIdx = nodeKey.indexOf(":");
  if (colonIdx <= 0) return null;
  const bundleSlug = nodeKey.slice(0, colonIdx);
  const pack = await loadPrecomputedViewPack(bundleSlug, manifest);
  return pack?.[nodeKey] ?? null;
}

export function loadBoliviaDepartamentosGeo(
  manifest?: CatalogManifest
): Promise<BoliviaDepartamentosGeo> {
  if (departamentosGeoCache) return departamentosGeoCache;
  const versionTag = manifest?.tables?.catalog_nodes?.sha256;
  departamentosGeoCache = fetchJson<BoliviaDepartamentosGeo>(
    assetUrl("geo/bolivia_departamentos.json", versionTag),
    "geo/bolivia_departamentos.json"
  ).catch((err) => {
    departamentosGeoCache = null;
    throw err;
  });
  return departamentosGeoCache;
}

export function loadBoliviaMunicipiosGeo(
  manifest?: CatalogManifest
): Promise<BoliviaMunicipiosGeo> {
  if (municipiosGeoCache) return municipiosGeoCache;
  const versionTag = manifest?.tables?.catalog_nodes?.sha256;
  municipiosGeoCache = fetchJson<BoliviaMunicipiosGeo>(
    assetUrl("geo/bolivia_municipios.json", versionTag),
    "geo/bolivia_municipios.json"
  ).catch((err) => {
    municipiosGeoCache = null;
    throw err;
  });
  return municipiosGeoCache;
}

export function extractOdknLabelAliases(labels?: OdknLabelsMap | null): string[] {
  if (!labels || typeof labels !== "object") return [];
  const seen = new Set<string>();
  const out: string[] = [];

  const pushVal = (v: unknown) => {
    if (typeof v === "string") {
      const trimmed = v.trim();
      if (!trimmed) return;
      const key = trimmed.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        out.push(trimmed);
      }
      return;
    }
    if (Array.isArray(v)) {
      for (const item of v) pushVal(item);
      return;
    }
    if (v && typeof v === "object") {
      for (const val of Object.values(v as Record<string, unknown>)) {
        pushVal(val);
      }
    }
  };

  pushVal(labels.pref_label);
  pushVal(labels.alt_label);
  return out;
}

/**
 * Memory-safe progressive scanner of `packs/docs-*.json` shards:
 * sorts shards ascending by byte size so small shards (`docs-agetic-data-000.json`
 * is `39.7 KB`) resolve in milliseconds, invokes `onBatchAliases` immediately per
 * resolved shard for live Omnibox refresh, and extracts ONLY lightweight string
 * aliases (`< 50 KB` total RAM) without polluting `docPackCache`.
 */
export function loadDocLabelsIndex(
  manifest: CatalogManifest,
  onBatchAliases?: (batch: Record<string, string[]>) => void
): Promise<Record<string, string[]>> {
  const existing = docLabelsIndexCache.get(manifest);
  if (existing) {
    if (onBatchAliases) {
      if (Object.keys(existing.hydrated).length > 0) {
        onBatchAliases({ ...existing.hydrated });
      }
      existing.listeners.add(onBatchAliases);
      void existing.promise.finally(() => {
        existing.listeners.delete(onBatchAliases);
      });
    }
    return existing.promise;
  }

  const hydrated: Record<string, string[]> = {};
  const listeners = new Set<(batch: Record<string, string[]>) => void>();
  if (onBatchAliases) {
    listeners.add(onBatchAliases);
  }

  const promise = (async () => {
    const versionTag = manifest.tables?.catalog_nodes?.sha256;
    try {
      const precompiled = await fetchJson<Record<string, string[]>>(
        assetUrl("doc_labels_index.json", versionTag),
        "doc_labels_index.json"
      );
      if (precompiled && typeof precompiled === "object" && !Array.isArray(precompiled)) {
        let hasEntries = false;
        for (const [nodeKey, aliases] of Object.entries(precompiled)) {
          if (Array.isArray(aliases) && aliases.length > 0) {
            hydrated[nodeKey] = aliases;
            hasEntries = true;
          }
        }
        if (hasEntries && listeners.size > 0) {
          for (const fn of Array.from(listeners)) {
            fn({ ...hydrated });
          }
        }
        listeners.clear();
        return hydrated;
      }
    } catch {
      // Fallback to progressive shard scan when doc_labels_index.json is absent/404
    }

    const shards = [...(manifest.packs?.docs || [])].sort(
      (a, b) => (a.bytes || 0) - (b.bytes || 0)
    );
    const concurrency = Math.min(6, shards.length || 1);
    let cursor = 0;

    const worker = async () => {
      while (cursor < shards.length) {
        const idx = cursor;
        cursor += 1;
        const entry = shards[idx];
        if (!entry?.path) continue;
        try {
          const pack = await fetchJson<DocPack>(
            assetUrl(entry.path, entry.sha256),
            entry.path
          );
          const batch: Record<string, string[]> = {};
          let hasBatch = false;
          for (const [nodeKey, doc] of Object.entries(pack.items || {})) {
            const aliases = extractOdknLabelAliases(doc.wiki_meta?.labels ?? doc.labels);
            if (aliases.length > 0) {
              hydrated[nodeKey] = aliases;
              batch[nodeKey] = aliases;
              hasBatch = true;
            }
          }
          if (hasBatch && listeners.size > 0) {
            for (const fn of Array.from(listeners)) {
              fn(batch);
            }
          }
        } catch {
          // Non-fatal in synthetic/partial test environments
        }
      }
    };

    await Promise.all(Array.from({ length: concurrency }, () => worker()));
    listeners.clear();
    return hydrated;
  })();

  docLabelsIndexCache.set(manifest, { promise, hydrated, listeners });
  return promise;
}

function normalizeInstitutionLookupKey(raw: string | null | undefined): string {
  return String(raw || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toUpperCase();
}

/**
 * Fast `1.38 MB` bootstrap for Omnibox `⌘K` and `SharedEntityDetailPage`:
 * loads all `9` departments (`01`..`09`), `343` municipalities (`010101`..`090503`),
 * and official source public institutions (`INE`, `BCB`, `AGETIC`, `MP`, etc.) without
 * blocking on the `12.66 MB` `join_graph.json` artifact.
 */
export function loadSharedEntitiesBootstrap(
  catalog: CoreCatalogData
): Promise<SharedEntityRecord[]> {
  const cached = sharedEntitiesBootstrapCache.get(catalog);
  if (cached) return cached;
  const promise = (async () => {
    const bundlesBySlug = new Map(catalog.bundles.map((b) => [b.bundle_slug, b]));
    const ineBundleTitle =
      bundlesBySlug.get("ine-dpa")?.title || "División Político-Administrativa (INE)";
    const gobBundleTitle =
      bundlesBySlug.get("datos-gob-bo")?.title || "Catálogo Nacional de Datos Abiertos";

    const gobPreviewMeta = catalog.manifest.packs?.previews?.find(
      (p) => p.path === "packs/previews-datos-gob-bo-000.json"
    );

    const [deptsGeo, munisGeo, gobPreviewPack] = await Promise.all([
      loadBoliviaDepartamentosGeo(catalog.manifest).catch(() => null),
      loadBoliviaMunicipiosGeo(catalog.manifest).catch(() => null),
      fetchJson<PreviewPack>(
        assetUrl("packs/previews-datos-gob-bo-000.json", gobPreviewMeta?.sha256),
        "packs/previews-datos-gob-bo-000.json"
      ).catch(() => null),
    ]);

    const entities: SharedEntityRecord[] = [];

    if (deptsGeo?.features) {
      for (const f of deptsGeo.features) {
        const code = String(f.codigo || f.properties?.codigo || "").trim();
        const name = String(f.nombre || f.properties?.nombre || code).trim();
        if (!code) continue;
        const sigla = f.sigla || f.properties?.sigla || "";
        const capital = f.capital || f.properties?.capital || "";
        const aliases = Array.from(
          new Set(
            [
              code,
              String(Number(code)),
              name,
              `Departamento de ${name}`,
              sigla,
              capital,
            ].filter(Boolean)
          )
        );
        entities.push({
          id: `entity:ine-dpa:departamentos:${code}`,
          classification_key: "ine-dpa:departamentos",
          bundle_slug: "ine-dpa",
          bundle_title: ineBundleTitle,
          classification_path: "departamentos",
          code,
          name,
          display_title: `Departamento de ${name} (${code})`,
          entity_kind: "departamento",
          type_label_es: "Departamento",
          subtitle: `Código oficial INE ${code}${capital ? ` · Capital: ${capital}` : ""}${sigla ? ` · Sigla ${sigla}` : ""}`,
          aliases,
          route: buildSharedEntityPath("ine-dpa", "departamentos", code),
          sigla: sigla || undefined,
          capital: capital || undefined,
          poblacion_2024: f.poblacion_2024 ?? f.properties?.poblacion_2024,
          superficie_km2: f.superficie_km2 ?? f.properties?.superficie_km2,
        });
      }
    }

    if (munisGeo?.features) {
      for (const f of munisGeo.features) {
        const code = String(f.codigo || f.properties?.codigo || "").trim();
        const name = String(f.nombre || f.properties?.nombre || code).trim();
        if (!code) continue;
        const deptName = f.departamento || f.properties?.departamento || "";
        const deptCode = f.codigo_departamento || f.properties?.codigo_departamento || code.slice(0, 2);
        const provName = f.provincia || f.properties?.provincia || "";
        const provCode = f.codigo_provincia || f.properties?.codigo_provincia || code.slice(0, 4);
        const extraAliases: string[] = [];
        if (code === "020101") extraAliases.push("La Paz", "Municipio de La Paz");
        if (code === "070101") extraAliases.push("Santa Cruz", "Santa Cruz de la Sierra");
        if (code === "030101") extraAliases.push("Cochabamba");
        if (code === "010101") extraAliases.push("Sucre");
        if (code === "050101") extraAliases.push("Villa Imperial de Potosí");
        const aliases = Array.from(
          new Set(
            [
              code,
              name,
              `Municipio de ${name}`,
              deptName ? `${name} (${deptName})` : "",
              ...extraAliases,
            ].filter(Boolean)
          )
        );
        entities.push({
          id: `entity:ine-dpa:municipios:${code}`,
          classification_key: "ine-dpa:municipios",
          bundle_slug: "ine-dpa",
          bundle_title: ineBundleTitle,
          classification_path: "municipios",
          code,
          name,
          display_title: `${name} (${code})`,
          entity_kind: "municipio",
          type_label_es: "Municipio",
          subtitle: `Municipio de ${deptName || "Bolivia"}${provName ? ` · Prov. ${provName}` : ""} · Código INE ${code}`,
          aliases,
          route: buildSharedEntityPath("ine-dpa", "municipios", code),
          parent_department_code: deptCode || undefined,
          parent_department_name: deptName || undefined,
          parent_province_code: provCode || undefined,
          parent_province_name: provName || undefined,
          poblacion_2024: f.poblacion_2024 ?? f.properties?.poblacion_2024,
        });
      }
    }

    const instPreview =
      gobPreviewPack?.items?.["datos-gob-bo:classifications/entidades_publicas"];
    if (instPreview && Array.isArray(instPreview.rows)) {
      const cols = instPreview.columns.map((c) => c.name.toLowerCase());
      const idxCode = Math.max(0, cols.indexOf("codigo"));
      const idxName = cols.indexOf("nombre") >= 0 ? cols.indexOf("nombre") : 1;
      const idxSigla = cols.indexOf("sigla");
      const idxNivel = cols.indexOf("nivel");
      const idxSector = cols.indexOf("sector");

      for (const row of instPreview.rows) {
        const code = String(row[idxCode] ?? "").trim();
        const name = String(row[idxName] ?? code).trim();
        if (!code) continue;
        const sigla = idxSigla >= 0 ? String(row[idxSigla] ?? "").trim() : code;
        const nivel = idxNivel >= 0 ? String(row[idxNivel] ?? "").trim() : "";
        const sector = idxSector >= 0 ? String(row[idxSector] ?? "").trim() : "";
        const extraAliases: string[] = [];
        if (code === "MP") {
          extraAliases.push("Ministerio Público", "Fiscalía General del Estado");
        } else if (code === "OEP") {
          extraAliases.push("Órgano Electoral Plurinacional", "TSE", "SERECI");
        } else if (code === "MEFP") {
          extraAliases.push("Ministerio de Economía y Finanzas Públicas");
        }
        const aliases = Array.from(
          new Set([code, name, sigla, ...extraAliases].filter(Boolean))
        );
        entities.push({
          id: `entity:datos-gob-bo:classifications/entidades_publicas:${code}`,
          classification_key: "datos-gob-bo:classifications/entidades_publicas",
          bundle_slug: "datos-gob-bo",
          bundle_title: gobBundleTitle,
          classification_path: "classifications/entidades_publicas",
          code,
          name,
          display_title: sigla && sigla !== name ? `${name} (${sigla})` : name,
          entity_kind: "institucion",
          type_label_es: "Institución pública",
          subtitle: [
            sigla ? `Sigla ${sigla}` : "",
            sector ? `Sector ${sector}` : "",
            nivel ? `Nivel ${nivel}` : "",
          ]
            .filter(Boolean)
            .join(" · ") || "Entidad pública productora de datos",
          aliases,
          route: buildSharedEntityPath(
            "datos-gob-bo",
            "classifications/entidades_publicas",
            code
          ),
          sigla: sigla || undefined,
          sector: sector || undefined,
          nivel: nivel || undefined,
        });
      }
    }

    // Merge portal.config.json source_institutions onto existing official institutions by code/sigla/name/aliases
    const instByLookupKey = new Map<string, SharedEntityRecord>();
    const registerInstKeys = (ent: SharedEntityRecord) => {
      for (const candidate of [ent.code, ent.sigla, ent.name, ...ent.aliases]) {
        const key = normalizeInstitutionLookupKey(candidate);
        if (key && !instByLookupKey.has(key)) {
          instByLookupKey.set(key, ent);
        }
      }
    };
    for (const ent of entities) {
      if (ent.entity_kind === "institucion") {
        registerInstKeys(ent);
      }
    }

    for (const inst of catalog.config.source_institutions || []) {
      const code = inst.name.trim();
      if (!code) continue;
      const fullName = (inst.full_name || inst.name).trim();
      const codeKey = normalizeInstitutionLookupKey(code);
      const fullNameKey = normalizeInstitutionLookupKey(fullName);
      const existing =
        (codeKey ? instByLookupKey.get(codeKey) : undefined) ||
        (fullNameKey ? instByLookupKey.get(fullNameKey) : undefined);

      if (existing) {
        existing.aliases = Array.from(
          new Set([...existing.aliases, code, fullName].filter(Boolean))
        );
        registerInstKeys(existing);
        continue;
      }

      const created: SharedEntityRecord = {
        id: `entity:datos-gob-bo:classifications/entidades_publicas:${code}`,
        classification_key: "datos-gob-bo:classifications/entidades_publicas",
        bundle_slug: "datos-gob-bo",
        bundle_title: gobBundleTitle,
        classification_path: "classifications/entidades_publicas",
        code,
        name: fullName,
        display_title: fullName !== code ? `${fullName} (${code})` : fullName,
        entity_kind: "institucion",
        type_label_es: "Institución pública",
        subtitle: `Institución pública fuente · Sigla ${code}`,
        aliases: Array.from(new Set([code, fullName].filter(Boolean))),
        route: buildSharedEntityPath(
          "datos-gob-bo",
          "classifications/entidades_publicas",
          code
        ),
        sigla: code,
      };
      entities.push(created);
      registerInstKeys(created);
    }

    return entities;
  })();
  sharedEntitiesBootstrapCache.set(catalog, promise);
  return promise;
}

export function publicDiscoveryUrl(relPath: string): string {
  return assetUrl(relPath);
}
