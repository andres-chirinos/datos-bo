---
type: View
title: Resultados Nacionales por Organización Política — Elecciones Generales 2020 (OEP)
description: Consolidado de votos válidos por organización política y cobertura municipal a partir de las actas de mesa de las Elecciones Generales 2020 (OEP).
status: active
tags:
- TLP:CLEAR
- elecciones
- democracia
- oep
- municipios
- bolivia
x-odkn:
  class: computation
  lineage:
  - relation: prov:wasDerivedFrom
    path: /dataset.md
x-datos-bo:
  attributions:
  - name: Órgano Electoral Plurinacional (OEP)
    role: publisher
    uri: https://www.oep.org.bo
  - name: Datos Bolivia
    role: curator
    uri: https://github.com/datos-bolivia
---

# Resultados Nacionales — Elecciones Generales 2020 (OEP)

Agregación directa sobre el archivo Parquet de actas electorales (`elecciones_generales_2020.parquet`, más de 444 mil registros a nivel de mesa), totalizando votos válidos por organización política en todo el territorio nacional.

```sql
-- source: elecciones-bolivia:dataset
-- classification: ine-dpa:municipios
SELECT TRIM(opcion) AS organizacion_politica,
       SUM(TRY_CAST(conteo AS BIGINT)) AS votos,
       COUNT(DISTINCT municipio) AS municipios_con_votos
FROM elecciones_generales_2020
WHERE opcion IS NOT NULL
  AND UPPER(TRIM(opcion)) NOT IN ('INSCRITOS', 'EMITIDOS', 'VALIDOS', 'BLANCOS', 'NULOS')
  AND conteo IS NOT NULL
GROUP BY TRIM(opcion)
HAVING SUM(TRY_CAST(conteo AS BIGINT)) > 0
ORDER BY votos DESC;
```

```vega-lite
{
  "$schema": "https://vega.github.io/schema/vega-lite/v5.json",
  "description": "Distribución de votos válidos por organización política en las Elecciones Generales 2020",
  "data": { "name": "table" },
  "mark": { "type": "arc", "innerRadius": 64, "tooltip": true },
  "encoding": {
    "theta": {
      "field": "votos",
      "type": "quantitative",
      "title": "Votos válidos"
    },
    "color": {
      "field": "organizacion_politica",
      "type": "nominal",
      "title": "Organización política"
    }
  }
}
```
