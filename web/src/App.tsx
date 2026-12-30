import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentType,
  type ReactNode,
} from "react";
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
  hydrateFullCatalog,
  hydrateSecondaryCatalogData,
  loadCoreCatalog,
  loadFastCoreCatalog,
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
import type { CatalogSearchEngine } from "./lib/searchEngine";
import type { WebMcpCatalogBundle } from "./lib/webmcp";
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
          className="px-4 py-2 rounded-[3px] bg-[var(--dm-primary)] hover:bg-[var(--dm-primary-hover)] text-[var(--dm-on-primary)] text-xs font-bold transition-colors"
        >
          Ir al Inicio →
        </Link>
        <Link
          to="/catalogo"
          className="px-4 py-2 rounded-[3px] border border-[var(--dm-border)] bg-[var(--dm-surface)] hover:border-[var(--dm-interactive)] text-xs font-bold text-[var(--dm-primary)] transition-colors"
        >
          Buscar en Catálogo →
        </Link>
      </div>
    </div>
  );
}

function NodesRequiredGate({
  catalog,
  ensureFullCatalog,
  label,
  children,
}: {
  catalog: CoreCatalogData;
  ensureFullCatalog?: () => Promise<CoreCatalogData>;
  label: string;
  children: ReactNode;
}) {
  const needsNodes = catalog.nodesLoaded === false && catalog.nodes.length === 0;
  useEffect(() => {
    if (needsNodes && ensureFullCatalog) {
      void ensureFullCatalog().catch(() => undefined);
    }
  }, [ensureFullCatalog, needsNodes]);

  if (needsNodes) {
    return <PageLoadingFallback label={label} />;
  }
  return <>{children}</>;
}

