---
type: Dataset
title: Calidad del Aire — Mediciones ICA
description: Mediciones del Índice de Calidad del Aire (ICA) en estaciones de monitoreo, con coordenadas
  geográficas.
tags:
- TLP:CLEAR
- ambiente
- calidad-aire
- ica
- monitoreo
- geoespacial
- bolivia
x-odkn:
  contracts:
  - path: datapackage.yml
    sha256: 4a82fe9947c159dae75338c34f2c1805eec0764b90675ddaa78c383c967ef8fe
    standard: tableschema/datapackage
  distributions:
  - ref: https://www.kaggle.com/datasets/sociest/calidad-aire-monica/air_quality_consolidated.csv
    media_type: text/csv
  coverage:
    temporal:
      start: '2023-01-01'
      end: null
      accrual_periodicity: P1D
    spatial_bbox:
    - -69.64
    - -22.9
    - -57.45
    - -9.67
  relations:
  - predicate: dct:spatial
    ref: https://www.wikidata.org/wiki/Q750
status: active
x-datos-bo:
  attributions:
  - name: Red MoniCA (MMAyA)
    role: publisher
    uri: https://www.mmaya.gob.bo
  - name: Swisscontact
    role: contributor
    uri: https://www.swisscontact.org
  - name: SOCIEST
    role: curator
    uri: https://www.kaggle.com/sociest
---

# Uso Analítico

Este dataset es **espacio-temporal puntual**: cada fila es una medición en un lugar y momento específico.

- **Análisis temporal**: Agrupar por `DATE_TRUNC('day', fecha_hora_registro)` o `DATE_TRUNC('month', ...)`. Usar `AVG(valor_ica)` para tendencia diaria/mensual.
- **Análisis espacial**: Agrupar por `lugar_nombre`. Usar `AVG(valor_ica)` para comparar estaciones. Visualizar con mapa de puntos (`latitude`, `longitude`).
- **Dashboard recomendado**: Gráfico de línea temporal (x=fecha, y=AVG(valor_ica)) + Mapa de puntos por estación + Barras comparativas por estación.

# Joins

Puede cruzarse con [alertas SENAMHI](/tables/alerts_senamhi_alerts.md) por proximidad temporal (`fecha_hora_registro`) para correlacionar contaminación con eventos climáticos.

# Conceptos Relacionados (SKOS)

Este dataset está enriquecido semánticamente utilizando terminologías estándar y vocabularios controlados. Puedes explorar las definiciones formales y relaciones SKOS de las variables medidas en los siguientes documentos de concepto:

- [Índice de Calidad del Aire (ICA/AQI)](concepts/air_quality_index.md) - [Q2364111](https://www.wikidata.org/wiki/Q2364111)
- [Material Particulado 2.5 (PM2.5)](concepts/pm25.md) - [Q3243162](https://www.wikidata.org/wiki/Q3243162)

# Citations

[1] Escala ICA EPA — https://www.airnow.gov/aqi/aqi-basics/
## Fuentes y Referencias Oficiales

- **Red oficial de monitoreo:** Red MoniCA — [Ministerio de Medio Ambiente y Agua (MMAyA)](https://www.mmaya.gob.bo) con soporte técnico de [Swisscontact](https://www.swisscontact.org)
- **Curación del dataset:** [SOCIEST (Kaggle)](https://www.kaggle.com/sociest)
