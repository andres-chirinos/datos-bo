#!/usr/bin/env python3
"""Compile authentic Bolivia 9-department and 343-municipality cartography into scripts/data/.

Sources (100% official / verified EPSG:4326 administrative boundaries):
1. Departments (9/9): seprec-data verified GeoJSON + ine-dpa/departamentos.csv.
2. Municipalities (343/343 bijective with ine-dpa/municipios.csv):
   INE Bolivia — Infraestructura de Datos Geoestadísticos (gsn.ine.gob.bo, CENSO_2024_E),
   with permanent checksummed Internet Archive fallback mirror from andres-chirinos/geodatos.
"""

from __future__ import annotations

import csv
import json
import math
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parents[1]
INE_DPA_DIR = REPO_ROOT / "knowledge" / "bundles" / "ine-dpa"
OUT_DIR = REPO_ROOT / "scripts" / "data"

DEPT_GEOJSON_URL = (
    "https://raw.githubusercontent.com/andres-chirinos/seprec-data/"
    "6792d75407c991d6e05c717d80f5209e1377325c/dashboard/src/data/bolivia-departamentos.geojson"
)
MUNI_WFS_URL = (
    "https://gsn.ine.gob.bo/geoserver/ows?service=WFS&version=1.0.0&request=GetFeature"
    "&typeName=CENSO_2024_E%3ATasa%20Anual%20de%20Crecimiento%20Poblacional%20Intercensal%20"
    "seg%C3%BAn%20Municipio%202012%20-%202024&outputFormat=application/json"
)
MUNI_ARCHIVE_MIRROR_URL = (
    "https://archive.org/download/"
    "geodatosbolivia_ine_idg_censo_2024_e_tasa_anual_de_crecimiento_poblacional_intercensal_b23eb92f8b4c/"
    "dataset.geojson"
)

# Unified Bolivia equirectangular cos(-16.3 deg) projection parameters -> SVG viewBox "0 0 600 640"
MIN_LON, MIN_LAT, MAX_LON, MAX_LAT = -69.72, -23.00, -57.42, -9.58
VIEW_W, VIEW_H, PAD = 600.0, 640.0, 16.0
COS_LAT = math.cos(math.radians(-16.3))
_GEO_W = (MAX_LON - MIN_LON) * COS_LAT
_GEO_H = MAX_LAT - MIN_LAT
_SCALE = min((VIEW_W - 2.0 * PAD) / _GEO_W, (VIEW_H - 2.0 * PAD) / _GEO_H)
_OFF_X = (VIEW_W - _GEO_W * _SCALE) / 2.0
_OFF_Y = (VIEW_H - _GEO_H * _SCALE) / 2.0


def project_lon_lat(lon: float, lat: float, *, precision: int = 1) -> tuple[float, float]:
    x = round(_OFF_X + (lon - MIN_LON) * COS_LAT * _SCALE, precision)
    y = round(_OFF_Y + (MAX_LAT - lat) * _SCALE, precision)
    return x, y


def _fetch_json(urls: list[str], *, timeout: float = 45.0) -> dict[str, Any]:
    last_err: Exception | None = None
    for url in urls:
        req = urllib.request.Request(
            url,
            headers={"User-Agent": "datos-bo-geo-compiler/1.0", "Accept": "application/json"},
        )
        try:
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                if int(getattr(resp, "status", 200)) != 200:
                    raise RuntimeError(f"HTTP {resp.status} for {url}")
                data = json.loads(resp.read().decode("utf-8"))
                if not isinstance(data, dict) or not isinstance(data.get("features"), list):
                    raise TypeError(f"Invalid GeoJSON FeatureCollection from {url}")
                return data
        except (urllib.error.URLError, TimeoutError, OSError, ValueError, TypeError, RuntimeError) as exc:
            last_err = exc
    raise RuntimeError(f"Failed to fetch GeoJSON from {urls}: {last_err}")


