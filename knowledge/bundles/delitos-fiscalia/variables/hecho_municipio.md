---
type: Variable
title: Municipio del Hecho (delitos-fiscalia)
description: Variable local Contract-First de delitos-fiscalia enlazada a municipios INE (skos:closeMatch).
resource: /datapackage.yaml#delitos-robos/hecho_municipio
tags:
- variable
- ine
- dpa
- municipios
- TLP:CLEAR
sources:
- id: contrato-local
  resource: /nodes/delitos-fiscalia/datapackage.yaml
  title: Data Package físico del nodo delitos-fiscalia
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

# Municipio del Hecho (delitos-fiscalia)

Variable local del nodo [delitos-fiscalia](../index.md) cuyo tipo físico y restricciones se leen directamente del contrato `/nodes/delitos-fiscalia/datapackage.yaml`.[^contrato-local]

## Relación con el Concepto Común (skos:closeMatch)

Campo categórico textual sin código INE de 6 dígitos. Enlazado vía skos:closeMatch: requiere Crosswalk o normalización (tildes/homonimia) antes de cruzar en modo strict.[^clasificador-ine]

[^contrato-local]: Contrato tabular del nodo `delitos-fiscalia`.
[^clasificador-ine]: Nivel `municipios` del Clasificador Territorial INE (DPA).
