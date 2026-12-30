import { useEffect } from "react";
import { Link } from "react-router-dom";
import { BookOpen, ExternalLink, X } from "lucide-react";
import type { ArticleFootnoteOccurrence } from "../../lib/markdownArticle";

function supportsNativePopover(): boolean {
  return (
    typeof HTMLElement !== "undefined" &&
    typeof (HTMLElement.prototype as HTMLElement & { showPopover?: unknown })
      .showPopover === "function"
  );
}

export interface FootnotePopoverTriggerProps {
  popoverId: string;
  entry: ArticleFootnoteOccurrence;
  isFallbackOpen?: boolean;
  onFallbackToggle?: (popoverId: string) => void;
}

export function FootnotePopoverTrigger({
  popoverId,
  entry,
  isFallbackOpen = false,
  onFallbackToggle,
}: FootnotePopoverTriggerProps) {
  const nativeSupported = supportsNativePopover();

  return (
    <sup className="inline-block align-super text-[11px] leading-none mx-0.5">
      <button
        type="button"
        role="doc-noteref"
        popoverTarget={popoverId}
        aria-label={`Nota al pie ${entry.number}: ${entry.title}`}
        aria-expanded={!nativeSupported ? isFallbackOpen : undefined}
        onClick={() => {
          // CRITICAL: Never call .togglePopover() when native Popover API is present,
          // because `popoverTarget` already toggles natively and would double-toggle!
          const targetEl = document.getElementById(popoverId) as
            | (HTMLElement & { showPopover?: () => void })
            | null;
          if (typeof targetEl?.showPopover === "function") {
            return;
          }
          onFallbackToggle?.(popoverId);
        }}
        className="min-w-[20px] min-h-[20px] px-1 py-0.5 rounded-[2px] border border-[#bfd1f7] bg-[var(--dm-interactive-soft)] text-[var(--dm-interactive)] hover:bg-[var(--dm-primary)] hover:text-white hover:border-[var(--dm-primary)] font-mono font-bold tabular-nums cursor-pointer transition-colors"
      >
        [{entry.number}]
      </button>
    </sup>
  );
}

export interface FootnotePopoverCardProps {
  popoverId: string;
  entry: ArticleFootnoteOccurrence;
  isFallbackOpen?: boolean;
  onFallbackClose?: () => void;
}

export function FootnotePopoverCard({
  popoverId,
  entry,
  isFallbackOpen = false,
  onFallbackClose,
}: FootnotePopoverCardProps) {
  const nativeSupported = supportsNativePopover();

  useEffect(() => {
    if (nativeSupported || !isFallbackOpen || !onFallbackClose) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onFallbackClose();
      }
    };
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node | null;
      const popEl = document.getElementById(popoverId);
      if (
        target &&
        popEl &&
        !popEl.contains(target) &&
        !(
          target instanceof Element &&
          target.closest(`button[popovertarget="${popoverId}"]`)
        )
      ) {
        onFallbackClose();
      }
    };

    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("mousedown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("mousedown", onPointerDown);
    };
  }, [isFallbackOpen, nativeSupported, onFallbackClose, popoverId]);

  return (
    <div
      id={popoverId}
      popover="auto"
      role="note"
      aria-label={`Detalle de nota al pie ${entry.number}`}
      data-popover-open={!nativeSupported && isFallbackOpen ? "true" : undefined}
      hidden={!nativeSupported ? !isFallbackOpen : undefined}
      className="fixed top-auto bottom-4 left-3 right-3 mx-auto w-auto max-w-[min(28rem,calc(100vw-1.5rem))] max-h-[60vh] overflow-y-auto p-0 editorial-sheet z-50 text-left"
    >
      <div className="p-3.5 space-y-2 text-xs text-[var(--dm-text)] min-w-0">
        <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-[var(--dm-border-subtle)]">
          <span className="inline-flex items-center gap-1.5 font-bold text-[var(--dm-primary)] tabular-nums">
            <BookOpen className="w-3.5 h-3.5 text-[var(--dm-accent)]" aria-hidden="true" />
            <span>Nota al pie [{entry.number}]</span>
          </span>
          <button
            type="button"
            popoverTarget={popoverId}
            popoverTargetAction="hide"
            aria-label="Cerrar nota al pie"
            onClick={() => {
              const targetEl = document.getElementById(popoverId) as
                | (HTMLElement & { hidePopover?: () => void })
                | null;
              if (typeof targetEl?.hidePopover === "function") {
                return;
              }
              onFallbackClose?.();
            }}
            className="p-1 rounded-[2px] border border-[var(--dm-border)] bg-[var(--dm-surface-low)] hover:border-[var(--dm-primary)] text-[var(--dm-text-muted)] hover:text-[var(--dm-primary)] inline-flex items-center gap-1 cursor-pointer"
          >
            <X className="w-3 h-3" aria-hidden="true" />
            <span className="text-[11px] font-semibold">Cerrar</span>
          </button>
        </div>

        <p className="font-semibold text-[var(--dm-primary)] leading-snug break-words m-0">
          {entry.title}
        </p>

        {entry.description && (
          <p className="text-[var(--dm-text-muted)] leading-relaxed break-words m-0">
            {entry.description}
          </p>
        )}

        <div className="pt-1 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[11px]">
          {entry.resourceHref && (
            entry.isResourceExternal ? (
              <a
                href={entry.resourceHref}
                target="_blank"
                rel="noopener noreferrer"
                className="font-semibold text-[var(--dm-interactive)] hover:underline inline-flex items-center gap-1 break-all"
              >
                <span>{entry.resourceLabel || "Ver documento fuente"}</span>
                <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
              </a>
            ) : (
              <Link
                to={entry.resourceHref}
                className="font-semibold text-[var(--dm-interactive)] hover:underline break-words"
              >
                Recurso: {entry.resourceLabel || "Ver referencia en el paquete"} →
              </Link>
            )
          )}

          {entry.externalUrl && (
            <a
              href={entry.externalUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="font-semibold text-[var(--dm-interactive)] hover:underline inline-flex items-center gap-1 break-all"
            >
              <span>Fuente oficial</span>
              <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
            </a>
          )}

          {entry.doiUrl && entry.doi && (
            <a
              href={entry.doiUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="font-mono font-semibold text-[var(--dm-interactive)] hover:underline inline-flex items-center gap-1 break-all"
            >
              <span>DOI: {entry.doi}</span>
              <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
            </a>
          )}
        </div>
      </div>
    </div>
  );
}
