---
type: Variable
title: Código de Departamento (financial_entities)
description: Variable local Contract-First de financial_entities enlazada a departamentos INE (dct:conformsTo
  + skos:exactMatch).
resource: /datapackage.yaml#financial_entities_places/cod_departamento
tags:
- variable
- ine
- dpa
- departamentos
- TLP:CLEAR
sources:
- id: contrato-local
  resource: /nodes/financial_entities/datapackage.yaml
  title: Data Package físico del nodo financial_entities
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

# Código de Departamento (financial_entities)

Variable local del nodo [financial_entities](../index.md) cuyo tipo físico y restricciones se leen directamente del contrato `/nodes/financial_entities/datapackage.yaml`.[^contrato-local]

## Relación con el Concepto Común (dct:conformsTo + skos:exactMatch)

Código departamental conforme al nivel Departamentos del INE (01–09).[^clasificador-ine]

[^contrato-local]: Contrato tabular del nodo `financial_entities`.
[^clasificador-ine]: Nivel `departamentos` del Clasificador Territorial INE (DPA).
