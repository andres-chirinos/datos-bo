---
type: View
title: Actividad Sísmica Anual en Bolivia (Observatorio San Calixto)
description: Evolución anual del número de sismos registrados en Bolivia desde 2009 según los boletines del Observatorio San Calixto.
status: active
tags:
- TLP:CLEAR
- sismologia
- geofisica
- amenazas-naturales
- bolivia
x-odkn:
  class: computation
  lineage:
  - relation: prov:wasDerivedFrom
    path: /dataset.md
x-datos-bo:
  attributions:
  - name: Observatorio San Calixto (OSC)
    role: publisher
    uri: https://www.osc.org.bo/
  - name: Andres Chirinos
    role: curator
    uri: https://github.com/andres-chirinos/sismos
---

# Actividad Sísmica Anual en Bolivia (2009–Presente)

Recuento anual de eventos sísmicos y magnitud promedio registrados por el Observatorio San Calixto sobre `sismology.csv`.

```sql
-- source: sismos:dataset
SELECT SUBSTR(CAST(fecha_hora_registro AS VARCHAR), 1, 4) AS anio,
       COUNT(*) AS eventos,
       ROUND(AVG(TRY_CAST(magnitud AS DOUBLE)), 2) AS magnitud_promedio,
       ROUND(MAX(TRY_CAST(magnitud AS DOUBLE)), 2) AS magnitud_maxima
FROM sismology
WHERE fecha_hora_registro IS NOT NULL
  AND LENGTH(TRIM(CAST(fecha_hora_registro AS VARCHAR))) >= 4
GROUP BY 1
ORDER BY 1 ASC;
```

```vega-lite
{
  "$schema": "https://vega.github.io/schema/vega-lite/v5.json",
  "description": "Eventos sísmicos registrados por año en Bolivia (Observatorio San Calixto)",
  "data": { "name": "table" },
  "mark": {
    "type": "area",
    "line": { "color": "#004ac6", "strokeWidth": 2 },
    "fillOpacity": 0.16,
    "color": "#004ac6"
  },
  "encoding": {
    "x": {
      "field": "anio",
      "type": "ordinal",
      "title": "Año"
    },
    "y": {
      "field": "eventos",
      "type": "quantitative",
      "title": "Eventos sísmicos registrados"
    }
  }
}
```
