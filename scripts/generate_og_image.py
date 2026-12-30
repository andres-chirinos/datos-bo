#!/usr/bin/env python3
"""Generate the 1200x630 editorial Open Graph / social preview card for Datos Bolivia."""

from __future__ import annotations

import argparse
import json
import textwrap
from pathlib import Path
from typing import Any

from PIL import Image, ImageDraw, ImageFont

REPO_ROOT = Path(__file__).resolve().parents[1]
DEFAULT_OUTPUT = REPO_ROOT / "config" / "logos" / "og-datos-bolivia.png"
DEFAULT_LOGO = REPO_ROOT / "config" / "logos" / "datos-bolivia.jpg"
DEFAULT_STATS = REPO_ROOT / "web" / "public" / "api" / "stats.json"
DEFAULT_PORTAL_CFG = REPO_ROOT / "config" / "portal.config.json"

WIDTH = 1200
HEIGHT = 630

# Bolivian tricolor + editorial civic-data palette
COLOR_RED = "#d52b1e"
COLOR_YELLOW = "#f9e300"
COLOR_GREEN = "#007934"
COLOR_BG = "#faf9f6"
COLOR_CARD = "#ffffff"
COLOR_BORDER = "#e2e8f0"
COLOR_INK = "#0f172a"
COLOR_MUTED = "#475569"
COLOR_SUBTLE = "#64748b"
COLOR_ACCENT_BG = "#f1f5f9"
COLOR_ACCENT_BORDER = "#cbd5e1"
COLOR_GRID = "#eceae3"

FONT_SANS_BOLD_CANDIDATES = (
    "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
)
FONT_SANS_REGULAR_CANDIDATES = (
    "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
)
FONT_MONO_REGULAR_CANDIDATES = (
    "/usr/share/fonts/truetype/liberation/LiberationMono-Regular.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf",
)


def _load_font(candidates: tuple[str, ...], size: int) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    for path_str in candidates:
        p = Path(path_str)
        if p.is_file():
            try:
                return ImageFont.truetype(str(p), size=size)
            except OSError:
                continue
    return ImageFont.load_default()


def _load_catalog_stats(stats_path: Path) -> dict[str, int]:
    defaults = {
        "bundles": 41,
        "nodes": 1225,
        "views": 38,
        "variables": 15414,
    }
    if not stats_path.is_file():
        return defaults
    try:
        data: dict[str, Any] = json.loads(stats_path.read_text(encoding="utf-8"))
        cat = data.get("catalog") if isinstance(data.get("catalog"), dict) else {}
        by_type = cat.get("counts_by_type") if isinstance(cat.get("counts_by_type"), dict) else {}
        return {
            "bundles": int(cat.get("bundles") or defaults["bundles"]),
            "nodes": int(cat.get("nodes") or defaults["nodes"]),
            "views": int(by_type.get("View") or defaults["views"]),
            "variables": int(cat.get("variables") or defaults["variables"]),
        }
    except (OSError, ValueError, TypeError):
        return defaults


def _format_es_int(value: int) -> str:
    return f"{value:,}".replace(",", ".")


def _draw_rounded_logo(canvas: Image.Image, logo_path: Path, x: int, y: int, size: int, radius: int = 18) -> None:
    if not logo_path.is_file():
        return
    logo = Image.open(logo_path).convert("RGBA")
    logo = logo.resize((size, size), Image.Resampling.LANCZOS)
    mask = Image.new("L", (size, size), 0)
    mask_draw = ImageDraw.Draw(mask)
    mask_draw.rounded_rectangle((0, 0, size - 1, size - 1), radius=radius, fill=255)
    canvas.paste(logo, (x, y), mask)


