---
type: View
title: Cruce Institucional — Datos Abiertos vs. Trámites por Entidad Pública (datos.gob.bo × gob.bo)
description: Vista multi-dataset que enlaza instituciones públicas de datos.gob.bo y el directorio de trámites gob.bo mediante el clasificador entidades_publicas y su Crosswalk verificado.
status: active
tags:
- TLP:CLEAR
- crosswalk
- entidades-publicas
- gobierno-digital
- datos-abiertos
- tramites
- agetic
- transparencia
- bolivia
x-odkn:
  class: computation
  lineage:
  - relation: prov:wasDerivedFrom
    path: /dataset.md
  - relation: prov:wasDerivedFrom
    path: /classifications/entidades_publicas.md
  - relation: prov:wasDerivedFrom
    ref: https://datos.bo/bundles/tramites-bo/dataset
x-datos-bo:
  attributions:
  - name: AGETIC
    role: publisher
    uri: https://datos.gob.bo
  - name: Datos Bolivia
    role: curator
    uri: https://github.com/datos-bolivia
---

# Cruce Institucional: Datos Abiertos vs. Trámites por Entidad Pública

Armoniza mediante el Crosswalk `datos-gob-bo:crosswalks/alias_a_entidad` las instituciones que publican recursos en `datos.gob.bo` con las que registran trámites ciudadanos en `gob.bo` (`tramites-bo:dataset`), visibilizando la huella digital de cada entidad estatal.

```sql
-- source: datos-gob-bo:dataset (skos:closeMatch)
-- right: tramites-bo:dataset (skos:closeMatch)
-- classification: datos-gob-bo:classifications/entidades_publicas (mode=crosswalk, strategy=aggregated_subquery)
-- cw_left: datos-gob-bo:crosswalks/alias_a_entidad
-- cw_right: datos-gob-bo:crosswalks/alias_a_entidad
WITH left_ctx AS (
  SELECT
    UPPER(TRIM(CAST(cwl.target_code AS VARCHAR))) AS entidad_codigo,
    COUNT(*) AS conjuntos_datos_abiertos,
    SUM(TRY_CAST(a.num_resources AS BIGINT)) AS recursos_abiertos
  FROM "datos_gob_bo" a
  JOIN "cw_left" cwl ON UPPER(TRIM(CAST(a."organization" AS VARCHAR))) = UPPER(TRIM(CAST(cwl.source_code AS VARCHAR)))
  GROUP BY 1
),
right_ctx AS (
  SELECT
    UPPER(TRIM(CAST(cwr.target_code AS VARCHAR))) AS entidad_codigo,
    COUNT(DISTINCT b.id) AS tramites_registrados
  FROM "tramites_bo" b
  JOIN "cw_right" cwr ON UPPER(TRIM(CAST(b."entidad" AS VARCHAR))) = UPPER(TRIM(CAST(cwr.source_code AS VARCHAR)))
  GROUP BY 1
)
SELECT
  COALESCE(l.entidad_codigo, r.entidad_codigo) AS entidad_sigla,
  COALESCE(l.conjuntos_datos_abiertos, 0) AS conjuntos_datos_abiertos,
  COALESCE(l.recursos_abiertos, 0) AS recursos_abiertos,
  COALESCE(r.tramites_registrados, 0) AS tramites_registrados
FROM left_ctx l
FULL OUTER JOIN right_ctx r ON l.entidad_codigo = r.entidad_codigo
WHERE COALESCE(l.recursos_abiertos, 0) > 0 OR COALESCE(r.tramites_registrados, 0) > 0
ORDER BY tramites_registrados DESC, recursos_abiertos DESC
LIMIT 15;
```

```vega-lite
{
  "$schema": "https://vega.github.io/schema/vega-lite/v5.json",
  "description": "Trámites ciudadanos registrados (gob.bo) y recursos abiertos (datos.gob.bo) por entidad pública armonizada",
  "data": { "name": "table" },
  "mark": { "type": "bar", "cornerRadiusEnd": 3 },
  "encoding": {
    "y": {
      "field": "entidad_sigla",
      "type": "nominal",
      "sort": "-x",
      "title": "Entidad pública (sigla canónica)"
    },
    "x": {
      "field": "tramites_registrados",
      "type": "quantitative",
      "title": "Trámites registrados en gob.bo"
    },
    "color": { "value": "#004ac6" }
  }
}
```
