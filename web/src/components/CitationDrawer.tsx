import { useEffect, useId, useMemo, useRef, useState } from "react";
import { BookOpen, Check, ChevronDown, Copy, ExternalLink } from "lucide-react";
import { buildCitations, type CitationInput } from "../lib/citations";

export interface CitationDrawerProps {
  citation: CitationInput;
  defaultOpen?: boolean;
  buttonLabel?: string;
  className?: string;
}

type CitationFormatKey = "apa" | "bibtex" | "csl" | "python" | "r";

const FORMAT_ITEMS: ReadonlyArray<{
  key: CitationFormatKey;
  tabLabel: string;
  shortLabel: string;
}> = [
  { key: "apa", tabLabel: "APA (español)", shortLabel: "APA" },
  { key: "bibtex", tabLabel: "BibTeX", shortLabel: "BibTeX" },
  { key: "csl", tabLabel: "CSL-JSON", shortLabel: "CSL-JSON" },
  { key: "python", tabLabel: "Python (datos_bo)", shortLabel: "Python" },
  { key: "r", tabLabel: "R", shortLabel: "R" },
];

let lastCitationAnnouncement = "";

function fallbackTextareaCopy(text: string): boolean {
  if (typeof document === "undefined") return false;
  const previousFocus = document.activeElement as HTMLElement | null;
  const field = document.createElement("textarea");
  field.value = text;
  field.setAttribute("readonly", "");
  field.style.cssText = "position:fixed;inset-block-start:0;opacity:0;pointer-events:none";
  document.body.appendChild(field);
  field.select();
  try {
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    field.remove();
    previousFocus?.focus?.({ preventScroll: true });
  }
}

