import { useMemo } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Filter, RotateCcw, Search } from "lucide-react";
import type { CatalogSearchEngine } from "../lib/searchEngine";
import { describeEntityTypeEs } from "../lib/dataspaceLabels";
import { GovernanceBadges } from "../components/GovernanceBadges";

interface Props {
  searchEngine: CatalogSearchEngine;
}

export function ExplorePage({ searchEngine }: Props) {
  const [params, setParams] = useSearchParams();
  const q = params.get("q") || "";
  const entityType = params.get("type") || "";
  const bundleSlug = params.get("bundle") || "";
  const accessTier = params.get("tier") || "";
  const accessRights = params.get("rights") || "";
  const tlp = params.get("tlp") || "";

  const setParam = (key: string, val: string) => {
    const next = new URLSearchParams(params);
    if (val) next.set(key, val);
    else next.delete(key);
    setParams(next, { replace: true });
  };

  const resetFilters = () => setParams(new URLSearchParams(), { replace: true });

  const { hits, facets, total } = useMemo(
    () =>
      searchEngine.search(q, {
        entityType: entityType || undefined,
        bundleSlug: bundleSlug || undefined,
        accessTier: accessTier || undefined,
        accessRights: accessRights || undefined,
        tlp: tlp || undefined,
      }),
    [searchEngine, q, entityType, bundleSlug, accessTier, accessRights, tlp]
  );

  const hasFilters = Boolean(q || entityType || bundleSlug || accessTier || accessRights || tlp);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-editorial text-3xl font-semibold tracking-tight text-[var(--dm-primary)]">Explorar</h1>
        <p className="text-sm text-[var(--dm-text-muted)]">
          Búsqueda instantánea y filtros facetados sobre todos los nodos (bundles) y conceptos compilados.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-4 gap-6 items-start">
        <aside className="lg:col-span-1 rounded-xl border border-[var(--dm-border)] bg-white p-4 space-y-5">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
              <Filter className="w-3.5 h-3.5" />
              Filtros
            </h2>
            {hasFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="text-xs text-[var(--dm-accent)] hover:underline inline-flex items-center gap-1"
              >
                <RotateCcw className="w-3 h-3" />
                Limpiar
              </button>
            )}
          </div>

          <FacetGroup
            title="Tipo"
            entries={facets.entity_type}
            selected={entityType}
            formatLabel={describeEntityTypeEs}
            onSelect={(v) => setParam("type", v)}
          />

          <FacetGroup
            title="Nivel Dataspace"
            entries={facets.access_tier_hint}
            selected={accessTier}
            onSelect={(v) => setParam("tier", v)}
          />

          <FacetGroup
            title="Derechos de acceso"
            entries={facets.access_rights}
            selected={accessRights}
            onSelect={(v) => setParam("rights", v)}
          />

          <FacetGroup
            title="Visibilidad TLP"
            entries={facets.effective_tlp}
            selected={tlp}
            onSelect={(v) => setParam("tlp", v)}
          />

          <FacetGroup
            title="Nodo / Bundle"
            entries={facets.bundle_slug}
            selected={bundleSlug}
            maxItems={12}
            onSelect={(v) => setParam("bundle", v)}
          />
        </aside>

        <div className="lg:col-span-3 space-y-4">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={q}
              onChange={(e) => setParam("q", e.target.value)}
              placeholder="Filtrar por título, descripción, etiqueta o bundle..."
              className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-300 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-[var(--dm-accent)]"
            />
          </div>

          <div className="text-xs text-slate-500">
            Mostrando <strong className="text-slate-800">{total}</strong> resultado{total === 1 ? "" : "s"}
          </div>

          {hits.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
              No se encontraron nodos ni conceptos con los filtros activos.
            </div>
          ) : (
            <div className="space-y-3">
              {hits.map((hit) => (
                <Link
                  key={hit.id}
                  to={hit.route}
                  className="block rounded-xl border border-[var(--dm-border)] bg-white p-4 hover:border-[var(--dm-accent)] hover:shadow-sm transition-all"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                    <div className="flex items-center gap-2">
                      <span
                        className={`px-2 py-0.5 rounded text-xs font-medium ${
                          hit.kind === "bundle"
                            ? "bg-indigo-50 text-indigo-700"
                            : hit.entity_type === "View"
                              ? "bg-[var(--dm-primary)] text-white"
                              : "bg-slate-100 text-slate-700"
                        }`}
                      >
                        {describeEntityTypeEs(hit.entity_type)}
                      </span>
                      <span className="text-xs font-mono text-slate-400">{hit.bundle_slug}</span>
                    </div>

                    {hit.node ? (
                      <GovernanceBadges
                        accessTier={hit.node.access_tier_hint}
                        accessRights={hit.node.access_rights}
                        trustTier={hit.node.trust_tier}
                        cryptoVerified={hit.node.crypto_verified}
                        effectiveTlp={hit.node.effective_tlp}
                      />
                    ) : (
                      <span className="text-xs text-slate-500">
                        {hit.bundle?.concept_count ?? 0} concepto(s) · {hit.bundle?.variable_count ?? 0} variable(s)
                      </span>
                    )}
                  </div>

                  <h3 className="font-semibold text-slate-900">{hit.title}</h3>
                  {hit.summary && <p className="mt-1 text-xs text-slate-600 line-clamp-2">{hit.summary}</p>}

                  {hit.tags.length > 0 && (
                    <div className="mt-2.5 flex flex-wrap gap-1">
                      {hit.tags.slice(0, 6).map((tag) => (
                        <span
                          key={tag}
                          className="px-2 py-0.5 rounded bg-slate-50 border border-slate-200 text-[11px] text-slate-600"
                        >
                          #{tag}
                        </span>
                      ))}
                    </div>
                  )}
                </Link>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function FacetGroup({
  title,
  entries,
  selected,
  onSelect,
  formatLabel,
  maxItems = 10,
}: {
  title: string;
  entries: Record<string, number>;
  selected: string;
  onSelect: (val: string) => void;
  formatLabel?: (k: string) => string;
  maxItems?: number;
}) {
  const sorted = Object.entries(entries)
    .filter(([, count]) => count > 0)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, maxItems);

  if (sorted.length === 0) return null;

  return (
    <div className="space-y-1.5">
      <div className="text-xs font-semibold text-slate-700">{title}</div>
      <div className="space-y-1">
        {sorted.map(([key, count]) => {
          const active = selected === key;
          return (
            <button
              key={key}
              type="button"
              onClick={() => onSelect(active ? "" : key)}
              className={`w-full flex items-center justify-between px-2 py-1 rounded text-xs text-left transition-colors ${
                active
                  ? "bg-[var(--dm-accent-soft)] text-[var(--dm-accent-hover)] font-medium"
                  : "text-slate-600 hover:bg-slate-100"
              }`}
            >
              <span className="truncate">{formatLabel ? formatLabel(key) : key}</span>
              <span className="text-[11px] text-slate-400 ml-2">{count}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
