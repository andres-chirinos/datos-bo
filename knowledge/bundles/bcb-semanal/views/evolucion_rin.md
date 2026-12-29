---
type: View
title: Evolución de Reservas Internacionales (BCB)
description: Serie temporal interactiva de Reservas Internacionales Netas del Banco
  Central de Bolivia.
status: active
tags:
- TLP:CLEAR
- economia
- bcb
- reservas
x-odkn:
  class: computation
  lineage:
  - relation: prov:wasDerivedFrom
    path: /dataset.md
x-datos-bo:
  attributions:
  - name: BCB
    role: publisher
    uri: https://www.bcb.gob.bo
  - name: Mauricio Foronda
    role: curator
    uri: https://github.com/mauforonda
  - name: Datos Bolivia
    role: contributor
    uri: https://github.com/datos-bolivia
---

# Evolución de Reservas Internacionales (BCB)

Consulta en vivo sobre el CSV público semanal del BCB.

```sql
-- source: bcb-semanal:dataset
SELECT
  SUBSTR(CAST(fecha AS VARCHAR), 1, 7) || '-01' AS fecha,
  TRIM(CAST(tipo AS VARCHAR)) AS tipo,
  ROUND(AVG(TRY_CAST(valor AS DOUBLE)), 2) AS valor
FROM bcb_reservas
WHERE TRY_CAST(valor AS DOUBLE) IS NOT NULL
  AND fecha IS NOT NULL
  AND LENGTH(TRIM(CAST(fecha AS VARCHAR))) >= 7
GROUP BY 1, 2
ORDER BY 1 ASC, 2 ASC;
```

```vega-lite
{
  "$schema": "https://vega.github.io/schema/vega-lite/v5.json",
  "description": "Evolución de Reservas Internacionales Netas (BCB)",
  "data": {
    "name": "table"
  },
  "mark": {
    "type": "line",
    "point": false
  },
  "encoding": {
    "x": {
      "field": "fecha",
      "type": "temporal",
      "title": "Fecha"
    },
    "y": {
      "field": "valor",
      "type": "quantitative",
      "title": "Millones USD"
    },
    "color": {
      "field": "tipo",
      "type": "nominal",
      "title": "Componente"
    }
  }
}
```
