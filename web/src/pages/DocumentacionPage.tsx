import { useState } from "react";
import { Link } from "react-router-dom";
import type { CoreCatalogData } from "../lib/catalogClient";
import { isSafeHttpUrl } from "../lib/urlSafety";

interface DocumentacionPageProps {
  catalog: CoreCatalogData;
}

type DocTab = "cli" | "artefactos" | "replicar";

function CodeBlock({ code, label }: { code: string; label?: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    navigator.clipboard?.writeText(code).catch(() => undefined);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="rounded-xl border border-slate-200 overflow-hidden bg-slate-950 text-slate-100">
      <div className="flex items-center justify-between px-3.5 py-2 border-b border-slate-800 bg-slate-900/90 text-[11px] font-mono text-slate-400">
        <span>{label ?? "código"}</span>
        <button
          type="button"
          onClick={handleCopy}
          className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 transition cursor-pointer"
        >
          {copied ? "Copiado ✓" : "Copiar"}
        </button>
      </div>
      <pre className="p-3.5 text-xs font-mono overflow-x-auto leading-relaxed">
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
    producer: "odkn catalog export",
    format: "JSON",
    purpose:
      "Índice maestro del catálogo compilado: versión ODKN/OKF, conteos, rutas de tablas NDJSON y mapa de packs.",
  },
  {
    path: "tables/bundle_summaries.ndjson",
    producer: "odkn catalog export",
    format: "NDJSON",
    purpose: "Una fila por fuente/bundle (slug, DID, descripción, totales de conceptos y variables).",
  },
  {
    path: "tables/catalog_nodes.ndjson",
    producer: "odkn catalog export",
    format: "NDJSON",
    purpose:
      "Cada concepto del catálogo (Dataset, View, Classification, Crosswalk, Variable) con TLP, acceso L0–L3, drift_status y cobertura.",
  },
  {
    path: "tables/catalog_edges.ndjson",
    producer: "odkn catalog export",
    format: "NDJSON",
    purpose:
      "Aristas del grafo de conocimiento (skos:exactMatch, skos:closeMatch, dct:conformsTo, dcat:distribution, relaciones internas y entre bundles).",
  },
  {
    path: "tables/catalog_variables.ndjson",
    producer: "odkn catalog export",
    format: "NDJSON",
    purpose:
      "Catálogo plano de columnas/variables declaradas en contratos Frictionless/Table Schema y su enlace a clasificaciones.",
  },
  {
    path: "packs/docs-<slug>-000.json",
    producer: "odkn catalog export",
    format: "JSON (lazy)",
    purpose:
      "Documento completo de cada concepto: cuerpo Markdown, contratos, bloques SQL/Vega-Lite, observed_profile y atestaciones DSSE.",
  },
  {
    path: "packs/previews-<slug>-000.json",
    producer: "odkn catalog export",
    format: "JSON (lazy)",
    purpose:
      "Muestras tabulares ligeras (hasta 25 filas) de CSV locales para vista previa instantánea y crosswalks en navegador.",
  },
  {
    path: "view_previews.json",
    producer: "scripts/build_catalog.py",
    format: "JSON",
    purpose:
      "Preprocesamiento estático de Vistas (series/tablas resumidas) para renderizar gráficas SVG en Inicio y Buscador con 0 KB de DuckDB-WASM.",
  },
  {
    path: "attributions_index.json",
    producer: "scripts/build_catalog.py",
    format: "JSON",
    purpose:
      "Índice OpenAlex-like de autorías declaradas (x-datos-bo.attributions con rol) y señales de completitud declarada vs. observada.",
  },
  {
    path: "federation_status.json",
    producer: "scripts/build_catalog.py",
    format: "JSON",
    purpose:
      "Resultados de validación estática (odkn validate --check-crosswalk --json) por bundle: errores, advertencias y estado ok.",
  },
  {
    path: ".well-known/odkn.json · catalog.jsonld · llms.txt",
    producer: "odkn catalog export",
    format: "JSON-LD / Texto",
    purpose:
      "Descubrimiento federado, interoperabilidad DCAT-AP / Schema.org e índice listo para agentes LLM.",
  },
];

