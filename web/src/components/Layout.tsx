import { useEffect } from "react";
import { NavLink, Outlet, useNavigate } from "react-router-dom";
import { ExternalLink, Network, Search } from "lucide-react";
import type { CoreCatalogData } from "../lib/catalogClient";
import { publicDiscoveryUrl } from "../lib/catalogClient";

const NAV_ITEMS = [
  { to: "/", label: "Inicio", end: true },
  { to: "/explorar", label: "Explorar", end: false },
  { to: "/vistas", label: "Vistas", end: false },
  { to: "/variables", label: "Variables", end: false },
  { to: "/nodos", label: "Nodos", end: false },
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
          navigate("/explorar");
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [navigate]);

  return (
    <div className="min-h-screen flex flex-col bg-[var(--dm-bg)]">
      <header className="sticky top-0 z-40 h-16 bg-white/95 backdrop-blur-md border-b border-[var(--dm-border)]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-full flex items-center justify-between gap-4">
          <div className="flex items-center gap-8 min-w-0">
            <NavLink
              to="/"
              className="font-display font-bold text-lg tracking-tight text-[var(--dm-primary)] hover:text-[var(--dm-accent)] transition-colors flex items-center gap-2.5 shrink-0"
            >
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--dm-primary)] text-white">
                <Network className="w-4 h-4" />
              </span>
              <span>{catalog.config.site_title}</span>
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
                        ? "text-[var(--dm-primary)] font-semibold border-[var(--dm-primary)]"
                        : "text-[var(--dm-text-muted)] border-transparent hover:text-[var(--dm-primary)]"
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
              else navigate("/explorar");
            }}
            className="hidden md:flex items-center gap-2.5 bg-white border border-[var(--dm-border)] hover:border-[var(--dm-accent)] px-3 py-1.5 rounded-lg transition-colors text-xs text-slate-500 shrink-0"
          >
            <Search className="w-3.5 h-3.5 text-slate-400" />
            <span>Buscar datos, vistas o conceptos...</span>
            <kbd className="px-1.5 py-0.5 rounded bg-[var(--dm-surface-muted)] text-[10px] font-mono text-slate-500">
              ⌘K
            </kbd>
          </button>
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-8">
        <Outlet />
      </main>

      <footer className="border-t border-[var(--dm-border)] bg-white text-xs text-[var(--dm-text-muted)]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="font-display font-semibold text-[var(--dm-primary)]">
              {catalog.config.site_title} · <span className="font-normal text-slate-500">{catalog.config.organization}</span>
            </div>
            <div>
              ODKN v{catalog.manifest.schema_version} · Formato catálogo {catalog.manifest.catalog_format_version} · Compilado{" "}
              <span className="font-mono">{catalog.manifest.generated_at}</span>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <a
              href={publicDiscoveryUrl(".well-known/odkn.json")}
              className="inline-flex items-center gap-1 hover:text-[var(--dm-accent)]"
            >
              /.well-known/odkn.json <ExternalLink className="w-3 h-3" />
            </a>
            <a
              href={publicDiscoveryUrl("catalog.jsonld")}
              className="inline-flex items-center gap-1 hover:text-[var(--dm-accent)]"
            >
              catalog.jsonld <ExternalLink className="w-3 h-3" />
            </a>
            <a
              href={publicDiscoveryUrl("llms.txt")}
              className="inline-flex items-center gap-1 hover:text-[var(--dm-accent)]"
            >
              llms.txt <ExternalLink className="w-3 h-3" />
            </a>
            <a
              href={publicDiscoveryUrl("llms-full.txt")}
              className="inline-flex items-center gap-1 hover:text-[var(--dm-accent)]"
            >
              llms-full.txt <ExternalLink className="w-3 h-3" />
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
