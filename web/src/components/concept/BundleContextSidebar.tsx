import { Link } from "react-router-dom";
import { ChevronDown, FolderOpen, ListTree } from "lucide-react";
import {
  CANONICAL_ROLE_GROUP_ORDER,
  bundleRoleAnchorId,
  bundleRoleHeadingEs,
  type ArticleTocItem,
} from "../../lib/markdownArticle";
import { scrubLayer1TextEs } from "../../lib/humanLabels";
import { buildBundlePath, buildCanonicalNodePath } from "../../lib/routing";
import type {
  BundleConceptGroupItem,
  BundleSummaryRow,
  CatalogNodeRow,
} from "../../types/catalog";

const ES_COLLATOR = new Intl.Collator("es-BO", {
  numeric: true,
  sensitivity: "base",
});

export interface ResolvedBundleRoleGroupItem {
  node_key: string;
  title: string;
  summary: string;
  okf_type: string;
  canonical_path: string;
}

export interface ResolvedBundleRoleGroup {
  roleKey: string;
  headingEs: string;
  anchorId: string;
  items: ResolvedBundleRoleGroupItem[];
}

export function resolveOrderedBundleRoleGroups(
  bundle: BundleSummaryRow,
  bundleNodes: readonly CatalogNodeRow[],
  nodesByKey?: ReadonlyMap<string, CatalogNodeRow>
): ResolvedBundleRoleGroup[] {
  const localNodesByKey =
    nodesByKey ?? new Map(bundleNodes.map((n) => [n.node_key, n]));

  const rawGroupMap = new Map<string, ResolvedBundleRoleGroupItem[]>();

  const hasCompiledGroups =
    bundle.concept_groups && Object.keys(bundle.concept_groups).length > 0;

  if (hasCompiledGroups && bundle.concept_groups) {
    for (const [roleKey, rawItems] of Object.entries(bundle.concept_groups)) {
      if (!Array.isArray(rawItems) || rawItems.length === 0) continue;
      const mapped: ResolvedBundleRoleGroupItem[] = rawItems.map(
        (item: BundleConceptGroupItem) => {
          const fullNode = localNodesByKey.get(item.node_key);
          const canonicalPath = fullNode
            ? buildCanonicalNodePath(fullNode)
            : buildCanonicalNodePath({
                bundle_slug: bundle.bundle_slug,
                rel_path: item.relative_path,
                okf_type: item.okf_type || roleKey,
                node_key: item.node_key,
              });
          return {
            node_key: item.node_key,
            title:
              scrubLayer1TextEs(fullNode?.title || item.title) || item.node_key,
            summary: scrubLayer1TextEs(fullNode?.summary || item.summary || ""),
            okf_type: fullNode?.okf_type || item.okf_type || roleKey,
            canonical_path: canonicalPath,
          };
        }
      );
      rawGroupMap.set(roleKey, mapped);
    }
  } else {
    for (const n of bundleNodes) {
      const roleKey = n.okf_type || "Concept";
      const list = rawGroupMap.get(roleKey) || [];
      list.push({
        node_key: n.node_key,
        title: scrubLayer1TextEs(n.title) || n.node_key,
        summary: scrubLayer1TextEs(n.summary || ""),
        okf_type: roleKey,
        canonical_path: buildCanonicalNodePath(n),
      });
      rawGroupMap.set(roleKey, list);
    }
    for (const list of rawGroupMap.values()) {
      list.sort((a, b) => ES_COLLATOR.compare(a.title, b.title));
    }
  }

  const orderedRoleKeys: string[] = [];
  const seenRoles = new Set<string>();

  for (const canonicalRole of CANONICAL_ROLE_GROUP_ORDER) {
    if (rawGroupMap.has(canonicalRole)) {
      orderedRoleKeys.push(canonicalRole);
      seenRoles.add(canonicalRole);
    }
  }

  const extraRoles = Array.from(rawGroupMap.keys())
    .filter((k) => !seenRoles.has(k))
    .sort((a, b) =>
      ES_COLLATOR.compare(bundleRoleHeadingEs(a), bundleRoleHeadingEs(b))
    );

  for (const extra of extraRoles) {
    orderedRoleKeys.push(extra);
  }

  return orderedRoleKeys.map((roleKey) => ({
    roleKey,
    headingEs: bundleRoleHeadingEs(roleKey),
    anchorId: bundleRoleAnchorId(roleKey),
    items: rawGroupMap.get(roleKey) || [],
  }));
}

