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

    def read(self) -> bytes:
        return self._buf.read()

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

    assert len(datos_bo.bundles()) == 25
    assert any(b["bundle_slug"] == "ine-dpa" for b in datos_bo.bundles())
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
    with patch("urllib.request.urlopen", return_value=zip_magic_resp):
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
        patch("urllib.request.urlopen", return_value=_FakeHttpResponse(b"a,b\n1,2\n")),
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
    with patch("urllib.request.urlopen", return_value=html_resp):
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
        patch("urllib.request.urlopen", return_value=parquet_resp),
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

    # [P0] Integer closeMatch datasets MUST NOT bind to string-name crosswalk nombres_a_ine!
    assert by_target["oil-stations:dataset"]["mode"] == "close_match_requires_opt_in"
    assert by_target["oil-stations:dataset"]["strict_allowed"] is False
    assert by_target["oil-stations:dataset"]["crosswalk_node_key"] is None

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
    with pytest.raises(ValueError, match="Cruce estricto bloqueado"):
        datos_bo.join("oil-stations", "ine-dpa:departamentos", on="ine-dpa:departamentos")

    # universities-institutes now resolves via textual DEPARTAMENTO + verified crosswalk
    uni_sql = datos_bo.join_sql("universities-institutes", "ine-dpa:departamentos", on="ine-dpa:departamentos")
    assert 'JOIN "cw_left" cw_left' in uni_sql
    assert '"DEPARTAMENTO"' in uni_sql

    # 4. Exact join execution with mocked remote CSV (integer cod_departamento -> '02'/'05' LPAD)
    fin_csv = b"entidad,cod_departamento,monto\nBanco A,2,100\nBanco B,5,250\n"
    with patch("urllib.request.urlopen", return_value=_FakeHttpResponse(fin_csv)):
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
    with patch("urllib.request.urlopen", return_value=_FakeHttpResponse(delitos_csv)):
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

    with patch("urllib.request.urlopen", side_effect=_dual_urlopen):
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
    with patch("urllib.request.urlopen", return_value=_FakeHttpResponse(delitos_csv)):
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
    with patch("urllib.request.urlopen", return_value=_FakeHttpResponse(oil_csv)):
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
        assert payload["bundles"] == 25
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
