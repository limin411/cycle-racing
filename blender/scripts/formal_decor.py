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
            "MAT_Bark",
            albedo="bark_albedo.png",
            normal="bark_normal.png",
            roughness_map="bark_rough.png",
            normal_strength=0.9,
            uv_scale=(2.0, 4.0),
        ),
        "MAT_Frond": pk.make_pbr_mat(
            "MAT_PalmFrond",
            albedo="palm_frond.png",
            roughness=0.42,
            coat=0.25,
            double_sided=True,
        ),
        "MAT_Coconut": pk.make_pbr_mat("MAT_Coconut", color=(0.32, 0.19, 0.08), roughness=0.72),
    }
    g = pk.PbrGeo()
    # Graceful curved segmented trunk with slight flared base & rings
    trunk_pts = []
    trunk_r = []
    for i in range(10):
        t = i / 9.0
        x = math.sin(t * 1.4) * 0.65
        y = math.sin(t * 0.9) * 0.25
        z = t * 5.6
        r = 0.34 * (1.0 - 0.54 * t) + (0.10 if i == 0 else 0.0) + (0.025 if i % 2 == 0 else -0.01)
        trunk_pts.append((x, y, z))
        trunk_r.append(r)
    g.tube(trunk_pts, trunk_r, 12, "MAT_Bark", explicit_uv=True, u_repeat=1.5, v_repeat=3.0)
    top = Vector(trunk_pts[-1])

    # Cluster of coconuts
    for k in range(4):
        a = k * math.pi * 0.5 + 0.4
        g.sphere(top + Vector((math.cos(a) * 0.22, math.sin(a) * 0.22, -0.18)), 0.15, 0.15, 0.17, "MAT_Coconut", segs=10, rings=8)

    # Lush 2-tier arching palm frond crown (11 broad curved solid blades!)
    tiers = ((6, 0.0, 2.75, 0.65, 0.25), (5, 0.35, 2.25, 1.05, 0.72))
    for count, phase, length, lift, droop in tiers:
        for k in range(count):
            a = 2.0 * math.pi * k / count + phase
            ca, sa = math.cos(a), math.sin(a)
            rx, ry = -sa, ca
            prev_row = None
            for s in range(7):
                t = s / 6.0
                r = t * length
                z = top.z + lift * math.sin(t * 1.9) - (t ** 2.1) * (1.45 - droop)
                w = 0.38 * math.sin(max(0.05, t) * math.pi * 0.96) * (1.0 - 0.25 * t)
                ridge = 0.08 * (1.0 - t * 0.6)
                pl = (top.x + ca * r - rx * w, top.y + sa * r - ry * w, z - 0.06)
                pm = (top.x + ca * r, top.y + sa * r, z + ridge)
                pr = (top.x + ca * r + rx * w, top.y + sa * r + ry * w, z - 0.06)
                row = (pl, pm, pr)
                if prev_row is not None:
                    v0 = (s - 1) / 6.0
                    v1 = s / 6.0
                    g.quad(prev_row[0], prev_row[1], row[1], row[0], "MAT_Frond", [(0.0, v0), (0.5, v0), (0.5, v1), (0.0, v1)])
                    g.quad(prev_row[1], prev_row[2], row[2], row[1], "MAT_Frond", [(0.5, v0), (1.0, v0), (1.0, v1), (0.5, v1)])
                prev_row = row
    _save([("tree_palm", g, None)], mats, "tree_palm", "棕榈树")


