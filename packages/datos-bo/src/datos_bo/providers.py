"""Bolivia-specific VerificationProvider plugins registered via entry_points('odkn.providers')."""

from __future__ import annotations

import base64
import json
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from cryptography import x509
from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import ec, padding, rsa
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey
from odkn.okf import parse_timestamp
from odkn.providers import DSSE_MEDIA_TYPE, ProviderEvidence, VerificationContext, dsse_pae

FIRMA_DIGITAL_PROVIDER_ID = "firmadigital.bo"
CIUDADANIA_DIGITAL_PROVIDER_ID = "ciudadaniadigital.bo"
DATOS_BO_COMMUNITY_PROVIDER_ID = "datos-bo-community"
VC_JWT_MEDIA_TYPE = "application/vc+jwt"


def _b64url_decode(segment: str) -> bytes:
    rem = len(segment) % 4
    if rem:
        segment += "=" * (4 - rem)
    return base64.urlsafe_b64decode(segment.encode("ascii"))


def _verify_cert_signature(cert: x509.Certificate, data: bytes, signature: bytes) -> None:
    pub = cert.public_key()
    if isinstance(pub, Ed25519PublicKey):
        pub.verify(signature, data)
    elif isinstance(pub, rsa.RSAPublicKey):
        pub.verify(signature, data, padding.PKCS1v15(), hashes.SHA256())
    elif isinstance(pub, ec.EllipticCurvePublicKey):
        pub.verify(signature, data, ec.ECDSA(hashes.SHA256()))
    else:
        raise ValueError(f"unsupported X.509 public key type: {type(pub).__name__}")


def _verify_cert_issued_by_ca(leaf: x509.Certificate, ca_certs: list[x509.Certificate]) -> bool:
    for ca in ca_certs:
        if leaf.issuer != ca.subject:
            continue
        try:
            _verify_cert_signature(ca, leaf.tbs_certificate_bytes, leaf.signature)
            return True
        except Exception:
            continue
    return False


class FirmaDigitalBOProvider:
    """Offline X.509 DSSE provider for Firma Digital Bolivia (ADSIB PKI)."""

    provider_id: str = FIRMA_DIGITAL_PROVIDER_ID

    def can_verify(self, entry: dict[str, Any]) -> bool:
        return (
            entry.get("provider_id") == FIRMA_DIGITAL_PROVIDER_ID
            and entry.get("mediaType") == DSSE_MEDIA_TYPE
        )

    def verify(self, entry: dict[str, Any], ctx: VerificationContext) -> list[ProviderEvidence]:
        envelope = entry.get("envelope")
        if not isinstance(envelope, dict):
            return [ProviderEvidence(None, None, "invalid", None, "SIG_INVALID_CRYPTO", "missing DSSE envelope")]
        pt = str(envelope.get("payloadType") or "")
        b64_payload = str(envelope.get("payload") or "")
        sigs = envelope.get("signatures")
        if not pt or not b64_payload or not isinstance(sigs, list) or not sigs:
            return [ProviderEvidence(None, None, "invalid", None, "SIG_INVALID_CRYPTO", "incomplete DSSE envelope")]

        ca_bundle_path = ctx.config.get("ca_bundle_path")
        if not isinstance(ca_bundle_path, str) or not ca_bundle_path:
            return [
                ProviderEvidence(
                    None,
                    None,
                    "error",
                    None,
                    "SIG_INVALID_CRYPTO",
                    "firmadigital.bo requires provider config.ca_bundle_path",
                )
            ]
        try:
            ca_pem = Path(ca_bundle_path).read_bytes()
            ca_certs = x509.load_pem_x509_certificates(ca_pem)
        except Exception as exc:
            return [ProviderEvidence(None, None, "error", None, "SIG_INVALID_CRYPTO", f"failed loading CA bundle: {exc}")]

        try:
            payload_bytes = base64.b64decode(b64_payload, validate=True)
            stmt = json.loads(payload_bytes.decode("utf-8"))
        except Exception as exc:
            return [ProviderEvidence(None, None, "invalid", None, "SIG_INVALID_CRYPTO", f"invalid DSSE payload: {exc}")]
        if not isinstance(stmt, dict):
            return [ProviderEvidence(None, None, "invalid", None, "SIG_INVALID_CRYPTO", "DSSE payload must be JSON object")]

        pae = dsse_pae(pt, payload_bytes)
        evidences: list[ProviderEvidence] = []
        for sig_obj in sigs:
            if not isinstance(sig_obj, dict):
                evidences.append(ProviderEvidence(stmt, None, "invalid", None, "SIG_INVALID_CRYPTO", "invalid signature object"))
                continue
            cert_pem = sig_obj.get("cert_pem")
            if not isinstance(cert_pem, str) or not cert_pem.strip():
                evidences.append(ProviderEvidence(stmt, None, "invalid", None, "SIG_INVALID_CRYPTO", "missing X.509 cert_pem in signature"))
                continue
            try:
                leaf = x509.load_pem_x509_certificate(cert_pem.encode("utf-8"))
                sig_bytes = base64.b64decode(str(sig_obj.get("sig") or ""), validate=True)
            except Exception as exc:
                evidences.append(ProviderEvidence(stmt, None, "invalid", None, "SIG_INVALID_CRYPTO", f"invalid cert or signature: {exc}"))
                continue

            subject_dn = leaf.subject.rfc4514_string()
            not_before = leaf.not_valid_before_utc
            not_after = leaf.not_valid_after_utc

            if not _verify_cert_issued_by_ca(leaf, ca_certs):
                evidences.append(
                    ProviderEvidence(
                        stmt,
                        subject_dn,
                        "invalid",
                        not_after,
                        "SIG_INVALID_CRYPTO",
                        "X.509 leaf certificate not issued by configured ADSIB CA bundle",
                    )
                )
                continue

            if ctx.now < not_before:
                evidences.append(
                    ProviderEvidence(
                        stmt,
                        subject_dn,
                        "invalid",
                        not_after,
                        "SIG_INVALID_CRYPTO",
                        "X.509 certificate not yet valid at evaluation time",
                    )
                )
                continue

            try:
                _verify_cert_signature(leaf, pae, sig_bytes)
            except (InvalidSignature, ValueError) as exc:
                evidences.append(
                    ProviderEvidence(
                        stmt,
                        subject_dn,
                        "invalid",
                        not_after,
                        "SIG_INVALID_CRYPTO",
                        f"X.509 signature verification failed: {exc}",
                    )
                )
                continue

            evidences.append(
                ProviderEvidence(
                    statement=stmt,
                    subject_id=subject_dn,
                    raw_status="valid",
                    valid_until=not_after,
                )
            )

        return evidences


