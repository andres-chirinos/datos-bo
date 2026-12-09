---
type: Dataset
title: Portal Nacional de Datos Abiertos de Bolivia (datos.gob.bo)
description: Inventario y conector CKAN oficial hacia los 43 conjuntos de datos abiertos del Estado Plurinacional
  de Bolivia publicados en datos.gob.bo (AGETIC).
tags:
- TLP:CLEAR
- datos-abiertos
- ckan
- agetic
- catalogo
- gobierno-digital
- bolivia
sources:
- id: s1
  uri: https://datos.gob.bo
  title: Portal Nacional de Datos Abiertos de Bolivia (CKAN)
x-odkn:
  contracts:
  - path: datapackage.yaml
    sha256: f1733b7265d143b0329e7936f61dda3546e8657464828335b35e4a4230d6200a
    standard: tableschema/datapackage
  - path: openapi.yaml
    sha256: f07ea3995f2b5ed6e4ab0f77b08010d1d55720b1c8642a4b38646f01b01642f5
    standard: openapi/3.1
  distributions:
  - path: catalogo_datos_gob_bo.csv
    media_type: text/csv
    sha256: 7bf48de4a7d23a2479a271b96ec8e5ee2b99a257fa44264854c48c771fc48373
  relations:
  - predicate: dct:spatial
    ref: https://www.wikidata.org/wiki/Q750
  - predicate: skos:relatedMatch
    ref: https://www.wikidata.org/wiki/Q1172284
  - predicate: dct:conformsTo
    ref: https://datos.bo/bundles/datos-gob-bo/classifications/entidades_publicas
  coverage:
    temporal:
      start: '2018-01-01'
      end: null
      accrual_periodicity: P1M
    spatial_bbox:
    - -69.64
    - -22.9
    - -57.45
    - -9.67
x-datos-bo:
  dimensions:
  - organization
  - license_id
  - formats
  nature: tabular
  extras:
    ckan:
      site_url: https://datos.gob.bo
      ckan_version: 2.6.0
      api_endpoint: https://datos.gob.bo/api/3/action
      client: ckanapi
  attributions:
  - name: AGETIC
    role: publisher
    uri: https://datos.gob.bo
  - name: Datos Bolivia
    role: curator
    uri: https://github.com/datos-bolivia
status: active
---

# Portal Nacional de Datos Abiertos de Bolivia (`datos.gob.bo`)

Nodo federado del **Portal Nacional de Datos Abiertos de Bolivia** (`https://datos.gob.bo`), operado institucionalmente bajo arquitectura CKAN v2.6.0 (AGETIC). Indexa el inventario vivo de conjuntos de datos públicos y expone su contrato OpenAPI 3.1 y DataPackage en OKF.

## Uso mediante Conector OKF / `ckanapi`

Puedes cosechar cualquier conjunto de datos directamente hacia un bundle OKF validado usando el conector oficial con `ckanapi`:

```bash
python3 connectors/ckan/read_ckan.py --url https://datos.gob.bo --package-id ciudadania-digital --out ./bundles/
okf validate ./bundles/ciudadania_digital
```

O consultar el inventario completo del nodo vía SQL federado en DuckDB (`datos-gob-bo:catalogo_datos_gob_bo`):



## Gobernanza y Trazabilidad

- **Capa de Acceso (`RFC-0002`):** `L0` (catálogo público abierto; recursos individuales conservan su política declarada en origen).
- **Integración API:** Action API v3 disponible en `https://datos.gob.bo/api/3/action` (`package_search`, `package_show`).