def build_tree_pine() -> None:
    gray.reset_scene()
    mats = {
        "MAT_Bark": pk.make_pbr_mat("MAT_Bark", albedo="bark_albedo.png", normal="bark_normal.png", roughness_map="bark_rough.png"),
        "MAT_Pine": pk.make_pbr_mat("MAT_Pine", albedo="pine_foliage.png", roughness=0.68, coat=0.1),
    }
    g = pk.PbrGeo()
    g.revolve_z([(0.40, 0.0), (0.28, 0.45), (0.22, 1.4), (0.14, 4.2)], 12, "MAT_Bark", cap_bottom=True, cap_top=True, explicit_uv=True)
    # 5 plump scalloped drooping bough tiers
    tiers = [
        (0.95, 2.05, 1.75),
        (1.90, 1.72, 1.55),
        (2.75, 1.38, 1.38),
        (3.52, 1.02, 1.20),
        (4.18, 0.66, 1.05),
    ]
    for z0, r0, h in tiers:
        segs = 14
        rings = []
        for k, (frac_z, frac_r, wob) in enumerate(((0.0, 1.0, 0.14), (0.35, 0.72, 0.08), (0.72, 0.36, 0.04), (1.0, 0.04, 0.0))):
            row = []
            for s in range(segs):
                a = 2.0 * math.pi * s / segs
                rr = r0 * frac_r * (1.0 + wob * (1.0 if s % 2 == 0 else -0.65))
                zz = z0 + h * frac_z - (0.16 if (k == 0 and s % 2 == 0) else 0.0)
                row.append((math.cos(a) * rr, math.sin(a) * rr, zz))
            rings.append(row)
        g.loft_rings(rings, "MAT_Pine", cap_start=True, cap_end=True, explicit_uv=True)
    _save([("tree_pine", g, None)], mats, "tree_pine", "松树")


def build_lamp_post() -> None:
    gray.reset_scene()
    mats = {
        "MAT_Metal": pk.make_pbr_mat("MAT_Metal", color=(0.14, 0.18, 0.24), roughness_map="metal_rough.png", metallic=0.82),
        "MAT_Trim": pk.make_pbr_mat("MAT_Trim", color=(0.82, 0.86, 0.92), roughness=0.28, metallic=0.86),
        "MAT_Glow": pk.make_pbr_mat(
            "MAT_LampGlow",
            color=(1.0, 0.94, 0.76),
            emission=(1.0, 0.86, 0.56),
            emission_strength=3.4,
            roughness=0.14,
        ),
    }
    g = pk.PbrGeo()
    g.revolve_z([(0.30, 0.0), (0.28, 0.18), (0.18, 0.42), (0.12, 1.05), (0.14, 1.12), (0.10, 1.25), (0.075, 4.9)], 16, "MAT_Metal", cap_bottom=True, cap_top=True)
    # Decorative collars
    g.revolve_z([(0.12, 1.06), (0.15, 1.12), (0.12, 1.18)], 14, "MAT_Trim")
    g.revolve_z([(0.09, 4.42), (0.11, 4.48), (0.09, 4.54)], 14, "MAT_Trim")
    # Graceful curved swan-neck arm + lantern shade + glowing diffuser
    arm = [(0.0, 0.0, 4.82), (0.0, -0.18, 5.26), (0.0, -0.62, 5.42), (0.0, -1.04, 5.28)]
    g.tube(arm, [0.068, 0.056, 0.050, 0.044], 10, "MAT_Metal")
    g.revolve_z([(0.06, 5.30), (0.34, 5.14), (0.36, 5.06), (0.12, 5.04)], 18, "MAT_Metal", center=(0.0, -1.04, 0.0), cap_top=True)
    g.sphere((0.0, -1.04, 5.00), 0.24, 0.24, 0.14, "MAT_Glow", segs=16, rings=10)
    _save([("lamp_post", g, None)], mats, "lamp_post", "路灯")


