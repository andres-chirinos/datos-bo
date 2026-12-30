import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowRight, Search, Tag, X } from "lucide-react";
import { publicDiscoveryUrl } from "../lib/catalogClient";
import { describeEntityTypeEs, scrubLayer1TextEs } from "../lib/humanLabels";
import type { CatalogSearchEngine } from "../lib/searchEngine";

interface WebMcpSubmitEvent extends SubmitEvent {
  agentInvoked?: boolean;
  respondWith?: (result: Promise<unknown>) => void;
}

interface Props {
  engine: CatalogSearchEngine;
  placeholder?: string;
}

export const STATIC_THEMATIC_TAGS: ReadonlyArray<{ slug: string; label: string }> = [
  { slug: "economia", label: "Economía" },
  { slug: "finanzas", label: "Finanzas" },
  { slug: "demografia", label: "Demografía" },
  { slug: "energia", label: "Energía" },
  { slug: "geoespacial", label: "Territorio" },
  { slug: "gobierno-digital", label: "Gobierno digital" },
  { slug: "salud", label: "Salud" },
  { slug: "seguridad", label: "Seguridad" },
  { slug: "ambiente", label: "Ambiente" },
  { slug: "educacion", label: "Educación" },
  { slug: "democracia", label: "Democracia" },
];

