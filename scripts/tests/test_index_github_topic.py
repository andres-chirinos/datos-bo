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


def test_active_repo_subpath_migration_root_to_knowledge(tmp_path: Path) -> None:
    idx = _load_indexer()
    sha_old = "a" * 40
    sha_new = "b" * 40

    bundles_path = tmp_path / "bundles.yaml"
    bundles_path.write_text(
        f"""schema_version: 1
local_dir: knowledge/bundles

external:
  - id: ciencia
    title: Ciencia Bolivia
    repo: https://github.com/andres-chirinos/ciencia.git
    sha: "{sha_old}"
    subpath: ""
    status: active
    max_size_mb: 50
    notes: Previously at root.
""",
        encoding="utf-8",
    )

    class _MigrationClient:
        def search_topic_repositories(self, topic: str, *, owner: str = "", include_forks: bool = False):
            return [
                idx.RepoCandidate(
                    full_name="andres-chirinos/ciencia",
                    owner="andres-chirinos",
                    name="ciencia",
                    html_url="https://github.com/andres-chirinos/ciencia",
                    clone_url="https://github.com/andres-chirinos/ciencia.git",
                    description="Ciencia abierta Bolivia",
                    default_branch="main",
                    homepage="http://andreschirinos.com/ciencia",
                    has_pages=True,
                ),
            ]

        def get_branch_head_sha(self, full_name: str, branch: str) -> str:
            return sha_new

        def list_index_md_subpaths(self, full_name: str, sha: str) -> list[str]:
            return ["knowledge"]

        def get_raw_file(self, full_name: str, file_path: str, sha: str) -> str | None:
            if file_path == "knowledge/index.md":
                return "---\nokf_version: '0.3'\ntitle: Ciencia Bolivia\nx-odkn:\n  base_uri: https://example.org/ciencia/\n---\n"
            return None

        def get_pages_html_url(self, full_name: str) -> str | None:
            return "http://www.andreschirinos.com/ciencia/"

    probed_subpaths: list[str] = []

    def _probe(*, bundle_id: str, subpath: str, **_kw: Any) -> Any:
        probed_subpaths.append(subpath)
        if subpath == "knowledge":
            return idx.ProbeResult(ok=True, size_mb=1.6, exported_concepts=62, title="Ciencia Bolivia")
        return idx.ProbeResult(ok=False, error_summary="missing index.md at root")

    report = idx.sync_topic_sources(
        client=_MigrationClient(),
        bundles_config_path=bundles_path,
        probe_fn=_probe,
        verify_url_fn=lambda url: url if "ciencia" in url else None,
        now_iso="2026-12-27T14:00:00Z",
    )

    assert report.changed is True
    assert probed_subpaths == ["knowledge"]
    assert report.outcomes[0].action == "updated_sha"
    assert report.outcomes[0].subpath == "knowledge"

    saved = yaml.safe_load(bundles_path.read_text(encoding="utf-8"))
    entry = saved["external"][0]
    assert entry["sha"] == sha_new
    assert entry["subpath"] == "knowledge"
    assert entry["dashboard_url"] == "https://www.andreschirinos.com/ciencia/"


