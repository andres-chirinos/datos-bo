import { useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Link, NavLink, Outlet, useLocation, useNavigate, useNavigationType } from "react-router-dom";
import { ExternalLink, Search } from "lucide-react";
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
import { AiQuickConnectBar } from "./AiQuickConnectBar";
import { CommandPaletteModal } from "./CommandPaletteModal";
import { mergeEnvironmentDashboards } from "./DashboardCard";

export const PRIMARY_NAV_ITEMS = [
  { to: "/", label: "Inicio", end: true },
  { to: "/graficas", label: "Gráficas", end: false },
  { to: "/tableros", label: "Tableros", end: false },
  { to: "/catalogo", label: "Catálogo", end: false },
  { to: "/acerca", label: "Acerca", end: false },
] as const;

interface LayoutProps {
  catalog: CoreCatalogData;
  searchEngine: CatalogSearchEngine;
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
    return `${siteTitle} — Portal Institucional de Datos Abiertos, Gráficas y Conceptos`;
  }
  if (clean === "/graficas") {
    return `Gráficas Precalculadas e Indicadores de Bolivia | ${siteTitle}`;
  }
  if (clean === "/tableros") {
    return `Tableros del Entorno y Observatorios Públicos | ${siteTitle}`;
  }
  if (clean === "/catalogo") {
    return `Catálogo de Conceptos, Paquetes, Variables y Cruces | ${siteTitle}`;
  }
  if (clean === "/acerca") {
    return `Acerca del Portal Institucional y Colaboraciones | ${siteTitle}`;
  }
  if (clean === "/laboratorio") {
    return `Laboratorio de Consultas y Cruces Tabulares | ${siteTitle}`;
  }
  if (clean === "/documentacion") {
    return `Documentación Técnica, Librería Python y Conexión IA | ${siteTitle}`;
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
      return `${bTitle} — Paquete de Datos | ${siteTitle}`;
    }
    if (res.kind === "owid_view") {
      const vTitle = scrubLayer1TextEs(res.node?.title || res.viewPath) || "Gráfica";
      return `${vTitle} | ${siteTitle}`;
    }
    if (res.kind === "concept") {
      const nTitle = scrubLayer1TextEs(res.node.title) || res.conceptPath;
      const bTitle = scrubLayer1TextEs(res.bundle.title) || res.bundle.bundle_slug;
      return `${nTitle} — ${bTitle} | ${siteTitle}`;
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

export function Layout({ catalog, searchEngine }: LayoutProps) {
  const [paletteOpen, setPaletteOpen] = useState(false);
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

  // Synchronously index environment dashboards without triggering any network fetch on page mount
  useEffect(() => {
    const mergedDashboards = mergeEnvironmentDashboards(catalog.config, catalog.bundles);
    searchEngine.setEnvironmentDashboards(mergedDashboards);
  }, [catalog, searchEngine]);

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
    if (hydratedCatalogRef.current === catalog) return;
    hydratedCatalogRef.current = catalog;

    void (async () => {
      try {
        const entities = await loadSharedEntitiesBootstrap(catalog);
        searchEngine.setSharedEntities(entities);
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
            searchEngine.hydrateNodeAliases(batchAliases, {
              rebuildMiniSearch: false,
            });
            scheduleThrottledHydrationTick();
          }
        );
        if (batchTickTimerRef.current !== null) {
          clearTimeout(batchTickTimerRef.current);
          batchTickTimerRef.current = null;
        }
        searchEngine.hydrateNodeAliases(allAliases, {
          rebuildMiniSearch: true,
        });
        if (mountedRef.current) {
          setHydrationTick((n) => n + 1);
        }
      } catch {
        // Non-fatal in partial test environments
      }
    })();
  }, [catalog, scheduleThrottledHydrationTick, searchEngine]);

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

  const compiledDateEs = formatCompiledDateEs(catalog.manifest.generated_at);

  return (
    <div className="min-h-screen flex flex-col bg-[var(--dm-bg)] text-[var(--dm-text)]">
      {/* Hybrid Oxford-navy institutional masthead (#002147) with 2px terracotta bottom border (#b13507) */}
      <header className="sticky top-0 z-40 bg-[var(--dm-primary)] text-white border-b-2 border-[var(--dm-accent)]">
        <div className="max-w-6xl mx-auto px-3 sm:px-6 py-2 md:py-0 md:h-16 flex flex-wrap md:flex-nowrap items-center justify-between gap-y-2 gap-x-4">
          {/* Brand link — strictly outside <nav> and free of raw technical acronyms */}
          <Link
            to="/"
            onClick={(e) => handleSyncNavClick(e, "/")}
            className="order-1 flex items-baseline gap-2 shrink-0 group focus:outline-none focus-visible:ring-2 focus-visible:ring-white rounded-[2px]"
          >
            <span className="font-editorial text-lg sm:text-[1.35rem] font-bold tracking-tight text-white group-hover:text-[#f2dfd7] transition-colors">
              {catalog.config.site_title}
            </span>
          </Link>

          {/* Strict 5-entry primary navigation bar (0 horizontal overflow at 1440x900 and 390x844) */}
          <nav
            aria-label="Secciones principales"
            className="order-3 md:order-2 w-full md:w-auto border-t border-white/15 md:border-t-0 pt-1.5 md:pt-0 flex items-center justify-between sm:justify-start gap-2 sm:gap-5"
          >
            {PRIMARY_NAV_ITEMS.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                onClick={(e) => handleSyncNavClick(e, item.to)}
                className={({ isActive }) =>
                  `py-1 text-[13px] sm:text-sm transition-colors whitespace-nowrap border-b-2 ${
                    isActive
                      ? "text-white font-bold border-[#e57c58]"
                      : "text-[#d5dfec] border-transparent hover:text-white hover:border-white/40"
                  }`
                }
              >
                {item.label}
              </NavLink>
            ))}
          </nav>

          {/* Omnibox ⌘K trigger — visible on BOTH desktop (1440x900) and mobile (390x844) */}
          <button
            type="button"
            onClick={openCommandPalette}
            aria-label="Abrir búsqueda rápida (⌘K)"
            className="order-2 md:order-3 inline-flex items-center gap-2 bg-white/10 hover:bg-white/15 border border-white/25 px-2.5 sm:px-3 py-1.5 rounded-[3px] transition-colors text-xs text-[#e3eaf3] shrink-0 cursor-pointer"
          >
            <Search className="w-3.5 h-3.5 text-[#c9d6e8]" aria-hidden="true" />
            <span className="hidden lg:inline">Buscar paquetes, gráficas o municipios...</span>
            <span className="lg:hidden">Buscar</span>
            <kbd className="px-1.5 py-0.5 rounded-[2px] bg-white/15 text-[10px] font-mono text-white">
              ⌘K
            </kbd>
          </button>
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-3.5 sm:px-6 py-7 sm:py-8 min-w-0">
        <Outlet />
      </main>

      <footer className="border-t border-[var(--dm-border)] bg-[var(--dm-neutral)] text-xs text-[var(--dm-text-muted)]">
        <div className="max-w-6xl mx-auto px-3.5 sm:px-6 py-7 space-y-4">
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
                Portal público de datos abiertos verificados · Actualizado el{" "}
                <span className="tabular-nums font-medium text-[var(--dm-primary)]">
                  {compiledDateEs}
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs font-semibold">
              <Link to="/catalogo" className="text-[var(--dm-interactive)] hover:underline tabular-nums">
                Catálogo ({catalog.nodes.length})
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

          {/* Relocated technical AI / MCP quick-connect bar */}
          <AiQuickConnectBar catalog={catalog} />

          <div className="pt-3 border-t border-[var(--dm-border)] flex flex-wrap items-center justify-between gap-3 text-[11px]">
            <span>Licencia Apache-2.0 · Publicación estática reproducible sin servidores propietarios</span>
            <div className="flex flex-wrap items-center gap-4">
              <a
                href={publicDiscoveryUrl(".well-known/odkn.json")}
                className="inline-flex items-center gap-1 text-[var(--dm-primary)] hover:text-[var(--dm-interactive)] underline decoration-[#c8c4b8] underline-offset-2"
              >
                Manifiesto de federación <ExternalLink className="w-3 h-3" aria-hidden="true" />
              </a>
              <a
                href={publicDiscoveryUrl("catalog.jsonld")}
                className="inline-flex items-center gap-1 text-[var(--dm-primary)] hover:text-[var(--dm-interactive)] underline decoration-[#c8c4b8] underline-offset-2"
              >
                Metadatos DCAT v3 <ExternalLink className="w-3 h-3" aria-hidden="true" />
              </a>
              <a
                href={publicDiscoveryUrl("llms.txt")}
                className="inline-flex items-center gap-1 text-[var(--dm-primary)] hover:text-[var(--dm-interactive)] underline decoration-[#c8c4b8] underline-offset-2"
              >
                Índice para IA (llms.txt) <ExternalLink className="w-3 h-3" aria-hidden="true" />
              </a>
              <a
                href={publicDiscoveryUrl("llms-full.txt")}
                className="inline-flex items-center gap-1 text-[var(--dm-primary)] hover:text-[var(--dm-interactive)] underline decoration-[#c8c4b8] underline-offset-2"
              >
                Contexto completo (llms-full.txt) <ExternalLink className="w-3 h-3" aria-hidden="true" />
              </a>
            </div>
          </div>
        </div>
      </footer>

      <CommandPaletteModal
        isOpen={paletteOpen}
        onClose={closeCommandPalette}
        searchEngine={searchEngine}
        hydrationVersion={hydrationTick}
      />
    </div>
  );
}
