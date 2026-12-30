import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  ArrowRight,
  ExternalLink,
  FolderOpen,
  GitBranch,
  Search,
} from "lucide-react";
import type { CoreCatalogData } from "../lib/catalogClient";
import {
  describePeriodicityEs,
  describeTerritorialCoverageEs,
  describeTlpEs,
  describeTrustTierEs,
  scrubLayer1TextEs,
} from "../lib/humanLabels";
import {
  prepareArticleMarkdown,
  type ArticleLinkRewriteContext,
} from "../lib/markdownArticle";
import {
  buildBundlePath,
  buildCanonicalNodePath,
  safeDecodeURIComponent,
} from "../lib/routing";
import { foldSpanish } from "../lib/searchEngine";
import { buildBundleQualityVolumeLineEs } from "../lib/volumeQuality";
import type { CatalogNodeRow, ViewPreviewItem } from "../types/catalog";
import { CitationDrawer } from "../components/CitationDrawer";
import {
  DashboardCard,
  cleanGitHubRepoUrl,
  dashboardDedupKey,
  mergeEnvironmentDashboards,
  normalizeDashboardUrl,
} from "../components/DashboardCard";
import { EcosystemUsageStrip } from "../components/EcosystemUsageStrip";
import {
  PreprocessedPaperChart,
  describeChartKindEs,
} from "../components/PreprocessedPaperChart";
import { resolveOrderedBundleRoleGroups } from "../components/concept/BundleContextSidebar";
import { ConceptArticleBody } from "../components/concept/ConceptArticleBody";

export interface BundleDetailPageProps {
  catalog: CoreCatalogData;
}