def build_beach_umbrella() -> None:
    gray.reset_scene()
    mats = {
        "MAT_Umbrella": pk.make_pbr_mat("MAT_Umbrella", albedo="umbrella_stripes.png", roughness=0.72, double_sided=True),
        "MAT_Wood": pk.make_pbr_mat("MAT_Wood", albedo="wood_albedo.png", normal="wood_normal.png", roughness_map="wood_rough.png"),
        "MAT_SandBase": pk.make_pbr_mat("MAT_SandBase", color=(0.94, 0.88, 0.72), roughness=0.80),
        "MAT_Towel": pk.make_pbr_mat("MAT_Towel", albedo="awning_teal.png", roughness=0.82),
        "MAT_Ball": pk.make_pbr_mat("MAT_Ball", albedo="umbrella_stripes.png", roughness=0.22, coat=0.7),
        "MAT_Finial": pk.make_pbr_mat("MAT_Finial", color=(1.0, 0.82, 0.20), roughness=0.22, metallic=0.75),
    }
    g = pk.PbrGeo()
    g.revolve_z([(0.34, 0.0), (0.30, 0.08), (0.14, 0.12)], 16, "MAT_SandBase", cap_bottom=True)
    g.tube([(0, 0, 0.08), (0.08, 0.02, 2.55)], 0.048, 12, "MAT_Wood")
    # Lush scalloped 16-segment striped canopy with gentle droop
    cx, cy, cz = 0.08, 0.02, 2.55
    segs = 16
    rings = []
    for k, (r, dz) in enumerate(((0.03, 0.08), (0.65, -0.06), (1.28, -0.34), (1.68, -0.66), (1.72, -0.82))):
        row = []
        for s in range(segs):
            a = 2.0 * math.pi * s / segs
            scallop = -0.06 * (s % 2) if k == 4 else 0.0
            row.append((cx + math.cos(a) * r, cy + math.sin(a) * r, cz + dz + scallop))
        rings.append(row)
    g.loft_rings(rings, "MAT_Umbrella", explicit_uv=True, u_repeat=1.0, v_repeat=1.0)
    g.sphere((cx, cy, cz + 0.14), 0.09, 0.09, 0.11, "MAT_Finial", segs=12, rings=8)
    # Beach towel & glossy striped beach ball beside umbrella
    g.beveled_box((-0.78, -0.45, 0.028), (0.48, 0.86, 0.028), "MAT_Towel", bevel=0.014, rot_z=0.18, uv_scale=0.6)
    g.sphere((0.72, -0.58, 0.22), 0.22, 0.22, 0.22, "MAT_Ball", segs=16, rings=10)
    _save([("beach_umbrella", g, None)], mats, "beach_umbrella", "沙滩遮阳伞")


