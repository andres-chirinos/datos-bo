---
type: View
title: Serie Anual de Causas de Feminicidio por Departamento (Órgano Judicial, 2013–2026)
description: Evolución anual y distribución departamental (códigos territoriales 01 a 09) de causas judiciales ingresadas por feminicidio según el Observatorio de Justicia y Género del Órgano Judicial de Bolivia.
status: active
tags:
- TLP:CLEAR
- justicia
- genero
- organo-judicial
- departamentos
- bolivia
x-odkn:
  class: computation
  lineage:
  - relation: prov:wasDerivedFrom
    path: /departamentos.md
  - relation: prov:wasDerivedFrom
    ref: https://andres-chirinos.github.io/obs-organo-judicial/odkn/datasets/feminicidios_series
x-datos-bo:
  attributions:
  - name: Observatorio de Justicia y Género (Órgano Judicial)
    role: publisher
    uri: https://obs.organojudicial.gob.bo/
  - name: Andres Chirinos
    role: curator
    uri: https://github.com/andres-chirinos/obs-organo-judicial
  key_insights:
  - Reúne la serie judicial oficial 2013–2026 reconciliada por departamento con códigos territoriales oficiales de 2 dígitos (01 a 09).
  - Permite analizar tanto la evolución temporal por departamento en la pestaña Gráfico como el corte coroplético anual en la pestaña Mapa.
---

# Serie Departamental de Causas de Feminicidio (2013–2026)

Panel anual departamental de causas ingresadas reportadas por el Observatorio de Justicia y Género del Órgano Judicial.

```sql
-- source: obs-organo-judicial:datasets/feminicidios_series
-- classification: ine-dpa:departamentos
SELECT
  CAST(TRY_CAST(anio AS BIGINT) AS VARCHAR) AS anio,
  LPAD(TRIM(CAST(codigo_ine_departamento AS VARCHAR)), 2, '0') AS codigo_ine,
  TRIM(categoria_canonica) AS departamento,
  TRY_CAST(cantidad AS BIGINT) AS casos
FROM feminicidios_series
WHERE TRIM(dimension) = 'departamento'
  AND codigo_ine_departamento IS NOT NULL
  AND TRIM(CAST(codigo_ine_departamento AS VARCHAR)) <> ''
ORDER BY 1 ASC, 2 ASC;
```

```vega-lite
{
  "$schema": "https://vega.github.io/schema/vega-lite/v5.json",
  "description": "Causas anuales de feminicidio por departamento (Órgano Judicial, 2013–2026)",
  "data": { "name": "table" },
  "mark": { "type": "line", "strokeWidth": 2 },
  "encoding": {
    "x": { "field": "anio", "type": "ordinal", "title": "Año" },
    "y": { "field": "casos", "type": "quantitative", "title": "Causas registradas" },
    "color": { "field": "departamento", "type": "nominal", "title": "Departamento" }
  }
}
```
