---
type: View
title: Desempeño e Impacto de Universidades e Instituciones Científicas de Bolivia
description: Comparación de producción científica indexada, citas acumuladas, índice h estimado y porcentaje de acceso abierto en las universidades y centros de investigación de Bolivia.
status: active
tags:
- TLP:CLEAR
- ciencia
- universidades
- ror
- departamentos
- bolivia
x-odkn:
  class: computation
  lineage:
  - relation: prov:wasDerivedFrom
    ref: https://andres-chirinos.github.io/ciencia/knowledge/datasets/bolivia-institutions
x-datos-bo:
  attributions:
  - name: OpenAlex / ROR
    role: publisher
    uri: https://ror.org/
  - name: Andres Chirinos
    role: curator
    uri: https://github.com/andres-chirinos/ciencia
  key_insights:
  - Relaciona volumen de publicaciones científicas frente a impacto por citación e índice h estimado en universidades públicas, privadas e institutos de investigación bolivianos.
  - Cada institución está vinculada a su identificador internacional de investigación (ROR) y al código departamental oficial de 2 dígitos (01 a 09).
---

# Universidades e Instituciones Científicas de Bolivia

Perfil bibliométrico comparativo de universidades e institutos de investigación con afiliación en Bolivia.

```sql
-- source: ciencia:datasets/bolivia-institutions
SELECT
  LPAD(TRIM(CAST(codigo_ine_dep AS VARCHAR)), 2, '0') AS codigo_ine,
  COALESCE(NULLIF(TRIM(short_name), ''), TRIM(name)) AS institucion_corto,
  TRIM(name) AS institucion,
  TRIM(department) AS departamento,
  TRY_CAST(works_count AS BIGINT) AS publicaciones,
  TRY_CAST(cited_by_count AS BIGINT) AS citas_acumuladas,
  ROUND(TRY_CAST(oa_rate AS DOUBLE), 1) AS acceso_abierto_pct,
  TRY_CAST(h_index_est AS BIGINT) AS indice_h_estimado
FROM bolivia_institutions
WHERE TRY_CAST(works_count AS BIGINT) > 0
ORDER BY publicaciones DESC;
```

```vega-lite
{
  "$schema": "https://vega.github.io/schema/vega-lite/v5.json",
  "description": "Publicaciones científicas vs. citas acumuladas por institución boliviana",
  "data": { "name": "table" },
  "mark": { "type": "circle", "opacity": 0.82 },
  "encoding": {
    "x": { "field": "publicaciones", "type": "quantitative", "title": "Publicaciones indexadas" },
    "y": { "field": "citas_acumuladas", "type": "quantitative", "title": "Citas recibidas" },
    "size": { "field": "indice_h_estimado", "type": "quantitative", "title": "Índice h estimado" },
    "color": { "field": "departamento", "type": "nominal", "title": "Departamento" },
    "tooltip": [
      { "field": "institucion", "type": "nominal", "title": "Institución" },
      { "field": "publicaciones", "type": "quantitative", "title": "Publicaciones" },
      { "field": "citas_acumuladas", "type": "quantitative", "title": "Citas" }
    ]
  }
}
```
