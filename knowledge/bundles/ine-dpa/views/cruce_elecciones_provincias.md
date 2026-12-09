---
type: View
title: Cruce Provincial — Padrón y Participación Electoral por Provincia (INE DPA × OEP 2020)
description: Vista multi-dataset provincial (skos:exactMatch por código INE de 4 dígitos) que cruza las 113 provincias de Bolivia con las actas electorales de las Elecciones Generales 2020 (OEP).
status: active
tags:
- TLP:CLEAR
- cruce
- provincias
- elecciones
- democracia
- ine
- oep
- bolivia
x-odkn:
  class: computation
  lineage:
  - relation: prov:wasDerivedFrom
    path: /provincias.md
  - relation: prov:wasDerivedFrom
    ref: https://datos.bo/bundles/elecciones-bolivia/dataset
x-datos-bo:
  attributions:
  - name: INE
    role: publisher
    uri: https://www.ine.gob.bo
  - name: Órgano Electoral Plurinacional (OEP)
    role: publisher
    uri: https://www.oep.org.bo
  - name: Datos Bolivia
    role: curator
    uri: https://github.com/datos-bolivia
---

# Cruce Semántico Provincial: Padrón y Participación Electoral 2020

Integra el clasificador oficial de 113 provincias (`ine-dpa:provincias`) con el archivo Parquet de actas de mesa (`elecciones-bolivia:dataset`) mediante código provincial INE de 4 dígitos (`LPAD(provincia, 4, '0')`), reportando electores inscritos, votos emitidos y tasa de participación.

```sql
-- source: ine-dpa:provincias (skos:exactMatch)
-- right: elecciones-bolivia:dataset (skos:exactMatch)
-- classification: ine-dpa:provincias (mode=exact, strategy=aggregated_subquery)
WITH left_ctx AS (
  SELECT
    LPAD(TRIM(CAST(a."codigo_ine" AS VARCHAR)), 4, '0') AS concepto_clave,
    MAX(a.provincia) AS provincia,
    MAX(a.departamento) AS departamento
  FROM "ine_dpa" a
  GROUP BY 1
),
right_ctx AS (
  SELECT
    LPAD(CAST(TRY_CAST(b."provincia" AS BIGINT) AS VARCHAR), 4, '0') AS concepto_clave,
    SUM(CASE WHEN UPPER(TRIM(b.opcion)) = 'INSCRITOS' THEN TRY_CAST(b.conteo AS BIGINT) ELSE 0 END) AS inscritos,
    SUM(CASE WHEN UPPER(TRIM(b.opcion)) = 'EMITIDOS' THEN TRY_CAST(b.conteo AS BIGINT) ELSE 0 END) AS emitidos,
    SUM(CASE WHEN UPPER(TRIM(b.opcion)) = 'VALIDOS' THEN TRY_CAST(b.conteo AS BIGINT) ELSE 0 END) AS validos
  FROM "elecciones_bolivia" b
  WHERE b."provincia" IS NOT NULL
  GROUP BY 1
)
SELECT
  l.provincia || ' (' || l.departamento || ')' AS provincia_etiqueta,
  l.concepto_clave AS codigo_provincia,
  r.inscritos,
  r.emitidos,
  ROUND(r.emitidos * 100.0 / NULLIF(CAST(r.inscritos AS DOUBLE), 0), 2) AS participacion_pct
FROM left_ctx l
JOIN right_ctx r ON l.concepto_clave = r.concepto_clave
WHERE r.inscritos > 0
ORDER BY r.inscritos DESC
LIMIT 15;
```

```vega-lite
{
  "$schema": "https://vega.github.io/schema/vega-lite/v5.json",
  "description": "Top 15 provincias por padrón electoral inscrito en las Elecciones Generales 2020 (INE DPA × OEP)",
  "data": { "name": "table" },
  "mark": { "type": "bar", "cornerRadiusEnd": 3 },
  "encoding": {
    "y": {
      "field": "provincia_etiqueta",
      "type": "nominal",
      "sort": "-x",
      "title": "Provincia"
    },
    "x": {
      "field": "inscritos",
      "type": "quantitative",
      "title": "Electores inscritos (2020)"
    },
    "color": { "value": "#1e40af" }
  }
}
```
