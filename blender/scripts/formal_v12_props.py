#!/usr/bin/env python3
"""v1.2 Stylized-PBR interactive obstacle & surface patch props (Blender 5.3).

Generated `.blend` files under ``blender/props/``:
  * prop_pendulum      — candy arch + swinging ``Pendulum_Arm`` pivoted at top axle
  * prop_bounce_pad    — coiled spring trampoline pad for coast / sky_park
  * prop_neon_barrier  — twin stanchions + movable ``Barrier_Bar`` neon gate
  * prop_rolling_log   — bark log with cut wood-ring ends for forest_trail
  * prop_surface_ice   — unit-scaled beveled glossy ice patch (1m × 1m)
  * prop_surface_mud   — unit-scaled glossy mud puddle patch (1m × 1m)
  * prop_surface_water — unit-scaled shallow turquoise water strip (1m × 1m)

All props are bottom-centered at Z = 0 and validated by ``common.validator``.
"""

from __future__ import annotations

import math
import sys
from pathlib import Path

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

import create_graybox_samples as gray  # noqa: E402
import formal_items  # noqa: E402
import pbr_kit as pk  # noqa: E402

PROPS_DIR = Path(__file__).resolve().parents[2] / "blender" / "props"


def build_prop_pendulum() -> None:
    """Candy-striped arch gate with a top-pivoted swinging bumper pendulum."""
    def mats():
        return {
            "MAT_PendArchRed": pk.make_pbr_mat(
                "MAT_PendArchRed", color=(0.95, 0.24, 0.36), roughness=0.28, coat=0.75
            ),
            "MAT_PendArchWhite": pk.make_pbr_mat(
                "MAT_PendArchWhite", color=(0.98, 0.96, 0.92), roughness=0.30, coat=0.6
            ),
            "MAT_PendGold": pk.make_pbr_mat(
                "MAT_PendGold", color=(1.0, 0.78, 0.16), roughness=0.20, metallic=0.88, coat=0.6
            ),
            "MAT_PendBumper": pk.make_pbr_mat(
                "MAT_PendBumper",
                color=(1.0, 0.56, 0.14),
                emission=(1.0, 0.42, 0.12),
                emission_strength=0.45,
                roughness=0.24,
                coat=0.8,
            ),
        }

    frame = pk.PbrGeo()
    span_x = 4.5
    top_z = 5.4
    # Twin striped pillars + wide feet
    for sx in (-1.0, 1.0):
        px = sx * span_x
        frame.beveled_box((px, 0.0, 0.22), (0.58, 0.58, 0.22), "MAT_PendArchRed", bevel=0.06)
        for seg in range(6):
            z0 = 0.44 + seg * 0.80
            mat = "MAT_PendArchRed" if seg % 2 == 0 else "MAT_PendArchWhite"
            frame.revolve_z(
                [(0.32, z0), (0.30, z0 + 0.80)], 14, mat, center=(px, 0.0, 0.0), cap_bottom=(seg == 0), cap_top=(seg == 5)
            )
        frame.sphere((px, 0.0, top_z), 0.42, 0.42, 0.42, "MAT_PendGold", segs=14, rings=10)
    # Overhead crossbar + center axle hub
    frame.tube([(-span_x, 0.0, top_z), (span_x, 0.0, top_z)], 0.24, 14, "MAT_PendArchWhite")
    for k in range(-3, 4):
        if k % 2 == 0:
            frame.revolve_z(
                [(0.28, -0.28), (0.28, 0.28)], 12, "MAT_PendArchRed", center=(k * 1.1, 0.0, top_z), sx=0.0, sy=0.0
            ) if False else frame.box((k * 1.1, 0.0, top_z), (0.36, 0.28, 0.28), "MAT_PendArchRed")
    frame.sphere((0.0, 0.0, top_z), 0.48, 0.44, 0.44, "MAT_PendGold", segs=16, rings=10)

    # Swinging arm pivoted at (0, 0, top_z)
    arm = pk.PbrGeo()
    arm_len = 3.95
    arm.tube([(0.0, 0.0, top_z), (0.0, 0.0, top_z - arm_len + 0.55)], 0.14, 12, "MAT_PendGold")
    for k in range(3):
        cz = top_z - 0.9 - k * 0.95
        arm.sphere((0.0, 0.0, cz), 0.20, 0.20, 0.14, "MAT_PendArchRed", segs=12, rings=8)
    # Big cushioned pendulum hammer drum at bottom
    drum_z = top_z - arm_len
    arm.beveled_box((0.0, 0.0, drum_z), (0.78, 0.44, 0.62), "MAT_PendBumper", bevel=0.14)
    arm.sphere((0.0, -0.42, drum_z), 0.34, 0.16, 0.34, "MAT_PendArchWhite", segs=14, rings=8)
    arm.sphere((0.0, 0.42, drum_z), 0.34, 0.16, 0.34, "MAT_PendArchWhite", segs=14, rings=8)
    arm.sphere((0.0, 0.0, drum_z - 0.62), 0.32, 0.24, 0.18, "MAT_PendGold", segs=12, rings=8)

    formal_items._save_pbr_prop(
        [("Pendulum_Frame", frame, None), ("Pendulum_Arm", arm, (0.0, 0.0, top_z))],
        mats,
        "prop_pendulum",
        "糖果摆锤拱门",
        mode="bottom",
    )


