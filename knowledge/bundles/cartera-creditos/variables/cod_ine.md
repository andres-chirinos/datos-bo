---
type: Variable
title: Código INE Municipal (cartera-creditos)
description: Variable local Contract-First de cartera-creditos enlazada a municipios INE (dct:conformsTo
  + skos:exactMatch).
resource: /datapackage.yaml#creditos/cod_ine
tags:
- variable
- ine
- dpa
- municipios
- TLP:CLEAR
sources:
- id: contrato-local
  resource: /nodes/cartera-creditos/datapackage.yaml
  title: Data Package físico del nodo cartera-creditos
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

# Código INE Municipal (cartera-creditos)

Variable local del nodo [cartera-creditos](../index.md) cuyo tipo físico y restricciones se leen directamente del contrato `/nodes/cartera-creditos/datapackage.yaml`.[^contrato-local]

## Relación con el Concepto Común (dct:conformsTo + skos:exactMatch)

Código INE oficial de 6 dígitos (DDPPMM). Preservar como cadena con cero a la izquierda; apto para cruce en modo strict.[^clasificador-ine]

[^contrato-local]: Contrato tabular del nodo `cartera-creditos`.
[^clasificador-ine]: Nivel `municipios` del Clasificador Territorial INE (DPA).
