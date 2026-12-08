import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowRight, Search, X } from "lucide-react";
import type { CatalogSearchEngine } from "../lib/searchEngine";
import { describeEntityTypeEs } from "../lib/dataspaceLabels";

interface Props {
  engine: CatalogSearchEngine;
  placeholder?: string;
}

const QUICK_TYPES = ["", "Bundle", "Dataset", "View", "Classification", "Variable", "Concept"];

export function TypesenseSearchBox({
  engine,
  placeholder = "Buscar indicadores, datasets, vistas o variables (ej. reservas, censo 2024, inflación)...",
}: Props) {
  const [query, setQuery] = useState("");
  const [entityType, setEntityType] = useState("");
  const [focused, setFocused] = useState(false);
  const navigate = useNavigate();

  const { hits, facets, total } = useMemo(
    () => engine.search(query, entityType ? { entityType } : {}),
    [engine, query, entityType]
  );

  const showDropdown = focused && (query.trim().length > 0 || entityType !== "");

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const params = new URLSearchParams();
    if (query.trim()) params.set("q", query.trim());
    if (entityType) params.set("type", entityType);
    navigate(`/buscador?${params.toString()}`);
  };

  return (
    <div className="relative w-full text-left">
      <form onSubmit={handleSubmit}>
        <div className="relative bg-white rounded-[3px] border border-[#bfbba9] focus-within:border-[var(--dm-primary)] focus-within:ring-2 focus-within:ring-[#002147]/15 transition-all flex items-center pl-3.5 pr-1.5 py-1.5 gap-2.5 shadow-[0_1px_2px_rgba(0,33,71,0.04)]">
          <Search className="w-4 h-4 text-[var(--dm-text-muted)] shrink-0" />
          <input
            id="main-search-input"
            type="text"
            autoComplete="off"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                setQuery("");
                setFocused(false);
              }
            }}
            onFocus={() => setFocused(true)}
            onBlur={() => setTimeout(() => setFocused(false), 180)}
            placeholder={placeholder}
            aria-label="Buscar en Datos Bolivia"
            className="w-full bg-transparent text-[var(--dm-text)] placeholder:text-[var(--dm-text-subtle)] focus:outline-none text-sm sm:text-[0.95rem] py-1.5"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label="Limpiar búsqueda"
              className="text-[var(--dm-text-muted)] hover:text-[var(--dm-primary)] p-1"
            >
              <X className="w-4 h-4" />
            </button>
          )}
          <button
            type="submit"
            className="px-4 py-2 rounded-[2px] bg-[var(--dm-primary)] hover:bg-[var(--dm-primary-hover)] text-white text-xs font-bold uppercase tracking-wider transition-colors shrink-0"
          >
            Buscar
          </button>
        </div>
      </form>

      <div className="mt-3 flex flex-wrap items-center justify-center gap-1.5">
        {QUICK_TYPES.map((t) => {
          const count =
            t === ""
              ? Object.values(facets.entity_type).reduce((a, b) => a + b, 0)
              : facets.entity_type[t] || 0;
          if (t !== "" && count === 0) return null;
          const active = entityType === t;
          return (
            <button
              key={t || "all"}
              type="button"
              onClick={() => setEntityType(t)}
              className={`px-2.5 py-1 rounded-[2px] text-xs font-medium border transition-colors ${
                active
                  ? "bg-[var(--dm-primary)] text-white border-[var(--dm-primary)]"
                  : "bg-[var(--dm-surface-low)] text-[var(--dm-text)] border-[var(--dm-border)] hover:border-[var(--dm-primary)] hover:bg-white"
              }`}
            >
              {t === "" ? "Todos" : describeEntityTypeEs(t)}{" "}
              <span className={`tabular-nums ${active ? "text-[#b9c6d8]" : "text-[var(--dm-text-subtle)]"}`}>
                ({count})
              </span>
            </button>
          );
        })}
      </div>

      {showDropdown && (
        <div className="absolute left-0 right-0 mt-1.5 z-40 rounded-[3px] border border-[#bfbba9] bg-white shadow-lg overflow-hidden">
          <div className="px-4 py-2 bg-[var(--dm-neutral)] border-b border-[var(--dm-border)] flex items-center justify-between text-xs text-[var(--dm-text-muted)]">
            <span className="tabular-nums">
              <strong className="text-[var(--dm-primary)]">{total}</strong> resultado{total === 1 ? "" : "s"}
            </span>
            <button
              type="button"
              onMouseDown={handleSubmit}
              className="text-[var(--dm-interactive)] font-bold inline-flex items-center gap-1 hover:underline"
            >
              Ver todos en Buscador <ArrowRight className="w-3 h-3" />
            </button>
          </div>
          {hits.length === 0 ? (
            <div className="p-4 text-sm text-[var(--dm-text-muted)]">
              Sin coincidencias para &ldquo;{query}&rdquo;. Prueba con otro término o limpia el filtro de tipo.
            </div>
          ) : (
            <ul className="divide-y divide-[var(--dm-border-subtle)] max-h-80 overflow-y-auto">
              {hits.slice(0, 8).map((hit) => (
                <li key={hit.id}>
                  <button
                    type="button"
                    onMouseDown={() => navigate(hit.route)}
                    className="w-full text-left px-4 py-3 hover:bg-[var(--dm-surface-low)] flex items-start justify-between gap-3 transition-colors"
                  >
                    <div className="min-w-0">
                      <div className="font-editorial text-sm font-semibold text-[var(--dm-primary)] truncate">
                        {hit.title}
                      </div>
                      <div className="text-xs text-[var(--dm-text-muted)] line-clamp-1 mt-0.5">
                        {hit.summary}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="px-2 py-0.5 rounded-[2px] bg-[var(--dm-neutral)] border border-[var(--dm-border)] text-[var(--dm-primary)] text-[11px] font-medium">
                        {describeEntityTypeEs(hit.entity_type)}
                      </span>
                      <span className="text-[11px] text-[var(--dm-text-subtle)] font-mono">
                        {hit.bundle_slug}
                      </span>
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
