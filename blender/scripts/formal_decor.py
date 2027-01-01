#!/usr/bin/env python3
"""Stylized-PBR remodel of all 14 roadside decor props.

Keeps every prop ID, origin rule (``cloud`` center; all others bottom Z=0),
and animated part name (``Arm`` pivot on ``pedestrian``) compatible with
``export_prop.py`` and ``decorAnimation.ts``.
"""

from __future__ import annotations

import math
import sys
from pathlib import Path

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

import bpy
from mathutils import Vector  # noqa: E402

import create_graybox_samples as gray  # noqa: E402
import pbr_kit as pk  # noqa: E402

PROPS_DIR = Path(__file__).resolve().parents[2] / "blender" / "props"


def _save(parts, mats: dict, prop_id: str, display_name: str, mode: str = "bottom") -> None:
    scene = bpy.context.scene
    scene["display_name"] = display_name
    xs = [v[0] for _n, geo, _o in parts for v in geo.verts]
    ys = [v[1] for _n, geo, _o in parts for v in geo.verts]
    zs = [v[2] for _n, geo, _o in parts for v in geo.verts]
    dx = -(min(xs) + max(xs)) * 0.5
    dy = -(min(ys) + max(ys)) * 0.5
    dz = -(min(zs) + max(zs)) * 0.5 if mode == "center" else -min(zs)
    for name, geo, origin in parts:
        geo.verts = [(x + dx, y + dy, z + dz) for x, y, z in geo.verts]
        if origin is None:
            geo.to_object(name, mats)
        else:
            pivot = Vector(origin) + Vector((dx, dy, dz))
            geo.verts = [(x - pivot.x, y - pivot.y, z - pivot.z) for x, y, z in geo.verts]
            geo.to_object(name, mats, location=pivot)
    gray.save_blend(PROPS_DIR / f"{prop_id}.blend")


def _reset_and_save(parts, mats: dict, prop_id: str, display_name: str, mode: str = "bottom") -> None:
    import bpy
    bpy.context.scene["display_name"] = display_name
    _save(parts, mats, prop_id, display_name, mode)


def build_tree_palm() -> None:
    gray.reset_scene()
    mats = {
        "MAT_Bark": pk.make_pbr_mat(
            "MAT_Bark_Palm",
            albedo="seaside_palm_bark.png",
            roughness=0.72,
            uv_scale=(1.0, 2.2),
        ),
        "MAT_Frond": pk.make_pbr_mat(
            "MAT_PalmFrond",
            albedo="seaside_palm_frond.png",
            roughness=0.40,
            coat=0.22,
            double_sided=True,
        ),
        "MAT_FrondTip": pk.make_pbr_mat(
            "MAT_PalmFrondYoung",
            albedo="seaside_palm_frond.png",
            roughness=0.36,
            coat=0.28,
            double_sided=True,
        ),
        "MAT_Coconut": pk.make_pbr_mat("MAT_Coconut", color=(0.38, 0.21, 0.08), roughness=0.62),
        "MAT_GrassBase": pk.make_pbr_mat("MAT_PalmGrass", albedo="seaside_grass_meadow.png", roughness=0.70, double_sided=True),
        "MAT_BaseRock": pk.make_pbr_mat("MAT_PalmRock", albedo="seaside_cliff_rock.png", roughness=0.74),
    }
    g = pk.PbrGeo()
    # Graceful curved segmented trunk with flared root collar & gentle ring ridges
    trunk_pts = []
    trunk_r = []
    for i in range(13):
        t = i / 12.0
        x = math.sin(t * 1.55) * 0.72
        y = math.sin(t * 0.95) * 0.28
        z = t * 6.0
        flare = 0.22 * ((1.0 - t) ** 3.6)
        ring_bump = 0.028 if i % 2 == 0 else -0.014
        r = 0.30 * (1.0 - 0.50 * t) + flare + ring_bump
        trunk_pts.append((x, y, z))
        trunk_r.append(r)
    g.tube(trunk_pts, trunk_r, 14, "MAT_Bark", explicit_uv=True, u_repeat=1.0, v_repeat=2.8)
    top = Vector(trunk_pts[-1])

    # Small coastal root pebbles & radiating grass/fern blades around base
    for k in range(4):
        a = k * math.pi * 0.5 + 0.35
        g.sphere((math.cos(a) * 0.42, math.sin(a) * 0.42, 0.10), 0.22, 0.18, 0.14, "MAT_BaseRock", segs=7, rings=5)
    for k in range(8):
        a = 2.0 * math.pi * k / 8.0 + 0.2
        ca, sa = math.cos(a), math.sin(a)
        rx, ry = -sa, ca
        l_len = 0.62 + 0.18 * (k % 2)
        p0 = (ca * 0.26 - rx * 0.09, sa * 0.26 - ry * 0.09, 0.02)
        p1 = (ca * 0.26 + rx * 0.09, sa * 0.26 + ry * 0.09, 0.02)
        pm_l = (ca * (0.26 + l_len * 0.55) - rx * 0.06, sa * (0.26 + l_len * 0.55) - ry * 0.06, 0.36)
        pm_r = (ca * (0.26 + l_len * 0.55) + rx * 0.06, sa * (0.26 + l_len * 0.55) + ry * 0.06, 0.36)
        tip = (ca * (0.26 + l_len), sa * (0.26 + l_len), 0.18)
        g.quad(p0, p1, pm_r, pm_l, "MAT_GrassBase", [(0.2, 0.0), (0.8, 0.0), (0.7, 0.6), (0.3, 0.6)])
        g.tri(pm_l, pm_r, tip, "MAT_GrassBase", [(0.3, 0.6), (0.7, 0.6), (0.5, 1.0)])

    # Generous cluster of 6 coconuts nestled neatly beneath the frond crown
    for k in range(6):
        a = k * math.pi * 2.0 / 6.0 + 0.25
        drop = -0.16 - 0.07 * (k % 2)
        g.sphere(top + Vector((math.cos(a) * 0.23, math.sin(a) * 0.23, drop)), 0.145, 0.145, 0.165, "MAT_Coconut", segs=10, rings=8)

    # Lush 3-tier arching palm frond crown (14 sculpted V-ribbed blades with pointed tips!)
    tiers = (
        (6, 0.0, 3.05, 0.55, 0.05, "MAT_Frond"),
        (5, 0.36, 2.60, 1.08, 0.52, "MAT_Frond"),
        (3, 0.72, 1.75, 1.38, 0.96, "MAT_FrondTip"),
    )
    for count, phase, length, lift, droop, fmat in tiers:
        for k in range(count):
            a = 2.0 * math.pi * k / count + phase
            ca, sa = math.cos(a), math.sin(a)
            rx, ry = -sa, ca
            prev_row = None
            segs = 8
            for s in range(segs + 1):
                t = s / segs
                r = t * length
                z = top.z + lift * math.sin(t * 1.85) - (t ** 2.05) * (1.58 - droop)
                # Broad feathered silhouette tapering sharply to a curved tip
                w = 0.44 * math.sin(max(0.06, t) * math.pi * 0.96) * (1.0 - 0.18 * t)
                if s == segs:
                    w = 0.015
                ridge = 0.11 * (1.0 - t * 0.65)
                dip = 0.09 + 0.05 * t
                pl = (top.x + ca * r - rx * w, top.y + sa * r - ry * w, z - dip)
                pm = (top.x + ca * r, top.y + sa * r, z + ridge)
                pr = (top.x + ca * r + rx * w, top.y + sa * r + ry * w, z - dip)
                row = (pl, pm, pr)
                if prev_row is not None:
                    v0 = (s - 1) / segs
                    v1 = s / segs
                    g.quad(prev_row[0], prev_row[1], row[1], row[0], fmat, [(0.0, v0), (0.5, v0), (0.5, v1), (0.0, v1)])
                    g.quad(prev_row[1], prev_row[2], row[2], row[1], fmat, [(0.5, v0), (1.0, v0), (1.0, v1), (0.5, v1)])
                prev_row = row
    _save([("tree_palm", g, None)], mats, "tree_palm", "棕榈树")


