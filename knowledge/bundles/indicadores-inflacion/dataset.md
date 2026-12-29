---
type: Dataset
title: Índice de Precios al Consumidor e Inflación (INE)
tags:
- TLP:CLEAR
- economia
- inflacion
- ipc
- precios
- ine
- bolivia
x-odkn:
  contracts:
  - path: datapackage.yaml
    sha256: ea93941ae1c2b8b74a827127a40da453d5855858db14dde0f5300d91e26556d9
    standard: tableschema/datapackage
  distributions:
  - name: ine_ipc_nacional
    path: ine_ipc_nacional.csv
    sha256: a415a8a466a957bbb83feb2641bf87385d1a5c02eb0f12b4d058b846d0fc8669
    media_type: text/csv
  - ref: https://raw.githubusercontent.com/mauforonda/indicadores_inflacion/master/ine_ipc_nacional_divisiones.csv
    media_type: text/csv
  - ref: https://raw.githubusercontent.com/mauforonda/indicadores_inflacion/master/ine_ipc_producto_ciudad.csv
    media_type: text/csv
  - ref: https://raw.githubusercontent.com/mauforonda/indicadores_inflacion/master/ine_ipc_rapido.csv
    media_type: text/csv
  lineage:
  - relation: prov:wasDerivedFrom
    ref: https://github.com/mauforonda/indicadores_inflacion
  relations:
  - predicate: dct:spatial
    ref: https://www.wikidata.org/wiki/Q750
  - predicate: dct:conformsTo
    ref: https://datos.bo/bundles/ine-dpa/departamentos
  coverage:
    temporal:
      start: '2016-01-01'
      end: null
      accrual_periodicity: P1M
    spatial_bbox:
    - -69.64
    - -22.9
    - -57.45
    - -9.67
x-datos-bo:
  dimensions:
  - fecha
  - ciudad
  - categoria
  - producto
  attributions:
  - name: INE
    role: publisher
    uri: https://www.ine.gob.bo
  - name: Mauricio Foronda
    role: curator
    uri: https://github.com/mauforonda
status: active
description: Serie mensual del Índice de Precios al Consumidor (IPC) nacional, por
  división, ciudad capital y precios de productos en Bolivia (INE).
---

# Índice de Precios al Consumidor e Inflación (INE)

Conjunto histórico de índices de precios al consumidor publicado por el Instituto Nacional de Estadística (INE), con desglose por producto, división de gasto y ciudad.

## Metodología y Canasta Familiar

El Índice de Precios al Consumidor (IPC) en Bolivia mide la variación mensual ponderada de los precios de una canasta representativa de bienes y servicios consumidos por los hogares bolivianos, clasificada bajo el estándar internacional COICOP (Clasificación del Consumo Individual por Finalidades).

La cobertura geográfica abarca las nueve capitales de departamento más las conurbaciones metropolitanas de El Alto, Warnes, Montero, Sacaba y Quillacollo. Este nodo recopila la serie histórica nacional y las aperturas por divisiones de gasto (Alimentos y bebidas no alcohólicas, Transporte, Vivienda y servicios básicos, Salud y Educación).



## Valor para Modelos Económicos y Políticas Públicas

- **Inflación de Alimentos:** Detección temprana de presiones inflacionarias en alimentos perecederos frente a bienes transables importados.
- **Poder Adquisitivo y Salario Real:** Ajuste de escalas salariales y cálculo de líneas de pobreza extrema y moderada.
- **Monitoreo Macroeconómico:** Insumo directo para contrastar metas de estabilidad de precios del Programa Fiscal-Financiero conjunto BCB-Ministerio de Economía.
## Fuentes y Referencias Oficiales

- **Institución estadística:** [Instituto Nacional de Estadística (INE)](https://www.ine.gob.bo)
- **Curación y repositorio de datos:** [Mauricio Foronda — indicadores_inflacion](https://github.com/mauforonda/indicadores_inflacion)
