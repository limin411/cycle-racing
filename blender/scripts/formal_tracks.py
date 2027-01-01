#!/usr/bin/env python3
"""Stylized-PBR formal themed tracks: sunny seaside resort & rain-slick neon city.

Preserves the exact exporter/validator spline contract (``TRACK_SPLINE``,
``TRACK_VISUAL``, ``TRACK_INSTANCES``, ``TRACK_TRIGGERS``, ``Track_Centerline``)
while upgrading every single surface, building, landmark, and horizon with real
CC0 PBR maps, bespoke AI-illustrated facades/banners/billboards, and sculpted
hero architecture (Mediterranean village, boardwalk pier + Ferris wheel,
lighthouse island, distant coastal mountains; 56+ layered glass skyscrapers,
skybridges, holographic checkpoint rings, wet rain-slick highway viaduct).
"""

from __future__ import annotations

import math
import sys
from pathlib import Path

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

import bpy  # noqa: E402
from common.spline import (  # noqa: E402
    build_cumulative_lengths,
    sample_at_arclength,
    sample_curve_control_points,
)
from export_track import build_frames  # noqa: E402
from mathutils import Vector  # noqa: E402
from mathutils.geometry import interpolate_bezier  # noqa: E402

import create_graybox_samples as gray  # noqa: E402
import pbr_kit as pk  # noqa: E402

REPO_ROOT = Path(__file__).resolve().parents[2]
TRACKS_DIR = REPO_ROOT / "blender" / "tracks"

FPS = 30
TRACK_TARGET_STEP = 2.0
CURVE_RESOLUTION_U = 12
SEA_LEVEL = 0.80

TRACK_SPECS = [
    {
        "id": "sunny_seaside",
        "display": "阳光海滨环道",
        "default_laps": 2,
        "sky_preset": "sunny_day",
        "hidden_in_lobby": False,
        "theme": "seaside",
        "base_width": 12.2,
        "shoulder": 2.6,
        "target_length": 1000.0,
        "checkpoints": 5,
        "ctrl": [
            (60, -110, 3.0, 1.00, 0.00),
            (0, -110, 3.0, 1.02, 0.00),
            (-60, -110, 3.2, 1.05, 0.01),
            (-115, -95, 4.0, 1.08, 0.05),
            (-145, -50, 7.0, 1.10, 0.09),
            (-140, 10, 11.4, 1.06, 0.07),
            (-110, 65, 14.0, 1.00, 0.05),
            (-65, 95, 13.4, 0.98, 0.04),
            (-20, 78, 10.6, 1.02, -0.03),
            (25, 102, 7.8, 1.06, 0.05),
            (70, 108, 5.6, 1.08, 0.06),
            (105, 85, 4.4, 1.10, 0.09),
            (100, 45, 3.2, 1.05, 0.08),
            (125, 10, 2.5, 1.00, -0.04),
            (140, -35, 3.8, 0.98, 0.02),
            (135, -80, 2.6, 1.00, 0.03),
            (105, -105, 2.7, 1.02, 0.06),
        ],
        "zones": {
            "boardwalk": (-1.6, 2.6),
            "hill": (4.2, 7.8),
            "causeway": (12.9, 15.9),
        },
        "boost_pads": [(1.2, 2.8), (3.5, -2.8), (5.3, 2.6), (8.6, -2.6), (10.6, 2.8), (16.5, -2.8)],
        "ramps": [(1.9, 0.0), (7.3, -1.6), (13.9, 1.6)],
        "crosswinds": [(6.0, 36.0, 3.8), (13.1, 38.0, -4.2), (15.2, 38.0, 4.0)],
        "box_groups": [(2.3, [-3.0, 0.0, 3.0]), (5.0, [-3.0, 0.0, 3.0]), (9.0, [-3.0, 0.0, 3.0]), (12.2, [-3.0, 0.0, 3.0])],
    },
    {
        "id": "neon_city",
        "display": "霓虹都市立交",
        "default_laps": 2,
        "sky_preset": "neon_night",
        "hidden_in_lobby": False,
        "theme": "neon",
        "base_width": 11.6,
        "shoulder": 1.9,
        "target_length": 1000.0,
        "checkpoints": 5,
        "ctrl": [
            (-110, -102, 12.6, 1.00, 0.00),
            (-160, -100, 12.6, 1.03, 0.01),
            (-197, -76, 11.8, 1.06, 0.06),
            (-212, -30, 10.6, 1.09, 0.09),
            (-200, 25, 9.0, 1.08, 0.09),
            (-168, 70, 7.2, 1.04, 0.07),
            (-118, 94, 5.9, 1.00, 0.05),
            (-66, 88, 4.8, 0.98, 0.03),
            (-28, 55, 4.2, 0.97, 0.01),
            (0, 0, 4.0, 1.00, 0.00),
            (28, -50, 4.5, 1.02, -0.02),
            (62, -88, 5.6, 1.05, -0.06),
            (110, -98, 7.2, 1.08, -0.08),
            (155, -75, 8.8, 1.10, -0.09),
            (176, -30, 10.4, 1.10, -0.09),
            (166, 25, 12.0, 1.06, -0.08),
            (130, 72, 13.0, 1.02, -0.06),
            (85, 90, 13.2, 1.00, -0.04),
            (38, 58, 12.8, 0.99, -0.02),
            (0, 0, 12.6, 1.00, 0.00),
            (-22, -42, 12.6, 1.02, 0.01),
            (-48, -78, 12.6, 1.04, 0.04),
            (-72, -97, 12.6, 1.02, 0.03),
        ],
        "zones": {"flyover": (19.0, 19.0), "underpass": (9.0, 9.0)},
        "boost_pads": [(1.5, 2.8), (3.5, -2.8), (6.5, 2.8), (11.5, -2.8), (14.5, 2.8), (21.0, -2.8)],
        "ramps": [(2.6, 0.0), (12.5, -1.6), (17.5, 1.6)],
        "crosswinds": [(5.5, 36.0, 4.2), (10.5, 36.0, -4.0), (16.5, 36.0, 4.4)],
        "box_groups": [(4.5, [-3.0, 0.0, 3.0]), (7.4, [-3.0, 0.0, 3.0]), (13.5, [-3.0, 0.0, 3.0]), (20.3, [-3.0, 0.0, 3.0])],
    },
]


# ===========================================================================
# Maths & spline sampling
# ===========================================================================


def _clamp01(t: float) -> float:
    return 0.0 if t <= 0.0 else 1.0 if t >= 1.0 else t


def _smooth(t: float) -> float:
    t = _clamp01(t)
    return t * t * (3.0 - 2.0 * t)


def _zone(s: float, s0: float, s1: float, ramp: float, total: float) -> float:
    if s0 <= s1:
        if s < s0 - ramp or s > s1 + ramp:
            return 0.0
        if s < s0:
            return _smooth((s - (s0 - ramp)) / ramp)
        if s > s1:
            return _smooth((s1 + ramp - s) / ramp)
        return 1.0
    return max(_zone(s, s0, total, ramp, total), _zone(s, 0.0, s1, ramp, total))


def _face_dir(dx: float, dy: float) -> float:
    return math.atan2(dx, -dy)


def _pt(st: dict, d: float, lift: float = 0.0) -> Vector:
    return st["pos_b"] + st["right_b"] * d + st["up_b"] * lift


def _flat_right(st: dict) -> Vector:
    v = Vector((st["right_b"].x, st["right_b"].y, 0.0))
    return v.normalized() if v.length > 1e-6 else Vector((1.0, 0.0, 0.0))


def _flat_tangent(st: dict) -> Vector:
    v = Vector((st["tangent_b"].x, st["tangent_b"].y, 0.0))
    return v.normalized() if v.length > 1e-6 else Vector((0.0, -1.0, 0.0))


class _Track:
    def __init__(self, stations, step, total, ctrl_s, n_ctrl):
        self.stations = stations
        self.n = len(stations)
        self.step = step
        self.total = total
        self.ctrl_s = ctrl_s
        self.n_ctrl = n_ctrl

    def s_ctrl(self, k: float) -> float:
        m = self.n_ctrl
        k = k % m
        i = int(math.floor(k))
        f = k - i
        a = self.ctrl_s[i]
        b = self.ctrl_s[(i + 1) % m]
        if b < a:
            b += self.total
        return (a + (b - a) * f) % self.total

    def at(self, s: float) -> dict:
        s = s % self.total
        f = s / self.step
        i = int(math.floor(f)) % self.n
        j = (i + 1) % self.n
        t = f - math.floor(f)
        a, b = self.stations[i], self.stations[j]
        out = {
            "s": s,
            "pos_b": a["pos_b"].lerp(b["pos_b"], t),
            "tangent_b": a["tangent_b"].lerp(b["tangent_b"], t).normalized(),
            "right_b": a["right_b"].lerp(b["right_b"], t).normalized(),
            "up_b": a["up_b"].lerp(b["up_b"], t).normalized(),
            "road_width": a["road_width"] + (b["road_width"] - a["road_width"]) * t,
            "shoulder_width": a["shoulder_width"] + (b["shoulder_width"] - a["shoulder_width"]) * t,
            "curvature": a["curvature"] + (b["curvature"] - a["curvature"]) * t,
        }
        for key in ("bw", "hill", "cw"):
            if key in a:
                out[key] = a[key] + (b[key] - a[key]) * t
        return out

    def at_ctrl(self, k: float) -> dict:
        return self.at(self.s_ctrl(k))


def _ctrl_points(spec: dict, scale: float) -> list:
    return [Vector((x * scale, y * scale, z)) for x, y, z, _w, _b in spec["ctrl"]]


def _ctrl_tangents(pts: list) -> list:
    n = len(pts)
    out = []
    for i in range(n):
        d = pts[(i + 1) % n] - pts[(i - 1) % n]
        out.append(d.normalized() if d.length > 1e-6 else Vector((0.0, -1.0, 0.0)))
    return out


def _dense_polyline(spec: dict, scale: float, subdiv: int) -> list:
    pts = _ctrl_points(spec, scale)
    tans = _ctrl_tangents(pts)
    n = len(pts)
    out = []
    for i in range(n):
        a, b = pts[i], pts[(i + 1) % n]
        h = (b - a).length / 3.0
        seg = interpolate_bezier(a, a + tans[i] * h, b - tans[(i + 1) % n] * h, b, subdiv + 1)
        out.extend(seg[:-1])
    return out


def _fit_scale(spec: dict) -> float:
    scale = 1.0
    for _ in range(5):
        poly = _dense_polyline(spec, scale, 16)
        length = sum((poly[(i + 1) % len(poly)] - poly[i]).length for i in range(len(poly)))
        scale *= spec["target_length"] / length
    return scale


def _make_curve(coll, spec: dict, scale: float):
    pts = _ctrl_points(spec, scale)
    tans = _ctrl_tangents(pts)
    data = bpy.data.curves.new("Track_Centerline", type="CURVE")
    data.dimensions = "3D"
    data.resolution_u = CURVE_RESOLUTION_U
    data.twist_mode = "Z_UP"
    sp = data.splines.new("BEZIER")
    sp.use_cyclic_u = True
    sp.bezier_points.add(len(pts) - 1)
    n = len(pts)
    for i, (_x, _y, _z, w_mul, bank) in enumerate(spec["ctrl"]):
        bp = sp.bezier_points[i]
        bp.co = pts[i]
        h_prev = (pts[i] - pts[(i - 1) % n]).length / 3.0
        h_next = (pts[(i + 1) % n] - pts[i]).length / 3.0
        bp.handle_left_type = "FREE"
        bp.handle_right_type = "FREE"
        bp.handle_left = pts[i] - tans[i] * h_prev
        bp.handle_right = pts[i] + tans[i] * h_next
        bp.radius = w_mul
        bp.tilt = bank
    obj = bpy.data.objects.new("Track_Centerline", data)
    coll.objects.link(obj)
    obj["default_width"] = float(spec["base_width"])
    obj["shoulder_width"] = float(spec["shoulder"])
    obj["default_laps"] = int(spec["default_laps"])
    obj["sky_preset"] = spec["sky_preset"]
    obj["hidden_in_lobby"] = bool(spec["hidden_in_lobby"])
    obj["display_name"] = spec["display"]
    return obj


def _sample_track(curve_obj, spec: dict) -> _Track:
    dense, cyclic = sample_curve_control_points(curve_obj)
    cum = build_cumulative_lengths(dense, cyclic)
    total = cum[-1]
    count = max(16, int(round(total / TRACK_TARGET_STEP)))
    step = total / count
    raw = []
    for i in range(count):
        p, r, t = sample_at_arclength(dense, cum, cyclic, (i * step) % total)
        raw.append({"pos_b": p, "radius": r, "tilt": t})
    stations = build_frames(raw, step, spec["base_width"], spec["shoulder"])
    ctrl_s = [round((i * total) / len(spec["ctrl"]), 3) for i in range(len(spec["ctrl"]))]
    # Match exact curve parameter arclengths for control points
    pts_scaled = [bp.co.copy() for bp in curve_obj.data.splines[0].bezier_points]
    from common.spline import nearest_arclength
    ctrl_s = [nearest_arclength(dense, cum, cyclic, p) for p in pts_scaled]
    s0 = ctrl_s[0]
    ctrl_s = [(s - s0) % total for s in ctrl_s]
    raw = []
    for i in range(count):
        p, r, t = sample_at_arclength(dense, cum, cyclic, (s0 + i * step) % total)
        raw.append({"pos_b": p, "radius": r, "tilt": t})
    stations = build_frames(raw, step, spec["base_width"], spec["shoulder"])
    return _Track(stations, step, total, ctrl_s, len(spec["ctrl"]))


# ===========================================================================
# Materials
# ===========================================================================


def _seaside_materials() -> dict:
    return {
        "MAT_Road": pk.make_pbr_mat("MAT_Road_Seaside", albedo="asphalt_sunny_albedo.png", normal="asphalt_normal.png", roughness_map="asphalt_rough.png", normal_strength=0.55),
        "MAT_LineWhite": pk.make_pbr_mat("MAT_LineWhite", color=(0.99, 0.99, 0.98), roughness=0.44),
        "MAT_CurbRed": pk.make_pbr_mat("MAT_CurbRed", color=(0.98, 0.34, 0.26), roughness=0.48),
        "MAT_CurbCream": pk.make_pbr_mat("MAT_CurbCream", color=(0.99, 0.96, 0.88), roughness=0.48),
        "MAT_Sand": pk.make_pbr_mat("MAT_Sand_Seaside", albedo="seaside_sand.png", roughness=0.78),
        "MAT_Grass": pk.make_pbr_mat("MAT_Grass_Seaside", albedo="seaside_grass_meadow.png", roughness=0.74),
        "MAT_Wood": pk.make_pbr_mat("MAT_Wood_Seaside", albedo="seaside_boardwalk_wood.png", roughness=0.56),
        "MAT_StoneWall": pk.make_pbr_mat("MAT_StoneWall_Seaside", albedo="seaside_stone_wall.png", roughness=0.70),
        "MAT_CliffRock": pk.make_pbr_mat("MAT_CliffRock_Seaside", albedo="seaside_cliff_rock.png", roughness=0.74),
        "MAT_Roof": pk.make_pbr_mat("MAT_Roof_Seaside", albedo="seaside_roof_tiles.png", roughness=0.52),
        "MAT_VillaCoral": pk.make_pbr_mat("MAT_VillaCoral", albedo="seaside_facade.png", roughness=0.62),
        "MAT_VillaYellow": pk.make_pbr_mat("MAT_VillaYellow", albedo="seaside_facade_yellow.png", roughness=0.62),
        "MAT_VillaBlue": pk.make_pbr_mat("MAT_VillaBlue", albedo="seaside_facade_blue.png", roughness=0.62),
        "MAT_Shopfront": pk.make_pbr_mat("MAT_Shopfront", albedo="seaside_shopfront.png", roughness=0.52),
        "MAT_PlasterCream": pk.make_pbr_mat("MAT_PlasterCream", color=(0.99, 0.95, 0.87), roughness=0.66),
        "MAT_AwningTeal": pk.make_pbr_mat("MAT_AwningTeal", albedo="seaside_awning_teal.png", roughness=0.60, double_sided=True),
        "MAT_AwningCoral": pk.make_pbr_mat("MAT_AwningCoral", albedo="seaside_awning_coral.png", roughness=0.60, double_sided=True),
        "MAT_Lighthouse": pk.make_pbr_mat("MAT_Lighthouse", albedo="lighthouse_stripes.png", roughness=0.42),
        "MAT_StartBanner": pk.make_pbr_mat("MAT_StartBanner_Seaside", albedo="start_banner_seaside.png", roughness=0.38, double_sided=True),
        "MAT_BbResort": pk.make_pbr_mat("MAT_BbResort", albedo="billboard_seaside_resort.png", roughness=0.34, coat=0.4),
        "MAT_BbSurf": pk.make_pbr_mat("MAT_BbSurf", albedo="billboard_seaside_surf.png", roughness=0.34, coat=0.4),
        "MAT_Steel": pk.make_pbr_mat("MAT_Steel_White", color=(0.97, 0.98, 0.99), roughness=0.28, metallic=0.25, coat=0.5),
        "MAT_Coral": pk.make_pbr_mat("MAT_CoralAccent", color=(0.99, 0.36, 0.28), roughness=0.34, coat=0.45),
        "MAT_Yellow": pk.make_pbr_mat("MAT_YellowAccent", color=(1.0, 0.82, 0.18), roughness=0.30, coat=0.45),
        "MAT_Teal": pk.make_pbr_mat("MAT_TealAccent", color=(0.14, 0.74, 0.84), roughness=0.30, coat=0.45),
        "MAT_Pink": pk.make_pbr_mat("MAT_PinkAccent", color=(0.98, 0.38, 0.66), roughness=0.38, coat=0.35),
        "MAT_Foliage": pk.make_pbr_mat("MAT_Foliage_Seaside", color=(0.20, 0.68, 0.28), roughness=0.66),
        "MAT_Foam": pk.make_pbr_mat("MAT_Foam_Seaside", color=(0.96, 0.99, 1.0), roughness=0.42),
        "MAT_CopperDome": pk.make_pbr_mat("MAT_CopperDome", color=(0.24, 0.74, 0.66), roughness=0.34, metallic=0.35, coat=0.5),
        "MAT_Glass": pk.make_pbr_mat("MAT_Glass_Seaside", color=(0.10, 0.34, 0.52), roughness=0.08, metallic=0.45, coat=1.0),
        "MAT_WarmBulb": pk.make_pbr_mat("MAT_WarmBulb", color=(1.0, 0.96, 0.78), emission=(1.0, 0.88, 0.50), emission_strength=3.0, roughness=0.12),
        "MAT_BoostPad": pk.make_boost_pad_mat(),
        "MAT_Ramp": pk.make_pbr_mat("MAT_Ramp", color=(1.0, 0.74, 0.14), emission=(1.0, 0.62, 0.10), emission_strength=0.65, roughness=0.28, coat=0.5),
        "MAT_Water": pk.make_water_surface_mat("MAT_Water_Seaside"),
    }