def build_tree_pine() -> None:
    gray.reset_scene()
    mats = {
        "MAT_Bark": pk.make_pbr_mat(
            "MAT_Bark_Pine",
            albedo="forest_pine_bark.png",
            roughness=0.78,
            uv_scale=(1.0, 2.0),
        ),
        "MAT_Pine": pk.make_pbr_mat(
            "MAT_Pine",
            albedo="forest_pine_foliage.png",
            roughness=0.62,
            coat=0.14,
            double_sided=True,
        ),
        "MAT_BaseStone": pk.make_pbr_mat(
            "MAT_PineStone",
            albedo="forest_cliff_stone.png",
            roughness=0.76,
        ),
        "MAT_Grass": pk.make_pbr_mat(
            "MAT_PineGrass",
            albedo="forest_moss_grass.png",
            roughness=0.72,
            double_sided=True,
        ),
    }
    g = pk.PbrGeo()
    # Gently tapered sculpted pine trunk with flared root collar
    g.revolve_z(
        [(0.46, 0.0), (0.34, 0.35), (0.27, 1.1), (0.22, 2.6), (0.14, 4.9)],
        12, "MAT_Bark", cap_bottom=True, cap_top=True, explicit_uv=True, u_repeat=1.0, v_repeat=2.2,
    )
    # Root mossy stones & grass tufts anchoring trunk neatly at Z=0
    for k in range(3):
        a = k * (2.0 * math.pi / 3.0) + 0.4
        g.sphere((math.cos(a) * 0.46, math.sin(a) * 0.46, 0.12), 0.24, 0.20, 0.15, "MAT_BaseStone", segs=7, rings=5)
    for k in range(6):
        a = k * (2.0 * math.pi / 6.0) + 0.15
        ca, sa = math.cos(a), math.sin(a)
        rx, ry = -sa, ca
        g.tri(
            (ca * 0.26 - rx * 0.08, sa * 0.26 - ry * 0.08, 0.02),
            (ca * 0.26 + rx * 0.08, sa * 0.26 + ry * 0.08, 0.02),
            (ca * 0.85, sa * 0.85, 0.36),
            "MAT_Grass",
        )
    # 6 plump scalloped drooping spruce bough tiers (richer silhouette, crisp UVs)
    tiers = [
        (0.92, 2.15, 1.65),
        (1.80, 1.84, 1.52),
        (2.62, 1.54, 1.40),
        (3.38, 1.24, 1.28),
        (4.06, 0.92, 1.16),
        (4.68, 0.58, 0.98),
    ]
    for tier_i, (z0, r0, h) in enumerate(tiers):
        segs = 12
        phase = tier_i * 0.26
        rings = []
        for k, (frac_z, frac_r, wob) in enumerate(((0.0, 1.0, 0.16), (0.38, 0.72, 0.09), (0.76, 0.34, 0.04), (1.0, 0.04, 0.0))):
            row = []
            for s in range(segs):
                a = 2.0 * math.pi * s / segs + phase
                rr = r0 * frac_r * (1.0 + wob * (1.0 if s % 2 == 0 else -0.65))
                zz = z0 + h * frac_z - (0.18 if (k == 0 and s % 2 == 0) else 0.0)
                row.append((math.cos(a) * rr, math.sin(a) * rr, zz))
            rings.append(row)
        g.loft_rings(rings, "MAT_Pine", cap_start=True, cap_end=True, explicit_uv=True, u_repeat=2.0, v_repeat=1.0)
    _save([("tree_pine", g, None)], mats, "tree_pine", "松树")


def build_lamp_post() -> None:
    gray.reset_scene()
    mats = {
        "MAT_Stone": pk.make_pbr_mat("MAT_LampStone", albedo="seaside_stone_wall.png", roughness=0.72, uv_scale=(0.8, 0.8)),
        "MAT_Teal": pk.make_pbr_mat("MAT_LampTeal", color=(0.14, 0.56, 0.64), roughness=0.32, metallic=0.38, coat=0.55),
        "MAT_Metal": pk.make_pbr_mat("MAT_LampIron", color=(0.16, 0.22, 0.28), roughness=0.34, metallic=0.78),
        "MAT_Gold": pk.make_pbr_mat("MAT_LampGold", color=(0.96, 0.78, 0.28), roughness=0.22, metallic=0.82),
        "MAT_Glow": pk.make_pbr_mat(
            "MAT_LampGlow",
            color=(1.0, 0.95, 0.78),
            emission=(1.0, 0.86, 0.50),
            emission_strength=3.6,
            roughness=0.14,
        ),
        "MAT_Pot": pk.make_pbr_mat("MAT_LampPot", color=(0.88, 0.44, 0.26), roughness=0.66),
        "MAT_Leaf": pk.make_pbr_mat("MAT_LampLeaf", color=(0.24, 0.74, 0.34), roughness=0.64),
        "MAT_FlowerA": pk.make_pbr_mat("MAT_LampFlowerA", color=(1.0, 0.38, 0.58), roughness=0.55),
        "MAT_FlowerB": pk.make_pbr_mat("MAT_LampFlowerB", color=(1.0, 0.84, 0.24), roughness=0.55),
    }
    g = pk.PbrGeo()
    # Sculpted octagonal cream limestone plinth + teal iron tapered shaft
    g.revolve_z([(0.40, 0.0), (0.38, 0.16), (0.30, 0.28), (0.28, 0.68), (0.34, 0.76), (0.22, 0.84)], 8, "MAT_Stone", cap_bottom=True, cap_top=True)
    g.revolve_z([(0.19, 0.82), (0.14, 1.35), (0.11, 2.8), (0.088, 4.95)], 14, "MAT_Teal", cap_bottom=True, cap_top=True)
    # Decorative gold collars
    for z, r in ((1.32, 0.17), (2.78, 0.14), (4.35, 0.125), (4.92, 0.12)):
        g.revolve_z([(r * 0.78, z - 0.05), (r, z), (r * 0.78, z + 0.05)], 14, "MAT_Gold")
    # Graceful curved swan-neck arm (-Y) + ornamental scroll bracket
    arm = [(0.0, 0.0, 4.86), (0.0, -0.22, 5.36), (0.0, -0.72, 5.52), (0.0, -1.16, 5.34)]
    g.tube(arm, [0.068, 0.056, 0.048, 0.042], 10, "MAT_Metal")
    g.tube([(0.0, -0.06, 4.35), (0.0, -0.34, 4.65), (0.0, -0.58, 5.05), (0.0, -0.44, 5.36)], 0.028, 8, "MAT_Gold")
    # Hexagonal coastal lantern hood + glowing glass diffuser + copper-gold finial
    lx, ly = 0.0, -1.16
    g.revolve_z([(0.08, 5.38), (0.26, 5.28), (0.36, 5.10), (0.30, 5.05)], 6, "MAT_Teal", center=(lx, ly, 0.0), cap_top=True)
    g.revolve_z([(0.22, 5.06), (0.18, 4.74), (0.08, 4.64)], 6, "MAT_Glow", center=(lx, ly, 0.0), cap_bottom=True)
    g.revolve_z([(0.12, 4.64), (0.04, 4.54)], 6, "MAT_Metal", center=(lx, ly, 0.0), cap_bottom=True)
    g.sphere((lx, ly, 5.44), 0.085, 0.085, 0.11, "MAT_Gold", segs=10, rings=6)
    # Charming hanging flower basket on the opposite side (+Y, height 3.4 m clear of riders!)
    g.tube([(0.0, 0.0, 3.82), (0.0, 0.56, 3.82), (0.0, 0.56, 3.56)], 0.028, 8, "MAT_Metal")
    g.revolve_z([(0.14, 3.22), (0.26, 3.42), (0.28, 3.50)], 10, "MAT_Pot", center=(0.0, 0.56, 0.0), cap_bottom=True, cap_top=True)
    g.sphere((0.0, 0.56, 3.56), 0.28, 0.28, 0.16, "MAT_Leaf", segs=10, rings=6)
    for idx, (ox, oy, oz, fm) in enumerate((
        (-0.14, 0.44, 3.64, "MAT_FlowerA"),
        (0.14, 0.46, 3.62, "MAT_FlowerB"),
        (0.0, 0.72, 3.63, "MAT_FlowerA"),
        (0.02, 0.56, 3.70, "MAT_FlowerB"),
        (-0.16, 0.66, 3.60, "MAT_FlowerB"),
        (0.16, 0.68, 3.60, "MAT_FlowerA"),
    )):
        g.sphere((ox, oy, oz), 0.095, 0.095, 0.085, fm, segs=8, rings=5)
    _save([("lamp_post", g, None)], mats, "lamp_post", "路灯")


