---
okf_version: '0.3'
title: Nodo Federado DataUMSA / SOCIEST (Catálogo CKAN)
description: Nodo universitario federado sobre CKAN 2.11 en catalogo-prueba.sociest.org con réplicas verificadas de datos públicos abiertos, acceso comunitario y fichas de acceso institucional gestionado.
x-odkn:
  did: did:web:catalogo-prueba.sociest.org
  base_uri: https://catalogo-prueba.sociest.org/odkn
  tlp_ceiling: TLP:GREEN
  prefixes:
    dct: http://purl.org/dc/terms/
    skos: http://www.w3.org/2004/02/skos/core#
    prov: http://www.w3.org/ns/prov#
    ine-dpa: https://datos.bo/bundles/ine-dpa/
    datos-gob-bo: https://datos.bo/bundles/datos-gob-bo/
---

# Nodo Federado DataUMSA / SOCIEST (Catálogo CKAN)

Nodo universitario CKAN 2.11 interoperable con la red de datos abiertos mediante su [extensión de federación CKAN](https://github.com/andres-chirinos/ckanext-odkn), desplegado en [catalogo-prueba.sociest.org](https://catalogo-prueba.sociest.org/) por la Sociedad Científica de Estudiantes de Estadística (SOCIEST — DataUMSA).

Incluye descubrimiento público automático, verificación de claves criptográficas Ed25519 y cinco réplicas de referencia que cubren desde datos públicos abiertos hasta fichas institucionales con acceso restringido:

- [Censo Nacional Agropecuario 2013 (Catálogo DataUMSA · Acceso público abierto)](censo_agropecuario_2013.md)
- [Réplica Departamentos INE DPA (Acceso público abierto)](mirror_dpa_l0.md)
- [Réplica Municipios INE DPA (Acceso comunitario)](mirror_municipios_l1.md)
- [Réplica Entidades Públicas de Bolivia (Acceso institucional bajo autorización)](mirror_gob_l2.md)
- [Réplica Indicadores Territoriales Sintéticos (Acceso restringido)](mirror_restricted_l3.md)

## Puntos de Servicio del Nodo Universitario

- **Descubrimiento público del catálogo:** [Manifiesto del nodo](https://catalogo-prueba.sociest.org/.well-known/odkn.json)
- **Estado y versión del servicio:** [Estado operativo](https://catalogo-prueba.sociest.org/odkn/v1/status)
- **Índice público de recursos:** [Índice de catálogo](https://catalogo-prueba.sociest.org/odkn/v1/catalog/index)
- **Claves públicas de firma digital Ed25519:** [Registro de claves públicas](https://catalogo-prueba.sociest.org/odkn/v1/keys/public.json)
- **Extensión de referencia para portales CKAN:** [Repositorio de extensión CKAN](https://github.com/andres-chirinos/ckanext-odkn)
