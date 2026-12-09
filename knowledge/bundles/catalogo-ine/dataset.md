---
type: Dataset
title: Catálogo e Inventario Estadístico del INE Bolivia
tags:
- TLP:CLEAR
- estadistica
- catalogo
- ine
- publicaciones
- bolivia
x-odkn:
  contracts:
  - path: datapackage.yaml
    sha256: 1058626843b29f13ae11aa3035e7657c12ced70f26592c224cbd7c6594fb049b
    standard: tableschema/datapackage
  distributions:
  - ref: https://raw.githubusercontent.com/mauforonda/catalogo-ine/master/catalogo.csv
    media_type: text/csv
  lineage:
  - relation: prov:wasDerivedFrom
    ref: https://github.com/mauforonda/catalogo-ine
  coverage:
    temporal:
      start: '2010-01-01'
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
x-datos-bo:
  dimensions:
  - pagina
  - tipo
  - disponible
  attributions:
  - name: INE
    role: publisher
    uri: https://www.ine.gob.bo
  - name: Mauricio Foronda
    role: curator
    uri: https://github.com/mauforonda
status: active
description: Inventario estructurado de publicaciones, boletines estadísticos y cuadros
  sectoriales del Instituto Nacional de Estadística (INE).
---

# Catálogo e Inventario Estadístico del INE Bolivia

Inventario centralizado de todas las publicaciones periódicas, boletines sectoriales, balances de comercio exterior y cuadros estadísticos mantenidos por el Instituto Nacional de Estadística (INE).

## Contexto y Preservación Digital

El Instituto Nacional de Estadística (INE), como órgano rector del Sistema Nacional de Información Estadística (SNIE) bajo la Ley N° 1405, genera y difunde la producción cuantitativa oficial del Estado boliviano (cuentas nacionales, comercio exterior, demografía, empleo y censos).

Históricamente, gran parte de este acervo se ha publicado disperso en formatos propietarios (planillas XLS, reportes PDF o servidores temporales), lo que dificulta la indexación y trazabilidad a largo plazo. Este inventario sistematiza miles de recursos publicados, catalogando su temática, peso en kilobytes, formato y estado de disponibilidad en línea.



## Relevancia para la Soberanía de Datos

- **Auditoría de Enlaces Rotos:** Detección sistemática de documentos estadísticos que desaparecen o cambian de ruta tras rediseños institucionales.
- **Transición a Datos Abiertos:** Evaluación de qué porcentaje del acervo se encuentra en formatos legibles por máquina (CSV/Parquet) versus formatos estáticos.
- **Acceso Soberano para Agentes:** Permite a modelos de lenguaje y sistemas analíticos consultar metadatos del INE sin depender de navegadores web lentos o interfaces con captcha.
## Fuentes y Referencias Oficiales

- **Institución fuente:** [Instituto Nacional de Estadística (INE)](https://www.ine.gob.bo)
- **Curación y repositorio de datos:** [Mauricio Foronda — catalogo-ine](https://github.com/mauforonda/catalogo-ine)
