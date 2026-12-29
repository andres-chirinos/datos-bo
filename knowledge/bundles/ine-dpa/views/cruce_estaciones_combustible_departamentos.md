---
type: View
title: Cruce — Estaciones de Servicio por 100 mil Habitantes (INE DPA × ANH)
description: Comparación departamental entre la población oficial 2024 (INE) y la infraestructura de estaciones de servicio autorizadas por la Agencia Nacional de Hidrocarburos (ANH).
status: active
tags:
- TLP:CLEAR
- cruce
- energia
- combustibles
- demografia
- ine
- anh
- departamentos
- bolivia
x-odkn:
  class: computation
  lineage:
  - relation: prov:wasDerivedFrom
    path: /departamentos.md
  - relation: prov:wasDerivedFrom
    ref: https://datos.bo/bundles/oil-stations/dataset
x-datos-bo:
  attributions:
  - name: INE
    role: publisher
    uri: https://www.ine.gob.bo
  - name: ANH
    role: publisher
    uri: https://www.anh.gob.bo
  - name: Sociedatos
    role: curator
    uri: https://github.com/sociedatos
  - name: Datos Bolivia
    role: curator
    uri: https://github.com/datos-bolivia
---

# Cruce Semántico: Estaciones de Servicio por 100 mil Habitantes

Cruce exacto por código departamental INE (`01`–`09`, normalizando `id_departamento` con `LPAD`) entre `ine-dpa:departamentos` y `oil-stations:dataset` para comparar infraestructura de expendio de combustibles frente a la población departamental 2024.

```sql
-- source: ine-dpa:departamentos (skos:exactMatch)
-- right: oil-stations:dataset (skos:exactMatch)
-- classification: ine-dpa:departamentos (mode=exact, strategy=aggregated_subquery)
WITH left_ctx AS (
  SELECT
    LPAD(CAST(TRY_CAST(a."codigo_ine" AS BIGINT) AS VARCHAR), 2, '0') AS concepto_clave,
    MAX(a.departamento) AS departamento,
    MAX(CAST(a.poblacion_2024 AS BIGINT)) AS poblacion_2024
  FROM "ine_dpa" a
  GROUP BY 1
),
right_ctx AS (
  SELECT
    LPAD(CAST(TRY_CAST(b."id_departamento" AS BIGINT) AS VARCHAR), 2, '0') AS concepto_clave,
    COUNT(*) AS estaciones_servicio
  FROM "oil_stations" b
  WHERE b."id_departamento" IS NOT NULL
  GROUP BY 1
)
SELECT
  l.concepto_clave AS codigo_ine,
  l.departamento,
  COALESCE(r.estaciones_servicio, 0) AS estaciones_servicio,
  l.poblacion_2024,
  ROUND(COALESCE(r.estaciones_servicio, 0) * 100000.0 / NULLIF(CAST(l.poblacion_2024 AS DOUBLE), 0), 2) AS estaciones_por_100k
FROM left_ctx l
LEFT JOIN right_ctx r ON l.concepto_clave = r.concepto_clave
ORDER BY estaciones_por_100k DESC;
```

```vega-lite
{
  "$schema": "https://vega.github.io/schema/vega-lite/v5.json",
  "description": "Estaciones de servicio por cada 100 mil habitantes por departamento (INE DPA × ANH)",
  "data": { "name": "table" },
  "mark": { "type": "bar", "cornerRadiusEnd": 3 },
  "encoding": {
    "y": {
      "field": "departamento",
      "type": "nominal",
      "sort": "-x",
      "title": "Departamento"
    },
    "x": {
      "field": "estaciones_por_100k",
      "type": "quantitative",
      "title": "Estaciones por cada 100 mil habitantes"
    },
    "color": { "value": "#b13507" }
  }
}
```
