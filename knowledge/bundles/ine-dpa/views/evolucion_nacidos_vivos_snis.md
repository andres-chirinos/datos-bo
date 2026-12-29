---
type: View
title: Evolución Anual de Nacidos Vivos Registrados en Bolivia (SNIS, 2001–2025)
description: Serie histórica nacional de nacimientos vivos registrados mensualmente en los establecimientos del Sistema Nacional de Información en Salud desagregados por lugar de atención.
status: active
tags:
- TLP:CLEAR
- salud
- snis
- natalidad
- serie-temporal
- bolivia
x-odkn:
  class: computation
  lineage:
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
  - Documenta un cuarto de siglo (2001–2025) de registros administrativos continuos de atención neonatal en el sistema de salud boliviano.
  - Desagrega la evolución anual según el lugar de atención reportado en los formularios oficiales de vigilancia sanitaria.
---

# Evolución Anual de Nacidos Vivos en Bolivia (2001–2025)

Serie anual consolidada a partir de los registros mensuales municipales de atención materna y neonatal del SNIS.

```sql
-- source: snis:datos/servicios/salud_materna_neonatal/nacidos_vivos/readme
SELECT
  CAST(TRY_CAST(gestion AS BIGINT) AS VARCHAR) AS anio,
  COALESCE(NULLIF(TRIM(CAST(lugar AS VARCHAR)), ''), 'Total registrado') AS lugar,
  SUM(COALESCE(TRY_CAST(cantidad AS BIGINT), 0)) AS nacidos_vivos
FROM datos
WHERE TRY_CAST(gestion AS BIGINT) BETWEEN 2001 AND 2025
GROUP BY 1, 2
HAVING SUM(COALESCE(TRY_CAST(cantidad AS BIGINT), 0)) > 0
ORDER BY 1 ASC, 2 ASC;
```

```vega-lite
{
  "$schema": "https://vega.github.io/schema/vega-lite/v5.json",
  "description": "Nacidos vivos anuales registrados por el SNIS según lugar (2001–2025)",
  "data": { "name": "table" },
  "mark": { "type": "line", "strokeWidth": 2 },
  "encoding": {
    "x": { "field": "anio", "type": "ordinal", "title": "Año" },
    "y": { "field": "nacidos_vivos", "type": "quantitative", "title": "Nacidos vivos registrados" },
    "color": { "field": "lugar", "type": "nominal", "title": "Lugar de atención" }
  }
}
```
