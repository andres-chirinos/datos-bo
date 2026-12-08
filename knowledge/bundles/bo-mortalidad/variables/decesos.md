---
type: Variable
title: Conteo de Decesos Registrados (bo-mortalidad)
description: Variable local Contract-First de bo-mortalidad sin clasificación territorial obligatoria.
resource: /datapackage.yaml#registro_civil/decesos
tags:
- variable
- salud
- demografia
- mortalidad
- TLP:CLEAR
sources:
- id: contrato-local
  resource: /nodes/bo-mortalidad/datapackage.yaml
  title: Data Package físico del nodo bo-mortalidad
generated:
  by: antigravity/odkn-v0.4
  at: '2026-12-04T20:10:00Z'
---

# Conteo de Decesos Registrados (bo-mortalidad)

Número de defunciones registradas en el Servicio de Registro Cívico (SERECÍ) y consolidadas en el nodo de hechos vitales. El tipo físico y las restricciones del campo residen exclusivamente en `/nodes/bo-mortalidad/datapackage.yaml`.[^contrato-local]

## Naturaleza de la Medida y Regla de Agregación

Medida de conteo aditiva/extensiva (número de defunciones). Apta para agregación por municipio (cod_ine) o departamento.

[^contrato-local]: Contrato tabular del nodo [bo-mortalidad](../index.md).
