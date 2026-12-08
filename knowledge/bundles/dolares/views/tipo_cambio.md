---
type: View
title: Serie Histórica de Tipo de Cambio (BOB/USD)
description: Evolución del tipo de cambio paralelo y referencial en Bolivia en tiempo real sobre distribución
  L0.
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
---

# Serie Histórica de Tipo de Cambio

Explora la serie temporal cambiaria directamente en el navegador con DuckDB-WASM y Vega-Lite.

```sql
-- source: dolares:dataset
SELECT *
FROM dataset
LIMIT 300;
```

```vega-lite
{
  "$schema": "https://vega.github.io/schema/vega-lite/v5.json",
  "description": "Tipo de cambio paralelo y referencial en Bolivia",
  "data": {
    "name": "table"
  },
  "mark": {
    "type": "line"
  },
  "encoding": {
    "x": {
      "field": "fecha",
      "type": "temporal",
      "title": "Fecha"
    },
    "y": {
      "field": "compra",
      "type": "quantitative",
      "title": "BOB / USD"
    }
  }
}
```