def build_beach_umbrella() -> None:
    gray.reset_scene()
    mats = {
        "MAT_Umbrella": pk.make_pbr_mat("MAT_Umbrella", albedo="umbrella_stripes.png", roughness=0.66, double_sided=True),
        "MAT_Wood": pk.make_pbr_mat("MAT_UmbrellaWood", albedo="seaside_boardwalk_wood.png", roughness=0.60),
        "MAT_SandBase": pk.make_pbr_mat("MAT_UmbrellaBase", albedo="seaside_sand.png", roughness=0.80),
        "MAT_Towel": pk.make_pbr_mat("MAT_Towel", albedo="seaside_awning_teal.png", roughness=0.76),
        "MAT_CoralStripe": pk.make_pbr_mat("MAT_LoungerCoral", albedo="seaside_awning_coral.png", roughness=0.68),
        "MAT_Ball": pk.make_pbr_mat("MAT_Ball", albedo="umbrella_stripes.png", roughness=0.20, coat=0.75),
        "MAT_Finial": pk.make_pbr_mat("MAT_Finial", color=(1.0, 0.82, 0.22), roughness=0.22, metallic=0.78),
        "MAT_White": pk.make_pbr_mat("MAT_UmbrellaWhite", color=(0.98, 0.97, 0.94), roughness=0.45),
    }
    g = pk.PbrGeo()
    # Sculpted stone/sand anchor base + slight tilted honey-wood pole
    g.revolve_z([(0.36, 0.0), (0.32, 0.10), (0.14, 0.16)], 16, "MAT_SandBase", cap_bottom=True)
    g.tube([(0, 0, 0.08), (0.12, 0.02, 2.58)], 0.052, 12, "MAT_Wood")
    g.revolve_z([(0.068, 1.32), (0.072, 1.38), (0.068, 1.44)], 10, "MAT_Finial")
    # Lush scalloped 16-gore striped canopy + 8 wooden underside ribs
    cx, cy, cz = 0.12, 0.02, 2.58
    segs = 16
    rings = []
    for k, (r, dz) in enumerate(((0.03, 0.10), (0.68, -0.04), (1.34, -0.32), (1.74, -0.66), (1.78, -0.84))):
        row = []
        for s in range(segs):
            a = 2.0 * math.pi * s / segs
            scallop = -0.08 * (s % 2) if k == 4 else 0.0
            row.append((cx + math.cos(a) * r, cy + math.sin(a) * r, cz + dz + scallop))
        rings.append(row)
    g.loft_rings(rings, "MAT_Umbrella", explicit_uv=True, u_repeat=1.0, v_repeat=1.0)
    for k in range(8):
        a = 2.0 * math.pi * k / 8.0
        g.tube([(cx, cy, cz - 0.18), (cx + math.cos(a) * 1.62, cy + math.sin(a) * 1.62, cz - 0.68)], 0.022, 6, "MAT_Wood")
    g.sphere((cx, cy, cz + 0.16), 0.10, 0.10, 0.13, "MAT_Finial", segs=12, rings=8)

    # Compact coastal wooden beach lounger chair with striped cushion (stays within ~1.4 m!)
    lx, ly = -0.68, -0.18
    for sx in (-0.28, 0.28):
        g.tube([(lx + sx, ly - 0.72, 0.02), (lx + sx, ly - 0.72, 0.30)], 0.036, 6, "MAT_White")
        g.tube([(lx + sx, ly + 0.56, 0.02), (lx + sx, ly + 0.56, 0.30)], 0.036, 6, "MAT_White")
        g.tube([(lx + sx, ly - 0.76, 0.30), (lx + sx, ly + 0.58, 0.30)], 0.038, 6, "MAT_White")
        g.tube([(lx + sx, ly + 0.26, 0.32), (lx + sx, ly + 0.74, 0.78)], 0.036, 6, "MAT_White")
    g.beveled_box((lx, ly - 0.24, 0.34), (0.31, 0.52, 0.045), "MAT_Towel", bevel=0.02, uv_scale=0.8)
    g.quad((lx - 0.29, ly + 0.26, 0.34), (lx + 0.29, ly + 0.26, 0.34), (lx + 0.29, ly + 0.72, 0.78), (lx - 0.29, ly + 0.72, 0.78), "MAT_Towel", [(0, 0), (1, 0), (1, 1), (0, 1)])
    g.beveled_box((lx, ly + 0.66, 0.72), (0.20, 0.08, 0.06), "MAT_CoralStripe", bevel=0.03)
    # Glossy striped beach ball + small coral starfish
    g.sphere((0.72, -0.52, 0.24), 0.24, 0.24, 0.24, "MAT_Ball", segs=16, rings=10)
    g.sphere((0.52, 0.42, 0.04), 0.16, 0.16, 0.035, "MAT_CoralStripe", segs=5, rings=4)
    _save([("beach_umbrella", g, None)], mats, "beach_umbrella", "沙滩遮阳伞")


def build_spectator_stand() -> None:
    """Open, festive Mediterranean stadium bleacher (crowd faces -Y toward the road)."""
    gray.reset_scene()
    mats = {
        "MAT_Stone": pk.make_pbr_mat("MAT_StandStone", albedo="seaside_stone_wall.png", roughness=0.70, uv_scale=(0.55, 0.55)),
        "MAT_StepTrim": pk.make_pbr_mat("MAT_StepTrim", color=(0.98, 0.97, 0.94), roughness=0.45),
        "MAT_Frame": pk.make_pbr_mat("MAT_Frame_Teal", color=(0.14, 0.56, 0.68), roughness=0.34, metallic=0.38, coat=0.5),
        "MAT_Rail": pk.make_pbr_mat("MAT_Rail", color=(0.94, 0.96, 0.98), roughness=0.26, metallic=0.55),
        "MAT_Canopy": pk.make_pbr_mat("MAT_Canopy", albedo="seaside_awning_coral.png", roughness=0.56, double_sided=True),
        "MAT_Bench": pk.make_pbr_mat("MAT_Bench", albedo="seaside_boardwalk_wood.png", roughness=0.58, uv_scale=(0.7, 0.7)),
        "MAT_Skin": pk.make_pbr_mat("MAT_Skin", color=(1.0, 0.78, 0.62), roughness=0.52),
        "MAT_Hair": pk.make_pbr_mat("MAT_StandHair", color=(0.26, 0.14, 0.08), roughness=0.55),
        "MAT_S1": pk.make_pbr_mat("MAT_S1", color=(0.98, 0.36, 0.36), roughness=0.55),
        "MAT_S2": pk.make_pbr_mat("MAT_S2", color=(0.16, 0.78, 0.96), roughness=0.55),
        "MAT_S3": pk.make_pbr_mat("MAT_S3", color=(1.0, 0.80, 0.18), roughness=0.52),
        "MAT_S4": pk.make_pbr_mat("MAT_S4", color=(0.26, 0.88, 0.56), roughness=0.55),
    }
    g = pk.PbrGeo()
    # Stepped sunlit cream-limestone risers + crisp white nosing + honey-wood benches
    for i in range(4):
        y = -1.2 + i * 0.82
        h = 0.48 + i * 0.50
        g.beveled_box((0, y, h * 0.5), (3.85, 0.44, h * 0.5), "MAT_Stone", bevel=0.04)
        g.beveled_box((0, y - 0.42, h - 0.03), (3.86, 0.045, 0.05), "MAT_StepTrim", bevel=0.01)
        g.beveled_box((0, y - 0.14, h + 0.08), (3.68, 0.19, 0.055), "MAT_Bench", bevel=0.015)

    # Front festive barrier wall with painted coral/gold trim + airy rear/side balustrades
    g.beveled_box((0, -1.66, 0.42), (3.88, 0.08, 0.42), "MAT_Frame", bevel=0.03)
    g.beveled_box((0, -1.66, 0.62), (3.90, 0.09, 0.10), "MAT_StepTrim", bevel=0.015)
    g.beveled_box((0, -1.66, 0.88), (3.92, 0.09, 0.07), "MAT_S3", bevel=0.02)
    for sx in (-3.68, -1.24, 1.24, 3.68):
        g.tube([(sx, 1.62, 1.98), (sx, 1.62, 3.00)], 0.05, 8, "MAT_Rail")
    for rz in (2.36, 2.88):
        g.tube([(-3.80, 1.62, rz), (3.80, 1.62, rz)], 0.045, 8, "MAT_Rail")
    for sx in (-3.80, 3.80):
        g.tube([(sx, -1.62, 0.90), (sx, 1.62, 2.88)], 0.05, 8, "MAT_Rail")
        g.tube([(sx, -1.62, 0.48), (sx, 1.62, 2.46)], 0.036, 8, "MAT_StepTrim")

    # Columns with sculpted plinth caps supporting thick striped awning canopy
    for sx in (-3.65, 0.0, 3.65):
        g.beveled_box((sx, -1.55, 0.18), (0.18, 0.18, 0.18), "MAT_Stone", bevel=0.03)
        g.tube([(sx, -1.55, 0.16), (sx, -1.55, 4.06)], 0.095, 10, "MAT_Frame")
        g.tube([(sx, 1.62, 0.0), (sx, 1.62, 4.64)], 0.095, 10, "MAT_Frame")
        g.tube([(sx, -1.98, 4.02), (sx, 1.88, 4.62)], 0.06, 8, "MAT_Rail")

    roof_verts = [
        (-4.25, -2.08, 4.04), (4.25, -2.08, 4.04), (4.25, 1.96, 4.66), (-4.25, 1.96, 4.66),
        (-4.25, -2.08, 4.22), (4.25, -2.08, 4.22), (4.25, 1.96, 4.84), (-4.25, 1.96, 4.84),
    ]
    fit = [(0, 0), (1, 0), (1, 1), (0, 1)]
    g.quad(roof_verts[4], roof_verts[5], roof_verts[6], roof_verts[7], "MAT_Canopy", fit)
    g.quad(roof_verts[3], roof_verts[2], roof_verts[1], roof_verts[0], "MAT_Canopy", fit)
    g.quad(roof_verts[0], roof_verts[1], roof_verts[5], roof_verts[4], "MAT_S3", fit)
    g.quad(roof_verts[2], roof_verts[3], roof_verts[7], roof_verts[6], "MAT_S3", fit)
    g.quad(roof_verts[3], roof_verts[0], roof_verts[4], roof_verts[7], "MAT_Canopy", fit)
    g.quad(roof_verts[1], roof_verts[2], roof_verts[6], roof_verts[5], "MAT_Canopy", fit)
    g.beveled_box((0, -2.08, 3.94), (4.22, 0.06, 0.14), "MAT_S3", bevel=0.02)
    # Crisp triangular festive pennant bunting along roof eaves + tall corner flags
    bunting_mats = ("MAT_S1", "MAT_S2", "MAT_S3", "MAT_S4")
    for fi in range(11):
        fx = -3.6 + fi * 0.72
        fm = bunting_mats[fi % len(bunting_mats)]
        g.tri((fx - 0.30, -2.10, 3.84), (fx + 0.30, -2.10, 3.84), (fx, -2.10, 3.36), fm)
        g.tri((fx + 0.30, -2.06, 3.84), (fx - 0.30, -2.06, 3.84), (fx, -2.06, 3.36), fm)
    for sx in (-3.65, 3.65):
        g.tube([(sx, 1.62, 4.78), (sx, 1.62, 6.20)], 0.048, 8, "MAT_Rail")
        g.sphere((sx, 1.62, 6.26), 0.09, 0.09, 0.09, "MAT_S3", segs=8, rings=6)
        side_dir = 1.0 if sx > 0 else -1.0
        g.quad((sx, 1.62, 5.45), (sx + side_dir * 0.92, 1.62, 5.56), (sx + side_dir * 0.92, 1.62, 6.06), (sx, 1.62, 6.12), "MAT_S1" if sx < 0 else "MAT_S2", fit)

    # Lively cheering chibi crowd (16 spectators with sunhats/caps/flags facing -Y!)
    shirt_mats = ("MAT_S1", "MAT_S2", "MAT_S3", "MAT_S4")
    for idx, (cx, tier, up_arms, has_sunhat) in enumerate((
        (-3.0, 0, True, True), (-1.8, 0, False, False), (-0.5, 0, True, False), (0.8, 0, True, True), (2.0, 0, False, False), (3.1, 0, True, False),
        (-2.5, 1, True, False), (-1.2, 1, False, True), (0.1, 1, True, False), (1.4, 1, True, True), (2.7, 1, False, False),
        (-2.9, 2, False, True), (-1.5, 2, True, False), (-0.1, 2, True, False), (1.3, 2, False, True), (2.6, 2, True, False),
    )):
        y = -1.2 + tier * 0.82 - 0.12
        z = 0.50 + tier * 0.50
        sm = shirt_mats[idx % len(shirt_mats)]
        cap_m = shirt_mats[(idx + 2) % len(shirt_mats)] if idx % 2 == 0 else "MAT_Hair"
        g.sphere((cx, y, z + 0.42), 0.22, 0.18, 0.26, sm, segs=10, rings=7)
        g.sphere((cx, y, z + 0.84), 0.22, 0.20, 0.20, "MAT_Skin", segs=10, rings=7)
        if has_sunhat:
            g.revolve_z([(0.38, z + 0.96), (0.20, z + 1.00), (0.16, z + 1.12)], 10, "MAT_S3", center=(cx, y, 0.0), cap_bottom=True, cap_top=True)
        else:
            g.sphere((cx, y + 0.03, z + 0.94), 0.23, 0.22, 0.13, cap_m, segs=10, rings=6)
        if up_arms:
            for sx in (-1, 1):
                g.tube([(cx + sx * 0.20, y, z + 0.54), (cx + sx * 0.34, y - 0.08, z + 0.98)], 0.062, 6, sm)
            if idx % 3 == 0:
                g.tube([(cx + 0.34, y - 0.08, z + 0.94), (cx + 0.40, y - 0.12, z + 1.54)], 0.02, 5, "MAT_Rail")
                g.beveled_box((cx + 0.56, y - 0.12, z + 1.44), (0.18, 0.015, 0.12), "MAT_S1" if idx % 2 == 0 else "MAT_S3", bevel=0.005)
    _save([("spectator_stand", g, None)], mats, "spectator_stand", "观众看台")


