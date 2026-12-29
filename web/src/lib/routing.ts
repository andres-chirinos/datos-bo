import type {
  BundleSummaryRow,
  CatalogNodeRow,
  JoinGraph,
} from "../types/catalog";

export const SPA_REDIRECT_STORAGE_KEY = "datos_bo_spa_redirect";
export const SPA_REDIRECT_GUARD_KEY = "datos_bo_spa_redirect_guard";

export function normalizeConfiguredBasePath(
  rawBase: string = import.meta.env.BASE_URL || "/"
): string {
  const trimmed = String(rawBase || "/").trim();
  if (!trimmed || trimmed === "/" || trimmed === "./" || trimmed === ".") {
    return "";
  }
  const stripped = trimmed.replace(/^\.?\//, "").replace(/\/+$/, "");
  return stripped ? `/${stripped}` : "";
}

export function resolveActiveBasename(
  pathname: string = typeof window !== "undefined" ? window.location.pathname : "/",
  rawBase: string = import.meta.env.BASE_URL || "/"
): string {
  const configured = normalizeConfiguredBasePath(rawBase);
  if (!configured) return "/";
  if (pathname === configured || pathname.startsWith(`${configured}/`)) {
    return configured;
  }
  return "/";
}

export function stripActiveBasePath(pathname: string, activeBasename: string): string {
  if (!activeBasename || activeBasename === "/") return pathname || "/";
  if (pathname === activeBasename) return "/";
  if (pathname.startsWith(`${activeBasename}/`)) {
    return pathname.slice(activeBasename.length) || "/";
  }
  return pathname || "/";
}

export function prependActiveBasePath(appTarget: string, activeBasename: string): string {
  const cleanTarget = appTarget.startsWith("/") ? appTarget : `/${appTarget}`;
  if (!activeBasename || activeBasename === "/") return cleanTarget;
  return cleanTarget === "/" ? `${activeBasename}/` : `${activeBasename}${cleanTarget}`;
}

export function safeDecodeURIComponent(segment: string): string {
  try {
    const once = decodeURIComponent(segment);
    if (/%[0-9a-fA-F]{2}/.test(once)) {
      try {
        return decodeURIComponent(once);
      } catch {
        return once;
      }
    }
    return once;
  } catch {
    return segment;
  }
}

export function encodeRouteSegments(relPath: string): string {
  return relPath
    .split("/")
    .map((p) => p.trim())
    .filter((p) => p.length > 0 && p !== "." && p !== "..")
    .map((p) => encodeURIComponent(p))
    .join("/");
}

export function buildBundlePath(bundleSlug: string): string {
  return `/paquetes/${encodeURIComponent(bundleSlug.trim())}`;
}

export function buildCanonicalNodePath(node: {
  bundle_slug: string;
  rel_path?: string | null;
  concept_id?: string | null;
  okf_type?: string | null;
  node_key?: string | null;
}): string {
  const slug = String(node.bundle_slug || "").trim();
  let rel = String(node.rel_path || "")
    .trim()
    .replace(/\.md$/i, "")
    .replace(/^\/+|\/+$/g, "");
  if (!rel) {
    rel = String(node.concept_id || "")
      .trim()
      .replace(/\.md$/i, "")
      .replace(/^\/+|\/+$/g, "");
  }
  if (!rel && node.node_key && node.node_key.includes(":")) {
    rel = node.node_key
      .split(":")
      .slice(1)
      .join(":")
      .replace(/\.md$/i, "")
      .replace(/^\/+|\/+$/g, "");
  }
  if (node.okf_type === "View" && rel && !rel.startsWith("views/")) {
    rel = `views/${rel}`;
  }
  const encSlug = encodeURIComponent(slug);
  const encRel = encodeRouteSegments(rel);
  return encRel ? `/paquetes/${encSlug}/${encRel}` : `/paquetes/${encSlug}`;
}

/** Ergonomic alias for downstream M3 & M4 imports */
export const canonicalNodeRoute = buildCanonicalNodePath;

export function buildCanonicalNodePathFromKey(
  rawNodeKey: string,
  nodesByKey?: ReadonlyMap<string, CatalogNodeRow>
): string | null {
  const decoded = safeDecodeURIComponent(rawNodeKey.trim()).replace(/^\/+|\/+$/g, "");
  if (!decoded) return null;
  const existing = nodesByKey?.get(decoded);
  if (existing) return buildCanonicalNodePath(existing);

  const colonIdx = decoded.indexOf(":");
  if (colonIdx <= 0) return null;
  const bundleSlug = decoded.slice(0, colonIdx).trim();
  const relRaw = decoded
    .slice(colonIdx + 1)
    .trim()
    .replace(/\.md$/i, "")
    .replace(/^\/+|\/+$/g, "");
  if (!bundleSlug) return null;
  if (!relRaw) return buildBundlePath(bundleSlug);
  return `/paquetes/${encodeURIComponent(bundleSlug)}/${encodeRouteSegments(relRaw)}`;
}

export function buildSharedEntityPath(
  bundleSlug: string,
  classificationPath: string,
  entityCode: string
): string {
  const cleanCls = classificationPath.replace(/\.md$/i, "").replace(/^\/+|\/+$/g, "");
  return `/paquetes/${encodeURIComponent(bundleSlug.trim())}/${encodeRouteSegments(cleanCls)}/${encodeURIComponent(entityCode.trim())}`;
}

export function buildSharedEntityPathFromClassificationKey(
  classificationKey: string,
  entityCode: string,
  nodesByKey?: ReadonlyMap<string, CatalogNodeRow>
): string | null {
  const clsNode = nodesByKey?.get(classificationKey);
  if (clsNode) {
    const clsPath = (clsNode.rel_path || clsNode.concept_id || "")
      .replace(/\.md$/i, "")
      .replace(/^\/+|\/+$/g, "");
    return buildSharedEntityPath(clsNode.bundle_slug, clsPath, entityCode);
  }
  const colonIdx = classificationKey.indexOf(":");
  if (colonIdx <= 0) return null;
  return buildSharedEntityPath(
    classificationKey.slice(0, colonIdx),
    classificationKey.slice(colonIdx + 1),
    entityCode
  );
}

function mergeQueryStrings(
  outerSearch: string,
  innerSearch: string,
  defaults?: Record<string, string>,
  remapModeGrafo = false
): string {
  const merged = new URLSearchParams();
  if (defaults) {
    for (const [k, v] of Object.entries(defaults)) {
      merged.set(k, v);
    }
  }
  for (const raw of [outerSearch, innerSearch]) {
    const clean = raw.startsWith("?") ? raw.slice(1) : raw;
    if (!clean) continue;
    const sp = new URLSearchParams(clean);
    for (const [k, v] of sp.entries()) {
      if (remapModeGrafo && k === "mode" && v === "grafo") {
        if (!merged.has("tab")) merged.set("tab", "cruces");
        continue;
      }
      merged.set(k, v);
    }
  }
  const qs = merged.toString();
  return qs ? `?${qs}` : "";
}

export function isSafeSameOriginAppPath(
  candidate: string,
  origin = "https://www.andreschirinos.com"
): boolean {
  if (typeof candidate !== "string" || candidate.length === 0) return false;
  if (/[\u0000-\u001f\u007f\\]/.test(candidate)) return false;
  if (!/^\/(?![\\/])/.test(candidate)) return false;
  try {
    const baseOrigin = new URL(origin).origin;
    const parsed = new URL(candidate, baseOrigin);
    return (
      parsed.origin === baseOrigin &&
      parsed.pathname.startsWith("/") &&
      !parsed.pathname.startsWith("//")
    );
  } catch {
    return false;
  }
}

export function resolveLegacyRouteTarget(
  appPath: string,
  innerSearch = "",
  outerSearch = "",
  nodesByKey?: ReadonlyMap<string, CatalogNodeRow>
): string | null {
  if (typeof appPath !== "string" || /[\u0000-\u001f\u007f]/.test(appPath)) {
    return null;
  }
  const trimmed = appPath.trim();
  if (/^[\\/]{2,}/.test(trimmed)) {
    return null;
  }
  const cleanPath =
    ("/" + trimmed.replace(/^[\/\\]+/, "").replace(/[\\/]+/g, "/")).replace(
      /\/+$/,
      ""
    ) || "/";

  let target: string | null = null;
  if (cleanPath === "/buscador" || cleanPath === "/explorar") {
    target = `/catalogo${mergeQueryStrings(outerSearch, innerSearch, undefined, true)}`;
  } else if (cleanPath === "/fuentes" || cleanPath === "/nodos") {
    target = `/catalogo${mergeQueryStrings(outerSearch, innerSearch, { tab: "paquetes" })}`;
  } else if (cleanPath === "/variables") {
    target = `/catalogo${mergeQueryStrings(outerSearch, innerSearch, { tab: "variables" })}`;
  } else if (cleanPath === "/explorador" || cleanPath === "/vistas") {
    target = `/laboratorio${mergeQueryStrings(outerSearch, innerSearch)}`;
  } else if (cleanPath === "/concepto" || cleanPath.startsWith("/concepto/")) {
    const rawRest = cleanPath.slice("/concepto".length).replace(/^[\/\\]+/, "");
    if (!rawRest) {
      target = `/catalogo${mergeQueryStrings(outerSearch, innerSearch)}`;
    } else {
      const mapped = buildCanonicalNodePathFromKey(rawRest, nodesByKey);
      if (mapped) {
        target = `${mapped}${mergeQueryStrings(outerSearch, innerSearch)}`;
      } else {
        target = `/paquetes/${encodeURIComponent(safeDecodeURIComponent(rawRest))}${mergeQueryStrings(outerSearch, innerSearch)}`;
      }
    }
  }

  return target && isSafeSameOriginAppPath(target) ? target : null;
}

export function resolveLegacyHashToAppTarget(
  rawHash: string,
  outerSearch = "",
  nodesByKey?: ReadonlyMap<string, CatalogNodeRow>
): string | null {
  if (
    !rawHash ||
    (!rawHash.startsWith("#/") && rawHash !== "#") ||
    /[\u0000-\u001f\u007f]/.test(rawHash)
  ) {
    return null;
  }
  const body = rawHash === "#" ? "/" : rawHash.slice(1);
  if (/^[\\/]{2,}/.test(body)) {
    return null;
  }
  const qIdx = body.indexOf("?");
  const hashPath = qIdx >= 0 ? body.slice(0, qIdx) : body;
  const hashSearch = qIdx >= 0 ? body.slice(qIdx + 1) : "";
  if (hashPath.includes("\\")) {
    return null;
  }

  const legacyMapped = resolveLegacyRouteTarget(hashPath, hashSearch, outerSearch, nodesByKey);
  if (legacyMapped) return legacyMapped;

  const normPath =
    ("/" + hashPath.replace(/^[\/\\]+/, "")).replace(/\/+$/, "") || "/";
  const candidate = `${normPath}${mergeQueryStrings(outerSearch, hashSearch)}`;
  return isSafeSameOriginAppPath(candidate) ? candidate : null;
}

/**
 * Synchronous pre-mount URL normalizer called in `web/src/main.tsx` BEFORE `createRoot`:
 * 1. Restores `404.html` SPA fallback path from `sessionStorage["datos_bo_spa_redirect"]`
 *    if `spa-restore.js` has not already consumed it (rejecting protocol-relative `//...`
 *    and WHATWG leading-backslash `/\...` open-redirect payloads).
 * 2. Rewrites legacy `#/...` hashes and legacy flat routes (`/concepto/...`, `/buscador`,
 *    `/fuentes`, `/variables`, `/explorador`, `/vistas`) to canonical hierarchical URLs
 *    in-place via `window.history.replaceState` (0 extra history entries, Back never traps).
 */
export function applyBootUrlNormalization(
  win: Window = window,
  rawBase: string = import.meta.env.BASE_URL || "/"
): void {
  const origin =
    win.location?.origin && win.location.origin !== "null"
      ? win.location.origin
      : "https://www.andreschirinos.com";

  try {
    const saved = win.sessionStorage.getItem(SPA_REDIRECT_STORAGE_KEY);
    if (saved !== null) {
      win.sessionStorage.removeItem(SPA_REDIRECT_STORAGE_KEY);
      win.sessionStorage.removeItem(SPA_REDIRECT_GUARD_KEY);
      const trimmed = saved.trim();
      if (isSafeSameOriginAppPath(trimmed, origin)) {
        win.history.replaceState(null, "", trimmed);
      }
    }
  } catch {
    // sessionStorage or replaceState unavailable in restricted environments
  }

  const activeBasename = resolveActiveBasename(win.location.pathname, rawBase);

  if (win.location.hash && (win.location.hash.startsWith("#/") || win.location.hash === "#")) {
    const appTarget = resolveLegacyHashToAppTarget(win.location.hash, win.location.search);
    if (appTarget) {
      const fullTarget = prependActiveBasePath(appTarget, activeBasename);
      if (isSafeSameOriginAppPath(fullTarget, origin)) {
        try {
          win.history.replaceState(null, "", fullTarget);
          return;
        } catch {
          // Guard against browser History SecurityError on unusual URLs
        }
      }
    } else {
      // Scrub unsafe authority-like hash payloads (e.g. `#/\evil.example/phish`) cleanly
      const fallbackRoot = isSafeSameOriginAppPath(win.location.pathname, origin)
        ? `${win.location.pathname}${win.location.search}`
        : prependActiveBasePath("/", activeBasename);
      try {
        win.history.replaceState(null, "", fallbackRoot);
      } catch {
        // Ignore History SecurityError if environment blocks replaceState
      }
      return;
    }
  }

  const appPath = stripActiveBasePath(win.location.pathname, activeBasename);
  const legacyFlatTarget = resolveLegacyRouteTarget(appPath, win.location.search);
  if (legacyFlatTarget) {
    const fullFlatTarget = prependActiveBasePath(legacyFlatTarget, activeBasename);
    if (isSafeSameOriginAppPath(fullFlatTarget, origin)) {
      try {
        win.history.replaceState(null, "", fullFlatTarget);
      } catch {
        // Guard against browser History SecurityError
      }
    }
  }
}

export type BundleSubrouteResolution =
  | { kind: "bundle"; bundleSlug: string; bundle: BundleSummaryRow | null }
  | {
      kind: "view";
      bundleSlug: string;
      bundle: BundleSummaryRow | null;
      viewPath: string;
      viewSlug: string;
      nodeKey: string;
      node: CatalogNodeRow | null;
    }
  | {
      kind: "concept";
      bundleSlug: string;
      bundle: BundleSummaryRow | null;
      conceptPath: string;
      nodeKey: string;
      node: CatalogNodeRow | null;
    }
  | {
      kind: "shared_entity";
      bundleSlug: string;
      bundle: BundleSummaryRow | null;
      classificationPath: string;
      classificationKey: string;
      classificationNode: CatalogNodeRow | null;
      entityCode: string;
    };

export function resolveBundleSubroute(args: {
  bundleSlug: string;
  splat?: string;
  rawAppPathname?: string;
  bundlesBySlug: ReadonlyMap<string, BundleSummaryRow>;
  nodesByKey: ReadonlyMap<string, CatalogNodeRow>;
  joinGraph?: JoinGraph | null;
}): BundleSubrouteResolution {
  const bundleSlug = safeDecodeURIComponent(String(args.bundleSlug || "").trim());
  const bundle = args.bundlesBySlug.get(bundleSlug) ?? null;

  const cleanSplat = String(args.splat || "")
    .trim()
    .replace(/^\/+|\/+$/g, "")
    .replace(/\.md$/i, "");

  if (!cleanSplat) {
    return { kind: "bundle", bundleSlug, bundle };
  }

  if (cleanSplat.startsWith("views/") && cleanSplat.slice("views/".length).trim().length > 0) {
    const nodeKey = `${bundleSlug}:${cleanSplat}`;
    return {
      kind: "view",
      bundleSlug,
      bundle,
      viewPath: cleanSplat,
      viewSlug: cleanSplat.slice("views/".length),
      nodeKey,
      node: args.nodesByKey.get(nodeKey) ?? null,
    };
  }

  // Step 1: Exact catalog_nodes match (`${bundleSlug}:${cleanSplat}`)
  const exactKey = `${bundleSlug}:${cleanSplat}`;
  const matchedNode = args.nodesByKey.get(exactKey);
  if (matchedNode) {
    if (matchedNode.okf_type === "View") {
      const viewPath = cleanSplat.startsWith("views/") ? cleanSplat : `views/${cleanSplat}`;
      return {
        kind: "view",
        bundleSlug,
        bundle,
        viewPath,
        viewSlug: viewPath.replace(/^views\//, ""),
        nodeKey: matchedNode.node_key,
        node: matchedNode,
      };
    }
    return {
      kind: "concept",
      bundleSlug,
      bundle,
      conceptPath: cleanSplat,
      nodeKey: matchedNode.node_key,
      node: matchedNode,
    };
  }

  const isKnownClassification = (clsKey: string): CatalogNodeRow | null => {
    const clsNode = args.nodesByKey.get(clsKey) ?? null;
    if (clsNode && clsNode.okf_type === "Classification") return clsNode;
    if (args.joinGraph?.classifications?.[clsKey]) return clsNode;
    return null;
  };

  // Step 2a: Primary raw URL segment split (preserves %2F inside final encoded entityCode segment)
  if (args.rawAppPathname) {
    const prefixMatch = args.rawAppPathname.match(/^\/?paquetes\/[^/]+\/(.+)$/);
    if (prefixMatch && prefixMatch[1]) {
      const rawTailSegments = prefixMatch[1]
        .replace(/\/+$/, "")
        .split("/")
        .filter(Boolean);
      if (rawTailSegments.length >= 2) {
        const parentPath = rawTailSegments
          .slice(0, -1)
          .map(safeDecodeURIComponent)
          .join("/")
          .replace(/\.md$/i, "");
        const entityCode = safeDecodeURIComponent(
          rawTailSegments[rawTailSegments.length - 1]
        ).trim();
        const clsKey = `${bundleSlug}:${parentPath}`;
        const clsNode = isKnownClassification(clsKey);
        if (entityCode && (clsNode !== null || Boolean(args.joinGraph?.classifications?.[clsKey]))) {
          return {
            kind: "shared_entity",
            bundleSlug,
            bundle,
            classificationPath: parentPath,
            classificationKey: clsKey,
            classificationNode: clsNode,
            entityCode,
          };
        }
      }
    }
  }

  // Step 2b: Longest-prefix Classification fallback across 1-, 2-, and 3-segment paths
  const decodedSegs = cleanSplat.split("/").filter(Boolean);
  for (let i = decodedSegs.length - 1; i >= 1; i -= 1) {
    const parentPath = decodedSegs.slice(0, i).join("/");
    const entityCode = decodedSegs.slice(i).join("/").trim();
    const clsKey = `${bundleSlug}:${parentPath}`;
    const clsNode = isKnownClassification(clsKey);
    if (entityCode && (clsNode !== null || Boolean(args.joinGraph?.classifications?.[clsKey]))) {
      return {
        kind: "shared_entity",
        bundleSlug,
        bundle,
        classificationPath: parentPath,
        classificationKey: clsKey,
        classificationNode: clsNode,
        entityCode,
      };
    }
  }

  // Step 3: Unknown sub-path -> ConceptDetailPage Spanish institutional not-found state
  return {
    kind: "concept",
    bundleSlug,
    bundle,
    conceptPath: cleanSplat,
    nodeKey: exactKey,
    node: null,
  };
}

export type PaqueteRouteResolution =
  | { kind: "bundle"; bundle: BundleSummaryRow }
  | {
      kind: "chart_view";
      bundle: BundleSummaryRow;
      node: CatalogNodeRow | null;
      viewPath: string;
      nodeKey: string;
    }
  | { kind: "concept"; bundle: BundleSummaryRow; node: CatalogNodeRow; conceptPath: string }
  | {
      kind: "shared_entity";
      bundle: BundleSummaryRow;
      classificationNode: CatalogNodeRow | null;
      classificationKey: string;
      classificationPath: string;
      entityCode: string;
    }
  | { kind: "unknown_bundle"; bundleSlug: string }
  | { kind: "unknown_concept"; bundle: BundleSummaryRow; attemptedPath: string };

/** Ergonomic high-level resolver for M4 pages accepting `CoreCatalogData`-shaped arrays */
export function resolvePaqueteRoute(args: {
  bundleSlug: string;
  splat?: string;
  rawAppPathname?: string;
  bundles: readonly BundleSummaryRow[];
  nodes: readonly CatalogNodeRow[];
  joinGraph?: JoinGraph | null;
}): PaqueteRouteResolution {
  const bundlesBySlug = new Map(args.bundles.map((b) => [b.bundle_slug, b]));
  const nodesByKey = new Map(args.nodes.map((n) => [n.node_key, n]));
  const res = resolveBundleSubroute({
    bundleSlug: args.bundleSlug,
    splat: args.splat,
    rawAppPathname: args.rawAppPathname,
    bundlesBySlug,
    nodesByKey,
    joinGraph: args.joinGraph,
  });

  if (!res.bundle) {
    return { kind: "unknown_bundle", bundleSlug: res.bundleSlug };
  }
  if (res.kind === "bundle") {
    return { kind: "bundle", bundle: res.bundle };
  }
  if (res.kind === "view") {
    return {
      kind: "chart_view",
      bundle: res.bundle,
      node: res.node,
      viewPath: res.viewPath,
      nodeKey: res.nodeKey,
    };
  }
  if (res.kind === "shared_entity") {
    return {
      kind: "shared_entity",
      bundle: res.bundle,
      classificationNode: res.classificationNode,
      classificationKey: res.classificationKey,
      classificationPath: res.classificationPath,
      entityCode: res.entityCode,
    };
  }
  if (res.node) {
    return {
      kind: "concept",
      bundle: res.bundle,
      node: res.node,
      conceptPath: res.conceptPath,
    };
  }
  return {
    kind: "unknown_concept",
    bundle: res.bundle,
    attemptedPath: res.conceptPath,
  };
}
