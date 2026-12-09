---
type: View
title: Cruce Municipal — Defunciones Registradas por Municipio (INE DPA × SERECÍ)
description: Vista multi-dataset municipal (skos:exactMatch por código INE de 6 dígitos) que une el clasificador oficial de 343 municipios con el registro civil de defunciones SERECÍ.
status: active
tags:
- TLP:CLEAR
- cruce
- municipios
- salud
- demografia
- mortalidad
- ine
- sereci
- bolivia
x-odkn:
  class: computation
  lineage:
  - relation: prov:wasDerivedFrom
    path: /municipios.md
  - relation: prov:wasDerivedFrom
    ref: https://datos.bo/bundles/bo-mortalidad/dataset
x-datos-bo:
  attributions:
  - name: INE
    role: publisher
    uri: https://www.ine.gob.bo
  - name: SERECÍ (OEP)
    role: publisher
    uri: https://www.oep.org.bo
  - name: Sociedatos
    role: curator
    uri: https://github.com/sociedatos
  - name: Datos Bolivia
    role: curator
    uri: https://github.com/datos-bolivia
---

# Cruce Semántico Municipal: Defunciones Registradas (INE DPA × SERECÍ)

Une de forma exacta (`skos:exactMatch`) los 343 municipios oficiales de `ine-dpa:municipios` con los registros vitales de `bo-mortalidad:dataset` (`registro.civil.csv`), normalizando los códigos municipales `cod_ine` a 6 dígitos (`LPAD(..., 6, '0')`).

```sql
-- source: ine-dpa:municipios (skos:exactMatch)
-- right: bo-mortalidad:dataset (skos:exactMatch)
-- classification: ine-dpa:municipios (mode=exact, strategy=aggregated_subquery)
WITH left_ctx AS (
  SELECT
    LPAD(TRIM(CAST(a."codigo_ine" AS VARCHAR)), 6, '0') AS concepto_clave,
    MAX(a.municipio) AS municipio,
    MAX(a.departamento) AS departamento
  FROM "ine_dpa" a
  GROUP BY 1
),
right_ctx AS (
  SELECT
    LPAD(CAST(TRY_CAST(b."cod_ine" AS BIGINT) AS VARCHAR), 6, '0') AS concepto_clave,
    SUM(TRY_CAST(b.decesos AS BIGINT)) AS decesos_totales,
    COUNT(*) AS registros_mensuales
  FROM "bo_mortalidad" b
  WHERE b."cod_ine" IS NOT NULL
  GROUP BY 1
)
SELECT
  l.municipio || ' (' || l.departamento || ')' AS municipio_etiqueta,
  l.concepto_clave AS codigo_ine,
  l.departamento,
  r.decesos_totales,
  r.registros_mensuales
FROM left_ctx l
JOIN right_ctx r ON l.concepto_clave = r.concepto_clave
ORDER BY r.decesos_totales DESC
LIMIT 15;
```

```vega-lite
{
  "$schema": "https://vega.github.io/schema/vega-lite/v5.json",
  "description": "Top 15 municipios de Bolivia por defunciones registradas en SERECÍ (cruce INE DPA × bo-mortalidad)",
  "data": { "name": "table" },
  "mark": { "type": "bar", "cornerRadiusEnd": 3 },
  "encoding": {
    "y": {
      "field": "municipio_etiqueta",
      "type": "nominal",
      "sort": "-x",
      "title": "Municipio"
    },
    "x": {
      "field": "decesos_totales",
      "type": "quantitative",
      "title": "Defunciones acumuladas registradas"
    },
    "color": { "value": "#9f1239" }
  }
}
```
