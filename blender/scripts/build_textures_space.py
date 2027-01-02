#!/usr/bin/env python3
"""Generate high-precision procedural aerospace & Gunpla PBR textures.

Uses system Python + Pillow + NumPy to synthesize seamless 1K–2K textures into
``blender/textures/final/`` with zero external network calls:
  * Orbital maglev deck: brushed titanium panels, AO bevels, wear, micro LEDs
  * Spacecraft bulkhead hull: layered multi-tone plates, stencil strips, rivets
  * O'Neill colony habitat windows: lit city grids, waterways, parks & trusses
  * Monocrystalline solar array: octagonal wafer cells, silver busbars, normals
  * High-detail Earth: domain-warped continents, bathymetry, clouds, city lights
  * Gas giant & Cassini-division RGBA rings
  * Cratered basalt asteroid PBR set
  * RG/MG Gundam armor plate PBR set (two-tone white, fine panel lines, AO)
  * Anodized gunmetal inner frame PBR set
  * Bespoke shield decal, crisp start gantry banner & holographic billboard
"""

from __future__ import annotations

import math
import random
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

REPO_ROOT = Path(__file__).resolve().parents[2]
OUT_DIR = REPO_ROOT / "blender" / "textures" / "final"


# ---------------------------------------------------------------------------
# Fast vectorized tileable noise & normal-map helpers
# ---------------------------------------------------------------------------


def _load_font(size: int, bold: bool = True) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    candidates = [
        "/System/Library/Fonts/Supplemental/Futura.ttc",
        "/System/Library/Fonts/Supplemental/Arial Bold.ttf" if bold else "/System/Library/Fonts/Supplemental/Arial.ttf",
        "/System/Library/Fonts/Helvetica.ttc",
        "/System/Library/Fonts/Supplemental/Menlo.ttc",
    ]
    for path in candidates:
        if Path(path).exists():
            try:
                return ImageFont.truetype(path, size=size)
            except Exception:
                pass
    return ImageFont.load_default()


def _periodic_value_noise(h: int, w: int, freq_y: int, freq_x: int, seed: int) -> np.ndarray:
    """Smooth bilinearly-interpolated tileable noise in [0, 1]."""
    rng = np.random.default_rng(seed)
    grid = rng.random((freq_y, freq_x), dtype=np.float32)
    ys = (np.arange(h, dtype=np.float32) / h) * freq_y
    xs = (np.arange(w, dtype=np.float32) / w) * freq_x
    yi = np.floor(ys).astype(np.int32)
    xi = np.floor(xs).astype(np.int32)
    yf = ys - yi
    xf = xs - xi
    # Smoothstep
    sy = yf * yf * (3.0 - 2.0 * yf)
    sx = xf * xf * (3.0 - 2.0 * xf)
    y0 = yi % freq_y
    y1 = (yi + 1) % freq_y
    x0 = xi % freq_x
    x1 = (xi + 1) % freq_x
    v00 = grid[np.ix_(y0, x0)]
    v10 = grid[np.ix_(y0, x1)]
    v01 = grid[np.ix_(y1, x0)]
    v11 = grid[np.ix_(y1, x1)]
    top = v00 * (1.0 - sx[None, :]) + v10 * sx[None, :]
    bot = v01 * (1.0 - sx[None, :]) + v11 * sx[None, :]
    return top * (1.0 - sy[:, None]) + bot * sy[:, None]


def _fbm_tile(h: int, w: int, octaves: list[tuple[int, int, float]], seed: int) -> np.ndarray:
    acc = np.zeros((h, w), dtype=np.float32)
    norm = 0.0
    for idx, (fy, fx, amp) in enumerate(octaves):
        acc += _periodic_value_noise(h, w, fy, fx, seed + idx * 97) * amp
        norm += amp
    return acc / max(norm, 1e-6)


def _height_to_normal(height: np.ndarray, strength: float = 3.0) -> Image.Image:
    """Convert float32 [0, 1] heightfield into seamless tangent-space RGB normal map."""
    dx = (np.roll(height, -1, axis=1) - np.roll(height, 1, axis=1)) * 0.5 * strength
    dy = (np.roll(height, -1, axis=0) - np.roll(height, 1, axis=0)) * 0.5 * strength
    nx = -dx
    ny = dy  # OpenGL +Y up
    nz = np.ones_like(height)
    inv = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz + 1e-8)
    rgb = np.stack(
        [
            np.clip((nx * inv * 0.5 + 0.5) * 255.0, 0, 255),
            np.clip((ny * inv * 0.5 + 0.5) * 255.0, 0, 255),
            np.clip((nz * inv * 0.5 + 0.5) * 255.0, 0, 255),
        ],
        axis=-1,
    ).astype(np.uint8)
    return Image.fromarray(rgb, mode="RGB")


def _save_rgb(arr: np.ndarray, name: str) -> None:
    Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8), mode="RGB").save(OUT_DIR / name)


def _save_gray(arr: np.ndarray, name: str) -> None:
    Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8), mode="L").save(OUT_DIR / name)


def _bevel_seam(hmap: ImageDraw.ImageDraw, rect: list[int], outer_val: int, inner_val: int, width: int = 3) -> None:
    hmap.rectangle(rect, outline=outer_val, width=width)
    hmap.rectangle([rect[0] + width, rect[1] + width, rect[2] - width, rect[3] - width], outline=inner_val, width=1)


# ---------------------------------------------------------------------------
# 1. Orbital Maglev Track Deck (brushed dark titanium + fine racing markings)
# ---------------------------------------------------------------------------


