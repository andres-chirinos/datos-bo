---
type: Classification
title: Combustibles Regulados de Bolivia (ANH)
description: Clasificador sectorial de hidrocarburos y combustibles regulados (Gasolina
  Especial, Premium, Diésel Oíl, GNV y GLP).
status: active
tags:
- TLP:CLEAR
- clasificador
- energia
- hidrocarburos
- combustibles
- anh
- bolivia
x-odkn:
  class: data
  contracts:
  - path: combustibles.datapackage.json
    sha256: 713e991e245b6dd88ca65640d9375b4b194e2fd9b284947abc81d3d8151eca33
    standard: tableschema/datapackage
  distributions:
  - name: combustibles
    path: combustibles.csv
    sha256: 40e91ed8f6cacb648eb55354485e9af171b83f0e98b9c6365fca9b8a00a267c5
    media_type: text/csv
  coverage:
    temporal:
      start: '2020-01-01'
      end: null
      accrual_periodicity: P1Y
    spatial_bbox:
    - -69.64
    - -22.9
    - -57.45
    - -9.67
  relations:
  - predicate: dct:spatial
    ref: https://www.wikidata.org/wiki/Q750
x-datos-bo:
  attributions:
  - name: ANH
    role: publisher
    uri: https://www.anh.gob.bo
  - name: Datos Bolivia
    role: curator
    uri: https://github.com/datos-bolivia
---

# Combustibles Regulados de Bolivia (ANH)

Clasificador sectorial energético para armonizar nombres de combustibles entre reportes de despacho YPFB/ANH y saldos en surtidores.
