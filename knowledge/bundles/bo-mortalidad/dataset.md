---
type: Dataset
title: Mortalidad y Hechos Vitales de Bolivia (SERECÍ / SNIS)
tags:
- TLP:CLEAR
- salud
- demografia
- mortalidad
- sereci
- snis
- bolivia
x-odkn:
  contracts:
  - path: datapackage.yaml
    sha256: 850446a9ceb1aaf522a4e773cc3904dfd7994b56f1e499a5bb4712758bd2a211
    standard: tableschema/datapackage
  distributions:
  - ref: https://raw.githubusercontent.com/sociedatos/bo-mortalidad/main/registro.civil.csv
    media_type: text/csv
  - ref: https://raw.githubusercontent.com/sociedatos/bo-mortalidad/main/hechos.vitales.covid.csv
    media_type: text/csv
  - ref: https://raw.githubusercontent.com/sociedatos/bo-mortalidad/main/sistema.informacion.salud.csv
    media_type: text/csv
  lineage:
  - relation: prov:wasDerivedFrom
    ref: https://github.com/sociedatos/bo-mortalidad
  relations:
  - predicate: dct:spatial
    ref: https://www.wikidata.org/wiki/Q750
  - predicate: dct:conformsTo
    ref: https://datos.bo/bundles/ine-dpa/departamentos
  - predicate: dct:conformsTo
    ref: https://datos.bo/bundles/ine-dpa/municipios
  coverage:
    temporal:
      start: '2020-01-01'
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
  - fecha
  - sexo
  - rango_edad
  attributions:
  - name: SERECÍ (OEP)
    role: publisher
    uri: https://www.oep.org.bo
  - name: SNIS-VE (Ministerio de Salud)
    role: publisher
    uri: https://snis.minsalud.gob.bo
  - name: Sociedatos
    role: curator
    uri: https://github.com/sociedatos
status: active
description: Registros mensuales de defunciones y hechos vitales de Bolivia consolidados desde SERECÍ
  y el Sistema Nacional de Información en Salud (SNIS).
---

# Mortalidad y Hechos Vitales de Bolivia (SERECÍ / SNIS)

Base de datos de defunciones y estadísticas vitales en Bolivia, originada en los registros del Servicio de Registro Cívico (SERECÍ) y el Sistema Nacional de Información en Salud (SNIS).

## Contexto y Fuentes Institucionales

La captación de hechos vitales en Bolivia transita por dos vías institucionales con propósitos y coberturas diferenciadas:
1. **SERECÍ (Órgano Electoral Plurinacional):** Registro formal de actas civiles de defunción indispensables para trámites de sucesión y actualización del padrón electoral biométrico.
2. **SNIS-VE (Ministerio de Salud y Deportes):** Vigilancia epidemiológica orientada a la detección oportuna de causas clínicas de mortalidad y monitoreo de emergencias sanitarias.

Este nodo unifica ambos repositorios para facilitar la investigación demográfica, el análisis de sobremortalidad y la evaluación del rezago administrativo entre el deceso y su inscripción legal.



## Líneas de Investigación Demográfica

- **Sobremortalidad y Epidemiología:** Detección de anomalías temporales asociadas a eventos climáticos extremos y crisis sanitarias.
- **Brecha Urbano-Rural:** Medición del subregistro en comunidades de difícil acceso donde la inscripción civil suele presentar demoras de semanas o meses.
- **Estructura Poblacional:** Dinámica de envejecimiento y principales rangos etarios vulnerables a nivel municipal.
## Referencias Oficiales Verificadas

- **Registro Civil:** [SERECÍ — Órgano Electoral Plurinacional (OEP)](https://www.oep.org.bo)
- **Vigilancia Epidemiológica:** [SNIS-VE — Ministerio de Salud y Deportes](https://snis.minsalud.gob.bo) ([minsalud.gob.bo](https://www.minsalud.gob.bo))
- **Curación y repositorio:** [Sociedatos — bo-mortalidad](https://github.com/sociedatos/bo-mortalidad)
