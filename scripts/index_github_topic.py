#!/usr/bin/env python3
"""Monthly fail-closed indexer for GitHub repositories tagged with topic `datos-bolivia`.

Discovers public non-archived, non-fork GitHub repositories with a given topic
(default: ``datos-bolivia``), detects ODKN bundles, validates every candidate via
``odkn validate --check-crosswalk`` and ``odkn catalog export`` (fail-closed),
and surgically updates ``bundles.yaml`` while emitting a Markdown audit report
suitable for automated monthly Pull Requests.
"""

from __future__ import annotations

import argparse
import importlib.util
import json
import math
import os
import re
import subprocess
import tempfile
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import asdict, dataclass, field
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import yaml

REPO_ROOT = Path(__file__).resolve().parents[1]
DEFAULT_TOPIC = "datos-bolivia"
DEFAULT_EXCLUDE_REPOS = frozenset({"andres-chirinos/datos-bo"})
CANONICAL_SUBPATHS = ("", "odkn", "knowledge", "bundles/catalogo", "data")
IGNORED_TREE_PARTS = frozenset(
    {".git", ".github", ".build", "node_modules", "tests", "test", "fixtures", "examples", "dist", "build"}
)
GITHUB_API_BASE = "https://api.github.com"
_GITHUB_REPO_RE = re.compile(r"^https://github\.com/([A-Za-z0-9_.-]+)/([A-Za-z0-9_.-]+?)(?:\.git)?/?$")
_SIZE_BRACKETS_MB = (50, 100, 200, 300, 400, 500)
_DEFAULT_HEADER = (
    "# Registro declarativo de bundles locales y federación externa (DataMesh Bolivia)\n"
    "# Política: fail-closed estricto. Solo repos con status: active (pineados a commit SHA de 40 hex)\n"
    "# se descargan y compilan junto a knowledge/bundles/* vía `odkn catalog export`.\n"
)


