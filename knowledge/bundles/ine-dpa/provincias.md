---
type: Classification
title: Provincias de Bolivia (INE DPA)
description: Clasificación territorial de segundo nivel (113 provincias oficiales de
  Bolivia según División Político-Administrativa INE / Censo 2024, código INE de 4 dígitos).
status: active
tags:
- TLP:CLEAR
- geografia
- territorio
- ine
- dpa
- provincias
x-odkn:
  class: data
  contracts:
  - path: datapackage.json
    sha256: 12749e6bd5d40bb77bda64cff8755a4f80bd3d3ce3e926a9a632e04dbe5965b7
    standard: tableschema/datapackage
  distributions:
  - name: provincias
    path: provincias.csv
    sha256: 94b8719223520afb1b4317831f996056137d8887bf51fad89a728d7106d2d7c5
    media_type: text/csv
  relations:
  - predicate: skos:broader
    path: departamentos.md
  - predicate: dct:spatial
    ref: https://www.wikidata.org/wiki/Q750
  coverage:
    spatial_bbox:
    - -69.64
    - -22.9
    - -57.45
    - -9.67
    temporal:
      start: '2012-01-01'
      end: null
      accrual_periodicity: P1Y
x-datos-bo:
  attributions:
  - name: INE
    role: publisher
    uri: https://www.ine.gob.bo
  - name: Datos Bolivia
    role: curator
    uri: https://github.com/datos-bolivia
  - name: DataUMSA
    role: contributor
    uri: https://github.com/dataumsa
---

# Provincias de Bolivia

Clasificación territorial de segundo nivel (113 provincias con código INE `DDPP` de 4 dígitos) agrupada jerárquicamente bajo los 9 departamentos de Bolivia.

## Fuentes y Referencias Oficiales

- **Instituto Nacional de Estadística (INE):** [División Político-Administrativa y Censo de Población y Vivienda 2024](https://www.ine.gob.bo)
- **Curación comunitaria:** [Datos Bolivia](https://github.com/datos-bolivia) y [DataUMSA](https://github.com/dataumsa)