def build_neon_sign() -> None:
    gray.reset_scene()
    mats = {
        "MAT_Steel": pk.make_pbr_mat("MAT_Steel", color=(0.12, 0.14, 0.20), roughness_map="metal_rough.png", metallic=0.82),
        "MAT_SignPanel": pk.make_pbr_mat(
            "MAT_SignPanel",
            albedo="neon_sign_panel.png",
            emission_map="neon_sign_panel_emissive.png",
            emission_strength=2.6,
            roughness=0.16,
            coat=0.8,
        ),
        "MAT_NeonCyan": pk.make_pbr_mat("MAT_NeonCyan", color=(0.1, 0.95, 1.0), emission=(0.05, 0.90, 1.0), emission_strength=4.2, roughness=0.1),
        "MAT_NeonPink": pk.make_pbr_mat("MAT_NeonPink", color=(1.0, 0.25, 0.78), emission=(1.0, 0.20, 0.74), emission_strength=4.2, roughness=0.1),
    }
    g = pk.PbrGeo()
    # Twin cyber pylon legs + plinth
    for sx in (-0.82, 0.82):
        g.beveled_box((sx, 0, 0.16), (0.28, 0.34, 0.16), "MAT_Steel", bevel=0.04)
        g.beveled_box((sx, 0, 2.2), (0.14, 0.16, 2.1), "MAT_Steel", bevel=0.03)
    g.beveled_box((0, 0, 0.26), (0.72, 0.12, 0.08), "MAT_NeonCyan", bevel=0.02)
    # Thick housing + glowing AI neon sign on BOTH front & back!
    g.beveled_box((0, 0, 4.1), (1.65, 0.22, 1.65), "MAT_Steel", bevel=0.08)
    fit = [(0, 0), (1, 0), (1, 1), (0, 1)]
    g.quad((-1.48, -0.23, 2.62), (1.48, -0.23, 2.62), (1.48, -0.23, 5.58), (-1.48, -0.23, 5.58), "MAT_SignPanel", fit)
    g.quad((1.48, 0.23, 2.62), (-1.48, 0.23, 2.62), (-1.48, 0.23, 5.58), (1.48, 0.23, 5.58), "MAT_SignPanel", fit)
    # Outer neon tube halo rails
    g.tube([(-1.74, 0, 2.55), (-1.74, 0, 5.75), (-1.35, 0, 6.08), (1.35, 0, 6.08), (1.74, 0, 5.75), (1.74, 0, 2.55)], 0.055, 10, "MAT_NeonPink")
    g.tube([(-0.9, 0, 2.25), (0.9, 0, 2.25)], 0.05, 8, "MAT_NeonCyan")
    _save([("neon_sign", g, None)], mats, "neon_sign", "霓虹灯牌")


def _add_faceted_boulder(g: pk.PbrGeo, center, rx: float, ry: float, rz: float, seed: float, mat: str, segs: int = 8) -> None:
    """Angular stylized limestone boulder (faceted flat sunlit planes, no sphere blobs)."""
    cx, cy, cz = center
    levels = ((0.0, 0.92), (0.28, 1.06), (0.64, 0.94), (0.90, 0.62), (1.0, 0.28))
    rings = []
    for lvl_i, (fz, fr) in enumerate(levels):
        row = []
        for s in range(segs):
            a = 2.0 * math.pi * s / segs + lvl_i * 0.18
            wob = 1.0 + 0.20 * math.sin(2.0 * a + seed) + 0.12 * math.cos(3.0 * a - seed * 1.6)
            row.append((cx + math.cos(a) * rx * fr * wob, cy + math.sin(a) * ry * fr * wob, cz + fz * rz))
        rings.append(row)
    g.loft_rings(rings, mat, cap_start=True, cap_end=True, uv_scale=0.36)


