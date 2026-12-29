---
type: Dataset
title: Réplica CKAN — Indicadores Territoriales Sintéticos (Acceso Restringido)
description: Ficha pública de descubrimiento de metadatos sobre un conjunto sintético sin datos personales diseñado para verificar controles de acceso restringido en el servidor CKAN de DataUMSA / SOCIEST.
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
  - title: muestra_indicadores_l3.csv (acceso restringido bajo autorización expresa)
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

# Réplica CKAN — Indicadores Territoriales Sintéticos (Acceso Restringido)

Ficha pública de descubrimiento (**solo metadatos**) correspondiente a un conjunto de prueba de máxima restricción alojado en `catalogo-prueba.sociest.org`.

> **Nota de privacidad:** el archivo alojado en el servidor universitario contiene únicamente valores sintéticos departamentales generados para pruebas de autorización; no contiene datos personales ni registros individuales sensibles.

## Comportamiento de Gobernanza Verificado

- **Servidor universitario CKAN:** deniega el acceso a solicitudes anónimas y exige credencial institucional expresa otorgada por la organización custodio.
- **Publicación de metadatos:** redacta las direcciones de descarga directa, conserva únicamente la descripción estructural del esquema y suprime toda vista previa tabular.
- **Clientes analíticos y asistentes:** bloqueado de manera estricta para descarga automatizada y excluido de herramientas de consulta para asistentes externos.
- **Identificador en catálogo CKAN:** `f181cf75-dbb0-4aa5-aba2-8df4713e6130`

## Fuentes y Referencias Oficiales

- **Portal de autorización institucional (CKAN):** [Solicitud de acceso en DataUMSA / SOCIEST](https://catalogo-prueba.sociest.org/dataset/datos-bo-mirror-restricted-l3)
- **Extensión de federación CKAN:** [Repositorio oficial en GitHub](https://github.com/andres-chirinos/ckanext-odkn)
