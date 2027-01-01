#!/usr/bin/env python3
"""Stylized-PBR gameplay items & chibi-fitted party hats.

Origins:
  * ``item_box`` -> centered on bounding box (floats & spins in-game)
  * ``item_banana`` / ``item_cone`` -> bottom-centered at Z = 0
  * ``hat_*`` -> sized for the oversized ~0.40 m wide chibi helmet,
    mounted with rim at Z = 0 around helmet axis (front = -Y).
"""

from __future__ import annotations

import math
import sys
from pathlib import Path

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from mathutils import Vector  # noqa: E402

import create_graybox_samples as gray  # noqa: E402
import pbr_kit as pk  # noqa: E402

PROPS_DIR = Path(__file__).resolve().parents[2] / "blender" / "props"


def _save_pbr_prop(parts, mats_fn, prop_id: str, display_name: str, mode: str = "bottom") -> None:
    scene = gray.reset_scene()
    scene["display_name"] = display_name
    mats = mats_fn()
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


def build_item_box() -> None:
    """Mario-Kart style iridescent beveled `?` mystery cube."""
    def mats():
        return {
            "MAT_BoxPanel": pk.make_pbr_mat(
                "MAT_BoxPanel",
                albedo="mystery_box_panel.png",
                emission_map="mystery_box_panel.png",
                emission_strength=1.15,
                roughness=0.14,
                metallic=0.15,
                coat=0.95,
                coat_roughness=0.05,
            ),
            "MAT_BoxGold": pk.make_pbr_mat(
                "MAT_BoxGold",
                color=(1.0, 0.78, 0.14),
                roughness=0.18,
                metallic=0.90,
                coat=0.6,
            ),
            "MAT_BoxCorner": pk.make_pbr_mat(
                "MAT_BoxCorner",
                color=(1.0, 0.36, 0.62),
                emission=(1.0, 0.32, 0.60),
                emission_strength=1.0,
                roughness=0.18,
                coat=0.8,
            ),
        }
    g = pk.PbrGeo()
    s = 0.36
    # Slightly inset panel box with exact 0..1 UVs per face
    fit = [(0.0, 0.0), (1.0, 0.0), (1.0, 1.0), (0.0, 1.0)]
    c = s * 0.94
    g.quad((-c, -c, -c), (c, -c, -c), (c, -c, c), (-c, -c, c), "MAT_BoxPanel", fit)
    g.quad((c, c, -c), (-c, c, -c), (-c, c, c), (c, c, c), "MAT_BoxPanel", fit)
    g.quad((-c, c, -c), (-c, -c, -c), (-c, -c, c), (-c, c, c), "MAT_BoxPanel", fit)
    g.quad((c, -c, -c), (c, c, -c), (c, c, c), (c, -c, c), "MAT_BoxPanel", fit)
    g.quad((-c, -c, c), (c, -c, c), (c, c, c), (-c, c, c), "MAT_BoxPanel", fit)
    g.quad((-c, c, -c), (c, c, -c), (c, -c, -c), (-c, -c, -c), "MAT_BoxPanel", fit)

    # Chunky rounded gold frame edges + glowing corner bumpers
    e = s * 0.95
    for sx in (-1.0, 1.0):
        for sy in (-1.0, 1.0):
            g.tube([(sx * e, sy * e, -e), (sx * e, sy * e, e)], 0.040, 10, "MAT_BoxGold")
            g.tube([(sx * e, -e, sy * e), (sx * e, e, sy * e)], 0.040, 10, "MAT_BoxGold")
            g.tube([(-e, sx * e, sy * e), (e, sx * e, sy * e)], 0.040, 10, "MAT_BoxGold")
    for sx in (-1.0, 1.0):
        for sy in (-1.0, 1.0):
            for sz in (-1.0, 1.0):
                g.sphere((sx * e, sy * e, sz * e), 0.068, 0.068, 0.068, "MAT_BoxCorner", segs=12, rings=8)

    _save_pbr_prop([("item_box", g, None)], mats, "item_box", "道具箱", mode="center")


