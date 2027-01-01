#!/usr/bin/env python3
"""Generate crisp Stylized-PBR textures for the Shenzhen Bay (`shenzhen_bay`) track.

All textures are original procedural artwork depicting sunlit coastal architecture
(zero commercial logos or trademarks).

Outputs under ``blender/textures/final/`` (and optional HD 2K outputs via ``--hd-out``):
  * ``szbay_glass_teal.png``          — coastal teal reflective glass curtain wall
  * ``szbay_glass_blue.png``          — clear cerulean sky-reflecting office facade
  * ``szbay_glass_silver.png``        — sleek pearl-silver supertall glass facade
  * ``szbay_chunsun_diagrid.png``     — tapered diamond diagrid glass facade (Spring Bamboo)
  * ``szbay_cocoon_shell.png``        — white woven triangular lattice shell (Spring Cocoon)
  * ``szbay_residential_facade.png``  — sunny ivory/aqua coastal residential balconies
  * ``szbay_paver_promenade.png``     — Shenzhen Bay coral-red greenway + granite pavers
  * ``szbay_start_banner.png``        — vibrant sunny start/finish arch banner
  * ``szbay_billboard_bay.png``       — coastal cycling festival roadside billboard
  * ``szbay_glass_rough.png``         — glossy glass panes + satin mullions roughness map
  * ``szbay_glass_normal.png``        — crisp recessed mullion normal map

Usage:
    python3 blender/scripts/build_textures_szbay.py
    python3 blender/scripts/build_textures_szbay.py --hd-out blender/textures-4k/final
"""

from __future__ import annotations

import argparse
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

REPO_ROOT = Path(__file__).resolve().parents[2]
OUT_DIR = REPO_ROOT / "blender" / "textures" / "final"


def _load_font(size: int, *, cjk: bool = False) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    candidates = (
        [
            "/System/Library/Fonts/Hiragino Sans GB.ttc",
            "/System/Library/Fonts/STHeiti Medium.ttc",
            "/Library/Fonts/Arial Unicode.ttf",
        ]
        if cjk
        else [
            "/System/Library/Fonts/SF-Compact-Display-Black.otf",
            "/System/Library/Fonts/SF-Compact-Display-Heavy.otf",
            "/System/Library/Fonts/HelveticaNeue.ttc",
            "/Library/Fonts/Arial Unicode.ttf",
        ]
    )
    for path in candidates:
        if Path(path).exists():
            try:
                return ImageFont.truetype(path, size=size)
            except OSError:
                continue
    return ImageFont.load_default()


