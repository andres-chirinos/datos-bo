---
type: Dataset
title: Mirror CKAN-ODKN — Municipios de Bolivia INE DPA (L1 Comunidad)
description: Réplica comunitaria (Nivel L1 · TLP:GREEN en servidor CKAN) de 343 municipios de Bolivia servida desde catalogo-prueba.sociest.org para validar acceso L1 / RESTRICTED y exclusión de contexto LLM externo.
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

# Mirror CKAN-ODKN — Municipios de Bolivia (L1 Comunidad)

Réplica de validación en **Nivel Dataspace L1 (`RESTRICTED` / `TLP:GREEN` en servidor CKAN)** hospedada en `https://catalogo-prueba.sociest.org/dataset/datos-bo-mirror-municipios-l1`.

## Propósito de Prueba Multinivel

- **Acceso en CKAN:** `private: false`, `odkn_tlp: "TLP:GREEN"` (descarga pública bajo términos de comunidad, excluida del espejo estático `TLP:CLEAR`).
- **Comportamiento en Datos Bolivia:** aparece bajo faceta `L1` / `RESTRICTED`; `datos-bo` permite la carga verificada por SHA-256, pero el servidor MCP y `llms.txt` lo excluyen en modo fail-closed (`allow_external_llm_context: false`).
- **CKAN Dataset ID:** `a375a032-56a7-4ff9-a30d-198d5e26ac16`

## Fuentes y Referencias Oficiales

- **Mirror en vivo (CKAN-ODKN):** [datos-bo-mirror-municipios-l1 en DataUMSA / SOCIEST](https://catalogo-prueba.sociest.org/dataset/datos-bo-mirror-municipios-l1)
- **Fuente original:** [Instituto Nacional de Estadística (INE)](https://www.ine.gob.bo)
- **Estándar CKAN-ODKN:** [ckanext-odkn](https://github.com/andres-chirinos/ckanext-odkn)
