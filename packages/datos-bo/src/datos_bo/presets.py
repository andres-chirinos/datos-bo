"""Bolivia institutional trust presets and composable ODKNClient factory."""

from __future__ import annotations

from collections.abc import Mapping
from pathlib import Path

from odkn import (
    ROLE_BUNDLE_MAINTAINER,
    ROLE_CONCEPT_SIGNER,
    ROLE_GOVERNANCE_SIGNER,
    ROLE_OPS_SIGNER,
    NodeProviderOverride,
    NodeTrustConfig,
    ODKNClient,
    ProviderRegistry,
    VerificationProvider,
)

from .providers import (
    CIUDADANIA_DIGITAL_PROVIDER_ID,
    DATOS_BO_COMMUNITY_PROVIDER_ID,
    FIRMA_DIGITAL_PROVIDER_ID,
    CiudadaniaDigitalBOProvider,
    DatosBoCommunityProvider,
    FirmaDigitalBOProvider,
)

# Canonical institutional custodian subjects for Bolivian public bundles.
BOLIVIA_OFFICIAL_CUSTODIANS: dict[str, str] = {
    "ine-dpa": "CN=INE Bolivia,O=Instituto Nacional de Estadistica,C=BO",
    "censo-2024": "CN=INE Bolivia,O=Instituto Nacional de Estadistica,C=BO",
    "catalogo-ine": "CN=INE Bolivia,O=Instituto Nacional de Estadistica,C=BO",
    "indicadores-inflacion": "CN=INE Bolivia,O=Instituto Nacional de Estadistica,C=BO",
    "datos-gob-bo": "CN=AGETIC Bolivia,O=AGETIC,C=BO",
    "agetic-data": "CN=AGETIC Bolivia,O=AGETIC,C=BO",
    "tramites-bo": "CN=AGETIC Bolivia,O=AGETIC,C=BO",
    "bcb-semanal": "CN=BCB Bolivia,O=Banco Central de Bolivia,C=BO",
    "geobolivia-geoserver": "CN=GeoBolivia,O=Vicepresidencia del Estado,C=BO",
    "anh-dispatch-reports": "CN=ANH Bolivia,O=Agencia Nacional de Hidrocarburos,C=BO",
}


def bolivia_default_trust_config(
    *,
    adsib_ca_bundle: str | Path = "",
    agetic_jwks: str | Path = "",
    official_subjects: list[str] | None = None,
    ciudadania_subjects: list[str] | None = None,
    community_public_keys: list[str] | None = None,
    local_public_keys: list[str] | None = None,
    custodians: dict[str, str] | None = None,
) -> NodeTrustConfig:
    """Build a Bolivia NodeTrustConfig preset with institutional and community providers."""
    all_roles = [
        str(ROLE_CONCEPT_SIGNER),
        str(ROLE_BUNDLE_MAINTAINER),
        str(ROLE_OPS_SIGNER),
        str(ROLE_GOVERNANCE_SIGNER),
    ]
    providers: dict[str, NodeProviderOverride] = {
        "localpubkey": NodeProviderOverride(
            enabled=bool(local_public_keys),
            entity_type="individual",
            roles=list(all_roles),
            public_keys=list(local_public_keys or []),
        ),
        FIRMA_DIGITAL_PROVIDER_ID: NodeProviderOverride(
            enabled=bool(adsib_ca_bundle),
            entity_type="institution",
            roles=list(all_roles),
            allowed_subjects=list(official_subjects or sorted(set(BOLIVIA_OFFICIAL_CUSTODIANS.values()))),
            trust_provider_verified=False,
            config={"ca_bundle_path": str(adsib_ca_bundle)} if adsib_ca_bundle else {},
        ),
        CIUDADANIA_DIGITAL_PROVIDER_ID: NodeProviderOverride(
            enabled=bool(agetic_jwks),
            entity_type="individual",
            roles=[str(ROLE_CONCEPT_SIGNER), str(ROLE_OPS_SIGNER)],
            allowed_subjects=list(ciudadania_subjects or []),
            trust_provider_verified=False,
            config={"jwks_path": str(agetic_jwks)} if agetic_jwks else {},
        ),
        DATOS_BO_COMMUNITY_PROVIDER_ID: NodeProviderOverride(
            enabled=bool(community_public_keys),
            entity_type="individual",
            roles=list(all_roles),
            public_keys=list(community_public_keys or []),
            allowed_subjects=list(community_public_keys or []),
        ),
    }
    merged_custodians = dict(BOLIVIA_OFFICIAL_CUSTODIANS)
    if custodians:
        merged_custodians.update(custodians)
    return NodeTrustConfig(providers=providers, custodians=merged_custodians)


def bolivia_provider_registry(
    extra_providers: Mapping[str, VerificationProvider] | None = None,
) -> ProviderRegistry:
    """Create a ProviderRegistry pre-wired with Bolivia providers."""
    merged: dict[str, VerificationProvider] = {
        FIRMA_DIGITAL_PROVIDER_ID: FirmaDigitalBOProvider(),
        CIUDADANIA_DIGITAL_PROVIDER_ID: CiudadaniaDigitalBOProvider(),
        DATOS_BO_COMMUNITY_PROVIDER_ID: DatosBoCommunityProvider(),
    }
    if extra_providers:
        merged.update(extra_providers)
    return ProviderRegistry(providers=merged)


def create_bolivia_client(
    *,
    min_trust: str = "discovery",
    node_config: NodeTrustConfig | None = None,
    adsib_ca_bundle: str | Path = "",
    agetic_jwks: str | Path = "",
    official_subjects: list[str] | None = None,
    ciudadania_subjects: list[str] | None = None,
    community_public_keys: list[str] | None = None,
    local_public_keys: list[str] | None = None,
    state_dir: str | Path | None = None,
    allow_default_paths: bool = False,
) -> ODKNClient:
    """Composable factory returning an ODKNClient pre-configured with Bolivia presets."""
    cfg = node_config or bolivia_default_trust_config(
        adsib_ca_bundle=adsib_ca_bundle,
        agetic_jwks=agetic_jwks,
        official_subjects=official_subjects,
        ciudadania_subjects=ciudadania_subjects,
        community_public_keys=community_public_keys,
        local_public_keys=local_public_keys,
    )
    return ODKNClient(
        min_trust=min_trust,
        node_config=cfg,
        providers=bolivia_provider_registry(),
        state_dir=state_dir,
        allow_default_paths=allow_default_paths,
    )