def build_item_banana() -> None:
    """Juicy glossy 4-petal stylized banana peel."""
    def mats():
        return {
            "MAT_BananaSkin": pk.make_pbr_mat(
                "MAT_BananaSkin",
                albedo="banana_peel.png",
                roughness=0.28,
                coat=0.72,
                coat_roughness=0.14,
            ),
            "MAT_BananaInner": pk.make_pbr_mat(
                "MAT_BananaInner",
                color=(0.98, 0.94, 0.78),
                roughness=0.52,
            ),
            "MAT_BananaStem": pk.make_pbr_mat(
                "MAT_BananaStem",
                color=(0.24, 0.14, 0.06),
                roughness=0.76,
            ),
        }
    g = pk.PbrGeo()
    # Center plump collar & stem
    g.revolve_z(
        [(0.11, 0.02), (0.125, 0.10), (0.10, 0.22), (0.048, 0.30)],
        16,
        "MAT_BananaSkin",
        cap_bottom=True,
        cap_top=True,
        explicit_uv=True,
    )
    g.tube([(0, 0, 0.28), (0.015, 0.01, 0.39), (0.03, 0.02, 0.43)], [0.038, 0.030, 0.026], 10, "MAT_BananaStem")

    # 4 gracefully curling plump petals resting cleanly on Z=0
    for k in range(4):
        ang = k * (math.pi * 0.5) + 0.35
        ca, sa = math.cos(ang), math.sin(ang)
        pts = []
        rads = []
        for s in range(9):
            t = s / 8.0
            r = 0.07 + t * 0.46
            # Arch out, kiss ground, curl tip up playfully!
            z = 0.24 * (1 - t) ** 1.7 + 0.055 * (max(0.0, t - 0.55) / 0.45) ** 2 + 0.028
            pts.append((ca * r, sa * r, z))
            rads.append(0.072 * (1.0 - 0.58 * t) + 0.016)
        g.tube(pts, rads, 10, "MAT_BananaSkin", explicit_uv=True)
        # Brown fibrous tip!
        tip = pts[-1]
        g.sphere((tip[0] + ca * 0.015, tip[1] + sa * 0.015, tip[2] + 0.012), 0.030, 0.030, 0.026, "MAT_BananaStem", segs=8, rings=6)
        # Cream inner flesh ridge hugging top of each petal
        in_pts = [(p[0] * 0.96, p[1] * 0.96, p[2] + 0.026 * (1 - i / 10.0)) for i, p in enumerate(pts[:-1])]
        g.tube(in_pts, [r * 0.55 for r in rads[:-1]], 8, "MAT_BananaInner")

    _save_pbr_prop([("item_banana", g, None)], mats, "item_banana", "香蕉皮", mode="bottom")


def build_item_cone() -> None:
    """Glossy orange safety cone with dual retro-reflective white bands."""
    def mats():
        return {
            "MAT_ConeBody": pk.make_pbr_mat(
                "MAT_ConeBody",
                albedo="cone_body.png",
                roughness=0.28,
                coat=0.68,
                coat_roughness=0.14,
                emission=(0.24, 0.06, 0.01),
                emission_strength=0.35,
            ),
            "MAT_ConeBase": pk.make_pbr_mat(
                "MAT_ConeBase",
                color=(0.08, 0.09, 0.11),
                roughness=0.80,
            ),
        }
    g = pk.PbrGeo()
    g.beveled_box((0, 0, 0.04), (0.24, 0.24, 0.04), "MAT_ConeBase", bevel=0.025)
    g.revolve_z(
        [(0.185, 0.075), (0.145, 0.26), (0.105, 0.45), (0.062, 0.65), (0.048, 0.72), (0.030, 0.73)],
        24,
        "MAT_ConeBody",
        cap_bottom=True,
        cap_top=True,
        explicit_uv=True,
    )
    _save_pbr_prop([("item_cone", g, None)], mats, "item_cone", "雪糕筒", mode="bottom")


# ---------------------------------------------------------------------------
# Refined party hats fitted snugly onto the oversized chibi helmet (~0.40 m)
# ---------------------------------------------------------------------------


