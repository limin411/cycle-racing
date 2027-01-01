#!/usr/bin/env python3
"""v0.3 themed formal tracks — Stylized-PBR full visual overhaul (Blender 5.3):

* ``forest_trail``  — 苍翠林道越野 (forest_morning, 1080 m, 5 jumps, 5 pads, 12 boxes)
* ``snow_village``  — 雪山木屋小镇 (snow_dusk, 1120 m, 4 jumps, 4 pads, 12 boxes)
* ``desert_canyon`` — 赤岩峡谷环道 (desert_noon, 1240 m, 3 jumps, 8 pads, 12 boxes)
* ``sky_park``      — 云端糖果乐园 (sky_candy, 940 m, 6 jumps, 7 pads, 16 boxes)

Preserves every spline control point, road width, shoulder width, trigger,
boost pad, jump ramp, crosswind zone, and item box offset from the baseline
contract while elevating every track to the full ``sunny_seaside`` hand-painted
Stylized-PBR standard with zero corridor intrusions.
"""

from __future__ import annotations

import math
from pathlib import Path

from mathutils import Vector

import create_graybox_samples as gray
import formal_tracks as ft
import pbr_kit as pk

FPS = ft.FPS

TRACK_SPECS_V03 = [
    {
        "id": "forest_trail",
        "display": "苍翠林道越野",
        "default_laps": 2,
        "sky_preset": "forest_morning",
        "hidden_in_lobby": False,
        "theme": "forest",
        "base_width": 11.4,
        "shoulder": 3.0,
        "target_length": 1080.0,
        "checkpoints": 5,
        "ctrl": [
            (0, -120, 4.0, 1.0, 0.0),
            (-65, -118, 5.2, 1.05, 0.02),
            (-125, -90, 9.0, 1.1, 0.06),
            (-155, -30, 14.0, 0.96, 0.08),
            (-135, 35, 11.2, 0.94, 0.06),
            (-92, 82, 16.5, 1.02, 0.05),
            (-35, 108, 18.0, 1.08, 0.02),
            (25, 92, 12.0, 0.98, -0.04),
            (72, 105, 9.5, 1.06, 0.05),
            (126, 75, 13.5, 1.1, 0.08),
            (148, 15, 10.2, 1.02, 0.06),
            (130, -52, 6.2, 0.96, 0.04),
            (92, -98, 4.6, 1.02, 0.04),
            (48, -116, 4.0, 1.0, 0.0),
        ],
        "boost_pads": [(1.2, 2.4), (4.4, -2.4), (6.5, 2.2), (9.8, -2.4), (12.6, 2.2)],
        "ramps": [(2.2, 0.0), (5.4, -1.6), (7.6, 1.6), (10.5, 0.0), (13.1, -1.4)],
        "crosswinds": [(5.8, 34.0, 3.4), (10.2, 32.0, -3.4)],
        "box_groups": [
            (2.8, [-3.0, 0.0, 3.0]),
            (6.0, [-3.0, 0.0, 3.0]),
            (8.8, [-3.0, 0.0, 3.0]),
            (11.6, [-3.0, 0.0, 3.0]),
        ],
    },
    {
        "id": "snow_village",
        "display": "雪山木屋小镇",
        "default_laps": 2,
        "sky_preset": "snow_dusk",
        "hidden_in_lobby": False,
        "theme": "snow",
        "base_width": 12.6,
        "shoulder": 2.8,
        "target_length": 1120.0,
        "checkpoints": 5,
        "ctrl": [
            (20, -126, 6.0, 1.0, 0.0),
            (-55, -124, 6.2, 1.05, 0.0),
            (-126, -104, 8.8, 1.12, 0.06),
            (-162, -45, 13.8, 1.15, 0.09),
            (-146, 25, 17.6, 1.12, 0.07),
            (-104, 84, 15.2, 1.06, 0.05),
            (-42, 114, 12.0, 1.04, 0.02),
            (22, 108, 10.6, 1.12, 0.04),
            (84, 90, 14.5, 1.14, 0.07),
            (138, 45, 16.0, 1.1, 0.08),
            (156, -24, 12.0, 1.06, 0.06),
            (132, -88, 8.5, 1.08, 0.05),
            (82, -118, 6.4, 1.02, 0.02),
        ],
        "boost_pads": [(1.4, -2.8), (4.8, 2.8), (8.2, -2.8), (11.6, 2.8)],
        "ramps": [(2.5, 0.0), (5.8, -1.8), (9.0, 1.8), (12.1, 0.0)],
        "crosswinds": [(3.8, 40.0, 4.4), (7.0, 38.0, -4.6), (10.4, 38.0, 4.2)],
        "box_groups": [
            (2.0, [-3.2, 0.0, 3.2]),
            (5.2, [-3.2, 0.0, 3.2]),
            (7.8, [-3.2, 0.0, 3.2]),
            (11.0, [-3.2, 0.0, 3.2]),
        ],
    },
    {
        "id": "desert_canyon",
        "display": "赤岩峡谷环道",
        "default_laps": 2,
        "sky_preset": "desert_noon",
        "hidden_in_lobby": False,
        "theme": "desert",
        "base_width": 13.4,
        "shoulder": 3.2,
        "target_length": 1240.0,
        "checkpoints": 5,
        "ctrl": [
            (60, -135, 3.5, 1.0, 0.0),
            (-20, -135, 3.5, 1.02, 0.0),
            (-105, -132, 4.0, 1.05, 0.0),
            (-175, -96, 6.0, 1.12, 0.08),
            (-192, -22, 9.5, 1.1, 0.06),
            (-168, 56, 12.2, 1.04, 0.05),
            (-104, 110, 8.8, 1.02, 0.03),
            (-25, 128, 5.2, 1.06, 0.0),
            (65, 126, 4.5, 1.08, 0.0),
            (142, 96, 8.0, 1.12, 0.07),
            (184, 30, 11.4, 1.1, 0.08),
            (180, -48, 8.4, 1.08, 0.06),
            (148, -110, 5.0, 1.04, 0.04),
        ],
        "boost_pads": [
            (1.1, 2.8), (2.2, -2.8), (4.6, 2.8), (6.8, -2.8),
            (7.8, 2.8), (8.8, -2.8), (10.6, 2.6), (12.4, -2.6),
        ],
        "ramps": [(3.2, 0.0), (8.3, 0.0), (11.6, 1.8)],
        "crosswinds": [(4.2, 42.0, 4.8), (6.2, 36.0, -4.4), (9.8, 42.0, 4.8), (11.9, 36.0, -4.2)],
        "box_groups": [
            (1.8, [-3.4, 0.0, 3.4]),
            (5.4, [-3.4, 0.0, 3.4]),
            (8.0, [-3.4, 0.0, 3.4]),
            (11.0, [-3.4, 0.0, 3.4]),
        ],
    },
    {
        "id": "sky_park",
        "display": "云端糖果乐园",
        "default_laps": 2,
        "sky_preset": "sky_candy",
        "hidden_in_lobby": False,
        "theme": "candy",
        "base_width": 12.0,
        "shoulder": 2.2,
        "target_length": 940.0,
        "checkpoints": 5,
        "ctrl": [
            (15, -104, 18.0, 1.0, 0.0),
            (-52, -102, 19.0, 1.06, 0.02),
            (-110, -72, 23.0, 1.12, 0.09),
            (-126, -12, 27.0, 1.1, 0.08),
            (-102, 54, 24.0, 1.05, 0.06),
            (-48, 92, 21.0, 1.04, 0.04),
            (18, 98, 25.0, 1.1, 0.05),
            (82, 74, 28.0, 1.12, 0.09),
            (118, 18, 24.0, 1.1, 0.08),
            (114, -46, 20.5, 1.06, 0.06),
            (72, -92, 18.5, 1.04, 0.03),
        ],
        "boost_pads": [
            (0.8, 2.4), (2.2, -2.4), (3.8, 2.4), (5.4, -2.4),
            (6.8, 2.4), (8.4, -2.4), (10.2, 2.4),
        ],
        "ramps": [(1.5, 0.0), (3.1, -1.6), (4.7, 1.6), (6.1, 0.0), (7.6, -1.6), (9.3, 1.6)],
        "crosswinds": [(4.2, 30.0, 3.8), (8.8, 30.0, -3.8)],
        "box_groups": [
            (1.1, [-3.6, -1.2, 1.2, 3.6]),
            (3.6, [-3.6, -1.2, 1.2, 3.6]),
            (6.4, [-3.6, -1.2, 1.2, 3.6]),
            (9.0, [-3.6, -1.2, 1.2, 3.6]),
        ],
    },
]


# ===========================================================================
# Clearance & geometry helpers
# ===========================================================================


def _is_clear_of_track(trk: ft._Track, x: float, y: float, margin: float = 2.0) -> bool:
    """True if world XY point is outside every track sample's road+shoulder+margin."""
    for st in trk.stations:
        wall = st["road_width"] * 0.5 + st["shoulder_width"] + margin
        dx = x - st["pos_b"].x
        dy = y - st["pos_b"].y
        if dx * dx + dy * dy < wall * wall:
            return False
    return True


def _add_billboard(
    g: pk.PbrGeo,
    pos: Vector,
    rot_z: float,
    mat_poster: str,
    mat_post: str,
    mat_frame: str,
    mat_cap: str,
    base_drop: float = 1.6,
) -> None:
    czr, szr = math.cos(rot_z), math.sin(rot_z)

    def _p(x, y, z):
        return pos + Vector((x * czr - y * szr, x * szr + y * czr, z))

    fit = [(0, 0), (1, 0), (1, 1), (0, 1)]
    for sx in (-4.4, 4.4):
        g.beveled_box(_p(sx, 0, -base_drop * 0.5), (0.58, 0.58, base_drop * 0.5 + 0.5), mat_post, bevel=0.06, rot_z=rot_z)
        g.tube([_p(sx, 0, 0.3), _p(sx, 0, 9.2)], 0.34, 8, mat_post)
        g.sphere(_p(sx, 0, 9.5), 0.42, 0.42, 0.42, mat_cap, segs=8, rings=6)
    g.beveled_box(_p(0, 0, 6.4), (5.75, 0.42, 3.2), mat_frame, bevel=0.14, rot_z=rot_z)
    g.quad(_p(-5.3, -0.46, 3.55), _p(5.3, -0.46, 3.55), _p(5.3, -0.46, 9.25), _p(-5.3, -0.46, 9.25), mat_poster, fit)
    g.quad(_p(5.3, 0.46, 3.55), _p(-5.3, 0.46, 3.55), _p(-5.3, 0.46, 9.25), _p(5.3, 0.46, 9.25), mat_poster, fit)


def _add_hot_air_balloon(
    g: pk.PbrGeo,
    pos: Vector,
    scale: float,
    stripe_mat: str,
    accent_mat: str,
    basket_mat: str,
    rope_mat: str,
) -> None:
    """Detailed striped hot-air balloon with burner glow, rigging lines & wicker basket."""
    cx, cy, cz = pos.x, pos.y, pos.z
    # Sculpted teardrop envelope
    prof = [
        (0.9 * scale, -7.8 * scale),
        (2.4 * scale, -5.8 * scale),
        (5.6 * scale, -2.0 * scale),
        (7.6 * scale, 2.2 * scale),
        (7.2 * scale, 5.4 * scale),
        (4.6 * scale, 8.0 * scale),
        (1.2 * scale, 9.2 * scale),
        (0.2 * scale, 9.5 * scale),
    ]
    g.revolve_z(prof, 14, stripe_mat, center=(cx, cy, cz), cap_bottom=True, cap_top=True, explicit_uv=True, u_repeat=2.0, v_repeat=1.0)
    # Decorative equatorial ribbon ring & crown cap
    g.revolve_z(
        [(7.78 * scale, 1.5 * scale), (7.86 * scale, 2.4 * scale), (7.66 * scale, 3.3 * scale)],
        14, accent_mat, center=(cx, cy, cz),
    )
    # Burner rim & glow
    g.revolve_z([(1.15 * scale, -8.1 * scale), (1.05 * scale, -7.4 * scale)], 8, rope_mat, center=(cx, cy, cz))
    g.sphere((cx, cy, cz - 7.8 * scale), 0.72 * scale, 0.72 * scale, 0.62 * scale, "MAT_WarmBulb", segs=8, rings=5)
    # Ropes down to woven gondola basket
    bz = cz - 12.6 * scale
    for sx in (-1.0, 1.0):
        for sy in (-1.0, 1.0):
            g.tube(
                [(cx + sx * 0.9 * scale, cy + sy * 0.9 * scale, cz - 7.9 * scale),
                 (cx + sx * 1.45 * scale, cy + sy * 1.45 * scale, bz + 1.4 * scale)],
                0.08 * scale, 4, rope_mat,
            )
    g.beveled_box((cx, cy, bz), (1.7 * scale, 1.7 * scale, 1.45 * scale), basket_mat, bevel=0.18 * scale)
    g.beveled_box((cx, cy, bz + 1.48 * scale), (1.88 * scale, 1.88 * scale, 0.16 * scale), accent_mat, bevel=0.06 * scale)


