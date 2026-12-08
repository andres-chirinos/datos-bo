---
type: Variable
title: Municipio (elecciones-bolivia)
description: Variable local Contract-First de elecciones-bolivia enlazada a municipios INE (dct:conformsTo
  + skos:exactMatch).
resource: /datapackage.yaml#elecciones_generales_2020/municipio
tags:
- variable
- ine
- dpa
- municipios
- TLP:CLEAR
sources:
- id: contrato-local
  resource: /nodes/elecciones-bolivia/datapackage.yaml
  title: Data Package físico del nodo elecciones-bolivia
- id: clasificador-ine
  resource: /classifications/ine_dpa/municipios.md
  title: Clasificador INE DPA — municipios
generated:
  by: antigravity/odkn-v0.4
  at: '2026-12-04T14:45:00Z'
x-odkn:
  relations:
  - predicate: dct:conformsTo
    ref: https://datos.bo/bundles/ine-dpa/municipios
  - predicate: skos:exactMatch
    ref: https://datos.bo/bundles/ine-dpa/municipios
---

# Municipio (elecciones-bolivia)

Variable local del nodo [elecciones-bolivia](../index.md) cuyo tipo físico y restricciones se leen directamente del contrato `/nodes/elecciones-bolivia/datapackage.yaml`.[^contrato-local]

## Relación con el Concepto Común (dct:conformsTo + skos:exactMatch)

Codificación municipal alineada con Municipios INE (DPA). El esquema físico reside en datapackage.yaml.[^clasificador-ine]

[^contrato-local]: Contrato tabular del nodo `elecciones-bolivia`.
[^clasificador-ine]: Nivel `municipios` del Clasificador Territorial INE (DPA).
