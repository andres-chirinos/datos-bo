# Catálogo Federado DataMesh Bolivia (`catalogo-datamesh`) — Portal Estático Stage B sobre `odkn catalog export`

* **Author:** andreschirinos
* **Date:** 2026-12-07

## Overview

`catalogo-datamesh` será un repositorio limpio y desacoplado en dos capas: (1) una capa de conocimiento multi-bundle nativa en ODKN v0.3 (`knowledge/bundles/*` + registro federado `bundles.yaml`) y (2) un portal web 100% estático (Stage B, Vite + React + TypeScript + Tailwind CSS) que renderiza exclusivamente los artefactos compilados por `odkn catalog export` (`catalog_manifest.json`, `tables/*.ndjson`, `packs/*.json` y `discovery/*`), sin leer jamás directamente `knowledge/` ni requerir servidor backend.

El portal sirve a ciudadanos, periodistas de datos, analistas y agentes LLM. Expone navegación de una sola palabra en español (`Inicio`, `Explorar`, `Vistas`, `Variables`, `Nodos`), búsqueda instantánea client-side tipo Typesense entre bundles y conceptos con filtros por tipo y facetas Dataspace (`trust_tier`, `effective_tlp`, `L0`–`L3`, `access_rights`), rutas de descubrimiento en raíz (`/.well-known/odkn.json`, `/catalog.jsonld`, `/llms.txt`, `/llms-full.txt`), y una ruta `Vistas` cargada bajo demanda (*lazy*) con DuckDB-WASM, Vega-Lite y mapas sobre distribuciones `L0` con CORS abierto.

---

## Analysis

