---
type: View
title: Red de Estaciones Meteorológicas por Departamento (SENAMHI)
description: Cobertura territorial de estaciones meteorológicas e hidrológicas registradas en Bolivia por departamento, municipios cubiertos y altitud promedio.
status: active
tags:
- TLP:CLEAR
- clima
- meteorologia
- senamhi
- departamentos
- municipios
- bolivia
x-odkn:
  class: computation
  lineage:
  - relation: prov:wasDerivedFrom
    path: /dataset.md
x-datos-bo:
  attributions:
  - name: SENAMHI
    role: publisher
    uri: https://senamhi.gob.bo
  - name: Sociedatos
    role: curator
    uri: https://github.com/sociedatos
  - name: Datos Bolivia
    role: contributor
    uri: https://github.com/datos-bolivia
---

# Red de Estaciones Meteorológicas por Departamento (SENAMHI)

Distribución de las 1.772 estaciones meteorológicas catalogadas en `bo-meteorologia` por departamento, incluyendo cantidad de municipios cubiertos y altitud media sobre el nivel del mar.

```sql
-- source: meteorologia-bolivia:dataset
-- classification: ine-dpa:departamentos
SELECT TRIM("nameDepartment") AS departamento,
       COUNT(*) AS estaciones,
       COUNT(DISTINCT TRIM("nameMunicipality")) AS municipios_cubiertos,
       ROUND(AVG(TRY_CAST(altitude AS DOUBLE)), 0) AS altitud_media_m
FROM estaciones_meteorologicas
WHERE "nameDepartment" IS NOT NULL AND TRIM("nameDepartment") <> ''
GROUP BY TRIM("nameDepartment")
ORDER BY estaciones DESC;
```

```vega-lite
{
  "$schema": "https://vega.github.io/schema/vega-lite/v5.json",
  "description": "Cantidad de estaciones meteorológicas SENAMHI por departamento",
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
      "field": "estaciones",
      "type": "quantitative",
      "title": "Estaciones meteorológicas"
    },
    "color": { "value": "#0f766e" }
  }
}
```
