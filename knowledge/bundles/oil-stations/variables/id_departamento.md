---
type: Variable
title: ID de Departamento (oil-stations)
description: Variable local Contract-First de oil-stations enlazada a departamentos INE (dct:conformsTo + skos:exactMatch; códigos 1–9 equivalentes 1:1 a 01–09).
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
  at: '2026-12-09T14:35:00Z'
x-odkn:
  relations:
  - predicate: dct:conformsTo
    ref: https://datos.bo/bundles/ine-dpa/departamentos
  - predicate: skos:exactMatch
    ref: https://datos.bo/bundles/ine-dpa/departamentos
---

# ID de Departamento (oil-stations)

Variable local del nodo [oil-stations](../index.md) cuyo tipo físico y restricciones se leen directamente del contrato `/datapackage.yaml`.[^contrato-local]

## Relación con el Concepto Común (dct:conformsTo + skos:exactMatch)

Identificador numérico departamental verificado `1:1` contra la División Político-Administrativa del INE (`1`=Chuquisaca a `9`=Pando, normalizado con cero a la izquierda a `01`–`09`). Apto para cruces estrictos con `ine-dpa:departamentos`.[^clasificador-ine]

[^contrato-local]: Contrato tabular del nodo `oil_stations`.
[^clasificador-ine]: Nivel `departamentos` del Clasificador Territorial INE (DPA).
