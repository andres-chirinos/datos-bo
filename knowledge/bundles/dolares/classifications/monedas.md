---
type: Classification
title: Monedas y Activos de Referencia (ISO 4217 / Bolivia)
description: Clasificador transversal de divisas, stablecoins y activos de reserva
  (BOB, USD, USDT, EUR, UFV, XAU) para unir datasets monetarios y cambiarios.
status: active
tags:
- TLP:CLEAR
- clasificador
- economia
- finanzas
- monedas
- iso-4217
- bolivia
x-odkn:
  class: data
  contracts:
  - path: monedas.datapackage.json
    sha256: 7f4526ac607df67004ac63c360dd0cf5677bca632594fa93e27c5c8e6763f9bc
    standard: tableschema/datapackage
  distributions:
  - name: monedas
    path: monedas.csv
    sha256: 43f28e86e01c91c32692fa2af7b60c87a651ce147611f5631fca3c0cafe92dc5
    media_type: text/csv
  coverage:
    temporal:
      start: '2015-01-01'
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
  - name: BCB
    role: publisher
    uri: https://www.bcb.gob.bo
  - name: Datos Bolivia
    role: curator
    uri: https://github.com/datos-bolivia
---

# Monedas y Activos de Referencia (ISO 4217 / Bolivia)

Clasificador no territorial que conecta series de tipo de cambio paralelo (`dolares`), mercado P2P (`p2p-bob-exchange`) y reservas internacionales del BCB (`bcb-semanal`) mediante conceptos compartidos como **Boliviano (BOB)**, **Tether USD (USDT)** y **Oro Monetario (XAU)**.
