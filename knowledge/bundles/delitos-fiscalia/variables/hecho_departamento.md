---
type: Variable
title: Departamento del Hecho (delitos-fiscalia)
description: Variable local Contract-First de delitos-fiscalia enlazada a departamentos INE (skos:closeMatch).
resource: /datapackage.yaml#delitos-robos/hecho_departamento
tags:
- variable
- ine
- dpa
- departamentos
- TLP:CLEAR
sources:
- id: contrato-local
  resource: /nodes/delitos-fiscalia/datapackage.yaml
  title: Data Package físico del nodo delitos-fiscalia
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

# Departamento del Hecho (delitos-fiscalia)

Variable local del nodo [delitos-fiscalia](../index.md) cuyo tipo físico y restricciones se leen directamente del contrato `/nodes/delitos-fiscalia/datapackage.yaml`.[^contrato-local]

## Relación con el Concepto Común (skos:closeMatch)

Campo categórico textual sin código INE. Enlazado vía skos:closeMatch: en modo strict requiere normalización o Crosswalk verificado antes de cruzar con códigos INE.[^clasificador-ine]

[^contrato-local]: Contrato tabular del nodo `delitos-fiscalia`.
[^clasificador-ine]: Nivel `departamentos` del Clasificador Territorial INE (DPA).