def build_prop_bounce_pad() -> None:
    """Bouncy spring-loaded trampoline pad."""
    def mats():
        return {
            "MAT_BounceBase": pk.make_pbr_mat(
                "MAT_BounceBase", color=(0.12, 0.68, 0.82), roughness=0.32, coat=0.65
            ),
            "MAT_BounceSpring": pk.make_pbr_mat(
                "MAT_BounceSpring", color=(0.86, 0.90, 0.95), roughness=0.22, metallic=0.92
            ),
            "MAT_BounceTop": pk.make_pbr_mat(
                "MAT_BounceTop",
                color=(1.0, 0.82, 0.16),
                emission=(1.0, 0.65, 0.08),
                emission_strength=0.45,
                roughness=0.25,
                coat=0.8,
            ),
            "MAT_BounceRing": pk.make_pbr_mat(
                "MAT_BounceRing",
                color=(1.0, 0.32, 0.56),
                emission=(1.0, 0.24, 0.48),
                emission_strength=0.35,
                roughness=0.26,
                coat=0.75,
            ),
        }

    g = pk.PbrGeo()
    # Ground base ring
    g.revolve_z(
        [(0.0, 0.0), (1.35, 0.0), (1.40, 0.09), (1.28, 0.14), (0.0, 0.14)],
        22,
        "MAT_BounceBase",
        cap_bottom=True,
        cap_top=True,
    )
    # Four coiled spring struts
    for i in range(4):
        a = i * math.pi * 0.5 + math.pi * 0.25
        sx, sy = math.cos(a) * 0.72, math.sin(a) * 0.72
        coil = []
        for s in range(18):
            t = s / 17.0
            ang = t * math.pi * 5.0
            coil.append((sx + math.cos(ang) * 0.13, sy + math.sin(ang) * 0.13, 0.12 + t * 0.26))
        g.tube(coil, 0.042, 7, "MAT_BounceSpring")
    # Cushioned top deck + chevron ring
    g.revolve_z(
        [(0.0, 0.36), (1.18, 0.36), (1.28, 0.42), (1.22, 0.50), (0.86, 0.52), (0.0, 0.52)],
        24,
        "MAT_BounceRing",
        cap_bottom=True,
        cap_top=True,
    )
    g.revolve_z(
        [(0.0, 0.52), (0.88, 0.52), (0.84, 0.55), (0.0, 0.55)],
        24,
        "MAT_BounceTop",
        cap_top=True,
    )
    g.sphere((0.0, 0.0, 0.54), 0.38, 0.38, 0.05, "MAT_BounceRing", segs=16, rings=6)

    formal_items._save_pbr_prop(
        [("prop_bounce_pad", g, None)], mats, "prop_bounce_pad", "弹跳软垫", mode="bottom"
    )


