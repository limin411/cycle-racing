#!/usr/bin/env python3
"""Build photorealistic PBR textures for Shenzhen Bay (`shenzhen_bay`).

Combines:
  1. Real CC0 Poly Haven source photographs (`blender/textures/cc0/`):
     - `szbay_ph_granite_*`  -> sunlit pale granite CBD plaza (`szbay_city_ground*`)
     - `szbay_ph_pavers_*`   -> Shenzhen Bay coral-red permeable bikeway (`szbay_paver_*`)
     - `asphalt_*`, `concrete_*`, `grass_*`, `bark_*`, `rock_*`, `wood_*`, `sand_*`
  2. Photorealistic orthographic architectural DSLR elevations & drone foliage
     (`blender/textures/art/szbay_*.jpg`) — zero cartoon outlines or logos:
     - `szbay_glass_teal.png` / `blue` / `silver` + derived glossy-pane normal/rough
     - `szbay_chunsun_diagrid.png` + normal
     - `szbay_cocoon_shell.png` + normal
     - `szbay_residential_facade.png`
     - `szbay_hill_forest.png` (seamless half-roll diamond crossfade)
     - `szbay_billboard_bay.png` (16:9 aerial Shenzhen Bay photograph)
  3. Clean magenta chroma-key cutout RGBA foliage cards (alphaMode MASK, zero purple fringe):
     - `szbay_banyan_leaf_rgba.png`
     - `szbay_palm_frond_rgba.png` (when source exists)
  4. Crisp motorsport-style brushed-steel `szbay_start_banner.png`.

Usage:
    python3 blender/scripts/build_textures_szbay.py --hd-out blender/textures-4k/final
"""

from __future__ import annotations

import argparse
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

REPO_ROOT = Path(__file__).resolve().parents[2]
ART_DIR = REPO_ROOT / "blender" / "textures" / "art"
CC0_DIR = REPO_ROOT / "blender" / "textures" / "cc0"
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
            "/System/Library/Fonts/Supplemental/DIN Condensed Bold.ttf",
            "/System/Library/Fonts/Supplemental/DIN Alternate Bold.ttf",
            "/System/Library/Fonts/Supplemental/Arial Black.ttf",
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


def _load_rgb(path: Path) -> Image.Image:
    if not path.exists():
        raise FileNotFoundError(f"missing source texture: {path}")
    return Image.open(path).convert("RGB")


def _level_and_tile(arr: np.ndarray, *, level_strength: float = 0.72, blend_frac: float = 0.025) -> np.ndarray:
    h, w, _ = arr.shape
    out = arr.astype(np.float32).copy()
    if level_strength > 0.0:
        row_mean = out.mean(axis=1, keepdims=True)
        col_mean = out.mean(axis=0, keepdims=True)
        global_mean = out.mean(axis=(0, 1), keepdims=True)
        yy = np.linspace(-1.0, 1.0, h, dtype=np.float32)[:, None, None]
        xx = np.linspace(-1.0, 1.0, w, dtype=np.float32)[None, :, None]
        slope_y = (row_mean * yy).mean(axis=0, keepdims=True) * 3.0
        slope_x = (col_mean * xx).mean(axis=1, keepdims=True) * 3.0
        drift = (yy * slope_y + xx * slope_x) * level_strength
        out = np.clip(out - drift, 0.0, 1.0)
        out = np.clip(out + (global_mean - out.mean(axis=(0, 1), keepdims=True)) * 0.5, 0.0, 1.0)
    if blend_frac > 0.0:
        bw = max(4, int(w * blend_frac))
        bh = max(4, int(h * blend_frac))
        t = np.linspace(0.0, 1.0, bw, dtype=np.float32)
        wt = (0.5 - 0.5 * np.cos(t * np.pi))[None, :, None]
        left = out[:, :bw, :].copy()
        right = out[:, -bw:, :].copy()
        avg_lr = left * wt + right * (1.0 - wt)
        out[:, :bw, :] = left * wt + avg_lr * (1.0 - wt)
        out[:, -bw:, :] = right * (1.0 - wt) + avg_lr * wt

        t = np.linspace(0.0, 1.0, bh, dtype=np.float32)
        wt = (0.5 - 0.5 * np.cos(t * np.pi))[:, None, None]
        top = out[:bh, :, :].copy()
        bot = out[-bh:, :, :].copy()
        avg_tb = top * wt + bot * (1.0 - wt)
        out[:bh, :, :] = top * wt + avg_tb * (1.0 - wt)
        out[-bh:, :, :] = bot * (1.0 - wt) + avg_tb * wt
    return np.clip(out, 0.0, 1.0)


