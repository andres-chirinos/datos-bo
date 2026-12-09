# `datos-bo` — Cliente Python y Extensión ODKN para Datos Bolivia

Librería Python construida sobre [`odkn`](https://github.com/andres-chirinos/odkn) diseñada para **importar, explorar y cruzar datos abiertos de Bolivia en 1–2 líneas**, consumiendo el catálogo estático compilado por `odkn catalog export` (local o vía HTTPS) con verificación SHA-256 y política *fail-closed* TLP / Dataspace.

## Instalación

```bash
# Núcleo ultraligero (stdlib + odkn)
pip install datos-bo

# Con soporte para DataFrames o SQL DuckDB / Parquet
pip install "datos-bo[pandas]"
pip install "datos-bo[duckdb]"
pip install "datos-bo[all]"
```

## Uso en 1–2 líneas

```python
import datos_bo as db

# 1. Cargar datos directamente (lista de diccionarios o DataFrame con as_df=True)
departamentos = db.load("ine-dpa:departamentos")
reservas = db.load("bcb-semanal", limit=50, as_df=True)

# 2. Buscar datasets, bundles y vistas (insensible a tildes en español)
db.search("inflacion", entity_type="Dataset")

# 3. Descubrir cruces semánticos y unir datasets automáticamente (exactMatch o Crosswalk verificado)
db.joinable("ine-dpa:departamentos")
sql = db.join_sql("delitos-fiscalia", "ine-dpa:departamentos", on="ine-dpa:departamentos")
cruce = db.join("delitos-fiscalia", "ine-dpa:departamentos", on="ine-dpa:departamentos")
```

### Política estricta de cruces semánticos

- **`skos:exactMatch`**: cruce directo normalizado (`LPAD` / mayúsculas) permitido por defecto.
- **`Crosswalk` verificado compatible**: cruce automático de 2 saltos (p. ej. `ine-dpa:crosswalks/nombres_a_ine` para variables textuales `skos:closeMatch`).
- **`skos:closeMatch` sin Crosswalk compatible** (p. ej. códigos numéricos no verificados): **bloqueado por defecto (*fail-closed*)**; requiere `allow_close_match=True` explícito.

## CLI

```bash
datos-bo catalog info
datos-bo catalog search "censo" --type Dataset
datos-bo catalog load ine-dpa:departamentos --limit 9
datos-bo catalog joinable ine-dpa:departamentos
datos-bo catalog join delitos-fiscalia ine-dpa:departamentos --on ine-dpa:departamentos --sql-only
datos-bo catalog views
datos-bo catalog variables --classified
datos-bo mcp
datos-bo validate knowledge/bundles/ine-dpa
```

## Servidor MCP local (stdio)

`datos-bo mcp` expone un servidor **Model Context Protocol (MCP)** sobre `stdio` (stdlib puro, política *fail-closed* `allow_external_llm_context=True` y `L0`/`PUBLIC`) para clientes como Antigravity, Claude Desktop, Cursor, VS Code o Codex:

```json
{
  "mcpServers": {
    "datos-bo": {
      "command": "datos-bo",
      "args": ["mcp"]
    }
  }
}
```

## Publicación en PyPI (OIDC Trusted Publishing)

El workflow [publish-datos-bo.yml](https://github.com/andres-chirinos/datos-bo/blob/main/.github/workflows/publish-datos-bo.yml) valida la paridad de versión, ejecuta pruebas, compila `sdist` + `wheel` y publica vía OIDC Trusted Publishing (TestPyPI / PyPI):

```bash
# Compilación local de artefactos de distribución
python -m build --outdir packages/datos-bo/dist packages/datos-bo

# Disparo de release por tag anotado en main
git tag -a datos-bo-v0.3.0 -m "Release datos-bo 0.3.0"
git push origin datos-bo-v0.3.0
```
