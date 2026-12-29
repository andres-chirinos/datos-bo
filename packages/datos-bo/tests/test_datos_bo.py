"""Tests for datos-bo providers, presets, simple 1-2 line catalog API, semantic joins, and CLI."""

from __future__ import annotations

import base64
import builtins
import io
import json
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any
from unittest.mock import patch

import pytest
from click.testing import CliRunner
from cryptography import x509
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat
from cryptography.x509.oid import NameOID
from odkn.attestation import (
    IN_TOTO_PAYLOAD_TYPE,
    IN_TOTO_STATEMENT_TYPE,
    ODKN_PREDICATE_TYPE,
    ed25519_key_id,
    sha256_hex,
)
from odkn.domain.memory_bundle import MemoryBundle
from odkn.providers import DSSE_MEDIA_TYPE, VerificationContext, dsse_pae

import datos_bo
from datos_bo import (
    CIUDADANIA_DIGITAL_PROVIDER_ID,
    DATOS_BO_COMMUNITY_PROVIDER_ID,
    DEFAULT_CATALOG_URL,
    FIRMA_DIGITAL_PROVIDER_ID,
    bolivia_default_trust_config,
    create_bolivia_client,
    open_datos_bo_catalog,
)
from datos_bo.cli import main as datos_bo_cli

REPO_ROOT = Path(__file__).resolve().parents[3]
COMPILED_CATALOG_DIR = REPO_ROOT / "web" / "public"


class _FakeHttpResponse:
    def __init__(self, body: bytes, content_type: str = "text/csv; charset=utf-8") -> None:
        self._buf = io.BytesIO(body)
        self.headers = {"Content-Type": content_type}

    def read(self, size: int = -1) -> bytes:
        return self._buf.read(size)

    def __enter__(self) -> _FakeHttpResponse:
        return self

    def __exit__(self, *_args: Any) -> None:
        return None


def _make_x509_ca_and_leaf(now: datetime, subject_cn: str, subject_org: str):
    ca_key = Ed25519PrivateKey.generate()
    ca_name = x509.Name(
        [
            x509.NameAttribute(NameOID.COUNTRY_NAME, "BO"),
            x509.NameAttribute(NameOID.ORGANIZATION_NAME, "ADSIB"),
            x509.NameAttribute(NameOID.COMMON_NAME, "ADSIB Root CA Test"),
        ]
    )
    ca_cert = (
        x509.CertificateBuilder()
        .subject_name(ca_name)
        .issuer_name(ca_name)
        .public_key(ca_key.public_key())
        .serial_number(x509.random_serial_number())
        .not_valid_before(now - timedelta(days=365))
        .not_valid_after(now + timedelta(days=3650))
        .add_extension(x509.BasicConstraints(ca=True, path_length=None), critical=True)
        .sign(ca_key, None)
    )

    leaf_key = Ed25519PrivateKey.generate()
    leaf_name = x509.Name(
        [
            x509.NameAttribute(NameOID.COUNTRY_NAME, "BO"),
            x509.NameAttribute(NameOID.ORGANIZATION_NAME, subject_org),
            x509.NameAttribute(NameOID.COMMON_NAME, subject_cn),
        ]
    )
    leaf_cert = (
        x509.CertificateBuilder()
        .subject_name(leaf_name)
        .issuer_name(ca_name)
        .public_key(leaf_key.public_key())
        .serial_number(x509.random_serial_number())
        .not_valid_before(now - timedelta(days=1))
        .not_valid_after(now + timedelta(days=90))
        .sign(ca_key, None)
    )
    return ca_cert, leaf_key, leaf_cert


def test_bolivia_presets_and_providers(tmp_path: Path) -> None:
    now = datetime(2026, 12, 8, 0, 0, 0, tzinfo=UTC)
    ca_cert, ine_key, ine_cert = _make_x509_ca_and_leaf(
        now, "INE Bolivia", "Instituto Nacional de Estadistica"
    )
    ca_path = tmp_path / "adsib_ca.pem"
    ca_path.write_bytes(ca_cert.public_bytes(Encoding.PEM))

    comm_key = Ed25519PrivateKey.generate()
    comm_pub_hex = comm_key.public_key().public_bytes(Encoding.Raw, PublicFormat.Raw).hex()
    comm_id = f"ed25519:{comm_pub_hex}"

    cfg = bolivia_default_trust_config(adsib_ca_bundle=ca_path, community_public_keys=[comm_id])
    assert cfg.providers[FIRMA_DIGITAL_PROVIDER_ID].enabled is True
    assert cfg.providers[DATOS_BO_COMMUNITY_PROVIDER_ID].enabled is True
    assert cfg.providers[CIUDADANIA_DIGITAL_PROVIDER_ID].enabled is False
    assert "ine-dpa" in cfg.custodians

    stmt = {
        "_type": IN_TOTO_STATEMENT_TYPE,
        "subject": [{"name": "dataset.md", "digest": {"sha256": sha256_hex(b"ok")}}],
        "predicateType": ODKN_PREDICATE_TYPE,
        "predicate": {"concept_id": "dataset", "role": "concept_signer"},
    }
    payload_bytes = json.dumps(stmt, sort_keys=True).encode("utf-8")
    pae = dsse_pae(IN_TOTO_PAYLOAD_TYPE, payload_bytes)
    sig_b64 = base64.b64encode(ine_key.sign(pae)).decode("ascii")
    entry = {
        "provider_id": FIRMA_DIGITAL_PROVIDER_ID,
        "mediaType": DSSE_MEDIA_TYPE,
        "envelope": {
            "payloadType": IN_TOTO_PAYLOAD_TYPE,
            "payload": base64.b64encode(payload_bytes).decode("ascii"),
            "signatures": [
                {
                    "keyid": ed25519_key_id(ine_key),
                    "sig": sig_b64,
                    "cert_pem": ine_cert.public_bytes(Encoding.PEM).decode("ascii"),
                }
            ],
        },
    }

    client = create_bolivia_client(adsib_ca_bundle=ca_path)
    assert client.providers is not None
    prov = client.providers.resolve(FIRMA_DIGITAL_PROVIDER_ID, cfg)
    assert prov is not None and prov.can_verify(entry)

    ctx = VerificationContext(
        now=now,
        node_config=cfg,
        provider_config=cfg.providers[FIRMA_DIGITAL_PROVIDER_ID],
        bundle=MemoryBundle({}),
        config=cfg.providers[FIRMA_DIGITAL_PROVIDER_ID].config,
    )
    ev = prov.verify(entry, ctx)
    assert len(ev) == 1 and ev[0].raw_status == "valid"
    assert "INE Bolivia" in (ev[0].subject_id or "")


