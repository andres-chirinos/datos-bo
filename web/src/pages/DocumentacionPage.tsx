import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import type { CoreCatalogData } from "../lib/catalogClient";
import { buildClientSnippets } from "../lib/mcpLinks";
import { isSafeHttpUrl } from "../lib/urlSafety";
import { AiQuickConnectBar } from "../components/AiQuickConnectBar";

interface DocumentacionPageProps {
  catalog: CoreCatalogData;
}

type DocTab = "cli" | "artefactos" | "replicar" | "ia";

const VALID_DOC_TABS = new Set<DocTab>(["cli", "artefactos", "replicar", "ia"]);

function CodeBlock({ code, label }: { code: string; label?: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    navigator.clipboard?.writeText(code).catch(() => undefined);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="rounded-[3px] border border-[#1d4e6e] overflow-hidden bg-[#142030] text-[#f2f0e9]">
      <div className="flex items-center justify-between px-3.5 py-2 border-b border-white/15 bg-[#0d1826] text-[11px] font-mono text-[#c5d1e0]">
        <span>{label ?? "código"}</span>
        <button
          type="button"
          onClick={handleCopy}
          className="px-2.5 py-0.5 rounded-[2px] border border-white/20 bg-white/10 hover:bg-white/20 text-white font-semibold transition-colors cursor-pointer"
        >
          {copied ? "Copiado" : "Copiar"}
        </button>
      </div>
      <pre
        tabIndex={0}
        role="region"
        aria-label={label ?? "Bloque de código"}
        className="p-3.5 text-xs font-mono overflow-x-auto leading-relaxed"
      >
        <code>{code}</code>
      </pre>
    </div>
  );
}

const ARTIFACT_TABLE: Array<{
  path: string;
  producer: string;
  format: string;
  purpose: string;
}> = [
  {
    path: "catalog_manifest.json",
    producer: "scripts/build_catalog.py",
    format: "JSON",
    purpose:
      "Índice maestro del portal compilado: versión de formato, totales verificados, rutas de tablas y mapa de paquetes.",
  },
  {
    path: "tables/bundle_summaries.ndjson",
    producer: "scripts/build_catalog.py",
    format: "NDJSON",
    purpose:
      "Una fila por paquete de datos con narrativa general, dirección de repositorio, tablero asociado y árbol agrupado de conceptos.",
  },
  {
    path: "tables/catalog_nodes.ndjson",
    producer: "scripts/build_catalog.py",
    format: "NDJSON",
    purpose:
      "Registro completo de todos los conceptos, conjuntos de datos, clasificadores oficiales y gráficas precalculadas.",
  },
  {
    path: "tables/catalog_variables.ndjson",
    producer: "scripts/build_catalog.py",
    format: "NDJSON",
    purpose:
      "Diccionario transversal de columnas y variables estadísticas con tipo lógico y enlace a clasificadores oficiales.",
  },
  {
    path: "packs/views-<paquete>.json",
    producer: "scripts/build_catalog.py",
    format: "JSON",
    purpose:
      "Series y tablas precalculadas a resolución completa para gráficas interactivas y mapas departamentales o municipales sin carga pesada.",
  },
  {
    path: "geo/bolivia_departamentos.json · geo/bolivia_municipios.json",
    producer: "scripts/build_catalog.py",
    format: "GeoJSON / SVG",
    purpose:
      "Cartografía vectorial precalculada de los 9 departamentos y 343 municipios de Bolivia indexada por código oficial INE.",
  },
  {
    path: "packs/docs-<paquete>-000.json",
    producer: "scripts/build_catalog.py",
    format: "JSON",
    purpose:
      "Artículo completo de cada concepto, alias multilingües, fuentes documentales y cuadros estructurados de declaraciones.",
  },
  {
    path: "sitemap.xml · llms.txt · llms-full.txt",
    producer: "scripts/generate_static_shells.py",
    format: "XML / Texto",
    purpose:
      "Mapa de rutas canónicas, metadatos estructurados Schema.org / DCAT v3 e índices públicos para asistentes.",
  },
];

