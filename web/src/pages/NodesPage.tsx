import { useEffect, useMemo, useState } from "react";
import { flushSync } from "react-dom";
import { Link, useSearchParams } from "react-router-dom";
import {
  CheckCircle2,
  ExternalLink,
  FolderOpen,
  Globe,
  RotateCcw,
  Search,
  X,
} from "lucide-react";
import type { CoreCatalogData } from "../lib/catalogClient";
import { scrubLayer1TextEs } from "../lib/humanLabels";
import { buildBundlePath } from "../lib/routing";
import { foldSpanish } from "../lib/searchEngine";
import { buildBundleQualityVolumeLineEs } from "../lib/volumeQuality";

interface NodesPageProps {
  catalog: CoreCatalogData;
  embeddedInCatalogo?: boolean;
}

export function NodesPage({ catalog, embeddedInCatalogo = false }: NodesPageProps) {
  const [params, setParams] = useSearchParams();
  const q = params.get("q") || "";
  const [qInput, setQInput] = useState(q);
  const author = params.get("author") || "";

  useEffect(() => {
    setQInput(q);
  }, [q]);

  const activeExternalById = useMemo(
    () =>
      new Map(
        (catalog.federation?.active_external || []).map((ext) => [ext.id, ext])
      ),
    [catalog.federation?.active_external]
  );

  const rollupsBySlug = useMemo(() => {
    const map = new Map<
      string,
      { viewCount: number; datasetCount: number; harmonyCount: number }
    >();
    for (const n of catalog.nodes) {
      const cur = map.get(n.bundle_slug) || {
        viewCount: 0,
        datasetCount: 0,
        harmonyCount: 0,
      };
      if (n.okf_type === "View") cur.viewCount += 1;
      if (n.okf_type === "Dataset") cur.datasetCount += 1;
      if (n.okf_type === "Crosswalk") cur.harmonyCount += 1;
      map.set(n.bundle_slug, cur);
    }
    return map;
  }, [catalog.nodes]);

  const filteredBundles = useMemo(() => {
    const foldedQ = foldSpanish(qInput.trim().slice(0, 140));
    const tokens = foldedQ ? foldedQ.split(/\s+/).filter(Boolean) : [];
    const authorNeedle = foldSpanish(author.trim());

    return catalog.bundles.filter((b) => {
      const attrs = catalog.attributionsIndex?.by_bundle?.[b.bundle_slug] || [];
      if (authorNeedle && !attrs.some((a) => foldSpanish(a.name).includes(authorNeedle))) {
        return false;
      }
      if (tokens.length === 0) return true;
      const haystack = foldSpanish(
        [
          b.bundle_slug,
          b.title,
          b.description,
          ...attrs.map((a) => a.name),
        ].join(" ")
      );
      return tokens.every((tok) => haystack.includes(tok));
    });
  }, [author, catalog.attributionsIndex?.by_bundle, catalog.bundles, qInput]);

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
    const next = new URLSearchParams();
    if (embeddedInCatalogo) next.set("tab", "paquetes");
    flushSync(() => {
      setQInput("");
      setParams(next, { replace: true, flushSync: true });
    });
  };

  return (
    <div className="space-y-5">
      {!embeddedInCatalogo && (
        <div className="pb-3 border-b border-[var(--dm-border)]">
          <div className="editorial-kicker">Colecciones temáticas y repositorios federados</div>
          <h1 className="font-editorial text-3xl font-semibold tracking-tight text-[var(--dm-primary)] mt-0.5">
            Paquetes de datos
          </h1>
          <p className="text-sm text-[var(--dm-text-muted)] mt-1">
            Directorio de {catalog.bundles.length} paquetes verificados en{" "}
            {catalog.config.site_title}.
          </p>
        </div>
      )}

      <div className="editorial-sheet p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative flex-1">
          <Search
            className="w-4 h-4 text-[var(--dm-text-muted)] absolute left-3 top-1/2 -translate-y-1/2"
            aria-hidden="true"
          />
          <input
            id="main-search-input"
            type="search"
            value={qInput}
            onChange={(e) => updateSearchQuery(e.target.value)}
            aria-label="Buscar paquetes de datos por nombre, tema o institución"
            placeholder="Buscar paquete por título, temática o institución..."
            className="w-full pl-9 pr-8 py-2 rounded-[3px] border border-[var(--dm-border)] bg-white text-sm focus:outline-none focus:border-[var(--dm-interactive)]"
          />
          {qInput && (
            <button
              type="button"
              onClick={() => updateSearchQuery("")}
              aria-label="Limpiar búsqueda de paquetes"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[var(--dm-text-muted)] hover:text-[var(--dm-primary)] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
        </div>

        <div className="text-xs text-[var(--dm-text-muted)] tabular-nums shrink-0">
          Mostrando{" "}
          <strong className="text-[var(--dm-primary)]">{filteredBundles.length}</strong>{" "}
          de <strong className="text-[var(--dm-primary)]">{catalog.bundles.length}</strong>{" "}
          paquetes
        </div>
      </div>

      {filteredBundles.length === 0 ? (
        <div className="editorial-sheet p-8 text-center space-y-3">
          <p className="text-sm text-[var(--dm-text-muted)]">
            No se encontraron paquetes de datos con los criterios seleccionados.
          </p>
          <button
            type="button"
            onClick={resetFilters}
            className="px-3.5 py-2 rounded-[3px] bg-[var(--dm-interactive)] hover:bg-[var(--dm-interactive-hover)] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Limpiar filtros</span>
          </button>
        </div>
      ) : (
        <section className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredBundles.map((b) => {
            const extInfo = activeExternalById.get(b.bundle_slug);
            const stats = rollupsBySlug.get(b.bundle_slug) || {
              viewCount: 0,
              datasetCount: 0,
              harmonyCount: 0,
            };
            const attrs = catalog.attributionsIndex?.by_bundle?.[b.bundle_slug] || [];
            const hasDashboard =
              Boolean(b.dashboard_url) && b.bundle_slug !== "datos-bo-stats";

            return (
              <Link
                key={b.bundle_slug}
                to={buildBundlePath(b.bundle_slug)}
                className="group editorial-sheet p-4 sm:p-5 hover:border-[var(--dm-interactive)] transition-colors flex flex-col justify-between gap-3"
              >
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px]">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[2px] bg-[var(--dm-surface-low)] border border-[var(--dm-border)] text-[var(--dm-primary)] font-semibold">
                        <FolderOpen className="w-3 h-3 text-[var(--dm-accent)]" aria-hidden="true" />
                        <span>{extInfo ? "Repositorio federado" : "Paquete local"}</span>
                      </span>
                      {hasDashboard && (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[2px] bg-[var(--dm-interactive-soft)] border border-[#bfd1f7] text-[var(--dm-interactive)] font-bold">
                          <Globe className="w-3 h-3" aria-hidden="true" />
                          <span>Tablero público</span>
                        </span>
                      )}
                    </div>
                    <span className="inline-flex items-center gap-1 text-[var(--dm-success)] font-bold">
                      <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Verificado</span>
                    </span>
                  </div>

                  <h2 className="font-editorial text-lg font-semibold text-[var(--dm-primary)] group-hover:text-[var(--dm-interactive)] line-clamp-2 leading-snug">
                    {scrubLayer1TextEs(b.title)}
                  </h2>

                  <p className="text-xs text-[var(--dm-text-muted)] line-clamp-2 leading-relaxed">
                    {scrubLayer1TextEs(b.description)}
                  </p>

                  {attrs.length > 0 && (
                    <div className="flex flex-wrap gap-1 pt-0.5">
                      {attrs.slice(0, 3).map((a) => (
                        <span
                          key={`${a.name}-${a.role}`}
                          className="text-[10.5px] px-1.5 py-0.5 rounded-[2px] bg-[var(--dm-surface-low)] border border-[var(--dm-border-subtle)] text-[var(--dm-text-muted)]"
                        >
                          {a.name}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                <div className="pt-2.5 border-t border-[var(--dm-border-subtle)] space-y-1 text-[11px] text-[var(--dm-text-muted)] tabular-nums">
                  <div className="flex items-center justify-between">
                    <span>{b.concept_count} conceptos</span>
                    <span>{b.variable_count} variables</span>
                    <span>
                      {stats.viewCount > 0
                        ? `${stats.viewCount} gráficas`
                        : stats.harmonyCount > 0
                          ? `${stats.harmonyCount} pasarelas`
                          : `${stats.datasetCount} conjuntos`}
                    </span>
                    {extInfo && (
                      <ExternalLink
                        className="w-3 h-3 text-[var(--dm-interactive)] shrink-0"
                        aria-hidden="true"
                      />
                    )}
                  </div>
                  {(() => {
                    const bLine = buildBundleQualityVolumeLineEs(
                      catalog.volumeQuality?.by_bundle?.[b.bundle_slug]
                    );
                    return bLine ? (
                      <div className="text-[11px] text-[var(--dm-text-subtle)] truncate">
                        {bLine}
                      </div>
                    ) : null;
                  })()}
                </div>
              </Link>
            );
          })}
        </section>
      )}
    </div>
  );
}

export default NodesPage;