def generate_og_image(
    *,
    output_path: Path = DEFAULT_OUTPUT,
    logo_path: Path = DEFAULT_LOGO,
    stats_path: Path = DEFAULT_STATS,
    portal_config_path: Path = DEFAULT_PORTAL_CFG,
) -> Path:
    """Render and write a crisp 1200x630 PNG social preview card."""
    stats = _load_catalog_stats(stats_path)
    doi_label = "DOI: 10.5281/zenodo.22986311"
    url_label = "www.andreschirinos.com/datos-bo"
    if portal_config_path.is_file():
        try:
            cfg = json.loads(portal_config_path.read_text(encoding="utf-8"))
            raw_doi = str(cfg.get("doi_url") or "").strip()
            if raw_doi:
                bare_doi = raw_doi.replace("https://doi.org/", "").replace("http://doi.org/", "").strip()
                if bare_doi:
                    doi_label = f"DOI: {bare_doi}"
            raw_url = str(cfg.get("catalog_url") or "").strip()
            if raw_url:
                url_label = raw_url.replace("https://", "").replace("http://", "").rstrip("/")
        except (OSError, ValueError, TypeError):
            pass

    img = Image.new("RGB", (WIDTH, HEIGHT), COLOR_BG)
    draw = ImageDraw.Draw(img)

    # Subtle editorial dot/line backdrop
    for gx in range(40, WIDTH, 40):
        draw.line([(gx, 14), (gx, HEIGHT)], fill=COLOR_GRID, width=1)
    for gy in range(54, HEIGHT, 40):
        draw.line([(0, gy), (WIDTH, gy)], fill=COLOR_GRID, width=1)

    # Bolivian tricolor top bar (14px height, 3 equal bands)
    band_h = 14
    third = WIDTH // 3
    draw.rectangle((0, 0, third, band_h), fill=COLOR_RED)
    draw.rectangle((third, 0, third * 2, band_h), fill=COLOR_YELLOW)
    draw.rectangle((third * 2, 0, WIDTH, band_h), fill=COLOR_GREEN)

    # Main editorial card surface
    card_x0, card_y0, card_x1, card_y1 = 56, 52, WIDTH - 56, HEIGHT - 48
    draw.rounded_rectangle(
        (card_x0, card_y0, card_x1, card_y1),
        radius=24,
        fill=COLOR_CARD,
        outline=COLOR_BORDER,
        width=2,
    )

    # Decorative right-side subtle bar chart motif (editorial data accent)
    motif_x0 = card_x1 - 246
    motif_y_bottom = card_y0 + 240
    bar_heights = [64, 108, 86, 142, 118, 168]
    bar_colors = ["#e2e8f0", "#cbd5e1", "#e2e8f0", "#94a3b8", "#cbd5e1", COLOR_GREEN]
    for idx, bh in enumerate(bar_heights):
        bx0 = motif_x0 + idx * 32
        bx1 = bx0 + 20
        by0 = motif_y_bottom - bh
        draw.rounded_rectangle((bx0, by0, bx1, motif_y_bottom), radius=5, fill=bar_colors[idx])
    draw.line(
        [(motif_x0 - 8, motif_y_bottom + 8), (motif_x0 + len(bar_heights) * 32, motif_y_bottom + 8)],
        fill=COLOR_BORDER,
        width=2,
    )

    # Fonts
    font_kicker = _load_font(FONT_SANS_BOLD_CANDIDATES, 18)
    font_title = _load_font(FONT_SANS_BOLD_CANDIDATES, 66)
    font_subtitle = _load_font(FONT_SANS_REGULAR_CANDIDATES, 27)
    font_stat_val = _load_font(FONT_SANS_BOLD_CANDIDATES, 30)
    font_stat_lbl = _load_font(FONT_SANS_REGULAR_CANDIDATES, 16)
    font_footer = _load_font(FONT_MONO_REGULAR_CANDIDATES, 18)
    font_badge = _load_font(FONT_SANS_BOLD_CANDIDATES, 16)

    # Logo + institutional header row
    content_x = card_x0 + 52
    header_y = card_y0 + 44
    logo_size = 86
    _draw_rounded_logo(img, logo_path, content_x, header_y, logo_size, radius=18)
    draw.rounded_rectangle(
        (content_x, header_y, content_x + logo_size, header_y + logo_size),
        radius=18,
        outline=COLOR_BORDER,
        width=2,
    )

    # Kicker pill + main title beside logo
    title_x = content_x + logo_size + 28
    draw.text((title_x, header_y + 2), "INFRAESTRUCTURA ABIERTA DE DATOS · BOLIVIA", fill=COLOR_GREEN, font=font_kicker)
    draw.text((title_x, header_y + 24), "Datos Bolivia", fill=COLOR_INK, font=font_title)

    # Subtitle wrapped cleanly
    subtitle = "Portal de datos públicos abiertos, gráficas precalculadas y catálogo semántico de Bolivia"
    sub_y = header_y + logo_size + 36
    wrapped = textwrap.wrap(subtitle, width=54)
    for line in wrapped[:3]:
        draw.text((content_x, sub_y), line, fill=COLOR_MUTED, font=font_subtitle)
        sub_y += 38

    # Key stats badges row
    stat_items = [
        (_format_es_int(stats["bundles"]), "Paquetes abiertos"),
        (_format_es_int(stats["nodes"]), "Recursos verificados"),
        (_format_es_int(stats["views"]), "Gráficas precalculadas"),
        (_format_es_int(stats["variables"]), "Variables estadísticas"),
    ]
    pill_y0 = sub_y + 24
    pill_h = 84
    pill_w = 224
    pill_gap = 20
    for idx, (val_str, lbl_str) in enumerate(stat_items):
        px0 = content_x + idx * (pill_w + pill_gap)
        px1 = px0 + pill_w
        draw.rounded_rectangle(
            (px0, pill_y0, px1, pill_y0 + pill_h),
            radius=14,
            fill=COLOR_ACCENT_BG,
            outline=COLOR_ACCENT_BORDER,
            width=1,
        )
        draw.text((px0 + 18, pill_y0 + 13), val_str, fill=COLOR_INK, font=font_stat_val)
        draw.text((px0 + 18, pill_y0 + 52), lbl_str, fill=COLOR_SUBTLE, font=font_stat_lbl)

    # Divider + institutional footer bar inside card
    footer_y = card_y1 - 66
    draw.line([(content_x, footer_y - 16), (card_x1 - 52, footer_y - 16)], fill=COLOR_BORDER, width=1)
    draw.text((content_x, footer_y), url_label, fill=COLOR_INK, font=font_footer)

    # Right-aligned CC-BY-4.0 + DOI pill
    meta_text = f"CC-BY-4.0  ·  {doi_label}"
    bbox = draw.textbbox((0, 0), meta_text, font=font_badge)
    meta_w = bbox[2] - bbox[0]
    badge_x0 = (card_x1 - 52) - meta_w - 28
    badge_y0 = footer_y - 6
    draw.rounded_rectangle(
        (badge_x0, badge_y0, card_x1 - 52, badge_y0 + 34),
        radius=10,
        fill="#ecfdf5",
        outline="#a7f3d0",
        width=1,
    )
    draw.text((badge_x0 + 14, footer_y + 1), meta_text, fill=COLOR_GREEN, font=font_badge)

    output_path.parent.mkdir(parents=True, exist_ok=True)
    img.save(output_path, format="PNG", optimize=True)
    return output_path


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Generate 1200x630 Open Graph PNG for Datos Bolivia.")
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT)
    parser.add_argument("--logo", type=Path, default=DEFAULT_LOGO)
    parser.add_argument("--stats", type=Path, default=DEFAULT_STATS)
    parser.add_argument("--portal-config", type=Path, default=DEFAULT_PORTAL_CFG)
    args = parser.parse_args(argv)

    out = generate_og_image(
        output_path=args.output,
        logo_path=args.logo,
        stats_path=args.stats,
        portal_config_path=args.portal_config,
    )
    size_bytes = out.stat().st_size
    print(json.dumps({"output": str(out), "width": WIDTH, "height": HEIGHT, "bytes": size_bytes}))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