Siete revisiones independientes en paralelo (`design`, `codebase-details`, `zoom-out`, `comprehension`, `implementation-readiness`, `structural`, `inventive-catalyst`) auditaron la hipótesis contra la implementación real de Stage A en `odkn` (PR #3) y los 24 nodos existentes en `knowledge/nodes/`. Los hallazgos consolidados y sin duplicados revelan cuatro bloques de riesgo que deben resolverse antes del diseño formal (`/egm-draft`):

### 1. Bugs reales en Stage A (`odkn`) que bloquean el contrato multi-bundle y `type: View`
La auditoría línea por línea de `odkn` detectó 4 desajustes concretos en el compilador Stage A que afectan directamente este catálogo:
1. **`periodicity` siempre `null` (`catalog_export.py:285`):** `odkn-frontmatter.schema.json` ubica `accrual_periodicity` bajo `x-odkn.coverage.temporal.accrual_periodicity`, pero `catalog_export.py:285` lee `cov.get("accrual_periodicity")` en el nivel padre. Los 6 nodos con periodicidad declarada exportarían `null` hasta parchar Stage A.
2. **`classification_node_key` e `inline_crosswalk_warnings` rotos entre bundles hermanos (`catalog_export.py:983, 1020-1027, 1304-1347`):** Las guardas `t_slug == pb.slug` y `ts == pb.slug` impiden que una `Variable` en un bundle de datos enlace su `classification_node_key` o herede alertas de `Crosswalk` desde el bundle hermano `ine-dpa`. Además, `_resolve_external_or_sibling_target` (`catalog_export.py:489-539`) no expande CURIEs (`x-odkn.prefixes`), por lo que toda relación entre bundles debe usar IRIs `https://` completas.
3. **`_resolve_odkn_category` ignora `x-odkn.class` y `type_map` (`catalog_export.py:247-254`):** Lee una clave no documentada `x-odkn.category` en lugar de `x-odkn.class` y omite `x-odkn.type_map` del `index.md` raíz. Así, `type: View` cae a `odkn_category = "generic"` (y si declara `x-odkn.lineage`, `validate_bundle.py:361-371` emite `ODKN-W002`). El SPA debe filtrar vistas por `okf_type == "View"` y/o parchar Stage A antes del primer release.
4. **`sources[].uri` descartado silenciosamente (`catalog_export.py:1130`):** El compilador solo lee `path | ref | url` e ignora `uri`, usado hoy en 3 nodos (`datos-gob-bo`, `geobolivia-geoserver`, `geonode_aerodromos`).

### 2. Bloqueadores reales en los 24 nodos existentes de `knowledge/nodes/`
1. **`index.md` reservado y reescritura de Capas 2/3 en los 24 nodos:** OKF omite todo `index.md` como concepto (`is_reserved_nav_path`, `allow_typed_subdir_index=False`), lo que provoca 48 errores `ODKN-E003 ORPHAN_DESCRIPTOR`. Cada nodo debe separarse en `index.md` raíz del bundle (metadatos `bundleXOdkn`, sin `type`) + un concepto no-`index` (p. ej. `dataset.md`), reubicando sus `.odkn/{access,policy}/` y limpiando prefijos `nodes/<slug>/` en `contract_ref`/`distribution_ref`.
2. **`censo-2024/datapackage.yaml` rompe `odkn catalog export`:** Tiene 16,657 líneas y excede `CONTRACT_MAX_YAML_NODES = 10_000` (`yaml_parser.py:76`), provocando `ContractParseError` no capturado (exit 2). Además anida `resources[].resources[]` (extrae 0 campos) y contiene códigos con ceros iniciales sin comillas (`08`, `09`, `080101`). Debe aplanarse a recursos Frictionless de primer nivel con archivos externos `<tabla>.schema.json` (JSON evita el límite YAML y mantiene compatibilidad con `FrictionlessContractAdapter`).
3. **Realidad CORS en las 24 fuentes actuales:** Solo 2 nodos tienen CSV local (generan `packs/previews-*.json`) y solo **10 nodos** apuntan a `raw.githubusercontent.com` con CORS confiable para DuckDB-WASM. Cinco apuntan a Kaggle (bloqueado por auth/HTML), `censo-2024` a `.zip` en GitHub Releases (redirección CORS + DuckDB-WASM no lee CSVs globbed dentro de ZIP remoto), 2 a Google Sheets `/pub`, 1 a `github.com/.../raw/...` (reescribir a `raw.githubusercontent.com`) y 3 a hosts `.gob.bo` sin CORS verificado.
4. **Higiene heredada:** 12 nodos apuntan al eliminado `/classifications/ine_dpa/*.md`; 4 conceptos SKOS (`agetic-data`, `air_quality`) usan el prefijo `theme:` no declarado en su bundle (`ODKN-E004`); 22/24 nodos contienen bloques `ojs` muertos (`datamesh.query`); 4 nodos tienen `knowledge/context.md` obsoletos con errores de copy-paste (Perú/SENAMHI dentro de `oil_stations`); y `knowledge/index.md` lista 7 carpetas inexistentes mientras omite `delitos-fiscalia`.

### 3. Contradicciones técnicas, seguridad y modelo operativo
1. **Seguridad del Constructor de Vistas en el navegador (Crítico):** Ejecutar `sql`, `vega-lite`, `geojson` y Markdown provenientes de bundles federados externos o de URLs compartidas en el origen del portal abre vectores de XSS, SSRF en navegador (`read_csv('http://127.0.0.1:...')`, `data.url` en Vega-Lite) y DoS/OOM.
   - *Mitigación obligatoria:* sanitizar todo Markdown (`rehype-sanitize`/`DOMPurify`, cero HTML crudo); ejecutar Vega-Lite con `vega-interpreter` (sin `'unsafe-eval'` en CSP), prohibir `data.url` y tooltips HTML crudos, restringir `href` a `https:`; correr DuckDB-WASM en Web Worker dedicado con timeout (terminar y reiniciar worker), `SET memory_limit`, límite de filas y lista blanca estricta de URLs `L0` HTTPS presentes en el catálogo (`credentials: 'omit'`, bloqueando `localhost`/RFC1918); jamás auto-ejecutar SQL/Vega/GeoJSON desde parámetros de URL sin confirmación explícita del usuario; limitar URLs compartibles a 4 KB (`deflate-raw` + base64url) prohibiendo GeoJSON embebido en URL o >25 KB en Markdown.
2. **DuckDB-WASM vs. GitHub Pages (sin COOP/COEP):** GitHub Pages no permite cabeceras HTTP personalizadas (`COOP`/`COEP` requeridas por `SharedArrayBuffer`), y activar `coi-serviceworker` rompe tiles de mapas y descargas externas sin cabecera `CORP`.
   - *Transformación inventiva (Extracción + Acción Preliminar):* fijar exclusivamente el bundle single-threaded `eh` de DuckDB-WASM auto-hospedado en el build (sin `SharedArrayBuffer`, cero COOP/COEP), cargado de forma diferida solo en `/vistas` (excluido de `modulePreload` para garantizar 0 KB WASM en `Inicio`/`Explorar`). Para distribuciones sin CORS o `.zip`, mostrar estado explícito accionable ("No consultable en navegador — Descargar o ejecutar en DuckDB CLI") con snippet copiable y respaldo a `packs/previews-*.json` si existe (con banner visible de "Muestra truncada" y cast de tipos desde `previewColumn.logical_type`).
3. **Bijectividad estricta vs. autoría real de `type: View`:** Intentar que un constructor visual reescriba bidireccionalmente SQL, Vega-Lite y GeoJSON arbitrarios produce parsers frágiles que destruyen código editado a mano.
   - *Transformación inventiva (Inversión + Segmentación):* el archivo Markdown `type: View` (`code_blocks` + frontmatter) es la única fuente de verdad. El constructor visual edita un subconjunto declarativo canónico (filtros, columnas, tipo de gráfica/mapa) emitiendo bloques `sql` + `vega-lite` + `geojson` limpios, y degrada sin pérdida a modo editor de código cuando abre una vista avanzada escrita a mano. Además, `code_blocks` solo captura el primer token del fence (`domain/catalog_rules.py:22`), por lo que la vinculación de alias SQL a `node_key` debe declararse de forma estructurada (p. ej. comentarios de cabecera SQL o `x-odkn.relations`/`lineage` + convención determinista) para no perder trazabilidad del grafo.
4. **Secuestro editorial de `Inicio` y acoplamiento de `featured`:** Leer `tags: [featured]` desde `tags_pipe` de cualquier repo externo federado permite que un tercero se autopromueva en la portada del portal e impide que los forks curen su propia portada sin mutar bundles upstream.
   - *Resolución:* mover la curación de portada a `portal.config.json` (`featured_concept_keys`, `featured_view_keys`) — o restringir el tag `featured` exclusivamente a bundles locales/aprobados — con fallback determinista por tipo/actualización cuando la lista esté vacía.
5. **Despliegue estático, `basePath`, RFC 8615, caché y PWA heredado:**
   - `discovery/.well-known/odkn.json` emite rutas relativas `../catalog_manifest.json` y `../catalog.jsonld` (`catalog_rules.py:968-973`). En despliegue en raíz (`basePath: "/"` + `.nojekyll`), el build debe aplanar `discovery/*` junto a `catalog_manifest.json`, `tables/` y `packs/` en `/`. En forks bajo subruta (`/<repo>/`), reescribir rutas relativas con `basePath` documentando que RFC 8615 `/.well-known/` exige dominio raíz.
   - Para evitar HTTP 404 en recargas/enlaces profundos en GitHub Pages y preservar descubrimiento básico de crawlers, pre-generar shells HTML estáticos por ruta principal (`/explorar/index.html`, `/vistas/index.html`, `/variables/index.html`, `/nodos/index.html`) + `404.html` consciente de `basePath`, o usar enrutamiento hash si se prioriza cero mantenimiento en forks.
   - Cache split-brain (GitHub Pages `max-age=600`): agregar `?v=<sha256.slice(0,12)>` desde `catalog_manifest.json` a cada fetch de tablas/packs y manejar desajustes con banner de recarga.
   - Si se publica en el mismo dominio del portal PWA anterior (`datos.bo`), incluir un Service Worker kill-switch que desregistre el SW heredado y limpie cachés viejos.
6. **Rendimiento de búsqueda client-side y presupuesto inicial:** Indexar `catalog_variables.ndjson` al arrancar `Inicio` degradará carga y memoria en móviles conforme crezcan los bundles (especialmente con el censo).
   - *Resolución:* usar un único motor ligero (**MiniSearch**, ~7 KB gzip, plegado de acentos/diacríticos en español `NFD`, pre-split de `*_pipe`) en dos niveles: índice Tier-1 inmediato (`bundle_summaries` + `catalog_nodes`) para `Inicio`/`Explorar`, e índice Tier-2 lazy en Web Worker para `Variables` (excluyendo listas largas de `enum`/`valueLabels`).
7. **Frontera de monorepo forkeable, federación fail-closed y UX de términos:**
   - Separar estrictamente 4 capas en el repo: `knowledge/` (datos + `bundles.yaml`), `config/` (`portal.config.json` + tokens CSS propios del fork), `web/` (motor SPA agnóstico del dominio) y `.build/` (output efímero gitignored de `odkn catalog export`).
   - En CI, ejecutar `odkn validate --check-crosswalk --json` por bundle antes de `odkn catalog export --no-default-trust-config --now <SOURCE_DATE_EPOCH> --audit-report <ruta-externa>` y fijar `odkn` por commit SHA inmutable (40 hex) o wheel con hash hasta la publicación en PyPI. Definir explícitamente el comportamiento de `pending` en `bundles.yaml` (no se descarga ni entra al índice; aparece solo como estado informativo en `Nodos` si se muestra) y documentar procedimiento rápido de reversión a `pending` si un repo externo se cae.
   - En UX, traducir siglas Dataspace (`L0`–`L3`, `TLP:CLEAR`, `access_rights`, `trust_tier`) a etiquetas humanas en español (máximo 2 badges primarios + glosario en popover), dar explicación y ruta de solicitud en tarjetas *metadata-only*, añadir subtítulos de 1 línea en cada pestaña (`Inicio`, `Explorar`, `Vistas`, `Variables`, `Nodos`) compartiendo un único motor de filtros/URLs canónicas, y separar en `/vistas` el modo lectura/galería del modo opt-in "Crear / Editar vista".

### Ideal Final Result (IFR)
Un repositorio limpio en `catalogo-datamesh` donde los datos ODKN v0.3, la federación externa pineada por SHA y el motor de portal estático están desacoplados por el contrato versionado `odkn-catalog-export.schema.json`: `Inicio` y `Explorar` cargan en <200 KB gzip con búsqueda instantánea en español y cero WASM; `Vistas` carga DuckDB-WASM (`eh`), Vega-Lite (`vega-interpreter`) y Leaflet bajo demanda dentro de un sandbox seguro; cada fallo CORS o de validación falla con diagnóstico accionable y cero fuga de datos restringidos.

---

## Goals vs. Non-Goals

* **In-Scope Goals:**
  - Repo limpio con separación estricta `knowledge/` + `config/` + `web/` + `.build/` (gitignored).
  - Parches mínimos previos en Stage A (`odkn`) para `accrual_periodicity`, `x-odkn.class`/`type_map`, `classification_node_key` entre bundles hermanos y `sources[].uri` (o workaround documentado si se difiere).
  - Migración determinista y auditada (conteos + paridad SHA-256) de los nodos locales hacia `knowledge/bundles/*` + recreación de `ine-dpa` con IRIs `https://`, pasando `odkn validate` con 0 errores y aplanando `censo-2024/datapackage.yaml` a JSON schemas externos.
  - Federación externa declarativa en `bundles.yaml` (`active` pineados por commit SHA de 40 hex + `pending` excluidos) con pre-flight por bundle, cuotas de tamaño y build fail-closed reproducible.
  - Portal SPA estático (Vite + React + TypeScript + Tailwind CSS) con navegación de 1 palabra (`Inicio`, `Explorar`, `Vistas`, `Variables`, `Nodos`), búsqueda client-side en español con facetas (Tier-1 inmediato + Tier-2 lazy en worker), descubrimiento en raíz (`/.well-known/odkn.json`, `/catalog.jsonld`, `/llms.txt`, `/llms-full.txt`), y badges humanos de confianza/Dataspace (`L0`–`L3`, `TLP`, `access_rights`).
  - Ruta `/vistas` separada en Galería de vistas + Constructor opt-in con DuckDB-WASM (`eh` single-threaded en Worker), Vega-Lite (`vega-interpreter`) y mapa 2D (Leaflet) bajo sandbox estricto de URLs/CSP/timeout, exportando Markdown ODKN `type: View` (`sql`/`vega-lite`/`geojson`).
* **Out-of-Scope Non-Goals:**
  - Servidores backend, hosting de Typesense externo, proxy CORS externo o bases de datos en servidor.
  - Empaquetado Electron de escritorio y PWA offline compleja en v1 (solo kill-switch SW si reemplaza el dominio PWA heredado).
  - Ejecución en vivo de bloques legacy ` ```ojs ` (`datamesh.query` / Observable runtime).
  - Compilación de bundles `TLP:AMBER`/`TLP:RED` o publicación de datos restringidos `L2`/`L3` más allá de tarjetas *metadata-only* cuando el operador habilite explícitamente `TLP:GREEN`.
  - Consulta en navegador de archivos `.zip` remotos con CSVs globbed o fuentes institucionales sin CORS (en v1 muestran descarga directa + comando local `duckdb`/`odkn`).

---

## Alternatives Weighed

- **Solo portal reutilizable sin `knowledge/` propio (o dos repos desde día 1):** *Rejected by author:* se prefiere monorepo dual desacoplado para desarrollar y validar el primer catálogo real junto al portal Stage B, manteniendo frontera estricta vía `odkn catalog export` para permitir extracción futura.
- **Un solo bundle ODKN monolítico en `knowledge/`:** *Rejected by author:* se optó por multi-bundle nativo (`knowledge/bundles/<nodo>/` + `knowledge/bundles/ine-dpa/`) para ejercer desde día 1 las capacidades multi-bundle y `sibling_bundle` del compilador.
- **Astro 5 SSG en lugar de SPA Vite + React:** *Rejected by author:* se eligió SPA pura Vite + React + TypeScript + Tailwind cargando `catalog_manifest.json`, tablas NDJSON y packs JSON directamente en cliente para desacoplar actualizaciones de datos del rebuild del bundle JS.
- **Servidor Typesense externo (o conector híbrido):** *Rejected by author:* se prioriza despliegue 100% estático sin infraestructura ni API keys externas, replicando la UX de búsqueda instantánea con facetas en cliente.
- **Pre-filtro con cuarentena silenciosa para repos externos rotos:** *Rejected by author:* se impuso política fail-closed estricta con estados explícitos `active`/`pending` en `bundles.yaml` para preservar determinismo del build.
- **Guardar especificaciones de `View` en `x-view:` frontmatter o JSON fuera de ODKN:** *Rejected by author:* se eligió representar `type: View` exclusivamente con bloques Markdown estándar (` ```sql `, ` ```vega-lite `, ` ```geojson `) capturados en `docItem.code_blocks` sin alterar el schema de `odkn`.
- **Cortar completamente el Constructor de Vistas de v1 (recomendación de lens Contrarian/YAGNI):** *Pendiente de decisión del autor:* el revisor `egm-zoom-out` argumenta entregar primero el catálogo core (Fases 1–2) y diferir el Constructor de Vistas interactivo a Fase 3 / v1.1 para reducir el riesgo de entrega de meses a días.