def _save_hat(g: pk.PbrGeo, mats_fn, prop_id: str, display_name: str) -> None:
    scene = gray.reset_scene()
    scene["display_name"] = display_name
    mats = mats_fn()
    # Compute world center to satisfy validator bbox rule while keeping local origin near helmet axis!
    xs = [v[0] for v in g.verts]
    ys = [v[1] for v in g.verts]
    zs = [v[2] for v in g.verts]
    dx = -(min(xs) + max(xs)) * 0.5
    dy = -(min(ys) + max(ys)) * 0.5
    dz = -min(zs)
    geo_shifted = pk.PbrGeo()
    geo_shifted.verts = [(x + dx, y + dy, z + dz) for x, y, z in g.verts]
    geo_shifted.faces = list(g.faces)
    geo_shifted.to_object(prop_id, mats)
    gray.save_blend(PROPS_DIR / f"{prop_id}.blend")


def build_hat_crown() -> None:
    """Cute refined petite royal gold crown with faceted glowing jewels & velvet cushion."""
    def mats():
        return {
            "MAT_Gold": pk.make_pbr_mat("MAT_Gold", color=(1.0, 0.76, 0.14), roughness=0.14, metallic=0.94, coat=0.5),
            "MAT_Velvet": pk.make_pbr_mat("MAT_Velvet", color=(0.82, 0.10, 0.22), roughness=0.80),
            "MAT_Pearl": pk.make_pbr_mat("MAT_Pearl", color=(1.0, 0.96, 0.92), roughness=0.12, coat=0.9),
            "MAT_Ruby": pk.make_pbr_mat("MAT_Ruby", color=(1.0, 0.16, 0.30), emission=(1.0, 0.14, 0.28), emission_strength=0.9, roughness=0.08, coat=1.0),
            "MAT_CyanGem": pk.make_pbr_mat("MAT_CyanGem", color=(0.14, 0.88, 1.0), emission=(0.10, 0.84, 1.0), emission_strength=0.9, roughness=0.08, coat=1.0),
        }
    g = pk.PbrGeo()
    # Petite balanced crown band (fits neatly on top of chibi helmet without overshadowing!)
    r0, r1 = 0.125, 0.148
    g.revolve_z([(r0 * 0.92, 0.0), (r0, 0.02), (r0 * 1.05, 0.06), (r0 * 0.92, 0.075)], 24, "MAT_Gold", cap_bottom=True)
    # Velvet dome cushion inside crown
    g.sphere((0, 0, 0.055), r0 * 0.88, r0 * 0.88, 0.058, "MAT_Velvet", segs=18, rings=10)
    # 5 rounded sculpted spikes with pearl orbs + alternating glowing gems!
    for i in range(5):
        a = 2.0 * math.pi * i / 5 + math.pi * 0.5
        a_l, a_r = a - 0.50, a + 0.50
        p0 = (math.cos(a_l) * r0, math.sin(a_l) * r0, 0.048)
        p1 = (math.cos(a_r) * r0, math.sin(a_r) * r0, 0.048)
        tip = (math.cos(a) * r1, math.sin(a) * r1, 0.185)
        pi0 = (math.cos(a_l) * r0 * 0.84, math.sin(a_l) * r0 * 0.84, 0.048)
        pi1 = (math.cos(a_r) * r0 * 0.84, math.sin(a_r) * r0 * 0.84, 0.048)
        tipi = (math.cos(a) * r1 * 0.84, math.sin(a) * r1 * 0.84, 0.175)
        g.tri(p0, p1, tip, "MAT_Gold")
        g.tri(pi1, pi0, tipi, "MAT_Gold")
        g.quad(p0, tip, tipi, pi0, "MAT_Gold")
        g.quad(p1, pi1, tipi, tip, "MAT_Gold")
        g.sphere(tip, 0.022, 0.022, 0.022, "MAT_Pearl", segs=10, rings=8)
        gem_m = "MAT_Ruby" if i % 2 == 0 else "MAT_CyanGem"
        g.sphere((math.cos(a) * (r0 + 0.012), math.sin(a) * (r0 + 0.012), 0.036), 0.020, 0.020, 0.022, gem_m, segs=8, rings=6)
    _save_hat(g, mats, "hat_crown", "皇冠")