def _load_build_catalog() -> Any:
    spec = importlib.util.spec_from_file_location("build_catalog", REPO_ROOT / "scripts" / "build_catalog.py")
    if not spec or not spec.loader:
        raise RuntimeError("unable to load scripts/build_catalog.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def normalize_github_repo(url_or_slug: str) -> str:
    """Normalize a GitHub repository URL or ``owner/repo`` string to lowercase ``owner/repo``."""
    raw = str(url_or_slug or "").strip()
    m = _GITHUB_REPO_RE.fullmatch(raw)
    if m:
        return f"{m.group(1)}/{m.group(2)}".lower()
    cleaned = raw.strip("/").removesuffix(".git")
    parts = cleaned.split("/")
    if len(parts) == 2 and all(parts):
        return f"{parts[0]}/{parts[1]}".lower()
    return raw.lower()


def parse_frontmatter_text(text: str) -> dict[str, Any]:
    """Parse YAML frontmatter from Markdown text, returning ``{}`` if absent or invalid."""
    if not text.startswith("---"):
        return {}
    lines = text.splitlines()
    if not lines or lines[0].strip() != "---":
        return {}
    for idx in range(1, len(lines)):
        if lines[idx].strip() == "---":
            try:
                parsed = yaml.safe_load("\n".join(lines[1:idx]))
            except yaml.YAMLError:
                return {}
            return parsed if isinstance(parsed, dict) else {}
    return {}


def is_odkn_bundle_frontmatter(fm: dict[str, Any]) -> bool:
    """Return True when parsed ``index.md`` frontmatter identifies an ODKN/OKF bundle."""
    if not isinstance(fm, dict) or not fm:
        return False
    if isinstance(fm.get("x-odkn"), dict) and fm["x-odkn"]:
        return True
    if isinstance(fm.get("okf"), dict) and fm["okf"]:
        return True
    node_type = str(fm.get("type") or "").strip().lower()
    if node_type in {"bundle", "knowledgebundle", "catalog"}:
        return True
    return bool(str(fm.get("okf_version") or "").strip())


def choose_size_bracket_mb(size_mb: float, cap_mb: float = 500.0) -> int:
    """Round staged bundle size (with ~50% headroom) up to a clean ``max_size_mb`` bracket."""
    target = max(50.0, size_mb * 1.5)
    for bracket in _SIZE_BRACKETS_MB:
        if target <= bracket:
            return min(bracket, math.ceil(cap_mb))
    return math.ceil(min(max(target, 50.0), cap_mb))


def choose_bundle_id(
    owner: str,
    repo_name: str,
    used_ids: set[str],
    slugify_fn: Any,
) -> str:
    """Derive a collision-free ODKN bundle slug for a discovered GitHub repository."""
    base = slugify_fn(repo_name) or "external-bundle"
    if base not in used_ids:
        return base
    qualified = slugify_fn(f"{owner}-{repo_name}") or f"{base}-ext"
    if qualified not in used_ids:
        return qualified
    suffix = 2
    while f"{qualified}-{suffix}" in used_ids:
        suffix += 1
    return f"{qualified}-{suffix}"


def _extract_error_reason(raw_stdout: str, raw_stderr: str, fallback: str) -> str:
    """Extract a concise, single-line diagnostic reason from ``odkn`` CLI output."""
    for stream in (raw_stdout, raw_stderr):
        text = (stream or "").strip()
        if not text:
            continue
        try:
            payload = json.loads(text)
        except json.JSONDecodeError:
            payload = None
        if isinstance(payload, list):
            errors = [
                item
                for item in payload
                if isinstance(item, dict) and str(item.get("severity", "")).lower() == "error"
            ]
            if errors:
                first = errors[0]
                code = str(first.get("code") or "ERROR").strip()
                msg = " ".join(str(first.get("message") or "").split())
                path = str(first.get("path") or "").strip()
                loc = f" en {path}" if path else ""
                extra = f" (+{len(errors) - 1} más)" if len(errors) > 1 else ""
                return f"{code}{loc}: {msg[:160]}{extra}"
        elif isinstance(payload, dict):
            code = str(payload.get("code") or "").strip()
            msg = " ".join(str(payload.get("message") or payload.get("error") or "").split())
            if code or msg:
                prefix = f"{code}: " if code else ""
                return f"{prefix}{msg[:180]}".strip(": ")
    combined = " ".join(f"{raw_stderr or ''} {raw_stdout or ''}".split())
    if combined:
        odkn_match = re.search(r"(ODKN-E\d+[^;\n]{0,180})", combined)
        if odkn_match:
            return odkn_match.group(1).strip()
        return combined[:200]
    return fallback


@dataclass
class RepoCandidate:
    full_name: str
    owner: str
    name: str
    html_url: str
    clone_url: str
    description: str
    default_branch: str
    archived: bool = False
    fork: bool = False
    private: bool = False
    updated_at: str = ""
    stargazers_count: int = 0


@dataclass
class ProbeResult:
    ok: bool
    size_mb: float = 0.0
    exported_concepts: int = 0
    title: str = ""
    error_summary: str = ""


@dataclass
class RepoOutcome:
    full_name: str
    html_url: str
    bundle_id: str
    action: str  # added_active, added_pending, promoted_active, updated_sha, upgrade_blocked, updated_pending, up_to_date
    subpath: str = ""
    old_sha: str = ""
    new_sha: str = ""
    exported_concepts: int = 0
    reason: str = ""


@dataclass
class IndexReport:
    topic: str
    generated_at: str
    discovered_count: int
    changed: bool
    outcomes: list[RepoOutcome] = field(default_factory=list)


class GitHubTopicClient:
    """Minimal stdlib-only GitHub REST API client restricted to ``api.github.com``."""

    def __init__(self, token: str | None = None, timeout: float = 20.0) -> None:
        self.token = (token or os.environ.get("GITHUB_TOKEN") or os.environ.get("GH_TOKEN") or "").strip()
        self.timeout = timeout

    def _request(self, path: str, *, accept: str = "application/vnd.github+json") -> tuple[int, bytes]:
        if not path.startswith("/"):
            raise ValueError(f"GitHub API path must start with '/': {path!r}")
        url = f"{GITHUB_API_BASE}{path}"
        headers = {
            "Accept": accept,
            "User-Agent": "datos-bo-topic-indexer/1.0",
            "X-GitHub-Api-Version": "2022-11-28",
        }
        if self.token:
            headers["Authorization"] = f"Bearer {self.token}"
        req = urllib.request.Request(url, headers=headers, method="GET")
        try:
            with urllib.request.urlopen(req, timeout=self.timeout) as resp:
                return int(resp.status), resp.read()
        except urllib.error.HTTPError as exc:
            if exc.code == 404:
                return 404, b""
            body = exc.read(512).decode("utf-8", errors="replace")
            raise RuntimeError(f"GitHub API HTTP {exc.code} for {path}: {body}") from exc

    def _get_json(self, path: str) -> Any:
        status, body = self._request(path)
        if status == 404:
            return None
        return json.loads(body.decode("utf-8"))

    def search_topic_repositories(
        self,
        topic: str,
        *,
        owner: str = "",
        include_forks: bool = False,
        max_pages: int = 10,
    ) -> list[RepoCandidate]:
        terms = [f"topic:{topic}", "archived:false"]
        if not include_forks:
            terms.append("fork:false")
        if owner.strip():
            terms.append(f"user:{owner.strip()}")
        query = urllib.parse.quote(" ".join(terms), safe=":+")

        repos: list[RepoCandidate] = []
        seen: set[str] = set()
        for page in range(1, max_pages + 1):
            payload = self._get_json(
                f"/search/repositories?q={query}&sort=updated&order=desc&per_page=100&page={page}"
            )
            if not isinstance(payload, dict):
                break
            items = payload.get("items") or []
            if not isinstance(items, list) or not items:
                break
            for item in items:
                if not isinstance(item, dict):
                    continue
                full_name = str(item.get("full_name") or "").strip()
                norm = full_name.lower()
                if not full_name or norm in seen:
                    continue
                seen.add(norm)
                owner_obj = item.get("owner") or {}
                owner_login = str(owner_obj.get("login") or full_name.split("/")[0]).strip()
                name = str(item.get("name") or full_name.split("/")[-1]).strip()
                html_url = str(item.get("html_url") or f"https://github.com/{full_name}").strip()
                clone_url = str(item.get("clone_url") or f"https://github.com/{full_name}.git").strip()
                repos.append(
                    RepoCandidate(
                        full_name=full_name,
                        owner=owner_login,
                        name=name,
                        html_url=html_url,
                        clone_url=clone_url,
                        description=str(item.get("description") or "").strip(),
                        default_branch=str(item.get("default_branch") or "main").strip(),
                        archived=bool(item.get("archived")),
                        fork=bool(item.get("fork")),
                        private=bool(item.get("private")),
                        updated_at=str(item.get("updated_at") or "").strip(),
                        stargazers_count=int(item.get("stargazers_count") or 0),
                    )
                )
            if len(items) < 100:
                break
        return repos

    def get_branch_head_sha(self, full_name: str, branch: str) -> str:
        quoted_branch = urllib.parse.quote(branch, safe="")
        payload = self._get_json(f"/repos/{full_name}/commits/{quoted_branch}")
        sha = str(payload.get("sha") or "").strip().lower() if isinstance(payload, dict) else ""
        if not re.fullmatch(r"[0-9a-f]{40}", sha):
            raise RuntimeError(f"cannot resolve valid HEAD SHA {sha!r} for {full_name}@{branch}")
        return sha

    def list_index_md_subpaths(self, full_name: str, sha: str) -> list[str]:
        candidates: list[str] = []
        seen: set[str] = set()
        payload = self._get_json(f"/repos/{full_name}/git/trees/{sha}?recursive=1")
        tree = payload.get("tree") if isinstance(payload, dict) else None
        discovered: list[str] = []
        if isinstance(tree, list):
            for entry in tree:
                if not isinstance(entry, dict) or entry.get("type") != "blob":
                    continue
                path = str(entry.get("path") or "").strip("/")
                if path == "index.md":
                    discovered.append("")
                elif path.endswith("/index.md"):
                    sub = path[: -len("/index.md")]
                    parts = set(sub.split("/"))
                    if parts & IGNORED_TREE_PARTS:
                        continue
                    discovered.append(sub)
        discovered_set = set(discovered)
        # Canonical subpaths first (always included if present in tree or if tree was truncated)
        truncated = bool(isinstance(payload, dict) and payload.get("truncated"))
        for canonical in CANONICAL_SUBPATHS:
            if (canonical in discovered_set or truncated or not discovered) and canonical not in seen:
                seen.add(canonical)
                candidates.append(canonical)
        # Remaining discovered subpaths ordered by shallowest depth then lexicographically
        for sub in sorted(discovered, key=lambda s: (s.count("/") if s else -1, s)):
            if sub not in seen:
                seen.add(sub)
                candidates.append(sub)
        return candidates[:12]

    def get_raw_file(self, full_name: str, file_path: str, sha: str) -> str | None:
        quoted = urllib.parse.quote(file_path.lstrip("/"), safe="/")
        status, body = self._request(
            f"/repos/{full_name}/contents/{quoted}?ref={sha}",
            accept="application/vnd.github.raw+json",
        )
        if status == 404:
            return None
        return body.decode("utf-8", errors="replace")


def detect_odkn_subpath(
    client: GitHubTopicClient,
    full_name: str,
    sha: str,
    *,
    preferred_subpath: str | None = None,
) -> tuple[str | None, dict[str, Any]]:
    """Detect the ODKN bundle subpath in ``full_name@sha`` via GitHub API without full cloning."""
    candidates: list[str] = []
    if preferred_subpath is not None:
        candidates.append(preferred_subpath.strip().strip("/"))
    for sub in client.list_index_md_subpaths(full_name, sha):
        if sub not in candidates:
            candidates.append(sub)

    for sub in candidates:
        idx_path = f"{sub}/index.md" if sub else "index.md"
        raw = client.get_raw_file(full_name, idx_path, sha)
        if not raw:
            continue
        fm = parse_frontmatter_text(raw)
        if is_odkn_bundle_frontmatter(fm):
            return sub, fm
    return None, {}


def probe_odkn_bundle(
    bc: Any,
    odkn_cmd: list[str],
    *,
    bundle_id: str,
    clone_url: str,
    sha: str,
    subpath: str,
    max_size_mb: float,
    min_trust: str,
    max_tlp: str,
) -> ProbeResult:
    """Clone pinned SHA (sparse-checkout if subpath), run ``odkn validate`` and ``odkn catalog export``."""
    with tempfile.TemporaryDirectory(prefix=f"datos-bo-probe-{bundle_id}-") as tmp:
        tmp_path = Path(tmp)
        staging_root = tmp_path / "staging"
        export_dir = tmp_path / "export"
        audit_report = tmp_path / "audit-report.json"

        try:
            staged_dir = bc.fetch_external_bundle(
                {
                    "id": bundle_id,
                    "repo": clone_url,
                    "sha": sha,
                    "subpath": subpath,
                    "max_size_mb": max_size_mb,
                },
                staging_root,
            )
            size_bytes = bc.check_no_symlinks_and_size(staged_dir, max_size_mb)
            size_mb = size_bytes / (1024 * 1024)
        except (RuntimeError, OSError, subprocess.SubprocessError) as exc:
            return ProbeResult(ok=False, error_summary=f"fetch/staging: {exc}")

        fm = bc._parse_markdown_frontmatter(staged_dir / "index.md")
        title = str(fm.get("title") or "").strip()

        env = os.environ.copy()
        env.setdefault("SOURCE_DATE_EPOCH", "1765152000")

        val_proc = subprocess.run(
            [*odkn_cmd, "validate", str(staged_dir), "--check-crosswalk", "--json"],
            capture_output=True,
            text=True,
            check=False,
            env=env,
        )
        val_errors = 0
        try:
            diags = json.loads(val_proc.stdout or "[]")
            if isinstance(diags, list):
                val_errors = sum(
                    1
                    for d in diags
                    if isinstance(d, dict) and str(d.get("severity", "")).lower() == "error"
                )
        except json.JSONDecodeError:
            pass
        if val_proc.returncode != 0 or val_errors > 0:
            reason = _extract_error_reason(
                val_proc.stdout, val_proc.stderr, f"odkn validate falló (exit {val_proc.returncode})"
            )
            return ProbeResult(ok=False, size_mb=size_mb, title=title, error_summary=f"odkn validate: {reason}")

        exp_proc = subprocess.run(
            [
                *odkn_cmd,
                "catalog",
                "export",
                str(staged_dir),
                "--bundle-slug",
                bundle_id,
                "--min-trust",
                min_trust,
                "--max-tlp",
                max_tlp,
                "--acknowledge-static-exposure",
                "--no-default-trust-config",
                "--audit-report",
                str(audit_report),
                "-o",
                str(export_dir),
                "--json",
            ],
            capture_output=True,
            text=True,
            check=False,
            env=env,
        )
        if exp_proc.returncode != 0:
            reason = _extract_error_reason(
                exp_proc.stdout, exp_proc.stderr, f"odkn catalog export falló (exit {exp_proc.returncode})"
            )
            return ProbeResult(
                ok=False, size_mb=size_mb, title=title, error_summary=f"odkn catalog export: {reason}"
            )

        exported_concepts = 0
        if audit_report.is_file():
            try:
                report_data = json.loads(audit_report.read_text(encoding="utf-8"))
                exported_concepts = int(report_data.get("exported_concepts") or 0)
            except (json.JSONDecodeError, ValueError):
                exported_concepts = 0
        if exported_concepts <= 0:
            return ProbeResult(
                ok=False,
                size_mb=size_mb,
                title=title,
                error_summary="odkn catalog export produjo 0 conceptos exportables",
            )
        return ProbeResult(ok=True, size_mb=size_mb, exported_concepts=exported_concepts, title=title)


def _yaml_scalar(value: Any, *, force_quote: bool = False) -> str:
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, int | float):
        return str(value)
    text = str(value if value is not None else "")
    if force_quote or text == "":
        return json.dumps(text, ensure_ascii=False)
    # Quote scalars that could be misinterpreted by YAML (colons, leading punctuation, newlines, etc.)
    needs_quote = (
        "\n" in text
        or text != text.strip()
        or text.lower() in {"true", "false", "null", "yes", "no", "on", "off", "~"}
        or text[0] in {"-", "?", ":", "[", "]", "{", "}", "#", "&", "*", "!", "|", ">", "'", '"', "%", "@", "`"}
        or ": " in text
        or text.endswith(":")
        or " #" in text
    )
    if needs_quote:
        return json.dumps(text, ensure_ascii=False)
    return text


