---
type: Dataset
title: Mercado Cambiario P2P BOB / USDT (Binance Bolivia)
tags:
- TLP:CLEAR
- economia
- finanzas
- p2p
- usdt
- bob
- tipo-de-cambio
- bolivia
x-odkn:
  contracts:
  - path: datapackage.yaml
    sha256: b7abdbbc7dee7150130b0edcfc18152152a6e1ee95e9110e921c3320b4322625
    standard: tableschema/datapackage
  distributions:
  - ref: https://www.kaggle.com/datasets/andreschirinos/p2p-bob-exchange/advertiser.parquet
    media_type: application/vnd.apache.parquet
  - ref: https://www.kaggle.com/datasets/andreschirinos/p2p-bob-exchange/advice.parquet
    media_type: application/vnd.apache.parquet
  lineage:
  - relation: prov:wasDerivedFrom
    ref: https://github.com/andres-chirinos/p2p-bob-exchange
  coverage:
    temporal:
      start: '2024-01-01'
      end: null
      accrual_periodicity: PT1H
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
  - timestamp
  - advertiser_usertype
  - source
  attributions:
  - name: Binance P2P
    role: publisher
    uri: https://p2p.binance.com
  - name: Andres Chirinos
    role: curator
    uri: https://github.com/andres-chirinos
status: active
description: 'Capturas horarias del libro de órdenes P2P (Binance BOB/USDT): anunciantes, precios, volúmenes
  y liquidez en bolivianos.'
---

# Mercado Cambiario P2P BOB / USDT (Binance Bolivia)

Pipeline ETL y series históricas continuas sobre el mercado cambiario libre y cotizaciones de criptoactivos estables (USDT cotizado en Bolivianos BOB), capturadas de libros de órdenes P2P.

## Contexto del Mercado Cambiario Paralelo Digital

A partir de las restricciones de liquidez física de dólares estadounidenses en el sistema bancario boliviano desde 2023, las plataformas P2P (Peer-to-Peer) de criptoactivos estables como Tether (USDT) se convirtieron en el termómetro predilecto para medir la cotización libre del tipo de cambio efectivo.

Este conjunto de datos recopila de forma automatizada las órdenes de compra y venta publicadas por comerciantes verificados y usuarios particulares, detallando:
- **Volumen Operativo:** Cantidad de órdenes completadas en los últimos 30 días.
- **Tasa de Cumplimiento (%):** Porcentaje de transacciones finalizadas exitosamente sin arbitraje.
- **Reputación:** Calificaciones positivas y antigüedad de los operadores en el mercado cambiario.



## Valor para Modelos Financieros y Riesgo Cambiario

- **Estimación de la Brecha Cambiaria:** Medición objetiva del diferencial porcentual entre el tipo de cambio oficial fijado por el BCB (6.96 Bs/USD) y el mercado P2P.
- **Liquidez Bancaria Local:** Identificación de los bancos comerciales con mayor volumen de transferencias inmediatas vía QR y Simple.
- **Detección de Spreads:** Análisis del margen entre precios de compra (Bid) y precios de venta (Ask) en momentos de alta volatilidad macroeconómica.
## Fuentes y Referencias Oficiales

- **Plataforma de mercado P2P:** [Binance P2P](https://p2p.binance.com)
- **Pipeline ETL y repositorio:** [Andres Chirinos — p2p-bob-exchange](https://github.com/andres-chirinos/p2p-bob-exchange)
