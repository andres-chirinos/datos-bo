---
type: Variable
title: Valor de Reservas Internacionales (bcb-semanal)
description: Variable local Contract-First de bcb-semanal sin clasificación territorial obligatoria.
resource: /datapackage.yaml#bcb_reservas/valor
tags:
- variable
- macroeconomia
- reservas
- bcb
- TLP:CLEAR
sources:
- id: contrato-local
  resource: /nodes/bcb-semanal/datapackage.yaml
  title: Data Package físico del nodo bcb-semanal
generated:
  by: antigravity/odkn-v0.4
  at: '2026-12-04T20:10:00Z'
---

# Valor de Reservas Internacionales (bcb-semanal)

Monto de Reservas Internacionales Netas (RIN) y componentes reportados semanalmente por el Banco Central de Bolivia (BCB). El tipo físico y las restricciones del campo residen exclusivamente en `/nodes/bcb-semanal/datapackage.yaml`.[^contrato-local]

## Naturaleza de la Medida y Regla de Agregación

Medida de stock (saldo a fecha de corte, no sumable entre semanas; comparar por fecha o variación neta).

[^contrato-local]: Contrato tabular del nodo [bcb-semanal](../index.md).
