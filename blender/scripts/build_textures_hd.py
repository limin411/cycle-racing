#!/usr/bin/env python3
"""Color-grade Poly Haven 4K CC0 maps into Stylized-PBR HD outputs under ``blender/textures-4k/final/``.

Mirrors ``blender/scripts/build_textures.py`` grading formulas so the bright
cartoon-arcade palette matches standard assets 1:1 while boosting albedo/normal/
roughness crispness to true **4096x4096** (albedo) / **2048x2048** (normal &
roughness — keeps browser VRAM healthy while preserving razor-sharp lighting
detail and keeping track GLBs well inside the 60~120 MB Ultra budget).

Usage::

    python3 blender/scripts/build_textures_hd.py [--albedo-size 4096] [--detail-size 2048]
"""

from __future__ import annotations

import argparse
from pathlib import Path

import numpy as np
from PIL import Image

REPO_ROOT = Path(__file__).resolve().parents[2]
CC0_4K_DIR = REPO_ROOT / "blender" / "textures-4k" / "cc0"
OUT_DIR = REPO_ROOT / "blender" / "textures-4k" / "final"


def _fbm(size: int, octaves: int = 4, base_freq: int = 4, seed: int = 42) -> np.ndarray:
    rng = np.random.default_rng(seed)
    acc = np.zeros((size, size), dtype=np.float32)
    amp = 0.5
    norm = 0.0
    for o in range(octaves):
        freq = base_freq * (2 ** o)
        grid = rng.random((freq, freq), dtype=np.float32)
        up = np.asarray(
            Image.fromarray((grid * 255).astype(np.uint8), mode="L").resize((size, size), Image.BICUBIC),
            dtype=np.float32,
        ) / 255.0
        acc += up * amp
        norm += amp
        amp *= 0.5
    return np.clip(acc / max(norm, 1e-6), 0.0, 1.0)


