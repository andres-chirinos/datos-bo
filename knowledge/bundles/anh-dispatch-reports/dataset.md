---
type: Dataset
title: Despacho y Distribución de Combustibles (ANH Bolivia)
tags:
- TLP:CLEAR
- energia
- hidrocarburos
- combustibles
- anh
- ypfb
- bolivia
x-odkn:
  contracts:
  - path: datapackage.yaml
    sha256: 218df1497124562584a7300fdf80f31aa78d4540088503666b0134c7691ccb84
    standard: tableschema/datapackage
  distributions:
  - ref: https://www.kaggle.com/datasets/sociest/anh-dispatch-report/download
    media_type: text/csv
  lineage:
  - relation: prov:wasDerivedFrom
    ref: https://github.com/andres-chirinos/anh-dispatch-reports
  relations:
  - predicate: dct:spatial
    ref: https://www.wikidata.org/wiki/Q750
  - predicate: dct:conformsTo
    ref: https://datos.bo/bundles/ine-dpa/departamentos
  - predicate: dct:conformsTo
    ref: https://datos.bo/bundles/anh-dispatch-reports/classifications/combustibles
  coverage:
    temporal:
      start: '2024-01-01'
      end: null
      accrual_periodicity: P1D
    spatial_bbox:
    - -69.64
    - -22.9
    - -57.45
    - -9.67
x-datos-bo:
  dimensions:
  - fecha
  - departamento
  - estacion_servicio
  - producto
  attributions:
  - name: ANH
    role: publisher
    uri: https://www.anh.gob.bo
  - name: SOCIEST
    role: curator
    uri: https://www.kaggle.com/sociest
status: active
description: Informes diarios de despacho de combustibles líquidos (gasolina, diésel)
  desde plantas mayoristas de YPFB por estación y departamento (ANH).
---

# Despacho y Distribución de Combustibles (ANH Bolivia)

Informes consolidados de despacho de combustibles líquidos desde plantas mayoristas de Yacimientos Petrolíferos Fiscales Bolivianos (YPFB) hacia estaciones de servicio minoristas autorizadas por la Agencia Nacional de Hidrocarburos (ANH).

## Contexto y Marco Operativo

El sistema de distribución de hidrocarburos en Bolivia opera bajo un esquema regulado donde YPFB gestiona las plantas de almacenaje y despacho mayorista (Senkata, Palmasola, Valle Hermoso, entre otras), mientras que la ANH supervisa el abastecimiento territorial continuo a través del Sistema B-SISA y las órdenes de despacho diario.

Este conjunto de datos recopila los volúmenes en litros asignados de **Gasolina Especial** y **Diésel Oíl** despachados a las estaciones de servicio en los 9 departamentos del país.



## Valor Analítico y Preguntas Clave

- **Trazabilidad de Abastecimiento:** Detección de desviaciones entre cuotas departamentales asignadas y demanda efectiva de diésel o gasolina.
- **Logística Crítica:** Tiempos de reposición de inventarios desde las plantas de almacenaje de YPFB hacia estaciones de servicio urbanas y rurales.
- **Resiliencia Operativa:** Comportamiento de los despachos ante contingencias logísticas, mantenimiento de refinerías o restricciones en fronteras de importación.
## Fuentes y Referencias Oficiales

- **Institución reguladora:** [Agencia Nacional de Hidrocarburos (ANH)](https://www.anh.gob.bo) · [Sistema de Abastecimiento ANH](https://abastecimiento.prod.anh.gob.bo)
- **Operador logístico:** [Yacimientos Petrolíferos Fiscales Bolivianos (YPFB)](https://www.ypfb.gob.bo)
- **Curación y repositorio ETL:** [SOCIEST (Kaggle)](https://www.kaggle.com/sociest) · [andres-chirinos/anh-dispatch-reports](https://github.com/andres-chirinos/anh-dispatch-reports)
