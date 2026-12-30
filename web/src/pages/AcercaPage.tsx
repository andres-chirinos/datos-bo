import { Link } from "react-router-dom";
import { publicDiscoveryUrl, type CoreCatalogData } from "../lib/catalogClient";
import { scrubLayer1TextEs } from "../lib/humanLabels";
import { isSafeHttpUrl } from "../lib/urlSafety";
import { AiQuickConnectBar } from "../components/AiQuickConnectBar";
import { CitationDrawer } from "../components/CitationDrawer";
import { EcosystemUsageStrip } from "../components/EcosystemUsageStrip";

interface AcercaPageProps {
  catalog: CoreCatalogData;
}

const PILLARS = [
  {
    kicker: "01 · Memoria institucional verificable",
    title: "Trazabilidad y fichas de datos verificables",
    description:
      "Cada conjunto de datos documenta su institución de origen, diccionario de variables, cobertura temporal y verificación estructural con conteos observados, separando la narrativa editorial de la evidencia comprobable.",
  },
  {
    kicker: "02 · Interoperabilidad territorial",
    title: "Cruces territoriales e institucionales armonizados",
    description:
      "En lugar de hojas aisladas difíciles de combinar, las variables se enlazan a clasificadores oficiales como departamentos, municipios e instituciones públicas para habilitar comparaciones reproducibles.",
  },
  {
    kicker: "03 · Sostenibilidad sin servidores propietarios",
    title: "Publicación 100 % estática y auditable",
    description:
      "Todo el portal se distribuye como archivos públicos estáticos con gráficas precalculadas de carga instantánea y un Laboratorio SQL opcional en el portal o desde Python sin bases de datos cerradas.",
  },
  {
    kicker: "04 · Bien público replicable",
    title: "Licencia abierta Apache-2.0",
    description:
      "Universidades, municipios, observatorios y equipos periodísticos pueden clonar el repositorio, adaptar su configuración institucional y publicar su propio portal federado de datos abiertos.",
  },
];