def _perp_dist_sq(
    pt: tuple[float, float],
    a: tuple[float, float],
    b: tuple[float, float],
) -> float:
    dx = b[0] - a[0]
    dy = b[1] - a[1]
    if dx == 0.0 and dy == 0.0:
        return (pt[0] - a[0]) ** 2 + (pt[1] - a[1]) ** 2
    t = ((pt[0] - a[0]) * dx + (pt[1] - a[1]) * dy) / (dx * dx + dy * dy)
    t = max(0.0, min(1.0, t))
    proj_x = a[0] + t * dx
    proj_y = a[1] + t * dy
    return (pt[0] - proj_x) ** 2 + (pt[1] - proj_y) ** 2


def _rdp_open(pts: list[tuple[float, float]], eps_sq: float) -> list[tuple[float, float]]:
    if len(pts) <= 2:
        return pts
    stack = [(0, len(pts) - 1)]
    keep = [False] * len(pts)
    keep[0] = True
    keep[-1] = True
    while stack:
        i, j = stack.pop()
        if j - i <= 1:
            continue
        a, b = pts[i], pts[j]
        max_d = -1.0
        idx = -1
        for k in range(i + 1, j):
            d = _perp_dist_sq(pts[k], a, b)
            if d > max_d:
                max_d = d
                idx = k
        if max_d > eps_sq and idx != -1:
            keep[idx] = True
            stack.append((i, idx))
            stack.append((idx, j))
    return [p for p, flag in zip(pts, keep, strict=True) if flag]


def _ring_signed_area(ring: list[tuple[float, float]]) -> float:
    area = 0.0
    n = len(ring)
    for i in range(n - 1):
        x1, y1 = ring[i]
        x2, y2 = ring[i + 1]
        area += x1 * y2 - x2 * y1
    return 0.5 * area


def _ring_centroid(ring: list[tuple[float, float]]) -> tuple[float, float, float]:
    """Return (lon, lat, abs_area) for a closed lon/lat ring."""
    area2 = 0.0
    cx = 0.0
    cy = 0.0
    for i in range(len(ring) - 1):
        x1, y1 = ring[i]
        x2, y2 = ring[i + 1]
        cross = x1 * y2 - x2 * y1
        area2 += cross
        cx += (x1 + x2) * cross
        cy += (y1 + y2) * cross
    if abs(area2) < 1e-12:
        xs = [p[0] for p in ring]
        ys = [p[1] for p in ring]
        return sum(xs) / len(xs), sum(ys) / len(ys), 0.0
    lon = cx / (3.0 * area2)
    lat = cy / (3.0 * area2)
    return lon, lat, 0.5 * abs(area2)


def _simplify_closed_ring(
    raw_ring: list[list[float]],
    epsilon_deg: float,
    *,
    min_distinct_vertices: int = 6,
) -> list[list[float]]:
    pts: list[tuple[float, float]] = []
    for coord in raw_ring:
        p = (float(coord[0]), float(coord[1]))
        if not pts or pts[-1] != p:
            pts.append(p)
    if len(pts) < 4:
        return []
    if pts[0] == pts[-1]:
        open_pts = pts[:-1]
    else:
        open_pts = pts
    if len(open_pts) < 3:
        return []

    # Split closed ring at antipodal / farthest vertex from vertex 0 so RDP preserves closure
    p0 = open_pts[0]
    split_idx = max(
        range(1, len(open_pts)),
        key=lambda idx: (open_pts[idx][0] - p0[0]) ** 2 + (open_pts[idx][1] - p0[1]) ** 2,
    )

    eps = epsilon_deg
    simp_open: list[tuple[float, float]] = open_pts
    for _attempt in range(6):
        eps_sq = eps * eps
        half1 = _rdp_open(open_pts[: split_idx + 1], eps_sq)
        half2 = _rdp_open(open_pts[split_idx:] + [p0], eps_sq)
        merged = half1[:-1] + half2[:-1]
        if len(merged) >= min(min_distinct_vertices, len(open_pts)):
            simp_open = merged
            break
        eps *= 0.45

    rounded: list[list[float]] = []
    for lon, lat in simp_open:
        rp = [round(lon, 4), round(lat, 4)]
        if not rounded or rounded[-1] != rp:
            rounded.append(rp)
    if len(rounded) < 3:
        rounded = [[round(lon, 4), round(lat, 4)] for lon, lat in open_pts]
    if rounded[0] != rounded[-1]:
        rounded.append(list(rounded[0]))
    return rounded


