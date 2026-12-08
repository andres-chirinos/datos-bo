---
type: Variable
title: ID de Departamento (oil_stations)
description: Variable local Contract-First de oil_stations enlazada a departamentos INE (skos:closeMatch).
resource: /datapackage.yaml#stations/id_departamento
tags:
- variable
- ine
- dpa
- departamentos
- TLP:CLEAR
sources:
- id: contrato-local
  resource: /nodes/oil_stations/datapackage.yaml
  title: Data Package físico del nodo oil_stations
- id: clasificador-ine
  resource: /classifications/ine_dpa/departamentos.md
  title: Clasificador INE DPA — departamentos
generated:
  by: antigravity/odkn-v0.4
  at: '2026-12-04T14:45:00Z'
x-odkn:
  relations:
  - predicate: skos:closeMatch
    ref: https://datos.bo/bundles/ine-dpa/departamentos
---

# ID de Departamento (oil_stations)

Variable local del nodo [oil_stations](../index.md) cuyo tipo físico y restricciones se leen directamente del contrato `/nodes/oil_stations/datapackage.yaml`.[^contrato-local]

## Relación con el Concepto Común (skos:closeMatch)

Identificador numérico departamental de la fuente ANH/estaciones. Enlazado vía skos:closeMatch hasta verificar equivalencia 1:1 con código INE 01–09 mediante Crosswalk.[^clasificador-ine]

[^contrato-local]: Contrato tabular del nodo `oil_stations`.
[^clasificador-ine]: Nivel `departamentos` del Clasificador Territorial INE (DPA).