def _add_themed_start_arch(g: pk.PbrGeo, st: dict, spec: dict) -> None:
    theme = spec["theme"]
    hw = st["road_width"] * 0.5 + st["shoulder_width"] + 2.15
    rh = ft._flat_right(st)
    tf = ft._flat_tangent(st)
    p = st["pos_b"]
    rz = ft._face_dir(tf.x, tf.y)
    L = p - rh * hw
    R = p + rh * hw
    z_mid = 7.85
    half_h = 2.0
    th = 0.52

    if theme == "forest":
        pillar_m, base_m, trim_m, roof_m, flag_ms = "MAT_Wood", "MAT_Stone", "MAT_AccentA", "MAT_Roof", ("MAT_AccentA", "MAT_CurbB", "MAT_AccentB", "MAT_WarmBulb")
    elif theme == "snow":
        pillar_m, base_m, trim_m, roof_m, flag_ms = "MAT_Wood", "MAT_Stone", "MAT_CurbA", "MAT_Roof", ("MAT_CurbA", "MAT_CurbB", "MAT_AccentB", "MAT_WarmBulb")
    elif theme == "desert":
        pillar_m, base_m, trim_m, roof_m, flag_ms = "MAT_Wood", "MAT_Mesa", "MAT_CurbA", "MAT_Roof", ("MAT_CurbA", "MAT_CurbB", "MAT_AccentB", "MAT_WarmBulb")
    else:
        pillar_m, base_m, trim_m, roof_m, flag_ms = "MAT_StripePink", "MAT_Biscuit", "MAT_CurbB", "MAT_Icing", ("MAT_CurbA", "MAT_CurbB", "MAT_AccentA", "MAT_Wood")

    for side in (-1.0, 1.0):
        base = p + rh * (side * hw)
        drop = 2.4 if theme != "candy" else 3.4
        g.beveled_box(base + Vector((0, 0, -drop * 0.5 + 0.6)), (1.35, 1.35, drop * 0.5 + 0.7), base_m, bevel=0.12, rot_z=rz, uv_scale=0.3)
        g.beveled_box(base + Vector((0, 0, 5.25)), (1.02, 1.02, 4.1), pillar_m, bevel=0.10, rot_z=rz, uv_scale=0.28)
        g.beveled_box(base + Vector((0, 0, 9.45)), (1.36, 1.36, 0.28), trim_m, bevel=0.06, rot_z=rz)
        g.revolve_z([(1.58, 9.68), (1.05, 10.9), (0.28, 12.1), (0.05, 12.45)], 8 if theme == "candy" else 4, roof_m, center=(base.x, base.y, base.z), cap_bottom=True, uv_scale=0.32)
        g.sphere(base + Vector((0, 0, 12.65)), 0.34, 0.34, 0.34, "MAT_WarmBulb" if theme == "snow" else flag_ms[0], segs=8, rings=6)

    g.beveled_box(p + Vector((0, 0, z_mid)), (hw - 0.75, th * 0.85, half_h + 0.22), base_m, bevel=0.10, rot_z=rz, uv_scale=0.24)
    g.beveled_box(p + Vector((0, 0, z_mid + half_h + 0.32)), (hw - 0.55, th + 0.22, 0.22), trim_m, bevel=0.06, rot_z=rz)
    g.beveled_box(p + Vector((0, 0, z_mid - half_h - 0.28)), (hw - 0.55, th + 0.16, 0.18), trim_m, bevel=0.05, rot_z=rz)
    for fi in range(11):
        t_f = -0.78 + fi * (1.56 / 10.0)
        fp = p + rh * (t_f * hw) + Vector((0, 0, z_mid + half_h + 0.56))
        g.tube([fp, fp + Vector((0, 0, 1.25))], 0.045, 5, "MAT_Steel")
        g.tri(fp + Vector((0, 0, 1.22)), fp + rh * 0.72 + Vector((0, 0, 0.96)), fp + Vector((0, 0, 0.72)), flag_ms[fi % len(flag_ms)])

    fit = [(0, 0), (1, 0), (1, 1), (0, 1)]
    g.quad(L + Vector((0, 0, z_mid - half_h)) + tf * th, R + Vector((0, 0, z_mid - half_h)) + tf * th,
           R + Vector((0, 0, z_mid + half_h)) + tf * th, L + Vector((0, 0, z_mid + half_h)) + tf * th, "MAT_Banner", fit)
    g.quad(R + Vector((0, 0, z_mid - half_h)) - tf * th, L + Vector((0, 0, z_mid - half_h)) - tf * th,
           L + Vector((0, 0, z_mid + half_h)) - tf * th, R + Vector((0, 0, z_mid + half_h)) - tf * th, "MAT_Banner", fit)

    # Crisp finish checker stripe painted flat on the road surface
    for col_i in range(10):
        d0 = -st["road_width"] * 0.5 + (st["road_width"] * col_i / 10.0)
        d1 = -st["road_width"] * 0.5 + (st["road_width"] * (col_i + 1) / 10.0)
        for row_i in range(2):
            f0 = (row_i - 1) * 1.1
            f1 = f0 + 1.1
            m = "MAT_LineWhite" if (col_i + row_i) % 2 == 0 else "MAT_CurbA"
            g.quad(
                ft._pt(st, d0, 0.045) + st["tangent_b"] * f0,
                ft._pt(st, d1, 0.045) + st["tangent_b"] * f0,
                ft._pt(st, d1, 0.045) + st["tangent_b"] * f1,
                ft._pt(st, d0, 0.045) + st["tangent_b"] * f1,
                m,
            )


def _add_bunting_arch(g: pk.PbrGeo, st: dict, post_mat: str, base_mat: str, cap_mat: str, flag_mats: tuple, *, with_bulbs: bool = True) -> None:
    hw = st["road_width"] * 0.5 + st["shoulder_width"] + 1.65
    rh = ft._flat_right(st)
    for sd in (-1.0, 1.0):
        pb = st["pos_b"] + rh * (sd * hw)
        g.beveled_box(pb + Vector((0, 0, 0.15)), (0.44, 0.44, 0.72), base_mat, bevel=0.06)
        g.tube([pb + Vector((0, 0, 0.65)), pb + Vector((0, 0, 8.2))], [0.22, 0.17], 8, post_mat)
        g.sphere(pb + Vector((0, 0, 8.38)), 0.30, 0.30, 0.30, cap_mat, segs=8, rings=6)
    for s_i in range(11):
        t0, t1 = s_i / 11.0, (s_i + 1) / 11.0
        p0 = st["pos_b"] + rh * (-hw + 2 * hw * t0) + Vector((0, 0, 8.0 - 1.1 * math.sin(t0 * math.pi)))
        p1 = st["pos_b"] + rh * (-hw + 2 * hw * t1) + Vector((0, 0, 8.0 - 1.1 * math.sin(t1 * math.pi)))
        g.tube([p0, p1], 0.045, 4, "MAT_Steel")
        pm = (p0 + p1) * 0.5
        g.tri(p0, p1, pm + Vector((0, 0, -0.78)), flag_mats[s_i % len(flag_mats)])
        if with_bulbs and s_i % 2 == 0:
            g.sphere(pm + Vector((0, 0, -0.14)), 0.19, 0.19, 0.19, "MAT_WarmBulb", segs=8, rings=5)


# ===========================================================================
# Theme materials (clean stylized albedo — crisp, vivid, small GLB footprint)
# ===========================================================================


def _make_theme_mats(theme: str) -> dict:
    common = {
        "MAT_LineWhite": pk.make_pbr_mat("MAT_LineWhite", color=(0.99, 0.99, 0.99), roughness=0.45),
        "MAT_BoostPad": pk.make_boost_pad_mat(),
        "MAT_Ramp": pk.make_pbr_mat("MAT_Ramp", color=(1.0, 0.74, 0.14), emission=(1.0, 0.62, 0.10), emission_strength=0.65, roughness=0.28, coat=0.5),
        "MAT_Steel": pk.make_pbr_mat("MAT_Steel_V03", color=(0.95, 0.96, 0.99), roughness=0.26, metallic=0.35, coat=0.5),
        "MAT_WarmBulb": pk.make_pbr_mat("MAT_WarmBulb", color=(1.0, 0.95, 0.72), emission=(1.0, 0.85, 0.45), emission_strength=3.0, roughness=0.14),
        "MAT_Glass": pk.make_pbr_mat("MAT_Glass_V03", color=(0.14, 0.36, 0.52), roughness=0.08, metallic=0.45, coat=1.0),
    }
    if theme == "forest":
        return {
            **common,
            "MAT_Road": pk.make_pbr_mat("MAT_Road_Forest", albedo="asphalt_sunny_albedo.png", normal="asphalt_normal.png", roughness_map="asphalt_rough.png", normal_strength=0.55, color=(0.82, 0.78, 0.74)),
            "MAT_Shoulder": pk.make_pbr_mat("MAT_Shoulder_Forest", albedo="forest_dirt_shoulder.png", roughness=0.80),
            "MAT_CurbA": pk.make_pbr_mat("MAT_Curb_Moss", color=(0.24, 0.64, 0.24), roughness=0.60),
            "MAT_CurbB": pk.make_pbr_mat("MAT_Curb_Cream", color=(0.96, 0.92, 0.78), roughness=0.56),
            "MAT_Ground": pk.make_pbr_mat("MAT_Ground_Forest", albedo="forest_moss_grass.png", roughness=0.78),
            "MAT_Stone": pk.make_pbr_mat("MAT_Stone_Forest", albedo="forest_cliff_stone.png", roughness=0.76),
            "MAT_Wood": pk.make_pbr_mat("MAT_Wood_Forest", albedo="forest_wood_log.png", roughness=0.62),
            "MAT_Facade": pk.make_pbr_mat("MAT_Cabin_Forest", albedo="forest_cabin_facade.png", roughness=0.64),
            "MAT_Roof": pk.make_pbr_mat("MAT_Roof_Forest", albedo="forest_roof_shingles.png", roughness=0.56),
            "MAT_AccentA": pk.make_pbr_mat("MAT_PineDark", color=(0.14, 0.48, 0.22), roughness=0.72),
            "MAT_AccentB": pk.make_pbr_mat("MAT_RoofRed", color=(0.82, 0.26, 0.18), roughness=0.62),
            "MAT_LeafBright": pk.make_pbr_mat("MAT_LeafBright", color=(0.30, 0.72, 0.28), roughness=0.66),
            "MAT_Flower": pk.make_pbr_mat("MAT_Flower_Forest", color=(1.0, 0.84, 0.24), roughness=0.55),
            "MAT_Pink": pk.make_pbr_mat("MAT_MushroomRed", color=(0.96, 0.24, 0.22), roughness=0.45),
            "MAT_Stream": pk.make_pbr_mat("MAT_StreamWater", color=(0.16, 0.66, 0.82), roughness=0.10, coat=0.9, specular=0.85),
            "MAT_Foam": pk.make_pbr_mat("MAT_StreamFoam", color=(0.95, 0.99, 1.0), roughness=0.42),
            "MAT_Banner": pk.make_pbr_mat("MAT_StartBanner_Forest", albedo="start_banner_forest.png", roughness=0.42, double_sided=True),
            "MAT_BbForest": pk.make_pbr_mat("MAT_BbForest", albedo="billboard_forest_trail.png", roughness=0.34, coat=0.35),
            "MAT_Tent": pk.make_pbr_mat("MAT_TentOrange", color=(0.96, 0.48, 0.16), roughness=0.65, double_sided=True),
            "MAT_Campfire": pk.make_pbr_mat("MAT_Campfire", color=(1.0, 0.56, 0.10), emission=(1.0, 0.46, 0.08), emission_strength=3.4, roughness=0.2),
        }
    if theme == "snow":
        return {
            **common,
            "MAT_Road": pk.make_pbr_mat("MAT_Road_Snow", albedo="asphalt_albedo.png", normal="asphalt_normal.png", roughness_map="asphalt_rough.png", normal_strength=0.55, color=(0.82, 0.86, 0.94)),
            "MAT_Shoulder": pk.make_pbr_mat("MAT_Shoulder_Snow", albedo="snow_cobble_path.png", roughness=0.68),
            "MAT_CurbA": pk.make_pbr_mat("MAT_Curb_Ice", color=(0.28, 0.78, 0.99), roughness=0.20, coat=0.75),
            "MAT_CurbB": pk.make_pbr_mat("MAT_Curb_Snow", color=(0.98, 0.99, 1.0), roughness=0.45),
            "MAT_Ground": pk.make_pbr_mat("MAT_Ground_Snow", albedo="snow_ground.png", roughness=0.64),
            "MAT_Stone": pk.make_pbr_mat("MAT_Cliff_Snow", albedo="snow_ice_cliff.png", roughness=0.68),
            "MAT_Wood": pk.make_pbr_mat("MAT_Wood_Snow", albedo="snow_wood_timber.png", roughness=0.62),
            "MAT_Facade": pk.make_pbr_mat("MAT_Chalet_Snow", albedo="snow_chalet_facade.png", roughness=0.60),
            "MAT_Roof": pk.make_pbr_mat("MAT_Roof_Snow", albedo="snow_roof_tiles.png", roughness=0.50),
            "MAT_Awning": pk.make_pbr_mat("MAT_Awning_Snow", albedo="snow_awning_berry.png", roughness=0.60, double_sided=True),
            "MAT_AccentA": pk.make_pbr_mat("MAT_ChaletGlow", color=(1.0, 0.88, 0.56), emission=(1.0, 0.78, 0.34), emission_strength=2.6, roughness=0.18),
            "MAT_AccentB": pk.make_pbr_mat("MAT_RoofBerry", color=(0.82, 0.22, 0.30), roughness=0.55),
            "MAT_SnowPine": pk.make_pbr_mat("MAT_SnowPine", color=(0.14, 0.42, 0.34), roughness=0.74),
            "MAT_SnowCap": pk.make_pbr_mat("MAT_SnowCap", color=(0.97, 0.985, 1.0), roughness=0.58),
            "MAT_IceLake": pk.make_pbr_mat("MAT_IceLake", color=(0.48, 0.82, 0.98), roughness=0.06, metallic=0.18, coat=1.0, specular=0.95),
            "MAT_Copper": pk.make_pbr_mat("MAT_SnowCopper", color=(0.24, 0.68, 0.64), roughness=0.32, metallic=0.38, coat=0.5),
            "MAT_CableRed": pk.make_pbr_mat("MAT_CableRed", color=(0.94, 0.24, 0.26), roughness=0.26, coat=0.65),
            "MAT_CableBlue": pk.make_pbr_mat("MAT_CableBlue", color=(0.20, 0.68, 0.96), roughness=0.26, coat=0.65),
            "MAT_Carrot": pk.make_pbr_mat("MAT_Carrot", color=(1.0, 0.48, 0.12), roughness=0.52),
            "MAT_Banner": pk.make_pbr_mat("MAT_StartBanner_Snow", albedo="start_banner_snow.png", roughness=0.40, double_sided=True),
            "MAT_BbSnow": pk.make_pbr_mat("MAT_BbSnow", albedo="billboard_snow_village.png", roughness=0.34, coat=0.35),
        }
    if theme == "desert":
        return {
            **common,
            "MAT_Road": pk.make_pbr_mat("MAT_Road_Desert", albedo="asphalt_sunny_albedo.png", normal="asphalt_normal.png", roughness_map="asphalt_rough.png", normal_strength=0.55, color=(0.90, 0.82, 0.72)),
            "MAT_Shoulder": pk.make_pbr_mat("MAT_Shoulder_Sand", albedo="desert_sand_dunes.png", roughness=0.78),
            "MAT_CurbA": pk.make_pbr_mat("MAT_Curb_Terra", color=(0.88, 0.34, 0.18), roughness=0.58),
            "MAT_CurbB": pk.make_pbr_mat("MAT_Curb_Sand", color=(1.0, 0.90, 0.66), roughness=0.56),
            "MAT_Ground": pk.make_pbr_mat("MAT_Ground_Desert", albedo="desert_sand_dunes.png", roughness=0.82),
            "MAT_Mesa": pk.make_pbr_mat("MAT_Mesa_Strata", albedo="desert_strata_cliff.png", roughness=0.78),
            "MAT_Wood": pk.make_pbr_mat("MAT_Wood_Desert", albedo="desert_canyon_planks.png", roughness=0.68),
            "MAT_Facade": pk.make_pbr_mat("MAT_Adobe_Desert", albedo="desert_adobe_facade.png", roughness=0.68),
            "MAT_Roof": pk.make_pbr_mat("MAT_Roof_Desert", albedo="desert_roof_rust.png", roughness=0.58),
            "MAT_Awning": pk.make_pbr_mat("MAT_Awning_Desert", albedo="desert_awning_rust.png", roughness=0.62, double_sided=True),
            "MAT_AccentA": pk.make_pbr_mat("MAT_Mesa_Ochre", color=(0.94, 0.56, 0.26), roughness=0.74),
            "MAT_AccentB": pk.make_pbr_mat("MAT_Cactus", color=(0.24, 0.64, 0.30), roughness=0.68),
            "MAT_Teal": pk.make_pbr_mat("MAT_DesertTeal", color=(0.18, 0.68, 0.72), roughness=0.45),
            "MAT_OasisWater": pk.make_pbr_mat("MAT_OasisWater", color=(0.10, 0.70, 0.84), roughness=0.08, coat=0.95, specular=0.92),
            "MAT_Foam": pk.make_pbr_mat("MAT_OasisFoam", color=(0.94, 0.98, 0.98), roughness=0.44),
            "MAT_Banner": pk.make_pbr_mat("MAT_StartBanner_Desert", albedo="start_banner_desert.png", roughness=0.42, double_sided=True),
            "MAT_BbDesert": pk.make_pbr_mat("MAT_BbDesert", albedo="billboard_desert_canyon.png", roughness=0.34, coat=0.35),
        }
    # candy / sky_park
    return {
        **common,
        "MAT_Road": pk.make_pbr_mat("MAT_Road_Candy", albedo="candy_road_pastel.png", roughness=0.34, coat=0.32),
        "MAT_Shoulder": pk.make_pbr_mat("MAT_Shoulder_Candy", albedo="candy_sprinkle_icing.png", roughness=0.38, coat=0.45),
        "MAT_CurbA": pk.make_pbr_mat("MAT_Curb_CandyPink", color=(1.0, 0.36, 0.70), roughness=0.26, coat=0.65),
        "MAT_CurbB": pk.make_pbr_mat("MAT_Curb_CandyCyan", color=(0.22, 0.90, 0.98), roughness=0.26, coat=0.65),
        "MAT_Ground": pk.make_pbr_mat("MAT_Ground_Cloud", albedo="candy_cloud_sea.png", roughness=0.88),
        "MAT_Biscuit": pk.make_pbr_mat("MAT_CandyBiscuit", albedo="candy_biscuit_stone.png", roughness=0.64),
        "MAT_Icing": pk.make_pbr_mat("MAT_CandyIcing", albedo="candy_sprinkle_icing.png", roughness=0.32, coat=0.55),
        "MAT_Facade": pk.make_pbr_mat("MAT_MacaronFacade", albedo="candy_macaron_facade.png", roughness=0.48, coat=0.25),
        "MAT_StripePink": pk.make_pbr_mat("MAT_StripePink", albedo="candy_stripes_pink.png", roughness=0.28, coat=0.65),
        "MAT_StripeMint": pk.make_pbr_mat("MAT_StripeMint", albedo="candy_stripes_mint.png", roughness=0.28, coat=0.65),
        "MAT_StripeGold": pk.make_pbr_mat("MAT_StripeGold", albedo="candy_stripes_gold.png", roughness=0.28, coat=0.65),
        "MAT_Wood": pk.make_pbr_mat("MAT_CandyGold", color=(1.0, 0.82, 0.24), roughness=0.24, coat=0.72),
        "MAT_AccentA": pk.make_pbr_mat("MAT_CandyMint", color=(0.26, 0.92, 0.72), roughness=0.26, coat=0.65),
        "MAT_AccentB": pk.make_pbr_mat("MAT_CandyPurple", color=(0.74, 0.36, 0.99), roughness=0.26, coat=0.65),
        "MAT_Cream": pk.make_pbr_mat("MAT_CandyCream", color=(1.0, 0.97, 0.93), roughness=0.44, coat=0.3),
        "MAT_Banner": pk.make_pbr_mat("MAT_StartBanner_Candy", albedo="start_banner_candy.png", roughness=0.36, double_sided=True),
        "MAT_BbCandy": pk.make_pbr_mat("MAT_BbCandy", albedo="billboard_sky_park.png", roughness=0.30, coat=0.4),
    }


