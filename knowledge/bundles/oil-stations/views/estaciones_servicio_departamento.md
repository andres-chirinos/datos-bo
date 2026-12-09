---
type: View
title: Estaciones de Servicio de Combustible por Departamento (ANH)
description: Conteo territorial de estaciones de servicio de combustibles líquidos registradas en el sistema de monitoreo de abastecimiento (ANH / YPFB).
status: active
tags:
- TLP:CLEAR
- energia
- hidrocarburos
- combustibles
- anh
- departamentos
- bolivia
x-odkn:
  class: computation
  lineage:
  - relation: prov:wasDerivedFrom
    path: /dataset.md
x-datos-bo:
  attributions:
  - name: ANH
    role: publisher
    uri: https://www.anh.gob.bo
  - name: Sociedatos
    role: curator
    uri: https://github.com/sociedatos
  - name: Datos Bolivia
    role: contributor
    uri: https://github.com/datos-bolivia
---

# Estaciones de Servicio de Combustible por Departamento (ANH)

Inventario georreferenciado de estaciones de servicio minoristas (`stations.csv`) agrupadas por departamento según código INE (`01` Chuquisaca a `09` Pando).

```sql
-- source: oil-stations:dataset
-- classification: ine-dpa:departamentos
SELECT
  CASE LPAD(CAST(TRY_CAST(id_departamento AS BIGINT) AS VARCHAR), 2, '0')
    WHEN '01' THEN 'Chuquisaca'
    WHEN '02' THEN 'La Paz'
    WHEN '03' THEN 'Cochabamba'
    WHEN '04' THEN 'Oruro'
    WHEN '05' THEN 'Potosí'
    WHEN '06' THEN 'Tarija'
    WHEN '07' THEN 'Santa Cruz'
    WHEN '08' THEN 'Beni'
    WHEN '09' THEN 'Pando'
    ELSE CAST(id_departamento AS VARCHAR)
  END AS departamento,
  LPAD(CAST(TRY_CAST(id_departamento AS BIGINT) AS VARCHAR), 2, '0') AS codigo_ine,
  COUNT(*) AS estaciones
FROM stations
WHERE id_departamento IS NOT NULL
GROUP BY 1, 2
ORDER BY estaciones DESC;
```

```vega-lite
{
  "$schema": "https://vega.github.io/schema/vega-lite/v5.json",
  "description": "Estaciones de servicio registradas por departamento en Bolivia",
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
      "title": "Estaciones de servicio"
    },
    "color": { "value": "#b13507" }
  }
}
```
