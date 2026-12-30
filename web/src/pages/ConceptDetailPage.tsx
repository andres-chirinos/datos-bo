import { useEffect, useMemo, useState } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import {
  extractOdknLabelAliases,
  loadDocItem,
  loadPreviewItem,
  type CoreCatalogData,
} from "../lib/catalogClient";
import { describeEntityTypeEs, scrubLayer1TextEs } from "../lib/humanLabels";
import {
  prepareArticleMarkdown,
  type ArticleLinkRewriteContext,
} from "../lib/markdownArticle";
import {
  buildBundlePath,
  buildCanonicalNodePath,
  resolveActiveBasename,
  resolvePaqueteRoute,
  stripActiveBasePath,
} from "../lib/routing";
import { buildNodeQualityVolumeLineEs } from "../lib/volumeQuality";
import type { DocItem, PreviewItem } from "../types/catalog";
import { CitationDrawer } from "../components/CitationDrawer";
import {
  BundleContextSidebar,
  resolveOrderedBundleRoleGroups,
} from "../components/concept/BundleContextSidebar";
import { BundleSeriesNavbox } from "../components/concept/BundleSeriesNavbox";
import { ConceptOverviewBox } from "../components/concept/ConceptOverviewBox";
import { ConceptSummaryBox } from "../components/concept/ConceptSummaryBox";
import { ResourceDataPreview } from "../components/concept/ResourceDataPreview";
import { StructuredMetadataBoxes } from "../components/concept/StructuredMetadataBoxes";
import { ConceptArticleBody } from "../components/concept/ConceptArticleBody";

export interface ConceptDetailPageProps {
  catalog: CoreCatalogData;
  initialDoc?: DocItem | null;
}