class CiudadaniaDigitalBOProvider:
    """Offline VC-JWT (EdDSA) verification provider for Ciudadanía Digital (AGETIC)."""

    provider_id: str = CIUDADANIA_DIGITAL_PROVIDER_ID

    def can_verify(self, entry: dict[str, Any]) -> bool:
        return (
            entry.get("provider_id") == CIUDADANIA_DIGITAL_PROVIDER_ID
            and entry.get("mediaType") == VC_JWT_MEDIA_TYPE
        )

    def verify(self, entry: dict[str, Any], ctx: VerificationContext) -> list[ProviderEvidence]:
        jwt_str = entry.get("jwt")
        if not isinstance(jwt_str, str) or jwt_str.count(".") != 2:
            return [ProviderEvidence(None, None, "invalid", None, "SIG_INVALID_CRYPTO", "invalid VC-JWT format")]

        jwks_path = ctx.config.get("jwks_path")
        if not isinstance(jwks_path, str) or not jwks_path:
            return [
                ProviderEvidence(
                    None,
                    None,
                    "error",
                    None,
                    "SIG_INVALID_CRYPTO",
                    "ciudadaniadigital.bo requires provider config.jwks_path",
                )
            ]
        try:
            jwks = json.loads(Path(jwks_path).read_text(encoding="utf-8"))
            keys = jwks.get("keys") if isinstance(jwks, dict) else []
        except Exception as exc:
            return [ProviderEvidence(None, None, "error", None, "SIG_INVALID_CRYPTO", f"failed loading JWKS: {exc}")]

        h_b64, p_b64, s_b64 = jwt_str.split(".")
        try:
            header = json.loads(_b64url_decode(h_b64).decode("utf-8"))
            payload = json.loads(_b64url_decode(p_b64).decode("utf-8"))
            sig_bytes = _b64url_decode(s_b64)
        except Exception as exc:
            return [ProviderEvidence(None, None, "invalid", None, "SIG_INVALID_CRYPTO", f"malformed JWT: {exc}")]

        if header.get("alg") != "EdDSA":
            return [ProviderEvidence(None, None, "invalid", None, "SIG_INVALID_CRYPTO", f"unsupported JWT alg {header.get('alg')!r}")]

        kid = header.get("kid")
        signing_input = f"{h_b64}.{p_b64}".encode("ascii")
        verified = False
        for jwk in keys or []:
            if not isinstance(jwk, dict) or jwk.get("kty") != "OKP" or jwk.get("crv") != "Ed25519":
                continue
            if kid and jwk.get("kid") and jwk.get("kid") != kid:
                continue
            try:
                pub = Ed25519PublicKey.from_public_bytes(_b64url_decode(str(jwk["x"])))
                pub.verify(sig_bytes, signing_input)
                verified = True
                break
            except Exception:
                continue

        if not verified:
            return [ProviderEvidence(None, None, "invalid", None, "SIG_INVALID_CRYPTO", "VC-JWT signature verification failed")]

        sub = str(payload.get("sub") or "")
        stmt = payload.get("vc") if isinstance(payload.get("vc"), dict) else payload
        exp_val = payload.get("exp")
        valid_until: datetime | None = None
        if isinstance(exp_val, (int, float)):
            valid_until = datetime.fromtimestamp(exp_val, tz=UTC)
        elif isinstance(exp_val, str):
            valid_until = parse_timestamp(exp_val)

        return [
            ProviderEvidence(
                statement=stmt if isinstance(stmt, dict) else None,
                subject_id=sub or None,
                raw_status="valid",
                valid_until=valid_until,
            )
        ]


