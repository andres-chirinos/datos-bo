---
type: Dataset
title: Reservas Internacionales y Reportes Semanales del BCB
tags:
- TLP:CLEAR
- economia
- finanzas
- reservas
- rin
- bcb
- macroeconomia
- bolivia
x-odkn:
  contracts:
  - path: datapackage.yaml
    sha256: 75ae7d492dcdc66fa62f6ff874078548d43d1c8036c693ce5e79ae8ef8964e24
    standard: tableschema/datapackage
  distributions:
  - ref: https://raw.githubusercontent.com/mauforonda/bcb_semanal/master/reservas.csv
    media_type: text/csv
  - ref: https://raw.githubusercontent.com/mauforonda/bcb_semanal/master/datos.csv
    media_type: text/csv
  lineage:
  - relation: prov:wasDerivedFrom
    ref: https://github.com/mauforonda/bcb_semanal
  coverage:
    temporal:
      start: '2015-01-01'
      end: null
      accrual_periodicity: P1W
    spatial_bbox:
    - -69.64
    - -22.9
    - -57.45
    - -9.67
  relations:
  - predicate: dct:spatial
    ref: https://www.wikidata.org/wiki/Q750
  - predicate: dct:conformsTo
    ref: https://datos.bo/bundles/dolares/classifications/monedas
x-datos-bo:
  dimensions:
  - fecha
  - tipo_reserva
  - categoria
  - variable
  attributions:
  - name: BCB
    role: publisher
    uri: https://www.bcb.gob.bo
  - name: Mauricio Foronda
    role: curator
    uri: https://github.com/mauforonda
status: active
description: Serie semanal de Reservas Internacionales Netas (RIN), oro monetario,
  divisas, emisión y encaje legal del Banco Central de Bolivia.
---

# Reservas Internacionales y Reportes Semanales del Banco Central de Bolivia

Monitoreo semanal estandarizado de la posición financiera y monetaria del Banco Central de Bolivia (BCB), enfocado en la evolución histórica de las Reservas Internacionales Netas (RIN), emisión de circulante y encaje legal bancario.

## Contexto y Estructura Monetaria

Las Reservas Internacionales Netas (RIN) reflejan los activos externos de disponibilidad inmediata con los que cuenta el Estado para respaldar la estabilidad del boliviano (BOB), atender el servicio de la deuda externa y financiar requerimientos estratégicos de importación de combustibles y bienes de capital.

El balance semanal del BCB clasifica las reservas en tres pilares esenciales:
1. **Divisas Líquidas:** Moneda extranjera convertible (dólares estadounidenses, euros y otras divisas en cuentas corresponsales).
2. **Oro Físico:** Tenencias de oro monetario valorizadas a cotización internacional de mercado.
3. **Derechos Especiales de Giro (DEG):** Activos de reserva internacionales creados por el Fondo Monetario Internacional (FMI).



## Valor para Modelos Macroeconómicos

- **Liquidez Externa:** Análisis de la capacidad de cobertura de meses de importaciones frente a shocks de comercio exterior.
- **Transmisión de Política Monetaria:** Correlación entre variaciones del encaje legal bancario en moneda extranjera y el ritmo de monetización del oro.
- **Interoperabilidad:** Acceso programático para economistas, analistas de riesgo soberano y agentes inteligentes vía `@datosbolivia/datamesh-client`.
## Fuentes y Referencias Oficiales

- **Institución emisora:** [Banco Central de Bolivia (BCB)](https://www.bcb.gob.bo) · [Estadísticas Semanales BCB](https://www.bcb.gob.bo/bcb_estadisticas/index.php)
- **Curación y repositorio de datos:** [Mauricio Foronda — bcb_semanal](https://github.com/mauforonda/bcb_semanal)
