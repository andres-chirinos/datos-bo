---
type: Classification
title: Entidades Públicas de Bolivia (Gobierno Digital y Datos Abiertos)
description: Clasificador transversal de 34 instituciones públicas clave del Estado
  Plurinacional de Bolivia (ministerios, entes reguladores, descentralizadas y gobiernos
  autónomos) para conectar datos abiertos (datos.gob.bo), trámites ciudadanos (gob.bo)
  e interoperabilidad estatal (AGETIC).
status: active
tags:
- TLP:CLEAR
- clasificador
- gobierno-digital
- entidades-publicas
- transparencia
- agetic
- bolivia
x-odkn:
  class: data
  contracts:
  - path: entidades_publicas.datapackage.json
    sha256: ced1e6a716d99a4120b4c99dc46671fbf3ff162f4318e51c752f04f4673d2a44
    standard: tableschema/datapackage
  distributions:
  - name: entidades_publicas
    path: entidades_publicas.csv
    sha256: 9636bdaccf5c7c2698c43238092b665fe81900c3973bc5a646abdcf7069468b5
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
  - name: AGETIC
    role: publisher
    uri: https://datos.gob.bo
  - name: Datos Bolivia
    role: curator
    uri: https://github.com/datos-bolivia
---

# Entidades Públicas de Bolivia

Clasificador institucional no territorial que enlaza el catálogo de datos abiertos (`datos-gob-bo`), el directorio de trámites estatales (`tramites-bo`) y las estadísticas de interoperabilidad (`agetic-data`) mediante siglas canónicas de entidades públicas (`AGETIC`, `INE`, `MINEDU`, `MINSALUD`, `MDRYT`, `MOPSV`, `BCB`, `ASFI`, `ANH`, `ANB`, `SIN`, `OEP`, `MP`, entre otras).

## Fuentes y Referencias Oficiales

- **AGETIC — Portal Nacional de Datos Abiertos:** [https://datos.gob.bo](https://datos.gob.bo)
- **AGETIC — Portal Único de Trámites del Estado:** [https://www.gob.bo](https://www.gob.bo)
- **Curación comunitaria:** [Datos Bolivia](https://github.com/datos-bolivia)
