---
type: View
title: Precio por Metro Cuadrado de Vivienda en Venta por Departamento (Mercado Inmobiliario)
description: Precio promedio y mediano en dólares por metro cuadrado (USD/m²) y volumen de oferta inmobiliaria armonizada de casas y departamentos en venta en los nueve departamentos de Bolivia.
status: active
tags:
- TLP:CLEAR
- vivienda
- inmobiliaria
- precios
- departamentos
- bolivia
x-odkn:
  class: computation
  lineage:
  - relation: prov:wasDerivedFrom
    path: /departamentos.md
  - relation: prov:wasDerivedFrom
    ref: https://datos.bo/bundles/inmobiliaria-bo/datasets/listings
x-datos-bo:
  attributions:
  - name: Observatorio Inmobiliario de Bolivia
    role: curator
    uri: https://github.com/andres-chirinos/inmobiliaria-bo
  - name: INE
    role: publisher
    uri: https://www.ine.gob.bo/
  key_insights:
  - Armoniza avisos públicos de seis portales inmobiliarios filtrando operaciones de venta con superficie válida y precio unitario dentro de rangos residenciales consistentes (100 a 5.000 USD/m²).
  - Permite comparar la brecha territorial de valoración por metro cuadrado entre el eje metropolitano (Santa Cruz, Cochabamba, La Paz) y el resto de departamentos.
---

# Precio por Metro Cuadrado en Venta por Departamento

Cruce departamental por código territorial oficial de 2 dígitos (`01` a `09`) entre los nueve departamentos de Bolivia y el catálogo consolidado de oferta inmobiliaria residencial.

```sql
-- source: ine-dpa:departamentos (skos:exactMatch)
-- right: inmobiliaria-bo:datasets/listings (skos:exactMatch)
-- classification: ine-dpa:departamentos
WITH left_ctx AS (
  SELECT
    LPAD(TRIM(CAST(a.codigo_ine AS VARCHAR)), 2, '0') AS codigo_ine,
    MAX(a.departamento) AS departamento
  FROM ine_dpa a
  GROUP BY 1
),
right_ctx AS (
  SELECT
    LPAD(TRIM(CAST(b.department_code AS VARCHAR)), 2, '0') AS codigo_ine,
    COUNT(*) AS inmuebles_en_oferta,
    ROUND(MEDIAN(TRY_CAST(b.price_usd AS DOUBLE) / NULLIF(TRY_CAST(b.area_m2 AS DOUBLE), 0)), 0) AS mediana_usd_m2,
    ROUND(AVG(TRY_CAST(b.price_usd AS DOUBLE) / NULLIF(TRY_CAST(b.area_m2 AS DOUBLE), 0)), 0) AS promedio_usd_m2
  FROM listings b
  WHERE LOWER(TRIM(CAST(b.operation AS VARCHAR))) = 'venta'
    AND TRY_CAST(b.area_m2 AS DOUBLE) >= 20
    AND (TRY_CAST(b.price_usd AS DOUBLE) / NULLIF(TRY_CAST(b.area_m2 AS DOUBLE), 0)) BETWEEN 100 AND 5000
  GROUP BY 1
)
SELECT
  l.codigo_ine,
  l.departamento,
  COALESCE(r.mediana_usd_m2, 0) AS mediana_usd_m2,
  COALESCE(r.promedio_usd_m2, 0) AS promedio_usd_m2,
  COALESCE(r.inmuebles_en_oferta, 0) AS inmuebles_en_oferta
FROM left_ctx l
LEFT JOIN right_ctx r ON l.codigo_ine = r.codigo_ine
WHERE COALESCE(r.inmuebles_en_oferta, 0) > 0
ORDER BY mediana_usd_m2 DESC;
```

```vega-lite
{
  "$schema": "https://vega.github.io/schema/vega-lite/v5.json",
  "description": "Precio mediano por metro cuadrado en venta (USD/m²) por departamento",
  "data": { "name": "table" },
  "mark": { "type": "bar", "cornerRadiusEnd": 2 },
  "encoding": {
    "y": { "field": "departamento", "type": "nominal", "sort": "-x", "title": "Departamento" },
    "x": { "field": "mediana_usd_m2", "type": "quantitative", "title": "Mediana USD / m² (venta)" },
    "color": { "value": "#004ac6" }
  }
}
```
