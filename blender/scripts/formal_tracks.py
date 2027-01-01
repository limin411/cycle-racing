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
        "MAT_Road": pk.make_pbr_mat("MAT_Road_Seaside", albedo="asphalt_sunny_albedo.png", normal="asphalt_normal.png", roughness_map="asphalt_rough.png", normal_strength=0.65),
        "MAT_LineWhite": pk.make_pbr_mat("MAT_LineWhite", color=(0.98, 0.98, 0.98), roughness=0.45),
        "MAT_CurbRed": pk.make_pbr_mat("MAT_CurbRed", color=(0.96, 0.30, 0.24), roughness=0.52),
        "MAT_CurbCream": pk.make_pbr_mat("MAT_CurbCream", color=(0.99, 0.96, 0.88), roughness=0.52),
        "MAT_Sand": pk.make_pbr_mat("MAT_Sand", albedo="sand_albedo.png", normal="sand_normal.png", roughness_map="sand_rough.png", normal_strength=0.6),
        "MAT_Grass": pk.make_pbr_mat("MAT_Grass", albedo="grass_albedo.png", normal="grass_normal.png", roughness_map="grass_rough.png", normal_strength=0.65),
        "MAT_Wood": pk.make_pbr_mat("MAT_Wood", albedo="wood_albedo.png", normal="wood_normal.png", roughness_map="wood_rough.png", normal_strength=0.7),
        "MAT_Concrete": pk.make_pbr_mat("MAT_Concrete", albedo="concrete_albedo.png", normal="concrete_normal.png", roughness_map="concrete_rough.png", normal_strength=0.65),
        "MAT_Rock": pk.make_pbr_mat("MAT_Rock", albedo="rock_albedo.png", normal="rock_normal.png", roughness_map="rock_rough.png", normal_strength=0.85),
        "MAT_Roof": pk.make_pbr_mat("MAT_Roof", albedo="roof_albedo.png", normal="roof_normal.png", roughness_map="roof_rough.png", normal_strength=0.8),
        "MAT_VillaFacade": pk.make_pbr_mat("MAT_VillaFacade", albedo="seaside_facade.png", normal="plaster_normal.png", normal_strength=0.3, roughness=0.66),
        "MAT_PlasterCream": pk.make_pbr_mat("MAT_PlasterCream", albedo="plaster_cream_albedo.png", normal="plaster_normal.png", roughness=0.72),
        "MAT_AwningTeal": pk.make_pbr_mat("MAT_AwningTeal", albedo="awning_teal.png", roughness=0.68, double_sided=True),
        "MAT_AwningCoral": pk.make_pbr_mat("MAT_AwningCoral", albedo="awning_coral.png", roughness=0.68, double_sided=True),
        "MAT_Lighthouse": pk.make_pbr_mat("MAT_Lighthouse", albedo="lighthouse_stripes.png", roughness=0.45),
        "MAT_StartBanner": pk.make_pbr_mat("MAT_StartBanner_Seaside", albedo="start_banner_seaside.png", roughness=0.42, double_sided=True),
        "MAT_BbResort": pk.make_pbr_mat("MAT_BbResort", albedo="billboard_seaside_resort.png", roughness=0.36, coat=0.4),
        "MAT_BbSurf": pk.make_pbr_mat("MAT_BbSurf", albedo="billboard_seaside_surf.png", roughness=0.36, coat=0.4),
        "MAT_Steel": pk.make_pbr_mat("MAT_Steel_White", color=(0.96, 0.97, 1.0), roughness=0.24, metallic=0.45, coat=0.6),
        "MAT_Coral": pk.make_pbr_mat("MAT_CoralAccent", color=(1.0, 0.36, 0.28), roughness=0.32, coat=0.5),
        "MAT_Yellow": pk.make_pbr_mat("MAT_YellowAccent", color=(1.0, 0.80, 0.16), roughness=0.30, coat=0.5),
        "MAT_Teal": pk.make_pbr_mat("MAT_TealAccent", color=(0.12, 0.78, 0.88), roughness=0.30, coat=0.5),
        "MAT_Pink": pk.make_pbr_mat("MAT_PinkAccent", color=(1.0, 0.42, 0.68), roughness=0.30, coat=0.5),
        "MAT_WarmBulb": pk.make_pbr_mat("MAT_WarmBulb", color=(1.0, 0.96, 0.76), emission=(1.0, 0.88, 0.50), emission_strength=3.0, roughness=0.12),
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
        "MAT_Concrete": pk.make_pbr_mat("MAT_Concrete_Neon", albedo="concrete_albedo.png", normal="concrete_normal.png", roughness_map="concrete_rough.png", color=(0.35, 0.38, 0.48), roughness=0.45),
        "MAT_Steel": pk.make_pbr_mat("MAT_Steel_Neon", color=(0.13, 0.16, 0.24), roughness_map="metal_rough.png", metallic=0.85),
        "MAT_Ground": pk.make_pbr_mat(
            "MAT_CityGround",
            albedo="neon_city_ground.png",
            emission_map="neon_city_ground_emissive.png",
            emission_strength=2.4,
            roughness=0.28,
            metallic=0.2,
            coat=0.45,
            coat_roughness=0.08,
        ),
        "MAT_FacadeA": pk.make_pbr_mat(
            "MAT_Skyscraper_A",
            albedo="neon_facade_a.png",
            roughness_map="neon_facade_a_rough.png",
            emission_map="neon_facade_a_emissive.png",
            emission_strength=2.6,
            metallic=0.45,
            coat=0.65,
            coat_roughness=0.08,
        ),
        "MAT_FacadeB": pk.make_pbr_mat(
            "MAT_Skyscraper_B",
            albedo="neon_facade_b.png",
            roughness_map="neon_facade_b_rough.png",
            emission_map="neon_facade_b_emissive.png",
            emission_strength=2.6,
            metallic=0.45,
            coat=0.65,
            coat_roughness=0.08,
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
    hw = st["road_width"] * 0.5 + st["shoulder_width"] + 1.15
    rh = _flat_right(st)
    tf = _flat_tangent(st)
    p = st["pos_b"]
    rz = _face_dir(tf.x, tf.y)
    # Two chunky sculpted gantry towers
    for side in (-1.0, 1.0):
        base = p + rh * (side * hw)
        if theme == "seaside":
            g.tube([base + Vector((0, 0, -0.5)), base + Vector((0, 0, 8.8))], [0.68, 0.52], 12, "MAT_Steel")
            g.sphere(base + Vector((0, 0, 9.1)), 0.65, 0.65, 0.65, "MAT_Coral", segs=12, rings=8)
            g.tube([base + Vector((0, 0, 1.0)), base + Vector((0, 0, 1.5))], 0.70, 12, "MAT_Teal")
        else:
            g.beveled_box(base + Vector((0, 0, 4.4)), (0.68, 0.85, 4.8), "MAT_Steel", bevel=0.14, rot_z=rz)
            g.beveled_box(base + Vector((0, 0, 4.5)) - rh * (side * 0.65), (0.12, 0.14, 4.4), "MAT_NeonCyan", bevel=0.04, rot_z=rz)
            g.beveled_box(base + Vector((0, 0, 9.3)), (0.85, 0.95, 0.35), "MAT_NeonPink", bevel=0.08, rot_z=rz)

    # Overhead banner beam displaying our bespoke AI checkered/neon arch texture!
    c = p + Vector((0, 0, 7.6))
    half_h = 2.0
    th = 0.42
    L = p + rh * (-hw)
    R = p + rh * hw
    g.quad(L + Vector((0, 0, 7.6 - half_h)) + tf * th, R + Vector((0, 0, 7.6 - half_h)) + tf * th,
           R + Vector((0, 0, 7.6 + half_h)) + tf * th, L + Vector((0, 0, 7.6 + half_h)) + tf * th,
           "MAT_StartBanner", [(0, 0), (1, 0), (1, 1), (0, 1)])
    g.quad(R + Vector((0, 0, 7.6 - half_h)) - tf * th, L + Vector((0, 0, 7.6 - half_h)) - tf * th,
           L + Vector((0, 0, 7.6 + half_h)) - tf * th, R + Vector((0, 0, 7.6 + half_h)) - tf * th,
           "MAT_StartBanner", [(0, 0), (1, 0), (1, 1), (0, 1)])
    # Top/bottom frame trim
    for z in (7.6 - half_h - 0.16, 7.6 + half_h + 0.16):
        g.tube([L + Vector((0, 0, z)), R + Vector((0, 0, z))], 0.24, 10, "MAT_Yellow" if theme == "seaside" else "MAT_NeonCyan")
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


def _add_villa(g: pk.PbrGeo, pos: Vector, rot_z: float, w: float, d: float, h: float, awning_mat: str) -> None:
    """Mediterranean resort villa using AI arched-window/flowerbox facade texture."""
    # Stone plinth + textured stucco walls + terracotta hip roof + shop awning!
    g.beveled_box(pos + Vector((0, 0, 0.35)), (w * 0.53, d * 0.53, 0.35), "MAT_Concrete", bevel=0.06, rot_z=rot_z)
    g.box(pos + Vector((0, 0, 0.7 + h * 0.5)), (w * 0.5, d * 0.5, h * 0.5), "MAT_PlasterCream",
          side_mat="MAT_VillaFacade", top_mat="MAT_PlasterCream", side_uvs_fit=True, rot_z=rot_z)
    # Terracotta hip roof overhang
    rx = w * 0.58
    ry = d * 0.58
    z0 = 0.7 + h
    czr, szr = math.cos(rot_z), math.sin(rot_z)

    def _p(x, y, z):
        return pos + Vector((x * czr - y * szr, x * szr + y * czr, z))

    g.quad(_p(-rx, -ry, z0), _p(rx, -ry, z0), _p(rx * 0.25, -ry * 0.15, z0 + 2.4), _p(-rx * 0.25, -ry * 0.15, z0 + 2.4), "MAT_Roof", [(0, 0), (2, 0), (1.3, 1.4), (0.7, 1.4)])
    g.quad(_p(rx, -ry, z0), _p(rx, ry, z0), _p(rx * 0.25, ry * 0.15, z0 + 2.4), _p(rx * 0.25, -ry * 0.15, z0 + 2.4), "MAT_Roof", [(0, 0), (2, 0), (1.3, 1.4), (0.7, 1.4)])
    g.quad(_p(rx, ry, z0), _p(-rx, ry, z0), _p(-rx * 0.25, ry * 0.15, z0 + 2.4), _p(rx * 0.25, ry * 0.15, z0 + 2.4), "MAT_Roof", [(0, 0), (2, 0), (1.3, 1.4), (0.7, 1.4)])
    g.quad(_p(-rx, ry, z0), _p(-rx, -ry, z0), _p(-rx * 0.25, -ry * 0.15, z0 + 2.4), _p(-rx * 0.25, ry * 0.15, z0 + 2.4), "MAT_Roof", [(0, 0), (2, 0), (1.3, 1.4), (0.7, 1.4)])
    # Charming striped front cafe awning
    g.quad(_p(-w * 0.48, -d * 0.50, 3.2), _p(w * 0.48, -d * 0.50, 3.2),
           _p(w * 0.48, -d * 0.50 - 2.1, 2.35), _p(-w * 0.48, -d * 0.50 - 2.1, 2.35), awning_mat, [(0, 0), (1.5, 0), (1.5, 1), (0, 1)])
    # Porch timber deck + leaning surfboards
    g.beveled_box(_p(0, -d * 0.5 - 1.2, 0.25), (w * 0.5, 1.3, 0.25), "MAT_Wood", bevel=0.05, rot_z=rot_z)


def _add_ferris_wheel(g: pk.PbrGeo, center: Vector, rot_z: float) -> None:
    """Iconic colorful coastal Ferris wheel towering behind the boardwalk bay!"""
    R = 18.0
    czr, szr = math.cos(rot_z), math.sin(rot_z)

    def _p(x, y, z):
        return center + Vector((x * czr - y * szr, x * szr + y * czr, z))

    hub_z = R + 5.5
    # Twin white A-frame support legs
    for sx in (-3.2, 3.2):
        g.tube([_p(sx, -11.5, 0.0), _p(sx, 0.0, hub_z)], 0.72, 10, "MAT_Steel")
        g.tube([_p(sx, 11.5, 0.0), _p(sx, 0.0, hub_z)], 0.72, 10, "MAT_Steel")
    g.tube([_p(-4.2, 0, hub_z), _p(4.2, 0, hub_z)], 1.25, 14, "MAT_Coral")
    # Dual outer glowing wheel rims
    n_gond = 14
    for sx in (-1.8, 1.8):
        rim = [_p(sx, math.cos(2 * math.pi * i / 28) * R, hub_z + math.sin(2 * math.pi * i / 28) * R) for i in range(28)]
        g.tube(rim, 0.42, 8, "MAT_Steel", closed=True)
    gond_mats = ("MAT_Coral", "MAT_Yellow", "MAT_Teal", "MAT_Pink")
    for i in range(n_gond):
        a = 2.0 * math.pi * i / n_gond
        ry, rz = math.cos(a) * R, hub_z + math.sin(a) * R
        g.tube([_p(-1.8, 0, hub_z), _p(-1.8, ry, rz)], 0.16, 6, "MAT_Steel")
        g.tube([_p(1.8, 0, hub_z), _p(1.8, ry, rz)], 0.16, 6, "MAT_Steel")
        g.tube([_p(-1.8, ry, rz), _p(1.8, ry, rz)], 0.18, 6, "MAT_WarmBulb")
        gm = gond_mats[i % len(gond_mats)]
        g.sphere(_p(0.0, ry, rz - 1.55), 1.35, 1.25, 1.35, gm, segs=10, rings=8)
        g.sphere(_p(0.0, ry, rz - 0.55), 0.75, 0.75, 0.35, "MAT_Steel", segs=8, rings=5)


def _add_pier_and_gazebo(g: pk.PbrGeo, base: Vector, dir_xy: Vector) -> None:
    """Real timber boardwalk pier + charming striped coastal gazebo pavilion."""
    fwd = Vector((dir_xy.x, dir_xy.y, 0.0)).normalized()
    right = Vector((-fwd.y, fwd.x, 0.0))
    rz = _face_dir(fwd.x, fwd.y)
    # Pier timber planks extending over the bay
    length = 30.0
    center = base + fwd * (length * 0.5)
    g.beveled_box(center + Vector((0, 0, 2.0)), (4.8, length * 0.5, 0.35), "MAT_Wood", bevel=0.06, rot_z=rz)
    for k in range(0, 32, 6):
        p = base + fwd * k
        for s in (-4.0, 4.0):
            g.tube([p + right * s + Vector((0, 0, -2.0)), p + right * s + Vector((0, 0, 3.2))], 0.28, 8, "MAT_Wood")
    # Side railings
    for s in (-4.3, 4.3):
        g.tube([base + right * s + Vector((0, 0, 3.1)), base + fwd * length + right * s + Vector((0, 0, 3.1))], 0.10, 6, "MAT_Steel")
    # Open octagonal gazebo pavilion at pier head!
    end = base + fwd * (length + 2.5)
    g.revolve_z([(7.8, -1.5), (8.2, 2.35)], 8, "MAT_Wood", center=(end.x, end.y, 0), cap_top=True)
    for i in range(8):
        a = 2 * math.pi * i / 8
        px, py = end.x + math.cos(a) * 6.5, end.y + math.sin(a) * 6.5
        g.tube([(px, py, 2.3), (px, py, 6.8)], 0.22, 8, "MAT_Steel")
    g.revolve_z([(8.4, 6.7), (4.5, 8.8), (0.3, 10.6)], 8, "MAT_AwningCoral", center=(end.x, end.y, 0), cap_bottom=True, explicit_uv=True, u_repeat=2.0)
    g.sphere((end.x, end.y, 10.9), 0.55, 0.55, 0.65, "MAT_Yellow", segs=10, rings=8)
    g.sphere((end.x, end.y, 5.8), 0.65, 0.65, 0.65, "MAT_WarmBulb", segs=10, rings=8)


def _add_seaside_billboard(g: pk.PbrGeo, pos: Vector, rot_z: float, mat_name: str) -> None:
    czr, szr = math.cos(rot_z), math.sin(rot_z)

    def _p(x, y, z):
        return pos + Vector((x * czr - y * szr, x * szr + y * czr, z))

    for sx in (-4.2, 4.2):
        g.tube([_p(sx, 0, -0.5), _p(sx, 0, 8.8)], 0.34, 10, "MAT_Wood")
    g.beveled_box(_p(0, 0, 6.2), (5.5, 0.35, 3.15), "MAT_Wood", bevel=0.14, rot_z=rot_z)
    fit = [(0, 0), (1, 0), (1, 1), (0, 1)]
    g.quad(_p(-5.1, -0.38, 3.35), _p(5.1, -0.38, 3.35), _p(5.1, -0.38, 9.05), _p(-5.1, -0.38, 9.05), mat_name, fit)
    g.quad(_p(5.1, 0.38, 3.35), _p(-5.1, 0.38, 3.35), _p(-5.1, 0.38, 9.05), _p(5.1, 0.38, 9.05), mat_name, fit)


def _add_coastal_island(g: pk.PbrGeo, cx: float, cy: float, rx: float, ry: float, h: float, seed: float) -> None:
    segs = 20
    rings = []
    for lvl, (sc, z) in enumerate(((1.22, -1.5), (1.0, SEA_LEVEL + 0.15), (0.72, h * 0.55), (0.42, h * 0.90), (0.14, h))):
        row = []
        for s in range(segs):
            a = 2 * math.pi * s / segs
            wob = 1.0 + 0.16 * math.sin(3 * a + seed) + 0.10 * math.cos(5 * a - seed * 1.4)
            row.append((cx + math.cos(a) * rx * sc * wob, cy + math.sin(a) * ry * sc * wob, z))
        rings.append(row)
    g.loft_rings(rings, "MAT_Grass", mats_per_band=["MAT_Sand", "MAT_Rock", "MAT_Grass", "MAT_Grass"], cap_end=True, uv_scale=0.05)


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

    # 1. Asphalt track road + crisp dashed center & solid edge lines + sculpted curbs
    _add_strip(g, trk, lambda st: _pt(st, -st["road_width"] * 0.5), lambda st: _pt(st, st["road_width"] * 0.5), "MAT_Road", u_scale=0.18, v_scale=0.18)
    _add_strip(g, trk, lambda st: _pt(st, -0.14, 0.036), lambda st: _pt(st, 0.14, 0.036), "MAT_LineWhite",
               mat_fn=lambda i, _st: "MAT_LineWhite" if (i % 6) < 3 else "MAT_Road")
    for sd in (-1.0, 1.0):
        _add_strip(g, trk,
                   lambda st, s=sd: _pt(st, s * (st["road_width"] * 0.5 - 0.36), 0.035),
                   lambda st, s=sd: _pt(st, s * (st["road_width"] * 0.5 - 0.08), 0.035),
                   "MAT_LineWhite", flip=(sd < 0))
        # Raised colorful coastal curbs
        _add_strip(g, trk,
                   lambda st, s=sd: _pt(st, s * (st["road_width"] * 0.5), 0.08),
                   lambda st, s=sd: _pt(st, s * (st["road_width"] * 0.5 + 0.55), 0.08),
                   "MAT_CurbRed",
                   mat_fn=lambda i, _st: "MAT_CurbRed" if (i % 4) < 2 else "MAT_CurbCream",
                   flip=(sd < 0))
        # Wood boardwalk / sandy coastal shoulder
        _add_strip(g, trk,
                   lambda st, s=sd: _pt(st, s * (st["road_width"] * 0.5 + 0.55), 0.02),
                   lambda st, s=sd: _pt(st, s * (st["road_width"] * 0.5 + st["shoulder_width"]), 0.0),
                   "MAT_Sand",
                   mat_fn=lambda _i, st: "MAT_Wood" if st["bw"] > 0.4 or st["cw"] > 0.4 else "MAT_Sand",
                   u_scale=0.22, v_scale=0.22, flip=(sd < 0))
        # Wide sweeping coastal embankments into beach / grassy hills / seawall
        _add_strip(g, trk,
                   lambda st, s=sd: _pt(st, s * (st["road_width"] * 0.5 + st["shoulder_width"]), 0.0),
                   lambda st, s=sd: Vector((st["pos_b"].x + _flat_right(st).x * s * (st["road_width"] * 0.5 + st["shoulder_width"] + (18.0 if st["cw"] < 0.4 else 1.2)),
                                            st["pos_b"].y + _flat_right(st).y * s * (st["road_width"] * 0.5 + st["shoulder_width"] + (18.0 if st["cw"] < 0.4 else 1.2)),
                                            SEA_LEVEL - 0.6 if st["cw"] > 0.4 else SEA_LEVEL + 0.05)),
                   "MAT_Sand",
                   mat_fn=lambda _i, st: "MAT_Concrete" if st["cw"] > 0.4 else ("MAT_Grass" if st["hill"] > 0.4 else "MAT_Sand"),
                   u_scale=0.06, v_scale=0.06, flip=(sd < 0))

    # 2. Vast clean ocean surface disc (`MAT_Water_Seaside` replaced by custom GLSL shader in client!)
    R_SEA = 720.0
    segs_sea = 64
    c_sea = g.vert((0.0, 0.0, SEA_LEVEL))
    ring = [g.vert((math.cos(2 * math.pi * i / segs_sea) * R_SEA, math.sin(2 * math.pi * i / segs_sea) * R_SEA, SEA_LEVEL)) for i in range(segs_sea)]
    for i in range(segs_sea):
        g.face((c_sea, ring[i], ring[(i + 1) % segs_sea]), "MAT_Water", [(0.5, 0.5), (0, 0), (1, 0)])

    # 3. Gorgeous Lighthouse Island inside the turquoise bay!
    _add_coastal_island(g, -48.0, -8.0, 26.0, 21.0, 5.2, 1.2)
    lh = Vector((-50.0, -6.0, 5.0))
    g.revolve_z([(4.8, 0.0), (4.0, 3.0), (3.1, 14.0), (2.4, 22.0), (2.9, 22.8), (2.9, 23.8)], 20, "MAT_Lighthouse", center=(lh.x, lh.y, lh.z), explicit_uv=True, v_repeat=1.5)
    g.revolve_z([(2.1, 23.8), (2.1, 27.0)], 16, "MAT_WarmBulb", center=(lh.x, lh.y, lh.z))
    g.revolve_z([(3.2, 27.0), (1.8, 29.2), (0.15, 30.8)], 16, "MAT_Coral", center=(lh.x, lh.y, lh.z), cap_bottom=True)
    _add_villa(g, Vector((-39.0, -12.0, 4.4)), 0.8, 8.5, 6.2, 4.6, "MAT_AwningTeal")

    # Extra scenic sandy cays & distant horizon mountain islands (NO flat empty horizon!)
    _add_coastal_island(g, 38.0, 18.0, 18.0, 14.0, 3.2, 2.7)
    _add_coastal_island(g, 15.0, 56.0, 12.0, 9.0, 2.4, 4.1)
    for cx, cy, rx, ry, h, sd in (
        (-360.0, 180.0, 115.0, 82.0, 58.0, 0.5),
        (-140.0, 360.0, 130.0, 86.0, 68.0, 1.3),
        (180.0, 340.0, 140.0, 95.0, 62.0, 2.4),
        (370.0, 90.0, 120.0, 78.0, 54.0, 3.7),
        (310.0, -290.0, 135.0, 92.0, 48.0, 4.5),
        (-280.0, -320.0, 125.0, 88.0, 50.0, 5.2),
        (-420.0, -40.0, 96.0, 76.0, 42.0, 6.1),
    ):
        _add_coastal_island(g, cx, cy, rx, ry, h, sd)

    # 4. Mediterranean Boardwalk Village lining start/finish & beach straights!
    village_spots = [
        (-1.2, -1.0, 14.5, 9.5, 7.2, 7.5, "MAT_AwningCoral"),
        (-0.5, -1.0, 15.0, 10.5, 7.8, 9.2, "MAT_AwningTeal"),
        (0.25, -1.0, 14.0, 9.0, 7.0, 6.8, "MAT_AwningCoral"),
        (0.95, -1.0, 14.8, 11.0, 8.0, 10.0, "MAT_AwningTeal"),
        (1.65, -1.0, 14.2, 8.8, 6.8, 7.0, "MAT_AwningCoral"),
        (2.4, -1.0, 14.6, 10.0, 7.5, 8.4, "MAT_AwningTeal"),
        (3.1, -1.0, 15.2, 9.5, 7.2, 7.2, "MAT_AwningCoral"),
        (4.8, -1.0, 16.0, 9.0, 7.0, 7.8, "MAT_AwningTeal"),
        (6.4, -1.0, 16.5, 10.0, 7.6, 8.5, "MAT_AwningCoral"),
        (8.2, -1.0, 16.0, 9.5, 7.2, 7.2, "MAT_AwningTeal"),
        (10.0, -1.0, 15.5, 10.2, 7.5, 8.2, "MAT_AwningCoral"),
        (11.8, -1.0, 15.5, 9.0, 7.0, 6.8, "MAT_AwningTeal"),
    ]
    for k, side, extra, w, d, h, am in village_spots:
        st = trk.at_ctrl(k)
        rh = _flat_right(st)
        dist = st["road_width"] * 0.5 + st["shoulder_width"] + extra
        pos = Vector((st["pos_b"].x + rh.x * side * dist, st["pos_b"].y + rh.y * side * dist, max(SEA_LEVEL + 0.1, st["pos_b"].z - 0.8)))
        rot = _face_dir(-rh.x * side, -rh.y * side)
        _add_villa(g, pos, rot, w, d, h, am)

    # 5. Boardwalk Pier + Striped Open Gazebo Pavilion + GIANT FERRIS WHEEL!
    st_pier = trk.at_ctrl(0.8)
    rh_p = _flat_right(st_pier)
    pier_base = Vector((st_pier["pos_b"].x + rh_p.x * 10.5, st_pier["pos_b"].y + rh_p.y * 10.5, SEA_LEVEL))
    _add_pier_and_gazebo(g, pier_base, rh_p)
    st_fw = trk.at_ctrl(1.9)
    rh_fw = _flat_right(st_fw)
    _add_ferris_wheel(g, Vector((st_fw["pos_b"].x - rh_fw.x * 36.0, st_fw["pos_b"].y - rh_fw.y * 36.0, SEA_LEVEL + 0.6)), _face_dir(rh_fw.x, rh_fw.y))

    # 6. Seaside Custom AI Billboards!
    for k, side, mat in ((0.45, 1.0, "MAT_BbResort"), (2.8, 1.0, "MAT_BbSurf"), (9.4, -1.0, "MAT_BbResort"), (15.8, -1.0, "MAT_BbSurf")):
        st = trk.at_ctrl(k)
        rh = _flat_right(st)
        pos = st["pos_b"] + rh * (side * (st["road_width"] * 0.5 + st["shoulder_width"] + 5.8))
        _add_seaside_billboard(g, pos, _face_dir(-rh.x * side, -rh.y * side), mat)

    # 7. Festive overhead string-lights & colorful bunting across the boardwalk straight!
    for k in (-0.5, 0.7, 1.8, 3.0):
        st = trk.at_ctrl(k)
        hw = st["road_width"] * 0.5 + st["shoulder_width"] + 1.4
        rh = _flat_right(st)
        for sd in (-1.0, 1.0):
            g.tube([st["pos_b"] + rh * (sd * hw) + Vector((0, 0, -0.2)), st["pos_b"] + rh * (sd * hw) + Vector((0, 0, 7.6))], 0.14, 6, "MAT_Wood")
        for s_i in range(9):
            t0 = s_i / 9.0
            t1 = (s_i + 1) / 9.0
            d0, d1 = -hw + 2 * hw * t0, -hw + 2 * hw * t1
            z0 = 7.4 - 1.15 * math.sin(t0 * math.pi)
            z1 = 7.4 - 1.15 * math.sin(t1 * math.pi)
            p0 = st["pos_b"] + rh * d0 + Vector((0, 0, z0))
            p1 = st["pos_b"] + rh * d1 + Vector((0, 0, z1))
            g.tube([p0, p1], 0.04, 4, "MAT_Steel")
            fm = ("MAT_Coral", "MAT_Yellow", "MAT_Teal", "MAT_Pink")[s_i % 4]
            pm = (p0 + p1) * 0.5
            g.tri(p0, p1, pm + Vector((0, 0, -0.68)), fm)
            if s_i % 2 == 0:
                g.sphere(pm + Vector((0, 0, -0.10)), 0.14, 0.14, 0.14, "MAT_WarmBulb", segs=8, rings=6)

    # 8. Start/Finish Grand Arch + Boost Pads + Ramps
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
) -> None:
    """Multi-tiered stylized rain-slick glass skyscraper with glowing setbacks & crowns."""
    # Main tower shaft with crisp mapped window facade
    g.box((cx, cy, h * 0.5), (w * 0.5, d * 0.5, h * 0.5), "MAT_Steel", side_mat=facade_mat, top_mat="MAT_Steel", rot_z=rot_z, uv_scale=0.055)
    # Glowing crown parapet halo band
    g.beveled_box((cx, cy, h - 0.6), (w * 0.52, d * 0.52, 0.45), trim_mat, bevel=0.08, rot_z=rot_z)
    # Setback upper penthouse tier
    uw, ud, uh = w * 0.68, d * 0.68, max(8.0, h * 0.24)
    g.box((cx, cy, h + uh * 0.5), (uw * 0.5, ud * 0.5, uh * 0.5), "MAT_Steel", side_mat=facade_mat, top_mat="MAT_Steel", rot_z=rot_z, uv_scale=0.065)
    g.beveled_box((cx, cy, h + uh + 0.3), (uw * 0.52, ud * 0.52, 0.38), trim_mat, bevel=0.08, rot_z=rot_z)
    if has_spire:
        g.tube([(cx, cy, h + uh), (cx, cy, h + uh + 16.0)], [0.85, 0.22], 8, "MAT_Steel")
        g.sphere((cx, cy, h + uh + 16.5), 0.72, 0.72, 0.72, "MAT_Beacon", segs=8, rings=6)
    czr, szr = math.cos(rot_z), math.sin(rot_z)

    def _p(x, y, z):
        return Vector((cx + x * czr - y * szr, cy + x * szr + y * czr, z))

    if has_billboard:
        z_bb = h * 0.62
        g.quad(_p(-w * 0.42, -d * 0.52, z_bb - 5.2), _p(w * 0.42, -d * 0.52, z_bb - 5.2),
               _p(w * 0.42, -d * 0.52, z_bb + 5.2), _p(-w * 0.42, -d * 0.52, z_bb + 5.2), "MAT_BbCyber", [(0, 0), (1, 0), (1, 1), (0, 1)])
    if has_blade_sign:
        z_bs = h * 0.48
        g.quad(_p(w * 0.5 + 0.8, -0.35, z_bs - 6.0), _p(w * 0.5 + 4.8, -0.35, z_bs - 6.0),
               _p(w * 0.5 + 4.8, -0.35, z_bs + 6.0), _p(w * 0.5 + 0.8, -0.35, z_bs + 6.0), "MAT_NeonSign", [(0, 0), (1, 0), (1, 1), (0, 1)])
        g.quad(_p(w * 0.5 + 4.8, 0.35, z_bs - 6.0), _p(w * 0.5 + 0.8, 0.35, z_bs - 6.0),
               _p(w * 0.5 + 0.8, 0.35, z_bs + 6.0), _p(w * 0.5 + 4.8, 0.35, z_bs + 6.0), "MAT_NeonSign", [(0, 0), (1, 0), (1, 1), (0, 1)])


