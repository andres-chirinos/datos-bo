---
type: Variable
title: Valor del Índice de Calidad del Aire — ICA (air_quality)
description: Variable local Contract-First de air_quality sin clasificación territorial obligatoria.
resource: /datapackage.yml#calidad_aire/valor_ica
tags:
- variable
- ambiente
- calidad-aire
- ica
- TLP:CLEAR
sources:
- id: contrato-local
  resource: /nodes/air_quality/datapackage.yaml
  title: Data Package físico del nodo air_quality
generated:
  by: antigravity/odkn-v0.4
  at: '2026-12-04T20:10:00Z'
---

# Valor del Índice de Calidad del Aire — ICA (air_quality)

Valor numérico del Índice de Calidad del Aire (ICA) reportado por las estaciones de monitoreo ambiental de la Red Mónica. El tipo físico y las restricciones del campo residen exclusivamente en `/nodes/air_quality/datapackage.yaml`.[^contrato-local]

## Naturaleza de la Medida y Regla de Agregación

Índice compuesto no aditivo. Nunca sumar valores ICA entre estaciones o días; resumir mediante máximos, percentiles o promedios.

[^contrato-local]: Contrato tabular del nodo [air_quality](../index.md).
