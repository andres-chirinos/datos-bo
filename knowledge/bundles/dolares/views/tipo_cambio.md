---
type: View
title: Serie Histórica de Tipo de Cambio (BOB/USD)
description: Evolución diaria del tipo de cambio referencial digital (BOB/USD, promedio ponderado por volumen y mediana) en Bolivia.
status: active
tags:
- TLP:CLEAR
- economia
- tipo-cambio
- divisas
x-odkn:
  class: computation
  lineage:
  - relation: prov:wasDerivedFrom
    path: /dataset.md
x-datos-bo:
  attributions:
  - name: Mauricio Foronda
    role: curator
    uri: https://github.com/mauforonda/dolares
  - name: Datos Bolivia
    role: contributor
    uri: https://github.com/datos-bolivia
---

# Serie Histórica de Tipo de Cambio

Serie histórica diaria del tipo de cambio digital de compra (BOB por USD, promedio ponderado por volumen y cotización mediana).

```sql
-- source: dolares:dataset
SELECT
  SUBSTR(CAST(timestamp AS VARCHAR), 1, 10) AS timestamp,
  ROUND(AVG(TRY_CAST(vwap AS DOUBLE)), 2) AS vwap,
  ROUND(AVG(TRY_CAST(median AS DOUBLE)), 2) AS median
FROM dataset
WHERE TRY_CAST(vwap AS DOUBLE) IS NOT NULL
  AND timestamp IS NOT NULL
GROUP BY 1
ORDER BY 1 ASC;
```

```vega-lite
{
  "$schema": "https://vega.github.io/schema/vega-lite/v5.json",
  "description": "Tipo de cambio paralelo (VWAP BOB/USD) en Bolivia",
  "data": {
    "name": "table"
  },
  "mark": {
    "type": "line",
    "tooltip": true
  },
  "encoding": {
    "x": {
      "field": "timestamp",
      "type": "temporal",
      "title": "Fecha"
    },
    "y": {
      "field": "vwap",
      "type": "quantitative",
      "title": "BOB / USD (VWAP)"
    }
  }
}
```
