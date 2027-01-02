#!/usr/bin/env python3
"""v1.4 Stylized-PBR Blender assets:
  * recumbent_bullet — sleek aero low-profile bullet bike (#7, IK rider + 6 anims)
  * folding_pocket   — nimble compact folding pocket bike (#8, IK rider + 6 anims)
  * west_lake        — 1160 m tranquil lakeside loop with bridge/pavilion/pagoda (#9)
  * toy_factory      — 1040 m clockwork toy workshop loop with gears & blocks (#10)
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

import formal_tracks_v03 as ft3  # noqa: E402
import formal_vehicle as fv  # noqa: E402
import pbr_kit as pk  # noqa: E402

REPO_ROOT = Path(__file__).resolve().parents[2]
VEHICLES_DIR = REPO_ROOT / "blender" / "vehicles"
TRACKS_DIR = REPO_ROOT / "blender" / "tracks"


def build_recumbent_bullet() -> None:
    spec = {
        "id": "recumbent_bullet",
        "display": "低趴破风躺车",
        "style": "road",
        "wheel_radius": 0.30,
        "tire_half_width": 0.036,
        "rim_inner": 0.21,
        "rear_axle": (0.0, 0.62, 0.30),
        "front_axle": (0.0, -0.58, 0.30),
        "bb": (0.0, 0.04, 0.28),
        "seat_cluster": (0.0, 0.22, 0.54),
        "saddle": (0.24, 0.61),
        "head_top": (0.0, -0.34, 0.66),
        "head_bottom": (0.0, -0.39, 0.54),
        "fork_origin": (0.0, -0.40, 0.52),
        "bar_clamp": (0.0, -0.41, 0.72),
        "grip": (0.22, -0.46, 0.73),
        "grip_tuck": (0.21, -0.49, 0.65),
        "hip": (0.0, 0.23, 0.65),
        "lean": 30.0,
        "lean_sprint": 40.0,
        "lean_tuck": 48.0,
        "shoulder_half_width": 0.15,
        "arm_pole": (0.62, 0.28, -0.34),
    }
    target = VEHICLES_DIR / "recumbent_bullet.blend"
    fv.build_vehicle(spec, target)

    bpy.ops.wm.open_mainfile(filepath=str(target))
    mats = {
        "MAT_TeamColor": bpy.data.materials.get("MAT_TeamColor") or pk.make_pbr_mat("MAT_TeamColor", color=(0.14, 0.60, 0.96), coat=0.9),
        "MAT_BulletTrim": pk.make_pbr_mat("MAT_BulletTrim", color=(0.94, 0.96, 1.0), roughness=0.18, metallic=0.85, coat=0.8),
    }
    g = pk.PbrGeo()
    # Sleek bullet aero tail cone behind rider
    g.loft_rings(
        [
            [(math.cos(a) * 0.14, 0.44, 0.48 + math.sin(a) * 0.20) for a in [2 * math.pi * k / 12 for k in range(12)]],
            [(math.cos(a) * 0.12, 0.68, 0.46 + math.sin(a) * 0.16) for a in [2 * math.pi * k / 12 for k in range(12)]],
            [(math.cos(a) * 0.03, 0.98, 0.42 + math.sin(a) * 0.05) for a in [2 * math.pi * k / 12 for k in range(12)]],
        ],
        "MAT_TeamColor",
        closed_u=True,
        cap_start=True,
        cap_end=True,
    )
    g.beveled_box((0.0, 0.56, 0.64), (0.025, 0.24, 0.06), "MAT_BulletTrim", bevel=0.01)
    tail = g.to_object("Aero_Tail_Cone", mats)
    frame = bpy.data.objects.get("Frame_Body")
    if frame:
        tail.parent = frame
    bpy.ops.wm.save_as_mainfile(filepath=str(target))
    print(f"[v14_assets] built recumbent_bullet -> {target}")


def build_folding_pocket() -> None:
    spec = {
        "id": "folding_pocket",
        "display": "灵巧小折叠车",
        "style": "mountain",
        "wheel_radius": 0.26,
        "tire_half_width": 0.045,
        "rim_inner": 0.155,
        "rear_axle": (0.0, 0.42, 0.26),
        "front_axle": (0.0, -0.40, 0.26),
        "bb": (0.0, 0.05, 0.28),
        "seat_cluster": (0.0, 0.15, 0.55),
        "saddle": (0.18, 0.62),
        "head_top": (0.0, -0.25, 0.72),
        "head_bottom": (0.0, -0.30, 0.55),
        "fork_origin": (0.0, -0.31, 0.535),
        "bar_clamp": (0.0, -0.33, 0.88),
        "grip": (0.25, -0.31, 0.90),
        "grip_tuck": (0.25, -0.34, 0.85),
        "hip": (0.0, 0.19, 0.68),
        "lean": 12.0,
        "lean_sprint": 22.0,
        "lean_tuck": 30.0,
        "shoulder_half_width": 0.155,
        "arm_pole": (0.80, 0.26, -0.30),
    }
    target = VEHICLES_DIR / "folding_pocket.blend"
    fv.build_vehicle(spec, target)

    bpy.ops.wm.open_mainfile(filepath=str(target))
    mats = {
        "MAT_FoldHinge": pk.make_pbr_mat("MAT_FoldHinge", color=(1.0, 0.78, 0.16), roughness=0.22, metallic=0.88, coat=0.7),
        "MAT_FoldRack": pk.make_pbr_mat("MAT_FoldRack", color=(0.88, 0.92, 0.96), roughness=0.28, metallic=0.85),
    }
    g = pk.PbrGeo()
    # Iconic folding frame latch block + cute front mini-basket bracket
    g.beveled_box((0.0, -0.02, 0.44), (0.068, 0.085, 0.058), "MAT_FoldHinge", bevel=0.015)
    g.beveled_box((0.0, -0.44, 0.74), (0.14, 0.09, 0.08), "MAT_FoldRack", bevel=0.018)
    latch = g.to_object("Fold_Latch", mats)
    frame = bpy.data.objects.get("Frame_Body")
    if frame:
        latch.parent = frame
    bpy.ops.wm.save_as_mainfile(filepath=str(target))
    print(f"[v14_assets] built folding_pocket -> {target}")


WEST_LAKE_SPEC = {
    "id": "west_lake",
    "display": "西湖风韵环湖道",
    "default_laps": 2,
    "sky_preset": "west_lake_day",
    "hidden_in_lobby": False,
    "theme": "forest",
    "base_width": 12.2,
    "shoulder": 2.8,
    "target_length": 1160.0,
    "checkpoints": 5,
    "ctrl": [
        (0, -135, 3.8, 1.0, 0.0),
        (-74, -132, 4.4, 1.06, 0.02),
        (-136, -98, 6.2, 1.08, 0.05),
        (-168, -28, 7.6, 1.06, 0.06),
        (-146, 52, 6.0, 1.04, 0.04),
        (-86, 108, 5.4, 1.06, 0.03),
        (-10, 126, 6.8, 1.08, 0.02),
        (68, 108, 5.8, 1.04, 0.04),
        (134, 62, 6.4, 1.06, 0.06),
        (158, -16, 7.8, 1.04, 0.05),
        (132, -88, 5.0, 1.02, 0.03),
        (72, -126, 4.0, 1.0, 0.0),
    ],
    "boost_pads": [(1.2, -2.6), (4.0, 2.6), (6.4, -2.4), (9.0, 2.6), (11.1, -2.2)],
    "ramps": [(2.6, 0.0), (5.3, -1.6), (7.8, 1.6), (10.2, 0.0)],
    "crosswinds": [(3.4, 34.0, 3.0), (8.4, 34.0, -3.0)],
    "box_groups": [
        (2.0, [-3.0, 0.0, 3.0]),
        (5.9, [-3.0, 0.0, 3.0]),
        (9.5, [-3.0, 0.0, 3.0]),
    ],
}


def build_west_lake() -> None:
    target = TRACKS_DIR / "west_lake.blend"
    ft3.build_track_v03(WEST_LAKE_SPEC, target)

    bpy.ops.wm.open_mainfile(filepath=str(target))
    c_visual = bpy.data.collections.get("TRACK_VISUAL") or bpy.context.scene.collection
    mats = {
        "MAT_LakeWater": pk.make_pbr_mat(
            "MAT_LakeWater", color=(0.14, 0.56, 0.54), roughness=0.10, coat=0.92
        ),
        "MAT_PagodaWood": pk.make_pbr_mat("MAT_PagodaWood", color=(0.56, 0.22, 0.16), roughness=0.62),
        "MAT_PagodaRoof": pk.make_pbr_mat("MAT_PagodaRoof", color=(0.24, 0.30, 0.34), roughness=0.45, metallic=0.3),
        "MAT_PagodaGold": pk.make_pbr_mat("MAT_PagodaGold", color=(0.98, 0.80, 0.24), roughness=0.22, metallic=0.88),
        "MAT_BridgeStone": pk.make_pbr_mat("MAT_BridgeStone", color=(0.82, 0.80, 0.74), roughness=0.72),
    }
    g = pk.PbrGeo()
    # Calm emerald inner lake sheet below road level
    g.revolve_z([(0.0, -1.8), (150.0, -1.8), (150.0, -1.4), (0.0, -1.4)], 36, "MAT_LakeWater", cap_top=True)
    # Multi-tier Leifeng-inspired pagoda silhouette on central islet (clear of track!)
    px, py = -22.0, 12.0
    g.beveled_box((px, py, 0.8), (12.0, 12.0, 2.2), "MAT_BridgeStone", bevel=0.6)
    for tier in range(5):
        z0 = 3.0 + tier * 5.2
        w = 7.4 - tier * 0.9
        g.revolve_z([(w * 0.75, z0), (w * 0.68, z0 + 3.8)], 8, "MAT_PagodaWood", center=(px, py, 0.0), cap_bottom=True, cap_top=True)
        g.revolve_z([(w * 1.18, z0 + 3.6), (w * 0.65, z0 + 5.2)], 8, "MAT_PagodaRoof", center=(px, py, 0.0), cap_bottom=True, cap_top=True)
    g.tube([(px, py, 29.0), (px, py, 36.5)], [0.55, 0.14], 8, "MAT_PagodaGold")
    # Lakeside stone pavilion on opposite islet
    vx, vy = 42.0, -18.0
    g.beveled_box((vx, vy, 0.2), (8.0, 8.0, 1.4), "MAT_BridgeStone", bevel=0.5)
    for sx in (-4.2, 4.2):
        for sy in (-4.2, 4.2):
            g.tube([(vx + sx, vy + sy, 1.5), (vx + sx, vy + sy, 7.6)], 0.38, 8, "MAT_PagodaWood")
    g.revolve_z([(8.2, 7.4), (4.2, 9.8), (0.3, 12.0)], 6, "MAT_PagodaRoof", center=(vx, vy, 0.0), cap_bottom=True)
    g.sphere((vx, vy, 12.2), 0.7, 0.7, 0.9, "MAT_PagodaGold", segs=10, rings=6)

    obj = g.to_object("WestLake_Landmarks", mats)
    for col in list(obj.users_collection):
        col.objects.unlink(obj)
    c_visual.objects.link(obj)
    bpy.ops.wm.save_as_mainfile(filepath=str(target))
    print(f"[v14_assets] built west_lake -> {target}")


TOY_FACTORY_SPEC = {
    "id": "toy_factory",
    "display": "发条玩具工厂",
    "default_laps": 2,
    "sky_preset": "toy_workshop",
    "hidden_in_lobby": False,
    "theme": "candy",
    "base_width": 13.0,
    "shoulder": 2.8,
    "target_length": 1040.0,
    "checkpoints": 5,
    "ctrl": [
        (0, -118, 22.0, 1.0, 0.0),
        (-68, -116, 24.2, 1.08, 0.03),
        (-124, -84, 28.8, 1.12, 0.07),
        (-142, -16, 32.2, 1.1, 0.06),
        (-118, 62, 28.0, 1.08, 0.05),
        (-56, 108, 31.6, 1.14, 0.07),
        (16, 114, 34.0, 1.12, 0.06),
        (84, 88, 28.6, 1.08, 0.06),
        (126, 26, 25.8, 1.06, 0.05),
        (120, -48, 24.0, 1.04, 0.03),
        (72, -102, 22.4, 1.02, 0.0),
    ],
    "boost_pads": [(1.1, 2.6), (3.2, -2.6), (5.2, 2.6), (7.1, -2.6), (8.9, 2.6), (10.2, -2.2)],
    "ramps": [(2.2, 0.0), (4.3, -1.6), (6.2, 1.6), (8.0, 0.0), (9.6, -1.4)],
    "crosswinds": [(4.7, 30.0, 3.6), (8.6, 30.0, -3.6)],
    "box_groups": [
        (1.6, [-3.4, 0.0, 3.4]),
        (4.8, [-3.4, 0.0, 3.4]),
        (7.7, [-3.4, 0.0, 3.4]),
        (9.9, [-3.4, 0.0, 3.4]),
    ],
}


def build_toy_factory() -> None:
    target = TRACKS_DIR / "toy_factory.blend"
    ft3.build_track_v03(TOY_FACTORY_SPEC, target)

    bpy.ops.wm.open_mainfile(filepath=str(target))
    c_visual = bpy.data.collections.get("TRACK_VISUAL") or bpy.context.scene.collection
    mats = {
        "MAT_GearBrass": pk.make_pbr_mat("MAT_GearBrass", color=(0.98, 0.72, 0.16), roughness=0.26, metallic=0.88),
        "MAT_BlockRed": pk.make_pbr_mat("MAT_BlockRed", color=(0.96, 0.28, 0.34), roughness=0.28, coat=0.7),
        "MAT_BlockBlue": pk.make_pbr_mat("MAT_BlockBlue", color=(0.18, 0.62, 0.98), roughness=0.28, coat=0.7),
        "MAT_BlockMint": pk.make_pbr_mat("MAT_BlockMint", color=(0.24, 0.88, 0.66), roughness=0.28, coat=0.7),
    }
    g = pk.PbrGeo()
    # Giant toy building-block stacks & brass clockwork gears in the center plaza (clear of road!)
    blocks = [
        (-36, -18, 12, "MAT_BlockRed"),
        (26, 22, 16, "MAT_BlockBlue"),
        (-12, 34, 10, "MAT_BlockMint"),
        (42, -26, 14, "MAT_BlockRed"),
    ]
    for bx, by, h, m in blocks:
        g.beveled_box((bx, by, h * 0.5 - 2.0), (8.0, 8.0, h * 0.5), m, bevel=0.8)
        for ox in (-3.6, 3.6):
            for oy in (-3.6, 3.6):
                g.revolve_z([(2.1, h - 2.0), (2.1, h - 0.5)], 12, m, center=(bx + ox, by + oy, 0.0), cap_top=True)
    # Huge decorative horizontal clockwork gear
    gx, gy, gz = 0.0, 0.0, 8.5
    g.revolve_z([(7.0, gz), (22.0, gz), (22.0, gz + 3.2), (7.0, gz + 3.2)], 24, "MAT_GearBrass", center=(gx, gy, 0.0), cap_bottom=True, cap_top=True)
    for k in range(12):
        a = (2.0 * math.pi * k) / 12.0
        g.box((gx + math.cos(a) * 24.5, gy + math.sin(a) * 24.5, gz + 1.6), (3.2, 2.8, 1.6), "MAT_GearBrass", rot_z=a)

    obj = g.to_object("ToyFactory_Decor", mats)
    for col in list(obj.users_collection):
        col.objects.unlink(obj)
    c_visual.objects.link(obj)
    bpy.ops.wm.save_as_mainfile(filepath=str(target))
    print(f"[v14_assets] built toy_factory -> {target}")


def main() -> int:
    if "--toy-only" in sys.argv:
        build_toy_factory()
        return 0
    build_recumbent_bullet()
    build_folding_pocket()
    build_west_lake()
    build_toy_factory()
    print("[v14_assets] done!")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