def build_spectator_stand() -> None:
    """Open, bright stylized stadium bleacher (crowd faces -Y toward the road)."""
    gray.reset_scene()
    mats = {
        "MAT_Concrete": pk.make_pbr_mat("MAT_Concrete", albedo="concrete_albedo.png", normal="concrete_normal.png", roughness_map="concrete_rough.png"),
        "MAT_StepTrim": pk.make_pbr_mat("MAT_StepTrim", color=(0.95, 0.96, 0.98), roughness=0.45),
        "MAT_Frame": pk.make_pbr_mat("MAT_Frame", color=(0.24, 0.36, 0.62), roughness=0.36, metallic=0.45),
        "MAT_Rail": pk.make_pbr_mat("MAT_Rail", color=(0.86, 0.90, 0.96), roughness=0.28, metallic=0.65),
        "MAT_Canopy": pk.make_pbr_mat("MAT_Canopy", albedo="awning_coral.png", roughness=0.58, double_sided=True),
        "MAT_Bench": pk.make_pbr_mat("MAT_Bench", albedo="wood_albedo.png", normal="wood_normal.png", roughness=0.62),
        "MAT_Skin": pk.make_pbr_mat("MAT_Skin", color=(1.0, 0.78, 0.62), roughness=0.52),
        "MAT_Hair": pk.make_pbr_mat("MAT_StandHair", color=(0.26, 0.14, 0.08), roughness=0.55),
        "MAT_S1": pk.make_pbr_mat("MAT_S1", color=(0.98, 0.34, 0.42), roughness=0.58),
        "MAT_S2": pk.make_pbr_mat("MAT_S2", color=(0.18, 0.78, 0.98), roughness=0.58),
        "MAT_S3": pk.make_pbr_mat("MAT_S3", color=(1.0, 0.80, 0.16), roughness=0.55),
        "MAT_S4": pk.make_pbr_mat("MAT_S4", color=(0.28, 0.88, 0.56), roughness=0.58),
    }
    g = pk.PbrGeo()
    # Stepped bright concrete risers + crisp white nosing + timber benches
    for i in range(4):
        y = -1.2 + i * 0.82
        h = 0.48 + i * 0.50
        g.beveled_box((0, y, h * 0.5), (3.8, 0.44, h * 0.5), "MAT_Concrete", bevel=0.04)
        g.beveled_box((0, y - 0.42, h - 0.03), (3.81, 0.04, 0.045), "MAT_StepTrim", bevel=0.01)
        g.beveled_box((0, y - 0.14, h + 0.08), (3.65, 0.18, 0.05), "MAT_Bench", bevel=0.015)

    # Low front curb barrier + airy rear open safety railing (keeps background visible!)
    g.beveled_box((0, -1.66, 0.42), (3.84, 0.06, 0.42), "MAT_Frame", bevel=0.02)
    g.beveled_box((0, -1.66, 0.88), (3.86, 0.07, 0.06), "MAT_S3", bevel=0.015)
    for sx in (-3.6, -1.2, 1.2, 3.6):
        g.tube([(sx, 1.62, 1.98), (sx, 1.62, 2.95)], 0.045, 8, "MAT_Rail")
    for rz in (2.35, 2.86):
        g.tube([(-3.75, 1.62, rz), (3.75, 1.62, rz)], 0.04, 8, "MAT_Rail")
    # Side guardrails
    for sx in (-3.75, 3.75):
        g.tube([(sx, -1.62, 0.90), (sx, 1.62, 2.86)], 0.045, 8, "MAT_Rail")

    # Slender steel canopy columns & roof rafters
    for sx in (-3.6, 0.0, 3.6):
        g.tube([(sx, -1.55, 0.0), (sx, -1.55, 4.02)], 0.085, 10, "MAT_Frame")
        g.tube([(sx, 1.62, 0.0), (sx, 1.62, 4.58)], 0.085, 10, "MAT_Frame")
        g.tube([(sx, -1.95, 4.00), (sx, 1.85, 4.58)], 0.055, 8, "MAT_Rail")

    # Real thick sloped striped awning roof (visible cleanly from BOTH below & above!)
    roof_verts = [
        (-4.15, -2.05, 4.02), (4.15, -2.05, 4.02), (4.15, 1.92, 4.62), (-4.15, 1.92, 4.62),  # bottom
        (-4.15, -2.05, 4.18), (4.15, -2.05, 4.18), (4.15, 1.92, 4.78), (-4.15, 1.92, 4.78),  # top
    ]
    fit = [(0, 0), (1, 0), (1, 1), (0, 1)]
    g.quad(roof_verts[4], roof_verts[5], roof_verts[6], roof_verts[7], "MAT_Canopy", fit)
    g.quad(roof_verts[3], roof_verts[2], roof_verts[1], roof_verts[0], "MAT_Canopy", fit)
    g.quad(roof_verts[0], roof_verts[1], roof_verts[5], roof_verts[4], "MAT_S3", fit)
    g.quad(roof_verts[2], roof_verts[3], roof_verts[7], roof_verts[6], "MAT_S3", fit)
    g.quad(roof_verts[3], roof_verts[0], roof_verts[4], roof_verts[7], "MAT_Canopy", fit)
    g.quad(roof_verts[1], roof_verts[2], roof_verts[6], roof_verts[5], "MAT_Canopy", fit)
    # Festive front valance strip & solid pennant bunting along roof edge
    g.beveled_box((0, -2.05, 3.92), (4.12, 0.05, 0.14), "MAT_S3", bevel=0.02)
    for fi in range(7):
        fx = -3.0 + fi * 1.0
        fm = "MAT_S1" if fi % 2 == 0 else "MAT_S2"
        g.prism_y((fx - 0.34, fx + 0.34), (3.80, 3.42), -2.08, -2.02, fm) if hasattr(g, "prism_y") else g.beveled_box((fx, -2.05, 3.63), (0.28, 0.025, 0.17), fm, bevel=0.015)
    for sx in (-3.6, 3.6):
        g.tube([(sx, 1.62, 4.72), (sx, 1.62, 5.85)], 0.04, 6, "MAT_Rail")
        g.beveled_box((sx + 0.36 * (1 if sx > 0 else -1), 1.62, 5.62), (0.36, 0.025, 0.20), "MAT_S1", bevel=0.015)

    # Cute cheering chibi crowd with caps/hair & raised arms/flags facing -Y!
    shirt_mats = ("MAT_S1", "MAT_S2", "MAT_S3", "MAT_S4")
    for idx, (cx, tier, up_arms) in enumerate((
        (-2.8, 0, True), (-1.4, 0, False), (0.2, 0, True), (1.8, 0, True), (3.0, 0, False),
        (-2.2, 1, True), (-0.7, 1, False), (0.9, 1, True), (2.4, 1, False),
        (-2.9, 2, False), (-1.2, 2, True), (0.5, 2, True), (2.0, 2, True),
    )):
        y = -1.2 + tier * 0.82 - 0.12
        z = 0.50 + tier * 0.50
        sm = shirt_mats[idx % len(shirt_mats)]
        cap_m = shirt_mats[(idx + 2) % len(shirt_mats)] if idx % 2 == 0 else "MAT_Hair"
        g.sphere((cx, y, z + 0.42), 0.22, 0.18, 0.26, sm, segs=10, rings=7)
        g.sphere((cx, y, z + 0.84), 0.22, 0.20, 0.20, "MAT_Skin", segs=10, rings=7)
        g.sphere((cx, y + 0.03, z + 0.94), 0.23, 0.22, 0.13, cap_m, segs=10, rings=6)
        if up_arms:
            for sx in (-1, 1):
                g.tube([(cx + sx * 0.20, y, z + 0.54), (cx + sx * 0.34, y - 0.08, z + 0.96)], 0.062, 6, sm)
            if idx % 3 == 0:
                g.tube([(cx + 0.34, y - 0.08, z + 0.92), (cx + 0.40, y - 0.12, z + 1.48)], 0.02, 5, "MAT_Rail")
                g.beveled_box((cx + 0.54, y - 0.12, z + 1.38), (0.16, 0.015, 0.11), "MAT_S3", bevel=0.005)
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


