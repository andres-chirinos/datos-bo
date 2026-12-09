---
type: Dataset
title: Casos de Delitos de la Fiscalía General del Estado (Bolivia)
tags:
- TLP:CLEAR
- seguridad
- justicia
- delitos
- fiscalia
- ministerio-publico
- bolivia
x-odkn:
  contracts:
  - path: datapackage.yaml
    sha256: 4da48b01f5aebe46dadb8aa9caed58e6c59ebbbeeed082be0bee5d2fa7dcca40
    standard: tableschema/datapackage
  distributions:
  - ref: https://www.andreschirinos.com/portales.mp.gob.bo/data/delitos-por-robo-2025/DELITOS_POR%20ROBO%202025_publico__1.csv
    media_type: text/csv
  - ref: https://www.andreschirinos.com/portales.mp.gob.bo/data/violencia-domestica-2025/VIOLENCIA_DOMESTICA%202025_publico__1.csv
    media_type: text/csv
  lineage:
  - relation: prov:wasDerivedFrom
    ref: https://portales.mp.gob.bo
  relations:
  - predicate: dct:spatial
    ref: https://www.wikidata.org/wiki/Q750
  - predicate: dct:conformsTo
    ref: https://datos.bo/bundles/ine-dpa/departamentos
  - predicate: dct:conformsTo
    ref: https://datos.bo/bundles/ine-dpa/municipios
  coverage:
    temporal:
      start: '2025-01-01'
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
  - delito
  - robo_modalidad
  - year
  attributions:
  - name: Ministerio Público
    role: publisher
    uri: https://www.fiscalia.gob.bo
  - name: Andres Chirinos
    role: curator
    uri: https://github.com/andres-chirinos
status: active
description: Denuncias penales y casos registrados por la Fiscalía General del Estado
  (robo, violencia doméstica) por departamento, municipio y modalidad.
---

# Casos de Delitos Registrados por el Ministerio Público (Fiscalía General del Estado)

Registro estructurado de denuncias penales y casos abiertos por el Ministerio Público de Bolivia a través del sistema JL2 / Ecosistema Justicia Libre, con enfoque en delitos patrimoniales (robo, hurto, abigeato y despojo) y modalidades de comisión.

## Contexto y Sistema de Información Penal

El Ministerio Público centraliza las denuncias penales a nivel nacional mediante el sistema informático Justicia Libre, clasificando cada hecho según el Código Penal boliviano, el departamento de ocurrencia, la franja horaria, el modus operandi y la caracterización de las víctimas.

Este dataset permite el análisis criminológico territorial, identificando patrones de criminalidad urbana y rural, modalidades emergentes de sustracción y la eficacia del registro procesal formal.



## Líneas de Investigación Criminológica

- **Patrones Espacio-Temporales:** Identificación de hotspots urbanos y franjas horarias de mayor incidencia de delitos patrimoniales.
- **Modalidades de Comisión:** Tendencias de robo agravado con violencia frente a hurtos sin uso de fuerza.
- **Perfil de Víctimas y Bienes:** Caracterización por edad y sexo de las personas denunciantes, así como tipos de bienes sustraídos de mayor frecuencia.
## Fuentes y Referencias Oficiales

- **Institución fuente:** [Ministerio Público — Fiscalía General del Estado](https://www.fiscalia.gob.bo)
- **Curación y espejo de datos abiertos:** [Andres Chirinos](https://github.com/andres-chirinos)