def _extract_leading_comments(raw_text: str) -> str:
    header_lines: list[str] = []
    for line in raw_text.splitlines():
        if line.startswith("#") or not line.strip():
            header_lines.append(line)
        else:
            break
    while header_lines and not header_lines[-1].strip():
        header_lines.pop()
    if not header_lines:
        return _DEFAULT_HEADER
    return "\n".join(header_lines) + "\n"


def dump_bundles_yaml(config: dict[str, Any], *, header: str = _DEFAULT_HEADER) -> str:
    """Serialize ``bundles.yaml`` deterministically preserving comments and canonical key order."""
    lines: list[str] = [header.rstrip("\n"), ""]
    lines.append(f"schema_version: {config.get('schema_version', 1)}")
    lines.append(f"local_dir: {_yaml_scalar(config.get('local_dir', 'knowledge/bundles'))}")
    lines.append("")
    external = config.get("external") or []
    if not external:
        lines.append("external: []")
        return "\n".join(lines) + "\n"

    lines.append("external:")
    key_order = ("id", "title", "repo", "sha", "subpath", "status", "max_size_mb", "attributions", "notes")
    for idx, entry in enumerate(external):
        if idx > 0:
            lines.append("")
        first_key = True
        ordered_keys = [k for k in key_order if k in entry] + [k for k in entry if k not in key_order]
        for key in ordered_keys:
            val = entry[key]
            prefix = "  - " if first_key else "    "
            first_key = False
            if key == "attributions" and isinstance(val, list):
                lines.append(f"{prefix}attributions:")
                for attr in val:
                    if not isinstance(attr, dict):
                        continue
                    attr_keys = [k for k in ("name", "role", "uri") if k in attr] + [
                        k for k in attr if k not in ("name", "role", "uri")
                    ]
                    first_attr = True
                    for ak in attr_keys:
                        aprefix = "      - " if first_attr else "        "
                        first_attr = False
                        lines.append(f"{aprefix}{ak}: {_yaml_scalar(attr[ak])}")
            elif key == "sha":
                lines.append(f"{prefix}sha: {_yaml_scalar(val or '', force_quote=True)}")
            elif key == "subpath":
                lines.append(f"{prefix}subpath: {_yaml_scalar(val or '', force_quote=(not bool(val)))}")
            else:
                lines.append(f"{prefix}{key}: {_yaml_scalar(val)}")
    return "\n".join(lines) + "\n"


