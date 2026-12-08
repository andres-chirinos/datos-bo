---
type: Variable
title: Tipo de Cambio VWAP P2P BOB/USDT (dolares)
description: Variable local Contract-First de dolares sin clasificación territorial obligatoria.
resource: /datapackage.yaml#binance_compra/vwap
tags:
- variable
- tipo-cambio
- p2p
- usdt
- TLP:CLEAR
sources:
- id: contrato-local
  resource: /nodes/dolares/datapackage.yaml
  title: Data Package físico del nodo dolares
generated:
  by: antigravity/odkn-v0.4
  at: '2026-12-04T20:10:00Z'
---

# Tipo de Cambio VWAP P2P BOB/USDT (dolares)

Precio promedio ponderado por volumen (VWAP) en bolivianos por USDT observado en órdenes de compra del mercado P2P. El tipo físico y las restricciones del campo residen exclusivamente en `/nodes/dolares/datapackage.yaml`.[^contrato-local]

## Naturaleza de la Medida y Regla de Agregación

Medida no aditiva (precio promedio ponderado por volumen). Prohibido sumar entre días; agregar mediante promedio ponderado o mediana.

[^contrato-local]: Contrato tabular del nodo [dolares](../index.md).
