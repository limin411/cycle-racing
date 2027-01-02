#!/usr/bin/env python3
"""v1.3 Stylized-PBR Blender assets:
  * prop_giant_crown  — radiant ruby/gold giant crown for crown_chase mode
  * item_spring_pad   — coiled warning decoy spring pad hazard
  * cargo_trike       — playful wide-wheel party cargo trike (IK rider + 6 anims)
  * water_park        — 960 m sunlit turquoise splash circuit (Track #8)
"""

from __future__ import annotations

import math
import sys
from pathlib import Path

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

import bpy  # noqa: E402
from mathutils import Vector  # noqa: E402

import create_graybox_samples as gray  # noqa: E402
import formal_items  # noqa: E402
import formal_tracks as ft  # noqa: E402
import formal_tracks_v03 as ft3  # noqa: E402
import formal_vehicle as fv  # noqa: E402
import pbr_kit as pk  # noqa: E402

REPO_ROOT = Path(__file__).resolve().parents[2]
VEHICLES_DIR = REPO_ROOT / "blender" / "vehicles"
TRACKS_DIR = REPO_ROOT / "blender" / "tracks"


def build_prop_giant_crown() -> None:
    def mats():
        return {
            "MAT_CrownGold": pk.make_pbr_mat(
                "MAT_CrownGold",
                color=(1.0, 0.80, 0.14),
                emission=(1.0, 0.68, 0.08),
                emission_strength=0.65,
                roughness=0.16,
                metallic=0.92,
                coat=0.8,
            ),
            "MAT_CrownRuby": pk.make_pbr_mat(
                "MAT_CrownRuby",
                color=(1.0, 0.16, 0.34),
                emission=(1.0, 0.14, 0.32),
                emission_strength=1.2,
                roughness=0.12,
                coat=1.0,
            ),
            "MAT_CrownAqua": pk.make_pbr_mat(
                "MAT_CrownAqua",
                color=(0.14, 0.90, 1.0),
                emission=(0.10, 0.80, 1.0),
                emission_strength=1.1,
                roughness=0.12,
                coat=1.0,
            ),
            "MAT_CrownVelvet": pk.make_pbr_mat(
                "MAT_CrownVelvet",
                color=(0.76, 0.12, 0.28),
                roughness=0.72,
            ),
        }

    g = pk.PbrGeo()
    # Chunky royal base band + domed velvet cap
    g.revolve_z(
        [(0.68, 0.0), (0.76, 0.10), (0.82, 0.32), (0.94, 0.56), (0.82, 0.58), (0.70, 0.18), (0.64, 0.0)],
        24,
        "MAT_CrownGold",
        cap_bottom=True,
        cap_top=True,
    )
    g.sphere((0.0, 0.0, 0.42), 0.68, 0.68, 0.38, "MAT_CrownVelvet", segs=20, rings=10)
    # 6 tall crown points with glowing gem orbs
    for i in range(6):
        a = (2.0 * math.pi * i) / 6.0
        px, py = math.cos(a) * 0.82, math.sin(a) * 0.82
        tx, ty = math.cos(a) * 0.98, math.sin(a) * 0.98
        g.tube([(px, py, 0.42), (tx, ty, 1.08)], [0.22, 0.08], 10, "MAT_CrownGold")
        tip_mat = "MAT_CrownRuby" if i % 2 == 0 else "MAT_CrownAqua"
        g.sphere((tx, ty, 1.16), 0.15, 0.15, 0.15, tip_mat, segs=12, rings=8)
        # Band gems
        gx, gy = math.cos(a) * 0.84, math.sin(a) * 0.84
        g.sphere((gx, gy, 0.30), 0.10, 0.10, 0.10, "MAT_CrownAqua" if i % 2 == 0 else "MAT_CrownRuby", segs=10, rings=6)

    formal_items._save_pbr_prop(
        [("prop_giant_crown", g, None)], mats, "prop_giant_crown", "巨型派对皇冠", mode="bottom"
    )


