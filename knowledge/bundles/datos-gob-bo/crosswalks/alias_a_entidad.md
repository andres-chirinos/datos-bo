---
type: Crosswalk
title: Alias y Nombres Institucionales a Código de Entidad Pública
description: Correspondencia verificada 1:1 desde denominaciones oficiales y variantes
  textuales en datos.gob.bo, gob.bo y AGETIC hacia siglas canónicas de entidades públicas
  de Bolivia.
status: active
tags:
- TLP:CLEAR
- crosswalk
- gobierno-digital
- entidades-publicas
- agetic
x-odkn:
  distributions:
  - name: alias_a_entidad
    path: alias_a_entidad.csv
    sha256: 4f6c5414e6ba4ef4b9109665844188e1f61413b7dfe6284a19909f63a1adb646
    media_type: text/csv
  relations:
  - predicate: skos:related
    path: /classifications/entidades_publicas.md
---

# Crosswalk: Alias Institucionales → Entidad Pública Canónica

Permite cruzar organizaciones publicadoras de `datos.gob.bo` (`Ministerio de Salud`, `Agencia de Gobierno Electrónico y Tecnologías de Información y Comunicación - AGETIC`), entidades de trámites en `gob.bo` (`Ministerio de Salud y Deportes`, `Instituto Nacional De Laboratorio De Salud`) y tablas de interoperabilidad de AGETIC mediante códigos canónicos `1:1`.