# ===========================================================================
# FOREST TRAIL scenery builders
# ===========================================================================


def _add_forest_hill(g: pk.PbrGeo, cx: float, cy: float, rx: float, ry: float, h: float, seed: float, *, rock_cliff: bool = False, snow_cap: bool = False) -> None:
    segs = 14
    prof = ((1.14, -2.0), (1.0, 0.8), (0.86, h * 0.36), (0.64, h * 0.70), (0.36, h * 0.94), (0.12, h * 1.04))
    rings = []
    for li, (sc, z) in enumerate(prof):
        row = []
        for s in range(segs):
            a = 2 * math.pi * s / segs
            wob = 1.0 + 0.18 * math.sin(3 * a + seed) + 0.12 * math.cos(5 * a - seed * 1.3)
            bump = (0.12 * math.sin(4 * a + seed * 2.0) * h) if li >= 3 else 0.0
            row.append((cx + math.cos(a) * rx * sc * wob, cy + math.sin(a) * ry * sc * wob, z + bump))
        rings.append(row)
    if snow_cap:
        bands = ["MAT_Stone", "MAT_Stone", "MAT_Ground", "MAT_CurbB", "MAT_CurbB"]
    elif rock_cliff:
        bands = ["MAT_Stone", "MAT_Stone", "MAT_Stone", "MAT_Ground", "MAT_Ground"]
    else:
        bands = ["MAT_Stone", "MAT_Ground", "MAT_Ground", "MAT_Ground", "MAT_AccentA"]
    g.loft_rings(rings, "MAT_Ground", mats_per_band=bands, cap_end=True, uv_scale=0.018)


def _add_forest_tree(g: pk.PbrGeo, pos: Vector, h: float = 8.5, style: str = "pine") -> None:
    if style == "birch":
        g.tube([pos + Vector((0, 0, -0.4)), pos + Vector((0, 0, h * 0.56))], [0.24, 0.14], 7, "MAT_CurbB")
        for ox, oy, oz, rr in ((0.0, 0.0, h * 0.72, h * 0.24), (0.9, 0.4, h * 0.62, h * 0.17), (-0.8, -0.3, h * 0.66, h * 0.18)):
            g.sphere(pos + Vector((ox, oy, oz)), rr, rr * 0.92, rr * 0.95, "MAT_LeafBright", segs=8, rings=6)
    else:
        g.tube([pos + Vector((0, 0, -0.4)), pos + Vector((0, 0, h * 0.36))], [0.34, 0.20], 7, "MAT_Wood")
        for tier_i, (fz, fr, fh) in enumerate(((0.22, 0.28, 0.34), (0.44, 0.22, 0.30), (0.64, 0.15, 0.26), (0.80, 0.09, 0.22))):
            g.revolve_z([(h * fr, h * fz), (h * fr * 0.42, h * (fz + fh * 0.62)), (0.12, h * (fz + fh))], 8, "MAT_AccentA" if tier_i % 2 == 0 else "MAT_LeafBright", center=(pos.x, pos.y, pos.z), cap_bottom=True)


def _add_forest_cabin(g: pk.PbrGeo, pos: Vector, rot_z: float, w: float, d: float, h: float, *, has_porch: bool = True) -> None:
    czr, szr = math.cos(rot_z), math.sin(rot_z)

    def _p(x, y, z):
        return pos + Vector((x * czr - y * szr, x * szr + y * czr, z))

    g.box(_p(0, 0, -0.8), (w * 0.54, d * 0.54, 1.8), "MAT_Stone", rot_z=rot_z, uv_scale=0.25)
    g.box(_p(0, 0, 1.0 + h * 0.5), (w * 0.5, d * 0.5, h * 0.5), "MAT_Wood", side_mat="MAT_Facade", top_mat="MAT_Wood", side_uvs_fit=True, rot_z=rot_z)
    rx, ry = w * 0.62, d * 0.62
    z0, pk_h = 1.0 + h, 3.6
    g.quad(_p(-rx, -ry, z0), _p(rx, -ry, z0), _p(rx, 0.0, z0 + pk_h), _p(-rx, 0.0, z0 + pk_h), "MAT_Roof", [(0, 0), (2.2, 0), (2.2, 1.6), (0, 1.6)])
    g.quad(_p(rx, ry, z0), _p(-rx, ry, z0), _p(-rx, 0.0, z0 + pk_h), _p(rx, 0.0, z0 + pk_h), "MAT_Roof", [(0, 0), (2.2, 0), (2.2, 1.6), (0, 1.6)])
    g.tri(_p(-w * 0.5, -d * 0.5, z0), _p(-w * 0.5, 0.0, z0 + pk_h), _p(-w * 0.5, d * 0.5, z0), "MAT_Wood")
    g.tri(_p(w * 0.5, d * 0.5, z0), _p(w * 0.5, 0.0, z0 + pk_h), _p(w * 0.5, -d * 0.5, z0), "MAT_Wood")
    # Chimney
    g.beveled_box(_p(w * 0.25, d * 0.16, z0 + pk_h * 0.72), (0.55, 0.55, 1.65), "MAT_Stone", bevel=0.06, rot_z=rot_z)
    if has_porch:
        g.beveled_box(_p(0, -d * 0.5 - 1.35, 0.85), (w * 0.54, 1.38, 0.22), "MAT_Wood", bevel=0.05, rot_z=rot_z)
        for sx in (-w * 0.44, 0.0, w * 0.44):
            g.tube([_p(sx, -d * 0.5 - 2.35, 0.85), _p(sx, -d * 0.5 - 2.35, 3.65)], 0.13, 6, "MAT_Wood")
        g.quad(_p(-w * 0.56, -d * 0.5, 4.35), _p(w * 0.56, -d * 0.5, 4.35), _p(w * 0.56, -d * 0.5 - 2.6, 3.45), _p(-w * 0.56, -d * 0.5 - 2.6, 3.45), "MAT_Roof", [(0, 0), (2, 0), (2, 1), (0, 1)])
        g.sphere(_p(0, -d * 0.5 - 2.35, 3.32), 0.22, 0.22, 0.26, "MAT_WarmBulb", segs=8, rings=5)


def _add_ranger_tower(g: pk.PbrGeo, pos: Vector) -> None:
    for sx in (-3.2, 3.2):
        for sy in (-3.2, 3.2):
            g.beveled_box(pos + Vector((sx, sy, -0.5)), (0.65, 0.65, 1.2), "MAT_Stone", bevel=0.08)
            g.tube([pos + Vector((sx, sy, 0.4)), pos + Vector((sx * 0.68, sy * 0.68, 12.6))], [0.36, 0.26], 6, "MAT_Wood")
    for fz in (0.35, 0.7):
        p = 3.2 * (1.0 - fz * 0.32)
        zz = 0.4 + fz * 12.2
        g.tube([pos + Vector((-p, -p, zz)), pos + Vector((p, -p, zz)), pos + Vector((p, p, zz)), pos + Vector((-p, p, zz))], 0.16, 6, "MAT_Wood", closed=True)
    g.beveled_box(pos + Vector((0, 0, 12.8)), (4.2, 4.2, 0.32), "MAT_Wood", bevel=0.08)
    g.beveled_box(pos + Vector((0, 0, 15.0)), (2.7, 2.7, 2.0), "MAT_Facade", bevel=0.08)
    g.beveled_box(pos + Vector((0, 0, 15.4)), (2.8, 2.8, 0.65), "MAT_Glass", bevel=0.04)
    for sx in (-3.9, 3.9):
        for sy in (-3.9, 3.9):
            g.tube([pos + Vector((sx, sy, 13.0)), pos + Vector((sx, sy, 14.35))], 0.12, 6, "MAT_Wood")
    g.tube([pos + Vector((-3.9, -3.9, 14.35)), pos + Vector((3.9, -3.9, 14.35)), pos + Vector((3.9, 3.9, 14.35)), pos + Vector((-3.9, 3.9, 14.35))], 0.12, 6, "MAT_Wood", closed=True)
    g.revolve_z([(4.8, 16.95), (2.2, 18.9), (0.18, 20.1)], 4, "MAT_Roof", center=(pos.x, pos.y, pos.z), cap_bottom=True, uv_scale=0.25)
    g.tube([pos + Vector((0, 0, 20.0)), pos + Vector((0, 0, 22.0))], 0.08, 6, "MAT_Steel")
    g.tri(pos + Vector((0, 0, 21.95)), pos + Vector((1.6, 0, 21.55)), pos + Vector((0, 0, 21.1)), "MAT_AccentB")


