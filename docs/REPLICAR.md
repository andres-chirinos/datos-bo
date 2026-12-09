# Guía de Réplica y Personalización (Fork)

Este repositorio es una **plantilla abierta bajo licencia Apache-2.0** para publicar catálogos de conocimiento y datos federados sobre el estándar **ODKN (Open Data Knowledge Network)** sin necesidad de servidores backend.

Existen dos niveles de réplica según cuánto quieras personalizar:

- **Nivel 1 — Fork con tu marca y tus datos:** conservas esta interfaz (estilo *Our World in Data* × cívico editorial), cambias configuración, paleta, logos y bundles ODKN, y despliegas en GitHub Pages.
- **Nivel 2 — Interfaz propia (Headless):** reutilizas únicamente la tubería de compilación (`odkn catalog export` + `scripts/build_catalog.py`) y consumes los artefactos JSON/NDJSON desde Next.js, Astro, Quarto, Observable o Python.

---

## Nivel 1: Replicar esta plantilla con un Fork

### 1. Haz fork y clona el repositorio

```bash
git clone https://github.com/tu-org/tu-catalogo.git
cd tu-catalogo
```

### 2. Configura identidad, colaboradores e instituciones

Edita [`config/portal.config.json`](../config/portal.config.json):

- `site_title`, `site_tagline`, `site_subtitle`: textos de cabecera, portada y `Acerca de`.
- `catalog_url`, `repository_url`, `doi_url`: URLs públicas y cita académica.
- `mcp_url` *(opcional)*: URL `https://` de un servidor MCP remoto (Cloudflare Worker independiente, p. ej. `datos-bo-mcp-worker`). **En forks estáticos sin Worker, omite o deja vacío `mcp_url`**: todos los botones de MCP remoto se ocultarán automáticamente mientras siguen activos `llms.txt` y `datos-bo mcp --source <tu_catalog_url>`.
- `featured_concept_keys`, `featured_view_keys`: conceptos y vistas destacados en la portada.
- `supporters[]`: instituciones colaboradoras con respaldo oficial (puedes añadir `logo_path: "logos/mi-logo.svg"`).
- `source_institutions[]`: instituciones públicas de las que se recopila información (cada badge enlaza a `/buscador?author=<inst>`).

Coloca los archivos **WebP, SVG o PNG** de logos en `config/logos/` (recomendado: WebP de máx. `224×96 px` o SVG). Durante la compilación, `scripts/build_catalog.py` los copia automáticamente a `web/public/logos/` (y Vite los incluye en `web/dist/logos/`).

### 3. Personaliza la paleta editorial (opcional)

Edita [`config/theme.css`](../config/theme.css). El sistema visual usa tres roles cromáticos sobre papel cálido (`#f8f7f3`):

- `--dm-primary`: azul marino editorial (titulares y estructura).
- `--dm-interactive`: azul cobalto (botones principales, enlaces y grafo).
- `--dm-accent`: terracota (kickers, línea superior y alertas).

### 4. Agrega tus bundles ODKN

1. Crea cada bundle en `knowledge/bundles/<slug>/` con:
   - `index.md` (metadatos del bundle y DID).
   - `dataset.md` (o `departamentos.md`, `classifications/*.md`, `crosswalks/*.md`, `views/*.md`).
   - Opcionalmente `x-datos-bo.attributions` en el frontmatter YAML de tus conceptos primarios para habilitar el filtro de autoría y rol estilo OpenAlex (`publisher`, `curator`, `contributor`, `custodian`).
2. Registra el bundle en [`bundles.yaml`](../bundles.yaml).

Ejemplo mínimo de autoría declarada en el frontmatter de `dataset.md`:

```yaml
x-datos-bo:
  attributions:
    - name: INE
      role: publisher
      uri: https://www.ine.gob.bo
    - name: DataUMSA
      role: curator
      uri: https://github.com/dataumsa
```

