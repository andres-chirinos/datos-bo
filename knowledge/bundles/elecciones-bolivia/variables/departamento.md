---
type: Variable
title: Departamento (elecciones-bolivia)
description: Variable local Contract-First de elecciones-bolivia enlazada a departamentos INE (dct:conformsTo
  + skos:exactMatch).
resource: /datapackage.yaml#elecciones_generales_2020/departamento
tags:
- variable
- ine
- dpa
- departamentos
- TLP:CLEAR
sources:
- id: contrato-local
  resource: /nodes/elecciones-bolivia/datapackage.yaml
  title: Data Package físico del nodo elecciones-bolivia
- id: clasificador-ine
  resource: /classifications/ine_dpa/departamentos.md
  title: Clasificador INE DPA — departamentos
generated:
  by: antigravity/odkn-v0.4
  at: '2026-12-04T14:45:00Z'
x-odkn:
  relations:
  - predicate: dct:conformsTo
    ref: https://datos.bo/bundles/ine-dpa/departamentos
  - predicate: skos:exactMatch
    ref: https://datos.bo/bundles/ine-dpa/departamentos
---

# Departamento (elecciones-bolivia)

Variable local del nodo [elecciones-bolivia](../index.md) cuyo tipo físico y restricciones se leen directamente del contrato `/nodes/elecciones-bolivia/datapackage.yaml`.[^contrato-local]

## Relación con el Concepto Común (dct:conformsTo + skos:exactMatch)

Codificación territorial alineada con Departamentos INE (DPA). El tipo físico y formato residen en datapackage.yaml.[^clasificador-ine]

[^contrato-local]: Contrato tabular del nodo `elecciones-bolivia`.
[^clasificador-ine]: Nivel `departamentos` del Clasificador Territorial INE (DPA).