def build_sailboat() -> None:
    gray.reset_scene()
    mats = {
        "MAT_Hull": pk.make_pbr_mat("MAT_Hull", color=(0.98, 0.98, 1.0), roughness=0.16, coat=0.90),
        "MAT_Stripe": pk.make_pbr_mat("MAT_Stripe", color=(0.98, 0.34, 0.24), roughness=0.22, coat=0.6),
        "MAT_Deck": pk.make_pbr_mat("MAT_Deck", albedo="wood_albedo.png", normal="wood_normal.png", roughness_map="wood_rough.png"),
        "MAT_Mast": pk.make_pbr_mat("MAT_Mast", color=(0.82, 0.85, 0.90), roughness=0.24, metallic=0.82),
        "MAT_Sail": pk.make_pbr_mat("MAT_Sail", albedo="sail_stripes.png", roughness=0.68, double_sided=True),
        "MAT_Jib": pk.make_pbr_mat("MAT_Jib", color=(1.0, 0.56, 0.22), roughness=0.66, double_sided=True),
        "MAT_CabinGlass": pk.make_pbr_mat("MAT_CabinGlass", color=(0.08, 0.24, 0.38), roughness=0.08, metallic=0.5, coat=1.0),
    }
    g = pk.PbrGeo()
    # Sculpted curved yacht hull
    y_stations = [(-2.9, 0.14, 0.35), (-1.8, 0.98, 0.0), (0.0, 1.25, -0.05), (1.7, 1.02, 0.0), (2.7, 0.65, 0.15)]
    rings = []
    for y, w, kb in y_stations:
        rings.append([
            (0.0, y, kb),
            (w * 0.68, y, kb + 0.24),
            (w, y, 0.78),
            (w * 0.92, y, 0.98),
            (-w * 0.92, y, 0.98),
            (-w, y, 0.78),
            (-w * 0.68, y, kb + 0.24),
        ])
    g.loft_rings(rings, "MAT_Hull", cap_start=True, cap_end=True)
    # Teak deck + coral waterline accent
    g.beveled_box((0, 0.0, 0.98), (0.85, 2.05, 0.05), "MAT_Deck", bevel=0.03)
    g.beveled_box((0, -0.1, 1.26), (0.64, 0.95, 0.24), "MAT_Hull", bevel=0.08)
    g.beveled_box((0, -0.22, 1.32), (0.67, 0.58, 0.12), "MAT_CabinGlass", bevel=0.02)
    g.tube([(-1.02, -1.6, 0.68), (-1.28, 0.0, 0.66), (-0.98, 1.8, 0.68)], 0.06, 8, "MAT_Stripe")
    g.tube([(1.02, -1.6, 0.68), (1.28, 0.0, 0.66), (0.98, 1.8, 0.68)], 0.06, 8, "MAT_Stripe")

    # Tall mast + boom + billowing textured main & jib sails
    g.tube([(0, -0.15, 1.0), (0, -0.15, 7.6)], [0.09, 0.05], 10, "MAT_Mast")
    g.tube([(0, -0.15, 1.95), (0, 2.45, 1.95)], 0.055, 8, "MAT_Mast")
    # Billowing main sail
    g.tri((0.02, -0.10, 2.02), (0.48, 1.15, 2.02), (0.02, -0.08, 7.25), "MAT_Sail", [(0, 0), (0.5, 0), (0, 1)])
    g.tri((0.48, 1.15, 2.02), (0.04, 2.38, 2.02), (0.02, -0.08, 7.25), "MAT_Sail", [(0.5, 0), (1, 0), (0, 1)])
    # Billowing jib sail
    g.tri((-0.02, -2.75, 1.18), (-0.36, -1.35, 1.55), (-0.02, -0.22, 6.45), "MAT_Jib")
    g.tri((-0.36, -1.35, 1.55), (-0.02, -0.24, 1.75), (-0.02, -0.22, 6.45), "MAT_Jib")
    # Masthead pennant
    g.tri((0, -0.15, 7.65), (0, 0.55, 7.52), (0, -0.15, 7.35), "MAT_Stripe")
    _save([("sailboat", g, None)], mats, "sailboat", "帆船")


