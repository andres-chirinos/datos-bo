---
type: View
title: Nacidos Vivos Registrados por Municipio en Establecimientos de Salud (SNIS, 2001–2025)
description: Cobertura municipal completa de nacimientos vivos atendidos y registrados en el Sistema Nacional de Información en Salud (SNIS) en los municipios de Bolivia.
status: active
tags:
- TLP:CLEAR
- salud
- snis
- natalidad
- municipios
- bolivia
x-odkn:
  class: computation
  lineage:
  - relation: prov:wasDerivedFrom
    path: /municipios.md
  - relation: prov:wasDerivedFrom
    ref: https://github.com/andres-chirinos/snis/datos/servicios/salud_materna_neonatal/nacidos_vivos/readme
x-datos-bo:
  attributions:
  - name: Ministerio de Salud y Deportes (SNIS)
    role: publisher
    uri: https://snis.minsalud.gob.bo/
  - name: Andres Chirinos
    role: curator
    uri: https://github.com/andres-chirinos/snis
  key_insights:
  - Integra los registros mensuales de atención neonatal del SNIS con los 343 municipios oficiales del clasificador territorial INE.
  - Mide tanto el volumen anual reciente (gestión completa 2024) como el acumulado histórico 2001–2025 por municipio y departamento.
---

# Nacidos Vivos por Municipio en Bolivia (SNIS × INE DPA)

Cruce municipal exacto por código territorial oficial de 6 dígitos entre el clasificador de municipios de Bolivia y la serie histórica de nacidos vivos del SNIS (`2001–2025`).

```sql
-- source: ine-dpa:municipios (skos:exactMatch)
-- right: snis:datos/servicios/salud_materna_neonatal/nacidos_vivos/readme (skos:exactMatch)
-- classification: ine-dpa:municipios
WITH left_ctx AS (
  SELECT
    LPAD(TRIM(CAST(a.codigo_ine AS VARCHAR)), 6, '0') AS codigo_ine,
    MAX(a.municipio) AS municipio,
    MAX(a.departamento) AS departamento
  FROM ine_dpa a
  GROUP BY 1
),
right_ctx AS (
  SELECT
    LPAD(TRIM(CAST(b.municipio_codigo AS VARCHAR)), 6, '0') AS codigo_ine,
    SUM(CASE WHEN TRY_CAST(b.gestion AS BIGINT) = 2024 THEN COALESCE(TRY_CAST(b.cantidad AS BIGINT), 0) ELSE 0 END) AS nacidos_vivos_2024,
    SUM(COALESCE(TRY_CAST(b.cantidad AS BIGINT), 0)) AS nacidos_vivos_2001_2025
  FROM snis b
  WHERE b.municipio_codigo IS NOT NULL
  GROUP BY 1
)
SELECT
  l.codigo_ine,
  l.municipio || ' (' || l.departamento || ')' AS municipio_etiqueta,
  l.municipio,
  l.departamento,
  COALESCE(r.nacidos_vivos_2024, 0) AS nacidos_vivos_2024,
  COALESCE(r.nacidos_vivos_2001_2025, 0) AS nacidos_vivos_2001_2025
FROM left_ctx l
LEFT JOIN right_ctx r ON l.codigo_ine = r.codigo_ine
WHERE COALESCE(r.nacidos_vivos_2001_2025, 0) > 0
ORDER BY nacidos_vivos_2024 DESC;
```

```vega-lite
{
  "$schema": "https://vega.github.io/schema/vega-lite/v5.json",
  "description": "Nacidos vivos registrados en el SNIS por municipio (gestión 2024)",
  "data": { "name": "table" },
  "mark": { "type": "bar", "cornerRadiusEnd": 2 },
  "encoding": {
    "y": { "field": "municipio_etiqueta", "type": "nominal", "sort": "-x", "title": "Municipio" },
    "x": { "field": "nacidos_vivos_2024", "type": "quantitative", "title": "Nacidos vivos registrados (2024)" },
    "color": { "value": "#2c8465" }
  }
}
```
