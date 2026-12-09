---
type: Dataset
title: Directorio de Trámites del Estado Boliviano (gob.bo)
tags:
- TLP:CLEAR
- gobierno-digital
- tramites
- agetic
- servicios-publicos
- bolivia
x-odkn:
  contracts:
  - path: datapackage.yaml
    sha256: 15a8dd6c3d255f0616663147e47df3022f4ba48f70e478769c3d032733e2c417
    standard: tableschema/datapackage
  distributions:
  - ref: https://raw.githubusercontent.com/datosbolivia/tramites-bo/main/tramites.jsonl
    media_type: application/x-ndjson
  - ref: https://raw.githubusercontent.com/datosbolivia/tramites-bo/main/adiciones.csv
    media_type: text/csv
  - ref: https://raw.githubusercontent.com/datosbolivia/tramites-bo/main/modificaciones.csv
    media_type: text/csv
  lineage:
  - relation: prov:wasDerivedFrom
    ref: https://github.com/datosbolivia/tramites-bo
  coverage:
    temporal:
      start: '2022-01-01'
      end: null
      accrual_periodicity: P1M
    spatial_bbox:
    - -69.64
    - -22.9
    - -57.45
    - -9.67
  relations:
  - predicate: dct:spatial
    ref: https://www.wikidata.org/wiki/Q750
  - predicate: dct:conformsTo
    ref: https://datos.bo/bundles/datos-gob-bo/classifications/entidades_publicas
x-datos-bo:
  dimensions:
  - estado
  - sigla
  - entidad
  attributions:
  - name: AGETIC
    role: publisher
    uri: https://www.gob.bo
  - name: Datos Bolivia
    role: curator
    uri: https://github.com/datos-bolivia
status: active
description: Directorio oficial de trámites, requisitos, costos y entidades públicas del portal gob.bo
  (AGETIC).
---

# Directorio de Trámites del Estado Boliviano (gob.bo)

Catálogo integral de trámites administrativos, certificados, licencias y servicios ciudadanos proporcionados por entidades del gobierno central y descentralizado de Bolivia, extraídos periódicamente desde el portal oficial `gob.bo`.

## Contexto y Gobierno Electrónico

Bajo el marco de la Ley N° 164 General de Telecomunicaciones y Tecnologías de Información y Comunicación y el Decreto Supremo N° 3525 sobre simplificación de trámites, el Estado boliviano centraliza en el portal `gob.bo` la guía oficial de procedimientos administrativos para la ciudadanía.

Este repositorio documenta el universo de trámites vigentes e históricos gestionados por instituciones clave como:
- **SEGIP:** Cédulas de identidad y licencias de conducir.
- **SEPREC:** Registro de comercio y sociedades comerciales.
- **SENASAG:** Certificaciones fito y zoosanitarias.
- **ASFI:** Registro y quejas del sistema financiero.
- **Ministerios de Estado:** Autorizaciones, legalizaciones y registros sectoriales.



## Valor para Agentes de IA y Desburocratización

- **Asistentes Legales y Ciudadanos:** Fuente de conocimiento estructurada para chatbots y agentes RAG que guían al usuario en requisitos, costos y oficinas de atención.
- **Auditoría de Complejidad:** Detección de duplicidad de requisitos entre instituciones y monitoreo del avance en interoperabilidad estatal.
- **Historial de Modificaciones:** Registro cronológico de cambios de aranceles o flexibilización de requisitos notariales.