def build_sailboat() -> None:
    gray.reset_scene()
    mats = {
        "MAT_Hull": pk.make_pbr_mat("MAT_Hull", color=(0.99, 0.98, 0.95), roughness=0.16, coat=0.90),
        "MAT_Navy": pk.make_pbr_mat("MAT_HullNavy", color=(0.10, 0.28, 0.56), roughness=0.20, coat=0.80),
        "MAT_Stripe": pk.make_pbr_mat("MAT_Stripe", color=(0.98, 0.36, 0.24), roughness=0.22, coat=0.65),
        "MAT_Deck": pk.make_pbr_mat("MAT_Deck", albedo="seaside_boardwalk_wood.png", roughness=0.56, uv_scale=(0.75, 0.75)),
        "MAT_Mast": pk.make_pbr_mat("MAT_Mast", color=(0.92, 0.94, 0.96), roughness=0.22, metallic=0.68),
        "MAT_Gold": pk.make_pbr_mat("MAT_Brass", color=(0.95, 0.78, 0.28), roughness=0.22, metallic=0.85),
        "MAT_Sail": pk.make_pbr_mat("MAT_Sail", albedo="seaside_sail_stripes.png", roughness=0.64, double_sided=True),
        "MAT_Jib": pk.make_pbr_mat("MAT_Jib", color=(1.0, 0.56, 0.24), roughness=0.64, double_sided=True),
        "MAT_CabinGlass": pk.make_pbr_mat("MAT_CabinGlass", color=(0.08, 0.28, 0.44), roughness=0.08, metallic=0.5, coat=1.0),
    }
    g = pk.PbrGeo()
    # Sleek flared yacht hull with bright coral sheer & navy waterline boot-stripe
    y_stations = [(-3.35, 0.12, 0.42), (-2.15, 0.96, 0.0), (-0.4, 1.38, -0.06), (1.4, 1.24, 0.0), (2.95, 0.78, 0.18)]
    rings = []
    for y, w, kb in y_stations:
        rings.append([
            (0.0, y, kb),
            (w * 0.70, y, kb + 0.26),
            (w, y, 0.80),
            (w * 0.92, y, 1.04),
            (-w * 0.92, y, 1.04),
            (-w, y, 0.80),
            (-w * 0.70, y, kb + 0.26),
        ])
    g.loft_rings(rings, "MAT_Hull", cap_start=True, cap_end=True)
    # Warm teak plank deck, navy waterline stripe & coral sheer rubrail
    g.beveled_box((0, 0.0, 1.04), (0.94, 2.28, 0.06), "MAT_Deck", bevel=0.03)
    for sx in (-1.0, 1.0):
        g.tube([(sx * 0.88, -2.0, 0.78), (sx * 1.28, -0.2, 0.78), (sx * 1.02, 2.30, 0.80)], 0.06, 8, "MAT_Stripe")
        g.tube([(sx * 0.68, -1.9, 0.30), (sx * 1.02, -0.2, 0.26), (sx * 0.78, 2.0, 0.32)], 0.055, 8, "MAT_Navy")
        # Portholes + stainless deck lifelines
        for py in (-0.8, -0.1, 0.6):
            g.sphere((sx * 1.20, py, 0.56), 0.09, 0.11, 0.11, "MAT_Gold", segs=8, rings=6)
        g.tube([(sx * 0.92, -1.95, 1.34), (sx * 1.04, 0.0, 1.34), (sx * 0.88, 2.2, 1.34)], 0.025, 6, "MAT_Mast")
        for py in (-1.85, -0.85, 0.25, 1.30, 2.15):
            st_x = sx * (0.94 if abs(py) > 1.4 else 1.02)
            g.tube([(st_x, py, 1.04), (st_x, py, 1.36)], 0.022, 6, "MAT_Mast")
    # Deckhouse cabin, panoramic tinted windows, helm wheel & bowsprit
    g.beveled_box((0, -0.18, 1.36), (0.72, 1.15, 0.28), "MAT_Hull", bevel=0.10)
    g.beveled_box((0, -0.28, 1.42), (0.75, 0.72, 0.13), "MAT_CabinGlass", bevel=0.02)
    g.beveled_box((0, -1.05, 1.60), (0.28, 0.28, 0.05), "MAT_Mast", bevel=0.015)
    g.tube([(0, -2.9, 1.05), (0, -3.95, 1.18)], 0.065, 8, "MAT_Deck")
    wheel_pts = [(math.cos(2 * math.pi * i / 12) * 0.26, 1.75, 1.42 + math.sin(2 * math.pi * i / 12) * 0.26) for i in range(12)]
    g.tube(wheel_pts, 0.028, 6, "MAT_Gold", closed=True)
    # Life ring buoy on stern rail
    lring = [(0.62 + math.cos(2 * math.pi * i / 10) * 0.22, 2.38, 1.36 + math.sin(2 * math.pi * i / 10) * 0.22) for i in range(10)]
    g.tube(lring, 0.055, 6, "MAT_Stripe", closed=True)

    # Tall tapered mast + spreaders + boom + curved billowing striped mainsail & jib!
    g.tube([(0, -0.20, 1.06), (0, -0.20, 8.25)], [0.10, 0.052], 10, "MAT_Mast")
    g.tube([(-0.82, -0.20, 5.20), (0.82, -0.20, 5.20)], 0.036, 6, "MAT_Mast")
    g.tube([(0, -0.20, 2.02), (0, 2.85, 2.02)], 0.062, 8, "MAT_Mast")
    # Rigging stays
    g.tube([(0, -3.85, 1.18), (0, -0.20, 7.80)], 0.018, 5, "MAT_Mast")
    g.tube([(0, 2.85, 1.12), (0, -0.20, 8.05)], 0.018, 5, "MAT_Mast")
    # Curved lofted mainsail belly (4 vertical bands x 3 horizontal strips!)
    ms_rows = []
    for ri in range(5):
        v = ri / 4.0
        z = 2.08 + v * 5.75
        y_end = 2.80 * (1.0 - v * 0.94) - 0.14
        row = []
        for ci in range(4):
            u = ci / 3.0
            y = -0.14 + (y_end + 0.14) * u
            belly = 0.62 * math.sin(u * math.pi) * (1.0 - v * 0.55)
            row.append((0.03 + belly, y, z))
        ms_rows.append(row)
    for ri in range(4):
        for ci in range(3):
            u0, u1 = ci / 3.0, (ci + 1) / 3.0
            v0, v1 = ri / 4.0, (ri + 1) / 4.0
            g.quad(ms_rows[ri][ci], ms_rows[ri][ci + 1], ms_rows[ri + 1][ci + 1], ms_rows[ri + 1][ci], "MAT_Sail", [(u0, v0), (u1, v0), (u1, v1), (u0, v1)])
    # Billowing jib sail (curved belly opposite side)
    g.tri((-0.02, -3.72, 1.24), (-0.48, -1.65, 1.72), (-0.02, -0.24, 7.20), "MAT_Jib")
    g.tri((-0.48, -1.65, 1.72), (-0.02, -0.28, 1.88), (-0.02, -0.24, 7.20), "MAT_Jib")
    # Masthead pennant
    g.tri((0, -0.20, 8.28), (0.04, 0.72, 8.12), (0, -0.20, 7.92), "MAT_Stripe")
    _save([("sailboat", g, None)], mats, "sailboat", "帆船")


def build_rock() -> None:
    gray.reset_scene()
    mats = {
        "MAT_Rock": pk.make_pbr_mat(
            "MAT_Rock_Coastal",
            albedo="seaside_cliff_rock.png",
            roughness=0.76,
            uv_scale=(0.55, 0.55),
        ),
        "MAT_Moss": pk.make_pbr_mat("MAT_Moss_Bright", albedo="seaside_grass_meadow.png", roughness=0.72, uv_scale=(0.9, 0.9)),
        "MAT_Tuft": pk.make_pbr_mat("MAT_RockTuft", color=(0.24, 0.74, 0.34), roughness=0.62, double_sided=True),
    }
    g = pk.PbrGeo()
    # Sculpted angular limestone boulder cluster (bright sunlit strata, crisp planes; compact footprint for all tracks!)
    _add_faceted_boulder(g, (0.0, 0.0, 0.0), 1.18, 0.96, 1.48, 0.4, "MAT_Rock", segs=8)
    _add_faceted_boulder(g, (-0.72, 0.36, 0.0), 0.68, 0.62, 0.88, 1.9, "MAT_Rock", segs=7)
    _add_faceted_boulder(g, (0.76, -0.26, 0.0), 0.60, 0.54, 0.74, 3.1, "MAT_Rock", segs=7)
    _add_faceted_boulder(g, (-0.18, -0.08, 1.22), 0.74, 0.58, 0.30, 0.4, "MAT_Moss", segs=8)
    for idx, (px, py, pr) in enumerate(((1.12, 0.44, 0.19), (-1.14, -0.36, 0.22), (0.28, -0.90, 0.18), (-0.34, 0.96, 0.16))):
        _add_faceted_boulder(g, (px, py, 0.0), pr * 1.18, pr * 1.0, pr * 0.86, idx * 1.7, "MAT_Rock", segs=6)
    # Cute coastal agave/grass blades peeking from boulder shelf
    for k in range(6):
        a = 2.0 * math.pi * k / 6.0 + 0.3
        ca, sa = math.cos(a), math.sin(a)
        rx, ry = -sa, ca
        base = (-0.18, -0.08, 1.44)
        tip = (-0.18 + ca * 0.42, -0.08 + sa * 0.42, 1.82)
        g.tri((base[0] - rx * 0.07, base[1] - ry * 0.07, base[2]), (base[0] + rx * 0.07, base[1] + ry * 0.07, base[2]), tip, "MAT_Tuft")
    _save([("rock", g, None)], mats, "rock", "礁石")


