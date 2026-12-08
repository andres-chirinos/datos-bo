---
type: Variable
title: Sector Económico del Crédito (cartera-creditos)
description: Variable local Contract-First de cartera-creditos sin clasificación territorial obligatoria.
resource: /datapackage.yaml#creditos/sector
tags:
- variable
- finanzas
- credito
- asfi
- TLP:CLEAR
sources:
- id: contrato-local
  resource: /nodes/cartera-creditos/datapackage.yaml
  title: Data Package físico del nodo cartera-creditos
generated:
  by: antigravity/odkn-v0.4
  at: '2026-12-04T20:10:00Z'
---

# Sector Económico del Crédito (cartera-creditos)

Clasificación sectorial del destino de la cartera de créditos del sistema financiero boliviano (p. ej. productivo, vivienda, consumo, comercio). El tipo físico y las restricciones del campo residen exclusivamente en `/nodes/cartera-creditos/datapackage.yaml`.[^contrato-local]

## Naturaleza de la Medida y Regla de Agregación

Dimensión categórica de actividad económica de destino del crédito (ASFI).

[^contrato-local]: Contrato tabular del nodo [cartera-creditos](../index.md).
