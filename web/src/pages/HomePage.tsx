import { useMemo } from "react";
import { Link } from "react-router-dom";
import {
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  BookOpen,
  ExternalLink,
  FolderOpen,
  Globe,
  MapPin,
} from "lucide-react";
import { publicDiscoveryUrl, type CoreCatalogData } from "../lib/catalogClient";
import { describeEntityTypeEs, scrubLayer1TextEs } from "../lib/humanLabels";
import { buildBundlePath, buildCanonicalNodePath } from "../lib/routing";
import type { CatalogSearchEngine } from "../lib/searchEngine";
import {
  buildBundleQualityVolumeLineEs,
  buildNodeQualityVolumeLineEs,
  formatCompactNumberEs,
  formatDataVolumeEs,
} from "../lib/volumeQuality";
import {
  formatVisibleDashboardUrl,
  mergeEnvironmentDashboards,
  normalizeDashboardUrl,
} from "../components/DashboardCard";
import { EcosystemUsageStrip } from "../components/EcosystemUsageStrip";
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

const ENTRY_BLOCKS: Array<{
  title: string;
  description: string;
  to: string;
  hash?: boolean;
  icon: typeof BookOpen;
  tags: Array<{ label: string; to: string; hash?: boolean }>;
}> = [
  {
    title: "Temas",
    description: "Catálogo completo por área temática e institución",
    to: "/catalogo",
    icon: BookOpen,
    tags: [
      { label: "Inflación mensual", to: "/catalogo?q=Inflaci%C3%B3n%20mensual" },
      { label: "Seguridad ciudadana", to: "/catalogo?q=Seguridad%20ciudadana" },
    ],
  },
  {
    title: "Territorios",
    description: "9 departamentos y 343 municipios armonizados",
    to: "/paquetes/ine-dpa",
    icon: MapPin,
    tags: [
      { label: "Población por departamento", to: "/catalogo?q=Poblaci%C3%B3n%20por%20departamento" },
      { label: "Municipio de La Paz", to: "/catalogo?q=Municipio%20de%20La%20Paz" },
    ],
  },
  {
    title: "Gráficas",
    description: "Series históricas y mapas precalculados",
    to: "#home-graficas-heading",
    hash: true,
    icon: BarChart3,
    tags: [
      { label: "Series históricas", to: "#home-graficas-heading", hash: true },
      { label: "Mapas departamentales", to: "#home-graficas-heading", hash: true },
    ],
  },
  {
    title: "Tableros",
    description: "Observatorios y portales públicos del entorno",
    to: "#home-tableros-heading",
    hash: true,
    icon: ExternalLink,
    tags: [
      { label: "Observatorios públicos", to: "#home-tableros-heading", hash: true },
      { label: "Portales federados", to: "#home-tableros-heading", hash: true },
    ],
  },
];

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
      if (
        b.bundle_slug !== "datos-bo-stats" &&
        !picked.some((p) => p.bundle_slug === b.bundle_slug)
      ) {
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

  const volumeTotals = catalog.volumeQuality?.totals;
  const totalRowsLabel = formatCompactNumberEs(volumeTotals?.effective_rows);
  const totalBytesLabel = formatDataVolumeEs(volumeTotals?.byte_size);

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
    <div className="space-y-12">
      {/* BLOCK 1 — Hero Institucional & Búsqueda Centrada (full-width, strictly free of technical MCP bar) */}
      <section aria-labelledby="hero-heading" className="space-y-6">
        <div className="editorial-sheet px-5 sm:px-9 py-8 sm:py-11 space-y-7">
          <div className="max-w-3xl mx-auto text-center space-y-3">
            <div className="inline-flex items-center justify-center gap-2.5">
              <img
                src={publicDiscoveryUrl("logos/datos-bolivia.jpg")}
                alt="Logo Datos Bolivia"
                width={44}
                height={44}
                className="w-11 h-11 rounded-[4px] object-cover border border-[var(--dm-border)]"
              />
              <div className="editorial-kicker">
                {scrubLayer1TextEs(catalog.config.site_tagline) ||
                  "Datos públicos abiertos de Bolivia"}
              </div>
            </div>
            <h1
              id="hero-heading"
              className="font-editorial text-3xl sm:text-5xl leading-tight font-semibold tracking-tight text-[var(--dm-primary)]"
            >
              {catalog.config.site_title}
            </h1>
            <p className="text-sm sm:text-base text-[var(--dm-text-muted)] max-w-2xl mx-auto leading-relaxed">
              {scrubLayer1TextEs(catalog.config.site_subtitle)}
            </p>
          </div>

          <div className="max-w-2xl mx-auto w-full">
            <TypesenseSearchBox engine={searchEngine} />
          </div>

          {/* Direct entry blocks with tags inside each block: Temas, Territorios, Gráficas, Tableros */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 pt-1">
            {ENTRY_BLOCKS.map((entry) => {
              const Icon = entry.icon;
              const headerInner = (
                <div className="flex items-start gap-2.5">
                  <Icon
                    className="w-4 h-4 text-[var(--dm-primary)] shrink-0 mt-0.5"
                    aria-hidden="true"
                  />
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-[var(--dm-text)] group-hover:text-[var(--dm-primary)] transition-colors">
                      {entry.title}
                    </div>
                    <p className="text-xs text-[var(--dm-text-muted)] leading-snug mt-0.5 m-0">
                      {entry.description}
                    </p>
                  </div>
                </div>
              );
              return (
                <div
                  key={entry.title}
                  className="group rounded-[4px] border border-[var(--dm-border)] bg-[var(--dm-surface-low)] hover:bg-white hover:border-[var(--dm-primary)] p-4 transition-colors flex flex-col justify-between gap-3"
                >
                  {entry.hash ? (
                    <a href={entry.to} className="block focus:outline-none">
                      {headerInner}
                    </a>
                  ) : (
                    <Link to={entry.to} className="block focus:outline-none">
                      {headerInner}
                    </Link>
                  )}

                  <div className="flex flex-wrap gap-1.5 pt-2 border-t border-[var(--dm-border-subtle)]">
                    {entry.tags.map((tag) =>
                      tag.hash ? (
                        <a
                          key={tag.label}
                          href={tag.to}
                          className="px-2 py-0.5 rounded-[3px] bg-white border border-[var(--dm-border)] hover:border-[var(--dm-primary)] text-[11px] text-[var(--dm-primary)] transition-colors"
                        >
                          {tag.label}
                        </a>
                      ) : (
                        <Link
                          key={tag.label}
                          to={tag.to}
                          className="px-2 py-0.5 rounded-[3px] bg-white border border-[var(--dm-border)] hover:border-[var(--dm-primary)] text-[11px] text-[var(--dm-primary)] transition-colors"
                        >
                          {tag.label}
                        </Link>
                      )
                    )}
                  </div>
                </div>
              );
            })}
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

        {/* Unified edge-to-edge white KPI strip including Registros / Volumen */}
        <dl
          aria-label="Resumen editorial del portal"
          className="editorial-sheet grid grid-cols-2 sm:grid-cols-5 divide-y sm:divide-y-0 sm:divide-x divide-[var(--dm-border)]"
        >
          <div className="px-5 py-4 flex flex-col-reverse">
            <dt className="text-xs text-[var(--dm-text-muted)] mt-1">Paquetes</dt>
            <dd className="text-2xl sm:text-3xl font-semibold text-[var(--dm-primary)] tabular-nums m-0">
              {catalog.bundles.length}
            </dd>
          </div>
          <div className="px-5 py-4 flex flex-col-reverse">
            <dt className="text-xs text-[var(--dm-text-muted)] mt-1">Conceptos</dt>
            <dd className="text-2xl sm:text-3xl font-semibold text-[var(--dm-primary)] tabular-nums m-0">
              {catalog.nodes.length.toLocaleString("es-BO")}
            </dd>
          </div>
          <div className="px-5 py-4 flex flex-col-reverse">
            <dt className="text-xs text-[var(--dm-text-muted)] mt-1">Variables</dt>
            <dd className="text-2xl sm:text-3xl font-semibold text-[var(--dm-primary)] tabular-nums m-0">
              {catalog.manifest.tables.catalog_variables.rows.toLocaleString("es-BO")}
            </dd>
          </div>
          <div className="px-5 py-4 flex flex-col-reverse">
            <dt className="text-xs text-[var(--dm-text-muted)] mt-1">Gráficas</dt>
            <dd className="text-2xl sm:text-3xl font-semibold text-[var(--dm-primary)] tabular-nums m-0">
              {totalViews}
            </dd>
          </div>
          <div className="px-5 py-4 flex flex-col-reverse col-span-2 sm:col-span-1">
            <dt className="text-xs text-[var(--dm-text-muted)] mt-1">
              {totalBytesLabel ? `Registros · ${totalBytesLabel}` : "Registros verificados"}
            </dt>
            <dd className="text-2xl sm:text-3xl font-semibold text-[var(--dm-primary)] tabular-nums m-0">
              {totalRowsLabel || "—"}
            </dd>
          </div>
        </dl>

        {/* Compact ecosystem usage & adoption metrics (datos-bo-stats) */}
        <EcosystemUsageStrip usage={catalog.usageMetrics} compact asDiv />
      </section>

      {/* BLOCK 2 — Gráficas Precalculadas Destacadas (0 KB WASM) */}
      <section aria-labelledby="home-graficas-heading" className="space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-4 pb-2 border-b border-[var(--dm-border)]">
          <h2
            id="home-graficas-heading"
            className="text-xl sm:text-2xl font-semibold text-[var(--dm-text)]"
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

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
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
                    <span className="uppercase tracking-wider font-semibold text-[var(--dm-primary)]">
                      {describeChartKindEs(precomputed?.chart_kind, isCross)}
                    </span>
                    <span className="truncate max-w-[180px]">{parentBundleTitle}</span>
                  </div>
                  <h3 className="text-base leading-snug font-semibold text-[var(--dm-text)] group-hover:text-[var(--dm-primary)] transition-colors">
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

      {/* BLOCK 3 — Tableros del Entorno: enlaces directos sencillos sin ruido de etiquetas */}
      <section aria-labelledby="home-tableros-heading" className="space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-4 pb-2 border-b border-[var(--dm-border)]">
          <h2
            id="home-tableros-heading"
            className="text-xl sm:text-2xl font-semibold text-[var(--dm-text)]"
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

        <div className="editorial-sheet divide-y divide-[var(--dm-border-subtle)]">
          {featuredDashboards.map((dash) => {
            const normUrl = normalizeDashboardUrl(dash.dashboard_url) || dash.dashboard_url;
            const visibleUrl = formatVisibleDashboardUrl(normUrl);
            const rawSlug = typeof dash.bundle_slug === "string" ? dash.bundle_slug.trim() : "";
            const validBundleSlug =
              rawSlug && rawSlug !== "null" && knownBundleSlugs.has(rawSlug) ? rawSlug : null;
            const isExternalOnly = dash.kind === "ecosystem";
            return (
              <div
                key={dash.id}
                className="px-5 py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 hover:bg-[var(--dm-surface-low)] transition-colors"
              >
                <div className="space-y-1 min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                    <h3 className="text-base font-semibold text-[var(--dm-text)] m-0">
                      {scrubLayer1TextEs(dash.title)}
                    </h3>
                    {isExternalOnly && (
                      <span className="text-[11px] font-medium text-[var(--dm-text-subtle)]">
                        Solo externo
                      </span>
                    )}
                  </div>
                  {dash.description && (
                    <p className="text-xs text-[var(--dm-text-muted)] line-clamp-1 leading-relaxed m-0">
                      {scrubLayer1TextEs(dash.description)}
                    </p>
                  )}
                  <a
                    href={normUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 font-mono text-xs text-[var(--dm-primary)] hover:underline break-all"
                  >
                    <Globe className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>{visibleUrl}</span>
                  </a>
                </div>

                <div className="flex flex-wrap items-center gap-3 shrink-0 text-xs">
                  {validBundleSlug && (
                    <Link
                      to={buildBundlePath(validBundleSlug)}
                      className="text-[var(--dm-text-muted)] hover:text-[var(--dm-primary)] font-medium transition-colors"
                    >
                      Paquete de datos →
                    </Link>
                  )}
                  <a
                    href={normUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-[3px] border border-[var(--dm-border)] bg-white hover:border-[var(--dm-primary)] text-[var(--dm-primary)] font-semibold transition-colors"
                  >
                    <span>Abrir tablero</span>
                    <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </a>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* BLOCK 4 — Paquetes y Conceptos Destacados */}
      <section aria-labelledby="home-paquetes-conceptos-heading" className="space-y-5">
        <div className="flex flex-wrap items-baseline justify-between gap-4 pb-2 border-b border-[var(--dm-border)]">
          <h2
            id="home-paquetes-conceptos-heading"
            className="text-xl sm:text-2xl font-semibold text-[var(--dm-text)]"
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
            {featuredBundles.map((bundle) => {
              const bVol = catalog.volumeQuality?.by_bundle?.[bundle.bundle_slug];
              const volLine = buildBundleQualityVolumeLineEs(bVol);
              return (
                <Link
                  key={bundle.bundle_slug}
                  to={buildBundlePath(bundle.bundle_slug)}
                  className="group editorial-sheet p-4 hover:border-[var(--dm-primary)] transition-colors flex flex-col justify-between gap-3"
                >
                  <div className="space-y-1.5">
                    <div className="inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider text-[var(--dm-primary)]">
                      <FolderOpen className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Paquete de datos</span>
                    </div>
                    <h3 className="text-base leading-snug font-semibold text-[var(--dm-text)] group-hover:text-[var(--dm-primary)] transition-colors">
                      {scrubLayer1TextEs(bundle.title)}
                    </h3>
                    <p className="text-xs text-[var(--dm-text-muted)] line-clamp-2 leading-relaxed">
                      {scrubLayer1TextEs(bundle.description)}
                    </p>
                  </div>
                  <div className="pt-2.5 border-t border-[var(--dm-border-subtle)] space-y-1 text-[11px] text-[var(--dm-text-muted)] tabular-nums">
                    <div className="flex items-center justify-between">
                      <span>{bundle.concept_count} conceptos</span>
                      <span>{bundle.variable_count} variables</span>
                    </div>
                    {volLine && (
                      <div className="text-[11px] text-[var(--dm-text-subtle)] truncate">
                        {volLine}
                      </div>
                    )}
                  </div>
                </Link>
              );
            })}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {resolvedConcepts.map((node) => {
            const parentBundleTitle =
              scrubLayer1TextEs(bundlesBySlug.get(node.bundle_slug)?.title) ||
              node.bundle_slug;
            const nVol = catalog.volumeQuality?.by_node?.[node.node_key];
            const qualLine = buildNodeQualityVolumeLineEs(nVol);
            return (
              <Link
                key={node.node_key}
                to={buildCanonicalNodePath(node)}
                className="group editorial-sheet p-4 sm:p-5 hover:border-[var(--dm-primary)] transition-colors flex flex-col justify-between gap-3"
              >
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="uppercase tracking-wider font-semibold text-[var(--dm-primary)]">
                      {describeEntityTypeEs(node.okf_type)}
                    </span>
                    <span className="text-[var(--dm-text-subtle)] truncate max-w-[180px]">
                      {parentBundleTitle}
                    </span>
                  </div>
                  <h3 className="text-base leading-snug font-semibold text-[var(--dm-text)] group-hover:text-[var(--dm-primary)] line-clamp-2 transition-colors">
                    {scrubLayer1TextEs(node.title)}
                  </h3>
                  <p className="text-xs text-[var(--dm-text-muted)] line-clamp-2 leading-relaxed">
                    {scrubLayer1TextEs(node.summary)}
                  </p>
                </div>
                <div className="pt-2.5 border-t border-[var(--dm-border-subtle)] text-[11px] text-[var(--dm-text-subtle)] tabular-nums truncate">
                  {qualLine || parentBundleTitle}
                </div>
              </Link>
            );
          })}
        </div>
      </section>
    </div>
  );
}
