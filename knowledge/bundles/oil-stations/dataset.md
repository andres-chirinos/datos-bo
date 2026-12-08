---
type: Dataset
title: Estaciones de Gasolina
description: Registros de estaciones de gasolina en el Bolivia.
tags:
- TLP:CLEAR
x-odkn:
  contracts:
  - path: datapackage.yaml
    sha256: 6528ca21369dcbe94a078f7db29a740f6e678a88e25d7b004cbc60373b0ec400
    standard: tableschema/datapackage
  distributions:
  - ref: https://raw.githubusercontent.com/sociedatos/bo-combustible/main/stations.csv
    media_type: text/csv
  - ref: https://raw.githubusercontent.com/sociedatos/bo-combustible/main/data/202631.csv
    media_type: text/csv
  relations:
  - predicate: dct:spatial
    ref: https://www.wikidata.org/wiki/Q750
  - predicate: dct:conformsTo
    ref: https://datos.bo/bundles/ine-dpa/departamentos
status: active
---

Este dataset es geoespacial de eventos: cada fila es una alerta con su zona de cobertura como polígono.

- **Análisis espacial**: Visualizar polígonos de alerta en mapa interactivo. Agrupar por atributos categóricos (tipo de alerta, departamento).
- **Análisis temporal**: Si hay columna de fecha, agrupar por mes para ver frecuencia de alertas.
- **Cruce de datos**: Correlacionar con calidad del aire por fecha para estudiar impacto de eventos climáticos en contaminación.
- **Dashboard recomendado**: Mapa de polígonos de alertas + Barras por tipo de alerta + Línea de frecuencia mensual.