def build_hat_cap() -> None:
    """Cute sporty curved-brim baseball cap (front = -Y)."""
    def mats():
        return {
            "MAT_CapRed": pk.make_pbr_mat("MAT_CapRed", color=(0.96, 0.24, 0.30), normal="fabric_normal.png", normal_strength=0.35, roughness=0.72),
            "MAT_CapWhite": pk.make_pbr_mat("MAT_CapWhite", color=(0.96, 0.96, 0.98), roughness=0.68),
            "MAT_CapGold": pk.make_pbr_mat("MAT_CapGold", color=(1.0, 0.80, 0.16), roughness=0.32),
        }
    g = pk.PbrGeo()
    g.revolve_z([(0.165, 0.0), (0.172, 0.035), (0.162, 0.095), (0.125, 0.145), (0.068, 0.172), (0.004, 0.178)], 24, "MAT_CapRed", cap_bottom=True)
    # White front brim cuff band & glossy top button
    g.revolve_z([(0.170, 0.0), (0.176, 0.028), (0.168, 0.044)], 24, "MAT_CapWhite", cap_bottom=False)
    g.sphere((0, 0, 0.180), 0.024, 0.024, 0.016, "MAT_CapGold", segs=10, rings=6)
    # Star patch emblem facing -Y
    g.sphere((0, -0.155, 0.095), 0.038, 0.018, 0.038, "MAT_CapGold", segs=10, rings=8)
    # Curved juicy visor facing -Y
    rings = []
    for i in range(6):
        t = i / 5.0
        y = -0.135 - t * 0.165
        w = 0.145 * (1.0 - 0.34 * t * t)
        arch = 0.022 * (1 - t)
        rings.append([
            (-w, y, 0.016),
            (-w * 0.5, y, 0.032 + arch * 0.5),
            (0.0, y, 0.040 + arch),
            (w * 0.5, y, 0.032 + arch * 0.5),
            (w, y, 0.016),
            (w * 0.9, y, 0.002),
            (0.0, y, 0.022 + arch),
            (-w * 0.9, y, 0.002),
        ])
    g.loft_rings(rings, "MAT_CapGold", cap_start=True, cap_end=True)
    _save_hat(g, mats, "hat_cap", "鸭舌帽")


def build_hat_helmet() -> None:
    """Sleek stylized wing-crest aero topper helmet."""
    def mats():
        return {
            "MAT_Shell": pk.make_pbr_mat("MAT_Shell", color=(0.14, 0.78, 0.98), roughness=0.14, coat=0.95, coat_roughness=0.05),
            "MAT_Stripe": pk.make_pbr_mat("MAT_Stripe", color=(0.98, 0.98, 1.0), roughness=0.16, coat=0.8),
            "MAT_Wing": pk.make_pbr_mat("MAT_Wing", color=(1.0, 0.80, 0.16), roughness=0.22, metallic=0.6),
            "MAT_Led": pk.make_pbr_mat("MAT_Led", color=(1.0, 0.2, 0.3), emission=(1.0, 0.16, 0.26), emission_strength=2.2, roughness=0.1),
        }
    g = pk.PbrGeo()
    g.sphere((0, 0.01, 0.05), 0.168, 0.225, 0.105, "MAT_Shell", segs=22, rings=12)
    g.sphere((0, 0.01, 0.062), 0.040, 0.228, 0.106, "MAT_Stripe", segs=12, rings=10)
    # Cute mini aerodynamic side wings
    for sx in (-1.0, 1.0):
        g.tube([(sx * 0.145, -0.02, 0.06), (sx * 0.205, 0.09, 0.135), (sx * 0.215, 0.16, 0.155)], [0.028, 0.022, 0.010], 8, "MAT_Wing")
    g.sphere((0, 0.225, 0.045), 0.024, 0.018, 0.018, "MAT_Led", segs=8, rings=6)
    _save_hat(g, mats, "hat_helmet", "骑行头盔")


