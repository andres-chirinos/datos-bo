---
type: View
title: Potencia Desconectada por Área Eléctrica (CNDC)
description: Suma histórica de megavatios desconectados en eventos mayores del Sistema Interconectado Nacional por área operativa (CNDC).
status: active
tags:
- TLP:CLEAR
- energia
- electricidad
- cndc
- infraestructura
- bolivia
x-odkn:
  class: computation
  lineage:
  - relation: prov:wasDerivedFrom
    path: /dataset.md
x-datos-bo:
  attributions:
  - name: CNDC
    role: publisher
    uri: https://www.cndc.bo
  - name: Datos Bolivia
    role: curator
    uri: https://github.com/datos-bolivia
---

# Eventos Mayores del Sistema Interconectado Nacional (CNDC)

Agregación de megavatios desconectados (`mw_desc`) por área eléctrica del Sistema Interconectado Nacional a partir de reportes diarios del CNDC.

```sql
-- source: despacho-carga:dataset
SELECT area,
       COUNT(*) AS eventos,
       ROUND(SUM(CAST(mw_desc AS DOUBLE)), 2) AS mw_desc
FROM eventos_mayores
WHERE area IS NOT NULL AND mw_desc IS NOT NULL
GROUP BY area
ORDER BY mw_desc DESC
LIMIT 12;
```

```vega-lite
{
  "$schema": "https://vega.github.io/schema/vega-lite/v5.json",
  "description": "Megavatios desconectados por área del Sistema Interconectado Nacional (CNDC)",
  "data": { "name": "table" },
  "mark": { "type": "bar", "cornerRadiusEnd": 3 },
  "encoding": {
    "y": {
      "field": "area",
      "type": "nominal",
      "sort": "-x",
      "title": "Área eléctrica"
    },
    "x": {
      "field": "mw_desc",
      "type": "quantitative",
      "title": "MW desconectados acumulados"
    },
    "color": { "value": "#002147" }
  }
}
```