def test_normalize_and_verify_dashboard_url_filters_404_and_non_html() -> None:
    import io
    import urllib.error

    idx = _load_indexer()

    assert idx.normalize_dashboard_url("http://andreschirinos.com/obscd") == "https://www.andreschirinos.com/obscd/"
    assert (
        idx.normalize_dashboard_url("http://www.andreschirinos.com/portales.mp.gob.bo")
        == "https://www.andreschirinos.com/portales.mp.gob.bo/"
    )
    assert idx.normalize_dashboard_url("https://github.com/andres-chirinos/obscd") is None
    assert idx.normalize_dashboard_url("javascript:alert(1)") is None

    class _FakeHttpResp:
        def __init__(self, status: int, ctype: str, body: bytes, final_url: str) -> None:
            self.status = status
            self.headers = {"Content-Type": ctype}
            self._buf = io.BytesIO(body)
            self._url = final_url

        def read(self, n: int = -1) -> bytes:
            return self._buf.read(n)

        def geturl(self) -> str:
            return self._url

        def __enter__(self):
            return self

        def __exit__(self, *_a):
            return None

    class _FakeOpener:
        def open(self, req, timeout=10.0):
            url = req.full_url
            if "datos-bo-stats" in url:
                raise urllib.error.HTTPError(url, 404, "Not Found", {}, None)
            if "json-only" in url:
                return _FakeHttpResp(200, "application/json", b'{"ok":true}', url)
            if "empty-html" in url:
                return _FakeHttpResp(200, "text/html", b"plain text without html tags", url)
            return _FakeHttpResp(
                200,
                "text/html; charset=utf-8",
                b"<!doctype html><html><head><title>BCB</title></head><body>Dashboard</body></html>",
                url,
            )

    opener = _FakeOpener()
    assert idx.verify_dashboard_url("http://www.andreschirinos.com/datos-bo-stats/", opener=opener) is None
    assert idx.verify_dashboard_url("https://example.org/json-only/", opener=opener) is None
    assert idx.verify_dashboard_url("https://example.org/empty-html/", opener=opener) is None
    assert (
        idx.verify_dashboard_url("http://andreschirinos.com/bcb-data", opener=opener)
        == "https://www.andreschirinos.com/bcb-data/"
    )

    # Pages fallback when homepage is empty (e.g. bcb-data)
    class _PagesClient:
        def get_pages_html_url(self, full_name: str) -> str | None:
            return (
                "http://www.andreschirinos.com/bcb-data/"
                if full_name == "andres-chirinos/bcb-data"
                else "http://www.andreschirinos.com/datos-bo-stats/"
            )

    bcb_repo = idx.RepoCandidate(
        full_name="andres-chirinos/bcb-data",
        owner="andres-chirinos",
        name="bcb-data",
        html_url="https://github.com/andres-chirinos/bcb-data",
        clone_url="https://github.com/andres-chirinos/bcb-data.git",
        description="BCB",
        default_branch="main",
        homepage="",
        has_pages=True,
    )
    stats_repo = idx.RepoCandidate(
        full_name="andres-chirinos/datos-bo-stats",
        owner="andres-chirinos",
        name="datos-bo-stats",
        html_url="https://github.com/andres-chirinos/datos-bo-stats",
        clone_url="https://github.com/andres-chirinos/datos-bo-stats.git",
        description="Stats",
        default_branch="main",
        homepage="",
        has_pages=True,
    )
    assert (
        idx.discover_repo_dashboard_url(
            _PagesClient(),
            bcb_repo,
            verify_url_fn=lambda u: idx.verify_dashboard_url(u, opener=opener),
        )
        == "https://www.andreschirinos.com/bcb-data/"
    )
    assert (
        idx.discover_repo_dashboard_url(
            _PagesClient(),
            stats_repo,
            verify_url_fn=lambda u: idx.verify_dashboard_url(u, opener=opener),
        )
        is None
    )


def test_dump_bundles_yaml_preserves_dashboard_and_crosslink_fields() -> None:
    idx = _load_indexer()
    sample = {
        "schema_version": 1,
        "local_dir": "knowledge/bundles",
        "local": {
            "bcb-semanal": {
                "expanded_bundle_slug": "bcb-data",
                "related_bundle_slug": "bcb-data",
                "repo_url": "https://github.com/andres-chirinos/bcb-data",
                "dashboard_url": "https://www.andreschirinos.com/bcb-data/",
            }
        },
        "external": [
            {
                "id": "bcb-data",
                "title": "Series BCB",
                "repo": "https://github.com/andres-chirinos/bcb-data.git",
                "sha": "1" * 40,
                "subpath": "knowledge",
                "status": "active",
                "max_size_mb": 400,
                "dashboard_url": "https://www.andreschirinos.com/bcb-data/",
                "dashboard_title": "Tablero BCB",
                "dashboard_preview": "dashboards/bcb-data.webp",
                "related_bundle_slug": "bcb-semanal",
                "notes": "Clean.",
            }
        ],
    }
    dumped = idx.dump_bundles_yaml(sample)
    assert yaml.safe_load(dumped) == sample
    ext_section = dumped.split("external:\n", 1)[1]
    assert ext_section.index("dashboard_url:") < ext_section.index("related_bundle_slug:") < ext_section.index("notes:")


