---
type: View
title: Volumen de Combustibles Despachados por Departamento y Producto (ANH)
description: Agregación de litros de combustibles líquidos (Gasolina Especial y Diésel Oíl) despachados desde plantas YPFB por departamento según reportes diarios de la ANH.
status: active
tags:
- TLP:CLEAR
- energia
- hidrocarburos
- combustibles
- anh
- ypfb
- departamentos
- bolivia
x-odkn:
  class: computation
  lineage:
  - relation: prov:wasDerivedFrom
    path: /dataset.md
  - relation: prov:wasDerivedFrom
    path: /classifications/combustibles.md
x-datos-bo:
  attributions:
  - name: ANH
    role: publisher
    uri: https://www.anh.gob.bo
  - name: SOCIEST
    role: curator
    uri: https://www.kaggle.com/sociest
  - name: Datos Bolivia
    role: contributor
    uri: https://github.com/datos-bolivia
---

# Volumen de Combustibles Despachados por Departamento (ANH)

Consulta analítica sobre el contrato `anh_dispatch` para resumir los volúmenes despachados (en miles de litros) de Gasolina Especial, Diésel Oíl y otros combustibles por departamento. Al distribuirse vía Kaggle, se ejecuta en DuckDB CLI o cargando el CSV local en el Explorador.

```sql
-- source: anh-dispatch-reports:dataset
-- classification: anh-dispatch-reports:classifications/combustibles
SELECT TRIM(departamento) AS departamento,
       TRIM(producto) AS producto,
       ROUND(SUM(TRY_CAST(volumen_despachado_litros AS DOUBLE)) / 1000.0, 2) AS miles_litros,
       COUNT(*) AS ordenes_despacho
FROM anh_dispatch
WHERE departamento IS NOT NULL AND volumen_despachado_litros IS NOT NULL
GROUP BY TRIM(departamento), TRIM(producto)
ORDER BY miles_litros DESC;
```

```vega-lite
{
  "$schema": "https://vega.github.io/schema/vega-lite/v5.json",
  "description": "Volumen de combustibles despachados (miles de litros) por departamento y producto (ANH)",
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
      "field": "miles_litros",
      "type": "quantitative",
      "title": "Miles de litros despachados"
    },
    "color": {
      "field": "producto",
      "type": "nominal",
      "title": "Producto"
    }
  }
}
```
