---
type: Classification
title: Municipios de Bolivia (INE DPA)
description: Clasificación territorial de tercer nivel (343 municipios, GAIOCs y TIOCs
  oficiales de Bolivia según INE / Censo 2024, código INE de 6 dígitos).
status: active
tags:
- TLP:CLEAR
- geografia
- territorio
- ine
- dpa
- municipios
x-odkn:
  class: data
  contracts:
  - path: datapackage.json
    sha256: 12749e6bd5d40bb77bda64cff8755a4f80bd3d3ce3e926a9a632e04dbe5965b7
    standard: tableschema/datapackage
  distributions:
  - name: municipios
    path: municipios.csv
    sha256: 5b6af053204393225c5d630ab4c8bdd0b0005dcbda06616b4c826d3549a506e6
    media_type: text/csv
  relations:
  - predicate: skos:broader
    path: provincias.md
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

# Municipios de Bolivia

Clasificación territorial de tercer nivel (343 municipios, autonomías indígena originario campesinas y territorios indígena originario campesinos con código INE `DDPPMM` de 6 dígitos) empleada para cruces municipales de censo, salud, mortalidad, cartera de créditos, elecciones, meteorología y seguridad ciudadana.

## Fuentes y Referencias Oficiales

- **Instituto Nacional de Estadística (INE):** [División Político-Administrativa y Censo de Población y Vivienda 2024](https://www.ine.gob.bo)
- **Curación comunitaria:** [Datos Bolivia](https://github.com/datos-bolivia) y [DataUMSA](https://github.com/dataumsa)
