---
type: Dataset
title: Monitor de Disponibilidad de Portales Web del Estado (MonitorBolivia)
tags:
- TLP:CLEAR
- gobierno-digital
- disponibilidad
- infraestructura
- portales
- monitoreo
- bolivia
x-odkn:
  contracts:
  - path: datapackage.yaml
    sha256: 6d0e56c92d304db85e8249dc6a424b3ba98be0dd7ededee4b37f03288c34cef5
    standard: tableschema/datapackage
  distributions:
  - ref: https://www.kaggle.com/datasets/sociest/monitor-web-bolivia/summary.parquet
    media_type: application/vnd.apache.parquet
  lineage:
  - relation: prov:wasDerivedFrom
    ref: https://github.com/andres-chirinos/monitorbolivia
  coverage:
    temporal:
      start: '2023-01-01'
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
x-datos-bo:
  dimensions:
  - timestamp
  - site_name
  - status
  attributions:
  - name: MonitorBolivia
    role: publisher
    uri: https://github.com/andres-chirinos/monitorbolivia
  - name: SOCIEST
    role: curator
    uri: https://www.kaggle.com/sociest
status: active
description: Monitoreo diario de disponibilidad, códigos HTTP y tiempos de respuesta de portales web públicos
  del Estado boliviano.
---

# Monitor de Disponibilidad de Portales Web del Estado Boliviano

Observatorio continuo de disponibilidad, fiabilidad y tiempos de respuesta de la infraestructura digital pública en Bolivia, evaluando portales ministeriales, judiciales y de servicios ciudadanos.

## Contexto y Soberanía Digital Pública

El acceso a trámites electrónicos, información presupuestaria y servicios de justicia depende críticamente de la alta disponibilidad de los servidores gubernamentales bajo el dominio `.gob.bo`.

MonitorBolivia ejecuta pruebas periódicas de sondeo sintético de protocolo HTTP/HTTPS registrando:
- **Disponibilidad (Uptime %):** Porcentaje del tiempo en que el servicio devuelve respuestas operativas (código 200).
- **Latencia de Red (ms):** Tiempo de respuesta percibido por el usuario final.
- **Incidentes y Caídas:** Errores de pasarela (502, 504), caídas de servidor (500) y certificados TLS vencidos.



## Valor Analítico y Rendición de Cuentas

- **Auditoría de Acuerdos de Nivel de Servicio (SLA):** Cumplimiento de estándares de calidad en plataformas de recaudación tributaria (SIN) y contrataciones estatales (SICOES).
- **Resiliencia de Infraestructura:** Detección de puntos únicos de fallo en centros de datos nacionales.
- **Transparencia Activa:** Indicador independiente del funcionamiento continuo de los canales digitales de atención a la ciudadanía.
## Fuentes y Referencias Oficiales

- **Observatorio técnico y código fuente:** [MonitorBolivia (GitHub)](https://github.com/andres-chirinos/monitorbolivia)
- **Publicación analítica:** [SOCIEST (Kaggle)](https://www.kaggle.com/sociest)