def _add_watermill(g: pk.PbrGeo, pos: Vector, rot_z: float) -> None:
    _add_forest_cabin(g, pos, rot_z, 9.6, 7.6, 5.6, has_porch=False)
    czr, szr = math.cos(rot_z), math.sin(rot_z)
    center = pos + Vector((5.5 * czr, 5.5 * szr, 3.8))
    ax = Vector((czr, szr, 0.0))
    fwd = Vector((-szr, czr, 0.0))
    g.tube([center - ax * 1.1, center + ax * 0.9], 0.42, 8, "MAT_Wood")
    ring = [center + fwd * (math.cos(2 * math.pi * i / 16) * 3.6) + Vector((0, 0, math.sin(2 * math.pi * i / 16) * 3.6)) for i in range(16)]
    g.tube(ring, 0.24, 6, "MAT_Wood", closed=True)
    for i in range(8):
        a = 2 * math.pi * i / 8
        spoke = fwd * (math.cos(a) * 3.55) + Vector((0, 0, math.sin(a) * 3.55))
        g.tube([center, center + spoke], 0.14, 5, "MAT_Wood")
        g.beveled_box(center + spoke * 1.06, (0.72, 0.22, 0.35), "MAT_Wood", bevel=0.04, rot_z=rot_z)


def _add_campsite(g: pk.PbrGeo, pos: Vector, rot_z: float) -> None:
    czr, szr = math.cos(rot_z), math.sin(rot_z)

    def _p(x, y, z):
        return pos + Vector((x * czr - y * szr, x * szr + y * czr, z))

    # Cozy A-frame canvas tents
    for tx, ty, tr, tm in ((-3.4, -1.6, 0.3, "MAT_Tent"), (3.2, -2.0, -0.45, "MAT_AccentA")):
        tp = _p(tx, ty, 0.0)
        ct, st_r = math.cos(rot_z + tr), math.sin(rot_z + tr)
        def _tp(lx, ly, lz, base=tp, c=ct, s=st_r):
            return base + Vector((lx * c - ly * s, lx * s + ly * c, lz))
        g.quad(_tp(-1.9, -2.3, 0.0), _tp(-1.9, 2.3, 0.0), _tp(0, 2.3, 2.65), _tp(0, -2.3, 2.65), tm)
        g.quad(_tp(1.9, 2.3, 0.0), _tp(1.9, -2.3, 0.0), _tp(0, -2.3, 2.65), _tp(0, 2.3, 2.65), tm)
        g.tri(_tp(-1.9, -2.3, 0.0), _tp(1.9, -2.3, 0.0), _tp(0, -2.3, 2.65), "MAT_CurbB")
        g.tri(_tp(1.9, 2.3, 0.0), _tp(-1.9, 2.3, 0.0), _tp(0, 2.3, 2.65), "MAT_CurbB")
    # Glowing stone-ring campfire & log benches
    for i in range(8):
        a = 2 * math.pi * i / 8
        g.sphere(_p(math.cos(a) * 1.15, 2.4 + math.sin(a) * 1.15, 0.24), 0.34, 0.30, 0.26, "MAT_Stone", segs=6, rings=4)
    g.sphere(_p(0, 2.4, 0.65), 0.62, 0.62, 0.95, "MAT_Campfire", segs=7, rings=5)
    g.tube([_p(-2.4, 2.4, 0.42), _p(-2.0, 4.6, 0.42)], 0.32, 7, "MAT_Wood")
    g.tube([_p(2.4, 2.4, 0.42), _p(2.0, 4.6, 0.42)], 0.32, 7, "MAT_Wood")


def _add_mushroom_patch(g: pk.PbrGeo, pos: Vector, scale: float = 1.0) -> None:
    for ox, oy, mh, mr in ((0.0, 0.0, 1.05, 0.72), (0.85, 0.35, 0.68, 0.48), (-0.72, 0.28, 0.54, 0.38)):
        bp = pos + Vector((ox * scale, oy * scale, 0.0))
        g.tube([bp, bp + Vector((0, 0, mh * scale))], [0.22 * scale, 0.16 * scale], 7, "MAT_CurbB")
        g.revolve_z([(mr * scale, mh * scale), (mr * 0.65 * scale, (mh + 0.36) * scale), (0.08 * scale, (mh + 0.52) * scale)], 9, "MAT_Pink", center=(bp.x, bp.y, bp.z), cap_bottom=True)


def _add_bush(g: pk.PbrGeo, pos: Vector, scale: float = 1.0, flower_mat: str = "MAT_Flower") -> None:
    for ox, oy, oz, rx, rz in ((0.0, 0.0, 0.55, 0.9, 0.65), (0.65, 0.28, 0.42, 0.65, 0.5), (-0.58, 0.32, 0.38, 0.6, 0.45)):
        g.sphere(pos + Vector((ox * scale, oy * scale, oz * scale)), rx * scale, rx * 0.9 * scale, rz * scale, "MAT_LeafBright", segs=7, rings=5)
    for fx, fy, fz in ((0.2, -0.58, 0.72), (-0.42, -0.22, 0.64), (0.64, 0.0, 0.6)):
        g.sphere(pos + Vector((fx * scale, fy * scale, fz * scale)), 0.18 * scale, 0.18 * scale, 0.16 * scale, flower_mat, segs=6, rings=4)


# ===========================================================================
# SNOW VILLAGE scenery builders
# ===========================================================================


def _add_alpine_peak(g: pk.PbrGeo, cx: float, cy: float, rx: float, ry: float, h: float, seed: float) -> None:
    """Faceted jagged Alpine snow peak (slate-blue cliffs + crisp thick snow cap)."""
    segs = 9
    prof = ((1.15, -2.0), (0.98, 2.0), (0.76, h * 0.38), (0.50, h * 0.66), (0.24, h * 0.88), (0.04, h))
    rings = []
    for li, (sc, z) in enumerate(prof):
        row = []
        for s in range(segs):
            a = 2 * math.pi * s / segs + li * 0.16
            wob = 1.0 + 0.26 * math.sin(3 * a + seed) + 0.14 * math.cos(4 * a - seed)
            z_off = (0.08 * math.sin(5 * a + seed) * h) if 1 <= li <= 4 else 0.0
            row.append((cx + math.cos(a) * rx * sc * wob, cy + math.sin(a) * ry * sc * wob, z + z_off))
        rings.append(row)
    g.loft_rings(rings, "MAT_SnowCap", mats_per_band=["MAT_Stone", "MAT_Stone", "MAT_Stone", "MAT_SnowCap", "MAT_SnowCap"], cap_end=True, uv_scale=0.015)


def _add_snow_pine(g: pk.PbrGeo, pos: Vector, h: float = 8.2) -> None:
    g.tube([pos + Vector((0, 0, -0.4)), pos + Vector((0, 0, h * 0.36))], [0.32, 0.20], 6, "MAT_Wood")
    for fz, fr, fh in ((0.20, 0.30, 0.34), (0.42, 0.23, 0.30), (0.64, 0.16, 0.26), (0.82, 0.09, 0.20)):
        g.revolve_z([(h * fr, h * fz), (h * fr * 0.45, h * (fz + fh * 0.62)), (0.12, h * (fz + fh))], 8, "MAT_SnowPine", center=(pos.x, pos.y, pos.z), cap_bottom=True)
        # Bright snow mantle perched on each bough ledge
        g.revolve_z([(h * fr * 1.02, h * (fz + 0.04)), (h * fr * 0.44, h * (fz + fh * 0.66)), (0.10, h * (fz + fh + 0.03))], 8, "MAT_SnowCap", center=(pos.x, pos.y, pos.z + 0.22))


def _add_chalet(g: pk.PbrGeo, pos: Vector, rot_z: float, w: float, d: float, h: float, *, with_balcony: bool = True) -> None:
    czr, szr = math.cos(rot_z), math.sin(rot_z)

    def _p(x, y, z):
        return pos + Vector((x * czr - y * szr, x * szr + y * czr, z))

    g.box(_p(0, 0, -1.2), (w * 0.54, d * 0.54, 2.2), "MAT_Stone", rot_z=rot_z, uv_scale=0.25)
    g.box(_p(0, 0, 1.0 + h * 0.5), (w * 0.50, d * 0.50, h * 0.5), "MAT_Wood", side_mat="MAT_Facade", top_mat="MAT_Wood", side_uvs_fit=True, rot_z=rot_z)
    rx, ry = w * 0.66, d * 0.66
    z0, pk_h = 1.0 + h, 4.4
    g.quad(_p(-rx, -ry, z0), _p(rx, -ry, z0), _p(rx, 0.0, z0 + pk_h), _p(-rx, 0.0, z0 + pk_h), "MAT_Roof", [(0, 0), (2.0, 0), (2.0, 1.5), (0, 1.5)])
    g.quad(_p(rx, ry, z0), _p(-rx, ry, z0), _p(-rx, 0.0, z0 + pk_h), _p(rx, 0.0, z0 + pk_h), "MAT_Roof", [(0, 0), (2.0, 0), (2.0, 1.5), (0, 1.5)])
    g.tri(_p(-w * 0.5, -d * 0.5, z0), _p(-w * 0.5, 0.0, z0 + pk_h), _p(-w * 0.5, d * 0.5, z0), "MAT_Wood")
    g.tri(_p(w * 0.5, d * 0.5, z0), _p(w * 0.5, 0.0, z0 + pk_h), _p(w * 0.5, -d * 0.5, z0), "MAT_Wood")
    # Cozy warm glowing ridge chimney + snow collar
    g.beveled_box(_p(w * 0.24, d * 0.14, z0 + pk_h * 0.78), (0.62, 0.62, 1.75), "MAT_Stone", bevel=0.06, rot_z=rot_z)
    g.beveled_box(_p(w * 0.24, d * 0.14, z0 + pk_h * 0.78 + 1.82), (0.76, 0.76, 0.24), "MAT_SnowCap", bevel=0.08, rot_z=rot_z)
    if with_balcony:
        g.beveled_box(_p(0, -d * 0.5 - 0.65, 3.85), (w * 0.42, 0.68, 0.16), "MAT_Wood", bevel=0.04, rot_z=rot_z)
        g.tube([_p(-w * 0.4, -d * 0.5 - 1.25, 4.7), _p(w * 0.4, -d * 0.5 - 1.25, 4.7)], 0.08, 6, "MAT_Wood")
        g.beveled_box(_p(0, -d * 0.5 - 0.25, 2.3), (1.35, 0.16, 0.95), "MAT_AccentA", bevel=0.04, rot_z=rot_z)
        g.sphere(_p(-w * 0.42, -d * 0.5 - 1.25, 4.88), 0.22, 0.22, 0.22, "MAT_WarmBulb", segs=6, rings=4)
        g.sphere(_p(w * 0.42, -d * 0.5 - 1.25, 4.88), 0.22, 0.22, 0.22, "MAT_WarmBulb", segs=6, rings=4)


def _add_snow_clock_tower(g: pk.PbrGeo, pos: Vector) -> None:
    g.beveled_box(pos + Vector((0, 0, -1.5)), (5.2, 5.2, 4.2), "MAT_Stone", bevel=0.14, uv_scale=0.2)
    g.beveled_box(pos + Vector((0, 0, 8.8)), (3.8, 3.8, 6.8), "MAT_Facade", bevel=0.10, uv_scale=0.18)
    for ox, oy in ((0, -3.92), (0, 3.92), (-3.92, 0), (3.92, 0)):
        g.sphere(pos + Vector((ox, oy, 13.0)), 1.35 if ox == 0 else 0.22, 0.22 if ox == 0 else 1.35, 1.35, "MAT_AccentA", segs=10, rings=8)
    g.beveled_box(pos + Vector((0, 0, 15.8)), (4.2, 4.2, 0.45), "MAT_SnowCap", bevel=0.10)
    g.revolve_z([(4.5, 16.2), (2.4, 21.8), (0.28, 28.0)], 8, "MAT_Copper", center=(pos.x, pos.y, pos.z), cap_bottom=True)
    g.sphere(pos + Vector((0, 0, 28.35)), 0.55, 0.55, 0.55, "MAT_WarmBulb", segs=8, rings=6)


def _add_cocoa_kiosk(g: pk.PbrGeo, pos: Vector, rot_z: float) -> None:
    czr, szr = math.cos(rot_z), math.sin(rot_z)
    def _p(x, y, z):
        return pos + Vector((x * czr - y * szr, x * szr + y * czr, z))
    g.beveled_box(_p(0, 0, 0.9), (2.8, 2.2, 1.2), "MAT_Wood", bevel=0.06, rot_z=rot_z)
    for sx in (-2.4, 2.4):
        for sy in (-1.8, 1.8):
            g.tube([_p(sx, sy, 1.9), _p(sx, sy, 4.2)], 0.14, 6, "MAT_Wood")
    g.beveled_box(_p(0, -0.1, 2.9), (2.2, 1.6, 0.65), "MAT_AccentA", bevel=0.05, rot_z=rot_z)
    g.revolve_z([(4.3, 4.05), (2.1, 5.45), (0.18, 6.2)], 4, "MAT_Awning", center=(pos.x, pos.y, pos.z), cap_bottom=True, explicit_uv=True, u_repeat=2.0)


