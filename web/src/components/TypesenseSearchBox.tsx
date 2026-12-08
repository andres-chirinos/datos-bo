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
  placeholder = "Buscar conceptos, datasets, vistas o variables (ej. reservas, censo 2024, inflación)...",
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
    navigate(`/explorar?${params.toString()}`);
  };

  return (
    <div className="relative w-full text-left">
      <form onSubmit={handleSubmit}>
        <div className="relative bg-white shadow-sm rounded-xl border border-[var(--dm-border)] focus-within:border-[var(--dm-accent)] focus-within:ring-2 focus-within:ring-blue-100 transition-all flex items-center px-4 py-3 gap-3">
          <Search className="w-5 h-5 text-slate-400 shrink-0" />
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
            className="w-full bg-transparent text-slate-900 placeholder:text-slate-400 focus:outline-none text-sm sm:text-base"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label="Limpiar búsqueda"
              className="text-slate-400 hover:text-slate-700 p-1"
            >
              <X className="w-4 h-4" />
            </button>
          )}
          <div className="hidden sm:flex items-center gap-2 pl-3 border-l border-slate-200 shrink-0">
            <button
              type="submit"
              className="px-3.5 py-1.5 rounded-lg bg-[var(--dm-primary)] hover:bg-[var(--dm-primary-hover)] text-white text-xs font-medium transition-colors"
            >
              Explorar
            </button>
          </div>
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
              className={`px-3 py-1 rounded-full text-xs font-medium border transition-colors ${
                active
                  ? "bg-[var(--dm-primary)] text-white border-[var(--dm-primary)]"
                  : "bg-white text-slate-700 border-[var(--dm-border)] hover:border-[var(--dm-accent)] hover:text-[var(--dm-primary)]"
              }`}
            >
              {t === "" ? "Todos" : describeEntityTypeEs(t)}{" "}
              <span className={active ? "text-blue-200" : "text-slate-400"}>({count})</span>
            </button>
          );
        })}
      </div>

      {showDropdown && (
        <div className="absolute left-0 right-0 mt-2 z-40 rounded-xl border border-[var(--dm-border)] bg-white shadow-xl overflow-hidden">
          <div className="px-4 py-2 bg-[var(--dm-neutral)] border-b border-[var(--dm-border)] flex items-center justify-between text-xs text-slate-500">
            <span>
              <strong className="text-[var(--dm-primary)]">{total}</strong> resultado{total === 1 ? "" : "s"}
            </span>
            <button
              type="button"
              onMouseDown={handleSubmit}
              className="text-[var(--dm-accent)] font-medium inline-flex items-center gap-1 hover:underline"
            >
              Ver en Explorar <ArrowRight className="w-3 h-3" />
            </button>
          </div>
          {hits.length === 0 ? (
            <div className="p-4 text-sm text-slate-500">
              Sin coincidencias para &ldquo;{query}&rdquo;. Prueba con otro término o limpia el filtro de tipo.
            </div>
          ) : (
            <ul className="divide-y divide-slate-100 max-h-80 overflow-y-auto">
              {hits.slice(0, 8).map((hit) => (
                <li key={hit.id}>
                  <button
                    type="button"
                    onMouseDown={() => navigate(hit.route)}
                    className="w-full text-left px-4 py-3 hover:bg-[var(--dm-neutral)] flex items-start justify-between gap-3 transition-colors"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-[var(--dm-primary)] truncate">
                        {hit.title}
                      </div>
                      <div className="text-xs text-slate-500 line-clamp-1">{hit.summary}</div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="px-2 py-0.5 rounded-full bg-[var(--dm-accent-soft)] text-[var(--dm-primary)] text-[11px] font-medium">
                        {describeEntityTypeEs(hit.entity_type)}
                      </span>
                      <span className="text-[11px] text-slate-400 font-mono">{hit.bundle_slug}</span>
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
