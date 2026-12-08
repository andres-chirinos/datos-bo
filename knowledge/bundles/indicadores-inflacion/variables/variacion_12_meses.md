---
type: Variable
title: Variación Interanual IPC 12 Meses (indicadores-inflacion)
description: Variable local Contract-First de indicadores-inflacion sin clasificación territorial obligatoria.
resource: /datapackage.yaml#ine_ipc_nacional/variacion_12_meses
tags:
- variable
- inflacion
- ipc
- ine
- TLP:CLEAR
sources:
- id: contrato-local
  resource: /nodes/indicadores-inflacion/datapackage.yaml
  title: Data Package físico del nodo indicadores-inflacion
generated:
  by: antigravity/odkn-v0.4
  at: '2026-12-04T20:10:00Z'
---

# Variación Interanual IPC 12 Meses (indicadores-inflacion)

Variación porcentual acumulada en los últimos 12 meses del Índice de Precios al Consumidor (IPC) nacional publicado por el INE. El tipo físico y las restricciones del campo residen exclusivamente en `/nodes/indicadores-inflacion/datapackage.yaml`.[^contrato-local]

## Naturaleza de la Medida y Regla de Agregación

Tasa porcentual no aditiva (variación interanual del IPC). Nunca aplicar asignación ponderada ni suma directa entre meses.

[^contrato-local]: Contrato tabular del nodo [indicadores-inflacion](../index.md).
