---
type: View
title: Tasas Departamentales de Denuncias de Seguridad Ciudadana (OBSCD)
description: Tasa de denuncias por cada 100.000 habitantes y volumen anual reportado (2019–2024) por departamento según el E-Dossier del Observatorio Boliviano de Seguridad Ciudadana y Lucha Contra las Drogas.
status: active
tags:
- TLP:CLEAR
- seguridad-ciudadana
- obscd
- departamentos
- bolivia
x-odkn:
  class: computation
  lineage:
  - relation: prov:wasDerivedFrom
    path: /departamentos.md
  - relation: prov:wasDerivedFrom
    ref: https://andres-chirinos.github.io/obscd/odkn/datasets/metricas_departamentales
x-datos-bo:
  attributions:
  - name: Ministerio de Gobierno (OBSCD)
    role: publisher
    uri: https://obscd.mingobierno.gob.bo/
  - name: Andres Chirinos
    role: curator
    uri: https://github.com/andres-chirinos/obscd
  key_insights:
  - Consolida las tasas por cada 100.000 habitantes y conteos anuales (2019–2024) en los 9 departamentos para delitos de violencia familiar y doméstica.
  - Homologa los códigos departamentales hacia el clasificador territorial oficial de 2 dígitos (01 a 09).
  - Permite comparar tanto el nivel relativo por población en 2024 como la variación porcentual acumulada frente a 2019.
---

# Tasas Departamentales de Seguridad Ciudadana (OBSCD, 2019–2024)

Comparación territorial de las denuncias registradas en el E-Dossier Estadístico del OBSCD por departamento, vinculada al clasificador oficial INE DPA (`01` a `09`).

```sql
-- source: obscd:datasets/metricas_departamentales
-- classification: ine-dpa:departamentos
SELECT
  CASE TRIM(ambito_iso)
    WHEN 'BO-H' THEN '01'
    WHEN 'BO-L' THEN '02'
    WHEN 'BO-C' THEN '03'
    WHEN 'BO-O' THEN '04'
    WHEN 'BO-P' THEN '05'
    WHEN 'BO-T' THEN '06'
    WHEN 'BO-S' THEN '07'
    WHEN 'BO-B' THEN '08'
    WHEN 'BO-N' THEN '09'
  END AS codigo_ine,
  TRIM(departamento) AS departamento,
  TRIM(serie_nombre) AS tipologia,
  ROUND(TRY_CAST(tasa_100k_2024 AS DOUBLE), 2) AS tasa_100k_2024,
  TRY_CAST(v2019 AS BIGINT) AS casos_2019,
  TRY_CAST(v2024 AS BIGINT) AS casos_2024,
  ROUND(TRY_CAST(var_2019_2024_pct AS DOUBLE), 2) AS variacion_2019_2024_pct
FROM metricas_departamentales_resumen
WHERE TRIM(ambito_iso) <> 'BO'
  AND TRIM(serie_id) = '03_violencia_familiar'
ORDER BY tasa_100k_2024 DESC;
```

```vega-lite
{
  "$schema": "https://vega.github.io/schema/vega-lite/v5.json",
  "description": "Tasa de denuncias de violencia familiar por cada 100.000 habitantes en 2024 por departamento (OBSCD)",
  "data": { "name": "table" },
  "mark": { "type": "bar", "cornerRadiusEnd": 2 },
  "encoding": {
    "y": { "field": "departamento", "type": "nominal", "sort": "-x", "title": "Departamento" },
    "x": { "field": "tasa_100k_2024", "type": "quantitative", "title": "Denuncias por 100 mil hab. (2024)" },
    "color": { "value": "#b13507" }
  }
}
```
