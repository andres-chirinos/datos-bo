---
type: Dataset
title: Red de Estaciones Meteorológicas de Bolivia (SENAMHI)
tags:
- TLP:CLEAR
- clima
- meteorologia
- senamhi
- ambiente
- geoespacial
- bolivia
x-odkn:
  contracts:
  - path: datapackage.yaml
    sha256: aa567f34779db5844209f903221169436c604a5f0333b763e5163cbd4fb7d31a
    standard: tableschema/datapackage
  distributions:
  - ref: https://raw.githubusercontent.com/sociedatos/bo-meteorologia/main/stations.csv
    media_type: text/csv
  lineage:
  - relation: prov:wasDerivedFrom
    ref: https://github.com/sociedatos/bo-meteorologia
  relations:
  - predicate: dct:spatial
    ref: https://www.wikidata.org/wiki/Q750
  - predicate: dct:conformsTo
    ref: https://datos.bo/bundles/ine-dpa/departamentos
  - predicate: dct:conformsTo
    ref: https://datos.bo/bundles/ine-dpa/provincias
  - predicate: dct:conformsTo
    ref: https://datos.bo/bundles/ine-dpa/municipios
  coverage:
    temporal:
      start: '2020-01-01'
      end: null
      accrual_periodicity: P1D
    spatial_bbox:
    - -69.64
    - -22.9
    - -57.45
    - -9.67
x-datos-bo:
  dimensions:
  - nameDepartment
  - nameMunicipality
  - nameBasin
  - macroregion
  - stationType
  attributions:
  - name: SENAMHI
    role: publisher
    uri: https://senamhi.gob.bo
  - name: Sociedatos
    role: curator
    uri: https://github.com/sociedatos
status: active
description: Red nacional de estaciones meteorológicas y series climáticas del SENAMHI
  enlazadas a departamentos, provincias y municipios de Bolivia.
---

# Red de Estaciones Meteorológicas de Bolivia (SENAMHI)

Catálogo y red nacional de estaciones meteorológicas operadas y coordinadas por el Servicio Nacional de Meteorología e Hidrología (SENAMHI), recopiladas y estandarizadas por Sociedatos.

## Contexto y Cobertura Hidrometeorológica

La topografía de Bolivia abarca un gradiente altitudinal que va desde los 80 metros sobre el nivel del mar en las llanuras amazónicas del río Paraguay hasta más de 6.500 msnm en las cumbres de la Cordillera Occidental.

El SENAMHI mantiene una red de estaciones pluviométricas, climatológicas ordinarias y sinópticas principales distribuidas en tres macrocuencas:
1. **Cuenca del Amazonas:** Abarca el norte y oriente (Beni, Pando, norte de La Paz, Santa Cruz y Cochabamba).
2. **Cuenca del Plata:** Al sur del país (Tarija, Chuquisaca y este de Potosí).
3. **Cuenca Endorreica o del Altiplano:** Altiplano norte y sur, regulada por los lagos Titicaca y Poopó y los salares de Uyuni y Coipasa.



## Líneas de Aplicación Climática

- **Gestión de Riesgos y Alertas Tempranas:** Modelación hidrológica para la predicción de crecidas en la cuenca del Mamoré y cuenca del Pilcomayo.
- **Seguridad Alimentaria y Sequías:** Vigilancia del balance hídrico en áreas agrícolas del Chaco boliviano y valles interandinos.
- **Calibración Satelital:** Ground-truth para corregir estimaciones satelitales de precipitación (CHIRPS, GPM) en zonas de alta montaña.
## Fuentes y Referencias Oficiales

- **Institución meteorológica:** [Servicio Nacional de Meteorología e Hidrología (SENAMHI)](https://senamhi.gob.bo)
- **Curación y repositorio de datos:** [Sociedatos — bo-meteorologia](https://github.com/sociedatos/bo-meteorologia)