def test_datos_bo_catalog_client_and_top_level_facade() -> None:
    assert DEFAULT_CATALOG_URL.startswith("https://")
    if not (COMPILED_CATALOG_DIR / "catalog_manifest.json").is_file():
        pytest.skip("compiled catalog not present in web/public")

    datos_bo.configure(COMPILED_CATALOG_DIR)
    cat = open_datos_bo_catalog()
    m = cat.manifest()
    assert m["catalog_format_version"] == "1.0.0"

    expected_bundles = 26
    fed_path = COMPILED_CATALOG_DIR / "federation_status.json"
    fed_status = json.loads(fed_path.read_text(encoding="utf-8")) if fed_path.is_file() else {}
    if fed_status:
        expected_bundles = len(fed_status.get("local_bundles") or []) + (
            0 if fed_status.get("local_only") else len(fed_status.get("active_external") or [])
        )
    assert expected_bundles >= 26
    assert len(datos_bo.bundles()) == expected_bundles
    assert any(b["bundle_slug"] == "ine-dpa" for b in datos_bo.bundles())
    assert any(b["bundle_slug"] == "catalogo-prueba-sociest-org" for b in datos_bo.bundles())
    assert any(b["bundle_slug"] == "sismos" for b in datos_bo.bundles())
    if fed_status and not fed_status.get("local_only"):
        for ext_slug in (
            "obscd",
            "inmobiliaria-bo",
            "snis",
            "ine-data",
            "bo-comex",
            "bo-combustible",
            "geodatos",
            "datos-abiertos-lapaz",
            "ciencia",
            "bcb-data",
            "seprec-data",
            "obs-organo-judicial",
        ):
            assert any(b["bundle_slug"] == ext_slug for b in datos_bo.bundles())
    assert len(datos_bo.views()) >= 3

    # 1-line load on local hashed CSV (ine-dpa:departamentos)
    deps = datos_bo.load("ine-dpa:departamentos")
    assert len(deps) == 9
    assert deps[0]["codigo_ine"] == "01"
    assert isinstance(deps[0]["poblacion_2024"], int)

    # Filtering and limit + preview()
    lpz = datos_bo.load("ine-dpa:departamentos", filters={"sigla": "LPZ"}, limit=1)
    assert len(lpz) == 1 and lpz[0]["departamento"] == "La Paz"
    prev3 = datos_bo.preview("ine-dpa:departamentos", limit=3)
    assert len(prev3) == 3 and prev3[0]["codigo_ine"] == "01"

    # Spanish diacritic-insensitive search via top-level facade
    hits = datos_bo.search("inflacion", entity_type="Dataset")
    assert any(h.get("node_key") == "indicadores-inflacion:dataset" for h in hits)

    # Alias variables(classification=...)
    dpa_vars = datos_bo.variables(classification="ine-dpa:departamentos")
    assert len(dpa_vars) >= 5
    assert any(v["owner_node_key"] == "ine-dpa:departamentos" for v in dpa_vars)

    # Bundle-slug shorthand resolution ("bcb-semanal" -> "bcb-semanal:dataset")
    info = datos_bo.get("bcb-semanal")
    assert info["node_key"] == "bcb-semanal:dataset"
    assert len(info["distributions"]) >= 1