export function BundleDetailPage({ catalog }: BundleDetailPageProps) {
  const params = useParams();
  const bundleSlug = safeDecodeURIComponent(params.bundleSlug || "");
  const [filterState, setFilterState] = useState<{
    slug: string;
    query: string;
  }>(() => ({
    slug: bundleSlug,
    query: "",
  }));

  useEffect(() => {
    setFilterState((prev) =>
      prev.slug === bundleSlug && prev.query === ""
        ? prev
        : { slug: bundleSlug, query: "" }
    );
  }, [bundleSlug]);

  const directoryFilter =
    filterState.slug === bundleSlug ? filterState.query : "";

  const bundlesBySlug = useMemo(
    () => new Map(catalog.bundles.map((b) => [b.bundle_slug, b])),
    [catalog.bundles]
  );
  const nodesByKey = useMemo(
    () => new Map(catalog.nodes.map((n) => [n.node_key, n])),
    [catalog.nodes]
  );

  const bundle = bundlesBySlug.get(bundleSlug) ?? null;

  const knownBundleSlugs = useMemo(
    () =>
      new Set(
        catalog.bundles
          .map((b) => b.bundle_slug)
          .filter((s) => Boolean(s) && s !== "datos-bo-stats")
      ),
    [catalog.bundles]
  );

  const bundleNodes = useMemo(
    () => catalog.nodes.filter((n) => n.bundle_slug === bundleSlug),
    [bundleSlug, catalog.nodes]
  );

  // Match DashboardCard by bundle_slug first, falling back to normalized dashboard_url dedup key
  // for local summary bundles sharing a federated dashboard (still strictly excluding datos-bo-stats).
  const dashboardItem = useMemo(() => {
    if (!bundle || bundle.bundle_slug === "datos-bo-stats") return null;
    const all = mergeEnvironmentDashboards(catalog.config, catalog.bundles);
    const direct = all.find((d) => d.bundle_slug === bundle.bundle_slug);
    if (direct) return direct;

    const normBundleDash = normalizeDashboardUrl(bundle.dashboard_url);
    if (!normBundleDash) return null;
    const targetKey = dashboardDedupKey(normBundleDash);
    return (
      all.find((d) => dashboardDedupKey(d.dashboard_url) === targetKey) ?? null
    );
  }, [bundle, catalog.bundles, catalog.config]);

  // Match OWID views directly inside this bundle OR federated views whose source_bundle_slugs includes this bundle
  const bundleChartViews = useMemo(() => {
    if (!bundle) return [];
    const slug = bundle.bundle_slug;
    const previewItems = catalog.viewPreviews?.items ?? {};
    const matchedKeys = new Set<string>();
    const results: Array<{
      nodeKey: string;
      viewNode: CatalogNodeRow | null;
      preview: ViewPreviewItem | undefined;
      targetPath: string;
      title: string;
      summary: string;
      hostBundleTitle: string;
      isCross: boolean;
    }> = [];

    const tryAddView = (
      nodeKey: string,
      viewNode: CatalogNodeRow | null,
      preview: ViewPreviewItem | undefined
    ) => {
      if (matchedKeys.has(nodeKey)) return;
      if (preview?.status && preview.status !== "ready") return;
      matchedKeys.add(nodeKey);

      const hostSlug =
        viewNode?.bundle_slug ||
        preview?.bundle_slug ||
        nodeKey.split(":")[0] ||
        slug;
      const hostBundle = bundlesBySlug.get(hostSlug);

      const targetPath = viewNode
        ? buildCanonicalNodePath(viewNode)
        : preview?.view_path
          ? `/paquetes/${encodeURIComponent(hostSlug)}/${preview.view_path.replace(/^\/+/, "")}`
          : `/paquetes/${encodeURIComponent(hostSlug)}`;

      const isCross = Boolean(
        (preview?.source_node_keys && preview.source_node_keys.length > 1) ||
          nodeKey.includes("cruce_")
      );

      results.push({
        nodeKey,
        viewNode,
        preview,
        targetPath,
        title: scrubLayer1TextEs(
          viewNode?.title || preview?.y_title || nodeKey
        ),
        summary: scrubLayer1TextEs(viewNode?.summary || ""),
        hostBundleTitle: scrubLayer1TextEs(hostBundle?.title) || hostSlug,
        isCross,
      });
    };

    for (const n of catalog.nodes) {
      if (n.okf_type !== "View") continue;
      const preview = Object.hasOwn(previewItems, n.node_key)
        ? previewItems[n.node_key]
        : undefined;
      if (
        n.bundle_slug === slug ||
        preview?.bundle_slug === slug ||
        preview?.source_bundle_slugs?.includes(slug)
      ) {
        tryAddView(n.node_key, n, preview);
      }
    }

    for (const [vk, preview] of Object.entries(previewItems)) {
      if (
        preview.bundle_slug === slug ||
        preview.source_bundle_slugs?.includes(slug)
      ) {
        tryAddView(vk, nodesByKey.get(vk) ?? null, preview);
      }
    }

    return results;
  }, [bundle, bundlesBySlug, catalog.nodes, catalog.viewPreviews, nodesByKey]);

  const roleGroups = useMemo(() => {
    if (!bundle) return [];
    return resolveOrderedBundleRoleGroups(bundle, bundleNodes, nodesByKey);
  }, [bundle, bundleNodes, nodesByKey]);

  const filteredRoleGroups = useMemo(() => {
    const q = foldSpanish(directoryFilter.trim());
    if (!q) return roleGroups;
    return roleGroups
      .map((g) => ({
        ...g,
        items: g.items.filter(
          (it) =>
            foldSpanish(it.title).includes(q) ||
            foldSpanish(it.summary).includes(q) ||
            foldSpanish(it.node_key).includes(q)
        ),
      }))
      .filter((g) => g.items.length > 0);
  }, [directoryFilter, roleGroups]);

  const linkContext: ArticleLinkRewriteContext = useMemo(
    () => ({
      currentBundleSlug: bundle?.bundle_slug || bundleSlug,
      currentRelativePath: "index.md",
      nodesByKey,
      bundleNodes,
      currentBundle: bundle,
      federation: catalog.federation,
    }),
    [bundle, bundleNodes, bundleSlug, catalog.federation, nodesByKey]
  );

  const preparedOverview = useMemo(
    () =>
      prepareArticleMarkdown(bundle?.overview_markdown || "", {
        linkContext,
      }),
    [bundle?.overview_markdown, linkContext]
  );

  if (!bundle) {
    return (
      <div className="editorial-sheet p-6 sm:p-8 space-y-4 min-w-0 overflow-hidden">
        <div className="editorial-kicker">Paquete no registrado</div>
        <h1 className="font-editorial text-2xl sm:text-3xl font-semibold text-[var(--dm-primary)] min-w-0 break-words [overflow-wrap:anywhere]">
          Paquete de datos no encontrado
        </h1>
        <p className="text-sm text-[var(--dm-text-muted)] max-w-2xl min-w-0 break-words [overflow-wrap:anywhere]">
          El identificador{" "}
          <code
            data-layer="2"
            className="px-1.5 py-0.5 rounded-[2px] bg-[var(--dm-surface-low)] border border-[var(--dm-border-subtle)] font-mono text-xs text-[var(--dm-primary)] break-all [overflow-wrap:anywhere]"
          >
            {bundleSlug}
          </code>{" "}
          no corresponde a ningún paquete activo en el catálogo.
        </p>
        <div className="flex flex-wrap items-center gap-3 min-w-0">
          <Link
            to="/catalogo?tab=paquetes"
            className="px-3.5 py-2 rounded-[3px] bg-[var(--dm-primary)] text-white text-xs font-bold max-w-full break-words"
          >
            Ver directorio de paquetes →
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

  const isExpandedTarget = Boolean(bundle.expanded_bundle_slug);
  const siblingSlug =
    bundle.expanded_bundle_slug || bundle.related_bundle_slug || null;
  const siblingBundle = siblingSlug
    ? bundlesBySlug.get(siblingSlug) ?? null
    : null;

  const byBundleMap = catalog.attributionsIndex?.by_bundle;
  const bundleAttributions =
    byBundleMap && Object.hasOwn(byBundleMap, bundle.bundle_slug)
      ? byBundleMap[bundle.bundle_slug]
      : [];
  const authors = Array.from(
    new Set(
      bundleAttributions
        .map((a) => scrubLayer1TextEs(a.name))
        .filter((n) => Boolean(n))
    )
  );
  const institutionLabel =
    authors.length > 0 ? authors.slice(0, 2).join(" · ") : "Portal Datos Bolivia";

  // Derive temporal span & primary periodicity across bundle nodes
  const temporalStarts = bundleNodes
    .map((n) => n.temporal_start)
    .filter((t): t is string => Boolean(t))
    .sort();
  const temporalEnds = bundleNodes
    .map((n) => n.temporal_end)
    .filter((t): t is string => Boolean(t))
    .sort();

  const temporalCoverageEs =
    temporalStarts.length > 0 && temporalEnds.length > 0
      ? temporalStarts[0] === temporalEnds[temporalEnds.length - 1]
        ? temporalStarts[0]
        : `${temporalStarts[0]} – ${temporalEnds[temporalEnds.length - 1]}`
      : temporalStarts.length > 0
        ? `Desde ${temporalStarts[0]}`
        : "Serie vigente en catálogo";

  const firstPeriodicityNode = bundleNodes.find((n) => Boolean(n.periodicity));
  const periodicityEs = firstPeriodicityNode?.periodicity
    ? describePeriodicityEs(firstPeriodicityNode.periodicity)
    : "Actualización continua";

  // Human Spanish territorial coverage (never raw bbox!)
  const nodeTerritorialLabels = bundleNodes.map((n) =>
    describeTerritorialCoverageEs(n)
  );
  const territorialCoverageEs =
    dashboardItem?.coverage && dashboardItem.coverage !== "Bolivia"
      ? scrubLayer1TextEs(dashboardItem.coverage)
      : nodeTerritorialLabels.find((l) => /339|municip/i.test(l)) ||
        nodeTerritorialLabels.find((l) => /9 departamentos/i.test(l)) ||
        nodeTerritorialLabels.find((l) => /La Paz|regional|subnacional/i.test(l)) ||
        "Nacional · Bolivia";

  const diffusionLabelEs = describeTlpEs(bundle.exported_tlp_ceiling);
  const cleanLicense = bundle.license ? scrubLayer1TextEs(bundle.license) : "";
  const licenseLabelEs = cleanLicense
    ? `${diffusionLabelEs} (${cleanLicense})`
    : `${diffusionLabelEs} (según entidad origen)`;

  const hasCryptoSigned =
    (bundle.signed_count ?? 0) > 0 ||
    bundleNodes.some((n) => n.crypto_verified);
  const trustLabelEs = describeTrustTierEs(
    bundle.min_trust_applied,
    hasCryptoSigned
  ).label;

  const isExternalFederated = Boolean(
    catalog.federation?.active_external?.some(
      (e) => e.id === bundle.bundle_slug
    )
  );

  const cleanRepoUrl = cleanGitHubRepoUrl(bundle.repo_url);
  const shortCommitSha = bundle.commit_sha ? bundle.commit_sha.slice(0, 7) : null;
  const totalNodeCount = bundle.concept_count || bundleNodes.length;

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
          to="/catalogo?tab=paquetes"
          className="hover:text-[var(--dm-interactive)] hover:underline"
        >
          Catálogo
        </Link>
        <span aria-hidden="true">›</span>
        <span className="font-semibold text-[var(--dm-primary)] break-words">
          {scrubLayer1TextEs(bundle.title)}
        </span>
      </nav>

      {/* Bundle Institutional Header */}
      <header className="editorial-sheet p-5 sm:p-8 space-y-4 min-w-0">
        <div className="editorial-kicker inline-flex items-center gap-1.5">
          <FolderOpen className="w-3.5 h-3.5" aria-hidden="true" />
          <span>
            {isExternalFederated
              ? "Paquete federado verificado"
              : "Paquete de datos institucional"}
          </span>
        </div>

        <h1 className="font-editorial text-3xl sm:text-4xl font-semibold text-[var(--dm-primary)] break-words">
          {scrubLayer1TextEs(bundle.title)}
        </h1>

        <p className="text-sm sm:text-base text-[var(--dm-text-muted)] max-w-3xl leading-relaxed break-words">
          {scrubLayer1TextEs(bundle.description)}
        </p>

        {/* Bidirectional Sibling Cross-Link Banner (local summary <-> expanded federated repo) */}
        {siblingBundle && (
          <div className="rounded-[3px] border border-[#bfd1f7] bg-[var(--dm-interactive-soft)] px-3.5 py-2.5 text-xs flex flex-wrap items-center justify-between gap-2">
            <span className="text-[var(--dm-primary)] break-words">
              {isExpandedTarget
                ? "Versión ampliada disponible en paquete federado completo: "
                : "Resumen curado relacionado en el portal: "}
              <strong>{scrubLayer1TextEs(siblingBundle.title)}</strong>
            </span>
            <Link
              to={buildBundlePath(siblingBundle.bundle_slug)}
              className="font-bold text-[var(--dm-interactive)] hover:underline inline-flex items-center gap-1 shrink-0"
            >
              <span>
                {isExpandedTarget
                  ? "Abrir paquete federado completo"
                  : "Abrir paquete resumen relacionado"}
              </span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </Link>
          </div>
        )}

        <div className="pt-3 border-t border-[var(--dm-border-subtle)] flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-[var(--dm-text-muted)] tabular-nums">
          <span>
            <strong className="text-[var(--dm-primary)]">
              {totalNodeCount.toLocaleString("es-BO")}
            </strong>{" "}
            recursos y conceptos
          </span>
          <span>
            <strong className="text-[var(--dm-primary)]">
              {bundle.variable_count.toLocaleString("es-BO")}
            </strong>{" "}
            variables
          </span>
          {bundleChartViews.length > 0 && (
            <span>
              <strong className="text-[var(--dm-primary)]">
                {bundleChartViews.length.toLocaleString("es-BO")}
              </strong>{" "}
              gráficas precalculadas
            </span>
          )}
          <span>
            Cobertura:{" "}
            <strong className="text-[var(--dm-primary)]">
              {territorialCoverageEs}
            </strong>
          </span>
          {(() => {
            const bLine = buildBundleQualityVolumeLineEs(
              catalog.volumeQuality?.by_bundle?.[bundle.bundle_slug]
            );
            return bLine ? (
              <span className="text-[var(--dm-text-subtle)]">{bLine}</span>
            ) : null;
          })()}
        </div>

        <CitationDrawer
          citation={{
            kind: "bundle",
            title: bundle.title,
            canonicalPath: buildBundlePath(bundle.bundle_slug),
            bundleSlug: bundle.bundle_slug,
            bundleTitle: bundle.title,
            authors,
            catalogUrl: catalog.config.catalog_url,
            doiUrl: catalog.config.doi_url,
            commitSha: bundle.commit_sha,
            license: bundle.license,
            primaryDatasetNodeKey: bundleNodes.find(
              (n) => n.okf_type === "Dataset"
            )?.node_key,
          }}
        />
      </header>

      {/* Dedicated Ecosystem Usage Dashboard inside /paquetes/datos-bo-stats */}
      {bundle.bundle_slug === "datos-bo-stats" && catalog.usageMetrics && (
        <div className="space-y-4">
          <EcosystemUsageStrip usage={catalog.usageMetrics} showChart hideLink />

          {catalog.usageMetrics.daily_series &&
            catalog.usageMetrics.daily_series.length > 0 && (
              <section className="editorial-sheet overflow-hidden">
                <div className="px-5 py-3.5 border-b border-[var(--dm-border)] flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-base font-semibold text-[var(--dm-text)] m-0">
                    Serie diaria de descargas y actividad
                  </h2>
                  <span className="text-xs text-[var(--dm-text-muted)] tabular-nums">
                    {catalog.usageMetrics.daily_series.length} cortes diarios
                  </span>
                </div>
                <div className="overflow-x-auto max-h-72 overflow-y-auto">
                  <table className="w-full text-xs border-collapse tabular-nums">
                    <thead>
                      <tr className="bg-[var(--dm-surface-low)] border-b border-[var(--dm-border)]">
                        <th className="text-left px-4 py-2 font-semibold text-[var(--dm-text)]">
                          Fecha
                        </th>
                        <th className="text-right px-4 py-2 font-semibold text-[var(--dm-text)]">
                          Descargas PyPI
                        </th>
                        <th className="text-right px-4 py-2 font-semibold text-[var(--dm-text)]">
                          Vistas GitHub
                        </th>
                        <th className="text-right px-4 py-2 font-semibold text-[var(--dm-text)]">
                          Clones GitHub
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--dm-border-subtle)]">
                      {[...catalog.usageMetrics.daily_series]
                        .reverse()
                        .map((pt) => (
                          <tr
                            key={pt.date}
                            className="hover:bg-[var(--dm-surface-low)]"
                          >
                            <td className="px-4 py-2 font-mono text-[var(--dm-primary)]">
                              {pt.date}
                            </td>
                            <td className="px-4 py-2 text-right text-[var(--dm-text)]">
                              {pt.pypi_downloads.toLocaleString("es-BO")}
                            </td>
                            <td className="px-4 py-2 text-right text-[var(--dm-text-muted)]">
                              {pt.github_views.toLocaleString("es-BO")}
                            </td>
                            <td className="px-4 py-2 text-right text-[var(--dm-text-muted)]">
                              {pt.github_clones.toLocaleString("es-BO")}
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}
        </div>
      )}

      {/* Main Overview Narrative (<bundle>/index.md) + Right-Rail Institutional Infobox */}
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_310px] gap-6 items-start min-w-0">
        <article className="editorial-sheet p-5 sm:p-7 space-y-4 min-w-0">
          <div className="pb-2 border-b border-[var(--dm-border)]">
            <div className="editorial-kicker">Documentación general</div>
            <h2 className="font-editorial text-xl font-semibold text-[var(--dm-primary)] mt-0.5 mb-0">
              Descripción y narrativa del paquete
            </h2>
          </div>

          <ConceptArticleBody
            prepared={preparedOverview}
            linkContext={linkContext}
            showBibliography={preparedOverview.bibliography.length > 0}
            emptyFallbackText={scrubLayer1TextEs(bundle.description)}
          />
        </article>

        {/* Right-Rail Bundle Institutional Infobox */}
        <aside
          aria-label="Ficha institucional del paquete"
          className="editorial-sheet @container p-4 sm:p-5 space-y-3 text-xs min-w-0"
        >
          <div className="pb-2 border-b border-[var(--dm-border)] space-y-0.5">
            <div className="editorial-kicker">Metadatos del paquete</div>
            <h2 className="font-editorial text-base font-semibold text-[var(--dm-primary)] m-0">
              Ficha institucional
            </h2>
          </div>

          <dl className="divide-y divide-[var(--dm-border-subtle)] m-0 tabular-nums">
            <div className="py-2 flex flex-col @[230px]:flex-row @[230px]:justify-between gap-1 @[230px]:gap-2">
              <dt className="text-[var(--dm-text-muted)] shrink-0">
                Instancia de
              </dt>
              <dd className="font-semibold text-[var(--dm-primary)] @[230px]:text-right m-0">
                {isExternalFederated
                  ? "Paquete federado"
                  : "Paquete institucional"}
              </dd>
            </div>

            <div className="py-2 flex flex-col @[230px]:flex-row @[230px]:justify-between gap-1 @[230px]:gap-2">
              <dt className="text-[var(--dm-text-muted)] shrink-0">
                Institución fuente
              </dt>
              <dd className="font-medium text-[var(--dm-text)] @[230px]:text-right m-0 break-words">
                {institutionLabel}
              </dd>
            </div>

            <div className="py-2 flex flex-col @[230px]:flex-row @[230px]:justify-between gap-1 @[230px]:gap-2">
              <dt className="text-[var(--dm-text-muted)] shrink-0">
                Cobertura temporal
              </dt>
              <dd className="font-medium text-[var(--dm-text)] @[230px]:text-right m-0">
                {temporalCoverageEs}
              </dd>
            </div>

            <div className="py-2 flex flex-col @[230px]:flex-row @[230px]:justify-between gap-1 @[230px]:gap-2">
              <dt className="text-[var(--dm-text-muted)] shrink-0">
                Periodicidad
              </dt>
              <dd className="font-medium text-[var(--dm-text)] @[230px]:text-right m-0">
                {periodicityEs}
              </dd>
            </div>

            <div className="py-2 flex flex-col @[230px]:flex-row @[230px]:justify-between gap-1 @[230px]:gap-2">
              <dt className="text-[var(--dm-text-muted)] shrink-0">
                Cobertura territorial
              </dt>
              <dd className="font-medium text-[var(--dm-text)] @[230px]:text-right m-0 break-words">
                {territorialCoverageEs}
              </dd>
            </div>

            <div className="py-2 flex flex-col @[230px]:flex-row @[230px]:justify-between gap-1 @[230px]:gap-2">
              <dt className="text-[var(--dm-text-muted)] shrink-0">
                Recursos del paquete
              </dt>
              <dd className="font-medium text-[var(--dm-text)] @[230px]:text-right m-0">
                {totalNodeCount.toLocaleString("es-BO")} conceptos ·{" "}
                {bundle.variable_count.toLocaleString("es-BO")} variables
              </dd>
            </div>

            <div className="py-2 flex flex-col @[230px]:flex-row @[230px]:justify-between gap-1 @[230px]:gap-2">
              <dt className="text-[var(--dm-text-muted)] shrink-0">Licencia</dt>
              <dd className="font-medium text-[var(--dm-text)] @[230px]:text-right m-0 break-words">
                {licenseLabelEs}
              </dd>
            </div>

            <div className="py-2 flex flex-col @[230px]:flex-row @[230px]:justify-between gap-1 @[230px]:gap-2">
              <dt className="text-[var(--dm-text-muted)] shrink-0">
                Estado de verificación
              </dt>
              <dd className="font-semibold text-[var(--dm-success)] @[230px]:text-right m-0">
                {trustLabelEs}
              </dd>
            </div>

            {cleanRepoUrl && (
              <div className="py-2 flex flex-col gap-1 min-w-0">
                <dt className="text-[var(--dm-text-muted)]">
                  Repositorio fuente
                </dt>
                <dd className="m-0 flex flex-wrap items-center justify-between gap-1.5 min-w-0">
                  <a
                    href={cleanRepoUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-semibold text-[var(--dm-interactive)] hover:underline inline-flex items-center gap-1 break-all"
                  >
                    <span>GitHub</span>
                    <ExternalLink
                      className="w-3 h-3 shrink-0"
                      aria-hidden="true"
                    />
                  </a>
                  {shortCommitSha && (
                    <span className="px-1.5 py-0.5 rounded-[2px] border border-[var(--dm-border)] bg-[var(--dm-surface-low)] font-mono text-[11px] text-[var(--dm-primary)] inline-flex items-center gap-1">
                      <GitBranch className="w-3 h-3" aria-hidden="true" />
                      <span>{shortCommitSha}</span>
                    </span>
                  )}
                </dd>
              </div>
            )}

            {siblingBundle && (
              <div className="py-2 flex flex-col gap-1 min-w-0">
                <dt className="text-[var(--dm-text-muted)]">
                  {isExpandedTarget
                    ? "Paquete federado ampliado"
                    : "Paquete resumen vinculado"}
                </dt>
                <dd className="m-0">
                  <Link
                    to={buildBundlePath(siblingBundle.bundle_slug)}
                    className="font-semibold text-[var(--dm-interactive)] hover:underline break-words"
                  >
                    {scrubLayer1TextEs(siblingBundle.title)} →
                  </Link>
                </dd>
              </div>
            )}
          </dl>
        </aside>
      </div>

      {/* Environment Dashboard Card (cleanly omitted when null / UI-less like datos-bo-stats) */}
      {dashboardItem && (
        <section
          aria-labelledby="bundle-dashboard-heading"
          className="space-y-3 min-w-0"
        >
          <div className="pb-1.5 border-b border-[var(--dm-border)]">
            <div className="editorial-kicker">Observatorio vivo con URL pública</div>
            <h2
              id="bundle-dashboard-heading"
              className="font-editorial text-xl font-semibold text-[var(--dm-primary)] mt-0.5 mb-0"
            >
              Tablero del entorno asociado
            </h2>
          </div>
          <div className="max-w-2xl">
            <DashboardCard
              item={dashboardItem}
              knownBundleSlugs={knownBundleSlugs}
            />
          </div>
        </section>
      )}

      {/* Precalculated OWID Charts of This Bundle (cleanly omitted when 0 views) */}
      {bundleChartViews.length > 0 && (
        <section
          aria-labelledby="bundle-owid-views-heading"
          className="space-y-4 min-w-0"
        >
          <div className="flex flex-wrap items-end justify-between gap-3 pb-1.5 border-b border-[var(--dm-border)]">
            <div>
              <div className="editorial-kicker">
                Visualizaciones interactivas precalculadas
              </div>
              <h2
                id="bundle-owid-views-heading"
                className="font-editorial text-xl font-semibold text-[var(--dm-primary)] mt-0.5 mb-0 tabular-nums"
              >
                Gráficas del paquete ({bundleChartViews.length})
              </h2>
            </div>
            <Link
              to="/graficas"
              className="text-xs font-bold text-[var(--dm-interactive)] hover:underline inline-flex items-center gap-1"
            >
              <span>Ver todas las gráficas</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </Link>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {bundleChartViews.map((item) => (
              <Link
                key={item.nodeKey}
                to={item.targetPath}
                className="group editorial-chart-frame hover:border-[var(--dm-interactive)] transition-colors flex flex-col justify-between overflow-hidden min-w-0"
              >
                <div className="p-4 sm:p-5 pb-3 space-y-1.5 min-w-0">
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="uppercase tracking-wider font-bold text-[var(--dm-accent)]">
                      {describeChartKindEs(
                        item.preview?.chart_kind,
                        item.isCross
                      )}
                    </span>
                    <span className="text-[var(--dm-text-subtle)] truncate max-w-[160px]">
                      {item.hostBundleTitle}
                    </span>
                  </div>
                  <h3 className="font-editorial text-lg leading-snug font-semibold text-[var(--dm-primary)] group-hover:text-[var(--dm-interactive)] transition-colors break-words">
                    {item.title}
                  </h3>
                  {item.summary && (
                    <p className="text-xs text-[var(--dm-text-muted)] line-clamp-2 leading-relaxed m-0">
                      {item.summary}
                    </p>
                  )}
                </div>

                <PreprocessedPaperChart preview={item.preview} />

                <div className="px-4 sm:px-5 py-2.5 bg-[var(--dm-surface-low)] flex items-center justify-between text-[11px] text-[var(--dm-text-muted)]">
                  <span>Gráfico · Mapa · Tabla · Descarga</span>
                  <span className="font-bold text-[var(--dm-interactive)] inline-flex items-center gap-1">
                    <span>Abrir gráfica</span>
                    <ArrowRight className="w-3 h-3" aria-hidden="true" />
                  </span>
                </div>
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* Role-Grouped Concept Directory */}
      <section
        aria-labelledby="bundle-concept-directory-heading"
        className="space-y-4 min-w-0"
      >
        <div className="flex flex-wrap items-end justify-between gap-3 pb-1.5 border-b border-[var(--dm-border)]">
          <div>
            <div className="editorial-kicker">Estructura semántica por rol</div>
            <h2
              id="bundle-concept-directory-heading"
              className="font-editorial text-xl font-semibold text-[var(--dm-primary)] mt-0.5 mb-0 tabular-nums"
            >
              Árbol de conceptos y recursos del paquete (
              {totalNodeCount.toLocaleString("es-BO")})
            </h2>
          </div>

          {totalNodeCount > 16 && (
            <div className="relative w-full sm:w-72">
              <Search
                className="w-3.5 h-3.5 text-[var(--dm-text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                value={directoryFilter}
                onChange={(e) =>
                  setFilterState({ slug: bundleSlug, query: e.target.value })
                }
                aria-label="Filtrar recursos dentro del paquete"
                placeholder="Filtrar conceptos de este paquete…"
                className="w-full pl-8 pr-3 py-1.5 rounded-[3px] border border-[var(--dm-border)] bg-white text-xs text-[var(--dm-text)] focus:outline-none focus:border-[var(--dm-interactive)]"
              />
            </div>
          )}
        </div>

        {/* Role quick-jump pills */}
        {roleGroups.length > 1 && !directoryFilter.trim() && (
          <div className="flex flex-wrap items-center gap-2 text-xs tabular-nums">
            {roleGroups.map((group) => (
              <a
                key={`pill-${group.roleKey}`}
                href={`#${group.anchorId}`}
                className="px-2.5 py-1 rounded-[2px] border border-[var(--dm-border)] bg-white hover:border-[var(--dm-interactive)] text-[var(--dm-primary)] font-semibold transition-colors"
              >
                {group.headingEs} ({group.items.length.toLocaleString("es-BO")})
              </a>
            ))}
          </div>
        )}

        {filteredRoleGroups.length === 0 ? (
          <div className="editorial-sheet p-5 text-xs text-[var(--dm-text-muted)] flex flex-wrap items-center justify-between gap-2">
            <span>
              No hay recursos en este paquete que coincidan con el filtro
              ingresado.
            </span>
            <button
              type="button"
              onClick={() => setFilterState({ slug: bundleSlug, query: "" })}
              className="px-2.5 py-1 rounded-[2px] border border-[var(--dm-border)] bg-[var(--dm-surface-low)] font-bold text-[var(--dm-primary)] cursor-pointer"
            >
              Restablecer filtro
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            {filteredRoleGroups.map((group) => (
              <div
                key={group.roleKey}
                id={group.anchorId}
                style={
                  group.items.length > 24
                    ? {
                        contentVisibility: "auto",
                        containIntrinsicSize: "auto 320px",
                      }
                    : undefined
                }
                className="editorial-sheet p-4 sm:p-5 space-y-3 min-w-0"
              >
                <h3 className="font-editorial text-base sm:text-lg font-semibold text-[var(--dm-primary)] tabular-nums m-0">
                  {group.headingEs} ({group.items.length.toLocaleString("es-BO")})
                </h3>
                <ul className="divide-y divide-[var(--dm-border-subtle)] list-none pl-0 m-0">
                  {group.items.map((item) => (
                    <li
                      key={item.node_key}
                      className="py-2 flex items-center justify-between gap-3 text-xs sm:text-sm min-w-0"
                    >
                      <div className="min-w-0">
                        <Link
                          to={item.canonical_path}
                          className="font-semibold text-[var(--dm-primary)] hover:text-[var(--dm-interactive)] hover:underline block truncate"
                        >
                          {item.title}
                        </Link>
                        {item.summary && (
                          <p className="text-xs text-[var(--dm-text-muted)] line-clamp-1 m-0">
                            {item.summary}
                          </p>
                        )}
                      </div>
                      <Link
                        to={item.canonical_path}
                        className="text-xs font-bold text-[var(--dm-interactive)] hover:underline shrink-0"
                      >
                        Abrir →
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

export default BundleDetailPage;
