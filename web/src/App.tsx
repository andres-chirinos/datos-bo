import { lazy, Suspense, useEffect, useMemo, useRef, useState, type ComponentType } from "react";
import {
  BrowserRouter,
  Link,
  Navigate,
  NavLink,
  Route,
  Routes,
  useLocation,
  useNavigate,
  useParams,
} from "react-router-dom";
import { Search } from "lucide-react";
import {
  loadCoreCatalog,
  publicDiscoveryUrl,
  type CoreCatalogData,
} from "./lib/catalogClient";
import { scrubLayer1TextEs } from "./lib/humanLabels";
import {
  isSafeSameOriginAppPath,
  resolveActiveBasename,
  resolveBundleSubroute,
  resolveLegacyHashToAppTarget,
  resolveLegacyRouteTarget,
  stripActiveBasePath,
} from "./lib/routing";
import { CatalogSearchEngine } from "./lib/searchEngine";
import { registerWebMcpToolsEarly, type WebMcpCatalogBundle } from "./lib/webmcp";
import type { CatalogNodeRow } from "./types/catalog";
import { Layout, PRIMARY_NAV_ITEMS } from "./components/Layout";
import { HomePage } from "./pages/HomePage";

// Route-level lazy page helper supporting both default and named page exports
function lazyPage<P>(
  loader: () => Promise<Record<string, unknown>>,
  namedExport: string
) {
  return lazy(async () => {
    const mod = await loader();
    const candidate = mod.default ?? mod[namedExport];
    if (!candidate) {
      throw new Error(`Lazy page module missing export: ${namedExport}`);
    }
    return { default: candidate as ComponentType<P> };
  });
}

const TablerosPage = lazyPage<{ catalog: CoreCatalogData }>(
  () => import("./pages/TablerosPage") as Promise<Record<string, unknown>>,
  "TablerosPage"
);
const CatalogoPage = lazyPage<{
  catalog: CoreCatalogData;
  searchEngine: CatalogSearchEngine;
}>(
  () => import("./pages/CatalogoPage") as Promise<Record<string, unknown>>,
  "CatalogoPage"
);
const AcercaPage = lazyPage<{ catalog: CoreCatalogData }>(
  () => import("./pages/AcercaPage") as Promise<Record<string, unknown>>,
  "AcercaPage"
);
const DocumentacionPage = lazyPage<{ catalog: CoreCatalogData }>(
  () => import("./pages/DocumentacionPage") as Promise<Record<string, unknown>>,
  "DocumentacionPage"
);
const GraficasPage = lazyPage<{ catalog: CoreCatalogData }>(
  () => import("./pages/GraficasPage") as Promise<Record<string, unknown>>,
  "GraficasPage"
);
const GraficaDetailPage = lazyPage<{ catalog: CoreCatalogData }>(
  () => import("./pages/GraficaDetailPage") as Promise<Record<string, unknown>>,
  "GraficaDetailPage"
);
const BundleDetailPage = lazyPage<{ catalog: CoreCatalogData }>(
  () => import("./pages/BundleDetailPage") as Promise<Record<string, unknown>>,
  "BundleDetailPage"
);
const ConceptDetailPage = lazyPage<{ catalog: CoreCatalogData }>(
  () => import("./pages/ConceptDetailPage") as Promise<Record<string, unknown>>,
  "ConceptDetailPage"
);
const SharedEntityDetailPage = lazyPage<{ catalog: CoreCatalogData }>(
  () => import("./pages/SharedEntityDetailPage") as Promise<Record<string, unknown>>,
  "SharedEntityDetailPage"
);

// Opt-in analytical workbench — sole consumer of DuckDB-WASM, Vega-Lite, and Leaflet
const VistasPage = lazy(() => import("./pages/VistasPage"));

function PageLoadingFallback({ label = "Cargando sección..." }: { label?: string }) {
  return (
    <div
      role="status"
      aria-live="polite"
      data-route-loading="true"
      className="editorial-sheet min-h-[60vh] p-8 flex items-center justify-center text-center text-sm text-[var(--dm-text-muted)]"
    >
      {label}
    </div>
  );
}

/**
 * In-router bridge catching same-document hash navigations (e.g. navigating from
 * `/datos-bo/` to `/datos-bo/#/buscador?q=inflacion`) and replacing history in-place.
 */