def test_load_fail_closed_guards_and_remote_fallbacks(tmp_path: Path) -> None:
    if not (COMPILED_CATALOG_DIR / "catalog_manifest.json").is_file():
        pytest.skip("compiled catalog not present in web/public")

    cat = open_datos_bo_catalog(COMPILED_CATALOG_DIR)

    # 1. Fail-closed on L2/L3 NON_PUBLIC node
    restricted_node = {
        "node_key": "fake:restricted",
        "bundle_slug": "fake",
        "access_tier_hint": "L2",
        "access_rights": "NON_PUBLIC",
    }
    with patch.object(cat, "resolve_node", return_value=restricted_node):
        with pytest.raises(PermissionError, match="descubrimiento"):
            cat.load("fake:restricted")

    # 2. Fail-closed on .zip remote distribution (direct, query-string, and PK magic bytes)
    with patch.object(
        cat,
        "resolve_distribution",
        return_value={"ref": "https://example.org/archivo.zip?dl=1", "media_type": "application/octet-stream"},
    ):
        with pytest.raises(ValueError, match=r"\.zip"):
            cat.load("bcb-semanal")

    zip_magic_resp = _FakeHttpResponse(b"PK\x03\x04fakezip", "application/octet-stream")
    with patch("datos_bo.catalog._open_public_url", return_value=zip_magic_resp):
        with pytest.raises(ValueError, match=r"\.zip"):
            cat.load("bcb-semanal")

    # 2b. Remote download SHA-256 verification fail-closed
    with (
        patch.object(
            cat,
            "resolve_distribution",
            return_value={
                "ref": "https://example.org/data.csv",
                "media_type": "text/csv",
                "sha256": "f" * 64,
            },
        ),
        patch("datos_bo.catalog._open_public_url", return_value=_FakeHttpResponse(b"a,b\n1,2\n")),
    ):
        with pytest.raises(ValueError, match="SHA-256 mismatch"):
            cat.load("bcb-semanal")

    # 2c. Unknown pack path rejected when verify_hashes=True
    with pytest.raises(ValueError, match="no declarado"):
        cat._load_pack("docs", "packs/nonexistent-999.json")

    # 2d. _load_crosswalk_rows MUST NOT swallow SHA-256 ValueError
    with patch.object(cat, "load", side_effect=ValueError("SHA-256 mismatch")):
        with pytest.raises(ValueError, match="SHA-256 mismatch"):
            cat._load_crosswalk_rows("ine-dpa:crosswalks/nombres_a_ine")

    # 2e. configure(source=None, ...) preserves timeout & verify_hashes kwargs
    cfg_client = datos_bo.configure(verify_hashes=False, timeout=5.0)
    assert cfg_client.verify_hashes is False
    assert cfg_client.timeout == 5.0
    datos_bo.configure(COMPILED_CATALOG_DIR)

    # 3. Fail-closed on HTML/Kaggle login wall
    html_resp = _FakeHttpResponse(b"<!DOCTYPE html><html><body>Login required</body></html>", "text/html")
    with patch("datos_bo.catalog._open_public_url", return_value=html_resp):
        with pytest.raises(ValueError, match="HTML"):
            cat.load("bcb-semanal")

    # 4. Actionable ImportError on .parquet when duckdb/polars/pandas absent
    orig_import = builtins.__import__

    def _block_optional(name: str, *args: Any, **kwargs: Any) -> Any:
        if name in ("duckdb", "polars", "pandas"):
            raise ImportError(f"blocked {name}")
        return orig_import(name, *args, **kwargs)

    parquet_resp = _FakeHttpResponse(b"PAR1fake", "application/vnd.apache.parquet")
    with (
        patch.object(
            cat,
            "resolve_distribution",
            return_value={"ref": "https://example.org/data.parquet", "media_type": "application/parquet"},
        ),
        patch("datos_bo.catalog._open_public_url", return_value=parquet_resp),
        patch("builtins.__import__", side_effect=_block_optional),
    ):
        with pytest.raises(ImportError, match=r'datos-bo\[duckdb\]'):
            cat.load("elecciones-bolivia")

    # 5. Actionable ImportError when as_df=True and pandas not installed
    with patch("builtins.__import__", side_effect=_block_optional):
        with pytest.raises(ImportError, match=r'datos-bo\[pandas\]'):
            cat.load("ine-dpa:departamentos", as_df=True)

    # 6. Local CSV SHA-256 mismatch fail-closed
    bad_dist = {"path": "departamentos.csv", "media_type": "text/csv", "sha256": "0" * 64}
    with patch.object(cat, "resolve_distribution", return_value=bad_dist):
        with pytest.raises(ValueError, match="SHA-256 mismatch"):
            cat.load("ine-dpa:departamentos")

    # 7. Remote HTTPS user without local knowledge/bundles: non-truncated preview_pack works, truncated blocks
    with patch.object(cat, "_local_bundles_root", return_value=None):
        remote_deps = cat.load("ine-dpa:departamentos")
        assert len(remote_deps) == 9
        truncated_prev = {
            "columns": [{"name": "codigo_ine", "logical_type": "string"}],
            "rows": [["01"]],
            "rows_sampled": 1,
            "truncated": True,
        }
        with patch.object(cat, "get_preview", return_value=truncated_prev):
            with pytest.raises(ValueError, match="muestra truncada"):
                cat.load("ine-dpa:departamentos")
            prev_rows = cat.load("ine-dpa:departamentos", preview=True)
            assert prev_rows == [{"codigo_ine": "01"}]


