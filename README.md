# Datos Bolivia (`catalogo-datamesh`)

Catálogo abierto federado de **Datos Bolivia** sobre **Open Data Knowledge Network (ODKN v0.3)**, dividido en tres capas desacopladas:

1. **Conocimiento (`knowledge/bundles/*` + `bundles.yaml`):** 25 bundles ODKN v0.3 nativos (24 conjuntos de datos de Bolivia + clasificador territorial transversal `ine-dpa` con enlaces `sibling_bundle` por IRI) y registro declarativo de federación externa pineado por commit SHA (`active`/`pending`, política *fail-closed*).
2. **Portal Web Estático Stage B (`config/` + `web/`):** SPA 100% estática (**Vite + React + TypeScript + Tailwind CSS**) con estética editorial **Our World in Data × Stitch** (`#002147` azul marino, `#004ac6` cobalto interactivo, `#b13507` terracota; `Playfair Display` + `Lato` + `JetBrains Mono`) y mapas **OpenStreetMap**. Consume únicamente los artefactos compilados por `odkn catalog export` + `scripts/build_catalog.py`, sin backend ni proxy CORS.
3. **Librería Python `datos-bo` (`packages/datos-bo/`):** extensión de `odkn` con proveedores bolivianos (`firmadigital.bo`, `ciudadaniadigital.bo`, `datos-bo-community`), presets institucionales y **`DatosBoCatalogClient`** preconfigurado para consumir este catálogo (local o vía HTTPS) con verificación SHA-256.

---

## Estructura del Repositorio

```text
catalogo-datamesh/
├── knowledge/bundles/          # 25 bundles ODKN v0.3 independientes (ine-dpa + 24 nodos)
├── bundles.yaml                # Registro de bundles locales y federación externa (SHA-pinned)
├── config/                     # Marca, paleta Stitch × OWID, logos WebP/SVG y destacados
│   ├── portal.config.json
│   ├── theme.css
│   └── logos/
├── docs/REPLICAR.md            # Guía Apache-2.0 de réplica (Fork y Headless UI)
├── packages/datos-bo/          # Extensión Python `datos-bo` sobre `odkn` + cliente de catálogo
├── scripts/
│   ├── build_catalog.py        # Pre-flight `odkn validate` + `odkn catalog export` -> web/public/
│   └── index_github_topic.py   # Descubrimiento mensual fail-closed del topic GitHub `datos-bolivia`
├── web/                        # Portal SPA (Vite + React + TS + Tailwind + MiniSearch + Vistas lazy)
└── .github/workflows/
    ├── deploy.yml              # Build y despliegue fail-closed a GitHub Pages
    └── index-topic-sources.yml # Cron mensual (día 1, 06:00 UTC) para indexar topic `datos-bolivia`
```

## Rutas de Navegación

- **`Inicio` (`/`):** hero editorial **Datos Bolivia**, buscador instantáneo client-side tipo Typesense (MiniSearch con plegado de acentos y `⌘K`), barra compacta de conexión rápida con agentes IA (`Copiar MCP URL` si `mcp_url` está configurado, `Copiar llms.txt`, enlace a `/documentacion?tab=ia`), franjas duales de logos (colaboradores e instituciones fuente), **Conceptos destacados** y **Vistas preprocesadas** (0 KB WASM).
- **`Buscador` (`/buscador`):** vistas `Lista` y `Grafo` (SVG lazy en pantalla completa) con filtros facetados por tipo, fuente, autoría y rol estilo OpenAlex, **Temporalidad y Vigencia** (`¿Sigue vivo?`, periodicidad, rango de años), **Completitud Declarada** y **Completitud Observada / Gobernanza** (`odkn profile`, `drift_status`, `L0`–`L3`, `TLP`).
- **`Explorador` (`/explorador`):** galería ejecutable y **Constructor de cruces** cargado bajo demanda (*lazy*) con **DuckDB-WASM**, **Vega-Lite** (`vega-interpreter`, CSP-safe) y **Leaflet + OpenStreetMap**. Permite unir datasets por conceptos compartidos humanos (p. ej. `Departamento de La Paz`) vía *Crosswalks* sin memorizar códigos, y exportar Markdown ODKN `type: View` o enlaces compartibles con confirmación previa.
- **`Documentación` (`/documentacion`):** guías interactivas de la CLI/SDK `datos-bo`, mapa completo de artefactos ODKN (`join_graph.json`, `llms.txt`), checklist de réplica y referencia completa **Agentes IA y MCP** (`?tab=ia`).
- **`Acerca de` (`/acerca`):** misión, pilares, colaboradores (`DataUMSA`), instituciones fuente y cita académica.
- **Directorios auxiliares:** **`Variables`** (`/variables`, diccionario multi-dimensión y explorador de conceptos compartidos) y **`Fuentes`** (`/fuentes`, directorio de bundles activos y federación).

## Desarrollo Local

```bash
# 1. Compilar los 25 bundles locales hacia web/public/ (sin red)
python3 scripts/build_catalog.py --local-only

# 2. Probar librería Python `datos-bo`
pytest packages/datos-bo/tests

# 3. Probar y levantar el portal SPA
npm --prefix web install
npm --prefix web run test
npm --prefix web run dev
```

## Uso rápido de `datos-bo`

```python
import datos_bo as db

# Cargar datos en 1 línea (con verificación SHA-256 y guardrails L0/TLP)
departamentos = db.load("ine-dpa:departamentos")
hits = db.search("inflacion", entity_type="Dataset")

# Cruzar datasets semánticamente sobre clasificaciones compartidas y Crosswalks verificados
db.joinable("ine-dpa:departamentos")
cruce = db.join("delitos-fiscalia", "ine-dpa:departamentos", on="ine-dpa:departamentos")
```

## Servidor MCP Local y Agentes IA

```bash
# Iniciar servidor MCP local (stdio JSON-RPC 2.0, solo stdlib, fail-closed L0/L1 PUBLIC)
datos-bo mcp

# Apuntar a un fork o directorio compilado local
datos-bo mcp --source https://tu-org.github.io/tu-catalogo
```

El endpoint remoto de solo lectura para chats web (Claude Web, ChatGPT Web) se despliega desde el repositorio independiente `datos-bo-mcp-worker` (Cloudflare Worker) y se habilita opcionalmente mediante `mcp_url` en `config/portal.config.json`.