def _make_seamless_organic(arr: np.ndarray, *, blend_frac: float = 0.22) -> np.ndarray:
    h, w, _ = arr.shape
    rolled = np.roll(np.roll(arr, h // 2, axis=0), w // 2, axis=1)
    yy = np.abs(np.linspace(-1.0, 1.0, h, dtype=np.float32))[:, None]
    xx = np.abs(np.linspace(-1.0, 1.0, w, dtype=np.float32))[None, :]
    d = np.maximum(xx, yy)
    t = np.clip((d - (1.0 - blend_frac * 2.0)) / (blend_frac * 2.0), 0.0, 1.0)
    w_roll = (0.5 - 0.5 * np.cos(t * np.pi))[:, :, None]
    return np.clip(arr * (1.0 - w_roll) + rolled * w_roll, 0.0, 1.0)


def _crop_to_period(arr: np.ndarray, search_min: int = 820) -> np.ndarray:
    h, w, _ = arr.shape
    gray = arr.mean(axis=2)
    band = min(14, h // 24)
    best_h, best_eh = h, float("inf")
    for ch in range(h, max(search_min, int(h * 0.88)), -1):
        sub = gray[:ch, :]
        err = float(np.mean(np.abs(sub[:band, :] - np.roll(sub, band, axis=0)[:band, :]))) + float(
            np.mean(np.abs(sub[0, :] - sub[-1, :]))
        ) * 0.9
        if err < best_eh:
            best_eh, best_h = err, ch
    best_w, best_ew = w, float("inf")
    for cw in range(w, max(search_min, int(w * 0.88)), -1):
        sub = gray[:best_h, :cw]
        err = float(np.mean(np.abs(sub[:, :band] - np.roll(sub, band, axis=1)[:, :band]))) + float(
            np.mean(np.abs(sub[:, 0] - sub[:, -1]))
        ) * 0.9
        if err < best_ew:
            best_ew, best_w = err, cw
    return arr[:best_h, :best_w, :]


def _height_to_normal(height: np.ndarray, strength: float = 3.0) -> Image.Image:
    gx = (np.roll(height, -1, axis=1) - np.roll(height, 1, axis=1)) * 0.5 * strength
    gy = (np.roll(height, -1, axis=0) - np.roll(height, 1, axis=0)) * 0.5 * strength
    nx, ny, nz = -gx, gy, np.ones_like(height)
    ln = np.sqrt(nx * nx + ny * ny + nz * nz) + 1e-6
    rgb = np.stack([(nx / ln) * 0.5 + 0.5, (ny / ln) * 0.5 + 0.5, (nz / ln) * 0.5 + 0.5], axis=-1)
    return Image.fromarray(np.clip(rgb * 255.0, 0, 255).astype(np.uint8), mode="RGB")


def _derive_curtain_maps(arr: np.ndarray, *, normal_strength: float = 2.8, glass_rough: float = 0.08, frame_rough: float = 0.44) -> tuple[Image.Image, Image.Image]:
    """Metallic/bright/neutral mullions proud & satin; darker blue glass panes recessed & mirror-glossy."""
    lum = arr[:, :, 0] * 0.299 + arr[:, :, 1] * 0.587 + arr[:, :, 2] * 0.114
    sat = arr.max(axis=2) - arr.min(axis=2)
    # Dark mullions or bright silver fins both have low saturation compared to blue glass!
    frame_mask = np.clip((0.18 - sat) * 4.5 + (lum - 0.65) * 2.0, 0.0, 1.0)
    height = frame_mask * 0.78 + lum * 0.22
    nrm = _height_to_normal(height, strength=normal_strength)
    rough = np.clip(glass_rough + frame_mask * (frame_rough - glass_rough), 0.04, 0.75)
    return nrm, Image.fromarray((rough * 255.0).astype(np.uint8), mode="L")


def _derive_stone_glaze_maps(arr: np.ndarray, *, normal_strength: float = 3.2, glass_rough: float = 0.08, stone_rough: float = 0.74) -> tuple[Image.Image, Image.Image]:
    """Warm light limestone piers/balcony slabs proud & matte; darker glazed bays recessed & glossy."""
    lum = arr[:, :, 0] * 0.299 + arr[:, :, 1] * 0.587 + arr[:, :, 2] * 0.114
    warm = np.clip((arr[:, :, 0] - arr[:, :, 2]) * 2.4, 0.0, 1.0)
    # Bright warm limestone has high luminance + warm R>B tint; shaded/reflective glass bays are darker or cooler
    stone_mask = np.clip((lum - 0.54) * 3.8 + warm * 0.35, 0.0, 1.0)
    height = stone_mask * 0.85 + lum * 0.15
    nrm = _height_to_normal(height, strength=normal_strength)
    rough = np.clip(glass_rough + stone_mask * (stone_rough - glass_rough), 0.05, 0.86)
    return nrm, Image.fromarray((rough * 255.0).astype(np.uint8), mode="L")


def _chroma_key_magenta(src: Path, out_path: Path, size: int) -> None:
    """Cleanly key pure #FF00FF magenta out of DSLR botanical photos with zero purple halo."""
    im = _load_rgb(src).resize((size, size), Image.LANCZOS)
    arr = np.asarray(im, dtype=np.float32) / 255.0
    r, g, b = arr[:, :, 0], arr[:, :, 1], arr[:, :, 2]
    # Magenta excess: high R & B relative to G
    mag = np.minimum(r, b) - g
    # Smooth crisp alpha transition targeting DSLR leaf anti-aliasing fringe
    alpha = 1.0 - np.clip((mag - 0.06) / 0.24, 0.0, 1.0)
    alpha = np.where(alpha < 0.15, 0.0, np.where(alpha > 0.88, 1.0, alpha))

    # Despill purple/magenta fringe cleanly along leaf boundaries (pull R,B down toward G)
    spill = np.clip(mag, 0.0, 1.0)
    r_clean = np.clip(r - spill * 0.85, 0.0, 1.0)
    b_clean = np.clip(b - spill * 0.90, 0.0, 1.0)
    # Slightly darken semi-transparent edge pixels only subtly to avoid bright magenta halo
    out = np.stack([r_clean, g, b_clean, alpha], axis=-1)
    Image.fromarray(np.clip(out * 255.0, 0, 255).astype(np.uint8), mode="RGBA").save(out_path)


def _chroma_key_green(src: Path, out_path: Path, size: int) -> None:
    """Cleanly key neon #00FF00 green screen out of bougainvillea while preserving dark green leaves."""
    im = _load_rgb(src).resize((size, size), Image.LANCZOS)
    arr = np.asarray(im, dtype=np.float32) / 255.0
    r, g, b = arr[:, :, 0], arr[:, :, 1], arr[:, :, 2]
    max_rb = np.maximum(r, b)
    # Neon green excess: leaves have low g and small (g - max_rb); #00FF00 has huge g and g - max_rb ~ 0.9+
    green_ex = g - max_rb
    is_bg = (green_ex - 0.16) / 0.22
    # Protect darker olive foliage where g is modest
    lum_guard = np.clip((g - 0.42) / 0.28, 0.0, 1.0)
    alpha = 1.0 - np.clip(is_bg * (0.35 + 0.65 * lum_guard), 0.0, 1.0)
    # Pure screen removal for bright neon green even at thin fringes
    alpha = np.where((g > 0.62) & (green_ex > 0.24), 0.0, alpha)
    alpha = np.where(alpha < 0.20, 0.0, np.where(alpha > 0.86, 1.0, alpha))

    # Despill bright green fringe along leaf/petal borders without darkening interiors
    spill = np.clip((green_ex - 0.10) * lum_guard, 0.0, 1.0)
    g_clean = np.clip(g - spill * 0.88, 0.0, 1.0)
    out = np.stack([r, g_clean, b, alpha], axis=-1)
    Image.fromarray(np.clip(out * 255.0, 0, 255).astype(np.uint8), mode="RGBA").save(out_path)


def _process_cc0_set(prefix: str, out_dir: Path, size: int, *, albedo_name: str, tint: tuple[float, float, float] | None = None, sat_mul: float = 1.0, bright: float = 1.0) -> None:
    alb = _load_rgb(CC0_DIR / f"{prefix}_albedo.jpg").resize((size, size), Image.LANCZOS)
    arr = np.asarray(alb, dtype=np.float32) / 255.0
    if tint is not None:
        # Preserve authentic photo micro-detail while grading toward Shenzhen Bay red bikeway / pale granite
        lum = arr[:, :, 0:1] * 0.299 + arr[:, :, 1:2] * 0.587 + arr[:, :, 2:3] * 0.114
        arr = lum * np.array(tint, dtype=np.float32)[None, None, :] * 1.45
    lum = arr[:, :, 0:1] * 0.299 + arr[:, :, 1:2] * 0.587 + arr[:, :, 2:3] * 0.114
    arr = lum + (arr - lum) * sat_mul
    arr = np.clip(arr * bright, 0.0, 1.0)
    Image.fromarray((arr * 255.0).astype(np.uint8), mode="RGB").save(out_dir / f"{albedo_name}.png")

    for suffix in ("normal", "rough"):
        p = CC0_DIR / f"{prefix}_{suffix}.jpg"
        if p.exists():
            Image.open(p).resize((size, size), Image.LANCZOS).save(out_dir / f"{albedo_name}_{suffix}.png")


def _make_start_banner_photo(w: int, h: int) -> Image.Image:
    """Clean modern motorsport-grade brushed steel & deep coastal navy gantry banner."""
    yy = np.linspace(0.0, 1.0, h, dtype=np.float32)[:, None]
    xx = np.linspace(0.0, 1.0, w, dtype=np.float32)[None, :]
    # Subtle anodized brushed-slate navy metal gradient (realistic LED event truss sign)
    c_top = np.array([0.05, 0.14, 0.26], dtype=np.float32)
    c_mid = np.array([0.04, 0.24, 0.44], dtype=np.float32)
    c_bot = np.array([0.03, 0.12, 0.22], dtype=np.float32)
    bg = np.where(yy[:, :, None] < 0.5, c_top + (c_mid - c_top) * (yy[:, :, None] * 2.0), c_mid + (c_bot - c_mid) * ((yy[:, :, None] - 0.5) * 2.0))
    rng = np.random.default_rng(19)
    brush = rng.normal(0.0, 0.008, size=(h, 1, 1)).astype(np.float32)
    bg = np.clip(bg + brush + np.cos((xx - 0.5) * np.pi)[:, :, None] * 0.04, 0.0, 1.0)
    im = Image.fromarray((bg * 255.0).astype(np.uint8), mode="RGB")
    draw = ImageDraw.Draw(im)

    # Crisp thin cyan & champagne-gold LED lightbar strips top & bottom
    bar = max(4, h // 42)
    draw.rectangle([0, 0, w, bar * 2], fill=(225, 232, 240))
    draw.rectangle([0, h - bar * 2, w, h], fill=(225, 232, 240))
    draw.rectangle([0, bar * 2, w, bar * 3], fill=(42, 198, 238))
    draw.rectangle([0, h - bar * 3, w, h - bar * 2], fill=(242, 194, 72))

    # Minimal subtle checkered motorsport flank blocks
    sq = max(12, h // 12)
    for col_x in (sq, w - sq * 2):
        for ri in range(3, (h // sq) - 2):
            for ci in range(2):
                if (ri + ci) % 2 == 0:
                    draw.rectangle([col_x + ci * sq, ri * sq, col_x + (ci + 1) * sq, (ri + 1) * sq], fill=(235, 240, 246))

    f_en = _load_font(int(h * 0.39), cjk=False)
    f_zh = _load_font(int(h * 0.16), cjk=True)
    text_en = "SHENZHEN BAY"
    bbox = draw.textbbox((0, 0), text_en, font=f_en)
    tw = bbox[2] - bbox[0]
    tx, ty = (w - tw) // 2, int(h * 0.18)
    draw.text((tx + 2, ty + 2), text_en, font=f_en, fill=(2, 10, 22))
    draw.text((tx, ty), text_en, font=f_en, fill=(250, 252, 255))

    text_zh = "深圳湾滨海环道  ·  NANSHAN GRAND LOOP"
    zbbox = draw.textbbox((0, 0), text_zh, font=f_zh)
    zw = zbbox[2] - zbbox[0]
    zx, zy = (w - zw) // 2, int(h * 0.65)
    draw.text((zx, zy), text_zh, font=f_zh, fill=(142, 222, 246))
    return im


def _save_photo_tile(
    art_name: str,
    out_path: Path,
    size: int,
    *,
    level_strength: float = 0.72,
    blend_frac: float = 0.015,
    organic_seamless: bool = False,
    auto_period: bool = False,
) -> np.ndarray:
    raw = np.asarray(_load_rgb(ART_DIR / art_name), dtype=np.float32) / 255.0
    if level_strength > 0.0:
        raw = _level_and_tile(raw, level_strength=level_strength, blend_frac=0.0)
    if auto_period:
        raw = _crop_to_period(raw)
    im = Image.fromarray(np.clip(raw * 255.0, 0, 255).astype(np.uint8), mode="RGB").resize((size, size), Image.LANCZOS)
    arr = np.asarray(im, dtype=np.float32) / 255.0
    if organic_seamless:
        arr = _make_seamless_organic(arr, blend_frac=0.22)
    elif blend_frac > 0.0:
        arr = _level_and_tile(arr, level_strength=0.0, blend_frac=blend_frac)
    Image.fromarray(np.clip(arr * 255.0, 0, 255).astype(np.uint8), mode="RGB").save(out_path)
    return arr


def generate_set(out_dir: Path, size: int) -> None:
    out_dir.mkdir(parents=True, exist_ok=True)

    # 1. Photorealistic architectural elevations
    teal = _save_photo_tile("szbay_glass_teal.jpg", out_dir / "szbay_glass_teal.png", size, level_strength=0.60, blend_frac=0.012)
    _save_photo_tile("szbay_glass_blue.jpg", out_dir / "szbay_glass_blue.png", size, level_strength=0.62, blend_frac=0.012)
    _save_photo_tile("szbay_glass_silver.jpg", out_dir / "szbay_glass_silver.png", size, level_strength=0.72, blend_frac=0.012)
    champagne = _save_photo_tile("szbay_glass_champagne.jpg", out_dir / "szbay_glass_champagne.png", size, level_strength=0.58, blend_frac=0.010)
    # Gentle warm sunlit lift so champagne-bronze towers read radiant on shaded faces too
    champagne_lit = np.clip(champagne * np.array([1.18, 1.15, 1.10], dtype=np.float32)[None, None, :], 0.0, 1.0)
    Image.fromarray((champagne_lit * 255.0).astype(np.uint8), mode="RGB").save(out_dir / "szbay_glass_champagne.png")
    champagne = champagne_lit
    chunsun = _save_photo_tile("szbay_chunsun_diagrid.jpg", out_dir / "szbay_chunsun_diagrid.png", size, level_strength=0.75, blend_frac=0.0, auto_period=True)
    cocoon = _save_photo_tile("szbay_cocoon_shell.jpg", out_dir / "szbay_cocoon_shell.png", size, level_strength=0.65, blend_frac=0.0, auto_period=True)
    res_arr = _save_photo_tile("szbay_residential_facade.jpg", out_dir / "szbay_residential_facade.png", size, level_strength=0.55, blend_frac=0.010)
    _save_photo_tile("szbay_hill_forest.jpg", out_dir / "szbay_hill_forest.png", size, level_strength=0.28, blend_frac=0.0, organic_seamless=True)

    # Luxury MixC stone-and-glass podium storefront (crop bottom 2.2% threshold sliver cleanly!)
    pod_raw = _load_rgb(ART_DIR / "szbay_podium_retail.jpg")
    pw, ph = pod_raw.size
    pod_crop = pod_raw.crop((0, 0, pw, int(ph * 0.978))).resize((size, size), Image.LANCZOS)
    pod_arr = _level_and_tile(np.asarray(pod_crop, dtype=np.float32) / 255.0, level_strength=0.35, blend_frac=0.008)
    Image.fromarray(np.clip(pod_arr * 255.0, 0, 255).astype(np.uint8), mode="RGB").save(out_dir / "szbay_podium_retail.png")

    # Derived glossy architectural glass roughness + recessed mullion normal maps
    nrm_sz = 512 if size <= 1024 else size

    def _save_nrm(im: Image.Image, name: str) -> None:
        if im.size != (nrm_sz, nrm_sz):
            im = im.resize((nrm_sz, nrm_sz), Image.LANCZOS)
        im.save(out_dir / name)

    glass_nrm, glass_rough = _derive_curtain_maps(teal, normal_strength=2.6, glass_rough=0.08, frame_rough=0.45)
    _save_nrm(glass_nrm, "szbay_glass_normal.png")
    glass_rough.save(out_dir / "szbay_glass_rough.png")
    champ_nrm, champ_rough = _derive_curtain_maps(champagne, normal_strength=2.9, glass_rough=0.08, frame_rough=0.36)
    _save_nrm(champ_nrm, "szbay_glass_champagne_normal.png")
    champ_rough.save(out_dir / "szbay_glass_champagne_rough.png")
    chunsun_nrm, _ = _derive_curtain_maps(chunsun, normal_strength=3.4, glass_rough=0.07, frame_rough=0.38)
    _save_nrm(chunsun_nrm, "szbay_chunsun_normal.png")
    cocoon_nrm, _ = _derive_curtain_maps(cocoon, normal_strength=3.2, glass_rough=0.14, frame_rough=0.46)
    _save_nrm(cocoon_nrm, "szbay_cocoon_normal.png")
    pod_nrm, pod_rough = _derive_stone_glaze_maps(pod_arr, normal_strength=3.2, glass_rough=0.07, stone_rough=0.72)
    _save_nrm(pod_nrm, "szbay_podium_retail_normal.png")
    pod_rough.save(out_dir / "szbay_podium_retail_rough.png")
    res_nrm, res_rough = _derive_stone_glaze_maps(res_arr, normal_strength=3.0, glass_rough=0.09, stone_rough=0.76)
    _save_nrm(res_nrm, "szbay_residential_normal.png")
    res_rough.save(out_dir / "szbay_residential_rough.png")

    # 2. Real Poly Haven + AmbientCG CC0 photo PBR ground sets (granite CBD plaza + red bikeway + REAL photographic park lawn!)
    _process_cc0_set("szbay_ph_granite", out_dir, size, albedo_name="szbay_city_ground", sat_mul=0.90, bright=1.02)
    _process_cc0_set(
        "szbay_ph_pavers",
        out_dir,
        size,
        albedo_name="szbay_paver_promenade",
        tint=(0.68, 0.34, 0.29),
        sat_mul=0.98,
        bright=0.96,
    )
    # Photorealistic Shenzhen Talent Park lawn: blend AmbientCG CC0 Grass001 (rich dense park turf)
    # + Grass004 (warm sunlit manicured grass blades) preserving 100% authentic photographic color!
    g1_alb = np.asarray(_load_rgb(CC0_DIR / "szbay_acg_grass001_albedo.jpg").resize((size, size), Image.LANCZOS), dtype=np.float32) / 255.0
    g4_alb = np.asarray(_load_rgb(CC0_DIR / "szbay_acg_grass004_albedo.jpg").resize((size, size), Image.LANCZOS), dtype=np.float32) / 255.0
    g1_ao = np.asarray(Image.open(CC0_DIR / "szbay_acg_grass001_ao.jpg").convert("L").resize((size, size), Image.LANCZOS), dtype=np.float32) / 255.0
    g_mix = g1_alb * 0.78 + g4_alb * 0.22
    # Preserve crisp dark-base / sunlit-tip blade contrast & natural subtropical green depth!
    g_mean = g_mix.mean(axis=(0, 1), keepdims=True)
    g_mix = np.clip(g_mean + (g_mix - g_mean) * 1.38, 0.0, 1.0)
    g_mix = g_mix * np.array([0.92, 1.04, 0.86], dtype=np.float32)[None, None, :]
    g_mix = g_mix * (0.58 + 0.42 * g1_ao[:, :, None])
    g_lum = g_mix[:, :, 0:1] * 0.299 + g_mix[:, :, 1:2] * 0.587 + g_mix[:, :, 2:3] * 0.114
    g_mix = np.clip(g_lum + (g_mix - g_lum) * 1.12, 0.0, 1.0)
    Image.fromarray((g_mix * 255.0).astype(np.uint8), mode="RGB").save(out_dir / "szbay_grass_real.png")

    g1_nrm = np.asarray(_load_rgb(CC0_DIR / "szbay_acg_grass001_normal.jpg").resize((size, size), Image.LANCZOS), dtype=np.float32) / 255.0
    g4_nrm = np.asarray(_load_rgb(CC0_DIR / "szbay_acg_grass004_normal.jpg").resize((size, size), Image.LANCZOS), dtype=np.float32) / 255.0
    g_nrm = np.clip(g1_nrm * 0.60 + g4_nrm * 0.40, 0.0, 1.0)
    Image.fromarray((g_nrm * 255.0).astype(np.uint8), mode="RGB").save(out_dir / "szbay_grass_real_normal.png")

    g1_rgh = np.asarray(Image.open(CC0_DIR / "szbay_acg_grass001_rough.jpg").convert("L").resize((size, size), Image.LANCZOS), dtype=np.float32) / 255.0
    g4_rgh = np.asarray(Image.open(CC0_DIR / "szbay_acg_grass004_rough.jpg").convert("L").resize((size, size), Image.LANCZOS), dtype=np.float32) / 255.0
    g_rgh = np.clip((g1_rgh * 0.60 + g4_rgh * 0.40) * 0.92 + 0.08, 0.45, 0.96)
    Image.fromarray((g_rgh * 255.0).astype(np.uint8), mode="L").save(out_dir / "szbay_grass_real_rough.png")

    # Keep Standard normal maps lean (512px) on ground/pavers so track.glb stays well under 25 MB redline
    if size <= 1024:
        for nrm_name in ("szbay_city_ground_normal.png", "szbay_paver_promenade_normal.png", "szbay_grass_real_normal.png"):
            np_path = out_dir / nrm_name
            if np_path.exists():
                Image.open(np_path).resize((512, 512), Image.LANCZOS).save(np_path)

    # 3. Clean alpha-cutout photorealistic foliage cards (banyan + palm frond + bougainvillea)
    _chroma_key_magenta(ART_DIR / "szbay_banyan_cutout.jpg", out_dir / "szbay_banyan_leaf_rgba.png", size)
    palm_src = ART_DIR / "szbay_palm_frond_cutout.jpg"
    if palm_src.exists():
        _chroma_key_magenta(palm_src, out_dir / "szbay_palm_frond_rgba.png", size)
    boug_src = ART_DIR / "szbay_bougainvillea_cutout.jpg"
    if boug_src.exists():
        boug_size = 512 if size <= 1024 else 1024
        _chroma_key_green(boug_src, out_dir / "szbay_bougainvillea_rgba.png", boug_size)

    # 4. Crisp photorealistic 16:9 aerial billboard & brushed-steel motorsport start banner
    bb_h = ((max(512, (size * 9) // 16)) // 4) * 4
    _load_rgb(ART_DIR / "szbay_billboard_bay.jpg").resize((size, bb_h), Image.LANCZOS).save(out_dir / "szbay_billboard_bay.png")
    _make_start_banner_photo(size, max(256, size // 4)).save(out_dir / "szbay_start_banner.png")
    print(f"[build_textures_szbay] wrote photoreal texture set ({size}px) -> {out_dir}")


def main() -> None:
    parser = argparse.ArgumentParser(description="Build photorealistic PBR Shenzhen Bay textures")
    parser.add_argument("--size", type=int, default=1024)
    parser.add_argument("--out", type=Path, default=OUT_DIR)
    parser.add_argument("--hd-out", type=Path, default=None)
    args = parser.parse_args()
    generate_set(args.out, args.size)
    if args.hd_out is not None:
        generate_set(args.hd_out, max(2048, args.size * 2))


if __name__ == "__main__":
    main()
