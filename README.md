# Datos Bolivia (`catalogo-datamesh`)

Catálogo abierto federado de **Datos Bolivia** sobre **Open Data Knowledge Network (ODKN v0.3)**, dividido en tres capas desacopladas:

1. **Conocimiento (`knowledge/bundles/*` + `bundles.yaml`):** 25 bundles ODKN v0.3 nativos (24 conjuntos de datos de Bolivia + clasificador territorial transversal `ine-dpa` con enlaces `sibling_bundle` por IRI) y registro declarativo de federación externa pineado por commit SHA (`active`/`pending`, política *fail-closed*).
2. **Portal Web Estático Stage B (`config/` + `web/`):** SPA 100% estática (**Vite + React + TypeScript + Tailwind CSS**) basada en el sistema de diseño **Andean Civic Open Data** (Stitch `Datos Bolivia`: `#0f2042`, `#004ac6`, `Newsreader` + `Plus Jakarta Sans` + `Inter`). Consume únicamente los artefactos compilados por `odkn catalog export`, sin backend ni proxy CORS.
3. **Librería Python `datos-bo` (`packages/datos-bo/`):** extensión de `odkn` con proveedores bolivianos (`firmadigital.bo`, `ciudadaniadigital.bo`, `datos-bo-community`), presets institucionales y **`DatosBoCatalogClient`** preconfigurado para consumir este catálogo (local o vía HTTPS) con verificación SHA-256.

---

## Estructura del Repositorio

```text
catalogo-datamesh/
├── knowledge/bundles/          # 25 bundles ODKN v0.3 independientes (ine-dpa + 24 nodos)
├── bundles.yaml                # Registro de bundles locales y federación externa (SHA-pinned)
├── config/                     # Marca, tokens CSS (Andean Civic Open Data) y destacados
│   ├── portal.config.json
│   └── theme.css
├── packages/datos-bo/          # Extensión Python `datos-bo` sobre `odkn` + cliente de catálogo
├── scripts/
│   └── build_catalog.py        # Pre-flight `odkn validate` + `odkn catalog export` -> web/public/
├── web/                        # Portal SPA (Vite + React + TS + Tailwind + MiniSearch + Vistas lazy)
└── .github/workflows/deploy.yml
```

## Rutas de Navegación

- **`Inicio`**: hero editorial **Datos Bolivia**, buscador instantáneo client-side tipo Typesense (MiniSearch con plegado de acentos en español y atajo `⌘K`) entre bundles y conceptos con filtros por tipo, métricas, **Conceptos destacados** y **Vistas destacadas**.
- **`Explorar`**: explorador facetado por tipo, nodo/bundle, nivel Dataspace (`L0`–`L3`), derechos de acceso (`PUBLIC`/`RESTRICTED`/`NON_PUBLIC`) y visibilidad FIRST TLP 2.0.
- **`Vistas`**: galería ejecutable y **Constructor de Vistas** cargado bajo demanda (*lazy*, 0 KB WASM en `Inicio`/`Explorar`) con **DuckDB-WASM** (`eh` single-thread en Worker con timeout y lista blanca `L0`), **Vega-Lite** (`vega-interpreter`, CSP-safe sin `'unsafe-eval'`) y mapas **Leaflet**. Exporta Markdown ODKN `type: View` (`sql`/`vega-lite`/`geojson`) y enlaces compartibles comprimidos con confirmación antes de ejecutar.
- **`Variables`**: diccionario transversal (613+ variables) con enlace directo a clasificaciones territoriales (`ine-dpa:*`).
- **`Nodos`**: directorio de bundles activos y estado de repositorios federados pendientes.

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