def build_prop_neon_barrier() -> None:
    """Twin dark pylons with a glowing rising neon crossbar."""
    def mats():
        return {
            "MAT_BarrierPost": pk.make_pbr_mat(
                "MAT_BarrierPost", color=(0.14, 0.16, 0.24), roughness=0.30, metallic=0.82
            ),
            "MAT_BarrierCyan": pk.make_pbr_mat(
                "MAT_BarrierCyan",
                color=(0.16, 0.94, 1.0),
                emission=(0.12, 0.88, 1.0),
                emission_strength=1.8,
                roughness=0.18,
            ),
            "MAT_BarrierPink": pk.make_pbr_mat(
                "MAT_BarrierPink",
                color=(1.0, 0.22, 0.68),
                emission=(1.0, 0.18, 0.62),
                emission_strength=1.7,
                roughness=0.18,
            ),
        }

    posts = pk.PbrGeo()
    half_w = 2.05
    for sx in (-1.0, 1.0):
        px = sx * half_w
        posts.beveled_box((px, 0.0, 0.12), (0.28, 0.32, 0.12), "MAT_BarrierPost", bevel=0.04)
        posts.beveled_box((px, 0.0, 0.78), (0.18, 0.20, 0.62), "MAT_BarrierPost", bevel=0.04)
        posts.sphere((px, 0.0, 1.46), 0.18, 0.18, 0.16, "MAT_BarrierCyan", segs=12, rings=8)

    bar = pk.PbrGeo()
    bar.beveled_box((0.0, 0.0, 0.56), (half_w - 0.14, 0.12, 0.14), "MAT_BarrierPink", bevel=0.04)
    for k in (-1.2, -0.4, 0.4, 1.2):
        bar.box((k, 0.0, 0.56), (0.14, 0.135, 0.155), "MAT_BarrierCyan")

    formal_items._save_pbr_prop(
        [("Barrier_Posts", posts, None), ("Barrier_Bar", bar, (0.0, 0.0, 0.56))],
        mats,
        "prop_neon_barrier",
        "升降霓虹路障",
        mode="bottom",
    )


def build_prop_rolling_log() -> None:
    """Stylized forest bark log lying across X with carved end rings."""
    def mats():
        return {
            "MAT_LogBark": pk.make_pbr_mat(
                "MAT_LogBark", color=(0.38, 0.22, 0.12), roughness=0.84
            ),
            "MAT_LogEnd": pk.make_pbr_mat(
                "MAT_LogEnd", color=(0.82, 0.64, 0.40), roughness=0.72
            ),
            "MAT_LogRing": pk.make_pbr_mat(
                "MAT_LogRing", color=(0.56, 0.36, 0.20), roughness=0.78
            ),
            "MAT_LogLeaf": pk.make_pbr_mat(
                "MAT_LogLeaf", color=(0.24, 0.72, 0.28), roughness=0.58
            ),
        }

    g = pk.PbrGeo()
    half_len = 1.6
    r = 0.36
    # Main bark cylinder along X axis (centered at Z = r so bottom is 0)
    rings = []
    segs = 14
    for ix, x in enumerate((-half_len, -0.9, -0.2, 0.4, 1.0, half_len)):
        row = []
        jitter = 0.0 if ix in (0, 5) else 0.02 * math.sin(ix * 2.1)
        for s in range(segs):
            a = 2.0 * math.pi * s / segs
            rr = r + jitter + 0.015 * math.cos(a * 5.0 + ix)
            row.append((x, math.cos(a) * rr, r + math.sin(a) * rr))
        rings.append(row)
    g.loft_rings(rings, "MAT_LogBark", cap_start=True, cap_end=True)
    # Brighter end-grain caps + center ring
    for sx in (-1.0, 1.0):
        ex = sx * (half_len + 0.015)
        g.sphere((ex, 0.0, r), 0.02, r * 0.88, r * 0.88, "MAT_LogEnd", segs=12, rings=6)
        g.sphere((ex + sx * 0.01, 0.0, r), 0.018, r * 0.52, r * 0.52, "MAT_LogRing", segs=10, rings=5)
    # Small mossy twig knob for visual personality & roll readability
    g.tube([(-0.5, 0.0, r * 1.85), (-0.42, 0.08, r * 2.18)], [0.09, 0.055], 8, "MAT_LogBark")
    g.sphere((-0.38, 0.12, r * 2.25), 0.14, 0.12, 0.08, "MAT_LogLeaf", segs=8, rings=6)
    g.tube([(0.65, -0.24, r * 1.4), (0.78, -0.36, r * 1.72)], [0.08, 0.045], 8, "MAT_LogBark")
    g.sphere((0.82, -0.40, r * 1.78), 0.12, 0.10, 0.07, "MAT_LogLeaf", segs=8, rings=6)

    formal_items._save_pbr_prop(
        [("prop_rolling_log", g, None)], mats, "prop_rolling_log", "滚木障碍", mode="bottom"
    )