def test_dashboard_url_ssrf_github_redirect_and_plain_http_rejection() -> None:
    import io

    idx = _load_indexer()

    # 1. Syntactic SSRF rejection: loopback, RFC1918, link-local IMDS, localhost, internal suffixes
    for bad_url in (
        "http://127.0.0.1:8080/",
        "https://127.0.0.1/admin",
        "https://[::1]/",
        "http://localhost:3000/admin",
        "https://localhost.localdomain/dashboard",
        "http://169.254.169.254/latest/meta-data/",
        "http://10.0.0.1/tablero",
        "https://192.168.1.15/",
        "https://172.16.4.2/",
        "https://portal.local/",
        "https://tablero.internal/",
        "https://observatorio.arpa/",
    ):
        assert idx.normalize_dashboard_url(bad_url) is None, f"Expected syntactic SSRF rejection for {bad_url}"
        assert idx.verify_dashboard_url(bad_url) is None, f"Expected verify_dashboard_url SSRF rejection for {bad_url}"

    class _Resp:
        def __init__(self, final_url: str) -> None:
            self.status = 200
            self.headers = {"Content-Type": "text/html; charset=utf-8"}
            self._buf = io.BytesIO(b"<!doctype html><html><head><title>App</title></head><body>ok</body></html>")
            self._final_url = final_url

        def read(self, n: int = -1) -> bytes:
            return self._buf.read(n)

        def geturl(self) -> str:
            return self._final_url

        def __enter__(self):
            return self

        def __exit__(self, *_a):
            return None

    class _RedirectOpener:
        def __init__(self, final_url: str) -> None:
            self._final_url = final_url

        def open(self, req, timeout=10.0):
            return _Resp(self._final_url)

    # 2. Redirect-to-github.com bypass MUST be rejected (no `or normalized` fallback)
    assert (
        idx.verify_dashboard_url(
            "https://example.org/redir-to-github",
            opener=_RedirectOpener("https://github.com/org/repo"),
        )
        is None
    )

    # 3. Redirect-to-loopback / IMDS MUST be rejected even with custom opener
    assert (
        idx.verify_dashboard_url(
            "https://example.org/redir-to-imds",
            opener=_RedirectOpener("http://169.254.169.254/latest/meta-data/"),
        )
        is None
    )

    # 4. Plain non-HTTPS final URL MUST be rejected, while HTTP -> HTTPS upgrade redirect succeeds
    assert (
        idx.verify_dashboard_url(
            "http://example.gob.bo/tablero",
            opener=_RedirectOpener("http://example.gob.bo/tablero"),
        )
        is None
    )
    assert (
        idx.verify_dashboard_url(
            "http://example.gob.bo/tablero",
            opener=_RedirectOpener("https://example.gob.bo/tablero"),
        )
        == "https://example.gob.bo/tablero"
    )