def _neon_materials() -> dict:
    return {
        "MAT_Road": pk.make_pbr_mat(
            "MAT_Road_Neon",
            albedo="asphalt_wet_albedo.png",
            normal="asphalt_wet_normal.png",
            roughness_map="asphalt_wet_rough.png",
            normal_strength=0.72,
            specular=0.85,
            coat=0.35,
            coat_roughness=0.06,
        ),
        "MAT_LineWhite": pk.make_pbr_mat("MAT_LineWhite_Neon", color=(0.90, 0.96, 1.0), emission=(0.55, 0.78, 1.0), emission_strength=0.6, roughness=0.28),
        "MAT_NeonCyan": pk.make_pbr_mat("MAT_NeonCyan", color=(0.12, 0.95, 1.0), emission=(0.06, 0.92, 1.0), emission_strength=4.2, roughness=0.12),
        "MAT_NeonPink": pk.make_pbr_mat("MAT_NeonPink", color=(1.0, 0.24, 0.78), emission=(1.0, 0.20, 0.74), emission_strength=4.2, roughness=0.12),
        "MAT_NeonAmber": pk.make_pbr_mat("MAT_NeonAmber", color=(1.0, 0.76, 0.18), emission=(1.0, 0.70, 0.12), emission_strength=3.6, roughness=0.12),
        "MAT_Concrete": pk.make_pbr_mat("MAT_Concrete_Neon", albedo="concrete_albedo.png", color=(0.35, 0.38, 0.48), roughness=0.45),
        "MAT_Steel": pk.make_pbr_mat("MAT_Steel_Neon", color=(0.13, 0.16, 0.24), roughness=0.28, metallic=0.85),
        "MAT_Ground": pk.make_pbr_mat(
            "MAT_CityGround",
            albedo="neon_city_ground.png",
            emission_map="neon_city_ground_emissive.png",
            emission_strength=2.6,
            roughness=0.26,
            metallic=0.22,
            coat=0.45,
            coat_roughness=0.08,
        ),
        "MAT_FacadeA": pk.make_pbr_mat(
            "MAT_Skyscraper_A",
            albedo="neon_facade_a.png",
            emission_map="neon_facade_a_emissive.png",
            emission_strength=1.75,
            roughness=0.22,
            metallic=0.45,
            coat=0.65,
            coat_roughness=0.08,
        ),
        "MAT_FacadeB": pk.make_pbr_mat(
            "MAT_Skyscraper_B",
            albedo="neon_facade_b.png",
            emission_map="neon_facade_b_emissive.png",
            emission_strength=1.95,
            roughness=0.22,
            metallic=0.45,
            coat=0.65,
            coat_roughness=0.08,
        ),
        "MAT_FacadeC": pk.make_pbr_mat(
            "MAT_Skyscraper_C",
            albedo="neon_facade_c.png",
            emission_map="neon_facade_c_emissive.png",
            emission_strength=2.15,
            roughness=0.18,
            metallic=0.52,
            coat=0.72,
            coat_roughness=0.06,
        ),
        "MAT_Shopfront": pk.make_pbr_mat(
            "MAT_NeonShopfront",
            albedo="neon_shopfront.png",
            emission_map="neon_shopfront_emissive.png",
            emission_strength=2.4,
            roughness=0.24,
            coat=0.55,
        ),
        "MAT_NeonSign": pk.make_pbr_mat(
            "MAT_TowerNeonSign",
            albedo="neon_sign_panel.png",
            emission_map="neon_sign_panel_emissive.png",
            emission_strength=3.0,
            roughness=0.14,
            coat=0.8,
        ),
        "MAT_BbCyber": pk.make_pbr_mat(
            "MAT_TowerBbCyber",
            albedo="billboard_neon_cyber.png",
            emission_map="billboard_neon_cyber_emissive.png",
            emission_strength=2.4,
            roughness=0.14,
            coat=0.75,
        ),
        "MAT_BbCyberB": pk.make_pbr_mat(
            "MAT_TowerBbCyberB",
            albedo="neon_billboard_b.png",
            emission_map="neon_billboard_b_emissive.png",
            emission_strength=2.4,
            roughness=0.14,
            coat=0.75,
        ),
        "MAT_StartBanner": pk.make_pbr_mat(
            "MAT_StartBanner_Neon",
            albedo="start_banner_neon.png",
            emission_map="start_banner_neon_emissive.png",
            emission_strength=3.0,
            roughness=0.14,
            coat=0.7,
            double_sided=True,
        ),
        "MAT_BoostPad": pk.make_boost_pad_mat(),
        "MAT_Ramp": pk.make_pbr_mat("MAT_Ramp_Neon", color=(1.0, 0.72, 0.14), emission=(1.0, 0.56, 0.08), emission_strength=2.6, roughness=0.20, coat=0.7),
        "MAT_Beacon": pk.make_pbr_mat("MAT_Beacon", color=(1.0, 0.14, 0.22), emission=(1.0, 0.10, 0.18), emission_strength=4.5, roughness=0.1),
    }


# ===========================================================================
# Ribbon helpers (with clean arc-length UVs!)
# ===========================================================================


def _add_strip(
    g: pk.PbrGeo,
    trk: _Track,
    a_fn,
    b_fn,
    mat: str,
    *,
    mat_fn=None,
    u_scale: float = 0.12,
    v_scale: float = 0.12,
    flip: bool = False,
    ensure_up: bool = True,
) -> None:
    sts = trk.stations
    n = len(sts)
    va = [g.vert(a_fn(st)) for st in sts]
    vb = [g.vert(b_fn(st)) for st in sts]
    for i in range(n):
        j = (i + 1) % n
        s0 = sts[i]["s"]
        s1 = sts[j]["s"] if j > 0 else trk.total
        v0, v1 = s0 * v_scale, s1 * v_scale
        pa, pb = Vector(g.verts[va[i]]), Vector(g.verts[vb[i]])
        pa2 = Vector(g.verts[va[j]])
        w = (pb - pa).length * u_scale
        m = mat_fn(i, sts[i]) if mat_fn is not None else mat
        use_flip = flip
        if ensure_up:
            nz = (pb - pa).cross(pa2 - pa).z
            if abs(nz) > 1e-5:
                use_flip = nz < 0.0
        if not use_flip:
            g.face((va[i], vb[i], vb[j], va[j]), m, [(0.0, v0), (w, v0), (w, v1), (0.0, v1)])
        else:
            g.face((va[i], va[j], vb[j], vb[i]), m, [(0.0, v0), (0.0, v1), (w, v1), (w, v0)])


def _add_start_arch(g: pk.PbrGeo, st: dict, theme: str) -> None:
    hw = st["road_width"] * 0.5 + st["shoulder_width"] + (2.40 if theme == "seaside" else 1.35)
    rh = _flat_right(st)
    tf = _flat_tangent(st)
    p = st["pos_b"]
    rz = _face_dir(tf.x, tf.y)
    # Two grand gantry towers
    for side in (-1.0, 1.0):
        base = p + rh * (side * hw)
        if theme == "seaside":
            # Sculpted Mediterranean resort clock-tower gantry pylons!
            g.beveled_box(base + Vector((0, 0, -0.4)), (1.45, 1.45, 1.45), "MAT_StoneWall", bevel=0.12, rot_z=rz, uv_scale=0.35)
            g.beveled_box(base + Vector((0, 0, 1.15)), (1.58, 1.58, 0.22), "MAT_PlasterCream", bevel=0.06, rot_z=rz)
            g.beveled_box(base + Vector((0, 0, 5.2)), (1.15, 1.15, 4.1), "MAT_PlasterCream", bevel=0.08, rot_z=rz)
            # Decorative coral/teal recessed side panels & arched clock face medallion
            g.beveled_box(base + Vector((0, 0, 5.2)) + tf * 1.14, (0.72, 0.08, 2.8), "MAT_Teal", bevel=0.04, rot_z=rz)
            g.beveled_box(base + Vector((0, 0, 5.2)) - tf * 1.14, (0.72, 0.08, 2.8), "MAT_Teal", bevel=0.04, rot_z=rz)
            g.beveled_box(base + Vector((0, 0, 9.45)), (1.42, 1.42, 0.28), "MAT_StoneWall", bevel=0.08, rot_z=rz)
            g.revolve_z([(1.52, 9.72), (1.05, 10.65), (0.38, 11.45), (0.06, 11.75)], 8, "MAT_CopperDome", center=(base.x, base.y, base.z), cap_bottom=True)
            g.tube([base + Vector((0, 0, 11.7)), base + Vector((0, 0, 13.0))], 0.06, 6, "MAT_Yellow")
            g.tri(base + Vector((0, 0, 12.95)), base + rh * (side * 1.25) + Vector((0, 0, 12.68)), base + Vector((0, 0, 12.35)), "MAT_Coral")
        else:
            g.beveled_box(base + Vector((0, 0, 4.4)), (0.78, 0.95, 4.9), "MAT_Steel", bevel=0.14, rot_z=rz)
            g.beveled_box(base + Vector((0, 0, 4.5)) - rh * (side * 0.72), (0.14, 0.16, 4.5), "MAT_NeonCyan", bevel=0.04, rot_z=rz)
            g.beveled_box(base + Vector((0, 0, 4.5)) + rh * (side * 0.72), (0.14, 0.16, 4.5), "MAT_NeonPink", bevel=0.04, rot_z=rz)
            g.beveled_box(base + Vector((0, 0, 9.45)), (0.98, 1.10, 0.38), "MAT_NeonPink", bevel=0.08, rot_z=rz)
            # Twin futuristic antenna spires atop gantry pylons
            g.tube([base + Vector((0, 0, 9.7)), base + Vector((0, 0, 14.2))], [0.22, 0.06], 6, "MAT_Steel")
            g.sphere(base + Vector((0, 0, 14.5)), 0.34, 0.34, 0.34, "MAT_Beacon", segs=8, rings=6)

    # Overhead banner beam displaying our bespoke checkered/neon arch texture!
    half_h = 2.05
    th = 0.56
    z_mid = 7.75
    L = p + rh * (-hw)
    R = p + rh * hw
    if theme == "seaside":
        # Thick cream-stone sculpted fascia casing behind banner
        g.beveled_box(p + Vector((0, 0, z_mid)), (hw - 0.8, th * 0.9, half_h + 0.25), "MAT_PlasterCream", bevel=0.12, rot_z=rz)
        g.beveled_box(p + Vector((0, 0, z_mid + half_h + 0.36)), (hw - 0.6, th + 0.24, 0.22), "MAT_Coral", bevel=0.08, rot_z=rz)
        g.beveled_box(p + Vector((0, 0, z_mid - half_h - 0.28)), (hw - 0.6, th + 0.18, 0.18), "MAT_Teal", bevel=0.06, rot_z=rz)
        # Crown bunting flags across the top of the gantry beam!
        for fi in range(11):
            t_f = -0.78 + fi * (1.56 / 10.0)
            fp = p + rh * (t_f * hw) + Vector((0, 0, z_mid + half_h + 0.62))
            fm = ("MAT_Coral", "MAT_Yellow", "MAT_Teal", "MAT_Pink")[fi % 4]
            g.tube([fp, fp + Vector((0, 0, 1.35))], 0.045, 5, "MAT_Steel")
            g.tri(fp + Vector((0, 0, 1.32)), fp + rh * 0.72 + Vector((0, 0, 1.06)), fp + Vector((0, 0, 0.78)), fm)
    g.quad(L + Vector((0, 0, z_mid - half_h)) + tf * th, R + Vector((0, 0, z_mid - half_h)) + tf * th,
           R + Vector((0, 0, z_mid + half_h)) + tf * th, L + Vector((0, 0, z_mid + half_h)) + tf * th,
           "MAT_StartBanner", [(0, 0), (1, 0), (1, 1), (0, 1)])
    g.quad(R + Vector((0, 0, z_mid - half_h)) - tf * th, L + Vector((0, 0, z_mid - half_h)) - tf * th,
           L + Vector((0, 0, z_mid + half_h)) - tf * th, R + Vector((0, 0, z_mid + half_h)) - tf * th,
           "MAT_StartBanner", [(0, 0), (1, 0), (1, 1), (0, 1)])
    for z in (z_mid - half_h - 0.18, z_mid + half_h + 0.18):
        g.tube([L + Vector((0, 0, z)), R + Vector((0, 0, z))], 0.24, 10, "MAT_Yellow" if theme == "seaside" else "MAT_NeonCyan")
    if theme == "neon":
        # Cyber starting light pods hanging beneath gantry beam + winged crown fin
        g.beveled_box(p + Vector((0, 0, z_mid + half_h + 0.56)), (hw * 0.92, 0.32, 0.18), "MAT_NeonPink", bevel=0.05, rot_z=rz)
        for li in range(-2, 3):
            lp = p + rh * (li * 2.15) + Vector((0, 0, z_mid - half_h - 0.52))
            g.beveled_box(lp, (0.38, 0.26, 0.22), "MAT_Steel", bevel=0.04, rot_z=rz)
            g.sphere(lp + tf * 0.28, 0.16, 0.16, 0.16, "MAT_Beacon" if li % 2 == 0 else "MAT_NeonAmber", segs=6, rings=5)
    # Crisp checkered finish stripe painted flat on the road surface (lift 0.045 m)
    for col_i in range(10):
        d0 = -st["road_width"] * 0.5 + (st["road_width"] * col_i / 10.0)
        d1 = -st["road_width"] * 0.5 + (st["road_width"] * (col_i + 1) / 10.0)
        for row_i in range(2):
            f0 = (row_i - 1) * 1.1
            f1 = f0 + 1.1
            m = "MAT_LineWhite" if (col_i + row_i) % 2 == 0 else ("MAT_Steel" if theme == "neon" else "MAT_Coral")
            p0 = _pt(st, d0, 0.045) + st["tangent_b"] * f0
            p1 = _pt(st, d1, 0.045) + st["tangent_b"] * f0
            p2 = _pt(st, d1, 0.045) + st["tangent_b"] * f1
            p3 = _pt(st, d0, 0.045) + st["tangent_b"] * f1
            g.quad(p0, p1, p2, p3, m)


