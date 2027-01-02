#!/usr/bin/env python3
"""OSM-driven Stylized-PBR track generator for Shenzhen Bay (`shenzhen_bay`).

Reads the deterministic OpenStreetMap snapshot ``blender/data/shenzhen_bay_osm.json``
(© OpenStreetMap contributors, ODbL 1.0) and builds ``blender/tracks/shenzhen_bay.blend``
with authentic Nanshan / Shenzhen Bay geography, sculpted hero landmarks, real urban
ground plazas & OSM avenues, smooth coastal shorelines, multi-ridge forest mountains,
and clear blue-sky daylight atmosphere.

Preserves the exact exporter/validator spline contract:
``TRACK_SPLINE``, ``TRACK_VISUAL``, ``TRACK_INSTANCES``, ``TRACK_TRIGGERS``,
``Track_Centerline`` (``twist_mode='Z_UP'``), ``sky_preset='shenzhen_day'``.
"""

from __future__ import annotations

import json
import math
import sys
from pathlib import Path

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

import bpy  # noqa: E402
from common.spline import (  # noqa: E402
    build_cumulative_lengths,
    nearest_arclength,
    sample_at_arclength,
    sample_curve_control_points,
)
from export_track import build_frames  # noqa: E402
from mathutils import Vector  # noqa: E402

import create_graybox_samples as gray  # noqa: E402
import formal_tracks as ft  # noqa: E402
import pbr_kit as pk  # noqa: E402

REPO_ROOT = Path(__file__).resolve().parents[2]
OSM_PATH = REPO_ROOT / "blender" / "data" / "shenzhen_bay_osm.json"
OUT_BLEND = REPO_ROOT / "blender" / "tracks" / "shenzhen_bay.blend"

TRACK_ID = "shenzhen_bay"
DISPLAY_NAME = "深圳湾滨海环道"
SKY_PRESET = "shenzhen_day"
DEFAULT_LAPS = 2
BASE_WIDTH = 12.4
SHOULDER_WIDTH = 2.6
TARGET_STEP = 2.0
CURVE_RES_U = 12
SEA_LEVEL = 0.80

# Coordinate mapping from real OSM meters (origin 22.5160, 113.9440) -> Blender world meters
OSM_OX = 40.0
OSM_OY = -140.0
WORLD_SCALE = 0.36


def _to_world_xy(pt: list[float] | tuple[float, float]) -> tuple[float, float]:
    return ((pt[0] - OSM_OX) * WORLD_SCALE, (pt[1] - OSM_OY) * WORLD_SCALE)


def _scale_height(real_h: float) -> float:
    """Dramatic real-world skyline hierarchy framed cleanly in chase cam."""
    if real_h <= 25.0:
        return max(10.0, real_h * 0.52)
    return min(152.0, 13.5 + (real_h - 25.0) * 0.33)


def _load_osm() -> dict:
    return json.loads(OSM_PATH.read_text(encoding="utf-8"))


# ---------------------------------------------------------------------------
# Track loop control points (real OSM coordinates, CCW around Talent Park lake)
# ---------------------------------------------------------------------------

CTRL_OSM = [
    (410.0, -240.0, 3.2, 1.00, 0.00),   # 0: Start/Finish waterfront straight (heading N)
    (425.0,  -35.0, 3.5, 1.02, 0.00),   # 1: Waterfront past inner lake outlet
    (430.0,  165.0, 5.1, 1.04, 0.02),   # 2: Houhai 2nd Bridge gentle rise
    (365.0,  310.0, 4.9, 1.08, 0.06),   # 3: NE sweeping bend (Spring Cocoon ahead)
    (185.0,  375.0, 3.7, 1.06, 0.04),   # 4: North promenade facing Spring Cocoon
    ( -40.0, 370.0, 3.5, 1.02, 0.03),   # 5: South of Spring Cocoon plaza
    (-165.0, 260.0, 3.6, 1.02, -0.04),  # 6: Sweeping past Spring Bamboo plaza
    (-205.0,  70.0, 3.8, 1.04, 0.05),   # 7: Plaza bend beside China Resources Tower
    (-355.0, -30.0, 3.8, 1.06, -0.05),  # 8: Opening into Keyuan S Rd / Houhai CBD
    (-430.0, -185.0, 3.6, 1.04, 0.04),  # 9: Houhai CBD canyon straight
    (-435.0, -400.0, 3.4, 1.02, 0.00),  # 10: Mid-west bank beside inner lake
    (-390.0, -610.0, 3.6, 1.06, 0.06),  # 11: SW sweeping park bend
    (-220.0, -735.0, 3.7, 1.08, 0.05),  # 12: South Talent Park promenade
    (  45.0, -755.0, 3.5, 1.04, 0.02),  # 13: South bayfront overlook (Bridge vista!)
    ( 265.0, -695.0, 3.9, 1.08, 0.07),  # 14: SE coastal boardwalk bend
    ( 390.0, -520.0, 4.9, 1.06, 0.05),  # 15: SE boardwalk / causeway rise
    ( 408.0, -370.0, 3.6, 1.02, 0.01),  # 16: Rejoin waterfront straight heading north
]

TRACK_SPEC = {
    "id": TRACK_ID,
    "display": DISPLAY_NAME,
    "default_laps": DEFAULT_LAPS,
    "sky_preset": SKY_PRESET,
    "hidden_in_lobby": False,
    "theme": "shenzhen_bay",
    "base_width": BASE_WIDTH,
    "shoulder": SHOULDER_WIDTH,
    "checkpoints": 5,
    "boost_pads": [(0.8, 2.8), (3.8, -2.8), (6.5, 2.6), (9.6, -2.8), (12.8, 2.6), (15.5, -2.6)],
    "ramps": [(2.1, 0.0), (8.9, -1.6), (13.4, 1.4)],
    "crosswinds": [(1.6, 40.0, 4.2), (13.1, 42.0, -4.4), (15.1, 42.0, 4.0)],
    "box_groups": [
        (3.1, [-3.0, 0.0, 3.0]),
        (7.4, [-3.0, 0.0, 3.0]),
        (10.6, [-3.0, 0.0, 3.0]),
        (14.3, [-3.0, 0.0, 3.0]),
    ],
}


# ---------------------------------------------------------------------------
# Materials (Stylized-PBR clear blue-sky daylight palette aligned w/ seaside)
# ---------------------------------------------------------------------------


def _szbay_materials() -> dict:
    return {
        "MAT_Road": pk.make_pbr_mat(
            "MAT_Road_SzBay",
            albedo="asphalt_albedo.png",
            normal="asphalt_normal.png",
            roughness_map="asphalt_rough.png",
            normal_strength=0.34,
        ),
        "MAT_Promenade": pk.make_pbr_mat(
            "MAT_Promenade_SzBay",
            albedo="szbay_paver_promenade.png",
            normal="szbay_paver_promenade_normal.png",
            roughness_map="szbay_paver_promenade_rough.png",
            normal_strength=0.58,
        ),
        "MAT_LineWhite": pk.make_pbr_mat("MAT_LineWhite", color=(0.82, 0.83, 0.82), roughness=0.68),
        "MAT_CurbCyan": pk.make_pbr_mat("MAT_CurbGranite_SzBay", color=(0.76, 0.78, 0.79), roughness=0.68),
        "MAT_CurbCream": pk.make_pbr_mat("MAT_CurbStone_SzBay", color=(0.66, 0.68, 0.70), roughness=0.72),
        "MAT_Concrete": pk.make_pbr_mat(
            "MAT_Concrete_SzBay",
            albedo="concrete_albedo.png",
            normal="concrete_normal.png",
            roughness_map="concrete_rough.png",
            normal_strength=0.52,
        ),
        "MAT_CityGround": pk.make_pbr_mat(
            "MAT_CityGround_SzBay",
            albedo="szbay_city_ground.png",
            normal="szbay_city_ground_normal.png",
            roughness_map="szbay_city_ground_rough.png",
            normal_strength=0.50,
        ),
        "MAT_Grass": pk.make_pbr_mat(
            "MAT_Grass_SzBay",
            albedo="szbay_grass_real.png",
            normal="szbay_grass_real_normal.png",
            roughness_map="szbay_grass_real_rough.png",
            normal_strength=0.55,
        ),
        "MAT_Sand": pk.make_pbr_mat(
            "MAT_Sand_SzBay",
            albedo="sand_albedo.png",
            normal="sand_normal.png",
            roughness_map="sand_rough.png",
            normal_strength=0.45,
        ),
        "MAT_Wood": pk.make_pbr_mat(
            "MAT_Wood_SzBay",
            albedo="wood_albedo.png",
            normal="wood_normal.png",
            roughness_map="wood_rough.png",
            normal_strength=0.62,
        ),
        "MAT_Bark": pk.make_pbr_mat(
            "MAT_Bark_SzBay",
            albedo="bark_albedo.png",
            normal="bark_normal.png",
            roughness_map="bark_rough.png",
            normal_strength=0.70,
        ),
        "MAT_CliffRock": pk.make_pbr_mat(
            "MAT_CliffRock_SzBay",
            albedo="rock_albedo.png",
            normal="rock_normal.png",
            roughness_map="rock_rough.png",
            normal_strength=0.82,
        ),
        "MAT_HillForest": pk.make_pbr_mat(
            "MAT_HillForest_SzBay",
            albedo="szbay_hill_forest.png",
            roughness=0.88,
        ),
        # Real high-reflectance architectural glass curtain walls (reflect live HDRI sky+clouds!)
        "MAT_GlassTeal": pk.make_pbr_mat(
            "MAT_GlassTeal_SzBay",
            albedo="szbay_glass_teal.png",
            normal="szbay_glass_normal.png",
            roughness_map="szbay_glass_rough.png",
            normal_strength=0.48,
            metallic=0.68,
            coat=0.85,
            coat_roughness=0.06,
        ),
        "MAT_GlassBlue": pk.make_pbr_mat(
            "MAT_GlassBlue_SzBay",
            albedo="szbay_glass_blue.png",
            normal="szbay_glass_normal.png",
            roughness_map="szbay_glass_rough.png",
            normal_strength=0.48,
            metallic=0.72,
            coat=0.88,
            coat_roughness=0.06,
        ),
        "MAT_GlassSilver": pk.make_pbr_mat(
            "MAT_GlassSilver_SzBay",
            albedo="szbay_glass_silver.png",
            normal="szbay_glass_normal.png",
            roughness_map="szbay_glass_rough.png",
            normal_strength=0.46,
            metallic=0.76,
            coat=0.88,
            coat_roughness=0.05,
        ),
        "MAT_Chunsun": pk.make_pbr_mat(
            "MAT_Chunsun_Diagrid",
            albedo="szbay_chunsun_diagrid.png",
            normal="szbay_chunsun_normal.png",
            normal_strength=0.64,
            roughness=0.14,
            metallic=0.66,
            coat=0.92,
            coat_roughness=0.05,
        ),
        "MAT_Cocoon": pk.make_pbr_mat(
            "MAT_Cocoon_Shell",
            albedo="szbay_cocoon_shell.png",
            normal="szbay_cocoon_normal.png",
            normal_strength=0.62,
            roughness=0.30,
            metallic=0.22,
            coat=0.58,
            coat_roughness=0.10,
        ),
        "MAT_Residential": pk.make_pbr_mat(
            "MAT_Residential_SzBay",
            albedo="szbay_residential_facade.png",
            roughness=0.48,
            metallic=0.10,
            coat=0.28,
        ),
        "MAT_StartBanner": pk.make_pbr_mat(
            "MAT_StartBanner_SzBay",
            albedo="szbay_start_banner.png",
            roughness=0.30,
            metallic=0.28,
            coat=0.45,
            double_sided=True,
        ),
        "MAT_BillboardBay": pk.make_pbr_mat(
            "MAT_Billboard_SzBay",
            albedo="szbay_billboard_bay.png",
            emission_map="szbay_billboard_bay.png",
            emission_strength=0.05,
            roughness=0.42,
            coat=0.18,
            double_sided=True,
        ),
        "MAT_Steel": pk.make_pbr_mat(
            "MAT_Steel_White",
            color=(0.84, 0.86, 0.89),
            roughness=0.28,
            metallic=0.68,
            coat=0.45,
        ),
        "MAT_Anthracite": pk.make_pbr_mat(
            "MAT_Anthracite_SzBay",
            color=(0.17, 0.19, 0.22),
            roughness=0.36,
            metallic=0.58,
            coat=0.35,
        ),
        "MAT_DarkGlass": pk.make_pbr_mat(
            "MAT_DarkGlass_SzBay",
            color=(0.07, 0.11, 0.16),
            roughness=0.06,
            metallic=0.82,
            coat=0.95,
            coat_roughness=0.04,
        ),
        "MAT_WarmLobby": pk.make_pbr_mat(
            "MAT_WarmLobby_SzBay",
            color=(0.94, 0.86, 0.68),
            emission=(1.0, 0.86, 0.60),
            emission_strength=0.42,
            roughness=0.18,
            metallic=0.20,
            coat=0.80,
        ),
        "MAT_Crownshaft": pk.make_pbr_mat("MAT_Crownshaft_SzBay", color=(0.18, 0.28, 0.14), roughness=0.68),
        "MAT_BridgeConcrete": pk.make_pbr_mat("MAT_BridgeConcrete_SzBay", color=(0.79, 0.81, 0.83), roughness=0.68),
        "MAT_Mulch": pk.make_pbr_mat("MAT_Mulch_SzBay", color=(0.21, 0.17, 0.13), roughness=0.94),
        "MAT_CarWhite": pk.make_pbr_mat("MAT_CarWhite_SzBay", color=(0.90, 0.91, 0.93), roughness=0.20, metallic=0.30, coat=0.92, coat_roughness=0.05),
        "MAT_CarSilver": pk.make_pbr_mat("MAT_CarSilver_SzBay", color=(0.66, 0.69, 0.73), roughness=0.22, metallic=0.72, coat=0.92, coat_roughness=0.05),
        "MAT_CarNavy": pk.make_pbr_mat("MAT_CarNavy_SzBay", color=(0.12, 0.22, 0.36), roughness=0.22, metallic=0.62, coat=0.92, coat_roughness=0.05),
        "MAT_CarSlate": pk.make_pbr_mat("MAT_CarSlate_SzBay", color=(0.24, 0.27, 0.30), roughness=0.24, metallic=0.65, coat=0.90, coat_roughness=0.06),
        "MAT_Cable": pk.make_pbr_mat("MAT_BridgeCable_SzBay", color=(0.90, 0.92, 0.95), roughness=0.28, metallic=0.48),
        "MAT_CyanAccent": pk.make_pbr_mat("MAT_CyanAccent_SzBay", color=(0.14, 0.56, 0.72), roughness=0.26, metallic=0.45, coat=0.55),
        "MAT_GoldAccent": pk.make_pbr_mat("MAT_GoldAccent_SzBay", color=(0.88, 0.68, 0.24), roughness=0.28, metallic=0.55, coat=0.45),
        "MAT_CoralAccent": pk.make_pbr_mat("MAT_CoralAccent_SzBay", color=(0.76, 0.28, 0.22), roughness=0.52),
        # Real alpha-cutout photorealistic subtropical foliage cards (alphaMode: MASK!)
        "MAT_BanyanLeaf": pk.make_pbr_mat(
            "MAT_BanyanLeaf_SzBay",
            albedo="szbay_banyan_leaf_rgba.png",
            roughness=0.54,
            specular=0.45,
            alpha_cutout=True,
            alpha_threshold=0.42,
            double_sided=True,
        ),
        "MAT_PalmFrond": pk.make_pbr_mat(
            "MAT_PalmFrond_SzBay",
            albedo="szbay_palm_frond_rgba.png",
            roughness=0.50,
            specular=0.48,
            alpha_cutout=True,
            alpha_threshold=0.42,
            double_sided=True,
        ),
        "MAT_Bougainvillea": pk.make_pbr_mat(
            "MAT_Bougainvillea_SzBay",
            albedo="szbay_bougainvillea_rgba.png",
            roughness=0.56,
            specular=0.42,
            alpha_cutout=True,
            alpha_threshold=0.40,
            double_sided=True,
        ),
        "MAT_Foam": pk.make_pbr_mat("MAT_Foam_SzBay", color=(0.90, 0.94, 0.96), roughness=0.65),
        "MAT_WarmBulb": pk.make_pbr_mat(
            "MAT_WarmBulb",
            color=(1.0, 0.95, 0.80),
            emission=(1.0, 0.88, 0.58),
            emission_strength=1.5,
            roughness=0.14,
        ),
        "MAT_BoostPad": pk.make_boost_pad_mat(),
        "MAT_Ramp": pk.make_pbr_mat(
            "MAT_Ramp",
            color=(1.0, 0.74, 0.14),
            emission=(1.0, 0.62, 0.10),
            emission_strength=0.60,
            roughness=0.28,
            coat=0.5,
        ),
        # Client upgrades `MAT_Water_ShenzhenBay` to HDRI-reflecting Beer-Lambert bay ocean!
        "MAT_Water": pk.make_water_surface_mat("MAT_Water_ShenzhenBay"),
        "MAT_Lake": pk.make_pbr_mat(
            "MAT_Water_TalentLake",
            color=(0.06, 0.24, 0.30),
            roughness=0.05,
            metallic=0.35,
            coat=1.0,
            coat_roughness=0.03,
        ),
    }


