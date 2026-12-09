---
type: Dataset
title: Despacho de Carga y Operación Eléctrica Nacional (CNDC)
tags:
- TLP:CLEAR
- energia
- electricidad
- cndc
- sin
- infraestructura
- bolivia
x-odkn:
  contracts:
  - path: datapackage.yaml
    sha256: 1d6881c4cbafd54fe1e15a86c3c697952a26595bd0a2db64f748700d8051a834
    standard: tableschema/datapackage
  distributions:
  - ref: https://raw.githubusercontent.com/datosbolivia/despacho_de_carga/main/data/eventos_mayores.csv
    media_type: text/csv
  - ref: https://raw.githubusercontent.com/datosbolivia/despacho_de_carga/main/data/fallas_durante_la_operacion.csv
    media_type: text/csv
  - ref: https://raw.githubusercontent.com/datosbolivia/despacho_de_carga/main/data/instalaciones_en_mantenimiento.csv
    media_type: text/csv
  lineage:
  - relation: prov:wasDerivedFrom
    ref: https://github.com/datosbolivia/despacho_de_carga
  coverage:
    temporal:
      start: '2020-01-01'
      end: null
      accrual_periodicity: P1D
    spatial_bbox:
    - -69.64
    - -22.9
    - -57.45
    - -9.67
  relations:
  - predicate: dct:spatial
    ref: https://www.wikidata.org/wiki/Q750
  - predicate: dct:conformsTo
    ref: https://datos.bo/bundles/ine-dpa/departamentos
x-datos-bo:
  dimensions:
  - fecha
  - agente
  - area
  - cat
  attributions:
  - name: CNDC
    role: publisher
    uri: https://www.cndc.bo
  - name: Datos Bolivia
    role: curator
    uri: https://github.com/datos-bolivia
status: active
description: 'Reportes diarios de operación del Sistema Interconectado Nacional (CNDC): eventos mayores,
  fallas operativas y mantenimientos eléctricos.'
---

# Despacho de Carga y Operación Eléctrica Nacional (CNDC)

Datos operativos generados por el Comité Nacional de Despacho de Carga (CNDC), entidad responsable de coordinar la operación técnica y económica en tiempo real del Sistema Interconectado Nacional (SIN) de Bolivia.

## Contexto y Sistema Eléctrico Interconectado

El Sistema Interconectado Nacional (SIN) integra las cuatro áreas operativas principales del país:
- **Área Central:** Nodos de generación y consumo de Cochabamba.
- **Área Oriental:** Centros de carga de Santa Cruz y plantas termoeléctricas (Guaracachi, Warnes).
- **Área Norte:** Red de La Paz, Yungas y plantas hidroeléctricas de Zongo y Corani.
- **Área Sur:** Redes de Chuquisaca, Potosí y Tarija, vinculadas a minería y plantas de ciclo combinado.

El CNDC monitorea de forma continua la frecuencia, tensión, reservas de giro y contingencias de desconexión de carga para asegurar la estabilidad del suministro.



## Valor Analítico y Seguridad Energética

- **Vulnerabilidad de Corredores:** Detección de tramos de líneas de alta tensión con alta tasa de disparos automáticos o indisponibilidad forzada.
- **Respaldo Hidrotérmico:** Modelado de la complementariedad estacional entre generación hidráulica en época de lluvias y generación térmica en estiaje.
- **Transición Energética:** Monitoreo del impacto de la integración de parques solares y eólicos en la inercia del sistema eléctrico.
## Fuentes y Referencias Oficiales

- **Institución operadora del SIN:** [Comité Nacional de Despacho de Carga (CNDC)](https://www.cndc.bo)
- **Curación y repositorio de datos:** [Datos Bolivia — despacho_de_carga](https://github.com/datosbolivia/despacho_de_carga)