def _sky_gradient_glass(
    size: int,
    *,
    top_rgb: tuple[float, float, float],
    mid_rgb: tuple[float, float, float],
    bot_rgb: tuple[float, float, float],
    mullion_rgb: tuple[float, float, float],
    cols: int,
    rows: int,
    mullion_x: int,
    mullion_y: int,
    seed: int,
) -> Image.Image:
    rng = np.random.default_rng(seed)
    yy = np.linspace(0.0, 1.0, size, dtype=np.float32)[:, None]
    xx = np.linspace(0.0, 1.0, size, dtype=np.float32)[None, :]

    top = np.array(top_rgb, dtype=np.float32)
    mid = np.array(mid_rgb, dtype=np.float32)
    bot = np.array(bot_rgb, dtype=np.float32)
    grad = np.where(
        yy[:, :, None] < 0.55,
        top + (mid - top) * (yy[:, :, None] / 0.55),
        mid + (bot - mid) * ((yy[:, :, None] - 0.55) / 0.45),
    )

    # Diagonal bright sunny cloud sheen sweeping across the curtain wall
    sheen = np.clip(np.sin((xx * 2.1 + yy * 1.4) * np.pi) * 0.5 + 0.5, 0.0, 1.0)
    sheen = (sheen ** 2.4) * 0.14
    grad = np.clip(grad + sheen[:, :, None] * np.array([0.92, 0.98, 1.0]), 0.0, 1.0)

    # Per-window subtle brightness/warmth variation (daylight interior blinds)
    cell_x = (np.arange(size) * cols // size)[None, :]
    cell_y = (np.arange(size) * rows // size)[:, None]
    pane_val = rng.uniform(-0.08, 0.09, size=(rows, cols)).astype(np.float32)
    pane_tint = rng.uniform(0.0, 1.0, size=(rows, cols)).astype(np.float32)
    var = pane_val[cell_y, cell_x]
    warm_mask = (pane_tint[cell_y, cell_x] > 0.72).astype(np.float32)
    rgb = grad + var[:, :, None]
    rgb += warm_mask[:, :, None] * np.array([0.07, 0.06, 0.02], dtype=np.float32)

    # Crisp horizontal spandrel bands + floor slabs
    px_x = (np.arange(size) * cols) % size
    px_y = (np.arange(size) * rows) % size
    is_mx = px_x < max(2, mullion_x * cols // 4)
    is_my = px_y < max(2, mullion_y * rows // 4)
    is_spandrel = px_y < max(4, int(size * 0.28 / rows))
    m_col = np.array(mullion_rgb, dtype=np.float32)
    spandrel_col = m_col * 0.78 + np.array(bot_rgb, dtype=np.float32) * 0.22

    img = np.where(is_spandrel[:, None, None], spandrel_col, rgb)
    img = np.where(is_my[:, None, None], m_col, img)
    img = np.where(is_mx[None, :, None], m_col * 0.96, img)

    # Occasional bright double-height mechanical louver band for skyscraper scale
    mech_row = (cell_y % max(6, rows // 2)) == (rows // 2 - 1)
    img = np.where(
        mech_row[:, :, None],
        img * 0.72 + m_col * 0.28,
        img,
    )
    return Image.fromarray(np.clip(img * 255.0, 0, 255).astype(np.uint8), mode="RGB")


def _make_glass_rough_and_normal(size: int, cols: int = 8, rows: int = 12) -> tuple[Image.Image, Image.Image]:
    px_x = (np.arange(size) * cols) % size
    px_y = (np.arange(size) * rows) % size
    is_mx = px_x < max(3, int(size * 0.06 / max(1, cols / 8)))
    is_my = px_y < max(4, int(size * 0.14 / max(1, rows / 12)))
    mullion = is_my[:, None] | is_mx[None, :]
    rough = np.where(mullion, 0.52, 0.14).astype(np.float32)
    rough_img = Image.fromarray(np.clip(rough * 255.0, 0, 255).astype(np.uint8), mode="L")

    height = np.where(mullion, 1.0, 0.35).astype(np.float32)
    gx = (np.roll(height, -1, axis=1) - np.roll(height, 1, axis=1)) * 2.2
    gy = (np.roll(height, -1, axis=0) - np.roll(height, 1, axis=0)) * 2.2
    nx, ny, nz = -gx, gy, np.ones_like(height)
    ln = np.sqrt(nx * nx + ny * ny + nz * nz) + 1e-6
    rgb = np.stack([(nx / ln) * 0.5 + 0.5, (ny / ln) * 0.5 + 0.5, (nz / ln) * 0.5 + 0.5], axis=-1)
    nrm_img = Image.fromarray(np.clip(rgb * 255.0, 0, 255).astype(np.uint8), mode="RGB")
    return rough_img, nrm_img


def _make_chunsun_diagrid(size: int) -> Image.Image:
    """Crisp icy-cyan glass wrapped in the signature white-silver diamond diagrid."""
    base = _sky_gradient_glass(
        size,
        top_rgb=(0.56, 0.80, 0.96),
        mid_rgb=(0.30, 0.62, 0.86),
        bot_rgb=(0.18, 0.44, 0.72),
        mullion_rgb=(0.82, 0.90, 0.96),
        cols=16,
        rows=24,
        mullion_x=2,
        mullion_y=2,
        seed=108,
    )
    arr = np.asarray(base, dtype=np.float32) / 255.0
    # Tileable crisp diamond lattice (8 repeats horizontally, 8 vertically)
    u = np.linspace(0.0, 8.0, size, endpoint=False)[None, :]
    v = np.linspace(0.0, 8.0, size, endpoint=False)[:, None]
    d1 = np.abs(((u + v) % 1.0) - 0.5)
    d2 = np.abs(((u - v) % 1.0) - 0.5)
    rib = (d1 > 0.43) | (d2 > 0.43)
    rib_edge = ((d1 > 0.40) | (d2 > 0.40)) & ~rib
    # Fine horizontal floor rings every half diamond
    hring = np.abs(((v * 2.0) % 1.0) - 0.5) > 0.46
    silver_white = np.array([0.92, 0.95, 0.98], dtype=np.float32)
    shadow_edge = np.array([0.48, 0.62, 0.74], dtype=np.float32)
    out = np.where(rib_edge[:, :, None], shadow_edge, arr)
    out = np.where(hring[:, :, None], out * 0.6 + silver_white * 0.4, out)
    out = np.where(rib[:, :, None], silver_white, out)
    return Image.fromarray(np.clip(out * 255.0, 0, 255).astype(np.uint8), mode="RGB")


def _make_cocoon_shell(size: int) -> Image.Image:
    """Signature white woven steel triangular lattice shell with bright sunlit glass infill."""
    u = np.linspace(0.0, 10.0, size, endpoint=False)[None, :]
    v = np.linspace(0.0, 10.0, size, endpoint=False)[:, None]
    # Glass sky-tinted inner openings
    glass = np.stack(
        [
            0.52 + 0.08 * np.sin((u + v) * 0.8),
            0.74 + 0.06 * np.cos((u - v) * 0.7),
            np.broadcast_to(0.90 + 0.05 * np.sin(v * 0.9), (size, size)),
        ],
        axis=-1,
    ).astype(np.float32)

    # Woven diagrid + horizontal triangular lattice ("spring cocoon")
    d1 = np.abs(((u + v) % 1.0) - 0.5)
    d2 = np.abs(((u - v) % 1.0) - 0.5)
    dh = np.abs((v % 1.0) - 0.5)
    rib = (d1 > 0.40) | (d2 > 0.40) | (dh > 0.44)
    bevel = ((d1 > 0.36) | (d2 > 0.36) | (dh > 0.40)) & ~rib
    white = np.array([0.96, 0.97, 0.99], dtype=np.float32)
    soft_grey = np.array([0.74, 0.81, 0.88], dtype=np.float32)
    out = np.where(bevel[:, :, None], soft_grey, glass)
    out = np.where(rib[:, :, None], white, out)
    return Image.fromarray(np.clip(out * 255.0, 0, 255).astype(np.uint8), mode="RGB")


def _make_residential_facade(size: int) -> Image.Image:
    """Bright ivory/sandstone coastal apartment tower with aqua glass balconies."""
    rng = np.random.default_rng(305)
    cols, rows = 6, 12
    px_x = (np.arange(size) * cols) % size
    px_y = (np.arange(size) * rows) % size
    cx = (np.arange(size) * cols // size)[None, :]
    cy = (np.arange(size) * rows // size)[:, None]

    wall = np.array([0.92, 0.89, 0.83], dtype=np.float32)
    shadow = np.array([0.72, 0.72, 0.70], dtype=np.float32)
    rail = np.array([0.52, 0.78, 0.86], dtype=np.float32)
    win_dark = np.array([0.22, 0.38, 0.52], dtype=np.float32)
    win_lit = np.array([0.66, 0.78, 0.84], dtype=np.float32)

    lit = rng.uniform(0.0, 1.0, size=(rows, cols))[cy, cx] > 0.55
    img = np.broadcast_to(wall, (size, size, 3)).copy()

    # Window recess in upper half of each floor cell
    unit_y = px_y / float(size)
    unit_x = px_x / float(size)
    in_x = (unit_x > 0.10) & (unit_x < 0.90)
    in_win = in_x[None, :] & (unit_y[:, None] > 0.18) & (unit_y[:, None] < 0.62)
    in_balcony_rail = in_x[None, :] & (unit_y[:, None] >= 0.60) & (unit_y[:, None] < 0.82)
    in_slab = (unit_y[:, None] >= 0.82) | (unit_y[:, None] < 0.08)
    in_pier = ~in_x[None, :]

    win_col = np.where(lit[:, :, None], win_lit, win_dark)
    img = np.where(in_win[:, :, None], win_col, img)
    img = np.where(in_balcony_rail[:, :, None], rail, img)
    img = np.where(in_slab[:, :, None], wall * 1.02, img)
    img = np.where((unit_y[:, None] >= 0.80) & (unit_y[:, None] < 0.84), shadow, img)
    img = np.where(in_pier[:, :, None], wall * 0.97, img)
    return Image.fromarray(np.clip(img * 255.0, 0, 255).astype(np.uint8), mode="RGB")


def _make_promenade_paver(size: int) -> Image.Image:
    """Shenzhen Bay coastal greenway coral-terracotta pavers with subtle stone joints."""
    rng = np.random.default_rng(77)
    cols, rows = 8, 16
    px_x = (np.arange(size) * cols) % size
    px_y = (np.arange(size) * rows) % size
    cx = (np.arange(size) * cols // size)[None, :]
    cy = (np.arange(size) * rows // size)[:, None]

    # Running bond stagger on odd rows
    stagger = ((cy % 2) * (size // 2))
    px_xs = (px_x + stagger) % size
    joint = (px_xs < max(2, size // 180)) | (px_y < max(2, size // 180))
    base = np.array([0.82, 0.42, 0.34], dtype=np.float32)  # sunlit terracotta red bikeway
    grout = np.array([0.62, 0.48, 0.42], dtype=np.float32)
    jitter = rng.uniform(-0.04, 0.04, size=(rows, cols, 1)).astype(np.float32)[cy, cx]
    # Add fine asphalt grain
    grain = rng.normal(0.0, 0.015, size=(size, size, 1)).astype(np.float32)
    img = np.clip(base + jitter + grain, 0.0, 1.0)
    img = np.where(joint[:, :, None], grout, img)
    return Image.fromarray(np.clip(img * 255.0, 0, 255).astype(np.uint8), mode="RGB")


def _draw_szbay_skyline(draw: ImageDraw.ImageDraw, w: int, h: int, base_y: int, col: tuple[int, int, int]) -> None:
    # Spring Bamboo tapered bamboo-shoot silhouette (left-center)
    cx = int(w * 0.23)
    draw.polygon(
        [
            (cx - int(h * 0.06), base_y),
            (cx - int(h * 0.07), base_y - int(h * 0.28)),
            (cx - int(h * 0.045), base_y - int(h * 0.56)),
            (cx, base_y - int(h * 0.72)),
            (cx + int(h * 0.045), base_y - int(h * 0.56)),
            (cx + int(h * 0.07), base_y - int(h * 0.28)),
            (cx + int(h * 0.06), base_y),
        ],
        fill=col,
    )
    # Accompanying Houhai towers
    for dx, tw, th in [(-0.14, 0.055, 0.46), (-0.08, 0.045, 0.34), (0.08, 0.05, 0.42), (0.14, 0.045, 0.30)]:
        x0 = cx + int(w * dx)
        draw.rectangle([x0, base_y - int(h * th), x0 + int(w * tw), base_y], fill=col)
    # Spring Cocoon domed shell silhouette (right side)
    sx = int(w * 0.77)
    draw.pieslice(
        [sx - int(w * 0.12), base_y - int(h * 0.34), sx + int(w * 0.12), base_y + int(h * 0.34)],
        start=180,
        end=360,
        fill=col,
    )


def _make_start_banner(w: int, h: int) -> Image.Image:
    yy = np.linspace(0.0, 1.0, h, dtype=np.float32)[:, None]
    xx = np.linspace(0.0, 1.0, w, dtype=np.float32)[None, :]
    c_left = np.array([0.04, 0.48, 0.88], dtype=np.float32)
    c_mid = np.array([0.06, 0.72, 0.88], dtype=np.float32)
    c_right = np.array([0.10, 0.44, 0.84], dtype=np.float32)
    bg = np.where(
        xx[:, :, None] < 0.5,
        c_left + (c_mid - c_left) * (xx[:, :, None] * 2.0),
        c_mid + (c_right - c_mid) * ((xx[:, :, None] - 0.5) * 2.0),
    )
    bg = np.clip(bg * (1.08 - 0.18 * yy[:, :, None]), 0.0, 1.0)
    im = Image.fromarray((bg * 255).astype(np.uint8), mode="RGB")
    draw = ImageDraw.Draw(im)

    # Golden sunny stripe along top & bottom
    stripe_h = max(6, h // 22)
    draw.rectangle([0, 0, w, stripe_h], fill=(255, 214, 78))
    draw.rectangle([0, h - stripe_h, w, h], fill=(255, 214, 78))

    # Crisp stylized skyline + wave curves
    _draw_szbay_skyline(draw, w, h, h - stripe_h, (18, 128, 206))
    wave_pts = []
    for i in range(0, w + 16, 16):
        wy = int(h - stripe_h - h * 0.08 + np.sin(i / w * 4.0 * np.pi) * h * 0.05)
        wave_pts.append((i, wy))
    draw.line(wave_pts, fill=(210, 248, 255), width=max(4, h // 42))

    # Crisp bold typography (zero trademarks)
    f_en = _load_font(int(h * 0.34), cjk=False)
    f_zh = _load_font(int(h * 0.18), cjk=True)
    text_en = "SHENZHEN BAY"
    bbox = draw.textbbox((0, 0), text_en, font=f_en)
    tw, th = bbox[2] - bbox[0], bbox[3] - bbox[1]
    tx, ty = (w - tw) // 2, int(h * 0.19)
    draw.text((tx + 3, ty + 3), text_en, font=f_en, fill=(8, 62, 130))
    draw.text((tx, ty), text_en, font=f_en, fill=(255, 255, 255))

    text_zh = "深圳湾滨海环道 · NANSHAN"
    zbbox = draw.textbbox((0, 0), text_zh, font=f_zh)
    zw = zbbox[2] - zbbox[0]
    zx, zy = (w - zw) // 2, int(h * 0.64)
    draw.text((zx + 2, zy + 2), text_zh, font=f_zh, fill=(8, 62, 130))
    draw.text((zx, zy), text_zh, font=f_zh, fill=(255, 232, 130))
    return im


def _make_billboard(w: int, h: int) -> Image.Image:
    yy = np.linspace(0.0, 1.0, h, dtype=np.float32)[:, None]
    top = np.array([0.08, 0.56, 0.96], dtype=np.float32)
    bot = np.array([0.36, 0.86, 0.96], dtype=np.float32)
    bg = np.broadcast_to(top + (bot - top) * yy[:, :, None], (h, w, 3)).copy()
    im = Image.fromarray(np.clip(bg * 255, 0, 255).astype(np.uint8), mode="RGB")
    draw = ImageDraw.Draw(im)

    # Bright sun disc
    sr = int(h * 0.22)
    sx, sy = int(w * 0.80), int(h * 0.28)
    draw.ellipse([sx - sr, sy - sr, sx + sr, sy + sr], fill=(255, 238, 150))

    # Sea band & stylized waves
    sea_y = int(h * 0.66)
    draw.rectangle([0, sea_y, w, h], fill=(12, 146, 204))
    _draw_szbay_skyline(draw, w, h, sea_y, (28, 108, 178))
    for k, off in enumerate((0.04, 0.14, 0.24)):
        pts = [
            (i, int(sea_y + h * off + np.sin(i / w * 5.0 * np.pi + k) * h * 0.025))
            for i in range(0, w + 16, 16)
        ]
        draw.line(pts, fill=(195, 245, 255), width=max(4, h // 64))

    # Border frame
    bw = max(8, h // 42)
    draw.rectangle([0, 0, w - 1, h - 1], outline=(255, 255, 255), width=bw)

    f_big = _load_font(int(h * 0.20), cjk=False)
    f_sub = _load_font(int(h * 0.10), cjk=True)
    title = "BAY CYCLING"
    tb = draw.textbbox((0, 0), title, font=f_big)
    tx, ty = (w - (tb[2] - tb[0])) // 2, int(h * 0.16)
    draw.text((tx + 4, ty + 4), title, font=f_big, fill=(10, 74, 140))
    draw.text((tx, ty), title, font=f_big, fill=(255, 255, 255))

    sub = "阳光骑行 · 深圳湾"
    sb = draw.textbbox((0, 0), sub, font=f_sub)
    sx2, sy2 = (w - (sb[2] - sb[0])) // 2, int(h * 0.43)
    draw.text((sx2 + 2, sy2 + 2), sub, font=f_sub, fill=(10, 74, 140))
    draw.text((sx2, sy2), sub, font=f_sub, fill=(255, 232, 118))
    return im


def generate_set(out_dir: Path, size: int) -> None:
    out_dir.mkdir(parents=True, exist_ok=True)
    _sky_gradient_glass(
        size,
        top_rgb=(0.30, 0.72, 0.86),
        mid_rgb=(0.18, 0.56, 0.72),
        bot_rgb=(0.14, 0.40, 0.58),
        mullion_rgb=(0.82, 0.90, 0.94),
        cols=8,
        rows=12,
        mullion_x=2,
        mullion_y=2,
        seed=11,
    ).save(out_dir / "szbay_glass_teal.png")

    _sky_gradient_glass(
        size,
        top_rgb=(0.38, 0.68, 0.96),
        mid_rgb=(0.22, 0.50, 0.86),
        bot_rgb=(0.16, 0.36, 0.70),
        mullion_rgb=(0.86, 0.91, 0.97),
        cols=10,
        rows=14,
        mullion_x=2,
        mullion_y=2,
        seed=23,
    ).save(out_dir / "szbay_glass_blue.png")

    _sky_gradient_glass(
        size,
        top_rgb=(0.74, 0.84, 0.92),
        mid_rgb=(0.54, 0.68, 0.80),
        bot_rgb=(0.38, 0.52, 0.66),
        mullion_rgb=(0.94, 0.96, 0.98),
        cols=8,
        rows=12,
        mullion_x=2,
        mullion_y=2,
        seed=37,
    ).save(out_dir / "szbay_glass_silver.png")

    _make_chunsun_diagrid(size).save(out_dir / "szbay_chunsun_diagrid.png")
    _make_cocoon_shell(size).save(out_dir / "szbay_cocoon_shell.png")
    _make_residential_facade(size).save(out_dir / "szbay_residential_facade.png")
    _make_promenade_paver(size).save(out_dir / "szbay_paver_promenade.png")
    _make_start_banner(size, max(256, size // 4)).save(out_dir / "szbay_start_banner.png")
    _make_billboard(size, max(512, size // 2)).save(out_dir / "szbay_billboard_bay.png")

    rough, nrm = _make_glass_rough_and_normal(size)
    rough.save(out_dir / "szbay_glass_rough.png")
    nrm.save(out_dir / "szbay_glass_normal.png")
    print(f"[build_textures_szbay] wrote 11 textures ({size}px) -> {out_dir}")


def main() -> None:
    parser = argparse.ArgumentParser(description="Generate Shenzhen Bay Stylized-PBR textures")
    parser.add_argument("--size", type=int, default=1024)
    parser.add_argument("--out", type=Path, default=OUT_DIR)
    parser.add_argument("--hd-out", type=Path, default=None)
    args = parser.parse_args()
    generate_set(args.out, args.size)
    if args.hd_out is not None:
        generate_set(args.hd_out, max(2048, args.size * 2))


if __name__ == "__main__":
    main()