def build_rock() -> None:
    gray.reset_scene()
    mats = {
        "MAT_Rock": pk.make_pbr_mat(
            "MAT_Rock",
            albedo="rock_albedo.png",
            normal="rock_normal.png",
            roughness_map="rock_rough.png",
            normal_strength=1.0,
            uv_scale=(0.6, 0.6),
        ),
        "MAT_Moss": pk.make_pbr_mat("MAT_Moss", albedo="grass_albedo.png", normal="grass_normal.png", roughness=0.82),
    }
    g = pk.PbrGeo()
    # Sculpted stratified boulder cluster with organic faceted lumps + pebbles
    g.sphere((0.0, 0.0, 0.65), 1.35, 1.05, 0.92, "MAT_Rock", segs=12, rings=8)
    g.sphere((-0.85, 0.45, 0.42), 0.72, 0.68, 0.55, "MAT_Rock", segs=10, rings=7)
    g.sphere((0.92, -0.35, 0.36), 0.62, 0.56, 0.46, "MAT_Rock", segs=10, rings=6)
    g.sphere((-0.25, -0.12, 1.28), 0.78, 0.62, 0.24, "MAT_Moss", segs=10, rings=5)
    for px, py, pr in ((1.35, 0.52, 0.20), (-1.42, -0.45, 0.24), (0.35, -1.05, 0.18), (-0.45, 1.12, 0.16)):
        g.sphere((px, py, pr * 0.65), pr * 1.1, pr, pr * 0.7, "MAT_Rock", segs=8, rings=5)
    _save([("rock", g, None)], mats, "rock", "礁石")


