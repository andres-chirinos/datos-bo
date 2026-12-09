---
type: View
title: Evolución Mensual de Defunciones Registradas por Sexo (SERECÍ)
description: Serie temporal mensual de decesos inscritos en el Servicio de Registro Cívico (SERECÍ) desagregados por sexo a escala nacional.
status: active
tags:
- TLP:CLEAR
- salud
- demografia
- mortalidad
- sereci
- municipios
- bolivia
x-odkn:
  class: computation
  lineage:
  - relation: prov:wasDerivedFrom
    path: /dataset.md
x-datos-bo:
  attributions:
  - name: SERECÍ (OEP)
    role: publisher
    uri: https://www.oep.org.bo
  - name: Sociedatos
    role: curator
    uri: https://github.com/sociedatos
  - name: Datos Bolivia
    role: contributor
    uri: https://github.com/datos-bolivia
---

# Evolución Mensual de Defunciones Registradas (SERECÍ)

Serie agregada mensual de registros civiles de defunción consolidados a partir de los 327 municipios presentes en `registro.civil.csv`, diferenciando registros femeninos (`F`) y masculinos (`M`).

```sql
-- source: bo-mortalidad:dataset
-- classification: ine-dpa:municipios
SELECT SUBSTR(CAST(fecha AS VARCHAR), 1, 7) || '-01' AS mes,
       CASE UPPER(TRIM(sexo))
         WHEN 'F' THEN 'Femenino'
         WHEN 'M' THEN 'Masculino'
         ELSE 'Sin dato'
       END AS sexo,
       SUM(TRY_CAST(decesos AS BIGINT)) AS decesos
FROM registro_civil
WHERE fecha IS NOT NULL
  AND LENGTH(TRIM(CAST(fecha AS VARCHAR))) >= 7
  AND UPPER(TRIM(sexo)) IN ('F', 'M')
GROUP BY 1, 2
ORDER BY 1 ASC, 2 ASC;
```

```vega-lite
{
  "$schema": "https://vega.github.io/schema/vega-lite/v5.json",
  "description": "Defunciones mensuales registradas en el SERECÍ por sexo",
  "data": { "name": "table" },
  "mark": { "type": "line", "strokeWidth": 2 },
  "encoding": {
    "x": {
      "field": "mes",
      "type": "temporal",
      "title": "Mes"
    },
    "y": {
      "field": "decesos",
      "type": "quantitative",
      "title": "Defunciones registradas"
    },
    "color": {
      "field": "sexo",
      "type": "nominal",
      "title": "Sexo"
    }
  }
}
```