---

## Key Decisions & Staging for Next Steps

Decisiones abiertas por confirmar antes de pasar a `/egm-draft`:
1. **Plan por fases vs. entrega única:** ¿Ejecutar en 3 hitos secuenciales — **Hito 1:** parches Stage A en `odkn` + migración verificada de bundles + CI `odkn catalog export`; **Hito 2:** SPA core (`Inicio`, `Explorar`, `Variables`, `Nodos`, búsqueda Tier-1/Tier-2, fichas y descubrimiento en raíz); **Hito 3:** `Vistas` galería + Constructor sandboxed (DuckDB-WASM `eh` + Vega-Lite `vega-interpreter` + Leaflet) — o todo acoplado?
2. **Parches Stage A en `odkn`:** ¿Corregir los 4 bugs encontrados en `odkn` (`accrual_periodicity`, `x-odkn.class`/`type_map`, `classification_node_key` cross-bundle, `sources[].uri`) directamente en PR #3 antes de iniciar `catalogo-datamesh`?
3. **Curación de `featured`:** ¿Cambiar `featured` de `tags_pipe` (riesgo de secuestro por repos externos) a lista blanca en `portal.config.json` (o restringirlo solo a bundles locales)?
4. **Fijar librerías y hosting:** Confirmar **MiniSearch** (búsqueda), **Leaflet** (mapas 2D + proveedor de tiles OSS sin API key), origen de despliegue (dominio raíz `basePath: "/"` vs subruta `/catalogo-datamesh/`), y si el dominio reemplaza el PWA heredado (requiriendo kill-switch SW).
5. **Alcance de migración de `ojs` y nodos faltantes:** Qué hacer con los 22 bloques legacy ` ```ojs ` (limpiar o migrar 2–3 de los 10 nodos CORS-compatibles a conceptos `type: View` iniciales) y confirmar exclusión de las 7 carpetas inexistentes listadas en `knowledge/index.md` + limpieza de los 4 `knowledge/context.md` corruptos.