# ---------------------------------------------------------------------------
# Polygon & smoothing helpers
# ---------------------------------------------------------------------------


def _point_in_poly(px: float, py: float, poly: list[tuple[float, float]]) -> bool:
    inside = False
    n = len(poly)
    j = n - 1
    for i in range(n):
        xi, yi = poly[i]
        xj, yj = poly[j]
        if ((yi > py) != (yj > py)) and (px < (xj - xi) * (py - yi) / ((yj - yi) or 1e-12) + xi):
            inside = not inside
        j = i
    return inside


def _dist_to_polyline(px: float, py: float, pts: list[tuple[float, float]], closed: bool = True) -> float:
    best = float("inf")
    n = len(pts)
    limit = n if closed else n - 1
    for i in range(limit):
        ax, ay = pts[i]
        bx, by = pts[(i + 1) % n]
        dx, dy = bx - ax, by - ay
        l2 = dx * dx + dy * dy
        t = 0.0 if l2 < 1e-8 else max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / l2))
        d = math.hypot(px - (ax + t * dx), py - (ay + t * dy))
        if d < best:
            best = d
    return best


def _centroid(pts: list[tuple[float, float]]) -> tuple[float, float]:
    return (sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts))


def _ensure_ccw(pts: list[tuple[float, float]]) -> list[tuple[float, float]]:
    area2 = 0.0
    n = len(pts)
    for i in range(n):
        x1, y1 = pts[i]
        x2, y2 = pts[(i + 1) % n]
        area2 += x1 * y2 - x2 * y1
    return list(reversed(pts)) if area2 < 0 else list(pts)


def _clean_ccw_poly(pts: list[tuple[float, float]]) -> list[tuple[float, float]]:
    poly = _ensure_ccw(pts)
    clean: list[tuple[float, float]] = []
    for p in poly:
        if not clean or math.hypot(p[0] - clean[-1][0], p[1] - clean[-1][1]) > 1e-3:
            clean.append(p)
    if len(clean) >= 2 and math.hypot(clean[0][0] - clean[-1][0], clean[0][1] - clean[-1][1]) <= 1e-3:
        clean.pop()
    return clean


def _chaikin_smooth_closed(pts: list[tuple[float, float]], iterations: int = 2) -> list[tuple[float, float]]:
    """Produce silky organic closed curves without spikes or sharp teeth."""
    cur = list(pts)
    for _ in range(iterations):
        nxt: list[tuple[float, float]] = []
        n = len(cur)
        for i in range(n):
            p0 = cur[i]
            p1 = cur[(i + 1) % n]
            nxt.append((p0[0] * 0.75 + p1[0] * 0.25, p0[1] * 0.75 + p1[1] * 0.25))
            nxt.append((p0[0] * 0.25 + p1[0] * 0.75, p0[1] * 0.25 + p1[1] * 0.75))
        cur = nxt
    return cur


def _resample_closed_poly(pts: list[tuple[float, float]], target_count: int) -> list[tuple[float, float]]:
    n = len(pts)
    if n < 3:
        return pts
    cum = [0.0]
    for i in range(n):
        p0, p1 = pts[i], pts[(i + 1) % n]
        cum.append(cum[-1] + math.hypot(p1[0] - p0[0], p1[1] - p0[1]))
    total = cum[-1]
    if total < 1e-5:
        return pts
    out = []
    for k in range(target_count):
        s = (k / target_count) * total
        idx = 0
        while idx < n - 1 and cum[idx + 1] < s:
            idx += 1
        seg = max(1e-6, cum[idx + 1] - cum[idx])
        t = (s - cum[idx]) / seg
        a, b = pts[idx], pts[(idx + 1) % n]
        out.append((a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t))
    return out


def _triangulate_ear_clip(pts: list[tuple[float, float]]) -> list[tuple[int, int, int]]:
    poly = _clean_ccw_poly(pts)
    if len(poly) < 3:
        return []

    def cross(a, b, c):
        return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])

    def pt_in_tri(p, a, b, c):
        return cross(a, b, p) >= -1e-6 and cross(b, c, p) >= -1e-6 and cross(c, a, p) >= -1e-6

    idxs = list(range(len(poly)))
    tris: list[tuple[int, int, int]] = []
    guard = len(idxs) * len(idxs) + 30
    while len(idxs) > 3 and guard > 0:
        guard -= 1
        clipped = False
        m = len(idxs)
        for i in range(m):
            ia, ib, ic = idxs[(i - 1) % m], idxs[i], idxs[(i + 1) % m]
            a, b, c = poly[ia], poly[ib], poly[ic]
            if cross(a, b, c) <= 1e-6:
                continue
            if any(pt_in_tri(poly[k], a, b, c) for k in idxs if k not in (ia, ib, ic)):
                continue
            tris.append((ia, ib, ic))
            idxs.pop(i)
            clipped = True
            break
        if not clipped:
            break
    if len(idxs) == 3:
        tris.append((idxs[0], idxs[1], idxs[2]))
    return tris


def _extrude_footprint(
    g: pk.PbrGeo,
    pts: list[tuple[float, float]],
    z0: float,
    z1: float,
    side_mat: str,
    roof_mat: str,
    *,
    u_scale: float = 0.032,
    v_scale: float = 0.028,
) -> None:
    """Extrude footprint with crisp meter-scaled UVs aligned to 16x24 skyscraper art."""
    poly = _clean_ccw_poly(pts)
    if len(poly) < 3:
        return
    n = len(poly)
    u_acc = 0.0
    for i in range(n):
        a = poly[i]
        b = poly[(i + 1) % n]
        seg_len = math.hypot(b[0] - a[0], b[1] - a[1])
        u0 = u_acc * u_scale
        u1 = (u_acc + seg_len) * u_scale
        v0 = 0.0
        v1 = (z1 - z0) * v_scale
        g.quad(
            Vector((a[0], a[1], z0)),
            Vector((b[0], b[1], z0)),
            Vector((b[0], b[1], z1)),
            Vector((a[0], a[1], z1)),
            side_mat,
            [(u0, v0), (u1, v0), (u1, v1), (u0, v1)],
        )
        u_acc += seg_len
    top_vs = [g.vert((p[0], p[1], z1)) for p in poly]
    for ia, ib, ic in _triangulate_ear_clip(poly):
        pa, pb, pc = poly[ia], poly[ib], poly[ic]
        g.face(
            (top_vs[ia], top_vs[ib], top_vs[ic]),
            roof_mat,
            [(pa[0] * 0.04, pa[1] * 0.04), (pb[0] * 0.04, pb[1] * 0.04), (pc[0] * 0.04, pc[1] * 0.04)],
        )


def _add_flat_polygon_fan(g: pk.PbrGeo, pts: list[tuple[float, float]], z: float, mat: str, uv_scale: float = 0.025) -> None:
    poly = _clean_ccw_poly(pts)
    if len(poly) < 3:
        return
    vs = [g.vert((p[0], p[1], z)) for p in poly]
    for ia, ib, ic in _triangulate_ear_clip(poly):
        pa, pb, pc = poly[ia], poly[ib], poly[ic]
        g.face(
            (vs[ia], vs[ib], vs[ic]),
            mat,
            [(pa[0] * uv_scale, pa[1] * uv_scale), (pb[0] * uv_scale, pb[1] * uv_scale), (pc[0] * uv_scale, pc[1] * uv_scale)],
        )


def _add_polygon_promenade_rim(
    g: pk.PbrGeo,
    pts: list[tuple[float, float]],
    z_water: float,
    z_top: float,
    width: float,
    top_mat: str,
    wall_mat: str,
) -> None:
    poly = _clean_ccw_poly(pts)
    cx, cy = _centroid(poly)
    n = len(poly)
    outer = []
    for i in range(n):
        p_prev = poly[(i - 1) % n]
        p_curr = poly[i]
        p_next = poly[(i + 1) % n]
        # Smooth outward normal (points away from centroid)
        t_vec = Vector((p_next[0] - p_prev[0], p_next[1] - p_prev[1], 0.0))
        if t_vec.length < 1e-5:
            out_n = Vector((p_curr[0] - cx, p_curr[1] - cy, 0.0))
        else:
            t_vec.normalize()
            out_n = Vector((t_vec.y, -t_vec.x, 0.0))
            if out_n.dot(Vector((p_curr[0] - cx, p_curr[1] - cy, 0.0))) < 0.0:
                out_n = -out_n
        out_n.normalize()
        outer.append((p_curr[0] + out_n.x * width, p_curr[1] + out_n.y * width))
    u_acc = 0.0
    for i in range(n):
        j = (i + 1) % n
        seg = math.hypot(poly[j][0] - poly[i][0], poly[j][1] - poly[i][1])
        u0, u1 = u_acc * 0.14, (u_acc + seg) * 0.14
        g.quad(
            Vector((poly[i][0], poly[i][1], z_top)),
            Vector((outer[i][0], outer[i][1], z_top)),
            Vector((outer[j][0], outer[j][1], z_top)),
            Vector((poly[j][0], poly[j][1], z_top)),
            top_mat,
            [(u0, 0.0), (u0, 0.5), (u1, 0.5), (u1, 0.0)],
        )
        # Inner concrete embankment wall down into lake
        g.quad(
            Vector((poly[j][0], poly[j][1], z_water - 0.5)),
            Vector((poly[i][0], poly[i][1], z_water - 0.5)),
            Vector((poly[i][0], poly[i][1], z_top)),
            Vector((poly[j][0], poly[j][1], z_top)),
            wall_mat,
            [(u1, 0.0), (u0, 0.0), (u0, 0.4), (u1, 0.4)],
        )
        u_acc += seg


