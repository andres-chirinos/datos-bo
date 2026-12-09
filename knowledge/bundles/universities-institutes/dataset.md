---
type: Dataset
title: Catálogo de Universidades, Sedes y Carreras
description: Catálogo completo de universidades e institutos, con el detalle de sus
  respectivas sedes, carreras ofertadas y plazas disponibles.
tags:
- TLP:CLEAR
- educacion
- universidades
- institutos
- carreras
- bolivia
x-odkn:
  contracts:
  - path: datapackage.yaml
    sha256: b72ca7306467f63f3fd9b9c8be16ed1c067df73542f1f7174f5a2f3da47b5d50
    standard: tableschema/datapackage
  distributions:
  - ref: https://docs.google.com/spreadsheets/d/e/2PACX-1vSSUQH2KMj4lCWQNX_WLsuuYuYLeoCnmxvpB2WJgc_JGpzFeol3GeO5MrGeiNcVKLRXOO4x6ZOGEYQg/pub?gid=894349519&single=true&output=csv
    media_type: text/csv
  - ref: https://docs.google.com/spreadsheets/d/e/2PACX-1vSSUQH2KMj4lCWQNX_WLsuuYuYLeoCnmxvpB2WJgc_JGpzFeol3GeO5MrGeiNcVKLRXOO4x6ZOGEYQg/pub?gid=103409649&single=true&output=csv
    media_type: text/csv
  relations:
  - predicate: dct:spatial
    ref: https://www.wikidata.org/wiki/Q750
  - predicate: dct:conformsTo
    ref: https://datos.bo/bundles/ine-dpa/departamentos
  coverage:
    temporal:
      start: '2023-01-01'
      end: null
      accrual_periodicity: P1Y
    spatial_bbox:
    - -69.64
    - -22.9
    - -57.45
    - -9.67
status: active
x-datos-bo:
  attributions:
  - name: Ministerio de Educación
    role: publisher
    uri: https://www.minedu.gob.bo
  - name: Datos Bolivia
    role: curator
    uri: https://github.com/datos-bolivia
---

Este dataset contiene información sobre la oferta académica a nivel universitario:

- **Análisis de cobertura académica**: Permite identificar qué carreras se ofrecen en qué sedes o regiones geográficas.
- **Análisis de capacidad**: Evaluación de la oferta de plazas (`PLAZAS DISPONIBLES`) agrupando por carreras o por universidad.
- **Cruce de datos**: Se puede integrar con datos demográficos o de demanda laboral para planificar y ajustar la oferta académica del país.
- **Dashboard recomendado**: Panel de control con filtros por Universidad y Sede, gráficos de barras de carreras con mayor/menor cantidad de plazas disponibles.
## Fuentes y Referencias Oficiales

- **Institución educativa:** [Ministerio de Educación del Estado Plurinacional de Bolivia](https://www.minedu.gob.bo)
- **Curación comunitaria:** [Datos Bolivia](https://github.com/datos-bolivia)