def build_item_spring_pad() -> None:
    def mats():
        return {
            "MAT_SpringBase": pk.make_pbr_mat(
                "MAT_SpringBase", color=(0.18, 0.22, 0.30), roughness=0.38, metallic=0.72
            ),
            "MAT_SpringCoil": pk.make_pbr_mat(
                "MAT_SpringCoil", color=(0.90, 0.94, 0.98), roughness=0.18, metallic=0.94
            ),
            "MAT_SpringTop": pk.make_pbr_mat(
                "MAT_SpringTop",
                color=(1.0, 0.28, 0.28),
                emission=(1.0, 0.22, 0.20),
                emission_strength=0.45,
                roughness=0.22,
                coat=0.85,
            ),
            "MAT_SpringYellow": pk.make_pbr_mat(
                "MAT_SpringYellow", color=(1.0, 0.86, 0.16), roughness=0.24, coat=0.75
            ),
        }

    g = pk.PbrGeo()
    g.revolve_z([(0.0, 0.0), (0.68, 0.0), (0.72, 0.08), (0.62, 0.12), (0.0, 0.12)], 18, "MAT_SpringBase", cap_bottom=True, cap_top=True)
    coil = []
    for i in range(28):
        t = i / 27.0
        a = t * math.pi * 7.0
        coil.append((math.cos(a) * 0.36, math.sin(a) * 0.36, 0.10 + t * 0.34))
    g.tube(coil, 0.048, 8, "MAT_SpringCoil")
    g.revolve_z([(0.0, 0.42), (0.62, 0.42), (0.66, 0.48), (0.58, 0.54), (0.0, 0.54)], 20, "MAT_SpringTop", cap_bottom=True, cap_top=True)
    g.revolve_z([(0.0, 0.54), (0.34, 0.54), (0.32, 0.57), (0.0, 0.57)], 18, "MAT_SpringYellow", cap_top=True)
    formal_items._save_pbr_prop(
        [("item_spring_pad", g, None)], mats, "item_spring_pad", "伪装弹簧垫", mode="bottom"
    )


def build_cargo_trike() -> None:
    """Build cargo_trike using the formal chibi vehicle generator + chunky rear cargo crate."""
    spec = {
        "id": "cargo_trike",
        "display": "聚会三轮货运车",
        "style": "mountain",
        "wheel_radius": 0.35,
        "tire_half_width": 0.072,
        "rim_inner": 0.21,
        "rear_axle": (0.0, 0.58, 0.35),
        "front_axle": (0.0, -0.56, 0.35),
        "bb": (0.0, 0.07, 0.315),
        "seat_cluster": (0.0, 0.19, 0.61),
        "saddle": (0.21, 0.68),
        "head_top": (0.0, -0.32, 0.78),
        "head_bottom": (0.0, -0.38, 0.62),
        "fork_origin": (0.0, -0.39, 0.605),
        "bar_clamp": (0.0, -0.41, 0.85),
        "grip": (0.30, -0.38, 0.875),
        "grip_tuck": (0.30, -0.40, 0.85),
        "hip": (0.0, 0.21, 0.73),
        "lean": 16.0,
        "lean_sprint": 24.0,
        "lean_tuck": 32.0,
        "shoulder_half_width": 0.16,
        "arm_pole": (0.85, 0.24, -0.30),
    }
    target = VEHICLES_DIR / "cargo_trike.blend"
    fv.build_vehicle(spec, target)

    # Re-open and attach playful rear wooden/candy cargo basket & twin stabilizer wheels!
    bpy.ops.wm.open_mainfile(filepath=str(target))
    mats = {
        "MAT_TeamColor": bpy.data.materials.get("MAT_TeamColor") or pk.make_pbr_mat("MAT_TeamColor", color=(0.95, 0.30, 0.36), coat=0.8),
        "MAT_CargoWood": pk.make_pbr_mat("MAT_CargoWood", color=(0.90, 0.72, 0.44), roughness=0.58),
        "MAT_CargoTire": pk.make_pbr_mat("MAT_CargoTire", color=(0.14, 0.15, 0.18), roughness=0.78),
        "MAT_CargoRim": pk.make_pbr_mat("MAT_CargoRim", color=(0.95, 0.84, 0.22), roughness=0.25, metallic=0.8),
    }
    g = pk.PbrGeo()
    # Chunky cargo crate behind saddle (y = 0.42..0.90, z = 0.40..0.72)
    g.beveled_box((0.0, 0.66, 0.56), (0.34, 0.24, 0.16), "MAT_CargoWood", bevel=0.04)
    g.box((0.0, 0.66, 0.72), (0.36, 0.26, 0.03), "MAT_TeamColor")
    # Outrigger axle + cute twin outer rear wheels
    g.tube([(-0.44, 0.58, 0.32), (0.44, 0.58, 0.32)], 0.028, 8, "MAT_CargoRim")
    for sx in (-1.0, 1.0):
        wx = sx * 0.42
        g.sphere((wx, 0.58, 0.28), 0.068, 0.28, 0.28, "MAT_CargoTire", segs=16, rings=10)
        g.sphere((wx + sx * 0.02, 0.58, 0.28), 0.055, 0.16, 0.16, "MAT_CargoRim", segs=12, rings=8)
    extra = g.to_object("Cargo_Crate", mats)
    frame = bpy.data.objects.get("Frame_Body")
    if frame:
        extra.parent = frame
    bpy.ops.wm.save_as_mainfile(filepath=str(target))
    print(f"[v13_assets] upgraded cargo_trike with rear crate & stabilizer wheels -> {target}")