def _build_surface_patch(
    prop_id: str,
    display_name: str,
    main_color,
    edge_color,
    roughness: float,
    coat: float,
    alpha: float,
    emission=None,
    emission_strength: float = 0.0,
) -> None:
    def mats():
        return {
            "MAT_SurfaceEdge": pk.make_pbr_mat(
                f"MAT_{prop_id}_Edge",
                color=edge_color,
                roughness=max(0.15, roughness - 0.08),
                coat=coat,
                alpha=alpha,
                emission=emission,
                emission_strength=emission_strength * 0.6,
            ),
            "MAT_SurfaceMain": pk.make_pbr_mat(
                f"MAT_{prop_id}_Main",
                color=main_color,
                roughness=roughness,
                coat=coat,
                alpha=alpha,
                emission=emission,
                emission_strength=emission_strength,
            ),
        }

    g = pk.PbrGeo()
    # Unit 1m × 1m beveled thin patch (Z = 0..0.045m) so TrackScene scales X/Z freely.
    g.beveled_box((0.0, 0.0, 0.020), (0.50, 0.50, 0.020), "MAT_SurfaceEdge", bevel=0.014)
    g.beveled_box((0.0, 0.0, 0.028), (0.44, 0.44, 0.018), "MAT_SurfaceMain", bevel=0.012)
    formal_items._save_pbr_prop([(prop_id, g, None)], mats, prop_id, display_name, mode="bottom")


def build_prop_surface_ice() -> None:
    _build_surface_patch(
        "prop_surface_ice",
        "冰面滑道贴片",
        main_color=(0.66, 0.90, 1.0),
        edge_color=(0.88, 0.97, 1.0),
        roughness=0.10,
        coat=0.95,
        alpha=0.90,
        emission=(0.45, 0.80, 1.0),
        emission_strength=0.16,
    )


def build_prop_surface_mud() -> None:
    _build_surface_patch(
        "prop_surface_mud",
        "泥地低抓贴片",
        main_color=(0.34, 0.21, 0.11),
        edge_color=(0.46, 0.30, 0.16),
        roughness=0.38,
        coat=0.45,
        alpha=0.96,
    )


def build_prop_surface_water() -> None:
    _build_surface_patch(
        "prop_surface_water",
        "浅水减速贴片",
        main_color=(0.14, 0.72, 0.92),
        edge_color=(0.86, 0.98, 1.0),
        roughness=0.12,
        coat=0.92,
        alpha=0.84,
        emission=(0.10, 0.58, 0.84),
        emission_strength=0.14,
    )


V12_PROP_BUILDERS = [
    ("prop_pendulum", build_prop_pendulum),
    ("prop_bounce_pad", build_prop_bounce_pad),
    ("prop_neon_barrier", build_prop_neon_barrier),
    ("prop_rolling_log", build_prop_rolling_log),
    ("prop_surface_ice", build_prop_surface_ice),
    ("prop_surface_mud", build_prop_surface_mud),
    ("prop_surface_water", build_prop_surface_water),
]


def main() -> int:
    for prop_id, builder in V12_PROP_BUILDERS:
        print(f"[v12_props] building {prop_id}")
        builder()
    print(f"[v12_props] done ({len(V12_PROP_BUILDERS)} props)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
