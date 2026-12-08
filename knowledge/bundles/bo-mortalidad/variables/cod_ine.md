---
type: Variable
title: Código INE Municipal (bo-mortalidad)
description: Variable local Contract-First de bo-mortalidad enlazada a municipios INE (dct:conformsTo
  + skos:exactMatch).
resource: /datapackage.yaml#registro_civil/cod_ine
tags:
- variable
- ine
- dpa
- municipios
- TLP:CLEAR
sources:
- id: contrato-local
  resource: /nodes/bo-mortalidad/datapackage.yaml
  title: Data Package físico del nodo bo-mortalidad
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

# Código INE Municipal (bo-mortalidad)

Variable local del nodo [bo-mortalidad](../index.md) cuyo tipo físico y restricciones se leen directamente del contrato `/nodes/bo-mortalidad/datapackage.yaml`.[^contrato-local]

## Relación con el Concepto Común (dct:conformsTo + skos:exactMatch)

Código INE oficial de 6 dígitos (DDPPMM). Preservar como cadena con cero a la izquierda; apto para cruce en modo strict.[^clasificador-ine]

[^contrato-local]: Contrato tabular del nodo `bo-mortalidad`.
[^clasificador-ine]: Nivel `municipios` del Clasificador Territorial INE (DPA).
