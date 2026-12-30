---
type: View
title: Producción Científica Anual de Bolivia y Acceso Abierto (2010–2026)
description: Evolución anual de publicaciones científicas con afiliación institucional boliviana indexadas internacionalmente, desagregadas entre acceso abierto y acceso cerrado junto a la tasa de colaboración internacional.
status: active
tags:
- TLP:CLEAR
- ciencia
- universidades
- investigacion
- acceso-abierto
- bolivia
x-odkn:
  class: computation
  lineage:
  - relation: prov:wasDerivedFrom
    ref: https://andres-chirinos.github.io/ciencia/knowledge/datasets/bolivia-annual
x-datos-bo:
  attributions:
  - name: OpenAlex / SciELO / Crossref
    role: publisher
    uri: https://openalex.org/
  - name: Andres Chirinos
    role: curator
    uri: https://github.com/andres-chirinos/ciencia
  key_insights:
  - Muestra la expansión sostenida de la producción académica con afiliación institucional en Bolivia desde 2010, impulsada mayoritariamente por publicaciones en acceso abierto.
  - Más de la mitad de la producción científica boliviana indexada se realiza en coautoría con redes internacionales de investigación.
---

# Producción Científica Anual de Bolivia (2010–2026)

Serie longitudinal de artículos y trabajos académicos con afiliación boliviana según modalidad de acceso y colaboración internacional.

```sql
-- source: ciencia:datasets/bolivia-annual
SELECT
  CAST(TRY_CAST(year AS BIGINT) AS VARCHAR) AS anio,
  'Acceso abierto' AS modalidad,
  TRY_CAST(oa_works_count AS BIGINT) AS publicaciones,
  ROUND(TRY_CAST(oa_rate AS DOUBLE), 1) AS tasa_acceso_abierto_pct,
  ROUND(TRY_CAST(intl_collab_rate AS DOUBLE), 1) AS colaboracion_internacional_pct
FROM bolivia_annual
WHERE TRY_CAST(year AS BIGINT) IS NOT NULL
UNION ALL
SELECT
  CAST(TRY_CAST(year AS BIGINT) AS VARCHAR) AS anio,
  'Acceso cerrado' AS modalidad,
  TRY_CAST(closed_works_count AS BIGINT) AS publicaciones,
  ROUND(TRY_CAST(oa_rate AS DOUBLE), 1) AS tasa_acceso_abierto_pct,
  ROUND(TRY_CAST(intl_collab_rate AS DOUBLE), 1) AS colaboracion_internacional_pct
FROM bolivia_annual
WHERE TRY_CAST(year AS BIGINT) IS NOT NULL
ORDER BY 1 ASC, 2 ASC;
```

```vega-lite
{
  "$schema": "https://vega.github.io/schema/vega-lite/v5.json",
  "description": "Publicaciones científicas anuales de Bolivia según modalidad de acceso (2010–2026)",
  "data": { "name": "table" },
  "mark": { "type": "line", "strokeWidth": 2.2 },
  "encoding": {
    "x": { "field": "anio", "type": "ordinal", "title": "Año de publicación" },
    "y": { "field": "publicaciones", "type": "quantitative", "title": "Publicaciones indexadas" },
    "color": { "field": "modalidad", "type": "nominal", "title": "Modalidad" }
  }
}
```
