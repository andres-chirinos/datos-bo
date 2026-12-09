---
type: Dataset
title: Mirror CKAN-ODKN — Indicadores Territoriales Sintéticos (L3 Restringido)
description: Ficha de descubrimiento solo-metadatos (Nivel L3 · NON_PUBLIC · TLP:AMBER+STRICT en CKAN) sobre un fixture sintético sin PII para validar el nivel máximo de restricción Dataspace.
status: active
tags:
- TLP:GREEN
- mirror
- ckan-odkn
- l3
- restringido
- sociest
x-odkn:
  contracts:
  - path: contracts/muestra_indicadores_l3.datapackage.json
    sha256: 91934dad005cfae32334c395f4ba08d32b4a344ee04993a3749eb70dd241882b
    standard: tableschema/datapackage
  distributions:
  - title: muestra_indicadores_l3.csv (acceso controlado L3 / TLP:AMBER+STRICT)
    ref: https://catalogo-prueba.sociest.org/dataset/f181cf75-dbb0-4aa5-aba2-8df4713e6130/resource/38b355c8-148d-4569-90f5-ddd6e319b758/download/muestra_indicadores_l3.csv
    media_type: text/csv
    format: csv
  lineage:
  - relation: prov:wasDerivedFrom
    ref: https://catalogo-prueba.sociest.org/dataset/datos-bo-mirror-restricted-l3
  relations:
  - predicate: dct:spatial
    ref: https://www.wikidata.org/wiki/Q750
  coverage:
    temporal:
      start: '2026-01-01'
      end: '2026-03-31'
      accrual_periodicity: P3M
    spatial_bbox:
    - -69.64
    - -22.9
    - -57.45
    - -9.67
x-datos-bo:
  attributions:
  - name: SOCIEST
    role: publisher
    uri: https://catalogo-prueba.sociest.org/organization/sociest
  - name: DataUMSA
    role: custodian
    uri: https://catalogo-prueba.sociest.org/
---

# Mirror CKAN-ODKN — Indicadores Territoriales Sintéticos (L3 Restringido)

Ficha de descubrimiento (**solo metadatos**, Nivel Dataspace **L3 · `NON_PUBLIC`**) correspondiente al fixture sintético `datos-bo-mirror-restricted-l3` (`private: true`, `odkn_tlp: "TLP:AMBER+STRICT"`) alojado en `catalogo-prueba.sociest.org`.

> **Nota de privacidad:** el archivo alojado en el servidor CKAN contiene únicamente valores sintéticos departamentales generados para pruebas de autorización L3; no contiene datos personales (PII) ni registros reales sensibles.

## Comportamiento de Gobernanza Verificado

- **Servidor CKAN-ODKN:** `private: true` + `odkn_tlp: "TLP:AMBER+STRICT"` devuelve **HTTP 403 Forbidden** a clientes anónimos y requiere autorización Bearer explícita en la organización `sociest`.
- **Compilador ODKN (`odkn catalog export`):** aplica redacción estricta de distribuciones, fija `access_tier_hint: "L3"` y `access_rights: "NON_PUBLIC"`, y suprime toda vista previa tabular.
- **SDK `datos-bo`, Explorador y MCP:** bloqueado en modo fail-closed (`PermissionError` en `datos_bo.load()`, ausente de `llms.txt`, `join_graph.json` y herramientas MCP).
- **CKAN Dataset ID:** `f181cf75-dbb0-4aa5-aba2-8df4713e6130`

## Fuentes y Referencias Oficiales

- **Portal de autorización (PDP CKAN):** [datos-bo-mirror-restricted-l3 en DataUMSA / SOCIEST](https://catalogo-prueba.sociest.org/dataset/datos-bo-mirror-restricted-l3)
- **Estándar CKAN-ODKN:** [ckanext-odkn](https://github.com/andres-chirinos/ckanext-odkn)