function LegacyHashBridge({
  nodesByKey,
}: {
  nodesByKey: ReadonlyMap<string, CatalogNodeRow>;
}) {
  const location = useLocation();
  const navigate = useNavigate();

  useEffect(() => {
    const syncCurrentHash = () => {
      const rawHash = window.location.hash;
      if (!rawHash || (!rawHash.startsWith("#/") && rawHash !== "#")) return;
      const origin =
        window.location?.origin && window.location.origin !== "null"
          ? window.location.origin
          : "https://www.andreschirinos.com";
      const target = resolveLegacyHashToAppTarget(
        rawHash,
        window.location.search,
        nodesByKey
      );
      if (target && isSafeSameOriginAppPath(target, origin)) {
        navigate(target, { replace: true });
      }
    };

    syncCurrentHash();
    window.addEventListener("hashchange", syncCurrentHash);
    return () => window.removeEventListener("hashchange", syncCurrentHash);
  }, [location.hash, location.pathname, location.search, navigate, nodesByKey]);

  return null;
}

function LegacyRouteRedirect({
  nodesByKey,
}: {
  nodesByKey: ReadonlyMap<string, CatalogNodeRow>;
}) {
  const location = useLocation();
  const candidate = resolveLegacyRouteTarget(
    location.pathname,
    location.search,
    "",
    nodesByKey
  );
  const target =
    candidate && isSafeSameOriginAppPath(candidate) ? candidate : "/catalogo";
  return <Navigate to={target} replace />;
}

function PaqueteSubrouteDispatcher({ catalog }: { catalog: CoreCatalogData }) {
  const params = useParams();
  const location = useLocation();

  const bundlesBySlug = useMemo(
    () => new Map(catalog.bundles.map((b) => [b.bundle_slug, b])),
    [catalog.bundles]
  );
  const nodesByKey = useMemo(
    () => new Map(catalog.nodes.map((n) => [n.node_key, n])),
    [catalog.nodes]
  );

  const rawAppPath = stripActiveBasePath(
    location.pathname,
    resolveActiveBasename(location.pathname)
  );

  const resolved = resolveBundleSubroute({
    bundleSlug: params.bundleSlug || "",
    splat: params["*"] || "",
    rawAppPathname: rawAppPath,
    bundlesBySlug,
    nodesByKey,
  });

  if (resolved.kind === "bundle") {
    return <BundleDetailPage catalog={catalog} />;
  }
  if (resolved.kind === "view") {
    return <GraficaDetailPage catalog={catalog} />;
  }
  if (resolved.kind === "shared_entity") {
    return <SharedEntityDetailPage catalog={catalog} />;
  }
  return <ConceptDetailPage catalog={catalog} />;
}

function InstitutionalNotFoundPage() {
  return (
    <div className="editorial-sheet p-6 sm:p-10 space-y-4">
      <div className="editorial-kicker">Error 404 · Ruta no disponible</div>
      <h1 className="font-editorial text-2xl sm:text-3xl font-semibold text-[var(--dm-primary)]">
        Página no encontrada
      </h1>
      <p className="text-sm text-[var(--dm-text-muted)] max-w-2xl leading-relaxed">
        La dirección solicitada no existe o fue trasladada a una ruta jerárquica dentro
        de su paquete de datos correspondiente.
      </p>
      <div className="flex flex-wrap items-center gap-3 pt-1">
        <Link
          to="/"
          className="px-4 py-2 rounded-[3px] bg-[var(--dm-primary)] hover:bg-[var(--dm-primary-hover)] text-white text-xs font-bold transition-colors"
        >
          Ir al Inicio →
        </Link>
        <Link
          to="/catalogo"
          className="px-4 py-2 rounded-[3px] border border-[var(--dm-border)] bg-white hover:border-[var(--dm-interactive)] text-xs font-bold text-[var(--dm-primary)] transition-colors"
        >
          Buscar en Catálogo →
        </Link>
      </div>
    </div>
  );
}

