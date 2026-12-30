---
type: View
title: Bolivianización de Créditos y Depósitos en el Sistema Financiero (BCB, 1998–2026)
description: Serie histórica oficial del Banco Central de Bolivia sobre la proporción de cartera de créditos, depósitos totales y ahorro denominada en moneda nacional.
status: active
tags:
- TLP:CLEAR
- economia
- bcb
- sistema-financiero
- bolivianizacion
- bolivia
x-odkn:
  class: computation
  lineage:
  - relation: prov:wasDerivedFrom
    ref: https://datos.bo/bundles/bcb-data/datasets/estadisticas_semanales_bcb
x-datos-bo:
  attributions:
  - name: Banco Central de Bolivia (BCB)
    role: publisher
    uri: https://www.bcb.gob.bo/
  - name: Andres Chirinos
    role: curator
    uri: https://github.com/andres-chirinos/bcb-data
  key_insights:
  - Registra la transición estructural desde una economía altamente dolarizada a inicios de los años 2000 hacia niveles superiores al 85–98% de cartera y depósitos en moneda nacional.
  - Consolida promedios mensuales de los indicadores oficiales del Sector Financiero publicados en las estadísticas semanales del BCB.
---

# Bolivianización de Créditos y Depósitos en Bolivia (BCB)

Serie histórica mensual de participación de la moneda nacional en créditos, depósitos y ahorro del sistema financiero boliviano.

```sql
-- source: bcb-data:datasets/estadisticas_semanales_bcb
SELECT
  SUBSTR(TRIM(CAST(fecha_iso AS VARCHAR)), 1, 7) || '-01' AS fecha,
  TRIM(variable) AS indicador,
  ROUND(AVG(TRY_CAST(valor AS DOUBLE)), 2) AS porcentaje_mn
FROM series_long
WHERE TRIM(sector) = 'Sector Financiero'
  AND TRIM(variable) IN ('Bolivianización Créditos', 'Bolivianización de Depósitos', 'Bolivianización del Ahorro')
  AND fecha_iso IS NOT NULL
  AND LENGTH(TRIM(CAST(fecha_iso AS VARCHAR))) >= 7
  AND TRY_CAST(valor AS DOUBLE) IS NOT NULL
GROUP BY 1, 2
ORDER BY 1 ASC, 2 ASC;
```

```vega-lite
{
  "$schema": "https://vega.github.io/schema/vega-lite/v5.json",
  "description": "Porcentaje de créditos, depósitos y ahorro en moneda nacional (BCB)",
  "data": { "name": "table" },
  "mark": { "type": "line", "strokeWidth": 2 },
  "encoding": {
    "x": { "field": "fecha", "type": "temporal", "title": "Mes" },
    "y": { "field": "porcentaje_mn", "type": "quantitative", "title": "Participación en moneda nacional (%)" },
    "color": { "field": "indicador", "type": "nominal", "title": "Indicador BCB" }
  }
}
```
