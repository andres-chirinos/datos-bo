---
type: Variable
title: Nombre de Provincia (meteorologia-bolivia)
description: Variable local Contract-First de meteorologia-bolivia enlazada a provincias INE (skos:closeMatch).
resource: /datapackage.yaml#estaciones_meteorologicas/nameProvince
tags:
- variable
- ine
- dpa
- provincias
- TLP:CLEAR
sources:
- id: contrato-local
  resource: /nodes/meteorologia-bolivia/datapackage.yaml
  title: Data Package físico del nodo meteorologia-bolivia
- id: clasificador-ine
  resource: /classifications/ine_dpa/provincias.md
  title: Clasificador INE DPA — provincias
generated:
  by: antigravity/odkn-v0.4
  at: '2026-12-04T14:45:00Z'
x-odkn:
  relations:
  - predicate: skos:closeMatch
    ref: https://datos.bo/bundles/ine-dpa/provincias
---

# Nombre de Provincia (meteorologia-bolivia)

Variable local del nodo [meteorologia-bolivia](../index.md) cuyo tipo físico y restricciones se leen directamente del contrato `/nodes/meteorologia-bolivia/datapackage.yaml`.[^contrato-local]

## Relación con el Concepto Común (skos:closeMatch)

Denominación textual de provincia (SENAMHI) sin código DDPP. Enlazado vía skos:closeMatch; combinar con nameDepartment para evitar homonimia.[^clasificador-ine]

[^contrato-local]: Contrato tabular del nodo `meteorologia-bolivia`.
[^clasificador-ine]: Nivel `provincias` del Clasificador Territorial INE (DPA).
