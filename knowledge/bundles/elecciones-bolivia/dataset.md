---
type: Dataset
title: Atlas Electoral y Elecciones Generales de Bolivia (1979-2025)
tags:
- TLP:CLEAR
x-odkn:
  contracts:
  - path: datapackage.yaml
    sha256: e2fda20069ab61bed307542e9fa831d7b1eb74fa603a742b0d1c5690f8f309f0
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
x-datos-bo:
  dimensions:
  - año
  - departamento
  - circunscripcion
  - partido
status: active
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
