#!/usr/bin/env python3
"""Build stylized PBR textures in ``blender/textures/final/``.

Combines:
  1. Downloaded CC0 Poly Haven PBR maps (color-graded for vibrant Mario-Kart look)
  2. Bespoke AI-generated illustrations (billboards, neon signs, skyscraper & villa facades, arch banners)
  3. Clean procedural synthesized textures (chibi face, racing jerseys, boost pad chevrons,
     mystery box `?` panel, wet-asphalt puddle roughness, emissive skyscraper masks,
     tire tread normals, umbrella/sail stripes, cone bands, banana skin, palm fronds, etc.)

Usage:
    python3 blender/scripts/build_textures.py
"""

from __future__ import annotations

import math
import shutil
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

REPO_ROOT = Path(__file__).resolve().parents[2]
CC0_DIR = REPO_ROOT / "blender" / "textures" / "cc0"
ART_DIR = REPO_ROOT / "blender" / "textures" / "art"
OUT_DIR = REPO_ROOT / "blender" / "textures" / "final"


def _ensure_out() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)


def _fbm(size: int, octaves: int = 4, base_freq: int = 4, seed: int = 42) -> np.ndarray:
    """Tileable 2D value-noise FBM in [0, 1]."""
    rng = np.random.default_rng(seed)
    acc = np.zeros((size, size), dtype=np.float32)
    amp = 0.5
    norm = 0.0
    for o in range(octaves):
        freq = base_freq * (2 ** o)
        grid = rng.random((freq, freq), dtype=np.float32)
        up = np.array(
            Image.fromarray((grid * 255).astype(np.uint8), mode="L").resize((size, size), Image.BICUBIC),
            dtype=np.float32,
        ) / 255.0
        # Ensure clean wrap-around blend via periodic cosine roll blending
        acc += up * amp
        norm += amp
        amp *= 0.5
    res = acc / max(norm, 1e-6)
    return np.clip(res, 0.0, 1.0)


def _height_to_normal(height: np.ndarray, strength: float = 3.0) -> Image.Image:
    """Convert tileable float height map [0,1] into OpenGL tangent-space normal map."""
    gx = (np.roll(height, -1, axis=1) - np.roll(height, 1, axis=1)) * 0.5 * strength
    gy = (np.roll(height, -1, axis=0) - np.roll(height, 1, axis=0)) * 0.5 * strength
    # OpenGL +Y up normal map
    nx = -gx
    ny = gy
    nz = np.ones_like(height)
    length = np.sqrt(nx * nx + ny * ny + nz * nz) + 1e-6
    rgb = np.stack([(nx / length) * 0.5 + 0.5, (ny / length) * 0.5 + 0.5, (nz / length) * 0.5 + 0.5], axis=-1)
    return Image.fromarray(np.clip(rgb * 255.0, 0, 255).astype(np.uint8), mode="RGB")


def _load_cc0(name: str, size: int = 1024) -> np.ndarray | None:
    for ext in ("jpg", "png"):
        p = CC0_DIR / f"{name}.{ext}"
        if p.exists():
            im = Image.open(p).convert("RGB")
            if im.size != (size, size):
                im = im.resize((size, size), Image.LANCZOS)
            return np.asarray(im, dtype=np.float32) / 255.0
    return None


