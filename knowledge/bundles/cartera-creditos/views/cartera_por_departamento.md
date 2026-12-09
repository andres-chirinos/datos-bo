---
type: View
title: Cartera de Créditos por Departamento (ASFI)
description: Distribución departamental de la cartera de créditos y número de prestatarios del sistema financiero boliviano para el último año disponible.
status: active
tags:
- TLP:CLEAR
- economia
- finanzas
- creditos
- asfi
- departamentos
- bolivia
x-odkn:
  class: computation
  lineage:
  - relation: prov:wasDerivedFrom
    path: /dataset.md
x-datos-bo:
  attributions:
  - name: ASFI
    role: publisher
    uri: https://www.asfi.gob.bo
  - name: Mauricio Foronda
    role: curator
    uri: https://github.com/mauforonda
  - name: Datos Bolivia
    role: contributor
    uri: https://github.com/datos-bolivia
---

# Cartera de Créditos por Departamento (ASFI)

Resumen ejecutable del saldo de cartera de créditos (en millones de bolivianos) y total de prestatarios por departamento en el año más reciente reportado en el histórico ASFI (2012–2021).

```sql
-- source: cartera-creditos:dataset
-- classification: ine-dpa:departamentos
WITH max_yr AS (
  SELECT MAX(TRY_CAST(year AS BIGINT)) AS ultimo_anio
  FROM creditos
)
SELECT TRIM(departamento) AS departamento,
       ROUND(SUM(TRY_CAST(cartera AS DOUBLE)) / 1000000.0, 2) AS cartera_millones_bob,
       SUM(TRY_CAST(prestatarios AS BIGINT)) AS prestatarios,
       COUNT(DISTINCT cod_ine) AS municipios_con_credito
FROM creditos
WHERE departamento IS NOT NULL
  AND TRIM(departamento) <> ''
  AND TRY_CAST(year AS BIGINT) = (SELECT ultimo_anio FROM max_yr)
GROUP BY TRIM(departamento)
ORDER BY cartera_millones_bob DESC;
```

```vega-lite
{
  "$schema": "https://vega.github.io/schema/vega-lite/v5.json",
  "description": "Cartera de créditos (millones BOB) por departamento en el último año registrado",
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
      "field": "cartera_millones_bob",
      "type": "quantitative",
      "title": "Cartera de créditos (millones BOB)"
    },
    "color": { "value": "#004ac6" }
  }
}
```
