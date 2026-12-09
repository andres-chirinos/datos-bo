---
type: Variable
title: Entidad Pública Responsable (tramites-bo)
description: Variable local Contract-First de tramites-bo enlazada a Entidades Públicas de Bolivia (skos:closeMatch vía alias_a_entidad).
status: active
tags:
- TLP:CLEAR
- variable
- entidades-publicas
- gobierno-digital
- tramites
resource: /datapackage.yaml#adiciones/entidad
x-odkn:
  relations:
  - predicate: skos:closeMatch
    ref: https://datos.bo/bundles/datos-gob-bo/classifications/entidades_publicas
---

# Entidad Pública Responsable (tramites-bo)

Institución del Estado boliviano responsable del trámite registrado en `gob.bo` (`adiciones.csv`). Armonizada con `datos-gob-bo:classifications/entidades_publicas` mediante el crosswalk verificado `datos-gob-bo:crosswalks/alias_a_entidad`.
