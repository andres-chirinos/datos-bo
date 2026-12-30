import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Link, NavLink, Outlet, useLocation, useNavigate, useNavigationType } from "react-router-dom";
import { ArrowUp, ExternalLink, Moon, Search, Sun } from "lucide-react";
import {
  loadDocLabelsIndex,
  loadSharedEntitiesBootstrap,
  publicDiscoveryUrl,
  type CoreCatalogData,
} from "../lib/catalogClient";
import { scrubLayer1TextEs } from "../lib/humanLabels";
import type { CatalogSearchEngine } from "../lib/searchEngine";
import {
  encodeRouteSegments,
  resolveActiveBasename,
  resolvePaqueteRoute,
  safeDecodeURIComponent,
  stripActiveBasePath,
} from "../lib/routing";
import {
  getResolvedColorScheme,
  subscribeColorSchemeChanges,
  toggleColorScheme,
  type ResolvedColorScheme,
} from "../lib/theme";
import { useHashAnchorScroll } from "../lib/useHashAnchorScroll";
import { AiQuickConnectBar } from "./AiQuickConnectBar";
import { mergeEnvironmentDashboards } from "./DashboardCard";

const LazyCommandPaletteModal = lazy(() =>
  import("./CommandPaletteModal").then((m) => ({ default: m.CommandPaletteModal }))
);

export interface LayoutOutletContext {
  openCommandPalette: () => void;
}

export const PRIMARY_NAV_ITEMS = [
  { to: "/", label: "Inicio", end: true },
  { to: "/graficas", label: "Gráficas", end: false },
  { to: "/tableros", label: "Tableros", end: false },
  { to: "/catalogo", label: "Catálogo", end: false },
  { to: "/acerca", label: "Acerca", end: false },
] as const;

interface LayoutProps {
  catalog: CoreCatalogData;
  searchEngine?: CatalogSearchEngine | null;
  ensureSearchEngine?: () => Promise<CatalogSearchEngine>;
}

function formatCompiledDateEs(isoRaw: string | undefined): string {
  if (!isoRaw) return "recientemente";
  const d = new Date(isoRaw);
  if (Number.isNaN(d.getTime())) return isoRaw.slice(0, 10);
  try {
    return new Intl.DateTimeFormat("es-BO", { dateStyle: "medium" }).format(d);
  } catch {
    return isoRaw.slice(0, 10);
  }
}

export function resolveSpaDocumentTitle(
  encodedAppRoute: string,
  catalog: CoreCatalogData
): string {
  const siteTitle =
    scrubLayer1TextEs(catalog.config?.site_title || "Datos Bolivia") || "Datos Bolivia";
  const clean = encodedAppRoute.replace(/\/+$/, "") || "/";
  if (clean === "/") {
    return siteTitle;
  }
  if (clean === "/graficas") {
    return `Gráficas | ${siteTitle}`;
  }
  if (clean === "/tableros") {
    return `Tableros | ${siteTitle}`;
  }
  if (clean === "/catalogo") {
    return `Catálogo | ${siteTitle}`;
  }
  if (clean === "/acerca") {
    return `Acerca | ${siteTitle}`;
  }
  if (clean === "/laboratorio") {
    return `Laboratorio SQL | ${siteTitle}`;
  }
  if (clean === "/documentacion") {
    return `Documentación | ${siteTitle}`;
  }
  if (clean.startsWith("/paquetes/")) {
    const rest = clean.slice("/paquetes/".length);
    const slashIdx = rest.indexOf("/");
    const rawSlug = slashIdx >= 0 ? rest.slice(0, slashIdx) : rest;
    const rawSplat = slashIdx >= 0 ? rest.slice(slashIdx + 1) : "";
    const res = resolvePaqueteRoute({
      bundleSlug: safeDecodeURIComponent(rawSlug),
      splat: rawSplat
        .split("/")
        .map((s) => safeDecodeURIComponent(s))
        .join("/"),
      rawAppPathname: clean,
      bundles: catalog.bundles,
      nodes: catalog.nodes,
    });
    if (res.kind === "bundle") {
      const bTitle = scrubLayer1TextEs(res.bundle.title) || res.bundle.bundle_slug;
      return `${bTitle} | ${siteTitle}`;
    }
    if (res.kind === "chart_view") {
      const vTitle = scrubLayer1TextEs(res.node?.title || res.viewPath) || "Gráfica";
      return `${vTitle} | ${siteTitle}`;
    }
    if (res.kind === "concept") {
      const nTitle = scrubLayer1TextEs(res.node.title) || res.conceptPath;
      return `${nTitle} | ${siteTitle}`;
    }
    if (res.kind === "shared_entity") {
      const clsTitle =
        scrubLayer1TextEs(res.classificationNode?.title || res.classificationPath) ||
        "Clasificador";
      return `${res.entityCode} — ${clsTitle} | ${siteTitle}`;
    }
  }
  return `Página no encontrada | ${siteTitle}`;
}

