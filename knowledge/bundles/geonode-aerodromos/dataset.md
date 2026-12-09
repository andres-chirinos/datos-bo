---
type: Dataset
title: AASANA :Mapa de aerodromos de Bolivia 2013
description: Capa geoespacial publicada en GeoServer (geonode:aerodromos).
tags:
- TLP:CLEAR
- transporte
- aeropuertos
- aerodromos
- geoespacial
- geobolivia
- bolivia
sources:
- id: s1
  uri: https://geobolivia.presidencia.gob.bo/geoserver
  title: GeoServer OGC (https://geobolivia.presidencia.gob.bo/geoserver)
- id: s2
  uri: https://geo.gob.bo/showmetadata/xsl/110
  title: Metadato (OGC)
- id: s3
  uri: https://geo.gob.bo/catalogue/csw?request=GetRecordById&service=CSW&version=2.0.2&id=0e90e439-21d3-4019-88ef-a9e01c482e4c&outputschema=http%3A%2F%2Fwww.w3.org%2F2005%2FAtom&elementsetname=full
  title: Metadato (OGC)
- id: s4
  uri: https://geo.gob.bo/catalogue/csw?request=GetRecordById&service=CSW&version=2.0.2&id=0e90e439-21d3-4019-88ef-a9e01c482e4c&outputschema=http%3A%2F%2Fgcmd.gsfc.nasa.gov%2FAboutus%2Fxml%2Fdif%2F&elementsetname=full
  title: Metadato (OGC)
- id: s5
  uri: https://geo.gob.bo/catalogue/csw?request=GetRecordById&service=CSW&version=2.0.2&id=0e90e439-21d3-4019-88ef-a9e01c482e4c&outputschema=http%3A%2F%2Fwww.opengis.net%2Fcat%2Fcsw%2F2.0.2&elementsetname=full
  title: Metadato (OGC)
- id: s6
  uri: https://geo.gob.bo/catalogue/csw?request=GetRecordById&service=CSW&version=2.0.2&id=0e90e439-21d3-4019-88ef-a9e01c482e4c&outputschema=urn%3Aoasis%3Anames%3Atc%3Aebxml-regrep%3Axsd%3Arim%3A3.0&elementsetname=full
  title: Metadato (OGC)
- id: s7
  uri: https://geo.gob.bo/catalogue/csw?request=GetRecordById&service=CSW&version=2.0.2&id=0e90e439-21d3-4019-88ef-a9e01c482e4c&outputschema=http%3A%2F%2Fwww.opengis.net%2Fcat%2Fcsw%2Fcsdgm&elementsetname=full
  title: Metadato (OGC)
- id: s8
  uri: https://geo.gob.bo/catalogue/csw?request=GetRecordById&service=CSW&version=2.0.2&id=0e90e439-21d3-4019-88ef-a9e01c482e4c&outputschema=http%3A%2F%2Fwww.isotc211.org%2F2005%2Fgmd&elementsetname=full
  title: Metadato (OGC)
x-odkn:
  contracts:
  - path: datapackage.yaml
    sha256: 5531cd2a85057e1fbf77b21fa64abc0ae1821d19043bdd9b7b70f6680d95e9fc
    standard: tableschema/datapackage
  distributions:
  - ref: https://geobolivia.presidencia.gob.bo/geoserver/wfs?service=WFS&version=1.1.0&request=GetFeature&typeName=geonode%3Aaerodromos&outputFormat=application%2Fjson&srsName=EPSG%3A4326
    media_type: application/geo+json
  - ref: https://geobolivia.presidencia.gob.bo/geoserver/wfs?service=WFS&version=1.1.0&request=GetFeature&typeName=geonode%3Aaerodromos&outputFormat=csv&srsName=EPSG%3A4326
    media_type: text/csv
  - ref: https://geobolivia.presidencia.gob.bo/geoserver/wfs?service=WFS&version=1.1.0&request=GetFeature&typeName=geonode%3Aaerodromos&outputFormat=shape-zip&srsName=EPSG%3A4326
    media_type: application/octet-stream
  - ref: https://geobolivia.presidencia.gob.bo/geoserver/wfs?service=WFS&version=1.1.0&request=GetFeature&typeName=geonode%3Aaerodromos&outputFormat=application%2Fvnd.google-earth.kml%2Bxml&srsName=EPSG%3A4326
    media_type: application/octet-stream
  - ref: https://geobolivia.presidencia.gob.bo/geoserver/wfs?service=WFS&version=1.1.0&request=GetFeature&typeName=geonode%3Aaerodromos&outputFormat=gml32&srsName=EPSG%3A4326
    media_type: application/octet-stream
  - ref: https://geobolivia.presidencia.gob.bo/geoserver/wms?service=WMS&version=1.1.1&request=GetMap&layers=geonode%3Aaerodromos&srs=EPSG%3A4326&bbox=-69.095556%2C-22.770556%2C-57.823889%2C-10.888889&width=1024&height=768&format=image%2Fpng&transparent=true
    media_type: application/octet-stream
  - ref: https://geobolivia.presidencia.gob.bo/geoserver/ows?service=WMS&version=1.3.0&request=GetLegendGraphic&format=image%2Fpng&width=20&height=20&layer=geonode%3Aaerodromos
    media_type: application/octet-stream
  coverage:
    temporal:
      start: '2013-01-01'
      end: '2013-12-31'
      accrual_periodicity: null
    spatial_bbox:
    - -69.095556
    - -22.770556
    - -57.823889
    - -10.888889
  relations:
  - predicate: dct:spatial
    ref: https://www.wikidata.org/wiki/Q750
  - predicate: skos:relatedMatch
    ref: https://www.wikidata.org/wiki/Q1172284
  - predicate: skos:relatedMatch
    ref: https://www.wikidata.org/wiki/Q483130
  - predicate: dct:conformsTo
    ref: https://datos.bo/bundles/ine-dpa/departamentos
x-datos-bo:
  dimensions:
  - ogc_fid
  - gml_id
  - nro
  - ciudad
  - nombre_aer
  - latitud
  - longitud
  - elevacion_
  - nro_pistas
  - designador
  - caracters
  - disponibil
  nature: geospatial
  spatial:
    bbox:
    - -69.095556
    - -22.770556
    - -57.823889
    - -10.888889
    crs: urn:ogc:def:crs:EPSG::4326
  extras:
    geoserver:
      layer_name: geonode:aerodromos
      workspace: geonode
      crs: urn:ogc:def:crs:EPSG::4326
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
      other_crs:
      - EPSG:3785
      - EPSG:3857
      - EPSG:900913
      - EPSG:32647
      - EPSG:32736
      - CRS:84
      styles:
      - geonode:aerodromos
      legend_url: https://geobolivia.presidencia.gob.bo/geoserver/ows?service=WMS&version=1.3.0&request=GetLegendGraphic&format=image%2Fpng&width=20&height=20&layer=geonode%3Aaerodromos
      metadata_urls:
      - https://geo.gob.bo/showmetadata/xsl/110
      - https://geo.gob.bo/catalogue/csw?request=GetRecordById&service=CSW&version=2.0.2&id=0e90e439-21d3-4019-88ef-a9e01c482e4c&outputschema=http%3A%2F%2Fwww.w3.org%2F2005%2FAtom&elementsetname=full
      - https://geo.gob.bo/catalogue/csw?request=GetRecordById&service=CSW&version=2.0.2&id=0e90e439-21d3-4019-88ef-a9e01c482e4c&outputschema=http%3A%2F%2Fgcmd.gsfc.nasa.gov%2FAboutus%2Fxml%2Fdif%2F&elementsetname=full
      - https://geo.gob.bo/catalogue/csw?request=GetRecordById&service=CSW&version=2.0.2&id=0e90e439-21d3-4019-88ef-a9e01c482e4c&outputschema=http%3A%2F%2Fwww.opengis.net%2Fcat%2Fcsw%2F2.0.2&elementsetname=full
      - https://geo.gob.bo/catalogue/csw?request=GetRecordById&service=CSW&version=2.0.2&id=0e90e439-21d3-4019-88ef-a9e01c482e4c&outputschema=urn%3Aoasis%3Anames%3Atc%3Aebxml-regrep%3Axsd%3Arim%3A3.0&elementsetname=full
      - https://geo.gob.bo/catalogue/csw?request=GetRecordById&service=CSW&version=2.0.2&id=0e90e439-21d3-4019-88ef-a9e01c482e4c&outputschema=http%3A%2F%2Fwww.opengis.net%2Fcat%2Fcsw%2Fcsdgm&elementsetname=full
      - https://geo.gob.bo/catalogue/csw?request=GetRecordById&service=CSW&version=2.0.2&id=0e90e439-21d3-4019-88ef-a9e01c482e4c&outputschema=http%3A%2F%2Fwww.isotc211.org%2F2005%2Fgmd&elementsetname=full
      wfs_url: https://geobolivia.presidencia.gob.bo/geoserver/wfs
      wms_url: https://geobolivia.presidencia.gob.bo/geoserver/wms
  attributions:
  - name: GeoBolivia
    role: publisher
    uri: https://geo.gob.bo
  - name: NAABOL (ex-AASANA)
    role: custodian
    uri: https://www.naabol.gob.bo
status: active
---

# AASANA :Mapa de aerodromos de Bolivia 2013

Capa geoespacial publicada en GeoServer (geonode:aerodromos).

## Metadatos Geoespaciales

- **Capa GeoServer:** `geonode:aerodromos`
- **Sistema de Referencia (CRS):** `urn:ogc:def:crs:EPSG::4326`
- **Protocolos OGC Activos:** `WFS, WMS`
- **Workspace:** `geonode`
- **Caja Envolvente (WGS84 `[minX, minY, maxX, maxY]`):** `[-69.095556, -22.770556, -57.823889, -10.888889]`
- **Leyenda WMS:** [https://geobolivia.presidencia.gob.bo/geoserver/ows?service=WMS&version=1.3.0&request=GetLegendGraphic&format=image%2Fpng&width=20&height=20&layer=geonode%3Aaerodromos](https://geobolivia.presidencia.gob.bo/geoserver/ows?service=WMS&version=1.3.0&request=GetLegendGraphic&format=image%2Fpng&width=20&height=20&layer=geonode%3Aaerodromos)

## Formatos y Descargas Disponibles

| Recurso | Formato | Tipo MIME | Enlace |
| :--- | :--- | :--- | :--- |
| `geonode_aerodromos_geojson` | `geojson` | `application/geo+json` | [Descargar / Consultar](https://geobolivia.presidencia.gob.bo/geoserver/wfs?service=WFS&version=1.1.0&request=GetFeature&typeName=geonode%3Aaerodromos&outputFormat=application%2Fjson&srsName=EPSG%3A4326) |
| `geonode_aerodromos_csv` | `csv` | `text/csv` | [Descargar / Consultar](https://geobolivia.presidencia.gob.bo/geoserver/wfs?service=WFS&version=1.1.0&request=GetFeature&typeName=geonode%3Aaerodromos&outputFormat=csv&srsName=EPSG%3A4326) |
| `geonode_aerodromos_shp` | `shp` | `application/zip` | [Descargar / Consultar](https://geobolivia.presidencia.gob.bo/geoserver/wfs?service=WFS&version=1.1.0&request=GetFeature&typeName=geonode%3Aaerodromos&outputFormat=shape-zip&srsName=EPSG%3A4326) |
| `geonode_aerodromos_kml` | `kml` | `application/vnd.google-earth.kml+xml` | [Descargar / Consultar](https://geobolivia.presidencia.gob.bo/geoserver/wfs?service=WFS&version=1.1.0&request=GetFeature&typeName=geonode%3Aaerodromos&outputFormat=application%2Fvnd.google-earth.kml%2Bxml&srsName=EPSG%3A4326) |
| `geonode_aerodromos_gml` | `gml` | `application/gml+xml` | [Descargar / Consultar](https://geobolivia.presidencia.gob.bo/geoserver/wfs?service=WFS&version=1.1.0&request=GetFeature&typeName=geonode%3Aaerodromos&outputFormat=gml32&srsName=EPSG%3A4326) |
| `geonode_aerodromos_wms_preview` | `png` | `image/png` | [Descargar / Consultar](https://geobolivia.presidencia.gob.bo/geoserver/wms?service=WMS&version=1.1.1&request=GetMap&layers=geonode%3Aaerodromos&srs=EPSG%3A4326&bbox=-69.095556%2C-22.770556%2C-57.823889%2C-10.888889&width=1024&height=768&format=image%2Fpng&transparent=true) |
| `geonode_aerodromos_wms_legend` | `png` | `image/png` | [Descargar / Consultar](https://geobolivia.presidencia.gob.bo/geoserver/ows?service=WMS&version=1.3.0&request=GetLegendGraphic&format=image%2Fpng&width=20&height=20&layer=geonode%3Aaerodromos) |

## Esquema de Atributos (`DescribeFeatureType`)

| Campo | Tipo Frictionless | Descripción |
| :--- | :--- | :--- |
| `ogc_fid` | `integer` | Atributo ogc_fid (tipo origen: int) |
| `gml_id` | `string` | Atributo gml_id (tipo origen: string) |
| `nro` | `integer` | Atributo nro (tipo origen: int) |
| `ciudad` | `string` | Atributo ciudad (tipo origen: string) |
| `nombre_aer` | `string` | Atributo nombre_aer (tipo origen: string) |
| `latitud` | `number` | Atributo latitud (tipo origen: number) |
| `longitud` | `number` | Atributo longitud (tipo origen: number) |
| `elevacion_` | `string` | Atributo elevacion_ (tipo origen: string) |
| `nro_pistas` | `integer` | Atributo nro_pistas (tipo origen: int) |
| `designador` | `string` | Atributo designador (tipo origen: string) |
| `caracters` | `string` | Atributo caracters (tipo origen: string) |
| `disponibil` | `string` | Atributo disponibil (tipo origen: string) |
| `tipo_aerod` | `string` | Atributo tipo_aerod (tipo origen: string) |
| `geometry` | `geojson` | Atributo geometry (tipo origen: Point) |

## Procedencia y Cosecha

- **Servicio GeoServer:** [https://geobolivia.presidencia.gob.bo/geoserver](https://geobolivia.presidencia.gob.bo/geoserver)
- **Cosechado por:** `okf run connectors/geoserver/read_geoserver.py`