function CatalogoRouteGate({
  catalog,
  searchEngine,
  ensureFullCatalog,
}: {
  catalog: CoreCatalogData;
  searchEngine?: CatalogSearchEngine | null;
  ensureFullCatalog?: () => Promise<CoreCatalogData>;
}) {
  const [localEngine, setLocalEngine] = useState<CatalogSearchEngine | null>(
    searchEngine ?? null
  );
  const activeEngine = searchEngine ?? localEngine;

  useEffect(() => {
    if (searchEngine) return;
    let cancelled = false;
    void import("./lib/searchEngine")
      .then(({ CatalogSearchEngine }) => {
        if (!cancelled) {
          setLocalEngine(
            new CatalogSearchEngine(
              catalog.bundles,
              catalog.nodes,
              catalog.federation?.preflight_summary,
              catalog.attributionsIndex
            )
          );
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [
    catalog.attributionsIndex,
    catalog.bundles,
    catalog.federation?.preflight_summary,
    catalog.nodes,
    searchEngine,
  ]);

  useEffect(() => {
    if (
      !ensureFullCatalog ||
      catalog.nodesLoaded !== false ||
      catalog.nodes.length > 0
    ) {
      return;
    }
    let triggered = false;
    const triggerHydrate = () => {
      if (triggered) return;
      triggered = true;
      void ensureFullCatalog().catch(() => undefined);
    };
    const timer = window.setTimeout(triggerHydrate, 3500);
    window.addEventListener("pointerdown", triggerHydrate, { once: true, passive: true });
    window.addEventListener("keydown", triggerHydrate, { once: true, passive: true });
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("pointerdown", triggerHydrate);
      window.removeEventListener("keydown", triggerHydrate);
    };
  }, [catalog.nodes.length, catalog.nodesLoaded, ensureFullCatalog]);

  if (!activeEngine) {
    return <PageLoadingFallback label="Cargando catálogo..." />;
  }
  return <CatalogoPage catalog={catalog} searchEngine={activeEngine} />;
}

export function AppRoutes({
  catalog,
  searchEngine = null,
  ensureFullCatalog,
  ensureSearchEngine,
}: {
  catalog: CoreCatalogData;
  searchEngine?: CatalogSearchEngine | null;
  ensureFullCatalog?: () => Promise<CoreCatalogData>;
  ensureSearchEngine?: () => Promise<CatalogSearchEngine>;
}) {
  const nodesByKey = useMemo(
    () => new Map(catalog.nodes.map((n) => [n.node_key, n])),
    [catalog.nodes]
  );

  return (
    <>
      <LegacyHashBridge nodesByKey={nodesByKey} />
      <Routes>
        <Route
          element={
            <Layout
              catalog={catalog}
              searchEngine={searchEngine}
              ensureSearchEngine={ensureSearchEngine}
            />
          }
        >
          <Route
            index
            element={<HomePage catalog={catalog} searchEngine={searchEngine} />}
          />
          <Route
            path="graficas"
            element={
              <NodesRequiredGate
                catalog={catalog}
                ensureFullCatalog={ensureFullCatalog}
                label="Cargando gráficas..."
              >
                <Suspense fallback={<PageLoadingFallback label="Cargando gráficas..." />}>
                  <GraficasPage catalog={catalog} />
                </Suspense>
              </NodesRequiredGate>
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
                <CatalogoRouteGate
                  catalog={catalog}
                  searchEngine={searchEngine}
                  ensureFullCatalog={ensureFullCatalog}
                />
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
              <NodesRequiredGate
                catalog={catalog}
                ensureFullCatalog={ensureFullCatalog}
                label="Inicializando Laboratorio SQL bajo demanda..."
              >
                <Suspense
                  fallback={
                    <PageLoadingFallback label="Inicializando Laboratorio SQL bajo demanda..." />
                  }
                >
                  <VistasPage catalog={catalog} />
                </Suspense>
              </NodesRequiredGate>
            }
          />

          {/* Canonical Hierarchical Bundle, Precomputed View, Shared Entity & Concept Routes */}
          <Route
            path="paquetes/:bundleSlug"
            element={
              <NodesRequiredGate
                catalog={catalog}
                ensureFullCatalog={ensureFullCatalog}
                label="Cargando paquete..."
              >
                <Suspense fallback={<PageLoadingFallback label="Cargando paquete..." />}>
                  <BundleDetailPage catalog={catalog} />
                </Suspense>
              </NodesRequiredGate>
            }
          />
          <Route
            path="paquetes/:bundleSlug/views/*"
            element={
              <NodesRequiredGate
                catalog={catalog}
                ensureFullCatalog={ensureFullCatalog}
                label="Cargando gráfica..."
              >
                <Suspense fallback={<PageLoadingFallback label="Cargando gráfica..." />}>
                  <GraficaDetailPage catalog={catalog} />
                </Suspense>
              </NodesRequiredGate>
            }
          />
          <Route
            path="paquetes/:bundleSlug/*"
            element={
              <NodesRequiredGate
                catalog={catalog}
                ensureFullCatalog={ensureFullCatalog}
                label="Cargando ficha..."
              >
                <Suspense fallback={<PageLoadingFallback label="Cargando ficha..." />}>
                  <PaqueteSubrouteDispatcher catalog={catalog} />
                </Suspense>
              </NodesRequiredGate>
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
      <a href="#main-content" className="skip-link">
        Saltar al contenido principal
      </a>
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
                  `min-h-[44px] md:min-h-[36px] inline-flex items-center py-1 text-[13px] sm:text-sm transition-colors whitespace-nowrap border-b-2 ${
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
            aria-label="Buscar — búsqueda rápida (⌘K)"
            className="order-2 md:order-3 inline-flex items-center gap-2 min-h-[44px] md:min-h-[36px] bg-white border border-[var(--dm-border)] px-2.5 sm:px-3 py-1.5 rounded-[4px] text-xs text-[var(--dm-text-muted)] shrink-0"
          >
            <Search className="w-3.5 h-3.5 text-[var(--dm-text-subtle)]" aria-hidden="true" />
            <span>Buscar</span>
            <kbd
              aria-hidden="true"
              className="px-1.5 py-0.5 rounded-[2px] bg-[var(--dm-neutral)] border border-[var(--dm-border)] text-[10px] font-mono text-[var(--dm-text-muted)]"
            >
              ⌘K
            </kbd>
          </button>
        </div>
      </header>

      <main
        id="main-content"
        tabIndex={-1}
        className="flex-1 min-h-[85vh] w-full px-4 sm:px-6 lg:px-8 py-6 sm:py-7 min-w-0 focus:outline-none"
      >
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
  const [searchEngine, setSearchEngine] = useState<CatalogSearchEngine | null>(null);
  const [error, setError] = useState<string | null>(initialError);

  const mountedRef = useRef(true);
  const catalogRef = useRef<CoreCatalogData | null>(initialCatalog);
  const searchEngineRef = useRef<CatalogSearchEngine | null>(null);
  const fullCatalogPromiseRef = useRef<Promise<CoreCatalogData> | null>(null);
  const searchEnginePromiseRef = useRef<Promise<CatalogSearchEngine> | null>(null);
  const readyBundleRef = useRef<WebMcpCatalogBundle | null>(null);

  catalogRef.current = catalog;
  searchEngineRef.current = searchEngine;
  if (catalog && searchEngine && (catalog.nodesLoaded !== false || catalog.nodes.length > 0)) {
    readyBundleRef.current = { catalog, searchEngine };
  }

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const ensureFullCatalog = useCallback((): Promise<CoreCatalogData> => {
    const current = catalogRef.current;
    if (current && (current.nodesLoaded !== false || current.nodes.length > 0)) {
      return Promise.resolve(current);
    }
    if (fullCatalogPromiseRef.current) return fullCatalogPromiseRef.current;
    const promise = (current ? hydrateFullCatalog(current) : loadCoreCatalog())
      .then((full) => {
        catalogRef.current = full;
        if (mountedRef.current) {
          setCatalog(full);
        }
        return full;
      })
      .catch((err) => {
        fullCatalogPromiseRef.current = null;
        throw err;
      });
    fullCatalogPromiseRef.current = promise;
    return promise;
  }, []);

  const ensureSearchEngine = useCallback((): Promise<CatalogSearchEngine> => {
    if (searchEngineRef.current && catalogRef.current?.nodesLoaded !== false) {
      return Promise.resolve(searchEngineRef.current);
    }
    if (searchEnginePromiseRef.current) return searchEnginePromiseRef.current;
    const promise = Promise.all([
      ensureFullCatalog(),
      import("./lib/searchEngine"),
    ])
      .then(([fullCatalog, { CatalogSearchEngine }]) => {
        const engine = new CatalogSearchEngine(
          fullCatalog.bundles,
          fullCatalog.nodes,
          fullCatalog.federation?.preflight_summary,
          fullCatalog.attributionsIndex
        );
        searchEngineRef.current = engine;
        readyBundleRef.current = { catalog: fullCatalog, searchEngine: engine };
        if (mountedRef.current) {
          setSearchEngine(engine);
        }
        return engine;
      })
      .catch((err) => {
        searchEnginePromiseRef.current = null;
        throw err;
      });
    searchEnginePromiseRef.current = promise;
    return promise;
  }, [ensureFullCatalog]);

  // Register WebMCP tools immediately at boot when a WebMCP host (document/navigator.modelContext) is present;
  // zero bytes downloaded or parsed on standard human/mobile visits without modelContext.
  useEffect(() => {
    if (typeof document === "undefined" && typeof navigator === "undefined") return;
    const docCtx =
      typeof document !== "undefined"
        ? (document as Document & {
            modelContext?: { waitForToolsUntil?: (p: Promise<unknown>) => void };
          }).modelContext
        : undefined;
    const navCtx =
      typeof navigator !== "undefined"
        ? (navigator as Navigator & { modelContext?: unknown }).modelContext
        : undefined;
    if (!docCtx && !navCtx) return;

    let cancelled = false;
    let cleanup: (() => void) | undefined;

    const registrationPromise = import("./lib/webmcp")
      .then(({ registerWebMcpToolsEarly }) => {
        if (cancelled) return;
        cleanup = registerWebMcpToolsEarly(async () => {
          if (readyBundleRef.current) {
            return readyBundleRef.current;
          }
          const [fullCatalog, engine] = await Promise.all([
            ensureFullCatalog(),
            ensureSearchEngine(),
          ]);
          const bundle: WebMcpCatalogBundle = { catalog: fullCatalog, searchEngine: engine };
          readyBundleRef.current = bundle;
          return bundle;
        });
      })
      .catch(() => undefined);

    if (typeof docCtx?.waitForToolsUntil === "function") {
      try {
        docCtx.waitForToolsUntil(registrationPromise);
      } catch {
        // Non-fatal in partial mock environments
      }
    }

    return () => {
      cancelled = true;
      cleanup?.();
    };
  }, [ensureFullCatalog, ensureSearchEngine]);

  useEffect(() => {
    if (initialCatalog || initialError) return;
    let cancelled = false;
    const fastBootRoutes = new Set(["/", "/catalogo", "/tableros", "/acerca", "/documentacion"]);
    const appPath =
      typeof window !== "undefined"
        ? stripActiveBasePath(
            window.location.pathname,
            resolveActiveBasename(window.location.pathname)
          ).replace(/\/+$/, "") || "/"
        : "/";

    const isFastBoot = fastBootRoutes.has(appPath);
    const bootPromise = isFastBoot ? loadFastCoreCatalog() : loadCoreCatalog();
    bootPromise
      .then((loaded) => {
        if (cancelled) return;
        catalogRef.current = loaded;
        setCatalog(loaded);
        if (isFastBoot) {
          // Stream secondary Home/Catalogo metrics right after first paint without blocking LCP
          const hydrateSecondary = () => {
            if (cancelled) return;
            void hydrateSecondaryCatalogData(catalogRef.current ?? loaded)
              .then((enriched) => {
                if (cancelled) return;
                const latest = catalogRef.current;
                const merged: CoreCatalogData = latest
                  ? {
                      ...latest,
                      viewPreviews: latest.viewPreviews ?? enriched.viewPreviews,
                      usageMetrics: latest.usageMetrics ?? enriched.usageMetrics,
                      volumeQuality: latest.volumeQuality ?? enriched.volumeQuality,
                    }
                  : enriched;
                catalogRef.current = merged;
                setCatalog(merged);
              })
              .catch(() => undefined);
          };
          if (typeof window !== "undefined" && typeof window.requestIdleCallback === "function") {
            window.requestIdleCallback(hydrateSecondary, { timeout: 300 });
          } else {
            window.setTimeout(hydrateSecondary, 60);
          }
        }
      })
      .catch((err) => {
        if (!cancelled) setError((err as Error).message);
      });
    return () => {
      cancelled = true;
    };
  }, [initialCatalog, initialError]);

  // On HomePage fast boot, pre-warm catalog_nodes.ndjson in an idle callback after first user interaction
  useEffect(() => {
    if (
      typeof window === "undefined" ||
      !catalog ||
      catalog.nodesLoaded !== false ||
      catalog.nodes.length > 0
    ) {
      return;
    }
    let triggered = false;
    const warmNodes = () => {
      if (triggered) return;
      triggered = true;
      const run = () => {
        void ensureFullCatalog().catch(() => undefined);
      };
      if (typeof window.requestIdleCallback === "function") {
        window.requestIdleCallback(run, { timeout: 2000 });
      } else {
        window.setTimeout(run, 120);
      }
    };
    window.addEventListener("pointerdown", warmNodes, { once: true, passive: true });
    window.addEventListener("keydown", warmNodes, { once: true, passive: true });
    return () => {
      window.removeEventListener("pointerdown", warmNodes);
      window.removeEventListener("keydown", warmNodes);
    };
  }, [catalog, ensureFullCatalog]);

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
      {!catalog ? (
        <InstitutionalBootShell />
      ) : (
        <AppRoutes
          catalog={catalog}
          searchEngine={searchEngine}
          ensureFullCatalog={ensureFullCatalog}
          ensureSearchEngine={ensureSearchEngine}
        />
      )}
    </BrowserRouter>
  );
}

export default App;
