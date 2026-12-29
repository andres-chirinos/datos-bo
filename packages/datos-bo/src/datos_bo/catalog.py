"""Pre-configured client to consume, load, and semantically join Datos Bolivia ODKN datasets."""

from __future__ import annotations

import csv
import hashlib
import io
import ipaddress
import json
import math
import os
import re
import socket
import tempfile
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
from collections.abc import Mapping
from datetime import date, datetime, time
from decimal import Decimal
from pathlib import Path
from typing import Any, Literal

from ._version import __version__

DEFAULT_CATALOG_URL = "https://www.andreschirinos.com/datos-bo"
DEFAULT_MAX_REMOTE_BYTES = 52_428_800  # 50 MiB
MAX_JOIN_SCAN_ROWS = 200_000
EXPECTED_CATALOG_MAJOR = "1"
_NON_BIJECTIVE_CARDINALITIES = frozenset({"1:N", "N:1", "M:N", "1:0", "0:1"})
_NUMERIC_TYPES = frozenset({"integer", "int", "number", "float", "double", "decimal", "bigint", "numeric"})
_SAFE_SQL_IDENT_RE = re.compile(r"[^a-zA-Z0-9_]")
_NAT64_NETS = (
    ipaddress.ip_network("64:ff9b::/96"),
    ipaddress.ip_network("64:ff9b:1::/48"),
)
_NON_METRIC_NAME_RE = re.compile(
    r"(^|_|\s)(id|cod|codigo|code|lat|latitud|latitude|lon|lng|longitud|longitude|"
    r"year|anio|annio|ano|gestion|mes|dia|page|table_num|orden|num|nro|index)($|_|\s)",
    re.IGNORECASE,
)
_PREFERRED_METRIC_RE = re.compile(
    r"(poblacion|decesos|cartera|volumen|plazas|mw|valor|monto|precio|total|saldo|"
    r"cantidad|prestatarios|superficie|num_resources)",
    re.IGNORECASE,
)
_CODE_COL_RE = re.compile(r"^(codigo_ine|cod_ine|codigo_iso|codigo_anh|codigo|cod|code|id)$", re.IGNORECASE)
_LABEL_COL_RE = re.compile(
    r"^(departamento|municipio|provincia|nombre|name|label|titulo|title|descripcion)$",
    re.IGNORECASE,
)
_ALIAS_COL_RE = re.compile(r"^(sigla|simbolo|alias|aliases|abreviatura)$", re.IGNORECASE)


_INTERNAL_HOST_NAMES = frozenset({"localhost", "localhost.localdomain"})
_INTERNAL_HOST_SUFFIXES = (".local", ".internal", ".localhost", ".lan", ".home", ".arpa")
_DNS_LABEL_RE = re.compile(r"^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$")
_HEX_OR_INT_LABELS_RE = re.compile(r"^(?:0x[0-9a-f]+|\d+)(?:\.(?:0x[0-9a-f]+|\d+))*$")


class _ParsedPublicHttpUrl:
    """Validated, canonicalized components of a public HTTP/HTTPS URL (zero DNS calls)."""

    __slots__ = ("fragment", "host", "is_ip_literal", "path", "port", "query", "raw", "scheme")

    def __init__(
        self,
        *,
        raw: str,
        scheme: str,
        host: str,
        port: int | None,
        path: str,
        query: str,
        fragment: str,
        is_ip_literal: bool,
    ) -> None:
        self.raw = raw
        self.scheme = scheme
        self.host = host
        self.port = port
        self.path = path
        self.query = query
        self.fragment = fragment
        self.is_ip_literal = is_ip_literal


def _build_canonical_netloc(
    host: str,
    port: int | None,
    *,
    scheme: str,
    orig_scheme: str | None = None,
) -> str:
    """Rebuild URL netloc from canonical host (without trailing dot) and validated port."""
    effective_orig = orig_scheme or scheme
    if port is not None and (
        (scheme == "https" and port == 443)
        or (scheme == "http" and port == 80)
        or (effective_orig == "http" and scheme == "https" and port == 80)
    ):
        port = None
    host_part = f"[{host}]" if ":" in host else host
    return f"{host_part}:{port}" if port is not None else host_part


def _is_public_ip(ip_obj: ipaddress.IPv4Address | ipaddress.IPv6Address) -> bool:
    """Return True only if ip_obj (and any embedded IPv4 address) is globally routable."""
    candidates: list[ipaddress.IPv4Address | ipaddress.IPv6Address] = [ip_obj]
    if isinstance(ip_obj, ipaddress.IPv6Address):
        if any(ip_obj in net for net in _NAT64_NETS):
            return False
        if ip_obj.ipv4_mapped is not None:
            candidates.append(ip_obj.ipv4_mapped)
        if ip_obj.sixtofour is not None:
            candidates.append(ip_obj.sixtofour)
        if ip_obj.teredo is not None:
            candidates.extend(ip_obj.teredo)

    for cand in candidates:
        if (
            cand.is_private
            or cand.is_loopback
            or cand.is_link_local
            or cand.is_multicast
            or cand.is_reserved
            or cand.is_unspecified
            or not cand.is_global
        ):
            return False
    return True


def _parse_public_http_url(raw_url: str, *, allow_http: bool = False) -> _ParsedPublicHttpUrl:
    """Offline syntactic & IP-literal validation/canonicalization for public HTTP(S) URLs."""
    if not isinstance(raw_url, str):
        raise ValueError("Invalid URL: expected string")
    raw = raw_url.strip()
    if not raw:
        raise ValueError("Invalid URL: empty string")
    if any(ord(ch) <= 0x20 or 0x7F <= ord(ch) <= 0x9F or ch.isspace() for ch in raw):
        raise ValueError(f"Invalid URL (whitespace or control characters): {raw_url!r}")
    authority_and_path = raw.split("?", 1)[0].split("#", 1)[0]
    if "\\" in authority_and_path:
        raise ValueError(f"Invalid URL (backslash in authority/path): {raw_url!r}")

    try:
        parsed = urllib.parse.urlsplit(raw)
    except ValueError as exc:
        raise ValueError(f"Invalid URL: {raw_url!r}") from exc

    scheme = parsed.scheme.lower()
    allowed_schemes = ("https", "http") if allow_http else ("https",)
    if scheme not in allowed_schemes:
        raise ValueError(f"esquema URL no permitido (se requiere https://): {raw_url!r}")
    if not parsed.netloc:
        raise ValueError(f"Invalid URL (missing host): {raw_url!r}")
    if parsed.username is not None or parsed.password is not None or "@" in parsed.netloc:
        raise ValueError(f"credenciales embebidas en URL no permitidas: {raw_url!r}")
    if parsed.netloc.endswith(":"):
        raise ValueError(f"Invalid URL (empty port): {raw_url!r}")

    try:
        port = parsed.port
    except ValueError as exc:
        raise ValueError(f"Invalid URL port: {raw_url!r}") from exc
    if port is not None and not (1 <= port <= 65535):
        raise ValueError(f"Invalid URL port out of range: {raw_url!r}")

    raw_host = (parsed.hostname or "").strip().lower()
    if not raw_host or "%" in raw_host or raw_host.startswith(".") or ".." in raw_host:
        raise ValueError(f"Invalid URL hostname: {raw_url!r}")
    had_trailing_dot = raw_host.endswith(".")
    host = raw_host.rstrip(".")
    if not host:
        raise ValueError(f"Invalid URL hostname: {raw_url!r}")

    if ":" not in host and not host.isascii():
        try:
            host = host.encode("idna").decode("ascii").lower()
        except UnicodeError as exc:
            raise ValueError(f"Invalid IDNA URL hostname: {raw_url!r}") from exc
        if not host or host.startswith(".") or ".." in host:
            raise ValueError(f"Invalid IDNA URL hostname: {raw_url!r}")
        if host.endswith("."):
            had_trailing_dot = True
            host = host.rstrip(".")
        if not host:
            raise ValueError(f"Invalid IDNA URL hostname: {raw_url!r}")

    if host in _INTERNAL_HOST_NAMES or host.endswith(_INTERNAL_HOST_SUFFIXES):
        raise ValueError(f"host local/privado bloqueado por seguridad SSRF: {raw_url!r}")

    try:
        ip_literal: ipaddress.IPv4Address | ipaddress.IPv6Address | None = ipaddress.ip_address(
            host.split("%", 1)[0]
        )
    except ValueError:
        ip_literal = None

    if ip_literal is not None:
        if had_trailing_dot:
            raise ValueError(f"Invalid IP literal with trailing dot: {raw_url!r}")
        if not _is_public_ip(ip_literal):
            raise ValueError(f"IP no pública bloqueada por seguridad SSRF ({ip_literal}): {raw_url!r}")
        is_ip_literal = True
    else:
        is_ip_literal = False
        if ":" in host:
            raise ValueError(f"Invalid IPv6 literal in URL: {raw_url!r}")
        if re.fullmatch(r"[0-9a-fx.]+", host):
            try:
                packed_v4 = socket.inet_aton(host)
            except OSError:
                packed_v4 = None
            if packed_v4 is not None:
                posix_ip = ipaddress.IPv4Address(packed_v4)
                if not _is_public_ip(posix_ip):
                    raise ValueError(
                        f"IP no pública bloqueada por seguridad SSRF ({posix_ip}): {raw_url!r}"
                    )
                raise ValueError(
                    f"literal IPv4 POSIX no canónico bloqueado ({host!r} -> {posix_ip}): {raw_url!r}"
                )
            last_label = host.rsplit(".", 1)[-1]
            if not re.search(r"[a-z]", last_label) or _HEX_OR_INT_LABELS_RE.fullmatch(host):
                raise ValueError(f"Invalid numeric/hex URL hostname: {raw_url!r}")
        if "." not in host:
            raise ValueError(f"host sin dominio público (etiqueta única) bloqueado: {raw_url!r}")
        labels = host.split(".")
        if len(host) > 253 or any(not _DNS_LABEL_RE.fullmatch(lbl) for lbl in labels):
            raise ValueError(f"Invalid DNS hostname in URL: {raw_url!r}")
        tld = labels[-1]
        if len(tld) < 2 or not re.search(r"[a-z]", tld):
            raise ValueError(f"Invalid TLD in URL: {raw_url!r}")

    return _ParsedPublicHttpUrl(
        raw=raw,
        scheme=scheme,
        host=host,
        port=port,
        path=parsed.path,
        query=parsed.query,
        fragment=parsed.fragment,
        is_ip_literal=is_ip_literal,
    )


def _is_safe_https_url(url: str | None) -> bool:
    """Syntactic HTTPS URL validation (no DNS lookup; rejects credentials, internal hosts, and non-public IPs)."""
    if not url or not isinstance(url, str):
        return False
    try:
        _parse_public_http_url(url, allow_http=False)
    except ValueError:
        return False
    return True


def _assert_public_https_url(
    url: str,
    *,
    allow_http: bool = False,
    allow_proxy_dns: bool = False,
) -> str:
    """Reject non-public, loopback, link-local, NAT64, or unsafe scheme URLs (SSRF guard)."""
    parsed = _parse_public_http_url(url, allow_http=allow_http)
    if parsed.is_ip_literal:
        return parsed.raw

    host = parsed.host
    port = parsed.port or (443 if parsed.scheme == "https" else 80)

    try:
        infos = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
    except OSError as exc:
        has_proxy = bool(os.environ.get("HTTPS_PROXY") or os.environ.get("https_proxy"))
        if allow_proxy_dns and has_proxy and "." in host and not host.startswith(".") and not host.endswith("."):
            return parsed.raw
        raise ValueError(f"no se pudo resolver DNS para {host!r}: {exc}") from exc
    if not infos:
        raise ValueError(f"DNS no devolvió direcciones para {host!r}")

    for info in infos:
        raw_ip = str(info[4][0]).split("%", 1)[0]
        try:
            ip_obj = ipaddress.ip_address(raw_ip)
        except ValueError as exc:
            raise ValueError(f"IP inválida resuelta para {host!r}: {raw_ip!r}") from exc
        if not _is_public_ip(ip_obj):
            raise ValueError(f"IP no pública resuelta para {host!r} ({ip_obj}): {url!r}")
    return parsed.raw


