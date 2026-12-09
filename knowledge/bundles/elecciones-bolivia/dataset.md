---
type: Dataset
title: Atlas Electoral y Elecciones Generales de Bolivia (1979-2025)
tags:
- TLP:CLEAR
- democracia
- elecciones
- oep
- politica
- historia
- bolivia
x-odkn:
  contracts:
  - path: datapackage.yaml
    sha256: a16297c31f7386093504d876342377f8c4b7e7a34066af947bd37676902c57d4
    standard: tableschema/datapackage
  distributions:
  - ref: https://raw.githubusercontent.com/datosbolivia/elecciones2025/main/resultados_historicos/2020/elecciones_generales_2020.parquet
    media_type: application/vnd.apache.parquet
  lineage:
  - relation: prov:wasDerivedFrom
    ref: https://github.com/datosbolivia/elecciones2025
  relations:
  - predicate: dct:spatial
    ref: https://www.wikidata.org/wiki/Q750
  - predicate: dct:conformsTo
    ref: https://datos.bo/bundles/ine-dpa/departamentos
  - predicate: dct:conformsTo
    ref: https://datos.bo/bundles/ine-dpa/provincias
  - predicate: dct:conformsTo
    ref: https://datos.bo/bundles/ine-dpa/municipios
  coverage:
    temporal:
      start: '1979-07-01'
      end: '2025-12-31'
      accrual_periodicity: null
    spatial_bbox:
    - -69.64
    - -22.9
    - -57.45
    - -9.67
x-datos-bo:
  dimensions:
  - año
  - departamento
  - circunscripcion
  - partido
  attributions:
  - name: OEP
    role: publisher
    uri: https://www.oep.org.bo
  - name: Datos Bolivia
    role: curator
    uri: https://github.com/datos-bolivia
status: active
description: Atlas electoral histórico de Bolivia (1979–2025) con resultados por departamento,
  provincia y municipio del Órgano Electoral Plurinacional (OEP).
---

# Atlas Electoral y Elecciones Generales de Bolivia

Conjunto de datos estructurados sobre la historia democrática y procesos electorales bolivianos desde 1979 hasta los comicios generales contemporáneos, desagregados a nivel de recinto y mesa electoral.

## Contexto y Sistema Electoral Boliviano

El sistema electoral plurinacional boliviano, regido por la Ley N° 018 del Órgano Electoral Plurinacional y la Ley N° 026 del Régimen Electoral, contempla la elección presidencial en distrito único nacional más los sufragios de las comunidades de bolivianos en el exterior.

La arquitectura de cómputo del Tribunal Supremo Electoral (TSE) genera actas digitalizadas por cada mesa electoral con desglose estricto de:
- **Padrón de Mesa:** Ciudadanos inscritos habilitados para sufragar.
- **Votos Válidos, Blancos y Nulos:** Participación efectiva y abstención pasiva.
- **Distribución de Votos:** Fuerza política asignada en la franja presidencial y uninominal.



## Valor Analítico y Auditoría Ciudadana

- **Transparencia Electoral:** Verificación reproducible de actas de sufragio y detección de inconsistencias en el cómputo final.
- **Geografía Política:** Evolución de bastiones electorales urbanos frente a circunscripciones rurales e indígena-originarias.
- **Participación y Ausentismo:** Comportamiento del voto nulo, blanco y participación ciudadana a lo largo de ciclos democráticos.
## Fuentes y Referencias Oficiales

- **Institución electoral:** [Órgano Electoral Plurinacional (OEP) / Tribunal Supremo Electoral](https://www.oep.org.bo)
- **Curación y repositorio de datos:** [Datos Bolivia — elecciones2025](https://github.com/datosbolivia/elecciones2025)
