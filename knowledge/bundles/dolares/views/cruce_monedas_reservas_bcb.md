---
type: View
title: Cruce — Composición de Reservas Internacionales por Activo Monetario (Monedas × BCB)
description: Vista multi-dataset que armoniza los componentes semanales de Reservas Internacionales del BCB (Divisas, Oro) con el clasificador estándar de monedas y activos monetarios mediante Crosswalk.
status: active
tags:
- TLP:CLEAR
- crosswalk
- economia
- monedas
- reservas
- bcb
- divisas
- bolivia
x-odkn:
  class: computation
  lineage:
  - relation: prov:wasDerivedFrom
    path: /classifications/monedas.md
  - relation: prov:wasDerivedFrom
    ref: https://datos.bo/bundles/bcb-semanal/dataset
x-datos-bo:
  attributions:
  - name: BCB
    role: publisher
    uri: https://www.bcb.gob.bo
  - name: Mauricio Foronda
    role: curator
    uri: https://github.com/mauforonda
  - name: Datos Bolivia
    role: curator
    uri: https://github.com/datos-bolivia
---

# Cruce Semántico: Reservas Internacionales por Activo Monetario

Conecta el clasificador `dolares:classifications/monedas` (`USD`, `XAU`, `BOB`, `EUR`, `UFV`, `USDT`) con las reservas semanales de `bcb-semanal:dataset` mediante el Crosswalk `alias_a_moneda` (`Divisas` → `USD`, `Oro` → `XAU`) en la última fecha reportada por el BCB.

```sql
-- source: dolares:classifications/monedas (skos:exactMatch)
-- right: bcb-semanal:dataset (skos:closeMatch)
-- classification: dolares:classifications/monedas (mode=crosswalk, strategy=aggregated_subquery)
-- cw_right: dolares:crosswalks/alias_a_moneda
WITH left_ctx AS (
  SELECT
    UPPER(TRIM(CAST(a."codigo_iso" AS VARCHAR))) AS concepto_clave,
    MAX(a.nombre) AS activo_monetario,
    MAX(a.tipo) AS categoria_activo
  FROM "dolares" a
  GROUP BY 1
),
max_dt AS (
  SELECT MAX(CAST(fecha AS VARCHAR)) AS ultima_fecha
  FROM "bcb_semanal"
  WHERE valor IS NOT NULL
),
right_ctx AS (
  SELECT
    UPPER(TRIM(CAST(cw.target_code AS VARCHAR))) AS concepto_clave,
    MAX(CAST(b.fecha AS VARCHAR)) AS fecha_corte,
    ROUND(SUM(TRY_CAST(b.valor AS DOUBLE)), 2) AS saldo_millones_usd
  FROM "bcb_semanal" b
  JOIN "cw_right" cw ON UPPER(TRIM(CAST(b."tipo" AS VARCHAR))) = UPPER(TRIM(CAST(cw.source_code AS VARCHAR)))
  WHERE CAST(b.fecha AS VARCHAR) = (SELECT ultima_fecha FROM max_dt)
  GROUP BY 1
)
SELECT
  l.activo_monetario || ' (' || l.concepto_clave || ')' AS moneda_etiqueta,
  l.concepto_clave AS codigo_iso,
  l.categoria_activo,
  r.fecha_corte,
  r.saldo_millones_usd
FROM left_ctx l
JOIN right_ctx r ON l.concepto_clave = r.concepto_clave
ORDER BY r.saldo_millones_usd DESC;
```

```vega-lite
{
  "$schema": "https://vega.github.io/schema/vega-lite/v5.json",
  "description": "Último saldo de Reservas Internacionales del BCB por activo monetario estandarizado (millones USD)",
  "data": { "name": "table" },
  "mark": { "type": "bar", "cornerRadiusEnd": 3 },
  "encoding": {
    "y": {
      "field": "moneda_etiqueta",
      "type": "nominal",
      "sort": "-x",
      "title": "Activo monetario (ISO)"
    },
    "x": {
      "field": "saldo_millones_usd",
      "type": "quantitative",
      "title": "Saldo en reservas (millones USD)"
    },
    "color": { "value": "#b45309" }
  }
}
```