export function ConceptDetailPage({
  catalog,
  initialDoc = null,
}: ConceptDetailPageProps) {
  const params = useParams();
  const location = useLocation();

  const rawAppPath = stripActiveBasePath(
    location.pathname,
    resolveActiveBasename(location.pathname)
  );

  const nodesByKey = useMemo(
    () => new Map(catalog.nodes.map((n) => [n.node_key, n])),
    [catalog.nodes]
  );

  const resolution = useMemo(
    () =>
      resolvePaqueteRoute({
        bundleSlug: params.bundleSlug || "",
        splat: params["*"] || "",
        rawAppPathname: rawAppPath,
        bundles: catalog.bundles,
        nodes: catalog.nodes,
      }),
    [catalog.bundles, catalog.nodes, params, rawAppPath]
  );

  const matchedNode = resolution.kind === "concept" ? resolution.node : null;
  const matchedBundle =
    resolution.kind === "concept" || resolution.kind === "unknown_concept"
      ? resolution.bundle
      : null;

  const [loadedDocState, setLoadedDocState] = useState<{
    nodeKey: string;
    item: DocItem | null;
  } | null>(null);

  useEffect(() => {
    if (!matchedNode) {
      setLoadedDocState(null);
      return;
    }
    if (initialDoc && initialDoc.node_key === matchedNode.node_key) {
      setLoadedDocState({ nodeKey: matchedNode.node_key, item: initialDoc });
      return;
    }
    let cancelled = false;
    loadDocItem(catalog.manifest, matchedNode)
      .then((loaded) => {
        if (!cancelled) {
          setLoadedDocState({ nodeKey: matchedNode.node_key, item: loaded });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setLoadedDocState({ nodeKey: matchedNode.node_key, item: null });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [catalog.manifest, initialDoc, matchedNode]);

  const [loadedPreviewState, setLoadedPreviewState] = useState<{
    nodeKey: string;
    item: PreviewItem | null;
  } | null>(null);

  useEffect(() => {
    if (!matchedNode || !matchedNode.preview_pack) {
      setLoadedPreviewState(null);
      return;
    }
    let cancelled = false;
    loadPreviewItem(catalog.manifest, matchedNode)
      .then((loaded) => {
        if (!cancelled) {
          setLoadedPreviewState({ nodeKey: matchedNode.node_key, item: loaded });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setLoadedPreviewState({ nodeKey: matchedNode.node_key, item: null });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [catalog.manifest, matchedNode]);

  const activePreview: PreviewItem | null =
    matchedNode && loadedPreviewState?.nodeKey === matchedNode.node_key
      ? loadedPreviewState.item
      : null;

  const activeDoc: DocItem | null = useMemo(() => {
    if (!matchedNode) return null;
    if (loadedDocState?.nodeKey === matchedNode.node_key) {
      return loadedDocState.item;
    }
    if (initialDoc && initialDoc.node_key === matchedNode.node_key) {
      return initialDoc;
    }
    return null;
  }, [initialDoc, loadedDocState, matchedNode]);

  const bundleNodes = useMemo(
    () =>
      matchedBundle
        ? catalog.nodes.filter((n) => n.bundle_slug === matchedBundle.bundle_slug)
        : [],
    [catalog.nodes, matchedBundle]
  );

  const roleGroups = useMemo(
    () =>
      matchedBundle
        ? resolveOrderedBundleRoleGroups(matchedBundle, bundleNodes, nodesByKey)
        : [],
    [bundleNodes, matchedBundle, nodesByKey]
  );

  const linkContext: ArticleLinkRewriteContext = useMemo(
    () => ({
      currentBundleSlug: matchedBundle?.bundle_slug || "",
      currentRelativePath:
        matchedNode?.rel_path ||
        (matchedNode?.concept_id ? `${matchedNode.concept_id}.md` : "index.md"),
      nodesByKey,
      bundleNodes,
      currentBundle: matchedBundle,
      distributions: activeDoc?.distributions,
      federation: catalog.federation,
    }),
    [
      activeDoc?.distributions,
      bundleNodes,
      catalog.federation,
      matchedBundle,
      matchedNode,
      nodesByKey,
    ]
  );

  const preparedArticle = useMemo(
    () =>
      prepareArticleMarkdown(activeDoc?.markdown_body || "", {
        wikiSources: activeDoc?.wiki_meta?.sources,
        linkContext,
      }),
    [activeDoc?.markdown_body, activeDoc?.wiki_meta?.sources, linkContext]
  );

  if (resolution.kind === "unknown_bundle") {
    return (
      <div className="editorial-sheet p-6 sm:p-8 space-y-4 min-w-0 overflow-hidden">
        <div className="editorial-kicker">Paquete no registrado</div>
        <h1 className="font-editorial text-2xl sm:text-3xl font-semibold text-[var(--dm-primary)] min-w-0 break-words [overflow-wrap:anywhere]">
          Paquete de datos no encontrado
        </h1>
        <p className="text-sm text-[var(--dm-text-muted)] max-w-2xl min-w-0 break-words [overflow-wrap:anywhere]">
          El paquete{" "}
          <code
            data-layer="2"
            className="px-1.5 py-0.5 rounded-[2px] bg-[var(--dm-surface-low)] border border-[var(--dm-border-subtle)] font-mono text-xs text-[var(--dm-primary)] break-all [overflow-wrap:anywhere]"
          >
            {resolution.bundleSlug}
          </code>{" "}
          no existe en este catálogo.
        </p>
        <div className="flex flex-wrap items-center gap-3 min-w-0">
          <Link
            to="/catalogo?tab=paquetes"
            className="px-3.5 py-2 rounded-[3px] bg-[var(--dm-primary)] text-white text-xs font-bold max-w-full break-words"
          >
            Ver paquetes disponibles →
          </Link>
          <Link
            to="/"
            className="px-3.5 py-2 rounded-[3px] border border-[var(--dm-border)] bg-white text-xs font-bold text-[var(--dm-primary)] max-w-full break-words"
          >
            Volver al inicio
          </Link>
        </div>
      </div>
    );
  }

  if (!matchedNode || !matchedBundle) {
    const attemptedSubpath =
      resolution.kind === "unknown_concept" ? resolution.attemptedPath : "";
    return (
      <div className="editorial-sheet p-6 sm:p-8 space-y-4 min-w-0 overflow-hidden">
        <div className="editorial-kicker">Concepto no registrado</div>
        <h1 className="font-editorial text-2xl sm:text-3xl font-semibold text-[var(--dm-primary)] min-w-0 break-words [overflow-wrap:anywhere]">
          Concepto no encontrado en{" "}
          {scrubLayer1TextEs(matchedBundle?.title || "")}
        </h1>
        <p className="text-sm text-[var(--dm-text-muted)] max-w-2xl min-w-0 break-words [overflow-wrap:anywhere]">
          {attemptedSubpath ? (
            <>
              No se encontró un artículo documental en la ruta{" "}
              <code
                data-layer="2"
                className="px-1.5 py-0.5 rounded-[2px] bg-[var(--dm-surface-low)] border border-[var(--dm-border-subtle)] font-mono text-xs text-[var(--dm-primary)] break-all [overflow-wrap:anywhere]"
              >
                {attemptedSubpath}
              </code>{" "}
              dentro del paquete.
            </>
          ) : (
            "No se encontró un artículo documental en la ruta solicitada dentro del paquete."
          )}
        </p>
        <div className="flex flex-wrap items-center gap-3 min-w-0">
          {matchedBundle && (
            <Link
              to={buildBundlePath(matchedBundle.bundle_slug)}
              className="px-3.5 py-2 rounded-[3px] bg-[var(--dm-primary)] text-white text-xs font-bold max-w-full break-words"
            >
              Ver paquete {scrubLayer1TextEs(matchedBundle.title)} →
            </Link>
          )}
          <Link
            to="/catalogo"
            className="px-3.5 py-2 rounded-[3px] border border-[var(--dm-border)] bg-white text-xs font-bold text-[var(--dm-primary)] max-w-full break-words"
          >
            Buscar en Catálogo →
          </Link>
        </div>
      </div>
    );
  }

  const byNodeMap = catalog.attributionsIndex?.by_node;
  const nodeAttributions =
    byNodeMap && Object.hasOwn(byNodeMap, matchedNode.node_key)
      ? byNodeMap[matchedNode.node_key]?.attributions || []
      : [];
  const byBundleMap = catalog.attributionsIndex?.by_bundle;
  const bundleAttributions =
    byBundleMap && Object.hasOwn(byBundleMap, matchedBundle.bundle_slug)
      ? byBundleMap[matchedBundle.bundle_slug]
      : [];
  const effectiveAttributions =
    nodeAttributions.length > 0 ? nodeAttributions : bundleAttributions;

  const authors = Array.from(
    new Set(
      effectiveAttributions
        .map((a) => scrubLayer1TextEs(a.name))
        .filter((n) => Boolean(n))
    )
  );

  const cleanTitle = scrubLayer1TextEs(matchedNode.title);
  const rawAliases = extractOdknLabelAliases(
    activeDoc?.wiki_meta?.labels ?? activeDoc?.labels
  );
  const displayAliases = Array.from(
    new Set(
      rawAliases
        .map((al) => scrubLayer1TextEs(al))
        .filter(
          (al) =>
            Boolean(al) && al.toLowerCase() !== cleanTitle.toLowerCase()
        )
    )
  );

  return (
    <div className="space-y-6 min-w-0">
      {/* Breadcrumbs */}
      <nav
        aria-label="Migas de pan"
        className="text-xs text-[var(--dm-text-muted)] flex flex-wrap items-center gap-1.5"
      >
        <Link
          to="/"
          className="hover:text-[var(--dm-interactive)] hover:underline"
        >
          Inicio
        </Link>
        <span aria-hidden="true">›</span>
        <Link
          to="/catalogo"
          className="hover:text-[var(--dm-interactive)] hover:underline"
        >
          Catálogo
        </Link>
        <span aria-hidden="true">›</span>
        <Link
          to={buildBundlePath(matchedBundle.bundle_slug)}
          className="hover:text-[var(--dm-interactive)] hover:underline break-words"
        >
          {scrubLayer1TextEs(matchedBundle.title)}
        </Link>
        <span aria-hidden="true">›</span>
        <span className="font-semibold text-[var(--dm-primary)] break-words">
          {cleanTitle}
        </span>
      </nav>

      {/* 3-Zone Wikipedia Layout: Left Sticky Context & ToC | Center 68ch Article | Right Human Infobox */}
      <div className="grid grid-cols-1 lg:grid-cols-[205px_minmax(0,1fr)_265px] gap-5 items-start min-w-0">
        {/* Zone 1: Left Sticky Context & Section Table of Contents */}
        <BundleContextSidebar
          bundle={matchedBundle}
          currentNode={matchedNode}
          roleGroups={roleGroups}
          toc={preparedArticle.toc}
          hasBibliography={preparedArticle.bibliography.length > 0}
        />

        {/* Zone 2: Center Wikipedia Article + Bottom Bundle Series Navbox */}
        <div className="space-y-4 min-w-0">
          <article className="editorial-sheet p-5 sm:p-6 space-y-5 min-w-0">
            <header className="space-y-2 pb-3.5 border-b border-[var(--dm-border)]">
              <div className="editorial-kicker">
                {describeEntityTypeEs(matchedNode.okf_type)} ·{" "}
                {scrubLayer1TextEs(matchedBundle.title)}
              </div>

              <h1 className="font-editorial text-2xl sm:text-3xl font-semibold text-[var(--dm-primary)] break-words m-0">
                {cleanTitle}
              </h1>

              {displayAliases.length > 0 && (
                <div className="text-xs sm:text-sm text-[var(--dm-text-muted)] leading-relaxed break-words">
                  <span className="font-semibold text-[var(--dm-primary)]">
                    También conocido como:
                  </span>{" "}
                  {displayAliases.join(" · ")}
                </div>
              )}

              {(() => {
                const nLine = buildNodeQualityVolumeLineEs(
                  catalog.volumeQuality?.by_node?.[matchedNode.node_key]
                );
                return nLine ? (
                  <div className="text-xs text-[var(--dm-text-subtle)] tabular-nums">
                    {nLine}
                  </div>
                ) : null;
              })()}
            </header>

            {/* 4-Block Plain-Language Summary (Koesten et al. 2019) */}
            <ConceptOverviewBox
              node={matchedNode}
              bundle={matchedBundle}
              doc={activeDoc}
              attributions={effectiveAttributions}
            />

            {/* Static Sampled Data Preview for Tabular Resources & Datasets (0 KB WASM) */}
            <ResourceDataPreview node={matchedNode} preview={activePreview} />

            {/* Main 68ch Wikipedia Article Body with Full-Width Table Breakout, Rewritten Links & [popover] Footnotes */}
            <ConceptArticleBody
              prepared={preparedArticle}
              linkContext={linkContext}
              showBibliography={true}
              emptyFallbackText={
                scrubLayer1TextEs(matchedNode.summary) || undefined
              }
            />

            {/* FORCE11 Reproducible Scientific Citation Drawer */}
            <div className="pt-4 border-t border-[var(--dm-border-subtle)]">
              <CitationDrawer
                citation={{
                  kind: "concept",
                  title: matchedNode.title,
                  canonicalPath: buildCanonicalNodePath(matchedNode),
                  bundleSlug: matchedBundle.bundle_slug,
                  bundleTitle: matchedBundle.title,
                  nodeKey: matchedNode.node_key,
                  okfType: matchedNode.okf_type,
                  authors,
                  catalogUrl: catalog.config.catalog_url,
                  doiUrl: catalog.config.doi_url,
                  commitSha: matchedBundle.commit_sha,
                  distributions: activeDoc?.distributions,
                  docPackPath: matchedNode.doc_pack,
                  isRestricted: matchedNode.access_rights !== "PUBLIC",
                }}
              />
            </div>
          </article>

          {/* Bottom Wikipedia-Style Bundle Series Navbox */}
          <BundleSeriesNavbox
            bundle={matchedBundle}
            currentNode={matchedNode}
            roleGroups={roleGroups}
          />
        </div>

        {/* Zone 3A: Right-Rail Compact Human Infobox (8–10 rows, 0 Layer-1 jargon) */}
        <ConceptSummaryBox
          node={matchedNode}
          bundle={matchedBundle}
          doc={activeDoc}
          attributions={effectiveAttributions}
        />
      </div>

      {/* Zone 3B: 4 Below-Article Structured Wikidata Statement Boxes (Layer 2, hidden="until-found") */}
      <StructuredMetadataBoxes
        node={matchedNode}
        bundle={matchedBundle}
        doc={activeDoc}
        nodesByKey={nodesByKey}
        attributions={effectiveAttributions}
      />
    </div>
  );
}

export default ConceptDetailPage;
