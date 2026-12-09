---
type: Dataset
title: Mirror CKAN-ODKN — Directorio de Entidades Públicas (L2 Privado Organización)
description: Ficha de descubrimiento solo-metadatos (Nivel L2 · NON_PUBLIC · TLP:AMBER en CKAN) para probar bloqueo HTTP 403 anónimo, redacción de distribuciones y PermissionError en datos-bo y MCP.
status: active
tags:
- TLP:GREEN
- mirror
- ckan-odkn
- l2
- acceso-gestionado
- entidades
- sociest
x-odkn:
  contracts:
  - path: contracts/entidades_publicas.datapackage.json
    sha256: ced1e6a716d99a4120b4c99dc46671fbf3ff162f4318e51c752f04f4673d2a44
    standard: tableschema/datapackage
  distributions:
  - title: entidades_publicas.csv (requiere token CKAN organización SOCIEST)
    ref: https://catalogo-prueba.sociest.org/dataset/1dc810de-4f02-4d5a-97fa-d599750416aa/resource/64258e31-34ef-4b4d-91ce-26b0336fd0f7/download/entidades_publicas.csv
    media_type: text/csv
    format: csv
  lineage:
  - relation: prov:wasDerivedFrom
    ref: https://catalogo-prueba.sociest.org/dataset/datos-bo-mirror-gob-l2
  relations:
  - predicate: dct:spatial
    ref: https://www.wikidata.org/wiki/Q750
  coverage:
    temporal:
      start: '2025-01-01'
      end: null
      accrual_periodicity: P1Y
    spatial_bbox:
    - -69.64
    - -22.9
    - -57.45
    - -9.67
x-datos-bo:
  attributions:
  - name: AGETIC
    role: publisher
    uri: https://datos.gob.bo
  - name: SOCIEST
    role: custodian
    uri: https://catalogo-prueba.sociest.org/organization/sociest
---

# Mirror CKAN-ODKN — Directorio de Entidades Públicas (L2 Privado)

Ficha de descubrimiento (**solo metadatos**, Nivel Dataspace **L2 · `NON_PUBLIC`**) correspondiente al dataset privado `datos-bo-mirror-gob-l2` (`private: true`, `odkn_tlp: "TLP:AMBER"`) en la organización `sociest` de `catalogo-prueba.sociest.org`.

## Comportamiento de Gobernanza Verificado

- **Servidor CKAN-ODKN:** las peticiones anónimas a `package_show` y descarga de recursos devuelven **HTTP 403 Forbidden**; solo miembros autenticados con token Bearer de la organización `sociest` obtienen acceso **HTTP 200**.
- **Compilador ODKN (`odkn catalog export`):** redacta automáticamente las URLs de descarga directa (`distributions` conserva solo título/formato/media_type) y marca `access_tier_hint: "L2"` y `access_rights: "NON_PUBLIC"`.
- **SDK `datos-bo` y MCP:** `datos_bo.load()` lanza `PermissionError` antes de cualquier llamada de red; el servidor MCP y `llms.txt` excluyen el concepto de forma fail-closed.
- **CKAN Dataset ID:** `1dc810de-4f02-4d5a-97fa-d599750416aa`

## Fuentes y Referencias Oficiales

- **Portal de autorización (PDP CKAN):** [datos-bo-mirror-gob-l2 en DataUMSA / SOCIEST](https://catalogo-prueba.sociest.org/dataset/datos-bo-mirror-gob-l2)
- **Estándar CKAN-ODKN:** [ckanext-odkn](https://github.com/andres-chirinos/ckanext-odkn)