class _SafePublicRedirectHandler(urllib.request.HTTPRedirectHandler):
    """Validate every HTTP redirect target against SSRF public-IP and scheme checks."""

    def __init__(self, *, allow_http: bool = False, allow_proxy_dns: bool = False) -> None:
        super().__init__()
        self._allow_http = allow_http
        self._allow_proxy_dns = allow_proxy_dns

    def redirect_request(
        self,
        req: urllib.request.Request,
        fp: Any,
        code: int,
        msg: str,
        headers: Any,
        newurl: str,
    ) -> urllib.request.Request | None:
        resolved = urllib.parse.urljoin(req.full_url, newurl)
        _assert_public_https_url(
            resolved,
            allow_http=self._allow_http,
            allow_proxy_dns=self._allow_proxy_dns,
        )
        return super().redirect_request(req, fp, code, msg, headers, resolved)


def _open_public_url(
    req: urllib.request.Request,
    *,
    timeout: float,
    allow_http: bool = False,
) -> Any:
    """Open a validated public URL with redirect SSRF protection."""
    _assert_public_https_url(req.full_url, allow_http=allow_http)
    opener = urllib.request.build_opener(_SafePublicRedirectHandler(allow_http=allow_http))
    return opener.open(req, timeout=timeout)


def _read_bounded(resp: Any, max_bytes: int) -> bytes:
    """Read response bytes in 64 KiB chunks, raising ValueError if max_bytes is exceeded."""
    chunks: list[bytes] = []
    total = 0
    chunk_size = 65_536
    while True:
        chunk = resp.read(chunk_size)
        if not chunk:
            break
        total += len(chunk)
        if total > max_bytes:
            raise ValueError(
                f"descarga remota excede el límite máximo permitido ({max_bytes} bytes)"
            )
        chunks.append(chunk)
    return b"".join(chunks)


def is_node_mcp_allowed(node: Mapping[str, Any]) -> bool:
    """Fail-closed governance predicate shared across Python MCP and Cloudflare Worker."""
    if node.get("allow_external_llm_context") is not True:
        return False
    tier = str(node.get("access_tier_hint") or "L0")
    if tier not in ("L0", "L1"):
        return False
    rights = str(node.get("access_rights") or "")
    return rights == "PUBLIC"


def _escape_sql_literal(val: str) -> str:
    return val.replace("'", "''")


def _sanitize_sql_comment(val: str) -> str:
    return re.sub(r"[\r\n]+", " ", str(val or "")).strip()


def format_shared_concept_label(classification_key: str, canonical_name: str) -> str:
    """Format a human-friendly shared concept label (matching web/src/lib/semanticJoins.ts)."""
    clean = canonical_name.strip()
    if not clean:
        return canonical_name
    lower = clean.lower()
    if classification_key.endswith(":departamentos"):
        return clean if lower.startswith("departamento") else f"Departamento de {clean}"
    if classification_key.endswith(":municipios"):
        return clean if lower.startswith("municipio") else f"Municipio de {clean}"
    if classification_key.endswith(":provincias"):
        return clean if lower.startswith("provincia") else f"Provincia {clean}"
    return clean


def _classification_code_width(classification_key: str) -> int:
    """Return fixed zero-padded width for hierarchical INE DPA codes (or 0 if free-form)."""
    if classification_key.endswith(":departamentos"):
        return 2
    if classification_key.endswith(":provincias"):
        return 4
    if classification_key.endswith(":municipios"):
        return 6
    return 0


def _decode_csv_bytes(raw: bytes) -> str:
    """Decode CSV bytes preferring UTF-8 (with BOM) and falling back cleanly to latin-1."""
    try:
        return raw.decode("utf-8-sig")
    except UnicodeDecodeError:
        return raw.decode("latin-1")


def _detect_csv_delimiter(text: str) -> str:
    """Detect CSV delimiter among comma, semicolon, tab, and pipe with safe comma fallback."""
    sample_lines = [line for line in text.splitlines()[:10] if line.strip()]
    if not sample_lines:
        return ","
    try:
        dialect = csv.Sniffer().sniff("\n".join(sample_lines), delimiters=",;\t|")
        delim = dialect.delimiter
        if delim in (",", ";", "\t", "|"):
            first_cols = len(next(csv.reader([sample_lines[0]], delimiter=delim)))
            if first_cols > 1:
                return delim
    except (csv.Error, StopIteration):
        pass
    best = ","
    best_count = 0
    for cand in (",", ";", "\t", "|"):
        cols = len(next(csv.reader([sample_lines[0]], delimiter=cand)))
        if cols > best_count:
            best_count = cols
            best = cand
    return best


def _fold_spanish(text: str) -> str:
    nfd = unicodedata.normalize("NFD", text)
    return "".join(ch for ch in nfd if unicodedata.category(ch) != "Mn").lower().strip()


def _parse_ndjson(raw: bytes) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    for line in raw.decode("utf-8").splitlines():
        clean = line.strip()
        if clean:
            rows.append(json.loads(clean))
    return rows


def _cast_value(val: str, logical_type: str) -> Any:
    if val == "":
        return None
    lt = logical_type.lower()
    try:
        if lt in ("integer", "int"):
            return int(val)
        if lt in ("number", "float", "double"):
            return float(val)
        if lt in ("boolean", "bool"):
            return val.strip().lower() in ("true", "1", "yes")
    except ValueError:
        return val
    return val


def _sql_ident(name: str) -> str:
    return '"' + name.replace('"', '""') + '"'


def _safe_alias(name: str) -> str:
    clean = _SAFE_SQL_IDENT_RE.sub("_", name).strip("_")
    if not clean:
        return "tbl"
    return f"t_{clean}" if clean[0].isdigit() else clean


def _normalize_join_key(value: Any, *, field_type: str, target_width: int = 0) -> str | None:
    if value is None:
        return None
    raw = str(value).strip()
    if not raw:
        return None
    if field_type.lower() in _NUMERIC_TYPES or (target_width > 0 and raw.isdigit()):
        # Handle float strings like "2.0" cleanly
        if re.fullmatch(r"\d+\.0+", raw):
            raw = raw.split(".", 1)[0]
        return raw.zfill(target_width) if target_width > 0 and raw.isdigit() else raw
    return _fold_spanish(raw)


def _format_rows(rows: list[dict[str, Any]], *, fmt: str, as_df: bool) -> Any:
    target_fmt = "pandas" if as_df else fmt.lower()
    if target_fmt == "records":
        return rows
    if target_fmt == "pandas":
        try:
            import pandas as pd
        except ImportError as exc:
            raise ImportError(
                'pandas no está instalado. Instala con: pip install "datos-bo[pandas]"'
            ) from exc
        return pd.DataFrame(rows)
    if target_fmt == "polars":
        try:
            import polars as pl
        except ImportError as exc:
            raise ImportError(
                'polars no está instalado. Instala con: pip install "datos-bo[polars]"'
            ) from exc
        return pl.DataFrame(rows)
    raise ValueError(f"formato no soportado {fmt!r}; usa 'records', 'pandas' o 'polars'")


def _normalize_record_value(val: Any) -> Any:
    """Convert DuckDB / Parquet / Polars / Pandas cell values to strict RFC-8259 JSON-safe primitives."""
    if val is None or isinstance(val, bool | int | str):
        return val
    if isinstance(val, float):
        return val if math.isfinite(val) else None
    if isinstance(val, Decimal):
        return float(val) if val.is_finite() else None
    if isinstance(val, datetime | date | time):
        return val.isoformat()
    if isinstance(val, bytes | bytearray | memoryview):
        return bytes(val).decode("utf-8", errors="replace")
    if isinstance(val, list):
        return [_normalize_record_value(v) for v in val]
    if isinstance(val, dict):
        return {str(k): _normalize_record_value(v) for k, v in val.items()}
    return val


def normalize_catalog_url(raw_url: str | None) -> str:
    """Normalize Datos Bolivia catalog URLs to canonical https://www.andreschirinos.com (Bloque 1 TLS)."""
    raw = str(raw_url or DEFAULT_CATALOG_URL).strip().rstrip("/")
    if not raw:
        return DEFAULT_CATALOG_URL
    try:
        parsed = urllib.parse.urlsplit(raw)
    except ValueError:
        return raw
    host = (parsed.hostname or "").strip().lower().rstrip(".")
    if host in ("andreschirinos.com", "www.andreschirinos.com"):
        orig_scheme = parsed.scheme.lower() or "https"
        netloc = _build_canonical_netloc(
            "www.andreschirinos.com",
            parsed.port,
            scheme="https",
            orig_scheme=orig_scheme,
        )
        path = (parsed.path or "").rstrip("/")
        return urllib.parse.urlunsplit(("https", netloc, path, "", "")).rstrip("/")
    return raw


def resolve_default_catalog_source() -> str | Path:
    """Resolve default Datos Bolivia catalog source: env var -> local compiled dir -> public URL."""
    env_url = os.environ.get("DATOS_BO_CATALOG_URL", "").strip()
    if env_url:
        if env_url.startswith(("https://", "http://")):
            return normalize_catalog_url(env_url)
        return env_url
    parents = Path(__file__).resolve().parents
    if len(parents) > 4:
        pkg_repo_root = parents[4]
        for cand in (pkg_repo_root / "web" / "public", pkg_repo_root / "web" / "dist"):
            if (cand / "catalog_manifest.json").is_file():
                return cand
    return DEFAULT_CATALOG_URL