export function CitationDrawer({
  citation,
  defaultOpen = false,
  buttonLabel = "Citar este recurso",
  className = "",
}: CitationDrawerProps) {
  const baseId = useId();
  const [open, setOpen] = useState(defaultOpen);
  const [activeTab, setActiveTab] = useState<CitationFormatKey>("apa");
  const [copiedKey, setCopiedKey] = useState<CitationFormatKey | null>(null);
  const [liveStatus, setLiveStatus] = useState("");
  const timerRef = useRef<number | null>(null);
  const panelRefs = useRef<Record<CitationFormatKey, HTMLElement | null>>({
    apa: null,
    bibtex: null,
    csl: null,
    python: null,
    r: null,
  });

  const generated = useMemo(() => buildCitations(citation), [citation]);

  const contentByKey: Record<CitationFormatKey, string> = useMemo(
    () => ({
      apa: generated.apaEs,
      bibtex: generated.bibtex,
      csl: generated.cslJson,
      python: generated.pythonSnippet,
      r: generated.rSnippet,
    }),
    [generated]
  );

  useEffect(() => {
    if (!open) return;
    const cleanups: Array<() => void> = [];
    for (const item of FORMAT_ITEMS) {
      const el = panelRefs.current[item.key];
      if (!el) continue;
      if (item.key === activeTab) {
        el.removeAttribute("hidden");
      } else {
        el.setAttribute("hidden", "until-found");
      }
      const onBeforeMatch = () => setActiveTab(item.key);
      el.addEventListener("beforematch", onBeforeMatch);
      cleanups.push(() => el.removeEventListener("beforematch", onBeforeMatch));
    }
    return () => {
      for (const fn of cleanups) fn();
    };
  }, [activeTab, open]);

  const copyFormat = async (key: CitationFormatKey) => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
    }
    const text = contentByKey[key];
    setActiveTab(key);

    let ok = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        ok = true;
      } else {
        ok = fallbackTextareaCopy(text);
      }
    } catch {
      ok = fallbackTextareaCopy(text);
    }

    setCopiedKey(ok ? key : null);
    const meta = FORMAT_ITEMS.find((f) => f.key === key);
    let msg = ok
      ? `${meta?.tabLabel || "Cita"} copiada al portapapeles`
      : "No se pudo copiar al portapapeles";
    if (msg === lastCitationAnnouncement) {
      msg += "\u00A0";
    }
    lastCitationAnnouncement = msg;
    setLiveStatus(msg);

    timerRef.current = window.setTimeout(() => {
      setCopiedKey(null);
      setLiveStatus("");
      timerRef.current = null;
    }, 2000);
  };

  const activeFormat =
    FORMAT_ITEMS.find((f) => f.key === activeTab) ?? FORMAT_ITEMS[0];
  const isActiveCopied = copiedKey === activeTab;

  return (
    <div className={`space-y-2.5 ${className}`}>
      <p className="flex flex-wrap items-center gap-2 m-0">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((prev) => !prev)}
          className="min-h-[32px] px-3 py-1.5 rounded-[3px] border border-[var(--dm-border)] bg-white hover:border-[var(--dm-interactive)] text-xs font-bold text-[var(--dm-primary)] inline-flex items-center gap-1.5 cursor-pointer transition-colors"
        >
          <BookOpen className="w-3.5 h-3.5 text-[var(--dm-accent)]" aria-hidden="true" />
          <span>{buttonLabel}</span>
          <ChevronDown
            className={`w-3.5 h-3.5 text-[var(--dm-text-muted)] transition-transform ${
              open ? "rotate-180" : ""
            }`}
            aria-hidden="true"
          />
        </button>
        <span role="status" aria-live="polite" className="sr-only">
          {liveStatus}
        </span>
      </p>

      {open && (
        <section
          data-citation="true"
          aria-label="Citar este recurso — Citación científica y carga reproducible"
        >
          {/* Single outer <div> body; zero inner <div>/<section>/<aside> descendants so container locators resolve to the full drawer */}
          <div className="owid-paper-sheet p-4">
            {/* Provenance & cryptographic fixity header */}
            <header className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[var(--dm-border-subtle)] text-xs">
              <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[var(--dm-text-muted)]">
                <a
                  href={generated.doiUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-mono font-semibold text-[var(--dm-interactive)] hover:underline"
                >
                  <span>DOI: {generated.doi}</span>
                  <ExternalLink className="w-3 h-3" aria-hidden="true" />
                </a>
                {generated.commitSha && (
                  <span className="font-mono tabular-nums">
                    Commit:{" "}
                    <strong className="text-[var(--dm-primary)]">
                      {generated.commitSha.slice(0, 12)}
                    </strong>
                  </span>
                )}
                {generated.sha256 && (
                  <span className="font-mono tabular-nums break-all">
                    SHA-256:{" "}
                    <strong className="text-[var(--dm-primary)]">
                      {generated.sha256.slice(0, 16)}
                    </strong>
                  </span>
                )}
              </span>
              <span className="font-mono text-[11px] text-[var(--dm-text-subtle)] break-all">
                {generated.canonicalUrl}
              </span>
            </header>

            {/* 5 format tabs FIRST (<nav role="tablist">) so format selection precedes the context-aware Copiar action */}
            <nav
              role="tablist"
              aria-label="Formatos de citación"
              className="flex items-center overflow-x-auto border-b border-[var(--dm-border)] mt-2.5"
            >
              {FORMAT_ITEMS.map((fmt, idx) => {
                const selected = activeTab === fmt.key;
                const tabId = `${baseId}-tab-${fmt.key}`;
                return (
                  <button
                    key={fmt.key}
                    id={tabId}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    tabIndex={selected ? 0 : -1}
                    onClick={() => setActiveTab(fmt.key)}
                    onKeyDown={(e) => {
                      if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
                        e.preventDefault();
                        const delta = e.key === "ArrowRight" ? 1 : -1;
                        const nextIdx =
                          (idx + delta + FORMAT_ITEMS.length) % FORMAT_ITEMS.length;
                        const nextKey = FORMAT_ITEMS[nextIdx].key;
                        setActiveTab(nextKey);
                        document.getElementById(`${baseId}-tab-${nextKey}`)?.focus();
                      }
                    }}
                    className={`relative px-3 py-2 text-xs whitespace-nowrap flex-none cursor-pointer transition-colors border-b-2 -mb-[1px] ${
                      selected
                        ? "border-[var(--dm-accent)] text-[var(--dm-primary)] font-bold"
                        : "border-transparent text-[var(--dm-text-muted)] hover:text-[var(--dm-primary)]"
                    }`}
                  >
                    {fmt.tabLabel}
                  </button>
                );
              })}
            </nav>

            {/* Context-aware single primary 1-click copy action for the currently selected format */}
            <p className="flex flex-wrap items-center justify-between gap-2 mt-2.5 mb-0">
              <button
                type="button"
                onClick={() => void copyFormat(activeTab)}
                data-copied={isActiveCopied ? "" : undefined}
                className={`min-h-[30px] px-3 py-1 rounded-[2px] border text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                  isActiveCopied
                    ? "bg-[#ecfdf5] border-[#a7f3d0] text-[var(--dm-success)]"
                    : "bg-[var(--dm-surface-low)] border-[var(--dm-border)] hover:border-[var(--dm-interactive)] text-[var(--dm-primary)]"
                }`}
              >
                {isActiveCopied ? (
                  <Check className="w-3.5 h-3.5" aria-hidden="true" />
                ) : (
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                <span>
                  {isActiveCopied
                    ? `Copiar ${activeFormat.shortLabel} · Copiado`
                    : `Copiar ${activeFormat.shortLabel}`}
                </span>
              </button>
              <span className="text-[11px] text-[var(--dm-text-muted)]">
                Principios FORCE11 · Citación verificable con DOI y huella criptográfica
              </span>
            </p>

            {/* Semantic <figure role="tabpanel"> panels with hidden="until-found" on inactive tabs */}
            {FORMAT_ITEMS.map((fmt) => {
              const selected = activeTab === fmt.key;
              const tabId = `${baseId}-tab-${fmt.key}`;
              return (
                <figure
                  key={`panel-${fmt.key}`}
                  ref={(el) => {
                    panelRefs.current[fmt.key] = el;
                    if (el) {
                      if (selected) {
                        el.removeAttribute("hidden");
                      } else {
                        el.setAttribute("hidden", "until-found");
                      }
                    }
                  }}
                  role="tabpanel"
                  aria-labelledby={tabId}
                  className="m-0 p-0"
                >
                  <pre
                    tabIndex={selected ? 0 : undefined}
                    role="region"
                    aria-label={`Vista previa ${fmt.tabLabel}`}
                    className="mt-2.5 mb-0 p-3 rounded-[3px] border border-[#002147] bg-[#142030] text-[#f2f0e9] font-mono text-xs leading-relaxed overflow-x-auto whitespace-pre-wrap break-words"
                  >
                    <code>{contentByKey[fmt.key]}</code>
                  </pre>
                </figure>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
