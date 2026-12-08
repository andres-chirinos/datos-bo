---
type: Variable
title: Porcentaje de Disponibilidad Web (monitorbolivia)
description: Variable local Contract-First de monitorbolivia sin clasificación territorial obligatoria.
resource: /datapackage.yaml#uptime_summary/uptime_percentage
tags:
- variable
- disponibilidad
- gobierno-digital
- uptime
- TLP:CLEAR
sources:
- id: contrato-local
  resource: /nodes/monitorbolivia/datapackage.yaml
  title: Data Package físico del nodo monitorbolivia
generated:
  by: antigravity/odkn-v0.4
  at: '2026-12-04T20:10:00Z'
---

# Porcentaje de Disponibilidad Web (monitorbolivia)

Porcentaje de tiempo en línea registrado para los portales web institucionales monitoreados por MonitorBolivia. El tipo físico y las restricciones del campo residen exclusivamente en `/nodes/monitorbolivia/datapackage.yaml`.[^contrato-local]

## Naturaleza de la Medida y Regla de Agregación

Tasa porcentual no aditiva (0–100%). Comparar mediante mediana, percentiles o umbrales SLA.

[^contrato-local]: Contrato tabular del nodo [monitorbolivia](../index.md).