def build_hat_bunny() -> None:
    """Plush rounded bunny ears headband with cute center bow."""
    def mats():
        return {
            "MAT_Band": pk.make_pbr_mat("MAT_Band", color=(1.0, 0.42, 0.72), roughness=0.65),
            "MAT_Plush": pk.make_pbr_mat("MAT_Plush", color=(0.99, 0.98, 0.99), roughness=0.82),
            "MAT_InnerEar": pk.make_pbr_mat("MAT_InnerEar", color=(1.0, 0.56, 0.76), roughness=0.78),
        }
    g = pk.PbrGeo()
    # Thick cushioned headband ring
    band_pts = []
    for i in range(24):
        a = 2.0 * math.pi * i / 24
        band_pts.append((math.cos(a) * 0.155, math.sin(a) * 0.145, 0.022))
    g.tube(band_pts, 0.024, 10, "MAT_Band", closed=True)
    # Cute fluffy ears with inner pink felt, one slightly tilted for charm!
    for sx, tilt in ((-1.0, 0.16), (1.0, -0.26)):
        base = Vector((sx * 0.072, 0.0, 0.036))
        mid = Vector((sx * (0.095 + abs(tilt) * 0.08), -0.015, 0.185))
        tip = Vector((sx * (0.085 + abs(tilt) * 0.05), -0.055 if sx > 0 else -0.015, 0.305))
        g.tube([base, mid, tip], [0.038, 0.052, 0.024], 12, "MAT_Plush")
        g.sphere(mid + Vector((0, -0.022, 0.0)), 0.032, 0.016, 0.088, "MAT_InnerEar", segs=10, rings=8)
    # Cute headband bow in front (-Y)
    g.sphere((0, -0.148, 0.044), 0.022, 0.020, 0.020, "MAT_Band", segs=8, rings=6)
    g.sphere((-0.042, -0.145, 0.046), 0.034, 0.018, 0.024, "MAT_InnerEar", segs=10, rings=6)
    g.sphere((0.042, -0.145, 0.046), 0.034, 0.018, 0.024, "MAT_InnerEar", segs=10, rings=6)
    _save_hat(g, mats, "hat_bunny", "兔耳发箍")


def build_item_decoy_box() -> None:
    """Mischievous magenta/gold decoy item box (origin centered like item_box)."""
    def mats():
        return {
            "MAT_DecoyShell": pk.make_pbr_mat("MAT_DecoyShell", color=(0.94, 0.18, 0.62), emission=(0.88, 0.14, 0.56), emission_strength=0.65, roughness=0.14, coat=0.9),
            "MAT_DecoyTrim": pk.make_pbr_mat("MAT_DecoyTrim", color=(1.0, 0.80, 0.16), roughness=0.22, metallic=0.65, coat=0.7),
            "MAT_DecoyMark": pk.make_pbr_mat("MAT_DecoyMark", color=(0.14, 0.08, 0.20), roughness=0.25),
        }
    g = pk.PbrGeo()
    cz = 0.51
    g.beveled_box((0, 0, cz), (0.50, 0.50, 0.50), "MAT_DecoyShell", bevel=0.065)
    for sx in (-1.0, 1.0):
        for sy in (-1.0, 1.0):
            g.beveled_box((sx * 0.48, sy * 0.48, cz), (0.06, 0.06, 0.51), "MAT_DecoyTrim", bevel=0.015)
    # Inverted exclamation pips hinting it's fake up close!
    for n in ((0, -0.52, cz + 0.08), (0, 0.52, cz + 0.08), (-0.52, 0, cz + 0.08), (0.52, 0, cz + 0.08)):
        g.sphere(n, 0.085, 0.085, 0.135, "MAT_DecoyMark", segs=8, rings=6)
        g.sphere((n[0], n[1], cz - 0.18), 0.065, 0.065, 0.065, "MAT_DecoyMark", segs=8, rings=6)
    scene = gray.reset_scene()
    scene["display_name"] = "山寨道具箱"
    coll = gray.new_collection(scene, "PROP")
    g.to_object("item_decoy_box", mats(), collection=coll)
    gray.save_blend(PROPS_DIR / "item_decoy_box.blend")
    print("[formal_items] saved item_decoy_box")