def test_malformed_urls_ports_trailing_dot_fqdns_and_posix_ipv4_literals(tmp_path: Path) -> None:
    import io

    idx = _load_indexer()
    ce_spec = importlib.util.spec_from_file_location(
        "catalog_enrichment", REPO_ROOT / "scripts" / "catalog_enrichment.py"
    )
    assert ce_spec and ce_spec.loader
    ce = importlib.util.module_from_spec(ce_spec)
    sys.modules[ce_spec.name] = ce
    ce_spec.loader.exec_module(ce)

    # 1. Malformed IPv6 and invalid/out-of-range ports MUST return None and NEVER crash sync_topic_sources()
    malformed_port_or_ipv6 = (
        "https://[unclosed-ipv6/tablero",
        "https://[127.0.0.1]/tablero",
        "https://[localhost]/tablero",
        "http://andreschirinos.com:99999/obscd",
        "http://andreschirinos.com:abc/obscd",
        "http://andreschirinos.com:0/obscd",
        "https://example.com:99999/",
        "https://example.com:0/",
        "https://example.com:abc/",
        "https://example.com:/",
    )
    for bad in malformed_port_or_ipv6:
        assert idx.normalize_dashboard_url(bad) is None, f"Expected None for malformed URL {bad!r}"
        assert ce.normalize_dashboard_url_https(bad) is None, f"Expected None in enrichment for {bad!r}"

    bundles_path = tmp_path / "bundles.yaml"
    bundles_path.write_text(
        "schema_version: 1\nlocal_dir: knowledge/bundles\nexternal: []\n",
        encoding="utf-8",
    )

    class _UntrustedHomepageClient:
        def search_topic_repositories(self, *_a: Any, **_kw: Any):
            return [
                idx.RepoCandidate(
                    full_name=f"untrusted/repo-{i}",
                    owner="untrusted",
                    name=f"repo-{i}",
                    html_url=f"https://github.com/untrusted/repo-{i}",
                    clone_url=f"https://github.com/untrusted/repo-{i}.git",
                    description="Untrusted homepage test",
                    default_branch="main",
                    homepage=bad_hp,
                    has_pages=True,
                )
                for i, bad_hp in enumerate(malformed_port_or_ipv6)
            ]

        def get_branch_head_sha(self, *_a: Any) -> str:
            return "a" * 40

        def list_index_md_subpaths(self, *_a: Any) -> list[str]:
            return []

        def get_raw_file(self, *_a: Any) -> str | None:
            return None

        def get_pages_html_url(self, full_name: str) -> str | None:
            idx_num = int(full_name.rsplit("-", 1)[-1])
            return malformed_port_or_ipv6[(idx_num + 1) % len(malformed_port_or_ipv6)]

    report = idx.sync_topic_sources(
        client=_UntrustedHomepageClient(),
        bundles_config_path=bundles_path,
        dry_run=True,
        now_iso="2026-12-27T17:00:00Z",
    )
    assert report.discovered_count == len(malformed_port_or_ipv6)
    assert all(o.action == "added_pending" for o in report.outcomes)

    # 2. Trailing-dot FQDNs, dot-only/leading-dot hosts, whitespace/control chars, single-label & POSIX IPv4 literals
    rejected_edge_urls = (
        "https://github.com./org/repo",
        "https://www.github.com./org/repo",
        "https://api.github.com./repos/org/repo",
        "https://raw.githubusercontent.com./org/repo/main/index.html",
        "http://localhost.:8080/admin",
        "https://foo.localhost./",
        "https://internal.local./",
        "https://router.lan./",
        "https://./",
        "https://../",
        "https://.example.com/",
        "https://example..com/",
        "https://intranet/",
        "https://example.com/path with spaces",
        "https://example.com/path\r\nX-Injected: 1",
        "https://example.com/path\nnewline",
        "https://example.com/path\ttab",
        "https://127.0.0.1\\@example.com/",
        "https://github\uff0ecom/org/repo",
        "https://127\uff0e0\uff0e0\uff0e1/",
        "https://2130706433/",
        "https://2852039166/",
        "https://0x7f000001/",
        "https://0177.0.0.1/",
        "https://127.1/",
        "https://99999999999/",
    )
    for bad_edge in rejected_edge_urls:
        assert idx.normalize_dashboard_url(bad_edge) is None, f"Expected None for {bad_edge!r}"
        assert ce.normalize_dashboard_url_https(bad_edge) is None, f"Expected None in enrichment for {bad_edge!r}"

    # 3. Valid trailing-dot FQDN canonicalization & custom port preservation
    assert (
        idx.normalize_dashboard_url("http://andreschirinos.com./obscd")
        == "https://www.andreschirinos.com/obscd/"
    )
    assert (
        ce.normalize_dashboard_url_https("http://andreschirinos.com./obscd")
        == "https://www.andreschirinos.com/obscd/"
    )
    assert (
        idx.normalize_dashboard_url("https://portales.mp.gob.bo./")
        == "https://portales.mp.gob.bo/"
    )
    assert (
        ce.normalize_dashboard_url_https("https://portales.mp.gob.bo./")
        == "https://portales.mp.gob.bo/"
    )
    assert (
        idx.normalize_dashboard_url("https://observatorio.gob.bo:8443/tablero")
        == "https://observatorio.gob.bo:8443/tablero"
    )
    assert idx.normalize_dashboard_url("https://cafe.de/datos") == "https://cafe.de/datos"

    # 4. Redirect landing on trailing-dot github.com. or POSIX shortened loopback 127.1 MUST return None
    class _RedirectResp:
        def __init__(self, final_url: str) -> None:
            self.status = 200
            self.headers = {"Content-Type": "text/html; charset=utf-8"}
            self._buf = io.BytesIO(b"<!doctype html><html><body>Page</body></html>")
            self._final_url = final_url

        def read(self, n: int = -1) -> bytes:
            return self._buf.read(n)

        def geturl(self) -> str:
            return self._final_url

        def __enter__(self):
            return self

        def __exit__(self, *_a: object):
            return None

    class _CustomOpener:
        def __init__(self, final_url: str) -> None:
            self._final_url = final_url

        def open(self, req: Any, timeout: float = 10.0):
            return _RedirectResp(self._final_url)

    assert (
        idx.verify_dashboard_url(
            "https://example.org/redir-gh-dot",
            opener=_CustomOpener("https://github.com./org/repo"),
        )
        is None
    )
    assert (
        idx.verify_dashboard_url(
            "https://example.org/redir-posix-loopback",
            opener=_CustomOpener("https://127.1/"),
        )
        is None
    )


