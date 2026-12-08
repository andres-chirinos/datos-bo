---
type: Variable
title: Potencia Desconectada en MW (despacho-carga)
description: Variable local Contract-First de despacho-carga sin clasificación territorial obligatoria.
resource: /datapackage.yaml#eventos_mayores/mw_desc
tags:
- variable
- energia
- electricidad
- cndc
- TLP:CLEAR
sources:
- id: contrato-local
  resource: /nodes/despacho-carga/datapackage.yaml
  title: Data Package físico del nodo despacho-carga
generated:
  by: antigravity/odkn-v0.4
  at: '2026-12-04T20:10:00Z'
---

# Potencia Desconectada en MW (despacho-carga)

Magnitud de potencia eléctrica desconectada durante eventos mayores de operación reportados por el Comité Nacional de Despacho de Carga (CNDC). El tipo físico y las restricciones del campo residen exclusivamente en `/nodes/despacho-carga/datapackage.yaml`.[^contrato-local]

## Naturaleza de la Medida y Regla de Agregación

Medida física aditiva en megavatios (MW) desconectados por evento en el Sistema Interconectado Nacional (SIN).

[^contrato-local]: Contrato tabular del nodo [despacho-carga](../index.md).
