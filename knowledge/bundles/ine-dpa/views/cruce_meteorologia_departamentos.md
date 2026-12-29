---
type: View
title: Cruce — Densidad de Estaciones Meteorológicas por Superficie Departamental (INE DPA × SENAMHI)
description: Comparación territorial que relaciona la superficie oficial en km² por departamento (INE) con la red nacional de estaciones meteorológicas del SENAMHI.
status: active
tags:
- TLP:CLEAR
- crosswalk
- clima
- meteorologia
- geografia
- ine
- senamhi
- departamentos
- bolivia
x-odkn:
  class: computation
  lineage:
  - relation: prov:wasDerivedFrom
    path: /departamentos.md
  - relation: prov:wasDerivedFrom
    ref: https://datos.bo/bundles/meteorologia-bolivia/dataset
x-datos-bo:
  attributions:
  - name: INE
    role: publisher
    uri: https://www.ine.gob.bo
  - name: SENAMHI
    role: publisher
    uri: https://senamhi.gob.bo
  - name: Sociedatos
    role: curator
    uri: https://github.com/sociedatos
  - name: Datos Bolivia
    role: curator
    uri: https://github.com/datos-bolivia
---

# Cruce Semántico: Densidad Territorial de Estaciones SENAMHI

Une la superficie oficial en km² de `ine-dpa:departamentos` con las 1.772 estaciones catalogadas en `meteorologia-bolivia:dataset` vía Crosswalk `nombres_a_ine` para medir la densidad de monitoreo climático (estaciones por cada 10.000 km²).

```sql
-- source: ine-dpa:departamentos (skos:exactMatch)
-- right: meteorologia-bolivia:dataset (skos:closeMatch)
-- classification: ine-dpa:departamentos (mode=crosswalk, strategy=aggregated_subquery)
-- cw_right: ine-dpa:crosswalks/nombres_a_ine
WITH left_ctx AS (
  SELECT
    UPPER(TRIM(CAST(a."codigo_ine" AS VARCHAR))) AS concepto_clave,
    MAX(a.departamento) AS departamento,
    MAX(CAST(a.superficie_km2 AS DOUBLE)) AS superficie_km2
  FROM "ine_dpa" a
  GROUP BY 1
),
right_ctx AS (
  SELECT
    UPPER(TRIM(CAST(cw.target_code AS VARCHAR))) AS concepto_clave,
    COUNT(*) AS estaciones,
    COUNT(DISTINCT TRIM(b."nameMunicipality")) AS municipios_cubiertos
  FROM "meteorologia_bolivia" b
  JOIN "cw_right" cw ON UPPER(TRIM(CAST(b."nameDepartment" AS VARCHAR))) = UPPER(TRIM(CAST(cw.source_code AS VARCHAR)))
  GROUP BY 1
)
SELECT
  l.concepto_clave AS codigo_ine,
  l.departamento,
  COALESCE(r.estaciones, 0) AS estaciones,
  COALESCE(r.municipios_cubiertos, 0) AS municipios_cubiertos,
  CAST(l.superficie_km2 AS BIGINT) AS superficie_km2,
  ROUND(COALESCE(r.estaciones, 0) * 10000.0 / NULLIF(l.superficie_km2, 0), 2) AS estaciones_por_10k_km2
FROM left_ctx l
LEFT JOIN right_ctx r ON l.concepto_clave = r.concepto_clave
ORDER BY estaciones_por_10k_km2 DESC;
```

```vega-lite
{
  "$schema": "https://vega.github.io/schema/vega-lite/v5.json",
  "description": "Densidad de estaciones meteorológicas SENAMHI por cada 10.000 km² (INE DPA × SENAMHI)",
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
      "field": "estaciones_por_10k_km2",
      "type": "quantitative",
      "title": "Estaciones por cada 10.000 km²"
    },
    "color": { "value": "#0f766e" }
  }
}
```