export function AppRoutes({
  catalog,
  searchEngine,
}: {
  catalog: CoreCatalogData;
  searchEngine: CatalogSearchEngine;
}) {
  const nodesByKey = useMemo(
    () => new Map(catalog.nodes.map((n) => [n.node_key, n])),
    [catalog.nodes]
  );

  return (
    <>
      <LegacyHashBridge nodesByKey={nodesByKey} />
      <Routes>
        <Route element={<Layout catalog={catalog} searchEngine={searchEngine} />}>
          <Route
            index
            element={<HomePage catalog={catalog} searchEngine={searchEngine} />}
          />
          <Route
            path="graficas"
            element={
              <Suspense fallback={<PageLoadingFallback label="Cargando gráficas..." />}>
                <GraficasPage catalog={catalog} />
              </Suspense>
            }
          />
          <Route
            path="tableros"
            element={
              <Suspense fallback={<PageLoadingFallback label="Cargando tableros..." />}>
                <TablerosPage catalog={catalog} />
              </Suspense>
            }
          />
          <Route
            path="catalogo"
            element={
              <Suspense fallback={<PageLoadingFallback label="Cargando catálogo..." />}>
                <CatalogoPage catalog={catalog} searchEngine={searchEngine} />
              </Suspense>
            }
          />
          <Route
            path="acerca"
            element={
              <Suspense fallback={<PageLoadingFallback label="Cargando información institucional..." />}>
                <AcercaPage catalog={catalog} />
              </Suspense>
            }
          />
          <Route
            path="documentacion"
            element={
              <Suspense fallback={<PageLoadingFallback label="Cargando documentación..." />}>
                <DocumentacionPage catalog={catalog} />
              </Suspense>
            }
          />
          <Route
            path="laboratorio"
            element={
              <Suspense
                fallback={
                  <PageLoadingFallback label="Inicializando Laboratorio SQL bajo demanda..." />
                }
              >
                <VistasPage catalog={catalog} />
              </Suspense>
            }
          />

          {/* Canonical Hierarchical Bundle, Precomputed View, Shared Entity & Concept Routes */}
          <Route
            path="paquetes/:bundleSlug"
            element={
              <Suspense fallback={<PageLoadingFallback label="Cargando paquete..." />}>
                <BundleDetailPage catalog={catalog} />
              </Suspense>
            }
          />
          <Route
            path="paquetes/:bundleSlug/views/*"
            element={
              <Suspense fallback={<PageLoadingFallback label="Cargando gráfica..." />}>
                <GraficaDetailPage catalog={catalog} />
              </Suspense>
            }
          />
          <Route
            path="paquetes/:bundleSlug/*"
            element={
              <Suspense fallback={<PageLoadingFallback label="Cargando ficha..." />}>
                <PaqueteSubrouteDispatcher catalog={catalog} />
              </Suspense>
            }
          />

          {/* Legacy flat-route redirects (replace: true so Back button never gets trapped) */}
          <Route path="paquetes" element={<Navigate to="/catalogo?tab=paquetes" replace />} />
          <Route path="buscador" element={<LegacyRouteRedirect nodesByKey={nodesByKey} />} />
          <Route path="explorar" element={<LegacyRouteRedirect nodesByKey={nodesByKey} />} />
          <Route path="fuentes" element={<LegacyRouteRedirect nodesByKey={nodesByKey} />} />
          <Route path="nodos" element={<LegacyRouteRedirect nodesByKey={nodesByKey} />} />
          <Route path="variables" element={<LegacyRouteRedirect nodesByKey={nodesByKey} />} />
          <Route path="explorador" element={<LegacyRouteRedirect nodesByKey={nodesByKey} />} />
          <Route path="vistas" element={<LegacyRouteRedirect nodesByKey={nodesByKey} />} />
          <Route path="concepto" element={<LegacyRouteRedirect nodesByKey={nodesByKey} />} />
          <Route path="concepto/*" element={<LegacyRouteRedirect nodesByKey={nodesByKey} />} />

          {/* Institutional Spanish 404 Catch-All */}
          <Route path="*" element={<InstitutionalNotFoundPage />} />
        </Route>
      </Routes>
    </>
  );
}

function humanizeBootSegmentEs(raw: string): string {
  const decoded = raw
    .replace(/\.md$/i, "")
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!decoded) return "Recurso público";
  const scrubbed = scrubLayer1TextEs(decoded).trim() || "Recurso público";
  return scrubbed.charAt(0).toUpperCase() + scrubbed.slice(1);
}

