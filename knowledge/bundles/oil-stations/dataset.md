---
type: Dataset
title: Estaciones de Gasolina
description: Registros de estaciones de gasolina en el Bolivia.
tags:
- TLP:CLEAR
- energia
- combustibles
- estaciones
- anh
- geoespacial
- bolivia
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
  - predicate: dct:conformsTo
    ref: https://datos.bo/bundles/anh-dispatch-reports/classifications/combustibles
  coverage:
    temporal:
      start: '2024-01-01'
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
  - name: ANH
    role: publisher
    uri: https://www.anh.gob.bo
  - name: Sociedatos
    role: curator
    uri: https://github.com/sociedatos
---

# Estaciones de Servicio y Saldos de Combustibles en Bolivia

Directorio georreferenciado de estaciones de servicio reguladas por la Agencia Nacional de Hidrocarburos (ANH) y seguimiento de saldos operativos de combustibles líquidos (gasolina especial, diésel oíl y stock en planta).

## Usos Analíticos Principales

- **Cobertura Territorial:** Cruce espacial con departamentos INE DPA y análisis de densidad de surtidores por población.
- **Disponibilidad de Combustible:** Monitoreo de saldos en estación (`saldo_octano`, `saldo_bsa`) frente a stock mayorista en planta (`saldo_planta`).
- **Interoperabilidad Semántica:** Enlazable con reportes de despacho de YPFB/ANH y mapas departamentales sobre OpenStreetMap.
## Fuentes y Referencias Oficiales

- **Institución reguladora:** [Agencia Nacional de Hidrocarburos (ANH)](https://www.anh.gob.bo) · [Sistema de Abastecimiento ANH](https://abastecimiento.prod.anh.gob.bo)
- **Curación y repositorio de datos:** [Sociedatos — bo-combustible](https://github.com/sociedatos/bo-combustible)
