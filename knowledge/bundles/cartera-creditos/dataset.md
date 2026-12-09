---
type: Dataset
title: Cartera de Créditos del Sistema Financiero Boliviano (ASFI)
tags:
- TLP:CLEAR
- economia
- finanzas
- creditos
- banca
- asfi
- bolivia
x-odkn:
  contracts:
  - path: datapackage.yaml
    sha256: 73ccc08ca170f2ac7c8aff1565f7929997a451ea95307430531010b9ecf9c004
    standard: tableschema/datapackage
  distributions:
  - ref: https://raw.githubusercontent.com/mauforonda/cartera_de_creditos_en_bolivia/master/data/creditos.csv
    media_type: text/csv
  lineage:
  - relation: prov:wasDerivedFrom
    ref: https://github.com/mauforonda/cartera_de_creditos_en_bolivia
  relations:
  - predicate: dct:spatial
    ref: https://www.wikidata.org/wiki/Q750
  - predicate: dct:conformsTo
    ref: https://datos.bo/bundles/ine-dpa/departamentos
  - predicate: dct:conformsTo
    ref: https://datos.bo/bundles/ine-dpa/municipios
  coverage:
    temporal:
      start: '2019-01-01'
      end: null
      accrual_periodicity: P1M
    spatial_bbox:
    - -69.64
    - -22.9
    - -57.45
    - -9.67
x-datos-bo:
  dimensions:
  - departamento
  - municipio
  - sector
  - categoria
  - year
  attributions:
  - name: ASFI
    role: publisher
    uri: https://www.asfi.gob.bo
  - name: Mauricio Foronda
    role: curator
    uri: https://github.com/mauforonda
status: active
description: Serie mensual de colocación de cartera de créditos y prestatarios del
  sistema financiero boliviano por departamento, municipio y sector económico (ASFI).
---

# Cartera de Créditos del Sistema Financiero Boliviano

Datos estructurados sobre la colocación de créditos de bancos, cooperativas e instituciones financieras de desarrollo en Bolivia entre 2012 y 2021, desglosados a nivel municipal y por actividad económica CAEDEC.

## Marco Normativo y Regulación Financiera

La Ley N° 393 de Servicios Financieros transformó la canalización crediticia en Bolivia estableciendo cuotas mínimas obligatorias de cartera destinadas al **Sector Productivo** (agricultura, manufactura, turismo, construcción y minería) y a la **Vivienda de Interés Social**.

Este conjunto de datos unifica las memorias de la Autoridad de Supervisión del Sistema Financiero (ASFI), permitiendo auditar la desconcentración territorial del capital y contrastar el volumen financiero frente al número efectivo de prestatarios en cada municipio.



## Preguntas Clave para el Análisis Económico

- **Concentración Metropolitana:** ¿Qué porcentaje del volumen crediticio total se absorbe en el eje troncal (Santa Cruz, La Paz y Cochabamba) en comparación con las regiones periféricas?
- **Impacto de la Ley 393:** Evolución temporal de la participación del crédito productivo vs. crédito de consumo y comercio minorista.
- **Acceso Municipal:** Cantidad promedio de prestatarios por cada millón de bolivianos colocados en municipios rurales.
## Fuentes y Referencias Oficiales

- **Institución supervisora:** [Autoridad de Supervisión del Sistema Financiero (ASFI)](https://www.asfi.gob.bo)
- **Curación y repositorio de datos:** [Mauricio Foronda — cartera_de_creditos_en_bolivia](https://github.com/mauforonda/cartera_de_creditos_en_bolivia)