export function TypesenseSearchBox({
  engine,
  placeholder = "Buscar gráficas, conjuntos de datos, conceptos o paquetes (ej. reservas, censo 2024, inflación)...",
}: Props) {
  const [query, setQuery] = useState("");
  const [activeTag, setActiveTag] = useState("");
  const [listOpen, setListOpen] = useState(false);
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const navigate = useNavigate();

  useEffect(() => {
    const onPointerDown = (ev: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(ev.target as Node)) {
        setListOpen(false);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, []);

  const tagCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const item of STATIC_THEMATIC_TAGS) {
      counts[item.slug] = engine.search(query, { tag: item.slug }).total;
    }
    return counts;
  }, [engine, query]);

  const { hits, total } = useMemo(
    () => engine.search(query, activeTag ? { tag: activeTag } : {}),
    [engine, query, activeTag]
  );

  const activeTagMeta = STATIC_THEMATIC_TAGS.find((t) => t.slug === activeTag) || null;
  const showMatchList = listOpen || activeTag !== "" || query.trim().length > 0;

  const handleSubmit = (e: React.FormEvent<HTMLFormElement> | React.MouseEvent<HTMLButtonElement>) => {
    e.preventDefault();
    let submittedQuery = query;
    if ("currentTarget" in e && e.currentTarget instanceof HTMLFormElement) {
      const formData = new FormData(e.currentTarget);
      const rawQ = formData.get("q");
      if (typeof rawQ === "string") {
        submittedQuery = rawQ;
      }
    }
    const cleanQ = submittedQuery.trim();
    const params = new URLSearchParams();
    if (cleanQ) params.set("q", cleanQ);
    if (activeTag) params.set("tag", activeTag);
    const qs = params.toString();
    navigate(qs ? `/catalogo?${qs}` : "/catalogo");

    const native = e.nativeEvent as WebMcpSubmitEvent | undefined;
    if (native?.agentInvoked && typeof native.respondWith === "function") {
      const res = engine.search(cleanQ, activeTag ? { tag: activeTag } : {});
      native.respondWith(
        Promise.resolve({
          query: cleanQ,
          tag: activeTag || null,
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
        })
      );
    }
  };

  return (
    <div ref={wrapperRef} className="relative w-full text-left">
      <form
        action={publicDiscoveryUrl("catalogo")}
        method="get"
        onSubmit={handleSubmit}
        toolname="buscar_catalogo_datos_bo"
        tooldescription="Busca paquetes de datos, conjuntos de datos, gráficas, variables y conceptos públicos en el catálogo de Datos Bolivia."
        toolautosubmit=""
      >
        <div className="relative bg-white rounded-[3px] border border-[var(--dm-border)] focus-within:border-[var(--dm-primary)] focus-within:ring-2 focus-within:ring-[#1d4e6e]/15 transition-colors flex items-center pl-3.5 pr-1.5 py-1.5 gap-2">
          <Search className="w-4 h-4 text-[var(--dm-text-muted)] shrink-0" aria-hidden="true" />
          <input
            id="main-search-input"
            name="q"
            type="search"
            autoComplete="off"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setListOpen(true);
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                setQuery("");
                setActiveTag("");
                setListOpen(false);
              }
            }}
            onFocus={() => setListOpen(true)}
            placeholder={placeholder}
            aria-label="Buscar en Datos Bolivia"
            toolparamdescription="Texto o término de búsqueda en español (por ejemplo: reservas, censo 2024, inflación, municipios)."
            className="w-full min-w-0 bg-transparent text-[var(--dm-text)] placeholder:text-[var(--dm-text-subtle)] focus:outline-none text-sm sm:text-[0.95rem] py-1.5"
          />
          {(query || activeTag) && (
            <button
              type="button"
              onClick={() => {
                setQuery("");
                setActiveTag("");
                setListOpen(false);
              }}
              aria-label="Limpiar búsqueda y etiqueta"
              className="text-[var(--dm-text-muted)] hover:text-[var(--dm-primary)] p-1 cursor-pointer"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          )}
          <button
            type="submit"
            className="px-4 py-2 rounded-[2px] bg-[var(--dm-primary)] hover:bg-[var(--dm-primary-hover)] text-white text-xs font-bold uppercase tracking-wider transition-colors shrink-0 cursor-pointer"
          >
            Buscar
          </button>
        </div>
      </form>

      <div className="mt-3 flex flex-wrap items-center justify-center gap-1.5">
        {STATIC_THEMATIC_TAGS.map((tag) => {
          const count = tagCounts[tag.slug] ?? 0;
          const active = activeTag === tag.slug;
          return (
            <button
              key={tag.slug}
              type="button"
              onClick={() => {
                if (active) {
                  setActiveTag("");
                } else {
                  setActiveTag(tag.slug);
                  setListOpen(true);
                }
              }}
              className={`px-2.5 py-1 rounded-[2px] text-xs font-medium border transition-colors inline-flex items-center gap-1 cursor-pointer ${
                active
                  ? "bg-[var(--dm-interactive)] text-white border-[var(--dm-interactive)]"
                  : count === 0
                    ? "bg-[var(--dm-surface-low)] text-[var(--dm-text-subtle)] border-[var(--dm-border-subtle)] hover:border-[var(--dm-border)]"
                    : "bg-[var(--dm-surface-low)] text-[var(--dm-text)] border-[var(--dm-border)] hover:border-[var(--dm-interactive)] hover:bg-white"
              }`}
            >
              <Tag className="w-3 h-3 opacity-75" aria-hidden="true" />
              <span>{tag.label}</span>
              <span
                className={`tabular-nums ${
                  active ? "text-[#dce8ff]" : "text-[var(--dm-text-subtle)]"
                }`}
              >
                ({count})
              </span>
            </button>
          );
        })}
      </div>

      {showMatchList && (
        <div className="mt-2.5 rounded-[3px] border border-[var(--dm-border)] bg-white overflow-hidden">
          <div className="px-4 py-2 bg-[var(--dm-neutral)] border-b border-[var(--dm-border)] flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--dm-text-muted)]">
            <span className="tabular-nums">
              <strong className="text-[var(--dm-primary)]">{total}</strong> coincidencia
              {total === 1 ? "" : "s"}
              {activeTagMeta ? (
                <>
                  {" "}
                  en <strong className="text-[var(--dm-interactive)]">{activeTagMeta.label}</strong>
                </>
              ) : query.trim() ? (
                <>
                  {" "}
                  para &ldquo;{query.trim()}&rdquo;
                </>
              ) : (
                <> disponibles en el catálogo</>
              )}
            </span>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={handleSubmit}
                className="text-[var(--dm-interactive)] font-bold inline-flex items-center gap-1 hover:underline cursor-pointer"
              >
                Ver todos en Catálogo <ArrowRight className="w-3 h-3" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveTag("");
                  setListOpen(false);
                }}
                aria-label="Cerrar listado de coincidencias"
                className="text-[var(--dm-text-subtle)] hover:text-[var(--dm-primary)] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
          {hits.length === 0 ? (
            <div className="p-4 text-sm text-[var(--dm-text-muted)]">
              Sin coincidencias
              {query.trim() ? ` para "${query.trim()}"` : ""}
              {activeTagMeta ? ` en el tema ${activeTagMeta.label}` : ""}. Prueba con otro término o limpia la etiqueta.
            </div>
          ) : (
            <ul className="divide-y divide-[var(--dm-border-subtle)] max-h-72 overflow-y-auto">
              {hits.slice(0, 10).map((hit) => (
                <li key={hit.id}>
                  <button
                    type="button"
                    onClick={() => navigate(hit.route)}
                    className="w-full text-left px-4 py-2.5 hover:bg-[var(--dm-surface-low)] flex items-start justify-between gap-3 transition-colors cursor-pointer min-w-0"
                  >
                    <div className="min-w-0">
                      <div className="font-editorial text-sm font-semibold text-[var(--dm-primary)] truncate">
                        {scrubLayer1TextEs(hit.title)}
                      </div>
                      <div className="text-xs text-[var(--dm-text-muted)] line-clamp-1 mt-0.5">
                        {scrubLayer1TextEs(hit.summary)}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="px-2 py-0.5 rounded-[2px] bg-[var(--dm-neutral)] border border-[var(--dm-border)] text-[var(--dm-primary)] text-[11px] font-medium">
                        {describeEntityTypeEs(hit.entity_type)}
                      </span>
                      <span className="text-[11px] text-[var(--dm-text-subtle)] max-w-[140px] truncate">
                        {hit.bundle_title}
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
