---
type: View
title: Cruce Municipal Intersectorial — Cartera de Créditos y Hechos Vitales (ASFI × SERECÍ)
description: Cruce estricto a escala municipal (código INE de 6 dígitos) entre la cartera crediticia del sistema financiero (ASFI) y las defunciones registradas (SERECÍ) para los principales municipios de Bolivia.
status: active
tags:
- TLP:CLEAR
- cruce
- municipios
- economia
- salud
- creditos
- mortalidad
- asfi
- sereci
- bolivia
x-odkn:
  class: computation
  lineage:
  - relation: prov:wasDerivedFrom
    path: /municipios.md
  - relation: prov:wasDerivedFrom
    ref: https://datos.bo/bundles/cartera-creditos/dataset
  - relation: prov:wasDerivedFrom
    ref: https://datos.bo/bundles/bo-mortalidad/dataset
x-datos-bo:
  attributions:
  - name: ASFI
    role: publisher
    uri: https://www.asfi.gob.bo
  - name: SERECÍ (OEP)
    role: publisher
    uri: https://www.oep.org.bo
  - name: Mauricio Foronda
    role: curator
    uri: https://github.com/mauforonda
  - name: Sociedatos
    role: curator
    uri: https://github.com/sociedatos
  - name: Datos Bolivia
    role: curator
    uri: https://github.com/datos-bolivia
---

# Cruce Municipal Intersectorial: Cartera de Créditos × Mortalidad

Ejemplo de interoperabilidad intersectorial sobre `ine-dpa:municipios`: vincula directamente dos dominios independientes (`cartera-creditos:dataset` y `bo-mortalidad:dataset`) por su clave municipal oficial de 6 dígitos (`cod_ine`) sin pérdida de granularidad.

```sql
-- source: cartera-creditos:dataset (skos:exactMatch)
-- right: bo-mortalidad:dataset (skos:exactMatch)
-- classification: ine-dpa:municipios (mode=exact, strategy=aggregated_subquery)
WITH max_yr AS (
  SELECT MAX(TRY_CAST(year AS BIGINT)) AS ultimo_anio
  FROM "cartera_creditos"
),
left_ctx AS (
  SELECT
    LPAD(CAST(TRY_CAST(a."cod_ine" AS BIGINT) AS VARCHAR), 6, '0') AS concepto_clave,
    MAX(TRIM(a.municipio)) AS municipio,
    MAX(TRIM(a.departamento)) AS departamento,
    ROUND(SUM(TRY_CAST(a.cartera AS DOUBLE)) / 1000000.0, 2) AS cartera_millones_bob,
    SUM(TRY_CAST(a.prestatarios AS BIGINT)) AS prestatarios
  FROM "cartera_creditos" a
  WHERE a."cod_ine" IS NOT NULL
    AND TRY_CAST(a.year AS BIGINT) = (SELECT ultimo_anio FROM max_yr)
  GROUP BY 1
),
right_ctx AS (
  SELECT
    LPAD(CAST(TRY_CAST(b."cod_ine" AS BIGINT) AS VARCHAR), 6, '0') AS concepto_clave,
    SUM(TRY_CAST(b.decesos AS BIGINT)) AS decesos_totales
  FROM "bo_mortalidad" b
  WHERE b."cod_ine" IS NOT NULL
  GROUP BY 1
)
SELECT
  l.municipio || ' (' || l.departamento || ')' AS municipio_etiqueta,
  l.concepto_clave AS codigo_ine,
  l.cartera_millones_bob,
  l.prestatarios,
  COALESCE(r.decesos_totales, 0) AS decesos_totales
FROM left_ctx l
INNER JOIN right_ctx r ON l.concepto_clave = r.concepto_clave
ORDER BY l.cartera_millones_bob DESC
LIMIT 15;
```

```vega-lite
{
  "$schema": "https://vega.github.io/schema/vega-lite/v5.json",
  "description": "Top 15 municipios con cruce intersectorial de cartera crediticia (ASFI) y registros vitales (SERECÍ)",
  "data": { "name": "table" },
  "mark": { "type": "bar", "cornerRadiusEnd": 3 },
  "encoding": {
    "y": {
      "field": "municipio_etiqueta",
      "type": "nominal",
      "sort": "-x",
      "title": "Municipio"
    },
    "x": {
      "field": "cartera_millones_bob",
      "type": "quantitative",
      "title": "Cartera de créditos (millones BOB)"
    },
    "color": { "value": "#002147" }
  }
}
```