export function DocumentacionPage({ catalog }: DocumentacionPageProps) {
  const [searchParams, setSearchParams] = useSearchParams();
  const rawTab = searchParams.get("tab");
  const tab: DocTab =
    rawTab && VALID_DOC_TABS.has(rawTab as DocTab) ? (rawTab as DocTab) : "cli";

  useEffect(() => {
    if (rawTab && !VALID_DOC_TABS.has(rawTab as DocTab)) {
      setSearchParams({ tab: "cli" }, { replace: true });
    }
  }, [rawTab, setSearchParams]);

  const setTab = (next: DocTab) => {
    setSearchParams({ tab: next });
  };

  const catalogUrl = (
    catalog.config.catalog_url || "https://www.andreschirinos.com/datos-bo"
  ).replace(/\/+$/, "");
  const repoUrl = (
    catalog.config.repository_url || "https://github.com/andres-chirinos/datos-bo"
  )
    .replace(/\.git\/?$/i, "")
    .replace(/\/+$/, "");

  const mcpSnippets = buildClientSnippets({
    siteTitle: catalog.config.site_title,
    catalogUrl,
    mcpUrl: catalog.config.mcp_url,
    repositoryUrl: repoUrl,
  });

  return (
    <div className="space-y-8">
      {/* Editorial header with relocated AiQuickConnectBar and Laboratorio SQL CTA */}
      <header className="editorial-sheet p-5 sm:p-8 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="editorial-kicker">Documentación técnica, Python y réplica abierta</p>
          <Link
            to="/laboratorio"
            className="px-3.5 py-1.5 rounded-[3px] bg-[var(--dm-primary)] hover:bg-[var(--dm-primary-hover)] text-white text-xs font-bold transition-colors"
          >
            Cruzar en Laboratorio SQL →
          </Link>
        </div>

        <h1 className="font-editorial text-3xl sm:text-4xl font-semibold text-[var(--dm-primary)] tracking-tight">
          Documentación
        </h1>

        <p className="text-sm sm:text-base text-[var(--dm-text-muted)] max-w-3xl leading-relaxed">
          Consulta los paquetes de datos verificados en una línea desde Python o la
          terminal con <code className="font-mono text-xs">datos-bo</code>, consume
          directamente las tablas estáticas JSON y NDJSON, conecta asistentes de
          investigación o replica esta arquitectura abierta para tu propia institución.
        </p>

        <AiQuickConnectBar catalog={catalog} />

        {/* Hairline 4-tab switcher */}
        <div
          role="tablist"
          aria-label="Secciones de documentación"
          className="flex items-center overflow-x-auto border-b border-[var(--dm-border)] pt-2"
        >
          {[
            { id: "cli" as const, label: "1. Python y terminal (datos-bo)" },
            { id: "artefactos" as const, label: "2. Archivos públicos estáticos" },
            { id: "replicar" as const, label: "3. Replicar portal" },
            { id: "ia" as const, label: "4. Conectores MCP e IA" },
          ].map((item) => {
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setTab(item.id)}
                className={`px-3.5 py-2.5 text-xs sm:text-sm whitespace-nowrap flex-none cursor-pointer transition-colors border-b-2 -mb-[1px] ${
                  active
                    ? "border-[var(--dm-accent)] text-[var(--dm-primary)] font-bold"
                    : "border-transparent text-[var(--dm-text-muted)] hover:text-[var(--dm-primary)]"
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      </header>

      {tab === "cli" && (
        <section className="space-y-6">
          <article className="editorial-sheet p-5 sm:p-6 space-y-4">
            <h2 className="font-editorial text-xl font-semibold text-[var(--dm-primary)]">
              Instalación rápida de <code className="font-mono">datos-bo</code>
            </h2>
            <p className="text-sm text-[var(--dm-text-muted)] leading-relaxed">
              La biblioteca <code className="font-mono text-xs">datos-bo</code> consulta el
              índice compilado, descarga distribuciones públicas verificadas y ejecuta
              cruces territoriales por departamento o municipio sin requerir credenciales
              ni servidores intermedios.
            </p>
            <CodeBlock
              label="Terminal"
              code={`pip install datos-bo

# Con motor analítico local para consultas tabulares y DataFrames:
pip install "datos-bo[duckdb]"
pip install "datos-bo[all]"`}
            />
          </article>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <article className="editorial-sheet p-5 sm:p-6 space-y-3">
              <p className="editorial-kicker">Python · Carga reproducible</p>
              <h3 className="font-editorial text-lg font-semibold text-[var(--dm-primary)]">
                Buscar, cargar y combinar conjuntos de datos
              </h3>
              <CodeBlock
                label="Python"
                code={`import datos_bo as db

# 1. Buscar recursos y variables en el portal
db.search("reservas internacionales")

# 2. Cargar directamente como DataFrame
df = db.load("bcb-semanal:dataset", as_df=True)

# 3. Descubrir con qué otros conjuntos comparte clasificador oficial
db.joinable("delitos-fiscalia:dataset")

# 4. Combinar automáticamente por departamento oficial INE
cruce = db.join(
    "delitos-fiscalia:dataset",
    "ine-dpa:departamentos",
    on="ine-dpa:departamentos",
    as_df=True,
)`}
              />
            </article>

            <article className="editorial-sheet p-5 sm:p-6 space-y-3">
              <p className="editorial-kicker">Línea de comandos</p>
              <h3 className="font-editorial text-lg font-semibold text-[var(--dm-primary)]">
                Explorar y exportar desde la terminal
              </h3>
              <CodeBlock
                label="Bash"
                code={`# Buscar conceptos y conjuntos de datos
datos-bo catalog search "tipo de cambio"

# Inspeccionar ficha, distribuciones y variables
datos-bo catalog show ine-dpa:departamentos

# Cargar muestra verificada en JSON
datos-bo catalog load ine-dpa:departamentos --preview --json

# Apuntar a un portal replicado
DATOS_BO_CATALOG_URL="${catalogUrl}" datos-bo catalog search "censo"`}
              />
            </article>
          </div>
        </section>
      )}

      {tab === "artefactos" && (
        <section className="space-y-6">
          <article className="editorial-sheet p-5 sm:p-6 space-y-4">
            <h2 className="font-editorial text-xl font-semibold text-[var(--dm-primary)]">
              Archivos estáticos publicados por el compilador
            </h2>
            <p className="text-sm text-[var(--dm-text-muted)] leading-relaxed">
              Toda la interfaz pública consume exclusivamente archivos estáticos servidos
              por HTTP. Cualquier investigador o aplicación externa puede leer estos
              mismos archivos sin depender de claves de acceso.
            </p>

            <div
              tabIndex={0}
              role="region"
              aria-label="Tabla de archivos públicos estáticos"
              className="overflow-x-auto border border-[var(--dm-border)] rounded-[3px]"
            >
              <table className="min-w-full text-xs text-left tabular-nums">
                <thead className="bg-[var(--dm-surface-low)] border-b border-[var(--dm-border)] text-[var(--dm-primary)] font-bold">
                  <tr>
                    <th className="px-3.5 py-2.5">Archivo publicado</th>
                    <th className="px-3.5 py-2.5">Generador</th>
                    <th className="px-3.5 py-2.5">Formato</th>
                    <th className="px-3.5 py-2.5">Propósito</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--dm-border-subtle)] bg-white">
                  {ARTIFACT_TABLE.map((row) => (
                    <tr key={row.path} className="hover:bg-[#fbfaf6]">
                      <td className="px-3.5 py-2.5 font-mono text-[11px] text-[var(--dm-interactive)] whitespace-nowrap">
                        {row.path}
                      </td>
                      <td className="px-3.5 py-2.5 font-mono text-[11px] text-[var(--dm-text-muted)] whitespace-nowrap">
                        {row.producer}
                      </td>
                      <td className="px-3.5 py-2.5 text-[var(--dm-text-muted)] whitespace-nowrap">
                        {row.format}
                      </td>
                      <td className="px-3.5 py-2.5 text-[var(--dm-text)] leading-relaxed">
                        {row.purpose}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </article>
        </section>
      )}

      {tab === "replicar" && (
        <section className="space-y-6">
          <article className="editorial-sheet p-5 sm:p-6 space-y-4">
            <h2 className="font-editorial text-xl font-semibold text-[var(--dm-primary)]">
              Replicar este portal para otra institución en 4 pasos
            </h2>
            <p className="text-sm text-[var(--dm-text-muted)] leading-relaxed">
              Todo el código está publicado bajo licencia <strong>Apache-2.0</strong> para
              despliegue estático en GitHub Pages o cualquier servidor de archivos.
            </p>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
              {[
                {
                  step: "Paso 1 · Clonar el repositorio base",
                  desc: "Crea una copia en GitHub y habilita la publicación estática con GitHub Actions.",
                  files: repoUrl,
                },
                {
                  step: "Paso 2 · Configurar identidad institucional",
                  desc: "Ajusta título, dominio canónico, instituciones fuente, tableros del entorno y paleta visual.",
                  files: "config/portal.config.json · config/theme.css",
                },
                {
                  step: "Paso 3 · Registrar paquetes de datos",
                  desc: "Incorpora paquetes locales o repositorios externos fijados a versión verificada.",
                  files: "bundles.yaml · knowledge/bundles/",
                },
                {
                  step: "Paso 4 · Compilar catálogo y páginas estáticas",
                  desc: "Genera las tablas, paquetes gráficos precalculados y páginas estáticas con metadatos.",
                  files: "make catalog && make build",
                },
              ].map((card) => (
                <article
                  key={card.step}
                  className="rounded-[3px] border border-[var(--dm-border)] bg-[var(--dm-surface-low)] p-4 space-y-1.5"
                >
                  <h3 className="font-editorial font-semibold text-[var(--dm-primary)]">
                    {card.step}
                  </h3>
                  <p className="text-xs text-[var(--dm-text-muted)] leading-relaxed">
                    {card.desc}
                  </p>
                  <p className="text-[11px] font-mono text-[var(--dm-interactive)] break-all pt-1">
                    {card.files}
                  </p>
                </article>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-2">
              {isSafeHttpUrl(repoUrl) && (
                <a
                  href={repoUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-4 py-2 rounded-[3px] bg-[var(--dm-interactive)] hover:bg-[var(--dm-interactive-hover)] text-white text-xs font-bold transition-colors"
                >
                  Abrir repositorio en GitHub ↗
                </a>
              )}
              <Link
                to="/catalogo"
                className="px-4 py-2 rounded-[3px] border border-[var(--dm-border)] bg-white hover:border-[var(--dm-interactive)] text-xs font-bold text-[var(--dm-primary)] transition-colors"
              >
                Explorar Catálogo →
              </Link>
            </div>
          </article>
        </section>
      )}

      {tab === "ia" && (
        <section className="space-y-6">
          <article className="editorial-sheet p-5 sm:p-6 space-y-4">
            <p className="editorial-kicker">Protocolo abierto de contexto para asistentes</p>
            <h2 className="font-editorial text-xl font-semibold text-[var(--dm-primary)]">
              Conectar entornos de análisis y asistentes con {catalog.config.site_title}
            </h2>
            <p className="text-sm text-[var(--dm-text-muted)] leading-relaxed">
              El portal publica índices estáticos abiertos (<code className="font-mono text-xs">llms.txt</code>{" "}
              y <code className="font-mono text-xs">llms-full.txt</code>) con enlaces canónicos a cada
              paquete, concepto y gráfica, además del servidor local{" "}
              <code className="font-mono text-xs">datos-bo mcp</code> para editores de código.
            </p>

            <div
              tabIndex={0}
              role="region"
              aria-label="Modalidades de conexión para asistentes"
              className="overflow-x-auto rounded-[3px] border border-[var(--dm-border)]"
            >
              <table className="w-full text-left text-xs tabular-nums">
                <thead className="bg-[var(--dm-surface-low)] border-b border-[var(--dm-border)] text-[var(--dm-primary)] uppercase tracking-wider text-[10px] font-bold">
                  <tr>
                    <th className="px-4 py-2.5">Modalidad</th>
                    <th className="px-4 py-2.5">Entornos compatibles</th>
                    <th className="px-4 py-2.5">Capacidades</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--dm-border-subtle)] bg-white">
                  {mcpSnippets.hasRemoteMcp && (
                    <tr>
                      <td className="px-4 py-2.5 font-bold text-[var(--dm-primary)]">
                        Conector remoto web
                      </td>
                      <td className="px-4 py-2.5">Claude, ChatGPT, Gemini, Cursor, VS Code</td>
                      <td className="px-4 py-2.5">
                        Búsqueda de conceptos, diccionario de variables, cruces territoriales y series precalculadas
                      </td>
                    </tr>
                  )}
                  <tr>
                    <td className="px-4 py-2.5 font-bold text-[var(--dm-primary)]">
                      Servidor local (<code className="font-mono">datos-bo mcp</code>)
                    </td>
                    <td className="px-4 py-2.5">Cursor, VS Code, Claude Code, Gemini CLI, Codex</td>
                    <td className="px-4 py-2.5">
                      8 herramientas locales de consulta documental, descarga verificada y cruces tabulares
                    </td>
                  </tr>
                  <tr>
                    <td className="px-4 py-2.5 font-bold text-[var(--dm-primary)]">
                      Índice estático (<code className="font-mono">llms.txt</code>)
                    </td>
                    <td className="px-4 py-2.5">Cualquier asistente o navegador web</td>
                    <td className="px-4 py-2.5">
                      Índice ligero con rutas canónicas <code className="font-mono">/paquetes/...</code> a todos los recursos públicos
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </article>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <article className="editorial-sheet p-5 sm:p-6 space-y-3">
              <p className="editorial-kicker">Contexto universal sin instalación</p>
              <h3 className="font-editorial text-lg font-semibold text-[var(--dm-primary)]">
                Índice público <code className="font-mono text-base">llms.txt</code>
              </h3>
              <CodeBlock label="URL llms.txt" code={mcpSnippets.llmsTxtUrl} />
              <CodeBlock label="Consulta sugerida" code={mcpSnippets.geminiWebPrompt} />
            </article>

            <article className="editorial-sheet p-5 sm:p-6 space-y-3">
              <p className="editorial-kicker">Editores de código</p>
              <h3 className="font-editorial text-lg font-semibold text-[var(--dm-primary)]">
                Configuración local para Cursor y VS Code
              </h3>
              <CodeBlock label=".cursor/mcp.json" code={mcpSnippets.cursorJson} />
              <CodeBlock label="Claude Code CLI" code={mcpSnippets.claudeCodeCli} />
            </article>
          </div>
        </section>
      )}
    </div>
  );
}

export default DocumentacionPage;