def _add_boost_and_ramps(g: pk.PbrGeo, plan: dict) -> None:
    for st, d_off, length, width in plan["pads"]:
        hl, hw = length * 0.5, width * 0.5
        t = st["tangent_b"]
        p0 = _pt(st, d_off - hw, 0.055) - t * hl
        p1 = _pt(st, d_off + hw, 0.055) - t * hl
        p2 = _pt(st, d_off + hw, 0.055) + t * hl
        p3 = _pt(st, d_off - hw, 0.055) + t * hl
        g.quad(p0, p1, p2, p3, "MAT_BoostPad", [(0, 0), (1, 0), (1, 1.5), (0, 1.5)])

    for st, d_off, length, width, height in plan["ramps"]:
        hl, hw = length * 0.5, width * 0.5
        t = st["tangent_b"]
        b0 = _pt(st, d_off - hw, 0.02) - t * hl
        b1 = _pt(st, d_off + hw, 0.02) - t * hl
        b2 = _pt(st, d_off + hw, 0.02) + t * hl
        b3 = _pt(st, d_off - hw, 0.02) + t * hl
        t2 = _pt(st, d_off + hw, height) + t * hl
        t3 = _pt(st, d_off - hw, height) + t * hl
        g.quad(b0, b1, t2, t3, "MAT_Ramp")
        g.quad(b2, b3, t3, t2, "MAT_LineWhite")
        g.tri(b0, t3, b3, "MAT_Steel")
        g.tri(b1, b2, t2, "MAT_Steel")


# ===========================================================================
# SEASIDE scenery builders
# ===========================================================================


def _add_bush_cluster(g: pk.PbrGeo, pos: Vector, scale: float = 1.0, *, with_flowers: bool = True, flower_mat: str = "MAT_Pink") -> None:
    """Lush stylized coastal shrub & bougainvillea bush cluster."""
    offsets = ((0.0, 0.0, 0.58, 0.85, 0.78, 0.62), (0.62, 0.28, 0.42, 0.62, 0.56, 0.48), (-0.56, 0.34, 0.38, 0.58, 0.52, 0.45))
    for ox, oy, oz, rx, ry, rz in offsets:
        g.sphere(pos + Vector((ox * scale, oy * scale, oz * scale)), rx * scale, ry * scale, rz * scale, "MAT_Foliage", segs=8, rings=6)
    if with_flowers:
        for fx, fy, fz in ((0.18, -0.52, 0.78), (-0.42, -0.18, 0.68), (0.66, 0.02, 0.66), (-0.12, 0.48, 0.88)):
            g.sphere(pos + Vector((fx * scale, fy * scale, fz * scale)), 0.22 * scale, 0.22 * scale, 0.18 * scale, flower_mat, segs=6, rings=4)


def _add_cypress(g: pk.PbrGeo, pos: Vector, h: float = 7.5, r: float = 0.82) -> None:
    """Classic slender sunlit Mediterranean Italian cypress silhouette."""
    g.tube([pos + Vector((0, 0, -0.5)), pos + Vector((0, 0, 1.4))], r * 0.22, 6, "MAT_Wood")
    g.revolve_z(
        [(r * 0.45, 1.1), (r * 0.85, h * 0.28), (r * 0.72, h * 0.56), (r * 0.38, h * 0.82), (0.08, h)],
        8, "MAT_Foliage", center=(pos.x, pos.y, pos.z), cap_bottom=True, cap_top=True,
    )


def _add_villa(
    g: pk.PbrGeo,
    pos: Vector,
    rot_z: float,
    w: float,
    d: float,
    h: float,
    awning_mat: str,
    *,
    facade_mat: str = "MAT_VillaCoral",
    has_shopfront: bool = False,
    has_chimney: bool = False,
    foundation_drop: float = 3.2,
    roof_style: str = "hip",
) -> None:
    """Sculpted Mediterranean resort villa with stone plinth, shopfront arcade,
    3D balcony ledges, pastel arched-window facade, awning & terracotta tile roof."""
    czr, szr = math.cos(rot_z), math.sin(rot_z)

    def _p(x, y, z):
        return pos + Vector((x * czr - y * szr, x * szr + y * czr, z))

    fit = [(0, 0), (1, 0), (1, 1), (0, 1)]
    # Deep cream limestone foundation plinth plunging well below terrain/water (never floats!)
    plinth_top = 0.85
    plinth_h = plinth_top + foundation_drop
    g.box(_p(0, 0, plinth_top - plinth_h * 0.5), (w * 0.53, d * 0.53, plinth_h * 0.5), "MAT_StoneWall", rot_z=rot_z, uv_scale=0.28)
    g.beveled_box(_p(0, 0, plinth_top + 0.08), (w * 0.56, d * 0.56, 0.14), "MAT_PlasterCream", bevel=0.04, rot_z=rot_z)

    body_z0 = plinth_top + 0.16
    if has_shopfront and h >= 6.8:
        # Ground-floor gelato / café / surfshop 3-bay arcade!
        shop_h = 3.45
        g.box(_p(0, 0, body_z0 + shop_h * 0.5), (w * 0.51, d * 0.51, shop_h * 0.5), "MAT_PlasterCream",
              side_mat="MAT_Shopfront", top_mat="MAT_PlasterCream", side_uvs_fit=True, rot_z=rot_z)
        g.beveled_box(_p(0, 0, body_z0 + shop_h + 0.10), (w * 0.55, d * 0.55, 0.14), "MAT_PlasterCream", bevel=0.04, rot_z=rot_z)
        upper_z0 = body_z0 + shop_h + 0.20
        upper_h = max(3.6, h - shop_h)
        g.box(_p(0, 0, upper_z0 + upper_h * 0.5), (w * 0.50, d * 0.50, upper_h * 0.5), "MAT_PlasterCream",
              side_mat=facade_mat, top_mat="MAT_PlasterCream", side_uvs_fit=True, rot_z=rot_z)
        z_top = upper_z0 + upper_h
        # Sculpted front awning above ground-floor shop bay
        aw_z = body_z0 + 3.22
        g.quad(_p(-w * 0.50, -d * 0.51, aw_z), _p(w * 0.50, -d * 0.51, aw_z),
               _p(w * 0.50, -d * 0.51 - 2.35, aw_z - 0.92), _p(-w * 0.50, -d * 0.51 - 2.35, aw_z - 0.92), awning_mat, [(0, 0), (1.6, 0), (1.6, 1), (0, 1)])
        g.quad(_p(w * 0.50, -d * 0.51 - 2.35, aw_z - 0.92), _p(-w * 0.50, -d * 0.51 - 2.35, aw_z - 0.92),
               _p(-w * 0.50, -d * 0.51 - 2.35, aw_z - 1.18), _p(w * 0.50, -d * 0.51 - 2.35, aw_z - 1.18), awning_mat, [(0, 0.8), (1.6, 0.8), (1.6, 1.0), (0, 1.0)])
        # Cute front wooden pergola posts supporting café awning
        for sx in (-w * 0.45, w * 0.45):
            g.tube([_p(sx, -d * 0.51 - 2.20, 0.2), _p(sx, -d * 0.51 - 2.20, aw_z - 1.0)], 0.11, 6, "MAT_Steel")
        # Extruded decorative 3D balcony slab on upper front floor
        g.beveled_box(_p(0, -d * 0.53 - 0.42, upper_z0 + 0.14), (w * 0.36, 0.48, 0.14), "MAT_PlasterCream", bevel=0.04, rot_z=rot_z)
        g.tube([_p(-w * 0.34, -d * 0.53 - 0.82, upper_z0 + 0.98), _p(w * 0.34, -d * 0.53 - 0.82, upper_z0 + 0.98)], 0.06, 6, "MAT_Steel")
        for bx in (-w * 0.32, 0.0, w * 0.32):
            g.tube([_p(bx, -d * 0.53 - 0.82, upper_z0 + 0.22), _p(bx, -d * 0.53 - 0.82, upper_z0 + 0.98)], 0.05, 6, "MAT_Steel")
        # Small colorful flower boxes on the upper balcony
        g.beveled_box(_p(0, -d * 0.53 - 0.72, upper_z0 + 0.38), (w * 0.24, 0.18, 0.16), "MAT_Coral", bevel=0.03, rot_z=rot_z)
        g.sphere(_p(-w * 0.12, -d * 0.53 - 0.72, upper_z0 + 0.62), 0.34, 0.26, 0.24, "MAT_Foliage", segs=7, rings=5)
        g.sphere(_p(w * 0.12, -d * 0.53 - 0.72, upper_z0 + 0.64), 0.34, 0.26, 0.24, "MAT_Pink", segs=7, rings=5)
    else:
        g.box(_p(0, 0, body_z0 + h * 0.5), (w * 0.50, d * 0.50, h * 0.5), "MAT_PlasterCream",
              side_mat=facade_mat, top_mat="MAT_PlasterCream", side_uvs_fit=True, rot_z=rot_z)
        z_top = body_z0 + h
        g.quad(_p(-w * 0.48, -d * 0.50, body_z0 + 3.1), _p(w * 0.48, -d * 0.50, body_z0 + 3.1),
               _p(w * 0.48, -d * 0.50 - 2.0, body_z0 + 2.25), _p(-w * 0.48, -d * 0.50 - 2.0, body_z0 + 2.25), awning_mat, [(0, 0), (1.5, 0), (1.5, 1), (0, 1)])

    # Cream eaves cornice band
    g.beveled_box(_p(0, 0, z_top + 0.14), (w * 0.55, d * 0.55, 0.20), "MAT_PlasterCream", bevel=0.05, rot_z=rot_z)
    rx, ry = w * 0.59, d * 0.59
    z0 = z_top + 0.24
    rh_peak = 2.75 if roof_style == "hip" else 3.15
    if roof_style == "gable":
        g.quad(_p(-rx, -ry, z0), _p(rx, -ry, z0), _p(rx, 0.0, z0 + rh_peak), _p(-rx, 0.0, z0 + rh_peak), "MAT_Roof", [(0, 0), (2.2, 0), (2.2, 1.5), (0, 1.5)])
        g.quad(_p(rx, ry, z0), _p(-rx, ry, z0), _p(-rx, 0.0, z0 + rh_peak), _p(rx, 0.0, z0 + rh_peak), "MAT_Roof", [(0, 0), (2.2, 0), (2.2, 1.5), (0, 1.5)])
        g.tri(_p(-w * 0.50, -d * 0.50, z0), _p(-w * 0.50, 0.0, z0 + rh_peak), _p(-w * 0.50, d * 0.50, z0), "MAT_PlasterCream")
        g.tri(_p(w * 0.50, d * 0.50, z0), _p(w * 0.50, 0.0, z0 + rh_peak), _p(w * 0.50, -d * 0.50, z0), "MAT_PlasterCream")
    else:
        g.quad(_p(-rx, -ry, z0), _p(rx, -ry, z0), _p(rx * 0.28, -ry * 0.14, z0 + rh_peak), _p(-rx * 0.28, -ry * 0.14, z0 + rh_peak), "MAT_Roof", [(0, 0), (2.2, 0), (1.4, 1.5), (0.8, 1.5)])
        g.quad(_p(rx, -ry, z0), _p(rx, ry, z0), _p(rx * 0.28, ry * 0.14, z0 + rh_peak), _p(rx * 0.28, -ry * 0.14, z0 + rh_peak), "MAT_Roof", [(0, 0), (2.2, 0), (1.4, 1.5), (0.8, 1.5)])
        g.quad(_p(rx, ry, z0), _p(-rx, ry, z0), _p(-rx * 0.28, ry * 0.14, z0 + rh_peak), _p(rx * 0.28, ry * 0.14, z0 + rh_peak), "MAT_Roof", [(0, 0), (2.2, 0), (1.4, 1.5), (0.8, 1.5)])
        g.quad(_p(-rx, ry, z0), _p(-rx, -ry, z0), _p(-rx * 0.28, -ry * 0.14, z0 + rh_peak), _p(-rx * 0.28, ry * 0.14, z0 + rh_peak), "MAT_Roof", [(0, 0), (2.2, 0), (1.4, 1.5), (0.8, 1.5)])
    if has_chimney:
        g.beveled_box(_p(w * 0.22, d * 0.12, z0 + rh_peak * 0.85), (0.48, 0.48, 1.15), "MAT_PlasterCream", bevel=0.05, rot_z=rot_z)
        g.beveled_box(_p(w * 0.22, d * 0.12, z0 + rh_peak * 0.85 + 1.22), (0.62, 0.62, 0.14), "MAT_Coral", bevel=0.04, rot_z=rot_z)
    # Cozy timber front deck terrace + pair of colorful potted plants
    g.beveled_box(_p(0, -d * 0.50 - 1.5, plinth_top - 0.12), (w * 0.52, 1.55, 0.20), "MAT_Wood", bevel=0.05, rot_z=rot_z, uv_scale=0.35)
    for sx in (-w * 0.38, w * 0.38):
        g.revolve_z([(0.32, 0.0), (0.42, 0.58)], 8, "MAT_Coral", center=_p(sx, -d * 0.52 - 0.55, plinth_top + 0.06), cap_bottom=True, cap_top=True)
        g.sphere(_p(sx, -d * 0.52 - 0.55, plinth_top + 0.82), 0.44, 0.44, 0.42, "MAT_Foliage", segs=7, rings=5)


def _add_cafe_table(g: pk.PbrGeo, pos: Vector, mat_umbrella: str) -> None:
    """Charming outdoor café bistro table with mini striped parasol & 2 stools."""
    g.tube([pos + Vector((0, 0, 0.0)), pos + Vector((0, 0, 0.90))], 0.08, 6, "MAT_Steel")
    g.revolve_z([(0.72, 0.88), (0.72, 0.98)], 10, "MAT_PlasterCream", center=(pos.x, pos.y, pos.z), cap_bottom=True, cap_top=True)
    g.tube([pos + Vector((0, 0, 0.92)), pos + Vector((0, 0, 2.55))], 0.048, 6, "MAT_Wood")
    g.revolve_z([(0.05, 2.66), (0.85, 2.40), (1.38, 2.12)], 10, mat_umbrella, center=(pos.x, pos.y, pos.z), explicit_uv=True, u_repeat=1.0)
    for sx in (-0.98, 0.98):
        g.tube([pos + Vector((sx, 0, 0.0)), pos + Vector((sx, 0, 0.52))], 0.09, 6, "MAT_Teal")
        g.sphere(pos + Vector((sx, 0, 0.56)), 0.24, 0.24, 0.08, "MAT_Coral", segs=8, rings=5)


def _add_ferris_wheel(g: pk.PbrGeo, center: Vector, rot_z: float) -> None:
    """Iconic colorful coastal Carnival Ferris wheel with octagonal pier plaza & ticket kiosk!"""
    R = 19.5
    czr, szr = math.cos(rot_z), math.sin(rot_z)

    def _p(x, y, z):
        return center + Vector((x * czr - y * szr, x * szr + y * czr, z))

    # Sculpted octagonal timber-and-stone carnival deck base dipping deep below water!
    g.revolve_z([(16.8, -2.5), (16.4, 1.35)], 12, "MAT_StoneWall", center=(center.x, center.y, center.z), cap_top=True, uv_scale=0.14)
    g.revolve_z([(15.4, 1.35), (15.4, 1.62)], 12, "MAT_Wood", center=(center.x, center.y, center.z), cap_top=True, uv_scale=0.18)
    # Striped ticket booth kiosk in front of the wheel plaza
    tb = _p(-10.5, -5.5, 1.6)
    g.beveled_box(tb + Vector((0, 0, 1.85)), (2.4, 1.8, 1.85), "MAT_PlasterCream", bevel=0.08, rot_z=rot_z)
    g.beveled_box(tb + Vector((0, 0, 1.95)), (2.0, 1.88, 0.85), "MAT_Glass", bevel=0.04, rot_z=rot_z)
    g.revolve_z([(3.6, 3.65), (1.8, 4.75), (0.12, 5.45)], 8, "MAT_AwningCoral", center=(tb.x, tb.y, tb.z), cap_bottom=True, explicit_uv=True, u_repeat=1.5)
    g.sphere(tb + Vector((0, 0, 5.65)), 0.34, 0.34, 0.34, "MAT_Yellow", segs=8, rings=6)

    hub_z = R + 7.2
    # Heavy sculpted white-and-teal twin A-frame support legs + horizontal cross-braces
    for sx in (-3.6, 3.6):
        g.tube([_p(sx, -12.6, 1.2), _p(sx, 0.0, hub_z)], [0.95, 0.68], 10, "MAT_Steel")
        g.tube([_p(sx, 12.6, 1.2), _p(sx, 0.0, hub_z)], [0.95, 0.68], 10, "MAT_Steel")
        for fz in (0.35, 0.68):
            yb = 12.6 * (1.0 - fz)
            zz = 1.2 + (hub_z - 1.2) * fz
            g.tube([_p(sx, -yb, zz), _p(sx, yb, zz)], 0.36, 8, "MAT_Teal")
    g.tube([_p(-4.8, 0, hub_z), _p(4.8, 0, hub_z)], 1.45, 12, "MAT_Coral")
    # Decorative sunburst hub medallion on both sides!
    for sx in (-4.9, 4.9):
        g.sphere(_p(sx, 0, hub_z), 0.65, 2.55, 2.55, "MAT_Yellow", segs=12, rings=8)
        g.sphere(_p(sx + (0.45 if sx > 0 else -0.45), 0, hub_z), 0.38, 1.15, 1.15, "MAT_WarmBulb", segs=10, rings=6)

    # Dual concentric glowing rims + 16 truss spokes + colorful enclosed carnival gondolas!
    n_gond = 16
    for sx in (-2.05, 2.05):
        rim_out = [_p(sx, math.cos(2 * math.pi * i / 32) * R, hub_z + math.sin(2 * math.pi * i / 32) * R) for i in range(32)]
        rim_in = [_p(sx, math.cos(2 * math.pi * i / 32) * (R * 0.72), hub_z + math.sin(2 * math.pi * i / 32) * (R * 0.72)) for i in range(32)]
        g.tube(rim_out, 0.46, 8, "MAT_Steel", closed=True)
        g.tube(rim_in, 0.28, 6, "MAT_Teal", closed=True)
    gond_mats = ("MAT_Coral", "MAT_Yellow", "MAT_Teal", "MAT_Pink")
    for i in range(n_gond):
        a = 2.0 * math.pi * i / n_gond
        ry, rz = math.cos(a) * R, hub_z + math.sin(a) * R
        g.tube([_p(-2.05, 0, hub_z), _p(-2.05, ry, rz)], 0.18, 6, "MAT_Steel")
        g.tube([_p(2.05, 0, hub_z), _p(2.05, ry, rz)], 0.18, 6, "MAT_Steel")
        g.tube([_p(-2.05, ry, rz), _p(2.05, ry, rz)], 0.22, 6, "MAT_WarmBulb")
        gm = gond_mats[i % len(gond_mats)]
        g.sphere(_p(0.0, ry, rz - 1.65), 1.52, 1.38, 1.30, gm, segs=10, rings=7)
        g.sphere(_p(0.0, ry, rz - 1.48), 1.56, 1.15, 0.50, "MAT_Glass", segs=10, rings=5)
        g.revolve_z([(1.48, -0.78), (0.35, -0.25)], 8, "MAT_PlasterCream", center=_p(0.0, ry, rz), cap_bottom=True)