export interface BundleContextSidebarProps {
  bundle: BundleSummaryRow;
  currentNode: CatalogNodeRow;
  roleGroups: readonly ResolvedBundleRoleGroup[];
  toc: readonly ArticleTocItem[];
  hasBibliography: boolean;
}

const MAX_SIDEBAR_ITEMS_PER_GROUP = 10;

export function BundleContextSidebar({
  bundle,
  currentNode,
  roleGroups,
  toc,
  hasBibliography,
}: BundleContextSidebarProps) {
  const bundleTitle = scrubLayer1TextEs(bundle.title);
  const bundlePath = buildBundlePath(bundle.bundle_slug);

  const renderTocAndSiblings = () => (
    <div className="space-y-3">
      {/* Section Table of Contents */}
      <nav
        aria-label="Tabla de contenidos"
        className="editorial-sheet p-3.5 space-y-2 text-xs"
      >
        <div className="font-bold uppercase tracking-wider text-[10.5px] text-[var(--dm-primary)] pb-1.5 border-b border-[var(--dm-border-subtle)]">
          Contenido del artículo
        </div>
        <ol className="list-none pl-0 m-0 space-y-1">
          <li>
            <a
              href="#resumen-estructurado"
              className="block py-0.5 text-[var(--dm-text-muted)] hover:text-[var(--dm-interactive)] hover:underline break-words"
            >
              Resumen en lenguaje claro
            </a>
          </li>
          {toc.map((item) => (
            <li
              key={item.id}
              className={item.level === 3 ? "pl-3" : ""}
            >
              <a
                href={`#${item.id}`}
                className="block py-0.5 text-[var(--dm-text)] hover:text-[var(--dm-interactive)] hover:underline break-words leading-snug"
              >
                {item.text}
              </a>
            </li>
          ))}
          {hasBibliography && (
            <li>
              <a
                href="#referencias-fuentes"
                className="block py-0.5 text-[var(--dm-text-muted)] hover:text-[var(--dm-interactive)] hover:underline break-words"
              >
                Referencias y fuentes primarias
              </a>
            </li>
          )}
          <li>
            <a
              href="#declaraciones-wikidata"
              className="block py-0.5 font-semibold text-[var(--dm-primary)] hover:text-[var(--dm-interactive)] hover:underline break-words"
            >
              Declaraciones estructuradas (4 cuadros)
            </a>
          </li>
        </ol>
      </nav>

      {/* Compact Sibling Concepts Tree inside Parent Bundle */}
      {roleGroups.length > 0 && (
        <nav
          aria-label="Conceptos hermanos del paquete"
          className="editorial-sheet p-3.5 space-y-2.5 text-xs"
        >
          <div className="flex items-center justify-between gap-1.5 pb-1.5 border-b border-[var(--dm-border-subtle)]">
            <span className="font-bold uppercase tracking-wider text-[10.5px] text-[var(--dm-primary)] inline-flex items-center gap-1">
              <ListTree className="w-3.5 h-3.5 text-[var(--dm-accent)]" aria-hidden="true" />
              <span>En este paquete</span>
            </span>
            <span className="text-[11px] text-[var(--dm-text-muted)] tabular-nums">
              {bundle.concept_count}
            </span>
          </div>

          <div className="space-y-2.5">
            {roleGroups.map((group) => {
              const containsCurrent = group.items.some(
                (i) => i.node_key === currentNode.node_key
              );
              let visibleItems = group.items.slice(0, MAX_SIDEBAR_ITEMS_PER_GROUP);
              if (
                containsCurrent &&
                !visibleItems.some((i) => i.node_key === currentNode.node_key)
              ) {
                const currentEntry = group.items.find(
                  (i) => i.node_key === currentNode.node_key
                );
                if (currentEntry) {
                  visibleItems = [
                    currentEntry,
                    ...group.items.slice(0, MAX_SIDEBAR_ITEMS_PER_GROUP - 1),
                  ];
                }
              }
              const remaining = group.items.length - visibleItems.length;

              return (
                <div key={group.roleKey} className="space-y-1">
                  <div className="text-[11px] font-bold text-[var(--dm-text-muted)] flex items-center justify-between gap-1 tabular-nums">
                    <span className="truncate">{group.headingEs}</span>
                    <span>({group.items.length})</span>
                  </div>
                  <ul className="list-none pl-0 m-0 space-y-0.5">
                    {visibleItems.map((item) => {
                      const isActive = item.node_key === currentNode.node_key;
                      return (
                        <li key={item.node_key}>
                          <Link
                            to={item.canonical_path}
                            aria-current={isActive ? "page" : undefined}
                            className={`block px-2 py-1 rounded-[2px] truncate transition-colors ${
                              isActive
                                ? "bg-[var(--dm-interactive-soft)] text-[var(--dm-primary)] font-bold border-l-2 border-[var(--dm-interactive)]"
                                : "text-[var(--dm-text)] hover:bg-[var(--dm-surface-low)] hover:text-[var(--dm-interactive)]"
                            }`}
                          >
                            {item.title}
                          </Link>
                        </li>
                      );
                    })}
                    {remaining > 0 && (
                      <li>
                        <Link
                          to={`${bundlePath}#${group.anchorId}`}
                          className="block px-2 py-0.5 text-[11px] font-semibold text-[var(--dm-interactive)] hover:underline"
                        >
                          Ver los {group.items.length.toLocaleString("es-BO")} en el paquete →
                        </Link>
                      </li>
                    )}
                  </ul>
                </div>
              );
            })}
          </div>
        </nav>
      )}
    </div>
  );

  return (
    <aside
      aria-label="Contexto del paquete e índice"
      className="min-w-0 lg:sticky lg:top-20 lg:self-start lg:max-h-[calc(100vh-6rem)] lg:overflow-y-auto space-y-3"
    >
      {/* Parent Bundle Contextual Banner */}
      <div className="editorial-sheet p-3.5 space-y-1.5 border-l-2 border-l-[var(--dm-primary)]">
        <div className="editorial-kicker inline-flex items-center gap-1">
          <FolderOpen className="w-3 h-3" aria-hidden="true" />
          <span>Parte del paquete</span>
        </div>
        <Link
          to={bundlePath}
          className="block font-editorial text-sm sm:text-base font-semibold text-[var(--dm-primary)] hover:text-[var(--dm-interactive)] hover:underline leading-snug break-words"
        >
          {bundleTitle}
        </Link>
        {bundle.description && (
          <div className="text-[11px] text-[var(--dm-text-muted)] line-clamp-2 leading-relaxed">
            {scrubLayer1TextEs(bundle.description)}
          </div>
        )}
        <div className="pt-1 text-[11px] text-[var(--dm-text-subtle)] flex items-center justify-between gap-2 tabular-nums">
          <span>{bundle.concept_count} recursos</span>
          <Link
            to={bundlePath}
            className="font-bold text-[var(--dm-interactive)] hover:underline"
          >
            Ver paquete →
          </Link>
        </div>
      </div>

      {/* Mobile collapsible ToC & sibling tree (< 1024px) */}
      <details className="lg:hidden editorial-sheet p-3 text-xs group">
        <summary className="font-bold text-[var(--dm-primary)] cursor-pointer list-none flex items-center justify-between gap-2">
          <span>Índice del artículo y recursos del paquete</span>
          <ChevronDown
            className="w-4 h-4 text-[var(--dm-text-muted)] transition-transform group-open:rotate-180"
            aria-hidden="true"
          />
        </summary>
        <div className="mt-3">{renderTocAndSiblings()}</div>
      </details>

      {/* Desktop always-open sticky ToC & sibling tree (>= 1024px) */}
      <div className="hidden lg:block">{renderTocAndSiblings()}</div>
    </aside>
  );
}
