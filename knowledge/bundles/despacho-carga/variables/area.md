---
type: Variable
title: Área Operativa / Departamento (despacho-carga)
description: Variable local Contract-First de despacho-carga enlazada a departamentos INE (skos:closeMatch vía crosswalk nombres_a_ine).
resource: /datapackage.yaml#eventos_mayores/area
tags:
- variable
- ine
- dpa
- departamentos
- energia
- cndc
- TLP:CLEAR
x-odkn:
  relations:
  - predicate: skos:closeMatch
    ref: https://datos.bo/bundles/ine-dpa/departamentos
---

# Área Operativa / Departamento (despacho-carga)

Área geográfica del Sistema Interconectado Nacional (SIN) afectada por un evento mayor reportado por el CNDC (`La Paz`, `Cochabamba`, `Santa Cruz`, `Oruro`, `Potosí`, además de zonas operativas agregadas como `Central`, `Oriental`, `Norte`).

## Relación con el Concepto Común (`skos:closeMatch`)

Los registros con nombre departamental explícito se armonizan hacia `ine-dpa:departamentos` mediante el crosswalk verificado `ine-dpa:crosswalks/nombres_a_ine`.
