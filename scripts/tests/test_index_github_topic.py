"""Unit tests for scripts/index_github_topic.py (monthly GitHub topic datos-bolivia indexer)."""

from __future__ import annotations

import importlib.util
import sys
from pathlib import Path
from typing import Any

import yaml

REPO_ROOT = Path(__file__).resolve().parents[2]


def _load_indexer():
    spec = importlib.util.spec_from_file_location("index_github_topic", REPO_ROOT / "scripts" / "index_github_topic.py")
    assert spec and spec.loader
    mod = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = mod
    spec.loader.exec_module(mod)
    return mod


def test_normalize_github_repo_and_bundle_id_collisions() -> None:
    idx = _load_indexer()
    assert idx.normalize_github_repo("https://github.com/Andres-Chirinos/BO-Comex.git") == "andres-chirinos/bo-comex"
    assert idx.normalize_github_repo("https://github.com/org/repo/") == "org/repo"
    assert idx.normalize_github_repo("Org/Repo") == "org/repo"

    bc = idx._load_build_catalog()
    used = {"ine-dpa", "datos-agua", "ciudadano-datos-agua"}
    assert idx.choose_bundle_id("ana", "nuevo-repo", used, bc._slugify_bundle_candidate) == "nuevo-repo"
    assert idx.choose_bundle_id("ana", "datos-agua", used, bc._slugify_bundle_candidate) == "ana-datos-agua"
    assert idx.choose_bundle_id("ciudadano", "datos-agua", used, bc._slugify_bundle_candidate) == "ciudadano-datos-agua-2"


def test_detect_odkn_subpath_priority_and_non_odkn() -> None:
    idx = _load_indexer()

    class _FakeClient:
        def __init__(self, subpaths: list[str], files: dict[str, str]) -> None:
            self._subpaths = subpaths
            self._files = files

        def list_index_md_subpaths(self, full_name: str, sha: str) -> list[str]:
            return self._subpaths

        def get_raw_file(self, full_name: str, file_path: str, sha: str) -> str | None:
            return self._files.get(file_path)

    # Root index.md is plain docs, knowledge/index.md has x-odkn frontmatter
    client = _FakeClient(
        ["", "knowledge", "bundles/catalogo"],
        {
            "index.md": "# Welcome\nNo frontmatter here.\n",
            "knowledge/index.md": "---\ntitle: Agua Bolivia\nx-odkn:\n  did: did:web:example.org:agua\n---\n",
        },
    )
    subpath, fm = idx.detect_odkn_subpath(client, "org/agua", "a" * 40)
    assert subpath == "knowledge"
    assert fm["title"] == "Agua Bolivia"

    # Non-ODKN repo returns (None, {})
    plain_client = _FakeClient([""], {"index.md": "---\ntitle: Plain Blog\n---\n"})
    subpath2, fm2 = idx.detect_odkn_subpath(plain_client, "org/blog", "b" * 40)
    assert subpath2 is None
    assert fm2 == {}


def test_dump_bundles_yaml_roundtrips_repo_bundles_yaml_preserving_comments() -> None:
    idx = _load_indexer()
    orig_text = (REPO_ROOT / "bundles.yaml").read_text(encoding="utf-8")
    orig_data = yaml.safe_load(orig_text)
    header = idx._extract_leading_comments(orig_text)
    dumped = idx.dump_bundles_yaml(orig_data, header=header)

    assert dumped.startswith("# Registro declarativo de bundles locales")
    assert yaml.safe_load(dumped) == orig_data
    # Verify sha remains double-quoted and subpath empty remains ""
    assert 'sha: ""' in dumped
    assert 'subpath: ""' in dumped


