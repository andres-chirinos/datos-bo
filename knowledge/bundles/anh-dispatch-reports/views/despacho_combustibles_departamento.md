---
type: View
title: Volumen de Combustibles Despachados por Departamento y Producto (ANH)
description: Agregación departamental de combustibles líquidos (Diésel Oíl y Gasolina Especial) despachados en cisternas desde plantas mayoristas de YPFB hacia estaciones de servicio supervisadas por la ANH en los 9 departamentos de Bolivia.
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
  - relation: prov:wasDerivedFrom
    ref: https://datos.bo/bundles/ine-dpa/departamentos
x-datos-bo:
  attributions:
  - name: ANH / YPFB
    role: publisher
    uri: https://www.anh.gob.bo
  - name: SOCIEST
    role: curator
    uri: https://github.com/sociedatos/bo-combustible
  - name: Datos Bolivia
    role: contributor
    uri: https://github.com/andres-chirinos/anh-dispatch-reports
  key_insights:
  - Consolida los 22 distritos y zonas comerciales de despacho mayorista de YPFB hacia los 9 departamentos oficiales del clasificador territorial INE DPA (01 a 09).
  - Desglosa el volumen total entregado en miles de litros entre Diésel Oíl y Gasolina Especial junto con el conteo de órdenes efectivas de cisternas.
  - Santa Cruz, Cochabamba y La Paz concentran el mayor flujo logístico de abastecimiento hacia estaciones de servicio urbanas y provinciales.
---

# Volumen de Combustibles Despachados por Departamento (ANH / YPFB)

Resumen departamental de los volúmenes efectivos de combustibles líquidos (en miles de litros) despachados en camiones cisterna desde las plantas de almacenaje de YPFB hacia estaciones de servicio autorizadas por la Agencia Nacional de Hidrocarburos (ANH), armonizado con los códigos oficiales de 2 dígitos del clasificador territorial INE DPA (`01` a `09`).

```sql
-- source: anh-dispatch-reports:dataset
-- classification: ine-dpa:departamentos
WITH despachos_dep AS (
  SELECT
    CASE UPPER(TRIM(distrito_codigo))
      WHEN 'CHU' THEN '01'
      WHEN 'MON' THEN '01'
      WHEN 'LPZ' THEN '02'
      WHEN 'CEN' THEN '03'
      WHEN 'PVR' THEN '03'
      WHEN 'ORU' THEN '04'
      WHEN 'POT' THEN '05'
      WHEN 'VLZ' THEN '05'
      WHEN 'UYU' THEN '05'
      WHEN 'TUP' THEN '05'
      WHEN 'TAR' THEN '06'
      WHEN 'YAC' THEN '06'
      WHEN 'BER' THEN '06'
      WHEN 'VLM' THEN '06'
      WHEN 'SCZ' THEN '07'
      WHEN 'PSZ' THEN '07'
      WHEN 'CAM' THEN '07'
      WHEN 'SJC' THEN '07'
      WHEN 'TRI' THEN '08'
      WHEN 'GUA' THEN '08'
      WHEN 'AMZ' THEN '08'
      WHEN 'COB' THEN '09'
    END AS codigo_ine,
    UPPER(TRIM(producto_general)) AS familia_combustible,
    COALESCE(TRY_CAST(cantidad_despachada AS DOUBLE), 0.0) AS litros
  FROM ypfb_despachos
  WHERE distrito_codigo IS NOT NULL
    AND TRY_CAST(cantidad_despachada AS DOUBLE) > 0
)
SELECT
  codigo_ine,
  CASE codigo_ine
    WHEN '01' THEN 'Chuquisaca'
    WHEN '02' THEN 'La Paz'
    WHEN '03' THEN 'Cochabamba'
    WHEN '04' THEN 'Oruro'
    WHEN '05' THEN 'Potosí'
    WHEN '06' THEN 'Tarija'
    WHEN '07' THEN 'Santa Cruz'
    WHEN '08' THEN 'Beni'
    WHEN '09' THEN 'Pando'
  END AS departamento,
  ROUND(SUM(litros) / 1000.0, 2) AS miles_litros,
  ROUND(SUM(CASE WHEN familia_combustible LIKE 'DIESEL%' THEN litros ELSE 0.0 END) / 1000.0, 2) AS miles_litros_diesel,
  ROUND(SUM(CASE WHEN familia_combustible LIKE 'GASOLINA%' THEN litros ELSE 0.0 END) / 1000.0, 2) AS miles_litros_gasolina,
  COUNT(*) AS ordenes_despacho
FROM despachos_dep
WHERE codigo_ine IS NOT NULL
GROUP BY 1, 2
ORDER BY miles_litros DESC;
```

```vega-lite
{
  "$schema": "https://vega.github.io/schema/vega-lite/v5.json",
  "description": "Volumen de combustibles líquidos despachados (miles de litros) por departamento (ANH / YPFB)",
  "data": { "name": "table" },
  "mark": { "type": "bar", "cornerRadiusEnd": 2 },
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
      "value": "#b13507"
    },
    "tooltip": [
      { "field": "departamento", "type": "nominal", "title": "Departamento" },
      { "field": "miles_litros", "type": "quantitative", "title": "Total (miles de litros)" },
      { "field": "miles_litros_diesel", "type": "quantitative", "title": "Diésel Oíl (miles de litros)" },
      { "field": "miles_litros_gasolina", "type": "quantitative", "title": "Gasolina Especial (miles de litros)" },
      { "field": "ordenes_despacho", "type": "quantitative", "title": "Cisternas despachadas" }
    ]
  }
}
```
