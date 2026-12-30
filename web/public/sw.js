/* Datos Bolivia — Lightweight Offline Service Worker (Stale-While-Revalidate + Network-First HTML) */
const SHELL_CACHE = "datos-bo-shell-v1";
const DATA_CACHE = "datos-bo-data-v1";
const PAGES_CACHE = "datos-bo-pages-v1";
const ACTIVE_CACHES = new Set([SHELL_CACHE, DATA_CACHE, PAGES_CACHE]);
const MAX_CACHEABLE_BYTES = 5 * 1024 * 1024; // 5 MB cap to avoid caching huge WASM / join_graph files

const PRECACHE_REL_PATHS = [
  "portal.config.json",
  "catalog_manifest.json",
  "tables/bundle_summaries_lite.ndjson",
  "usage_metrics.json",
];

function getScopeBase() {
  const raw = self.registration && self.registration.scope ? self.registration.scope : self.location.origin + "/";
  return raw.endsWith("/") ? raw : raw + "/";
}

function isCacheableResponse(response) {
  if (!response || !response.ok || response.type !== "basic") return false;
  const lenHeader = response.headers.get("content-length");
  if (lenHeader) {
    const bytes = Number(lenHeader);
    if (Number.isFinite(bytes) && bytes > MAX_CACHEABLE_BYTES) return false;
  }
  return true;
}

function isStaticAssetPath(pathname) {
  if (pathname.endsWith(".wasm")) return false;
  return (
    pathname.includes("/assets/") ||
    pathname.endsWith(".woff2") ||
    pathname.includes("/logos/") ||
    pathname.includes("/dashboards/")
  );
}

function isDataOrApiPath(pathname) {
  return (
    pathname.endsWith("/portal.config.json") ||
    pathname.endsWith("/catalog_manifest.json") ||
    pathname.endsWith("/usage_metrics.json") ||
    pathname.endsWith("/view_previews.json") ||
    pathname.endsWith("/volume_quality_index.json") ||
    pathname.endsWith("/federation_status.json") ||
    pathname.endsWith("/attributions_index.json") ||
    pathname.endsWith("/doc_labels_index.json") ||
    pathname.includes("/tables/") ||
    pathname.includes("/packs/") ||
    pathname.includes("/views/") ||
    pathname.includes("/api/") ||
    pathname.includes("/.well-known/") ||
    pathname.includes("/geo/")
  );
}

self.addEventListener("install", (event) => {
  const base = getScopeBase();
  event.waitUntil(
    caches
      .open(DATA_CACHE)
      .then((cache) =>
        Promise.allSettled(
          PRECACHE_REL_PATHS.map((rel) =>
            fetch(new Request(base + rel, { cache: "no-cache" }))
              .then((res) => (isCacheableResponse(res) ? cache.put(base + rel, res) : undefined))
              .catch(() => undefined)
          )
        )
      )
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.map((key) => (ACTIVE_CACHES.has(key) ? undefined : caches.delete(key)))
        )
      )
      .then(() => self.clients.claim())
  );
});

async function networkFirstHtml(request) {
  const cache = await caches.open(PAGES_CACHE);
  try {
    const response = await fetch(request);
    if (isCacheableResponse(response)) {
      cache.put(request, response.clone()).catch(() => undefined);
    }
    return response;
  } catch {
    const cached = await cache.match(request);
    if (cached) return cached;
    const scopeFallback = await cache.match(getScopeBase());
    if (scopeFallback) return scopeFallback;
    return new Response("Sin conexión. Recarga cuando recuperes acceso a la red.", {
      status: 503,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }
}

async function cacheFirstStatic(request) {
  const cache = await caches.open(SHELL_CACHE);
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (isCacheableResponse(response)) {
    cache.put(request, response.clone()).catch(() => undefined);
  }
  return response;
}

async function staleWhileRevalidateData(request, event) {
  const cache = await caches.open(DATA_CACHE);
  const cached = await cache.match(request);

  const networkPromise = fetch(request)
    .then((response) => {
      if (isCacheableResponse(response)) {
        cache.put(request, response.clone()).catch(() => undefined);
      }
      return response;
    })
    .catch(() => null);

  if (cached) {
    event.waitUntil(networkPromise);
    return cached;
  }

  const fresh = await networkPromise;
  if (fresh) return fresh;
  return new Response(JSON.stringify({ error: "offline" }), {
    status: 503,
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.endsWith("/sw.js")) return;

  const accept = request.headers.get("accept") || "";
  if (request.mode === "navigate" || accept.includes("text/html")) {
    event.respondWith(networkFirstHtml(request));
    return;
  }

  if (isStaticAssetPath(url.pathname)) {
    event.respondWith(cacheFirstStatic(request));
    return;
  }

  if (isDataOrApiPath(url.pathname)) {
    event.respondWith(staleWhileRevalidateData(request, event));
  }
});
