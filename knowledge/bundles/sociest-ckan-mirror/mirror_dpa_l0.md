---
type: Dataset
title: Mirror CKAN-ODKN — Departamentos INE DPA (L0 Público)
description: Réplica abierta (Nivel L0 · TLP:CLEAR) del clasificador de 9 departamentos de Bolivia servida desde catalogo-prueba.sociest.org para validar descarga directa, contrato Table Schema y contexto LLM/MCP.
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

# Mirror CKAN-ODKN — Departamentos INE DPA (L0 Público)

Réplica de validación en **Nivel Dataspace L0 (`PUBLIC` / `TLP:CLEAR`)** hospedada en `https://catalogo-prueba.sociest.org/dataset/datos-bo-mirror-dpa-l0`.

## Propósito de Prueba Multinivel

- **Acceso en CKAN:** `private: false`, `odkn_tlp: "TLP:CLEAR"` (descarga anónima HTTP 200).
- **Comportamiento en Datos Bolivia:** descarga directa habilitada en `datos-bo`, vistas previas tabulares permitidas y habilitado para contexto LLM/MCP (`allow_external_llm_context: true`).
- **CKAN Dataset ID:** `7dff8212-cd94-4874-a614-a2d3fa739796`

## Fuentes y Referencias Oficiales

- **Mirror en vivo (CKAN-ODKN):** [datos-bo-mirror-dpa-l0 en DataUMSA / SOCIEST](https://catalogo-prueba.sociest.org/dataset/datos-bo-mirror-dpa-l0)
- **Fuente original:** [Instituto Nacional de Estadística (INE)](https://www.ine.gob.bo)
- **Estándar CKAN-ODKN:** [ckanext-odkn](https://github.com/andres-chirinos/ckanext-odkn)
