---
type: View
title: Recursos Abiertos por Institución en datos.gob.bo
description: Distribución de recursos abiertos publicados por entidad estatal en el Portal Nacional de Datos Abiertos (CKAN / AGETIC).
status: active
tags:
- TLP:CLEAR
- datos-abiertos
- agetic
- transparencia
- ckan
- bolivia
x-odkn:
  class: computation
  lineage:
  - relation: prov:wasDerivedFrom
    path: /dataset.md
x-datos-bo:
  attributions:
  - name: AGETIC
    role: publisher
    uri: https://datos.gob.bo
  - name: Datos Bolivia
    role: curator
    uri: https://github.com/datos-bolivia
---

# Recursos Abiertos por Institución (`datos.gob.bo`)

Resumen ejecutable y preprocesado del volumen de recursos abiertos publicados por cada institución pública en el inventario oficial de `datos.gob.bo`.

```sql
-- source: datos-gob-bo:dataset
SELECT TRIM(organization) AS organization,
       COUNT(*) AS conjuntos,
       SUM(CAST(num_resources AS BIGINT)) AS num_resources
FROM catalogo_datos_gob_bo
WHERE organization IS NOT NULL AND TRIM(organization) <> ''
GROUP BY TRIM(organization)
ORDER BY num_resources DESC
LIMIT 12;
```

```vega-lite
{
  "$schema": "https://vega.github.io/schema/vega-lite/v5.json",
  "description": "Recursos abiertos publicados por institución en datos.gob.bo",
  "data": { "name": "table" },
  "mark": { "type": "bar", "cornerRadiusEnd": 3 },
  "encoding": {
    "y": {
      "field": "organization",
      "type": "nominal",
      "sort": "-x",
      "title": "Institución pública"
    },
    "x": {
      "field": "num_resources",
      "type": "quantitative",
      "title": "Recursos publicados"
    },
    "color": { "value": "#004ac6" }
  }
}
```