def build_lifeguard_tower() -> None:
    gray.reset_scene()
    mats = {
        "MAT_Wood": pk.make_pbr_mat("MAT_Wood", albedo="wood_albedo.png", normal="wood_normal.png", roughness_map="wood_rough.png"),
        "MAT_Wall": pk.make_pbr_mat("MAT_Wall", albedo="plaster_cream_albedo.png", normal="plaster_normal.png", roughness=0.68),
        "MAT_Coral": pk.make_pbr_mat("MAT_Coral", color=(0.96, 0.34, 0.28), roughness=0.45),
        "MAT_Roof": pk.make_pbr_mat("MAT_Roof", albedo="roof_albedo.png", normal="roof_normal.png", roughness_map="roof_rough.png"),
        "MAT_Glass": pk.make_pbr_mat("MAT_Glass", color=(0.10, 0.24, 0.38), roughness=0.08, metallic=0.45, coat=1.0),
        "MAT_White": pk.make_pbr_mat("MAT_White", color=(0.98, 0.98, 1.0), roughness=0.32),
        "MAT_Board": pk.make_pbr_mat("MAT_Board", color=(1.0, 0.80, 0.14), roughness=0.22, coat=0.8),
    }
    g = pk.PbrGeo()
    # Stilts + X braces
    for sx in (-1.0, 1.0):
        for sy in (-1.0, 1.0):
            g.tube([(sx * 1.32, sy * 1.32, 0.0), (sx * 1.02, sy * 1.02, 2.75)], 0.11, 8, "MAT_Wood")
    for sy in (-1.18, 1.18):
        g.tube([(-1.25, sy, 0.4), (1.02, sy, 2.5)], 0.06, 6, "MAT_Wood")
        g.tube([(1.25, sy, 0.4), (-1.02, sy, 2.5)], 0.06, 6, "MAT_Wood")
    # Deck + safety railing
    g.beveled_box((0, 0, 2.82), (1.65, 1.65, 0.12), "MAT_Wood", bevel=0.04)
    for sx, sy in ((-1.55, -1.55), (1.55, -1.55), (1.55, 1.55), (-1.55, 1.55)):
        g.tube([(sx, sy, 2.9), (sx, sy, 3.8)], 0.055, 6, "MAT_White")
    for h in (3.35, 3.78):
        g.tube([(-1.55, -1.55, h), (1.55, -1.55, h), (1.55, 1.55, h), (-1.55, 1.55, h)], 0.045, 6, "MAT_White", closed=True)
    # Ladder / stairs facing -Y
    for sx in (-0.42, 0.42):
        g.tube([(sx, -2.55, 0.0), (sx, -1.55, 2.8)], 0.065, 6, "MAT_Wood")
    for i in range(8):
        t = (i + 0.5) / 8.0
        g.beveled_box((0, -2.55 + t * 1.0, t * 2.8), (0.42, 0.12, 0.04), "MAT_Wood", bevel=0.01)
    # Cabin + coral stripe + panoramic glass windows
    g.beveled_box((0, 0.12, 4.10), (1.16, 1.12, 1.18), "MAT_Wall", bevel=0.05)
    g.beveled_box((0, 0.12, 3.38), (1.20, 1.16, 0.16), "MAT_Coral", bevel=0.02)
    g.beveled_box((0, 0.12, 4.25), (1.20, 0.88, 0.48), "MAT_Glass", bevel=0.02)
    g.beveled_box((0, -0.96, 4.25), (0.86, 0.08, 0.48), "MAT_Glass", bevel=0.02)
    # Terracotta hip roof + red pennant
    g.revolve_z([(2.35, 5.20), (1.20, 5.82), (0.04, 6.26)], 4, "MAT_Roof", center=(0, 0.12, 0), cap_bottom=True)
    g.tube([(0, 0.12, 6.2), (0, 0.12, 7.15)], 0.04, 6, "MAT_White")
    g.tri((0, 0.12, 7.12), (0, 0.72, 6.95), (0, 0.12, 6.76), "MAT_Coral")
    # Surfboard leaning & lifebuoy ring!
    g.sphere((-0.82, -1.55, 1.32), 0.24, 0.06, 1.25, "MAT_Board", segs=12, rings=8)
    lring = [(1.12 + math.cos(2 * math.pi * i / 12) * 0.26, -1.58, 3.45 + math.sin(2 * math.pi * i / 12) * 0.26) for i in range(12)]
    g.tube(lring, 0.07, 8, "MAT_Coral", closed=True)
    _save([("lifeguard_tower", g, None)], mats, "lifeguard_tower", "救生塔")


