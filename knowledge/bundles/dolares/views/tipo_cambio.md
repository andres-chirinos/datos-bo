---
type: View
title: Serie Histórica de Tipo de Cambio (BOB/USD)
description: Evolución del tipo de cambio paralelo (Binance P2P VWAP) en Bolivia sobre distribución L0.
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

Explora la serie temporal cambiaria (VWAP Binance compra en BOB/USD) directamente en el navegador con DuckDB-WASM y Vega-Lite.

```sql
-- source: dolares:dataset
SELECT timestamp, CAST(vwap AS DOUBLE) AS vwap, CAST(median AS DOUBLE) AS median
FROM dataset
WHERE vwap IS NOT NULL
ORDER BY timestamp DESC
LIMIT 300;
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
