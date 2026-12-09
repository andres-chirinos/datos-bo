---
type: Crosswalk
title: Nombres Provinciales a Código INE
description: Correspondencia verificada 1:1 desde nombres oficiales de provincias (con y sin acentos, en MAYÚSCULAS) hacia el código INE de 4 dígitos ("0101" a "0905").
status: active
tags:
- TLP:CLEAR
- geografia
- ine
- dpa
- provincias
- crosswalk
x-odkn:
  distributions:
  - name: provincias_a_ine
    path: provincias_a_ine.csv
    sha256: d987bb8837b1bfda61788f80095d1421d23d51b43ea1e64ece7ebfcca0d6a013
    media_type: text/csv
  relations:
  - predicate: skos:related
    path: /provincias.md
---

# Crosswalk: Nombres Provinciales → Código INE

Tabla de correspondencia verificada (`1:1`, vigente desde `2012-01-01`) para unir columnas textuales de nombres de provincia con datasets codificados mediante `codigo_ine` de 4 dígitos (`0101` a `0905`).

La provincia homónima `CERCADO` (presente en Cochabamba, Oruro, Tarija y Beni) se desambigua explícitamente por departamento (`CERCADO (COCHABAMBA)`, `CERCADO (ORURO)`, `CERCADO (TARIJA)`, `CERCADO (BENI)`) para evitar asignaciones falsas.