def build_cloud() -> None:
    gray.reset_scene()
    mats = {
        "MAT_Cloud": pk.make_pbr_mat(
            "MAT_Cloud",
            color=(0.98, 0.99, 1.0),
            emission=(0.82, 0.90, 1.0),
            emission_strength=0.35,
            roughness=0.92,
        ),
    }
    g = pk.PbrGeo()
    puffs = [
        (0.0, 0.0, 0.45, 2.55, 1.65, 1.45),
        (-2.2, 0.15, -0.05, 1.85, 1.40, 1.12),
        (2.1, -0.1, 0.05, 1.95, 1.45, 1.18),
        (-3.6, 0.05, -0.35, 1.25, 1.10, 0.82),
        (3.5, 0.18, -0.32, 1.32, 1.12, 0.85),
        (-1.1, -0.25, 0.72, 1.50, 1.25, 1.05),
        (1.05, 0.25, 0.65, 1.45, 1.20, 0.98),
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
        "MAT_Metal": pk.make_pbr_mat("MAT_BusMetal", color=(0.18, 0.22, 0.30), roughness_map="metal_rough.png", metallic=0.82),
        "MAT_Glass": pk.make_pbr_mat("MAT_BusGlass", color=(0.24, 0.62, 0.88), roughness=0.08, metallic=0.3, alpha=0.55, coat=1.0),
        "MAT_Bench": pk.make_pbr_mat("MAT_BusBench", albedo="wood_albedo.png", normal="wood_normal.png", roughness=0.6),
        "MAT_Ad": pk.make_pbr_mat("MAT_BusAd", albedo="billboard_neon_cyber.png", emission_map="billboard_neon_cyber_emissive.png", emission_strength=1.8, roughness=0.14),
        "MAT_Neon": pk.make_pbr_mat("MAT_BusNeon", color=(0.10, 0.94, 1.0), emission=(0.06, 0.90, 1.0), emission_strength=3.8, roughness=0.1),
    }
    g = pk.PbrGeo()
    g.beveled_box((0, 0, 0.09), (2.4, 1.05, 0.09), "MAT_Metal", bevel=0.03)
    for sx in (-2.1, 2.1):
        g.tube([(sx, 0.82, 0.14), (sx, 0.82, 2.85)], 0.08, 10, "MAT_Metal")
        g.tube([(sx, -0.62, 0.14), (sx, -0.62, 2.68)], 0.06, 10, "MAT_Metal")
    # Curved roof + glowing front trim
    g.beveled_box((0, 0.08, 2.86), (2.48, 1.12, 0.10), "MAT_Metal", bevel=0.06)
    g.beveled_box((0, -1.04, 2.86), (2.46, 0.05, 0.05), "MAT_Neon", bevel=0.02)
    # Back glass wall + glowing ad poster lightbox
    g.beveled_box((0.45, 0.82, 1.50), (1.45, 0.05, 1.18), "MAT_Glass", bevel=0.02)
    g.beveled_box((-1.32, 0.82, 1.50), (0.68, 0.08, 1.16), "MAT_Metal", bevel=0.03)
    g.quad((-1.92, 0.72, 0.56), (-0.72, 0.72, 0.56), (-0.72, 0.72, 2.44), (-1.92, 0.72, 2.44), "MAT_Ad", [(0, 0), (1, 0), (1, 1), (0, 1)])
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