def _collect_used_bundle_ids(bc: Any, config: dict[str, Any], repo_root: Path) -> set[str]:
    from contextlib import suppress

    used: set[str] = set()
    local_dir = repo_root / str(config.get("local_dir") or "knowledge/bundles")
    if local_dir.is_dir():
        for bdir in local_dir.iterdir():
            if bdir.is_dir() and (bdir / "index.md").is_file():
                used.add(bdir.name)
                with suppress(RuntimeError, OSError):
                    used.add(bc._derive_local_bundle_slug(bdir))
    for entry in config.get("external") or []:
        if isinstance(entry, dict) and entry.get("id"):
            used.add(str(entry["id"]).strip())
    return used


def sync_topic_sources(
    *,
    client: GitHubTopicClient,
    bundles_config_path: Path,
    topic: str = DEFAULT_TOPIC,
    owner: str = "",
    exclude_repos: set[str] | None = None,
    max_size_mb: float = 500.0,
    min_trust: str = "discovery",
    max_tlp: str = "TLP:GREEN",
    include_forks: bool = False,
    refresh_existing: bool = True,
    dry_run: bool = False,
    probe_fn: Any = None,
    bc: Any = None,
    odkn_cmd: list[str] | None = None,
    now_iso: str | None = None,
) -> IndexReport:
    """Discover topic repositories, validate via ODKN, and update ``bundles.yaml``."""
    bc_mod = bc or _load_build_catalog()
    resolved_odkn_cmd = odkn_cmd or bc_mod.resolve_odkn_cmd(None)
    raw_yaml = bundles_config_path.read_text(encoding="utf-8")
    header = _extract_leading_comments(raw_yaml)
    config = yaml.safe_load(raw_yaml) or {}
    external_list: list[dict[str, Any]] = list(config.get("external") or [])
    config["external"] = external_list

    excluded = {normalize_github_repo(r) for r in (exclude_repos or set())}
    excluded |= DEFAULT_EXCLUDE_REPOS
    gh_repo_env = os.environ.get("GITHUB_REPOSITORY", "").strip()
    if gh_repo_env:
        excluded.add(normalize_github_repo(gh_repo_env))

    by_repo_norm: dict[str, dict[str, Any]] = {}
    for entry in external_list:
        if isinstance(entry, dict) and entry.get("repo"):
            by_repo_norm[normalize_github_repo(str(entry["repo"]))] = entry

    used_ids = _collect_used_bundle_ids(bc_mod, config, bundles_config_path.parent)
    candidates = client.search_topic_repositories(topic, owner=owner, include_forks=include_forks)

    outcomes: list[RepoOutcome] = []
    changed = False

    def _run_probe(
        bundle_id: str,
        clone_url: str,
        sha: str,
        subpath: str,
        limit_mb: float,
    ) -> ProbeResult:
        if probe_fn is not None:
            return probe_fn(
                bundle_id=bundle_id,
                clone_url=clone_url,
                sha=sha,
                subpath=subpath,
                max_size_mb=limit_mb,
                min_trust=min_trust,
                max_tlp=max_tlp,
            )
        return probe_odkn_bundle(
            bc_mod,
            resolved_odkn_cmd,
            bundle_id=bundle_id,
            clone_url=clone_url,
            sha=sha,
            subpath=subpath,
            max_size_mb=limit_mb,
            min_trust=min_trust,
            max_tlp=max_tlp,
        )

    for repo in candidates:
        repo_norm = normalize_github_repo(repo.full_name)
        if repo.private or repo.archived or (repo.fork and not include_forks) or repo_norm in excluded:
            continue

        head_sha = client.get_branch_head_sha(repo.full_name, repo.default_branch)
        short_sha = head_sha[:7]
        existing = by_repo_norm.get(repo_norm)

        if existing is not None:
            bid = str(existing["id"]).strip()
            status = str(existing.get("status") or "pending").strip().lower()
            old_sha = str(existing.get("sha") or "").strip().lower()
            configured_subpath = str(existing.get("subpath") or "").strip().strip("/")
            limit_mb = max(float(existing.get("max_size_mb") or 50), max_size_mb)

            if not refresh_existing:
                outcomes.append(
                    RepoOutcome(
                        full_name=repo.full_name,
                        html_url=repo.html_url,
                        bundle_id=bid,
                        action="up_to_date",
                        subpath=configured_subpath,
                        old_sha=old_sha,
                        new_sha=head_sha,
                        reason="ya registrado (--no-refresh-existing)",
                    )
                )
                continue

            if status == "active":
                if old_sha == head_sha:
                    outcomes.append(
                        RepoOutcome(
                            full_name=repo.full_name,
                            html_url=repo.html_url,
                            bundle_id=bid,
                            action="up_to_date",
                            subpath=configured_subpath,
                            old_sha=old_sha,
                            new_sha=head_sha,
                            reason="SHA fijado ya coincide con HEAD",
                        )
                    )
                    continue

                probe = _run_probe(bid, repo.clone_url, head_sha, configured_subpath, limit_mb)
                if probe.ok:
                    existing["sha"] = head_sha
                    suggested_mb = choose_size_bracket_mb(probe.size_mb, cap_mb=max_size_mb)
                    if suggested_mb > float(existing.get("max_size_mb") or 50):
                        existing["max_size_mb"] = suggested_mb
                    changed = True
                    outcomes.append(
                        RepoOutcome(
                            full_name=repo.full_name,
                            html_url=repo.html_url,
                            bundle_id=bid,
                            action="updated_sha",
                            subpath=configured_subpath,
                            old_sha=old_sha,
                            new_sha=head_sha,
                            exported_concepts=probe.exported_concepts,
                            reason=f"actualizado {old_sha[:7]} -> {short_sha} ({probe.exported_concepts} conceptos)",
                        )
                    )
                else:
                    outcomes.append(
                        RepoOutcome(
                            full_name=repo.full_name,
                            html_url=repo.html_url,
                            bundle_id=bid,
                            action="upgrade_blocked",
                            subpath=configured_subpath,
                            old_sha=old_sha,
                            new_sha=head_sha,
                            reason=f"se mantiene {old_sha[:7]}; HEAD {short_sha} falló: {probe.error_summary}",
                        )
                    )
                continue

            # Existing pending entry: re-evaluate against latest HEAD
            detected_subpath, fm = detect_odkn_subpath(
                client, repo.full_name, head_sha, preferred_subpath=configured_subpath or None
            )
            if detected_subpath is None:
                outcomes.append(
                    RepoOutcome(
                        full_name=repo.full_name,
                        html_url=repo.html_url,
                        bundle_id=bid,
                        action="up_to_date",
                        subpath=configured_subpath,
                        new_sha=head_sha,
                        reason=f"sigue pendiente en {short_sha} (sin bundle ODKN detectado)",
                    )
                )
                continue

            probe = _run_probe(bid, repo.clone_url, head_sha, detected_subpath, limit_mb)
            if probe.ok:
                existing["sha"] = head_sha
                existing["subpath"] = detected_subpath
                existing["status"] = "active"
                existing["max_size_mb"] = max(
                    int(existing.get("max_size_mb") or 50),
                    choose_size_bracket_mb(probe.size_mb, cap_mb=max_size_mb),
                )
                if probe.title or fm.get("title"):
                    existing["title"] = probe.title or str(fm["title"]).strip()
                existing["notes"] = (
                    f"Promovido automáticamente vía topic {topic} (commit {short_sha}, "
                    f"{probe.exported_concepts} conceptos ODKN verificados)."
                )
                changed = True
                outcomes.append(
                    RepoOutcome(
                        full_name=repo.full_name,
                        html_url=repo.html_url,
                        bundle_id=bid,
                        action="promoted_active",
                        subpath=detected_subpath,
                        new_sha=head_sha,
                        exported_concepts=probe.exported_concepts,
                        reason=f"promovido de pending a active en {short_sha} ({probe.exported_concepts} conceptos)",
                    )
                )
            else:
                new_note = (
                    f"Pendiente vía topic {topic} en commit {short_sha}: bloqueado en validación/exportación "
                    f"({probe.error_summary})."
                )
                if existing.get("notes") != new_note and short_sha not in str(existing.get("notes") or ""):
                    existing["subpath"] = detected_subpath
                    existing["notes"] = new_note
                    changed = True
                    action_label = "updated_pending"
                else:
                    action_label = "up_to_date"
                outcomes.append(
                    RepoOutcome(
                        full_name=repo.full_name,
                        html_url=repo.html_url,
                        bundle_id=bid,
                        action=action_label,
                        subpath=detected_subpath,
                        new_sha=head_sha,
                        reason=probe.error_summary,
                    )
                )
            continue

        # New repository discovered via topic!
        bid = choose_bundle_id(repo.owner, repo.name, used_ids, bc_mod._slugify_bundle_candidate)
        used_ids.add(bid)

        detected_subpath, fm = detect_odkn_subpath(client, repo.full_name, head_sha)
        default_title = str(fm.get("title") or repo.description or repo.name).strip()
        curator_attrs = [{"name": repo.owner, "role": "curator", "uri": repo.html_url}]

        if detected_subpath is None:
            new_entry = {
                "id": bid,
                "title": default_title,
                "repo": repo.clone_url,
                "sha": "",
                "subpath": "",
                "status": "pending",
                "max_size_mb": 50,
                "attributions": curator_attrs,
                "notes": (
                    f"Descubierto automáticamente vía topic {topic} (commit {short_sha}); "
                    f"sin bundle ODKN (index.md con x-odkn) detectado todavía."
                ),
            }
            external_list.append(new_entry)
            by_repo_norm[repo_norm] = new_entry
            changed = True
            outcomes.append(
                RepoOutcome(
                    full_name=repo.full_name,
                    html_url=repo.html_url,
                    bundle_id=bid,
                    action="added_pending",
                    subpath="",
                    new_sha=head_sha,
                    reason="sin bundle ODKN (index.md con x-odkn) detectado",
                )
            )
            continue

        probe = _run_probe(bid, repo.clone_url, head_sha, detected_subpath, max_size_mb)
        if probe.ok:
            bracket_mb = choose_size_bracket_mb(probe.size_mb, cap_mb=max_size_mb)
            new_entry = {
                "id": bid,
                "title": probe.title or default_title,
                "repo": repo.clone_url,
                "sha": head_sha,
                "subpath": detected_subpath,
                "status": "active",
                "max_size_mb": bracket_mb,
                "attributions": curator_attrs,
                "notes": (
                    f"Indexado automáticamente vía topic {topic} (commit {short_sha}, "
                    f"{probe.exported_concepts} conceptos ODKN verificados)."
                ),
            }
            external_list.append(new_entry)
            by_repo_norm[repo_norm] = new_entry
            changed = True
            outcomes.append(
                RepoOutcome(
                    full_name=repo.full_name,
                    html_url=repo.html_url,
                    bundle_id=bid,
                    action="added_active",
                    subpath=detected_subpath,
                    new_sha=head_sha,
                    exported_concepts=probe.exported_concepts,
                    reason=f"activado con {probe.exported_concepts} conceptos ({probe.size_mb:.2f} MB)",
                )
            )
        else:
            new_entry = {
                "id": bid,
                "title": probe.title or default_title,
                "repo": repo.clone_url,
                "sha": "",
                "subpath": detected_subpath,
                "status": "pending",
                "max_size_mb": 50,
                "attributions": curator_attrs,
                "notes": (
                    f"Descubierto automáticamente vía topic {topic} (commit {short_sha}), "
                    f"bloqueado en validación/exportación ODKN ({probe.error_summary})."
                ),
            }
            external_list.append(new_entry)
            by_repo_norm[repo_norm] = new_entry
            changed = True
            outcomes.append(
                RepoOutcome(
                    full_name=repo.full_name,
                    html_url=repo.html_url,
                    bundle_id=bid,
                    action="added_pending",
                    subpath=detected_subpath,
                    new_sha=head_sha,
                    reason=probe.error_summary,
                )
            )

    if changed and not dry_run:
        bundles_config_path.write_text(dump_bundles_yaml(config, header=header), encoding="utf-8")

    generated_at = now_iso or datetime.now(tz=UTC).replace(microsecond=0).strftime("%Y-%m-%dT%H:%M:%SZ")
    return IndexReport(
        topic=topic,
        generated_at=generated_at,
        discovered_count=len(outcomes),
        changed=changed,
        outcomes=outcomes,
    )


