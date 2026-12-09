---
type: Crosswalk
title: Nombres y Siglas Departamentales a Código INE
description: Correspondencia verificada 1:1 desde nombres oficiales (con y sin acentos) y siglas departamentales en MAYÚSCULAS hacia el código INE de 2 dígitos ("01" a "09").
status: active
tags:
- TLP:CLEAR
- geografia
- ine
- dpa
- crosswalk
x-odkn:
  distributions:
  - name: nombres_a_ine
    path: nombres_a_ine.csv
    sha256: e1d9b599d7576c68b2b68c3736060417dd21fc596c3f602028d69ef71a806d1d
    media_type: text/csv
  relations:
  - predicate: skos:related
    path: /departamentos.md
---

# Crosswalk: Nombres y Siglas Departamentales → Código INE

Tabla de correspondencia verificada (`1:1`, vigente desde `2012-01-01`) para unir columnas textuales de nombres de departamento (`LA PAZ`, `POTOSI`, `POTOSÍ`, siglas `LPZ`, `SCZ`, etc.) con datasets codificados mediante `codigo_ine` (`01` a `09`).

No aplica a columnas numéricas con IDs propietarios distintos al INE (requieren su propio Crosswalk numérico verificado).