interface WebMcpSubmitEvent extends SubmitEvent {
  agentInvoked?: boolean;
  respondWith?: (result: Promise<unknown>) => void;
}

export function Layout({ catalog, searchEngine = null, ensureSearchEngine }: LayoutProps) {
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [localSearchEngine, setLocalSearchEngine] = useState<CatalogSearchEngine | null>(
    searchEngine
  );
  const activeSearchEngine = searchEngine ?? localSearchEngine;
  const [footerSearchQ, setFooterSearchQ] = useState("");
  const [hydrationTick, setHydrationTick] = useState(0);
  const hydratedCatalogRef = useRef<CoreCatalogData | null>(null);
  const mountedRef = useRef(true);
  const batchTickTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastTickAtRef = useRef(0);

  const navigate = useNavigate();
  const location = useLocation();
  const navigationType = useNavigationType();
  const initialMountPathnameRef = useRef<string | null>(location.pathname);
  const prevScrollPathnameRef = useRef<string>(location.pathname);

  useHashAnchorScroll();

  const resolveSearchEngineAsync = useCallback(async (): Promise<CatalogSearchEngine> => {
    if (activeSearchEngine) return activeSearchEngine;
    if (ensureSearchEngine) {
      const eng = await ensureSearchEngine();
      if (mountedRef.current) setLocalSearchEngine(eng);
      return eng;
    }
    const { CatalogSearchEngine } = await import("../lib/searchEngine");
    const eng = new CatalogSearchEngine(
      catalog.bundles,
      catalog.nodes,
      catalog.federation?.preflight_summary,
      catalog.attributionsIndex
    );
    if (mountedRef.current) setLocalSearchEngine(eng);
    return eng;
  }, [activeSearchEngine, catalog, ensureSearchEngine]);

  const handleFooterWebMcpSearchSubmit = useCallback(
    (e: React.FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      let submittedQuery = footerSearchQ;
      const formData = new FormData(e.currentTarget);
      const rawQ = formData.get("q");
      if (typeof rawQ === "string") {
        submittedQuery = rawQ;
      }
      const cleanQ = submittedQuery.trim();
      const params = new URLSearchParams();
      if (cleanQ) params.set("q", cleanQ);
      const qs = params.toString();
      navigate(qs ? `/catalogo?${qs}` : "/catalogo");

      const native = e.nativeEvent as WebMcpSubmitEvent | undefined;
      if (native?.agentInvoked && typeof native.respondWith === "function") {
        native.respondWith(
          resolveSearchEngineAsync().then((engine) => {
            const res = engine.search(cleanQ);
            return {
              query: cleanQ,
              total: res.total,
              items: res.hits.slice(0, 20).map((hit) => ({
                id: hit.id,
                kind: hit.kind,
                entity_type: hit.entity_type,
                bundle_slug: hit.bundle_slug,
                bundle_title: scrubLayer1TextEs(hit.bundle_title),
                title: scrubLayer1TextEs(hit.title),
                summary: scrubLayer1TextEs(hit.summary),
                route: hit.route,
              })),
            };
          })
        );
      }
    },
    [footerSearchQ, navigate, resolveSearchEngineAsync]
  );

  useEffect(() => {
    if (prevScrollPathnameRef.current === location.pathname) return;
    prevScrollPathnameRef.current = location.pathname;
    if (location.hash || navigationType === "POP" || typeof window === "undefined") {
      return;
    }
    const isJsdomUnmocked =
      typeof navigator !== "undefined" &&
      /jsdom/i.test(navigator.userAgent || "") &&
      !("mock" in (window.scrollTo as unknown as Record<string, unknown>));
    if (!isJsdomUnmocked && typeof window.scrollTo === "function") {
      try {
        window.scrollTo(0, 0);
      } catch {
        // Ignore non-browser environments without scrollTo support
      }
    }
  }, [location.hash, location.pathname, navigationType]);

  useEffect(() => {
    if (typeof document === "undefined" || !document.head) return;
    const rawCatalogUrl =
      catalog.config?.catalog_url || "https://www.andreschirinos.com/datos-bo";
    const resolvedCatalogUrl = rawCatalogUrl
      .trim()
      .replace(/^https?:\/\/andreschirinos\.com(?=\/|$)/i, "https://www.andreschirinos.com")
      .replace(/\/+$/, "");
    const rootCanonicalHref = `${resolvedCatalogUrl}/`;

    const stripped = stripActiveBasePath(
      location.pathname,
      resolveActiveBasename(location.pathname)
    );
    const trimmedRoute = stripped.replace(/^\/+|\/+$/g, "");
    const encodedRoute = trimmedRoute
      ? `/${encodeRouteSegments(
          trimmedRoute
            .split("/")
            .map((seg) => safeDecodeURIComponent(seg))
            .join("/")
        )}`
      : "/";
    const expectedCanonicalHref =
      encodedRoute === "/" ? rootCanonicalHref : `${resolvedCatalogUrl}${encodedRoute}`;

    const isInitialMount = initialMountPathnameRef.current === location.pathname;
    if (isInitialMount) {
      initialMountPathnameRef.current = null;
    }

    let canonicalEl = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    const currentHref = canonicalEl?.getAttribute("href") || "";
    const preRenderedShellMatchesRoute =
      Boolean(currentHref) &&
      (encodedRoute === "/"
        ? currentHref === rootCanonicalHref
        : currentHref.replace(/\/+$/, "") === expectedCanonicalHref.replace(/\/+$/, ""));

    if (!isInitialMount || !preRenderedShellMatchesRoute) {
      if (!canonicalEl) {
        canonicalEl = document.createElement("link");
        canonicalEl.setAttribute("rel", "canonical");
        document.head.appendChild(canonicalEl);
      }
      if (canonicalEl.getAttribute("href") !== expectedCanonicalHref) {
        canonicalEl.setAttribute("href", expectedCanonicalHref);
      }
      const nextTitle = resolveSpaDocumentTitle(encodedRoute, catalog);
      if (nextTitle && document.title !== nextTitle) {
        document.title = nextTitle;
      }
    }
  }, [catalog, location.pathname]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (batchTickTimerRef.current !== null) {
        clearTimeout(batchTickTimerRef.current);
        batchTickTimerRef.current = null;
      }
    };
  }, []);

  const handleSyncNavClick = useCallback(
    (e: React.MouseEvent<HTMLAnchorElement>, to: string) => {
      if (
        e.defaultPrevented ||
        e.button !== 0 ||
        e.metaKey ||
        e.altKey ||
        e.ctrlKey ||
        e.shiftKey
      ) {
        return;
      }
      e.preventDefault();
      const isSameLocation =
        location.pathname === to && !location.search && !location.hash;
      flushSync(() => {
        navigate(to, { replace: isSameLocation });
      });
    },
    [location.hash, location.pathname, location.search, navigate]
  );

  // Index environment dashboards once searchEngine is initialized (zero cost on HomePage boot)
  useEffect(() => {
    if (!activeSearchEngine) return;
    const mergedDashboards = mergeEnvironmentDashboards(catalog.config, catalog.bundles);
    activeSearchEngine.setEnvironmentDashboards(mergedDashboards);
  }, [activeSearchEngine, catalog]);

  const scheduleThrottledHydrationTick = useCallback(() => {
    const now = typeof performance !== "undefined" ? performance.now() : Date.now();
    const elapsed = now - lastTickAtRef.current;
    if (elapsed >= 200) {
      if (batchTickTimerRef.current !== null) {
        clearTimeout(batchTickTimerRef.current);
        batchTickTimerRef.current = null;
      }
      lastTickAtRef.current = now;
      if (mountedRef.current) {
        setHydrationTick((n) => n + 1);
      }
      return;
    }
    if (batchTickTimerRef.current === null) {
      batchTickTimerRef.current = setTimeout(() => {
        batchTickTimerRef.current = null;
        lastTickAtRef.current =
          typeof performance !== "undefined" ? performance.now() : Date.now();
        if (mountedRef.current) {
          setHydrationTick((n) => n + 1);
        }
      }, Math.max(16, Math.ceil(200 - elapsed)));
    }
  }, []);

  const ensureOmniboxHydrated = useCallback(() => {
    void (async () => {
      let engine: CatalogSearchEngine;
      try {
        engine = await resolveSearchEngineAsync();
      } catch {
        return;
      }
      if (hydratedCatalogRef.current === catalog) return;
      hydratedCatalogRef.current = catalog;

      try {
        const mergedDashboards = mergeEnvironmentDashboards(catalog.config, catalog.bundles);
        engine.setEnvironmentDashboards(mergedDashboards);
        const entities = await loadSharedEntitiesBootstrap(catalog);
        engine.setSharedEntities(entities);
        if (mountedRef.current) {
          lastTickAtRef.current =
            typeof performance !== "undefined" ? performance.now() : Date.now();
          setHydrationTick((n) => n + 1);
        }
      } catch {
        // Non-fatal in partial test environments
      }

      try {
        const allAliases = await loadDocLabelsIndex(
          catalog.manifest,
          (batchAliases) => {
            engine.hydrateNodeAliases(batchAliases, {
              rebuildMiniSearch: false,
            });
            scheduleThrottledHydrationTick();
          }
        );
        if (batchTickTimerRef.current !== null) {
          clearTimeout(batchTickTimerRef.current);
          batchTickTimerRef.current = null;
        }
        engine.hydrateNodeAliases(allAliases, {
          rebuildMiniSearch: true,
        });
        if (mountedRef.current) {
          setHydrationTick((n) => n + 1);
        }
      } catch {
        // Non-fatal in partial test environments
      }
    })();
  }, [catalog, resolveSearchEngineAsync, scheduleThrottledHydrationTick]);

  useEffect(() => {
    if (paletteOpen) {
      ensureOmniboxHydrated();
    }
  }, [ensureOmniboxHydrated, paletteOpen]);

  const openCommandPalette = useCallback(() => {
    ensureOmniboxHydrated();
    setPaletteOpen(true);
  }, [ensureOmniboxHydrated]);

  const closeCommandPalette = useCallback(() => {
    setPaletteOpen(false);
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((prev) => {
          const next = !prev;
          if (next) {
            ensureOmniboxHydrated();
          }
          return next;
        });
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [ensureOmniboxHydrated]);

  const [colorScheme, setColorScheme] = useState<ResolvedColorScheme>(() =>
    getResolvedColorScheme()
  );
  const [showScrollTop, setShowScrollTop] = useState(false);

  useEffect(() => {
    return subscribeColorSchemeChanges(setColorScheme);
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const onScroll = () => {
      setShowScrollTop(window.scrollY > 320);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const handleToggleTheme = () => {
    setColorScheme(toggleColorScheme());
  };

  const handleScrollToTop = () => {
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const compiledDateEs = formatCompiledDateEs(catalog.manifest.generated_at);
  const catalogCount =
    catalog.nodes.length || catalog.manifest.tables?.catalog_nodes?.rows || 0;

  return (
    <div className="min-h-screen flex flex-col bg-[var(--dm-bg)] text-[var(--dm-text)]">
      <a href="#main-content" className="skip-link">
        Saltar al contenido principal
      </a>
      {/* Clean sticky translucent institutional navbar with subtle Bolivian tricolor top rule */}
      <header className="sticky top-0 z-40 bg-[var(--dm-surface)]/95 backdrop-blur-sm text-[var(--dm-text)] border-b border-[var(--dm-border)]">
        <div className="bolivia-tricolor-bar" aria-hidden="true" />
        <div className="w-full px-4 sm:px-8 lg:px-10 py-2 md:py-0 md:h-[56px] flex flex-wrap md:flex-nowrap items-center justify-between gap-y-2 gap-x-6">
          {/* Brand link — strictly outside <nav> and free of raw technical acronyms */}
          <Link
            to="/"
            onClick={(e) => handleSyncNavClick(e, "/")}
            className="order-1 flex items-center gap-2.5 shrink-0 group focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--dm-primary)] rounded-[2px]"
          >
            <img
              src={publicDiscoveryUrl("logos/datos-bolivia.jpg")}
              alt=""
              width={28}
              height={28}
              className="w-7 h-7 rounded-[3px] object-cover border border-[var(--dm-border)] shrink-0"
            />
            <span className="font-editorial text-lg sm:text-[1.25rem] font-semibold tracking-tight text-[var(--dm-primary)] group-hover:text-[var(--dm-primary-hover)] transition-colors">
              {catalog.config.site_title}
            </span>
          </Link>

          {/* Strict 5-entry primary navigation bar (0 horizontal overflow at 1440x900 and 390x844) */}
          <nav
            aria-label="Secciones principales"
            className="order-3 md:order-2 w-full md:w-auto border-t border-[var(--dm-border)] md:border-t-0 md:border-l md:pl-6 pt-1 md:pt-0 flex items-center justify-between sm:justify-start gap-2 sm:gap-5"
          >
            {PRIMARY_NAV_ITEMS.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                onClick={(e) => handleSyncNavClick(e, item.to)}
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

          {/* Utility controls: Omnibox ⌘K trigger + Theme toggle (strictly outside <nav>) */}
          <div className="order-2 md:order-3 inline-flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={openCommandPalette}
              aria-label="Buscar — búsqueda rápida (⌘K)"
              className="inline-flex items-center gap-2 min-h-[44px] md:min-h-[36px] bg-[var(--dm-surface)] hover:bg-[var(--dm-neutral)] border border-[var(--dm-border)] hover:border-[var(--dm-primary)] px-2.5 sm:px-3 py-1.5 rounded-[4px] transition-colors text-xs text-[var(--dm-text-muted)] hover:text-[var(--dm-primary)] shrink-0 cursor-pointer"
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

            <button
              type="button"
              onClick={handleToggleTheme}
              aria-label={
                colorScheme === "dark" ? "Cambiar a tema claro" : "Cambiar a tema oscuro"
              }
              aria-pressed={colorScheme === "dark"}
              title={colorScheme === "dark" ? "Tema claro" : "Tema oscuro"}
              className="inline-flex items-center justify-center min-w-[44px] min-h-[44px] md:min-w-[36px] md:min-h-[36px] rounded-[4px] bg-[var(--dm-surface)] hover:bg-[var(--dm-neutral)] border border-[var(--dm-border)] hover:border-[var(--dm-primary)] text-[var(--dm-text-muted)] hover:text-[var(--dm-primary)] transition-colors cursor-pointer shrink-0"
            >
              {colorScheme === "dark" ? (
                <Sun className="w-4 h-4" aria-hidden="true" />
              ) : (
                <Moon className="w-4 h-4" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>
      </header>

      <main
        id="main-content"
        tabIndex={-1}
        className="flex-1 min-h-[85vh] w-full px-4 sm:px-6 lg:px-8 py-6 sm:py-7 min-w-0 focus:outline-none"
      >
        <Outlet context={{ openCommandPalette } satisfies LayoutOutletContext} />
      </main>

      <footer className="border-t border-[var(--dm-border)] bg-[var(--dm-surface)] text-xs text-[var(--dm-text-muted)]">
        <div className="bolivia-tricolor-bar opacity-80" aria-hidden="true" />
        <div className="w-full px-4 sm:px-6 lg:px-8 py-6 space-y-4">
          <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="font-editorial text-sm font-semibold text-[var(--dm-primary)]">
                {catalog.config.site_title}{" "}
                <span className="font-sans font-normal text-xs text-[var(--dm-text-muted)]">
                  · {catalog.config.organization}
                  {catalog.config.supporters && catalog.config.supporters.length > 0
                    ? ` · Con el apoyo de ${catalog.config.supporters.map((s) => s.name).join(", ")}`
                    : ""}
                </span>
              </div>
              <div>
                Datos abiertos verificados · Actualizado el{" "}
                <span className="tabular-nums font-medium text-[var(--dm-text)]">
                  {compiledDateEs}
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs font-medium">
              <Link to="/catalogo" className="text-[var(--dm-primary)] hover:underline tabular-nums py-1">
                Catálogo ({catalogCount})
              </Link>
              <Link to="/graficas" className="text-[var(--dm-primary)] hover:underline py-1">
                Gráficas
              </Link>
              <Link to="/tableros" className="text-[var(--dm-primary)] hover:underline py-1">
                Tableros
              </Link>
              <Link to="/laboratorio" className="text-[var(--dm-primary)] hover:underline py-1">
                Laboratorio SQL
              </Link>
              <Link to="/documentacion" className="text-[var(--dm-primary)] hover:underline py-1">
                Documentación
              </Link>
              <Link to="/acerca" className="text-[var(--dm-primary)] hover:underline py-1">
                Acerca
              </Link>
            </div>
          </div>

          {/* Declarative WebMCP catalog search form present on every route */}
          <form
            action={publicDiscoveryUrl("catalogo")}
            method="get"
            onSubmit={handleFooterWebMcpSearchSubmit}
            toolname="buscar_catalogo_datos_bo"
            tooldescription="Busca paquetes de datos, conjuntos de datos, gráficas, variables y conceptos públicos en el catálogo de Datos Bolivia."
            toolautosubmit=""
            className="flex flex-col sm:flex-row sm:items-center gap-2 pt-3 border-t border-[var(--dm-border-subtle)]"
          >
            <label
              htmlFor="footer-webmcp-search-q"
              className="text-xs font-semibold text-[var(--dm-primary)] shrink-0"
            >
              Buscar en el catálogo
            </label>
            <div className="flex items-center gap-1.5 w-full max-w-md">
              <input
                id="footer-webmcp-search-q"
                name="q"
                type="search"
                autoComplete="off"
                value={footerSearchQ}
                onChange={(e) => setFooterSearchQ(e.target.value)}
                placeholder="Ej. reservas, censo 2024, inflación, municipios..."
                toolparamdescription="Texto o término de búsqueda en español (por ejemplo: reservas, censo 2024, inflación, municipios)."
                className="w-full min-w-0 min-h-[44px] sm:min-h-[36px] px-2.5 py-1.5 rounded-[3px] border border-[var(--dm-border)] bg-[var(--dm-bg)] text-xs text-[var(--dm-text)] placeholder:text-[var(--dm-text-subtle)] focus:outline-none focus:border-[var(--dm-primary)]"
              />
              <button
                type="submit"
                className="min-h-[44px] sm:min-h-[36px] px-3 py-1.5 rounded-[3px] bg-[var(--dm-primary)] hover:bg-[var(--dm-primary-hover)] text-[var(--dm-on-primary)] text-xs font-semibold transition-colors shrink-0 cursor-pointer"
              >
                Buscar
              </button>
            </div>
          </form>

          {/* Relocated technical AI / MCP quick-connect bar */}
          <AiQuickConnectBar catalog={catalog} />

          <div className="pt-3 border-t border-[var(--dm-border)] flex flex-wrap items-center justify-between gap-3 text-[11px]">
            <span>Licencia Apache-2.0 · Publicación estática reproducible</span>
            <div className="flex flex-wrap items-center gap-4">
              <a
                href={publicDiscoveryUrl(".well-known/odkn.json")}
                className="inline-flex items-center gap-1 text-[var(--dm-text-muted)] hover:text-[var(--dm-primary)] underline decoration-[var(--dm-border-strong)] underline-offset-2"
              >
                Manifiesto de federación <ExternalLink className="w-3 h-3" aria-hidden="true" />
              </a>
              <a
                href={publicDiscoveryUrl("catalog.jsonld")}
                className="inline-flex items-center gap-1 text-[var(--dm-text-muted)] hover:text-[var(--dm-primary)] underline decoration-[var(--dm-border-strong)] underline-offset-2"
              >
                Metadatos DCAT v3 <ExternalLink className="w-3 h-3" aria-hidden="true" />
              </a>
              <a
                href={publicDiscoveryUrl("llms.txt")}
                className="inline-flex items-center gap-1 text-[var(--dm-text-muted)] hover:text-[var(--dm-primary)] underline decoration-[var(--dm-border-strong)] underline-offset-2"
              >
                Índice para IA (llms.txt) <ExternalLink className="w-3 h-3" aria-hidden="true" />
              </a>
              <a
                href={publicDiscoveryUrl("llms-full.txt")}
                className="inline-flex items-center gap-1 text-[var(--dm-text-muted)] hover:text-[var(--dm-primary)] underline decoration-[var(--dm-border-strong)] underline-offset-2"
              >
                Contexto completo (llms-full.txt) <ExternalLink className="w-3 h-3" aria-hidden="true" />
              </a>
            </div>
          </div>
        </div>
      </footer>

      {showScrollTop && (
        <button
          type="button"
          onClick={handleScrollToTop}
          aria-label="Volver arriba"
          title="Volver arriba"
          className="fixed bottom-6 right-6 z-30 inline-flex items-center justify-center gap-1.5 min-w-[44px] min-h-[44px] px-3 py-2 rounded-[4px] bg-[var(--dm-surface)] hover:bg-[var(--dm-neutral)] border border-[var(--dm-border-strong)] hover:border-[var(--dm-primary)] text-xs font-semibold text-[var(--dm-primary)] shadow-sm transition-colors cursor-pointer"
        >
          <ArrowUp className="w-3.5 h-3.5" aria-hidden="true" />
          <span className="hidden sm:inline">Volver arriba</span>
        </button>
      )}

      {(paletteOpen || Boolean(searchEngine)) && activeSearchEngine && (
        <Suspense fallback={null}>
          <LazyCommandPaletteModal
            isOpen={paletteOpen}
            onClose={closeCommandPalette}
            searchEngine={activeSearchEngine}
            hydrationVersion={hydrationTick}
          />
        </Suspense>
      )}
    </div>
  );
}