def test_semantic_joins_strict_crosswalk_and_negative_guards() -> None:
    if not (COMPILED_CATALOG_DIR / "catalog_manifest.json").is_file():
        pytest.skip("compiled catalog not present in web/public")

    datos_bo.configure(COMPILED_CATALOG_DIR)

    # 1. joinable() discovers exact, crosswalk, and close_match_requires_opt_in peers
    peers = datos_bo.joinable("ine-dpa:departamentos")
    by_target = {p["target_node_key"]: p for p in peers}

    assert by_target["financial-entities:dataset"]["mode"] == "exact"
    assert by_target["financial-entities:dataset"]["strict_allowed"] is True

    assert by_target["delitos-fiscalia:dataset"]["mode"] == "crosswalk"
    assert by_target["delitos-fiscalia:dataset"]["strict_allowed"] is True
    assert by_target["delitos-fiscalia:dataset"]["crosswalk_node_key"] == "ine-dpa:crosswalks/nombres_a_ine"

    # oil-stations uses verified 1..9 INE integer codes (exactMatch)
    assert by_target["oil-stations:dataset"]["mode"] == "exact"
    assert by_target["oil-stations:dataset"]["strict_allowed"] is True
    assert by_target["oil-stations:dataset"]["crosswalk_node_key"] is None

    # [P0] Integer closeMatch datasets MUST NOT bind to string-name crosswalk nombres_a_ine!
    cat_guard = open_datos_bo_catalog(COMPILED_CATALOG_DIR)
    assert cat_guard._find_eligible_crosswalk("ine-dpa:departamentos", "integer") is None
    orig_pred = cat_guard._predicate_for_variable
    oil_close = lambda vnk, ck: (  # noqa: E731
        "skos:closeMatch" if vnk and "oil-stations" in vnk else orig_pred(vnk, ck)
    )
    with patch.object(cat_guard, "_predicate_for_variable", side_effect=oil_close):
        guarded_peers = {p["target_node_key"]: p for p in cat_guard.joinable("ine-dpa:departamentos")}
        assert guarded_peers["oil-stations:dataset"]["mode"] == "close_match_requires_opt_in"
        assert guarded_peers["oil-stations:dataset"]["strict_allowed"] is False
        assert guarded_peers["oil-stations:dataset"]["crosswalk_node_key"] is None

    # universities-institutes also exposes textual DEPARTAMENTO -> upgraded to verified crosswalk
    assert by_target["universities-institutes:dataset"]["mode"] == "crosswalk"
    assert by_target["universities-institutes:dataset"]["strict_allowed"] is True
    assert (
        by_target["universities-institutes:dataset"]["crosswalk_node_key"]
        == "ine-dpa:crosswalks/nombres_a_ine"
    )

    # 2. join_sql() 1-hop exact + 2-hop crosswalk (inner & left) with -- source: & DOUBLE-safe LPAD
    exact_sql = datos_bo.join_sql("financial-entities", "ine-dpa:departamentos", on="ine-dpa:departamentos")
    assert exact_sql.startswith("-- source: financial-entities:dataset")
    assert 'LPAD(CAST(COALESCE(TRY_CAST(a."cod_departamento" AS BIGINT), a."cod_departamento") AS VARCHAR), 2, \'0\')' in exact_sql
    assert "cw_left" not in exact_sql

    cw_sql = datos_bo.join_sql("delitos-fiscalia", "ine-dpa:departamentos", on="ine-dpa:departamentos")
    assert 'JOIN "cw_left" cw_left ON UPPER(TRIM(CAST(a."hecho_departamento" AS VARCHAR))) = UPPER(TRIM(CAST(cw_left.source_code AS VARCHAR)))' in cw_sql
    assert 'FROM "delitos_fiscalia" a' in cw_sql

    cw_left_sql = datos_bo.join_sql(
        "delitos-fiscalia", "ine-dpa:departamentos", on="ine-dpa:departamentos", how="left"
    )
    assert 'LEFT JOIN "cw_left" cw_left' in cw_left_sql

    # 3. Strict mode MUST block integer closeMatch datasets even with nombres_a_ine published
    with patch.object(cat_guard, "_predicate_for_variable", side_effect=oil_close):
        with pytest.raises(ValueError, match="Cruce estricto bloqueado"):
            cat_guard.join("oil-stations", "ine-dpa:departamentos", on="ine-dpa:departamentos")

    # universities-institutes now resolves via textual DEPARTAMENTO + verified crosswalk
    uni_sql = datos_bo.join_sql("universities-institutes", "ine-dpa:departamentos", on="ine-dpa:departamentos")
    assert 'JOIN "cw_left" cw_left' in uni_sql
    assert '"DEPARTAMENTO"' in uni_sql

    # 4. Exact join execution with mocked remote CSV (integer cod_departamento -> '02'/'05' LPAD)
    fin_csv = b"entidad,cod_departamento,monto\nBanco A,2,100\nBanco B,5,250\n"
    with patch("datos_bo.catalog._open_public_url", return_value=_FakeHttpResponse(fin_csv)):
        joined_exact = datos_bo.join("financial-entities", "ine-dpa:departamentos", on="ine-dpa:departamentos")
    assert len(joined_exact) == 2
    assert {r["departamento"] for r in joined_exact} == {"La Paz", "Potosí"}

    # 5. Crosswalk 2-hop join: POTOSI and POTOSÍ must map cleanly WITHOUT duplicating rows, plus _right/_right_2 collision
    delitos_csv = (
        b"caso,hecho_departamento,departamento,departamento_right\n"
        b"1,POTOSI,orig_1,extra_1\n"
        b"2,Potos\xc3\xad,orig_2,extra_2\n"
        b"3,DESCONOCIDO,orig_3,extra_3\n"
    )
    with patch("datos_bo.catalog._open_public_url", return_value=_FakeHttpResponse(delitos_csv)):
        joined_inner = datos_bo.join("delitos-fiscalia", "ine-dpa:departamentos", on="ine-dpa:departamentos")
    assert len(joined_inner) == 2  # NO duplicate rows for POTOSI / POTOSÍ!
    assert all(r["codigo_ine"] == "05" for r in joined_inner)
    assert joined_inner[0]["departamento"] == "orig_1"
    assert joined_inner[0]["departamento_right"] == "extra_1"
    assert joined_inner[0]["departamento_right_2"] == "Potosí"

    # 5b. 2-sided Crosswalk join (delitos-fiscalia x anh-dispatch-reports): POTOSI x Potosí -> 1 row (no dup)
    anh_csv = b"despacho,departamento\nD1,Potos\xc3\xad\n"

    def _dual_urlopen(req: Any, **_kwargs: Any) -> _FakeHttpResponse:
        url = req.full_url if hasattr(req, "full_url") else str(req)
        if "anh" in url.lower() or "dispatch" in url.lower() or "hidrocarburos" in url.lower():
            return _FakeHttpResponse(anh_csv)
        return _FakeHttpResponse(delitos_csv)

    with patch("datos_bo.catalog._open_public_url", side_effect=_dual_urlopen):
        dual_joined = datos_bo.join("delitos-fiscalia", "anh-dispatch-reports", on="ine-dpa:departamentos")
    assert len(dual_joined) == 2  # caso 1 & caso 2 each match D1 once
    assert all(r["despacho"] == "D1" for r in dual_joined)

    # 5c. Restricted (L2/NON_PUBLIC) Crosswalk is skipped without crashing _find_eligible_crosswalk
    cat = open_datos_bo_catalog(COMPILED_CATALOG_DIR)
    orig_nodes = cat._load_table("catalog_nodes")
    patched_nodes = [
        {**n, "access_tier_hint": "L2", "access_rights": "NON_PUBLIC"}
        if n["node_key"] == "ine-dpa:crosswalks/nombres_a_ine"
        else n
        for n in orig_nodes
    ]
    with patch.object(
        cat,
        "_load_table",
        side_effect=lambda name: patched_nodes if name == "catalog_nodes" else open_datos_bo_catalog(COMPILED_CATALOG_DIR)._load_table(name),
    ):
        assert cat._find_eligible_crosswalk("ine-dpa:departamentos", "string") is None

    # 5d. sql() duplicate-column disambiguation, rel is None, and colliding alias guard
    class _FakeRel:
        def __init__(self, cols: list[str], rows: list[tuple[Any, ...]]) -> None:
            self.columns = cols
            self._rows = rows

        def fetchall(self) -> list[tuple[Any, ...]]:
            return self._rows

    class _FakeConn:
        def read_csv(self, path: str, header: bool = True) -> str:
            return path

        def register(self, name: str, rel: Any) -> None:
            return None

        def sql(self, query: str) -> Any:
            if query == "NO_RESULT":
                return None
            return _FakeRel(["id", "id"], [(1, 2)])

        def close(self) -> None:
            return None

    class _FakeDuck:
        @staticmethod
        def connect(_db: str) -> _FakeConn:
            return _FakeConn()

    with patch.dict("sys.modules", {"duckdb": _FakeDuck}):
        res_dup = datos_bo.sql("SELECT 1", tables={"a": "ine-dpa:departamentos"})
        assert res_dup == [{"id": 1, "id_2": 2}]
        assert datos_bo.sql("NO_RESULT", tables={"a": "ine-dpa:departamentos"}) == []
        with pytest.raises(ValueError, match="alias de tabla duplicado"):
            datos_bo.sql("SELECT 1", tables={"my-a": "ine-dpa:departamentos", "my_a": "ine-dpa:departamentos"})

    # Left join retains unmatched rows with None right columns
    with patch("datos_bo.catalog._open_public_url", return_value=_FakeHttpResponse(delitos_csv)):
        joined_left = datos_bo.join(
            "delitos-fiscalia", "ine-dpa:departamentos", on="ine-dpa:departamentos", how="left"
        )
    assert len(joined_left) == 3
    unmatched = [r for r in joined_left if r["caso"] == "3"][0]
    assert unmatched["codigo_ine"] is None

    # Invalid how / negative limit rejected
    with pytest.raises(ValueError, match="no soportado"):
        datos_bo.join("delitos-fiscalia", "ine-dpa:departamentos", on="ine-dpa:departamentos", how="outer")
    with pytest.raises(ValueError, match="limit debe ser >= 0"):
        datos_bo.join("delitos-fiscalia", "ine-dpa:departamentos", on="ine-dpa:departamentos", limit=-1)

    # Explicit opt-in allow_close_match=True allows approximate join on oil-stations
    oil_csv = b"estacion,id_departamento\nEst 1,2\n"
    with patch("datos_bo.catalog._open_public_url", return_value=_FakeHttpResponse(oil_csv)):
        approx = datos_bo.join(
            "oil-stations",
            "ine-dpa:departamentos",
            on="ine-dpa:departamentos",
            allow_close_match=True,
        )
    assert len(approx) == 1 and approx[0]["departamento"] == "La Paz"


