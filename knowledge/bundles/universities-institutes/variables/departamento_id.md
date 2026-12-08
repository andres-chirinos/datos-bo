---
type: Variable
title: ID de Departamento (universities-institutes)
description: Variable local Contract-First de universities-institutes enlazada a departamentos INE (skos:closeMatch).
resource: /datapackage.yaml#institutos_carreras/DEPARTAMENTO%20ID
tags:
- variable
- ine
- dpa
- departamentos
- TLP:CLEAR
sources:
- id: contrato-local
  resource: /nodes/universities-institutes/datapackage.yaml
  title: Data Package físico del nodo universities-institutes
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

# ID de Departamento (universities-institutes)

Variable local del nodo [universities-institutes](../index.md) cuyo tipo físico y restricciones se leen directamente del contrato `/nodes/universities-institutes/datapackage.yaml`.[^contrato-local]

## Relación con el Concepto Común (skos:closeMatch)

Identificador departamental institucional. Enlazado vía skos:closeMatch hasta confirmar equivalencia exacta con código INE 01–09.[^clasificador-ine]

[^contrato-local]: Contrato tabular del nodo `universities-institutes`.
[^clasificador-ine]: Nivel `departamentos` del Clasificador Territorial INE (DPA).