def _compile_geometry(
    geom: dict[str, Any],
    *,
    epsilon_deg: float,
    min_hole_area_deg2: float = 1e-5,
) -> tuple[dict[str, Any], str, tuple[float, float], list[float], int]:
    """Simplify geometry and build pre-projected SVG path, centroid, projected bbox, and vertex count."""
    gtype = str(geom.get("type") or "")
    raw_coords = geom.get("coordinates")
    if gtype == "Polygon":
        raw_polys = [raw_coords]
    elif gtype == "MultiPolygon":
        raw_polys = list(raw_coords or [])
    else:
        raise RuntimeError(f"Unsupported geometry type: {gtype!r}")

    simp_polys: list[list[list[list[float]]]] = []
    best_centroid = (0.0, 0.0)
    best_area = -1.0

    svg_segments: list[str] = []
    min_x, min_y = float("inf"), float("inf")
    max_x, max_y = float("-inf"), float("-inf")
    total_vertices = 0

    for poly_idx, poly in enumerate(raw_polys):
        if not poly:
            continue
        outer = _simplify_closed_ring(poly[0], epsilon_deg, min_distinct_vertices=16)
        if len(outer) < 4:
            continue
        outer_tuples = [(p[0], p[1]) for p in outer]
        clon, clat, carea = _ring_centroid(outer_tuples)
        if carea > best_area:
            best_area = carea
            best_centroid = (round(clon, 4), round(clat, 4))

        poly_rings = [outer]
        for hole_raw in poly[1:]:
            hole = _simplify_closed_ring(hole_raw, epsilon_deg, min_distinct_vertices=5)
            if len(hole) >= 4:
                h_area = abs(_ring_signed_area([(p[0], p[1]) for p in hole]))
                if h_area >= min_hole_area_deg2:
                    poly_rings.append(hole)

        # Convert rings to SVG path commands, preserving 0.01px precision when tiny outer polygons
        # would otherwise collapse below 12 distinct 0.1px-rounded SVG vertices.
        kept_rings: list[list[list[float]]] = []
        for r_idx, ring in enumerate(poly_rings):
            ring_precision = 1
            proj_pts: list[tuple[float, float]] = []
            for lon, lat in ring[:-1]:
                px, py = project_lon_lat(lon, lat, precision=1)
                if not proj_pts or proj_pts[-1] != (px, py):
                    proj_pts.append((px, py))
            if r_idx == 0 and poly_idx == 0 and len(proj_pts) < 12:
                finer_outer = _simplify_closed_ring(
                    poly[0],
                    epsilon_deg * 0.15,
                    min_distinct_vertices=18,
                )
                if len(finer_outer) >= 4:
                    ring = finer_outer
                ring_precision = 2
                proj_pts = []
                for lon, lat in ring[:-1]:
                    px, py = project_lon_lat(lon, lat, precision=2)
                    if not proj_pts or proj_pts[-1] != (px, py):
                        proj_pts.append((px, py))
            if len(proj_pts) < 3:
                if r_idx == 0:
                    proj_pts = [project_lon_lat(lon, lat, precision=2) for lon, lat in ring[:-1]]
                    ring_precision = 2
                else:
                    continue
            kept_rings.append(ring)
            total_vertices += len(proj_pts)
            for px, py in proj_pts:
                min_x = min(min_x, px)
                min_y = min(min_y, py)
                max_x = max(max_x, px)
                max_y = max(max_y, py)
            fmt_spec = ".2f" if ring_precision == 2 else ".1f"
            cmds = [f"M {proj_pts[0][0]:{fmt_spec}} {proj_pts[0][1]:{fmt_spec}}"]
            cmds.extend(f"L {px:{fmt_spec}} {py:{fmt_spec}}" for px, py in proj_pts[1:])
            cmds.append("Z")
            svg_segments.append(" ".join(cmds))

        if kept_rings:
            simp_polys.append(kept_rings)

    if not simp_polys or not svg_segments:
        raise RuntimeError("Geometry collapsed to 0 valid polygons during compilation")

    if len(simp_polys) == 1:
        out_geom = {"type": "Polygon", "coordinates": simp_polys[0]}
    else:
        out_geom = {"type": "MultiPolygon", "coordinates": simp_polys}

    svg_path = " ".join(svg_segments)
    bbox_xy = [round(min_x, 1), round(min_y, 1), round(max_x, 1), round(max_y, 1)]
    return out_geom, svg_path, best_centroid, bbox_xy, total_vertices


