import { useEffect } from "react";
import { Link, NavLink, Outlet, useNavigate } from "react-router-dom";
import { ExternalLink, Search } from "lucide-react";
import type { CoreCatalogData } from "../lib/catalogClient";
import { publicDiscoveryUrl } from "../lib/catalogClient";

const NAV_ITEMS = [
  { to: "/", label: "Inicio", end: true },
  { to: "/buscador", label: "Buscador", end: false },
  { to: "/explorador", label: "Explorador", end: false },
  { to: "/documentacion", label: "Documentación", end: false },
  { to: "/acerca", label: "Acerca de", end: false },
];

export function Layout({ catalog }: { catalog: CoreCatalogData }) {
  const navigate = useNavigate();

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        const input = document.getElementById("main-search-input") as HTMLInputElement | null;
        if (input) {
          input.focus();
        } else {
          navigate("/buscador");
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [navigate]);

  const odknVer = catalog.manifest.odkn_version || catalog.manifest.schema_version || "0.5.0";
  const okfVer = catalog.manifest.okf_schema_version || "0.3";

  return (
    <div className="min-h-screen flex flex-col bg-[var(--dm-bg)] text-[var(--dm-text)]">
      {/* Stitch × OWID deep Oxford-navy editorial masthead with terracotta bottom hairline */}
      <header className="sticky top-0 z-40 bg-[var(--dm-primary)] text-white border-b-2 border-[var(--dm-accent)] shadow-sm">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-7 min-w-0">
            <NavLink to="/" className="flex items-baseline gap-2.5 shrink-0 group">
              <span className="font-editorial text-xl sm:text-[1.35rem] font-bold tracking-tight text-white group-hover:text-[#f2dfd7] transition-colors">
                {catalog.config.site_title}
              </span>
              <span className="hidden lg:inline-block text-[10px] uppercase tracking-[0.14em] text-[#b9c6d8] border-l border-white/25 pl-2.5">
                ODKN
              </span>
            </NavLink>

            <nav aria-label="Principal" className="flex items-center gap-5 overflow-x-auto">
              {NAV_ITEMS.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  className={({ isActive }) =>
                    `py-1 text-sm transition-colors whitespace-nowrap border-b-2 ${
                      isActive
                        ? "text-white font-bold border-[#e57c58]"
                        : "text-[#ccd6e4] border-transparent hover:text-white hover:border-white/40"
                    }`
                  }
                >
                  {item.label}
                </NavLink>
              ))}
            </nav>
          </div>

          <button
            type="button"
            onClick={() => {
              const input = document.getElementById("main-search-input") as HTMLInputElement | null;
              if (input) input.focus();
              else navigate("/buscador");
            }}
            className="hidden md:flex items-center gap-2.5 bg-white/10 hover:bg-white/15 border border-white/20 px-3 py-1.5 rounded-[3px] transition-colors text-xs text-[#dce4ef] shrink-0"
          >
            <Search className="w-3.5 h-3.5 text-[#b9c6d8]" />
            <span>Buscar conceptos, autores o vistas...</span>
            <kbd className="px-1.5 py-0.5 rounded-[2px] bg-white/15 text-[10px] font-mono text-white">
              ⌘K
            </kbd>
          </button>
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-8">
        <Outlet />
      </main>

      <footer className="border-t border-[var(--dm-border)] bg-[var(--dm-neutral)] text-xs text-[var(--dm-text-muted)]">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-7 space-y-4">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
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
                ODKN v{odknVer} · OKF v{okfVer} · Formato catálogo {catalog.manifest.catalog_format_version} · Compilado{" "}
                <span className="font-mono">{catalog.manifest.generated_at}</span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-4 text-xs font-medium">
              <Link to="/fuentes" className="text-[var(--dm-interactive)] hover:underline">
                Directorio de Fuentes ({catalog.bundles.length})
              </Link>
              <Link to="/variables" className="text-[var(--dm-interactive)] hover:underline">
                Diccionario de Variables ({catalog.manifest.tables.catalog_variables.rows})
              </Link>
              <Link to="/documentacion" className="text-[var(--dm-interactive)] hover:underline">
                Guía de réplica
              </Link>
              <Link to="/acerca" className="text-[var(--dm-interactive)] hover:underline">
                Acerca de
              </Link>
            </div>
          </div>

          <div className="pt-3 border-t border-[var(--dm-border)] flex flex-wrap items-center justify-between gap-3 text-[11px]">
            <span>Licencia Apache-2.0 · Arquitectura estática reproducible sin backend</span>
            <div className="flex flex-wrap items-center gap-4">
              <a
                href={publicDiscoveryUrl(".well-known/odkn.json")}
                className="inline-flex items-center gap-1 text-[var(--dm-primary)] hover:text-[var(--dm-interactive)] underline decoration-[#c8c4b8] underline-offset-2"
              >
                /.well-known/odkn.json <ExternalLink className="w-3 h-3" />
              </a>
              <a
                href={publicDiscoveryUrl("catalog.jsonld")}
                className="inline-flex items-center gap-1 text-[var(--dm-primary)] hover:text-[var(--dm-interactive)] underline decoration-[#c8c4b8] underline-offset-2"
              >
                catalog.jsonld <ExternalLink className="w-3 h-3" />
              </a>
              <a
                href={publicDiscoveryUrl("llms.txt")}
                className="inline-flex items-center gap-1 text-[var(--dm-primary)] hover:text-[var(--dm-interactive)] underline decoration-[#c8c4b8] underline-offset-2"
              >
                llms.txt <ExternalLink className="w-3 h-3" />
              </a>
              <a
                href={publicDiscoveryUrl("llms-full.txt")}
                className="inline-flex items-center gap-1 text-[var(--dm-primary)] hover:text-[var(--dm-interactive)] underline decoration-[#c8c4b8] underline-offset-2"
              >
                llms-full.txt <ExternalLink className="w-3 h-3" />
              </a>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}
