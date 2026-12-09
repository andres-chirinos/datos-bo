---
type: Crosswalk
title: Alias Cambiarios y de Reservas a Código de Moneda
description: Correspondencia 1:1 desde variantes textuales (BOLIVIANO, BS, DIVISAS,
  ORO, TETHER) hacia códigos canónicos (BOB, USD, USDT, XAU).
status: active
tags:
- TLP:CLEAR
- crosswalk
- economia
- monedas
- iso-4217
x-odkn:
  distributions:
  - name: alias_a_moneda
    path: alias_a_moneda.csv
    sha256: 3617baa9723b42562416f685814db4d7ab98350a337eb95e78fcaf3f232952f2
    media_type: text/csv
  relations:
  - predicate: skos:related
    path: /classifications/monedas.md
---

# Crosswalk: Alias Cambiarios y de Reservas → Moneda Canónica

Permite cruzar columnas heterogéneas (`divisas`, `oro`, `USDT`, `BOB`, `BS`) sin memorizar códigos ISO.