def _add_snowman(g: pk.PbrGeo, pos: Vector, scale: float = 1.0) -> None:
    g.sphere(pos + Vector((0, 0, 0.85 * scale)), 0.98 * scale, 0.98 * scale, 0.88 * scale, "MAT_SnowCap", segs=10, rings=7)
    g.sphere(pos + Vector((0, 0, 2.05 * scale)), 0.72 * scale, 0.72 * scale, 0.66 * scale, "MAT_SnowCap", segs=10, rings=7)
    g.sphere(pos + Vector((0, 0, 2.92 * scale)), 0.50 * scale, 0.50 * scale, 0.48 * scale, "MAT_SnowCap", segs=10, rings=7)
    # Berry scarf & top hat + carrot nose
    g.revolve_z([(0.66 * scale, 2.48 * scale), (0.64 * scale, 2.66 * scale)], 10, "MAT_AccentB", center=(pos.x, pos.y, pos.z))
    g.revolve_z([(0.62 * scale, 3.30 * scale), (0.40 * scale, 3.35 * scale), (0.38 * scale, 3.92 * scale)], 10, "MAT_Stone", center=(pos.x, pos.y, pos.z), cap_top=True)
    g.tube([pos + Vector((0, -0.44 * scale, 2.94 * scale)), pos + Vector((0, -0.98 * scale, 2.90 * scale))], [0.10 * scale, 0.02 * scale], 6, "MAT_Carrot")


def _add_gondola_line(g: pk.PbrGeo, a: Vector, b: Vector) -> None:
    """Elevated ski-lift towers, cables & colorful hanging cable-car cabins high overhead."""
    ab = b - a
    fwd = Vector((ab.x, ab.y, 0.0)).normalized()
    right = Vector((-fwd.y, fwd.x, 0.0))
    for base in (a, b):
        g.tube([base + Vector((0, 0, -2.0)), base + Vector((0, 0, 30.0))], [0.85, 0.52], 8, "MAT_Steel")
        g.tube([base - right * 4.2 + Vector((0, 0, 29.5)), base + right * 4.2 + Vector((0, 0, 29.5))], 0.40, 6, "MAT_Steel")
    top_a = a + Vector((0, 0, 29.5))
    top_b = b + Vector((0, 0, 29.5))
    for sd in (-3.6, 3.6):
        g.tube([top_a + right * sd, top_b + right * sd], 0.09, 5, "MAT_Steel")
    for idx, (t, sd, cm) in enumerate(((0.22, -3.6, "MAT_CableRed"), (0.50, 3.6, "MAT_CableBlue"), (0.76, -3.6, "MAT_CableRed"), (0.35, 3.6, "MAT_CableBlue"))):
        cp = top_a.lerp(top_b, t) + right * sd
        g.tube([cp, cp + Vector((0, 0, -2.6))], 0.12, 5, "MAT_Steel")
        g.beveled_box(cp + Vector((0, 0, -4.0)), (1.35, 1.55, 1.4), cm, bevel=0.22)
        g.beveled_box(cp + Vector((0, 0, -3.8)), (1.42, 1.15, 0.58), "MAT_AccentA", bevel=0.06)


# ===========================================================================
# DESERT CANYON scenery builders
# ===========================================================================


def _add_mesa(g: pk.PbrGeo, cx: float, cy: float, rx: float, ry: float, h: float, seed: float) -> None:
    """Layered stepped flat-top terracotta canyon mesa with irregular angular rim."""
    segs = 12
    prof = (
        (1.18, -2.0),
        (1.06, 2.0),
        (0.92, h * 0.34),
        (0.76, h * 0.42),
        (0.70, h * 0.68),
        (0.56, h * 0.76),
        (0.52, h),
    )
    rings = []
    for li, (sc, z) in enumerate(prof):
        row = []
        for s in range(segs):
            a = 2 * math.pi * s / segs + (0.08 if li % 2 == 1 else 0.0)
            wob = 1.0 + 0.22 * math.sin(3 * a + seed) + 0.14 * math.cos(5 * a - seed * 1.2)
            row.append((cx + math.cos(a) * rx * sc * wob, cy + math.sin(a) * ry * sc * wob, z))
        rings.append(row)
    g.loft_rings(rings, "MAT_Mesa", cap_end=True, uv_scale=0.018)


def _add_saguaro(g: pk.PbrGeo, pos: Vector, scale: float = 1.0, rot_z: float = 0.0) -> None:
    ca, sa = math.cos(rot_z), math.sin(rot_z)
    rx, ry = ca, sa
    g.tube([pos + Vector((0, 0, -0.3)), pos + Vector((0, 0, 5.8 * scale))], [0.68 * scale, 0.54 * scale], 8, "MAT_AccentB")
    g.sphere(pos + Vector((0, 0, 5.8 * scale)), 0.54 * scale, 0.54 * scale, 0.58 * scale, "MAT_AccentB", segs=8, rings=5)
    # Left & right iconic arms
    for sd, z0, arm_h, out in ((-1.0, 2.5, 2.2, 1.55), (1.0, 3.2, 1.8, 1.38)):
        p1 = pos + Vector((0, 0, z0 * scale))
        p2 = pos + Vector((rx * sd * out * scale, ry * sd * out * scale, (z0 + 0.55) * scale))
        p3 = p2 + Vector((0, 0, arm_h * scale))
        g.tube([p1, p2, p3], [0.40 * scale, 0.36 * scale, 0.32 * scale], 7, "MAT_AccentB")


def _add_western_saloon(g: pk.PbrGeo, pos: Vector, rot_z: float, w: float, d: float, h: float, *, with_awning: bool = True) -> None:
    czr, szr = math.cos(rot_z), math.sin(rot_z)

    def _p(x, y, z):
        return pos + Vector((x * czr - y * szr, x * szr + y * czr, z))

    g.box(_p(0, 0, -1.0), (w * 0.55, d * 0.55, 2.0), "MAT_Wood", rot_z=rot_z, uv_scale=0.25)
    g.box(_p(0, 0, 1.0 + h * 0.5), (w * 0.5, d * 0.5, h * 0.5), "MAT_Mesa", side_mat="MAT_Facade", top_mat="MAT_Roof", side_uvs_fit=True, rot_z=rot_z)
    # Iconic western stepped false-front parapet!
    g.beveled_box(_p(0, -d * 0.44, 1.0 + h + 1.25), (w * 0.52, 0.48, 1.25), "MAT_Facade", bevel=0.06, rot_z=rot_z)
    g.beveled_box(_p(0, -d * 0.44, 1.0 + h + 2.6), (w * 0.30, 0.52, 0.65), "MAT_Teal", bevel=0.06, rot_z=rot_z)
    g.beveled_box(_p(0, 0.25, 1.0 + h + 0.3), (w * 0.52, d * 0.50, 0.35), "MAT_Roof", bevel=0.08, rot_z=rot_z)
    if with_awning:
        g.beveled_box(_p(0, -d * 0.5 - 1.5, 0.85), (w * 0.54, 1.5, 0.22), "MAT_Wood", bevel=0.05, rot_z=rot_z)
        for sx in (-w * 0.44, 0.0, w * 0.44):
            g.tube([_p(sx, -d * 0.5 - 2.65, 0.85), _p(sx, -d * 0.5 - 2.65, 3.85)], 0.14, 6, "MAT_Wood")
        g.quad(_p(-w * 0.54, -d * 0.5, 4.75), _p(w * 0.54, -d * 0.5, 4.75), _p(w * 0.54, -d * 0.5 - 2.8, 3.75), _p(-w * 0.54, -d * 0.5 - 2.8, 3.75), "MAT_Awning", [(0, 0), (1.8, 0), (1.8, 1), (0, 1)])


def _add_water_tower(g: pk.PbrGeo, pos: Vector) -> None:
    for sx in (-2.4, 2.4):
        for sy in (-2.4, 2.4):
            g.tube([pos + Vector((sx, sy, -0.5)), pos + Vector((sx * 0.72, sy * 0.72, 10.6))], [0.28, 0.22], 6, "MAT_Wood")
    g.beveled_box(pos + Vector((0, 0, 10.8)), (3.4, 3.4, 0.28), "MAT_Wood", bevel=0.06)
    g.revolve_z([(2.8, 11.0), (2.8, 16.5)], 12, "MAT_Wood", center=(pos.x, pos.y, pos.z), cap_top=True, uv_scale=0.22)
    for z in (12.2, 14.0, 15.6):
        g.revolve_z([(2.92, z - 0.14), (2.92, z + 0.14)], 12, "MAT_Teal", center=(pos.x, pos.y, pos.z))
    g.revolve_z([(3.3, 16.4), (1.6, 18.2), (0.14, 19.2)], 12, "MAT_Roof", center=(pos.x, pos.y, pos.z), cap_bottom=True)


def _add_desert_windmill(g: pk.PbrGeo, pos: Vector, rot_z: float) -> None:
    for sx in (-1.9, 1.9):
        for sy in (-1.9, 1.9):
            g.tube([pos + Vector((sx, sy, -0.4)), pos + Vector((sx * 0.28, sy * 0.28, 14.8))], [0.20, 0.12], 5, "MAT_Steel")
    for fz in (0.35, 0.70):
        p = 1.9 * (1.0 - fz * 0.72)
        g.tube([pos + Vector((-p, -p, fz * 14.8)), pos + Vector((p, -p, fz * 14.8)), pos + Vector((p, p, fz * 14.8)), pos + Vector((-p, p, fz * 14.8))], 0.10, 4, "MAT_Steel", closed=True)
    czr, szr = math.cos(rot_z), math.sin(rot_z)
    hub = pos + Vector((0.8 * szr, -0.8 * czr, 14.8))
    g.sphere(hub, 0.55, 0.55, 0.55, "MAT_CurbA", segs=8, rings=6)
    for bi in range(8):
        a = 2 * math.pi * bi / 8
        u = Vector((math.cos(a) * czr, math.cos(a) * szr, math.sin(a)))
        v = Vector((-math.sin(a) * czr, -math.sin(a) * szr, math.cos(a)))
        g.quad(hub + u * 0.9 - v * 0.22, hub + u * 4.4 - v * 0.62, hub + u * 4.4 + v * 0.62, hub + u * 0.9 + v * 0.22, "MAT_CurbB")


# ===========================================================================
# SKY PARK (Candy Cloud Kingdom) scenery builders
# ===========================================================================


def _add_dessert_island(g: pk.PbrGeo, cx: float, cy: float, top_z: float, rx: float, ry: float, depth: float, seed: float, *, add_cupcake: bool = False, add_house: bool = False) -> None:
    """Floating honey-wafer biscuit island topped with thick glossy sprinkled icing."""
    segs = 14
    prof = ((0.18, top_z - depth), (0.58, top_z - depth * 0.58), (0.94, top_z - depth * 0.18), (1.02, top_z), (1.08, top_z + 0.55), (0.98, top_z + 1.55))
    rings = []
    for li, (sc, z) in enumerate(prof):
        row = []
        for s in range(segs):
            a = 2 * math.pi * s / segs
            wob = 1.0 + 0.16 * math.sin(3 * a + seed) + 0.10 * math.cos(5 * a - seed)
            drip = (-0.85 * (s % 2)) if li == 4 else 0.0
            row.append((cx + math.cos(a) * rx * sc * wob, cy + math.sin(a) * ry * sc * wob, z + drip))
        rings.append(row)
    g.loft_rings(rings, "MAT_Icing", mats_per_band=["MAT_Biscuit", "MAT_Biscuit", "MAT_Biscuit", "MAT_Icing", "MAT_Icing"], cap_start=True, cap_end=True, uv_scale=0.055)
    # Soft clouds tucked around underside of floating island
    for ci in range(4):
        ca = seed + ci * 1.55
        g.sphere((cx + math.cos(ca) * rx * 0.65, cy + math.sin(ca) * ry * 0.65, top_z - depth * 0.45), rx * 0.36, ry * 0.34, depth * 0.24, "MAT_Cream", segs=8, rings=6)
    if add_cupcake:
        g.revolve_z([(rx * 0.32, top_z + 1.4), (rx * 0.44, top_z + 7.2)], 12, "MAT_StripePink", center=(cx, cy, 0.0), cap_top=True, explicit_uv=True, u_repeat=2.0)
        g.revolve_z([(rx * 0.52, top_z + 7.0), (rx * 0.44, top_z + 9.4), (rx * 0.24, top_z + 11.4), (rx * 0.08, top_z + 12.6)], 12, "MAT_Cream", center=(cx, cy, 0.0), cap_bottom=True)
        g.sphere((cx, cy, top_z + 13.4), rx * 0.14, rx * 0.14, rx * 0.14, "MAT_CurbA", segs=8, rings=6)
    if add_house:
        _add_macaron_house(g, Vector((cx, cy, top_z + 1.4)), seed, rx * 0.55, ry * 0.52, 8.2)


def _add_macaron_house(g: pk.PbrGeo, pos: Vector, rot_z: float, w: float, d: float, h: float) -> None:
    czr, szr = math.cos(rot_z), math.sin(rot_z)
    def _p(x, y, z):
        return pos + Vector((x * czr - y * szr, x * szr + y * czr, z))
    g.box(_p(0, 0, h * 0.5), (w * 0.5, d * 0.5, h * 0.5), "MAT_Cream", side_mat="MAT_Facade", top_mat="MAT_Icing", side_uvs_fit=True, rot_z=rot_z)
    g.revolve_z([(max(w, d) * 0.72, h + 0.1), (max(w, d) * 0.52, h + 2.4), (0.3, h + 4.8)], 10, "MAT_Icing", center=(pos.x, pos.y, pos.z), cap_bottom=True, uv_scale=0.14)
    g.sphere(pos + Vector((0, 0, h + 5.2)), 0.85, 0.85, 0.85, "MAT_CurbA", segs=8, rings=6)