def _add_neon_arch_ring(g: pk.PbrGeo, st: dict, mat_ring: str) -> None:
    """Glowing arched holographic checkpoint ring framing the overpass!"""
    hw = st["road_width"] * 0.5 + st["shoulder_width"] + 0.8
    rh = _flat_right(st)
    pts = []
    for k in range(13):
        a = math.pi * k / 12.0
        d = math.cos(a) * hw
        z = math.sin(a) * (hw * 0.92) + 0.4
        pts.append(st["pos_b"] + rh * d + Vector((0, 0, z)))
    g.tube(pts, 0.34, 8, mat_ring)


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
        g.beveled_box(Vector((p.x, p.y, p.z - 1.95)), (8.2, 1.4, 0.65), "MAT_Steel", bevel=0.12, rot_z=_face_dir(st["tangent_b"].x, st["tangent_b"].y))

    # 2. Vast patterned city ground grid (`neon_city_ground.png` + emissive!)
    S_GND = 680.0
    g.quad((-S_GND, -S_GND, 0.0), (S_GND, -S_GND, 0.0), (S_GND, S_GND, 0.0), (-S_GND, S_GND, 0.0),
           "MAT_Ground", [(0, 0), (20, 0), (20, 20), (0, 20)])

    # 3. Dense Multi-Tier Skyscraper Metropolis (60+ varied towers ringing the figure-8 & horizon!)
    trim_cycle = ("MAT_NeonCyan", "MAT_NeonPink", "MAT_NeonAmber")
    # Inner hero skyline ring (clear of highway corridor!)
    inner_towers = [
        (-95, -45, 22, 22, 68, 0.2), (-132, -16, 18, 22, 86, 0.0), (-110, 26, 20, 18, 58, 0.4),
        (-75, 22, 18, 22, 74, -0.2), (74, -26, 20, 20, 78, 0.1), (96, -34, 18, 18, 92, 0.3),
        (92, 24, 20, 16, 62, -0.3), (66, 18, 16, 18, 72, 0.0),
    ]
    for idx, (tx, ty, w, d, h, rz) in enumerate(inner_towers):
        _add_skyscraper(
            g, tx, ty, w, d, h, rz,
            "MAT_FacadeA" if idx % 2 == 0 else "MAT_FacadeB",
            trim_cycle[idx % 3],
            has_spire=(idx % 2 == 0),
            has_billboard=(idx in (0, 3, 4, 7)),
            has_blade_sign=(idx in (1, 2, 5, 6)),
        )
    # Mid skyline ring (20 towers)
    for i in range(20):
        a = 2 * math.pi * i / 20.0
        r = 250.0 + (i % 3) * 28.0
        tx, ty = math.cos(a) * r, math.sin(a) * r * 0.72
        w = 24.0 + (i % 4) * 6.0
        d = 22.0 + ((i + 1) % 3) * 6.0
        h = 56.0 + (i % 5) * 22.0
        _add_skyscraper(
            g, tx, ty, w, d, h, a * 0.5,
            "MAT_FacadeB" if i % 2 == 0 else "MAT_FacadeA",
            trim_cycle[i % 3],
            has_spire=(i % 3 == 0),
            has_billboard=(i % 4 == 0),
            has_blade_sign=(i % 3 == 1),
        )
    # Outer towering horizon ring (28 megatowers!)
    for i in range(28):
        a = 2 * math.pi * i / 28.0 + 0.11
        r = 390.0 + (i % 4) * 35.0
        tx, ty = math.cos(a) * r, math.sin(a) * r * 0.85
        w = 34.0 + (i % 3) * 10.0
        d = 32.0 + ((i + 2) % 3) * 8.0
        h = 95.0 + (i % 6) * 28.0
        _add_skyscraper(
            g, tx, ty, w, d, h, a,
            "MAT_FacadeA" if i % 2 == 0 else "MAT_FacadeB",
            trim_cycle[(i + 1) % 3],
            has_spire=(i % 2 == 0),
        )

    # 4. Glowing elevated neon arch rings framing checkpoints + Start/Finish grand gantry!
    for i in range(1, spec["checkpoints"] + 1):
        st = trk.at(trk.total * i / (spec["checkpoints"] + 1))
        _add_neon_arch_ring(g, st, "MAT_NeonCyan" if i % 2 == 1 else "MAT_NeonPink")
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

        # Lush dense palm tree promenade!
        for i, (k, side, extra, sc) in enumerate([
            (-1.4, -1.0, 4.5, 1.15), (-0.7, -1.0, 5.2, 1.05), (0.05, -1.0, 4.8, 1.25), (0.8, -1.0, 5.0, 1.10),
            (1.5, -1.0, 4.6, 1.20), (2.2, -1.0, 5.4, 1.08), (2.8, 1.0, 5.8, 1.12), (3.6, -1.0, 5.5, 1.22),
            (4.3, -1.0, 5.2, 1.15), (5.5, -1.0, 5.8, 1.08), (7.1, 1.0, 5.6, 1.18), (8.4, 1.0, 5.8, 1.20),
            (9.8, 1.0, 5.4, 1.05), (11.3, 1.0, 5.8, 1.15),
        ]):
            st = trk.at_ctrl(k)
            add("tree_palm", k, side * edge(st, extra), sc, rot=0.9 * i + 0.4 * side)
        for i, (k, side, extra, sc) in enumerate([
            (0.2, 1.0, 3.8, 1.05), (1.1, 1.0, 4.4, 1.0), (1.9, 1.0, 4.0, 1.05), (2.5, 1.0, 4.8, 0.98),
            (10.7, 1.0, 4.4, 1.02), (11.9, 1.0, 4.2, 1.05), (12.4, 1.0, 4.6, 1.0),
        ]):
            st = trk.at_ctrl(k)
            add("beach_umbrella", k, side * edge(st, extra), sc, rot=0.7 * i)
        for i, (k, side) in enumerate([(-0.9, -1.0), (0.5, 1.0), (1.7, -1.0), (3.2, -1.0), (13.3, 1.0), (14.3, -1.0), (15.3, 1.0)]):
            st = trk.at_ctrl(k)
            add("lamp_post", k, side * edge(st, 1.15), 1.0)
        for i, (k, side, extra) in enumerate([(1.5, 1.0, 7.2), (11.0, -1.0, 6.8)]):
            st = trk.at_ctrl(k)
            add("lifeguard_tower", k, side * edge(st, extra), 1.18)
        for i, (k, side, extra, sc) in enumerate([
            (10.9, 1.0, 7.8, 1.8), (11.8, 1.0, 8.2, 1.4), (6.3, -1.0, 7.2, 1.9), (4.6, -1.0, 6.8, 1.5),
            (7.8, 1.0, 8.0, 1.6),
        ]):
            st = trk.at_ctrl(k)
            add("rock", k, side * edge(st, extra), sc, rot=1.3 * i)
        for i, (bx, by, rot, sc) in enumerate([
            (205.0, 35.0, 0.6, 2.0), (-215.0, -35.0, 2.4, 1.8), (25.0, 182.0, 1.2, 2.1),
            (20.0, -30.0, -0.7, 1.7), (-18.0, 42.0, 2.1, 1.6),
        ]):
            add_abs("sailboat", Vector((bx, by, SEA_LEVEL - 0.06)), rot, sc, {
                "anim_kind": "bob", "anim_speed": 0.28 + 0.05 * i, "anim_phase": 1.1 * i, "anim_amp": 0.22 + 0.03 * i,
            })
        for i, (s_off, side) in enumerate([(-28.0, -1.0), (-28.0, 1.0), (52.0, -1.0)]):
            st = trk.at(s_off)
            add("spectator_stand", 0.0, side * edge(st, 4.6), 1.05, s=s_off)
        for i, (k, dx, dz, sc) in enumerate([
            (1.0, 0.0, 40.0, 3.6), (5.5, 10.0, 48.0, 4.2), (11.5, -12.0, 38.0, 3.4), (15.0, 18.0, 44.0, 3.8),
        ]):
            st = trk.at_ctrl(k)
            add_abs("cloud", st["pos_b"] + Vector((dx, 0.0, dz)), 0.5 * i, sc, {
                "anim_kind": "drift", "anim_speed": 0.03 + 0.01 * i, "anim_phase": 2.0 * i, "anim_amp": 8.0 + 1.5 * i,
            })
    else:
        LANE = 5.4

        def shoulder_edge(st, extra: float = 0.55) -> float:
            return st["road_width"] * 0.5 + hw + extra

        def deck_edge(st, extra: float = 0.9) -> float:
            return st["road_width"] * 0.5 + hw + LANE - extra

        for k, side in [(0.6, -1.0), (2.2, 1.0), (4.0, -1.0), (6.0, 1.0), (8.2, -1.0), (11.2, 1.0), (13.0, -1.0), (15.0, 1.0), (18.2, -1.0), (20.0, 1.0)]:
            st = trk.at_ctrl(k)
            add("lamp_post", k, side * deck_edge(st, 0.75), 1.08)
        for i, (k, side) in enumerate([(1.2, 1.0), (3.2, -1.0), (5.2, 1.0), (9.6, -1.0), (14.2, -1.0), (17.2, 1.0), (22.3, 1.0)]):
            st = trk.at_ctrl(k)
            add("neon_sign", k, side * shoulder_edge(st, 1.35), 1.05 + 0.08 * (i % 3))
        for i, (k, side) in enumerate([(0.2, 1.0), (4.8, -1.0), (12.0, 1.0), (18.6, 1.0)]):
            st = trk.at_ctrl(k)
            add("tree_pine", k, side * deck_edge(st, 0.8), 0.78 + 0.1 * (i % 3), rot=0.8 * i)
        for k, side in [(2.9, 1.0), (14.9, -1.0)]:
            st = trk.at_ctrl(k)
            add("bus_stop", k, side * deck_edge(st, 1.35), 1.05)
        for k, side in [(7.0, -1.0), (10.0, -1.0), (16.9, -1.0), (21.5, 1.0)]:
            st = trk.at_ctrl(k)
            add("billboard", k, side * deck_edge(st, 0.55), 1.05)
        for s_off, side in [(-28.0, -1.0), (-28.0, 1.0), (46.0, 1.0)]:
            st = trk.at(s_off)
            add("spectator_stand", 0.0, side * deck_edge(st, 1.45), 1.05, s=s_off)
        for i, (k, side) in enumerate([(-0.7, -1.0), (-0.3, 1.0), (0.35, -1.0), (0.9, 1.0), (1.6, -1.0), (2.0, 1.0)]):
            st = trk.at_ctrl(k)
            add("pedestrian", k, side * shoulder_edge(st, 1.25), 1.0, anim={
                "anim_kind": "wave", "anim_speed": 0.55 + 0.07 * i, "anim_phase": 0.9 * i, "anim_amp": 0.55 + 0.05 * (i % 3),
            })
        for direction, speed, phases in [(1.0, 12.0, [40.0, 320.0, 620.0, 860.0]), (-1.0, 9.5, [180.0, 480.0, 760.0])]:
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
