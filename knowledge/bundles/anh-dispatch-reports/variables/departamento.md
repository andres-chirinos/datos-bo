---
type: Variable
title: Departamento (anh-dispatch-reports)
description: Variable local Contract-First de anh-dispatch-reports enlazada a departamentos INE (skos:closeMatch).
resource: /datapackage.yaml#anh_dispatch/departamento
tags:
- variable
- ine
- dpa
- departamentos
- TLP:CLEAR
sources:
- id: contrato-local
  resource: /nodes/anh-dispatch-reports/datapackage.yaml
  title: Data Package físico del nodo anh-dispatch-reports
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

# Departamento (anh-dispatch-reports)

Variable local del nodo [anh-dispatch-reports](../index.md) cuyo tipo físico y restricciones se leen directamente del contrato `/nodes/anh-dispatch-reports/datapackage.yaml`.[^contrato-local]

## Relación con el Concepto Común (skos:closeMatch)

Denominación textual de departamento sin código INE. Enlazado vía skos:closeMatch.[^clasificador-ine]

[^contrato-local]: Contrato tabular del nodo `anh-dispatch-reports`.
[^clasificador-ine]: Nivel `departamentos` del Clasificador Territorial INE (DPA).
