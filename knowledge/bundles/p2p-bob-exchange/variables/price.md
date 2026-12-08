---
type: Variable
title: Precio de Oferta P2P BOB/USDT (p2p-bob-exchange)
description: Variable local Contract-First de p2p-bob-exchange sin clasificación territorial obligatoria.
resource: /datapackage.yaml#advice/price
tags:
- variable
- tipo-cambio
- p2p
- usdt
- TLP:CLEAR
sources:
- id: contrato-local
  resource: /nodes/p2p-bob-exchange/datapackage.yaml
  title: Data Package físico del nodo p2p-bob-exchange
generated:
  by: antigravity/odkn-v0.4
  at: '2026-12-04T20:10:00Z'
x-odkn:
  relations:
  - predicate: skos:relatedMatch
    ref: https://datos.bo/bundles/dolares/variables/vwap
---

# Precio de Oferta P2P BOB/USDT (p2p-bob-exchange)

Precio unitario ofertado en bolivianos (BOB) por cada anuncio individual publicado en el libro de órdenes P2P. El tipo físico y las restricciones del campo residen exclusivamente en `/nodes/p2p-bob-exchange/datapackage.yaml`.[^contrato-local]

## Naturaleza de la Medida y Regla de Agregación

Medida no aditiva (cotización puntual por anuncio). Relacionada vía skos:relatedMatch con el VWAP agregado del nodo dolares.

[^contrato-local]: Contrato tabular del nodo [p2p-bob-exchange](../index.md).