def _load_cc0(name: str, size: int) -> np.ndarray:
    for ext in ("jpg", "png"):
        p = CC0_4K_DIR / f"{name}.{ext}"
        if p.exists():
            with Image.open(p) as im:
                rgb = im.convert("RGB")
                if rgb.size != (size, size):
                    rgb = rgb.resize((size, size), Image.LANCZOS)
                return np.asarray(rgb, dtype=np.float32) / 255.0
    raise FileNotFoundError(f"missing 4K CC0 map: {name} in {CC0_4K_DIR}")


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--albedo-size", type=int, default=4096)
    parser.add_argument("--detail-size", type=int, default=2048)
    args = parser.parse_args()

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    specs = {
        "asphalt": {"tint": (0.84, 0.88, 0.96), "bright": 1.08, "contrast": 0.72, "rough": (0.58, 0.88)},
        "sand": {"tint": (1.14, 1.04, 0.84), "bright": 1.18, "contrast": 0.58, "rough": (0.76, 0.95)},
        "grass": {"tint": (0.74, 1.18, 0.54), "bright": 1.12, "contrast": 0.70, "rough": (0.70, 0.92)},
        "wood": {"tint": (1.16, 0.90, 0.62), "bright": 1.18, "contrast": 0.76, "rough": (0.52, 0.82)},
        "rock": {"tint": (0.98, 0.96, 1.02), "bright": 1.18, "contrast": 0.72, "rough": (0.70, 0.95)},
        "concrete": {"tint": (0.96, 0.98, 1.04), "bright": 1.10, "contrast": 0.68, "rough": (0.62, 0.88)},
        "roof": {"tint": (1.22, 0.72, 0.52), "bright": 1.12, "contrast": 0.82, "rough": (0.50, 0.78)},
        "plaster": {"tint": (1.10, 1.05, 0.95), "bright": 1.24, "contrast": 0.45, "rough": (0.68, 0.88)},
        "bark": {"tint": (1.10, 0.86, 0.66), "bright": 1.12, "contrast": 0.74, "rough": (0.78, 0.96)},
    }

    alb_sz = args.albedo_size
    det_sz = args.detail_size

    for role, cfg in specs.items():
        alb = _load_cc0(f"{role}_albedo", alb_sz)
        mean = alb.mean(axis=(0, 1), keepdims=True)
        graded = (alb - mean) * cfg["contrast"] + mean
        graded = np.clip(graded * np.array(cfg["tint"], dtype=np.float32) * cfg["bright"], 0.0, 1.0)
        Image.fromarray((graded * 255).astype(np.uint8), "RGB").save(OUT_DIR / f"{role}_albedo.png")
        print(f"[tex-hd] wrote {role}_albedo.png ({alb_sz}x{alb_sz})")

        if role == "plaster":
            luma = graded.mean(axis=-1, keepdims=True)
            cream = np.clip(luma * np.array([1.18, 1.12, 0.98], dtype=np.float32) + 0.14, 0.0, 1.0)
            Image.fromarray((cream * 255).astype(np.uint8), "RGB").save(OUT_DIR / "plaster_cream_albedo.png")
            print(f"[tex-hd] wrote plaster_cream_albedo.png ({alb_sz}x{alb_sz})")

        if role == "asphalt":
            sunny = np.clip(graded * np.array([0.82, 0.86, 0.95], dtype=np.float32) + 0.06, 0.0, 1.0)
            Image.fromarray((sunny * 255).astype(np.uint8), "RGB").save(OUT_DIR / "asphalt_sunny_albedo.png")
            print(f"[tex-hd] wrote asphalt_sunny_albedo.png ({alb_sz}x{alb_sz})")

            wet = np.clip(graded * np.array([0.48, 0.54, 0.68], dtype=np.float32), 0.0, 1.0)
            puddles_alb = _fbm(alb_sz, octaves=4, base_freq=4, seed=77)
            pmask_alb = np.clip((puddles_alb - 0.46) / 0.16, 0.0, 1.0)
            wet_alb = wet * (1.0 - 0.36 * pmask_alb[..., None])
            Image.fromarray((wet_alb * 255).astype(np.uint8), "RGB").save(OUT_DIR / "asphalt_wet_albedo.png")
            print(f"[tex-hd] wrote asphalt_wet_albedo.png ({alb_sz}x{alb_sz})")

            puddles_r = _fbm(det_sz, octaves=4, base_freq=4, seed=77)
            pmask_r = np.clip((puddles_r - 0.46) / 0.16, 0.0, 1.0)
            damp_r = 0.44 - 0.10 * _fbm(det_sz, octaves=3, base_freq=8, seed=19)
            wet_r = np.clip(damp_r * (1.0 - pmask_r) + 0.045 * pmask_r, 0.03, 0.7)
            Image.fromarray((wet_r * 255).astype(np.uint8), "L").save(OUT_DIR / "asphalt_wet_rough.png")
            print(f"[tex-hd] wrote asphalt_wet_rough.png ({det_sz}x{det_sz})")

        # Normal map (keep lossless PNG at detail-size for sharp specular/bump lighting)
        nrm = _load_cc0(f"{role}_normal", det_sz)
        Image.fromarray((nrm * 255).astype(np.uint8), "RGB").save(OUT_DIR / f"{role}_normal.png")
        if role == "asphalt":
            Image.fromarray((nrm * 255).astype(np.uint8), "RGB").save(OUT_DIR / "asphalt_wet_normal.png")

        # Roughness map (clamped to bright Stylized-PBR range)
        r_raw = _load_cc0(f"{role}_rough", det_sz).mean(axis=-1)
        lo, hi = cfg["rough"]
        r_graded = np.clip(lo + (hi - lo) * r_raw, 0.05, 1.0)
        Image.fromarray((r_graded * 255).astype(np.uint8), "L").save(OUT_DIR / f"{role}_rough.png")
        print(f"[tex-hd] wrote {role}_normal.png & {role}_rough.png ({det_sz}x{det_sz})")

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
