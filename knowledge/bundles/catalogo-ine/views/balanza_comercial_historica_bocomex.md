---
type: View
title: Balanza Comercial Histórica de Bolivia — Exportaciones FOB vs. Importaciones CIF (1992–2026)
description: Serie macroeconómica anual de largo plazo (35 años) de exportaciones oficiales FOB, importaciones CIF y saldo comercial neto en millones de dólares estadounidenses.
status: active
tags:
- TLP:CLEAR
- comercio-exterior
- exportaciones
- importaciones
- ine
- macroeconomia
- bolivia
x-odkn:
  class: computation
  lineage:
  - relation: prov:wasDerivedFrom
    ref: https://github.com/andres-chirinos/bo-comex/datasets/exportaciones
  - relation: prov:wasDerivedFrom
    ref: https://github.com/andres-chirinos/bo-comex/datasets/importaciones
x-datos-bo:
  attributions:
  - name: Instituto Nacional de Estadística (INE)
    role: publisher
    uri: https://www.ine.gob.bo/
  - name: Andres Chirinos
    role: curator
    uri: https://github.com/andres-chirinos/bo-comex
  key_insights:
  - Reconstruye desde microdatos aduaneros anuales (1992–2026) el ciclo completo del sector externo boliviano: déficit estructural en los años noventa, superávit del auge de hidrocarburos y minerales (2004–2014), y ajuste externo reciente.
  - Expresa exportaciones a valor oficial FOB e importaciones a valor CIF en millones de dólares corrientes.
---

# Balanza Comercial Histórica de Bolivia (1992–2026)

Consolidación anual sobre las 70 series anuales de comercio exterior de Bolivia (`exportaciones` FOB e `importaciones` CIF).

```sql
-- source: bo-comex:datasets/exportaciones
-- right: bo-comex:datasets/importaciones
WITH exp_anual AS (
  SELECT
    TRY_CAST(gestion AS BIGINT) AS anio_num,
    ROUND(SUM(COALESCE(TRY_CAST(valor AS DOUBLE), 0)) / 1000000.0, 2) AS millones_usd
  FROM exportaciones
  WHERE TRY_CAST(gestion AS BIGINT) IS NOT NULL
  GROUP BY 1
),
imp_anual AS (
  SELECT
    TRY_CAST(gestion AS BIGINT) AS anio_num,
    ROUND(SUM(COALESCE(TRY_CAST(valor_cif_sus AS DOUBLE), 0)) / 1000000.0, 2) AS millones_usd
  FROM importaciones
  WHERE TRY_CAST(gestion AS BIGINT) IS NOT NULL
  GROUP BY 1
),
unificado AS (
  SELECT
    COALESCE(e.anio_num, i.anio_num) AS anio_num,
    COALESCE(e.millones_usd, 0) AS exportaciones_fob_musd,
    COALESCE(i.millones_usd, 0) AS importaciones_cif_musd,
    ROUND(COALESCE(e.millones_usd, 0) - COALESCE(i.millones_usd, 0), 2) AS saldo_comercial_musd
  FROM exp_anual e
  FULL OUTER JOIN imp_anual i ON e.anio_num = i.anio_num
)
SELECT CAST(anio_num AS VARCHAR) AS anio, 'Exportaciones (FOB)' AS flujo, exportaciones_fob_musd AS millones_usd, saldo_comercial_musd
FROM unificado
UNION ALL
SELECT CAST(anio_num AS VARCHAR) AS anio, 'Importaciones (CIF)' AS flujo, importaciones_cif_musd AS millones_usd, saldo_comercial_musd
FROM unificado
ORDER BY 1 ASC, 2 ASC;
```

```vega-lite
{
  "$schema": "https://vega.github.io/schema/vega-lite/v5.json",
  "description": "Exportaciones FOB e Importaciones CIF anuales de Bolivia en millones USD (1992–2026)",
  "data": { "name": "table" },
  "mark": { "type": "line", "strokeWidth": 2.2 },
  "encoding": {
    "x": { "field": "anio", "type": "ordinal", "title": "Año" },
    "y": { "field": "millones_usd", "type": "quantitative", "title": "Millones USD" },
    "color": { "field": "flujo", "type": "nominal", "title": "Flujo comercial" }
  }
}
```