def test_sync_topic_sources_covers_all_transitions_and_report(tmp_path: Path) -> None:
    idx = _load_indexer()

    sha_old = "1" * 40
    sha_new = "2" * 40
    sha_broken = "3" * 40
    sha_promoted = "4" * 40
    sha_added_ok = "5" * 40
    sha_added_bad = "6" * 40
    sha_plain = "7" * 40

    bundles_path = tmp_path / "bundles.yaml"
    bundles_path.write_text(
        f"""# Header comment
schema_version: 1
local_dir: knowledge/bundles

external:
  - id: active-up-to-date
    title: Active Up To Date
    repo: https://github.com/org/active-up-to-date.git
    sha: "{sha_old}"
    subpath: ""
    status: active
    max_size_mb: 50
    notes: Existing active bundle.

  - id: active-bump-ok
    title: Active Bump OK
    repo: https://github.com/org/active-bump-ok.git
    sha: "{sha_old}"
    subpath: odkn
    status: active
    max_size_mb: 50
    notes: Should bump SHA.

  - id: active-bump-fail
    title: Active Bump Fail
    repo: https://github.com/org/active-bump-fail.git
    sha: "{sha_old}"
    subpath: ""
    status: active
    max_size_mb: 50
    notes: Should preserve old SHA when new HEAD fails.

  - id: pending-now-ok
    title: Pending Now OK
    repo: https://github.com/org/pending-now-ok.git
    sha: ""
    subpath: knowledge
    status: pending
    max_size_mb: 50
    notes: Previously blocked.
""",
        encoding="utf-8",
    )

    class _FakeGitHubClient:
        def search_topic_repositories(self, topic: str, *, owner: str = "", include_forks: bool = False):
            return [
                # Self repo & archived/fork should be skipped
                idx.RepoCandidate(
                    full_name="andres-chirinos/datos-bo",
                    owner="andres-chirinos",
                    name="datos-bo",
                    html_url="https://github.com/andres-chirinos/datos-bo",
                    clone_url="https://github.com/andres-chirinos/datos-bo.git",
                    description="Self",
                    default_branch="main",
                ),
                idx.RepoCandidate(
                    full_name="org/forked-repo",
                    owner="org",
                    name="forked-repo",
                    html_url="https://github.com/org/forked-repo",
                    clone_url="https://github.com/org/forked-repo.git",
                    description="Fork",
                    default_branch="main",
                    fork=True,
                ),
                idx.RepoCandidate(
                    full_name="org/active-up-to-date",
                    owner="org",
                    name="active-up-to-date",
                    html_url="https://github.com/org/active-up-to-date",
                    clone_url="https://github.com/org/active-up-to-date.git",
                    description="Up to date",
                    default_branch="main",
                ),
                idx.RepoCandidate(
                    full_name="org/active-bump-ok",
                    owner="org",
                    name="active-bump-ok",
                    html_url="https://github.com/org/active-bump-ok",
                    clone_url="https://github.com/org/active-bump-ok.git",
                    description="Bump ok",
                    default_branch="main",
                ),
                idx.RepoCandidate(
                    full_name="org/active-bump-fail",
                    owner="org",
                    name="active-bump-fail",
                    html_url="https://github.com/org/active-bump-fail",
                    clone_url="https://github.com/org/active-bump-fail.git",
                    description="Bump fail",
                    default_branch="main",
                ),
                idx.RepoCandidate(
                    full_name="org/pending-now-ok",
                    owner="org",
                    name="pending-now-ok",
                    html_url="https://github.com/org/pending-now-ok",
                    clone_url="https://github.com/org/pending-now-ok.git",
                    description="Promoted",
                    default_branch="main",
                ),
                idx.RepoCandidate(
                    full_name="community/energia-bo",
                    owner="community",
                    name="energia-bo",
                    html_url="https://github.com/community/energia-bo",
                    clone_url="https://github.com/community/energia-bo.git",
                    description="Energía eléctrica de Bolivia",
                    default_branch="main",
                ),
                idx.RepoCandidate(
                    full_name="community/bom-broken",
                    owner="community",
                    name="bom-broken",
                    html_url="https://github.com/community/bom-broken",
                    clone_url="https://github.com/community/bom-broken.git",
                    description="Broken CSV BOM",
                    default_branch="main",
                ),
                idx.RepoCandidate(
                    full_name="community/raw-csv-only",
                    owner="community",
                    name="raw-csv-only",
                    html_url="https://github.com/community/raw-csv-only",
                    clone_url="https://github.com/community/raw-csv-only.git",
                    description="Solo CSV sin ODKN",
                    default_branch="main",
                ),
            ]

        def get_branch_head_sha(self, full_name: str, branch: str) -> str:
            return {
                "org/active-up-to-date": sha_old,
                "org/active-bump-ok": sha_new,
                "org/active-bump-fail": sha_broken,
                "org/pending-now-ok": sha_promoted,
                "community/energia-bo": sha_added_ok,
                "community/bom-broken": sha_added_bad,
                "community/raw-csv-only": sha_plain,
            }[full_name]

        def list_index_md_subpaths(self, full_name: str, sha: str) -> list[str]:
            return {
                "org/pending-now-ok": ["knowledge"],
                "community/energia-bo": ["odkn"],
                "community/bom-broken": [""],
                "community/raw-csv-only": [],
            }.get(full_name, [])

        def get_raw_file(self, full_name: str, file_path: str, sha: str) -> str | None:
            if full_name == "org/pending-now-ok" and file_path == "knowledge/index.md":
                return "---\ntitle: Pending Promoted\nx-odkn:\n  did: did:web:example.org:pending\n---\n"
            if full_name == "community/energia-bo" and file_path == "odkn/index.md":
                return "---\ntitle: Energía Eléctrica Bolivia\nx-odkn:\n  did: did:web:example.org:energia\n---\n"
            if full_name == "community/bom-broken" and file_path == "index.md":
                return "---\ntitle: BOM Broken\nx-odkn:\n  did: did:web:example.org:bom\n---\n"
            return None

    def _fake_probe(
        *,
        bundle_id: str,
        clone_url: str,
        sha: str,
        subpath: str,
        max_size_mb: float,
        min_trust: str,
        max_tlp: str,
    ) -> Any:
        if bundle_id == "active-bump-ok":
            return idx.ProbeResult(ok=True, size_mb=12.0, exported_concepts=14, title="Active Bump OK")
        if bundle_id == "active-bump-fail":
            return idx.ProbeResult(ok=False, error_summary="odkn validate: ODKN-E003 schema mismatch")
        if bundle_id == "pending-now-ok":
            return idx.ProbeResult(ok=True, size_mb=40.0, exported_concepts=9, title="Pending Promoted")
        if bundle_id == "energia-bo":
            return idx.ProbeResult(ok=True, size_mb=80.0, exported_concepts=21, title="Energía Eléctrica Bolivia")
        if bundle_id == "bom-broken":
            return idx.ProbeResult(ok=False, error_summary="odkn catalog export: ODKN-E014 zero-width U+FEFF")
        raise AssertionError(f"unexpected probe for {bundle_id}")

    report = idx.sync_topic_sources(
        client=_FakeGitHubClient(),
        bundles_config_path=bundles_path,
        topic="datos-bolivia",
        probe_fn=_fake_probe,
        now_iso="2026-12-27T06:00:00Z",
    )

    assert report.changed is True
    assert report.discovered_count == 7
    actions = {o.bundle_id: o.action for o in report.outcomes}
    assert actions == {
        "active-up-to-date": "up_to_date",
        "active-bump-ok": "updated_sha",
        "active-bump-fail": "upgrade_blocked",
        "pending-now-ok": "promoted_active",
        "energia-bo": "added_active",
        "bom-broken": "added_pending",
        "raw-csv-only": "added_pending",
    }

    updated = yaml.safe_load(bundles_path.read_text(encoding="utf-8"))
    by_id = {e["id"]: e for e in updated["external"]}

    assert by_id["active-bump-ok"]["sha"] == sha_new
    # Broken upgrade MUST NOT overwrite the known-good SHA!
    assert by_id["active-bump-fail"]["sha"] == sha_old
    assert by_id["active-bump-fail"]["status"] == "active"

    # Promoted pending -> active
    assert by_id["pending-now-ok"]["status"] == "active"
    assert by_id["pending-now-ok"]["sha"] == sha_promoted
    assert by_id["pending-now-ok"]["max_size_mb"] == 100  # 40 MB * 1.5 = 60 -> 100 MB bracket

    # Newly added active
    assert by_id["energia-bo"]["status"] == "active"
    assert by_id["energia-bo"]["sha"] == sha_added_ok
    assert by_id["energia-bo"]["subpath"] == "odkn"
    assert by_id["energia-bo"]["max_size_mb"] == 200  # 80 MB * 1.5 = 120 -> 200 MB bracket

    # Newly added pending entries
    assert by_id["bom-broken"]["status"] == "pending"
    assert by_id["bom-broken"]["sha"] == ""
    assert "ODKN-E014" in by_id["bom-broken"]["notes"]
    assert by_id["raw-csv-only"]["status"] == "pending"
    assert by_id["raw-csv-only"]["sha"] == ""
    assert "sin bundle ODKN" in by_id["raw-csv-only"]["notes"]

    # Markdown report contains all sections & links
    md = idx.render_markdown_report(report)
    assert "https://github.com/topics/datos-bolivia" in md
    assert "Nuevos bundles activados" in md
    assert "Actualizaciones bloqueadas" in md
    assert "community/energia-bo" in md
    assert "ODKN-E014" in md


def test_monthly_workflow_yaml_is_valid() -> None:
    wf_path = REPO_ROOT / ".github" / "workflows" / "index-topic-sources.yml"
    data = yaml.safe_load(wf_path.read_text(encoding="utf-8"))
    # PyYAML parses bare `on:` as boolean True
    triggers = data.get("on") or data.get(True)
    assert isinstance(triggers, dict)
    assert triggers["schedule"] == [{"cron": "0 6 1 * *"}]
    assert "workflow_dispatch" in triggers
    assert data["permissions"]["contents"] == "write"
    assert data["permissions"]["pull-requests"] == "write"
    assert data["permissions"]["issues"] == "write"