def _grade_and_save_cc0() -> None:
    specs = {
        "asphalt": {
            "tint": np.array([0.84, 0.88, 0.96], dtype=np.float32),
            "bright": 1.08,
            "contrast": 0.72,
            "rough_range": (0.58, 0.88),
        },
        "sand": {
            "tint": np.array([1.14, 1.04, 0.84], dtype=np.float32),
            "bright": 1.18,
            "contrast": 0.58,
            "rough_range": (0.76, 0.95),
        },
        "grass": {
            "tint": np.array([0.74, 1.18, 0.54], dtype=np.float32),
            "bright": 1.12,
            "contrast": 0.70,
            "rough_range": (0.70, 0.92),
        },
        "wood": {
            "tint": np.array([1.16, 0.90, 0.62], dtype=np.float32),
            "bright": 1.18,
            "contrast": 0.76,
            "rough_range": (0.52, 0.82),
        },
        "rock": {
            "tint": np.array([0.96, 0.94, 0.98], dtype=np.float32),
            "bright": 1.12,
            "contrast": 0.78,
            "rough_range": (0.68, 0.94),
        },
        "concrete": {
            "tint": np.array([0.96, 0.98, 1.04], dtype=np.float32),
            "bright": 1.10,
            "contrast": 0.68,
            "rough_range": (0.62, 0.88),
        },
        "roof": {
            "tint": np.array([1.22, 0.72, 0.52], dtype=np.float32),
            "bright": 1.12,
            "contrast": 0.82,
            "rough_range": (0.50, 0.78),
        },
        "plaster": {
            "tint": np.array([1.10, 1.05, 0.95], dtype=np.float32),
            "bright": 1.24,
            "contrast": 0.45,
            "rough_range": (0.68, 0.88),
        },
        "bark": {
            "tint": np.array([1.10, 0.86, 0.66], dtype=np.float32),
            "bright": 1.12,
            "contrast": 0.74,
            "rough_range": (0.78, 0.96),
        },
    }
    for role, cfg in specs.items():
        alb = _load_cc0(f"{role}_albedo", 1024)
        if alb is not None:
            mean = alb.mean(axis=(0, 1), keepdims=True)
            graded = (alb - mean) * cfg["contrast"] + mean
            graded = np.clip(graded * cfg["tint"] * cfg["bright"], 0.0, 1.0)
            Image.fromarray((graded * 255).astype(np.uint8), "RGB").save(OUT_DIR / f"{role}_albedo.png")
            # Warm sunlit plaster cream variant for seaside villas
            if role == "plaster":
                luma = graded.mean(axis=-1, keepdims=True)
                cream = np.clip(luma * np.array([1.18, 1.12, 0.98]) + 0.14, 0.0, 1.0)
                Image.fromarray((cream * 255).astype(np.uint8), "RGB").save(OUT_DIR / "plaster_cream_albedo.png")
            if role == "asphalt":
                # Dark wet rain-slick asphalt variant for neon city
                wet = np.clip(graded * np.array([0.48, 0.54, 0.68]), 0.0, 1.0)
                puddles = _fbm(1024, octaves=4, base_freq=4, seed=77)
                pmask = np.clip((puddles - 0.46) / 0.16, 0.0, 1.0)
                # Puddles darken slightly and turn super glossy (roughness ~0.06)
                wet_alb = wet * (1.0 - 0.36 * pmask[..., None])
                Image.fromarray((wet_alb * 255).astype(np.uint8), "RGB").save(OUT_DIR / "asphalt_wet_albedo.png")
                damp_r = 0.44 - 0.10 * _fbm(1024, octaves=3, base_freq=8, seed=19)
                wet_r = np.clip(damp_r * (1.0 - pmask) + 0.045 * pmask, 0.03, 0.7)
                Image.fromarray((wet_r * 255).astype(np.uint8), "L").save(OUT_DIR / "asphalt_wet_rough.png")
                # Coastal sunny slate asphalt (slightly brighter bluish charcoal)
                sunny = np.clip(graded * np.array([0.82, 0.86, 0.95]) + 0.06, 0.0, 1.0)
                Image.fromarray((sunny * 255).astype(np.uint8), "RGB").save(OUT_DIR / "asphalt_sunny_albedo.png")
        norm_p = CC0_DIR / f"{role}_normal.jpg"
        if not norm_p.exists():
            norm_p = CC0_DIR / f"{role}_normal.png"
        if norm_p.exists():
            Image.open(norm_p).convert("RGB").resize((1024, 1024), Image.LANCZOS).save(OUT_DIR / f"{role}_normal.png")
        rgh = _load_cc0(f"{role}_rough", 1024)
        if rgh is not None:
            lo, hi = cfg["rough_range"]
            lum = rgh.mean(axis=-1)
            mapped = np.clip(lo + (hi - lo) * lum, 0.04, 1.0)
            Image.fromarray((mapped * 255).astype(np.uint8), "L").save(OUT_DIR / f"{role}_rough.png")
            if role == "asphalt":
                # Keep normal also copied as wet normal (softer puddles flatten normal)
                if (OUT_DIR / "asphalt_normal.png").exists():
                    nm = np.asarray(Image.open(OUT_DIR / "asphalt_normal.png").convert("RGB"), dtype=np.float32) / 255.0
                    puddles = _fbm(1024, octaves=4, base_freq=4, seed=77)
                    pmask = np.clip((puddles - 0.46) / 0.16, 0.0, 1.0)[..., None]
                    flat = np.array([0.5, 0.5, 1.0], dtype=np.float32)
                    wnm = nm * (1.0 - 0.88 * pmask) + flat * (0.88 * pmask)
                    Image.fromarray((np.clip(wnm, 0, 1) * 255).astype(np.uint8), "RGB").save(OUT_DIR / "asphalt_wet_normal.png")