class DatosBoCatalogClient:
    """Consumes, loads, and semantically joins Datos Bolivia static catalog datasets."""

    def __init__(
        self,
        source: str | Path | None = None,
        *,
        verify_hashes: bool = True,
        timeout: float = 20.0,
        enforce_llm_context: bool = False,
        max_remote_bytes: int = DEFAULT_MAX_REMOTE_BYTES,
        local_bundles_root: Path | None = None,
        local_bundle_dirs: Mapping[str, Path] | None = None,
    ) -> None:
        resolved = source if source is not None else resolve_default_catalog_source()
        self.verify_hashes = verify_hashes
        self.timeout = timeout
        self.enforce_llm_context = enforce_llm_context
        self.max_remote_bytes = max_remote_bytes
        self._local_bundles_root_override = Path(local_bundles_root) if local_bundles_root is not None else None
        self._local_bundle_dirs: dict[str, Path] = (
            {str(k): Path(v) for k, v in local_bundle_dirs.items()}
            if local_bundle_dirs
            else {}
        )
        if isinstance(resolved, str) and resolved.startswith(("https://", "http://")):
            self._base_url: str | None = normalize_catalog_url(resolved)
            self._base_dir: Path | None = None
        else:
            self._base_url = None
            self._base_dir = Path(resolved)

        self._manifest_cache: dict[str, Any] | None = None
        self._table_cache: dict[str, list[dict[str, Any]]] = {}
        self._pack_cache: dict[str, dict[str, Any]] = {}
        self._view_previews_cache: dict[str, Any] | None = None
        self._join_graph_cache: dict[str, Any] | None = None
        self._allowed_keys_cache: set[str] | None = None
        self._fast_idx_key: tuple[int, int, int, bool] | None = None
        self._fast_idx_data: dict[str, Any] = {}
        self._cw_rows_cache: dict[tuple[str, bool, int], list[dict[str, Any]]] = {}

    @property
    def source_label(self) -> str:
        return self._base_url if self._base_url is not None else str(self._base_dir)

    def _local_bundles_root(self) -> Path | None:
        if self._local_bundles_root_override is not None and self._local_bundles_root_override.is_dir():
            return self._local_bundles_root_override
        if self._base_dir is None:
            return None
        for anc in (self._base_dir, *self._base_dir.parents):
            cand = anc / "knowledge" / "bundles"
            if cand.is_dir():
                return cand
        return None

    def _read_bytes(self, rel_path: str, expected_sha256: str | None = None) -> bytes:
        clean_rel = rel_path.lstrip("/")
        if self._base_dir is not None:
            target = (self._base_dir / clean_rel).resolve()
            if self._base_dir.resolve() not in (target, *target.parents):
                raise ValueError(f"path traversal rejected: {rel_path!r}")
            raw = target.read_bytes()
        else:
            assert self._base_url is not None
            suffix = f"?v={expected_sha256[:12]}" if expected_sha256 else ""
            url = f"{self._base_url}/{clean_rel}{suffix}"
            req = urllib.request.Request(url, headers={"User-Agent": f"datos-bo/{__version__}"})
            with _open_public_url(
                req, timeout=self.timeout, allow_http=not self.enforce_llm_context
            ) as resp:
                raw = _read_bounded(resp, self.max_remote_bytes)

        if self.verify_hashes and expected_sha256:
            actual = hashlib.sha256(raw).hexdigest()
            if actual.lower() != expected_sha256.lower():
                raise ValueError(
                    f"SHA-256 mismatch for {clean_rel!r}: expected {expected_sha256}, got {actual}"
                )
        return raw

    def _read_optional_json(self, rel_path: str) -> dict[str, Any]:
        try:
            raw = self._read_bytes(rel_path)
        except (FileNotFoundError, urllib.error.HTTPError):
            return {}
        try:
            data = json.loads(raw.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            return {}
        return data if isinstance(data, dict) else {}

    def view_previews(self) -> dict[str, Any]:
        """Return compiled view_previews.json mapping (or {} if absent)."""
        if self._view_previews_cache is None:
            self._view_previews_cache = self._read_optional_json("view_previews.json")
        return self._view_previews_cache

    def join_graph(self) -> dict[str, Any]:
        """Return compiled join_graph.json mapping (or {} if absent)."""
        if self._join_graph_cache is None:
            self._join_graph_cache = self._read_optional_json("join_graph.json")
        return self._join_graph_cache

    def _allowed_node_keys(self) -> set[str]:
        if self._allowed_keys_cache is None:
            self._allowed_keys_cache = {
                str(n["node_key"])
                for n in self._load_table("catalog_nodes")
                if is_node_mcp_allowed(n)
            }
        return self._allowed_keys_cache

    def manifest(self) -> dict[str, Any]:
        if self._manifest_cache is None:
            data = json.loads(self._read_bytes("catalog_manifest.json").decode("utf-8"))
            ver = str(data.get("catalog_format_version") or "")
            if ver.split(".", 1)[0] != EXPECTED_CATALOG_MAJOR:
                raise ValueError(
                    f"unsupported catalog_format_version {ver!r}; expected {EXPECTED_CATALOG_MAJOR}.x"
                )
            self._manifest_cache = data
        return self._manifest_cache

    def _load_table(self, name: str) -> list[dict[str, Any]]:
        if name not in self._table_cache:
            entry = self.manifest()["tables"][name]
            raw = self._read_bytes(entry["ndjson"], entry.get("sha256"))
            self._table_cache[name] = _parse_ndjson(raw)
        return self._table_cache[name]

    def _fast_indexes(self) -> dict[str, Any]:
        nodes_tbl = self._load_table("catalog_nodes")
        edges_tbl = self._load_table("catalog_edges")
        vars_tbl = self._load_table("catalog_variables")
        key = (id(nodes_tbl), id(edges_tbl), id(vars_tbl), bool(self.enforce_llm_context))
        if self._fast_idx_key == key:
            return self._fast_idx_data

        allowed = {str(n["node_key"]) for n in nodes_tbl if is_node_mcp_allowed(n)} if self.enforce_llm_context else None
        nodes_by_key: dict[str, dict[str, Any]] = {}
        nodes_by_bundle: dict[str, list[dict[str, Any]]] = {}
        cw_nodes: list[dict[str, Any]] = []
        for n in nodes_tbl:
            nk = str(n.get("node_key") or "")
            bs = str(n.get("bundle_slug") or "")
            if nk:
                nodes_by_key[nk] = n
            if bs:
                nodes_by_bundle.setdefault(bs, []).append(n)
            if n.get("okf_type") == "Crosswalk":
                cw_nodes.append(n)

        edge_preds_by_pair: dict[tuple[str, str], list[str]] = {}
        edge_sources_by_target: dict[str, set[str]] = {}
        for e in edges_tbl:
            sk = str(e.get("source_node_key") or "")
            tk = str(e.get("target_node_key") or "")
            pr = str(e.get("predicate") or "")
            if sk and tk:
                edge_preds_by_pair.setdefault((sk, tk), []).append(pr)
                edge_sources_by_target.setdefault(tk, set()).add(sk)

        vars_by_owner: dict[str, list[dict[str, Any]]] = {}
        vars_by_cls: dict[str, list[dict[str, Any]]] = {}
        classified_vars: list[dict[str, Any]] = []
        for v in vars_tbl:
            owner = str(v.get("owner_node_key") or "")
            if allowed is not None and owner not in allowed:
                continue
            if owner:
                vars_by_owner.setdefault(owner, []).append(v)
            ck = str(v.get("classification_node_key") or "")
            if ck:
                vars_by_cls.setdefault(ck, []).append(v)
                classified_vars.append(v)

        self._fast_idx_data = {
            "allowed": allowed,
            "nodes_by_key": nodes_by_key,
            "nodes_by_bundle": nodes_by_bundle,
            "cw_nodes": cw_nodes,
            "edge_preds_by_pair": edge_preds_by_pair,
            "edge_sources_by_target": edge_sources_by_target,
            "vars_by_owner": vars_by_owner,
            "vars_by_cls": vars_by_cls,
            "classified_vars": classified_vars,
        }
        self._fast_idx_key = key
        return self._fast_idx_data

    def bundles(self) -> list[dict[str, Any]]:
        rows = list(self._load_table("bundle_summaries"))
        if not self.enforce_llm_context:
            return rows
        all_nodes = self._load_table("catalog_nodes")
        nodes_by_bundle: dict[str, list[dict[str, Any]]] = {}
        for n in all_nodes:
            nodes_by_bundle.setdefault(str(n.get("bundle_slug") or ""), []).append(n)
        return [
            b
            for b in rows
            if (b_nodes := nodes_by_bundle.get(str(b.get("bundle_slug") or ""), []))
            and all(is_node_mcp_allowed(n) for n in b_nodes)
        ]

    def nodes(
        self,
        *,
        okf_type: str | None = None,
        bundle_slug: str | None = None,
        access_tier: str | None = None,
        access_rights: str | None = None,
    ) -> list[dict[str, Any]]:
        rows = self._load_table("catalog_nodes")
        out: list[dict[str, Any]] = []
        for r in rows:
            if self.enforce_llm_context and not is_node_mcp_allowed(r):
                continue
            if okf_type and str(r.get("okf_type", "")).lower() != okf_type.lower():
                continue
            if bundle_slug and r.get("bundle_slug") != bundle_slug:
                continue
            if access_tier and (r.get("access_tier_hint") or "L0") != access_tier:
                continue
            if access_rights and r.get("access_rights") != access_rights:
                continue
            out.append(r)
        return out

    def views(self, *, bundle_slug: str | None = None) -> list[dict[str, Any]]:
        return self.nodes(okf_type="View", bundle_slug=bundle_slug)

    def edges(
        self,
        *,
        node_key: str | None = None,
        target_kind: str | None = None,
    ) -> list[dict[str, Any]]:
        rows = self._load_table("catalog_edges")
        allowed = self._allowed_node_keys() if self.enforce_llm_context else None
        all_keys = (
            {str(n["node_key"]) for n in self._load_table("catalog_nodes")}
            if self.enforce_llm_context
            else None
        )
        out: list[dict[str, Any]] = []
        for e in rows:
            if allowed is not None and all_keys is not None:
                src_k = str(e.get("source_node_key") or "")
                tgt_k = str(e.get("target_node_key") or "")
                if src_k in all_keys and src_k not in allowed:
                    continue
                if tgt_k in all_keys and tgt_k not in allowed:
                    continue
            if node_key and e.get("source_node_key") != node_key and e.get("target_node_key") != node_key:
                continue
            if target_kind and e.get("target_kind") != target_kind:
                continue
            out.append(e)
        return out

    def variables(
        self,
        *,
        query: str | None = None,
        bundle_slug: str | None = None,
        classification: str | None = None,
        classification_node_key: str | None = None,
        only_classified: bool = False,
    ) -> list[dict[str, Any]]:
        eff_class = classification or classification_node_key
        rows = self._load_table("catalog_variables")
        allowed = self._allowed_node_keys() if self.enforce_llm_context else None
        q_tokens = [t for t in _fold_spanish(query).split() if t] if query else []
        out: list[dict[str, Any]] = []
        for v in rows:
            if allowed is not None and str(v.get("owner_node_key") or "") not in allowed:
                continue
            if bundle_slug and v.get("bundle_slug") != bundle_slug:
                continue
            if eff_class and v.get("classification_node_key") != eff_class:
                continue
            if only_classified and not v.get("classification_node_key"):
                continue
            if q_tokens:
                hay = _fold_spanish(
                    f"{v.get('field_name', '')} {v.get('label', '')} {v.get('description', '')} "
                    f"{v.get('owner_node_key', '')} {v.get('classification_node_key', '')}"
                )
                if not all(tok in hay for tok in q_tokens):
                    continue
            out.append(v)
        return out

    def search(
        self,
        query: str,
        *,
        entity_type: str | None = None,
        bundle_slug: str | None = None,
    ) -> list[dict[str, Any]]:
        """Accent-insensitive Spanish search across both bundles and concepts."""
        tokens = [t for t in _fold_spanish(query).split() if t]
        results: list[tuple[int, dict[str, Any]]] = []

        if entity_type in (None, "", "Bundle"):
            for b in self.bundles():
                if bundle_slug and b.get("bundle_slug") != bundle_slug:
                    continue
                hay = _fold_spanish(f"{b.get('title', '')} {b.get('description', '')} {b.get('bundle_slug', '')}")
                if all(tok in hay for tok in tokens):
                    title_f = _fold_spanish(str(b.get("title", "")))
                    score = 10 + sum(3 for tok in tokens if tok in title_f)
                    results.append((score, {"kind": "bundle", "entity_type": "Bundle", **b}))

        if entity_type != "Bundle":
            for n in self.nodes(okf_type=entity_type, bundle_slug=bundle_slug):
                raw_nk = str(n.get("node_key") or "")
                raw_cid = str(n.get("concept_id") or "")
                raw_rel = re.sub(r"\.md$", "", str(n.get("rel_path") or ""), flags=re.IGNORECASE)
                id_raw = f"{raw_nk} {raw_cid} {raw_rel}"
                id_spaced = re.sub(r"[:/_.-]+", " ", id_raw)
                id_f = _fold_spanish(f"{id_raw} {id_spaced}")
                hay = _fold_spanish(
                    f"{n.get('title', '')} {n.get('summary', '')} {n.get('bundle_slug', '')} "
                    f"{n.get('okf_type', '')} {n.get('tags_pipe', '')} {id_f}"
                )
                if all(tok in hay for tok in tokens):
                    title_f = _fold_spanish(str(n.get("title", "")))
                    score = (
                        5
                        + sum(4 for tok in tokens if tok in title_f)
                        + sum(2 for tok in tokens if tok in id_f)
                    )
                    results.append((score, {"kind": "concept", "entity_type": n.get("okf_type"), **n}))

        results.sort(key=lambda pair: (-pair[0], str(pair[1].get("title", ""))))
        return [item for _, item in results]

    def resolve_node(self, target: str) -> dict[str, Any]:
        """Resolve an exact node_key or shorthand bundle slug deterministically."""
        clean = target.strip()
        idx = self._fast_indexes()
        nodes_by_key = idx["nodes_by_key"]
        nodes_by_bundle = idx["nodes_by_bundle"]

        def _gate(node: dict[str, Any]) -> dict[str, Any]:
            if self.enforce_llm_context and not is_node_mcp_allowed(node):
                raise PermissionError(
                    f"{node['node_key']!r} bloqueado por gobernanza LLM/acceso "
                    f"(allow_external_llm_context={node.get('allow_external_llm_context')}, "
                    f"tier={node.get('access_tier_hint') or 'L0'}, rights={node.get('access_rights')})"
                )
            return node

        if clean in nodes_by_key:
            return _gate(nodes_by_key[clean])

        # Shorthand bundle slug: prefer `<slug>:dataset`, else unique Dataset/Classification in bundle
        slug = clean.replace("_", "-").lower()
        in_bundle = nodes_by_bundle.get(slug) or []
        if not in_bundle:
            raise KeyError(f"dataset o concepto no encontrado en el catálogo: {target!r}")

        ds_key = f"{slug}:dataset"
        if ds_key in nodes_by_key:
            return _gate(nodes_by_key[ds_key])

        primary = [n for n in in_bundle if n.get("okf_type") in ("Dataset", "Classification")]
        if len(primary) == 1:
            return _gate(primary[0])

        choices = ", ".join(sorted(str(n["node_key"]) for n in in_bundle))
        raise ValueError(
            f"referencia ambigua {target!r} para el bundle {slug!r}; especifica el node_key exacto: {choices}"
        )

    def _load_pack(self, kind: str, pack_path: str) -> dict[str, Any]:
        if pack_path not in self._pack_cache:
            entries = self.manifest()["packs"][kind]
            entry = next((e for e in entries if e.get("path") == pack_path), None)
            if self.verify_hashes and entry is None:
                raise ValueError(f"pack {pack_path!r} no declarado en catalog_manifest.json")
            sha = entry.get("sha256") if entry else None
            self._pack_cache[pack_path] = json.loads(self._read_bytes(pack_path, sha).decode("utf-8"))
        return self._pack_cache[pack_path]

    def get_doc(self, target: str) -> dict[str, Any] | None:
        try:
            node = self.resolve_node(target)
        except KeyError:
            return None
        if not node.get("doc_pack"):
            return None
        pack = self._load_pack("docs", str(node["doc_pack"]))
        return pack.get("items", {}).get(str(node["node_key"]))

    def get_preview(self, target: str) -> dict[str, Any] | None:
        try:
            node = self.resolve_node(target)
        except KeyError:
            return None
        if not node.get("preview_pack"):
            return None
        pack = self._load_pack("previews", str(node["preview_pack"]))
        return pack.get("items", {}).get(str(node["node_key"]))

    def get(self, target: str) -> dict[str, Any]:
        """Return merged Tier-1 metadata + Tier-2 doc_item for a node_key or bundle slug."""
        node = self.resolve_node(target)
        doc = self.get_doc(str(node["node_key"])) or {}
        return {**node, **doc}

    def get_distributions(self, target: str) -> list[dict[str, Any]]:
        doc = self.get_doc(target)
        if not doc:
            return []
        return list(doc.get("distributions") or [])

    def resolve_distribution(
        self,
        node: Mapping[str, Any],
        doc: Mapping[str, Any],
        *,
        resource: str | None = None,
        resource_name: str | None = None,
    ) -> dict[str, Any] | None:
        """Resolve target distribution entry using access_descriptor resource_name or explicit resource selector."""
        dists = [d for d in (doc.get("distributions") or []) if isinstance(d, Mapping)]
        acc = doc.get("access_descriptor")
        acc_resources = [r for r in (acc.get("resources") or []) if isinstance(r, Mapping)] if isinstance(acc, Mapping) else []

        def _match_ref(ref_str: str) -> dict[str, Any]:
            for d in dists:
                if d.get("ref") == ref_str or d.get("path") == ref_str:
                    return dict(d)
            if ref_str.startswith(("https://", "http://")):
                return {"ref": ref_str, "name": resource_name or resource or ""}
            return {"path": ref_str, "name": resource_name or resource or ""}

        # 1. Explicit resource selector (by access_descriptor id, distribution name, filename, or URL)
        want = (resource or resource_name or "").strip()
        if want:
            for r in acc_resources:
                if str(r.get("id") or "") == want and r.get("distribution_ref"):
                    return _match_ref(str(r["distribution_ref"]))
            for d in dists:
                cand_name = str(d.get("name") or "")
                cand_path = str(d.get("path") or "")
                cand_ref = str(d.get("ref") or "")
                if want in (cand_name, cand_path, cand_ref) or cand_ref.endswith("/" + want) or cand_path.endswith("/" + want):
                    return dict(d)
            if resource:
                avail = [str(r.get("id") or r.get("distribution_ref")) for r in acc_resources] or [
                    str(d.get("name") or d.get("path") or d.get("ref")) for d in dists
                ]
                raise KeyError(
                    f"recurso {resource!r} no encontrado en {node.get('node_key')!r}; disponibles: {avail}"
                )

        if dists:
            return dict(dists[0])
        if acc_resources and acc_resources[0].get("distribution_ref"):
            return _match_ref(str(acc_resources[0]["distribution_ref"]))
        return None

    def _rows_from_preview(self, preview_item: Mapping[str, Any]) -> list[dict[str, Any]]:
        cols = preview_item.get("columns") or []
        col_names = [str(c["name"]) for c in cols]
        col_types = [str(c.get("logical_type") or "string") for c in cols]
        rows: list[dict[str, Any]] = []
        for raw_row in preview_item.get("rows") or []:
            rec: dict[str, Any] = {}
            for i, name in enumerate(col_names):
                cell = str(raw_row[i]) if i < len(raw_row) and raw_row[i] is not None else ""
                rec[name] = _cast_value(cell, col_types[i])
            rows.append(rec)
        return rows

    def _parse_csv_bytes(
        self,
        raw: bytes,
        col_types: Mapping[str, str] | None = None,
        *,
        filters: Mapping[str, Any] | None = None,
        limit: int | None = None,
    ) -> list[dict[str, Any]]:
        if limit is not None and limit < 0:
            raise ValueError("limit debe ser >= 0")
        if limit == 0:
            return []
        text = _decode_csv_bytes(raw)
        delim = _detect_csv_delimiter(text)
        reader = csv.DictReader(io.StringIO(text), delimiter=delim)
        rows: list[dict[str, Any]] = []
        for row in reader:
            clean_row: dict[str, Any] = {}
            for k, v in row.items():
                if k is None:
                    continue
                lt = (col_types or {}).get(k, "string")
                clean_row[k] = _cast_value(v or "", lt)
            if filters and not all(str(clean_row.get(fk)) == str(fv) for fk, fv in filters.items()):
                continue
            rows.append(clean_row)
            if limit is not None and len(rows) >= limit:
                break
        return rows

    def _read_parquet_bytes(self, raw: bytes, *, limit: int | None = None) -> list[dict[str, Any]]:
        if limit is not None and limit < 0:
            raise ValueError("limit debe ser >= 0")
        if limit == 0:
            return []
        try:
            import duckdb

            con = duckdb.connect(":memory:")
            tmp_path: Path | None = None
            try:
                with tempfile.NamedTemporaryFile(suffix=".parquet", delete=False) as tmp:
                    tmp.write(raw)
                    tmp_path = Path(tmp.name)
                rel = con.read_parquet(str(tmp_path))
                if limit is not None:
                    rel = rel.limit(limit)
                cols = [str(c) for c in rel.columns]
                return [
                    {cols[i]: _normalize_record_value(r[i]) for i in range(len(cols))}
                    for r in rel.fetchall()
                ]
            finally:
                con.close()
                if tmp_path is not None:
                    tmp_path.unlink(missing_ok=True)
        except ImportError:
            pass
        try:
            import polars as pl

            df_pl = pl.read_parquet(io.BytesIO(raw), n_rows=limit) if limit is not None else pl.read_parquet(io.BytesIO(raw))
            return [{str(k): _normalize_record_value(v) for k, v in row.items()} for row in df_pl.to_dicts()]
        except ImportError:
            pass
        try:
            import pandas as pd

            df_pd = pd.read_parquet(io.BytesIO(raw))
            if limit is not None:
                df_pd = df_pd.head(limit)
            return [
                {str(k): _normalize_record_value(v) for k, v in row.items()}
                for row in df_pd.to_dict(orient="records")
            ]
        except ImportError as exc:
            raise ImportError(
                'Cargar archivos .parquet requiere un motor opcional. Instala con: pip install "datos-bo[duckdb]"'
            ) from exc

    def _download_remote_distribution(self, url: str, *, media_type: str = "") -> tuple[bytes, str]:
        parsed_path = urllib.parse.urlparse(url).path.lower()
        if parsed_path.endswith(".zip") or "zip" in media_type.lower():
            raise ValueError(
                f"Distribución en archivo .zip remoto no soportada directamente en load(): {url}. "
                "Descarga el archivo y extrae el CSV deseado localmente."
            )
        req = urllib.request.Request(url, headers={"User-Agent": f"datos-bo/{__version__}"})
        with _open_public_url(req, timeout=self.timeout, allow_http=False) as resp:
            ctype = str(resp.headers.get("Content-Type") or "").lower()
            raw = _read_bounded(resp, self.max_remote_bytes)
        if "zip" in ctype or raw.startswith(b"PK\x03\x04"):
            raise ValueError(
                f"Distribución en archivo .zip remoto no soportada directamente en load(): {url}. "
                "Descarga el archivo y extrae el CSV deseado localmente."
            )
        head = raw[:512].lstrip().lower()
        if "text/html" in ctype or head.startswith((b"<!doctype html", b"<html")):
            raise ValueError(
                f"La URL devolvió HTML en lugar de datos tabulares (posible bloqueo de login/Kaggle): {url}"
            )
        return raw, ctype

    def _apply_filters_and_limit(
        self,
        rows: list[dict[str, Any]],
        filters: Mapping[str, Any] | None,
        limit: int | None,
    ) -> list[dict[str, Any]]:
        out = rows
        if filters:
            filtered: list[dict[str, Any]] = []
            for r in out:
                ok = True
                for k, expected in filters.items():
                    actual = r.get(k)
                    if str(actual) != str(expected):
                        ok = False
                        break
                if ok:
                    filtered.append(r)
            out = filtered
        if limit is not None:
            if limit < 0:
                raise ValueError("limit debe ser >= 0")
            out = out[:limit]
        return out

    def load(
        self,
        target: str,
        *,
        resource: str | None = None,
        resource_name: str | None = None,
        filters: Mapping[str, Any] | None = None,
        limit: int | None = None,
        preview: bool = False,
        format: str = "records",
        as_df: bool = False,
    ) -> Any:
        """Load tabular data from Datos Bolivia in 1 line with fail-closed TLP/Dataspace & SHA-256 checks."""
        node = self.resolve_node(target)
        tier = node.get("access_tier_hint")
        rights = node.get("access_rights")
        if tier in ("L2", "L3") or rights == "NON_PUBLIC":
            raise PermissionError(
                f"{node['node_key']!r} es solo de descubrimiento ({tier or rights}); "
                "no permite descarga directa de filas."
            )

        node_key = str(node["node_key"])
        doc = self.get_doc(node_key) or {}
        col_types = {
            str(v["field_name"]): str(v.get("field_type") or "string")
            for v in (doc.get("inline_variables") or [])
            if isinstance(v, Mapping) and v.get("field_name")
        }

        if preview:
            prev = self.get_preview(node_key)
            if prev is None:
                raise ValueError(f"{node_key!r} no tiene vista previa local compilada en preview_pack.")
            rows = self._apply_filters_and_limit(self._rows_from_preview(prev), filters, limit)
            return _format_rows(rows, fmt=format, as_df=as_df)

        dist = self.resolve_distribution(node, doc, resource=resource, resource_name=resource_name)
        if dist is None:
            raise ValueError(f"{node_key!r} no declara distribuciones tabulares cargables.")

        ref = str(dist.get("ref") or "").strip()
        rel_path = str(dist.get("path") or "").strip()
        media_type = str(dist.get("media_type") or "").lower()

        if rel_path and not ref:
            # Local bundle asset: read full file from explicit staged/local bundle dir if available, verifying SHA-256
            slug = str(node["bundle_slug"])
            bundle_dir: Path | None = self._local_bundle_dirs.get(slug)
            if bundle_dir is None:
                bundles_root = self._local_bundles_root()
                if bundles_root is not None:
                    bundle_dir = bundles_root / slug
            if bundle_dir is not None and bundle_dir.is_dir():
                concept_rel = Path(str(node.get("rel_path") or "dataset.md"))
                cand = (bundle_dir / concept_rel.parent / rel_path).resolve()
                if not cand.is_file():
                    cand = (bundle_dir / rel_path.lstrip("/")).resolve()
                if bundle_dir.resolve() not in (cand, *cand.parents):
                    raise ValueError(f"ruta local fuera del bundle: {rel_path!r}")
                if cand.is_file():
                    raw = cand.read_bytes()
                    expected_sha = str(dist.get("sha256") or "").strip()
                    if self.verify_hashes and expected_sha:
                        actual_sha = hashlib.sha256(raw).hexdigest()
                        if actual_sha.lower() != expected_sha.lower():
                            raise ValueError(
                                f"SHA-256 mismatch en {cand}: esperado {expected_sha}, obtenido {actual_sha}"
                            )
                    if "parquet" in media_type or cand.suffix.lower() == ".parquet":
                        rows = self._read_parquet_bytes(raw, limit=limit if not filters else None)
                        rows = self._apply_filters_and_limit(rows, filters, limit)
                    else:
                        rows = self._parse_csv_bytes(raw, col_types, filters=filters, limit=limit)
                    return _format_rows(rows, fmt=format, as_df=as_df)

            # Remote HTTPS user without local knowledge/bundles/: permit ONLY non-truncated preview_pack
            prev = self.get_preview(node_key)
            if prev is not None:
                if prev.get("truncated"):
                    raise ValueError(
                        f"{node_key!r} solo tiene muestra truncada ({prev.get('rows_sampled')} filas) en este origen; "
                        "pasa preview=True explícitamente o usa el repositorio local para el archivo completo."
                    )
                rows = self._apply_filters_and_limit(self._rows_from_preview(prev), filters, limit)
                return _format_rows(rows, fmt=format, as_df=as_df)

            raise FileNotFoundError(f"distribución local {rel_path!r} no disponible para {node_key!r}")

        if not ref.startswith(("https://", "http://")):
            raise ValueError(f"distribución no soportada para {node_key!r}: {dist!r}")

        raw, ctype = self._download_remote_distribution(ref, media_type=media_type)
        expected_sha = str(dist.get("sha256") or "").strip()
        if self.verify_hashes and expected_sha:
            actual_sha = hashlib.sha256(raw).hexdigest()
            if actual_sha.lower() != expected_sha.lower():
                raise ValueError(
                    f"SHA-256 mismatch en descarga remota {ref}: esperado {expected_sha}, obtenido {actual_sha}"
                )
        ref_path = urllib.parse.urlparse(ref).path.lower()
        if "parquet" in media_type or "parquet" in ctype or ref_path.endswith(".parquet") or raw.startswith(b"PAR1"):
            rows = self._read_parquet_bytes(raw, limit=limit if not filters else None)
            rows = self._apply_filters_and_limit(rows, filters, limit)
        else:
            rows = self._parse_csv_bytes(raw, col_types, filters=filters, limit=limit)

        return _format_rows(rows, fmt=format, as_df=as_df)

    def preview(self, target: str, *, limit: int = 20, as_df: bool = False) -> Any:
        """Return quick local preview rows without downloading remote files."""
        return self.load(target, limit=limit, preview=True, as_df=as_df)

    def sql(
        self,
        query: str,
        *,
        tables: Mapping[str, str] | None = None,
        preview: bool = False,
        format: str = "records",
        as_df: bool = False,
    ) -> Any:
        """Execute DuckDB SQL over one or more catalog datasets registered as named tables."""
        try:
            import duckdb
        except ImportError as exc:
            raise ImportError(
                'sql() requiere duckdb. Instala con: pip install "datos-bo[duckdb]"'
            ) from exc

        con = duckdb.connect(":memory:")
        temp_paths: list[Path] = []
        seen_aliases: set[str] = set()
        try:
            for alias, target in (tables or {}).items():
                safe = _safe_alias(alias)
                if safe in seen_aliases:
                    raise ValueError(f"alias de tabla duplicado tras sanitizar: {safe!r}")
                seen_aliases.add(safe)
                rows = self.load(target, preview=preview, format="records")
                if not rows:
                    con.sql(f'CREATE OR REPLACE TABLE "{safe}" (empty VARCHAR); DELETE FROM "{safe}";')
                    continue
                fieldnames = list(rows[0].keys())
                with tempfile.NamedTemporaryFile(
                    mode="w", suffix=".csv", encoding="utf-8", newline="", delete=False
                ) as tmp:
                    writer = csv.DictWriter(tmp, fieldnames=fieldnames)
                    writer.writeheader()
                    for row in rows:
                        writer.writerow({k: ("" if row.get(k) is None else row.get(k)) for k in fieldnames})
                    tmp_path = Path(tmp.name)
                temp_paths.append(tmp_path)
                rel_csv = con.read_csv(str(tmp_path), header=True)
                con.register(safe, rel_csv)
            rel = con.sql(query)
            if rel is None:
                return _format_rows([], fmt=format, as_df=as_df)
            seen_cols: dict[str, int] = {}
            cols: list[str] = []
            for raw_col in rel.columns:
                count = seen_cols.get(raw_col, 0) + 1
                seen_cols[raw_col] = count
                cols.append(raw_col if count == 1 else f"{raw_col}_{count}")
            out_rows = [
                {cols[i]: _normalize_record_value(r[i]) for i in range(len(cols))}
                for r in rel.fetchall()
            ]
            return _format_rows(out_rows, fmt=format, as_df=as_df)
        finally:
            con.close()
            for p in temp_paths:
                p.unlink(missing_ok=True)

    # ── Semantic Joins & Verified Crosswalks ───────────────────────────────────────

    def _predicate_for_variable(self, variable_node_key: str | None, classification_node_key: str) -> str:
        if not variable_node_key:
            return "skos:closeMatch"
        preds = self._fast_indexes()["edge_preds_by_pair"].get((variable_node_key, classification_node_key)) or []
        if "skos:exactMatch" in preds:
            return "skos:exactMatch"
        if "skos:closeMatch" in preds:
            return "skos:closeMatch"
        for p in preds:
            if p.startswith("skos:"):
                return p
        return preds[0] if preds else "skos:closeMatch"

    def _find_eligible_crosswalk(
        self,
        classification_node_key: str,
        field_type: str,
    ) -> dict[str, Any] | None:
        """Locate a verified Crosswalk linked to classification_node_key compatible with field_type."""
        is_numeric_col = field_type.lower() in _NUMERIC_TYPES
        idx = self._fast_indexes()
        cw_nodes = idx["cw_nodes"]
        if not cw_nodes:
            return None

        linked_cws = idx["edge_sources_by_target"].get(classification_node_key) or set()
        if not linked_cws:
            return None

        for cw in cw_nodes:
            if (
                cw.get("access_tier_hint") in ("L2", "L3")
                or cw.get("access_rights") == "NON_PUBLIC"
                or (self.enforce_llm_context and not is_node_mcp_allowed(cw))
            ):
                continue
            cw_key = str(cw["node_key"])
            if cw_key not in linked_cws:
                continue
            # Inspect sample/source_code domain so string-name crosswalks NEVER bind to integer ID columns
            rows = self._load_crosswalk_rows(cw_key, allow_truncated_preview=True)
            if not rows:
                continue
            codes = [
                str(r["source_code"]).strip()
                for r in rows
                if r.get("source_code") is not None and str(r["source_code"]).strip() != ""
            ]
            cw_is_numeric = bool(codes) and all(c.isdigit() for c in codes)
            if is_numeric_col and not cw_is_numeric:
                continue
            if not is_numeric_col and cw_is_numeric:
                continue
            non_bij = sorted(
                {
                    str(r.get("cardinality") or "").strip()
                    for r in rows
                    if str(r.get("cardinality") or "").strip() in _NON_BIJECTIVE_CARDINALITIES
                }
            )
            return {
                "crosswalk_node_key": cw_key,
                "title": cw.get("title") or cw_key,
                "non_bijective_cardinalities": non_bij,
                "rows": rows,
            }
        return None

    def _load_crosswalk_rows(
        self,
        cw_node_key: str,
        *,
        allow_truncated_preview: bool = False,
    ) -> list[dict[str, Any]]:
        is_bound_method = hasattr(self.load, "__func__") and hasattr(self.get_preview, "__func__")
        nodes_id = id(self._table_cache.get("catalog_nodes")) if "catalog_nodes" in self._table_cache else 0
        cache_key = (cw_node_key, allow_truncated_preview, nodes_id)
        if is_bound_method and cache_key in self._cw_rows_cache:
            return self._cw_rows_cache[cache_key]
        try:
            rows = list(self.load(cw_node_key, format="records"))
            if is_bound_method:
                self._cw_rows_cache[cache_key] = rows
            return rows
        except FileNotFoundError:
            prev = self.get_preview(cw_node_key)
            if prev is not None and (not prev.get("truncated") or allow_truncated_preview):
                rows = self._rows_from_preview(prev)
                if is_bound_method:
                    self._cw_rows_cache[cache_key] = rows
                return rows
            return []
        except ValueError as exc:
            if allow_truncated_preview and "muestra truncada" in str(exc):
                prev = self.get_preview(cw_node_key)
                if prev is not None and prev.get("rows"):
                    rows = self._rows_from_preview(prev)
                    if is_bound_method:
                        self._cw_rows_cache[cache_key] = rows
                    return rows
            raise

    def _plan_join(
        self,
        left: str,
        right: str,
        *,
        on: str,
        allow_close_match: bool = False,
    ) -> dict[str, Any]:
        left_node = self.resolve_node(left)
        right_node = self.resolve_node(right)
        left_key = str(left_node["node_key"])
        right_key = str(right_node["node_key"])

        cls_vars = self._fast_indexes()["vars_by_cls"].get(on) or []
        left_vars = [v for v in cls_vars if v.get("owner_node_key") == left_key]
        right_vars = [v for v in cls_vars if v.get("owner_node_key") == right_key]

        if not left_vars:
            raise ValueError(f"{left_key!r} no tiene ninguna variable clasificada con {on!r}")
        if not right_vars:
            raise ValueError(f"{right_key!r} no tiene ninguna variable clasificada con {on!r}")

        lv, rv = left_vars[0], right_vars[0]
        l_pred = self._predicate_for_variable(lv.get("variable_node_key"), on)
        r_pred = self._predicate_for_variable(rv.get("variable_node_key"), on)

        l_cw = self._find_eligible_crosswalk(on, str(lv.get("field_type") or "string")) if l_pred != "skos:exactMatch" else None
        r_cw = self._find_eligible_crosswalk(on, str(rv.get("field_type") or "string")) if r_pred != "skos:exactMatch" else None

        unbridged: list[str] = []
        if l_pred != "skos:exactMatch" and l_cw is None:
            unbridged.append(f"{left_key}.{lv['field_name']} ({lv.get('field_type')}, {l_pred})")
        if r_pred != "skos:exactMatch" and r_cw is None:
            unbridged.append(f"{right_key}.{rv['field_name']} ({rv.get('field_type')}, {r_pred})")

        if unbridged and not allow_close_match:
            raise ValueError(
                f"Cruce estricto bloqueado sobre {on!r}: falta un Crosswalk verificado compatible para "
                f"{', '.join(unbridged)}. Publica un Crosswalk o pasa allow_close_match=True explícitamente."
            )

        mode = "exact"
        if unbridged:
            mode = "close_match_approx"
        elif l_cw or r_cw:
            mode = "crosswalk"

        return {
            "classification": on,
            "mode": mode,
            "left_node": left_node,
            "right_node": right_node,
            "left_var": lv,
            "right_var": rv,
            "left_predicate": l_pred,
            "right_predicate": r_pred,
            "left_crosswalk": l_cw,
            "right_crosswalk": r_cw,
        }

    def extract_classification_concepts(self, classification_key: str) -> list[dict[str, Any]]:
        """Extract canonical shared concepts and aliases for a classification (matching semanticJoins.ts)."""
        width = _classification_code_width(classification_key)

        def _pad_code(raw_code: str) -> str:
            clean = raw_code.strip()
            if width > 0 and clean.isdigit():
                return clean.zfill(width)
            return clean

        edges = self.edges() if self.enforce_llm_context else self._load_table("catalog_edges")
        linked_cw_keys = {
            str(e["source_node_key"])
            for e in edges
            if e.get("target_node_key") == classification_key
        }
        aliases_by_code: dict[str, list[str]] = {}
        cw_nodes = [
            n
            for n in (self.nodes() if self.enforce_llm_context else self._load_table("catalog_nodes"))
            if n.get("okf_type") == "Crosswalk" and str(n.get("node_key")) in linked_cw_keys
        ]
        for cw in cw_nodes:
            cw_key = str(cw["node_key"])
            prev = self.get_preview(cw_key)
            if prev and prev.get("rows") and not prev.get("truncated"):
                rows = self._rows_from_preview(prev)
            else:
                rows = self._load_crosswalk_rows(cw_key, allow_truncated_preview=True)
            for r in rows:
                src = str(r.get("source_code") or "").strip()
                tgt = _pad_code(str(r.get("target_code") or ""))
                if not src or not tgt:
                    continue
                bucket = aliases_by_code.setdefault(tgt, [])
                if src not in bucket:
                    bucket.append(src)

        cls_preview = self.get_preview(classification_key)
        cls_rows: list[dict[str, Any]] = []
        col_names: list[str] = []
        if cls_preview and cls_preview.get("rows") and not cls_preview.get("truncated"):
            col_names = [str(c["name"]) for c in (cls_preview.get("columns") or [])]
            cls_rows = self._rows_from_preview(cls_preview)
        else:
            try:
                cls_rows = list(self.load(classification_key, format="records"))
                col_names = list(cls_rows[0].keys()) if cls_rows else []
            except (KeyError, ValueError, PermissionError, FileNotFoundError):
                jg_cls = (self.join_graph().get("classifications") or {}).get(classification_key)
                if isinstance(jg_cls, Mapping) and isinstance(jg_cls.get("concepts"), list) and jg_cls["concepts"]:
                    return [
                        {
                            "code": _pad_code(str(c.get("code") or "")),
                            "canonical_name": str(c.get("canonical_name") or c.get("code") or ""),
                            "label": str(c.get("label") or c.get("canonical_name") or c.get("code") or ""),
                            "aliases": list(c.get("aliases") or []),
                        }
                        for c in jg_cls["concepts"]
                        if isinstance(c, Mapping) and c.get("code")
                    ]
                if cls_preview and cls_preview.get("rows"):
                    col_names = [str(c["name"]) for c in (cls_preview.get("columns") or [])]
                    cls_rows = self._rows_from_preview(cls_preview)
                else:
                    cls_rows = []

        out: list[dict[str, Any]] = []
        if cls_rows and col_names:
            code_col = next((c for c in col_names if _CODE_COL_RE.match(c)), col_names[0])
            label_col = next(
                (c for c in col_names if _LABEL_COL_RE.match(c)),
                col_names[1] if len(col_names) > 1 else col_names[0],
            )
            alias_cols = [c for c in col_names if _ALIAS_COL_RE.match(c)]
            seen: set[str] = set()
            for r in cls_rows:
                code = _pad_code(str(r.get(code_col) or ""))
                if not code or code in seen:
                    continue
                seen.add(code)
                canonical = str(r.get(label_col) or code).strip()
                label = format_shared_concept_label(classification_key, canonical)
                aliases: list[str] = []
                for cand in [canonical, *(str(r.get(ac) or "").strip() for ac in alias_cols), *aliases_by_code.get(code, [])]:
                    if cand and cand not in aliases:
                        aliases.append(cand)
                out.append(
                    {
                        "code": code,
                        "canonical_name": canonical,
                        "label": label,
                        "aliases": aliases,
                    }
                )
            return out

        jg_cls = (self.join_graph().get("classifications") or {}).get(classification_key)
        if isinstance(jg_cls, Mapping) and isinstance(jg_cls.get("concepts"), list) and jg_cls["concepts"]:
            return [
                {
                    "code": _pad_code(str(c.get("code") or "")),
                    "canonical_name": str(c.get("canonical_name") or c.get("code") or ""),
                    "label": str(c.get("label") or c.get("canonical_name") or c.get("code") or ""),
                    "aliases": list(c.get("aliases") or []),
                }
                for c in jg_cls["concepts"]
                if isinstance(c, Mapping) and c.get("code")
            ]

        for code, alias_list in sorted(aliases_by_code.items()):
            canonical = alias_list[0] if alias_list else code
            out.append(
                {
                    "code": code,
                    "canonical_name": canonical,
                    "label": format_shared_concept_label(classification_key, canonical),
                    "aliases": list(alias_list),
                }
            )
        return out

    def resolve_classification_concept(self, classification_key: str, concept: str) -> dict[str, Any]:
        """Resolve a human label, alias, canonical name, or code to its canonical concept dict."""
        want = _fold_spanish(concept)
        if not want:
            raise ValueError("concept no puede estar vacío")
        concepts = self.extract_classification_concepts(classification_key)
        width = _classification_code_width(classification_key)
        want_padded = want.zfill(width) if width > 0 and want.isdigit() else want

        for item in concepts:
            code = str(item["code"]).strip()
            code_f = _fold_spanish(code)
            candidates = {
                code_f,
                _fold_spanish(str(item["canonical_name"])),
                _fold_spanish(str(item["label"])),
                *(_fold_spanish(str(a)) for a in item.get("aliases") or []),
            }
            if want in candidates or want_padded in candidates:
                return item

        sample = ", ".join(str(c["label"]) for c in concepts[:10])
        raise ValueError(
            f"concepto {concept!r} no encontrado en {classification_key!r}. "
            f"Ejemplos válidos: {sample}"
        )

    def classification_coverage(self, classification_key: str) -> dict[str, Any]:
        """Return datasets, views, and concepts linked to a classification (respecting LLM governance)."""
        allowed = self._allowed_node_keys() if self.enforce_llm_context else None
        jg = self.join_graph()
        cls_entry = (jg.get("classifications") or {}).get(classification_key)
        nodes_by_key = {str(n["node_key"]): n for n in self.nodes()}

        if isinstance(cls_entry, Mapping):
            title = str(cls_entry.get("title") or classification_key)
            raw_datasets = [
                dict(d)
                for d in (cls_entry.get("datasets") or [])
                if isinstance(d, Mapping)
                and (allowed is None or str(d.get("node_key") or "") in allowed)
            ]
            raw_views = [
                dict(v)
                for v in (cls_entry.get("views") or [])
                if isinstance(v, Mapping)
                and (allowed is None or str(v.get("node_key") or "") in allowed)
            ]
            raw_concepts = [dict(c) for c in (cls_entry.get("concepts") or []) if isinstance(c, Mapping)]
        else:
            c_node = nodes_by_key.get(classification_key)
            title = str((c_node or {}).get("title") or classification_key)
            raw_datasets = []
            raw_views = []
            raw_concepts = self.extract_classification_concepts(classification_key)

        if not raw_datasets:
            seen_ds: set[str] = set()
            for v in self.variables(classification=classification_key):
                ok = str(v.get("owner_node_key") or "")
                if not ok or ok in seen_ds:
                    continue
                node = nodes_by_key.get(ok)
                if not node or node.get("okf_type") == "Crosswalk":
                    continue
                seen_ds.add(ok)
                raw_datasets.append(
                    {
                        "node_key": ok,
                        "bundle_slug": str(node.get("bundle_slug") or ""),
                        "title": str(node.get("title") or ok),
                        "okf_type": str(node.get("okf_type") or "Dataset"),
                        "field_name": str(v.get("field_name") or ""),
                        "resource_name": str(v.get("resource_name") or "") or None,
                        "predicate": self._predicate_for_variable(v.get("variable_node_key"), classification_key),
                        "mode": "exact",
                        "crosswalk_node_key": None,
                        "coverage_mode": "declared",
                    }
                )

        return {
            "classification": classification_key,
            "title": title,
            "datasets": raw_datasets,
            "views": raw_views,
            "concepts": raw_concepts,
        }

    def concept_coverage(self, classification_key: str, concept: str) -> dict[str, Any]:
        """Return datasets and curated views containing a specific entity/municipality/shared concept."""
        resolved = self.resolve_classification_concept(classification_key, concept)
        code = str(resolved["code"]).strip()
        allowed = self._allowed_node_keys() if self.enforce_llm_context else None
        cls_cov = self.classification_coverage(classification_key)

        jg_concept = next(
            (c for c in cls_cov["concepts"] if str(c.get("code") or "").strip() == code),
            None,
        )
        if jg_concept and isinstance(jg_concept.get("present_in"), list):
            datasets = [
                dict(p)
                for p in jg_concept["present_in"]
                if isinstance(p, Mapping)
                and (allowed is None or str(p.get("node_key") or "") in allowed)
            ]
        else:
            datasets = [
                {
                    "node_key": d["node_key"],
                    "bundle_slug": d["bundle_slug"],
                    "title": d["title"],
                    "field_name": d["field_name"],
                    "coverage_mode": "declared",
                    "observed_rows": None,
                }
                for d in cls_cov["datasets"]
            ]

        present_keys = {str(d["node_key"]) for d in datasets}
        if jg_concept and isinstance(jg_concept.get("view_node_keys"), list):
            allowed_vkeys = {
                str(vk) for vk in jg_concept["view_node_keys"] if allowed is None or str(vk) in allowed
            }
            views = [v for v in cls_cov["views"] if str(v.get("node_key") or "") in allowed_vkeys]
        else:
            views = [
                v
                for v in cls_cov["views"]
                if any(sk in present_keys for sk in (v.get("source_node_keys") or []))
            ]

        observed_datasets = sum(1 for d in datasets if d.get("coverage_mode") == "observed")
        declared_datasets = sum(1 for d in datasets if d.get("coverage_mode") != "observed")
        total_observed_rows = sum(int(d.get("observed_rows") or 0) for d in datasets)

        return {
            "classification": classification_key,
            "classification_title": cls_cov["title"],
            "concept": {
                "code": code,
                "canonical_name": resolved["canonical_name"],
                "label": resolved["label"],
                "aliases": list(resolved.get("aliases") or []),
            },
            "datasets": datasets,
            "views": views,
            "coverage": {
                "observed_datasets": observed_datasets,
                "declared_datasets": declared_datasets,
                "total_datasets": len(datasets),
                "total_observed_rows": total_observed_rows,
                "total_views": len(views),
            },
        }

    def pick_primary_metric_field(
        self,
        node_key: str,
        resource_name: str | None = None,
        join_key_field: str | None = None,
    ) -> str | None:
        """Select a primary numeric metric field excluding IDs/coordinates/calendar columns."""
        candidates: list[dict[str, Any]] = []
        for v in self._fast_indexes()["vars_by_owner"].get(node_key) or []:
            if resource_name and v.get("resource_name") and v.get("resource_name") != resource_name:
                continue
            fname = str(v.get("field_name") or "")
            if not fname or (join_key_field and fname == join_key_field):
                continue
            if str(v.get("field_type") or "").lower() not in _NUMERIC_TYPES:
                continue
            if _NON_METRIC_NAME_RE.search(fname):
                continue
            candidates.append(v)
        if not candidates:
            return None
        preferred = next(
            (v for v in candidates if _PREFERRED_METRIC_RE.search(str(v.get("field_name") or ""))),
            None,
        )
        return str((preferred or candidates[0])["field_name"])

    def joinable(self, target: str, *, on: str | None = None) -> list[dict[str, Any]]:
        """List all catalog datasets that share a semantic classification with target."""
        node = self.resolve_node(target)
        src_key = str(node["node_key"])
        idx = self._fast_indexes()
        owner_vars = idx["vars_by_owner"].get(src_key) or []
        src_vars = [
            v
            for v in owner_vars
            if v.get("classification_node_key")
            and (on is None or v.get("classification_node_key") == on)
            and (
                on is not None
                or node.get("okf_type") != "Classification"
                or str(v.get("classification_node_key") or "") == src_key
            )
        ]
        if not src_vars:
            return []

        nodes_by_key = idx["nodes_by_key"]
        vars_by_cls = idx["vars_by_cls"]
        suggestions: list[dict[str, Any]] = []
        seen: set[tuple[str, str]] = set()

        for sv in src_vars:
            cls_key = str(sv["classification_node_key"])
            s_pred = self._predicate_for_variable(sv.get("variable_node_key"), cls_key)
            s_cw = self._find_eligible_crosswalk(cls_key, str(sv.get("field_type") or "string")) if s_pred != "skos:exactMatch" else None

            for tv in vars_by_cls.get(cls_key) or []:
                t_key = str(tv["owner_node_key"])
                if t_key == src_key:
                    continue
                t_node = nodes_by_key.get(t_key, {})
                if (
                    not t_node
                    or t_node.get("okf_type") == "Crosswalk"
                    or (t_node.get("okf_type") == "Classification" and t_key != cls_key)
                    or t_node.get("access_tier_hint") in ("L2", "L3")
                    or t_node.get("access_rights") == "NON_PUBLIC"
                    or (self.enforce_llm_context and not is_node_mcp_allowed(t_node))
                ):
                    continue
                pair = (t_key, cls_key)
                if pair in seen:
                    continue
                seen.add(pair)
                t_pred = self._predicate_for_variable(tv.get("variable_node_key"), cls_key)
                t_cw = self._find_eligible_crosswalk(cls_key, str(tv.get("field_type") or "string")) if t_pred != "skos:exactMatch" else None

                unbridged = (s_pred != "skos:exactMatch" and s_cw is None) or (
                    t_pred != "skos:exactMatch" and t_cw is None
                )
                if unbridged:
                    mode = "close_match_requires_opt_in"
                elif s_cw or t_cw:
                    mode = "crosswalk"
                else:
                    mode = "exact"

                non_bij = sorted(
                    set((s_cw or {}).get("non_bijective_cardinalities") or [])
                    | set((t_cw or {}).get("non_bijective_cardinalities") or [])
                )

                suggestions.append(
                    {
                        "target_node_key": t_key,
                        "target_title": t_node.get("title") or t_key,
                        "classification": cls_key,
                        "mode": mode,
                        "strict_allowed": not unbridged,
                        "source_field": sv["field_name"],
                        "target_field": tv["field_name"],
                        "source_predicate": s_pred,
                        "target_predicate": t_pred,
                        "crosswalk_node_key": (s_cw or t_cw or {}).get("crosswalk_node_key"),
                        "left_crosswalk_node_key": (s_cw or {}).get("crosswalk_node_key"),
                        "right_crosswalk_node_key": (t_cw or {}).get("crosswalk_node_key"),
                        "non_bijective_cardinalities": non_bij,
                    }
                )

        suggestions.sort(key=lambda s: (0 if s["strict_allowed"] else 1, s["classification"], s["target_node_key"]))
        return suggestions

    def join_sql(
        self,
        left: str,
        right: str,
        *,
        on: str,
        how: str = "inner",
        allow_close_match: bool = False,
        strategy: Literal["raw", "aggregated"] = "raw",
        concept: str | None = None,
        _concept_placeholders: bool = False,
    ) -> str:
        """Generate deterministic DuckDB SQL JOIN (raw or pre-aggregated CTE with optional concept filter)."""
        if strategy not in ("raw", "aggregated"):
            raise ValueError(f"strategy={strategy!r} no soportada; usa 'raw' o 'aggregated'")
        if how not in ("inner", "left"):
            raise ValueError(f"how={how!r} no soportado; usa 'inner' o 'left'")
        join_kw = "LEFT JOIN" if how == "left" else "JOIN"

        plan = self._plan_join(left, right, on=on, allow_close_match=allow_close_match)
        l_tbl = _safe_alias(str(plan["left_node"]["bundle_slug"]))
        r_tbl = _safe_alias(str(plan["right_node"]["bundle_slug"]))
        if l_tbl == r_tbl:
            r_tbl = f"{r_tbl}_right"

        lf_name = str(plan["left_var"]["field_name"])
        rf_name = str(plan["right_var"]["field_name"])
        lf = _sql_ident(lf_name)
        rf = _sql_ident(rf_name)
        l_type = str(plan["left_var"].get("field_type") or "string").lower()
        r_type = str(plan["right_var"].get("field_type") or "string").lower()
        width = _classification_code_width(on)

        resolved_concept: dict[str, Any] | None = None
        if concept is not None and not _concept_placeholders:
            resolved_concept = self.resolve_classification_concept(on, concept)

        def _norm_expr(alias: str, col: str, ftype: str) -> str:
            if width > 0 and ftype in _NUMERIC_TYPES:
                return f"LPAD(CAST(COALESCE(TRY_CAST({alias}.{col} AS BIGINT), {alias}.{col}) AS VARCHAR), {width}, '0')"
            if ftype in _NUMERIC_TYPES:
                return f"CAST(COALESCE(TRY_CAST({alias}.{col} AS BIGINT), {alias}.{col}) AS VARCHAR)"
            return f"UPPER(TRIM(CAST({alias}.{col} AS VARCHAR)))"

        def _code_compare_literal(code_val: str, ftype: str) -> str:
            if _concept_placeholders:
                return "UPPER(TRIM({{CONCEPT_CODE_SQL}}))"
            clean_code = code_val.strip()
            if width > 0 and ftype in _NUMERIC_TYPES and clean_code.isdigit():
                return f"'{_escape_sql_literal(clean_code.zfill(width))}'"
            return f"UPPER(TRIM('{_escape_sql_literal(clean_code)}'))"

        l_cw = plan["left_crosswalk"]
        r_cw = plan["right_crosswalk"]

        if strategy == "aggregated":
            header_lines = [
                f"-- source: {_sanitize_sql_comment(str(plan['left_node']['node_key']))} ({plan['left_predicate']})",
                f"-- right: {_sanitize_sql_comment(str(plan['right_node']['node_key']))} ({plan['right_predicate']})",
                f"-- classification: {_sanitize_sql_comment(on)} (mode={plan['mode']}, strategy=aggregated_subquery)",
            ]
            if _concept_placeholders:
                header_lines.append(
                    "-- concepto compartido: {{CONCEPT_LABEL_SQL}} (resuelto automáticamente vía crosswalk)"
                )
            elif resolved_concept is not None:
                header_lines.append(
                    f"-- concepto compartido: {_sanitize_sql_comment(str(resolved_concept['label']))} "
                    "(resuelto automáticamente vía crosswalk sin memorizar código)"
                )
            header = "\n".join(header_lines) + "\n"

            left_key_expr = (
                "UPPER(TRIM(CAST(cwl.target_code AS VARCHAR)))"
                if l_cw
                else _norm_expr("a", lf, l_type)
            )
            right_key_expr = (
                "UPPER(TRIM(CAST(cwr.target_code AS VARCHAR)))"
                if r_cw
                else _norm_expr("b", rf, r_type)
            )

            left_metric = self.pick_primary_metric_field(
                str(plan["left_node"]["node_key"]),
                str(plan["left_var"].get("resource_name") or "") or None,
                lf_name,
            )
            right_metric = self.pick_primary_metric_field(
                str(plan["right_node"]["node_key"]),
                str(plan["right_var"].get("resource_name") or "") or None,
                rf_name,
            )

            left_count_alias = _safe_alias(f"{l_tbl}_registros")
            right_count_alias = _safe_alias(f"{r_tbl}_registros")
            left_metric_alias = _safe_alias(f"{l_tbl}_{left_metric}") if left_metric else None
            right_metric_alias = _safe_alias(f"{r_tbl}_{right_metric}") if right_metric else None

            left_selects = [
                f"    {left_key_expr} AS concepto_clave",
                f"    COUNT(*) AS {_sql_ident(left_count_alias)}",
            ]
            if left_metric and left_metric_alias:
                left_selects.append(
                    f"    ROUND(SUM(TRY_CAST(a.{_sql_ident(left_metric)} AS DOUBLE)), 2) AS {_sql_ident(left_metric_alias)}"
                )

            right_selects = [
                f"    {right_key_expr} AS concepto_clave",
                f"    COUNT(*) AS {_sql_ident(right_count_alias)}",
            ]
            if right_metric and right_metric_alias:
                right_selects.append(
                    f"    ROUND(SUM(TRY_CAST(b.{_sql_ident(right_metric)} AS DOUBLE)), 2) AS {_sql_ident(right_metric_alias)}"
                )

            left_from = (
                f'  FROM "{l_tbl}" a\n'
                f'  JOIN "cw_left" cwl ON UPPER(TRIM(CAST(a.{lf} AS VARCHAR))) = UPPER(TRIM(CAST(cwl.source_code AS VARCHAR)))'
                if l_cw
                else f'  FROM "{l_tbl}" a'
            )
            right_from = (
                f'  FROM "{r_tbl}" b\n'
                f'  JOIN "cw_right" cwr ON UPPER(TRIM(CAST(b.{rf} AS VARCHAR))) = UPPER(TRIM(CAST(cwr.source_code AS VARCHAR)))'
                if r_cw
                else f'  FROM "{r_tbl}" b'
            )

            has_concept = _concept_placeholders or (resolved_concept is not None)
            code_str = str(resolved_concept["code"]) if resolved_concept else ""
            left_where = (
                f"\n  WHERE {left_key_expr} = {_code_compare_literal(code_str, 'string' if l_cw else l_type)}"
                if has_concept
                else ""
            )
            right_where = (
                f"\n  WHERE {right_key_expr} = {_code_compare_literal(code_str, 'string' if r_cw else r_type)}"
                if has_concept
                else ""
            )

            merged_key = "COALESCE(l.concepto_clave, r.concepto_clave)"
            case_expr: str | None = None
            if _concept_placeholders:
                case_expr = "{{CONCEPT_LABEL_SQL}}"
            elif resolved_concept is not None:
                case_expr = f"'{_escape_sql_literal(_sanitize_sql_comment(str(resolved_concept['label'])))}'"
            else:
                concepts = self.extract_classification_concepts(on)
                if 0 < len(concepts) <= 60:
                    whens = "\n".join(
                        f"    WHEN '{_escape_sql_literal(str(c['code']).strip().upper())}' "
                        f"THEN '{_escape_sql_literal(_sanitize_sql_comment(str(c['label'])))}'"
                        for c in concepts
                    )
                    case_expr = f"CASE {merged_key}\n{whens}\n    ELSE {merged_key}\n  END"

            outer_selects: list[str] = []
            if case_expr:
                outer_selects.append(f"  {case_expr} AS concepto_compartido")
            outer_selects.append(f"  {merged_key} AS concepto_clave")
            outer_selects.append(
                f"  COALESCE(l.{_sql_ident(left_count_alias)}, 0) AS {_sql_ident(left_count_alias)}"
            )
            if left_metric_alias:
                outer_selects.append(f"  l.{_sql_ident(left_metric_alias)}")
            outer_selects.append(
                f"  COALESCE(r.{_sql_ident(right_count_alias)}, 0) AS {_sql_ident(right_count_alias)}"
            )
            if right_metric_alias:
                outer_selects.append(f"  r.{_sql_ident(right_metric_alias)}")

            order_col = right_metric_alias or right_count_alias
            left_sel_sql = ",\n".join(left_selects)
            right_sel_sql = ",\n".join(right_selects)
            outer_sel_sql = ",\n".join(outer_selects)
            return (
                f"{header}"
                f"WITH left_ctx AS (\n"
                f"  SELECT\n{left_sel_sql}\n"
                f"{left_from}{left_where}\n"
                f"  GROUP BY 1\n"
                f"),\n"
                f"right_ctx AS (\n"
                f"  SELECT\n{right_sel_sql}\n"
                f"{right_from}{right_where}\n"
                f"  GROUP BY 1\n"
                f")\n"
                f"SELECT\n{outer_sel_sql}\n"
                f"FROM left_ctx l\n"
                f"FULL OUTER JOIN right_ctx r ON l.concepto_clave = r.concepto_clave\n"
                f"ORDER BY {_sql_ident(order_col)} DESC NULLS LAST\n"
                f"LIMIT 200;"
            )

        # RAW STRATEGY (backward compatible when concept is None)
        header = (
            f"-- source: {plan['left_node']['node_key']} ({plan['left_predicate']})\n"
            f"-- right: {plan['right_node']['node_key']} ({plan['right_predicate']})\n"
            f"-- classification: {on} (mode={plan['mode']})\n"
        )
        has_concept = _concept_placeholders or (resolved_concept is not None)
        if _concept_placeholders:
            header += "-- concepto compartido: {{CONCEPT_LABEL_SQL}}\n"
            select_cols = "{{CONCEPT_LABEL_SQL}} AS concepto_compartido, a.*, b.*"
        elif resolved_concept is not None:
            lbl = _escape_sql_literal(_sanitize_sql_comment(str(resolved_concept["label"])))
            header += f"-- concepto compartido: {_sanitize_sql_comment(str(resolved_concept['label']))}\n"
            select_cols = f"'{lbl}' AS concepto_compartido, a.*, b.*"
        else:
            select_cols = "a.*, b.*"

        code_str = str(resolved_concept["code"]) if resolved_concept else ""

        if l_cw and not r_cw:
            where = (
                f"\nWHERE UPPER(TRIM(CAST(cw_left.target_code AS VARCHAR))) = {_code_compare_literal(code_str, 'string')}"
                if has_concept
                else ""
            )
            return (
                f"{header}"
                f"SELECT {select_cols}\n"
                f'FROM "{l_tbl}" a\n'
                f'{join_kw} "cw_left" cw_left ON UPPER(TRIM(CAST(a.{lf} AS VARCHAR))) = UPPER(TRIM(CAST(cw_left.source_code AS VARCHAR)))\n'
                f'{join_kw} "{r_tbl}" b ON {_norm_expr("b", rf, r_type)} = CAST(cw_left.target_code AS VARCHAR){where};'
            )
        if r_cw and not l_cw:
            where = (
                f"\nWHERE UPPER(TRIM(CAST(cw_right.target_code AS VARCHAR))) = {_code_compare_literal(code_str, 'string')}"
                if has_concept
                else ""
            )
            return (
                f"{header}"
                f"SELECT {select_cols}\n"
                f'FROM "{l_tbl}" a\n'
                f'{join_kw} "cw_right" cw_right ON {_norm_expr("a", lf, l_type)} = CAST(cw_right.target_code AS VARCHAR)\n'
                f'{join_kw} "{r_tbl}" b ON UPPER(TRIM(CAST(b.{rf} AS VARCHAR))) = UPPER(TRIM(CAST(cw_right.source_code AS VARCHAR))){where};'
            )
        if l_cw and r_cw:
            where = (
                f"\nWHERE UPPER(TRIM(CAST(cw_left.target_code AS VARCHAR))) = {_code_compare_literal(code_str, 'string')}"
                if has_concept
                else ""
            )
            return (
                f"{header}"
                f"SELECT {select_cols}\n"
                f'FROM "{l_tbl}" a\n'
                f'{join_kw} "cw_left" cw_left ON UPPER(TRIM(CAST(a.{lf} AS VARCHAR))) = UPPER(TRIM(CAST(cw_left.source_code AS VARCHAR)))\n'
                f'{join_kw} "cw_right" cw_right ON CAST(cw_left.target_code AS VARCHAR) = CAST(cw_right.target_code AS VARCHAR)\n'
                f'{join_kw} "{r_tbl}" b ON UPPER(TRIM(CAST(b.{rf} AS VARCHAR))) = UPPER(TRIM(CAST(cw_right.source_code AS VARCHAR))){where};'
            )
        where = (
            f"\nWHERE {_norm_expr('a', lf, l_type)} = {_code_compare_literal(code_str, l_type)}"
            if has_concept
            else ""
        )
        return (
            f"{header}"
            f"SELECT {select_cols}\n"
            f'FROM "{l_tbl}" a\n'
            f'{join_kw} "{r_tbl}" b ON {_norm_expr("a", lf, l_type)} = {_norm_expr("b", rf, r_type)}{where};'
        )

    def join(
        self,
        left: str,
        right: str,
        *,
        on: str,
        how: str = "inner",
        allow_close_match: bool = False,
        concept: str | None = None,
        left_resource: str | None = None,
        right_resource: str | None = None,
        limit: int | None = None,
        preview: bool = False,
        format: str = "records",
        as_df: bool = False,
    ) -> Any:
        """Semantically join two catalog datasets on a shared classification (strict by default)."""
        if how not in ("inner", "left"):
            raise ValueError(f"how={how!r} no soportado; usa 'inner' o 'left'")
        if limit is not None and limit < 0:
            raise ValueError("limit debe ser >= 0")

        plan = self._plan_join(left, right, on=on, allow_close_match=allow_close_match)
        target_concept_code: str | None = None
        if concept is not None:
            resolved = self.resolve_classification_concept(on, concept)
            width_c = _classification_code_width(on)
            raw_code = str(resolved["code"]).strip()
            target_concept_code = raw_code.zfill(width_c) if width_c > 0 and raw_code.isdigit() else _fold_spanish(raw_code)

        lv = plan["left_var"]
        rv = plan["right_var"]
        l_rows: list[dict[str, Any]] = self.load(
            str(plan["left_node"]["node_key"]),
            resource=left_resource,
            resource_name=str(lv.get("resource_name") or "") or None,
            preview=preview,
            format="records",
        )
        r_rows: list[dict[str, Any]] = self.load(
            str(plan["right_node"]["node_key"]),
            resource=right_resource,
            resource_name=str(rv.get("resource_name") or "") or None,
            preview=preview,
            format="records",
        )

        if len(l_rows) > MAX_JOIN_SCAN_ROWS or len(r_rows) > MAX_JOIN_SCAN_ROWS:
            raise ValueError(
                f"cruce excede el límite de seguridad de {MAX_JOIN_SCAN_ROWS} filas por tabla "
                f"(izquierda={len(l_rows)}, derecha={len(r_rows)}); usa join_sql() con DuckDB."
            )

        width = _classification_code_width(on)
        l_field = str(lv["field_name"])
        r_field = str(rv["field_name"])
        l_type = str(lv.get("field_type") or "string")
        r_type = str(rv.get("field_type") or "string")

        def _build_cw_map(cw_info: Mapping[str, Any] | None) -> dict[str, list[str]]:
            if not cw_info:
                return {}
            # Deduplicate normalized (accent-folded) source_code -> target_code so POTOSI/POTOSÍ never double rows
            mapping: dict[str, list[str]] = {}
            for row in cw_info["rows"]:
                raw_src = row.get("source_code")
                raw_tgt = row.get("target_code")
                if raw_src is None or raw_tgt is None:
                    continue
                src = _fold_spanish(str(raw_src))
                tgt = str(raw_tgt).strip()
                if not src or not tgt:
                    continue
                bucket = mapping.setdefault(src, [])
                if tgt not in bucket:
                    bucket.append(tgt)
            return mapping

        l_cw_map = _build_cw_map(plan["left_crosswalk"])
        r_cw_map = _build_cw_map(plan["right_crosswalk"])

        def _resolve_keys(val: Any, ftype: str, cw_map: dict[str, list[str]]) -> list[str]:
            if cw_map:
                if val is None:
                    return []
                folded = _fold_spanish(str(val))
                keys = cw_map.get(folded, [])
            else:
                norm = _normalize_join_key(val, field_type=ftype, target_width=width)
                keys = [norm] if norm is not None else []
            if target_concept_code is not None:
                return [
                    k
                    for k in keys
                    if (k.zfill(width) if width > 0 and k.isdigit() else _fold_spanish(k)) == target_concept_code
                ]
            return keys

        # Index right side (already filtered to target_concept_code when concept is provided)
        right_index: dict[str, list[dict[str, Any]]] = {}
        for rr in r_rows:
            for k in _resolve_keys(rr.get(r_field), r_type, r_cw_map):
                right_index.setdefault(k, []).append(rr)

        def _unique_right_key(merged: dict[str, Any], rk: str) -> str:
            if rk not in merged:
                return rk
            cand = f"{rk}_right"
            idx = 2
            while cand in merged:
                cand = f"{rk}_right_{idx}"
                idx += 1
            return cand

        right_cols = list(r_rows[0].keys()) if r_rows else []
        joined: list[dict[str, Any]] = []
        if limit == 0:
            return _format_rows(joined, fmt=format, as_df=as_df)

        for lr in l_rows:
            l_keys = _resolve_keys(lr.get(l_field), l_type, l_cw_map)
            if target_concept_code is not None and not l_keys:
                continue
            matched_rows: list[dict[str, Any]] = []
            seen_ids: set[int] = set()
            for k in l_keys:
                for rr in right_index.get(k, []):
                    if id(rr) not in seen_ids:
                        seen_ids.add(id(rr))
                        matched_rows.append(rr)
            if matched_rows:
                for rr in matched_rows:
                    merged = dict(lr)
                    for rk, rv_val in rr.items():
                        merged[_unique_right_key(merged, rk)] = rv_val
                    joined.append(merged)
                    if limit is not None and len(joined) >= limit:
                        return _format_rows(joined, fmt=format, as_df=as_df)
            elif how == "left":
                merged = dict(lr)
                for rk in right_cols:
                    merged[_unique_right_key(merged, rk)] = None
                joined.append(merged)
                if limit is not None and len(joined) >= limit:
                    return _format_rows(joined, fmt=format, as_df=as_df)

        return _format_rows(joined, fmt=format, as_df=as_df)


def open_datos_bo_catalog(
    source: str | Path | None = None,
    *,
    verify_hashes: bool = True,
    timeout: float = 20.0,
    enforce_llm_context: bool = False,
    max_remote_bytes: int = DEFAULT_MAX_REMOTE_BYTES,
) -> DatosBoCatalogClient:
    """Open a DatosBoCatalogClient configured for the Datos Bolivia static catalog."""
    return DatosBoCatalogClient(
        source,
        verify_hashes=verify_hashes,
        timeout=timeout,
        enforce_llm_context=enforce_llm_context,
        max_remote_bytes=max_remote_bytes,
    )
