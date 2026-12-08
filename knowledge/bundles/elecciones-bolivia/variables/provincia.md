---
type: Variable
title: Provincia (elecciones-bolivia)
description: Variable local Contract-First de elecciones-bolivia enlazada a provincias INE (dct:conformsTo
  + skos:exactMatch).
resource: /datapackage.yaml#elecciones_generales_2020/provincia
tags:
- variable
- ine
- dpa
- provincias
- TLP:CLEAR
sources:
- id: contrato-local
  resource: /nodes/elecciones-bolivia/datapackage.yaml
  title: Data Package físico del nodo elecciones-bolivia
- id: clasificador-ine
  resource: /classifications/ine_dpa/provincias.md
  title: Clasificador INE DPA — provincias
generated:
  by: antigravity/odkn-v0.4
  at: '2026-12-04T14:45:00Z'
x-odkn:
  relations:
  - predicate: dct:conformsTo
    ref: https://datos.bo/bundles/ine-dpa/provincias
  - predicate: skos:exactMatch
    ref: https://datos.bo/bundles/ine-dpa/provincias
---

# Provincia (elecciones-bolivia)

Variable local del nodo [elecciones-bolivia](../index.md) cuyo tipo físico y restricciones se leen directamente del contrato `/nodes/elecciones-bolivia/datapackage.yaml`.[^contrato-local]

## Relación con el Concepto Común (dct:conformsTo + skos:exactMatch)

Codificación provincial alineada con Provincias INE (DPA). Combinar siempre con departamento para evitar homonimia (p. ej. Cercado).[^clasificador-ine]

[^contrato-local]: Contrato tabular del nodo `elecciones-bolivia`.
[^clasificador-ine]: Nivel `provincias` del Clasificador Territorial INE (DPA).