export function AcercaPage({ catalog }: AcercaPageProps) {
  const supporters = catalog.config.supporters ?? [];
  const sourceInstitutions = catalog.config.source_institutions ?? [];
  const repoUrl = (
    catalog.config.repository_url || "https://github.com/andres-chirinos/datos-bo"
  )
    .replace(/\.git\/?$/i, "")
    .replace(/\/+$/, "");
  const primaryCommitSha =
    catalog.bundles.find((b) => b.commit_sha)?.commit_sha ||
    catalog.manifest.tables.catalog_nodes.sha256.slice(0, 40);

  return (
    <div className="space-y-8">
      {/* Header & Live Portal Ledger */}
      <header className="editorial-sheet p-5 sm:p-9 space-y-5">
        <div className="space-y-3 max-w-3xl">
          <p className="editorial-kicker">Misión institucional y transparencia</p>
          <h1 className="font-editorial text-3xl sm:text-4xl font-semibold text-[var(--dm-primary)] tracking-tight">
            Acerca
          </h1>
          <p className="text-sm sm:text-base text-[var(--dm-text-muted)] leading-relaxed">
            <strong>{catalog.config.site_title}</strong> reúne, documenta y articula
            paquetes de datos públicos abiertos sobre Bolivia con gráficas precalculadas,
            tableros del entorno con dirección web visible y artículos enciclopédicos por
            concepto. Nuestro propósito es que investigadores, periodistas, estudiantes e
            instituciones encuentren qué datos existen, quién los produce y cómo citarlos
            o cruzarlos con rigor.
          </p>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-4 border-t border-[var(--dm-border-subtle)]">
          {[
            { label: "Paquetes catalogados", value: catalog.bundles.length, to: "/catalogo?tab=paquetes" },
            { label: "Conceptos y gráficas", value: catalog.nodes.length, to: "/catalogo" },
            {
              label: "Variables documentadas",
              value: catalog.manifest.tables.catalog_variables.rows,
              to: "/catalogo?tab=variables",
            },
            {
              label: "Relaciones verificadas",
              value: catalog.manifest.tables.catalog_edges.rows,
              to: "/catalogo?tab=cruces",
            },
          ].map((stat) => (
            <Link
              key={stat.label}
              to={stat.to}
              className="rounded-[3px] bg-[var(--dm-surface-low)] border border-[var(--dm-border)] hover:border-[var(--dm-interactive)] p-3.5 transition-colors block"
            >
              <div className="font-editorial text-2xl font-semibold text-[var(--dm-primary)] tabular-nums">
                {stat.value}
              </div>
              <div className="text-xs text-[var(--dm-text-muted)] mt-0.5">{stat.label}</div>
            </Link>
          ))}
        </div>
      </header>

      {/* Usage & Adoption Metrics (datos-bo-stats) */}
      <EcosystemUsageStrip usage={catalog.usageMetrics} showChart />

      {/* 4 Institutional Pillars */}
      <section className="space-y-4">
        <div className="space-y-1">
          <p className="editorial-kicker">Principios editoriales y científicos</p>
          <h2 className="font-editorial text-2xl font-semibold text-[var(--dm-primary)]">
            Pilares de esta infraestructura pública
          </h2>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {PILLARS.map((pillar) => (
            <article key={pillar.title} className="editorial-sheet p-5 sm:p-6 space-y-2">
              <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--dm-accent)]">
                {pillar.kicker}
              </p>
              <h3 className="font-editorial text-lg font-semibold text-[var(--dm-primary)]">
                {pillar.title}
              </h3>
              <p className="text-sm text-[var(--dm-text-muted)] leading-relaxed">
                {pillar.description}
              </p>
            </article>
          ))}
        </div>
      </section>

      {/* Supporters & Source Public Institutions */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="editorial-sheet p-5 sm:p-6 space-y-4">
          <p className="editorial-kicker">Colaboración académica</p>
          <h2 className="font-editorial text-xl font-semibold text-[var(--dm-primary)]">
            Con el apoyo y colaboración de
          </h2>
          {supporters.length === 0 ? (
            <p className="text-sm text-[var(--dm-text-muted)]">
              Colaboradores institucionales registrados en la configuración del portal.
            </p>
          ) : (
            <div className="space-y-3">
              {supporters.map((sup) => (
                <div
                  key={sup.name}
                  className="rounded-[3px] border border-[var(--dm-border)] bg-[var(--dm-surface-low)] p-4 flex flex-col sm:flex-row sm:items-center gap-4"
                >
                  {sup.logo_path ? (
                    <img
                      src={publicDiscoveryUrl(sup.logo_path)}
                      alt={sup.name}
                      height={40}
                      className="h-10 w-auto max-w-[160px] object-contain shrink-0"
                    />
                  ) : (
                    <span className="text-base font-bold text-[var(--dm-primary)] shrink-0">
                      {sup.name}
                    </span>
                  )}
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-[var(--dm-primary)]">
                        {sup.name}
                      </span>
                      {sup.role && (
                        <span className="text-[11px] px-2 py-0.5 rounded-[2px] bg-white border border-[var(--dm-border)] text-[var(--dm-text-muted)]">
                          {scrubLayer1TextEs(sup.role)}
                        </span>
                      )}
                    </div>
                    {sup.description && (
                      <p className="text-xs text-[var(--dm-text-muted)] leading-relaxed">
                        {scrubLayer1TextEs(sup.description)}
                      </p>
                    )}
                    {sup.url && isSafeHttpUrl(sup.url) && (
                      <a
                        href={sup.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-block text-xs font-bold text-[var(--dm-interactive)] hover:underline pt-0.5"
                      >
                        Visitar sitio institucional ↗
                      </a>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="editorial-sheet p-5 sm:p-6 space-y-4">
          <p className="editorial-kicker">Cobertura institucional</p>
          <h2 className="font-editorial text-xl font-semibold text-[var(--dm-primary)]">
            Información pública recopilada de instituciones
          </h2>
          <p className="text-xs text-[var(--dm-text-muted)] leading-relaxed">
            Las instituciones listadas son fuentes primarias de información pública
            documentadas en el catálogo. Selecciona cualquiera para explorar sus conjuntos
            de datos y gráficas verificadas.
          </p>
          <div className="flex flex-wrap gap-2">
            {sourceInstitutions.map((inst) => (
              <Link
                key={inst.name}
                to={`/catalogo?author=${encodeURIComponent(inst.name)}`}
                title={inst.full_name || inst.name}
                className="inline-flex items-center gap-2 px-3 py-1.5 rounded-[2px] border border-[var(--dm-border)] bg-white hover:border-[var(--dm-interactive)] hover:text-[var(--dm-interactive)] text-xs font-semibold text-[var(--dm-primary)] transition-colors"
              >
                {inst.logo_path && (
                  <img
                    src={publicDiscoveryUrl(inst.logo_path)}
                    alt={inst.full_name || inst.name}
                    height={20}
                    className="h-5 w-auto max-w-[64px] object-contain"
                    loading="lazy"
                  />
                )}
                <span>{inst.name}</span>
              </Link>
            ))}
          </div>
        </div>
      </section>

      {/* Relocated AI / Reproducible Tools Quick-Connect Section */}
      <section id="conectar-ia" className="editorial-sheet p-5 sm:p-6 space-y-3">
        <div className="space-y-1">
          <p className="editorial-kicker">Herramientas avanzadas e inteligencia artificial</p>
          <h2 className="font-editorial text-xl font-semibold text-[var(--dm-primary)]">
            Consultas reproducibles, Python y asistentes conectados
          </h2>
          <p className="text-xs sm:text-sm text-[var(--dm-text-muted)] max-w-3xl leading-relaxed">
            Además de la exploración visual sin descargas pesadas, puedes abrir el
            Laboratorio SQL interactivo bajo demanda, instalar la biblioteca{" "}
            <code className="font-mono text-xs">datos-bo</code> en Python o conectar
            asistentes mediante índices públicos estáticos.
          </p>
        </div>

        <AiQuickConnectBar catalog={catalog} />

        <div className="flex flex-wrap items-center gap-2.5 pt-2">
          <Link
            to="/laboratorio"
            className="px-3.5 py-2 rounded-[3px] bg-[var(--dm-primary)] hover:bg-[var(--dm-primary-hover)] text-white text-xs font-bold transition-colors"
          >
            Cruzar en Laboratorio SQL →
          </Link>
          <Link
            to="/documentacion"
            className="px-3.5 py-2 rounded-[3px] border border-[var(--dm-border)] bg-white hover:border-[var(--dm-interactive)] text-xs font-bold text-[var(--dm-primary)] hover:text-[var(--dm-interactive)] transition-colors"
          >
            Documentación y biblioteca Python →
          </Link>
          {isSafeHttpUrl(repoUrl) && (
            <a
              href={repoUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="px-3.5 py-2 rounded-[3px] border border-[var(--dm-border)] bg-[var(--dm-surface-low)] hover:border-[var(--dm-interactive)] text-xs font-bold text-[var(--dm-primary)] transition-colors"
            >
              Repositorio en GitHub ↗
            </a>
          )}
        </div>
      </section>

      {/* FORCE11 Portal Citation */}
      <section className="editorial-sheet p-5 sm:p-6 space-y-3">
        <div className="space-y-1">
          <p className="editorial-kicker">Citación académica y periodística (FORCE11)</p>
          <h2 className="font-editorial text-xl font-semibold text-[var(--dm-primary)]">
            Cómo citar {catalog.config.site_title}
          </h2>
          <p className="text-xs text-[var(--dm-text-muted)]">
            Copia la referencia formal en formato APA (español), BibTeX o CSL-JSON con
            identificador DOI permanente y huella criptográfica de compilación.
          </p>
        </div>

        <CitationDrawer
          defaultOpen
          citation={{
            kind: "bundle",
            title: `${catalog.config.site_title} — Portal abierto de datos públicos verificados`,
            canonicalPath: "/acerca",
            bundleSlug: "ine-dpa",
            bundleTitle: catalog.config.site_title,
            authors: [catalog.config.organization || "Datos Bolivia"],
            year: new Date(catalog.manifest.generated_at || "2026-01-01").getFullYear() || 2026,
            catalogUrl: catalog.config.catalog_url,
            doiUrl: catalog.config.doi_url,
            commitSha: primaryCommitSha,
            sha256: catalog.manifest.tables.catalog_nodes.sha256,
            license: "Apache-2.0",
          }}
        />
      </section>
    </div>
  );
}

export default AcercaPage;