def _add_pier_and_gazebo(g: pk.PbrGeo, base: Vector, dir_xy: Vector) -> None:
    """Grand carnival boardwalk pier with arched gate, market kiosks, bollards & dome gazebo!"""
    fwd = Vector((dir_xy.x, dir_xy.y, 0.0)).normalized()
    right = Vector((-fwd.y, fwd.x, 0.0))
    rz = _face_dir(fwd.x, fwd.y)
    length = 34.0
    center = base + fwd * (length * 0.5)
    # Wide honey-wood plank deck + structural cross-beams + deep timber pilings with foam collars!
    g.beveled_box(center + Vector((0, 0, 2.05)), (5.8, length * 0.5, 0.38), "MAT_Wood", bevel=0.06, rot_z=rz, uv_scale=0.18)
    g.beveled_box(center + Vector((0, 0, 1.58)), (5.4, length * 0.5, 0.28), "MAT_StoneWall", bevel=0.05, rot_z=rz, uv_scale=0.2)
    for k in range(2, 36, 6):
        p = base + fwd * k
        for s in (-4.8, 4.8):
            g.tube([p + right * s + Vector((0, 0, -2.2)), p + right * s + Vector((0, 0, 3.25))], 0.34, 8, "MAT_Wood")
            g.sphere(p + right * s + Vector((0, 0, 3.32)), 0.40, 0.40, 0.22, "MAT_Teal", segs=8, rings=5)
            g.revolve_z([(0.72, 0.04), (0.36, 0.14)], 8, "MAT_Foam", center=(p.x + right.x * s, p.y + right.y * s, SEA_LEVEL), cap_top=True)
    # Side white railings
    for s in (-5.2, 5.2):
        g.tube([base + right * s + Vector((0, 0, 3.10)), base + fwd * length + right * s + Vector((0, 0, 3.10))], 0.11, 6, "MAT_Steel")
        g.tube([base + right * s + Vector((0, 0, 2.68)), base + fwd * length + right * s + Vector((0, 0, 2.68))], 0.08, 6, "MAT_Steel")
    # Cute arched pier entrance portal near base
    ent = base + fwd * 3.5
    for s in (-4.6, 4.6):
        g.beveled_box(ent + right * s + Vector((0, 0, 4.2)), (0.48, 0.48, 2.15), "MAT_PlasterCream", bevel=0.06, rot_z=rz)
        g.sphere(ent + right * s + Vector((0, 0, 6.55)), 0.42, 0.42, 0.42, "MAT_WarmBulb", segs=8, rings=6)
    g.tube([ent + right * (-4.6) + Vector((0, 0, 6.2)), ent + Vector((0, 0, 7.6)), ent + right * 4.6 + Vector((0, 0, 6.2))], 0.28, 8, "MAT_Teal")
    # Two charming striped harbor kiosk booths mid-pier!
    for k_d, side, am in ((13.5, -3.3, "MAT_AwningCoral"), (22.5, 3.3, "MAT_AwningTeal")):
        kp = base + fwd * k_d + right * side
        g.beveled_box(kp + Vector((0, 0, 3.15)), (1.55, 2.15, 0.85), "MAT_PlasterCream", bevel=0.06, rot_z=rz)
        g.beveled_box(kp + Vector((0, 0, 4.02)), (1.72, 2.30, 0.14), "MAT_Wood", bevel=0.04, rot_z=rz)
        for sx in (-1.35, 1.35):
            for sy in (-1.9, 1.9):
                g.tube([kp + right * sx + fwd * sy + Vector((0, 0, 3.9)), kp + right * sx + fwd * sy + Vector((0, 0, 5.5))], 0.08, 6, "MAT_Steel")
        g.revolve_z([(2.95, 5.38), (1.40, 6.32), (0.14, 6.95)], 4, am, center=(kp.x, kp.y, kp.z), cap_bottom=True, explicit_uv=True, u_repeat=2.0)

    # Grand octagonal dome gazebo pavilion at pier head!
    end = base + fwd * (length + 4.0)
    g.revolve_z([(9.4, -2.2), (9.8, 2.45)], 10, "MAT_StoneWall", center=(end.x, end.y, 0), cap_top=True, uv_scale=0.16)
    g.revolve_z([(8.9, 2.45), (8.9, 2.68)], 10, "MAT_Wood", center=(end.x, end.y, 0), cap_top=True, uv_scale=0.18)
    g.revolve_z([(11.6, SEA_LEVEL + 0.04), (9.9, SEA_LEVEL + 0.12)], 12, "MAT_Foam", center=(end.x, end.y, 0))
    for i in range(8):
        a = 2 * math.pi * i / 8
        px, py = end.x + math.cos(a) * 7.2, end.y + math.sin(a) * 7.2
        g.tube([(px, py, 2.6), (px, py, 7.6)], 0.28, 8, "MAT_Steel")
        g.beveled_box((px, py, 2.95), (0.48, 0.48, 0.35), "MAT_StoneWall", bevel=0.06)
    g.revolve_z([(9.4, 7.45), (6.6, 9.25), (3.6, 11.2), (0.4, 12.6)], 8, "MAT_AwningCoral", center=(end.x, end.y, 0), cap_bottom=True, explicit_uv=True, u_repeat=2.0)
    g.sphere((end.x, end.y, 13.0), 0.72, 0.72, 0.85, "MAT_Yellow", segs=10, rings=8)
    g.sphere((end.x, end.y, 6.2), 0.88, 0.88, 0.88, "MAT_WarmBulb", segs=10, rings=8)


def _add_marina_dock(g: pk.PbrGeo, base: Vector, dir_xy: Vector) -> None:
    """Small wooden harbor finger dock with mooring bollards & glowing post caps."""
    fwd = Vector((dir_xy.x, dir_xy.y, 0.0)).normalized()
    right = Vector((-fwd.y, fwd.x, 0.0))
    rz = _face_dir(fwd.x, fwd.y)
    L = 19.0
    g.beveled_box(base + fwd * (L * 0.5) + Vector((0, 0, 1.35)), (2.4, L * 0.5, 0.26), "MAT_Wood", bevel=0.05, rot_z=rz, uv_scale=0.22)
    for k in (2.0, 9.0, 16.0):
        for s in (-2.05, 2.05):
            pp = base + fwd * k + right * s
            g.tube([pp + Vector((0, 0, -2.0)), pp + Vector((0, 0, 2.55))], 0.24, 8, "MAT_Wood")
            if k == 16.0:
                g.sphere(pp + Vector((0, 0, 2.75)), 0.26, 0.26, 0.26, "MAT_WarmBulb", segs=8, rings=5)


def _add_windmill(g: pk.PbrGeo, pos: Vector, rot_z: float) -> None:
    """Charming hilltop Mediterranean whitewashed stone windmill with 4 lattice sails!"""
    czr, szr = math.cos(rot_z), math.sin(rot_z)

    def _p(x, y, z):
        return pos + Vector((x * czr - y * szr, x * szr + y * czr, z))

    g.revolve_z([(6.2, -5.0), (5.6, 1.2), (4.6, 8.5), (3.9, 13.8), (4.3, 14.3)], 12, "MAT_PlasterCream", center=(pos.x, pos.y, pos.z), cap_top=True)
    g.revolve_z([(6.5, -5.0), (5.8, 1.5)], 12, "MAT_StoneWall", center=(pos.x, pos.y, pos.z), cap_top=True, uv_scale=0.2)
    g.revolve_z([(4.8, 14.2), (2.6, 16.8), (0.2, 19.2)], 12, "MAT_Roof", center=(pos.x, pos.y, pos.z), cap_bottom=True, uv_scale=0.25)
    g.sphere(_p(0, 0, 19.45), 0.45, 0.45, 0.55, "MAT_Yellow", segs=8, rings=6)
    # Teak front door & arched lookout windows
    g.beveled_box(_p(0, -5.25, 2.2), (1.05, 0.28, 1.45), "MAT_Wood", bevel=0.05, rot_z=rot_z)
    for wz in (7.4, 11.2):
        g.beveled_box(_p(0, -4.45 + (wz - 7.4) * 0.14, wz), (0.72, 0.28, 0.86), "MAT_Glass", bevel=0.04, rot_z=rot_z)
    # Iconic 4 tilted windmill lattice sails facing -Y
    hub = _p(0, -4.55, 13.4)
    g.tube([_p(0, -3.5, 13.4), _p(0, -5.2, 13.4)], 0.55, 10, "MAT_Teal")
    g.sphere(_p(0, -5.3, 13.4), 0.62, 0.42, 0.62, "MAT_Coral", segs=8, rings=6)
    for si in range(4):
        ang = math.radians(32.0 + si * 90.0)
        ca, sa = math.cos(ang), math.sin(ang)
        ux, uz = ca, sa
        vx, vz = -sa, ca
        tip = hub + Vector((ux * 11.2 * czr, ux * 11.2 * szr, uz * 11.2))
        g.tube([hub, tip], 0.20, 6, "MAT_Wood")
        s0 = hub + Vector((ux * 2.4 * czr, ux * 2.4 * szr, uz * 2.4))
        s1 = hub + Vector((ux * 10.6 * czr, ux * 10.6 * szr, uz * 10.6))
        lat = Vector((vx * czr, vx * szr, vz))
        g.quad(s0 + lat * 0.25, s1 + lat * 0.25, s1 + lat * 2.05, s0 + lat * 2.05, "MAT_AwningTeal", [(0, 0), (1, 0), (1, 1), (0, 1)])


def _add_belvedere_tower(g: pk.PbrGeo, pos: Vector) -> None:
    """Coastal hilltop arched stone bell-tower with copper dome overlooking the bay."""
    g.beveled_box(pos + Vector((0, 0, -2.5)), (4.6, 4.6, 3.8), "MAT_StoneWall", bevel=0.14, uv_scale=0.2)
    g.beveled_box(pos + Vector((0, 0, 5.2)), (3.4, 3.4, 4.2), "MAT_PlasterCream", bevel=0.12)
    for sx in (-2.4, 2.4):
        for sy in (-2.4, 2.4):
            g.beveled_box(pos + Vector((sx, sy, 11.2)), (0.68, 0.68, 2.2), "MAT_PlasterCream", bevel=0.06)
    g.sphere(pos + Vector((0, 0, 10.8)), 0.72, 0.72, 0.92, "MAT_Yellow", segs=8, rings=6)
    g.beveled_box(pos + Vector((0, 0, 13.55)), (3.55, 3.55, 0.35), "MAT_StoneWall", bevel=0.08)
    g.revolve_z([(3.6, 13.85), (2.8, 15.8), (1.3, 17.5), (0.14, 18.4)], 10, "MAT_CopperDome", center=(pos.x, pos.y, pos.z), cap_bottom=True)
    g.sphere(pos + Vector((0, 0, 18.65)), 0.35, 0.35, 0.35, "MAT_Yellow", segs=8, rings=6)


def _add_beach_cabana(g: pk.PbrGeo, pos: Vector, rot_z: float, awning_mat: str) -> None:
    """Sunny wooden surf shack / striped coastal cabana on golden beach sand."""
    czr, szr = math.cos(rot_z), math.sin(rot_z)

    def _p(x, y, z):
        return pos + Vector((x * czr - y * szr, x * szr + y * czr, z))

    g.beveled_box(_p(0, 0, -0.4), (3.4, 2.6, 1.1), "MAT_Wood", bevel=0.06, rot_z=rot_z, uv_scale=0.3)
    for sx in (-2.8, 2.8):
        for sy in (-2.0, 2.0):
            g.tube([_p(sx, sy, 0.6), _p(sx, sy, 4.1)], 0.14, 6, "MAT_Steel")
    g.beveled_box(_p(0, 0.9, 2.1), (2.9, 1.0, 1.35), "MAT_PlasterCream", bevel=0.06, rot_z=rot_z)
    g.revolve_z([(4.6, 3.95), (2.2, 5.25), (0.2, 6.05)], 4, awning_mat, center=(pos.x, pos.y, pos.z), cap_bottom=True, explicit_uv=True, u_repeat=2.0)
    # Two colorful surfboards propped outside cabana
    g.sphere(_p(-2.2, -2.15, 1.8), 0.32, 0.08, 1.45, "MAT_Yellow", segs=8, rings=6)
    g.sphere(_p(2.2, -2.15, 1.65), 0.30, 0.08, 1.32, "MAT_Teal", segs=8, rings=6)


def _add_seaside_billboard(g: pk.PbrGeo, pos: Vector, rot_z: float, mat_name: str) -> None:
    czr, szr = math.cos(rot_z), math.sin(rot_z)

    def _p(x, y, z):
        return pos + Vector((x * czr - y * szr, x * szr + y * czr, z))

    for sx in (-4.4, 4.4):
        g.beveled_box(_p(sx, 0, -0.4), (0.58, 0.58, 1.0), "MAT_StoneWall", bevel=0.06, rot_z=rot_z)
        g.tube([_p(sx, 0, 0.4), _p(sx, 0, 9.3)], 0.36, 10, "MAT_Steel")
        g.sphere(_p(sx, 0, 9.6), 0.42, 0.42, 0.42, "MAT_Coral", segs=8, rings=6)
    g.beveled_box(_p(0, 0, 6.4), (5.8, 0.42, 3.25), "MAT_Wood", bevel=0.14, rot_z=rot_z)
    fit = [(0, 0), (1, 0), (1, 1), (0, 1)]
    g.quad(_p(-5.3, -0.46, 3.50), _p(5.3, -0.46, 3.50), _p(5.3, -0.46, 9.30), _p(-5.3, -0.46, 9.30), mat_name, fit)
    g.quad(_p(5.3, 0.46, 3.50), _p(-5.3, 0.46, 3.50), _p(-5.3, 0.46, 9.30), _p(5.3, 0.46, 9.30), mat_name, fit)