def build_lifeguard_tower() -> None:
    gray.reset_scene()
    mats = {
        "MAT_Wood": pk.make_pbr_mat("MAT_LG_Wood", albedo="seaside_boardwalk_wood.png", roughness=0.58, uv_scale=(0.8, 0.8)),
        "MAT_Stone": pk.make_pbr_mat("MAT_LG_Stone", albedo="seaside_stone_wall.png", roughness=0.72),
        "MAT_Wall": pk.make_pbr_mat("MAT_LG_Wall", color=(0.99, 0.96, 0.89), roughness=0.58),
        "MAT_Coral": pk.make_pbr_mat("MAT_Coral", color=(0.98, 0.35, 0.27), roughness=0.42),
        "MAT_Teal": pk.make_pbr_mat("MAT_LG_Teal", color=(0.14, 0.68, 0.78), roughness=0.42),
        "MAT_Awning": pk.make_pbr_mat("MAT_LG_Awning", albedo="seaside_awning_coral.png", roughness=0.58, double_sided=True),
        "MAT_Roof": pk.make_pbr_mat("MAT_LG_Roof", albedo="seaside_roof_tiles.png", roughness=0.52, uv_scale=(1.4, 1.4)),
        "MAT_Glass": pk.make_pbr_mat("MAT_Glass", color=(0.10, 0.30, 0.46), roughness=0.08, metallic=0.45, coat=1.0),
        "MAT_White": pk.make_pbr_mat("MAT_White", color=(0.99, 0.98, 0.96), roughness=0.34),
        "MAT_Board": pk.make_pbr_mat("MAT_Board", color=(1.0, 0.82, 0.14), roughness=0.22, coat=0.8),
    }
    g = pk.PbrGeo()
    # Concrete footpads + heavy honey-cedar stilts + X braces
    for sx in (-1.0, 1.0):
        for sy in (-1.0, 1.0):
            g.beveled_box((sx * 1.38, sy * 1.38, 0.12), (0.24, 0.24, 0.12), "MAT_Stone", bevel=0.03)
            g.tube([(sx * 1.38, sy * 1.38, 0.14), (sx * 1.08, sy * 1.08, 2.82)], 0.12, 8, "MAT_Wood")
    for sy in (-1.22, 1.22):
        g.tube([(-1.30, sy, 0.4), (1.08, sy, 2.55)], 0.068, 6, "MAT_Wood")
        g.tube([(1.30, sy, 0.4), (-1.08, sy, 2.55)], 0.068, 6, "MAT_Wood")
    # Wide planked deck + white coastal balusters + corner finial posts
    g.beveled_box((0, 0, 2.88), (1.82, 1.82, 0.14), "MAT_Wood", bevel=0.04)
    for sx, sy in ((-1.70, -1.70), (1.70, -1.70), (1.70, 1.70), (-1.70, 1.70)):
        g.tube([(sx, sy, 2.95), (sx, sy, 3.92)], 0.068, 6, "MAT_White")
        g.sphere((sx, sy, 3.98), 0.085, 0.085, 0.085, "MAT_Coral", segs=8, rings=6)
    for h in (3.40, 3.86):
        g.tube([(-1.70, -1.70, h), (1.70, -1.70, h), (1.70, 1.70, h), (-1.70, 1.70, h)], 0.048, 6, "MAT_White", closed=True)
    for t in (-1.1, -0.55, 0.0, 0.55, 1.1):
        g.tube([(t, 1.70, 3.0), (t, 1.70, 3.84)], 0.032, 6, "MAT_White")
        g.tube([(-1.70, t, 3.0), (-1.70, t, 3.84)], 0.032, 6, "MAT_White")
        g.tube([(1.70, t, 3.0), (1.70, t, 3.84)], 0.032, 6, "MAT_White")
    # Beach stairs facing -Y with double white handrails
    for sx in (-0.48, 0.48):
        g.tube([(sx, -2.68, 0.0), (sx, -1.68, 2.86)], 0.072, 6, "MAT_Wood")
        g.tube([(sx, -2.68, 0.85), (sx, -1.68, 3.72)], 0.042, 6, "MAT_White")
    for i in range(9):
        t = (i + 0.5) / 9.0
        g.beveled_box((0, -2.68 + t * 1.0, t * 2.86), (0.48, 0.13, 0.045), "MAT_Wood", bevel=0.01)
    # Cabin + painted coral/teal stripes + louvered shutters + striped awnings + glass windows
    g.beveled_box((0, 0.14, 4.18), (1.22, 1.18, 1.24), "MAT_Wall", bevel=0.05)
    g.beveled_box((0, 0.14, 3.38), (1.26, 1.22, 0.18), "MAT_Coral", bevel=0.02)
    g.beveled_box((0, 0.14, 5.10), (1.28, 1.24, 0.12), "MAT_Teal", bevel=0.02)
    g.beveled_box((0, 0.14, 4.32), (1.25, 0.90, 0.50), "MAT_Glass", bevel=0.02)
    g.beveled_box((0, -1.00, 4.32), (0.88, 0.08, 0.50), "MAT_Glass", bevel=0.02)
    # Front/side striped window awnings
    fit = [(0, 0), (1, 0), (1, 1), (0, 1)]
    g.quad((-1.08, -1.02, 4.86), (1.08, -1.02, 4.86), (1.08, -1.58, 4.56), (-1.08, -1.58, 4.56), "MAT_Awning", fit)
    g.quad((-1.24, -0.78, 4.86), (-1.24, 1.06, 4.86), (-1.70, 1.06, 4.56), (-1.70, -0.78, 4.56), "MAT_Awning", fit)
    g.quad((1.24, 1.06, 4.86), (1.24, -0.78, 4.86), (1.70, -0.78, 4.56), (1.70, 1.06, 4.56), "MAT_Awning", fit)
    # Terracotta barrel-tile hip roof + finial flag (wider overhang covers cabin corners cleanly!)
    g.revolve_z([(2.78, 5.18), (1.36, 5.92), (0.06, 6.46)], 4, "MAT_Roof", center=(0, 0.14, 0), cap_bottom=True)
    g.tube([(0, 0.14, 6.38), (0, 0.14, 7.45)], 0.044, 6, "MAT_White")
    g.tri((0, 0.14, 7.42), (0, 0.86, 7.22), (0, 0.14, 6.98), "MAT_Coral")
    # Rescue surfboards (yellow + teal), red cooler box & hanging lifebuoy!
    g.sphere((-0.94, -1.72, 1.38), 0.25, 0.06, 1.32, "MAT_Board", segs=12, rings=8)
    g.sphere((0.96, -1.68, 1.24), 0.23, 0.06, 1.18, "MAT_Teal", segs=12, rings=8)
    g.beveled_box((-1.15, 0.95, 3.26), (0.34, 0.24, 0.22), "MAT_Coral", bevel=0.04)
    g.beveled_box((-1.15, 0.95, 3.49), (0.36, 0.26, 0.04), "MAT_White", bevel=0.02)
    lring = [(1.18 + math.cos(2 * math.pi * i / 12) * 0.28, -1.74, 3.48 + math.sin(2 * math.pi * i / 12) * 0.28) for i in range(12)]
    g.tube(lring, 0.075, 8, "MAT_Coral", closed=True)
    _save([("lifeguard_tower", g, None)], mats, "lifeguard_tower", "救生塔")


def build_cloud() -> None:
    gray.reset_scene()
    mats = {
        "MAT_Cloud": pk.make_pbr_mat(
            "MAT_Cloud",
            color=(0.99, 0.995, 1.0),
            emission=(0.86, 0.92, 1.0),
            emission_strength=0.40,
            roughness=0.90,
        ),
    }
    g = pk.PbrGeo()
    # Sculpted plump arcade cumulus cloud (flatter airy base shelf, lofty rounded crowns)
    puffs = [
        (0.0, 0.0, 0.55, 2.75, 1.85, 1.75),
        (-2.35, 0.12, 0.02, 2.05, 1.50, 1.25),
        (2.30, -0.10, 0.06, 2.15, 1.55, 1.32),
        (-3.95, 0.04, -0.28, 1.38, 1.18, 0.88),
        (3.88, 0.14, -0.26, 1.44, 1.20, 0.92),
        (-1.25, -0.22, 1.05, 1.65, 1.32, 1.25),
        (1.18, 0.22, 0.96, 1.58, 1.28, 1.18),
        (0.0, -0.28, 1.42, 1.35, 1.15, 1.12),
        (-0.35, 0.35, -0.15, 2.25, 1.45, 0.72),
    ]
    for x, y, z, rx, ry, rz in puffs:
        g.sphere((x, y, z), rx, ry, rz, "MAT_Cloud", segs=14, rings=10)
    _save([("cloud", g, None)], mats, "cloud", "云朵", mode="center")


