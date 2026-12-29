---
type: Dataset
title: Sismología de Bolivia — Observatorio San Calixto (OSC)
description: Catálogo oficial y continuo de eventos sísmicos registrados en Bolivia por el Observatorio San Calixto (2009–presente) con epicentro WGS84, profundidad focal y magnitud Richter.
status: active
tags:
- TLP:CLEAR
- sismologia
- geofisica
- amenazas-naturales
- observatorio-san-calixto
- geoespacial
- bolivia
x-odkn:
  contracts:
  - path: datapackage.yaml
    sha256: 1d7c0d360766387c9ca41e6aeabf6c4ca0f8591a76ad73aa13afbe113abef9e0
    standard: tableschema/datapackage
  distributions:
  - name: sismology
    ref: https://raw.githubusercontent.com/andres-chirinos/sismos/main/bundles/osc/data/sismology.csv
    media_type: text/csv
    format: csv
    title: Catálogo de eventos sísmicos de Bolivia (CSV)
  - name: sismology_parquet
    ref: https://raw.githubusercontent.com/andres-chirinos/sismos/main/bundles/osc/data/sismology.parquet
    media_type: application/vnd.apache.parquet
    format: parquet
    title: Catálogo de eventos sísmicos de Bolivia (Parquet)
  lineage:
  - relation: prov:wasDerivedFrom
    ref: https://www.osc.org.bo/
  - relation: prov:wasDerivedFrom
    ref: https://github.com/andres-chirinos/sismos
  relations:
  - predicate: dct:spatial
    ref: https://www.wikidata.org/wiki/Q750
  - predicate: skos:related
    path: /concepts/earthquake.md
  - predicate: skos:related
    path: /concepts/richter_magnitude_scale.md
  coverage:
    temporal:
      start: '2009-04-18'
      end: null
      accrual_periodicity: P1D
    spatial_bbox:
    - -69.64
    - -22.9
    - -57.45
    - -9.67
x-datos-bo:
  dimensions:
  - region_base
  - magnitud
  - profundidad
  - fecha_hora_registro
  attributions:
  - name: Observatorio San Calixto (OSC)
    role: publisher
    uri: https://www.osc.org.bo/
  - name: Andres Chirinos
    role: curator
    uri: https://github.com/andres-chirinos/sismos
---

# Sismología de Bolivia — Observatorio San Calixto (OSC)

Catálogo abierto de eventos sísmicos registrados en Bolivia por el **Observatorio San Calixto (OSC)**, centro de referencia nacional de monitoreo sismológico, sincronizado periódicamente desde [`andres-chirinos/sismos`](https://github.com/andres-chirinos/sismos).

## Contenido del Conjunto de Datos

- **`sismology.csv`**: Serie tabular completa desde 2009 con fecha y hora de registro, coordenadas geográficas del epicentro (WGS84), profundidad focal en kilómetros, magnitud en escala de Richter (`ML`), región base, observaciones técnicas y enlace al boletín oficial del OSC.
- **`sismology.parquet`**: Distribución columnar optimizada para consultas analíticas en DuckDB, Pandas o Polars.

## Notas Analíticas

- **Magnitudes relevantes:** Filtrar `magnitud >= 4.0` para identificar eventos de relevancia estructural o perceptibles.
- **Profundidad focal:** Distinguir sismos **superficiales** (`profundidad < 70` km, mayor riesgo local) frente a sismos **intermedios y profundos de subducción** (`profundidad > 100` km, frecuentes en Potosí y Oruro).

## Fuentes y Referencias Oficiales

- **Institución fuente:** [Observatorio San Calixto (OSC)](https://www.osc.org.bo/)
- **Repositorio de datos abiertos:** [andres-chirinos/sismos](https://github.com/andres-chirinos/sismos)
