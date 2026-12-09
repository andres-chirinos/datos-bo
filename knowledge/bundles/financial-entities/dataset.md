---
type: Dataset
title: Entidades Financieras
description: Registros de puntos de atención y entidades financieras (sucursales,
  cajeros automáticos, etc.) en Bolivia.
tags:
- TLP:CLEAR
- finanzas
- banca
- asfi
- geoespacial
- sucursales
- bolivia
x-odkn:
  contracts:
  - path: datapackage.yaml
    sha256: e8bba3a537c6bb0e74dcd5eb0da509f905dd127d0256f43d70789ee73949dbe0
    standard: tableschema/datapackage
  distributions:
  - ref: https://www.kaggle.com/datasets/sociest/puntos-de-atencin-asfi-bolivia/puntosAtencion_busqueda_completo.csv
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
      accrual_periodicity: P3M
    spatial_bbox:
    - -69.64
    - -22.9
    - -57.45
    - -9.67
status: active
x-datos-bo:
  attributions:
  - name: ASFI
    role: publisher
    uri: https://www.asfi.gob.bo
  - name: SOCIEST
    role: curator
    uri: https://www.kaggle.com/sociest
---

Este dataset contiene información geoespacial de puntos de interés: cada fila representa una sucursal, agencia, corresponsal o cajero automático de una entidad financiera.

- **Análisis espacial**: Visualizar la distribución de los puntos de atención financiera en un mapa interactivo. Agrupar por `entidad`, `tipoPAF` y `departamento`.
- **Análisis descriptivo**: Conocer la concentración de sucursales y cajeros automáticos por banco o por ubicación geográfica.
- **Cruce de datos**: Se puede integrar con datos demográficos, densidad poblacional o comerciales para evaluar la inclusión o cobertura financiera por zona.
- **Dashboard recomendado**: Mapa de puntos de interés (POIs) interactivo con filtros por entidad financiera (`entidad`), departamento (`departamento`), y grupo de atención (`desGrupo`).
## Fuentes y Referencias Oficiales

- **Institución supervisora:** [Autoridad de Supervisión del Sistema Financiero (ASFI)](https://www.asfi.gob.bo)
- **Curación del dataset:** [SOCIEST (Kaggle)](https://www.kaggle.com/sociest)