export function DocumentacionPage({ catalog }: DocumentacionPageProps) {
  const [tab, setTab] = useState<DocTab>("cli");
  const catalogUrl = catalog.config.catalog_url || "https://datos-bolivia.github.io/catalogo-datamesh";
  const repoUrl = catalog.config.repository_url || "https://github.com/datos-bolivia/catalogo-datamesh";
  const odknVer = catalog.manifest.odkn_version ?? "0.5.0";
  const okfVer = catalog.manifest.okf_schema_version ?? "0.3";

  return (
    <div className="space-y-8">
      {/* Editorial header */}
      <header className="owid-paper-sheet p-6 sm:p-8 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="owid-kicker">Documentación técnica y guías de réplica</p>
          <span className="text-[11px] font-mono px-2.5 py-1 rounded bg-slate-100 text-slate-700">
            ODKN v{odknVer} · OKF v{okfVer}
          </span>
        </div>
        <h1 className="text-3xl sm:text-4xl font-bold text-[var(--dm-primary)] tracking-tight">
          Cómo usar, consultar y replicar {catalog.config.site_title}
        </h1>
        <p className="text-sm sm:text-base text-slate-600 max-w-3xl leading-relaxed">
          Este portal es una compilación 100 % estática construida sobre el estándar abierto{" "}
          <strong>ODKN (Open Data Knowledge Network)</strong>. Puedes consultar los datos en 1 línea
          desde Python o terminal con <code className="font-mono text-xs">datos-bo</code>, consumir
          directamente los artefactos JSON/NDJSON para armar tu propia interfaz, o hacer un fork
          completo del catálogo para otra institución o país.
        </p>

        {/* Tab switcher */}
        <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-100">
          {[
            { id: "cli" as const, label: "1. CLI y Python (datos-bo)" },
            { id: "artefactos" as const, label: "2. Artefactos ODKN (construye tu propia UI)" },
            { id: "replicar" as const, label: "3. Replicar esta plantilla (Fork)" },
          ].map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`px-4 py-2 rounded-lg text-sm font-semibold transition cursor-pointer ${
                tab === item.id
                  ? "bg-[var(--dm-interactive)] text-white shadow-sm"
                  : "bg-slate-100 text-slate-700 hover:bg-slate-200"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </header>

      {/* TAB 1: CLI & PYTHON */}
      {tab === "cli" && (
        <section className="space-y-6">
          <div className="owid-paper-sheet p-6 space-y-4">
            <h2 className="text-xl font-bold text-[var(--dm-primary)]">
              Instalación rápida de <code className="font-mono">datos-bo</code>
            </h2>
            <p className="text-sm text-slate-600 leading-relaxed">
              El paquete <code className="font-mono text-xs">datos-bo</code> descarga el manifiesto
              federado, resuelve distribuciones abiertas (L0), ejecuta consultas SQL locales con
              DuckDB y realiza cruces semánticos exactos o mediante <em>crosswalks</em> de
              departamentos/municipios (INE DPA) sin requerir credenciales ni backend.
            </p>
            <CodeBlock
              label="Terminal"
              code={`pip install datos-bo

# Con DuckDB para cruces semánticos (db.join / db.sql) y DataFrames:
pip install "datos-bo[duckdb]"
pip install "datos-bo[all]"`}
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="owid-paper-sheet p-6 space-y-3">
              <p className="owid-kicker">Python · 1–2 líneas</p>
              <h3 className="text-lg font-bold text-[var(--dm-primary)]">
                Buscar, cargar y cruzar datasets
              </h3>
              <CodeBlock
                label="Python"
                code={`import datos_bo as db

# 1. Buscar datasets y variables en el catálogo federado
db.search("reservas internacionales")

# 2. Cargar directamente como DataFrame (o lista de diccionarios sin as_df)
df = db.load("bcb-semanal:dataset", as_df=True)

# 3. Descubrir con qué otros datasets se puede cruzar
db.joinable("delitos-fiscalia:dataset")

# 4. Cruce semántico automático usando crosswalks INE DPA
cruce = db.join(
    "delitos-fiscalia:dataset",
    "ine-dpa:departamentos",
    on="ine-dpa:departamentos",
    as_df=True,
)

# 5. Inspeccionar el SQL auditable generado
print(db.join_sql("delitos-fiscalia:dataset", "ine-dpa:departamentos", on="ine-dpa:departamentos"))`}
              />
            </div>

            <div className="owid-paper-sheet p-6 space-y-3">
              <p className="owid-kicker">Línea de comandos (CLI)</p>
              <h3 className="text-lg font-bold text-[var(--dm-primary)]">
                Explorar y exportar desde la terminal
              </h3>
              <CodeBlock
                label="Bash"
                code={`# Listar fuentes y buscar conceptos
datos-bo catalog search "tipo de cambio"

# Ver metadatos, distribuciones y variables de un concepto
datos-bo catalog show ine-dpa:departamentos

# Descubrir cruces semánticos disponibles
datos-bo catalog joinable delitos-fiscalia:dataset

# Cargar una muestra tabular en JSON desde la terminal
datos-bo catalog load ine-dpa:departamentos --preview --json

# Apuntar a un catálogo replicado (tu propio fork)
DATOS_BO_CATALOG_URL="${catalogUrl}" datos-bo catalog search "censo"`}
              />
            </div>
          </div>

          <div className="owid-paper-sheet p-6 space-y-3">
            <h3 className="text-lg font-bold text-[var(--dm-primary)]">
              Reglas de confianza en los cruces semánticos
            </h3>
            <ul className="list-disc pl-5 text-sm text-slate-600 space-y-1.5">
              <li>
                <strong>Cruce exacto (<code className="font-mono text-xs">skos:exactMatch</code>):</strong>{" "}
                ambos datasets comparten el mismo código estándar (ej. código INE de 2 dígitos).
              </li>
              <li>
                <strong>Cruce por Crosswalk:</strong> si un dataset usa nombres textuales (ej.{" "}
                <code className="font-mono text-xs">LA PAZ</code>,{" "}
                <code className="font-mono text-xs">POTOSÍ</code>), el motor detecta el{" "}
                <code className="font-mono text-xs">Crosswalk</code> público del catálogo y genera el{" "}
                <code className="font-mono text-xs">JOIN</code> de 2 pasos normalizado.
              </li>
              <li>
                <strong>Coincidencia aproximada (<code className="font-mono text-xs">skos:closeMatch</code>):</strong>{" "}
                bloqueada por defecto si no existe crosswalk compatible; requiere confirmación explícita
                (<code className="font-mono text-xs">allow_close_match=True</code>) para evitar falsos cruces.
              </li>
            </ul>
          </div>
        </section>
      )}

      {/* TAB 2: ODKN ARTIFACTS */}
      {tab === "artefactos" && (
        <section className="space-y-6">
          <div className="owid-paper-sheet p-6 space-y-4">
            <h2 className="text-xl font-bold text-[var(--dm-primary)]">
              Qué produce exactamente <code className="font-mono">odkn catalog export</code> +{" "}
              <code className="font-mono">build_catalog.py</code>
            </h2>
            <p className="text-sm text-slate-600 leading-relaxed">
              Toda la interfaz web que estás viendo es únicamente un consumidor desacoplado de
              archivos estáticos publicados en <code className="font-mono text-xs">web/public/</code>.
              Si prefieres diseñar tu propio portal (Next.js, Astro, Quarto, Observable, SvelteKit o
              notebooks), puedes consumir estos archivos directamente por HTTP sin levantar ningún
              servidor API.
            </p>

            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="min-w-full text-xs text-left">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-700 font-semibold">
                  <tr>
                    <th className="px-3.5 py-2.5">Archivo publicado</th>
                    <th className="px-3.5 py-2.5">Generador</th>
                    <th className="px-3.5 py-2.5">Formato</th>
                    <th className="px-3.5 py-2.5">Propósito</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white">
                  {ARTIFACT_TABLE.map((row) => (
                    <tr key={row.path} className="hover:bg-slate-50/70">
                      <td className="px-3.5 py-2.5 font-mono text-[11px] text-[var(--dm-interactive)] whitespace-nowrap">
                        {row.path}
                      </td>
                      <td className="px-3.5 py-2.5 font-mono text-[11px] text-slate-600 whitespace-nowrap">
                        {row.producer}
                      </td>
                      <td className="px-3.5 py-2.5 text-slate-600 whitespace-nowrap">{row.format}</td>
                      <td className="px-3.5 py-2.5 text-slate-700 leading-relaxed">{row.purpose}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="owid-paper-sheet p-6 space-y-3">
              <p className="owid-kicker">Compilación desde CLI</p>
              <h3 className="text-lg font-bold text-[var(--dm-primary)]">
                Generar los artefactos localmente
              </h3>
              <CodeBlock
                label="Bash"
                code={`# 1. (Opcional) Perfilar CSV locales para generar .odkn/drift/*.json reales
odkn profile knowledge/bundles/ine-dpa --write

# 2. Compilar catálogo ODKN + índices de vistas y autorías
python3 scripts/build_catalog.py --local-only

# Salida lista en web/public/:
#   catalog_manifest.json
#   tables/{bundle_summaries,catalog_nodes,catalog_edges,catalog_variables}.ndjson
#   packs/docs-*.json & packs/previews-*.json
#   view_previews.json & attributions_index.json & federation_status.json`}
              />
            </div>

            <div className="owid-paper-sheet p-6 space-y-3">
              <p className="owid-kicker">Consumir en tu propia UI (Headless)</p>
              <h3 className="text-lg font-bold text-[var(--dm-primary)]">
                Ejemplo mínimo en TypeScript / Fetch
              </h3>
              <CodeBlock
                label="TypeScript"
                code={`const BASE = "${catalogUrl}";

const manifest = await fetch(\`\${BASE}/catalog_manifest.json\`).then((r) => r.json());
const ndjson = await fetch(\`\${BASE}/tables/catalog_nodes.ndjson\`).then((r) => r.text());
const nodes = ndjson.trim().split("\\n").map((line) => JSON.parse(line));

// Filtrar vistas o datasets con perfil local verificado
const datasets = nodes.filter((n) => n.okf_type === "Dataset");
const attributions = await fetch(\`\${BASE}/attributions_index.json\`).then((r) => r.json());

console.log({
  odkn: manifest.odkn_version,
  datasets: datasets.length,
  fuentes: Object.keys(attributions.by_bundle).length,
});`}
              />
            </div>
          </div>

          <div className="owid-paper-sheet p-6 space-y-3">
            <h3 className="text-lg font-bold text-[var(--dm-primary)]">
              Separación de confianza: Declarado vs. Observado vs. Criptográfico
            </h3>
            <p className="text-sm text-slate-600 leading-relaxed">
              Los artefactos mantienen tres planos independientes para no confundir metadatos
              editoriales con evidencia verificable:
            </p>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-1 text-xs">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-1">
                <p className="font-bold text-[var(--dm-primary)]">1. Declarado (Markdown/YAML)</p>
                <p className="text-slate-600">
                  Contratos, cobertura temporal, bbox, clasificaciones y{" "}
                  <code className="font-mono">x-datos-bo.attributions</code> (autoría y rol estilo OpenAlex).
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-1">
                <p className="font-bold text-[var(--dm-primary)]">2. Observado (odkn profile)</p>
                <p className="text-slate-600">
                  Conteo real de filas, bytes, hash SHA-256 y <code className="font-mono">drift_status</code>{" "}
                  (<code className="font-mono">ok</code>, <code className="font-mono">drifted</code> o{" "}
                  <code className="font-mono">unknown</code> cuando es remoto sin perfil local).
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-1">
                <p className="font-bold text-[var(--dm-primary)]">3. Criptográfico (DSSE / DID)</p>
                <p className="text-slate-600">
                  Atestaciones firmadas en <code className="font-mono">doc.attributions</code> y{" "}
                  <code className="font-mono">crypto_verified</code>. Nunca se mezclan con autorías editoriales.
                </p>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* TAB 3: REPLICATE / FORK */}
      {tab === "replicar" && (
        <section className="space-y-6">
          <div className="owid-paper-sheet p-6 space-y-4">
            <h2 className="text-xl font-bold text-[var(--dm-primary)]">
              Replica este portal para tu organización en 4 pasos
            </h2>
            <p className="text-sm text-slate-600 leading-relaxed">
              Todo el código está licenciado bajo <strong>Apache-2.0</strong>. Puedes hacer fork del
              repositorio, editar únicamente los archivos de configuración y tus bundles ODKN, y
              desplegar en GitHub Pages sin costo de servidores. Consulta también la guía completa en{" "}
              <code className="font-mono text-xs">docs/REPLICAR.md</code>.
            </p>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
              {[
                {
                  step: "Paso 1 · Haz fork y clona",
                  desc: "Forkea el repositorio en GitHub y activa GitHub Pages con GitHub Actions.",
                  files: repoUrl,
                },
                {
                  step: "Paso 2 · Personaliza marca, colores y logos",
                  desc: "Edita título, subtítulo, DOI, instituciones y colaboradores; coloca tus logos WebP/SVG/PNG en config/logos/.",
                  files: "config/portal.config.json · config/theme.css · config/logos/",
                },
                {
                  step: "Paso 3 · Registra tus bundles ODKN",
                  desc: "Agrega tus carpetas en knowledge/bundles/<slug>/ (dataset.md, contratos y views/*.md) y decláralas en bundles.yaml.",
                  files: "bundles.yaml · knowledge/bundles/",
                },
                {
                  step: "Paso 4 · Perfila y compila",
                  desc: "Ejecuta odkn profile en tus CSV locales y compila todos los artefactos estáticos + preprocesamiento de vistas.",
                  files: "python3 scripts/build_catalog.py --local-only",
                },
              ].map((card) => (
                <div key={card.step} className="rounded-xl border border-slate-200 bg-white p-4 space-y-1.5">
                  <h3 className="font-bold text-[var(--dm-primary)]">{card.step}</h3>
                  <p className="text-xs text-slate-600 leading-relaxed">{card.desc}</p>
                  <p className="text-[11px] font-mono text-[var(--dm-interactive)] break-all pt-1">
                    {card.files}
                  </p>
                </div>
              ))}
            </div>

            <CodeBlock
              label="Checklist completo de réplica local"
              code={`git clone ${repoUrl}.git mi-catalogo
cd mi-catalogo

# 1. Ajusta nombre, URLs, colaboradores e instituciones en config/portal.config.json
# 2. (Opcional) Cambia la paleta de 3 tonos en config/theme.css
# 3. Coloca tus logos WebP/SVG/PNG en config/logos/ (se copian automáticamente a web/public/logos/)
# 4. Compila el catálogo ODKN y construye la SPA
python3 scripts/build_catalog.py --local-only
npm --prefix web ci
npm --prefix web run dev`}
            />

            <div className="flex flex-wrap items-center gap-3 pt-2">
              {isSafeHttpUrl(repoUrl) && (
                <a
                  href={`${repoUrl}/blob/main/docs/REPLICAR.md`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-4 py-2 rounded-lg bg-[var(--dm-interactive)] text-white text-sm font-semibold hover:opacity-95 transition"
                >
                  Abrir docs/REPLICAR.md en GitHub ↗
                </a>
              )}
              <Link
                to="/buscador"
                className="px-4 py-2 rounded-lg border border-slate-200 bg-white text-sm font-semibold text-[var(--dm-primary)] hover:bg-slate-50 transition"
              >
                Probar en el Buscador →
              </Link>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
