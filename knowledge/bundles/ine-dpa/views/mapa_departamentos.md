---
type: View
title: Mapa y Población por Departamento
description: Vista combinada de mapa de capitales departamentales y distribución poblacional
  2024 sobre el clasificador INE DPA.
status: active
tags:
- TLP:CLEAR
- geografia
- mapa
- demografia
x-odkn:
  class: computation
  lineage:
  - relation: prov:wasDerivedFrom
    path: /departamentos.md
x-datos-bo:
  attributions:
  - name: INE
    role: publisher
    uri: https://www.ine.gob.bo
  - name: Datos Bolivia
    role: curator
    uri: https://github.com/datos-bolivia
---

# Mapa y Población por Departamento

Consulta tabular, gráfica de barras y mapa interactivo sobre los 9 departamentos de Bolivia.

```sql
-- source: ine-dpa:departamentos
SELECT LPAD(TRIM(CAST(codigo_ine AS VARCHAR)), 2, '0') AS codigo_ine,
       departamento, sigla, capital, CAST(lat AS DOUBLE) AS lat, CAST(lon AS DOUBLE) AS lon,
       CAST(superficie_km2 AS BIGINT) AS superficie_km2,
       CAST(poblacion_2024 AS BIGINT) AS poblacion_2024
FROM departamentos
ORDER BY poblacion_2024 DESC;
```

```vega-lite
{
  "$schema": "https://vega.github.io/schema/vega-lite/v5.json",
  "description": "Población 2024 por departamento de Bolivia",
  "data": {
    "name": "table"
  },
  "mark": {
    "type": "bar",
    "cornerRadiusEnd": 4
  },
  "encoding": {
    "y": {
      "field": "departamento",
      "type": "nominal",
      "sort": "-x",
      "title": "Departamento"
    },
    "x": {
      "field": "poblacion_2024",
      "type": "quantitative",
      "title": "Población 2024"
    },
    "color": {
      "value": "#0f766e"
    }
  }
}
```

```geojson
{
  "type": "FeatureCollection",
  "features": [
    {
      "type": "Feature",
      "properties": {
        "departamento": "Santa Cruz",
        "capital": "Santa Cruz de la Sierra",
        "poblacion_2024": 3115386
      },
      "geometry": {
        "type": "Point",
        "coordinates": [
          -63.1821,
          -17.7833
        ]
      }
    },
    {
      "type": "Feature",
      "properties": {
        "departamento": "La Paz",
        "capital": "La Paz",
        "poblacion_2024": 3022566
      },
      "geometry": {
        "type": "Point",
        "coordinates": [
          -68.15,
          -16.5
        ]
      }
    },
    {
      "type": "Feature",
      "properties": {
        "departamento": "Cochabamba",
        "capital": "Cochabamba",
        "poblacion_2024": 2005373
      },
      "geometry": {
        "type": "Point",
        "coordinates": [
          -66.1568,
          -17.3895
        ]
      }
    },
    {
      "type": "Feature",
      "properties": {
        "departamento": "Potosí",
        "capital": "Potosí",
        "poblacion_2024": 856419
      },
      "geometry": {
        "type": "Point",
        "coordinates": [
          -65.7531,
          -19.5836
        ]
      }
    },
    {
      "type": "Feature",
      "properties": {
        "departamento": "Chuquisaca",
        "capital": "Sucre",
        "poblacion_2024": 600132
      },
      "geometry": {
        "type": "Point",
        "coordinates": [
          -65.2627,
          -19.0332
        ]
      }
    },
    {
      "type": "Feature",
      "properties": {
        "departamento": "Oruro",
        "capital": "Oruro",
        "poblacion_2024": 570194
      },
      "geometry": {
        "type": "Point",
        "coordinates": [
          -67.106,
          -17.9647
        ]
      }
    },
    {
      "type": "Feature",
      "properties": {
        "departamento": "Tarija",
        "capital": "Tarija",
        "poblacion_2024": 534348
      },
      "geometry": {
        "type": "Point",
        "coordinates": [
          -64.7296,
          -21.5355
        ]
      }
    },
    {
      "type": "Feature",
      "properties": {
        "departamento": "Beni",
        "capital": "Trinidad",
        "poblacion_2024": 477441
      },
      "geometry": {
        "type": "Point",
        "coordinates": [
          -64.9,
          -14.8333
        ]
      }
    },
    {
      "type": "Feature",
      "properties": {
        "departamento": "Pando",
        "capital": "Cobija",
        "poblacion_2024": 130761
      },
      "geometry": {
        "type": "Point",
        "coordinates": [
          -68.7692,
          -11.0267
        ]
      }
    }
  ]
}
```
