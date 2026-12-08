---
type: Variable
title: Nombre de Municipio (meteorologia-bolivia)
description: Variable local Contract-First de meteorologia-bolivia enlazada a municipios INE (skos:closeMatch).
resource: /datapackage.yaml#estaciones_meteorologicas/nameMunicipality
tags:
- variable
- ine
- dpa
- municipios
- TLP:CLEAR
sources:
- id: contrato-local
  resource: /nodes/meteorologia-bolivia/datapackage.yaml
  title: Data Package físico del nodo meteorologia-bolivia
- id: clasificador-ine
  resource: /classifications/ine_dpa/municipios.md
  title: Clasificador INE DPA — municipios
generated:
  by: antigravity/odkn-v0.4
  at: '2026-12-04T14:45:00Z'
x-odkn:
  relations:
  - predicate: skos:closeMatch
    ref: https://datos.bo/bundles/ine-dpa/municipios
---

# Nombre de Municipio (meteorologia-bolivia)

Variable local del nodo [meteorologia-bolivia](../index.md) cuyo tipo físico y restricciones se leen directamente del contrato `/nodes/meteorologia-bolivia/datapackage.yaml`.[^contrato-local]

## Relación con el Concepto Común (skos:closeMatch)

Denominación textual de municipio (SENAMHI) sin código DDPPMM. Enlazado vía skos:closeMatch.[^clasificador-ine]

[^contrato-local]: Contrato tabular del nodo `meteorologia-bolivia`.
[^clasificador-ine]: Nivel `municipios` del Clasificador Territorial INE (DPA).
