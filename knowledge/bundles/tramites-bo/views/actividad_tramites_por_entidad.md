---
type: View
title: Entidades Públicas con Mayor Actividad de Trámites en gob.bo
description: Ranking de instituciones estatales según cantidad de trámites únicos registrados en el historial de altas y bajas del portal gob.bo (AGETIC).
status: active
tags:
- TLP:CLEAR
- gobierno-digital
- tramites
- entidades-publicas
- agetic
- bolivia
x-odkn:
  class: computation
  lineage:
  - relation: prov:wasDerivedFrom
    path: /dataset.md
x-datos-bo:
  attributions:
  - name: AGETIC (gob.bo)
    role: publisher
    uri: https://www.gob.bo
  - name: Datos Bolivia
    role: curator
    uri: https://github.com/datos-bolivia
---

# Entidades Públicas con Mayor Actividad de Trámites (`gob.bo`)

Análisis del historial de adiciones y retiros (`adiciones.csv`) del Portal Único de Trámites del Estado Plurinacional de Bolivia, destacando las 12 instituciones con mayor cantidad de trámites distintos registrados.

```sql
-- source: tramites-bo:dataset
-- classification: datos-gob-bo:classifications/entidades_publicas
SELECT TRIM(entidad) AS entidad,
       COUNT(DISTINCT id) AS tramites_unicos,
       COUNT(*) AS eventos_registro
FROM dataset
WHERE entidad IS NOT NULL AND TRIM(entidad) <> ''
GROUP BY TRIM(entidad)
ORDER BY tramites_unicos DESC
LIMIT 12;
```

```vega-lite
{
  "$schema": "https://vega.github.io/schema/vega-lite/v5.json",
  "description": "Top instituciones públicas por número de trámites únicos registrados en gob.bo",
  "data": { "name": "table" },
  "mark": { "type": "bar", "cornerRadiusEnd": 3 },
  "encoding": {
    "y": {
      "field": "entidad",
      "type": "nominal",
      "sort": "-x",
      "title": "Entidad pública"
    },
    "x": {
      "field": "tramites_unicos",
      "type": "quantitative",
      "title": "Trámites únicos registrados"
    },
    "color": { "value": "#004ac6" }
  }
}
```
