#!/usr/bin/env python3
"""v0.3 themed formal tracks (Blender 5.3 Stylized-PBR):

* ``forest_trail``  — 苍翠林道越野 (forest_morning, 1080 m, 5 jumps, 5 pads, 12 boxes)
* ``snow_village``  — 雪山木屋小镇 (snow_dusk, 1120 m, 4 jumps, 4 pads, 12 boxes)
* ``desert_canyon`` — 赤岩峡谷环道 (desert_noon, 1240 m, 3 jumps, 8 pads, 12 boxes)
* ``sky_park``      — 云端糖果乐园 (sky_candy, 940 m, 6 jumps, 7 pads, 16 boxes)

Reuses the exact proven spline, strip, trigger, boost pad, ramp and validator
helpers from ``formal_tracks.py`` without touching any existing ``.blend``.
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


def _make_theme_mats(theme: str) -> dict:
    common = {
        "MAT_LineWhite": pk.make_pbr_mat("MAT_LineWhite", color=(0.98, 0.98, 0.98), roughness=0.45),
        "MAT_BoostPad": pk.make_boost_pad_mat(),
        "MAT_Ramp": pk.make_pbr_mat("MAT_Ramp", color=(1.0, 0.74, 0.14), emission=(1.0, 0.62, 0.10), emission_strength=0.65, roughness=0.28, coat=0.5),
        "MAT_Steel": pk.make_pbr_mat("MAT_Steel_V03", color=(0.95, 0.96, 0.99), roughness=0.25, metallic=0.45, coat=0.5),
        "MAT_WarmBulb": pk.make_pbr_mat("MAT_WarmBulb", color=(1.0, 0.95, 0.72), emission=(1.0, 0.85, 0.45), emission_strength=3.0, roughness=0.14),
    }
    if theme == "forest":
        return {
            **common,
            "MAT_Road": pk.make_pbr_mat("MAT_Road_Forest", albedo="asphalt_sunny_albedo.png", normal="asphalt_normal.png", roughness_map="asphalt_rough.png", color=(0.68, 0.62, 0.56)),
            "MAT_Shoulder": pk.make_pbr_mat("MAT_Shoulder_Forest", albedo="sand_albedo.png", normal="sand_normal.png", roughness_map="sand_rough.png", color=(0.62, 0.46, 0.30)),
            "MAT_CurbA": pk.make_pbr_mat("MAT_Curb_Moss", color=(0.30, 0.64, 0.24), roughness=0.68),
            "MAT_CurbB": pk.make_pbr_mat("MAT_Curb_Cream", color=(0.94, 0.90, 0.76), roughness=0.62),
            "MAT_Ground": pk.make_pbr_mat("MAT_Ground_Forest", albedo="grass_albedo.png", normal="grass_normal.png", roughness_map="grass_rough.png", color=(0.45, 0.68, 0.34)),
            "MAT_Wood": pk.make_pbr_mat("MAT_Wood_Forest", albedo="wood_albedo.png", normal="wood_normal.png", roughness_map="wood_rough.png"),
            "MAT_AccentA": pk.make_pbr_mat("MAT_PineDark", color=(0.14, 0.44, 0.22), roughness=0.78),
            "MAT_AccentB": pk.make_pbr_mat("MAT_RoofRed", color=(0.76, 0.28, 0.18), roughness=0.68),
            "MAT_Banner": pk.make_pbr_mat("MAT_StartBanner_Forest", albedo="start_banner_seaside.png", roughness=0.45, double_sided=True),
        }
    if theme == "snow":
        return {
            **common,
            "MAT_Road": pk.make_pbr_mat("MAT_Road_Snow", albedo="asphalt_albedo.png", normal="asphalt_normal.png", roughness_map="asphalt_rough.png", color=(0.74, 0.80, 0.90)),
            "MAT_Shoulder": pk.make_pbr_mat("MAT_Shoulder_Snow", color=(0.94, 0.97, 1.0), roughness=0.58),
            "MAT_CurbA": pk.make_pbr_mat("MAT_Curb_Ice", color=(0.34, 0.78, 0.98), roughness=0.22, coat=0.75),
            "MAT_CurbB": pk.make_pbr_mat("MAT_Curb_Snow", color=(0.98, 0.99, 1.0), roughness=0.45),
            "MAT_Ground": pk.make_pbr_mat("MAT_Ground_Snow", color=(0.90, 0.94, 1.0), roughness=0.62),
            "MAT_Wood": pk.make_pbr_mat("MAT_Wood_Snow", albedo="wood_albedo.png", normal="wood_normal.png", roughness_map="wood_rough.png", color=(0.68, 0.46, 0.30)),
            "MAT_AccentA": pk.make_pbr_mat("MAT_ChaletGlow", color=(1.0, 0.88, 0.56), emission=(1.0, 0.78, 0.32), emission_strength=2.2, roughness=0.2),
            "MAT_AccentB": pk.make_pbr_mat("MAT_RoofBerry", color=(0.74, 0.20, 0.28), roughness=0.65),
            "MAT_Banner": pk.make_pbr_mat("MAT_StartBanner_Snow", albedo="start_banner_neon.png", roughness=0.42, double_sided=True),
        }
    if theme == "desert":
        return {
            **common,
            "MAT_Road": pk.make_pbr_mat("MAT_Road_Desert", albedo="asphalt_sunny_albedo.png", normal="asphalt_normal.png", roughness_map="asphalt_rough.png", color=(0.78, 0.68, 0.58)),
            "MAT_Shoulder": pk.make_pbr_mat("MAT_Shoulder_Sand", albedo="sand_albedo.png", normal="sand_normal.png", roughness_map="sand_rough.png", color=(0.98, 0.78, 0.54)),
            "MAT_CurbA": pk.make_pbr_mat("MAT_Curb_Terra", color=(0.86, 0.34, 0.20), roughness=0.62),
            "MAT_CurbB": pk.make_pbr_mat("MAT_Curb_Sand", color=(1.0, 0.88, 0.62), roughness=0.58),
            "MAT_Ground": pk.make_pbr_mat("MAT_Ground_Desert", albedo="sand_albedo.png", normal="sand_normal.png", roughness_map="sand_rough.png", color=(0.92, 0.66, 0.42)),
            "MAT_Wood": pk.make_pbr_mat("MAT_Mesa_Red", albedo="rock_albedo.png", normal="rock_normal.png", roughness_map="rock_rough.png", color=(0.82, 0.38, 0.24)),
            "MAT_AccentA": pk.make_pbr_mat("MAT_Mesa_Ochre", color=(0.92, 0.54, 0.28), roughness=0.78),
            "MAT_AccentB": pk.make_pbr_mat("MAT_Cactus", color=(0.24, 0.62, 0.30), roughness=0.74),
            "MAT_Banner": pk.make_pbr_mat("MAT_StartBanner_Desert", albedo="start_banner_seaside.png", roughness=0.45, double_sided=True),
        }
    # candy / sky_park
    return {
        **common,
        "MAT_Road": pk.make_pbr_mat("MAT_Road_Candy", albedo="asphalt_sunny_albedo.png", normal="asphalt_normal.png", roughness_map="asphalt_rough.png", color=(0.90, 0.84, 0.98), roughness=0.42),
        "MAT_Shoulder": pk.make_pbr_mat("MAT_Shoulder_Candy", color=(1.0, 0.72, 0.86), roughness=0.48),
        "MAT_CurbA": pk.make_pbr_mat("MAT_Curb_CandyPink", color=(1.0, 0.38, 0.70), roughness=0.30, coat=0.6),
        "MAT_CurbB": pk.make_pbr_mat("MAT_Curb_CandyCyan", color=(0.26, 0.90, 0.98), roughness=0.30, coat=0.6),
        "MAT_Ground": pk.make_pbr_mat("MAT_Ground_Cloud", color=(0.96, 0.97, 1.0), roughness=0.82),
        "MAT_Wood": pk.make_pbr_mat("MAT_CandyGold", color=(1.0, 0.84, 0.26), roughness=0.26, coat=0.7),
        "MAT_AccentA": pk.make_pbr_mat("MAT_CandyMint", color=(0.30, 0.92, 0.72), roughness=0.28, coat=0.65),
        "MAT_AccentB": pk.make_pbr_mat("MAT_CandyPurple", color=(0.72, 0.36, 0.98), roughness=0.28, coat=0.65),
        "MAT_Banner": pk.make_pbr_mat("MAT_StartBanner_Candy", albedo="start_banner_seaside.png", roughness=0.36, double_sided=True),
    }


def _add_generic_start_arch(g: pk.PbrGeo, st: dict) -> None:
    hw = st["road_width"] * 0.5 + st["shoulder_width"] + 1.15
    rh = ft._flat_right(st)
    tf = ft._flat_tangent(st)
    p = st["pos_b"]
    L = p - rh * hw
    R = p + rh * hw
    for base in (L, R):
        g.tube([base + Vector((0, 0, -0.5)), base + Vector((0, 0, 8.6))], [0.68, 0.52], 12, "MAT_Wood")
        g.sphere(base + Vector((0, 0, 9.0)), 0.66, 0.66, 0.66, "MAT_CurbA", segs=12, rings=8)
    th = 0.38
    g.quad(L + Vector((0, 0, 5.8)) + tf * th, R + Vector((0, 0, 5.8)) + tf * th,
           R + Vector((0, 0, 9.2)) + tf * th, L + Vector((0, 0, 9.2)) + tf * th,
           "MAT_Banner", [(0, 0), (1, 0), (1, 1), (0, 1)])
    g.quad(R + Vector((0, 0, 5.8)) - tf * th, L + Vector((0, 0, 5.8)) - tf * th,
           L + Vector((0, 0, 9.2)) - tf * th, R + Vector((0, 0, 9.2)) - tf * th,
           "MAT_Banner", [(0, 0), (1, 0), (1, 1), (0, 1)])
    for z in (5.6, 9.35):
        g.tube([L + Vector((0, 0, z)), R + Vector((0, 0, z))], 0.24, 10, "MAT_CurbB")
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


def _build_visual(trk: ft._Track, spec: dict, mats: dict, c_visual, plan: dict) -> None:
    theme = spec["theme"]
    g = pk.PbrGeo()
    hw_s = spec["shoulder"]

    # 1. Asphalt / themed road deck + shoulders + raised alternating curbs
    ft._add_strip(g, trk,
                  lambda st: ft._pt(st, -st["road_width"] * 0.5, 0.0),
                  lambda st: ft._pt(st, st["road_width"] * 0.5, 0.0),
                  "MAT_Road", u_scale=0.14, v_scale=0.14)
    for sd in (-1.0, 1.0):
        ft._add_strip(g, trk,
                      lambda st, s=sd: ft._pt(st, s * (st["road_width"] * 0.5 + (0.0 if s > 0 else hw_s)), 0.015),
                      lambda st, s=sd: ft._pt(st, s * (st["road_width"] * 0.5 + (hw_s if s > 0 else 0.0)), 0.015),
                      "MAT_Shoulder", u_scale=0.16, v_scale=0.16)
        ft._add_strip(g, trk,
                      lambda st, s=sd: ft._pt(st, s * (st["road_width"] * 0.5 - 0.12), 0.04),
                      lambda st, s=sd: ft._pt(st, s * (st["road_width"] * 0.5 + 0.18), 0.04),
                      "MAT_LineWhite")
        ft._add_strip(g, trk,
                      lambda st, s=sd: ft._pt(st, s * (st["road_width"] * 0.5 + (0.18 if s > 0 else 0.92)), 0.075),
                      lambda st, s=sd: ft._pt(st, s * (st["road_width"] * 0.5 + (0.92 if s > 0 else 0.18)), 0.075),
                      "MAT_CurbA",
                      mat_fn=lambda i, _st: "MAT_CurbA" if (i // 2) % 2 == 0 else "MAT_CurbB")
        # Outer retaining skirt downward to ground
        ft._add_strip(g, trk,
                      lambda st, s=sd: ft._pt(st, s * (st["road_width"] * 0.5 + hw_s), 0.01),
                      lambda st, s=sd: Vector((ft._pt(st, s * (st["road_width"] * 0.5 + hw_s + 0.8), 0.0).x,
                                               ft._pt(st, s * (st["road_width"] * 0.5 + hw_s + 0.8), 0.0).y,
                                               -1.0 if theme != "candy" else st["pos_b"].z - 2.6)),
                      "MAT_Wood" if theme in ("forest", "desert") else "MAT_Shoulder",
                      flip=(sd < 0), ensure_up=False)

    # Center dashed stripe
    for i in range(0, len(trk.stations), 2):
        a = trk.stations[i]
        b = trk.stations[(i + 1) % len(trk.stations)]
        g.quad(
            ft._pt(a, -0.14, 0.042), ft._pt(a, 0.14, 0.042),
            ft._pt(b, 0.14, 0.042), ft._pt(b, -0.14, 0.042),
            "MAT_LineWhite",
        )

    # 2. Vast world floor (below track!)
    if theme != "candy":
        S = 680.0
        g.quad((-S, -S, 0.0), (S, -S, 0.0), (S, S, 0.0), (-S, S, 0.0),
               "MAT_Ground", [(0, 0), (24, 0), (24, 24), (0, 24)])
    else:
        # Sky park: soft cloud sea far below the rainbow track
        S = 650.0
        g.quad((-S, -S, -6.0), (S, -S, -6.0), (S, S, -6.0), (-S, S, -6.0),
               "MAT_Ground", [(0, 0), (16, 0), (16, 16), (0, 16)])

    # 3. Theme-defining landmarks & horizon silhouettes
    if theme == "forest":
        for i in range(18):
            a = 2 * math.pi * i / 18.0
            r = 295.0 + (i % 3) * 42.0
            h = 34.0 + (i % 4) * 14.0
            g.revolve_z([(56.0, 0.0), (34.0, h * 0.6), (12.0, h), (0.5, h + 3.0)], 12,
                        "MAT_AccentA" if i % 2 == 0 else "MAT_Ground",
                        center=(math.cos(a) * r, math.sin(a) * r, -1.0))
        # Cozy timber cabins near start/finish
        for side in (-1.0, 1.0):
            st = trk.at_ctrl(0.5 if side > 0 else 13.5)
            pos = st["pos_b"] + ft._flat_right(st) * (side * 22.0)
            g.beveled_box(pos + Vector((0, 0, 2.4)), (4.8, 3.8, 2.4), "MAT_Wood", bevel=0.14)
            g.revolve_z([(6.0, 4.6), (0.5, 8.4)], 4, "MAT_AccentB", center=(pos.x, pos.y, pos.z))

    elif theme == "snow":
        for i in range(20):
            a = 2 * math.pi * i / 20.0
            r = 315.0 + (i % 3) * 45.0
            h = 52.0 + (i % 5) * 18.0
            cx, cy = math.cos(a) * r, math.sin(a) * r
            g.revolve_z([(62.0, 0.0), (32.0, h * 0.62), (10.0, h * 0.9), (0.5, h)], 10,
                        "MAT_Shoulder", center=(cx, cy, -1.0))
        # Alpine chalets with warm glowing golden windows!
        for k, side in [(0.4, 1.0), (1.8, -1.0), (6.5, 1.0), (9.5, -1.0), (12.2, 1.0)]:
            st = trk.at_ctrl(k)
            pos = st["pos_b"] + ft._flat_right(st) * (side * 21.0)
            rz = ft._face_dir(st["tangent_b"].x, st["tangent_b"].y)
            g.beveled_box(pos + Vector((0, 0, 2.8)), (4.6, 4.0, 2.8), "MAT_Wood", bevel=0.12, rot_z=rz)
            g.beveled_box(pos + Vector((0, 0, 2.9)) - ft._flat_right(st) * (side * 4.55), (0.14, 1.8, 1.1), "MAT_AccentA", bevel=0.04, rot_z=rz)
            g.revolve_z([(6.4, 5.4), (0.5, 9.2)], 4, "MAT_AccentB", center=(pos.x, pos.y, pos.z))

    elif theme == "desert":
        # Towering layered terracotta mesas around the canyon rim
        for i in range(16):
            a = 2 * math.pi * i / 16.0
            r = 330.0 + (i % 3) * 46.0
            h = 36.0 + (i % 4) * 16.0
            cx, cy = math.cos(a) * r, math.sin(a) * r
            g.revolve_z([(52.0, 0.0), (42.0, h * 0.48), (34.0, h * 0.55), (28.0, h)], 10,
                        "MAT_Wood" if i % 2 == 0 else "MAT_AccentA", center=(cx, cy, -1.0))
        # Natural sandstone arches spanning overhead across straightaways
        for k in (2.2, 7.6, 11.2):
            st = trk.at_ctrl(k)
            rh = ft._flat_right(st)
            p = st["pos_b"]
            pts = []
            for t_i in range(11):
                ang = math.pi * t_i / 10.0
                pts.append(p + rh * (math.cos(ang) * 14.5) + Vector((0, 0, math.sin(ang) * 12.5)))
            g.tube(pts, 2.6, 8, "MAT_Wood")
        # Stylized cacti lining desert shoulder
        for i, k in enumerate([0.8, 1.6, 3.0, 4.4, 5.8, 7.0, 8.8, 10.2, 12.0]):
            st = trk.at_ctrl(k)
            sd = 1.0 if i % 2 == 0 else -1.0
            pos = st["pos_b"] + ft._flat_right(st) * (sd * 15.5)
            g.tube([pos, pos + Vector((0, 0, 5.2))], [0.65, 0.58], 8, "MAT_AccentB")
            g.tube([pos + Vector((0, 0, 2.6)), pos + ft._flat_right(st) * 1.4 + Vector((0, 0, 3.2)), pos + ft._flat_right(st) * 1.4 + Vector((0, 0, 4.5))], 0.42, 8, "MAT_AccentB")

    else:
        # Sky park: giant lollipops + floating hot-air balloons + rainbow arches!
        for i, k in enumerate([0.8, 2.4, 4.0, 5.8, 7.4, 9.2]):
            st = trk.at_ctrl(k)
            sd = 1.0 if i % 2 == 0 else -1.0
            pos = st["pos_b"] + ft._flat_right(st) * (sd * 14.5)
            g.tube([pos + Vector((0, 0, -4.0)), pos + Vector((0, 0, 12.0))], 0.48, 8, "MAT_CurbB")
            candy_mat = ("MAT_CurbA", "MAT_AccentA", "MAT_AccentB", "MAT_Wood")[i % 4]
            g.sphere(pos + Vector((0, 0, 13.8)), 3.2, 1.3, 3.2, candy_mat, segs=14, rings=10)
        for i in range(8):
            a = 2 * math.pi * i / 8.0
            bx, by, bz = math.cos(a) * 195.0, math.sin(a) * 170.0, 58.0 + (i % 3) * 12.0
            bmat = ("MAT_CurbA", "MAT_CurbB", "MAT_Wood", "MAT_AccentB")[i % 4]
            g.sphere((bx, by, bz), 11.0, 11.0, 14.0, bmat, segs=14, rings=10)
            g.beveled_box((bx, by, bz - 17.0), (2.2, 2.2, 1.8), "MAT_Wood", bevel=0.2)
        for i in range(1, spec["checkpoints"] + 1):
            st = trk.at(trk.total * i / (spec["checkpoints"] + 1))
            rh = ft._flat_right(st)
            pts = [st["pos_b"] + rh * (math.cos(math.pi * j / 12.0) * 10.6) + Vector((0, 0, math.sin(math.pi * j / 12.0) * 9.2)) for j in range(13)]
            g.tube(pts, 0.48, 8, "MAT_CurbB" if i % 2 == 0 else "MAT_Wood")

    _add_generic_start_arch(g, trk.at(0.0))
    ft._add_boost_and_ramps(g, plan)
    g.to_object(f"Track_{spec['id']}_Visual", mats, collection=c_visual, recalc_normals=False)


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

    def add(prop_id: str, k: float, d: float, scale: float = 1.0, rot=None, s=None):
        st = trk.at(trk.s_ctrl(k)) if s is None else trk.at(s)
        pos = st["pos_b"] + st["right_b"] * d
        if rot is None:
            rh = ft._flat_right(st)
            rot = ft._face_dir(-rh.x * (1.0 if d > 0 else -1.0), -rh.y * (1.0 if d > 0 else -1.0))
        add_abs(prop_id, pos, rot, scale)

    hw = spec["shoulder"]
    if theme in ("forest", "snow"):
        for i in range(18):
            k = (i * len(spec["ctrl"])) / 18.0
            sd = -1.0 if i % 2 == 0 else 1.0
            st = trk.at_ctrl(k)
            add("tree_pine", k, sd * (st["road_width"] * 0.5 + hw + 4.0 + (i % 3) * 1.4), 1.05 + 0.14 * (i % 3), rot=0.9 * i)
        for i in range(6):
            k = (i * len(spec["ctrl"])) / 6.0 + 0.4
            sd = 1.0 if i % 2 == 0 else -1.0
            st = trk.at_ctrl(k)
            add("lamp_post", k, sd * (st["road_width"] * 0.5 + hw + 1.15), 1.05)
        for i in range(6):
            k = (i * len(spec["ctrl"])) / 6.0 + 1.1
            sd = -1.0 if i % 2 == 0 else 1.0
            st = trk.at_ctrl(k)
            add("rock", k, sd * (st["road_width"] * 0.5 + hw + 5.8), 1.4 + 0.3 * (i % 3), rot=1.1 * i)
    elif theme == "desert":
        for i in range(10):
            k = (i * len(spec["ctrl"])) / 10.0 + 0.3
            sd = -1.0 if i % 2 == 0 else 1.0
            st = trk.at_ctrl(k)
            add("rock", k, sd * (st["road_width"] * 0.5 + hw + 6.4), 1.9 + 0.4 * (i % 3), rot=0.7 * i)
        for i in range(6):
            k = (i * len(spec["ctrl"])) / 6.0 + 0.5
            sd = 1.0 if i % 2 == 0 else -1.0
            st = trk.at_ctrl(k)
            add("beach_umbrella", k, sd * (st["road_width"] * 0.5 + hw + 4.2), 1.1, rot=0.5 * i)
    else:
        for i in range(8):
            k = (i * len(spec["ctrl"])) / 8.0 + 0.2
            sd = -1.0 if i % 2 == 0 else 1.0
            st = trk.at_ctrl(k)
            add("beach_umbrella", k, sd * (st["road_width"] * 0.5 + hw + 2.8), 1.05, rot=0.6 * i)

    for s_off, side in [(-28.0, -1.0), (-28.0, 1.0)]:
        st = trk.at(s_off)
        add("spectator_stand", 0.0, side * (st["road_width"] * 0.5 + hw + 4.2), 1.05, s=s_off)
    for i in range(4):
        st = trk.at_ctrl((i * len(spec["ctrl"])) / 4.0 + 1.0)
        add_abs("cloud", st["pos_b"] + Vector((0.0, 0.0, 38.0 + i * 4.0)), 0.4 * i, 3.8 + 0.4 * i, {
            "anim_kind": "drift", "anim_speed": 0.03 + 0.008 * i, "anim_phase": 1.6 * i, "anim_amp": 7.5,
        })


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
    print(f"[formal_tracks_v03] saved {spec['id']} -> {path}")