def _add_candy_castle(g: pk.PbrGeo, pos: Vector) -> None:
    """Hero fairytale Candy Castle floating in the center of the sky park!"""
    _add_dessert_island(g, pos.x, pos.y, pos.z, 34.0, 28.0, 18.0, 0.5)
    base_z = pos.z + 1.5
    # Main palace keep
    g.box((pos.x, pos.y, base_z + 12.0), (14.0, 12.0, 12.0), "MAT_Cream", side_mat="MAT_Facade", top_mat="MAT_Icing", side_uvs_fit=True)
    g.beveled_box((pos.x, pos.y, base_z + 24.4), (15.0, 13.0, 1.0), "MAT_Icing", bevel=0.35)
    # Central tall spire tower + 4 corner ice-cream cone turrets!
    g.revolve_z([(6.8, base_z + 24.5), (6.4, base_z + 40.0)], 12, "MAT_StripePink", center=(pos.x, pos.y, 0.0), cap_top=True, explicit_uv=True, u_repeat=2.0)
    g.revolve_z([(8.2, base_z + 39.8), (4.4, base_z + 48.0), (0.5, base_z + 56.5)], 12, "MAT_AccentB", center=(pos.x, pos.y, 0.0), cap_bottom=True)
    g.sphere((pos.x, pos.y, base_z + 57.6), 1.6, 1.6, 1.6, "MAT_Wood", segs=10, rings=8)
    for sx, sy, tm in ((-13.5, -11.5, "MAT_StripeMint"), (13.5, -11.5, "MAT_StripeGold"), (-13.5, 11.5, "MAT_StripeGold"), (13.5, 11.5, "MAT_StripeMint")):
        tx, ty = pos.x + sx, pos.y + sy
        g.revolve_z([(4.8, base_z), (4.4, base_z + 29.0)], 10, tm, center=(tx, ty, 0.0), cap_top=True, explicit_uv=True, u_repeat=1.5)
        g.revolve_z([(6.2, base_z + 28.8), (3.1, base_z + 35.5), (0.35, base_z + 41.5)], 10, "MAT_CurbA", center=(tx, ty, 0.0), cap_bottom=True)
        g.sphere((tx, ty, base_z + 42.3), 1.25, 1.25, 1.25, "MAT_Cream", segs=8, rings=6)
        g.tube([(tx, ty, base_z + 43.2), (tx, ty, base_z + 47.0)], 0.18, 5, "MAT_Wood")
        g.tri((tx, ty, base_z + 46.8), (tx + 3.2, ty, base_z + 45.6), (tx, ty, base_z + 44.2), "MAT_CurbB")


def _add_carousel(g: pk.PbrGeo, pos: Vector) -> None:
    g.revolve_z([(10.5, -0.6), (10.5, 1.4)], 14, "MAT_Icing", center=(pos.x, pos.y, pos.z), cap_top=True)
    g.revolve_z([(1.8, 1.4), (1.8, 9.6)], 10, "MAT_StripeGold", center=(pos.x, pos.y, pos.z), explicit_uv=True)
    for i in range(8):
        a = 2 * math.pi * i / 8
        px, py = pos.x + math.cos(a) * 8.4, pos.y + math.sin(a) * 8.4
        g.tube([(px, py, pos.z + 1.4), (px, py, pos.z + 9.4)], 0.24, 6, "MAT_Wood")
        g.sphere((px, py, pos.z + 4.0 + (i % 2) * 1.1), 1.15, 0.75, 0.85, ("MAT_CurbA", "MAT_CurbB", "MAT_AccentA", "MAT_AccentB")[i % 4], segs=8, rings=5)
    g.revolve_z([(11.6, 9.2), (6.0, 13.4), (0.6, 16.5)], 12, "MAT_StripePink", center=(pos.x, pos.y, pos.z), cap_bottom=True, explicit_uv=True, u_repeat=3.0)
    g.sphere((pos.x, pos.y, pos.z + 17.2), 1.1, 1.1, 1.2, "MAT_Wood", segs=8, rings=6)


def _add_lollipop(g: pk.PbrGeo, pos: Vector, rot_z: float, mat_candy: str, scale: float = 1.0) -> None:
    czr, szr = math.cos(rot_z), math.sin(rot_z)
    g.tube([pos + Vector((0, 0, -5.0)), pos + Vector((0, 0, 12.6 * scale))], 0.52 * scale, 8, "MAT_Cream")
    # Flat spiral-striped lollipop disc
    c = pos + Vector((0, 0, 15.2 * scale))
    r = 3.6 * scale
    th = 1.15 * scale
    f_pts = []
    b_pts = []
    segs = 16
    for i in range(segs):
        a = 2 * math.pi * i / segs
        lx, lz = math.cos(a) * r, math.sin(a) * r
        f_pts.append(c + Vector((lx * czr - th * szr, lx * szr + th * czr, lz)))
        b_pts.append(c + Vector((lx * czr + th * szr, lx * szr - th * czr, lz)))
    fc = g.vert(c + Vector((-th * szr, th * czr, 0)))
    bc = g.vert(c + Vector((th * szr, -th * czr, 0)))
    fv = [g.vert(p) for p in f_pts]
    bv = [g.vert(p) for p in b_pts]
    for i in range(segs):
        j = (i + 1) % segs
        a0, a1 = 2 * math.pi * i / segs, 2 * math.pi * j / segs
        u0, u1 = 0.5 + 0.48 * math.cos(a0), 0.5 + 0.48 * math.cos(a1)
        v0, v1 = 0.5 + 0.48 * math.sin(a0), 0.5 + 0.48 * math.sin(a1)
        g.face((fc, fv[i], fv[j]), mat_candy, [(0.5, 0.5), (u0, v0), (u1, v1)])
        g.face((bc, bv[j], bv[i]), mat_candy, [(0.5, 0.5), (u1, v1), (u0, v0)])
        g.face((fv[i], bv[i], bv[j], fv[j]), "MAT_Cream")


# ===========================================================================
# Main visual builder across all 4 v0.3 tracks
# ===========================================================================