WATER_PARK_SPEC = {
    "id": "water_park",
    "display": "波波水上乐园",
    "default_laps": 2,
    "sky_preset": "water_sunny",
    "hidden_in_lobby": False,
    "theme": "candy",
    "base_width": 12.8,
    "shoulder": 2.8,
    "target_length": 960.0,
    "checkpoints": 5,
    "ctrl": [
        (0, -110, 6.0, 1.0, 0.0),
        (-62, -108, 7.2, 1.06, 0.03),
        (-112, -74, 11.4, 1.12, 0.07),
        (-124, -12, 14.0, 1.08, 0.06),
        (-102, 54, 10.2, 1.06, 0.04),
        (-48, 96, 13.8, 1.14, 0.06),
        (16, 102, 15.2, 1.12, 0.05),
        (78, 76, 10.8, 1.06, 0.07),
        (114, 16, 8.6, 1.08, 0.05),
        (106, -50, 7.0, 1.04, 0.03),
        (60, -96, 6.2, 1.02, 0.0),
    ],
    "boost_pads": [
        (1.0, -2.5), (3.1, 2.5), (5.0, -2.5), (6.9, 2.5), (8.6, -2.5), (10.1, 2.2),
    ],
    "ramps": [(2.1, 0.0), (4.2, -1.6), (6.0, 1.6), (7.8, 0.0), (9.4, 1.4)],
    "crosswinds": [(4.8, 28.0, 3.2), (8.9, 28.0, -3.2)],
    "box_groups": [
        (1.5, [-3.2, 0.0, 3.2]),
        (4.5, [-3.2, 0.0, 3.2]),
        (7.4, [-3.2, 0.0, 3.2]),
        (9.8, [-3.2, 0.0, 3.2]),
    ],
}


def build_water_park() -> None:
    target = TRACKS_DIR / "water_park.blend"
    ft3.build_track_v03(WATER_PARK_SPEC, target)

    # Layer signature turquoise splash pool, rainbow water-slide arches & giant buoys outside corridor!
    bpy.ops.wm.open_mainfile(filepath=str(target))
    c_visual = bpy.data.collections.get("TRACK_VISUAL") or bpy.context.scene.collection
    mats = {
        "MAT_WaterPool": pk.make_pbr_mat(
            "MAT_WaterPool", color=(0.08, 0.74, 0.96), roughness=0.08, coat=0.95, emission=(0.06, 0.56, 0.80), emission_strength=0.18
        ),
        "MAT_SlideCoral": pk.make_pbr_mat("MAT_SlideCoral", color=(1.0, 0.34, 0.52), roughness=0.20, coat=0.85),
        "MAT_SlideAqua": pk.make_pbr_mat("MAT_SlideAqua", color=(0.14, 0.88, 0.94), roughness=0.20, coat=0.85),
        "MAT_SlideYellow": pk.make_pbr_mat("MAT_SlideYellow", color=(1.0, 0.86, 0.16), roughness=0.20, coat=0.85),
    }
    g = pk.PbrGeo()
    # Huge sparkling splash lagoon beneath the elevated ring
    g.revolve_z([(0.0, -4.0), (190.0, -4.0), (190.0, -3.5), (0.0, -3.5)], 36, "MAT_WaterPool", cap_top=True)
    # Three cheerful giant waterslide hoops arching high over the inner lagoon (clear of road!)
    slide_mats = ["MAT_SlideCoral", "MAT_SlideAqua", "MAT_SlideYellow"]
    for idx, (cx, cy, rad) in enumerate([(-28.0, 0.0, 26.0), (24.0, -8.0, 22.0), (4.0, 32.0, 18.0)]):
        pts = []
        for s in range(17):
            t = s / 16.0
            a = t * math.pi
            pts.append((cx + math.cos(a) * rad, cy + math.sin(a * 2.0) * 6.0, -3.5 + math.sin(a) * (rad * 0.95)))
        g.tube(pts, 2.4, 10, slide_mats[idx % 3])
    # Giant inflatable swim rings bobbing in the central lagoon
    for bx, by, r, m in [(-45, -22, 6.5, "MAT_SlideCoral"), (38, 16, 7.2, "MAT_SlideYellow"), (0, -36, 5.8, "MAT_SlideAqua")]:
        pts = [(bx + math.cos(a) * r, by + math.sin(a) * r, -2.4) for a in [2 * math.pi * k / 18 for k in range(18)]]
        g.tube(pts, 2.1, 10, m, closed=True)
    obj = g.to_object("WaterPark_Decor", mats)
    for col in list(obj.users_collection):
        col.objects.unlink(obj)
    c_visual.objects.link(obj)
    bpy.ops.wm.save_as_mainfile(filepath=str(target))
    print(f"[v13_assets] finished water_park track -> {target}")


def main() -> int:
    build_prop_giant_crown()
    build_item_spring_pad()
    build_cargo_trike()
    build_water_park()
    print("[v13_assets] done!")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
