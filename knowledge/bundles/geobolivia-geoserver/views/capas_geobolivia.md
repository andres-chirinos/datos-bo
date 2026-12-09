---
type: View
title: Capas y Servicios Geoespaciales en GeoBolivia
description: Distribución de recursos geoespaciales OGC (WFS/WMS) catalogados en la Infraestructura de Datos Espaciales de Bolivia (GeoBolivia).
status: active
tags:
- TLP:CLEAR
- geobolivia
- geoespacial
- wfs
- wms
- bolivia
x-odkn:
  class: computation
  lineage:
  - relation: prov:wasDerivedFrom
    path: /dataset.md
x-datos-bo:
  attributions:
  - name: GeoBolivia
    role: publisher
    uri: https://geobolivia.presidencia.gob.bo
  - name: Datos Bolivia
    role: curator
    uri: https://github.com/datos-bolivia
---

# Capas y Servicios Geoespaciales en GeoBolivia (`GeoServer`)

Inventario ejecutable sobre las más de 2.000 capas espaciales públicas de GeoBolivia clasificadas por protocolo OGC (`wfs,wms` vectoriales descargables frente a `wms` solo imagen).

```sql
-- source: geobolivia-geoserver:dataset
SELECT protocols,
       COUNT(*) AS capas,
       SUM(CAST(num_resources AS BIGINT)) AS num_resources
FROM catalogo_geobolivia
WHERE protocols IS NOT NULL AND TRIM(protocols) <> ''
GROUP BY protocols
ORDER BY num_resources DESC;
```

```vega-lite
{
  "$schema": "https://vega.github.io/schema/vega-lite/v5.json",
  "description": "Recursos geoespaciales de GeoBolivia por protocolo OGC",
  "data": { "name": "table" },
  "mark": { "type": "bar", "cornerRadiusEnd": 3 },
  "encoding": {
    "y": {
      "field": "protocols",
      "type": "nominal",
      "sort": "-x",
      "title": "Protocolo OGC"
    },
    "x": {
      "field": "num_resources",
      "type": "quantitative",
      "title": "Recursos geoespaciales"
    },
    "color": { "value": "#2c8465" }
  }
}
```