def build_item_mud_slick() -> None:
    """Glossy stylized mud/paint splat hazard lying flat on the road (origin bottom)."""
    def mats():
        return {
            "MAT_Mud": pk.make_pbr_mat("MAT_Mud", color=(0.24, 0.14, 0.09), roughness=0.20, coat=0.85, coat_roughness=0.08),
            "MAT_Bubble": pk.make_pbr_mat("MAT_Bubble", color=(0.36, 0.22, 0.13), roughness=0.14, coat=0.95),
        }
    g = pk.PbrGeo()
    g.revolve_z([(0.0, 0.04), (0.55, 0.042), (0.95, 0.025), (1.15, 0.0)], 22, "MAT_Mud", cap_bottom=True)
    for ang, dist, rad in [(0.4, 0.92, 0.34), (1.4, 1.02, 0.28), (2.3, 0.88, 0.38), (3.4, 1.05, 0.26), (4.6, 0.94, 0.36), (5.5, 0.86, 0.30)]:
        g.sphere((math.cos(ang) * dist, math.sin(ang) * dist, 0.022), rad, rad * 0.85, 0.022, "MAT_Mud", segs=10, rings=6)
    for bx, by, br in [(0.25, -0.18, 0.11), (-0.34, 0.26, 0.09), (0.48, 0.32, 0.07)]:
        g.sphere((bx, by, 0.042), br, br, br * 0.72, "MAT_Bubble", segs=10, rings=6)
    min_z = min(v[2] for v in g.verts)
    g.verts = [(v[0], v[1], v[2] - min_z) for v in g.verts]
    scene = gray.reset_scene()
    scene["display_name"] = "泥浆滩"
    coll = gray.new_collection(scene, "PROP")
    g.to_object("item_mud_slick", mats(), collection=coll)
    gray.save_blend(PROPS_DIR / "item_mud_slick.blend")
    print("[formal_items] saved item_mud_slick")


def build_hat_frog() -> None:
    """Cute mossy frog leaf hat with bulbous sleepy eyes (front = -Y)."""
    def mats():
        return {
            "MAT_FrogGreen": pk.make_pbr_mat("MAT_FrogGreen", color=(0.24, 0.76, 0.30), normal="fabric_normal.png", normal_strength=0.3, roughness=0.68),
            "MAT_EyeWhite": pk.make_pbr_mat("MAT_EyeWhite", color=(0.99, 0.99, 0.99), roughness=0.22),
            "MAT_Pupil": pk.make_pbr_mat("MAT_Pupil", color=(0.06, 0.08, 0.12), roughness=0.12),
            "MAT_Blush": pk.make_pbr_mat("MAT_Blush", color=(1.0, 0.45, 0.62), roughness=0.65),
        }
    g = pk.PbrGeo()
    g.revolve_z([(0.168, 0.0), (0.178, 0.04), (0.168, 0.10), (0.125, 0.155), (0.06, 0.178), (0.004, 0.184)], 22, "MAT_FrogGreen", cap_bottom=True)
    for sx in (-1.0, 1.0):
        g.sphere((sx * 0.095, -0.095, 0.165), 0.068, 0.062, 0.068, "MAT_FrogGreen", segs=12, rings=8)
        g.sphere((sx * 0.095, -0.145, 0.172), 0.036, 0.020, 0.036, "MAT_EyeWhite", segs=10, rings=8)
        g.sphere((sx * 0.095, -0.162, 0.172), 0.017, 0.012, 0.018, "MAT_Pupil", segs=8, rings=6)
        g.sphere((sx * 0.135, -0.135, 0.072), 0.030, 0.015, 0.018, "MAT_Blush", segs=8, rings=6)
    _save_hat(g, mats, "hat_frog", "树叶蛙帽")


def build_hat_beanie() -> None:
    """Cozy striped alpine knit beanie with fluffy pom-pom."""
    def mats():
        return {
            "MAT_KnitMain": pk.make_pbr_mat("MAT_KnitMain", color=(0.22, 0.56, 0.96), normal="fabric_normal.png", normal_strength=0.5, roughness=0.82),
            "MAT_KnitCuff": pk.make_pbr_mat("MAT_KnitCuff", color=(0.98, 0.96, 0.92), normal="fabric_normal.png", normal_strength=0.45, roughness=0.84),
            "MAT_KnitStripe": pk.make_pbr_mat("MAT_KnitStripe", color=(1.0, 0.34, 0.42), roughness=0.78),
        }
    g = pk.PbrGeo()
    g.revolve_z([(0.174, 0.0), (0.184, 0.03), (0.176, 0.06)], 24, "MAT_KnitCuff", cap_bottom=True)
    g.revolve_z([(0.166, 0.055), (0.168, 0.105), (0.145, 0.155), (0.09, 0.195), (0.02, 0.215)], 24, "MAT_KnitMain", cap_bottom=False)
    g.revolve_z([(0.169, 0.088), (0.166, 0.118)], 24, "MAT_KnitStripe", cap_bottom=False)
    g.sphere((0, 0.02, 0.238), 0.054, 0.054, 0.054, "MAT_KnitCuff", segs=12, rings=8)
    _save_hat(g, mats, "hat_beanie", "针织毛线帽")