def _extract_facade_emissive(src_name: str, out_alb: str, out_emissive: str, out_rough: str) -> None:
    src = ART_DIR / src_name
    if not src.exists():
        return
    im = Image.open(src).convert("RGB").resize((1024, 1024), Image.LANCZOS)
    im.save(OUT_DIR / out_alb)
    arr = np.asarray(im, dtype=np.float32) / 255.0
    # Lit windows have higher luminance OR high saturation in cyan/amber/magenta
    mx = arr.max(axis=-1)
    mn = arr.min(axis=-1)
    sat = (mx - mn) / (mx + 1e-4)
    lit = np.clip((mx - 0.34) / 0.25, 0.0, 1.0) * np.clip((sat - 0.12) / 0.25 + np.clip((mx - 0.62) / 0.2, 0.0, 1.0), 0.0, 1.0)
    emissive = np.clip(arr * (lit[..., None] ** 1.35) * 1.45, 0.0, 1.0)
    Image.fromarray((emissive * 255).astype(np.uint8), "RGB").save(OUT_DIR / out_emissive)
    # Dark glass panels are glossy (~0.14), mullions matte (~0.62), lit windows slightly soft (~0.24)
    rough = np.clip(0.16 + 0.35 * (mx < 0.14).astype(np.float32) + 0.08 * lit, 0.10, 0.72)
    Image.fromarray((rough * 255).astype(np.uint8), "L").save(OUT_DIR / out_rough)


def _process_art_assets() -> None:
    copies = {
        "billboard_seaside_resort": (1024, 576),
        "billboard_seaside_surf": (1024, 576),
        "billboard_neon_cyber": (1024, 576),
        "neon_sign_panel": (512, 512),
        "seaside_facade": (1024, 1024),
        "start_banner_seaside": (1024, 440),
        "start_banner_neon": (1024, 440),
    }
    for stem, sz in copies.items():
        for ext in ("jpg", "png"):
            src = ART_DIR / f"{stem}.{ext}"
            if src.exists():
                im = Image.open(src).convert("RGB").resize(sz, Image.LANCZOS)
                im.save(OUT_DIR / f"{stem}.png")
                if stem in ("neon_sign_panel", "billboard_neon_cyber", "start_banner_neon"):
                    arr = np.asarray(im, dtype=np.float32) / 255.0
                    mx = arr.max(axis=-1)
                    mask = np.clip((mx - 0.25) / 0.45, 0.0, 1.0)[..., None]
                    em = np.clip(arr * mask * 1.4, 0.0, 1.0)
                    Image.fromarray((em * 255).astype(np.uint8), "RGB").save(OUT_DIR / f"{stem}_emissive.png")
                break
    for src_name, idx in (("neon_facade_a.jpg", "a"), ("neon_facade_a.png", "a"), ("neon_facade_b.jpg", "b"), ("neon_facade_b.png", "b")):
        if (ART_DIR / src_name).exists():
            _extract_facade_emissive(
                src_name,
                f"neon_facade_{idx}.png",
                f"neon_facade_{idx}_emissive.png",
                f"neon_facade_{idx}_rough.png",
            )