function deriveBootShellRouteInfo(pathname: string): {
  appPath: string;
  heading: string;
  kicker: string;
} {
  const appPath = stripActiveBasePath(pathname, resolveActiveBasename(pathname));
  const clean = appPath.replace(/\/+$/, "") || "/";
  if (clean === "/") {
    return {
      appPath: "/",
      heading: "Datos Bolivia",
      kicker: "Portal federado de estadísticas e investigación pública",
    };
  }
  if (clean === "/graficas") {
    return {
      appPath: clean,
      heading: "Gráficas",
      kicker: "Series históricas y cartografía precalculadas",
    };
  }
  if (clean === "/tableros") {
    return {
      appPath: clean,
      heading: "Tableros del entorno",
      kicker: "Directorio de observatorios públicos con dirección visible",
    };
  }
  if (clean === "/catalogo") {
    return {
      appPath: clean,
      heading: "Catálogo",
      kicker: "Buscador facetado de conceptos, paquetes, variables y cruces",
    };
  }
  if (clean === "/acerca") {
    return {
      appPath: clean,
      heading: "Acerca",
      kicker: "Misión institucional, instituciones fuente y respaldo académico",
    };
  }
  if (clean === "/documentacion") {
    return {
      appPath: clean,
      heading: "Documentación",
      kicker: "Guía de uso en Python, línea de comandos y conectores",
    };
  }
  if (clean === "/laboratorio") {
    return {
      appPath: clean,
      heading: "Laboratorio SQL",
      kicker: "Entorno analítico bajo demanda para cruces reproducibles",
    };
  }
  const segs = clean.split("/").filter(Boolean);
  const lastSeg = segs[segs.length - 1] || "Datos Bolivia";
  return {
    appPath: clean,
    heading: humanizeBootSegmentEs(lastSeg),
    kicker: "Paquete institucional de datos públicos abiertos de Bolivia",
  };
}

