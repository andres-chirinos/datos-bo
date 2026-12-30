import { useEffect, useMemo, useState } from "react";
import { flushSync } from "react-dom";
import { useSearchParams } from "react-router-dom";
import { RotateCcw, Search, X } from "lucide-react";
import type { CoreCatalogData } from "../lib/catalogClient";
import { foldSpanish } from "../lib/searchEngine";
import {
  DashboardCard,
  formatVisibleDashboardUrl,
  mergeEnvironmentDashboards,
} from "../components/DashboardCard";

interface TablerosPageProps {
  catalog: CoreCatalogData;
}

type DashboardKindFilter = "todos" | "federados" | "ecosistema";

function parseKindFilter(raw: string | null): DashboardKindFilter {
  if (raw === "federados" || raw === "federated_odkn") return "federados";
  if (raw === "ecosistema" || raw === "ecosystem") return "ecosistema";
  return "todos";
}

export function TablerosPage({ catalog }: TablerosPageProps) {
  const [params, setParams] = useSearchParams();
  const kindFilter = parseKindFilter(params.get("tipo"));
  const q = params.get("q") || "";
  const [qInput, setQInput] = useState(q);

  useEffect(() => {
    setQInput(q);
  }, [q]);

  const knownBundleSlugs = useMemo(
    () =>
      new Set(
        catalog.bundles
          .map((b) => b.bundle_slug)
          .filter((s) => Boolean(s) && s !== "datos-bo-stats")
      ),
    [catalog.bundles]
  );

  const allDashboards = useMemo(
    () => mergeEnvironmentDashboards(catalog.config, catalog.bundles),
    [catalog.bundles, catalog.config]
  );

  const federatedCount = useMemo(
    () => allDashboards.filter((d) => d.kind === "federated_odkn").length,
    [allDashboards]
  );
  const ecosystemCount = useMemo(
    () => allDashboards.filter((d) => d.kind === "ecosystem").length,
    [allDashboards]
  );

  const filteredDashboards = useMemo(() => {
    const foldedQ = foldSpanish(qInput.trim().slice(0, 140));
    const tokens = foldedQ ? foldedQ.split(/\s+/).filter(Boolean) : [];

    return allDashboards.filter((d) => {
      if (kindFilter === "federados" && d.kind !== "federated_odkn") return false;
      if (kindFilter === "ecosistema" && d.kind !== "ecosystem") return false;
      if (tokens.length === 0) return true;

      const haystack = foldSpanish(
        [
          d.id,
          d.title,
          d.description,
          formatVisibleDashboardUrl(d.dashboard_url),
          d.repo_url || "",
          d.institution || "",
          d.coverage || "",
          d.bundle_slug || "",
        ].join(" ")
      );
      return tokens.every((tok) => haystack.includes(tok));
    });
  }, [allDashboards, kindFilter, qInput]);

  const updateParam = (key: string, value: string, replaceHistory = true) => {
    const next = new URLSearchParams(params);
    if (value && !(key === "tipo" && value === "todos")) {
      next.set(key, value);
    } else {
      next.delete(key);
    }
    flushSync(() => {
      setParams(next, { replace: replaceHistory, flushSync: true });
    });
  };

  const updateSearchQuery = (val: string) => {
    const next = new URLSearchParams(params);
    if (val) next.set("q", val);
    else next.delete("q");
    flushSync(() => {
      setQInput(val);
      setParams(next, { replace: true, flushSync: true });
    });
  };

  const resetFilters = () => {
    flushSync(() => {
      setQInput("");
      setParams(new URLSearchParams(), { replace: true, flushSync: true });
    });
  };

  return (
    <div className="space-y-6">
      <header className="space-y-4 pb-4 border-b border-[var(--dm-border)]">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div className="space-y-1">
            <h1 className="font-editorial text-3xl sm:text-4xl font-semibold tracking-tight text-[var(--dm-primary)] m-0">
              Tableros del entorno
            </h1>
            <p className="text-sm text-[var(--dm-text-muted)] m-0">
              Galería de observatorios y portales públicos verificados sobre Bolivia.
            </p>
          </div>

          <div className="relative w-full md:w-72 shrink-0">
            <Search
              className="w-4 h-4 text-[var(--dm-text-muted)] absolute left-3 top-1/2 -translate-y-1/2"
              aria-hidden="true"
            />
            <input
              type="search"
              value={qInput}
              onChange={(e) => updateSearchQuery(e.target.value)}
              aria-label="Buscar tableros por nombre, dirección web o institución"
              placeholder="Buscar tablero o URL..."
              className="w-full pl-9 pr-8 py-1.5 rounded-[3px] border border-[var(--dm-border)] bg-white text-xs sm:text-sm focus:outline-none focus:border-[var(--dm-primary)]"
            />
            {qInput && (
              <button
                type="button"
                onClick={() => updateSearchQuery("")}
                aria-label="Limpiar búsqueda de tableros"
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-[var(--dm-text-muted)] hover:text-[var(--dm-primary)] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>

        <div
          className="flex flex-wrap items-center gap-1.5"
          role="group"
          aria-label="Filtrar por tipo de tablero"
        >
          {(
            [
              ["todos", `Todos (${allDashboards.length})`],
              ["federados", `Paquete federado + Tablero (${federatedCount})`],
              ["ecosistema", `Tablero del ecosistema (${ecosystemCount})`],
            ] as const
          ).map(([val, label]) => {
            const active = kindFilter === val;
            return (
              <button
                key={val}
                type="button"
                aria-pressed={active}
                onClick={() => updateParam("tipo", val, false)}
                className={`px-3 py-1 rounded-[3px] text-xs font-medium border transition-colors cursor-pointer tabular-nums ${
                  active
                    ? "bg-[var(--dm-primary)] text-white border-[var(--dm-primary)]"
                    : "bg-white text-[var(--dm-text-muted)] border-[var(--dm-border)] hover:border-[var(--dm-primary)] hover:text-[var(--dm-primary)]"
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>
      </header>

      {filteredDashboards.length === 0 ? (
        <div className="editorial-sheet p-8 text-center space-y-3">
          <p className="text-sm text-[var(--dm-text-muted)]">
            No se encontraron tableros con los criterios seleccionados.
          </p>
          <button
            type="button"
            onClick={resetFilters}
            className="px-3.5 py-2 rounded-[3px] bg-[var(--dm-primary)] hover:bg-[var(--dm-primary-hover)] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Limpiar filtros</span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {filteredDashboards.map((dash) => (
            <DashboardCard
              key={dash.id}
              item={dash}
              knownBundleSlugs={knownBundleSlugs}
              gallery
            />
          ))}
        </div>
      )}
    </div>
  );
}

export default TablerosPage;
