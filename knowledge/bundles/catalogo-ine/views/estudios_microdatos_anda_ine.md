---
type: View
title: Estudios Estadísticos y Acceso a Microdatos en el Archivo Nacional de Datos (ANDA - INE)
description: Clasificación de las 121 operaciones estadísticas oficiales documentadas en el catálogo ANDA del INE según modalidad de acceso público a microdatos y variables estadísticas documentadas.
status: active
tags:
- TLP:CLEAR
- ine
- microdatos
- encuestas
- censos
- bolivia
x-odkn:
  class: computation
  lineage:
  - relation: prov:wasDerivedFrom
    ref: https://datos.bo/bundles/ine-data/datasets/catalogo_anda_ine
x-datos-bo:
  attributions:
  - name: Instituto Nacional de Estadística (INE)
    role: publisher
    uri: https://anda.ine.gob.bo/
  - name: Andres Chirinos
    role: curator
    uri: https://github.com/andres-chirinos/ine-data
  key_insights:
  - Evalúa la apertura efectiva de microdatos en los 121 estudios censales y de encuestas de hogares y económicas registrados en el Archivo Nacional de Datos (ANDA) del INE.
  - Cuantifica simultáneamente el número de operaciones estadísticas y el universo total de variables documentadas por modalidad de acceso.
---

# Estudios y Microdatos en el Catálogo ANDA del INE Bolivia

Distribución de operaciones estadísticas oficiales y variables documentadas por régimen de disponibilidad de microdatos en el Archivo Nacional de Datos del INE.

```sql
-- source: ine-data:datasets/catalogo_anda_ine
SELECT
  CASE TRIM(estado_acceso)
    WHEN 'libre_directo' THEN 'Descarga directa de microdatos'
    WHEN 'libre_vitacora' THEN 'Descarga abierta vía bitácora INE'
    WHEN 'libre_redatam' THEN 'Consulta abierta REDATAM / Censo'
    WHEN 'formulario_acceso' THEN 'Solicitud mediante formulario'
    WHEN 'solo_metadatos' THEN 'Solo ficha metodológica DDI'
    ELSE COALESCE(NULLIF(TRIM(estado_acceso), ''), 'Sin clasificar')
  END AS modalidad_acceso,
  COUNT(*) AS estudios_ddi,
  SUM(COALESCE(TRY_CAST(n_variables AS BIGINT), 0)) AS variables_documentadas,
  SUM(COALESCE(TRY_CAST(n_materiales AS BIGINT), 0)) AS documentos_tecnicos
FROM estudios
GROUP BY 1
ORDER BY estudios_ddi DESC;
```

```vega-lite
{
  "$schema": "https://vega.github.io/schema/vega-lite/v5.json",
  "description": "Operaciones estadísticas del catálogo ANDA INE según modalidad de acceso a microdatos",
  "data": { "name": "table" },
  "mark": { "type": "bar", "cornerRadiusEnd": 2 },
  "encoding": {
    "y": { "field": "modalidad_acceso", "type": "nominal", "sort": "-x", "title": "Modalidad de acceso" },
    "x": { "field": "estudios_ddi", "type": "quantitative", "title": "Estudios estadísticos DDI" },
    "color": { "value": "#004ac6" }
  }
}
```