def test_datos_bo_cli_catalog_and_validate() -> None:
    runner = CliRunner()

    res_preset = runner.invoke(datos_bo_cli, ["trust-preset"])
    assert res_preset.exit_code == 0
    assert "firmadigital.bo" in res_preset.output

    if (COMPILED_CATALOG_DIR / "catalog_manifest.json").is_file():
        res_info = runner.invoke(datos_bo_cli, ["catalog", "info", "--json"])
        assert res_info.exit_code == 0
        payload = json.loads(res_info.output)
        fed_path = COMPILED_CATALOG_DIR / "federation_status.json"
        fed_status = json.loads(fed_path.read_text(encoding="utf-8")) if fed_path.is_file() else {}
        expected_bundles = (
            len(fed_status.get("local_bundles") or [])
            + (0 if fed_status.get("local_only") else len(fed_status.get("active_external") or []))
            if fed_status
            else 26
        )
        assert expected_bundles >= 26
        assert payload["bundles"] == expected_bundles
        assert payload["concepts"] >= 80

        res_search = runner.invoke(datos_bo_cli, ["catalog", "search", "censo", "--type", "Dataset", "--json"])
        assert res_search.exit_code == 0
        hits = json.loads(res_search.output)
        assert any(h["node_key"] == "censo-2024:dataset" for h in hits)

        res_load = runner.invoke(datos_bo_cli, ["catalog", "load", "ine-dpa:departamentos", "--limit", "3", "--json"])
        assert res_load.exit_code == 0
        assert len(json.loads(res_load.output)) == 3

        res_joinable = runner.invoke(datos_bo_cli, ["catalog", "joinable", "ine-dpa:departamentos", "--json"])
        assert res_joinable.exit_code == 0
        peers = json.loads(res_joinable.output)
        assert any(p["target_node_key"] == "delitos-fiscalia:dataset" and p["mode"] == "crosswalk" for p in peers)

        res_join_sql = runner.invoke(
            datos_bo_cli,
            [
                "catalog",
                "join",
                "delitos-fiscalia",
                "ine-dpa:departamentos",
                "--on",
                "ine-dpa:departamentos",
                "--how",
                "left",
                "--sql-only",
            ],
        )
        assert res_join_sql.exit_code == 0
        assert 'LEFT JOIN "cw_left" cw_left' in res_join_sql.output

        res_vars = runner.invoke(datos_bo_cli, ["catalog", "variables", "--classified", "--json"])
        assert res_vars.exit_code == 0
        assert len(json.loads(res_vars.output)) >= 10

        # Ambiguous bundle slug in `catalog show` exits cleanly with ClickException (no traceback)
        res_ambig = runner.invoke(datos_bo_cli, ["catalog", "show", "ine-dpa"])
        assert res_ambig.exit_code != 0
        assert "referencia ambigua" in res_ambig.output

        res_views = runner.invoke(datos_bo_cli, ["catalog", "views", "--json"])
        assert res_views.exit_code == 0
        assert len(json.loads(res_views.output)) >= 3

        res_val = runner.invoke(datos_bo_cli, ["validate", str(REPO_ROOT / "knowledge" / "bundles" / "ine-dpa")])
        assert res_val.exit_code == 0