def render_markdown_report(report: IndexReport) -> str:
    """Render a human-readable Spanish Markdown report for PR/Issue bodies and job summaries."""
    sections = [
        ("added_active", "Nuevos bundles activados (`active`)"),
        ("promoted_active", "Bundles promovidos (`pending` → `active`)"),
        ("updated_sha", "Bundles actualizados (nuevo SHA fijado)"),
        ("upgrade_blocked", "Actualizaciones bloqueadas (se conserva SHA anterior)"),
        ("added_pending", "Nuevas fuentes en revisión (`pending`)"),
        ("updated_pending", "Fuentes pendientes actualizadas"),
        ("up_to_date", "Fuentes ya al día (sin cambios)"),
    ]
    lines = [
        f"## Indexación mensual del topic GitHub `{report.topic}`",
        "",
        f"- **Fuente:** https://github.com/topics/{report.topic}",
        f"- **Fecha (UTC):** `{report.generated_at}`",
        f"- **Repositorios evaluados:** {report.discovered_count}",
        f"- **Cambios en `bundles.yaml`:** {'Sí' if report.changed else 'No'}",
        "",
    ]
    if not report.outcomes:
        lines.append("_No se encontraron repositorios externos públicos elegibles con este topic._")
        return "\n".join(lines) + "\n"

    for action_key, heading in sections:
        rows = [o for o in report.outcomes if o.action == action_key]
        if not rows:
            continue
        lines.append(f"### {heading} ({len(rows)})")
        lines.append("")
        lines.append("| Bundle | Repositorio | Subpath | Commit | Detalle |")
        lines.append("|---|---|---|---|---|")
        for row in rows:
            sub = f"`{row.subpath}`" if row.subpath else "`(raíz)`"
            if row.old_sha and row.new_sha and row.old_sha != row.new_sha:
                commit_col = f"`{row.old_sha[:7]}` → `{row.new_sha[:7]}`"
            elif row.new_sha:
                commit_col = f"`{row.new_sha[:7]}`"
            else:
                commit_col = "—"
            reason = row.reason.replace("|", "\\|")
            lines.append(f"| `{row.bundle_id}` | [{row.full_name}]({row.html_url}) | {sub} | {commit_col} | {reason} |")
        lines.append("")
    return "\n".join(lines).rstrip() + "\n"


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Descubre y valida repositorios de GitHub con el topic datos-bolivia para bundles.yaml."
    )
    parser.add_argument("--topic", default=DEFAULT_TOPIC, help="GitHub topic a indexar (default: datos-bolivia)")
    parser.add_argument("--bundles-config", type=Path, default=REPO_ROOT / "bundles.yaml")
    parser.add_argument("--owner", default="", help="Filtrar opcionalmente por usuario u organización de GitHub")
    parser.add_argument(
        "--exclude-repo",
        action="append",
        default=[],
        help="Repositorio owner/repo a excluir (puede repetirse)",
    )
    parser.add_argument("--max-size-mb", type=float, default=500.0)
    parser.add_argument("--min-trust", default="discovery")
    parser.add_argument("--max-tlp", default="TLP:GREEN")
    parser.add_argument("--include-forks", action="store_true", help="Incluir forks públicos en la búsqueda")
    parser.add_argument(
        "--no-refresh-existing",
        action="store_true",
        help="No intentar actualizar el SHA de repositorios ya declarados en bundles.yaml",
    )
    parser.add_argument("--dry-run", action="store_true", help="Evaluar y generar reporte sin modificar bundles.yaml")
    parser.add_argument("--report-out", type=Path, default=None, help="Archivo Markdown de salida para el reporte")
    parser.add_argument("--json-out", type=Path, default=None, help="Archivo JSON de salida con los resultados")
    args = parser.parse_args(argv)

    client = GitHubTopicClient()
    report = sync_topic_sources(
        client=client,
        bundles_config_path=args.bundles_config,
        topic=args.topic,
        owner=args.owner,
        exclude_repos=set(args.exclude_repo),
        max_size_mb=args.max_size_mb,
        min_trust=args.min_trust,
        max_tlp=args.max_tlp,
        include_forks=args.include_forks,
        refresh_existing=not args.no_refresh_existing,
        dry_run=args.dry_run,
    )

    md_report = render_markdown_report(report)
    if args.report_out is not None:
        args.report_out.parent.mkdir(parents=True, exist_ok=True)
        args.report_out.write_text(md_report, encoding="utf-8")
    if args.json_out is not None:
        args.json_out.parent.mkdir(parents=True, exist_ok=True)
        args.json_out.write_text(
            json.dumps(
                {
                    "topic": report.topic,
                    "generated_at": report.generated_at,
                    "discovered_count": report.discovered_count,
                    "changed": report.changed,
                    "outcomes": [asdict(o) for o in report.outcomes],
                },
                ensure_ascii=False,
                indent=2,
            )
            + "\n",
            encoding="utf-8",
        )

    print(md_report)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
