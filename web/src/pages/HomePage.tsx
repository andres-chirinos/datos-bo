import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import type { CoreCatalogData } from "../lib/catalogClient";
import type { CatalogSearchEngine } from "../lib/searchEngine";
import { describeEntityTypeEs } from "../lib/dataspaceLabels";
import { GovernanceBadges } from "../components/GovernanceBadges";
import { TypesenseSearchBox } from "../components/TypesenseSearchBox";
import { AiQuickConnectBar } from "../components/AiQuickConnectBar";
import { PreprocessedPaperChart } from "../components/PreprocessedPaperChart";
import { LogoStrip, type LogoStripItem } from "../components/LogoStrip";

interface Props {
  catalog: CoreCatalogData;
  searchEngine: CatalogSearchEngine;
}

export function HomePage({ catalog, searchEngine }: Props) {
  const nodesByKey = new Map(catalog.nodes.map((n) => [n.node_key, n]));

  const featuredConcepts = (catalog.config.featured_concept_keys || [])
    .map((k) => nodesByKey.get(k))
    .filter((n): n is NonNullable<typeof n> => n !== undefined && n.okf_type !== "View");

  const resolvedConcepts =
    featuredConcepts.length > 0
      ? featuredConcepts
      : catalog.nodes.filter((n) => n.okf_type === "Dataset").slice(0, 6);

  const featuredViews = (catalog.config.featured_view_keys || [])
    .map((k) => nodesByKey.get(k))
    .filter((n): n is NonNullable<typeof n> => n !== undefined);

  const resolvedViews =
    featuredViews.length > 0
      ? featuredViews
      : catalog.nodes.filter((n) => n.okf_type === "View").slice(0, 3);

  const totalViews = catalog.nodes.filter((n) => n.okf_type === "View").length;

  const supporterItems: LogoStripItem[] = (catalog.config.supporters || []).map((s) => ({
    name: s.name,
    subtitle: s.role,
    logoPath: s.logo_path,
    to: "/acerca",
  }));

  const institutionItems: LogoStripItem[] = (catalog.config.source_institutions || []).map((inst) => ({
    name: inst.name,
    subtitle: inst.full_name || inst.name,
    logoPath: inst.logo_path,
    to: `/buscador?author=${encodeURIComponent(inst.name)}`,
  }));

  return (
    <div className="space-y-12">
      {/* Stitch × OWID Editorial Paper Hero */}
      <section className="owid-paper-sheet px-6 sm:px-10 py-9 sm:py-11">
        <div className="max-w-3xl mx-auto text-center space-y-4">
          <div className="owid-kicker">
            {catalog.config.site_tagline || "Investigación y datos abiertos"}
          </div>
          <h1 className="font-editorial text-4xl sm:text-[2.85rem] leading-[1.12] font-semibold tracking-tight text-[var(--dm-primary)]">
            {catalog.config.site_title}
          </h1>
          <p className="text-sm sm:text-base text-[var(--dm-text-muted)] max-w-2xl mx-auto leading-relaxed">
            {catalog.config.site_subtitle}
          </p>

          <div className="pt-3 max-w-2xl mx-auto">
            <TypesenseSearchBox engine={searchEngine} />
            <AiQuickConnectBar catalog={catalog} />
          </div>
        </div>

        {/* Dual institutional strips below the search bar (clearly separating supporters from source agencies) */}
        {(supporterItems.length > 0 || institutionItems.length > 0) && (
          <div className="mt-8 pt-6 border-t border-[var(--dm-border-subtle)] space-y-5 max-w-4xl mx-auto">
            {supporterItems.length > 0 && (
              <LogoStrip
                label="Con el apoyo y colaboración de"
                items={supporterItems}
                marqueeThreshold={4}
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

        {/* Crisp horizontal editorial ledger */}
        <div className="mt-8 pt-6 border-t border-[var(--dm-border)] grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[var(--dm-border)] max-w-3xl mx-auto text-center">
          <Link to="/fuentes" className="py-2 sm:py-0 px-3 group">
            <div className="font-editorial text-2xl font-semibold text-[var(--dm-primary)] group-hover:text-[var(--dm-interactive)] tabular-nums transition-colors">
              {catalog.bundles.length}
            </div>
            <div className="text-[11px] uppercase tracking-wider font-bold text-[var(--dm-text-muted)] mt-0.5">
              Fuentes
            </div>
          </Link>
          <Link to="/buscador" className="py-2 sm:py-0 px-3 group">
            <div className="font-editorial text-2xl font-semibold text-[var(--dm-primary)] group-hover:text-[var(--dm-interactive)] tabular-nums transition-colors">
              {catalog.nodes.length}
            </div>
            <div className="text-[11px] uppercase tracking-wider font-bold text-[var(--dm-text-muted)] mt-0.5">
              Conceptos
            </div>
          </Link>
          <Link to="/variables" className="py-2 sm:py-0 px-3 group">
            <div className="font-editorial text-2xl font-semibold text-[var(--dm-primary)] group-hover:text-[var(--dm-interactive)] tabular-nums transition-colors">
              {catalog.manifest.tables.catalog_variables.rows}
            </div>
            <div className="text-[11px] uppercase tracking-wider font-bold text-[var(--dm-text-muted)] mt-0.5">
              Variables
            </div>
          </Link>
          <Link to="/explorador" className="py-2 sm:py-0 px-3 group">
            <div className="font-editorial text-2xl font-semibold text-[var(--dm-primary)] group-hover:text-[var(--dm-interactive)] tabular-nums transition-colors">
              {totalViews}
            </div>
            <div className="text-[11px] uppercase tracking-wider font-bold text-[var(--dm-text-muted)] mt-0.5">
              Vistas
            </div>
          </Link>
        </div>
      </section>

      {/* Featured Views — pre-processed OWID paper cards opening in ConceptDetailPage (0 KB WASM) */}
      <section className="space-y-4">
        <div className="flex items-end justify-between gap-4 pb-2 border-b border-[var(--dm-border)]">
          <div>
            <div className="owid-kicker">Gráficas preprocesadas e interactivas</div>
            <h2 className="font-editorial text-2xl font-semibold text-[var(--dm-primary)] mt-0.5">
              Vistas destacadas
            </h2>
          </div>
          <Link
            to="/explorador"
            className="text-xs font-bold uppercase tracking-wider text-[var(--dm-interactive)] hover:text-[var(--dm-primary)] inline-flex items-center gap-1 shrink-0"
          >
            Abrir Explorador <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          {resolvedViews.map((view) => {
            const precomputed = catalog.viewPreviews?.items?.[view.node_key];
            const isCross = Boolean(
              (precomputed?.source_node_keys && precomputed.source_node_keys.length > 1) ||
                view.node_key.includes("cruce_")
            );
            return (
              <Link
                key={view.node_key}
                to={`/concepto/${encodeURIComponent(view.node_key)}`}
                className="group owid-grapher-frame hover:border-[var(--dm-interactive)] transition-colors flex flex-col justify-between overflow-hidden"
              >
                <div className="p-5 pb-3 space-y-1.5">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="uppercase tracking-wider font-bold text-[var(--dm-accent)]">
                      {isCross
                        ? "Cruce multi-dataset"
                        : precomputed?.status === "ready"
                          ? "Datos preprocesados"
                          : "Gráfica interactiva"}
                    </span>
                    <span className="font-mono text-[var(--dm-text-subtle)]">{view.bundle_slug}</span>
                  </div>
                  <h3 className="font-editorial text-lg leading-snug font-semibold text-[var(--dm-primary)] group-hover:text-[var(--dm-interactive)] transition-colors">
                    {view.title}
                  </h3>
                  <p className="text-xs text-[var(--dm-text-muted)] line-clamp-2 leading-relaxed">
                    {view.summary}
                  </p>
                </div>

                <PreprocessedPaperChart preview={precomputed} />

                <div className="px-5 py-2.5 bg-[var(--dm-surface-low)] flex items-center justify-between text-[11px] text-[var(--dm-text-muted)]">
                  <span>Ficha · SQL · Explorador</span>
                  <span className="font-bold text-[var(--dm-interactive)] inline-flex items-center gap-1">
                    Ver ficha <ArrowRight className="w-3 h-3" />
                  </span>
                </div>
              </Link>
            );
          })}
        </div>
      </section>

      {/* Featured Datasets & Classifications — Editorial Index */}
      <section className="space-y-4">
        <div className="flex items-end justify-between gap-4 pb-2 border-b border-[var(--dm-border)]">
          <div>
            <div className="owid-kicker">Fuentes primarias y clasificadores</div>
            <h2 className="font-editorial text-2xl font-semibold text-[var(--dm-primary)] mt-0.5">
              Conceptos destacados
            </h2>
          </div>
          <Link
            to="/buscador"
            className="text-xs font-bold uppercase tracking-wider text-[var(--dm-interactive)] hover:text-[var(--dm-primary)] inline-flex items-center gap-1 shrink-0"
          >
            Ir al Buscador <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {resolvedConcepts.map((node) => {
            const attrs = catalog.attributionsIndex?.by_node?.[node.node_key]?.attributions || [];
            return (
              <Link
                key={node.node_key}
                to={`/concepto/${encodeURIComponent(node.node_key)}`}
                className="group owid-paper-sheet p-5 hover:border-[var(--dm-interactive)] transition-colors flex flex-col justify-between gap-4"
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="uppercase tracking-wider font-bold text-[var(--dm-secondary)]">
                      {describeEntityTypeEs(node.okf_type)}
                    </span>
                    <span className="font-mono text-[var(--dm-text-subtle)] truncate">
                      {node.bundle_slug}
                    </span>
                  </div>
                  <h3 className="font-editorial text-[1.08rem] leading-snug font-semibold text-[var(--dm-primary)] group-hover:text-[var(--dm-interactive)] line-clamp-2 transition-colors">
                    {node.title}
                  </h3>
                  <p className="text-xs text-[var(--dm-text-muted)] line-clamp-2 leading-relaxed">
                    {node.summary}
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
