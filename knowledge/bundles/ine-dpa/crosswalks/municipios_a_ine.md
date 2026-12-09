---
type: Crosswalk
title: Nombres Municipales y Alias a Código INE
description: Correspondencia verificada 1:1 desde nombres oficiales y alias comunes de municipios de Bolivia (con y sin acentos, en MAYÚSCULAS) hacia el código INE de 6 dígitos ("010101" a "090503").
status: active
tags:
- TLP:CLEAR
- geografia
- ine
- dpa
- municipios
- crosswalk
x-odkn:
  distributions:
  - name: municipios_a_ine
    path: municipios_a_ine.csv
    sha256: ce47107c735152a4108813222814a4ec93faa9a6ba24e933eb6b0fb47c616027
    media_type: text/csv
  relations:
  - predicate: skos:related
    path: /municipios.md
---

# Crosswalk: Nombres Municipales y Alias → Código INE

Tabla de correspondencia verificada (`1:1`, vigente desde `2012-01-01`) para armonizar columnas textuales de municipios (`LA PAZ`, `NUESTRA SEÑORA DE LA PAZ`, `EL ALTO`, `SANTA CRUZ`, `SANTA CRUZ DE LA SIERRA`, `COCHABAMBA`, `SUCRE`, `POTOSI`, `POTOSÍ`, `CHARAGUA`, etc.) hacia el código municipal oficial INE de 6 dígitos (`010101` a `090503`).

Los 9 nombres municipales homónimos presentes en más de un departamento (`EL PUENTE`, `ENTRE RIOS`, `SAN IGNACIO`, `SAN JAVIER`, `SAN LORENZO`, `SAN PEDRO`, `SAN RAMON`, `SANTA ROSA`, `TOTORA`) se mapean únicamente mediante sus denominaciones desambiguadas (`SAN IGNACIO DE VELASCO`, `SAN IGNACIO DE MOXOS`, `SAN PEDRO DE BUENA VISTA`, `SANTA ROSA DEL SARA`, `SANTA ROSA DEL YACUMA`, `SAN PEDRO DE TOTORA`, o con departamento entre paréntesis) para preservar exactitud semántica 1:1.