def build_hat_cowboy() -> None:
    """Wide-brimmed stylized desert cowboy hat with leather band & gold star."""
    def mats():
        return {
            "MAT_Felt": pk.make_pbr_mat("MAT_Felt", color=(0.74, 0.44, 0.22), roughness=0.80),
            "MAT_Leather": pk.make_pbr_mat("MAT_Leather", color=(0.24, 0.13, 0.08), roughness=0.52),
            "MAT_GoldStar": pk.make_pbr_mat("MAT_GoldStar", color=(1.0, 0.80, 0.18), roughness=0.22, metallic=0.82),
        }
    g = pk.PbrGeo()
    # Curved wide brim
    brim_pts = []
    for i in range(28):
        a = 2.0 * math.pi * i / 28
        rx, ry = 0.285, 0.305
        lift = 0.055 * (math.cos(a) ** 2) + 0.015
        brim_pts.append((math.cos(a) * rx, math.sin(a) * ry, lift))
    g.tube(brim_pts, 0.020, 8, "MAT_Felt", closed=True)
    g.revolve_z([(0.155, 0.01), (0.28, 0.03), (0.155, 0.0)], 24, "MAT_Felt", cap_bottom=True)
    g.revolve_z([(0.156, 0.01), (0.158, 0.075), (0.140, 0.145), (0.105, 0.175), (0.04, 0.162)], 22, "MAT_Felt", cap_bottom=False)
    g.revolve_z([(0.161, 0.036), (0.163, 0.068)], 22, "MAT_Leather", cap_bottom=False)
    g.sphere((0, -0.168, 0.052), 0.026, 0.012, 0.026, "MAT_GoldStar", segs=8, rings=6)
    _save_hat(g, mats, "hat_cowboy", "西部牛仔帽")


def build_hat_party() -> None:
    """Festive candy cone party hat with rainbow stripes and bouncy pom-pom."""
    def mats():
        return {
            "MAT_ConePink": pk.make_pbr_mat("MAT_ConePink", color=(1.0, 0.38, 0.72), roughness=0.38, coat=0.5),
            "MAT_ConeGold": pk.make_pbr_mat("MAT_ConeGold", color=(1.0, 0.82, 0.20), roughness=0.28, metallic=0.45),
            "MAT_ConeCyan": pk.make_pbr_mat("MAT_ConeCyan", color=(0.18, 0.88, 0.98), roughness=0.30, coat=0.5),
        }
    g = pk.PbrGeo()
    g.revolve_z([(0.148, 0.0), (0.118, 0.09), (0.088, 0.18), (0.056, 0.27), (0.024, 0.35), (0.005, 0.38)], 22, "MAT_ConePink", cap_bottom=True)
    g.revolve_z([(0.155, 0.0), (0.148, 0.036)], 22, "MAT_ConeGold", cap_bottom=False)
    g.revolve_z([(0.104, 0.135), (0.092, 0.172)], 22, "MAT_ConeCyan", cap_bottom=False)
    g.revolve_z([(0.064, 0.245), (0.053, 0.278)], 22, "MAT_ConeGold", cap_bottom=False)
    g.sphere((0, 0, 0.395), 0.044, 0.044, 0.044, "MAT_ConeCyan", segs=12, rings=8)
    _save_hat(g, mats, "hat_party", "糖果派对帽")


ITEM_BUILDERS = [
    ("item_box", build_item_box),
    ("item_banana", build_item_banana),
    ("item_cone", build_item_cone),
    ("item_decoy_box", build_item_decoy_box),
    ("item_mud_slick", build_item_mud_slick),
    ("hat_crown", build_hat_crown),
    ("hat_cap", build_hat_cap),
    ("hat_helmet", build_hat_helmet),
    ("hat_bunny", build_hat_bunny),
    ("hat_frog", build_hat_frog),
    ("hat_beanie", build_hat_beanie),
    ("hat_cowboy", build_hat_cowboy),
    ("hat_party", build_hat_party),
]
