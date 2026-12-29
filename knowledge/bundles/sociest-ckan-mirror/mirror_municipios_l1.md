---
type: Dataset
title: Réplica CKAN — Municipios de Bolivia INE DPA (Acceso Comunitario)
description: Réplica de difusión comunitaria de los 343 municipios de Bolivia servida desde catalogo-prueba.sociest.org con verificación criptográfica de integridad y uso reservado a consulta humana.
status: active
tags:
- TLP:GREEN
- mirror
- ckan-odkn
- l1
- municipios
- ine-dpa
- sociest
x-odkn:
  contracts:
  - path: contracts/municipios.datapackage.json
    sha256: aa4332290f4ffafd45eca06970b6f1ba01744663423579b12f67da2bb063353d
    standard: tableschema/datapackage
  distributions:
  - ref: https://catalogo-prueba.sociest.org/dataset/a375a032-56a7-4ff9-a30d-198d5e26ac16/resource/395e86c0-62cb-475e-a27c-84e78dca4789/download/municipios.csv
    sha256: 5b6af053204393225c5d630ab4c8bdd0b0005dcbda06616b4c826d3549a506e6
    media_type: text/csv
  lineage:
  - relation: prov:wasDerivedFrom
    ref: https://datos.bo/bundles/ine-dpa/municipios
  relations:
  - predicate: dct:spatial
    ref: https://www.wikidata.org/wiki/Q750
  - predicate: skos:exactMatch
    ref: https://datos.bo/bundles/ine-dpa/municipios
  coverage:
    temporal:
      start: '2024-01-01'
      end: null
      accrual_periodicity: P1Y
    spatial_bbox:
    - -69.64
    - -22.9
    - -57.45
    - -9.67
x-datos-bo:
  dimensions:
  - municipio
  - provincia
  - departamento
  attributions:
  - name: INE
    role: publisher
    uri: https://www.ine.gob.bo
  - name: SOCIEST
    role: custodian
    uri: https://catalogo-prueba.sociest.org/organization/sociest
  - name: Datos Bolivia
    role: curator
    uri: https://github.com/datos-bolivia
---

# Réplica CKAN — Municipios de Bolivia (Acceso Comunitario)

Réplica de validación bajo régimen de difusión comunitaria hospedada en el nodo universitario de DataUMSA / SOCIEST para el padrón territorial de municipios de Bolivia.

## Propósito de Verificación Multinivel

- **Disponibilidad en servidor CKAN:** descarga pública bajo condiciones de difusión comunitaria académica.
- **Comportamiento en Datos Bolivia:** permite la carga tabular verificada por suma SHA-256 para personas investigadoras, mientras permanece excluida de índices de entrenamiento o consulta por asistentes automatizados externos.
- **Identificador en catálogo CKAN:** `a375a032-56a7-4ff9-a30d-198d5e26ac16`

## Fuentes y Referencias Oficiales

- **Réplica en vivo (Catálogo CKAN):** [Municipios INE DPA en DataUMSA / SOCIEST](https://catalogo-prueba.sociest.org/dataset/datos-bo-mirror-municipios-l1)
- **Fuente original:** [Instituto Nacional de Estadística (INE)](https://www.ine.gob.bo)
- **Extensión de federación CKAN:** [Repositorio oficial en GitHub](https://github.com/andres-chirinos/ckanext-odkn)
