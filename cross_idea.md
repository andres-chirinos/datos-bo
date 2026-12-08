En tu catálogo actual ya tienes la mitad del trabajo resuelto en el grafo compilado (catalog_variables.ndjson + catalog_edges.ndjson): 7 datasets
En tu catálogo, el grafo compilado (`catalog_variables.ndjson` y `catalog_edges.ndjson`) ya resuelve parte del trabajo: 7 datasets apuntan a `ine-dpa:departamentos` y 5 a `ine-dpa:municipios`, cada uno con su predicado semántico (`skos:exactMatch` o `skos:closeMatch`).

El cruce puede hacerse de tres formas, según compartan la misma codificación o solo el mismo concepto.

## 1. Misma codificación: cruce directo

Cuando las variables tienen una correspondencia exacta (`skos:exactMatch`), se puede hacer un JOIN directo, normalizando diferencias físicas de tipo o formato.

Ejemplos del catálogo:

- `bo-mortalidad:dataset` (`cod_ine`, integer) y `cartera-creditos:dataset` (`cod_ine`, integer) apuntan con `skos:exactMatch` a `ine-dpa:municipios`.
- `financial-entities:dataset` (`cod_departamento`, integer de 1 a 9) se puede relacionar con `ine-dpa:departamentos` (`codigo_ine`, string de `"01"` a `"09"`).

Mecánica:

1. Buscar en `catalog_variables.ndjson` las columnas de cada dataset con `classification_node_key == "ine-dpa:departamentos"`.
2. Verificar en `catalog_edges.ndjson` que la relación semántica sea `skos:exactMatch`.
3. Normalizar diferencias de tipo o padding y ejecutar el JOIN en DuckDB o Python. Por ejemplo:

    ```sql
    LPAD(CAST(cod_departamento AS VARCHAR), 2, '0') = codigo_ine
    ```

## 2. Distinta codificación: cruce mediante un Crosswalk

Si las variables usan códigos distintos, se necesita un Crosswalk verificado que relacione ambos códigos.

Ejemplos del catálogo:

- `delitos-fiscalia:dataset` (`hecho_departamento`, texto como `"LA PAZ"`) tiene una relación `skos:closeMatch` con `ine-dpa:departamentos`.
- `oil-stations:dataset` (`id_departamento`, integer) y `universities-institutes:dataset` (`DEPARTAMENTO ID`, integer) usan IDs propios, no necesariamente los del INE, y tienen una relación `skos:closeMatch`.

Mecánica propuesta (estándar ODKN):

1. Publicar un concepto `type: Crosswalk` (por ejemplo, en `ine-dpa/crosswalks/nombres_a_ine.md` o en el bundle del proveedor) con un CSV verificado:

    ```csv
    source_code,target_code,cardinality,valid_from,valid_to,rule_ref
    LA PAZ,02,1:1,2012-01-01,,
    POTOSI,05,1:1,2012-01-01,,
    ```

    Enlazarlo en el frontmatter, mediante `x-odkn.relations`, con `ine-dpa:departamentos`.
2. Validar el Crosswalk durante `odkn catalog export`, indexarlo en `catalog_edges.ndjson` y generar alertas en `inline_crosswalk_warnings` cuando una correspondencia no sea 1:1 (por ejemplo, 1:N, M:N o divisiones históricas de municipios).
3. Resolver el cruce en dos saltos, pasando por el Crosswalk:

    ```sql
    SELECT a.*, b.*
    FROM delitos a
    JOIN crosswalk_nombres cw
      ON UPPER(TRIM(a.hecho_departamento)) = cw.source_code
    JOIN financial_entities b
      ON LPAD(CAST(b.cod_departamento AS VARCHAR), 2, '0') = cw.target_code;
    ```

## 3. Regla de seguridad

- Si ambos lados tienen `skos:exactMatch` o existe un Crosswalk verificado, ejecutar el cruce en modo estricto (`strict=True`).
- Si un lado solo tiene `skos:closeMatch` y no existe un Crosswalk, el modo estricto debe fallar e indicar qué mapeo falta. El matching aproximado por nombre normalizado (sin acentos y en mayúsculas, contra `ine-dpa:departamentos.departamento`) solo se permite si el usuario pasa explícitamente `allow_close_match=True`.

## Exposición en datos-bo y en `/vistas`

En Python (`datos-bo`):

```python
import datos_bo as db

# Ver qué datasets tienen variables clasificadas por departamento.
db.variables(classification="ine-dpa:departamentos")

# Cruce exacto automático: usa el catálogo y el Crosswalk, si existe.
df = db.join("bo-mortalidad", "cartera-creditos", on="ine-dpa:municipios", as_df=True)

# Cruce textual explícito mediante closeMatch.
df = db.join(
     "delitos-fiscalia",
     "financial-entities",
     on="ine-dpa:departamentos",
     allow_close_match=True,
     as_df=True,
)
```

En el portal (`/vistas`), al seleccionar un dataset con variables clasificadas, el Constructor podría sugerir «Cruzar con otro dataset por `ine-dpa:departamentos`» y generar el SQL del JOIN. Debería usar el Crosswalk si está publicado y advertir sobre cardinalidades 1:N o relaciones `skos:closeMatch`.

## Qué falta en ine-dpa

Para habilitar el flujo completo, falta añadir un Crosswalk canónico de nombres y siglas a `codigo_ine` (9 filas, incluidas variantes con y sin acentos, como `POTOSÍ` y `POTOSI`) en `knowledge/bundles/ine-dpa/crosswalks/`. También falta mapear los `id_departamento` de `oil-stations` y `universities-institutes` si sus códigos difieren de `01` a `09`.