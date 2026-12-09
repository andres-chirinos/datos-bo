---
type: Dataset
title: Estadísticas AGETIC
tags:
- TLP:CLEAR
- gobierno-digital
- agetic
- ciudadania-digital
- interoperabilidad
- bolivia
x-odkn:
  contracts:
  - path: datapackage.json
    sha256: aeba5263366d228c9ba5b60238d895acc7003a0fdc7c368dcb13472211f89ee8
    standard: tableschema/datapackage
  distributions:
  - ref: https://docs.google.com/spreadsheets/d/e/2PACX-1vSp9n8ENh1spKCUJ_fdqDpcdo2mCNDTLi0UL8xLlFvvfoY5VZFDjM69hujmNfniMM_4ZX5vMazJO1Jk/pub?gid=762714425&single=true&output=csv
    media_type: text/csv
  - ref: https://docs.google.com/spreadsheets/d/e/2PACX-1vSp9n8ENh1spKCUJ_fdqDpcdo2mCNDTLi0UL8xLlFvvfoY5VZFDjM69hujmNfniMM_4ZX5vMazJO1Jk/pub?gid=751947932&single=true&output=csv
    media_type: text/csv
  - ref: https://docs.google.com/spreadsheets/d/e/2PACX-1vSp9n8ENh1spKCUJ_fdqDpcdo2mCNDTLi0UL8xLlFvvfoY5VZFDjM69hujmNfniMM_4ZX5vMazJO1Jk/pub?gid=2038574110&single=true&output=csv
    media_type: text/csv
  - ref: https://docs.google.com/spreadsheets/d/e/2PACX-1vSp9n8ENh1spKCUJ_fdqDpcdo2mCNDTLi0UL8xLlFvvfoY5VZFDjM69hujmNfniMM_4ZX5vMazJO1Jk/pub?gid=1066248476&single=true&output=csv
    media_type: text/csv
  lineage:
  - relation: prov:wasDerivedFrom
    ref: https://docs.google.com/spreadsheets/d/e/2PACX-1vSp9n8ENh1spKCUJ_fdqDpcdo2mCNDTLi0UL8xLlFvvfoY5VZFDjM69hujmNfniMM_4ZX5vMazJO1Jk/pub?gid=762714425&single=true&output=csv
  - relation: prov:wasDerivedFrom
    ref: https://docs.google.com/spreadsheets/d/e/2PACX-1vSp9n8ENh1spKCUJ_fdqDpcdo2mCNDTLi0UL8xLlFvvfoY5VZFDjM69hujmNfniMM_4ZX5vMazJO1Jk/pub?gid=751947932&single=true&output=csv
  - relation: prov:wasDerivedFrom
    ref: https://docs.google.com/spreadsheets/d/e/2PACX-1vSp9n8ENh1spKCUJ_fdqDpcdo2mCNDTLi0UL8xLlFvvfoY5VZFDjM69hujmNfniMM_4ZX5vMazJO1Jk/pub?gid=2038574110&single=true&output=csv
  - relation: prov:wasDerivedFrom
    ref: https://docs.google.com/spreadsheets/d/e/2PACX-1vSp9n8ENh1spKCUJ_fdqDpcdo2mCNDTLi0UL8xLlFvvfoY5VZFDjM69hujmNfniMM_4ZX5vMazJO1Jk/pub?gid=1066248476&single=true&output=csv
  coverage:
    temporal:
      start: '2018-01-01'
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
  - predicate: dct:conformsTo
    ref: https://datos.bo/bundles/datos-gob-bo/classifications/entidades_publicas
x-datos-bo:
  dimensions:
  - annio
  - registros
  - autentificaciones
  - aprobacion_documentos
  - notificaciones_electronicas
  attributions:
  - name: AGETIC
    role: publisher
    uri: https://www.agetic.gob.bo
  - name: Datos Bolivia
    role: curator
    uri: https://github.com/datos-bolivia
status: active
description: Series estadísticas anuales de AGETIC sobre ciudadanía digital, interoperabilidad estatal,
  facturación y pasarela de pagos en Bolivia.
---

# Estadísticas AGETIC

Este nodo agrupa varias series de estadísticas de AGETIC, incluyendo ciudadanía digital, interoperabilidad, emisión de facturas y pasarela de pagos. Cada recurso está disponible como CSV a través de la hoja de cálculo publicada y se describe en el `datapackage.json`.

# Conceptos Relacionados (SKOS)

Este dataset está enriquecido semánticamente utilizando vocabularios controlados. Puedes explorar las definiciones formales asociadas:

- [Ciudadanía Digital](concepts/digital_citizenship.md) - [Q5275815](https://www.wikidata.org/wiki/Q5275815)
- [Interoperabilidad](concepts/interoperability.md) - [Q730006](https://www.wikidata.org/wiki/Q730006)
## Fuentes y Referencias Oficiales

- **Institución publicadora:** [AGETIC — Agencia de Gobierno Electrónico y Tecnologías de Información y Comunicación](https://www.agetic.gob.bo)
- **Portal de transparencia:** [datos.gob.bo](https://datos.gob.bo) · [gob.bo](https://www.gob.bo)
- **Curación comunitaria:** [Datos Bolivia](https://github.com/datos-bolivia)
