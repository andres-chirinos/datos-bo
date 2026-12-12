---
type: View
title: Inflación Interanual de Bolivia (IPC 12 Meses)
description: Evolución mensual de la variación porcentual a 12 meses del Índice de Precios al Consumidor nacional publicada por el INE.
status: active
tags:
- TLP:CLEAR
- economia
- inflacion
- ipc
- ine
- bolivia
x-odkn:
  class: computation
  lineage:
  - relation: prov:wasDerivedFrom
    path: /dataset.md
x-datos-bo:
  attributions:
  - name: INE
    role: publisher
    uri: https://www.ine.gob.bo
  - name: Mauricio Foronda
    role: curator
    uri: https://github.com/mauforonda
---

# Evolución de la Inflación Interanual (IPC Nacional)

Serie histórica mensual del Índice de Precios al Consumidor (IPC) nacional con variación a 12 meses y variación mensual.

```sql
-- source: indicadores-inflacion:dataset
SELECT fecha,
       CAST(variacion_12_meses AS DOUBLE) AS variacion_12_meses,
       CAST(variacion_mensual AS DOUBLE) AS variacion_mensual
FROM ine_ipc_nacional
WHERE fecha IS NOT NULL AND variacion_12_meses IS NOT NULL
ORDER BY fecha ASC;
```

```vega-lite
{
  "$schema": "https://vega.github.io/schema/vega-lite/v5.json",
  "description": "Variación interanual (12 meses) del IPC nacional de Bolivia",
  "data": { "name": "table" },
  "mark": {
    "type": "area",
    "line": { "color": "#b13507", "strokeWidth": 2 },
    "fillOpacity": 0.16,
    "color": "#b13507"
  },
  "encoding": {
    "x": {
      "field": "fecha",
      "type": "temporal",
      "title": "Mes"
    },
    "y": {
      "field": "variacion_12_meses",
      "type": "quantitative",
      "title": "Variación 12 meses (%)"
    }
  }
}
```
