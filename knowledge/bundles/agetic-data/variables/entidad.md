---
type: Variable
title: Entidad Pública Interoperable (agetic-data)
description: Variable local Contract-First de agetic-data enlazada a Entidades Públicas de Bolivia (skos:closeMatch vía alias_a_entidad).
status: active
tags:
- TLP:CLEAR
- variable
- entidades-publicas
- gobierno-digital
- interoperabilidad
resource: /datapackage.json#Estadisticas%20Interoperabilidad/entidad
x-odkn:
  relations:
  - predicate: skos:closeMatch
    ref: https://datos.bo/bundles/datos-gob-bo/classifications/entidades_publicas
---

# Entidad Pública Interoperable (agetic-data)

Institución pública registrada en el ecosistema de interoperabilidad estatal de AGETIC. Armonizada con `datos-gob-bo:classifications/entidades_publicas` mediante el crosswalk verificado `datos-gob-bo:crosswalks/alias_a_entidad`.
