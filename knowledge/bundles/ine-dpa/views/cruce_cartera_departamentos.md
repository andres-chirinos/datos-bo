---
type: View
title: Cruce — Cartera de Créditos per Cápita por Departamento (INE DPA × ASFI)
description: Comparación territorial que combina la población departamental 2024 (INE) con la cartera de créditos del sistema financiero (ASFI) para calcular el saldo crediticio por habitante.
status: active
tags:
- TLP:CLEAR
- crosswalk
- economia
- finanzas
- creditos
- demografia
- ine
- asfi
- departamentos
- bolivia
x-odkn:
  class: computation
  lineage:
  - relation: prov:wasDerivedFrom
    path: /departamentos.md
  - relation: prov:wasDerivedFrom
    ref: https://datos.bo/bundles/cartera-creditos/dataset
x-datos-bo:
  attributions:
  - name: INE
    role: publisher
    uri: https://www.ine.gob.bo
  - name: ASFI
    role: publisher
    uri: https://www.asfi.gob.bo
  - name: Mauricio Foronda
    role: curator
    uri: https://github.com/mauforonda
  - name: Datos Bolivia
    role: curator
    uri: https://github.com/datos-bolivia
---

# Cruce Semántico: Cartera de Créditos per Cápita por Departamento

Cruce verificado por Crosswalk (`ine-dpa:crosswalks/nombres_a_ine`) entre la población departamental del Censo 2024 (`ine-dpa:departamentos`) y el saldo crediticio más reciente de `cartera-creditos:dataset` (ASFI), normalizando variantes ortográficas como `Potosi` / `Potosí`.

```sql
-- source: ine-dpa:departamentos (skos:exactMatch)
-- right: cartera-creditos:dataset (skos:closeMatch)
-- classification: ine-dpa:departamentos (mode=crosswalk, strategy=aggregated_subquery)
-- cw_right: ine-dpa:crosswalks/nombres_a_ine
WITH left_ctx AS (
  SELECT
    UPPER(TRIM(CAST(a."codigo_ine" AS VARCHAR))) AS concepto_clave,
    MAX(a.departamento) AS departamento,
    MAX(CAST(a.poblacion_2024 AS BIGINT)) AS poblacion_2024
  FROM "ine_dpa" a
  GROUP BY 1
),
max_yr AS (
  SELECT MAX(TRY_CAST(year AS BIGINT)) AS ultimo_anio
  FROM "cartera_creditos"
),
right_ctx AS (
  SELECT
    UPPER(TRIM(CAST(cw.target_code AS VARCHAR))) AS concepto_clave,
    ROUND(SUM(TRY_CAST(b.cartera AS DOUBLE)) / 1000000.0, 2) AS cartera_millones_bob,
    SUM(TRY_CAST(b.prestatarios AS BIGINT)) AS prestatarios
  FROM "cartera_creditos" b
  JOIN "cw_right" cw ON UPPER(TRIM(CAST(b."departamento" AS VARCHAR))) = UPPER(TRIM(CAST(cw.source_code AS VARCHAR)))
  WHERE TRY_CAST(b.year AS BIGINT) = (SELECT ultimo_anio FROM max_yr)
  GROUP BY 1
)
SELECT
  l.concepto_clave AS codigo_ine,
  l.departamento,
  COALESCE(r.cartera_millones_bob, 0) AS cartera_millones_bob,
  COALESCE(r.prestatarios, 0) AS prestatarios,
  l.poblacion_2024,
  ROUND(COALESCE(r.cartera_millones_bob, 0) * 1000000.0 / NULLIF(CAST(l.poblacion_2024 AS DOUBLE), 0), 2) AS cartera_per_capita_bob
FROM left_ctx l
LEFT JOIN right_ctx r ON l.concepto_clave = r.concepto_clave
ORDER BY cartera_per_capita_bob DESC;
```

```vega-lite
{
  "$schema": "https://vega.github.io/schema/vega-lite/v5.json",
  "description": "Población 2024 vs. cartera de créditos (millones BOB) y saldo per cápita por departamento (INE DPA × ASFI)",
  "data": { "name": "table" },
  "mark": { "type": "circle", "opacity": 0.82 },
  "encoding": {
    "x": {
      "field": "poblacion_2024",
      "type": "quantitative",
      "title": "Población 2024 (hab.)"
    },
    "y": {
      "field": "cartera_millones_bob",
      "type": "quantitative",
      "title": "Cartera de créditos (millones BOB)"
    },
    "size": {
      "field": "cartera_per_capita_bob",
      "type": "quantitative",
      "title": "Cartera per cápita (BOB/hab.)"
    },
    "color": { "value": "#004ac6" },
    "tooltip": [
      { "field": "departamento", "type": "nominal", "title": "Departamento" },
      { "field": "poblacion_2024", "type": "quantitative", "title": "Población 2024" },
      { "field": "cartera_millones_bob", "type": "quantitative", "title": "Cartera (M BOB)" },
      { "field": "cartera_per_capita_bob", "type": "quantitative", "title": "Per cápita (BOB)" }
    ]
  }
}
```