def build_car() -> None:
    """Chunky stylized retro-futuristic chibi sports coupe (front = -Y)."""
    gray.reset_scene()
    mats = {
        "MAT_Body": pk.make_pbr_mat("MAT_CarBody", color=(1.0, 0.42, 0.14), roughness=0.16, metallic=0.35, coat=0.95, coat_roughness=0.05),
        "MAT_Stripe": pk.make_pbr_mat("MAT_CarStripe", color=(0.98, 0.98, 1.0), roughness=0.18, coat=0.8),
        "MAT_Glass": pk.make_pbr_mat("MAT_CarGlass", color=(0.06, 0.16, 0.30), roughness=0.05, metallic=0.65, coat=1.0),
        "MAT_Grille": pk.make_pbr_mat("MAT_CarGrille", color=(0.08, 0.09, 0.12), roughness=0.55, metallic=0.6),
        "MAT_Tire": pk.make_pbr_mat("MAT_CarTire", color=(0.05, 0.055, 0.065), roughness=0.82),
        "MAT_Rim": pk.make_pbr_mat("MAT_CarRim", color=(0.82, 0.86, 0.92), roughness=0.20, metallic=0.92),
        "MAT_Head": pk.make_pbr_mat("MAT_CarHead", color=(1.0, 0.98, 0.84), emission=(1.0, 0.96, 0.72), emission_strength=4.5, roughness=0.08),
        "MAT_Tail": pk.make_pbr_mat("MAT_CarTail", color=(1.0, 0.12, 0.22), emission=(1.0, 0.10, 0.20), emission_strength=4.5, roughness=0.08),
        "MAT_Underglow": pk.make_pbr_mat("MAT_Underglow", color=(0.08, 0.92, 1.0), emission=(0.05, 0.88, 1.0), emission_strength=3.6, roughness=0.1),
    }
    g = pk.PbrGeo()
    # Lower sculpted plump chassis + front hood bulge & racing stripe
    g.beveled_box((0, 0.0, 0.60), (0.98, 2.08, 0.31), "MAT_Body", bevel=0.18)
    g.beveled_box((0, -1.28, 0.82), (0.86, 0.72, 0.12), "MAT_Body", bevel=0.08)
    g.beveled_box((0, -0.05, 0.94), (0.28, 1.98, 0.035), "MAT_Stripe", bevel=0.014)
    # Chunky flared wheel arches around all 4 tires
    for sx in (-1.0, 1.0):
        for sy in (-1.22, 1.24):
            arch_pts = [
                (sx * 0.94, sy - 0.44 * math.cos(a), 0.38 + 0.44 * math.sin(a))
                for a in [math.pi * k / 8.0 for k in range(9)]
            ]
            g.tube(arch_pts, 0.095, 8, "MAT_Body")
    # Distinct cabin shell with separated front windshield, rear window & side windows
    g.beveled_box((0, 0.24, 1.12), (0.82, 1.12, 0.30), "MAT_Body", bevel=0.15)
    g.quad((-0.66, -0.90, 0.92), (0.66, -0.90, 0.92), (0.58, -0.50, 1.33), (-0.58, -0.50, 1.33), "MAT_Glass", [(0, 0), (1, 0), (1, 1), (0, 1)])
    g.quad((0.58, 1.32, 0.98), (-0.58, 1.32, 0.98), (-0.52, 0.98, 1.34), (0.52, 0.98, 1.34), "MAT_Glass", [(0, 0), (1, 0), (1, 1), (0, 1)])
    for sx in (-1.0, 1.0):
        g.beveled_box((sx * 0.81, 0.22, 1.13), (0.03, 0.72, 0.16), "MAT_Glass", bevel=0.015)
        # B-pillar & side mirror
        g.beveled_box((sx * 0.835, 0.22, 1.13), (0.025, 0.05, 0.19), "MAT_Body", bevel=0.01)
        g.beveled_box((sx * 0.98, -0.46, 0.95), (0.11, 0.06, 0.055), "MAT_Body", bevel=0.025)
    # Front bumper splitter & grille intake
    g.beveled_box((0, -2.06, 0.38), (0.88, 0.10, 0.08), "MAT_Grille", bevel=0.03)
    g.beveled_box((0, -2.09, 0.49), (0.48, 0.04, 0.08), "MAT_Grille", bevel=0.02)
    # Rear sporty wing spoiler
    for sx in (-0.56, 0.56):
        g.beveled_box((sx, 1.76, 1.06), (0.06, 0.14, 0.16), "MAT_Body", bevel=0.02)
    g.beveled_box((0, 1.82, 1.24), (0.88, 0.24, 0.045), "MAT_Body", bevel=0.02)
    # Bright LED headlights (-Y) + neon taillight bar (+Y) + underglow rails
    for sx in (-0.64, 0.64):
        g.beveled_box((sx, -2.07, 0.66), (0.22, 0.04, 0.10), "MAT_Head", bevel=0.02)
    g.beveled_box((0, 2.07, 0.68), (0.82, 0.04, 0.09), "MAT_Tail", bevel=0.02)
    for sx in (-0.92, 0.92):
        g.beveled_box((sx, 0, 0.30), (0.04, 1.15, 0.04), "MAT_Underglow", bevel=0.01)
    # 4 chunky wheels touching Z=0
    for sx in (-0.96, 0.96):
        for sy in (-1.22, 1.24):
            g.tube([(sx - 0.16, sy, 0.36), (sx + 0.16, sy, 0.36)], 0.36, 18, "MAT_Tire")
            g.tube([(sx - 0.18, sy, 0.36), (sx + 0.18, sy, 0.36)], 0.22, 14, "MAT_Rim")
    _save([("car", g, None)], mats, "car", "汽车")


def build_pedestrian() -> None:
    """Cute matching 3.25-head chibi spectator with separately pivoted waving Arm."""
    gray.reset_scene()
    mats = {
        "MAT_Face": pk.make_pbr_mat("MAT_PedFace", albedo="chibi_face.png", roughness=0.46),
        "MAT_Skin": pk.make_pbr_mat("MAT_PedSkin", color=(1.0, 0.77, 0.60), roughness=0.50),
        "MAT_Hoodie": pk.make_pbr_mat("MAT_Hoodie", color=(0.16, 0.78, 0.96), normal="fabric_normal.png", roughness=0.72),
        "MAT_White": pk.make_pbr_mat("MAT_PedWhite", color=(0.98, 0.98, 1.0), roughness=0.65),
        "MAT_Pants": pk.make_pbr_mat("MAT_Pants", color=(0.14, 0.17, 0.25), roughness=0.76),
        "MAT_Pack": pk.make_pbr_mat("MAT_Pack", color=(1.0, 0.46, 0.18), roughness=0.55),
        "MAT_Hair": pk.make_pbr_mat("MAT_PedHair", color=(0.24, 0.12, 0.06), roughness=0.48),
    }
    body = pk.PbrGeo()
    # Chunky shoes + legs
    for sx in (-0.11, 0.11):
        body.sphere((sx, -0.05, 0.08), 0.085, 0.135, 0.078, "MAT_White", segs=10, rings=6)
        body.tube([(sx, 0, 0.12), (sx, 0, 0.56)], [0.082, 0.095], 10, "MAT_Pants")
    # Chubby hoodie torso + chest stripe + cute orange backpack
    body.sphere((0, 0, 0.78), 0.25, 0.20, 0.28, "MAT_Hoodie", segs=14, rings=10)
    body.sphere((0, 0, 0.80), 0.256, 0.206, 0.07, "MAT_White", segs=14, rings=6)
    body.beveled_box((0, 0.22, 0.82), (0.16, 0.09, 0.20), "MAT_Pack", bevel=0.04)
    # Left hanging arm + rounded shoulder sphere blending cleanly into hoodie
    body.sphere((-0.24, 0, 0.92), 0.088, 0.088, 0.088, "MAT_Hoodie", segs=10, rings=8)
    body.sphere((0.24, 0, 0.92), 0.088, 0.088, 0.088, "MAT_Hoodie", segs=10, rings=8)
    body.tube([(-0.25, 0, 0.92), (-0.31, -0.02, 0.62)], [0.074, 0.062], 10, "MAT_Hoodie")
    body.sphere((-0.31, -0.02, 0.58), 0.065, 0.065, 0.065, "MAT_Skin", segs=10, rings=6)
    # Oversized adorable chibi head facing -Y with chibi_face.png!
    hc = Vector((0, 0, 1.30))
    rx = ry = rz = 0.26
    pole_s = body.vert(hc + Vector((0, 0, -rz)))
    pole_n = body.vert(hc + Vector((0, 0, rz)))
    rows = []
    segs, rings = 20, 12
    for i in range(1, rings):
        phi = -math.pi * 0.5 + math.pi * i / rings
        row = []
        for j in range(segs):
            th = 2 * math.pi * j / segs
            p = hc + Vector((rx * math.cos(phi) * math.cos(th), ry * math.cos(phi) * math.sin(th), rz * math.sin(phi)))
            row.append(body.vert(p))
        rows.append(row)

    def _fmat(vs):
        ay = sum(body.verts[v][1] - hc.y for v in vs) / len(vs)
        az = sum(body.verts[v][2] - hc.z for v in vs) / len(vs)
        if ay < -ry * 0.22 and -rz * 0.85 < az < rz * 0.55:
            uvs = [
                (
                    max(0.02, min(0.98, 0.5 + (body.verts[v][0] - hc.x) / (rx * 1.48))),
                    max(0.02, min(0.98, 0.5 + (body.verts[v][2] - hc.z) / (rz * 1.48))),
                )
                for v in vs
            ]
            return "MAT_Face", uvs
        return ("MAT_Hair" if az > rz * 0.22 else "MAT_Skin"), None

    for j in range(segs):
        j2 = (j + 1) % segs
        for tri in ((pole_s, rows[0][j2], rows[0][j]), (pole_n, rows[-1][j], rows[-1][j2])):
            m, u = _fmat(tri)
            body.face(tri, m, u)
    for i in range(len(rows) - 1):
        for j in range(segs):
            j2 = (j + 1) % segs
            q = (rows[i][j], rows[i][j2], rows[i + 1][j2], rows[i + 1][j])
            m, u = _fmat(q)
            body.face(q, m, u)
    # Cute cap dome seated snugly over hair
    body.sphere(hc + Vector((0, 0.02, 0.115)), 0.282, 0.282, 0.165, "MAT_Pack", segs=14, rings=8)

    # Right waving Arm part with explicit shoulder pivot at (0.25, 0, 0.92)!
    arm = pk.PbrGeo()
    shoulder = Vector((0.25, 0, 0.92))
    arm.sphere(shoulder, 0.084, 0.084, 0.084, "MAT_Hoodie", segs=10, rings=8)
    arm.tube([shoulder, shoulder + Vector((0.12, -0.04, 0.34)), shoulder + Vector((0.16, -0.06, 0.56))], [0.074, 0.066, 0.056], 10, "MAT_Hoodie")
    arm.sphere(shoulder + Vector((0.16, -0.06, 0.61)), 0.070, 0.070, 0.070, "MAT_Skin", segs=10, rings=6)
    _save([("pedestrian", body, None), ("Arm", arm, shoulder)], mats, "pedestrian", "行人")


