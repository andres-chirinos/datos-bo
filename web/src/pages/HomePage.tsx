import { useMemo } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, FolderOpen } from "lucide-react";
import type { CoreCatalogData } from "../lib/catalogClient";
import { describeEntityTypeEs, scrubLayer1TextEs } from "../lib/humanLabels";
import { buildBundlePath, buildCanonicalNodePath } from "../lib/routing";
import type { CatalogSearchEngine } from "../lib/searchEngine";
import { DashboardCard, mergeEnvironmentDashboards } from "../components/DashboardCard";
import { GovernanceBadges } from "../components/GovernanceBadges";
import { LogoStrip, type LogoStripItem } from "../components/LogoStrip";
import {
  describeChartKindEs,
  PreprocessedPaperChart,
} from "../components/PreprocessedPaperChart";
import { TypesenseSearchBox } from "../components/TypesenseSearchBox";

interface Props {
  catalog: CoreCatalogData;
  searchEngine: CatalogSearchEngine;
}

const FLAGSHIP_BUNDLE_SLUGS = ["ine-dpa", "bcb-data", "obscd", "censo-2024"];

export function HomePage({ catalog, searchEngine }: Props) {
  const nodesByKey = useMemo(
    () => new Map(catalog.nodes.map((n) => [n.node_key, n])),
    [catalog.nodes]
  );
  const bundlesBySlug = useMemo(
    () => new Map(catalog.bundles.map((b) => [b.bundle_slug, b])),
    [catalog.bundles]
  );
  const knownBundleSlugs = useMemo(
    () =>
      new Set(
        catalog.bundles
          .map((b) => b.bundle_slug)
          .filter((s) => Boolean(s) && s !== "datos-bo-stats")
      ),
    [catalog.bundles]
  );

  const resolvedViews = useMemo(() => {
    const featured = (catalog.config.featured_view_keys || [])
      .map((k) => nodesByKey.get(k))
      .filter((n): n is NonNullable<typeof n> => n !== undefined);
    if (featured.length > 0) return featured;
    return catalog.nodes.filter((n) => n.okf_type === "View").slice(0, 6);
  }, [catalog.config.featured_view_keys, catalog.nodes, nodesByKey]);

  const featuredDashboards = useMemo(() => {
    const all = mergeEnvironmentDashboards(catalog.config, catalog.bundles);
    const federated = all.filter((d) => d.kind === "federated_odkn").slice(0, 4);
    const ecosystem = all.filter((d) => d.kind === "ecosystem").slice(0, 2);
    const combined = [...federated, ...ecosystem];
    return combined.length > 0 ? combined : all.slice(0, 6);
  }, [catalog.bundles, catalog.config]);

  const featuredBundles = useMemo(() => {
    const picked = FLAGSHIP_BUNDLE_SLUGS.map((s) => bundlesBySlug.get(s)).filter(
      (b): b is NonNullable<typeof b> => b !== undefined
    );
    if (picked.length >= 4) return picked.slice(0, 4);
    for (const b of catalog.bundles) {
      if (picked.length >= 4) break;
      if (b.bundle_slug !== "datos-bo-stats" && !picked.some((p) => p.bundle_slug === b.bundle_slug)) {
        picked.push(b);
      }
    }
    return picked;
  }, [bundlesBySlug, catalog.bundles]);

  const resolvedConcepts = useMemo(() => {
    const featured = (catalog.config.featured_concept_keys || [])
      .map((k) => nodesByKey.get(k))
      .filter((n): n is NonNullable<typeof n> => n !== undefined && n.okf_type !== "View");
    if (featured.length > 0) return featured;
    return catalog.nodes.filter((n) => n.okf_type === "Dataset").slice(0, 6);
  }, [catalog.config.featured_concept_keys, catalog.nodes, nodesByKey]);

  const totalViews = useMemo(
    () => catalog.nodes.filter((n) => n.okf_type === "View").length,
    [catalog.nodes]
  );

  const supporterItems: LogoStripItem[] = useMemo(
    () =>
      (catalog.config.supporters || []).map((s) => ({
        name: s.name,
        subtitle: scrubLayer1TextEs(s.role),
        logoPath: s.logo_path,
        to: "/acerca",
      })),
    [catalog.config.supporters]
  );

  const institutionItems: LogoStripItem[] = useMemo(
    () =>
      (catalog.config.source_institutions || []).map((inst) => ({
        name: inst.name,
        subtitle: inst.full_name || inst.name,
        logoPath: inst.logo_path,
        to: `/catalogo?author=${encodeURIComponent(inst.name)}`,
      })),
    [catalog.config.source_institutions]
  );

  return (
    <div className="space-y-10">
      {/* BLOCK 1 — Hero Institucional (full-width, minimalist, strictly free of technical MCP bar) */}
      <section aria-labelledby="hero-heading" className="space-y-5">
        <div className="editorial-sheet px-5 sm:px-8 py-7 sm:py-9 space-y-6">
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
            <div className="space-y-2 min-w-0 flex-1">
              <div className="editorial-kicker">
                {scrubLayer1TextEs(catalog.config.site_tagline) ||
                  "Datos públicos abiertos de Bolivia"}
              </div>
              <h1
                id="hero-heading"
                className="font-editorial text-3xl sm:text-4xl leading-tight font-semibold tracking-tight text-[var(--dm-primary)]"
              >
                {catalog.config.site_title}
              </h1>
              <p className="text-sm sm:text-[15px] text-[var(--dm-text-muted)] max-w-3xl leading-relaxed">
                {scrubLayer1TextEs(catalog.config.site_subtitle)}
              </p>
            </div>

            <div className="w-full lg:w-[460px] xl:w-[540px] shrink-0">
              <TypesenseSearchBox engine={searchEngine} />
            </div>
          </div>

          {(supporterItems.length > 0 || institutionItems.length > 0) && (
            <div className="pt-5 border-t border-[var(--dm-border-subtle)] space-y-4">
              {supporterItems.length > 0 && (
                <LogoStrip
                  label="Con el apoyo y colaboración de"
                  items={supporterItems}
                  marqueeThreshold={4}
                  showLabelWithLogo
                />
              )}
              {institutionItems.length > 0 && (
                <LogoStrip
                  label="Información pública recopilada de instituciones"
                  items={institutionItems}
                  marqueeThreshold={4}
                  showLabelWithLogo
                />
              )}
            </div>
          )}
        </div>

        {/* Unified edge-to-edge white KPI strip divided by vertical hairlines */}
        <dl
          aria-label="Resumen editorial del portal"
          className="editorial-sheet grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[var(--dm-border)]"
        >
          <div className="px-5 py-4 flex flex-col-reverse">
            <dt className="text-[11px] uppercase tracking-wider font-semibold text-[var(--dm-text-muted)] mt-1">
              Paquetes
            </dt>
            <dd className="font-editorial text-2xl sm:text-3xl font-semibold text-[var(--dm-primary)] tabular-nums m-0">
              {catalog.bundles.length}
            </dd>
          </div>
          <div className="px-5 py-4 flex flex-col-reverse">
            <dt className="text-[11px] uppercase tracking-wider font-semibold text-[var(--dm-text-muted)] mt-1">
              Conceptos
            </dt>
            <dd className="font-editorial text-2xl sm:text-3xl font-semibold text-[var(--dm-primary)] tabular-nums m-0">
              {catalog.nodes.length}
            </dd>
          </div>
          <div className="px-5 py-4 flex flex-col-reverse">
            <dt className="text-[11px] uppercase tracking-wider font-semibold text-[var(--dm-text-muted)] mt-1">
              Variables
            </dt>
            <dd className="font-editorial text-2xl sm:text-3xl font-semibold text-[var(--dm-primary)] tabular-nums m-0">
              {catalog.manifest.tables.catalog_variables.rows}
            </dd>
          </div>
          <div className="px-5 py-4 flex flex-col-reverse">
            <dt className="text-[11px] uppercase tracking-wider font-semibold text-[var(--dm-text-muted)] mt-1">
              Gráficas
            </dt>
            <dd className="font-editorial text-2xl sm:text-3xl font-semibold text-[var(--dm-primary)] tabular-nums m-0">
              {totalViews}
            </dd>
          </div>
        </dl>
      </section>

      {/* BLOCK 2 — Gráficas Precalculadas Destacadas (0 KB WASM) */}
      <section aria-labelledby="home-graficas-heading" className="space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-4 pb-2 border-b border-[var(--dm-border)]">
          <h2
            id="home-graficas-heading"
            className="font-editorial text-xl sm:text-2xl font-semibold text-[var(--dm-primary)]"
          >
            Gráficas destacadas
          </h2>
          <Link
            to="/graficas"
            className="text-xs font-semibold text-[var(--dm-primary)] hover:underline inline-flex items-center gap-1 shrink-0"
          >
            Explorar todas las gráficas <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </Link>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {resolvedViews.map((view) => {
            const precomputed = catalog.viewPreviews?.items?.[view.node_key];
            const parentBundleTitle =
              scrubLayer1TextEs(bundlesBySlug.get(view.bundle_slug)?.title) ||
              view.bundle_slug;
            const isCross = Boolean(
              (precomputed?.source_node_keys && precomputed.source_node_keys.length > 1) ||
                view.node_key.includes("cruce_")
            );
            return (
              <Link
                key={view.node_key}
                to={buildCanonicalNodePath(view)}
                className="group editorial-chart-frame hover:border-[var(--dm-primary)] transition-colors flex flex-col justify-between overflow-hidden"
              >
                <div className="p-4 pb-2.5 space-y-1">
                  <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--dm-text-muted)]">
                    <span className="uppercase tracking-wider font-semibold text-[var(--dm-accent)]">
                      {describeChartKindEs(precomputed?.chart_kind, isCross)}
                    </span>
                    <span className="truncate max-w-[180px]">
                      {parentBundleTitle}
                    </span>
                  </div>
                  <h3 className="font-editorial text-base sm:text-lg leading-snug font-semibold text-[var(--dm-primary)] group-hover:underline">
                    {scrubLayer1TextEs(view.title)}
                  </h3>
                  <p className="text-xs text-[var(--dm-text-muted)] line-clamp-2 leading-relaxed">
                    {scrubLayer1TextEs(view.summary)}
                  </p>
                </div>

                <PreprocessedPaperChart preview={precomputed} />

                <div className="px-4 py-2 border-t border-[var(--dm-border-subtle)] bg-[var(--dm-surface-low)] flex items-center justify-between text-[11px] text-[var(--dm-text-muted)]">
                  <span>Gráfico · Mapa · Tabla · Descarga</span>
                  <span className="font-semibold text-[var(--dm-primary)] inline-flex items-center gap-1">
                    Abrir <ArrowRight className="w-3 h-3" aria-hidden="true" />
                  </span>
                </div>
              </Link>
            );
          })}
        </div>
      </section>

      {/* BLOCK 3 — Tableros del Entorno con URL Visible (0 iframes, 0 datos-bo-stats) */}
      <section aria-labelledby="home-tableros-heading" className="space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-4 pb-2 border-b border-[var(--dm-border)]">
          <h2
            id="home-tableros-heading"
            className="font-editorial text-xl sm:text-2xl font-semibold text-[var(--dm-primary)]"
          >
            Tableros del entorno
          </h2>
          <Link
            to="/tableros"
            className="text-xs font-semibold text-[var(--dm-primary)] hover:underline inline-flex items-center gap-1 shrink-0"
          >
            Ver directorio de tableros <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </Link>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {featuredDashboards.map((dash) => (
            <DashboardCard
              key={dash.id}
              item={dash}
              knownBundleSlugs={knownBundleSlugs}
            />
          ))}
        </div>
      </section>

      {/* BLOCK 4 — Paquetes y Conceptos Destacados */}
      <section aria-labelledby="home-paquetes-conceptos-heading" className="space-y-5">
        <div className="flex flex-wrap items-baseline justify-between gap-4 pb-2 border-b border-[var(--dm-border)]">
          <h2
            id="home-paquetes-conceptos-heading"
            className="font-editorial text-xl sm:text-2xl font-semibold text-[var(--dm-primary)]"
          >
            Paquetes y conceptos destacados
          </h2>
          <Link
            to="/catalogo"
            className="text-xs font-semibold text-[var(--dm-primary)] hover:underline inline-flex items-center gap-1 shrink-0"
          >
            Explorar catálogo <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </Link>
        </div>

        {featuredBundles.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {featuredBundles.map((bundle) => (
              <Link
                key={bundle.bundle_slug}
                to={buildBundlePath(bundle.bundle_slug)}
                className="group editorial-sheet p-4 hover:border-[var(--dm-interactive)] transition-colors flex flex-col justify-between gap-3"
              >
                <div className="space-y-1.5">
                  <div className="inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider text-[var(--dm-accent)]">
                    <FolderOpen className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Paquete de datos</span>
                  </div>
                  <h3 className="font-editorial text-base leading-snug font-semibold text-[var(--dm-primary)] group-hover:text-[var(--dm-interactive)] transition-colors">
                    {scrubLayer1TextEs(bundle.title)}
                  </h3>
                  <p className="text-xs text-[var(--dm-text-muted)] line-clamp-2 leading-relaxed">
                    {scrubLayer1TextEs(bundle.description)}
                  </p>
                </div>
                <div className="pt-2.5 border-t border-[var(--dm-border-subtle)] flex items-center justify-between text-[11px] text-[var(--dm-text-muted)] tabular-nums">
                  <span>{bundle.concept_count} conceptos</span>
                  <span>{bundle.variable_count} variables</span>
                </div>
              </Link>
            ))}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {resolvedConcepts.map((node) => {
            const attrs = catalog.attributionsIndex?.by_node?.[node.node_key]?.attributions || [];
            const parentBundleTitle =
              scrubLayer1TextEs(bundlesBySlug.get(node.bundle_slug)?.title) ||
              node.bundle_slug;
            return (
              <Link
                key={node.node_key}
                to={buildCanonicalNodePath(node)}
                className="group editorial-sheet p-4 sm:p-5 hover:border-[var(--dm-interactive)] transition-colors flex flex-col justify-between gap-4"
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="uppercase tracking-wider font-bold text-[var(--dm-secondary)]">
                      {describeEntityTypeEs(node.okf_type)}
                    </span>
                    <span className="text-[var(--dm-text-subtle)] truncate max-w-[165px]">
                      {parentBundleTitle}
                    </span>
                  </div>
                  <h3 className="font-editorial text-[1.08rem] leading-snug font-semibold text-[var(--dm-primary)] group-hover:text-[var(--dm-interactive)] line-clamp-2 transition-colors">
                    {scrubLayer1TextEs(node.title)}
                  </h3>
                  <p className="text-xs text-[var(--dm-text-muted)] line-clamp-2 leading-relaxed">
                    {scrubLayer1TextEs(node.summary)}
                  </p>
                  {attrs.length > 0 && (
                    <div className="flex flex-wrap gap-1 pt-0.5">
                      {attrs.slice(0, 2).map((a) => (
                        <span
                          key={`${a.name}-${a.role}`}
                          className="text-[10.5px] px-1.5 py-0.5 rounded-[2px] bg-[var(--dm-surface-low)] border border-[var(--dm-border-subtle)] text-[var(--dm-text-muted)]"
                        >
                          {a.name}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
                <div className="pt-3 border-t border-[var(--dm-border-subtle)]">
                  <GovernanceBadges
                    accessTier={node.access_tier_hint}
                    accessRights={node.access_rights}
                    trustTier={node.trust_tier}
                    cryptoVerified={node.crypto_verified}
                    effectiveTlp={node.effective_tlp}
                  />
                </div>
              </Link>
            );
          })}
        </div>
      </section>
    </div>
  );
}
