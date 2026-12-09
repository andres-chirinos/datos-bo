---
type: View
title: Archivos Publicados en el Catálogo del INE por Formato
description: Distribución de archivos estadísticos catalogados en el portal oficial del Instituto Nacional de Estadística (INE) según tipo de archivo y volumen en MB.
status: active
tags:
- TLP:CLEAR
- estadisticas
- ine
- datos-abiertos
- catalogo
- bolivia
x-odkn:
  class: computation
  lineage:
  - relation: prov:wasDerivedFrom
    path: /dataset.md
x-datos-bo:
  attributions:
  - name: INE
    role: publisher
    uri: https://www.ine.gob.bo
  - name: Mauricio Foronda
    role: curator
    uri: https://github.com/mauforonda
  - name: Datos Bolivia
    role: contributor
    uri: https://github.com/datos-bolivia
---

# Archivos Publicados en el Catálogo del INE por Formato

Inventario ejecutable sobre `catalogo.csv` para auditar la disponibilidad de formatos abiertos (`CSV`, `XLSX`, `PDF`, `ZIP`, entre otros) y el volumen acumulado en megabytes en las páginas estadísticas del INE.

```sql
-- source: catalogo-ine:dataset
SELECT UPPER(TRIM(tipo)) AS tipo_archivo,
       COUNT(*) AS archivos,
       ROUND(SUM(TRY_CAST(kb AS DOUBLE)) / 1024.0, 1) AS total_mb
FROM catalogo
WHERE tipo IS NOT NULL AND TRIM(tipo) <> ''
GROUP BY UPPER(TRIM(tipo))
ORDER BY archivos DESC
LIMIT 10;
```

```vega-lite
{
  "$schema": "https://vega.github.io/schema/vega-lite/v5.json",
  "description": "Cantidad de archivos publicados en el catálogo del INE por formato",
  "data": { "name": "table" },
  "mark": { "type": "bar", "cornerRadiusEnd": 3 },
  "encoding": {
    "y": {
      "field": "tipo_archivo",
      "type": "nominal",
      "sort": "-x",
      "title": "Formato de archivo"
    },
    "x": {
      "field": "archivos",
      "type": "quantitative",
      "title": "Archivos catalogados"
    },
    "color": { "value": "#2c8465" }
  }
}
```
