---
type: Crosswalk
title: Variantes de Combustible a Código ANH
description: Correspondencia 1:1 desde nombres comerciales con/sin tilde hacia el
  clasificador ANH de combustibles.
status: active
tags:
- TLP:CLEAR
- crosswalk
- energia
- combustibles
- anh
x-odkn:
  distributions:
  - name: alias_a_combustible
    path: alias_a_combustible.csv
    sha256: 5de730a61c3e4750edc20a92b01132dab0d7884b64e9daa1f5b2dc54d972be09
    media_type: text/csv
  relations:
  - predicate: skos:related
    path: /classifications/combustibles.md
---

# Crosswalk: Nombres Comerciales → Combustible Canónico ANH

Normaliza variantes como `GASOLINA ESPECIAL+` o `DIESEL OIL` hacia conceptos canónicos compartidos.
