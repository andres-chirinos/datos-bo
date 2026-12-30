---
type: View
title: Cruce — Denuncias de Robo por Departamento y Población
description: Comparación departamental que vincula la población oficial del Censo 2024 (INE) con las denuncias de robo registradas por el Ministerio Público.
status: active
tags:
- TLP:CLEAR
- crosswalk
- seguridad
- demografia
- ine
- ministerio-publico
- bolivia
x-odkn:
  class: computation
  lineage:
  - relation: prov:wasDerivedFrom
    path: /departamentos.md
  - relation: prov:wasDerivedFrom
    ref: https://datos.bo/bundles/delitos-fiscalia/dataset
x-datos-bo:
  attributions:
  - name: INE
    role: publisher
    uri: https://www.ine.gob.bo
  - name: Ministerio Público
    role: publisher
    uri: https://www.fiscalia.gob.bo
  - name: Datos Bolivia
    role: curator
    uri: https://github.com/datos-bolivia
---

# Cruce Semántico: Denuncias de Robo vs. Población Departamental

Ejemplo canónico de **interoperabilidad por Crosswalk** en Datos Bolivia: une automáticamente los nombres textuales de departamento en `delitos-fiscalia:dataset` (`LA PAZ`, `POTOSI`, `SANTA CRUZ`) con el clasificador `ine-dpa:departamentos` (`01`–`09`) para calcular la tasa por cada 100.000 habitantes sin memorizar códigos INE.

```sql
-- source: ine-dpa:departamentos (skos:exactMatch)
-- right: delitos-fiscalia:dataset (skos:closeMatch)
-- classification: ine-dpa:departamentos (mode=crosswalk, strategy=aggregated_subquery)
WITH left_ctx AS (
  SELECT
    UPPER(TRIM(CAST(a."codigo_ine" AS VARCHAR))) AS concepto_clave,
    MAX(a.departamento) AS departamento,
    MAX(CAST(a.poblacion_2024 AS BIGINT)) AS poblacion_2024
  FROM "ine_dpa" a
  GROUP BY 1
),
right_ctx AS (
  SELECT
    UPPER(TRIM(CAST(cw.target_code AS VARCHAR))) AS concepto_clave,
    COUNT(*) AS denuncias_robo
  FROM "delitos_fiscalia" b
  JOIN "cw_right" cw ON UPPER(TRIM(CAST(b."hecho_departamento" AS VARCHAR))) = UPPER(TRIM(CAST(cw.source_code AS VARCHAR)))
  GROUP BY 1
)
SELECT
  l.concepto_clave AS codigo_ine,
  l.departamento,
  COALESCE(r.denuncias_robo, 0) AS denuncias_robo,
  l.poblacion_2024,
  ROUND(COALESCE(r.denuncias_robo, 0) * 100000.0 / NULLIF(CAST(l.poblacion_2024 AS DOUBLE), 0), 2) AS tasa_por_100k
FROM left_ctx l
LEFT JOIN right_ctx r ON l.concepto_clave = r.concepto_clave
ORDER BY denuncias_robo DESC;
```

```vega-lite
{
  "$schema": "https://vega.github.io/schema/vega-lite/v5.json",
  "description": "Denuncias de robo por departamento (cruce INE DPA × Fiscalía vía Crosswalk)",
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
      "field": "tasa_por_100k",
      "type": "quantitative",
      "title": "Tasa de Denuncias registradas por cada 100 mil habitantes"
    },
    "color": { "value": "#b13507" }
  }
}
```
