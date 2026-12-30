---
type: Dataset
title: Réplica CKAN — Directorio de Entidades Públicas (Acceso Institucional)
description: Ficha pública de descubrimiento de metadatos para el directorio de entidades públicas bajo autorización institucional en el servidor CKAN de DataUMSA / SOCIEST.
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
  - title: entidades_publicas.csv (acceso institucional autorizado en CKAN SOCIEST)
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

# Réplica CKAN — Directorio de Entidades Públicas (Acceso Institucional)

Ficha pública de descubrimiento (**solo metadatos**) correspondiente a un recurso institucional gestionado bajo credenciales de organización en el catálogo universitario `catalogo-prueba.sociest.org`.

## Comportamiento de Gobernanza Verificado

- **Servidor universitario CKAN:** las solicitudes anónimas de descarga reciben denegación de acceso; únicamente integrantes autenticados de la organización académica obtienen autorización.
- **Publicación de metadatos:** el catálogo público expone el diccionario de variables y atribuciones sin publicar enlaces de descarga directa ni muestras de filas.
- **Clientes analíticos y asistentes:** bloquea cualquier intento de descarga anónima antes de efectuar llamadas de red y excluye el recurso de los índices para asistentes externos.
- **Identificador en catálogo CKAN:** `1dc810de-4f02-4d5a-97fa-d599750416aa`

## Fuentes y Referencias Oficiales

- **Portal de autorización institucional (CKAN):** [Solicitud de acceso en DataUMSA / SOCIEST](https://catalogo-prueba.sociest.org/dataset/datos-bo-mirror-gob-l2)
- **Extensión de federación CKAN:** [Repositorio oficial en GitHub](https://github.com/andres-chirinos/ckanext-odkn)