def _add_coastal_island(
    g: pk.PbrGeo,
    cx: float,
    cy: float,
    rx: float,
    ry: float,
    h: float,
    seed: float,
    *,
    segs: int = 16,
    add_foam: bool = True,
    add_trees: bool = False,
    add_village_specks: bool = False,
) -> None:
    """Sculpted sunlit Mediterranean limestone cliff island with irregular ridge
    silhouette, bright golden sandy shore, foam collar & optional trees/village."""
    if add_foam:
        f_in = []
        f_out = []
        for s in range(segs):
            a = 2 * math.pi * s / segs
            wob = 1.0 + 0.22 * math.sin(3 * a + seed) + 0.14 * math.cos(5 * a - seed * 1.4) + 0.08 * math.sin(7 * a + seed * 0.7)
            f_in.append((cx + math.cos(a) * rx * 1.02 * wob, cy + math.sin(a) * ry * 1.02 * wob, SEA_LEVEL + 0.14))
            f_out.append((cx + math.cos(a) * rx * 1.24 * wob, cy + math.sin(a) * ry * 1.24 * wob, SEA_LEVEL + 0.05))
        for s in range(segs):
            s2 = (s + 1) % segs
            g.quad(f_in[s], f_out[s], f_out[s2], f_in[s2], "MAT_Foam")

    rings = []
    # Natural stepped coastal cliff headlands -> rounded meadow hill crests!
    profile = ((1.14, -2.0), (1.02, SEA_LEVEL + 0.25), (0.90, h * 0.32), (0.76, h * 0.46), (0.56, h * 0.76), (0.32, h * 0.96), (0.10, h * 1.08))
    for li, (sc, z) in enumerate(profile):
        row = []
        for s in range(segs):
            a = 2 * math.pi * s / segs
            wob = 1.0 + 0.20 * math.sin(3 * a + seed) + 0.13 * math.cos(5 * a - seed * 1.4) + 0.06 * math.sin(7 * a + seed * 0.7)
            ridge_bump = (0.12 * math.sin(4 * a + seed * 2.1) * h) if li >= 4 else 0.0
            row.append((cx + math.cos(a) * rx * sc * wob, cy + math.sin(a) * ry * sc * wob, z + ridge_bump))
        rings.append(row)
    g.loft_rings(
        rings,
        "MAT_Grass",
        mats_per_band=["MAT_Sand", "MAT_CliffRock", "MAT_CliffRock", "MAT_Grass", "MAT_Grass", "MAT_Grass"],
        cap_end=True,
        uv_scale=0.028,
    )
    if add_trees:
        for ti in range(8):
            ta = seed + ti * 0.82
            rad_f = 0.20 + 0.18 * (ti % 2)
            tx = cx + math.cos(ta) * rx * rad_f
            ty = cy + math.sin(ta) * ry * rad_f
            _add_cypress(g, Vector((tx, ty, h * (0.86 if rad_f < 0.3 else 0.76))), h=max(7.5, h * 0.26), r=max(0.85, rx * 0.028))
    if add_village_specks:
        # Distant pastel Amalfi-style hilltop village clusters on coastal headland islands!
        colors = ("MAT_PlasterCream", "MAT_Coral", "MAT_Yellow", "MAT_Teal")
        for vi in range(5):
            va = seed + vi * 0.75
            vx = cx + math.cos(va) * rx * (0.28 + 0.12 * (vi % 2))
            vy = cy + math.sin(va) * ry * (0.28 + 0.12 * (vi % 2))
            vz = h * (0.76 - 0.08 * (vi % 2))
            g.beveled_box((vx, vy, vz + 2.4), (3.8, 3.2, 3.4), colors[vi % 4], bevel=0.15, rot_z=va)
            g.revolve_z([(5.8, vz + 5.6), (0.6, vz + 8.6)], 4, "MAT_Roof", center=(vx, vy, 0.0), cap_bottom=True)


def _add_sea_stack_arch(g: pk.PbrGeo, center: Vector, rot_z: float, span: float = 16.0, h: float = 17.0) -> None:
    """Dramatic warm limestone natural sea-arch framing lagoon sightlines."""
    czr, szr = math.cos(rot_z), math.sin(rot_z)

    def _p(x, y, z):
        return center + Vector((x * czr - y * szr, x * szr + y * czr, z))

    pts = [_p(math.cos(math.pi * k / 10.0) * span * 0.5, math.sin(k * 0.7) * 0.9, -2.0 + math.sin(math.pi * k / 10.0) * (h + 2.0)) for k in range(11)]
    rads = [4.6 - 1.6 * math.sin(math.pi * k / 10.0) for k in range(11)]
    g.tube(pts, rads, 7, "MAT_CliffRock", uv_scale=0.08)
    _add_bush_cluster(g, _p(0.0, 0.0, h - 0.6), scale=2.2, with_flowers=False)
    for sx in (-span * 0.5, span * 0.5):
        g.revolve_z([(6.4, SEA_LEVEL + 0.04), (4.6, SEA_LEVEL + 0.14)], 10, "MAT_Foam", center=(_p(sx, 0, 0).x, _p(sx, 0, 0).y, 0.0))


def _add_buoy(g: pk.PbrGeo, cx: float, cy: float, color_mat: str) -> None:
    g.revolve_z([(2.1, SEA_LEVEL + 0.03), (1.3, SEA_LEVEL + 0.10)], 10, "MAT_Foam", center=(cx, cy, 0.0))
    g.revolve_z([(1.15, SEA_LEVEL - 0.2), (1.28, SEA_LEVEL + 0.55), (0.85, SEA_LEVEL + 0.95)], 10, color_mat, center=(cx, cy, 0.0), cap_top=True)
    g.tube([(cx, cy, SEA_LEVEL + 0.9), (cx, cy, SEA_LEVEL + 2.55)], [0.16, 0.10], 6, "MAT_Steel")
    g.sphere((cx, cy, SEA_LEVEL + 2.75), 0.28, 0.28, 0.28, "MAT_WarmBulb", segs=8, rings=5)