class DatosBoCommunityProvider:
    """Offline Ed25519 DSSE provider for Datos Bolivia community curators."""

    provider_id: str = DATOS_BO_COMMUNITY_PROVIDER_ID

    def can_verify(self, entry: dict[str, Any]) -> bool:
        return (
            entry.get("provider_id") == DATOS_BO_COMMUNITY_PROVIDER_ID
            and entry.get("mediaType") == DSSE_MEDIA_TYPE
        )

    def verify(self, entry: dict[str, Any], ctx: VerificationContext) -> list[ProviderEvidence]:
        envelope = entry.get("envelope")
        if not isinstance(envelope, dict):
            return [ProviderEvidence(None, None, "invalid", None, "SIG_INVALID_CRYPTO", "missing DSSE envelope")]
        pt = str(envelope.get("payloadType") or "")
        b64_payload = str(envelope.get("payload") or "")
        sigs = envelope.get("signatures")
        if not pt or not b64_payload or not isinstance(sigs, list) or not sigs:
            return [ProviderEvidence(None, None, "invalid", None, "SIG_INVALID_CRYPTO", "incomplete DSSE envelope")]

        try:
            payload_bytes = base64.b64decode(b64_payload, validate=True)
            stmt = json.loads(payload_bytes.decode("utf-8"))
        except Exception as exc:
            return [ProviderEvidence(None, None, "invalid", None, "SIG_INVALID_CRYPTO", f"invalid DSSE payload: {exc}")]

        pae = dsse_pae(pt, payload_bytes)
        predicate = stmt.get("predicate") if isinstance(stmt, dict) and isinstance(stmt.get("predicate"), dict) else {}
        valid_until = parse_timestamp(predicate.get("expires_at"))

        evidences: list[ProviderEvidence] = []
        for sig_obj in sigs:
            key_id = str(sig_obj.get("keyid") or "")
            try:
                sig_bytes = base64.b64decode(str(sig_obj.get("sig") or ""), validate=True)
            except Exception as exc:
                evidences.append(ProviderEvidence(stmt, None, "invalid", valid_until, "SIG_INVALID_CRYPTO", str(exc)))
                continue

            matched = ""
            for k in ctx.provider_config.public_keys:
                if not k.startswith("ed25519:"):
                    continue
                try:
                    pub = Ed25519PublicKey.from_public_bytes(bytes.fromhex(k[len("ed25519:") :]))
                    pub.verify(sig_bytes, pae)
                    matched = k
                    break
                except (ValueError, InvalidSignature):
                    continue

            if not matched:
                evidences.append(
                    ProviderEvidence(
                        stmt,
                        None,
                        "invalid",
                        valid_until,
                        "SIG_INVALID_CRYPTO",
                        f"community Ed25519 verification failed for keyid {key_id!r}",
                    )
                )
            else:
                evidences.append(ProviderEvidence(stmt, matched, "valid", valid_until))

        return evidences
