import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { ArrowRight, BarChart3, Database, FolderOpen, Globe, MapPin, Search, X } from "lucide-react";
import type { CatalogSearchEngine, OmniboxHit, OmniboxHitCategory } from "../lib/searchEngine";

export interface CommandPaletteModalProps {
  isOpen: boolean;
  onClose: () => void;
  searchEngine: CatalogSearchEngine;
  hydrationVersion?: number;
}

function CategoryIcon({ category }: { category: OmniboxHitCategory }) {
  switch (category) {
    case "shared_entity":
      return <MapPin className="w-4 h-4 text-[var(--dm-accent)] shrink-0" aria-hidden="true" />;
    case "chart":
      return <BarChart3 className="w-4 h-4 text-[var(--dm-interactive)] shrink-0" aria-hidden="true" />;
    case "dashboard":
      return <Globe className="w-4 h-4 text-[var(--dm-success)] shrink-0" aria-hidden="true" />;
    case "bundle":
      return <FolderOpen className="w-4 h-4 text-[var(--dm-primary)] shrink-0" aria-hidden="true" />;
    default:
      return <Database className="w-4 h-4 text-[var(--dm-secondary)] shrink-0" aria-hidden="true" />;
  }
}

export function CommandPaletteModal({
  isOpen,
  onClose,
  searchEngine,
  hydrationVersion = 0,
}: CommandPaletteModalProps) {
  const dialogId = useId();
  const titleId = `${dialogId}-title`;
  const listboxId = `${dialogId}-listbox`;
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const pressedOutsideRef = useRef(false);

  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);

  const navigate = useNavigate();
  const location = useLocation();
  const engineRevision = searchEngine.revision;

  const hits: OmniboxHit[] = useMemo(
    () => (isOpen ? searchEngine.searchOmnibox(query, 30) : []),
    [engineRevision, hydrationVersion, isOpen, query, searchEngine]
  );

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  // Imperative showModal() / close() lifecycle (never declarative `open` attribute)
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (isOpen) {
      if (!dialog.open) {
        if (typeof dialog.showModal === "function") {
          dialog.showModal();
        } else {
          dialog.setAttribute("open", "");
        }
      }
      // Focus search input without scrolling underlying document
      requestAnimationFrame(() => {
        inputRef.current?.focus({ preventScroll: true });
      });
    } else if (dialog.open) {
      if (typeof dialog.close === "function") {
        dialog.close();
      } else {
        dialog.removeAttribute("open");
      }
    }
  }, [isOpen]);

  // Auto-close cleanly on any route transition
  const prevRouteRef = useRef(`${location.pathname}${location.search}`);
  useEffect(() => {
    const currentRoute = `${location.pathname}${location.search}`;
    if (prevRouteRef.current !== currentRoute) {
      prevRouteRef.current = currentRoute;
      if (dialogRef.current?.open) {
        if (typeof dialogRef.current.close === "function") {
          dialogRef.current.close();
        } else {
          dialogRef.current.removeAttribute("open");
        }
      }
      onClose();
    }
  }, [location.pathname, location.search, onClose]);

  const isPointerOutsidePanel = (clientX: number, clientY: number): boolean => {
    const panel = panelRef.current;
    if (!panel) return false;
    const rect = panel.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) return false;
    return (
      clientX < rect.left ||
      clientX > rect.right ||
      clientY < rect.top ||
      clientY > rect.bottom
    );
  };

  const closeDialog = () => {
    const dialog = dialogRef.current;
    if (dialog?.open) {
      if (typeof dialog.close === "function") {
        dialog.close();
      } else {
        dialog.removeAttribute("open");
      }
    }
    onClose();
  };

  const selectHit = (hit: OmniboxHit) => {
    closeDialog();
    navigate(hit.route);
  };

  const activeHit = hits[activeIndex] ?? null;
  const activeOptionId = activeHit ? `${dialogId}-opt-${activeIndex}` : undefined;

  return (
    <dialog
      ref={dialogRef}
      id={dialogId}
      aria-labelledby={titleId}
      {...({ closedby: "any" } as Record<string, unknown>)}
      onClose={() => {
        if (dialogRef.current) {
          dialogRef.current.returnValue = "";
        }
        onClose();
      }}
      onPointerDown={(e) => {
        pressedOutsideRef.current = isPointerOutsidePanel(e.clientX, e.clientY);
      }}
      onPointerUp={(e) => {
        if (pressedOutsideRef.current && isPointerOutsidePanel(e.clientX, e.clientY)) {
          pressedOutsideRef.current = false;
          closeDialog();
        } else {
          pressedOutsideRef.current = false;
        }
      }}
      className="m-auto w-[min(94vw,42rem)] max-h-[82vh] p-0 bg-[var(--dm-surface)] text-[var(--dm-text)] border border-[var(--dm-border)] rounded-[3px] shadow-none open:flex open:flex-col overflow-hidden"
    >
      <div ref={panelRef} className="flex flex-col max-h-[82vh] w-full min-w-0">
        {/* Header & Instant Search Input */}
        <div className="px-3.5 sm:px-4 py-3 border-b border-[var(--dm-border)] bg-[var(--dm-surface-low)] space-y-2">
          <div className="flex items-center justify-between gap-2">
            <h2
              id={titleId}
              className="font-sans text-[11px] font-bold uppercase tracking-[0.1em] text-[var(--dm-accent)]"
            >
              Búsqueda global · Paquetes, gráficas, tableros, conceptos y municipios
            </h2>
            <button
              type="button"
              onClick={closeDialog}
              aria-label="Cerrar buscador rápido"
              className="min-h-[28px] min-w-[28px] px-2 py-1 rounded-[2px] border border-[var(--dm-border)] bg-white hover:border-[var(--dm-primary)] text-xs font-bold text-[var(--dm-primary)] inline-flex items-center gap-1 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Esc</span>
            </button>
          </div>

          <div className="relative flex items-center bg-white border border-[var(--dm-border)] focus-within:border-[var(--dm-interactive)] rounded-[3px] px-3 py-1.5 gap-2">
            <Search
              className="w-4 h-4 text-[var(--dm-text-muted)] shrink-0"
              aria-hidden="true"
            />
            <input
              ref={inputRef}
              type="search"
              autoFocus
              autoComplete="off"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown") {
                  e.preventDefault();
                  setActiveIndex((prev) =>
                    hits.length === 0 ? 0 : Math.min(prev + 1, hits.length - 1)
                  );
                } else if (e.key === "ArrowUp") {
                  e.preventDefault();
                  setActiveIndex((prev) => Math.max(prev - 1, 0));
                } else if (e.key === "Enter") {
                  if (activeHit) {
                    e.preventDefault();
                    selectHit(activeHit);
                  } else if (query.trim()) {
                    e.preventDefault();
                    closeDialog();
                    navigate(`/catalogo?q=${encodeURIComponent(query.trim())}`);
                  }
                } else if (e.key === "Escape") {
                  e.preventDefault();
                  closeDialog();
                }
              }}
              role="combobox"
              aria-expanded={hits.length > 0}
              aria-controls={listboxId}
              aria-activedescendant={activeOptionId}
              aria-label="Buscar paquetes, gráficas, tableros, conceptos o municipios"
              placeholder="Ej. Potosí, 020101, reservas, ciudadano digital, INE, obscd..."
              className="w-full min-w-0 bg-transparent text-sm text-[var(--dm-text)] placeholder:text-[var(--dm-text-subtle)] focus:outline-none py-1"
            />
            {query && (
              <button
                type="button"
                onClick={() => {
                  setQuery("");
                  inputRef.current?.focus({ preventScroll: true });
                }}
                aria-label="Limpiar consulta"
                className="p-1 text-[var(--dm-text-muted)] hover:text-[var(--dm-primary)] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>

        {/* Results Listbox */}
        <div className="flex-1 overflow-y-auto divide-y divide-[var(--dm-border-subtle)] bg-white">
          {hits.length === 0 ? (
            <div className="p-6 text-center space-y-3">
              <p className="text-sm text-[var(--dm-text-muted)]">
                No se encontraron recursos ni entidades para la consulta ingresada.
              </p>
              {query.trim() && (
                <button
                  type="button"
                  onClick={() => {
                    const qClean = query.trim();
                    closeDialog();
                    navigate(`/catalogo?q=${encodeURIComponent(qClean)}`);
                  }}
                  className="px-3.5 py-2 rounded-[3px] bg-[var(--dm-interactive)] hover:bg-[var(--dm-interactive-hover)] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <span>Buscar en todo el Catálogo</span>
                  <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
          ) : (
            <ul
              id={listboxId}
              role="listbox"
              aria-label="Resultados de búsqueda rápida"
              className="divide-y divide-[var(--dm-border-subtle)]"
            >
              {hits.map((hit, idx) => {
                const active = idx === activeIndex;
                return (
                  <li
                    key={hit.id}
                    id={`${dialogId}-opt-${idx}`}
                    role="option"
                    aria-selected={active}
                  >
                    <button
                      type="button"
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => selectHit(hit)}
                      className={`w-full text-left px-3.5 sm:px-4 py-2.5 flex items-start gap-3 transition-colors cursor-pointer min-w-0 ${
                        active
                          ? "bg-[var(--dm-interactive-soft)]"
                          : "hover:bg-[var(--dm-surface-low)]"
                      }`}
                    >
                      <div className="pt-0.5">
                        <CategoryIcon category={hit.category} />
                      </div>
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2 min-w-0">
                          <span className="font-editorial text-sm font-semibold text-[var(--dm-primary)] break-words">
                            {hit.title}
                          </span>
                          {hit.code && (
                            <span className="px-1.5 py-0.5 rounded-[2px] bg-[var(--dm-surface-low)] border border-[var(--dm-border)] font-mono text-[11px] font-bold text-[var(--dm-primary)] tabular-nums">
                              {hit.code}
                            </span>
                          )}
                          {hit.matchedAlias && (
                            <span className="text-[11px] text-[var(--dm-interactive)] font-medium">
                              (alias: {hit.matchedAlias})
                            </span>
                          )}
                        </div>

                        {/* Mandatory [Paquete] · [Tipo] badge */}
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="inline-flex items-center px-2 py-0.5 rounded-[2px] border border-[var(--dm-border)] bg-white text-[11px] font-semibold text-[var(--dm-primary)] break-words">
                            {hit.badgeText}
                          </span>
                        </div>

                        {hit.subtitle && (
                          <p className="text-xs text-[var(--dm-text-muted)] line-clamp-1 break-words">
                            {hit.subtitle}
                          </p>
                        )}
                      </div>
                      <ArrowRight
                        className={`w-4 h-4 shrink-0 mt-1 ${
                          active ? "text-[var(--dm-interactive)]" : "text-[var(--dm-text-subtle)]"
                        }`}
                        aria-hidden="true"
                      />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {/* Footer keyboard hints */}
        <div className="px-3.5 sm:px-4 py-2 bg-[var(--dm-surface-low)] border-t border-[var(--dm-border)] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--dm-text-muted)]">
          <span>
            <kbd className="px-1 py-0.5 rounded-[2px] border border-[var(--dm-border)] bg-white font-mono">
              ↑↓
            </kbd>{" "}
            recorrer ·{" "}
            <kbd className="px-1 py-0.5 rounded-[2px] border border-[var(--dm-border)] bg-white font-mono">
              Enter
            </kbd>{" "}
            abrir ·{" "}
            <kbd className="px-1 py-0.5 rounded-[2px] border border-[var(--dm-border)] bg-white font-mono">
              Esc
            </kbd>{" "}
            cerrar
          </span>
          <span className="tabular-nums">{hits.length} resultados</span>
        </div>
      </div>
    </dialog>
  );
}
