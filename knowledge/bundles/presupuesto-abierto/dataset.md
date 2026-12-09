---
type: Dataset
title: Presupuesto Público del Estado Boliviano (MEFP)
tags:
- TLP:CLEAR
- economia
- finanzas-publicas
- presupuesto
- mefp
- transparencia
- bolivia
x-odkn:
  contracts:
  - path: datapackage.yaml
    sha256: 8b22946ad93318654e8f96e6004b4320a7450202a66c71c5b4359d82521ea5f1
    standard: tableschema/datapackage
  distributions:
  - ref: https://abierto.economiayfinanzas.gob.bo/presupuesto/descargas/ingreso/ultimo/ingreso.parquet
    media_type: application/vnd.apache.parquet
  - ref: https://abierto.economiayfinanzas.gob.bo/presupuesto/descargas/gasto/ultimo/gasto.parquet
    media_type: application/vnd.apache.parquet
  lineage:
  - relation: prov:wasDerivedFrom
    ref: https://abierto.economiayfinanzas.gob.bo/
  coverage:
    temporal:
      start: '2016-01-01'
      end: '2025-12-31'
      accrual_periodicity: null
    spatial_bbox:
    - -69.64
    - -22.9
    - -57.45
    - -9.67
  relations:
  - predicate: dct:spatial
    ref: https://www.wikidata.org/wiki/Q750
x-datos-bo:
  dimensions:
  - gestion
  - entidad
  - actividad
  - devengado
  - fuente_financiamiento
  attributions:
  - name: MEFP
    role: publisher
    uri: https://abierto.economiayfinanzas.gob.bo
  - name: Datos Bolivia
    role: curator
    uri: https://github.com/datos-bolivia
status: active
description: 'Presupuesto General del Estado boliviano (2016–2025): ingresos y gastos
  institucionales consolidados del MEFP.'
---

# Presupuesto Público del Estado Boliviano (MEFP)

Información histórica exhaustiva de ingresos y gastos de todo el sector público boliviano (2016-2025), consolidada a partir del Sistema Integrado de Gestión Pública (SIGEP) del Ministerio de Economía y Finanzas Públicas.

## Contexto y Estructura Fiscal

El Presupuesto General del Estado (PGE) abarca la totalidad de entidades que componen la estructura estatal plurinacional:
1. **Administración Central:** Ministerios, viceministerios y desconcentradas.
2. **Entidades Territoriales Autónomas (ETAs):** Gobiernos Autónomos Departamentales (GADs), Gobiernos Autónomos Municipales (GAMs) y Autonomías Indígena Originario Campesinas (AIOCs).
3. **Universidades Públicas:** Sistema universitario autónomo boliviano.
4. **Empresas Públicas Nacionales Estratégicas (EPNEs):** YPFB, ENDE, Entel, Comibol, Boa, entre otras.

La ejecución presupuestaria se desglosa en **Presupuesto Aprobado**, **Presupuesto Vigente**, **Comprometido**, **Devengado** y **Pagado**.



## Valor para la Transparencia y Rendición de Cuentas

- **Fiscalización Ciudadana:** Seguimiento granular de proyectos de inversión pública y programas sociales en más de 2.500 categorías estandarizadas de gasto.
- **Eficiencia en la Ejecución:** Medición de las brechas de subejecución presupuestaria al cierre de cada gestión fiscal entre ministerios y municipios.
- **Estructura del Financiamiento:** Desglose de ingresos fiscales por recaudación tributaria (Impuesto a las Transacciones, IVA, IUE), Regalías Petrolíferas / IDH y Créditos Externos.
## Fuentes y Referencias Oficiales

- **Institución fiscal:** [Ministerio de Economía y Finanzas Públicas (MEFP)](https://www.economiayfinanzas.gob.bo) · [Portal Presupuesto Abierto (SIGEP)](https://abierto.economiayfinanzas.gob.bo)
- **Curación comunitaria:** [Datos Bolivia](https://github.com/datos-bolivia)
