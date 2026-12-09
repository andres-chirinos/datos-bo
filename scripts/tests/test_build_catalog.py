"""Unit tests for scripts/build_catalog.py (join_graph.json and llms.txt generation)."""

from __future__ import annotations

import hashlib
import importlib.util
import json
import re
import shutil
from pathlib import Path

import pytest

REPO_ROOT = Path(__file__).resolve().parents[2]
COMPILED_DIR = REPO_ROOT / "web" / "public"


def _load_build_catalog():
    spec = importlib.util.spec_from_file_location("build_catalog", REPO_ROOT / "scripts" / "build_catalog.py")
    assert spec and spec.loader
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def test_precompute_join_graph_schema_and_concepts() -> None:
    if not (COMPILED_DIR / "catalog_manifest.json").is_file():
        pytest.skip("compiled catalog not present in web/public")

    bc = _load_build_catalog()
    jg = bc.precompute_join_graph(COMPILED_DIR, clock="2026-12-08T00:00:00Z")

    assert jg["schema_version"] == "1.0.0"
    assert jg["generated_at"] == "2026-12-08T00:00:00Z"
    assert "ine-dpa:departamentos" in jg["classifications"]

    dpa_concepts = jg["classifications"]["ine-dpa:departamentos"]["concepts"]
    la_paz = next((c for c in dpa_concepts if c["code"] == "02"), None)
    assert la_paz is not None
    assert la_paz["label"] == "Departamento de La Paz"

    # Both directed orientations exist for delitos-fiscalia <-> ine-dpa:departamentos
    fwd = next(
        (
            p
            for p in jg["pairs"]
            if p["source_node_key"] == "delitos-fiscalia:dataset"
            and p["target_node_key"] == "ine-dpa:departamentos"
            and p["classification"] == "ine-dpa:departamentos"
        ),
        None,
    )
    rev = next(
        (
            p
            for p in jg["pairs"]
            if p["source_node_key"] == "ine-dpa:departamentos"
            and p["target_node_key"] == "delitos-fiscalia:dataset"
            and p["classification"] == "ine-dpa:departamentos"
        ),
        None,
    )
    assert fwd is not None and rev is not None
    assert fwd["mode"] == "crosswalk"
    assert fwd["left_crosswalk_node_key"] == "ine-dpa:crosswalks/nombres_a_ine"
    assert "WITH left_ctx AS (" in fwd["cte_sql"]
    assert "{{CONCEPT_CODE_SQL}}" in fwd["cte_concept_sql_template"]
    assert "{{CONCEPT_LABEL_SQL}}" in fwd["cte_concept_sql_template"]
    assert "{{CONCEPT_CODE_SQL}}" in fwd["raw_concept_sql_template"]


def test_rewrite_llms_txt_absolute_encoded_urls_and_sha256_parity(tmp_path: Path) -> None:
    if not (COMPILED_DIR / "catalog_manifest.json").is_file():
        pytest.skip("compiled catalog not present in web/public")

    bc = _load_build_catalog()
    out_dir = tmp_path / "public"
    out_dir.mkdir()
    shutil.copy2(COMPILED_DIR / "catalog_manifest.json", out_dir / "catalog_manifest.json")

    portal_cfg = {
        "site_title": "Datos Bolivia — Test",
        "catalog_url": "https://datos-bolivia.github.io/catalogo-datamesh/",
        "mcp_url": "https://mcp-datos-bo.andreschirinos.com/mcp",
    }
    bc.rewrite_llms_txt(COMPILED_DIR, out_dir, portal_cfg)

    llms_bytes = (out_dir / "llms.txt").read_bytes()
    llms_text = llms_bytes.decode("utf-8")
    llms_full_bytes = (out_dir / "llms-full.txt").read_bytes()
    llms_full_text = llms_full_bytes.decode("utf-8")

    # Zero bare relative .md links
    assert not re.search(r"\]\([^h][^)]*\.md\)", llms_text)
    assert "https://datos-bolivia.github.io/catalogo-datamesh/catalog_manifest.json" in llms_text
    assert "https://datos-bolivia.github.io/catalogo-datamesh/join_graph.json" in llms_text
    assert "https://mcp-datos-bo.andreschirinos.com/mcp" in llms_text
    # Slash-containing node_keys MUST be percent-encoded (%2F) for React Router concepto/:nodeKey
    assert "%2F" in llms_text
    assert "/#/concepto/ine-dpa%3Acrosswalks%2Fnombres_a_ine" in llms_text

    # llms-full.txt preserves Tier-2 documentation content (much larger than short llms.txt)
    assert len(llms_full_text) > len(llms_text) * 2

    # catalog_manifest.json discovery sha256 matches written bytes exactly
    mf = json.loads((out_dir / "catalog_manifest.json").read_text(encoding="utf-8"))
    assert mf["discovery"]["llms_txt"]["sha256"] == hashlib.sha256(llms_bytes).hexdigest()
    assert mf["discovery"]["llms_full_txt"]["sha256"] == hashlib.sha256(llms_full_bytes).hexdigest()

    # Unsafe http:// mcp_url is omitted without crashing offline
    bc.rewrite_llms_txt(COMPILED_DIR, out_dir, {**portal_cfg, "mcp_url": "http://evil.local/mcp"})
    assert "http://evil.local/mcp" not in (out_dir / "llms.txt").read_text(encoding="utf-8")
