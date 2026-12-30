---
type: View
title: Denuncias en Ciudades Capitales y El Alto por Tipología (OBSCD)
description: Volumen acumulado y evolución interanual de denuncias registradas en los diez principales centros urbanos de Bolivia (nueve capitales departamentales más El Alto, 2019–2024).
status: active
tags:
- TLP:CLEAR
- seguridad-ciudadana
- obscd
- municipios
- bolivia
x-odkn:
  class: computation
  lineage:
  - relation: prov:wasDerivedFrom
    ref: https://andres-chirinos.github.io/obscd/odkn/datasets/metricas_municipales
x-datos-bo:
  attributions:
  - name: Ministerio de Gobierno (OBSCD)
    role: publisher
    uri: https://obscd.mingobierno.gob.bo/
  - name: Andres Chirinos
    role: curator
    uri: https://github.com/andres-chirinos/obscd
  key_insights:
  - Las nueve capitales departamentales junto con El Alto concentran la mayor proporción de denuncias urbanas registradas en el E-Dossier OBSCD.
  - Permite contrastar simultáneamente el volumen de 2019 (prepandemia) frente al cierre anual completo de 2024 en cada municipio capital.
---

# Denuncias Registradas en Ciudades Capitales y El Alto (OBSCD)

Resumen urbano de denuncias reportadas en las nueve capitales departamentales y El Alto a partir de las series municipales consolidadas del OBSCD.

```sql
-- source: obscd:datasets/metricas_municipales
SELECT
  TRIM(municipio) || ' (' || TRIM(departamento) || ')' AS ciudad,
  TRIM(departamento) AS departamento,
  SUM(COALESCE(TRY_CAST(v2019 AS BIGINT), 0)) AS denuncias_2019,
  SUM(COALESCE(TRY_CAST(v2022 AS BIGINT), 0)) AS denuncias_2022,
  SUM(COALESCE(TRY_CAST(v2024 AS BIGINT), 0)) AS denuncias_2024,
  SUM(COALESCE(TRY_CAST(acumulado_2019_2025p AS BIGINT), 0)) AS acumulado_2019_2025p
FROM metricas_municipales_completas
WHERE LOWER(CAST(es_capital_o_el_alto AS VARCHAR)) IN ('true', '1')
GROUP BY 1, 2
ORDER BY denuncias_2024 DESC;
```

```vega-lite
{
  "$schema": "https://vega.github.io/schema/vega-lite/v5.json",
  "description": "Denuncias registradas en ciudades capitales y El Alto en 2024 (OBSCD)",
  "data": { "name": "table" },
  "mark": { "type": "bar", "cornerRadiusEnd": 2 },
  "encoding": {
    "y": { "field": "ciudad", "type": "nominal", "sort": "-x", "title": "Ciudad capital / El Alto" },
    "x": { "field": "denuncias_2024", "type": "quantitative", "title": "Denuncias registradas (2024)" },
    "color": { "value": "#002147" }
  }
}
```