export function InstitutionalBootShell() {
  const location = useLocation();
  const { appPath, heading, kicker } = deriveBootShellRouteInfo(location.pathname);

  return (
    <div
      data-route-loading="true"
      className="min-h-screen flex flex-col bg-[var(--dm-bg)] text-[var(--dm-text)]"
    >
      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-sm text-[var(--dm-text)] border-b border-[var(--dm-border)]">
        <div className="bolivia-tricolor-bar" aria-hidden="true" />
        <div className="w-full px-4 sm:px-8 lg:px-10 py-2 md:py-0 md:h-[56px] flex flex-wrap md:flex-nowrap items-center justify-between gap-y-2 gap-x-6">
          <Link
            to="/"
            className="order-1 flex items-center gap-2.5 shrink-0 group focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--dm-primary)] rounded-[2px]"
          >
            <img
              src={publicDiscoveryUrl("logos/datos-bolivia.jpg")}
              alt=""
              width={28}
              height={28}
              className="w-7 h-7 rounded-[3px] object-cover border border-[var(--dm-border)] shrink-0"
            />
            <span className="font-editorial text-lg sm:text-[1.25rem] font-semibold tracking-tight text-[var(--dm-primary)]">
              Datos Bolivia
            </span>
          </Link>

          <nav
            aria-label="Secciones principales"
            className="order-3 md:order-2 w-full md:w-auto border-t border-[var(--dm-border)] md:border-t-0 md:border-l md:pl-6 pt-1.5 md:pt-0 flex items-center justify-between sm:justify-start gap-2 sm:gap-5"
          >
            {PRIMARY_NAV_ITEMS.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  `py-1 text-[13px] sm:text-sm transition-colors whitespace-nowrap border-b-2 ${
                    isActive
                      ? "text-[var(--dm-primary)] font-semibold border-[var(--dm-primary)]"
                      : "text-[var(--dm-text-muted)] border-transparent hover:text-[var(--dm-primary)] hover:border-[var(--dm-border-strong)]"
                  }`
                }
              >
                {item.label}
              </NavLink>
            ))}
          </nav>

          <button
            type="button"
            aria-label="Abrir búsqueda rápida (⌘K)"
            className="order-2 md:order-3 inline-flex items-center gap-2 bg-white border border-[var(--dm-border)] px-2.5 sm:px-3 py-1.5 rounded-[4px] text-xs text-[var(--dm-text-muted)] shrink-0"
          >
            <Search className="w-3.5 h-3.5 text-[var(--dm-text-subtle)]" aria-hidden="true" />
            <span>Buscar</span>
            <kbd className="px-1.5 py-0.5 rounded-[2px] bg-[var(--dm-neutral)] border border-[var(--dm-border)] text-[10px] font-mono text-[var(--dm-text-muted)]">
              ⌘K
            </kbd>
          </button>
        </div>
      </header>

      <main className="flex-1 w-full px-4 sm:px-6 lg:px-8 py-6 sm:py-7 min-w-0">
        {appPath === "/" ? (
          <div className="space-y-8">
            <section aria-label="Presentación institucional">
              <article className="editorial-sheet p-5 sm:p-8 space-y-3">
                <div className="editorial-kicker">{kicker}</div>
                <h1 className="font-editorial text-3xl sm:text-4xl font-semibold text-[var(--dm-primary)]">
                  {heading}
                </h1>
                <p className="text-sm sm:text-base text-[var(--dm-text-muted)] max-w-3xl leading-relaxed">
                  Datos públicos abiertos con fuente oficial verificada con firma digital y
                  cobertura nacional de Bolivia en sus 9 departamentos y municipios, organizados
                  en paquetes de instituciones públicas con actualización periódica y consulta
                  abierta.
                </p>
              </article>
            </section>

            <section aria-label="Gráficas destacadas">
              <article className="editorial-sheet p-5 space-y-2">
                <h2 className="font-editorial text-xl font-semibold text-[var(--dm-primary)]">
                  Gráficas destacadas
                </h2>
                <p className="text-xs sm:text-sm text-[var(--dm-text-muted)]">
                  Series históricas y mapas departamentales y municipales precalculados de
                  consulta inmediata.
                </p>
                <Link
                  to="/graficas"
                  className="inline-block text-xs font-bold text-[var(--dm-interactive)] hover:underline"
                >
                  Explorar gráficas precalculadas →
                </Link>
              </article>
            </section>

            <section aria-label="Tableros del entorno">
              <article className="editorial-sheet p-5 space-y-2">
                <h2 className="font-editorial text-xl font-semibold text-[var(--dm-primary)]">
                  Tableros del entorno
                </h2>
                <p className="text-xs sm:text-sm text-[var(--dm-text-muted)]">
                  Observatorios públicos y portales institucionales de Bolivia con dirección
                  pública visible.
                </p>
                <Link
                  to="/tableros"
                  className="inline-block text-xs font-bold text-[var(--dm-interactive)] hover:underline"
                >
                  Ver tableros del entorno →
                </Link>
              </article>
            </section>

            <section aria-label="Paquetes y conceptos destacados">
              <article className="editorial-sheet p-5 space-y-2">
                <h2 className="font-editorial text-xl font-semibold text-[var(--dm-primary)]">
                  Paquetes y conceptos destacados
                </h2>
                <p className="text-xs sm:text-sm text-[var(--dm-text-muted)]">
                  Artículos documentales, clasificadores territoriales y conjuntos de datos
                  verificados por paquete.
                </p>
                <Link
                  to="/catalogo"
                  className="inline-block text-xs font-bold text-[var(--dm-interactive)] hover:underline"
                >
                  Explorar catálogo completo →
                </Link>
              </article>
            </section>
          </div>
        ) : (
          <section aria-label={heading}>
            <article className="editorial-sheet p-5 sm:p-8 space-y-3">
              <div className="editorial-kicker">{kicker}</div>
              <h1 className="font-editorial text-2xl sm:text-3xl font-semibold text-[var(--dm-primary)]">
                {heading}
              </h1>
              <p className="text-sm text-[var(--dm-text-muted)] max-w-3xl leading-relaxed">
                Datos públicos abiertos con fuente oficial verificada con firma digital y
                cobertura nacional de Bolivia en sus 9 departamentos y municipios, organizados
                en paquetes de instituciones públicas con actualización periódica.
              </p>
            </article>
          </section>
        )}
      </main>

      <footer className="border-t border-[var(--dm-border)] bg-[var(--dm-bg)] text-xs text-[var(--dm-text-muted)]">
        <div className="w-full px-4 sm:px-6 lg:px-8 py-5 flex flex-wrap items-center justify-between gap-3">
          <span className="font-editorial text-sm font-semibold text-[var(--dm-primary)]">
            Datos Bolivia · Portal público de datos abiertos verificados
          </span>
          <div className="flex flex-wrap items-center gap-4 font-semibold">
            <Link to="/catalogo" className="text-[var(--dm-interactive)] hover:underline">
              Catálogo
            </Link>
            <Link to="/graficas" className="text-[var(--dm-interactive)] hover:underline">
              Gráficas precalculadas
            </Link>
            <Link to="/tableros" className="text-[var(--dm-interactive)] hover:underline">
              Tableros del entorno
            </Link>
            <Link to="/laboratorio" className="text-[var(--dm-interactive)] hover:underline">
              Laboratorio SQL
            </Link>
            <Link to="/documentacion" className="text-[var(--dm-interactive)] hover:underline">
              Documentación y Python
            </Link>
            <Link to="/acerca" className="text-[var(--dm-interactive)] hover:underline">
              Acerca
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}

