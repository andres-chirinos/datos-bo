---
type: Dataset
title: Censo Nacional Agropecuario 2013 (Nodo DataUMSA / SOCIEST)
description: Dataset agropecuario publicado en el nodo CKAN-ODKN DataUMSA (catalogo-prueba.sociest.org) con firma criptográfica DSSE Ed25519 y distribución XLSX para La Paz.
status: active
tags:
- TLP:CLEAR
- agropecuario
- censo
- ckan-odkn
- dataumsa
- sociest
- bolivia
x-odkn:
  distributions:
  - ref: https://catalogo-prueba.sociest.org/dataset/756663ed-3b9b-4c9c-9131-f63e8c6237ca/resource/87c806a7-3d36-4243-a783-236319b6fbbf/download/020101-la-paz.xlsx
    media_type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet
  lineage:
  - relation: prov:wasDerivedFrom
    ref: https://catalogo-prueba.sociest.org/dataset/censo-agropecuario-2013
  relations:
  - predicate: dct:spatial
    ref: https://www.wikidata.org/wiki/Q750
  - predicate: dct:conformsTo
    ref: https://datos.bo/bundles/ine-dpa/municipios
  coverage:
    temporal:
      start: '2013-01-01'
      end: '2013-12-31'
    spatial_bbox:
    - -69.64
    - -22.9
    - -57.45
    - -9.67
x-datos-bo:
  attributions:
  - name: INE
    role: publisher
    uri: https://www.ine.gob.bo
  - name: DataUMSA
    role: custodian
    uri: https://catalogo-prueba.sociest.org/
  - name: SOCIEST
    role: curator
    uri: https://catalogo-prueba.sociest.org/organization/sociest
---

# Censo Nacional Agropecuario 2013 (DataUMSA / SOCIEST)

Recurso público (`TLP:CLEAR`, nivel **L0**) alojado de forma nativa en el nodo federado CKAN 2.11 + `ckanext-odkn` de DataUMSA/SOCIEST, con atestación DSSE Ed25519 y slice ODKN descargable en vivo.

## Metadatos del Nodo Federado

- **CKAN Dataset ID:** `756663ed-3b9b-4c9c-9131-f63e8c6237ca`
- **Slice ODKN firmado:** `https://catalogo-prueba.sociest.org/odkn/v1/datasets/756663ed-3b9b-4c9c-9131-f63e8c6237ca/slice.tar.gz`
- **SHA-256 del slice:** `5468d247b450bfb1ca58a5d9ab1dce5cb1d7f41d362de6e5dd5eb4a84da7f4aa`

## Fuentes y Referencias Oficiales

- **Nodo federado CKAN-ODKN:** [Censo Nacional Agropecuario 2013 — DataUMSA](https://catalogo-prueba.sociest.org/dataset/censo-agropecuario-2013)
- **Institución fuente:** [Instituto Nacional de Estadística (INE)](https://www.ine.gob.bo)
- **Estándar CKAN-ODKN:** [ckanext-odkn](https://github.com/andres-chirinos/ckanext-odkn)