def build_seaside(trk: _Track, spec: dict, mats: dict, c_visual, plan: dict) -> None:
    g = pk.PbrGeo(default_box_uv=0.14)
    total = trk.total
    zones = spec["zones"]
    bw0, bw1 = trk.s_ctrl(zones["boardwalk"][0]), trk.s_ctrl(zones["boardwalk"][1])
    h0, h1 = trk.s_ctrl(zones["hill"][0]), trk.s_ctrl(zones["hill"][1])
    c0, c1 = trk.s_ctrl(zones["causeway"][0]), trk.s_ctrl(zones["causeway"][1])
    for st in trk.stations:
        st["bw"] = _zone(st["s"], bw0, bw1, 20.0, total)
        st["hill"] = _zone(st["s"], h0, h1, 30.0, total)
        st["cw"] = _zone(st["s"], c0, c1, 22.0, total)

    # 1. Asphalt track road + crisp dashed center & solid edge lines + raised coral/cream curbs
    _add_strip(g, trk, lambda st: _pt(st, -st["road_width"] * 0.5), lambda st: _pt(st, st["road_width"] * 0.5), "MAT_Road", u_scale=0.18, v_scale=0.18)
    _add_strip(g, trk, lambda st: _pt(st, -0.14, 0.036), lambda st: _pt(st, 0.14, 0.036), "MAT_LineWhite",
               mat_fn=lambda i, _st: "MAT_LineWhite" if (i % 6) < 3 else "MAT_Road")
    for sd in (-1.0, 1.0):
        _add_strip(g, trk,
                   lambda st, s=sd: _pt(st, s * (st["road_width"] * 0.5 - 0.36), 0.035),
                   lambda st, s=sd: _pt(st, s * (st["road_width"] * 0.5 - 0.08), 0.035),
                   "MAT_LineWhite", flip=(sd < 0))
        _add_strip(g, trk,
                   lambda st, s=sd: _pt(st, s * (st["road_width"] * 0.5), 0.08),
                   lambda st, s=sd: _pt(st, s * (st["road_width"] * 0.5 + 0.58), 0.08),
                   "MAT_CurbRed",
                   mat_fn=lambda i, _st: "MAT_CurbRed" if (i % 4) < 2 else "MAT_CurbCream",
                   flip=(sd < 0))
        # Zone-themed coastal shoulder (honey-wood boardwalk / golden sand / stone promenade!)
        _add_strip(g, trk,
                   lambda st, s=sd: _pt(st, s * (st["road_width"] * 0.5 + 0.58), 0.02),
                   lambda st, s=sd: _pt(st, s * (st["road_width"] * 0.5 + st["shoulder_width"]), 0.0),
                   "MAT_Sand",
                   mat_fn=lambda _i, st: "MAT_Wood" if st["bw"] > 0.35 else ("MAT_StoneWall" if st["cw"] > 0.35 else ("MAT_Grass" if st["hill"] > 0.45 else "MAT_Sand")),
                   u_scale=0.22, v_scale=0.22, flip=(sd < 0))
        # Wide sculpted sweeping embankments down into sandy coves, lush meadows & masonry seawalls!
        _add_strip(g, trk,
                   lambda st, s=sd: _pt(st, s * (st["road_width"] * 0.5 + st["shoulder_width"]), 0.0),
                   lambda st, s=sd: Vector((
                       st["pos_b"].x + _flat_right(st).x * s * (
                           st["road_width"] * 0.5 + st["shoulder_width"]
                           + (30.0 if (st["bw"] > 0.35 and s < 0) else 2.2 if st["cw"] > 0.35 else 24.0 if st["hill"] > 0.35 else 18.0)
                       ),
                       st["pos_b"].y + _flat_right(st).y * s * (
                           st["road_width"] * 0.5 + st["shoulder_width"]
                           + (30.0 if (st["bw"] > 0.35 and s < 0) else 2.2 if st["cw"] > 0.35 else 24.0 if st["hill"] > 0.35 else 18.0)
                       ),
                       (st["pos_b"].z - 0.15) if (st["bw"] > 0.35 and s < 0) else (SEA_LEVEL - 1.2 if st["cw"] > 0.35 else SEA_LEVEL + 0.08),
                   )),
                   "MAT_Sand",
                   mat_fn=lambda _i, st, s=sd: "MAT_Wood" if (st["bw"] > 0.35 and s < 0) else ("MAT_StoneWall" if st["cw"] > 0.35 else ("MAT_Grass" if st["hill"] > 0.38 else "MAT_Sand")),
                   u_scale=0.07, v_scale=0.07, flip=(sd < 0))
        # Outer retaining cliff backdrop skirt beneath boardwalk plaza / causeway seawall
        _add_strip(g, trk,
                   lambda st, s=sd: Vector((
                       st["pos_b"].x + _flat_right(st).x * s * (st["road_width"] * 0.5 + st["shoulder_width"] + (30.0 if (st["bw"] > 0.35 and s < 0) else 2.2)),
                       st["pos_b"].y + _flat_right(st).y * s * (st["road_width"] * 0.5 + st["shoulder_width"] + (30.0 if (st["bw"] > 0.35 and s < 0) else 2.2)),
                       (st["pos_b"].z - 0.15) if (st["bw"] > 0.35 and s < 0) else SEA_LEVEL + 0.08,
                   )),
                   lambda st, s=sd: Vector((
                       st["pos_b"].x + _flat_right(st).x * s * (st["road_width"] * 0.5 + st["shoulder_width"] + (31.5 if (st["bw"] > 0.35 and s < 0) else 4.5)),
                       st["pos_b"].y + _flat_right(st).y * s * (st["road_width"] * 0.5 + st["shoulder_width"] + (31.5 if (st["bw"] > 0.35 and s < 0) else 4.5)),
                       SEA_LEVEL - 1.5,
                   )),
                   "MAT_StoneWall",
                   u_scale=0.08, v_scale=0.08, flip=(sd < 0))

    # Crisp stone seawall balustrade parapets (strictly outside |d| >= wall + 0.58 m!)
    for i in range(0, len(trk.stations), 3):
        st = trk.stations[i]
        if st["cw"] < 0.35 and st["hill"] < 0.45 and st["bw"] < 0.45:
            continue
        rh = _flat_right(st)
        rz = _face_dir(st["tangent_b"].x, st["tangent_b"].y)
        sides = (-1.0, 1.0) if st["cw"] > 0.35 else (1.0,)
        for sd in sides:
            d_rail = sd * (st["road_width"] * 0.5 + st["shoulder_width"] + 0.72)
            p_post = st["pos_b"] + rh * d_rail
            st_next = trk.stations[(i + 3) % len(trk.stations)]
            rh_n = _flat_right(st_next)
            p_next = st_next["pos_b"] + rh_n * (sd * (st_next["road_width"] * 0.5 + st_next["shoulder_width"] + 0.72))
            if st["cw"] > 0.35:
                # Ornate cream-limestone causeway parapet + square pier caps + arched sea pier below!
                g.tube([p_post + Vector((0, 0, 0.48)), p_next + Vector((0, 0, 0.48))], 0.24, 6, "MAT_StoneWall")
                g.tube([p_post + Vector((0, 0, 0.96)), p_next + Vector((0, 0, 0.96))], 0.16, 6, "MAT_PlasterCream")
                if i % 6 == 0:
                    g.beveled_box(p_post + Vector((0, 0, 0.62)), (0.36, 0.36, 0.68), "MAT_StoneWall", bevel=0.05, rot_z=rz)
                    g.sphere(p_post + Vector((0, 0, 1.48)), 0.20, 0.20, 0.20, "MAT_Teal" if (i % 12 == 0) else "MAT_WarmBulb", segs=8, rings=5)
                if i % 9 == 0:
                    # Causeway stone pier plunging into sea with foam ring (kept strictly outside |d| <= wall!)
                    p_pier = st["pos_b"] + rh * (sd * (st["road_width"] * 0.5 + st["shoulder_width"] + 1.85))
                    pier_top = p_post.z - 0.15
                    pier_bot = SEA_LEVEL - 1.5
                    g.beveled_box(Vector((p_pier.x, p_pier.y, (pier_top + pier_bot) * 0.5)), (1.15, 1.25, abs(pier_top - pier_bot) * 0.5), "MAT_StoneWall", bevel=0.10, rot_z=rz, uv_scale=0.18)
                    g.revolve_z([(2.45, SEA_LEVEL + 0.04), (1.45, SEA_LEVEL + 0.12)], 8, "MAT_Foam", center=(p_pier.x, p_pier.y, 0.0))
            elif st["bw"] > 0.45 and sd > 0:
                # Clean white coastal boardwalk promenade railing overlooking the turquoise lagoon!
                g.tube([p_post + Vector((0, 0, 0.96)), p_next + Vector((0, 0, 0.96))], 0.09, 6, "MAT_Steel")
                g.tube([p_post + Vector((0, 0, 0.52)), p_next + Vector((0, 0, 0.52))], 0.06, 6, "MAT_Steel")
                if i % 3 == 0:
                    g.beveled_box(p_post + Vector((0, 0, 0.52)), (0.14, 0.14, 0.54), "MAT_Steel", bevel=0.03)
                    if i % 9 == 0:
                        g.sphere(p_post + Vector((0, 0, 1.18)), 0.16, 0.16, 0.16, "MAT_WarmBulb", segs=8, rings=5)
            elif st["hill"] > 0.45 and sd > 0:
                # Low sunny limestone cliffside parapet on the inner hill overlook!
                g.tube([p_post + Vector((0, 0, 0.52)), p_next + Vector((0, 0, 0.52))], 0.28, 6, "MAT_StoneWall")
                g.tube([p_post + Vector((0, 0, 0.90)), p_next + Vector((0, 0, 0.90))], 0.16, 6, "MAT_PlasterCream")

    # 2. Vast clean ocean surface disc (`MAT_Water_Seaside` replaced by custom GLSL shader in client!)
    R_SEA = 740.0
    segs_sea = 64
    c_sea = g.vert((0.0, 0.0, SEA_LEVEL))
    ring = [g.vert((math.cos(2 * math.pi * i / segs_sea) * R_SEA, math.sin(2 * math.pi * i / segs_sea) * R_SEA, SEA_LEVEL)) for i in range(segs_sea)]
    for i in range(segs_sea):
        g.face((c_sea, ring[i], ring[(i + 1) % segs_sea]), "MAT_Water", [(0.5, 0.5), (0, 0), (1, 0)])

    # 3. Hero Lighthouse Island inside the turquoise bay (front-center in join.png!)
    _add_coastal_island(g, -48.0, -8.0, 29.0, 23.0, 6.2, 1.2, segs=18, add_foam=True, add_trees=True)
    lh = Vector((-50.0, -6.0, 5.6))
    # Octagonal stone base plinth + red/white striped tower + corbeled gallery + lantern + copper dome!
    g.revolve_z([(6.2, -1.8), (5.6, 1.8), (5.9, 2.2)], 12, "MAT_StoneWall", center=(lh.x, lh.y, lh.z), cap_top=True, uv_scale=0.18)
    g.revolve_z([(4.8, 2.0), (4.1, 6.0), (3.2, 16.5), (2.5, 24.5), (3.3, 25.3), (3.5, 26.2)], 20, "MAT_Lighthouse", center=(lh.x, lh.y, lh.z), explicit_uv=True, v_repeat=1.5)
    # Gallery walkway railing
    for gi in range(10):
        ga = 2 * math.pi * gi / 10
        g.tube([lh + Vector((math.cos(ga) * 3.3, math.sin(ga) * 3.3, 26.1)), lh + Vector((math.cos(ga) * 3.3, math.sin(ga) * 3.3, 27.6))], 0.09, 6, "MAT_Steel")
    g.tube([lh + Vector((math.cos(2 * math.pi * i / 16) * 3.3, math.sin(2 * math.pi * i / 16) * 3.3, 27.6)) for i in range(16)], 0.09, 6, "MAT_Steel", closed=True)
    g.revolve_z([(2.2, 26.1), (2.2, 29.6)], 16, "MAT_WarmBulb", center=(lh.x, lh.y, lh.z))
    for mi in range(6):
        ma = 2 * math.pi * mi / 6
        g.tube([lh + Vector((math.cos(ma) * 2.28, math.sin(ma) * 2.28, 26.1)), lh + Vector((math.cos(ma) * 2.28, math.sin(ma) * 2.28, 29.6))], 0.11, 6, "MAT_Steel")
    g.revolve_z([(3.3, 29.6), (2.1, 32.0), (0.6, 33.4), (0.12, 34.4)], 14, "MAT_CopperDome", center=(lh.x, lh.y, lh.z), cap_bottom=True)
    g.sphere(lh + Vector((0, 0, 34.7)), 0.42, 0.42, 0.48, "MAT_Yellow", segs=8, rings=6)
    _add_villa(g, Vector((-38.0, -14.0, 4.9)), 0.8, 9.0, 6.4, 4.8, "MAT_AwningTeal", facade_mat="MAT_VillaBlue", has_chimney=True, foundation_drop=5.0)
    _add_marina_dock(g, Vector((-32.0, 3.5, 0.2)), Vector((0.8, 0.6, 0.0)))
    _add_bush_cluster(g, Vector((-44.0, -18.0, 5.2)), scale=1.8, flower_mat="MAT_Pink")
    _add_bush_cluster(g, Vector((-57.0, 1.0, 5.0)), scale=1.6, flower_mat="MAT_Yellow")

    # Inner lagoon scenic cays, sea-arch & buoys (rich depth in join.png & causeway!)
    _add_coastal_island(g, 38.0, 18.0, 20.0, 15.0, 4.8, 2.7, segs=16, add_foam=True, add_trees=True)
    _add_belvedere_tower(g, Vector((38.0, 18.0, 3.6)))
    _add_coastal_island(g, 14.0, 56.0, 14.0, 11.0, 2.8, 4.1, segs=14, add_foam=True)
    _add_beach_cabana(g, Vector((14.0, 56.0, 2.1)), -0.7, "MAT_AwningCoral")
    _add_sea_stack_arch(g, Vector((-88.0, -34.0, 0.0)), 0.62, span=19.0, h=18.0)
    _add_sea_stack_arch(g, Vector((195.0, -24.0, 0.0)), -0.35, span=22.0, h=20.0)
    for bx, by, bm in ((28.0, -48.0, "MAT_Coral"), (78.0, -42.0, "MAT_Yellow"), (-18.0, -56.0, "MAT_Teal"), (168.0, -68.0, "MAT_Coral")):
        _add_buoy(g, bx, by, bm)

    # 360° Sculpted Archipelago Horizon (layered warm limestone cliff headlands + villages + cypresses!)
    for cx, cy, rx, ry, h, sd, village in (
        (-360.0, 190.0, 128.0, 86.0, 62.0, 0.5, True),
        (-145.0, 365.0, 140.0, 92.0, 74.0, 1.3, True),
        (175.0, 345.0, 148.0, 98.0, 68.0, 2.4, True),
        (375.0, 95.0, 130.0, 84.0, 58.0, 3.7, False),
        (320.0, -295.0, 145.0, 96.0, 52.0, 4.5, True),
        (20.0, -340.0, 125.0, 76.0, 46.0, 5.7, False),
        (-280.0, -320.0, 135.0, 92.0, 54.0, 5.2, True),
        (-420.0, -45.0, 108.0, 82.0, 48.0, 6.1, False),
        (-240.0, 260.0, 84.0, 60.0, 38.0, 2.9, False),
    ):
        _add_coastal_island(g, cx, cy, rx, ry, h, sd, segs=18, add_foam=True, add_trees=True, add_village_specks=village)

    # 4. Sculpted Tiered Hilltop Backdrop Ridge behind the Hill Zone & Town!
    for k, side, extra, rx, ry, h, sd in (
        (-1.4, -1.0, 68.0, 26.0, 22.0, 28.0, 0.7),
        (0.1, -1.0, 72.0, 30.0, 24.0, 34.0, 1.9),
        (1.6, -1.0, 74.0, 28.0, 24.0, 30.0, 3.1),
        (3.4, -1.0, 58.0, 24.0, 20.0, 26.0, 4.2),
        (4.8, -1.0, 56.0, 26.0, 22.0, 30.0, 5.1),
        (6.1, -1.0, 60.0, 30.0, 24.0, 34.0, 0.4),
        (7.4, -1.0, 56.0, 26.0, 22.0, 28.0, 2.2),
        (9.2, -1.0, 58.0, 24.0, 20.0, 24.0, 3.8),
        (11.0, -1.0, 60.0, 26.0, 22.0, 26.0, 4.9),
    ):
        st = trk.at_ctrl(k)
        rh = _flat_right(st)
        d_hill = st["road_width"] * 0.5 + st["shoulder_width"] + extra
        _add_coastal_island(
            g,
            st["pos_b"].x + rh.x * side * d_hill,
            st["pos_b"].y + rh.y * side * d_hill,
            rx, ry, st["pos_b"].z + h, sd, segs=14, add_foam=False, add_trees=True,
        )

    # 5. Vibrant Tiered Mediterranean Resort Village (front arcade row + upper hillside row!)
    facades = ("MAT_VillaCoral", "MAT_VillaYellow", "MAT_VillaBlue")
    awnings = ("MAT_AwningCoral", "MAT_AwningTeal")
    front_village = [
        (-1.6, -1.0, 14.5, 10.0, 7.6, 8.2, True, "hip"),
        (-0.9, -1.0, 14.8, 10.8, 8.0, 10.4, True, "gable"),
        (-0.2, -1.0, 14.2, 9.8, 7.4, 8.8, True, "hip"),
        (0.55, -1.0, 14.6, 11.2, 8.2, 11.0, True, "gable"),
        (1.25, -1.0, 14.2, 9.6, 7.4, 8.6, True, "hip"),
        (2.35, -1.0, 14.8, 10.0, 7.6, 9.2, True, "gable"),
        (2.75, -1.0, 14.6, 10.4, 7.8, 9.8, True, "hip"),
        (3.15, -1.0, 15.2, 9.8, 7.4, 8.0, False, "gable"),
        (4.5, -1.0, 16.5, 9.6, 7.4, 8.6, False, "gable"),
        (5.5, -1.0, 17.5, 10.4, 7.8, 9.6, False, "hip"),
        (6.8, -1.0, 16.8, 10.0, 7.4, 8.4, False, "gable"),
        (8.3, -1.0, 16.0, 10.2, 7.6, 8.8, True, "hip"),
        (9.8, -1.0, 16.2, 9.8, 7.4, 8.0, True, "gable"),
        (10.8, -1.0, 16.0, 10.6, 7.8, 9.2, True, "hip"),
        (11.9, -1.0, 16.2, 9.6, 7.4, 7.8, False, "gable"),
    ]
    for idx, (k, side, extra, w, d, h, has_shop, rstyle) in enumerate(front_village):
        st = trk.at_ctrl(k)
        rh = _flat_right(st)
        dist = st["road_width"] * 0.5 + st["shoulder_width"] + extra
        pos = Vector((st["pos_b"].x + rh.x * side * dist, st["pos_b"].y + rh.y * side * dist, max(SEA_LEVEL + 0.4, st["pos_b"].z - 0.6)))
        rot = _face_dir(-rh.x * side, -rh.y * side)
        _add_villa(
            g, pos, rot, w, d, h, awnings[idx % 2],
            facade_mat=facades[idx % 3],
            has_shopfront=has_shop,
            has_chimney=(idx % 2 == 0),
            foundation_drop=4.5,
            roof_style=rstyle,
        )
        # Outdoor boardwalk café tables & lush flower bushes right in front of boardwalk shops!
        if has_shop and k < 3.0:
            tf_c = _flat_tangent(st)
            t_pos = st["pos_b"] + rh * (side * (st["road_width"] * 0.5 + st["shoulder_width"] + 5.2)) + tf_c * 3.0
            _add_cafe_table(g, Vector((t_pos.x, t_pos.y, max(SEA_LEVEL + 0.6, st["pos_b"].z - 0.1))), awnings[(idx + 1) % 2])
        b_pos = pos + _flat_tangent(st) * (w * 0.62) - rh * (side * 2.5)
        _add_bush_cluster(g, Vector((b_pos.x, b_pos.y, pos.z + 0.4)), scale=1.35, flower_mat="MAT_Pink" if idx % 2 == 0 else "MAT_Yellow")

    # Second elevated hillside villa tier (Amalfi / Cinque Terre layered skyline!)
    for idx, (k, extra, elev, w, d, h) in enumerate((
        (-1.2, 29.0, 2.8, 11.5, 8.2, 10.6),
        (-0.3, 30.0, 3.4, 12.2, 8.6, 12.0),
        (0.8, 30.0, 3.2, 11.0, 8.0, 10.8),
        (2.8, 29.0, 2.6, 11.6, 8.2, 9.8),
        (5.0, 29.0, 2.8, 10.8, 7.8, 9.4),
        (7.2, 28.0, 2.4, 11.4, 8.0, 9.2),
    )):
        st = trk.at_ctrl(k)
        rh = _flat_right(st)
        dist = st["road_width"] * 0.5 + st["shoulder_width"] + extra
        pos = Vector((st["pos_b"].x - rh.x * dist, st["pos_b"].y - rh.y * dist, max(SEA_LEVEL + 2.0, st["pos_b"].z + elev)))
        rot = _face_dir(rh.x, rh.y)
        _add_villa(g, pos, rot, w, d, h, awnings[(idx + 1) % 2], facade_mat=facades[(idx + 1) % 3], has_chimney=True, foundation_drop=14.0, roof_style="hip" if idx % 2 == 0 else "gable")

    # 6. Iconic Landmarks: Carnival Pier + Gazebo, Marina Dock, Giant Ferris Wheel, Windmill & Beach Cabanas!
    st_pier = trk.at_ctrl(0.8)
    rh_p = _flat_right(st_pier)
    pier_off = st_pier["road_width"] * 0.5 + st_pier["shoulder_width"] + 2.0
    _add_pier_and_gazebo(g, Vector((st_pier["pos_b"].x + rh_p.x * pier_off, st_pier["pos_b"].y + rh_p.y * pier_off, SEA_LEVEL)), rh_p)
    st_dock = trk.at_ctrl(2.15)
    rh_dk = _flat_right(st_dock)
    dock_off = st_dock["road_width"] * 0.5 + st_dock["shoulder_width"] + 2.4
    _add_marina_dock(g, Vector((st_dock["pos_b"].x + rh_dk.x * dock_off, st_dock["pos_b"].y + rh_dk.y * dock_off, SEA_LEVEL)), rh_dk)
    st_dock2 = trk.at_ctrl(10.5)
    rh_dk2 = _flat_right(st_dock2)
    dock2_off = st_dock2["road_width"] * 0.5 + st_dock2["shoulder_width"] + 2.8
    _add_marina_dock(g, Vector((st_dock2["pos_b"].x + rh_dk2.x * dock2_off, st_dock2["pos_b"].y + rh_dk2.y * dock2_off, SEA_LEVEL)), rh_dk2)
    st_fw = trk.at_ctrl(1.85)
    rh_fw = _flat_right(st_fw)
    _add_ferris_wheel(g, Vector((st_fw["pos_b"].x - rh_fw.x * 39.0, st_fw["pos_b"].y - rh_fw.y * 39.0, SEA_LEVEL + 0.5)), _face_dir(rh_fw.x, rh_fw.y))
    # Hilltop Windmill overlooking the coastal curve!
    st_wm = trk.at_ctrl(5.9)
    rh_wm = _flat_right(st_wm)
    _add_windmill(g, st_wm["pos_b"] - rh_wm * 31.0 + Vector((0, 0, 5.8)), _face_dir(rh_wm.x, rh_wm.y))
    # Sunny Beach Cabanas lining the golden cove!
    for k, side, extra, am in ((9.2, 1.0, 7.6, "MAT_AwningCoral"), (11.5, 1.0, 8.2, "MAT_AwningTeal"), (12.3, 1.0, 8.4, "MAT_AwningCoral")):
        st_c = trk.at_ctrl(k)
        rh_c = _flat_right(st_c)
        cp = st_c["pos_b"] + rh_c * (side * (st_c["road_width"] * 0.5 + st_c["shoulder_width"] + extra))
        _add_beach_cabana(g, Vector((cp.x, cp.y, max(SEA_LEVEL + 0.5, st_c["pos_b"].z - 0.8))), _face_dir(-rh_c.x, -rh_c.y), am)

    # 7. Seaside Custom AI Billboards + lush cypress/bush clusters along hillside bends!
    for k, side, mat in ((0.45, 1.0, "MAT_BbResort"), (2.8, 1.0, "MAT_BbSurf"), (7.6, -1.0, "MAT_BbResort"), (15.6, -1.0, "MAT_BbSurf")):
        st = trk.at_ctrl(k)
        rh = _flat_right(st)
        pos = st["pos_b"] + rh * (side * (st["road_width"] * 0.5 + st["shoulder_width"] + 6.4))
        _add_seaside_billboard(g, pos, _face_dir(-rh.x * side, -rh.y * side), mat)

    for k, side, extra, h_c in (
        (3.8, -1.0, 8.8, 8.5), (4.2, -1.0, 9.6, 10.2), (5.2, -1.0, 9.0, 9.4), (6.3, -1.0, 9.2, 11.0),
        (7.5, -1.0, 9.0, 9.8), (8.9, -1.0, 9.5, 8.8), (11.2, -1.0, 9.2, 9.6),
    ):
        st = trk.at_ctrl(k)
        rh = _flat_right(st)
        cp = st["pos_b"] + rh * (side * (st["road_width"] * 0.5 + st["shoulder_width"] + extra))
        _add_cypress(g, cp - Vector((0, 0, 0.5)), h=h_c, r=1.25)
        _add_bush_cluster(g, cp + _flat_tangent(st) * 3.0 - Vector((0, 0, 0.3)), scale=1.45, flower_mat="MAT_Pink")

    # 8. Ornate Coastal Twin-Post Festive String-Light & Bunting Arches across boardwalk straight!
    for k in (-0.6, 0.72, 1.85, 3.0):
        st = trk.at_ctrl(k)
        hw = st["road_width"] * 0.5 + st["shoulder_width"] + 1.55
        rh = _flat_right(st)
        for sd in (-1.0, 1.0):
            pb = st["pos_b"] + rh * (sd * hw)
            g.beveled_box(pb + Vector((0, 0, 0.25)), (0.42, 0.42, 0.65), "MAT_StoneWall", bevel=0.06)
            g.tube([pb + Vector((0, 0, 0.8)), pb + Vector((0, 0, 8.1))], [0.20, 0.16], 8, "MAT_Teal")
            g.sphere(pb + Vector((0, 0, 8.28)), 0.28, 0.28, 0.28, "MAT_Yellow", segs=8, rings=6)
        for s_i in range(11):
            t0 = s_i / 11.0
            t1 = (s_i + 1) / 11.0
            d0, d1 = -hw + 2 * hw * t0, -hw + 2 * hw * t1
            z0 = 7.9 - 1.15 * math.sin(t0 * math.pi)
            z1 = 7.9 - 1.15 * math.sin(t1 * math.pi)
            p0 = st["pos_b"] + rh * d0 + Vector((0, 0, z0))
            p1 = st["pos_b"] + rh * d1 + Vector((0, 0, z1))
            g.tube([p0, p1], 0.045, 4, "MAT_Steel")
            fm = ("MAT_Coral", "MAT_Yellow", "MAT_Teal", "MAT_Pink")[s_i % 4]
            pm = (p0 + p1) * 0.5
            g.tri(p0, p1, pm + Vector((0, 0, -0.78)), fm)
            if s_i % 2 == 0:
                g.sphere(pm + Vector((0, 0, -0.14)), 0.18, 0.18, 0.18, "MAT_WarmBulb", segs=8, rings=6)

    # 9. Start/Finish Grand Arch + Boost Pads + Ramps
    _add_start_arch(g, trk.at(0.0), "seaside")
    _add_boost_and_ramps(g, plan)

    g.to_object("Track_Seaside_Visual", mats, collection=c_visual, recalc_normals=False)


# ===========================================================================
# NEON CITY scenery builders
# ===========================================================================