def build_bus_stop() -> None:
    gray.reset_scene()
    mats = {
        "MAT_Metal": pk.make_pbr_mat("MAT_BusMetal", color=(0.16, 0.20, 0.28), roughness=0.30, metallic=0.82),
        "MAT_Glass": pk.make_pbr_mat("MAT_BusGlass", color=(0.24, 0.62, 0.88), roughness=0.08, metallic=0.3, alpha=0.55, coat=1.0),
        "MAT_Bench": pk.make_pbr_mat("MAT_BusBench", color=(0.56, 0.36, 0.20), roughness=0.56),
        "MAT_Ad": pk.make_pbr_mat("MAT_BusAd", albedo="neon_billboard_b.png", emission_map="neon_billboard_b_emissive.png", emission_strength=1.9, roughness=0.14, coat=0.75),
        "MAT_Neon": pk.make_pbr_mat("MAT_BusNeon", color=(0.10, 0.94, 1.0), emission=(0.06, 0.90, 1.0), emission_strength=3.8, roughness=0.1),
        "MAT_NeonPink": pk.make_pbr_mat("MAT_BusNeonPink", color=(1.0, 0.26, 0.78), emission=(1.0, 0.20, 0.74), emission_strength=3.6, roughness=0.1),
    }
    g = pk.PbrGeo()
    g.beveled_box((0, 0, 0.09), (2.4, 1.05, 0.09), "MAT_Metal", bevel=0.03)
    for sx in (-2.1, 2.1):
        g.tube([(sx, 0.82, 0.14), (sx, 0.82, 2.85)], 0.08, 10, "MAT_Metal")
        g.tube([(sx, -0.62, 0.14), (sx, -0.62, 2.68)], 0.06, 10, "MAT_Metal")
    # Sleek cantilevered roof + dual cyan/pink glowing cyber trims
    g.beveled_box((0, 0.08, 2.86), (2.48, 1.12, 0.10), "MAT_Metal", bevel=0.06)
    g.beveled_box((0, -1.04, 2.86), (2.46, 0.05, 0.05), "MAT_Neon", bevel=0.02)
    g.beveled_box((0, 1.18, 2.86), (2.46, 0.05, 0.05), "MAT_NeonPink", bevel=0.02)
    # Back glass wall + glowing double-sided cyber poster lightbox
    g.beveled_box((0.45, 0.82, 1.50), (1.45, 0.05, 1.18), "MAT_Glass", bevel=0.02)
    g.beveled_box((-1.32, 0.82, 1.50), (0.68, 0.08, 1.16), "MAT_Metal", bevel=0.03)
    g.quad((-1.92, 0.72, 0.56), (-0.72, 0.72, 0.56), (-0.72, 0.72, 2.44), (-1.92, 0.72, 2.44), "MAT_Ad", [(0, 0), (1, 0), (1, 1), (0, 1)])
    g.quad((-0.72, 0.92, 0.56), (-1.92, 0.92, 0.56), (-1.92, 0.92, 2.44), (-0.72, 0.92, 2.44), "MAT_Ad", [(0, 0), (1, 0), (1, 1), (0, 1)])
    # Timber bench & trash bin
    g.beveled_box((0.55, 0.25, 0.55), (1.15, 0.28, 0.06), "MAT_Bench", bevel=0.02)
    for sx in (-0.35, 1.45):
        g.beveled_box((sx, 0.25, 0.34), (0.06, 0.22, 0.20), "MAT_Metal", bevel=0.02)
    g.revolve_z([(0.24, 0.18), (0.28, 0.92), (0.24, 0.98)], 12, "MAT_Metal", center=(1.85, -0.15, 0), cap_top=True)
    _save([("bus_stop", g, None)], mats, "bus_stop", "公交站")


def build_billboard() -> None:
    gray.reset_scene()
    mats = {
        "MAT_Steel": pk.make_pbr_mat("MAT_BbSteel", color=(0.14, 0.17, 0.24), roughness_map="metal_rough.png", metallic=0.84),
        "MAT_Poster": pk.make_pbr_mat(
            "MAT_BbPoster",
            albedo="billboard_neon_cyber.png",
            emission_map="billboard_neon_cyber_emissive.png",
            emission_strength=2.2,
            roughness=0.14,
            coat=0.75,
        ),
        "MAT_NeonPink": pk.make_pbr_mat("MAT_BbPink", color=(1.0, 0.24, 0.78), emission=(1.0, 0.20, 0.74), emission_strength=3.6, roughness=0.1),
        "MAT_Lamp": pk.make_pbr_mat("MAT_BbLamp", color=(1.0, 0.96, 0.86), emission=(1.0, 0.92, 0.74), emission_strength=3.2, roughness=0.1),
    }
    g = pk.PbrGeo()
    for sx in (-2.4, 2.4):
        g.beveled_box((sx, 0, 0.24), (0.46, 0.46, 0.24), "MAT_Steel", bevel=0.06)
        g.tube([(sx, 0, 0.24), (sx, 0, 6.2)], 0.24, 12, "MAT_Steel")
    g.tube([(-2.4, 0, 1.8), (2.4, 0, 4.8)], 0.10, 8, "MAT_Steel")
    g.tube([(2.4, 0, 1.8), (-2.4, 0, 4.8)], 0.10, 8, "MAT_Steel")
    # Heavy frame housing + catwalk + spotlights
    g.beveled_box((0, 0, 7.6), (4.6, 0.34, 2.6), "MAT_Steel", bevel=0.10)
    g.beveled_box((0, -0.78, 4.85), (4.5, 0.42, 0.08), "MAT_Steel", bevel=0.02)
    fit = [(0, 0), (1, 0), (1, 1), (0, 1)]
    g.quad((-4.35, -0.36, 5.20), (4.35, -0.36, 5.20), (4.35, -0.36, 10.0), (-4.35, -0.36, 10.0), "MAT_Poster", fit)
    g.quad((4.35, 0.36, 5.20), (-4.35, 0.36, 5.20), (-4.35, 0.36, 10.0), (4.35, 0.36, 10.0), "MAT_Poster", fit)
    # Neon frame strips
    g.beveled_box((0, -0.36, 10.12), (4.55, 0.06, 0.06), "MAT_NeonPink", bevel=0.02)
    g.beveled_box((0, -0.36, 5.08), (4.55, 0.06, 0.06), "MAT_NeonPink", bevel=0.02)
    for sx in (-2.8, 0.0, 2.8):
        g.tube([(sx, -0.36, 10.18), (sx, -0.95, 10.42)], 0.06, 6, "MAT_Steel")
        g.sphere((sx, -0.98, 10.36), 0.14, 0.14, 0.10, "MAT_Lamp", segs=8, rings=6)
    _save([("billboard", g, None)], mats, "billboard", "广告塔")


DECOR_BUILDERS = [
    ("tree_palm", build_tree_palm),
    ("tree_pine", build_tree_pine),
    ("lamp_post", build_lamp_post),
    ("beach_umbrella", build_beach_umbrella),
    ("spectator_stand", build_spectator_stand),
    ("neon_sign", build_neon_sign),
    ("sailboat", build_sailboat),
    ("rock", build_rock),
    ("lifeguard_tower", build_lifeguard_tower),
    ("cloud", build_cloud),
    ("car", build_car),
    ("pedestrian", build_pedestrian),
    ("bus_stop", build_bus_stop),
    ("billboard", build_billboard),
]
