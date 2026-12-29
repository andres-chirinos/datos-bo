---
type: Dataset
title: Réplica CKAN — Departamentos INE DPA (Acceso Público Abierto)
description: Réplica pública abierta del clasificador oficial de los 9 departamentos de Bolivia servida desde catalogo-prueba.sociest.org con descarga directa verificada y esquema tabular.
status: active
tags:
- TLP:CLEAR
- mirror
- ckan-odkn
- l0
- geografia
- ine-dpa
- sociest
x-odkn:
  contracts:
  - path: contracts/departamentos.datapackage.json
    sha256: 273f9147f70236103b3d1d65a661ddd86080035eaf319169ef53edd439b5ed2b
    standard: tableschema/datapackage
  distributions:
  - ref: https://catalogo-prueba.sociest.org/dataset/7dff8212-cd94-4874-a614-a2d3fa739796/resource/870a4baf-2d17-4535-a9d6-12d26c7e3c5f/download/departamentos.csv
    sha256: 8016640f22b7396859141910e6c6bf628e71185b6300d22644b6c6445d4f7eb6
    media_type: text/csv
  lineage:
  - relation: prov:wasDerivedFrom
    ref: https://datos.bo/bundles/ine-dpa/departamentos
  relations:
  - predicate: dct:spatial
    ref: https://www.wikidata.org/wiki/Q750
  - predicate: skos:exactMatch
    ref: https://datos.bo/bundles/ine-dpa/departamentos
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
  - departamento
  - codigo_ine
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

# Réplica CKAN — Departamentos INE DPA (Acceso Público Abierto)

Réplica verificada de datos públicos abiertos hospedada en el nodo universitario de DataUMSA / SOCIEST para el clasificador oficial de los nueve departamentos de Bolivia.

## Propósito de Verificación Interinstitucional

- **Disponibilidad en servidor CKAN:** descarga anónima abierta mediante HTTPS con verificación de integridad SHA-256.
- **Comportamiento en Datos Bolivia:** descarga directa habilitada, vistas previas tabulares disponibles y consulta permitida desde asistentes de investigación.
- **Identificador en catálogo CKAN:** `7dff8212-cd94-4874-a614-a2d3fa739796`

## Fuentes y Referencias Oficiales

- **Réplica en vivo (Catálogo CKAN):** [Departamentos INE DPA en DataUMSA / SOCIEST](https://catalogo-prueba.sociest.org/dataset/datos-bo-mirror-dpa-l0)
- **Fuente original:** [Instituto Nacional de Estadística (INE)](https://www.ine.gob.bo)
- **Extensión de federación CKAN:** [Repositorio oficial en GitHub](https://github.com/andres-chirinos/ckanext-odkn)