def _add_skyscraper(
    g: pk.PbrGeo,
    cx: float,
    cy: float,
    w: float,
    d: float,
    h: float,
    rot_z: float,
    facade_mat: str,
    trim_mat: str,
    *,
    has_spire: bool = False,
    has_billboard: bool = False,
    has_blade_sign: bool = False,
    billboard_mat: str = "MAT_BbCyber",
    has_podium: bool = False,
    has_fins: bool = False,
) -> None:
    """Multi-tiered stylized rain-slick glass skyscraper with podium storefronts,
    vertical neon edge fins, setbacks, holographic billboards & beacon spires."""
    czr, szr = math.cos(rot_z), math.sin(rot_z)

    def _p(x, y, z):
        return Vector((cx + x * czr - y * szr, cy + x * szr + y * czr, z))

    shaft_z0 = 0.0
    if has_podium:
        pod_h = 10.5
        g.box((cx, cy, pod_h * 0.5), (w * 0.58, d * 0.58, pod_h * 0.5), "MAT_Steel", side_mat="MAT_Shopfront", top_mat="MAT_Steel", side_uvs_fit=True, rot_z=rot_z)
        g.beveled_box((cx, cy, pod_h + 0.25), (w * 0.60, d * 0.60, 0.32), trim_mat, bevel=0.06, rot_z=rot_z)
        shaft_z0 = pod_h + 0.4

    shaft_h = max(14.0, h - shaft_z0)
    # Main tower shaft with crisp mapped window facade
    g.box((cx, cy, shaft_z0 + shaft_h * 0.5), (w * 0.5, d * 0.5, shaft_h * 0.5), "MAT_Steel", side_mat=facade_mat, top_mat="MAT_Steel", rot_z=rot_z, uv_scale=0.055)
    # Glowing mid-tower belt & crown parapet halo band
    g.beveled_box((cx, cy, shaft_z0 + shaft_h * 0.52), (w * 0.515, d * 0.515, 0.32), trim_mat, bevel=0.06, rot_z=rot_z)
    g.beveled_box((cx, cy, h - 0.6), (w * 0.52, d * 0.52, 0.45), trim_mat, bevel=0.08, rot_z=rot_z)
    if has_fins:
        for sx in (-w * 0.505, w * 0.505):
            for sy in (-d * 0.505, d * 0.505):
                g.beveled_box(_p(sx, sy, shaft_z0 + shaft_h * 0.5), (0.28, 0.28, shaft_h * 0.48), trim_mat, bevel=0.06, rot_z=rot_z)
    # Setback upper penthouse tier
    uw, ud, uh = w * 0.68, d * 0.68, max(8.0, h * 0.24)
    g.box((cx, cy, h + uh * 0.5), (uw * 0.5, ud * 0.5, uh * 0.5), "MAT_Steel", side_mat=facade_mat, top_mat="MAT_Steel", rot_z=rot_z, uv_scale=0.065)
    g.beveled_box((cx, cy, h + uh - 0.55), (uw * 0.52, ud * 0.52, 0.34), trim_mat, bevel=0.08, rot_z=rot_z)
    if has_spire:
        g.tube([(cx, cy, h + uh), (cx, cy, h + uh + 18.0)], [0.85, 0.22], 8, "MAT_Steel")
        g.beveled_box((cx, cy, h + uh + 8.5), (1.05, 1.05, 0.28), trim_mat, bevel=0.05, rot_z=rot_z)
        g.sphere((cx, cy, h + uh + 18.5), 0.78, 0.78, 0.78, "MAT_Beacon", segs=8, rings=6)

    if has_billboard:
        z_bb = shaft_z0 + shaft_h * 0.62
        g.quad(_p(-w * 0.44, -d * 0.52, z_bb - 5.4), _p(w * 0.44, -d * 0.52, z_bb - 5.4),
               _p(w * 0.44, -d * 0.52, z_bb + 5.4), _p(-w * 0.44, -d * 0.52, z_bb + 5.4), billboard_mat, [(0, 0), (1, 0), (1, 1), (0, 1)])
    if has_blade_sign:
        z_bs = shaft_z0 + shaft_h * 0.48
        g.quad(_p(w * 0.5 + 0.8, -0.35, z_bs - 6.0), _p(w * 0.5 + 4.8, -0.35, z_bs - 6.0),
               _p(w * 0.5 + 4.8, -0.35, z_bs + 6.0), _p(w * 0.5 + 0.8, -0.35, z_bs + 6.0), "MAT_NeonSign", [(0, 0), (1, 0), (1, 1), (0, 1)])
        g.quad(_p(w * 0.5 + 4.8, 0.35, z_bs - 6.0), _p(w * 0.5 + 0.8, 0.35, z_bs - 6.0),
               _p(w * 0.5 + 0.8, 0.35, z_bs + 6.0), _p(w * 0.5 + 4.8, 0.35, z_bs + 6.0), "MAT_NeonSign", [(0, 0), (1, 0), (1, 1), (0, 1)])


def _add_skybridge(g: pk.PbrGeo, ax: float, ay: float, bx: float, by: float, z: float, trim_mat: str) -> None:
    """Elevated illuminated glass skybridge linking neighboring cyber skyscrapers."""
    dx, dy = bx - ax, by - ay
    length = math.hypot(dx, dy)
    if length < 1.0:
        return
    rz = _face_dir(dx, dy)
    cx, cy = (ax + bx) * 0.5, (ay + by) * 0.5
    g.beveled_box((cx, cy, z), (2.4, length * 0.5, 2.2), "MAT_FacadeC", bevel=0.18, rot_z=rz, uv_scale=0.09)
    g.beveled_box((cx, cy, z - 2.35), (2.6, length * 0.5, 0.28), trim_mat, bevel=0.06, rot_z=rz)
    g.beveled_box((cx, cy, z + 2.35), (2.6, length * 0.5, 0.28), trim_mat, bevel=0.06, rot_z=rz)


def _add_flying_spinner(g: pk.PbrGeo, pos: Vector, rot_z: float, glow_mat: str) -> None:
    """Sleek hovering cyberpunk shuttle cruising high above the neon viaduct."""
    czr, szr = math.cos(rot_z), math.sin(rot_z)
    def _p(x, y, z):
        return pos + Vector((x * czr - y * szr, x * szr + y * czr, z))
    g.beveled_box(pos, (1.4, 3.2, 0.72), "MAT_Steel", bevel=0.25, rot_z=rot_z)
    g.beveled_box(_p(0, -3.1, 0.0), (1.1, 0.35, 0.25), "MAT_NeonCyan", bevel=0.06, rot_z=rot_z)
    # Glowing tail light streak behind shuttle
    g.beveled_box(_p(0, 7.2, 0.0), (0.85, 4.2, 0.14), glow_mat, bevel=0.04, rot_z=rot_z)


def _add_neon_arch_ring(g: pk.PbrGeo, st: dict, mat_ring: str, mat_alt: str = "MAT_NeonAmber") -> None:
    """Glowing double-halo holographic checkpoint gantry framing the overpass!"""
    hw = st["road_width"] * 0.5 + st["shoulder_width"] + 1.5
    rh = _flat_right(st)
    pts = []
    pts_in = []
    for k in range(15):
        a = math.pi * k / 14.0
        d = math.cos(a) * (hw + 0.7)
        z = math.sin(a) * ((hw + 0.7) * 0.96) + 0.6
        pts.append(st["pos_b"] + rh * d + Vector((0, 0, z)))
        d_in = math.cos(a) * hw
        z_in = math.sin(a) * (hw * 0.92) + 0.6
        pts_in.append(st["pos_b"] + rh * d_in + Vector((0, 0, z_in)))
    g.tube(pts, 0.42, 8, mat_ring)
    g.tube(pts_in, 0.18, 6, mat_alt)
    for sd in (-1.0, 1.0):
        base = st["pos_b"] + rh * (sd * (st["road_width"] * 0.5 + st["shoulder_width"] + 5.8))
        g.tube([base, base + Vector((0, 0, hw * 0.55))], 0.45, 6, "MAT_Steel")
        g.sphere(base + Vector((0, 0, hw * 0.58)), 0.52, 0.52, 0.52, mat_ring, segs=8, rings=6)


def build_neon(trk: _Track, spec: dict, mats: dict, c_visual, plan: dict) -> None:
    g = pk.PbrGeo(default_box_uv=0.08)
    LANE = 5.4

    # 1. Wet rain-slick asphalt road + glowing lane edges + steel guardrails + viaduct slab!
    _add_strip(g, trk, lambda st: _pt(st, -st["road_width"] * 0.5), lambda st: _pt(st, st["road_width"] * 0.5), "MAT_Road", u_scale=0.22, v_scale=0.22)
    _add_strip(g, trk, lambda st: _pt(st, -0.14, 0.036), lambda st: _pt(st, 0.14, 0.036), "MAT_LineWhite",
               mat_fn=lambda i, _st: "MAT_LineWhite" if (i % 6) < 3 else "MAT_Road")
    for sd, nmat in ((-1.0, "MAT_NeonCyan"), (1.0, "MAT_NeonPink")):
        # Glowing curb light strip
        _add_strip(g, trk,
                   lambda st, s=sd: _pt(st, s * (st["road_width"] * 0.5), 0.05),
                   lambda st, s=sd: _pt(st, s * (st["road_width"] * 0.5 + 0.38), 0.05),
                   nmat, flip=(sd < 0))
        # Parallel service lane shoulder deck (used by cruising traffic cars!)
        _add_strip(g, trk,
                   lambda st, s=sd: _pt(st, s * (st["road_width"] * 0.5 + 0.38), 0.01),
                   lambda st, s=sd: _pt(st, s * (st["road_width"] * 0.5 + st["shoulder_width"] + LANE), 0.0),
                   "MAT_Concrete", u_scale=0.14, v_scale=0.14, flip=(sd < 0))
        # Continuous track-boundary safety rail aligned just outside the physics wall
        # (offset +0.40 m so a rider leaning 26 deg at d = +/-wall never clips into it).
        _add_strip(g, trk,
                   lambda st, s=sd: _pt(st, s * (st["road_width"] * 0.5 + st["shoulder_width"] + 0.40), 0.0),
                   lambda st, s=sd: _pt(st, s * (st["road_width"] * 0.5 + st["shoulder_width"] + 0.40), 0.72),
                   "MAT_Steel", flip=(sd > 0), ensure_up=False)
        _add_strip(g, trk,
                   lambda st, s=sd: _pt(st, s * (st["road_width"] * 0.5 + st["shoulder_width"] + 0.60), 0.0),
                   lambda st, s=sd: _pt(st, s * (st["road_width"] * 0.5 + st["shoulder_width"] + 0.60), 0.72),
                   "MAT_Steel", flip=(sd < 0), ensure_up=False)
        _add_strip(g, trk,
                   lambda st, s=sd: _pt(st, s * (st["road_width"] * 0.5 + st["shoulder_width"] + 0.34), 0.78),
                   lambda st, s=sd: _pt(st, s * (st["road_width"] * 0.5 + st["shoulder_width"] + 0.66), 0.78),
                   nmat, flip=(sd < 0))
        # Steel outer barrier wall + glowing neon top rail
        _add_strip(g, trk,
                   lambda st, s=sd: _pt(st, s * (st["road_width"] * 0.5 + st["shoulder_width"] + LANE), 0.0),
                   lambda st, s=sd: _pt(st, s * (st["road_width"] * 0.5 + st["shoulder_width"] + LANE), 1.15),
                   "MAT_Steel", flip=(sd > 0), ensure_up=False)
        _add_strip(g, trk,
                   lambda st, s=sd: _pt(st, s * (st["road_width"] * 0.5 + st["shoulder_width"] + LANE - 0.18), 1.22),
                   lambda st, s=sd: _pt(st, s * (st["road_width"] * 0.5 + st["shoulder_width"] + LANE + 0.18), 1.22),
                   "MAT_NeonAmber" if sd < 0 else "MAT_NeonCyan", flip=(sd < 0))
        # Underside viaduct thickness slab skirt
        _add_strip(g, trk,
                   lambda st, s=sd: _pt(st, s * (st["road_width"] * 0.5 + st["shoulder_width"] + LANE), -1.65),
                   lambda st, s=sd: _pt(st, s * (st["road_width"] * 0.5 + st["shoulder_width"] + LANE), 0.0),
                   "MAT_Concrete", flip=(sd > 0), ensure_up=False)
    # Underside soffit + glowing underside trim stripe
    _add_strip(g, trk,
               lambda st: _pt(st, -(st["road_width"] * 0.5 + st["shoulder_width"] + LANE), -1.65),
               lambda st: _pt(st, (st["road_width"] * 0.5 + st["shoulder_width"] + LANE), -1.65),
               "MAT_Concrete", flip=True, ensure_up=False)
    # Chunky concrete support piers every ~30 m down to city floor Z=0
    # Skip any pier whose columns or crossbeam would drop onto a lower track segment.
    n_sts = len(trk.stations)
    for i in range(0, n_sts, 15):
        st = trk.stations[i]
        p = st["pos_b"]
        if p.z < 2.2:
            continue
        rh = _flat_right(st)
        hits_lower = False
        for off in (-8.2, -6.5, -3.2, 0.0, 3.2, 6.5, 8.2):
            px = p.x + rh.x * off
            py = p.y + rh.y * off
            for j, st2 in enumerate(trk.stations):
                if abs(i - j) < 40 or abs(i - j) > n_sts - 40:
                    continue
                if st2["pos_b"].z >= p.z - 0.5:
                    continue
                deck2 = st2["road_width"] * 0.5 + st2["shoulder_width"] + LANE
                if math.hypot(px - st2["pos_b"].x, py - st2["pos_b"].y) < deck2 + 2.5:
                    hits_lower = True
                    break
            if hits_lower:
                break
        if hits_lower:
            continue
        for sd in (-1.0, 1.0):
            base = Vector((p.x + rh.x * sd * 6.5, p.y + rh.y * sd * 6.5, 0.0))
            g.beveled_box(base + Vector((0, 0, (p.z - 1.5) * 0.5)), (1.15, 1.15, (p.z - 1.5) * 0.5), "MAT_Concrete", bevel=0.14)
            g.beveled_box(base + Vector((0, 0, (p.z - 1.5) * 0.5)), (1.24, 0.22, (p.z - 1.5) * 0.46), "MAT_NeonCyan" if sd < 0 else "MAT_NeonPink", bevel=0.04)
        g.beveled_box(Vector((p.x, p.y, p.z - 1.95)), (8.2, 1.4, 0.65), "MAT_Steel", bevel=0.12, rot_z=_face_dir(st["tangent_b"].x, st["tangent_b"].y))

    # 2. Vast patterned city ground grid (`neon_city_ground.png` + emissive!)
    S_GND = 720.0
    g.quad((-S_GND, -S_GND, 0.0), (S_GND, -S_GND, 0.0), (S_GND, S_GND, 0.0), (-S_GND, S_GND, 0.0),
           "MAT_Ground", [(0, 0), (11, 0), (11, 11), (0, 11)])

    # 3. Dense Multi-Tier Skyscraper Metropolis (70+ varied towers, skybridges & hovering shuttles!)
    trim_cycle = ("MAT_NeonCyan", "MAT_NeonPink", "MAT_NeonAmber")
    facade_cycle = ("MAT_FacadeA", "MAT_FacadeB", "MAT_FacadeC")
    # Inner hero skyline ring (clear of highway corridor!)
    inner_towers = [
        (-95, -45, 22, 22, 68, 0.2), (-132, -16, 18, 22, 86, 0.0), (-110, 26, 20, 18, 58, 0.4),
        (-75, 22, 18, 22, 74, -0.2), (74, -26, 20, 20, 78, 0.1), (96, -34, 18, 18, 92, 0.3),
        (92, 24, 20, 16, 62, -0.3), (66, 18, 16, 18, 72, 0.0),
    ]
    for idx, (tx, ty, w, d, h, rz) in enumerate(inner_towers):
        _add_skyscraper(
            g, tx, ty, w, d, h, rz,
            facade_cycle[idx % 3],
            trim_cycle[idx % 3],
            has_spire=(idx % 2 == 0),
            has_billboard=(idx in (0, 3, 4, 7)),
            has_blade_sign=(idx in (1, 2, 5, 6)),
            billboard_mat="MAT_BbCyberB" if idx in (3, 7) else "MAT_BbCyber",
            has_podium=True,
            has_fins=(idx % 2 == 1),
        )
    # High glowing glass skybridges linking inner twin tower pairs!
    _add_skybridge(g, -95, -45, -132, -16, 44.0, "MAT_NeonCyan")
    _add_skybridge(g, -110, 26, -75, 22, 38.0, "MAT_NeonPink")
    _add_skybridge(g, 74, -26, 96, -34, 48.0, "MAT_NeonPink")
    _add_skybridge(g, 92, 24, 66, 18, 42.0, "MAT_NeonCyan")

    # Mid skyline ring (26 towers with podium storefronts & fins!)
    for i in range(26):
        a = 2 * math.pi * i / 26.0
        r = 250.0 + (i % 3) * 28.0
        tx, ty = math.cos(a) * r, math.sin(a) * r * 0.72
        w = 24.0 + (i % 4) * 6.0
        d = 22.0 + ((i + 1) % 3) * 6.0
        h = 56.0 + (i % 5) * 24.0
        _add_skyscraper(
            g, tx, ty, w, d, h, a * 0.5,
            facade_cycle[(i + 1) % 3],
            trim_cycle[i % 3],
            has_spire=(i % 3 == 0),
            has_billboard=(i % 4 == 0),
            has_blade_sign=(i % 3 == 1),
            billboard_mat="MAT_BbCyberB" if (i % 8 == 4) else "MAT_BbCyber",
            has_podium=(i % 2 == 0),
            has_fins=(i % 3 == 2),
        )
    # Outer towering horizon ring (32 megatowers!)
    for i in range(32):
        a = 2 * math.pi * i / 32.0 + 0.11
        r = 390.0 + (i % 4) * 35.0
        tx, ty = math.cos(a) * r, math.sin(a) * r * 0.85
        w = 34.0 + (i % 3) * 10.0
        d = 32.0 + ((i + 2) % 3) * 8.0
        h = 98.0 + (i % 6) * 28.0
        _add_skyscraper(
            g, tx, ty, w, d, h, a,
            facade_cycle[i % 3],
            trim_cycle[(i + 1) % 3],
            has_spire=(i % 2 == 0),
            has_fins=(i % 2 == 1),
        )
    # Hovering neon traffic spinners soaring high above the skyline!
    for i in range(10):
        a = 2 * math.pi * i / 10.0
        r = 165.0 + (i % 3) * 45.0
        px, py, pz = math.cos(a) * r, math.sin(a) * r * 0.72, 32.0 + (i % 4) * 9.0
        _add_flying_spinner(g, Vector((px, py, pz)), a + math.pi * 0.5, "MAT_NeonPink" if i % 2 == 0 else "MAT_NeonCyan")

    # 4. Glowing elevated neon double-halo checkpoint rings + Start/Finish grand gantry!
    for i in range(1, spec["checkpoints"] + 1):
        st = trk.at(trk.total * i / (spec["checkpoints"] + 1))
        _add_neon_arch_ring(g, st, "MAT_NeonCyan" if i % 2 == 1 else "MAT_NeonPink", "MAT_NeonAmber" if i % 2 == 1 else "MAT_NeonCyan")
    _add_start_arch(g, trk.at(0.0), "neon")
    _add_boost_and_ramps(g, plan)

    g.to_object("Track_Neon_Visual", mats, collection=c_visual, recalc_normals=False)


