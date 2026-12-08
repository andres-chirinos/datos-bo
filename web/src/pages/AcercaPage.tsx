import { useState } from "react";
import { Link } from "react-router-dom";
import { publicDiscoveryUrl, type CoreCatalogData } from "../lib/catalogClient";
import { isSafeHttpUrl } from "../lib/urlSafety";

interface AcercaPageProps {
  catalog: CoreCatalogData;
}

const PILLARS = [
  {
    kicker: "01 · Memoria institucional verificable",
    title: "Trazabilidad y contratos ODKN",
    description:
      "Cada dataset documenta su origen, contrato de variables, cobertura temporal y estado de validación estática (preflight) y observada (odkn profile), separando metadatos editoriales de evidencia verificada.",
  },
  {
    kicker: "02 · Interoperabilidad territorial",
    title: "Cruces semánticos con Crosswalks",
    description:
      "En lugar de hojas sueltas imposibles de unir, las variables se enlazan a clasificaciones compartidas como los códigos INE DPA, permitiendo cruces reproducibles entre instituciones.",
  },
  {
    kicker: "03 · Sostenibilidad sin servidores",
    title: "100 % estático y reproducible en navegador",
    description:
      "Todo el catálogo se publica como archivos estáticos JSON/NDJSON y se consulta localmente con DuckDB-WASM o Python sin depender de bases de datos propietarias ni servidores costosos.",
  },
  {
    kicker: "04 · Bien público replicable",
    title: "Licencia abierta Apache-2.0",
    description:
      "Universidades, municipios, observatorios y medios pueden hacer fork del repositorio, ajustar su configuración y lanzar su propio catálogo federado compatible con el mismo estándar.",
  },
];