def build_space_deck() -> None:
    s = 1024
    # Anisotropic brushed steel streaks along driving axis (vertical V)
    brush = _fbm_tile(s, s, [(4, 64, 0.45), (8, 128, 0.35), (16, 256, 0.20)], seed=11)
    wear = _fbm_tile(s, s, [(4, 4, 0.5), (10, 10, 0.3), (24, 24, 0.2)], seed=23)
    base = np.zeros((s, s, 3), dtype=np.float32)
    base[..., 0] = 19.0 + brush * 12.0 + wear * 8.0
    base[..., 1] = 26.0 + brush * 14.0 + wear * 10.0
    base[..., 2] = 40.0 + brush * 18.0 + wear * 13.0

    # Slight tire/thruster scorch polishing down the center lane
    xs = np.linspace(-1.0, 1.0, s, dtype=np.float32)
    center_wear = np.exp(-np.square(xs * 2.8))
    base += center_wear[None, :, None] * np.array([-3.0, -2.0, 2.0], dtype=np.float32)

    img = Image.fromarray(np.clip(base, 0, 255).astype(np.uint8), mode="RGB")
    hmap = Image.new("L", (s, s), 165)
    rmap = Image.new("L", (s, s), 108)
    em = Image.new("RGB", (s, s), (0, 0, 0))
    d = ImageDraw.Draw(img)
    dh = ImageDraw.Draw(hmap)
    dr = ImageDraw.Draw(rmap)
    de = ImageDraw.Draw(em)
    rng = random.Random(101)

    # Interlocking aerospace deck plating with tonal variation & recessed fasteners
    step_x, step_y = 128, 256
    for gy in range(0, s, step_y):
        for gx in range(0, s, step_x):
            dv = rng.randint(-6, 7)
            tint = rng.choice([(0, 0, 0), (-3, 0, 4), (3, 2, -2)])
            col = (24 + dv + tint[0], 33 + dv + tint[1], 49 + dv + tint[2])
            # Blend subtle tint tile while preserving brushed texture underneath
            tile = np.array(img.crop((gx + 3, gy + 3, gx + step_x - 3, gy + step_y - 3)), dtype=np.float32)
            tile = tile * 0.72 + np.array(col, dtype=np.float32) * 0.28
            img.paste(Image.fromarray(np.clip(tile, 0, 255).astype(np.uint8)), (gx + 3, gy + 3))
            # Roughness slight shift per plate
            rv = max(62, min(145, 96 + dv * 4))
            dr.rectangle([gx + 3, gy + 3, gx + step_x - 4, gy + step_y - 4], fill=rv)
            # Crisp recessed panel seams with subtle chamfer highlight
            d.rectangle([gx, gy, gx + step_x - 1, gy + step_y - 1], outline=(8, 12, 18), width=3)
            d.rectangle([gx + 3, gy + 3, gx + step_x - 4, gy + step_y - 4], outline=(46, 62, 86), width=1)
            dh.rectangle([gx, gy, gx + step_x - 1, gy + step_y - 1], outline=42, width=3)
            dh.rectangle([gx + 3, gy + 3, gx + step_x - 4, gy + step_y - 4], outline=196, width=1)
            # Mid horizontal expansion joint
            ym = gy + step_y // 2
            d.line([(gx + 10, ym), (gx + step_x - 11, ym)], fill=(12, 16, 25), width=2)
            dh.line([(gx + 10, ym), (gx + step_x - 11, ym)], fill=72, width=2)
            # Recessed hex bolt countersinks
            for bx, by in (
                (gx + 11, gy + 11),
                (gx + step_x - 12, gy + 11),
                (gx + 11, gy + step_y - 12),
                (gx + step_x - 12, gy + step_y - 12),
                (gx + 11, ym - 10),
                (gx + step_x - 12, ym - 10),
                (gx + 11, ym + 10),
                (gx + step_x - 12, ym + 10),
            ):
                d.ellipse([bx - 3, by - 3, bx + 3, by + 3], fill=(10, 14, 22), outline=(56, 74, 102))
                d.ellipse([bx - 1, by - 1, bx + 1, by + 1], fill=(74, 96, 128))
                dh.ellipse([bx - 3, by - 3, bx + 3, by + 3], fill=95)
                dh.ellipse([bx - 1, by - 1, bx + 1, by + 1], fill=215)

    # Fine anti-slip longitudinal maglev traction ribs (subtle relief)
    for rx in range(0, s, 8):
        if rx % 128 in (0, 1, 2, 125, 126, 127):
            continue
        c = (32, 43, 62) if (rx // 8) % 2 == 0 else (18, 25, 38)
        d.line([(rx, 0), (rx, s)], fill=c, width=1)
        dh.line([(rx, 0), (rx, s)], fill=174 if (rx // 8) % 2 == 0 else 154, width=1)

    # Recessed outer magnetic induction channels + crisp thin micro-LED guide ticks
    for lx in (128, 304, 720, 896):
        # Dark recessed trough housing
        d.rectangle([lx - 9, 0, lx + 9, s], fill=(9, 13, 21))
        dh.rectangle([lx - 9, 0, lx + 9, s], fill=68)
        dr.rectangle([lx - 9, 0, lx + 9, s], fill=55)
        # Subtle recessed conductor rail
        d.line([(lx, 0), (lx, s)], fill=(20, 74, 118), width=2)
        de.line([(lx, 0), (lx, s)], fill=(6, 48, 86), width=2)
        # Precision LED diode segments
        for dy in range(0, s, 128):
            d.rectangle([lx - 3, dy + 32, lx + 3, dy + 68], fill=(82, 224, 255))
            de.rectangle([lx - 3, dy + 32, lx + 3, dy + 68], fill=(42, 178, 228))
            d.rectangle([lx - 2, dy + 82, lx + 2, dy + 94], fill=(240, 186, 62))
            de.rectangle([lx - 2, dy + 82, lx + 2, dy + 94], fill=(120, 86, 18))

    # Crisp subtle painted telemetry center dashes & directional lane chevrons
    for dy in range(0, s, 256):
        d.rectangle([504, dy + 32, 520, dy + 116], fill=(182, 208, 232))
        dr.rectangle([504, dy + 32, 520, dy + 116], fill=135)
        de.rectangle([506, dy + 36, 518, dy + 112], fill=(26, 68, 102))
        # Subtle forward chevrons along mid lanes
        for cx in (216, 808):
            pts = [(cx, dy + 150), (cx + 26, dy + 190), (cx + 14, dy + 190), (cx, dy + 168), (cx - 14, dy + 190), (cx - 26, dy + 190)]
            d.polygon(pts, fill=(46, 84, 122))
            de.polygon(pts, fill=(10, 42, 68))

    # Add fine realistic surface micro-grime variation to roughness map
    r_arr = np.array(rmap, dtype=np.float32) * (0.82 + wear * 0.42)
    h_arr = np.array(hmap.filter(ImageFilter.GaussianBlur(radius=0.55)), dtype=np.float32) / 255.0
    h_arr += (brush - 0.5) * 0.04

    img.save(OUT_DIR / "space_deck_albedo.png")
    em.save(OUT_DIR / "space_deck_emissive.png")
    _save_gray(r_arr, "space_deck_rough.png")
    _height_to_normal(h_arr, strength=3.4).save(OUT_DIR / "space_deck_normal.png")


# ---------------------------------------------------------------------------
# 2. Spacecraft Bulkhead Hull (multi-tone aerospace ceramic-aluminum plating)
# ---------------------------------------------------------------------------


def build_space_hull_and_normal() -> None:
    s = 1024
    grain = _fbm_tile(s, s, [(12, 12, 0.45), (32, 32, 0.35), (96, 96, 0.20)], seed=31)
    streak = _fbm_tile(s, s, [(4, 48, 0.55), (8, 96, 0.45)], seed=47)
    base = np.zeros((s, s, 3), dtype=np.float32)
    base[..., 0] = 204.0 + (grain - 0.5) * 26.0 + (streak - 0.5) * 14.0
    base[..., 1] = 212.0 + (grain - 0.5) * 24.0 + (streak - 0.5) * 14.0
    base[..., 2] = 224.0 + (grain - 0.5) * 22.0 + (streak - 0.5) * 12.0

    img = Image.fromarray(np.clip(base, 0, 255).astype(np.uint8), mode="RGB")
    hmap = Image.new("L", (s, s), 185)
    rmap = Image.new("L", (s, s), 92)
    d = ImageDraw.Draw(img)
    dh = ImageDraw.Draw(hmap)
    dr = ImageDraw.Draw(rmap)
    rng = random.Random(77)

    grid = 128
    for gy in range(0, s, grid):
        for gx in range(0, s, grid):
            dv = rng.randint(-18, 12)
            # Some accent panels slightly warmer/cooler grey like real NASA/Gunpla hulls!
            if rng.random() < 0.22:
                dv -= 26
            tile = np.array(img.crop((gx + 2, gy + 2, gx + grid - 2, gy + grid - 2)), dtype=np.float32)
            tile += dv
            img.paste(Image.fromarray(np.clip(tile, 0, 255).astype(np.uint8)), (gx + 2, gy + 2))
            dr.rectangle([gx + 2, gy + 2, gx + grid - 3, gy + grid - 3], fill=max(55, min(160, 88 - dv)))
            # Dark AO bevel seam
            d.rectangle([gx, gy, gx + grid - 1, gy + grid - 1], outline=(78, 90, 108), width=3)
            d.rectangle([gx + 3, gy + 3, gx + grid - 4, gy + grid - 4], outline=(238, 243, 250), width=1)
            _bevel_seam(dh, [gx, gy, gx + grid - 1, gy + grid - 1], 48, 215, width=3)
            # Architectural sub-divisions & maintenance hatches (varied so tiles don't feel stamped)
            mode = rng.random()
            if mode < 0.25:
                mx = gx + grid // 2
                d.line([(mx, gy + 4), (mx, gy + grid - 5)], fill=(98, 112, 132), width=2)
                dh.line([(mx, gy + 4), (mx, gy + grid - 5)], fill=72, width=2)
            elif mode < 0.48:
                d.rectangle([gx + 22, gy + 22, gx + grid - 23, gy + grid - 23], outline=(104, 118, 138), width=2)
                dh.rectangle([gx + 22, gy + 22, gx + grid - 23, gy + grid - 23], outline=82, width=2)
            elif mode < 0.59:
                # Occasional recessed louver vent cluster
                for vy in range(gy + 34, gy + 74, 8):
                    d.rectangle([gx + 28, vy, gx + grid - 28, vy + 4], fill=(64, 74, 92))
                    dh.rectangle([gx + 28, vy, gx + grid - 28, vy + 4], fill=55)
            # Fine corner rivets
            for bx, by in (
                (gx + 10, gy + 10),
                (gx + grid - 11, gy + 10),
                (gx + 10, gy + grid - 11),
                (gx + grid - 11, gy + grid - 11),
            ):
                d.ellipse([bx - 2, by - 2, bx + 2, by + 2], fill=(96, 108, 126))
                dh.ellipse([bx - 2, by - 2, bx + 2, by + 2], fill=242)

    # Crisp aerospace safety hazard band + stencil code
    d.rectangle([0, 768, s, 796], fill=(228, 168, 28))
    dr.rectangle([0, 768, s, 796], fill=118)
    for sx in range(-64, s + 64, 44):
        d.polygon([(sx, 768), (sx + 20, 768), (sx + 2, 796), (sx - 18, 796)], fill=(30, 36, 48))
    f_tiny = _load_font(18)
    d.rectangle([0, 800, s, 824], fill=(38, 48, 64))
    for tx in range(128, s, 256):
        d.text((tx, 812), "EF-07 // SECTOR", fill=(210, 224, 240), font=f_tiny, anchor="mm")

    h_arr = np.array(hmap.filter(ImageFilter.GaussianBlur(radius=0.6)), dtype=np.float32) / 255.0
    h_arr += (grain - 0.5) * 0.05
    r_arr = np.array(rmap, dtype=np.float32) * (0.85 + grain * 0.34)

    img.save(OUT_DIR / "space_hull_albedo.png")
    _save_gray(r_arr, "space_hull_rough.png")
    _height_to_normal(h_arr, strength=3.2).save(OUT_DIR / "space_hull_normal.png")


# ---------------------------------------------------------------------------
# 3. O'Neill Colony Habitat Window Valley Texture
# ---------------------------------------------------------------------------


def build_space_colony_window() -> None:
    s = 1024
    # Verdant green parkland, winding azure rivers, warm glowing urban blocks!
    land = _fbm_tile(s, s, [(4, 4, 0.5), (10, 10, 0.3), (24, 24, 0.2)], seed=88)
    cloud = _fbm_tile(s, s, [(3, 6, 0.6), (8, 12, 0.4)], seed=99)
    rgb = np.zeros((s, s, 3), dtype=np.float32)
    em = np.zeros((s, s, 3), dtype=np.float32)

    is_river = land < 0.36
    is_park = (land >= 0.36) & (land < 0.54)
    is_city = land >= 0.54

    rgb[is_river] = [24, 92, 168]
    rgb[is_park] = [38, 114, 62]
    rgb[is_city] = [56, 68, 84]

    img = Image.fromarray(np.clip(rgb, 0, 255).astype(np.uint8))
    iem = Image.fromarray(np.clip(em, 0, 255).astype(np.uint8))
    d = ImageDraw.Draw(img)
    de = ImageDraw.Draw(iem)
    rng = random.Random(55)

    # Warm lit metropolis blocks on land regions
    for y in range(6, s - 6, 10):
        for x in range(6, s - 6, 10):
            if is_city[y, x] and rng.random() < 0.85:
                warm = rng.random() < 0.72
                col = (255, 224, 152) if warm else (142, 226, 255)
                b = rng.uniform(0.55, 1.0)
                ec = (int(col[0] * b), int(col[1] * b), int(col[2] * b))
                d.rectangle([x, y, x + 6, y + 6], fill=ec)
                de.rectangle([x, y, x + 6, y + 6], fill=ec)

    # Bright orbital sun-shaft reflections & thin wispy interior clouds
    arr = np.array(img, dtype=np.float32)
    cw = np.clip((cloud - 0.58) * 2.2, 0.0, 0.55)[..., None]
    arr = arr * (1.0 - cw) + np.array([225, 240, 255], dtype=np.float32) * cw
    img = Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8))

    # Crisp dark space-grade window mullion truss ribs across glass valley
    d = ImageDraw.Draw(img)
    de = ImageDraw.Draw(iem)
    for mx in range(0, s, 128):
        d.rectangle([mx, 0, mx + 12, s], fill=(28, 36, 50))
        de.rectangle([mx, 0, mx + 12, s], fill=(0, 0, 0))
    for my in range(0, s, 64):
        d.rectangle([0, my, s, my + 6], fill=(34, 42, 58))
        de.rectangle([0, my, s, my + 6], fill=(0, 0, 0))

    img.save(OUT_DIR / "space_colony_window_albedo.png")
    iem.save(OUT_DIR / "space_colony_window_emissive.png")


# ---------------------------------------------------------------------------
# 4. Monocrystalline Silicon Solar Array
# ---------------------------------------------------------------------------


def build_space_solar() -> None:
    s = 1024
    img = Image.new("RGB", (s, s), (12, 26, 78))
    hmap = Image.new("L", (s, s), 190)
    rmap = Image.new("L", (s, s), 38)
    d = ImageDraw.Draw(img)
    dh = ImageDraw.Draw(hmap)
    dr = ImageDraw.Draw(rmap)
    cell = 128
    rng = random.Random(19)
    for gy in range(0, s, cell):
        for gx in range(0, s, cell):
            dv = rng.randint(-5, 9)
            # Chamfered dark sapphire silicon wafer
            poly = [
                (gx + 14, gy + 6),
                (gx + cell - 14, gy + 6),
                (gx + cell - 6, gy + 14),
                (gx + cell - 6, gy + cell - 14),
                (gx + cell - 14, gy + cell - 6),
                (gx + 14, gy + cell - 6),
                (gx + 6, gy + cell - 14),
                (gx + 6, gy + 14),
            ]
            d.polygon(poly, fill=(14 + dv, 44 + dv, 128 + dv * 2))
            dr.polygon(poly, fill=34)
            dh.polygon(poly, fill=215)
            # Fine horizontal micro-fingers
            for ry in range(gy + 16, gy + cell - 10, 8):
                d.line([(gx + 10, ry), (gx + cell - 10, ry)], fill=(48, 88, 174), width=1)
            # Twin bright silver busbars
            for bx in (gx + 36, gx + cell - 36):
                d.line([(bx, gy + 8), (bx, gy + cell - 8)], fill=(192, 214, 240), width=3)
                dr.line([(bx, gy + 8), (bx, gy + cell - 8)], fill=52, width=3)
            # Recessed titanium cell carrier frame
            d.rectangle([gx, gy, gx + cell - 1, gy + cell - 1], outline=(182, 198, 222), width=5)
            dh.rectangle([gx, gy, gx + cell - 1, gy + cell - 1], outline=96, width=5)
            dr.rectangle([gx, gy, gx + cell - 1, gy + cell - 1], fill=None, outline=120, width=5)

    h_arr = np.array(hmap.filter(ImageFilter.GaussianBlur(radius=0.5)), dtype=np.float32) / 255.0
    img.save(OUT_DIR / "space_solar_albedo.png")
    rmap.save(OUT_DIR / "space_solar_rough.png")
    _height_to_normal(h_arr, strength=2.8).save(OUT_DIR / "space_solar_normal.png")


# ---------------------------------------------------------------------------
# 5. High-Detail Orbital Earth + Night City Lights
# ---------------------------------------------------------------------------


def build_space_earth() -> None:
    w, h = 2048, 1024
    # Periodic spherical-ish domain-warped FBM using fast vectorized periodic noise
    warp_x = _fbm_tile(h, w, [(2, 4, 0.55), (4, 8, 0.30), (8, 16, 0.15)], seed=201)
    warp_y = _fbm_tile(h, w, [(2, 4, 0.55), (4, 8, 0.30), (8, 16, 0.15)], seed=211)
    raw = _fbm_tile(
        h,
        w,
        [(2, 4, 0.36), (4, 8, 0.24), (8, 16, 0.16), (18, 36, 0.11), (42, 84, 0.08), (88, 176, 0.05)],
        seed=223,
    )
    moist = _fbm_tile(h, w, [(3, 6, 0.50), (7, 14, 0.32), (16, 32, 0.18)], seed=233)
    detail = _fbm_tile(h, w, [(16, 32, 0.42), (40, 80, 0.32), (96, 192, 0.26)], seed=241)

    # Apply subtle smooth domain warp via integer roll-interpolation approximation
    ys = np.arange(h)[:, None]
    xs = np.arange(w)[None, :]
    wy = np.clip((ys + (warp_y - 0.5) * 90).astype(np.int32), 0, h - 1)
    wx = (xs + (warp_x - 0.5) * 140).astype(np.int32) % w
    n = raw[wy, wx] + (detail - 0.5) * 0.055
    m = moist[wy, wx]

    lat = np.abs(np.linspace(-1.0, 1.0, h, dtype=np.float32))[:, None]
    # Continents mask with crisp coastline sand/turquoise shelf blend
    land_level = 0.51
    land_blend = np.clip((n - (land_level - 0.008)) / 0.016, 0.0, 1.0)
    is_land = n > land_level
    elev = np.clip((n - land_level) / 0.34, 0.0, 1.0)
    depth = np.clip((land_level - n) / 0.36, 0.0, 1.0)

    # Ocean: deep indigo abyss -> radiant cyan-turquoise continental shelf!
    ocean_r = 5.0 + np.power(1.0 - depth, 3.0) * 44.0
    ocean_g = 32.0 + np.power(1.0 - depth, 2.0) * 138.0
    ocean_b = 108.0 + np.power(1.0 - depth, 1.5) * 124.0

    # Land: rich rainforest green -> temperate olive -> arid Sahara ochre -> mountain rock -> snow peaks
    desert_mask = np.clip((1.0 - np.abs(lat - 0.28) / 0.22), 0.0, 1.0) * np.clip((0.56 - m) * 2.8, 0.0, 1.0)
    desert_mask = desert_mask * desert_mask * (3.0 - 2.0 * desert_mask)
    veg_r = 24.0 + detail * 34.0 + elev * 84.0
    veg_g = 86.0 + detail * 48.0 + elev * 28.0 - lat * 32.0
    veg_b = 28.0 + detail * 20.0 + elev * 22.0
    des_r = 188.0 + detail * 36.0
    des_g = 152.0 + detail * 30.0
    des_b = 94.0 + detail * 22.0
    land_r = veg_r * (1.0 - desert_mask) + des_r * desert_mask
    land_g = veg_g * (1.0 - desert_mask) + des_g * desert_mask
    land_b = veg_b * (1.0 - desert_mask) + des_b * desert_mask

    # High alpine mountain ridges & snow caps
    mtn = np.clip((elev - 0.44) / 0.22, 0.0, 1.0)
    land_r = land_r * (1.0 - mtn) + (186.0 + detail * 48.0) * mtn
    land_g = land_g * (1.0 - mtn) + (192.0 + detail * 46.0) * mtn
    land_b = land_b * (1.0 - mtn) + (202.0 + detail * 44.0) * mtn

    r = ocean_r * (1.0 - land_blend) + land_r * land_blend
    g = ocean_g * (1.0 - land_blend) + land_g * land_blend
    b = ocean_b * (1.0 - land_blend) + land_b * land_blend

    # Polar ice caps
    ice = np.clip((lat - (0.79 + (detail - 0.5) * 0.14)) * 12.0, 0.0, 1.0)
    r = r * (1.0 - ice) + 232.0 * ice
    g = g * (1.0 - ice) + 242.0 * ice
    b = b * (1.0 - ice) + 252.0 * ice

    # Sparkling coastal golden city lights on emissive map!
    coast = is_land & (n < land_level + 0.075) & (lat < 0.72)
    city_noise = _fbm_tile(h, w, [(24, 48, 0.6), (64, 128, 0.4)], seed=251)
    rng = np.random.default_rng(263)
    dots = rng.random((h, w), dtype=np.float32) > 0.94
    lights = coast & (city_noise > 0.52) & dots
    em = np.zeros((h, w, 3), dtype=np.float32)
    em[lights] = [255.0, 206.0, 118.0]

    # Swirling multi-layer cloud systems with subtle soft drop shadow
    c_raw = _fbm_tile(h, w, [(3, 6, 0.44), (7, 14, 0.28), (15, 30, 0.18), (34, 68, 0.10)], seed=277)
    cw_y = np.clip((ys + (warp_x - 0.5) * 160).astype(np.int32), 0, h - 1)
    cw_x = (xs + (warp_y - 0.5) * 260).astype(np.int32) % w
    c = c_raw[cw_y, cw_x]
    c_alpha = np.clip((c - 0.50) * 3.1, 0.0, 0.94)
    # Soft cloud shadow offset slightly SE
    c_shadow = np.roll(np.roll(c_alpha, 5, axis=0), 7, axis=1) * 0.36
    r *= 1.0 - c_shadow
    g *= 1.0 - c_shadow
    b *= 1.0 - c_shadow
    # Bright crisp clouds on top
    r = r * (1.0 - c_alpha) + 244.0 * c_alpha
    g = g * (1.0 - c_alpha) + 249.0 * c_alpha
    b = b * (1.0 - c_alpha) + 255.0 * c_alpha
    # Soft azure atmosphere rim tint
    em = em * (1.0 - c_alpha[..., None] * 0.65)
    # Faint atmospheric sunlight bounce embedded delicately so planet always pops in orbit
    em[..., 0] += r * 0.26
    em[..., 1] += g * 0.30
    em[..., 2] += b * 0.38

    rgb = np.stack([r, g, b], axis=-1)
    _save_rgb(rgb, "space_earth_albedo.png")
    _save_rgb(em, "space_earth_emissive.png")


# ---------------------------------------------------------------------------
# 6. Turbulent Ringed Gas Giant + Saturn-Style RGBA Rings
# ---------------------------------------------------------------------------


def build_space_gas_planet() -> None:
    w, h = 2048, 1024
    turb = _fbm_tile(h, w, [(4, 8, 0.48), (10, 20, 0.30), (24, 48, 0.14), (48, 96, 0.08)], seed=307)
    ys = np.linspace(0.0, 1.0, h, dtype=np.float32)[:, None]
    xs = np.linspace(0.0, 1.0, w, dtype=np.float32)[None, :]
    y_warp = ys + (turb - 0.5) * 0.065 + np.sin(xs * math.pi * 6.0 + ys * 14.0) * 0.012
    # Deep blue-indigo / pearl-cyan / violet-amber exotic gas giant bands
    palette = np.array(
        [
            [26, 42, 108],
            [52, 86, 168],
            [112, 158, 214],
            [178, 198, 228],
            [126, 114, 196],
            [62, 162, 204],
            [42, 68, 142],
            [156, 142, 208],
        ],
        dtype=np.float32,
    )
    t = np.abs(y_warp * 1.9 * (len(palette) - 1))
    i0 = np.floor(t).astype(np.int32) % len(palette)
    i1 = (i0 + 1) % len(palette)
    frac = (t - np.floor(t))[..., None]
    rgb = palette[i0] * (1.0 - frac) + palette[i1] * frac

    # Iconic swirling storm vortex eye!
    dx = (xs - 0.38) * 10.0
    dy = (ys - 0.62) * 16.0
    dist = np.sqrt(dx * dx + dy * dy)
    eye = np.exp(-dist * dist * 1.6)
    swirl = 0.5 + 0.5 * np.sin(dist * 10.0 - np.arctan2(dy, dx) * 2.0)
    eye_col = np.array([228, 178, 142], dtype=np.float32) * (0.72 + 0.28 * swirl[..., None])
    rgb = rgb * (1.0 - eye[..., None] * 0.85) + eye_col * (eye[..., None] * 0.85)
    _save_rgb(rgb, "space_gas_planet_albedo.png")

    # Saturn-style translucent concentric ring texture (1024 x 64 RGBA, U = radial r_in..r_out)
    rw, rh = 1024, 64
    u = np.linspace(0.0, 1.0, rw, dtype=np.float32)
    rng = np.random.default_rng(313)
    fine = np.sin(u * 280.0) * 0.16 + np.sin(u * 610.0) * 0.10 + rng.normal(0.0, 0.05, rw).astype(np.float32)
    # Envelope: fade in, crisp Cassini gap at 0.58..0.64, secondary Encke gap at 0.84..0.86
    env = np.clip(u * 9.0, 0.0, 1.0) * np.clip((1.0 - u) * 7.5, 0.0, 1.0)
    cassini = 1.0 - 0.92 * np.exp(-np.square((u - 0.61) / 0.026))
    encke = 1.0 - 0.78 * np.exp(-np.square((u - 0.85) / 0.011))
    density = np.clip((0.58 + fine + 0.22 * np.sin(u * 22.0)) * env * cassini * encke, 0.0, 1.0)
    alpha = np.clip(density * 215.0, 0, 255).astype(np.uint8)
    cr = np.clip(142 + 68 * np.sin(u * 11.0 + 0.4) + 38 * u, 95, 238).astype(np.uint8)
    cg = np.clip(178 + 44 * np.cos(u * 15.0) + 18 * u, 130, 240).astype(np.uint8)
    cb = np.clip(222 + 24 * np.sin(u * 26.0), 185, 255).astype(np.uint8)
    rgba = np.zeros((rh, rw, 4), dtype=np.uint8)
    rgba[..., 0] = cr[None, :]
    rgba[..., 1] = cg[None, :]
    rgba[..., 2] = cb[None, :]
    rgba[..., 3] = alpha[None, :]
    Image.fromarray(rgba, mode="RGBA").save(OUT_DIR / "space_planet_ring_albedo.png")


# ---------------------------------------------------------------------------
# 7. Cratered Basalt Asteroid PBR Set (seamless)
# ---------------------------------------------------------------------------


def build_space_asteroid() -> None:
    s = 1024
    rock = _fbm_tile(s, s, [(4, 4, 0.42), (10, 10, 0.28), (24, 24, 0.18), (64, 64, 0.12)], seed=401)
    # Stamp sharp circular impact craters into heightfield (wrap-around seamless)
    h = rock.copy()
    yy, xx = np.mgrid[0:s, 0:s].astype(np.float32)
    rng = random.Random(409)
    for _ in range(38):
        cy = rng.uniform(0, s)
        cx = rng.uniform(0, s)
        rad = rng.uniform(22.0, 96.0)
        dy = np.minimum(np.abs(yy - cy), s - np.abs(yy - cy))
        dx = np.minimum(np.abs(xx - cx), s - np.abs(xx - cx))
        d = np.sqrt(dx * dx + dy * dy) / rad
        bowl = np.clip(1.0 - d * d, 0.0, 1.0) * 0.28
        rim = np.exp(-np.square((d - 0.96) / 0.14)) * 0.11
        h = h - bowl + rim
    h = np.clip(h, 0.0, 1.0)
    # Desaturated cosmic slate/silicate rock with bright rim regolith dust
    rgb = np.zeros((s, s, 3), dtype=np.float32)
    rgb[..., 0] = 68.0 + h * 92.0
    rgb[..., 1] = 66.0 + h * 88.0
    rgb[..., 2] = 74.0 + h * 86.0
    rough = 175.0 + (1.0 - h) * 65.0
    _save_rgb(rgb, "space_asteroid_albedo.png")
    _save_gray(rough, "space_asteroid_rough.png")
    _height_to_normal(h, strength=6.5).save(OUT_DIR / "space_asteroid_normal.png")


# ---------------------------------------------------------------------------
# 8. RG/MG Gunpla Armor & Inner Frame PBR Sets + Shield Graphic Decal
# ---------------------------------------------------------------------------


def build_gundam_textures() -> None:
    s = 1024
    # Subtle micro-satin pearl lacquer grain (NO big industrial wall rivets!)
    micro = _fbm_tile(s, s, [(16, 16, 0.45), (48, 48, 0.35), (128, 128, 0.20)], seed=503)
    base_val = 232.0 + (micro - 0.5) * 10.0
    rgb = np.stack([base_val, base_val + 2.0, base_val + 6.0], axis=-1)
    img = Image.fromarray(np.clip(rgb, 0, 255).astype(np.uint8), mode="RGB")
    hmap = Image.new("L", (s, s), 205)
    rmap = Image.new("L", (s, s), 68)
    d = ImageDraw.Draw(img)
    dh = ImageDraw.Draw(hmap)
    dr = ImageDraw.Draw(rmap)
    rng = random.Random(521)

    # Real-Grade / Master-Grade TWO-TONE white/cool-grey modular panel layout!
    step = 256
    for gy in range(0, s, step):
        for gx in range(0, s, step):
            # Alternate subtle cool titanium-white vs pearl-white tiles
            if (gx // step + gy // step) % 2 == 1:
                tile = np.array(img.crop((gx, gy, gx + step, gy + step)), dtype=np.float32)
                tile *= np.array([0.92, 0.93, 0.95], dtype=np.float32)
                img.paste(Image.fromarray(np.clip(tile, 0, 255).astype(np.uint8)), (gx, gy))
                dr.rectangle([gx, gy, gx + step - 1, gy + step - 1], fill=82)
            # Razor-thin crisp dark-grey Gunpla panel scribe lines!
            d.rectangle([gx, gy, gx + step - 1, gy + step - 1], outline=(112, 122, 138), width=2)
            dh.rectangle([gx, gy, gx + step - 1, gy + step - 1], outline=80, width=2)
            # Varied RG armor scribe lines so adjacent plates feel custom-engineered
            pat = rng.randint(0, 3)
            if pat == 0:
                d.line([(gx + 48, gy + 4), (gx + 48, gy + 88), (gx + 104, gy + 144), (gx + 104, gy + step - 5)], fill=(126, 136, 150), width=2)
                dh.line([(gx + 48, gy + 4), (gx + 48, gy + 88), (gx + 104, gy + 144), (gx + 104, gy + step - 5)], fill=98, width=2)
            elif pat == 1:
                d.line([(gx + 4, gy + 160), (gx + 118, gy + 160), (gx + 164, gy + 210), (gx + step - 5, gy + 210)], fill=(126, 136, 150), width=2)
                dh.line([(gx + 4, gy + 160), (gx + 118, gy + 160), (gx + 164, gy + 210), (gx + step - 5, gy + 210)], fill=98, width=2)
            elif pat == 2:
                d.line([(gx + 184, gy + 4), (gx + 184, gy + step - 5)], fill=(130, 140, 154), width=2)
                dh.line([(gx + 184, gy + 4), (gx + 184, gy + step - 5)], fill=104, width=2)
            if rng.random() < 0.55:
                d.rectangle([gx + 188, gy + 24, gx + 228, gy + 58], outline=(128, 138, 152), width=2)
                dh.rectangle([gx + 188, gy + 24, gx + 228, gy + 58], outline=96, width=2)
            for rx, ry in ((gx + 18, gy + 18), (gx + step - 19, gy + 18), (gx + 18, gy + step - 19), (gx + step - 19, gy + step - 19)):
                d.ellipse([rx - 2, ry - 2, rx + 2, ry + 2], fill=(122, 132, 148))
                dh.ellipse([rx - 2, ry - 2, rx + 2, ry + 2], fill=135)
            # Subtle occasional caution stencils (never stamped on every tile)
            rv = rng.random()
            if rv < 0.16:
                dx, dy = gx + 128, gy + 196
                d.rectangle([dx, dy, dx + 26, dy + 7], fill=(196, 48, 52))
                d.line([(dx + 32, dy + 3), (dx + 72, dy + 3)], fill=(116, 124, 136), width=2)
            elif rv < 0.28:
                dx, dy = gx + 18, gy + 132
                d.polygon([(dx, dy + 14), (dx + 9, dy), (dx + 18, dy + 14)], fill=(214, 144, 28))

    h_arr = np.array(hmap.filter(ImageFilter.GaussianBlur(radius=0.35)), dtype=np.float32) / 255.0
    img.save(OUT_DIR / "gundam_armor_albedo.png")
    rmap.save(OUT_DIR / "gundam_armor_rough.png")
    _height_to_normal(h_arr, strength=2.6).save(OUT_DIR / "gundam_armor_normal.png")

    # Anodized brushed gunmetal inner-frame texture
    fb = _fbm_tile(s, s, [(8, 64, 0.55), (24, 128, 0.45)], seed=541)
    f_arr = np.stack([36 + fb * 24, 40 + fb * 26, 49 + fb * 30], axis=-1)
    fimg = Image.fromarray(np.clip(f_arr, 0, 255).astype(np.uint8))
    fh = Image.new("L", (s, s), 165)
    fd = ImageDraw.Draw(fimg)
    fdh = ImageDraw.Draw(fh)
    for y in range(0, s, 64):
        fd.line([(0, y), (s, y)], fill=(18, 21, 28), width=3)
        fdh.line([(0, y), (s, y)], fill=62, width=3)
    for x in range(0, s, 128):
        fd.line([(x, 0), (x, s)], fill=(20, 24, 32), width=2)
        fdh.line([(x, 0), (x, s)], fill=72, width=2)
        for y in range(32, s, 64):
            fd.ellipse([x + 12, y - 4, x + 20, y + 4], fill=(82, 92, 108))
            fdh.ellipse([x + 12, y - 4, x + 20, y + 4], fill=232)
    fimg.save(OUT_DIR / "gundam_frame_albedo.png")
    _height_to_normal(np.array(fh, dtype=np.float32) / 255.0 + (fb - 0.5) * 0.08, strength=3.0).save(
        OUT_DIR / "gundam_frame_normal.png"
    )

    # RX-78 Kite Shield Decal Plate (512 x 1024)
    sw, sh = 512, 1024
    sh_img = Image.new("RGB", (sw, sh), (192, 26, 32))
    sd = ImageDraw.Draw(sh_img)
    # Subtle vertical panel shading + micro seams
    sd.rectangle([18, 18, sw - 19, sh - 19], outline=(120, 14, 18), width=4)
    sd.line([(18, 260), (sw - 19, 260)], fill=(130, 16, 20), width=3)
    sd.line([(18, 760), (sw - 19, 760)], fill=(130, 16, 20), width=3)
    sd.line([(sw // 2, 18), (sw // 2, 120)], fill=(130, 16, 20), width=2)
    # Subtle dark bevel corner markings
    f_med = _load_font(44)
    f_sm = _load_font(26)
    sd.text((sw // 2, 86), "E.F.S.F.", fill=(246, 246, 250), font=f_med, anchor="mm")
    sd.text((sw // 2, 888), "WB 102", fill=(246, 246, 250), font=f_med, anchor="mm")
    sd.text((sw // 2, 938), "RX-78 // GP", fill=(255, 212, 98), font=f_sm, anchor="mm")
    sh_img.save(OUT_DIR / "gundam_shield_decal.png")


# ---------------------------------------------------------------------------
# 9. Upgraded Start Gantry Banner & Trackside Holographic Billboard
# ---------------------------------------------------------------------------


def build_banners() -> None:
    bw, bh = 1024, 256
    banner = Image.new("RGB", (bw, bh), (7, 14, 30))
    bem = Image.new("RGB", (bw, bh), (0, 0, 0))
    d = ImageDraw.Draw(banner)
    de = ImageDraw.Draw(bem)

    # Subtle scanline metallic backing
    for y in range(0, bh, 4):
        d.line([(0, y), (bw, y)], fill=(11, 22, 46), width=1)

    for i in range(6):
        x0 = 24 + i * 31
        col = (44, 226, 255) if i % 2 == 0 else (255, 198, 46)
        pts = [(x0, 26), (x0 + 21, 26), (x0 + 50, 128), (x0 + 21, 230), (x0, 230), (x0 + 29, 128)]
        d.polygon(pts, fill=col)
        de.polygon(pts, fill=(col[0] // 2, col[1] // 2, col[2] // 2))
        rx0 = bw - 24 - i * 31
        rpts = [(rx0, 26), (rx0 - 21, 26), (rx0 - 50, 128), (rx0 - 21, 230), (rx0, 230), (rx0 - 29, 128)]
        d.polygon(rpts, fill=col)
        de.polygon(rpts, fill=(col[0] // 2, col[1] // 2, col[2] // 2))

    d.rectangle([0, 0, bw, 14], fill=(46, 222, 255))
    d.rectangle([0, bh - 14, bw, bh], fill=(255, 196, 38))
    de.rectangle([0, 0, bw, 14], fill=(28, 165, 212))
    de.rectangle([0, bh - 14, bw, bh], fill=(175, 122, 22))
    d.text((bw // 2, 108), "ORBITAL START", fill=(242, 250, 255), font=_load_font(64), anchor="mm")
    d.text((bw // 2, 184), "SIDE-07 COLONY RING // GP", fill=(78, 228, 255), font=_load_font(27), anchor="mm")
    de.text((bw // 2, 108), "ORBITAL START", fill=(155, 220, 255), font=_load_font(64), anchor="mm")
    de.text((bw // 2, 184), "SIDE-07 COLONY RING // GP", fill=(36, 160, 205), font=_load_font(27), anchor="mm")
    banner.save(OUT_DIR / "start_banner_space.png")
    bem.save(OUT_DIR / "start_banner_space_emissive.png")

    pw, ph = 1024, 512
    bb = Image.new("RGB", (pw, ph), (7, 13, 30))
    bbe = Image.new("RGB", (pw, ph), (0, 0, 0))
    db = ImageDraw.Draw(bb)
    dbe = ImageDraw.Draw(bbe)
    for y in range(280, ph, 26):
        db.line([(0, y), (pw, y)], fill=(22, 82, 148), width=2)
        dbe.line([(0, y), (pw, y)], fill=(8, 42, 92), width=2)
    for x in range(-220, pw + 220, 104):
        db.line([(pw // 2, 258), (x, ph)], fill=(22, 82, 148), width=2)
    db.ellipse([pw // 2 - 144, 48, pw // 2 + 144, 336], outline=(56, 224, 255), width=10)
    dbe.ellipse([pw // 2 - 144, 48, pw // 2 + 144, 336], outline=(24, 152, 202), width=10)
    # Sharp double-bladed V-fin emblem
    vpts = [(pw // 2, 228), (pw // 2 - 208, 92), (pw // 2 - 156, 188), (pw // 2, 268), (pw // 2 + 156, 188), (pw // 2 + 208, 92)]
    db.polygon(vpts, fill=(255, 206, 48))
    dbe.polygon(vpts, fill=(168, 126, 24))
    db.polygon([(pw // 2 - 24, 206), (pw // 2 + 24, 206), (pw // 2 + 16, 282), (pw // 2 - 16, 282)], fill=(235, 42, 52))
    # Corner telemetry brackets
    for cx, cy, sx, sy in ((26, 26, 1, 1), (pw - 26, 26, -1, 1), (26, ph - 26, 1, -1), (pw - 26, ph - 26, -1, -1)):
        db.line([(cx, cy), (cx + sx * 52, cy)], fill=(68, 226, 255), width=5)
        db.line([(cx, cy), (cx, cy + sy * 52)], fill=(68, 226, 255), width=5)
    db.rectangle([0, 0, pw, 14], fill=(56, 224, 255))
    db.rectangle([0, ph - 14, pw, ph], fill=(228, 44, 54))
    db.text((pw // 2, 368), "MOBILE SUIT GP", fill=(246, 250, 255), font=_load_font(86), anchor="mm")
    db.text((pw // 2, 446), "SIDE-07 // E.F.S.F. ORBITAL CIRCUIT", fill=(255, 206, 62), font=_load_font(34), anchor="mm")
    dbe.text((pw // 2, 368), "MOBILE SUIT GP", fill=(142, 204, 242), font=_load_font(86), anchor="mm")
    dbe.text((pw // 2, 446), "SIDE-07 // E.F.S.F. ORBITAL CIRCUIT", fill=(148, 108, 24), font=_load_font(34), anchor="mm")
    bb.save(OUT_DIR / "billboard_space_colony.png")
    bbe.save(OUT_DIR / "billboard_space_colony_emissive.png")


def build_hangar_and_cryo_textures() -> None:
    """Armored catapult hangar interior wall ribbing + frosted cryo deck PBR maps."""
    w, h = 1024, 1024
    # Hangar wall albedo (multi-tone industrial bays, caution chevrons, maintenance ports)
    img = Image.new("RGB", (w, h), (38, 46, 60))
    em = Image.new("RGB", (w, h), (0, 0, 0))
    d = ImageDraw.Draw(img)
    de = ImageDraw.Draw(em)
    rng = random.Random(7807)

    # Recessed armor bay blocks
    for bx in range(0, w, 256):
        d.rectangle([bx + 8, 8, bx + 248, h - 8], fill=(48, 58, 74), outline=(22, 28, 38), width=6)
        d.rectangle([bx + 26, 120, bx + 230, 740], fill=(32, 39, 52), outline=(66, 78, 96), width=3)
        # Vertical structural ribs inside recessed bay
        for rx in range(bx + 52, bx + 216, 40):
            d.rectangle([rx, 140, rx + 12, 720], fill=(54, 66, 84))
        # Subtle stencil plating variation
        for _ in range(18):
            x0 = bx + rng.randint(28, 200)
            y0 = rng.randint(150, 680)
            d.rectangle([x0, y0, x0 + rng.randint(16, 36), y0 + rng.randint(8, 20)], fill=(62, 74, 92))
        # Glowing cyan/amber bay light bars (high-contrast launch runway rhythm!)
        d.rectangle([bx + 42, 46, bx + 214, 78], fill=(72, 224, 255))
        de.rectangle([bx + 42, 46, bx + 214, 78], fill=(60, 200, 245))
        d.rectangle([bx + 42, 818, bx + 214, 846], fill=(255, 190, 42))
        de.rectangle([bx + 42, 818, bx + 214, 846], fill=(215, 142, 24))
        # Mid coolant slit
        d.rectangle([bx + 32, 428, bx + 224, 444], fill=(46, 208, 255))
        de.rectangle([bx + 32, 428, bx + 224, 444], fill=(36, 178, 225))
    # Lower caution chevron band
    d.rectangle([0, 880, w, 1024], fill=(26, 30, 38))
    for cx in range(-128, w + 128, 64):
        pts = [(cx, 1016), (cx + 32, 1016), (cx + 76, 892), (cx + 44, 892)]
        d.polygon(pts, fill=(238, 178, 28))
    # Subtle grime grain
    arr = np.asarray(img, dtype=np.int16)
    noise = np.random.default_rng(7808).integers(-6, 7, size=(h, w, 1))
    arr = np.clip(arr + noise, 0, 255).astype(np.uint8)
    Image.fromarray(arr).save(OUT_DIR / "space_hangar_wall_albedo.png")
    em.save(OUT_DIR / "space_hangar_wall_emissive.png")

    # Frosted cryo-coolant deck plate texture
    cw, ch = 512, 512
    cryo = Image.new("RGB", (cw, ch), (156, 214, 244))
    dc = ImageDraw.Draw(cryo)
    for y in range(0, ch, 64):
        for x in range(0, cw, 64):
            shade = 148 + ((x + y) % 128 == 0) * 18
            dc.rectangle([x + 2, y + 2, x + 62, y + 62], fill=(shade, shade + 56, min(255, shade + 88)), outline=(92, 158, 206), width=2)
    crng = random.Random(7809)
    for _ in range(140):
        x0, y0 = crng.randint(0, cw), crng.randint(0, ch)
        dx, dy = crng.randint(-46, 46), crng.randint(-46, 46)
        dc.line([(x0, y0), (x0 + dx, y0 + dy)], fill=(232, 248, 255), width=crng.randint(1, 2))
    cryo.filter(ImageFilter.GaussianBlur(radius=0.5)).save(OUT_DIR / "space_cryo_albedo.png")


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    build_space_deck()
    build_space_hull_and_normal()
    build_space_colony_window()
    build_space_solar()
    build_space_earth()
    build_space_gas_planet()
    build_space_asteroid()
    build_gundam_textures()
    build_banners()
    build_hangar_and_cryo_textures()
    print("[space_textures] generated high-precision PBR texture suite in", OUT_DIR)


if __name__ == "__main__":
    main()