# ===========================================================================
# Triggers & instances
# ===========================================================================


def place_triggers(trk: _Track, spec: dict, c_trig) -> dict:
    total = trk.total

    def add(name: str, trigger_type: str, st: dict, d_off: float = 0.0, extra=None):
        pos = st["pos_b"] + st["right_b"] * d_off
        ob = gray.add_empty(name, pos, collection=c_trig, display_type="CUBE", display_size=1.0)
        ob["trigger_type"] = trigger_type
        for k, v in (extra or {}).items():
            ob[k] = v
        return ob

    add("START_FINISH", "START_FINISH", trk.at(0.0))
    for idx in range(1, spec["checkpoints"] + 1):
        add(f"CHECKPOINT_{idx}", "CHECKPOINT", trk.at(total * idx / (spec["checkpoints"] + 1)), 0.0, {"order": idx})

    pads = []
    for idx, (k, d_off) in enumerate(spec["boost_pads"], start=1):
        st = trk.at_ctrl(k)
        add(f"Boost_Pad_{idx}", "BOOST_PAD", st, d_off, {"length": 6.0, "width": 2.6, "power": 1.42})
        pads.append((st, d_off, 6.0, 2.6))

    ramps = []
    for idx, (k, d_off) in enumerate(spec["ramps"], start=1):
        st = trk.at_ctrl(k)
        add(f"JUMP_RAMP_{idx}", "JUMP_RAMP", st, d_off, {"length": 5.0, "width": 3.2, "height": 1.0, "launch_vy": 7.5})
        ramps.append((st, d_off, 5.0, 3.2, 1.0))

    for idx, (k, zone_len, force) in enumerate(spec["crosswinds"], start=1):
        add(f"CROSSWIND_ZONE_{idx}", "CROSSWIND_ZONE", trk.at_ctrl(k), 0.0, {"length": zone_len, "force": force})

    for gi, (k, offsets) in enumerate(spec["box_groups"], start=1):
        gid = f"grp_{gi:02d}"
        st = trk.at_ctrl(k)
        for li, d_off in enumerate(offsets):
            add(f"ITEM_BOX_{gid}_{li}", "ITEM_BOX", st, d_off, {"group_id": gid})
    return {"pads": pads, "ramps": ramps}


def place_instances(trk: _Track, spec: dict, c_inst) -> None:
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
        return ob

    def add(prop_id: str, k: float, d: float, scale: float = 1.0, rot=None, anim=None, s=None):
        st = trk.at(trk.s_ctrl(k)) if s is None else trk.at(s)
        pos = st["pos_b"] + st["right_b"] * d
        if rot is None:
            rh = _flat_right(st)
            rot = _face_dir(-rh.x * (1.0 if d > 0 else -1.0), -rh.y * (1.0 if d > 0 else -1.0))
        return add_abs(prop_id, pos, rot, scale, anim)

    hw = spec["shoulder"]
    if theme == "seaside":
        def edge(st, extra: float) -> float:
            return st["road_width"] * 0.5 + hw + extra

        # Lush dense multi-cluster palm tree promenade lining boardwalk, hill & cove!
        for i, (k, side, extra, sc) in enumerate([
            (-1.8, -1.0, 5.4, 1.18), (-1.4, -1.0, 4.8, 1.24), (-0.7, -1.0, 5.6, 1.05), (-0.1, -1.0, 5.0, 1.32),
            (0.4, -1.0, 5.8, 1.12), (0.85, -1.0, 4.9, 1.20), (1.35, -1.0, 5.5, 1.28), (1.75, -1.0, 5.0, 1.06),
            (2.2, -1.0, 5.8, 1.16), (2.75, 1.0, 5.4, 1.18), (3.15, 1.0, 6.8, 1.04), (3.55, -1.0, 5.6, 1.26),
            (4.1, -1.0, 5.2, 1.14), (4.7, 1.0, 6.2, 1.22), (5.5, -1.0, 6.0, 1.10), (6.4, 1.0, 6.6, 1.20),
            (7.1, 1.0, 5.8, 1.24), (8.0, 1.0, 6.4, 1.08), (8.5, 1.0, 5.4, 1.26), (9.0, 1.0, 6.8, 1.16),
            (9.6, 1.0, 5.8, 1.12), (10.1, 1.0, 6.4, 1.28), (10.9, 1.0, 5.6, 1.18), (11.4, 1.0, 6.2, 1.22),
            (11.9, 1.0, 5.8, 1.10), (12.5, 1.0, 6.4, 1.20), (12.9, -1.0, 6.2, 1.26), (16.1, -1.0, 5.8, 1.20),
            (16.4, 1.0, 5.6, 1.14), (0.15, 1.0, 6.2, 1.18), (1.45, 1.0, 6.4, 1.10), (2.35, 1.0, 6.2, 1.24),
        ]):
            st = trk.at_ctrl(k)
            add("tree_palm", k, side * edge(st, extra), sc, rot=0.9 * i + 0.4 * side)
        # Colorful striped beach umbrellas + loungers along golden sandy beaches!
        for i, (k, side, extra, sc) in enumerate([
            (0.2, 1.0, 4.2, 1.08), (1.05, 1.0, 4.8, 1.02), (1.7, 1.0, 4.4, 1.06), (2.5, 1.0, 4.8, 1.00),
            (3.4, 1.0, 4.6, 1.04), (8.8, 1.0, 4.8, 1.08), (9.4, 1.0, 5.2, 1.02), (10.0, 1.0, 4.6, 1.06),
            (10.7, 1.0, 4.8, 1.02), (11.2, 1.0, 5.4, 1.08), (11.75, 1.0, 4.6, 1.04), (12.25, 1.0, 5.0, 1.00),
            (12.6, 1.0, 4.6, 1.05), (9.6, -1.0, 4.8, 1.02), (11.5, -1.0, 4.8, 1.06), (16.2, -1.0, 4.6, 1.04),
        ]):
            st = trk.at_ctrl(k)
            add("beach_umbrella", k, side * edge(st, extra), sc, rot=0.7 * i)
        # Ornate flower-basket Mediterranean streetlamps framing the full circuit!
        for i, (k, side) in enumerate([
            (-1.5, -1.0), (-0.85, -1.0), (-0.1, 1.0), (0.6, 1.0), (1.25, -1.0), (1.9, -1.0),
            (2.65, -1.0), (3.35, -1.0), (4.9, 1.0), (6.7, 1.0), (8.6, -1.0), (10.4, -1.0),
            (12.1, -1.0), (13.3, 1.0), (14.4, -1.0), (15.4, 1.0),
        ]):
            st = trk.at_ctrl(k)
            add("lamp_post", k, side * edge(st, 1.45), 1.02)
        for i, (k, side, extra) in enumerate([(1.5, 1.0, 7.6), (8.9, 1.0, 7.8), (11.0, -1.0, 7.4), (12.4, 1.0, 8.2)]):
            st = trk.at_ctrl(k)
            add("lifeguard_tower", k, side * edge(st, extra), 1.18)
        # Sculpted sunlit coastal limestone boulder clusters anchoring coves & cliff edges!
        for i, (k, side, extra, sc) in enumerate([
            (3.7, 1.0, 7.2, 1.7), (4.5, -1.0, 6.8, 1.5), (4.9, 1.0, 7.8, 1.9), (5.6, -1.0, 7.2, 1.6),
            (6.2, 1.0, 8.4, 2.0), (6.9, -1.0, 7.4, 1.6), (7.6, 1.0, 8.2, 1.8), (8.2, 1.0, 7.8, 1.5),
            (9.9, 1.0, 8.6, 1.6), (10.8, 1.0, 8.2, 1.8), (11.8, 1.0, 8.4, 1.5), (12.8, 1.0, 7.4, 1.9),
            (16.0, 1.0, 7.8, 1.7), (1.3, 1.0, 7.8, 1.3),
        ]):
            st = trk.at_ctrl(k)
            add("rock", k, side * edge(st, extra), sc, rot=1.3 * i)
        # Colorful Mediterranean sloops cruising lagoon & outer bay!
        for i, (bx, by, rot, sc) in enumerate([
            (205.0, 35.0, 0.6, 2.1), (-215.0, -35.0, 2.4, 1.9), (25.0, 182.0, 1.2, 2.2),
            (20.0, -30.0, -0.7, 1.8), (-18.0, 42.0, 2.1, 1.7), (62.0, -14.0, 0.3, 1.6),
            (72.0, 48.0, -1.4, 1.9), (-62.0, -72.0, 1.0, 1.6), (225.0, -98.0, -0.4, 2.0),
            (-205.0, 118.0, 2.2, 2.0),
        ]):
            add_abs("sailboat", Vector((bx, by, SEA_LEVEL - 0.06)), rot, sc, {
                "anim_kind": "bob", "anim_speed": 0.28 + 0.05 * i, "anim_phase": 1.1 * i, "anim_amp": 0.22 + 0.03 * i,
            })
        # Festive coastal grandstands with cheering spectators (kept clear of Ferris wheel plaza!)
        for i, (s_off, side) in enumerate([(-28.0, -1.0), (-28.0, 1.0), (156.0, -1.0), (520.0, -1.0), (942.0, -1.0)]):
            st = trk.at(s_off)
            add("spectator_stand", 0.0, side * edge(st, 5.2), 1.06, s=s_off)
        # Plump stylized arcade cumulus clouds ringing the sky!
        for i, (k, dx, dz, sc) in enumerate([
            (0.6, 0.0, 42.0, 3.8), (2.8, 12.0, 52.0, 4.4), (5.2, -10.0, 48.0, 4.0), (7.6, 16.0, 58.0, 4.6),
            (9.8, -14.0, 44.0, 3.6), (11.8, 10.0, 50.0, 4.2), (14.2, -18.0, 46.0, 4.0), (16.0, 14.0, 62.0, 4.8),
        ]):
            st = trk.at_ctrl(k)
            add_abs("cloud", st["pos_b"] + Vector((dx, 0.0, dz)), 0.5 * i, sc, {
                "anim_kind": "drift", "anim_speed": 0.03 + 0.008 * i, "anim_phase": 1.7 * i, "anim_amp": 8.0 + 1.5 * i,
            })
    else:
        LANE = 5.4

        def shoulder_edge(st, extra: float = 0.55) -> float:
            return st["road_width"] * 0.5 + hw + extra

        def deck_edge(st, extra: float = 0.9) -> float:
            return st["road_width"] * 0.5 + hw + LANE - extra

        for k, side in [
            (0.6, -1.0), (1.8, 1.0), (3.0, -1.0), (4.2, 1.0), (5.6, -1.0), (6.6, 1.0),
            (7.8, -1.0), (9.8, 1.0), (11.2, -1.0), (12.4, 1.0), (13.8, -1.0), (15.2, 1.0),
            (16.6, -1.0), (18.2, 1.0), (19.6, -1.0), (21.2, 1.0),
        ]:
            st = trk.at_ctrl(k)
            add("lamp_post", k, side * deck_edge(st, 0.75), 1.08)
        for i, (k, side) in enumerate([
            (1.2, 1.0), (2.5, -1.0), (3.6, 1.0), (5.1, 1.0), (6.2, -1.0), (8.6, 1.0),
            (9.6, -1.0), (11.8, 1.0), (14.2, -1.0), (15.8, 1.0), (17.2, 1.0), (22.3, 1.0),
        ]):
            st = trk.at_ctrl(k)
            add("neon_sign", k, side * shoulder_edge(st, 1.35), 1.05 + 0.08 * (i % 3))
        for i, (k, side) in enumerate([(0.2, 1.0), (4.8, -1.0), (8.0, 1.0), (12.0, 1.0), (16.0, -1.0), (18.6, 1.0)]):
            st = trk.at_ctrl(k)
            add("tree_pine", k, side * deck_edge(st, 0.8), 0.78 + 0.1 * (i % 3), rot=0.8 * i)
        for k, side in [(2.9, 1.0), (10.8, -1.0), (14.9, -1.0), (20.4, 1.0)]:
            st = trk.at_ctrl(k)
            add("bus_stop", k, side * deck_edge(st, 1.35), 1.05)
        for k, side in [(1.0, -1.0), (4.4, 1.0), (7.0, -1.0), (10.0, -1.0), (13.2, 1.0), (16.9, -1.0), (19.4, 1.0), (21.5, 1.0)]:
            st = trk.at_ctrl(k)
            add("billboard", k, side * deck_edge(st, 0.55), 1.05)
        for s_off, side in [(-28.0, -1.0), (-28.0, 1.0), (46.0, 1.0), (380.0, -1.0), (720.0, 1.0)]:
            st = trk.at(s_off)
            add("spectator_stand", 0.0, side * deck_edge(st, 1.45), 1.05, s=s_off)
        for i, (k, side) in enumerate([
            (-0.7, -1.0), (-0.3, 1.0), (0.35, -1.0), (0.9, 1.0), (1.6, -1.0),
            (2.0, 1.0), (11.5, 1.0), (14.6, -1.0), (20.8, 1.0), (22.0, -1.0),
        ]):
            st = trk.at_ctrl(k)
            add("pedestrian", k, side * shoulder_edge(st, 1.25), 1.0, anim={
                "anim_kind": "wave", "anim_speed": 0.55 + 0.07 * i, "anim_phase": 0.9 * i, "anim_amp": 0.55 + 0.05 * (i % 3),
            })
        for direction, speed, phases in [(1.0, 12.5, [40.0, 240.0, 440.0, 640.0, 840.0]), (-1.0, 10.0, [110.0, 310.0, 510.0, 710.0, 910.0])]:
            for phase in phases:
                st = trk.at(phase)
                d = direction * (st["road_width"] * 0.5 + hw + 3.1)
                pos = st["pos_b"] + st["right_b"] * d
                th = _flat_tangent(st) * direction
                add_abs("car", pos, _face_dir(th.x, th.y), 1.0, {
                    "anim_kind": "drive", "anim_speed": speed, "anim_phase": phase, "anim_offset": round(d, 3), "anim_dir": direction,
                })
    print(f"[formal_tracks] {spec['id']} instances: " + ", ".join(f"{k}={v}" for k, v in sorted(counter.items())))


def build_track(spec: dict, path: Path) -> None:
    scene = gray.reset_scene()
    scene["display_name"] = spec["display"]
    scene.render.fps = FPS
    c_spline = gray.new_collection(scene, "TRACK_SPLINE")
    c_visual = gray.new_collection(scene, "TRACK_VISUAL")
    c_inst = gray.new_collection(scene, "TRACK_INSTANCES")
    c_trig = gray.new_collection(scene, "TRACK_TRIGGERS")

    scale = _fit_scale(spec)
    curve_obj = _make_curve(c_spline, spec, scale)
    trk = _sample_track(curve_obj, spec)
    plan = place_triggers(trk, spec, c_trig)
    if spec["theme"] == "seaside":
        mats = _seaside_materials()
        build_seaside(trk, spec, mats, c_visual, plan)
    else:
        mats = _neon_materials()
        build_neon(trk, spec, mats, c_visual, plan)
    place_instances(trk, spec, c_inst)
    gray.save_blend(path)
    print(f"[formal_tracks] saved stylized-PBR {spec['id']} -> {path}")