export function AcercaPage({ catalog }: AcercaPageProps) {
  const [copiedCite, setCopiedCite] = useState(false);

  const supporters = catalog.config.supporters ?? [];
  const sourceInstitutions = catalog.config.source_institutions ?? [];
  const repoUrl = catalog.config.repository_url || "https://github.com/datos-bolivia/catalogo-datamesh";
  const doiUrl = catalog.config.doi_url;

  const citationText = `${catalog.config.site_title} (${new Date().getFullYear()}). ${
    catalog.config.site_tagline
  }. Catálogo federado ODKN.${doiUrl ? ` ${doiUrl}` : ` ${catalog.config.catalog_url}`}`;

  const copyCitation = () => {
    navigator.clipboard?.writeText(citationText).catch(() => undefined);
    setCopiedCite(true);
    setTimeout(() => setCopiedCite(false), 1800);
  };

  return (
    <div className="space-y-8">
      {/* Hero */}
      <header className="owid-paper-sheet p-6 sm:p-10 space-y-4">
        <p className="owid-kicker">Acerca del proyecto</p>
        <h1 className="text-3xl sm:text-4xl font-bold text-[var(--dm-primary)] tracking-tight max-w-3xl">
          Datos públicos que no desaparecen y se pueden cruzar con rigor
        </h1>
        <p className="text-base text-slate-600 max-w-3xl leading-relaxed">
          <strong>{catalog.config.site_title}</strong> reúne, documenta y conecta conjuntos de datos
          abiertos sobre Bolivia en un grafo de conocimiento transparente. Nuestro objetivo es que
          investigadores, periodistas, estudiantes y equipos técnicos puedan encontrar en segundos
          qué datos existen, quién los publica, qué calidad tienen y cómo cruzarlos sin empezar de
          cero cada vez.
        </p>

        {/* Live catalog stats */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-4 border-t border-slate-100">
          {[
            { label: "Fuentes catalogadas", value: catalog.bundles.length },
            { label: "Conceptos y vistas", value: catalog.nodes.length },
            {
              label: "Variables documentadas",
              value: catalog.manifest.tables.catalog_variables.rows,
            },
            {
              label: "Relaciones en el grafo",
              value: catalog.manifest.tables.catalog_edges.rows,
            },
          ].map((stat) => (
            <div key={stat.label} className="rounded-xl bg-[#f8f7f3] border border-slate-200/80 p-3.5">
              <div className="text-2xl font-bold font-mono text-[var(--dm-primary)]">
                {stat.value}
              </div>
              <div className="text-xs text-slate-600 mt-0.5">{stat.label}</div>
            </div>
          ))}
        </div>
      </header>

      {/* 4 Pillars */}
      <section className="space-y-4">
        <div className="space-y-1">
          <p className="owid-kicker">Principios de diseño</p>
          <h2 className="text-2xl font-bold text-[var(--dm-primary)]">
            Cuatro pilares de esta infraestructura abierta
          </h2>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {PILLARS.map((pillar) => (
            <article key={pillar.title} className="owid-paper-sheet p-6 space-y-2">
              <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--dm-accent)]">
                {pillar.kicker}
              </p>
              <h3 className="text-lg font-bold text-[var(--dm-primary)]">{pillar.title}</h3>
              <p className="text-sm text-slate-600 leading-relaxed">{pillar.description}</p>
            </article>
          ))}
        </div>
      </section>

      {/* Supporters & Source institutions */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="owid-paper-sheet p-6 space-y-4">
          <p className="owid-kicker">Colaboradores y respaldo</p>
          <h2 className="text-xl font-bold text-[var(--dm-primary)]">
            Con el apoyo y colaboración de
          </h2>
          {supporters.length === 0 ? (
            <p className="text-sm text-slate-500">
              Configura colaboradores en <code className="font-mono text-xs">config/portal.config.json</code>.
            </p>
          ) : (
            <div className="space-y-4">
              {supporters.map((sup) => (
                <div
                  key={sup.name}
                  className="rounded-xl border border-slate-200 bg-[#f8f7f3] p-4 flex flex-col sm:flex-row sm:items-center gap-4"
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
                        <span className="text-[11px] px-2 py-0.5 rounded bg-white border border-slate-200 text-slate-600">
                          {sup.role}
                        </span>
                      )}
                    </div>
                    {sup.description && (
                      <p className="text-xs text-slate-600 leading-relaxed">{sup.description}</p>
                    )}
                    {sup.url && isSafeHttpUrl(sup.url) && (
                      <a
                        href={sup.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-block text-xs font-semibold text-[var(--dm-interactive)] hover:underline pt-0.5"
                      >
                        Visitar sitio ↗
                      </a>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="owid-paper-sheet p-6 space-y-4">
          <p className="owid-kicker">Cobertura institucional</p>
          <h2 className="text-xl font-bold text-[var(--dm-primary)]">
            Información pública recopilada de instituciones
          </h2>
          <p className="text-xs text-slate-600 leading-relaxed">
            Las instituciones listadas a continuación son fuentes de información pública documentadas
            en el catálogo. Hacer clic filtra directamente sus datasets y vistas en el Buscador.
            La mención refleja procedencia documental y no implica afiliación oficial salvo que se
            indique en la sección de colaboradores.
          </p>
          <div className="flex flex-wrap gap-2">
            {sourceInstitutions.map((inst) => (
              <Link
                key={inst.name}
                to={`/buscador?author=${encodeURIComponent(inst.name)}`}
                title={inst.full_name}
                className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:border-[var(--dm-interactive)] hover:text-[var(--dm-interactive)] text-xs font-semibold text-slate-700 transition"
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

      {/* Citation & Contribute */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="owid-paper-sheet p-6 space-y-3">
          <p className="owid-kicker">Uso académico y periodístico</p>
          <h2 className="text-xl font-bold text-[var(--dm-primary)]">
            Cómo citar este catálogo
          </h2>
          <blockquote className="rounded-xl border border-slate-200 bg-[#f8f7f3] p-4 text-xs font-mono text-slate-700 leading-relaxed">
            {citationText}
          </blockquote>
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={copyCitation}
              className="px-3.5 py-2 rounded-lg bg-[var(--dm-primary)] text-white text-xs font-semibold hover:opacity-95 transition cursor-pointer"
            >
              {copiedCite ? "Cita copiada ✓" : "Copiar cita"}
            </button>
            {doiUrl && isSafeHttpUrl(doiUrl) && (
              <a
                href={doiUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="text-xs font-semibold text-[var(--dm-interactive)] hover:underline"
              >
                Registro DOI ↗
              </a>
            )}
          </div>
        </div>

        <div className="owid-paper-sheet p-6 space-y-3">
          <p className="owid-kicker">Comunidad abierta</p>
          <h2 className="text-xl font-bold text-[var(--dm-primary)]">
            Cómo contribuir o replicar
          </h2>
          <p className="text-sm text-slate-600 leading-relaxed">
            Puedes proponer nuevos datasets, mejorar contratos de variables, añadir crosswalks o
            clonar esta plantilla completa para construir un catálogo temático o institucional.
          </p>
          <div className="flex flex-wrap gap-3 pt-1">
            {isSafeHttpUrl(repoUrl) && (
              <a
                href={repoUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="px-4 py-2 rounded-lg bg-[var(--dm-interactive)] text-white text-xs font-semibold hover:opacity-95 transition"
              >
                Repositorio en GitHub ↗
              </a>
            )}
            <Link
              to="/documentacion"
              className="px-4 py-2 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-[var(--dm-primary)] hover:bg-slate-50 transition"
            >
              Guía de réplica y CLI →
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
