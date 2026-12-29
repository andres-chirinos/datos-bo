---
type: Dataset
title: Censo Nacional Agropecuario 2013 (Nodo DataUMSA / SOCIEST)
description: Conjunto de datos agropecuario publicado en el nodo universitario CKAN de DataUMSA (catalogo-prueba.sociest.org) con verificación de firma digital Ed25519 y distribución en hoja de cálculo para La Paz.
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

Recurso de datos públicos abiertos alojado de forma nativa en el catálogo universitario CKAN 2.11 de DataUMSA / SOCIEST, respaldado con firma digital criptográfica Ed25519 y paquete verificable descargable en vivo.

## Metadatos del Nodo Federado

- **Identificador en catálogo CKAN:** `756663ed-3b9b-4c9c-9131-f63e8c6237ca`
- **Paquete firmado descargable:** [Archivo comprimido verificado](https://catalogo-prueba.sociest.org/odkn/v1/datasets/756663ed-3b9b-4c9c-9131-f63e8c6237ca/slice.tar.gz)
- **Suma de verificación SHA-256:** `5468d247b450bfb1ca58a5d9ab1dce5cb1d7f41d362de6e5dd5eb4a84da7f4aa`

## Fuentes y Referencias Oficiales

- **Nodo universitario CKAN:** [Censo Nacional Agropecuario 2013 — DataUMSA](https://catalogo-prueba.sociest.org/dataset/censo-agropecuario-2013)
- **Institución fuente:** [Instituto Nacional de Estadística (INE)](https://www.ine.gob.bo)
- **Extensión de federación CKAN:** [Repositorio oficial en GitHub](https://github.com/andres-chirinos/ckanext-odkn)
