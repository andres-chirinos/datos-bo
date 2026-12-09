---
type: Variable
title: Producto Despachado (anh-dispatch-reports)
description: Nombre comercial del combustible despachado en reportes ANH, enlazado
  vía skos:closeMatch al clasificador de combustibles.
status: active
resource: /datapackage.yaml#anh_dispatch/producto
tags:
- TLP:CLEAR
- variable
- energia
- combustibles
- anh
x-odkn:
  relations:
  - predicate: skos:closeMatch
    path: /classifications/combustibles.md
---

# Producto Despachado (ANH)

Variable textual de combustible despachado unificable mediante `anh-dispatch-reports:crosswalks/alias_a_combustible`.