> **Nota sobre confianza:** `x-datos-bo.attributions` representa autoría editorial declarada y nunca se mezcla con atestaciones criptográficas DSSE (`doc.attributions`) de ODKN.

### 5. Perfila datos locales y compila el catálogo

Para los bundles que incluyan distribuciones CSV locales, ejecuta `odkn profile` antes de compilar para generar reportes observados reales en `.odkn/drift/*.json`:

```bash
odkn profile knowledge/bundles/ine-dpa
```

Luego compila todos los artefactos estáticos y preprocesa las vistas:

```bash
# Modo sin red (salta vistas con CSV remotos):
python3 scripts/build_catalog.py --local-only

# Modo completo con red (preprocesa series reales de vistas remotas en view_previews.json):
python3 scripts/build_catalog.py
```

Arranca el servidor de desarrollo o compila producción:

```bash
npm --prefix web ci
npm --prefix web run dev
# Producción:
npm --prefix web run build
```

---

## Nivel 2: Qué produce la CLI (para construir tu propia UI)

`odkn catalog export` y `scripts/build_catalog.py` publican un conjunto determinista de archivos estáticos en `web/public/` (copiados a `web/dist/`):

| Archivo | Productor | Contenido |
| --- | --- | --- |
| `catalog_manifest.json` | `odkn catalog export` | Versión ODKN/OKF, conteos globales y rutas de tablas/packs |
| `tables/bundle_summaries.ndjson` | `odkn catalog export` | Resumen de cada bundle registrado |
| `tables/catalog_nodes.ndjson` | `odkn catalog export` | Todos los conceptos (`Dataset`, `View`, `Classification`, `Crosswalk`, `Variable`), TLP, acceso `L0–L3`, `drift_status` y cobertura |
| `tables/catalog_edges.ndjson` | `odkn catalog export` | Aristas del grafo (`skos:exactMatch`, `skos:closeMatch`, `dct:conformsTo`, etc.) |
| `tables/catalog_variables.ndjson` | `odkn catalog export` | Columnas/variables de contratos Table Schema y su clasificación |
| `packs/docs-<slug>-000.json` | `odkn catalog export` | Documentación completa, contratos, SQL/Vega-Lite, `observed_profile` y firmas DSSE (carga bajo demanda) |
| `packs/previews-<slug>-000.json` | `odkn catalog export` | Muestras tabulares ligeras de CSV locales y crosswalks |
| `view_previews.json` | `scripts/build_catalog.py` | Series preprocesadas (`schema_version: "1.0.0"`) para renderizar vistas con 0 KB de WASM |
| `attributions_index.json` | `scripts/build_catalog.py` | Índice (`schema_version: "1.0.0"`) de autorías/roles y señales de completitud declarada vs. observada |
| `join_graph.json` | `scripts/build_catalog.py` | Grafo precomputado (`schema_version: "1.0.0"`) de clasificaciones, conceptos compartidos y pares con SQL CTE reproducible para MCP |
| `federation_status.json` | `scripts/build_catalog.py` | Resumen de validación pre-flight (`odkn validate --check-crosswalk --json`) por bundle |
| `.well-known/odkn.json`, `catalog.jsonld`, `llms.txt`, `llms-full.txt` | `odkn catalog export` + `scripts/build_catalog.py` | Descubrimiento federado, DCAT-AP / Schema.org e índices LLM con URLs absolutas y paridad SHA-256 |

---

## Despliegue en GitHub Pages y PyPI

- **GitHub Pages:** el workflow `.github/workflows/deploy.yml` ejecuta `scripts/build_catalog.py`, corre pruebas, compila `web/dist/` y despliega automáticamente en cada push a `main`.
- **SDK Python (`datos-bo`):** el workflow `.github/workflows/publish-datos-bo.yml` publica en PyPI mediante Trusted Publishing (OIDC) al crear tags `datos-bo-v*`. Si haces un fork para otro país u organización, renombra el paquete en `packages/datos-bo/pyproject.toml` y actualiza la URL por defecto del catálogo.