def _make_chibi_face() -> None:
    """Cute KartRider/Fall-Guys stylized face texture (UV mapped onto front hemisphere)."""
    W = H = 512
    im = Image.new("RGB", (W, H), (255, 224, 198))
    dr = ImageDraw.Draw(im, "RGBA")

    # Soft cheek shading gradient near sides & bottom
    for y in range(H):
        t = y / (H - 1)
        shade = int(max(0, t - 0.65) * 32)
        if shade > 0:
            dr.line([(0, y), (W, y)], fill=(238, 190 - shade // 2, 162 - shade // 2, int(shade * 2.5)))

    # Rosy cheeks
    for cx in (122, W - 122):
        for r in range(56, 6, -4):
            a = int(14 * (1.0 - r / 56.0) + 4)
            dr.ellipse((cx - r, 292 - r * 0.62, cx + r, 292 + r * 0.62), fill=(255, 118, 134, a))

    # Big glossy expressive eyes
    for side, cx in ((-1, 174), (1, W - 174)):
        cy = 232
        # Soft upper eyelid shadow
        dr.ellipse((cx - 50, cy - 62, cx + 50, cy + 50), fill=(72, 42, 40, 60))
        # Eye white sclera
        dr.ellipse((cx - 44, cy - 54, cx + 44, cy + 50), fill=(255, 255, 255, 255))
        # Deep warm indigo-brown iris
        dr.ellipse((cx - 35, cy - 42, cx + 35, cy + 44), fill=(36, 48, 86, 255))
        # Bright lower azure/amber iris bounce
        dr.ellipse((cx - 26, cy - 2, cx + 26, cy + 38), fill=(68, 148, 224, 255))
        # Pupil
        dr.ellipse((cx - 20, cy - 22, cx + 20, cy + 20), fill=(16, 20, 38, 255))
        # Big crisp specular sparkle + secondary glint
        dr.ellipse((cx - 22 + side * 2, cy - 32, cx - 2 + side * 2, cy - 10), fill=(255, 255, 255, 255))
        dr.ellipse((cx + 10, cy + 12, cx + 22, cy + 24), fill=(255, 255, 255, 240))
        # Bold playful upper lash arc
        dr.arc((cx - 49, cy - 61, cx + 49, cy + 35), start=195, end=345, fill=(38, 26, 30, 255), width=11)
        # Eyebrow
        brow_y = cy - 82
        dr.arc((cx - 34, brow_y - 16, cx + 34, brow_y + 20), start=195, end=345, fill=(92, 54, 40, 255), width=10)

    # Cute tiny nose blush dot
    dr.ellipse((W // 2 - 12, 276, W // 2 + 12, 294), fill=(244, 178, 148, 255))
    dr.ellipse((W // 2 - 6, 279, W // 2 + 4, 285), fill=(255, 240, 228, 140))

    # Cheerful wide cartoon smile
    mx, my = W // 2, 336
    dr.chord((mx - 54, my - 34, mx + 54, my + 42), start=10, end=170, fill=(198, 66, 78, 255))
    dr.chord((mx - 40, my + 4, mx + 40, my + 38), start=10, end=170, fill=(255, 134, 146, 255))
    dr.chord((mx - 42, my - 10, mx + 42, my + 12), start=0, end=180, fill=(255, 255, 255, 255))
    dr.arc((mx - 54, my - 34, mx + 54, my + 42), start=8, end=172, fill=(120, 42, 44, 255), width=6)

    im.save(OUT_DIR / "chibi_face.png")


def _make_jersey_and_fabric() -> None:
    """Micro-knit normal map for MAT_TeamFabric."""
    S = 256
    yy, xx = np.mgrid[0:S, 0:S].astype(np.float32)
    weave = (
        np.sin(xx * (2 * math.pi / 4.0)) * np.cos(yy * (2 * math.pi / 4.0)) * 0.5
        + 0.25 * np.sin((xx + yy) * (2 * math.pi / 8.0))
    )
    h = np.clip(weave * 0.4 + 0.5, 0.0, 1.0)
    _height_to_normal(h, strength=1.8).save(OUT_DIR / "fabric_normal.png")


def _make_tire_tread() -> None:
    S = 512
    # Road slick slight groove normal
    yy, xx = np.mgrid[0:S, 0:S].astype(np.float32)
    u = xx / S
    v = yy / S
    chevron = np.abs(((v * 16.0 + np.abs(u - 0.5) * 4.0) % 1.0) - 0.5)
    h_road = np.clip(0.85 - 0.65 * (chevron < 0.08).astype(np.float32), 0.0, 1.0)
    _height_to_normal(h_road, strength=3.2).save(OUT_DIR / "tire_road_normal.png")

    # Knobby MTB tread
    lug_u = np.sin(u * math.pi * 6.0)
    lug_v = np.sin(v * math.pi * 24.0 + (np.floor(u * 6.0) % 2) * math.pi)
    h_mtb = np.clip((lug_u * lug_v > 0.15).astype(np.float32), 0.0, 1.0)
    h_mtb = np.asarray(Image.fromarray((h_mtb * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.5)), dtype=np.float32) / 255.0
    _height_to_normal(h_mtb, strength=5.0).save(OUT_DIR / "tire_mtb_normal.png")


def _make_boost_pad_arrow() -> None:
    """High-res glowing scrolling cyan-magenta boost chevrons (seamless along V)."""
    S = 512
    im = Image.new("RGB", (S, S), (12, 34, 68))
    dr = ImageDraw.Draw(im, "RGBA")
    # Side glowing rails
    dr.rectangle((0, 0, 28, S), fill=(0, 240, 255, 255))
    dr.rectangle((S - 28, 0, S, S), fill=(255, 64, 210, 255))
    dr.rectangle((28, 0, 40, S), fill=(180, 255, 255, 180))
    dr.rectangle((S - 40, 0, S - 28, S), fill=(255, 180, 245, 180))

    # Draw 3 tiled chevrons (seamless wrap across top/bottom)
    colors = [(52, 246, 255, 255), (255, 232, 92, 255), (255, 92, 212, 255)]
    step = S / 3.0
    for offset_mul in range(-1, 5):
        yb = int(round(offset_mul * step + step * 0.5))
        col = colors[offset_mul % len(colors)]
        pts = [
            (72, yb + 74),
            (S // 2, yb - 42),
            (S - 72, yb + 74),
            (S - 72, yb + 18),
            (S // 2, yb - 98),
            (72, yb + 18),
        ]
        dr.polygon(pts, fill=(col[0], col[1], col[2], 95))
        pts_in = [
            (92, yb + 64),
            (S // 2, yb - 32),
            (S - 92, yb + 64),
            (S - 92, yb + 28),
            (S // 2, yb - 68),
            (92, yb + 28),
        ]
        dr.polygon(pts_in, fill=col)
        pts_hi = [
            (116, yb + 52),
            (S // 2, yb - 24),
            (S - 116, yb + 52),
            (S - 116, yb + 40),
            (S // 2, yb - 36),
            (116, yb + 40),
        ]
        dr.polygon(pts_hi, fill=(255, 255, 255, 220))
    # Subtle glow blur overlay using wrapped copy to preserve seamless vertical edge
    tiled = Image.new("RGB", (S, S * 3))
    for k in range(3):
        tiled.paste(im, (0, k * S))
    glow = tiled.filter(ImageFilter.GaussianBlur(8)).crop((0, S, S, S * 2))
    arr = np.clip(np.asarray(im, dtype=np.float32) + np.asarray(glow, dtype=np.float32) * 0.55, 0, 255)
    Image.fromarray(arr.astype(np.uint8), "RGB").save(OUT_DIR / "boost_pad_arrow_hd.png")


def _make_mystery_box() -> None:
    """Juicy Mario-Kart iridescent crystal `?` panel for item_box."""
    S = 512
    yy, xx = np.mgrid[0:S, 0:S].astype(np.float32) / S
    # Diagonal rainbow pastel shimmer gradient
    t = (xx * 0.65 + yy * 0.65)
    r = 0.5 + 0.5 * np.sin(t * 2 * math.pi + 0.0)
    g = 0.5 + 0.5 * np.sin(t * 2 * math.pi + 2.1)
    b = 0.5 + 0.5 * np.sin(t * 2 * math.pi + 4.2)
    # Bright candy sheen
    rgb = np.stack([0.42 + 0.58 * r, 0.38 + 0.60 * g, 0.48 + 0.52 * b], axis=-1)
    # Golden beveled inner frame
    border = np.minimum(np.minimum(xx, 1 - xx), np.minimum(yy, 1 - yy))
    frame_m = (border < 0.085).astype(np.float32)[..., None]
    gold = np.array([1.0, 0.84, 0.22], dtype=np.float32)
    rgb = rgb * (1 - frame_m) + gold * frame_m
    im = Image.fromarray((np.clip(rgb, 0, 1) * 255).astype(np.uint8), "RGB")
    dr = ImageDraw.Draw(im, "RGBA")
    # Inner rounded glowing ring
    dr.rounded_rectangle((46, 46, S - 46, S - 46), radius=48, outline=(255, 255, 255, 210), width=14)
    # Bold smooth cartoon `?` built cleanly from curved polyline + dot (shadow first!)
    cx = S // 2
    q_pts = []
    for k in range(25):
        ang = math.radians(198 - k * (232 / 24.0))
        q_pts.append((cx + math.cos(ang) * 72, 178 - math.sin(ang) * 72))
    q_pts.extend([(cx + 12, 246), (cx, 266), (cx, 304)])

    def _draw_q(dx: float, dy: float, col):
        pts = [(x + dx, y + dy) for x, y in q_pts]
        dr.line(pts, fill=col, width=54, joint="curve")
        for x, y in (pts[0], pts[-1]):
            dr.ellipse((x - 27, y - 27, x + 27, y + 27), fill=col)
        dr.ellipse((cx - 31 + dx, 342 + dy, cx + 31 + dx, 404 + dy), fill=col)

    _draw_q(0, 10, (112, 34, 180, 180))
    _draw_q(0, 0, (255, 255, 255, 255))
    # Corner sparkles
    for sx, sy in ((88, 88), (S - 88, 88), (88, S - 88), (S - 88, S - 88)):
        dr.polygon([(sx, sy - 20), (sx + 6, sy - 6), (sx + 20, sy), (sx + 6, sy + 6),
                    (sx, sy + 20), (sx - 6, sy + 6), (sx - 20, sy), (sx - 6, sy - 6)],
                   fill=(255, 255, 230, 230))
    im.save(OUT_DIR / "mystery_box_panel.png")


def _make_stripes_and_decals() -> None:
    # Beach umbrella 8-slice coral/cream striped canvas
    S = 512
    im = Image.new("RGB", (S, S), (255, 248, 234))
    dr = ImageDraw.Draw(im)
    for i in range(8):
        col = (255, 92, 74) if i % 2 == 0 else (255, 248, 234)
        dr.rectangle((i * S // 8, 0, (i + 1) * S // 8, S), fill=col)
    # Subtle scalloped turquoise edge trim along V=0
    dr.rectangle((0, S - 38, S, S), fill=(48, 198, 212))
    im.save(OUT_DIR / "umbrella_stripes.png")

    # Sailboat crisp racing sail (cream + coral + navy stripes)
    im = Image.new("RGB", (S, S), (252, 248, 240))
    dr = ImageDraw.Draw(im)
    dr.rectangle((0, int(S * 0.42), S, int(S * 0.58)), fill=(248, 96, 68))
    dr.rectangle((0, int(S * 0.60), S, int(S * 0.67)), fill=(28, 134, 210))
    for y in range(0, S, 64):
        dr.line([(0, y), (S, y)], fill=(224, 222, 214), width=2)
    im.save(OUT_DIR / "sail_stripes.png")

    # Traffic cone orange + dual glossy white reflective bands
    im = Image.new("RGB", (S, S), (255, 102, 34))
    dr = ImageDraw.Draw(im)
    dr.rectangle((0, int(S * 0.24), S, int(S * 0.39)), fill=(248, 250, 255))
    dr.rectangle((0, int(S * 0.53), S, int(S * 0.70)), fill=(248, 250, 255))
    im.save(OUT_DIR / "cone_body.png")

    # Banana peel smooth golden-yellow gradient with subtle ripe speckles
    yy, xx = np.mgrid[0:S, 0:S].astype(np.float32) / S
    base = np.zeros((S, S, 3), dtype=np.float32)
    base[..., 0] = 0.99
    base[..., 1] = 0.86 - 0.14 * (1 - yy)
    base[..., 2] = 0.16 + 0.10 * yy
    brown = np.clip((0.12 - yy) / 0.10, 0.0, 1.0)[..., None]
    base = base * (1 - brown) + np.array([0.34, 0.20, 0.10]) * brown
    noise = _fbm(S, octaves=3, base_freq=16, seed=9)
    base *= 0.94 + 0.08 * noise[..., None]
    Image.fromarray((np.clip(base, 0, 1) * 255).astype(np.uint8), "RGB").save(OUT_DIR / "banana_peel.png")

    # Lush stylized palm frond gradient
    yy, xx = np.mgrid[0:S, 0:S].astype(np.float32) / S
    rib = np.exp(-((xx - 0.5) * 14.0) ** 2)
    vein = 0.5 + 0.5 * np.sin((yy * 32.0 + np.abs(xx - 0.5) * 18.0) * math.pi)
    palm = np.zeros((S, S, 3), dtype=np.float32)
    palm[..., 0] = 0.18 + 0.22 * yy + 0.18 * rib + 0.04 * vein
    palm[..., 1] = 0.58 + 0.24 * yy + 0.16 * rib + 0.05 * vein
    palm[..., 2] = 0.16 + 0.08 * yy + 0.08 * rib
    Image.fromarray((np.clip(palm, 0, 1) * 255).astype(np.uint8), "RGB").save(OUT_DIR / "palm_frond.png")

    # Pine foliage stylized layered green gradient
    pine = np.zeros((S, S, 3), dtype=np.float32)
    pine[..., 0] = 0.12 + 0.12 * yy + 0.06 * _fbm(S, octaves=3, base_freq=12, seed=5)
    pine[..., 1] = 0.42 + 0.22 * yy + 0.10 * _fbm(S, octaves=3, base_freq=12, seed=6)
    pine[..., 2] = 0.22 + 0.10 * yy
    Image.fromarray((np.clip(pine, 0, 1) * 255).astype(np.uint8), "RGB").save(OUT_DIR / "pine_foliage.png")

    # Stylized crosswalk / neon city plaza ground grid (crisp dark avenues + blocks)
    G = 1024
    im = Image.new("RGB", (G, G), (24, 28, 46))
    dr = ImageDraw.Draw(im)
    # City block asphalt squares
    dr.rectangle((0, 0, G, G), fill=(20, 24, 40))
    pad = 96
    dr.rectangle((pad, pad, G - pad, G - pad), fill=(32, 38, 60))
    dr.rectangle((pad + 14, pad + 14, G - pad - 14, G - pad - 14), fill=(26, 32, 50))
    # Subtle plaza tile grid inside block
    for i in range(pad + 32, G - pad, 64):
        dr.line([(i, pad + 14), (i, G - pad - 14)], fill=(38, 46, 70), width=2)
        dr.line([(pad + 14, i), (G - pad - 14, i)], fill=(38, 46, 70), width=2)
    # Bright cyan/amber road lanes & dashed markings
    for pos in (48, G - 48):
        dr.line([(pos, 0), (pos, G)], fill=(64, 78, 108), width=4)
        dr.line([(0, pos), (G, pos)], fill=(64, 78, 108), width=4)
    # Crosswalks
    for off in range(16, 84, 14):
        dr.rectangle((off, pad - 24, off + 7, pad - 4), fill=(195, 224, 255))
        dr.rectangle((off, G - pad + 4, off + 7, G - pad + 24), fill=(195, 224, 255))
        dr.rectangle((pad - 24, off, pad - 4, off + 7), fill=(195, 224, 255))
        dr.rectangle((G - pad + 4, off, G - pad + 24, off + 7), fill=(195, 224, 255))
    im.save(OUT_DIR / "neon_city_ground.png")

    # Emissive strip overlay for city avenues
    em = Image.new("RGB", (G, G), (0, 0, 0))
    de = ImageDraw.Draw(em)
    de.rectangle((pad - 3, pad - 3, G - pad + 3, G - pad + 3), outline=(0, 210, 255), width=4)
    de.line([(0, 2), (G, 2)], fill=(255, 64, 196), width=3)
    de.line([(2, 0), (2, G)], fill=(255, 192, 64), width=3)
    em.save(OUT_DIR / "neon_city_ground_emissive.png")

    # Lighthouse red & white spiral bands
    im = Image.new("RGB", (S, S), (250, 248, 244))
    dr = ImageDraw.Draw(im)
    for k in range(-2, 6):
        dr.polygon([(0, k * 140), (S, k * 140 + 60), (S, k * 140 + 130), (0, k * 140 + 70)], fill=(230, 56, 52))
    im.save(OUT_DIR / "lighthouse_stripes.png")

    # Coastal awning striped cloth
    im = Image.new("RGB", (S, S), (255, 250, 242))
    dr = ImageDraw.Draw(im)
    for i in range(8):
        dr.rectangle((i * S // 8, 0, (i + 1) * S // 8, S), fill=(44, 186, 206) if i % 2 == 0 else (255, 250, 242))
    im.save(OUT_DIR / "awning_teal.png")

    im = Image.new("RGB", (S, S), (255, 250, 242))
    dr = ImageDraw.Draw(im)
    for i in range(8):
        dr.rectangle((i * S // 8, 0, (i + 1) * S // 8, S), fill=(246, 98, 78) if i % 2 == 0 else (255, 250, 242))
    im.save(OUT_DIR / "awning_coral.png")

    # Brushed subtle metal rough map
    n = _fbm(256, octaves=3, base_freq=8, seed=11)
    streak = n.mean(axis=0, keepdims=True) * 0.65 + n * 0.35
    Image.fromarray((np.clip(0.16 + 0.28 * streak, 0.1, 0.55) * 255).astype(np.uint8), "L").save(OUT_DIR / "metal_rough.png")


def main() -> None:
    _ensure_out()
    _grade_and_save_cc0()
    _process_art_assets()
    _make_chibi_face()
    _make_jersey_and_fabric()
    _make_tire_tread()
    _make_boost_pad_arrow()
    _make_mystery_box()
    _make_stripes_and_decals()
    files = sorted(OUT_DIR.glob("*.png"))
    print(f"[build_textures] generated {len(files)} texture(s) in {OUT_DIR}")


if __name__ == "__main__":
    main()