def _add_ribbon_road(
    g: pk.PbrGeo,
    pts: list[tuple[float, float]],
    width: float,
    z: float,
    road_mat: str,
    sidewalk_mat: str,
    track_poly_xy: list[tuple[float, float]],
) -> None:
    """Lay real OSM urban avenues with sidewalks and lane dashes clear of the race track."""
    hw = width * 0.5
    sw = 2.4
    for i in range(len(pts) - 1):
        a, b = pts[i], pts[i + 1]
        mid_x, mid_y = (a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5
        if _dist_to_polyline(mid_x, mid_y, track_poly_xy, closed=True) < 16.5:
            continue
        if _dist_to_polyline(a[0], a[1], track_poly_xy, closed=True) < 13.5 or _dist_to_polyline(b[0], b[1], track_poly_xy, closed=True) < 13.5:
            continue
        dx, dy = b[0] - a[0], b[1] - a[1]
        ln = math.hypot(dx, dy)
        if ln < 2.0:
            continue
        nx, ny = -dy / ln, dx / ln
        # Granite sidewalk bed (CCW from above -> +Z normal!)
        al_s = Vector((a[0] + nx * (hw + sw), a[1] + ny * (hw + sw), z - 0.01))
        ar_s = Vector((a[0] - nx * (hw + sw), a[1] - ny * (hw + sw), z - 0.01))
        bl_s = Vector((b[0] + nx * (hw + sw), b[1] + ny * (hw + sw), z - 0.01))
        br_s = Vector((b[0] - nx * (hw + sw), b[1] - ny * (hw + sw), z - 0.01))
        g.quad(ar_s, br_s, bl_s, al_s, sidewalk_mat, [(0, 0), (ln * 0.08, 0), (ln * 0.08, 1), (0, 1)])
        # Asphalt carriageway (CCW from above -> +Z normal!)
        al = Vector((a[0] + nx * hw, a[1] + ny * hw, z + 0.06))
        ar = Vector((a[0] - nx * hw, a[1] - ny * hw, z + 0.06))
        bl = Vector((b[0] + nx * hw, b[1] + ny * hw, z + 0.06))
        br = Vector((b[0] - nx * hw, b[1] - ny * hw, z + 0.06))
        g.quad(ar, br, bl, al, road_mat, [(0, 0), (ln * 0.08, 0), (ln * 0.08, hw * 0.2), (0, hw * 0.2)])
        # Faint center dashed lane stripes (+Z normal!)
        n_dash = max(1, int(ln // 12.0))
        for di in range(n_dash):
            t0 = (di + 0.15) / n_dash
            t1 = (di + 0.60) / n_dash
            p0 = Vector((a[0] + dx * t0 - nx * 0.14, a[1] + dy * t0 - ny * 0.14, z + 0.11))
            p1 = Vector((a[0] + dx * t1 - nx * 0.14, a[1] + dy * t1 - ny * 0.14, z + 0.11))
            p2 = Vector((a[0] + dx * t1 + nx * 0.14, a[1] + dy * t1 + ny * 0.14, z + 0.11))
            p3 = Vector((a[0] + dx * t0 + nx * 0.14, a[1] + dy * t0 + ny * 0.14, z + 0.11))
            g.quad(p0, p1, p2, p3, "MAT_LineWhite")


# ---------------------------------------------------------------------------
# Lush Stylized-PBR Subtropical Greenery & Coastal Accents (static, low-tri)
# ---------------------------------------------------------------------------


def _add_foliage_card(
    g: pk.PbrGeo,
    center: Vector,
    width: float,
    height: float,
    yaw: float,
    pitch: float,
    mat: str,
) -> None:
    """Place a single double-sided photorealistic alpha-cutout leaf card."""
    cy, sy = math.cos(yaw), math.sin(yaw)
    cp, sp = math.cos(pitch), math.sin(pitch)
    right = Vector((cy, sy, 0.0)) * (width * 0.5)
    up = Vector((-sy * sp, cy * sp, cp)) * (height * 0.5)
    g.quad(center - right - up, center + right - up, center + right + up, center - right + up, mat, [(0, 0), (1, 0), (1, 1), (0, 1)])


def _add_shade_tree(g: pk.PbrGeo, pos: Vector, scale: float = 1.0, seed: int = 0, *, with_pit: bool = False) -> None:
    """Photorealistic South-China banyan/ficus tree: root-flared curved bark trunk,
    4 diverging limbs, dense layered alpha-cutout canopy, and optional granite tree pit."""
    if with_pit:
        g.revolve_z([(1.55 * scale, -0.05), (1.55 * scale, 0.18), (1.32 * scale, 0.18)], 8, "MAT_Concrete", center=(pos.x, pos.y, pos.z), cap_top=False, uv_scale=0.35)
        g.revolve_z([(1.32 * scale, 0.12), (0.15 * scale, 0.14)], 8, "MAT_Mulch", center=(pos.x, pos.y, pos.z), cap_top=True, uv_scale=0.4)
    trunk_h = 3.4 * scale
    lean_x = math.sin(seed * 1.7) * 0.28 * scale
    lean_y = math.cos(seed * 1.3) * 0.24 * scale
    fork = pos + Vector((lean_x, lean_y, trunk_h * 0.72))
    g.tube(
        [pos + Vector((0, 0, -0.45)), pos + Vector((lean_x * 0.45, lean_y * 0.45, trunk_h * 0.34)), fork],
        [0.54 * scale, 0.36 * scale, 0.28 * scale],
        6,
        "MAT_Bark",
        uv_scale=0.35,
    )
    # 4 organic diverging woody limbs supporting lush wide-spreading banyan canopy
    for li in range(4):
        ang = seed * 0.75 + li * (0.5 * math.pi)
        reach = (1.75 + 0.25 * (li % 2)) * scale
        tip = fork + Vector((math.cos(ang) * reach, math.sin(ang) * reach, (1.28 + 0.18 * (li % 2)) * scale))
        g.tube([fork, tip], [0.20 * scale, 0.09 * scale], 4, "MAT_Bark", uv_scale=0.4)
        for ci in range(3):
            yaw = ang + ci * 1.05 + (seed % 5) * 0.28
            pitch = 0.24 + (ci % 2) * 0.36
            _add_foliage_card(g, tip + Vector((0, 0, 0.42 * scale)), 4.25 * scale, 3.65 * scale, yaw, pitch, "MAT_BanyanLeaf")
    # Lush upper sunlit crown cap angled softly skyward
    cap = fork + Vector((0, 0, 2.38 * scale))
    for ci in range(3):
        _add_foliage_card(g, cap, 4.65 * scale, 4.05 * scale, seed + ci * 1.047, 0.96, "MAT_BanyanLeaf")


def _add_photoreal_palm(g: pk.PbrGeo, pos: Vector, scale: float = 1.0, seed: int = 0) -> None:
    """Photorealistic curved Shenzhen Royal Palm (大王椰子): ringed trunk, green crownshaft,
    and 18 arching V-folded alpha-cutout fronds across 3 tiers (visible from all angles!)."""
    h = 8.4 * scale
    bend = 0.62 * scale + (seed % 3) * 0.18 * scale
    ba = seed * 1.13
    dx, dy = math.cos(ba) * bend, math.sin(ba) * bend
    trunk_pts = [
        pos + Vector((0, 0, -0.45)),
        pos + Vector((dx * 0.34, dy * 0.34, h * 0.30)),
        pos + Vector((dx * 0.72, dy * 0.72, h * 0.64)),
        pos + Vector((dx * 0.94, dy * 0.94, h * 0.87)),
    ]
    g.tube(trunk_pts, [0.42 * scale, 0.30 * scale, 0.24 * scale, 0.21 * scale], 6, "MAT_Bark", uv_scale=0.45)
    # Sleek olive-green palm crownshaft collar right beneath the fronds
    crown = pos + Vector((dx, dy, h))
    g.tube([trunk_pts[-1], crown], [0.22 * scale, 0.19 * scale], 6, "MAT_Crownshaft")

    tiers = (
        (6, 0.0,   0.46, -0.18, 4.2, 2.15),  # Upper arching sunlit fronds
        (6, 0.52,  0.16,  0.34, 4.8, 2.38),  # Mid sweeping crown fronds
        (6, 0.26, -0.10,  0.72, 4.4, 2.20),  # Lower gracefully drooping skirt fronds
    )
    for n_f, phase, lift_mid, droop_tip, f_len_base, f_w_base in tiers:
        for fi in range(n_f):
            ang = ba + phase + fi * (2.0 * math.pi / n_f) + (seed % 4) * 0.12
            f_len = f_len_base * scale * (0.94 + 0.10 * ((fi + seed) % 2))
            hw = f_w_base * scale * 0.5
            ca, sa = math.cos(ang), math.sin(ang)
            fwd = Vector((ca, sa, 0.0))
            side = Vector((-sa, ca, 0.0))
            # Center spine arches gracefully with longitudinal V-fold peak so fronds stay bold from chase cam!
            ridge_h = 0.34 * hw
            p0 = crown
            p1 = crown + fwd * (f_len * 0.48) + Vector((0, 0, f_len * lift_mid))
            p2 = crown + fwd * f_len + Vector((0, 0, f_len * (lift_mid * 0.25 - droop_tip * 0.52)))
            p0l = p0 - side * (hw * 0.22)
            p0r = p0 + side * (hw * 0.22)
            p1m = p1 + Vector((0, 0, ridge_h))
            p1l = p1 - side * hw
            p1r = p1 + side * hw
            p2m = p2 + Vector((0, 0, ridge_h * 0.35))
            p2l = p2 - side * (hw * 0.34)
            p2r = p2 + side * (hw * 0.34)
            # Two angled half-blades sharing central spine ridge (4 crisp quads per frond!)
            g.quad(p0l, p0, p1m, p1l, "MAT_PalmFrond", [(0.30, 0.0), (0.50, 0.0), (0.50, 0.52), (0.0, 0.52)])
            g.quad(p0, p0r, p1r, p1m, "MAT_PalmFrond", [(0.50, 0.0), (0.70, 0.0), (1.0, 0.52), (0.50, 0.52)])
            g.quad(p1l, p1m, p2m, p2l, "MAT_PalmFrond", [(0.0, 0.52), (0.50, 0.52), (0.50, 1.0), (0.30, 1.0)])
            g.quad(p1m, p1r, p2r, p2m, "MAT_PalmFrond", [(0.50, 0.52), (1.0, 0.52), (0.70, 1.0), (0.50, 1.0)])


def _add_mangrove_cluster(g: pk.PbrGeo, pos: Vector, scale: float = 1.0, with_flowers: bool = False) -> None:
    """Low dense subtropical coastal mangrove/shrub clump using real alpha-cutout foliage cards."""
    mat_flower = "MAT_Bougainvillea" if with_flowers else "MAT_BanyanLeaf"
    for ci in range(6):
        ang = ci * (math.pi / 3.0) + (0.25 if with_flowers else 0.0)
        off = Vector((math.cos(ang) * 1.15 * scale, math.sin(ang) * 1.15 * scale, 1.12 * scale))
        use_mat = mat_flower if (with_flowers and ci % 2 == 0) else "MAT_BanyanLeaf"
        _add_foliage_card(g, pos + off, 3.2 * scale, 2.35 * scale, ang + 0.5, 0.36 + (ci % 2) * 0.38, use_mat)
    _add_foliage_card(g, pos + Vector((0, 0, 1.45 * scale)), 3.3 * scale, 2.6 * scale, 0.4, 0.85, mat_flower)


def _add_bougainvillea_bed(g: pk.PbrGeo, center: Vector, length: float, width: float, yaw: float, *, with_curb: bool = True) -> None:
    """Architectural granite planter bed brimming with lush banyan foliage & Shenzhen bougainvillea."""
    if with_curb:
        _box(g, center + Vector((0, 0, 0.16)), (length * 0.5, width * 0.5, 0.22), "MAT_Concrete", rot_z=yaw)
        _box(g, center + Vector((0, 0, 0.36)), (length * 0.46, width * 0.40, 0.04), "MAT_Mulch", rot_z=yaw)
    ca, sa = math.cos(yaw), math.sin(yaw)
    axis = Vector((ca, sa, 0.0))
    n_clumps = max(2, int(round(length / 2.75)))
    for i in range(n_clumps):
        t = ((i + 0.5) / n_clumps - 0.5) * (length * 0.88)
        cp = center + axis * t + Vector((0, 0, 0.90 if with_curb else 0.72))
        mat = "MAT_Bougainvillea" if i % 2 == 0 else "MAT_BanyanLeaf"
        _add_foliage_card(g, cp, 3.05, 1.95, yaw + (i % 3) * 0.65, 0.34, mat)
        _add_foliage_card(g, cp + Vector((0, 0, 0.18)), 2.85, 1.85, yaw + 1.15 + i * 0.4, 0.72, "MAT_Bougainvillea" if i % 3 == 1 else "MAT_BanyanLeaf")
        # Horizontal-tilted top canopy cards so overhead TV drone views show lush overflowing shrubs!
        _add_foliage_card(g, cp + Vector((0, 0, 0.24)), 3.25, 2.35, yaw + i * 0.95, 1.32, "MAT_Bougainvillea" if i % 2 == 0 else "MAT_BanyanLeaf")
        _add_foliage_card(g, cp + Vector((0, 0, 0.36)), 2.95, 2.15, yaw + 0.85 + i * 1.1, 1.46, "MAT_BanyanLeaf" if i % 2 == 0 else "MAT_Bougainvillea")


def _box(
    g: pk.PbrGeo,
    center: Vector,
    half: tuple[float, float, float],
    mat: str,
    rot_z: float = 0.0,
) -> None:
    """Crisp 6-quad (12-tri) architectural box for thin posts, rails, lenses & trim."""
    hx, hy, hz = half
    ca, sa = math.cos(rot_z), math.sin(rot_z)
    rx = Vector((ca, sa, 0.0)) * hx
    ry = Vector((-sa, ca, 0.0)) * hy
    rz = Vector((0.0, 0.0, hz))
    c = center
    p000 = c - rx - ry - rz
    p100 = c + rx - ry - rz
    p110 = c + rx + ry - rz
    p010 = c - rx + ry - rz
    p001 = c - rx - ry + rz
    p101 = c + rx - ry + rz
    p111 = c + rx + ry + rz
    p011 = c - rx + ry + rz
    g.quad(p000, p100, p101, p001, mat)
    g.quad(p100, p110, p111, p101, mat)
    g.quad(p110, p010, p011, p111, mat)
    g.quad(p010, p000, p001, p011, mat)
    g.quad(p001, p101, p111, p011, mat)
    g.quad(p010, p110, p100, p000, mat)


def _add_modern_lamp_mast(g: pk.PbrGeo, pos: Vector, inward_dir: Vector, height: float = 7.4) -> None:
    """Sleek contemporary Shenzhen Bay dark-anthracite streetlamp mast w/ curved LED cantilever arm."""
    d = inward_dir.normalized()
    p0 = pos + Vector((0, 0, -0.25))
    p1 = pos + Vector((0, 0, height * 0.80))
    p2 = pos + d * 0.55 + Vector((0, 0, height * 0.96))
    p3 = pos + d * 1.48 + Vector((0, 0, height))
    g.tube([p0, p1, p2, p3], [0.13, 0.085, 0.065, 0.05], 5, "MAT_Anthracite")
    yaw = math.atan2(d.y, d.x)
    _box(g, p3 + d * 0.14 + Vector((0, 0, -0.02)), (0.36, 0.16, 0.06), "MAT_Anthracite", rot_z=yaw)
    _box(g, p3 + d * 0.14 + Vector((0, 0, -0.09)), (0.28, 0.11, 0.02), "MAT_WarmBulb", rot_z=yaw)


def _add_coastal_bench(g: pk.PbrGeo, pos: Vector, yaw: float) -> None:
    """Minimalist warm-teak & dark-slate cantilevered coastal promenade bench."""
    ca, sa = math.cos(yaw), math.sin(yaw)
    fw = Vector((-sa, ca, 0.0))
    rh = Vector((ca, sa, 0.0))
    _box(g, pos + Vector((0, 0, 0.44)), (1.12, 0.27, 0.055), "MAT_Wood", rot_z=yaw)
    _box(g, pos - fw * 0.22 + Vector((0, 0, 0.72)), (1.12, 0.045, 0.20), "MAT_Wood", rot_z=yaw)
    for sgn in (-0.78, 0.78):
        _box(g, pos + rh * sgn + Vector((0, 0, 0.22)), (0.06, 0.24, 0.22), "MAT_Anthracite", rot_z=yaw)


def _add_modern_bus_shelter(g: pk.PbrGeo, pos: Vector, yaw: float) -> None:
    """Sleek dark-slate steel & glass-canopy Shenzhen urban bus shelter (zero logos)."""
    ca, sa = math.cos(yaw), math.sin(yaw)
    fw = Vector((-sa, ca, 0.0))
    rh = Vector((ca, sa, 0.0))
    _box(g, pos + Vector((0, 0, 0.08)), (3.4, 1.35, 0.12), "MAT_CityGround", rot_z=yaw)
    for sgn in (-2.6, 0.0, 2.6):
        _box(g, pos + rh * sgn - fw * 0.72 + Vector((0, 0, 1.48)), (0.09, 0.11, 1.42), "MAT_Anthracite", rot_z=yaw)
    # Cantilevered floating roof canopy + back glass windshield + teak bench
    _box(g, pos + fw * 0.10 + Vector((0, 0, 2.94)), (3.25, 1.25, 0.10), "MAT_Anthracite", rot_z=yaw)
    _box(g, pos + fw * 0.10 + Vector((0, 0, 2.84)), (3.0, 1.05, 0.025), "MAT_DarkGlass", rot_z=yaw)
    _box(g, pos - fw * 0.68 + Vector((0, 0, 1.42)), (2.55, 0.04, 1.08), "MAT_DarkGlass", rot_z=yaw)
    _box(g, pos + rh * 2.55 - fw * 0.05 + Vector((0, 0, 1.38)), (0.08, 0.62, 1.12), "MAT_WarmLobby", rot_z=yaw)
    _add_coastal_bench(g, pos - fw * 0.12 + Vector((0, 0, 0.14)), yaw)


def _add_modern_grandstand(g: pk.PbrGeo, pos: Vector, yaw: float) -> None:
    """Architectural white-steel membrane shade pavilion & tiered teak spectator deck."""
    ca, sa = math.cos(yaw), math.sin(yaw)
    fw = Vector((-sa, ca, 0.0))
    rh = Vector((ca, sa, 0.0))
    # Concrete base + 3 tiered teak viewing steps facing +fw
    _box(g, pos + Vector((0, 0, 0.20)), (6.6, 2.4, 0.30), "MAT_Concrete", rot_z=yaw)
    for ti in range(3):
        off_y = -0.35 - ti * 0.68
        z_t = 0.56 + ti * 0.48
        _box(g, pos + fw * off_y + Vector((0, 0, z_t)), (6.3, 0.38, 0.12), "MAT_Wood", rot_z=yaw)
        _box(g, pos + fw * off_y + Vector((0, 0, z_t - 0.24)), (6.3, 0.36, 0.18), "MAT_Concrete", rot_z=yaw)
    # Minimalist steel columns & cantilevered floating wing canopy
    for sgn in (-5.6, 0.0, 5.6):
        g.tube([pos + rh * sgn - fw * 1.95 + Vector((0, 0, 0.2)), pos + rh * sgn - fw * 1.45 + Vector((0, 0, 4.35))], [0.16, 0.12], 5, "MAT_Anthracite")
    _box(g, pos + fw * 0.25 + Vector((0, 0, 4.48)), (6.9, 2.85, 0.14), "MAT_Steel", rot_z=yaw)
    _box(g, pos + fw * 2.95 + Vector((0, 0, 4.46)), (6.9, 0.12, 0.08), "MAT_CyanAccent", rot_z=yaw)


def _add_modern_car(g: pk.PbrGeo, pos: Vector, yaw: float, body_mat: str) -> None:
    """Crisp low-tri photorealistic modern electric sedan silhouette for avenues & bridge."""
    ca, sa = math.cos(yaw), math.sin(yaw)
    fw = Vector((ca, sa, 0.0))
    rh = Vector((-sa, ca, 0.0))
    g.beveled_box(pos + Vector((0, 0, 0.62)), (2.25, 0.94, 0.36), body_mat, bevel=0.14, rot_z=yaw)
    _box(g, pos - fw * 0.18 + Vector((0, 0, 1.12)), (1.18, 0.78, 0.24), "MAT_DarkGlass", rot_z=yaw)
    _box(g, pos - fw * 0.20 + Vector((0, 0, 1.38)), (0.86, 0.72, 0.05), body_mat, rot_z=yaw)
    _box(g, pos + fw * 2.24 + Vector((0, 0, 0.68)), (0.04, 0.72, 0.06), "MAT_WarmBulb", rot_z=yaw)
    for sx in (-1.35, 1.35):
        for sy in (-0.86, 0.86):
            _box(g, pos + fw * sx + rh * sy + Vector((0, 0, 0.34)), (0.34, 0.16, 0.34), "MAT_Anthracite", rot_z=yaw)


def _add_park_footpath(g: pk.PbrGeo, pts: list[tuple[float, float]], width: float, z: float, mat: str) -> None:
    """Winding light-granite park jogging/strolling footpath with true +Z winding."""
    hw = width * 0.5
    for i in range(len(pts) - 1):
        a, b = pts[i], pts[i + 1]
        dx, dy = b[0] - a[0], b[1] - a[1]
        ln = math.hypot(dx, dy)
        if ln < 0.8:
            continue
        rx, ry = dy / ln, -dx / ln  # true right
        al, ar = Vector((a[0] - rx * hw, a[1] - ry * hw, z)), Vector((a[0] + rx * hw, a[1] + ry * hw, z))
        bl, br = Vector((b[0] - rx * hw, b[1] - ry * hw, z)), Vector((b[0] + rx * hw, b[1] + ry * hw, z))
        g.quad(ar, br, bl, al, mat, [(0, 0), (ln * 0.16, 0), (ln * 0.16, 0.8), (0, 0.8)])


def _add_coastal_boulder(g: pk.PbrGeo, pos: Vector, sx: float, sy: float, sz: float, seed: float) -> None:
    """Quick textured granite riprap boulder lining the seawall against Shenzhen Bay."""
    rings = []
    segs = 8
    for frac, z_f in ((1.05, -0.8), (0.95, sz * 0.25), (0.72, sz * 0.78), (0.35, sz)):
        row = []
        for s in range(segs):
            a = 2.0 * math.pi * s / segs
            wob = 1.0 + 0.20 * math.sin(a * 3.0 + seed) + 0.14 * math.cos(a * 2.0 - seed)
            row.append((pos.x + math.cos(a) * sx * frac * wob, pos.y + math.sin(a) * sy * frac * wob, pos.z + z_f))
        rings.append(row)
    g.loft_rings(rings, "MAT_CliffRock", cap_end=True, uv_scale=0.14)


# ---------------------------------------------------------------------------
# Track spline & sampling
# ---------------------------------------------------------------------------


def _make_szbay_curve(coll):
    pts = [Vector((_to_world_xy((x, y))[0], _to_world_xy((x, y))[1], z)) for x, y, z, _, _ in CTRL_OSM]
    tans = ft._ctrl_tangents(pts)
    data = bpy.data.curves.new("Track_Centerline", type="CURVE")
    data.dimensions = "3D"
    data.resolution_u = CURVE_RES_U
    data.twist_mode = "Z_UP"
    sp = data.splines.new("BEZIER")
    sp.use_cyclic_u = True
    sp.bezier_points.add(len(pts) - 1)
    n = len(pts)
    for i, (_x, _y, _z, w_mul, bank) in enumerate(CTRL_OSM):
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
    obj["default_width"] = float(BASE_WIDTH)
    obj["shoulder_width"] = float(SHOULDER_WIDTH)
    obj["default_laps"] = int(DEFAULT_LAPS)
    obj["sky_preset"] = SKY_PRESET
    obj["hidden_in_lobby"] = False
    obj["display_name"] = DISPLAY_NAME
    return obj


def _sample_szbay_track(curve_obj):
    dense, cyclic = sample_curve_control_points(curve_obj)
    cum = build_cumulative_lengths(dense, cyclic)
    total = cum[-1]
    count = max(16, int(round(total / TARGET_STEP)))
    step = total / count
    pts_scaled = [bp.co.copy() for bp in curve_obj.data.splines[0].bezier_points]
    ctrl_s = [nearest_arclength(dense, cum, cyclic, p) for p in pts_scaled]
    s0 = ctrl_s[0]
    ctrl_s = [(s - s0) % total for s in ctrl_s]
    raw = []
    for i in range(count):
        p, r, t = sample_at_arclength(dense, cum, cyclic, (s0 + i * step) % total)
        raw.append({"pos_b": p, "radius": r, "tilt": t})
    stations = build_frames(raw, step, BASE_WIDTH, SHOULDER_WIDTH)
    return ft._Track(stations, step, total, ctrl_s, len(CTRL_OSM))


# ---------------------------------------------------------------------------
# Hero Shenzhen Bay Architectural Landmarks
# ---------------------------------------------------------------------------


def _add_spring_bamboo(g: pk.PbrGeo, cx: float, cy: float, base_z: float, total_h: float) -> None:
    """China Resources Tower (春笋): sculpted slender bullet tower w/ real 3D fins,
    hollow curved petal crown, reflecting pool, and colonnade granite plaza."""
    # Wide stepped granite plaza terrace + turquoise reflecting water pool
    g.revolve_z([(29.0, -1.2), (27.5, 0.35), (25.5, 0.55)], 16, "MAT_CityGround", center=(cx, cy, base_z), cap_top=True, uv_scale=0.04)
    g.revolve_z([(21.5, 0.58), (20.8, 0.62)], 24, "MAT_Lake", center=(cx, cy, base_z), cap_top=True, uv_scale=0.05)
    g.revolve_z([(22.2, 0.50), (22.2, 0.85), (21.3, 0.85)], 24, "MAT_Concrete", center=(cx, cy, base_z), cap_top=False, uv_scale=0.08)

    # Recessed glass lobby colonnade podium (slender, airy — NOT a giant plain drum!)
    g.revolve_z([(13.8, 0.6), (13.6, 8.8)], 24, "MAT_GlassSilver", center=(cx, cy, base_z), explicit_uv=True, v_repeat=0.4)
    g.revolve_z([(15.4, 8.8), (15.6, 9.6), (14.4, 9.9)], 24, "MAT_Steel", center=(cx, cy, base_z), cap_top=True)
    for ci in range(16):
        ang = ci * (2.0 * math.pi / 16.0)
        p0 = Vector((cx + math.cos(ang) * 14.9, cy + math.sin(ang) * 14.9, base_z + 0.5))
        p1 = Vector((cx + math.cos(ang) * 14.9, cy + math.sin(ang) * 14.9, base_z + 9.0))
        g.tube([p0, p1], 0.36, 5, "MAT_Steel")

    # Iconic gently swelling tapered bullet core with crisp fine diagrid glazing
    profile = [
        (13.2, 9.4),
        (14.5, total_h * 0.16),
        (15.0, total_h * 0.28),
        (14.4, total_h * 0.42),
        (12.9, total_h * 0.56),
        (10.6, total_h * 0.70),
        (7.7,  total_h * 0.82),
        (4.8,  total_h * 0.90),
        (2.4,  total_h * 0.955),
    ]
    g.revolve_z(
        profile,
        28,
        "MAT_Chunsun",
        center=(cx, cy, base_z),
        cap_top=True,
        explicit_uv=True,
        v_repeat=3.4,
    )

    # 16 slender champagne-silver exterior vertical structural ribs curving gracefully
    # inward above the top floor to form the signature hollow "bamboo-shoot petal crown"!
    crown_tip_z = base_z + total_h + 7.5
    for fi in range(16):
        ang = fi * (2.0 * math.pi / 16.0)
        ca, sa = math.cos(ang), math.sin(ang)
        rib_pts = [Vector((cx + ca * (r + 0.28), cy + sa * (r + 0.28), base_z + hz)) for r, hz in profile]
        # Extend fins into an open tapered sky-atrium spire ring
        rib_pts.append(Vector((cx + ca * 1.45, cy + sa * 1.45, base_z + total_h + 1.8)))
        rib_pts.append(Vector((cx + ca * 0.45, cy + sa * 0.45, crown_tip_z)))
        g.tube(rib_pts, [0.34 if k < len(profile) else 0.20 for k in range(len(rib_pts))], 4, "MAT_Steel")

    # Subtle glowing horizontal sky-crown collar rings near apex
    for rr, rz in ((7.85, total_h * 0.82), (4.95, total_h * 0.90), (2.55, total_h * 0.955)):
        ring = [
            Vector((cx + math.cos(2 * math.pi * i / 20) * rr, cy + math.sin(2 * math.pi * i / 20) * rr, base_z + rz))
            for i in range(21)
        ]
        g.tube(ring, 0.28, 4, "MAT_CyanAccent")

    # Slender pinnacle needle spire
    g.tube([Vector((cx, cy, crown_tip_z - 1.2)), Vector((cx, cy, crown_tip_z + 11.5))], [0.42, 0.08], 6, "MAT_Steel")
    g.sphere(Vector((cx, cy, crown_tip_z + 11.8)), 0.55, 0.55, 0.55, "MAT_CyanAccent", segs=7, rings=5)


def _add_spring_cocoon(g: pk.PbrGeo, cx: float, cy: float, base_z: float, pool_cx: float, pool_cy: float) -> None:
    """Shenzhen Bay Sports Center (春茧): elongated sculpted white woven crescent shell
    with dramatic open south-east cantilevered bay aperture showing interior bowl + connected
    swimming hall wing & landscaped reflecting moat."""
    # Wide stepped waterfront plaza spanning both arena & swimming hall
    plaza_cx = (cx + pool_cx) * 0.5
    plaza_cy = (cy + pool_cy) * 0.5
    g.beveled_box(
        Vector((plaza_cx, plaza_cy, base_z + 0.35)),
        (68.0, 34.0, 1.0),
        "MAT_CityGround",
        bevel=0.4,
        rot_z=-0.04,
        uv_scale=0.04,
    )
    # Shallow front reflecting moat framing the sports center from the north track straight
    g.quad(
        Vector((cx - 48.0, cy - 31.0, base_z + 0.65)),
        Vector((cx + 42.0, cy - 31.0, base_z + 0.65)),
        Vector((cx + 42.0, cy - 23.0, base_z + 0.65)),
        Vector((cx - 48.0, cy - 23.0, base_z + 0.65)),
        "MAT_Lake",
    )

    # Subtle concrete podium apron & recessed glazed concourse wall (eliminates dark ground seam!)
    g.revolve_z([(46.5, 0.9), (45.2, 2.0)], 28, "MAT_Concrete", center=(cx, cy, base_z), sx=1.00, sy=0.52, cap_top=True, uv_scale=0.06)
    g.revolve_z([(44.6, 1.4), (44.6, 3.0)], 28, "MAT_GlassBlue", center=(cx, cy, base_z), sx=1.00, sy=0.52, cap_top=False, explicit_uv=True, v_repeat=0.22)
    g.revolve_z([(44.4, 1.5), (44.4, 2.2)], 24, "MAT_WarmLobby", center=(cx, cy, base_z), sx=0.99, sy=0.51, cap_top=False)
    g.revolve_z([(19.0, 2.05), (18.5, 2.10)], 20, "MAT_Grass", center=(cx, cy, base_z), cap_top=True, uv_scale=0.04)
    g.revolve_z(
        [(19.5, 2.10), (23.0, 4.4), (24.5, 6.4), (23.5, 6.6)],
        24,
        "MAT_CoralAccent",
        center=(cx, cy, base_z),
        cap_top=False,
    )

    # Elongated sleek silkworm-cocoon crescent shell with cantilevered SE opening!
    rx, ry, h_shell = 51.0, 26.5, 19.5
    rot = 0.05
    cr, sr = math.cos(rot), math.sin(rot)
    u_segs, v_segs = 30, 12

    def _p(u_frac: float, v_frac: float) -> Vector:
        ang = u_frac * 2.0 * math.pi
        elev = v_frac * (math.pi * 0.5)
        cos_e = math.cos(elev)
        sin_e = math.sin(elev)
        taper = 0.92 + 0.14 * math.sin(ang)
        lx = math.cos(ang) * rx * (0.20 + 0.80 * cos_e) * taper
        ly = math.sin(ang) * ry * (0.28 + 0.72 * cos_e)
        crest = 1.0 - 0.12 * math.cos(ang)
        # Graceful cantilevered bay window opening toward Talent Park without exposing interior hull
        se_open = max(0.0, math.sin(ang + math.pi * 0.52))
        lift_mouth = (1.0 - v_frac) * (se_open ** 3.6) * 2.4
        lz = base_z + 1.8 + sin_e * h_shell * crest + lift_mouth
        return Vector((cx + lx * cr - ly * sr, cy + lx * sr + ly * cr, lz))

    grid = [[g.vert(_p(i / u_segs, j / v_segs)) for i in range(u_segs)] for j in range(v_segs + 1)]
    for j in range(v_segs):
        for i in range(u_segs):
            i2 = (i + 1) % u_segs
            u0, u1 = (i / u_segs) * 4.5, ((i + 1) / u_segs) * 4.5
            v0, v1 = (j / v_segs) * 1.8, ((j + 1) / v_segs) * 1.8
            g.face(
                (grid[j][i], grid[j][i2], grid[j + 1][i2], grid[j + 1][i]),
                "MAT_Cocoon",
                [(u0, v0), (u1, v0), (u1, v1), (u0, v1)],
            )
    # Crisp gleaming 3D structural white arch ribs hugging the cocoon contour
    for ri in range(8):
        uf = ri / 8.0
        rib_pts = [_p(uf, vf / 10.0) + Vector((0, 0, 0.34)) for vf in range(11)]
        g.tube(rib_pts, 0.34, 5, "MAT_Steel", cap_start=False, cap_end=False)
    # Crisp edge trim framing the sweeping cantilevered bay-window aperture
    rim_pts = [_p(i / u_segs, 0.0) for i in range(u_segs + 1)]
    g.tube(rim_pts, 0.52, 6, "MAT_Steel")
    g.tube([p + Vector((0, 0, 0.45)) for p in rim_pts], 0.24, 5, "MAT_CyanAccent")

    # Connected Swimming Hall wing (`春茧游泳馆`) echoing the real OSM footprint west of the arena!
    wrx, wry, wh = 26.0, 16.5, 11.2
    wu_s, wv_s = 18, 8
    def _pw(u_f: float, v_f: float) -> Vector:
        ang = u_f * 2.0 * math.pi
        elev = v_f * (math.pi * 0.5)
        lx = math.cos(ang) * wrx * (0.25 + 0.75 * math.cos(elev))
        ly = math.sin(ang) * wry * (0.30 + 0.70 * math.cos(elev))
        lz = base_z + 1.2 + math.sin(elev) * wh * (0.95 + 0.12 * math.cos(ang))
        return Vector((pool_cx + lx, pool_cy + ly, lz))
    wgrid = [[g.vert(_pw(i / wu_s, j / wv_s)) for i in range(wu_s)] for j in range(wv_s + 1)]
    for j in range(wv_s):
        for i in range(wu_s):
            i2 = (i + 1) % wu_s
            g.face(
                (wgrid[j][i], wgrid[j][i2], wgrid[j + 1][i2], wgrid[j + 1][i]),
                "MAT_Cocoon",
                [((i / wu_s) * 2.4, (j / wv_s) * 1.1), (((i + 1) / wu_s) * 2.4, (j / wv_s) * 1.1),
                 (((i + 1) / wu_s) * 2.4, ((j + 1) / wv_s) * 1.1), ((i / wu_s) * 2.4, ((j + 1) / wv_s) * 1.1)],
            )
    for ri in range(6):
        uf = ri / 6.0
        g.tube([_pw(uf, vf / 8.0) + Vector((0, 0, 0.3)) for vf in range(9)], 0.36, 4, "MAT_Steel")


def _add_starlight_bridge(g: pk.PbrGeo, p0: tuple[float, float], p1: tuple[float, float]) -> None:
    """Shore-to-shore arched white pedestrian Starlight Bridge spanning Talent Park inner lake."""
    a = Vector((p0[0], p0[1], SEA_LEVEL + 1.82))
    b = Vector((p1[0], p1[1], SEA_LEVEL + 1.82))
    delta = b - a
    length = delta.length
    if length < 8.0:
        return
    fwd = delta.normalized()
    # true geometric right = fwd × +Z = (fwd.y, -fwd.x, 0) so deck quads face +Z!
    right = Vector((fwd.y, -fwd.x, 0.0)).normalized()
    segs = 22
    hw = 3.4
    deck_l, deck_r = [], []
    for i in range(segs + 1):
        t = i / segs
        arch = math.sin(t * math.pi) * 4.8
        center = a + fwd * (t * length) + Vector((0.0, 0.0, arch))
        deck_l.append(center - right * hw)
        deck_r.append(center + right * hw)
    for i in range(segs):
        # CCW from above (+Z): r[i] -> r[i+1] -> l[i+1] -> l[i]
        g.quad(deck_r[i], deck_r[i + 1], deck_l[i + 1], deck_l[i], "MAT_Wood", [(0, 0), (1.4, 0), (1.4, 0.7), (0, 0.7)])
        drop = Vector((0, 0, -0.82))
        g.quad(deck_l[i] + drop, deck_l[i], deck_l[i + 1], deck_l[i + 1] + drop, "MAT_Steel")
        g.quad(deck_r[i + 1] + drop, deck_r[i + 1], deck_r[i], deck_r[i] + drop, "MAT_Steel")
        g.quad(deck_l[i] + drop, deck_l[i + 1] + drop, deck_r[i + 1] + drop, deck_r[i] + drop, "MAT_Concrete")
    # Flared stone bridgehead plazas firmly anchoring BOTH shores!
    for end_pt in (a, b):
        g.beveled_box(Vector((end_pt.x, end_pt.y, SEA_LEVEL + 1.6)), (5.6, 5.2, 0.85), "MAT_CityGround", bevel=0.25)
    # Sleek arch ribs + glass/cyan parapet trim + starlight lantern masts
    g.tube([p + Vector((0, 0, 1.08)) for p in deck_l], 0.14, 5, "MAT_Steel")
    g.tube([p + Vector((0, 0, 1.08)) for p in deck_r], 0.14, 5, "MAT_Steel")
    g.tube([p + Vector((0, 0, 0.58)) for p in deck_l], 0.09, 4, "MAT_CyanAccent")
    g.tube([p + Vector((0, 0, 0.58)) for p in deck_r], 0.09, 4, "MAT_CyanAccent")
    for i in range(2, segs - 1, 3):
        for side_pts, sgn in ((deck_l, -1.0), (deck_r, 1.0)):
            base = side_pts[i]
            top = base + right * (sgn * 1.15) + Vector((0, 0, 5.4))
            g.tube([base, top], [0.18, 0.09], 5, "MAT_Steel")
            g.sphere(top, 0.30, 0.30, 0.30, "MAT_WarmBulb", segs=6, rings=4)
    for frac in (0.30, 0.70):
        cp = a + fwd * (frac * length) + Vector((0, 0, math.sin(frac * math.pi) * 4.8 - 0.6))
        g.beveled_box(Vector((cp.x, cp.y, (cp.z + SEA_LEVEL - 1.5) * 0.5)), (2.2, 2.2, abs(cp.z - SEA_LEVEL + 1.5) * 0.5), "MAT_Concrete", bevel=0.25)


def _add_talent_pavilion_on_peninsula(g: pk.PbrGeo, bank_xy: tuple[float, float], pav_xy: tuple[float, float]) -> None:
    """Scenic octagonal waterfront pavilion seated on a stone terrace islet linked by a timber jetty."""
    px, py = pav_xy
    bx, by = bank_xy
    bz = SEA_LEVEL + 1.88
    # Stone island base reaching firmly down to lakebed
    g.revolve_z([(9.5, -1.8), (8.8, 0.25), (8.2, 0.35)], 12, "MAT_Concrete", center=(px, py, bz), cap_top=True, uv_scale=0.10)
    g.revolve_z([(8.0, 0.36), (7.6, 0.42)], 12, "MAT_CityGround", center=(px, py, bz), cap_top=True, uv_scale=0.08)
    # Timber boardwalk jetty cleanly connecting pavilion terrace to the east Talent Park bank
    a = Vector((bx, by, bz + 0.30))
    b = Vector((px, py, bz + 0.30))
    dv = b - a
    ln = dv.length
    if ln > 2.0:
        fw = dv.normalized()
        rh = Vector((fw.y, -fw.x, 0.0)).normalized()
        hw = 2.1
        g.quad(a + rh * hw, b + rh * hw, b - rh * hw, a - rh * hw, "MAT_Wood", [(0, 0), (ln * 0.2, 0), (ln * 0.2, 1.0), (0, 1.0)])
        g.quad(a - rh * hw, b - rh * hw, b - rh * hw + Vector((0, 0, -0.5)), a - rh * hw + Vector((0, 0, -0.5)), "MAT_Steel")
        g.quad(b + rh * hw, a + rh * hw, a + rh * hw + Vector((0, 0, -0.5)), b + rh * hw + Vector((0, 0, -0.5)), "MAT_Steel")
        g.tube([a - rh * hw + Vector((0, 0, 0.92)), b - rh * hw + Vector((0, 0, 0.92))], 0.09, 4, "MAT_Steel")
        g.tube([a + rh * hw + Vector((0, 0, 0.92)), b + rh * hw + Vector((0, 0, 0.92))], 0.09, 4, "MAT_Steel")
    # Graceful modern coastal pavilion canopy (octagonal flared turquoise-accented roof)
    for pi in range(8):
        pa = pi * (2.0 * math.pi / 8.0)
        cb = Vector((px + math.cos(pa) * 5.2, py + math.sin(pa) * 5.2, bz + 0.4))
        g.tube([cb, cb + Vector((0, 0, 4.6))], 0.22, 5, "MAT_Steel")
    g.revolve_z([(7.8, 5.0), (5.0, 6.4), (1.8, 7.6), (0.3, 8.6)], 8, "MAT_Steel", center=(px, py, bz), cap_bottom=True)
    g.revolve_z([(7.95, 4.92), (7.55, 5.18)], 8, "MAT_CyanAccent", center=(px, py, bz), cap_bottom=False)
    g.sphere(Vector((px, py, bz + 8.85)), 0.45, 0.45, 0.45, "MAT_GoldAccent", segs=6, rings=4)


def _add_shenzhen_bay_bridge(g: pk.PbrGeo) -> None:
    """Iconic sweeping curved Shenzhen Bay Highway Bridge arcing SSE across the open bay
    toward Hong Kong: recessed concrete box girder, flared pier caps, boat-fender caissons,
    highway lighting masts, twin tilted white A-frame pylons, and cruising sedans."""
    segs = 38
    hw = 9.5
    hw_girder = hw - 1.45  # Recessed soffit casts crisp architectural overhang shadow!

    def _bridge_pt(t: float) -> Vector:
        # Grounded cleanly on Nanshan Dongbin coastal embankment (-232,-246) -> arched span -> HK shore (615,-568)
        u = 1.0 - t
        p0 = Vector((-232.0, -246.0, 0.0))
        p1 = Vector((180.0, -346.0, 0.0))
        p2 = Vector((615.0, -568.0, 0.0))
        xy = p0 * (u * u) + p1 * (2.0 * u * t) + p2 * (t * t)
        ramp = min(1.0, t / 0.18)
        ramp_s = ramp * ramp * (3.0 - 2.0 * ramp)
        arch_z = SEA_LEVEL + 2.1 + ramp_s * 7.8 + math.sin(t * math.pi) * 11.2
        return Vector((xy.x, xy.y, arch_z))

    pts_c = [_bridge_pt(i / segs) for i in range(segs + 1)]
    r_vecs = []
    f_vecs = []
    for i in range(segs + 1):
        fwd = (pts_c[min(segs, i + 1)] - pts_c[max(0, i - 1)]).normalized()
        f_vecs.append(fwd)
        r_vecs.append(Vector((fwd.y, -fwd.x, 0.0)).normalized())

    par_h = Vector((0.0, 0.0, 1.15))
    slab_drop = Vector((0.0, 0.0, -0.55))
    girder_drop = Vector((0.0, 0.0, -2.55))
    for i in range(segs):
        a, b = pts_c[i], pts_c[i + 1]
        ra, rb = r_vecs[i], r_vecs[i + 1]
        al, ar = a - ra * hw, a + ra * hw
        bl, br = b - rb * hw, b + rb * hw
        # Top asphalt carriageway (+Z CCW)
        g.quad(ar, br, bl, al, "MAT_Road", [(0, 0), (0.65, 0), (0.65, 1.4), (0, 1.4)])
        # Crisp dashed highway center divider line
        if i % 2 == 0:
            g.quad(a + ra * 0.14 + Vector((0, 0, 0.05)), b + rb * 0.14 + Vector((0, 0, 0.05)), b - rb * 0.14 + Vector((0, 0, 0.05)), a - ra * 0.14 + Vector((0, 0, 0.05)), "MAT_LineWhite")
        # Continuous sunlit prestressed-concrete overhang fascia + recessed box-girder soffit
        par_in_a, par_in_b = ra * 0.42, rb * 0.42
        g.quad(al + slab_drop, al + par_h, bl + par_h, bl + slab_drop, "MAT_BridgeConcrete")
        g.quad(al + par_in_a, bl + par_in_b, bl + par_in_b + par_h, al + par_in_a + par_h, "MAT_BridgeConcrete")
        g.quad(al + par_in_a + par_h, al + par_h, bl + par_h, bl + par_in_b + par_h, "MAT_Steel")
        g.quad(ar + slab_drop, br + slab_drop, br + par_h, ar + par_h, "MAT_BridgeConcrete")
        g.quad(ar - par_in_a, ar - par_in_a + par_h, br - par_in_b + par_h, br - par_in_b, "MAT_BridgeConcrete")
        g.quad(ar + par_h, ar - par_in_a + par_h, br - par_in_b + par_h, br + par_h, "MAT_Steel")

        agl, agr = a - ra * hw_girder, a + ra * hw_girder
        bgl, bgr = b - rb * hw_girder, b + rb * hw_girder
        g.quad(al + slab_drop, bl + slab_drop, bgl + girder_drop, agl + girder_drop, "MAT_BridgeConcrete")
        g.quad(agr + girder_drop, bgr + girder_drop, br + slab_drop, ar + slab_drop, "MAT_BridgeConcrete")
        g.quad(agl + girder_drop, bgl + girder_drop, bgr + girder_drop, agr + girder_drop, "MAT_BridgeConcrete")

        # Slender highway streetlamp poles along both parapets for crisp realistic scale
        if i % 3 == 1 and 2 <= i <= segs - 2:
            for side_pt, sgn in ((al, -1.0), (ar, 1.0)):
                inward = -sgn * ra
                g.tube([side_pt + par_h, side_pt + par_h + Vector((0, 0, 4.4)), side_pt + par_h + inward * 1.1 + Vector((0, 0, 4.8))], [0.09, 0.06, 0.04], 4, "MAT_Anthracite")

        # Piers w/ flared concrete pier caps (盖梁) & boat-fender caissons; solid abutments at BOTH ends!
        if i == 0 or i == segs - 1:
            end_i = 0 if i == 0 else segs
            ep = pts_c[end_i]
            yaw_e = math.atan2(f_vecs[end_i].y, f_vecs[end_i].x)
            h_ab = max(2.8, ep.z - (SEA_LEVEL - 2.2))
            g.beveled_box(
                Vector((ep.x, ep.y, (SEA_LEVEL - 2.2) + h_ab * 0.5)),
                (4.8, hw + 1.4, h_ab * 0.5),
                "MAT_BridgeConcrete",
                bevel=0.22,
                rot_z=yaw_e,
            )
            # Wing-wall coastal ramp embankment connecting west abutment seamlessly into Nanshan ground
            if i == 0:
                back_pt = ep - f_vecs[0] * 14.0
                g.beveled_box(
                    Vector((back_pt.x, back_pt.y, SEA_LEVEL + 0.35)),
                    (12.5, hw + 1.8, 2.35),
                    "MAT_Concrete",
                    bevel=0.28,
                    rot_z=yaw_e,
                )
        if i % 3 == 0 and 0 < i < segs:
            yaw_p = math.atan2(f_vecs[i].y, f_vecs[i].x)
            cap_z = a.z - 2.95
            g.beveled_box(Vector((a.x, a.y, cap_z)), (1.15, hw_girder + 0.55, 0.72), "MAT_BridgeConcrete", bevel=0.18, rot_z=yaw_p)
            for sgn in (-0.54, 0.54):
                pp = a + ra * (sgn * hw)
                h_pier = cap_z - 0.5 - (SEA_LEVEL - 1.6)
                g.beveled_box(
                    Vector((pp.x, pp.y, (SEA_LEVEL - 1.6) + h_pier * 0.5)),
                    (1.05, 1.45, h_pier * 0.5),
                    "MAT_BridgeConcrete",
                    bevel=0.16,
                    rot_z=yaw_p,
                )
                # Water-level caisson fender plinth
                g.beveled_box(
                    Vector((pp.x, pp.y, SEA_LEVEL + 0.35)),
                    (1.55, 1.95, 0.75),
                    "MAT_BridgeConcrete",
                    bevel=0.22,
                    rot_z=yaw_p,
                )

    # Twin iconic tilted white A-frame cable-stayed pylons (every cable snaps EXACTLY onto pylon leg!)
    for idx_frac, tilt_sign in ((0.34, -1.0), (0.62, 1.0)):
        idx = int(segs * idx_frac)
        base = pts_c[idx]
        fwd = f_vecs[idx]
        right = r_vecs[idx]
        tower_h = 72.0
        tilt_vec = fwd * (tilt_sign * 8.5)
        p_top = base + tilt_vec + Vector((0, 0, tower_h))
        for sgn in (-1.0, 1.0):
            caisson = base + right * (sgn * (hw + 3.0)) + Vector((0, 0, SEA_LEVEL - base.z - 1.5))
            waist = base + right * (sgn * (hw + 1.4)) + tilt_vec * 0.25 + Vector((0, 0, 18.0))
            g.tube([caisson, waist, p_top], [3.0, 2.2, 1.35], 8, "MAT_Steel")
            g.beveled_box(Vector((caisson.x, caisson.y, SEA_LEVEL + 0.7)), (3.8, 4.4, 1.4), "MAT_Concrete", bevel=0.35)
        g.tube([base - right * (hw + 2.0) + Vector((0, 0, 18.0)), base + right * (hw + 2.0) + Vector((0, 0, 18.0))], 1.15, 6, "MAT_Steel")
        g.sphere(p_top + Vector((0, 0, 0.7)), 1.4, 1.4, 1.6, "MAT_CyanAccent", segs=8, rings=5)

        for c_off in (-8, -6, -4, -2, 2, 4, 6, 8):
            ci = max(0, min(segs, idx + c_off))
            frac = abs(c_off) / 8.0
            sgn = -1.0 if c_off < 0 else 1.0
            waist = base + right * (sgn * (hw + 1.4)) + tilt_vec * 0.25 + Vector((0, 0, 18.0))
            t_leg = 0.24 + 0.70 * frac
            anchor_tower = waist.lerp(p_top, t_leg)
            anchor_deck = pts_c[ci] + right * (sgn * (hw - 0.6)) + Vector((0, 0, 0.9))
            g.tube([anchor_deck, anchor_tower], 0.22, 4, "MAT_Cable")

    # Modern electric sedans cruising both bridge lanes for authentic architectural scale
    car_mats = ("MAT_CarWhite", "MAT_CarSilver", "MAT_CarSlate", "MAT_CarNavy")
    for ci, (t_pos, lane_sgn) in enumerate((
        (0.14, 1.0), (0.26, 1.0), (0.41, 1.0), (0.56, 1.0), (0.72, 1.0),
        (0.20, -1.0), (0.37, -1.0), (0.51, -1.0), (0.68, -1.0),
    )):
        idx_f = t_pos * segs
        i0 = min(segs - 1, int(idx_f))
        frac = idx_f - i0
        cp = pts_c[i0].lerp(pts_c[i0 + 1], frac)
        rh = r_vecs[i0]
        fv = f_vecs[i0] * (1.0 if lane_sgn > 0 else -1.0)
        _add_modern_car(g, cp + rh * (lane_sgn * 3.85), math.atan2(fv.y, fv.x), car_mats[ci % len(car_mats)])


def _add_coastal_mountain_ridge(
    g: pk.PbrGeo,
    cx: float,
    cy: float,
    rx: float,
    ry: float,
    h: float,
    seed: float,
    *,
    is_coastal: bool = True,
    segs: int = 28,
) -> None:
    """Asymmetric multi-peaked subtropical coastal mountain ridge (replaces round gumdrops!)."""
    if is_coastal:
        f_in, f_out = [], []
        for s in range(segs):
            a = 2.0 * math.pi * s / segs
            wob = 1.0 + 0.24 * math.sin(a * 3.0 + seed) + 0.14 * math.cos(a * 5.0 - seed * 1.3) + 0.08 * math.sin(a * 2.0 + seed * 0.6)
            f_in.append((cx + math.cos(a) * rx * 1.02 * wob, cy + math.sin(a) * ry * 1.02 * wob, SEA_LEVEL + 0.12))
            f_out.append((cx + math.cos(a) * rx * 1.15 * wob, cy + math.sin(a) * ry * 1.15 * wob, SEA_LEVEL + 0.04))
        for s in range(segs):
            s2 = (s + 1) % segs
            g.quad(f_in[s], f_out[s], f_out[s2], f_in[s2], "MAT_Foam")

    rings = []
    # Offset ridge crest subtly off-center for dramatic asymmetric mountain silhouettes
    crest_ox = math.cos(seed * 1.7) * rx * 0.14
    crest_oy = math.sin(seed * 1.3) * ry * 0.12
    profile = (
        (1.12, -2.0),
        (1.00, SEA_LEVEL + 0.35),
        (0.86, h * 0.22),
        (0.68, h * 0.45),
        (0.46, h * 0.71),
        (0.24, h * 0.92),
        (0.07, h * 1.03),
    )
    for li, (sc, z) in enumerate(profile):
        blend_c = max(0.0, 1.0 - sc)
        row = []
        for s in range(segs):
            a = 2.0 * math.pi * s / segs
            wob = 1.0 + 0.24 * math.sin(a * 3.0 + seed) + 0.14 * math.cos(a * 5.0 - seed * 1.3) + 0.08 * math.sin(a * 2.0 + seed * 0.6)
            # Multi-octave ridgeline gullies & secondary saddles along slopes
            gully = (
                0.22 * (0.5 - 0.5 * math.sin(a * 2.0 + seed * 0.9))
                + 0.16 * (0.5 - 0.5 * math.cos(a * 3.0 - seed * 1.1))
                + 0.10 * (0.5 - 0.5 * math.sin(a * 5.0 + seed * 0.4))
            )
            ridge = 1.0 - gully * (1.0 if 1 <= li <= 4 else (0.55 if li == 5 else 0.25))
            px = cx + crest_ox * blend_c + math.cos(a) * rx * sc * wob
            py = cy + crest_oy * blend_c + math.sin(a) * ry * sc * wob
            row.append((px, py, z * ridge if li > 0 else z))
        rings.append(row)
    mats_band = (
        ["MAT_Sand", "MAT_CliffRock", "MAT_HillForest", "MAT_HillForest", "MAT_HillForest", "MAT_HillForest"]
        if is_coastal
        else ["MAT_HillForest"] * 6
    )
    g.loft_rings(rings, "MAT_HillForest", mats_per_band=mats_band, cap_end=True, uv_scale=0.015)


def _add_start_arch_szbay(g: pk.PbrGeo, st: dict) -> None:
    """Sculpted aerodynamic coastal twin-wing race gantry (replaces plain white blocks)."""
    hw = st["road_width"] * 0.5 + st["shoulder_width"] + 2.45
    rh = ft._flat_right(st)
    tf = ft._flat_tangent(st)
    p = st["pos_b"]
    rz = ft._face_dir(tf.x, tf.y)
    for side in (-1.0, 1.0):
        base = p + rh * (side * hw)
        # Sleek tapered A-frame curved steel wing pylons
        foot_f = base + tf * 1.85 + Vector((0, 0, -0.5))
        foot_b = base - tf * 1.85 + Vector((0, 0, -0.5))
        top_in = base - rh * (side * 0.55) + Vector((0, 0, 10.6))
        g.tube([foot_f, base + tf * 0.65 + Vector((0, 0, 5.2)), top_in], [0.68, 0.52, 0.42], 7, "MAT_Steel")
        g.tube([foot_b, base - tf * 0.65 + Vector((0, 0, 5.2)), top_in], [0.68, 0.52, 0.42], 7, "MAT_Steel")
        # Concrete plinth collar & sweeping cyan speed blade
        g.beveled_box(base + Vector((0, 0, 0.25)), (1.15, 2.35, 0.85), "MAT_Concrete", bevel=0.14, rot_z=rz)
        g.tube([base - rh * (side * 0.5) + Vector((0, 0, 1.2)), top_in - rh * (side * 0.28) - Vector((0, 0, 0.6))], [0.22, 0.14], 6, "MAT_CyanAccent")
        # Sleek flagpole finial
        g.tube([top_in, top_in + Vector((0, 0, 3.2))], [0.14, 0.05], 6, "MAT_Steel")
        g.sphere(top_in + Vector((0, 0, 3.45)), 0.28, 0.28, 0.28, "MAT_GoldAccent", segs=7, rings=5)

    # Overhead curved spoiler banner beam
    half_h = 2.05
    th = 0.52
    z_mid = 8.05
    L = p + rh * (-(hw - 0.35))
    R = p + rh * (hw - 0.35)
    g.beveled_box(p + Vector((0, 0, z_mid)), (hw - 0.5, th * 0.82, half_h + 0.16), "MAT_Steel", bevel=0.12, rot_z=rz)
    # Front (+tf) & Back (-tf) banner faces read left-to-right cleanly on BOTH sides
    g.quad(
        R + Vector((0, 0, z_mid - half_h)) + tf * th,
        L + Vector((0, 0, z_mid - half_h)) + tf * th,
        L + Vector((0, 0, z_mid + half_h)) + tf * th,
        R + Vector((0, 0, z_mid + half_h)) + tf * th,
        "MAT_StartBanner",
        [(0, 0), (1, 0), (1, 1), (0, 1)],
    )
    g.quad(
        L + Vector((0, 0, z_mid - half_h)) - tf * th,
        R + Vector((0, 0, z_mid - half_h)) - tf * th,
        R + Vector((0, 0, z_mid + half_h)) - tf * th,
        L + Vector((0, 0, z_mid + half_h)) - tf * th,
        "MAT_StartBanner",
        [(0, 0), (1, 0), (1, 1), (0, 1)],
    )
    # Sculpted curved wing canopy sweeping above the gantry beam
    arch_pts = []
    for k in range(13):
        u = -1.0 + 2.0 * k / 12.0
        arch_pts.append(p + rh * (u * (hw + 0.6)) + Vector((0, 0, z_mid + half_h + 0.55 + (1.0 - u * u) * 1.45)))
    g.tube(arch_pts, 0.28, 7, "MAT_Steel")
    g.tube([L + Vector((0, 0, z_mid + half_h + 0.24)), R + Vector((0, 0, z_mid + half_h + 0.24))], 0.18, 7, "MAT_GoldAccent")
    g.tube([L + Vector((0, 0, z_mid - half_h - 0.22)), R + Vector((0, 0, z_mid - half_h - 0.22))], 0.18, 7, "MAT_CyanAccent")

    # Crisp checkered finish stripe painted flush on road
    for col_i in range(10):
        d0 = -st["road_width"] * 0.5 + (st["road_width"] * col_i / 10.0)
        d1 = -st["road_width"] * 0.5 + (st["road_width"] * (col_i + 1) / 10.0)
        for row_i in range(2):
            f0 = (row_i - 1) * 1.1
            f1 = f0 + 1.1
            m = "MAT_LineWhite" if (col_i + row_i) % 2 == 0 else "MAT_CyanAccent"
            p0 = ft._pt(st, d0, 0.045) + st["tangent_b"] * f0
            p1 = ft._pt(st, d1, 0.045) + st["tangent_b"] * f0
            p2 = ft._pt(st, d1, 0.045) + st["tangent_b"] * f1
            p3 = ft._pt(st, d0, 0.045) + st["tangent_b"] * f1
            g.quad(p0, p1, p2, p3, m)


def _add_billboard_panel(g: pk.PbrGeo, pos: Vector, yaw: float, scale: float = 1.0) -> None:
    """16:9 widescreen cycling festival billboard matching exact artwork aspect ratio."""
    ca, sa = math.cos(yaw), math.sin(yaw)
    rh = Vector((ca, sa, 0.0))
    fw = Vector((-sa, ca, 0.0))
    hw = 5.6 * scale
    hh = 3.15 * scale  # exact 16:9 aspect ratio -> zero distortion or cropping!
    zc = pos.z + 6.9 * scale
    for sgn in (-0.65, 0.65):
        bp = pos + rh * (sgn * hw)
        g.tube([Vector((bp.x, bp.y, pos.z - 0.8)), Vector((bp.x, bp.y, zc - hh))], 0.24 * scale, 6, "MAT_Anthracite")
        g.beveled_box(Vector((bp.x, bp.y, pos.z + 0.18)), (0.55 * scale, 0.55 * scale, 0.22), "MAT_Concrete", bevel=0.06, rot_z=yaw)
    g.beveled_box(Vector((pos.x, pos.y, zc)), (hw + 0.34, 0.24, hh + 0.34), "MAT_Anthracite", bevel=0.08, rot_z=yaw)
    g.beveled_box(Vector((pos.x, pos.y, zc + hh + 0.38)), (hw + 0.38, 0.28, 0.12), "MAT_CyanAccent", bevel=0.04, rot_z=yaw)
    center = Vector((pos.x, pos.y, zc))
    g.quad(
        center + rh * hw - Vector((0, 0, hh)) + fw * 0.27,
        center - rh * hw - Vector((0, 0, hh)) + fw * 0.27,
        center - rh * hw + Vector((0, 0, hh)) + fw * 0.27,
        center + rh * hw + Vector((0, 0, hh)) + fw * 0.27,
        "MAT_BillboardBay",
        [(0, 0), (1, 0), (1, 1), (0, 1)],
    )
    g.quad(
        center - rh * hw - Vector((0, 0, hh)) - fw * 0.27,
        center + rh * hw - Vector((0, 0, hh)) - fw * 0.27,
        center + rh * hw + Vector((0, 0, hh)) - fw * 0.27,
        center - rh * hw + Vector((0, 0, hh)) - fw * 0.27,
        "MAT_BillboardBay",
        [(0, 0), (1, 0), (1, 1), (0, 1)],
    )


def _add_houhai_tower(
    g: pk.PbrGeo,
    fp: list[tuple[float, float]],
    base_z: float,
    h_world: float,
    kind: str,
    idx: int,
) -> None:
    """Detailed OSM-footprint Houhai CBD skyscraper with lobby podium, crisp mullion UVs,
    mechanical bands, and varied architectural roof crowns (zero naked boxes on grass!)."""
    bcx, bcy = _centroid(fp)
    if kind == "residential":
        side_mat = "MAT_Residential"
        u_sc, v_sc = 0.046, 0.042
    elif kind == "supertall":
        side_mat = ("MAT_GlassSilver", "MAT_GlassBlue")[idx % 2]
        u_sc, v_sc = 0.030, 0.025
    else:
        side_mat = ("MAT_GlassTeal", "MAT_GlassBlue", "MAT_GlassSilver")[idx % 3]
        u_sc, v_sc = 0.036, 0.030

    # Ground-floor architectural lobby podium skirt w/ subtle warm lit glass band (grounds tower!)
    pod_h = min(8.2, max(4.6, h_world * 0.14))
    pod_fp = [(bcx + (p[0] - bcx) * 1.12, bcy + (p[1] - bcy) * 1.12) for p in fp]
    _extrude_footprint(g, pod_fp, base_z - 0.5, base_z + pod_h, "MAT_Steel", "MAT_CityGround", u_scale=0.05, v_scale=0.08)
    lobby_fp = [(bcx + (p[0] - bcx) * 1.132, bcy + (p[1] - bcy) * 1.132) for p in fp]
    _extrude_footprint(g, lobby_fp, base_z + 0.35, base_z + pod_h * 0.62, "MAT_WarmLobby" if idx % 3 == 0 else "MAT_DarkGlass", "MAT_Concrete", u_scale=0.06, v_scale=0.08)
    # Recessed lobby canopy trim
    cap_fp = [(bcx + (p[0] - bcx) * 1.15, bcy + (p[1] - bcy) * 1.15) for p in fp]
    _extrude_footprint(g, cap_fp, base_z + pod_h - 0.5, base_z + pod_h + 0.35, "MAT_Anthracite", "MAT_Concrete", u_scale=0.05, v_scale=0.08)

    # Main glazed curtain-wall shaft with fine realistic floor rhythm
    _extrude_footprint(g, fp, base_z + pod_h, base_z + h_world, side_mat, "MAT_Concrete", u_scale=u_sc, v_scale=v_sc)

    # Cornice parapet & subtle varied architectural crowns
    crown_style = idx % 4
    if h_world >= 26.0:
        parapet_fp = [(bcx + (p[0] - bcx) * 1.03, bcy + (p[1] - bcy) * 1.03) for p in fp]
        _extrude_footprint(g, parapet_fp, base_z + h_world - 0.4, base_z + h_world + 1.1, "MAT_Steel", "MAT_Concrete", u_scale=0.05, v_scale=0.08)
    if h_world >= 38.0:
        crown_scale = 0.72 if crown_style in (0, 2) else 0.58
        crown_fp = [(bcx + (p[0] - bcx) * crown_scale, bcy + (p[1] - bcy) * crown_scale) for p in fp]
        crown_h = min(13.0, h_world * (0.14 if crown_style == 0 else 0.10))
        crown_mat = "MAT_GlassSilver" if crown_style == 1 else ("MAT_Steel" if crown_style == 2 else side_mat)
        _extrude_footprint(
            g, crown_fp, base_z + h_world + 1.0, base_z + h_world + crown_h,
            crown_mat, "MAT_CyanAccent" if kind == "supertall" else "MAT_Concrete",
            u_scale=u_sc * 1.1, v_scale=v_sc * 1.1,
        )
        if crown_style == 0 and kind in ("supertall", "highrise"):
            # Twin rooftop architectural crown fins / mast
            g.tube(
                [Vector((bcx, bcy, base_z + h_world + crown_h)), Vector((bcx, bcy, base_z + h_world + crown_h + (10.5 if kind == "supertall" else 6.0)))],
                [0.42, 0.08], 5, "MAT_Steel",
            )
        elif crown_style == 3:
            # Subtle glowing sky-deck beacon collar
            ring_fp = [(bcx + (p[0] - bcx) * (crown_scale + 0.04), bcy + (p[1] - bcy) * (crown_scale + 0.04)) for p in fp]
            _extrude_footprint(g, ring_fp, base_z + h_world + crown_h - 0.8, base_z + h_world + crown_h + 0.3, "MAT_CyanAccent", "MAT_Concrete")


# ---------------------------------------------------------------------------
# Build full scene
# ---------------------------------------------------------------------------


def _build_track() -> dict:
    osm = _load_osm()
    scene = gray.reset_scene()
    scene["display_name"] = DISPLAY_NAME
    scene.render.fps = 30
    c_spline = gray.new_collection(scene, "TRACK_SPLINE")
    c_visual = gray.new_collection(scene, "TRACK_VISUAL")
    c_inst = gray.new_collection(scene, "TRACK_INSTANCES")
    c_trig = gray.new_collection(scene, "TRACK_TRIGGERS")

    curve_obj = _make_szbay_curve(c_spline)
    trk = _sample_szbay_track(curve_obj)
    mats = _szbay_materials()
    g = pk.PbrGeo()
    track_poly_xy = [(st["pos_b"].x, st["pos_b"].y) for st in trk.stations]

    # 1. Roadway + Shenzhen Bay coral-red greenway + zone-aware coastal railings/boardwalks!
    ft._add_strip(
        g, trk,
        lambda st: ft._pt(st, -st["road_width"] * 0.5, 0.0),
        lambda st: ft._pt(st, st["road_width"] * 0.5, 0.0),
        "MAT_Road", u_scale=0.14, v_scale=0.14,
    )
    for sd in (-1.0, 1.0):
        ft._add_strip(
            g, trk,
            lambda st, sd=sd: ft._pt(st, sd * (st["road_width"] * 0.5 - 0.36), 0.038),
            lambda st, sd=sd: ft._pt(st, sd * (st["road_width"] * 0.5 - 0.14), 0.038),
            "MAT_LineWhite", u_scale=0.2, v_scale=0.2,
        )
    for i in range(0, len(trk.stations), 4):
        st0 = trk.stations[i]
        st1 = trk.stations[(i + 2) % len(trk.stations)]
        g.quad(ft._pt(st0, -0.11, 0.038), ft._pt(st0, 0.11, 0.038), ft._pt(st1, 0.11, 0.038), ft._pt(st1, -0.11, 0.038), "MAT_LineWhite")

    # Zone classification per station so the track evolves realistically around the loop!
    s_bw_start, s_bw_end = trk.s_ctrl(11.4), trk.s_ctrl(15.8)
    s_cbd_start, s_cbd_end = trk.s_ctrl(6.2), trk.s_ctrl(11.0)

    def _in_range(s: float, a: float, b: float) -> bool:
        return (a <= s <= b) if a <= b else (s >= a or s <= b)

    for sd in (-1.0, 1.0):
        ft._add_strip(
            g, trk,
            lambda st, sd=sd: ft._pt(st, sd * st["road_width"] * 0.5, 0.015),
            lambda st, sd=sd: ft._pt(st, sd * (st["road_width"] * 0.5 + 0.55), 0.025),
            "MAT_CurbCyan",
            mat_fn=lambda i, _st: "MAT_CurbCyan" if (i // 2) % 2 == 0 else "MAT_CurbCream",
            u_scale=0.25, v_scale=0.25,
            flip=(sd < 0),
        )
        # Coral-red greenway on waterfront/park, warm timber boardwalk along south bay overlook,
        # sleek pale granite plaza sidewalk along Houhai CBD!
        ft._add_strip(
            g, trk,
            lambda st, sd=sd: ft._pt(st, sd * (st["road_width"] * 0.5 + 0.55), 0.010),
            lambda st, sd=sd: ft._pt(st, sd * (st["road_width"] * 0.5 + st["shoulder_width"] + 1.05), -0.02),
            "MAT_Promenade",
            mat_fn=lambda _i, st, sd=sd: (
                "MAT_Wood" if (sd > 0 and _in_range(st["s"], s_bw_start, s_bw_end))
                else ("MAT_CityGround" if (sd > 0 and _in_range(st["s"], s_cbd_start, s_cbd_end))
                      else "MAT_Promenade")
            ),
            u_scale=0.14, v_scale=0.14,
            flip=(sd < 0),
        )
        # Structural concrete seawall coping & embankment apron down into sea/park
        ft._add_strip(
            g, trk,
            lambda st, sd=sd: ft._pt(st, sd * (st["road_width"] * 0.5 + st["shoulder_width"] + 1.05), -0.02),
            lambda st, sd=sd: Vector((
                ft._pt(st, sd * (st["road_width"] * 0.5 + st["shoulder_width"] + 2.05), 0.0).x,
                ft._pt(st, sd * (st["road_width"] * 0.5 + st["shoulder_width"] + 2.05), 0.0).y,
                SEA_LEVEL - 1.6,
            )),
            "MAT_Concrete",
            u_scale=0.10, v_scale=0.10,
            flip=(sd < 0),
        )

    # Subtle painted zebra crosswalks at key waterfront/plaza intersections
    for k_cw in (0.34, 4.70, 8.05):
        st = trk.at_ctrl(k_cw)
        tf = ft._flat_tangent(st)
        hw_r = st["road_width"] * 0.5 - 0.75
        n_bars = 8
        for bi in range(n_bars):
            d0 = -hw_r + (2.0 * hw_r) * (bi / n_bars) + 0.16
            d1 = -hw_r + (2.0 * hw_r) * ((bi + 1) / n_bars) - 0.16
            g.quad(
                ft._pt(st, d0, 0.042) - tf * 1.45,
                ft._pt(st, d1, 0.042) - tf * 1.45,
                ft._pt(st, d1, 0.042) + tf * 1.45,
                ft._pt(st, d0, 0.042) + tf * 1.45,
                "MAT_LineWhite",
            )

    # Sleek Shenzhen Bay brushed-stainless stanchions, tension cables & teak/steel top rail
    for i in range(0, len(trk.stations), 3):
        st = trk.stations[i]
        st_n = trk.stations[(i + 3) % len(trk.stations)]
        rh, rh_n = ft._flat_right(st), ft._flat_right(st_n)
        for sd in (-1.0, 1.0):
            d_rail = sd * (st["road_width"] * 0.5 + st["shoulder_width"] + 0.86)
            d_rail_n = sd * (st_n["road_width"] * 0.5 + st_n["shoulder_width"] + 0.86)
            p0 = st["pos_b"] + rh * d_rail
            p1 = st_n["pos_b"] + rh_n * d_rail_n
            is_bw = sd > 0 and _in_range(st["s"], s_bw_start, s_bw_end)
            top_h = 0.96 if is_bw else 0.90
            rail_mat = "MAT_Wood" if is_bw else "MAT_Steel"
            g.tube([p0 + Vector((0, 0, top_h)), p1 + Vector((0, 0, top_h))], 0.055, 4, rail_mat)
            if i % 6 == 0:
                g.tube([p0 + Vector((0, 0, 0.36)), p1 + Vector((0, 0, 0.36))], 0.024, 3, "MAT_Steel")
                g.tube([p0 + Vector((0, 0, 0.62)), p1 + Vector((0, 0, 0.62))], 0.024, 3, "MAT_Steel")
            _box(g, p0 + Vector((0, 0, top_h * 0.5)), (0.048, 0.048, top_h * 0.5), "MAT_Anthracite")

    # 2. Vast sparkling Shenzhen Bay water surface (`MAT_Water_ShenzhenBay` -> GLSL shader)
    R_SEA = 1400.0
    segs_sea = 64
    c_sea = g.vert((80.0, -80.0, SEA_LEVEL))
    ring = [
        g.vert((80.0 + math.cos(2 * math.pi * i / segs_sea) * R_SEA, -80.0 + math.sin(2 * math.pi * i / segs_sea) * R_SEA, SEA_LEVEL))
        for i in range(segs_sea)
    ]
    for i in range(segs_sea):
        g.face((c_sea, ring[i], ring[(i + 1) % segs_sea]), "MAT_Water", [(0.5, 0.5), (0, 0), (1, 0)])

    # 3. Organic curving Nanshan peninsula coastline (ZERO rectangular sea corners!)
    south_east_coast = []
    for k in (11.0, 11.6, 12.2, 12.8, 13.4, 14.0, 14.6, 15.2, 15.8, 16.4, 0.0, 0.6, 1.2, 1.8, 2.4, 3.0, 3.6):
        st = trk.at_ctrl(k)
        rh = ft._flat_right(st)
        extra = 8.4 if (11.0 <= k <= 14.8) else 6.8
        south_east_coast.append((st["pos_b"].x + rh.x * extra, st["pos_b"].y + rh.y * extra))
    nanshan_poly = [
        (-880.0, -480.0),
        (-710.0, -395.0),
        (-520.0, -330.0),
        (-340.0, -282.0),
        (-242.0, -264.0),
        (-216.0, -242.0),
        *south_east_coast,
        (192.0, 224.0),
        (252.0, 286.0),
        (338.0, 355.0),
        (465.0, 418.0),
        (615.0, 462.0),
        (780.0, 560.0),
        (860.0, 920.0),
        (-880.0, 920.0),
    ]
    _add_flat_polygon_fan(g, nanshan_poly, SEA_LEVEL + 1.44, "MAT_Grass", uv_scale=0.022)

    # Lush coastal banyan & mangrove belt grounding the Dongbin bridge abutment & organic NE bay curve
    for tx, ty, sc in (
        (-252.0, -238.0, 1.35), (-228.0, -222.0, 1.25), (-205.0, -234.0, 1.20), (-268.0, -252.0, 1.40),
        (198.0, 242.0, 1.30), (222.0, 268.0, 1.45), (248.0, 294.0, 1.35), (282.0, 322.0, 1.50),
        (318.0, 348.0, 1.42), (358.0, 372.0, 1.55), (402.0, 396.0, 1.48), (448.0, 418.0, 1.50),
    ):
        _add_shade_tree(g, Vector((tx, ty, SEA_LEVEL + 1.46)), scale=sc, seed=int(abs(tx * 0.7 + ty)))
    for mx, my, ms in (
        (182.0, 218.0, 1.35), (210.0, 250.0, 1.40), (236.0, 278.0, 1.45),
        (268.0, 308.0, 1.50), (305.0, 336.0, 1.50), (344.0, 360.0, 1.55),
    ):
        _add_mangrove_cluster(g, Vector((mx, my, SEA_LEVEL + 1.42)), scale=ms, with_flowers=True)

    # Granite concrete seawall drop + white coastal surf foam ribbon along the south/east coast!
    coast_edge_pts = [(-340.0, -282.0), (-242.0, -264.0), (-216.0, -242.0), *south_east_coast, (192.0, 224.0), (252.0, 286.0), (338.0, 355.0), (465.0, 418.0)]
    for i in range(len(coast_edge_pts) - 1):
        a, b = coast_edge_pts[i], coast_edge_pts[i + 1]
        dx, dy = b[0] - a[0], b[1] - a[1]
        ln = math.hypot(dx, dy)
        if ln < 1e-3:
            continue
        nx, ny = dy / ln, -dx / ln  # outward toward sea (east/south)
        g.quad(
            Vector((a[0], a[1], SEA_LEVEL - 1.2)),
            Vector((b[0], b[1], SEA_LEVEL - 1.2)),
            Vector((b[0], b[1], SEA_LEVEL + 1.45)),
            Vector((a[0], a[1], SEA_LEVEL + 1.45)),
            "MAT_Concrete",
            [(0, 0), (ln * 0.08, 0), (ln * 0.08, 0.4), (0, 0.4)],
        )
        # Soft bright surf collar kissing the seawall toe
        g.quad(
            Vector((a[0] + nx * 0.5, a[1] + ny * 0.5, SEA_LEVEL + 0.09)),
            Vector((b[0] + nx * 0.5, b[1] + ny * 0.5, SEA_LEVEL + 0.09)),
            Vector((b[0] + nx * 4.5, b[1] + ny * 4.5, SEA_LEVEL + 0.04)),
            Vector((a[0] + nx * 4.5, a[1] + ny * 4.5, SEA_LEVEL + 0.04)),
            "MAT_Foam",
        )

    # 4. Real Houhai CBD Urban Granite Ground District (including NE towers behind Spring Cocoon!)
    cbd_poly_west = [
        (-740.0, -340.0),
        (-255.0, -248.0),
        (-196.0, -180.0),
        (-192.0, 20.0),
        (-152.0, 95.0),
        (-112.0, 185.0),
        (-145.0, 315.0),
        (-520.0, 440.0),
        (-740.0, 380.0),
    ]
    _add_flat_polygon_fan(g, cbd_poly_west, SEA_LEVEL + 1.54, "MAT_CityGround", uv_scale=0.036)
    cbd_poly_ne = [
        (-145.0, 225.0),
        (165.0, 225.0),
        (238.0, 294.0),
        (320.0, 368.0),
        (345.0, 465.0),
        (-160.0, 465.0),
    ]
    _add_flat_polygon_fan(g, cbd_poly_ne, SEA_LEVEL + 1.50, "MAT_CityGround", uv_scale=0.036)

    # Lay REAL OSM avenues across Houhai CBD strictly inside the paved mainland polygons!
    car_mats = ("MAT_CarWhite", "MAT_CarSilver", "MAT_CarSlate", "MAT_CarNavy")
    ave_car_idx = 0
    for road_name, width in (("科苑南路", 11.0), ("海德三道", 10.0), ("登良路", 8.5), ("东滨路", 10.0)):
        for seg in osm["roads"].get(road_name, []):
            pts_w = [_to_world_xy(p) for p in seg]
            pts_clipped = [
                p for p in pts_w
                if _point_in_poly(p[0], p[1], cbd_poly_west) or _point_in_poly(p[0], p[1], cbd_poly_ne)
            ]
            if len(pts_clipped) >= 2:
                _add_ribbon_road(g, pts_clipped, width, SEA_LEVEL + 1.60, "MAT_Road", "MAT_Concrete", track_poly_xy)
                # Populate sparse electric sedans along Houhai CBD avenues clear of race track
                for si in range(len(pts_clipped) - 1):
                    pa, pb = pts_clipped[si], pts_clipped[si + 1]
                    ln_s = math.hypot(pb[0] - pa[0], pb[1] - pa[1])
                    if ln_s < 28.0 or ave_car_idx >= 8:
                        continue
                    mx, my = (pa[0] + pb[0]) * 0.5, (pa[1] + pb[1]) * 0.5
                    if _dist_to_polyline(mx, my, track_poly_xy, closed=True) > 22.0:
                        yaw_c = math.atan2(pb[1] - pa[1], pb[0] - pa[0])
                        _add_modern_car(g, Vector((mx, my, SEA_LEVEL + 1.66)), yaw_c, car_mats[ave_car_idx % len(car_mats)])
                        ave_car_idx += 1

    # 5. Inner Talent Park meadow + SILKY-SMOOTH real OSM inner lake + lakeside promenade!
    inner_park = []
    for st in trk.stations[::4]:
        rh = ft._flat_right(st)
        d_in = -(st["road_width"] * 0.5 + st["shoulder_width"] + 0.5)
        inner_park.append((st["pos_b"].x + rh.x * d_in, st["pos_b"].y + rh.y * d_in))
    _add_flat_polygon_fan(g, inner_park, SEA_LEVEL + 1.72, "MAT_Grass", uv_scale=0.030)

    # Unified gentle inward offset + Chaikin smoothing -> ZERO jagged spikes!
    raw_lake = [_to_world_xy(p) for p in osm["innerLake"]]
    raw_lake = _resample_closed_poly(_clean_ccw_poly(raw_lake), 64)
    lcx, lcy = _centroid(raw_lake)
    pulled = []
    for px, py in raw_lake:
        cur_x, cur_y = px, py
        # Pull gently toward centroid if too close to track (keeps start plaza & gantry on solid lawn!)
        while _dist_to_polyline(cur_x, cur_y, track_poly_xy, closed=True) < 26.0:
            cur_x += (lcx - cur_x) * 0.08
            cur_y += (lcy - cur_y) * 0.08
        pulled.append((cur_x, cur_y))
    safe_lake = _chaikin_smooth_closed(pulled, iterations=2)
    # Final mild safety clamp if Chaikin barely brushed a bend
    safe_lake = [
        (
            p[0] + (lcx - p[0]) * 0.04 if _dist_to_polyline(p[0], p[1], track_poly_xy, closed=True) < 23.0 else p[0],
            p[1] + (lcy - p[1]) * 0.04 if _dist_to_polyline(p[0], p[1], track_poly_xy, closed=True) < 23.0 else p[1],
        )
        for p in safe_lake
    ]
    _add_flat_polygon_fan(g, safe_lake, SEA_LEVEL + 1.88, "MAT_Lake", uv_scale=0.02)
    _add_polygon_promenade_rim(g, safe_lake, SEA_LEVEL + 1.70, SEA_LEVEL + 2.08, 2.8, "MAT_CityGround", "MAT_Concrete")

    # Starlight Bridge cleanly spanning shore-to-shore across the eastern lake neck!
    if "starlight_bridge" in osm["landmarks"]:
        # Real bearing aligns with eastern lobe of Talent Park inner lake
        p_north = (74.5, -16.0)
        p_south = (60.0, -104.0)
        _add_starlight_bridge(g, p_north, p_south)

    # Talent Park Pavilion perched on a real stone peninsula linked by timber jetty to east shore!
    _add_talent_pavilion_on_peninsula(g, (98.0, -32.0), (83.0, -40.0))

    # Scenic tiny wetland mangrove islets inside SW/NW pockets of inner lake (clear of podium!)
    for ix, iy, ir in ((-96.0, -108.0, 7.5), (-56.0, 12.0, 6.2)):
        islet_pts = [
            (ix + math.cos(2 * math.pi * k / 12) * ir * (0.9 + 0.16 * math.sin(k * 2.1)),
             iy + math.sin(2 * math.pi * k / 12) * ir * (0.85 + 0.16 * math.cos(k * 1.7)))
            for k in range(12)
        ]
        _add_flat_polygon_fan(g, islet_pts, SEA_LEVEL + 2.05, "MAT_Grass", uv_scale=0.08)
        _add_polygon_promenade_rim(g, islet_pts, SEA_LEVEL + 1.82, SEA_LEVEL + 2.08, 0.8, "MAT_Sand", "MAT_CliffRock")
        _add_mangrove_cluster(g, Vector((ix, iy, SEA_LEVEL + 2.02)), scale=1.35, with_flowers=True)

    # Lush lakeside subtropical banyan/ficus trees & bougainvillea along Talent Park promenade!
    for fi in range(0, len(safe_lake), 6):
        px, py = safe_lake[fi]
        dx, dy = px - lcx, py - lcy
        ln = math.hypot(dx, dy) or 1.0
        bx, by = px + dx / ln * 6.5, py + dy / ln * 6.5
        if _dist_to_polyline(bx, by, track_poly_xy, closed=True) > 15.5:
            if fi % 12 == 0:
                _add_shade_tree(g, Vector((bx, by, SEA_LEVEL + 1.72)), scale=1.08 + (fi % 3) * 0.14, seed=fi)
            else:
                _add_mangrove_cluster(g, Vector((bx, by, SEA_LEVEL + 1.72)), scale=0.98, with_flowers=(fi % 12 == 6))

    # Winding Talent Park light-granite jogging footpaths breaking up wide green lawn stretches
    outer_park_ring = []
    for fi in range(0, len(safe_lake), 4):
        px, py = safe_lake[fi]
        dx, dy = px - lcx, py - lcy
        ln = math.hypot(dx, dy) or 1.0
        fx, fy = px + dx / ln * 11.5, py + dy / ln * 11.5
        if _point_in_poly(fx, fy, inner_park) and _dist_to_polyline(fx, fy, track_poly_xy, closed=True) > 13.5:
            outer_park_ring.append((fx, fy))
    if len(outer_park_ring) >= 6:
        _add_park_footpath(g, outer_park_ring + [outer_park_ring[0]], 2.6, SEA_LEVEL + 1.77, "MAT_CityGround")

    # 6. Hero Landmarks at real OSM bearings with generous breathable plazas!
    chunsun_pos = (-132.0, 128.0)  # pulled back cleanly NW so colonnade plaza never clips track!
    _add_spring_bamboo(g, chunsun_pos[0], chunsun_pos[1], SEA_LEVEL + 1.54, _scale_height(392.5))

    cocoon_pos = (2.0, 240.0)      # real OSM setback north of track -> grand waterfront plaza!
    pool_pos = (-54.0, 244.0)      # swimming hall wing (`spring_cocoon_pool`)!
    _add_spring_cocoon(g, cocoon_pos[0], cocoon_pos[1], SEA_LEVEL + 1.54, pool_pos[0], pool_pos[1])

    # Lush banyan grove + bougainvillea planter beds framing Sports Center & Spring Bamboo plazas
    for tx, ty, sc in (
        (-42.0, 206.0, 1.15), (-18.0, 206.0, 1.05), (26.0, 206.0, 1.15), (46.0, 206.0, 1.0),
        (-102.0, 152.0, 1.1), (-118.0, 96.0, 1.15), (-156.0, 96.0, 1.25), (-164.0, 146.0, 1.2),
    ):
        _add_shade_tree(g, Vector((tx, ty, SEA_LEVEL + 1.56)), scale=sc, seed=int(abs(tx + ty)), with_pit=True)
    for bx, by, ln_b, yaw_b in (
        (-30.0, 202.0, 14.0, 0.0), (12.0, 202.0, 18.0, 0.0), (38.0, 204.0, 12.0, -0.06),
        (-108.0, 118.0, 11.0, 1.38), (-112.0, 142.0, 11.0, 1.22),
    ):
        _add_bougainvillea_bed(g, Vector((bx, by, SEA_LEVEL + 1.56)), ln_b, 2.2, yaw_b)

    # Sweeping Shenzhen Bay Highway Bridge curving visibly across the south/east open bay!
    _add_shenzhen_bay_bridge(g)

    # 7. Real OSM Houhai CBD skyline (103 filtered real footprints, podiums + varied crowns + street trees!)
    bldg_count = 0
    for idx, b in enumerate(osm["buildings"]):
        fp = [_to_world_xy(p) for p in b["footprint"]]
        bcx, bcy = _centroid(fp)
        if _dist_to_polyline(bcx, bcy, track_poly_xy, closed=True) < 28.0:
            continue
        if any(_dist_to_polyline(p[0], p[1], track_poly_xy, closed=True) < 18.0 for p in fp):
            continue
        if _point_in_poly(bcx, bcy, inner_park):
            continue
        if math.hypot(bcx - chunsun_pos[0], bcy - chunsun_pos[1]) < 36.0:
            continue
        if math.hypot(bcx - cocoon_pos[0], bcy - cocoon_pos[1]) < 62.0:
            continue
        if math.hypot(bcx - pool_pos[0], bcy - pool_pos[1]) < 36.0:
            continue
        if bcx > 130.0 and bcy < 170.0:
            continue
        # Only place buildings seated solidly on the landside Houhai/Nanshan area
        h_world = _scale_height(b["height"])
        base_z = SEA_LEVEL + (1.54 if _point_in_poly(bcx, bcy, cbd_poly_west) else 1.44)
        _add_houhai_tower(g, fp, base_z, h_world, b["kind"], idx)
        bldg_count += 1

        # Add street-level shade trees w/ granite tree pits flanking tower plazas so ZERO buildings look bare!
        if idx % 2 == 0:
            tx = bcx + (14.0 if idx % 4 == 0 else -14.0)
            ty = bcy + (-12.0 if idx % 3 == 0 else 12.0)
            if _dist_to_polyline(tx, ty, track_poly_xy, closed=True) > 19.0 and _point_in_poly(tx, ty, nanshan_poly):
                _add_shade_tree(g, Vector((tx, ty, base_z)), scale=1.18 + (idx % 3) * 0.14, seed=idx, with_pit=True)

    # 8. Lush Layered 360° Coastal Mountain Ranges + Overlapping Foothill Sub-Ridges
    for hx, hy, rx, ry, hh, sd, is_coast in (
        # Hong Kong New Territories / Lau Fau Shan misty multi-layered ridge across the south/east bay
        (580.0, -560.0, 310.0, 165.0, 96.0, 0.8, True),
        (420.0, -490.0, 195.0, 110.0, 52.0, 3.9, True),
        (250.0, -710.0, 255.0, 140.0, 78.0, 2.1, True),
        (800.0, -220.0, 265.0, 175.0, 90.0, 3.3, True),
        (740.0,  220.0, 285.0, 165.0, 92.0, 4.7, True),
        (610.0,   20.0, 180.0, 120.0, 48.0, 1.2, True),
        # Shenzhen Dananshan / Nanshan lush forested hills behind Houhai CBD
        (-730.0, -160.0, 230.0, 240.0, 124.0, 1.4, False),
        (-590.0, -310.0, 160.0, 130.0,  62.0, 4.1, False),
        (-680.0,  420.0, 235.0, 195.0, 114.0, 2.9, False),
        ( -60.0,  640.0, 265.0, 150.0,  74.0, 5.1, False),
        ( 380.0,  640.0, 240.0, 145.0,  68.0, 1.9, False),
        ( 460.0,  470.0, 175.0, 125.0,  48.0, 2.7, False),
    ):
        _add_coastal_mountain_ridge(g, hx, hy, rx, ry, hh, sd, is_coastal=is_coast, segs=28)

    # Crisp 16:9 aerial Shenzhen Bay roadside billboards placed strictly clear of corridor
    billboard_pts: list[tuple[float, float]] = []
    for k, sd in ((0.42, -1.0), (5.3, 1.0), (10.1, -1.0)):
        st = trk.at_ctrl(k)
        rh = ft._flat_right(st)
        yaw = ft._face_dir(st["tangent_b"].x, st["tangent_b"].y) + (math.pi * 0.22 if sd < 0 else -math.pi * 0.22)
        bp = st["pos_b"] + rh * (sd * (st["road_width"] * 0.5 + st["shoulder_width"] + 9.6))
        _add_billboard_panel(g, Vector((bp.x, bp.y, SEA_LEVEL + 1.6)), yaw, scale=1.0)
        billboard_pts.append((bp.x, bp.y))

    # Coastal mangrove belts + dense realistic granite riprap boulder seawall along east/south bayfront!
    for i in range(0, len(trk.stations), 14):
        st = trk.stations[i]
        rh = ft._flat_right(st)
        p_sea = st["pos_b"] + rh * (st["road_width"] * 0.5 + st["shoulder_width"] + 5.6)
        if not _point_in_poly(p_sea.x, p_sea.y, nanshan_poly):
            _add_coastal_boulder(g, Vector((p_sea.x, p_sea.y, SEA_LEVEL - 0.15)), 2.4 + (i % 3) * 0.5, 1.9, 1.4 + (i % 2) * 0.35, i * 0.7)
            if i % 42 == 0:
                p_m = st["pos_b"] + rh * (st["road_width"] * 0.5 + st["shoulder_width"] + 7.2)
                _add_mangrove_cluster(g, Vector((p_m.x, p_m.y, SEA_LEVEL + 0.15)), scale=1.18)

    # Photorealistic 18-frond Royal Palms lining bayfront & park (kept cleanly out of billboard sightlines!)
    for i in range(12, len(trk.stations), 30):
        st = trk.stations[i]
        rh = ft._flat_right(st)
        for sd in (-1.0, 1.0):
            p_palm = st["pos_b"] + rh * (sd * (st["road_width"] * 0.5 + st["shoulder_width"] + 5.8))
            if any(math.hypot(p_palm.x - bx, p_palm.y - by) < 13.5 for bx, by in billboard_pts):
                continue
            if sd < 0 or _point_in_poly(p_palm.x, p_palm.y, nanshan_poly):
                _add_photoreal_palm(g, Vector((p_palm.x, p_palm.y, SEA_LEVEL + 1.62)), scale=0.98 + (i % 3) * 0.14, seed=i + (7 if sd > 0 else 0))

    # Low Shenzhen Bougainvillea flowering hedge strips along the promenade & park lawns!
    for i in range(8, len(trk.stations), 36):
        st = trk.stations[i]
        rh = ft._flat_right(st)
        tf = ft._flat_tangent(st)
        yaw_h = math.atan2(tf.y, tf.x)
        p_bed = st["pos_b"] - rh * (st["road_width"] * 0.5 + st["shoulder_width"] + 4.9)
        if not any(math.hypot(p_bed.x - bx, p_bed.y - by) < 9.0 for bx, by in billboard_pts):
            _add_bougainvillea_bed(g, Vector((p_bed.x, p_bed.y, SEA_LEVEL + 1.68)), 9.5, 1.75, yaw_h, with_curb=True)

    # Street-tree boulevard lining Keyuan S Rd / Houhai CBD outer edge!
    for k in (6.8, 7.6, 8.4, 9.2, 10.0, 10.8):
        st = trk.at_ctrl(k)
        rh = ft._flat_right(st)
        tp = st["pos_b"] + rh * (st["road_width"] * 0.5 + st["shoulder_width"] + 6.8)
        if _point_in_poly(tp.x, tp.y, nanshan_poly):
            _add_shade_tree(g, Vector((tp.x, tp.y, SEA_LEVEL + 1.54)), scale=1.22, seed=int(k * 10), with_pit=True)

    # Sleek architectural Shenzhen Bay streetlamps, teak coastal benches, glass bus shelters & grandstands
    for i in range(0, len(trk.stations), 32):
        st = trk.stations[i]
        rh = ft._flat_right(st)
        for sd in (-1.0, 1.0):
            p_lamp = st["pos_b"] + rh * (sd * (st["road_width"] * 0.5 + st["shoulder_width"] + 1.55))
            _add_modern_lamp_mast(g, Vector((p_lamp.x, p_lamp.y, st["pos_b"].z - 0.08)), -rh * sd, height=7.4)

    for k, sd in ((0.65, -1.0), (1.35, -1.0), (5.05, 1.0), (12.6, -1.0), (13.1, -1.0), (14.4, -1.0)):
        st = trk.at_ctrl(k)
        rh = ft._flat_right(st)
        yaw = ft._face_dir(st["tangent_b"].x, st["tangent_b"].y) + (-math.pi * 0.5 if sd > 0 else math.pi * 0.5)
        pb = st["pos_b"] + rh * (sd * (st["road_width"] * 0.5 + st["shoulder_width"] + 4.35))
        _add_coastal_bench(g, Vector((pb.x, pb.y, SEA_LEVEL + 1.62)), yaw)

    for k, sd, extra in ((0.15, -1.0, 11.4), (4.8, 1.0, 12.2), (13.6, -1.0, 11.4)):
        st = trk.at_ctrl(k)
        rh = ft._flat_right(st)
        p = st["pos_b"] + rh * (sd * (st["road_width"] * 0.5 + st["shoulder_width"] + extra))
        yaw = ft._face_dir(st["tangent_b"].x, st["tangent_b"].y) + (-math.pi * 0.5 if sd > 0 else math.pi * 0.5)
        _add_modern_grandstand(g, Vector((p.x, p.y, SEA_LEVEL + 1.62)), yaw)

    for k in (7.8, 9.8, 11.2):
        st = trk.at_ctrl(k)
        rh = ft._flat_right(st)
        p = st["pos_b"] + rh * (st["road_width"] * 0.5 + st["shoulder_width"] + 7.6)
        yaw = ft._face_dir(st["tangent_b"].x, st["tangent_b"].y) - math.pi * 0.5
        _add_modern_bus_shelter(g, Vector((p.x, p.y, SEA_LEVEL + 1.62)), yaw)

    # 9. Sculpted aerodynamic Start/Finish arch, boost pads & jump ramps + Triggers
    _add_start_arch_szbay(g, trk.stations[0])
    plan = ft.place_triggers(trk, TRACK_SPEC, c_trig)
    ft._add_boost_and_ramps(g, plan)

    static_obj = g.to_object("SzBay_Static_Visual", mats, collection=c_visual, smooth=True, recalc_normals=False)
    # Apply angle-limited EdgeSplit (38 deg) so sharp architecture (towers, podiums, piers,
    # decks, arches) stays razor crisp & sunlit while curves (Spring Bamboo, Cocoon, hills) stay silky smooth!
    es = static_obj.modifiers.new(name="ArchSharpEdges", type="EDGE_SPLIT")
    es.use_edge_angle = True
    es.split_angle = math.radians(38.0)
    es.use_edge_sharp = False
    bpy.ops.object.select_all(action="DESELECT")
    static_obj.select_set(True)
    bpy.context.view_layer.objects.active = static_obj
    bpy.ops.object.modifier_apply(modifier=es.name)

    # 10. Instanced decor props (`TRACK_INSTANCES` — strictly outside |d| <= wall + margin, <= 240k tris!)
    inst_counts: dict[str, int] = {}

    def _add_inst(prop_id: str, pos: Vector, rot_z: float, scale: float, anim: dict | None = None):
        idx = inst_counts.get(prop_id, 0)
        inst_counts[prop_id] = idx + 1
        ob = gray.add_empty(
            f"{prop_id}_{idx:02d}",
            pos,
            collection=c_inst,
            display_type="SINGLE_ARROW",
            display_size=0.6,
        )
        ob.rotation_euler = (0.0, 0.0, rot_z)
        ob.scale = (scale, scale, scale)
        ob["prop_id"] = prop_id
        for key, value in (anim or {}).items():
            ob[f"anim_{key}"] = value
        return ob

    # Only keep animated non-clashing props (`pedestrian`, `rock`, `sailboat`, far `cloud`).
    # Cupcake lamp_post / cartoon spectator_stand / bus_stop / star tree_palm are replaced above
    # by sleek photorealistic architectural Blender geometry!
    for k, sd in ((0.08, -1.0), (0.28, -1.0), (4.5, 1.0), (5.1, 1.0), (13.3, -1.0), (13.9, -1.0)):
        st = trk.at_ctrl(k)
        rh = ft._flat_right(st)
        p = st["pos_b"] + rh * (sd * (st["road_width"] * 0.5 + st["shoulder_width"] + 5.2))
        yaw = ft._face_dir(st["tangent_b"].x, st["tangent_b"].y) + (-math.pi * 0.5 if sd > 0 else math.pi * 0.5)
        _add_inst("pedestrian", Vector((p.x, p.y, SEA_LEVEL + 1.62)), yaw, 1.05, anim={"kind": "wave", "speed": 1.4, "phase": k, "amp": 0.45})

    # Cartoon grass-capped `rock` prop replaced by static photoreal granite riprap boulders along seawall!
    for idx, (sx, sy, rot, sc) in enumerate([
        (255.0, -55.0, 0.35, 1.35),
        (295.0, 48.0, -0.55, 1.25),
        (240.0, -185.0, 0.90, 1.40),
        (360.0, -130.0, 2.10, 1.50),
        (120.0, -295.0, -0.25, 1.30),
        (325.0, 155.0, 1.20, 1.20),
        (415.0, -240.0, 2.40, 1.45),
        (210.0, -125.0, -0.90, 1.25),
    ]):
        _add_inst("sailboat", Vector((sx, sy, SEA_LEVEL)), rot, sc, anim={"kind": "bob", "speed": 0.45, "phase": idx * 1.1, "amp": 0.32})

    # Keep 3 tiny far-away clouds solely for pipeline contract (real HDRI sky renders cumulus clouds!)
    for idx, (cx, cy, cz, sc) in enumerate([
        (920.0, 920.0, 260.0, 0.25),
        (-920.0, 920.0, 260.0, 0.25),
        (920.0, -920.0, 260.0, 0.25),
    ]):
        _add_inst("cloud", Vector((cx, cy, cz)), idx * 0.6, sc, anim={"kind": "drift", "speed": 0.05, "phase": idx * 0.9, "amp": 10.0})

    gray.save_blend(OUT_BLEND)
    return {
        "total_len": trk.total,
        "buildings": bldg_count,
        "instances": sum(inst_counts.values()),
        "inst_counts": inst_counts,
        "out": str(OUT_BLEND),
    }


def main() -> None:
    stats = _build_track()
    print(
        f"[formal_track_shenzhen_bay] saved {stats['out']} "
        f"(len={stats['total_len']:.1f}m, osm_buildings={stats['buildings']}, "
        f"instances={stats['instances']} {stats['inst_counts']})"
    )


if __name__ == "__main__":
    main()