def test_ssrf_nat64_and_byte_cap_guards() -> None:
    from datos_bo.catalog import _assert_public_https_url, _is_safe_https_url

    blocked_urls = [
        "http://example.org/data.csv",
        "https://localhost/data.csv",
        "https://localhost./data.csv",
        "https://foo.localhost./data.csv",
        "https://internal.local./data.csv",
        "https://router.lan./data.csv",
        "https://127.0.0.1/data.csv",
        "https://127.0.0.1./data.csv",
        "https://169.254.169.254/latest/meta-data",
        "https://10.0.0.1/internal.csv",
        "https://[::ffff:127.0.0.1]/data.csv",
        "https://224.0.0.1/multicast.csv",
        "https://[64:ff9b::127.0.0.1]/nat64.csv",
        "https://2130706433/data.csv",
        "https://2852039166/latest/meta-data",
        "https://0x7f000001/data.csv",
        "https://0177.0.0.1/data.csv",
        "https://127.1/data.csv",
        "https://99999999999/data.csv",
        "https://[unclosed-ipv6/data.csv",
        "https://example.org:99999/data.csv",
        "https://example.org:0/data.csv",
        "https://example.org:abc/data.csv",
        "https://example.org:/data.csv",
        "https://./data.csv",
        "https://../data.csv",
        "https://.example.org/data.csv",
        "https://intranet/data.csv",
        "https://example.org/path with spaces.csv",
        "https://example.org/path\r\ninjected.csv",
        "https://example.org/path\ttab.csv",
        "https://user:pass@1.1.1.1/creds.csv",
        "javascript:alert(1)",
    ]
    with patch.dict("os.environ", {"HTTPS_PROXY": "http://proxy.example.org:8080"}):
        for bad in blocked_urls:
            assert _is_safe_https_url(bad) is False, f"Expected _is_safe_https_url False for {bad!r}"
            with pytest.raises(ValueError):
                _assert_public_https_url(bad)
            if not bad.startswith("http://"):
                with pytest.raises(ValueError):
                    _assert_public_https_url(bad, allow_proxy_dns=True)

    assert _assert_public_https_url("https://1.1.1.1/public.csv") == "https://1.1.1.1/public.csv"
    assert _is_safe_https_url("https://1.1.1.1/public.csv") is True
    assert _is_safe_https_url("https://[2606:4700:4700::1111]/public.csv") is True
    assert _is_safe_https_url("https://mcp-datos-bo.andreschirinos.com/mcp") is True
    assert _is_safe_https_url("https://mcp-datos-bo.andreschirinos.com./mcp") is True
    assert _is_safe_https_url("https://cafe.de/public.csv") is True
    assert _is_safe_https_url("https://user:pass@mcp-datos-bo.andreschirinos.com/mcp") is False
    assert _is_safe_https_url("http://mcp-datos-bo.andreschirinos.com/mcp") is False

    # Enforce max_remote_bytes in both _download_remote_distribution and _read_bytes
    if (COMPILED_CATALOG_DIR / "catalog_manifest.json").is_file():
        small_cat = open_datos_bo_catalog(COMPILED_CATALOG_DIR, max_remote_bytes=32)
        with (
            patch.object(
                small_cat,
                "resolve_distribution",
                return_value={"ref": "https://1.1.1.1/big.csv", "media_type": "text/csv"},
            ),
            patch("datos_bo.catalog._open_public_url", return_value=_FakeHttpResponse(b"x" * 128)),
        ):
            with pytest.raises(ValueError, match="límite máximo"):
                small_cat.load("bcb-semanal")

        remote_cat = open_datos_bo_catalog("https://1.1.1.1/catalog", max_remote_bytes=16, enforce_llm_context=True)
        with patch("datos_bo.catalog._open_public_url", return_value=_FakeHttpResponse(b"{" + b"a" * 64 + b"}")):
            with pytest.raises(ValueError, match="límite máximo"):
                remote_cat._read_bytes("catalog_manifest.json")


def test_enforce_llm_context_and_cte_concept_join() -> None:
    if not (COMPILED_CATALOG_DIR / "catalog_manifest.json").is_file():
        pytest.skip("compiled catalog not present in web/public")

    cat = open_datos_bo_catalog(COMPILED_CATALOG_DIR, enforce_llm_context=True)
    # Null access_tier_hint Views/Classifications are preserved as L0
    assert len(cat.views()) >= 3
    assert any(n["node_key"] == "ine-dpa:departamentos" for n in cat.nodes())

    # Inject a non-LLM node and a RESTRICTED node -> both must fail closed everywhere
    orig_nodes = list(cat._load_table("catalog_nodes"))
    patched_nodes = [
        {**n, "allow_external_llm_context": False}
        if n["node_key"] == "bcb-semanal:dataset"
        else ({**n, "access_rights": "RESTRICTED"} if n["node_key"] == "oil-stations:dataset" else n)
        for n in orig_nodes
    ]
    cat._table_cache["catalog_nodes"] = patched_nodes
    cat._allowed_keys_cache = None

    assert not any(n["node_key"] == "bcb-semanal:dataset" for n in cat.nodes())
    assert not any(n["node_key"] == "oil-stations:dataset" for n in cat.nodes())
    assert not any(v["owner_node_key"] == "bcb-semanal:dataset" for v in cat.variables())
    assert not any(b["bundle_slug"] == "bcb-semanal" for b in cat.bundles())
    with pytest.raises(PermissionError):
        cat.get("bcb-semanal:dataset")
    with pytest.raises(PermissionError):
        cat.load("oil-stations:dataset")
    with pytest.raises(PermissionError):
        cat.join_sql("bcb-semanal:dataset", "ine-dpa:departamentos", on="ine-dpa:departamentos")

    # Aggregated CTE SQL with human concept label "Departamento de La Paz" -> resolves code "02"
    clean_cat = open_datos_bo_catalog(COMPILED_CATALOG_DIR, enforce_llm_context=True)
    cte_sql = clean_cat.join_sql(
        "delitos-fiscalia",
        "ine-dpa:departamentos",
        on="ine-dpa:departamentos",
        strategy="aggregated",
        concept="Departamento de La Paz",
    )
    assert "WITH left_ctx AS (" in cte_sql
    assert "right_ctx AS (" in cte_sql
    assert "FULL OUTER JOIN right_ctx r" in cte_sql
    assert "'02'" in cte_sql
    assert "Departamento de La Paz" in cte_sql

    # join() with concept filter keeps only matching concept rows
    delitos_csv = b"caso,hecho_departamento\n1,LA PAZ\n2,POTOSI\n"
    with patch("datos_bo.catalog._open_public_url", return_value=_FakeHttpResponse(delitos_csv)):
        filtered = clean_cat.join(
            "delitos-fiscalia",
            "ine-dpa:departamentos",
            on="ine-dpa:departamentos",
            concept="Departamento de La Paz",
        )
    assert len(filtered) == 1
    assert filtered[0]["codigo_ine"] == "02"