export interface AppProps {
  initialCatalog?: CoreCatalogData | null;
  initialError?: string | null;
}

export function App({ initialCatalog = null, initialError = null }: AppProps = {}) {
  const [catalog, setCatalog] = useState<CoreCatalogData | null>(initialCatalog);
  const [error, setError] = useState<string | null>(initialError);

  const searchEngine = useMemo(
    () =>
      catalog
        ? new CatalogSearchEngine(
            catalog.bundles,
            catalog.nodes,
            catalog.federation?.preflight_summary,
            catalog.attributionsIndex
          )
        : null,
    [catalog]
  );

  const readyBundleRef = useRef<WebMcpCatalogBundle | null>(null);
  const readyWaitersRef = useRef<Array<(bundle: WebMcpCatalogBundle) => void>>([]);
  const rejectWaitersRef = useRef<Array<(err: unknown) => void>>([]);

  if (catalog && searchEngine) {
    readyBundleRef.current = { catalog, searchEngine };
  }

  useEffect(() => {
    if (catalog && searchEngine) {
      const bundle: WebMcpCatalogBundle = { catalog, searchEngine };
      readyBundleRef.current = bundle;
      const waiters = readyWaitersRef.current.splice(0);
      rejectWaitersRef.current.splice(0);
      for (const resolve of waiters) {
        resolve(bundle);
      }
    }
  }, [catalog, searchEngine]);

  useEffect(() => {
    if (error) {
      const rejecters = rejectWaitersRef.current.splice(0);
      readyWaitersRef.current.splice(0);
      const err = new Error(error);
      for (const reject of rejecters) {
        reject(err);
      }
    }
  }, [error]);

  // Register WebMCP tools immediately at boot BEFORE loadCoreCatalog() resolves
  useEffect(() => {
    return registerWebMcpToolsEarly(() => {
      if (readyBundleRef.current) {
        return Promise.resolve(readyBundleRef.current);
      }
      return new Promise<WebMcpCatalogBundle>((resolve, reject) => {
        readyWaitersRef.current.push(resolve);
        rejectWaitersRef.current.push(reject);
      });
    });
  }, []);

  useEffect(() => {
    if (initialCatalog || initialError) return;
    let cancelled = false;
    loadCoreCatalog()
      .then((loaded) => {
        if (!cancelled) setCatalog(loaded);
      })
      .catch((err) => {
        if (!cancelled) setError((err as Error).message);
      });
    return () => {
      cancelled = true;
    };
  }, [initialCatalog, initialError]);

  if (error) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6 bg-[var(--dm-bg)]">
        <div className="max-w-lg editorial-sheet p-6 space-y-2 border-[var(--dm-danger)]">
          <h1 className="font-editorial text-xl font-semibold text-[var(--dm-danger)]">
            No se pudo cargar el portal de datos
          </h1>
          <p className="text-sm text-[var(--dm-text-muted)]">{error}</p>
          <p className="text-xs text-[var(--dm-text-subtle)]">
            Verifica que los archivos compilados estén disponibles en el directorio
            estático del portal.
          </p>
        </div>
      </div>
    );
  }

  const activeBasename = resolveActiveBasename();

  return (
    <BrowserRouter basename={activeBasename} useTransitions={false}>
      {!catalog || !searchEngine ? (
        <InstitutionalBootShell />
      ) : (
        <AppRoutes catalog={catalog} searchEngine={searchEngine} />
      )}
    </BrowserRouter>
  );
}

export default App;
