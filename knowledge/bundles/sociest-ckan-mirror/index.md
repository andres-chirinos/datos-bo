---
okf_version: '0.3'
title: Nodo Federado DataUMSA / SOCIEST (CKAN-ODKN)
description: Nodo federado CKAN 2.11 + ckanext-odkn en catalogo-prueba.sociest.org con réplicas de prueba en niveles Dataspace L0, L1, L2 y L3.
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

# Nodo Federado DataUMSA / SOCIEST (CKAN-ODKN)

Nodo CKAN 2.11 compatible con el estándar **ODKN v0.3** mediante [`ckanext-odkn`](https://github.com/andres-chirinos/ckanext-odkn), desplegado en [catalogo-prueba.sociest.org](https://catalogo-prueba.sociest.org/) por la Sociedad Científica de Estudiantes de Estadística (SOCIEST — DataUMSA).

Incluye descubrimiento estándar (`/.well-known/odkn.json`), verificación de claves públicas Ed25519 (`/odkn/v1/keys/public.json`) y cuatro réplicas de referencia que cubren **todos los niveles de acceso Dataspace y FIRST TLP 2.0**:

- [Censo Nacional Agropecuario 2013 (CKAN DataUMSA · L0)](censo_agropecuario_2013.md)
- [Mirror Departamentos INE DPA (L0 · TLP:CLEAR · Público)](mirror_dpa_l0.md)
- [Mirror Municipios INE DPA (L1 · TLP:GREEN · Comunidad)](mirror_municipios_l1.md)
- [Mirror Entidades Públicas de Bolivia (L2 · TLP:AMBER · Privado Organización)](mirror_gob_l2.md)
- [Mirror Indicadores Territoriales Sintéticos (L3 · TLP:AMBER+STRICT · Restringido)](mirror_restricted_l3.md)

## Endpoints ODKN del Nodo

- **Descubrimiento ODKN:** [`/.well-known/odkn.json`](https://catalogo-prueba.sociest.org/.well-known/odkn.json)
- **Estado y versión SDK:** [`/odkn/v1/status`](https://catalogo-prueba.sociest.org/odkn/v1/status)
- **Índice de catálogo:** [`/odkn/v1/catalog/index`](https://catalogo-prueba.sociest.org/odkn/v1/catalog/index)
- **Claves públicas DSSE Ed25519:** [`/odkn/v1/keys/public.json`](https://catalogo-prueba.sociest.org/odkn/v1/keys/public.json)
- **Extensión de referencia:** [`ckanext-odkn`](https://github.com/andres-chirinos/ckanext-odkn)