def test_datos_bo_mcp_stdio_conformance() -> None:
    if not (COMPILED_CATALOG_DIR / "catalog_manifest.json").is_file():
        pytest.skip("compiled catalog not present in web/public")

    from datos_bo.mcp_server import DatosBoMCPServer, _serialize_bounded_json

    server = DatosBoMCPServer(source=COMPILED_CATALOG_DIR)
    assert server._bundle_url("ine-dpa") == "https://www.andreschirinos.com/datos-bo/paquetes/ine-dpa"
    assert (
        server._concept_url("ine-dpa:departamentos")
        == "https://www.andreschirinos.com/datos-bo/paquetes/ine-dpa/departamentos"
    )
    assert (
        server._concept_url("bcb-semanal:views/evolucion_rin")
        == "https://www.andreschirinos.com/datos-bo/paquetes/bcb-semanal/views/evolucion_rin"
    )
    assert "#/concepto/" not in server._concept_url("ine-dpa:crosswalks/nombres_a_ine")

    # 1. initialize negotiation + version fallback
    init_resp = server.handle_message(
        json.dumps({"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {"protocolVersion": "2025-06-18"}})
    )
    assert init_resp is not None
    assert init_resp["result"]["protocolVersion"] == "2025-06-18"
    assert init_resp["result"]["serverInfo"]["name"] == "datos-bo-mcp"
    assert init_resp["result"]["serverInfo"]["version"] == datos_bo.__version__

    # 2. notifications/initialized produces ZERO output on stdout
    assert server.handle_message(json.dumps({"jsonrpc": "2.0", "method": "notifications/initialized"})) is None

    # 3. ping, batch rejection (-32600), parse error (-32700)
    ping_resp = server.handle_message(json.dumps({"jsonrpc": "2.0", "id": 2, "method": "ping"}))
    assert ping_resp == {"jsonrpc": "2.0", "id": 2, "result": {}}

    batch_resp = server.handle_message(json.dumps([{"jsonrpc": "2.0", "id": 3, "method": "ping"}]))
    assert batch_resp is not None and batch_resp["error"]["code"] == -32600

    parse_resp = server.handle_message("{not valid json")
    assert parse_resp is not None and parse_resp["error"]["code"] == -32700 and parse_resp["id"] is None

    # 4. tools/list returns all 8 tools with non-empty inputSchema
    list_resp = server.handle_message(json.dumps({"jsonrpc": "2.0", "id": 4, "method": "tools/list"}))
    assert list_resp is not None
    tools = list_resp["result"]["tools"]
    assert len(tools) == 8
    assert all("inputSchema" in t and t["inputSchema"].get("additionalProperties") is False for t in tools)

    # 5. tools/call: catalog_search, catalog_join_sql, catalog_get_preview (remote_deferred), catalog_load_data
    def _call(name: str, arguments: dict[str, Any], req_id: int = 10) -> tuple[bool, dict[str, Any]]:
        resp = server.handle_message(
            json.dumps({"jsonrpc": "2.0", "id": req_id, "method": "tools/call", "params": {"name": name, "arguments": arguments}})
        )
        assert resp is not None and "result" in resp
        res = resp["result"]
        assert isinstance(res["content"], list) and res["content"][0]["type"] == "text"
        text = res["content"][0]["text"]
        assert len(text.encode("utf-8")) <= 16_384
        return bool(res["isError"]), json.loads(text)

    is_err, search_data = _call("catalog_search", {"query": "inflacion", "limit": 5})
    assert is_err is False
    assert any(r["node_key"] == "indicadores-inflacion:dataset" for r in search_data["results"])

    is_err, sql_data = _call(
        "catalog_join_sql",
        {"left": "delitos-fiscalia", "right": "ine-dpa:departamentos", "on": "ine-dpa:departamentos", "concept": "Departamento de La Paz"},
    )
    assert is_err is False
    assert sql_data["strategy"] == "aggregated"
    assert sql_data["resolved_concept"]["code"] == "02"
    assert "WITH left_ctx AS (" in sql_data["sql"]

    is_err, deferred = _call("catalog_get_preview", {"node_key": "bcb-semanal:dataset"})
    assert is_err is False
    if deferred.get("status") == "remote_deferred":
        assert deferred["l0_url"] is None or deferred["l0_url"].startswith("https://")
        assert "catalog_load_data" in deferred["hint"]

    is_err, loaded = _call("catalog_load_data", {"node_key": "ine-dpa:departamentos", "limit": 3})
    assert is_err is False
    assert loaded["row_count"] == 3
    assert loaded["truncated"] is True

    # 6. serve_stdio isolates diagnostics to stderr and writes only valid JSON-RPC to stdout
    in_buf = io.StringIO(
        json.dumps({"jsonrpc": "2.0", "id": 1, "method": "ping"}) + "\n"
        + json.dumps({"jsonrpc": "2.0", "method": "notifications/initialized"}) + "\n"
    )
    out_buf = io.StringIO()
    err_buf = io.StringIO()
    server.serve_stdio(stdin=in_buf, stdout=out_buf, stderr=err_buf)
    stdout_lines = [ln for ln in out_buf.getvalue().splitlines() if ln.strip()]
    assert len(stdout_lines) == 1
    assert json.loads(stdout_lines[0])["id"] == 1
    assert "datos-bo-mcp" in err_buf.getvalue()

    # 7. Valid-JSON 16 KiB truncation algorithm never produces broken JSON
    huge = {"results": [{"id": i, "text": "x" * 500} for i in range(100)], "truncated": False}
    trimmed_str = _serialize_bounded_json(huge)
    assert len(trimmed_str.encode("utf-8")) <= 16_384
    trimmed_obj = json.loads(trimmed_str)
    assert trimmed_obj["truncated"] is True
    assert len(trimmed_obj["results"]) < 100


def test_concept_coverage_csv_decoding_and_mcp_entity_queries() -> None:
    if not (COMPILED_CATALOG_DIR / "catalog_manifest.json").is_file():
        pytest.skip("compiled catalog not present in web/public")

    from datos_bo.mcp_server import DatosBoMCPServer

    cat = open_datos_bo_catalog(COMPILED_CATALOG_DIR)

    # Latin-1 + semicolon CSV decoding
    raw_latin1 = "departamento;valor\nPotosí;10\nÑuflo de Chávez;20\n".encode("latin-1")
    parsed = cat._parse_csv_bytes(raw_latin1, {"valor": "integer"})
    assert len(parsed) == 2
    assert parsed[0] == {"departamento": "Potosí", "valor": 10}
    assert parsed[1] == {"departamento": "Ñuflo de Chávez", "valor": 20}

    # Classification & concept coverage API
    cls_cov = cat.classification_coverage("ine-dpa:departamentos")
    assert cls_cov["classification"] == "ine-dpa:departamentos"
    assert len(cls_cov["datasets"]) >= 1

    lpz_cov = cat.concept_coverage("ine-dpa:departamentos", "La Paz")
    assert lpz_cov["concept"]["code"] == "02"
    assert lpz_cov["concept"]["label"] == "Departamento de La Paz"
    assert lpz_cov["coverage"]["total_datasets"] == len(lpz_cov["datasets"])
    assert any(d["node_key"] == "ine-dpa:departamentos" for d in lpz_cov["datasets"])

    # Truncated preview must NOT cap extract_classification_concepts when local CSV exists
    with patch.object(
        cat,
        "get_preview",
        return_value={
            "columns": [{"name": "codigo_ine", "logical_type": "string"}, {"name": "departamento", "logical_type": "string"}],
            "rows": [["01", "Chuquisaca"]],
            "truncated": True,
        },
    ):
        full_concepts = cat.extract_classification_concepts("ine-dpa:departamentos")
    assert len(full_concepts) == 9

    # MCP entity discovery + entity-filtered search + View preview lookup
    server = DatosBoMCPServer(source=COMPILED_CATALOG_DIR)

    def _call(name: str, arguments: dict[str, Any], req_id: int = 20) -> tuple[bool, dict[str, Any]]:
        resp = server.handle_message(
            json.dumps({"jsonrpc": "2.0", "id": req_id, "method": "tools/call", "params": {"name": name, "arguments": arguments}})
        )
        assert resp is not None and "result" in resp
        res = resp["result"]
        return bool(res["isError"]), json.loads(res["content"][0]["text"])

    is_err, disc = _call(
        "catalog_discover_variables",
        {"classification": "ine-dpa:departamentos", "concept": "La Paz"},
    )
    assert is_err is False
    assert disc["entity_coverage"]["concept"]["code"] == "02"
    assert len(disc["entity_coverage"]["datasets"]) >= 1

    is_err, srch = _call(
        "catalog_search",
        {"classification": "ine-dpa:departamentos", "concept": "La Paz", "limit": 10},
    )
    assert is_err is False
    assert srch["entity_coverage"]["concept"]["code"] == "02"
    assert srch["total"] >= 1

    # Passing concept without classification raises JSON-RPC -32602 invalid params
    bad_resp = server.handle_message(
        json.dumps(
            {
                "jsonrpc": "2.0",
                "id": 21,
                "method": "tools/call",
                "params": {"name": "catalog_search", "arguments": {"concept": "La Paz"}},
            }
        )
    )
    assert bad_resp is not None and bad_resp["error"]["code"] == -32602

    # View preview lookup reads view_previews.json["items"]
    is_err, vp = _call("catalog_get_preview", {"node_key": "ine-dpa:views/mapa_departamentos"})
    assert is_err is False
    assert vp["kind"] == "view"
    assert vp["metrics"]["status"] == "ready"


def test_sociest_ckan_mirror_l0_to_l3_access_governance() -> None:
    if not (COMPILED_CATALOG_DIR / "catalog_manifest.json").is_file():
        pytest.skip("compiled catalog not present in web/public")

    cat = open_datos_bo_catalog(COMPILED_CATALOG_DIR)
    nodes = {n["node_key"]: n for n in cat.nodes(bundle_slug="catalogo-prueba-sociest-org")}
    assert "catalogo-prueba-sociest-org:mirror_dpa_l0" in nodes
    assert "catalogo-prueba-sociest-org:mirror_municipios_l1" in nodes
    assert "catalogo-prueba-sociest-org:mirror_gob_l2" in nodes
    assert "catalogo-prueba-sociest-org:mirror_restricted_l3" in nodes

    assert nodes["catalogo-prueba-sociest-org:mirror_dpa_l0"]["access_tier_hint"] == "L0"
    assert nodes["catalogo-prueba-sociest-org:mirror_dpa_l0"]["access_rights"] == "PUBLIC"
    assert nodes["catalogo-prueba-sociest-org:mirror_municipios_l1"]["access_tier_hint"] == "L1"
    assert nodes["catalogo-prueba-sociest-org:mirror_municipios_l1"]["access_rights"] == "RESTRICTED"
    assert nodes["catalogo-prueba-sociest-org:mirror_gob_l2"]["access_tier_hint"] == "L2"
    assert nodes["catalogo-prueba-sociest-org:mirror_gob_l2"]["access_rights"] == "NON_PUBLIC"
    assert nodes["catalogo-prueba-sociest-org:mirror_restricted_l3"]["access_tier_hint"] == "L3"
    assert nodes["catalogo-prueba-sociest-org:mirror_restricted_l3"]["access_rights"] == "NON_PUBLIC"

    # Fail-closed PermissionError on L2 & L3 direct loads
    with pytest.raises(PermissionError, match="solo de descubrimiento"):
        cat.load("catalogo-prueba-sociest-org:mirror_gob_l2")
    with pytest.raises(PermissionError, match="solo de descubrimiento"):
        cat.load("catalogo-prueba-sociest-org:mirror_restricted_l3")

    # MCP server (enforce_llm_context=True) admits L0 PUBLIC and blocks L1/L2/L3 fail-closed
    from datos_bo.mcp_server import DatosBoMCPServer

    server = DatosBoMCPServer(source=COMPILED_CATALOG_DIR)

    def _call(name: str, arguments: dict[str, Any], req_id: int = 30) -> tuple[bool, dict[str, Any]]:
        resp = server.handle_message(
            json.dumps({"jsonrpc": "2.0", "id": req_id, "method": "tools/call", "params": {"name": name, "arguments": arguments}})
        )
        assert resp is not None and "result" in resp
        res = resp["result"]
        return bool(res["isError"]), json.loads(res["content"][0]["text"])

    is_err, l0_meta = _call("catalog_get_concept", {"node_key": "catalogo-prueba-sociest-org:mirror_dpa_l0"})
    assert is_err is False
    assert l0_meta["node_key"] == "catalogo-prueba-sociest-org:mirror_dpa_l0"

    for blocked in (
        "catalogo-prueba-sociest-org:mirror_municipios_l1",
        "catalogo-prueba-sociest-org:mirror_gob_l2",
        "catalogo-prueba-sociest-org:mirror_restricted_l3",
    ):
        is_err, err_body = _call("catalog_get_concept", {"node_key": blocked})
        assert is_err is True
        assert err_body["error"] == "PermissionError"
