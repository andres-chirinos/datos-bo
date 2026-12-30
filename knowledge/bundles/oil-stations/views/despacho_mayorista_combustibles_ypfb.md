---
type: View
title: Despacho Mayorista y Programación de Combustibles por Distrito Comercial (YPFB)
description: Comparación de volúmenes efectivamente despachados en cisternas desde plantas de almacenaje de YPFB por distrito comercial y tipo de combustible (Diésel y Gasolina).
status: active
tags:
- TLP:CLEAR
- energia
- combustibles
- ypfb
- anh
- bolivia
x-odkn:
  class: computation
  lineage:
  - relation: prov:wasDerivedFrom
    ref: https://datos.bo/bundles/bo-combustible/datasets/ypfb_despachos_programacion
x-datos-bo:
  attributions:
  - name: YPFB / ANH
    role: publisher
    uri: https://www.anh.gob.bo/
  - name: Andres Chirinos
    role: curator
    uri: https://github.com/andres-chirinos/bo-combustible
  key_insights:
  - Mide el volumen efectivo despachado desde plantas mayoristas de YPFB en miles de litros por distrito comercial y combustible principal (Diésel Oíl y Gasolina Especial).
  - Complementa el monitoreo minorista en estaciones de servicio con la trazabilidad del eslabón mayorista de abastecimiento.
---

# Despacho Mayorista de Combustibles por Distrito Comercial (YPFB)

Agregación por distrito comercial de YPFB y producto general sobre los registros públicos de despachos mayoristas de combustibles líquidos.

```sql
-- source: bo-combustible:datasets/ypfb_despachos_programacion
SELECT
  TRIM(distrito_nombre) AS distrito,
  TRIM(producto_general) AS combustible,
  ROUND(SUM(COALESCE(TRY_CAST(cantidad_despachada AS DOUBLE), 0)) / 1000.0, 1) AS miles_litros_despachados,
  COUNT(*) AS cisternas_despachadas
FROM despachos
WHERE distrito_nombre IS NOT NULL
  AND TRIM(distrito_nombre) <> ''
GROUP BY 1, 2
HAVING SUM(COALESCE(TRY_CAST(cantidad_despachada AS DOUBLE), 0)) > 0
ORDER BY miles_litros_despachados DESC;
```

```vega-lite
{
  "$schema": "https://vega.github.io/schema/vega-lite/v5.json",
  "description": "Miles de litros despachados por distrito comercial de YPFB y tipo de combustible",
  "data": { "name": "table" },
  "mark": { "type": "bar", "cornerRadiusEnd": 2 },
  "encoding": {
    "y": { "field": "distrito", "type": "nominal", "sort": "-x", "title": "Distrito comercial YPFB" },
    "x": { "field": "miles_litros_despachados", "type": "quantitative", "title": "Miles de litros despachados" },
    "color": { "field": "combustible", "type": "nominal", "title": "Combustible" }
  }
}
```
