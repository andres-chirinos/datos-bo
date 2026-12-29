import { Fragment } from "react";
import { Link } from "react-router-dom";
import { ChevronDown, FolderOpen } from "lucide-react";
import { scrubLayer1TextEs } from "../../lib/humanLabels";
import { buildBundlePath } from "../../lib/routing";
import type { BundleSummaryRow, CatalogNodeRow } from "../../types/catalog";
import type { ResolvedBundleRoleGroup } from "./BundleContextSidebar";

export interface BundleSeriesNavboxProps {
  bundle: BundleSummaryRow;
  currentNode: CatalogNodeRow;
  roleGroups: readonly ResolvedBundleRoleGroup[];
}

const MAX_NAVBOX_ITEMS_PER_GROUP = 36;

export function BundleSeriesNavbox({
  bundle,
  currentNode,
  roleGroups,
}: BundleSeriesNavboxProps) {
  if (roleGroups.length === 0) return null;

  const bundleTitle = scrubLayer1TextEs(bundle.title);
  const bundlePath = buildBundlePath(bundle.bundle_slug);
  const totalItems = roleGroups.reduce((acc, g) => acc + g.items.length, 0);

  return (
    <nav
      aria-label={`Más recursos en el paquete ${bundleTitle}`}
      className="owid-paper-sheet overflow-hidden min-w-0 text-xs"
    >
      <details open={totalItems <= 48} className="group">
        <summary className="px-4 py-2.5 bg-[var(--dm-surface-low)] hover:bg-[var(--dm-neutral)] border-b border-[var(--dm-border-subtle)] cursor-pointer list-none flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 font-bold text-[var(--dm-primary)]">
            <FolderOpen
              className="w-3.5 h-3.5 text-[var(--dm-accent)] shrink-0"
              aria-hidden="true"
            />
            <span>Más conceptos y recursos en {bundleTitle}</span>
            <span className="font-normal text-[var(--dm-text-muted)] tabular-nums">
              ({totalItems.toLocaleString("es-BO")})
            </span>
          </span>
          <ChevronDown
            className="w-4 h-4 text-[var(--dm-text-muted)] transition-transform group-open:rotate-180"
            aria-hidden="true"
          />
        </summary>

        <div className="divide-y divide-[var(--dm-border-subtle)]">
          <div className="px-4 py-2 bg-white flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--dm-text-muted)]">
            <span>Navegación transversal de la serie documental del paquete</span>
            <Link
              to={bundlePath}
              className="font-bold text-[var(--dm-interactive)] hover:underline"
            >
              Abrir portada del paquete {bundleTitle} →
            </Link>
          </div>

          {roleGroups.map((group) => {
            const visible = group.items.slice(0, MAX_NAVBOX_ITEMS_PER_GROUP);
            const remaining = group.items.length - visible.length;

            return (
              <div
                key={group.roleKey}
                className="grid grid-cols-1 sm:grid-cols-[150px_minmax(0,1fr)] min-w-0"
              >
                <div className="px-3.5 py-2 bg-[var(--dm-surface-low)] font-bold text-[var(--dm-primary)] sm:border-r border-[var(--dm-border-subtle)] tabular-nums">
                  {group.headingEs} ({group.items.length})
                </div>
                <div className="px-3.5 py-2 bg-white leading-relaxed min-w-0 break-words">
                  {visible.map((item, idx) => {
                    const isActive = item.node_key === currentNode.node_key;
                    return (
                      <Fragment key={item.node_key}>
                        {idx > 0 && (
                          <span
                            className="mx-1.5 text-[var(--dm-text-subtle)]"
                            aria-hidden="true"
                          >
                            ·
                          </span>
                        )}
                        <Link
                          to={item.canonical_path}
                          aria-current={isActive ? "page" : undefined}
                          className={
                            isActive
                              ? "font-bold text-[var(--dm-primary)] underline decoration-[var(--dm-accent)]"
                              : "text-[var(--dm-interactive)] hover:underline"
                          }
                        >
                          {item.title}
                        </Link>
                      </Fragment>
                    );
                  })}
                  {remaining > 0 && (
                    <>
                      <span
                        className="mx-1.5 text-[var(--dm-text-subtle)]"
                        aria-hidden="true"
                      >
                        ·
                      </span>
                      <Link
                        to={`${bundlePath}#${group.anchorId}`}
                        className="font-bold text-[var(--dm-interactive)] hover:underline tabular-nums"
                      >
                        +{remaining.toLocaleString("es-BO")} más en el paquete →
                      </Link>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </details>
    </nav>
  );
}