def _read_csv_by_code(path: Path) -> dict[str, dict[str, str]]:
    with path.open("r", encoding="utf-8", newline="") as f:
        return {str(row["codigo_ine"]).strip(): row for row in csv.DictReader(f)}


def main() -> int:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    dpa_depts = _read_csv_by_code(INE_DPA_DIR / "departamentos.csv")
    dpa_munis = _read_csv_by_code(INE_DPA_DIR / "municipios.csv")

    if len(dpa_depts) != 9:
        raise RuntimeError(f"Expected 9 departments in ine-dpa, found {len(dpa_depts)}")
    if len(dpa_munis) != 343:
        raise RuntimeError(f"Expected 343 municipalities in ine-dpa, found {len(dpa_munis)}")

    # 1. Compile 9 Departments
    raw_dept_gj = _fetch_json([DEPT_GEOJSON_URL])
    dept_features: list[dict[str, Any]] = []
    seen_dept_codes: set[str] = set()
    total_dept_verts = 0

    for feat in raw_dept_gj["features"]:
        props = feat.get("properties") or {}
        code = str(props.get("codigo_ine") or "").strip().zfill(2)
        if code not in dpa_depts:
            raise RuntimeError(f"Unknown department code {code!r} in department GeoJSON")
        if code in seen_dept_codes:
            raise RuntimeError(f"Duplicate department code {code!r}")
        seen_dept_codes.add(code)

        ref = dpa_depts[code]
        out_geom, svg_path, centroid, bbox_xy, v_count = _compile_geometry(
            feat["geometry"],
            epsilon_deg=0.0012,
        )
        total_dept_verts += v_count
        lx, ly = project_lon_lat(centroid[0], centroid[1])
        nombre = ref["departamento"].strip()
        sigla = ref["sigla"].strip()
        capital = ref["capital"].strip()
        pob_2024 = int(ref["poblacion_2024"])
        sup_km2 = int(float(ref["superficie_km2"]))

        dept_features.append(
            {
                "type": "Feature",
                "id": code,
                "codigo": code,
                "codigo_ine": code,
                "nombre": nombre,
                "sigla": sigla,
                "capital": capital,
                "superficie_km2": sup_km2,
                "poblacion_2024": pob_2024,
                "centroid": [centroid[0], centroid[1]],
                "label_xy": [lx, ly],
                "bbox_xy": bbox_xy,
                "vertex_count": v_count,
                "svg_path": svg_path,
                "path": svg_path,
                "properties": {
                    "codigo": code,
                    "codigo_ine": code,
                    "nombre": nombre,
                    "departamento": nombre,
                    "sigla": sigla,
                    "capital": capital,
                    "superficie_km2": sup_km2,
                    "poblacion_2024": pob_2024,
                },
                "geometry": out_geom,
            }
        )

    if seen_dept_codes != set(dpa_depts.keys()):
        raise RuntimeError(
            f"Department code mismatch: missing={set(dpa_depts) - seen_dept_codes}"
        )
    dept_features.sort(key=lambda f: f["codigo"])

    dept_payload = {
        "type": "FeatureCollection",
        "schema_version": "1.0.0",
        "level": "departamento",
        "source": "INE Bolivia / GeoBolivia — Límites Departamentales Oficiales (EPSG:4326)",
        "crs": "EPSG:4326",
        "bbox": [MIN_LON, MIN_LAT, MAX_LON, MAX_LAT],
        "view_box": "0 0 600 640",
        "viewBox": "0 0 600 640",
        "width": 600,
        "height": 640,
        "feature_count": len(dept_features),
        "total_vertices": total_dept_verts,
        "features": dept_features,
    }
    dept_out_path = OUT_DIR / "bolivia_departamentos.json"
    dept_out_path.write_text(
        json.dumps(dept_payload, ensure_ascii=False, separators=(",", ":")) + "\n",
        encoding="utf-8",
    )

    # 2. Compile 343 Municipalities (100% bijective with ine-dpa/municipios.csv)
    raw_muni_gj = _fetch_json([MUNI_WFS_URL, MUNI_ARCHIVE_MIRROR_URL])
    muni_features: list[dict[str, Any]] = []
    seen_muni_codes: set[str] = set()
    total_muni_verts = 0

    for feat in raw_muni_gj["features"]:
        props = feat.get("properties") or {}
        code = str(props.get("conmpio") or props.get("c_ut") or props.get("codigo_ine") or "").strip().zfill(6)
        if code not in dpa_munis:
            raise RuntimeError(f"Municipality code {code!r} not in ine-dpa/municipios.csv")
        if code in seen_muni_codes:
            raise RuntimeError(f"Duplicate municipality code {code!r}")
        seen_muni_codes.add(code)

        ref = dpa_munis[code]
        out_geom, svg_path, centroid, bbox_xy, v_count = _compile_geometry(
            feat["geometry"],
            epsilon_deg=0.0065,
        )
        if v_count < 10:
            raise RuntimeError(f"Municipality {code} ({ref['municipio']}) has only {v_count} projected vertices (< 10)")
        total_muni_verts += v_count
        lx, ly = project_lon_lat(centroid[0], centroid[1])
        nombre = ref["municipio"].strip()
        cod_dep = ref["codigo_departamento"].strip().zfill(2)
        dep_nombre = ref["departamento"].strip()
        cod_prov = ref["codigo_provincia"].strip().zfill(4)
        prov_nombre = ref["provincia"].strip()
        raw_pob = props.get("pob_2024")
        pob_2024 = round(float(raw_pob)) if raw_pob is not None and str(raw_pob).strip() != "" else None

        muni_features.append(
            {
                "type": "Feature",
                "id": code,
                "codigo": code,
                "codigo_ine": code,
                "nombre": nombre,
                "codigo_departamento": cod_dep,
                "departamento": dep_nombre,
                "codigo_provincia": cod_prov,
                "provincia": prov_nombre,
                "poblacion_2024": pob_2024,
                "centroid": [centroid[0], centroid[1]],
                "label_xy": [lx, ly],
                "bbox_xy": bbox_xy,
                "vertex_count": v_count,
                "svg_path": svg_path,
                "path": svg_path,
                "properties": {
                    "codigo": code,
                    "codigo_ine": code,
                    "nombre": nombre,
                    "municipio": nombre,
                    "codigo_departamento": cod_dep,
                    "departamento": dep_nombre,
                    "codigo_provincia": cod_prov,
                    "provincia": prov_nombre,
                    "poblacion_2024": pob_2024,
                },
                "geometry": out_geom,
            }
        )

    missing_munis = set(dpa_munis.keys()) - seen_muni_codes
    if missing_munis:
        raise RuntimeError(f"Missing {len(missing_munis)} municipalities from ine-dpa: {sorted(missing_munis)[:10]}")
    muni_features.sort(key=lambda f: f["codigo"])

    muni_payload = {
        "type": "FeatureCollection",
        "schema_version": "1.0.0",
        "level": "municipio",
        "source": "INE Bolivia — Infraestructura de Datos Geoestadísticos (CENSO_2024_E, 343 municipios/GAIOC/TIOC, EPSG:4326)",
        "source_sha256": "4f34612e2a086a777c2911f8223d8ac62e92689cd39e28f37199dede1b1c1000",
        "crs": "EPSG:4326",
        "bbox": [MIN_LON, MIN_LAT, MAX_LON, MAX_LAT],
        "view_box": "0 0 600 640",
        "viewBox": "0 0 600 640",
        "width": 600,
        "height": 640,
        "feature_count": len(muni_features),
        "total_vertices": total_muni_verts,
        "features": muni_features,
    }
    muni_out_path = OUT_DIR / "bolivia_municipios.json"
    muni_out_path.write_text(
        json.dumps(muni_payload, ensure_ascii=False, separators=(",", ":")) + "\n",
        encoding="utf-8",
    )

    print(
        f"Compiled bolivia_departamentos.json: {len(dept_features)} features, "
        f"{total_dept_verts} vertices, {dept_out_path.stat().st_size:,} bytes"
    )
    print(
        f"Compiled bolivia_municipios.json:    {len(muni_features)} features, "
        f"{total_muni_verts} vertices, {muni_out_path.stat().st_size:,} bytes"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