def _build_visual(trk: ft._Track, spec: dict, mats: dict, c_visual, plan: dict) -> None:
    theme = spec["theme"]
    g = pk.PbrGeo(default_box_uv=0.14)
    hw_s = spec["shoulder"]

    # 1. Track surface, themed shoulders, crisp lines, raised alternating curbs & retaining embankments
    _add_road_u = 0.18 if theme != "candy" else 0.16
    ft._add_strip(
        g, trk,
        lambda st: ft._pt(st, -st["road_width"] * 0.5, 0.0),
        lambda st: ft._pt(st, st["road_width"] * 0.5, 0.0),
        "MAT_Road", u_scale=_add_road_u, v_scale=_add_road_u,
    )
    ft._add_strip(
        g, trk,
        lambda st: ft._pt(st, -0.14, 0.036),
        lambda st: ft._pt(st, 0.14, 0.036),
        "MAT_LineWhite",
        mat_fn=lambda i, _st: "MAT_LineWhite" if (i % 6) < 3 else "MAT_Road",
    )

    for sd in (-1.0, 1.0):
        ft._add_strip(
            g, trk,
            lambda st, s=sd: ft._pt(st, s * (st["road_width"] * 0.5 - 0.34), 0.035),
            lambda st, s=sd: ft._pt(st, s * (st["road_width"] * 0.5 - 0.08), 0.035),
            "MAT_LineWhite", flip=(sd < 0),
        )
        ft._add_strip(
            g, trk,
            lambda st, s=sd: ft._pt(st, s * (st["road_width"] * 0.5), 0.08),
            lambda st, s=sd: ft._pt(st, s * (st["road_width"] * 0.5 + 0.62), 0.08),
            "MAT_CurbA",
            mat_fn=lambda i, _st: "MAT_CurbA" if (i % 4) < 2 else "MAT_CurbB",
            flip=(sd < 0),
        )
        ft._add_strip(
            g, trk,
            lambda st, s=sd: ft._pt(st, s * (st["road_width"] * 0.5 + 0.62), 0.02),
            lambda st, s=sd: ft._pt(st, s * (st["road_width"] * 0.5 + hw_s), 0.0),
            "MAT_Shoulder", u_scale=0.18, v_scale=0.18, flip=(sd < 0),
        )
        # Wide natural embankments down to floor (or thick wafer-biscuit viaduct deck for candy!)
        if theme != "candy":
            ext = 18.0 if theme in ("forest", "snow") else 22.0
            ft._add_strip(
                g, trk,
                lambda st, s=sd: ft._pt(st, s * (st["road_width"] * 0.5 + hw_s), 0.0),
                lambda st, s=sd, e=ext: Vector((
                    st["pos_b"].x + ft._flat_right(st).x * s * (st["road_width"] * 0.5 + hw_s + e),
                    st["pos_b"].y + ft._flat_right(st).y * s * (st["road_width"] * 0.5 + hw_s + e),
                    -0.4,
                )),
                "MAT_Ground", u_scale=0.045, v_scale=0.045, flip=(sd < 0),
            )
        else:
            ft._add_strip(
                g, trk,
                lambda st, s=sd: ft._pt(st, s * (st["road_width"] * 0.5 + hw_s), -2.3),
                lambda st, s=sd: ft._pt(st, s * (st["road_width"] * 0.5 + hw_s), 0.02),
                "MAT_Biscuit", u_scale=0.18, v_scale=0.18, flip=(sd > 0), ensure_up=False,
            )
            ft._add_strip(
                g, trk,
                lambda st, s=sd: ft._pt(st, s * (st["road_width"] * 0.5 + hw_s - 0.1), -0.55),
                lambda st, s=sd: ft._pt(st, s * (st["road_width"] * 0.5 + hw_s + 0.25), 0.04),
                "MAT_Icing", u_scale=0.22, v_scale=0.22, flip=(sd > 0), ensure_up=False,
            )

    if theme == "candy":
        # Underside wafer soffit & striped candy-cane support piers reaching the cloud sea!
        ft._add_strip(
            g, trk,
            lambda st: ft._pt(st, -(st["road_width"] * 0.5 + hw_s), -2.3),
            lambda st: ft._pt(st, (st["road_width"] * 0.5 + hw_s), -2.3),
            "MAT_Biscuit", flip=True, ensure_up=False,
        )
        for i in range(0, len(trk.stations), 14):
            st = trk.stations[i]
            p = st["pos_b"]
            rh = ft._flat_right(st)
            pm = "MAT_StripePink" if (i // 14) % 2 == 0 else "MAT_StripeMint"
            for sd in (-1.0, 1.0):
                bp = p + rh * (sd * (st["road_width"] * 0.5 + hw_s - 1.2))
                g.tube([Vector((bp.x, bp.y, -7.0)), Vector((bp.x, bp.y, bp.z - 2.1))], 1.35, 10, pm, explicit_uv=True, v_repeat=3.0)
                g.sphere((bp.x, bp.y, -5.2), 4.6, 4.6, 2.2, "MAT_Cream", segs=8, rings=5)

    # Roadside themed fencing / bollards strictly outside |d| >= wall + 0.72 m!
    for i in range(0, len(trk.stations), 4):
        st = trk.stations[i]
        st_n = trk.stations[(i + 4) % len(trk.stations)]
        rh = ft._flat_right(st)
        rh_n = ft._flat_right(st_n)
        for sd in (-1.0, 1.0):
            d_r = st["road_width"] * 0.5 + hw_s + 0.78
            d_n = st_n["road_width"] * 0.5 + hw_s + 0.78
            p0 = st["pos_b"] + rh * (sd * d_r)
            p1 = st_n["pos_b"] + rh_n * (sd * d_n)
            if theme == "candy":
                g.tube([p0 + Vector((0, 0, 0.78)), p1 + Vector((0, 0, 0.78))], 0.14, 6, "MAT_CurbA" if (i // 4) % 2 == 0 else "MAT_CurbB")
                if i % 8 == 0:
                    g.tube([p0 + Vector((0, 0, -0.3)), p0 + Vector((0, 0, 1.15))], 0.20, 6, "MAT_Cream")
                    g.sphere(p0 + Vector((0, 0, 1.28)), 0.26, 0.26, 0.26, "MAT_Wood" if (i % 16 == 0) else "MAT_CurbA", segs=7, rings=5)
            else:
                g.tube([p0 + Vector((0, 0, 0.62)), p1 + Vector((0, 0, 0.62))], 0.11, 5, "MAT_Wood")
                g.tube([p0 + Vector((0, 0, 0.96)), p1 + Vector((0, 0, 0.96))], 0.10, 5, "MAT_SnowCap" if theme == "snow" else "MAT_Wood")
                if i % 4 == 0:
                    g.beveled_box(p0 + Vector((0, 0, 0.52)), (0.18, 0.18, 0.62), "MAT_Wood", bevel=0.04)

    # 2. Vast world floor
    S = 720.0
    floor_z = -6.0 if theme == "candy" else 0.0
    uv_rep = 14 if theme == "forest" else (10 if theme in ("snow", "desert") else 6)
    g.quad((-S, -S, floor_z), (S, -S, floor_z), (S, S, floor_z), (-S, S, floor_z),
           "MAT_Ground", [(0, 0), (uv_rep, 0), (uv_rep, uv_rep), (0, uv_rep)])

    # 3. Rich Theme-Defining Worldbuilding & Landmarks
    if theme == "forest":
        # Sparkling woodland stream lake nestled inside the loop + foam rim
        g.revolve_z([(52.0, 0.12), (48.0, 0.18)], 24, "MAT_Stream", center=(12.0, -8.0, 0.0), cap_top=True)
        g.revolve_z([(56.0, 0.06), (51.5, 0.14)], 24, "MAT_Foam", center=(12.0, -8.0, 0.0))
        _add_forest_hill(g, 16.0, -14.0, 22.0, 17.0, 7.2, 1.3, rock_cliff=True)
        _add_ranger_tower(g, Vector((16.0, -14.0, 5.2)))
        # Watermill cabin on creek bank
        _add_watermill(g, Vector((-48.0, 10.0, 0.4)), 0.4)
        # Inner & outer sculpted green woodland hills + distant majestic snow-capped ridge!
        for i in range(18):
            a = 2 * math.pi * i / 18.0
            r = 285.0 + (i % 3) * 44.0
            _add_forest_hill(g, math.cos(a) * r, math.sin(a) * r, 58.0 + (i % 3) * 14.0, 46.0 + (i % 2) * 12.0, 34.0 + (i % 4) * 14.0, 0.7 * i, rock_cliff=(i % 3 == 0))
        for i in range(14):
            a = 2 * math.pi * i / 14.0 + 0.22
            r = 435.0 + (i % 3) * 38.0
            _add_forest_hill(g, math.cos(a) * r, math.sin(a) * r, 86.0, 68.0, 76.0 + (i % 4) * 20.0, 1.9 * i, snow_cap=True)
        # Cozy storybook timber cabin village near start/finish & scenic meadows
        for k, sd, extra, w, d, h in (
            (0.45, -1.0, 16.0, 9.6, 7.4, 5.2), (1.35, -1.0, 17.5, 10.4, 7.8, 5.8), (13.3, -1.0, 16.5, 9.8, 7.6, 5.4),
            (0.65, 1.0, 18.0, 9.4, 7.2, 5.0), (4.6, -1.0, 17.0, 10.2, 7.6, 5.6), (8.2, 1.0, 17.5, 9.6, 7.4, 5.2),
            (11.4, -1.0, 17.0, 10.0, 7.6, 5.4),
        ):
            st = trk.at_ctrl(k)
            rh = ft._flat_right(st)
            pos = Vector((st["pos_b"].x + rh.x * sd * (st["road_width"] * 0.5 + hw_s + extra),
                          st["pos_b"].y + rh.y * sd * (st["road_width"] * 0.5 + hw_s + extra),
                          max(0.2, st["pos_b"].z - 0.8)))
            if _is_clear_of_track(trk, pos.x, pos.y, 4.5):
                _add_forest_cabin(g, pos, ft._face_dir(-rh.x * sd, -rh.y * sd), w, d, h)
        # Campsites with tents & glowing campfires
        for k, sd, extra in ((3.4, 1.0, 16.0), (9.4, 1.0, 16.5), (12.0, 1.0, 16.5)):
            st = trk.at_ctrl(k)
            rh = ft._flat_right(st)
            cp = Vector((st["pos_b"].x + rh.x * sd * (st["road_width"] * 0.5 + hw_s + extra),
                         st["pos_b"].y + rh.y * sd * (st["road_width"] * 0.5 + hw_s + extra),
                         max(0.2, st["pos_b"].z - 0.3)))
            if _is_clear_of_track(trk, cp.x, cp.y, 3.0):
                _add_campsite(g, cp, ft._face_dir(-rh.x * sd, -rh.y * sd))
        # Dense layered forest backdrop trees, birch clusters, wildflowers & mushroom patches
        for i in range(64):
            k = (i * len(spec["ctrl"])) / 64.0
            sd = -1.0 if i % 2 == 0 else 1.0
            extra = 12.0 + (i % 4) * 5.2
            st = trk.at_ctrl(k)
            rh = ft._flat_right(st)
            tp = Vector((st["pos_b"].x + rh.x * sd * (st["road_width"] * 0.5 + hw_s + extra),
                         st["pos_b"].y + rh.y * sd * (st["road_width"] * 0.5 + hw_s + extra),
                         0.0))
            if _is_clear_of_track(trk, tp.x, tp.y, 3.0):
                _add_forest_tree(g, tp, h=7.8 + (i % 4) * 2.2, style=("birch" if i % 4 == 0 else "pine"))
                if i % 3 == 0:
                    _add_mushroom_patch(g, tp + ft._flat_tangent(st) * 3.0, scale=1.05)
                if i % 2 == 0:
                    _add_bush(g, tp - rh * (sd * 2.2), scale=1.35, flower_mat="MAT_Flower" if i % 4 == 0 else "MAT_Pink")
        # Cheerful timber bunting arches & billboards
        for k in (2.5, 5.2, 8.6, 11.2):
            _add_bunting_arch(g, trk.at_ctrl(k), "MAT_Wood", "MAT_Stone", "MAT_AccentA", ("MAT_AccentA", "MAT_CurbB", "MAT_AccentB", "MAT_Flower"))
        for k, sd in ((1.0, 1.0), (7.1, -1.0), (12.8, 1.0)):
            st = trk.at_ctrl(k)
            rh = ft._flat_right(st)
            bp = st["pos_b"] + rh * (sd * (st["road_width"] * 0.5 + hw_s + 7.2))
            if _is_clear_of_track(trk, bp.x, bp.y, 1.8):
                _add_billboard(g, bp, ft._face_dir(-rh.x * sd, -rh.y * sd), "MAT_BbForest", "MAT_Wood", "MAT_Wood", "MAT_AccentA")

    elif theme == "snow":
        # Crystal frozen Alpine lake inside loop with foam/snow shore & central pine islet!
        g.revolve_z([(60.0, 0.14), (56.0, 0.20)], 28, "MAT_IceLake", center=(-6.0, -4.0, 0.0), cap_top=True)
        g.revolve_z([(65.0, 0.05), (58.5, 0.16)], 28, "MAT_SnowCap", center=(-6.0, -4.0, 0.0))
        _add_alpine_peak(g, -6.0, -4.0, 22.0, 17.0, 6.2, 0.9)
        _add_snow_clock_tower(g, Vector((-6.0, -4.0, 4.0)))
        # Sweeping elevated Alpine ski-lift gondola cableway crossing high overhead (towers strictly clear of loop)!
        _add_gondola_line(g, Vector((-136.0, -188.0, 0.0)), Vector((126.0, 186.0, 0.0)))
        # 360° Jagged Alpine mountain amphitheater
        for i in range(20):
            a = 2 * math.pi * i / 20.0
            r = 305.0 + (i % 3) * 46.0
            _add_alpine_peak(g, math.cos(a) * r, math.sin(a) * r, 64.0 + (i % 3) * 14.0, 50.0, 58.0 + (i % 5) * 20.0, 1.1 * i)
        # Warm glowing Alpine chalet village + cocoa kiosks + snowmen!
        for k, sd, extra, w, d, h in (
            (0.4, 1.0, 16.0, 10.0, 8.0, 6.2), (1.1, -1.0, 16.5, 10.8, 8.4, 6.8), (1.9, 1.0, 16.5, 9.6, 7.6, 5.8),
            (3.2, -1.0, 17.0, 10.2, 8.2, 6.4), (5.5, -1.0, 16.5, 9.8, 7.8, 6.0), (6.7, 1.0, 17.0, 11.2, 8.6, 7.0),
            (7.8, -1.0, 16.5, 10.0, 8.0, 6.4), (9.4, -1.0, 17.0, 10.4, 8.0, 6.6), (11.2, 1.0, 16.5, 9.8, 7.8, 6.0),
            (12.2, 1.0, 16.0, 10.6, 8.2, 6.6),
        ):
            st = trk.at_ctrl(k)
            rh = ft._flat_right(st)
            pos = Vector((st["pos_b"].x + rh.x * sd * (st["road_width"] * 0.5 + hw_s + extra),
                          st["pos_b"].y + rh.y * sd * (st["road_width"] * 0.5 + hw_s + extra),
                          max(0.2, st["pos_b"].z - 0.8)))
            if _is_clear_of_track(trk, pos.x, pos.y, 4.5):
                _add_chalet(g, pos, ft._face_dir(-rh.x * sd, -rh.y * sd), w, d, h)
        for k, sd in ((0.85, -1.0), (6.3, -1.0), (10.6, -1.0)):
            st = trk.at_ctrl(k)
            rh = ft._flat_right(st)
            kp = Vector((st["pos_b"].x + rh.x * sd * (st["road_width"] * 0.5 + hw_s + 10.5),
                         st["pos_b"].y + rh.y * sd * (st["road_width"] * 0.5 + hw_s + 10.5),
                         max(0.2, st["pos_b"].z - 0.4)))
            if _is_clear_of_track(trk, kp.x, kp.y, 2.5):
                _add_cocoa_kiosk(g, kp, ft._face_dir(-rh.x * sd, -rh.y * sd))
        for k, sd in ((0.2, -1.0), (2.3, 1.0), (5.0, 1.0), (8.4, 1.0), (11.8, -1.0)):
            st = trk.at_ctrl(k)
            rh = ft._flat_right(st)
            sp = Vector((st["pos_b"].x + rh.x * sd * (st["road_width"] * 0.5 + hw_s + 5.8),
                         st["pos_b"].y + rh.y * sd * (st["road_width"] * 0.5 + hw_s + 5.8),
                         max(0.2, st["pos_b"].z - 0.2)))
            if _is_clear_of_track(trk, sp.x, sp.y, 1.6):
                _add_snowman(g, sp, scale=1.05 + (k % 2) * 0.15)
        # Lush snow-laden spruce pine forest lining the full circuit!
        for i in range(54):
            k = (i * len(spec["ctrl"])) / 54.0
            sd = 1.0 if i % 2 == 0 else -1.0
            extra = 10.5 + (i % 4) * 5.0
            st = trk.at_ctrl(k)
            rh = ft._flat_right(st)
            tp = Vector((st["pos_b"].x + rh.x * sd * (st["road_width"] * 0.5 + hw_s + extra),
                         st["pos_b"].y + rh.y * sd * (st["road_width"] * 0.5 + hw_s + extra),
                         0.0))
            if _is_clear_of_track(trk, tp.x, tp.y, 3.0):
                _add_snow_pine(g, tp, h=7.4 + (i % 4) * 2.1)
        for k in (2.2, 5.0, 7.6, 10.8):
            _add_bunting_arch(g, trk.at_ctrl(k), "MAT_Wood", "MAT_Stone", "MAT_WarmBulb", ("MAT_CurbA", "MAT_CurbB", "MAT_AccentB", "MAT_WarmBulb"))
        for k, sd in ((1.5, -1.0), (8.9, -1.0)):
            st = trk.at_ctrl(k)
            rh = ft._flat_right(st)
            bp = st["pos_b"] + rh * (sd * (st["road_width"] * 0.5 + hw_s + 7.2))
            if _is_clear_of_track(trk, bp.x, bp.y, 1.8):
                _add_billboard(g, bp, ft._face_dir(-rh.x * sd, -rh.y * sd), "MAT_BbSnow", "MAT_Wood", "MAT_Stone", "MAT_CurbA")

    elif theme == "desert":
        # Central turquoise desert oasis pool surrounded by mesa cliff spire & palms!
        g.revolve_z([(46.0, 0.14), (42.0, 0.20)], 24, "MAT_OasisWater", center=(0.0, -6.0, 0.0), cap_top=True)
        g.revolve_z([(50.0, 0.06), (45.0, 0.15)], 24, "MAT_Foam", center=(0.0, -6.0, 0.0))
        _add_mesa(g, -68.0, -10.0, 26.0, 20.0, 32.0, 1.4)
        _add_mesa(g, 74.0, 22.0, 28.0, 22.0, 38.0, 2.8)
        _add_mesa(g, 18.0, 48.0, 20.0, 16.0, 24.0, 4.1)
        # Towering red rock mesa amphitheater all around the canyon horizon!
        for i in range(18):
            a = 2 * math.pi * i / 18.0
            r = 325.0 + (i % 3) * 48.0
            _add_mesa(g, math.cos(a) * r, math.sin(a) * r, 58.0 + (i % 3) * 16.0, 46.0, 44.0 + (i % 4) * 20.0, 0.8 * i)
        # Natural sculpted stratified sandstone arches spanning high over straights
        for k in (2.2, 7.6, 11.2):
            st = trk.at_ctrl(k)
            rh = ft._flat_right(st)
            p = st["pos_b"]
            span = st["road_width"] * 0.5 + hw_s + 5.8
            pts = [p + rh * (math.cos(math.pi * j / 12.0) * span) + Vector((0, 0, -1.0 + math.sin(math.pi * j / 12.0) * 16.5)) for j in range(13)]
            rads = [4.2 - 1.2 * math.sin(math.pi * j / 12.0) for j in range(13)]
            g.tube(pts, rads, 8, "MAT_Mesa", uv_scale=0.05)
        # Western Saloon & trading post town near start/finish + water tower + windmill!
        for k, sd, extra, w, d, h in (
            (0.55, -1.0, 16.5, 11.2, 8.0, 6.2), (1.3, -1.0, 17.5, 10.0, 7.8, 5.4), (12.6, -1.0, 16.5, 10.6, 8.0, 5.8),
            (6.5, -1.0, 17.0, 11.0, 8.2, 6.0), (9.0, 1.0, 17.5, 10.2, 7.8, 5.6),
        ):
            st = trk.at_ctrl(k)
            rh = ft._flat_right(st)
            pos = Vector((st["pos_b"].x + rh.x * sd * (st["road_width"] * 0.5 + hw_s + extra),
                          st["pos_b"].y + rh.y * sd * (st["road_width"] * 0.5 + hw_s + extra),
                          max(0.2, st["pos_b"].z - 0.6)))
            if _is_clear_of_track(trk, pos.x, pos.y, 4.5):
                _add_western_saloon(g, pos, ft._face_dir(-rh.x * sd, -rh.y * sd), w, d, h)
        st_wt = trk.at_ctrl(0.9)
        rh_wt = ft._flat_right(st_wt)
        wtp = st_wt["pos_b"] - rh_wt * (st_wt["road_width"] * 0.5 + hw_s + 21.0)
        if _is_clear_of_track(trk, wtp.x, wtp.y, 4.0):
            _add_water_tower(g, Vector((wtp.x, wtp.y, max(0.0, st_wt["pos_b"].z - 0.6))))
        st_wm = trk.at_ctrl(7.2)
        rh_wm = ft._flat_right(st_wm)
        wmp = st_wm["pos_b"] + rh_wm * (st_wm["road_width"] * 0.5 + hw_s + 16.0)
        if _is_clear_of_track(trk, wmp.x, wmp.y, 3.0):
            _add_desert_windmill(g, Vector((wmp.x, wmp.y, max(0.0, st_wm["pos_b"].z - 0.5))), ft._face_dir(-rh_wm.x, -rh_wm.y))
        # Rich saguaro cactus groves lining the desert highway
        for i in range(34):
            k = (i * len(spec["ctrl"])) / 34.0 + 0.15
            sd = 1.0 if i % 2 == 0 else -1.0
            extra = 6.2 + (i % 4) * 3.8
            st = trk.at_ctrl(k)
            rh = ft._flat_right(st)
            cp = Vector((st["pos_b"].x + rh.x * sd * (st["road_width"] * 0.5 + hw_s + extra),
                         st["pos_b"].y + rh.y * sd * (st["road_width"] * 0.5 + hw_s + extra),
                         max(0.0, st["pos_b"].z - 0.2)))
            if _is_clear_of_track(trk, cp.x, cp.y, 2.0):
                _add_saguaro(g, cp, scale=0.95 + (i % 3) * 0.25, rot_z=0.7 * i)
        # Vibrant floating canyon hot air balloons!
        for i, (bx, by, bz, sm, am) in enumerate((
            (-105.0, -52.0, 58.0, "MAT_Awning", "MAT_Teal"),
            (92.0, -68.0, 64.0, "MAT_CurbB", "MAT_CurbA"),
            (-24.0, 74.0, 70.0, "MAT_Teal", "MAT_AccentA"),
            (142.0, 56.0, 54.0, "MAT_Awning", "MAT_CurbB"),
            (-136.0, 88.0, 66.0, "MAT_AccentA", "MAT_CurbA"),
        )):
            _add_hot_air_balloon(g, Vector((bx, by, bz)), 1.5 + (i % 2) * 0.35, sm, am, "MAT_Wood", "MAT_Steel")
        for k, sd in ((1.6, 1.0), (8.6, -1.0)):
            st = trk.at_ctrl(k)
            rh = ft._flat_right(st)
            bp = st["pos_b"] + rh * (sd * (st["road_width"] * 0.5 + hw_s + 7.6))
            if _is_clear_of_track(trk, bp.x, bp.y, 1.8):
                _add_billboard(g, bp, ft._face_dir(-rh.x * sd, -rh.y * sd), "MAT_BbDesert", "MAT_Wood", "MAT_Mesa", "MAT_CurbA")

    else:
        # SKY PARK — Dreamy floating candy dessert kingdom!
        _add_candy_castle(g, Vector((-4.0, -4.0, 12.0)))
        # Floating sprinkled wafer dessert islands framing the rainbow loop!
        for idx, (ix, iy, iz, rx, ry, dp, cup, hou) in enumerate((
            (-188.0, -110.0, 18.0, 26.0, 20.0, 15.0, True, False),
            (-204.0, 54.0, 24.0, 30.0, 22.0, 18.0, False, True),
            (-84.0, 178.0, 22.0, 28.0, 22.0, 16.0, True, False),
            (108.0, 162.0, 26.0, 32.0, 24.0, 18.0, False, True),
            (204.0, 24.0, 20.0, 28.0, 22.0, 16.0, True, False),
            (176.0, -138.0, 16.0, 28.0, 22.0, 15.0, False, True),
            (20.0, -192.0, 14.0, 26.0, 20.0, 14.0, True, False),
            (58.0, 24.0, 16.0, 16.0, 14.0, 12.0, False, False),
        )):
            _add_dessert_island(g, ix, iy, iz, rx, ry, dp, 0.9 * idx, add_cupcake=cup, add_house=hou)
        # Whimsical candy carousel plaza tucked inside front-right curve!
        _add_carousel(g, Vector((58.0, 24.0, 17.5)))
        # Giant swirled lollipops flanking the floating rainbow track!
        for i in range(18):
            k = (i * len(spec["ctrl"])) / 18.0 + 0.35
            sd = 1.0 if i % 2 == 0 else -1.0
            st = trk.at_ctrl(k)
            rh = ft._flat_right(st)
            lp = st["pos_b"] + rh * (sd * (st["road_width"] * 0.5 + hw_s + 5.8 + (i % 2) * 3.0))
            if _is_clear_of_track(trk, lp.x, lp.y, 2.2):
                lm = ("MAT_StripePink", "MAT_StripeMint", "MAT_StripeGold")[i % 3]
                _add_lollipop(g, lp - Vector((0, 0, 1.5)), ft._face_dir(-rh.x * sd, -rh.y * sd), lm, scale=0.95 + (i % 3) * 0.22)
        # Striped hot-air balloon fleet soaring through the pastel candy clouds!
        for i in range(9):
            a = 2 * math.pi * i / 9.0
            bx, by, bz = math.cos(a) * 195.0, math.sin(a) * 170.0, 56.0 + (i % 3) * 14.0
            sm = ("MAT_StripePink", "MAT_StripeMint", "MAT_StripeGold")[i % 3]
            am = ("MAT_CurbB", "MAT_CurbA", "MAT_AccentB")[i % 3]
            _add_hot_air_balloon(g, Vector((bx, by, bz)), 1.65 + (i % 2) * 0.35, sm, am, "MAT_Biscuit", "MAT_Cream")
        # Candy-cane & rainbow checkpoint arches high overhead!
        for i in range(1, spec["checkpoints"] + 1):
            st = trk.at(trk.total * i / (spec["checkpoints"] + 1))
            rh = ft._flat_right(st)
            span = st["road_width"] * 0.5 + hw_s + 2.2
            pts = [st["pos_b"] + rh * (math.cos(math.pi * j / 14.0) * span) + Vector((0, 0, math.sin(math.pi * j / 14.0) * 11.4)) for j in range(15)]
            g.tube(pts, 0.85, 8, "MAT_StripePink" if i % 2 == 1 else "MAT_StripeMint", explicit_uv=True, v_repeat=3.0)
            pts2 = [st["pos_b"] + rh * (math.cos(math.pi * j / 14.0) * (span - 0.9)) + Vector((0, 0, math.sin(math.pi * j / 14.0) * 10.4)) for j in range(15)]
            g.tube(pts2, 0.38, 6, "MAT_Wood" if i % 2 == 1 else "MAT_AccentB")
        for k, sd in ((1.0, 1.0), (6.1, -1.0)):
            st = trk.at_ctrl(k)
            rh = ft._flat_right(st)
            bp = st["pos_b"] + rh * (sd * (st["road_width"] * 0.5 + hw_s + 6.4))
            if _is_clear_of_track(trk, bp.x, bp.y, 1.8):
                _add_billboard(g, bp, ft._face_dir(-rh.x * sd, -rh.y * sd), "MAT_BbCandy", "MAT_StripePink", "MAT_Icing", "MAT_Wood", base_drop=4.5)

    _add_themed_start_arch(g, trk.at(0.0), spec)
    ft._add_boost_and_ramps(g, plan)
    g.to_object(f"Track_{spec['id']}_Visual", mats, collection=c_visual, recalc_normals=False)


# ===========================================================================
# Dense, clearance-verified roadside prop instances
# ===========================================================================


def _place_instances_v03(trk: ft._Track, spec: dict, c_inst) -> None:
    theme = spec["theme"]
    counter: dict[str, int] = {}

    def add_abs(prop_id: str, pos, rot_z: float, scale: float, anim=None):
        idx = counter.get(prop_id, 0)
        counter[prop_id] = idx + 1
        ob = gray.add_empty(f"{prop_id}_{idx:02d}", pos, collection=c_inst, display_type="SINGLE_ARROW", display_size=0.6)
        ob.rotation_euler = (0.0, 0.0, rot_z)
        ob.scale = (scale, scale, scale)
        ob["prop_id"] = prop_id
        for key, value in (anim or {}).items():
            ob[key] = value

    def add(prop_id: str, k: float, d: float, scale: float = 1.0, rot=None, s=None, check_clear: float = 0.35):
        st = trk.at(trk.s_ctrl(k)) if s is None else trk.at(s)
        pos = st["pos_b"] + st["right_b"] * d
        if check_clear > 0.0 and not _is_clear_of_track(trk, pos.x, pos.y, check_clear):
            return False
        if rot is None:
            rh = ft._flat_right(st)
            rot = ft._face_dir(-rh.x * (1.0 if d > 0 else -1.0), -rh.y * (1.0 if d > 0 else -1.0))
        add_abs(prop_id, pos, rot, scale)
        return True

    hw = spec["shoulder"]
    n_ctrl = len(spec["ctrl"])

    if theme == "forest":
        for i in range(36):
            k = (i * n_ctrl) / 36.0 + 0.15
            sd = -1.0 if i % 2 == 0 else 1.0
            st = trk.at_ctrl(k)
            add("tree_pine", k, sd * (st["road_width"] * 0.5 + hw + 4.4 + (i % 3) * 1.8), 1.05 + 0.18 * (i % 3), rot=0.9 * i, check_clear=2.0)
        for i in range(14):
            k = (i * n_ctrl) / 14.0 + 0.35
            sd = 1.0 if i % 2 == 0 else -1.0
            st = trk.at_ctrl(k)
            add("lamp_post", k, sd * (st["road_width"] * 0.5 + hw + 1.55), 1.04, check_clear=0.8)
        for i in range(16):
            k = (i * n_ctrl) / 16.0 + 0.55
            sd = -1.0 if i % 2 == 0 else 1.0
            st = trk.at_ctrl(k)
            add("rock", k, sd * (st["road_width"] * 0.5 + hw + 5.8 + (i % 2) * 1.6), 1.45 + 0.32 * (i % 3), rot=1.1 * i, check_clear=2.2)
    elif theme == "snow":
        for i in range(28):
            k = (i * n_ctrl) / 28.0 + 0.2
            sd = -1.0 if i % 2 == 0 else 1.0
            st = trk.at_ctrl(k)
            add("tree_pine", k, sd * (st["road_width"] * 0.5 + hw + 4.6 + (i % 3) * 1.8), 1.08 + 0.16 * (i % 3), rot=0.85 * i, check_clear=2.0)
        for i in range(16):
            k = (i * n_ctrl) / 16.0 + 0.3
            sd = 1.0 if i % 2 == 0 else -1.0
            st = trk.at_ctrl(k)
            add("lamp_post", k, sd * (st["road_width"] * 0.5 + hw + 1.55), 1.05, check_clear=0.8)
        for i in range(12):
            k = (i * n_ctrl) / 12.0 + 0.6
            sd = -1.0 if i % 2 == 0 else 1.0
            st = trk.at_ctrl(k)
            add("rock", k, sd * (st["road_width"] * 0.5 + hw + 6.0), 1.5 + 0.3 * (i % 3), rot=1.2 * i, check_clear=2.2)
    elif theme == "desert":
        for i in range(26):
            k = (i * n_ctrl) / 26.0 + 0.2
            sd = -1.0 if i % 2 == 0 else 1.0
            st = trk.at_ctrl(k)
            add("rock", k, sd * (st["road_width"] * 0.5 + hw + 6.8 + (i % 3) * 2.0), 1.85 + 0.4 * (i % 3), rot=0.7 * i, check_clear=2.4)
        for i in range(12):
            k = (i * n_ctrl) / 12.0 + 0.35
            sd = 1.0 if i % 2 == 0 else -1.0
            st = trk.at_ctrl(k)
            add("lamp_post", k, sd * (st["road_width"] * 0.5 + hw + 1.6), 1.04, check_clear=0.8)
        # Lush palms ringing the central turquoise oasis pool!
        for i in range(8):
            a = 2 * math.pi * i / 8.0 + 0.3
            px = math.cos(a) * 51.0
            py = -6.0 + math.sin(a) * 51.0
            if _is_clear_of_track(trk, px, py, 3.0):
                add_abs("tree_palm", Vector((px, py, 0.2)), a + 0.5, 1.35 + (i % 2) * 0.2)
    else:
        for i in range(12):
            k = (i * n_ctrl) / 12.0 + 0.25
            sd = -1.0 if i % 2 == 0 else 1.0
            st = trk.at_ctrl(k)
            add("beach_umbrella", k, sd * (st["road_width"] * 0.5 + hw + 3.6), 1.05, rot=0.6 * i, check_clear=2.2)

    for s_off, side in [(-28.0, -1.0), (-28.0, 1.0), (260.0, -1.0), (620.0, 1.0)]:
        st = trk.at(s_off)
        add("spectator_stand", 0.0, side * (st["road_width"] * 0.5 + hw + 5.0), 1.05, s=s_off, check_clear=3.0)

    n_clouds = 20 if theme == "candy" else 8
    for i in range(n_clouds):
        st = trk.at_ctrl((i * n_ctrl) / n_clouds + 0.4)
        z_off = (-10.0 + (i % 3) * 4.5) if (theme == "candy" and i % 2 == 0) else (42.0 + (i % 4) * 7.0)
        dx = ((i % 5) - 2) * 26.0 if theme == "candy" else ((i % 3) - 1) * 14.0
        add_abs("cloud", st["pos_b"] + Vector((dx, 0.0, z_off)), 0.45 * i, 4.0 + 0.55 * (i % 4), {
            "anim_kind": "drift", "anim_speed": 0.025 + 0.007 * (i % 5), "anim_phase": 1.4 * i, "anim_amp": 8.0 + (i % 3) * 2.0,
        })
    print(f"[formal_tracks_v03] {spec['id']} instances: " + ", ".join(f"{k}={v}" for k, v in sorted(counter.items())))


def build_track_v03(spec: dict, path: Path) -> None:
    scene = gray.reset_scene()
    scene["display_name"] = spec["display"]
    scene.render.fps = FPS
    c_spline = gray.new_collection(scene, "TRACK_SPLINE")
    c_visual = gray.new_collection(scene, "TRACK_VISUAL")
    c_inst = gray.new_collection(scene, "TRACK_INSTANCES")
    c_trig = gray.new_collection(scene, "TRACK_TRIGGERS")

    scale = ft._fit_scale(spec)
    curve_obj = ft._make_curve(c_spline, spec, scale)
    trk = ft._sample_track(curve_obj, spec)
    plan = ft.place_triggers(trk, spec, c_trig)
    mats = _make_theme_mats(spec["theme"])
    _build_visual(trk, spec, mats, c_visual, plan)
    _place_instances_v03(trk, spec, c_inst)
    gray.save_blend(path)
    print(f"[formal_tracks_v03] saved stylized-PBR {spec['id']} -> {path}")
