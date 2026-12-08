---
type: Classification
title: Departamentos de Bolivia (INE DPA)
description: Catálogo canónico de los 9 departamentos de Bolivia con código INE de
  2 dígitos, capital, coordenadas y población referencial.
status: active
tags:
- TLP:CLEAR
- geografia
- territorio
- ine
- dpa
x-odkn:
  class: data
  contracts:
  - path: datapackage.json
    sha256: 569d57bfc2505ab30108a65e08496b8320967665bde666bf3ba65eeb58666ad5
    standard: tableschema/datapackage
  distributions:
  - path: departamentos.csv
    sha256: 8016640f22b7396859141910e6c6bf628e71185b6300d22644b6c6445d4f7eb6
    media_type: text/csv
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
  relations:
  - predicate: dct:spatial
    ref: https://www.wikidata.org/wiki/Q750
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

# Departamentos de Bolivia

Clasificación territorial de primer nivel (códigos INE `01` a `09`) utilizada como clave de enlace entre los bundles de la red DataMesh Bolivia.
