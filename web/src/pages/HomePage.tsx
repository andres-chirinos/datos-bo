import { Link } from "react-router-dom";
import { ArrowRight, BarChart3, Boxes, FileText, Layers, Sparkles } from "lucide-react";
import type { CoreCatalogData } from "../lib/catalogClient";
import type { CatalogSearchEngine } from "../lib/searchEngine";
import { describeEntityTypeEs } from "../lib/dataspaceLabels";
import { GovernanceBadges } from "../components/GovernanceBadges";
import { TypesenseSearchBox } from "../components/TypesenseSearchBox";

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

  return (
    <div className="space-y-12">
      {/* Editorial Civic Hero modeled on Stitch "Andean Civic Open Data" */}
      <section className="pt-4 pb-8 border-b border-[var(--dm-border)]">
        <div className="max-w-3xl mx-auto text-center space-y-4">
          <span className="inline-block text-xs font-semibold uppercase tracking-widest text-[var(--dm-secondary)]">
            {catalog.config.site_tagline || "Catálogo abierto de Bolivia"}
          </span>
          <h1 className="font-editorial text-4xl sm:text-5xl font-semibold tracking-tight text-[var(--dm-primary)]">
            {catalog.config.site_title}
          </h1>
          <p className="text-sm sm:text-base text-[var(--dm-text-muted)] max-w-2xl mx-auto leading-relaxed">
            {catalog.config.site_subtitle}
          </p>

          <div className="pt-3 max-w-2xl mx-auto">
            <TypesenseSearchBox engine={searchEngine} />
          </div>
        </div>

        <div className="mt-10 grid grid-cols-2 sm:grid-cols-4 gap-3 max-w-4xl mx-auto">
          <Link
            to="/nodos"
            className="rounded-xl border border-[var(--dm-border)] bg-white p-4 hover:border-[var(--dm-accent)] transition-colors"
          >
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <Boxes className="w-4 h-4 text-[var(--dm-secondary)]" />
              Nodos
            </div>
            <div className="mt-1 text-2xl font-bold text-[var(--dm-primary)]">
              {catalog.bundles.length}
            </div>
          </Link>
          <Link
            to="/explorar"
            className="rounded-xl border border-[var(--dm-border)] bg-white p-4 hover:border-[var(--dm-accent)] transition-colors"
          >
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <FileText className="w-4 h-4 text-[var(--dm-secondary)]" />
              Conceptos
            </div>
            <div className="mt-1 text-2xl font-bold text-[var(--dm-primary)]">
              {catalog.nodes.length}
            </div>
          </Link>
          <Link
            to="/variables"
            className="rounded-xl border border-[var(--dm-border)] bg-white p-4 hover:border-[var(--dm-accent)] transition-colors"
          >
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <Layers className="w-4 h-4 text-[var(--dm-secondary)]" />
              Variables
            </div>
            <div className="mt-1 text-2xl font-bold text-[var(--dm-primary)]">
              {catalog.manifest.tables.catalog_variables.rows}
            </div>
          </Link>
          <Link
            to="/vistas"
            className="rounded-xl border border-[var(--dm-border)] bg-white p-4 hover:border-[var(--dm-accent)] transition-colors"
          >
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <BarChart3 className="w-4 h-4 text-[var(--dm-secondary)]" />
              Vistas
            </div>
            <div className="mt-1 text-2xl font-bold text-[var(--dm-primary)]">{totalViews}</div>
          </Link>
        </div>
      </section>

      <section className="space-y-4">
        <div className="flex items-end justify-between gap-4">
          <div>
            <h2 className="font-editorial text-2xl font-semibold text-[var(--dm-primary)] flex items-center gap-2">
              <Sparkles className="w-5 h-5 text-[var(--dm-accent)]" />
              Conceptos destacados
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Datasets públicos y clasificaciones de referencia verificados en el catálogo compilado.
            </p>
          </div>
          <Link
            to="/explorar"
            className="text-xs font-medium text-[var(--dm-accent)] hover:text-[var(--dm-primary)] inline-flex items-center gap-1"
          >
            Explorar todo <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {resolvedConcepts.map((node) => (
            <Link
              key={node.node_key}
              to={`/concepto/${encodeURIComponent(node.node_key)}`}
              className="group rounded-xl border border-[var(--dm-border)] bg-white p-5 hover:border-[var(--dm-accent)] hover:shadow-sm transition-all flex flex-col justify-between gap-3"
            >
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="px-2.5 py-0.5 rounded-full bg-[var(--dm-neutral)] border border-blue-100 text-[var(--dm-primary)] font-medium">
                    {describeEntityTypeEs(node.okf_type)}
                  </span>
                  <span className="font-mono text-slate-400 truncate">{node.bundle_slug}</span>
                </div>
                <h3 className="font-semibold text-[var(--dm-primary)] group-hover:text-[var(--dm-accent)] line-clamp-2">
                  {node.title}
                </h3>
                <p className="text-xs text-slate-600 line-clamp-2 leading-relaxed">{node.summary}</p>
              </div>
              <GovernanceBadges
                accessTier={node.access_tier_hint}
                accessRights={node.access_rights}
                trustTier={node.trust_tier}
                cryptoVerified={node.crypto_verified}
                effectiveTlp={node.effective_tlp}
              />
            </Link>
          ))}
        </div>
      </section>

      <section className="space-y-4">
        <div className="flex items-end justify-between gap-4">
          <div>
            <h2 className="font-editorial text-2xl font-semibold text-[var(--dm-primary)] flex items-center gap-2">
              <BarChart3 className="w-5 h-5 text-[var(--dm-accent)]" />
              Vistas destacadas
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Consultas SQL, gráficas Vega-Lite y mapas ejecutables en navegador bajo demanda.
            </p>
          </div>
          <Link
            to="/vistas"
            className="text-xs font-medium text-[var(--dm-accent)] hover:text-[var(--dm-primary)] inline-flex items-center gap-1"
          >
            Abrir constructor <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {resolvedViews.map((view) => (
            <Link
              key={view.node_key}
              to={`/vistas?view=${encodeURIComponent(view.node_key)}`}
              className="group rounded-xl border border-blue-200/70 bg-gradient-to-b from-white to-[var(--dm-neutral)] p-5 hover:border-[var(--dm-accent)] hover:shadow-sm transition-all flex flex-col justify-between gap-3"
            >
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="px-2.5 py-0.5 rounded-full bg-[var(--dm-primary)] text-white font-medium">
                    Vista
                  </span>
                  <span className="font-mono text-slate-400">{view.bundle_slug}</span>
                </div>
                <h3 className="font-semibold text-[var(--dm-primary)] group-hover:text-[var(--dm-accent)]">
                  {view.title}
                </h3>
                <p className="text-xs text-slate-600 line-clamp-3 leading-relaxed">{view.summary}</p>
              </div>
              <span className="text-xs font-semibold text-[var(--dm-accent)] inline-flex items-center gap-1">
                Abrir en Vistas <ArrowRight className="w-3.5 h-3.5" />
              </span>
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}
