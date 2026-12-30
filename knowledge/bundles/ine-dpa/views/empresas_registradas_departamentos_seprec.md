---
type: View
title: Unidades Económicas Activas por Departamento y Tipo Societario (SEPREC)
description: Distribución territorial de empresas activas con matrícula comercial en el Registro de Comercio de Bolivia (SEPREC) por departamento y composición entre empresas unipersonales y sociedades comerciales.
status: active
tags:
- TLP:CLEAR
- economia
- empresas
- seprec
- departamentos
- bolivia
x-odkn:
  class: computation
  lineage:
  - relation: prov:wasDerivedFrom
    path: /departamentos.md
  - relation: prov:wasDerivedFrom
    ref: https://datos.bo/bundles/seprec-data/datasets/seprec-empresas-resumen
x-datos-bo:
  attributions:
  - name: SEPREC
    role: publisher
    uri: https://www.seprec.gob.bo/
  - name: Andres Chirinos
    role: curator
    uri: https://github.com/andres-chirinos/seprec-data
  key_insights:
  - Agrega exclusivamente conteos estadísticos departamentales (sin ningún dato personal) sobre las unidades económicas verificadas del directorio público del SEPREC.
  - Relaciona el registro empresarial por código departamental oficial (01 a 09) con la población departamental 2024 para dimensionar la densidad empresarial.
---

# Unidades Económicas Registradas por Departamento (SEPREC × INE)

Resumen estadístico agregado por departamento (`01` a `09`) sobre las empresas activas registradas en el Servicio Plurinacional de Registro de Comercio.

```sql
-- source: ine-dpa:departamentos (skos:exactMatch)
-- right: seprec-data:datasets/seprec-empresas-resumen (skos:exactMatch)
-- classification: ine-dpa:departamentos
WITH left_ctx AS (
  SELECT
    LPAD(TRIM(CAST(a.codigo_ine AS VARCHAR)), 2, '0') AS codigo_ine,
    MAX(a.departamento) AS departamento,
    MAX(TRY_CAST(a.poblacion_2024 AS BIGINT)) AS poblacion_2024
  FROM ine_dpa a
  GROUP BY 1
),
right_ctx AS (
  SELECT
    LPAD(TRIM(CAST(b.ine_dpa_codigo AS VARCHAR)), 2, '0') AS codigo_ine,
    COUNT(*) AS empresas_muestra,
    SUM(CASE WHEN UPPER(TRIM(CAST(b.nombre_tipo_unidad_economica AS VARCHAR))) = 'EMPRESA UNIPERSONAL' THEN 1 ELSE 0 END) AS unipersonales,
    SUM(CASE WHEN UPPER(TRIM(CAST(b.nombre_tipo_unidad_economica AS VARCHAR))) <> 'EMPRESA UNIPERSONAL' AND TRIM(CAST(b.nombre_tipo_unidad_economica AS VARCHAR)) <> '' THEN 1 ELSE 0 END) AS sociedades_comerciales
  FROM seprec_empresas_resumen b
  WHERE b.ine_dpa_codigo IS NOT NULL AND TRIM(CAST(b.ine_dpa_codigo AS VARCHAR)) <> ''
  GROUP BY 1
)
SELECT
  l.codigo_ine,
  l.departamento,
  COALESCE(r.empresas_muestra, 0) AS empresas_muestra,
  COALESCE(r.unipersonales, 0) AS unipersonales,
  COALESCE(r.sociedades_comerciales, 0) AS sociedades_comerciales,
  ROUND(COALESCE(r.empresas_muestra, 0) * 10000.0 / NULLIF(CAST(l.poblacion_2024 AS DOUBLE), 0), 2) AS empresas_por_10k_hab
FROM left_ctx l
LEFT JOIN right_ctx r ON l.codigo_ine = r.codigo_ine
ORDER BY empresas_muestra DESC;
```

```vega-lite
{
  "$schema": "https://vega.github.io/schema/vega-lite/v5.json",
  "description": "Unidades económicas activas en la muestra SEPREC por departamento",
  "data": { "name": "table" },
  "mark": { "type": "bar", "cornerRadiusEnd": 2 },
  "encoding": {
    "y": { "field": "departamento", "type": "nominal", "sort": "-x", "title": "Departamento" },
    "x": { "field": "empresas_muestra", "type": "quantitative", "title": "Empresas registradas (muestra SEPREC)" },
    "color": { "value": "#002147" }
  }
}
```
