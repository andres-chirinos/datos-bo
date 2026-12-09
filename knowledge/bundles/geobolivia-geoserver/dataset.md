---
type: Dataset
title: Infraestructura de Datos Espaciales de Bolivia - GeoBolivia (GeoServer)
description: Inventario y conector OGC GeoServer oficial hacia las 2,014 capas geoespaciales
  (WFS/WMS) publicadas en GeoBolivia (https://geobolivia.presidencia.gob.bo/geoserver).
tags:
- TLP:CLEAR
- geobolivia
- geoserver
- wfs
- wms
- geoespacial
- ide
- bolivia
sources:
- id: s1
  uri: https://geobolivia.presidencia.gob.bo/geoserver
  title: Infraestructura de Datos Espaciales de Bolivia - GeoBolivia (GeoServer)
x-odkn:
  contracts:
  - path: datapackage.yaml
    sha256: bfde124d8828c964a0890eb0de6edab5f19a2e53cd3efd72b277ba58886f3835
    standard: tableschema/datapackage
  - path: openapi.yaml
    sha256: 84ba8a9e457faad7ad7bf39b050595b938f439cd638629ea6dc07e979c680a3c
    standard: openapi/3.1
  distributions:
  - path: catalogo_geobolivia.csv
    media_type: text/csv
    sha256: 2af195576a52587a7c5cdeb1992b2b72213a5899447058c631c4dbaa0838a685
  coverage:
    spatial_bbox:
    - -69.64
    - -22.9
    - -57.45
    - -9.67
    temporal:
      start: '2012-01-01'
      end: null
      accrual_periodicity: P1M
  relations:
  - predicate: dct:spatial
    ref: https://www.wikidata.org/wiki/Q750
  - predicate: skos:relatedMatch
    ref: https://www.wikidata.org/wiki/Q1172284
  - predicate: skos:relatedMatch
    ref: https://www.wikidata.org/wiki/Q1503516
  - predicate: skos:relatedMatch
    ref: https://www.wikidata.org/wiki/Q483130
x-datos-bo:
  dimensions:
  - workspace
  - protocols
  - crs
  - formats
  nature: geospatial
  spatial:
    bbox:
    - -70.785118
    - -23.0
    - -53.935782
    - -7.999584
    crs: EPSG:4326
  extras:
    geoserver:
      site_url: https://geobolivia.presidencia.gob.bo/geoserver
      wfs_url: https://geobolivia.presidencia.gob.bo/geoserver/wfs
      wms_url: https://geobolivia.presidencia.gob.bo/geoserver/wms
      total_layers: 2014
      protocols:
      - wfs
      - wms
      supported_formats:
      - geojson
      - csv
      - shp
      - kml
      - gml
      - png
      client: stdlib-xml
  attributions:
  - name: GeoBolivia
    role: publisher
    uri: https://geo.gob.bo
  - name: Datos Bolivia
    role: curator
    uri: https://github.com/datos-bolivia
status: active
---

# Infraestructura de Datos Espaciales de Bolivia — GeoBolivia (`GeoServer`)

Nodo federado de la **Infraestructura de Datos Espaciales de Bolivia (GeoBolivia)** (`https://geobolivia.presidencia.gob.bo/geoserver`). Indexa el inventario vivo de **2,014 capas geoespaciales** expuestas vía estándares OGC **WFS 1.1.0 / 2.0.0** y **WMS 1.1.1 / 1.3.0** con descarga multi-formato (`GeoJSON`, `CSV`, `Shapefile ZIP`, `KML`, `GML 3.2`, vista previa `PNG` y leyendas SLD).

## Uso mediante Conector OKF GeoServer

Puedes cosechar cualquier capa individual (con su esquema `DescribeFeatureType`, caja envolvente WGS84 y todos sus formatos de descarga) hacia un bundle OKF validado:

``` bash
python3 connectors/geoserver/read_geoserver.py \
  --url https://geobolivia.presidencia.gob.bo/geoserver \
  --layer "geonode:aerodromos" \
  --out ./bundles/
okf validate ./bundles/geonode_aerodromos
```

O consultar el inventario completo de 2,014 capas vía SQL federado en DuckDB (`geobolivia-geoserver:catalogo_geobolivia`):

``` ojs
const res = await datamesh.query({
  resource_uri: dataset?.resources?.[0]?.path || "geobolivia-geoserver:catalogo_geobolivia",
  limit: 2500
});

const protoIdx = res.columns.indexOf("protocols");
const counts = {};
for (const row of res.rows) {
  const proto = row[protoIdx] || "wms";
  counts[proto] = (counts[proto] || 0) + 1;
}
const summary = Object.entries(counts).map(([protocolos, capas]) => ({ protocolos, capas }));

return Plot.plot({
  title: "Capas publicadas en GeoBolivia por protocolos OGC activos",
  marginLeft: 140,
  marginRight: 30,
  marks: [
    Plot.barX(summary, { x: "capas", y: "protocolos", sort: { y: "-x" }, fill: "var(--color-primary, #0284c7)" }),
    Plot.ruleX([0])
  ]
});
```

## Gobernanza y Trazabilidad

- **Capa de Acceso (`RFC-0002`):** `L0` (servicios OGC públicos de GeoBolivia; capas individuales exportadas preservan sus URLs de metadatos CSW ISO 19115).
- **Endpoints OGC:** WFS (`.../geoserver/wfs`) y WMS (`.../geoserver/wms`) documentados en `./openapi.yaml`.
## Fuentes y Referencias Oficiales

- **Infraestructura de Datos Espaciales:** [GeoBolivia — Vicepresidencia / Presidencia del Estado](https://geo.gob.bo) · [GeoServer OGC](https://geobolivia.presidencia.gob.bo/geoserver)
- **Curación comunitaria:** [Datos Bolivia](https://github.com/datos-bolivia)
