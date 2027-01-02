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
            normal_strength=0.88,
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
        "MAT_GlassChampagne": pk.make_pbr_mat(
            "MAT_GlassChampagne_SzBay",
            albedo="szbay_glass_champagne.png",
            normal="szbay_glass_champagne_normal.png",
            roughness_map="szbay_glass_champagne_rough.png",
            normal_strength=0.52,
            metallic=0.42,
            coat=0.88,
            coat_roughness=0.06,
        ),
        "MAT_RetailPodium": pk.make_pbr_mat(
            "MAT_RetailPodium_SzBay",
            albedo="szbay_podium_retail.png",
            normal="szbay_podium_retail_normal.png",
            roughness_map="szbay_podium_retail_rough.png",
            normal_strength=0.54,
            metallic=0.18,
            coat=0.62,
            coat_roughness=0.08,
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
            normal="szbay_residential_normal.png",
            roughness_map="szbay_residential_rough.png",
            normal_strength=0.48,
            metallic=0.08,
            coat=0.24,
        ),
        "MAT_ChampagneMetal": pk.make_pbr_mat(
            "MAT_ChampagneMetal_SzBay",
            color=(0.76, 0.68, 0.54),
            roughness=0.26,
            metallic=0.78,
            coat=0.45,
        ),
        "MAT_Limestone": pk.make_pbr_mat(
            "MAT_Limestone_SzBay",
            color=(0.84, 0.81, 0.75),
            roughness=0.72,
            metallic=0.02,
            coat=0.06,
        ),
        "MAT_BronzeMetal": pk.make_pbr_mat(
            "MAT_BronzeMetal_SzBay",
            color=(0.24, 0.19, 0.15),
            roughness=0.34,
            metallic=0.72,
            coat=0.30,
        ),
        "MAT_DarkLouver": pk.make_pbr_mat(
            "MAT_DarkLouver_SzBay",
            color=(0.11, 0.13, 0.16),
            roughness=0.58,
            metallic=0.42,
        ),
        "MAT_SkyGlass": pk.make_pbr_mat(
            "MAT_SkyGlass_SzBay",
            color=(0.14, 0.25, 0.36),
            roughness=0.04,
            metallic=0.88,
            coat=0.98,
            coat_roughness=0.03,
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


def _poly_scale(pts: list[tuple[float, float]], scale: float, cx: float, cy: float) -> list[tuple[float, float]]:
    return [(cx + (p[0] - cx) * scale, cy + (p[1] - cy) * scale) for p in pts]


def _extrude_sloped_footprint(
    g: pk.PbrGeo,
    pts: list[tuple[float, float]],
    z0: float,
    z1_list: list[float],
    side_mat: str,
    roof_mat: str,
    *,
    u_scale: float = 0.032,
    v_scale: float = 0.028,
) -> None:
    """Extrude a CCW polygon up to a sculpted slanted architectural roof plane."""
    poly = _clean_ccw_poly(pts)
    if len(poly) < 3 or len(z1_list) != len(poly):
        return
    n = len(poly)
    u_acc = 0.0
    for i in range(n):
        j = (i + 1) % n
        a, b = poly[i], poly[j]
        seg_len = math.hypot(b[0] - a[0], b[1] - a[1])
        u0, u1 = u_acc * u_scale, (u_acc + seg_len) * u_scale
        g.quad(
            Vector((a[0], a[1], z0)),
            Vector((b[0], b[1], z0)),
            Vector((b[0], b[1], z1_list[j])),
            Vector((a[0], a[1], z1_list[i])),
            side_mat,
            [(u0, 0.0), (u1, 0.0), (u1, (z1_list[j] - z0) * v_scale), (u0, (z1_list[i] - z0) * v_scale)],
        )
        u_acc += seg_len
    top_vs = [g.vert((poly[i][0], poly[i][1], z1_list[i])) for i in range(n)]
    for ia, ib, ic in _triangulate_ear_clip(poly):
        pa, pb, pc = poly[ia], poly[ib], poly[ic]
        g.face(
            (top_vs[ia], top_vs[ib], top_vs[ic]),
            roof_mat,
            [(pa[0] * 0.04, pa[1] * 0.04), (pb[0] * 0.04, pb[1] * 0.04), (pc[0] * 0.04, pc[1] * 0.04)],
        )


def _add_chamfered_prism(
    g: pk.PbrGeo,
    center: Vector,
    hx: float,
    hy: float,
    hz: float,
    chamfer: float,
    mat: str,
    rot_z: float = 0.0,
    taper_top: float = 1.0,
) -> None:
    """Crisp 8-sided chamfered architectural prism (36 tris vs 288 tris for beveled_box!)."""
    ch = min(chamfer, hx * 0.45, hy * 0.45)
    base_2d = [
        (hx - ch, -hy), (hx, -hy + ch), (hx, hy - ch), (hx - ch, hy),
        (-hx + ch, hy), (-hx, hy - ch), (-hx, -hy + ch), (-hx + ch, -hy),
    ]
    ca, sa = math.cos(rot_z), math.sin(rot_z)
    rings = []
    for z_off, sc in ((-hz, 1.0), (hz, taper_top)):
        row = []
        for lx, ly in base_2d:
            rx = (lx * ca - ly * sa) * sc
            ry = (lx * sa + ly * ca) * sc
            row.append((center.x + rx, center.y + ry, center.z + z_off))
        rings.append(row)
    g.loft_rings(rings, mat, cap_start=True, cap_end=True, uv_scale=0.14)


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
# Photorealistic CC0 Instanced Subtropical Foliage & Sculpted Park Lawn Berms
# ---------------------------------------------------------------------------

# Queued CC0 foliage prop placements emitted into TRACK_INSTANCES at export time:
# (prop_id, pos, rot_z, scale, min_track_clearance_m)
_FOLIAGE_QUEUE: list[tuple[str, Vector, float, float, float]] = []


def _queue_foliage(prop_id: str, pos: Vector, rot_z: float, scale: float, min_clear: float) -> None:
    _FOLIAGE_QUEUE.append((prop_id, Vector((pos.x, pos.y, pos.z)), float(rot_z), float(scale), float(min_clear)))


def _add_park_lawn_berm(
    g: pk.PbrGeo,
    cx: float,
    cy: float,
    rx: float,
    ry: float,
    height: float,
    base_z: float,
    *,
    segs: int = 18,
    rings: int = 4,
    yaw: float = 0.0,
) -> None:
    """Gentle sculpted Shenzhen Talent Park green turf berm catching natural sunlit gradients."""
    ca, sa = math.cos(yaw), math.sin(yaw)
    ring_vs: list[list[int]] = []
    for ri in range(1, rings + 1):
        frac = ri / rings
        # Smooth cosine bell profile tapering cleanly flush into flat lawn
        z = base_z + height * (0.5 + 0.5 * math.cos(frac * math.pi)) - 0.02 * frac
        row = []
        for si in range(segs):
            ang = (si / segs) * 2.0 * math.pi
            wob = 1.0 + 0.08 * math.sin(ang * 3.0 + cx * 0.1) + 0.05 * math.cos(ang * 2.0 - cy * 0.1)
            lx = math.cos(ang) * rx * frac * wob
            ly = math.sin(ang) * ry * frac * wob
            wx = cx + lx * ca - ly * sa
            wy = cy + lx * sa + ly * ca
            row.append(g.vert((wx, wy, z)))
        ring_vs.append(row)
    top_v = g.vert((cx, cy, base_z + height))
    uv_s = 0.16
    for si in range(segs):
        sn = (si + 1) % segs
        v1, v2 = ring_vs[0][si], ring_vs[0][sn]
        p0, p1, p2 = g.verts[top_v], g.verts[v1], g.verts[v2]
        g.face((top_v, v1, v2), "MAT_Grass", [(p0[0] * uv_s, p0[1] * uv_s), (p1[0] * uv_s, p1[1] * uv_s), (p2[0] * uv_s, p2[1] * uv_s)])
    for ri in range(rings - 1):
        r0, r1 = ring_vs[ri], ring_vs[ri + 1]
        for si in range(segs):
            sn = (si + 1) % segs
            idxs = (r0[si], r1[si], r1[sn], r0[sn])
            uvs = [(g.verts[vi][0] * uv_s, g.verts[vi][1] * uv_s) for vi in idxs]
            g.face(idxs, "MAT_Grass", uvs)


def _add_shade_tree(g: pk.PbrGeo, pos: Vector, scale: float = 1.0, seed: int = 0, *, with_pit: bool = False) -> None:
    """Place a real CC0 Poly Haven subtropical shade tree (`szbay_banyan` or `szbay_urban_tree`)
    with optional chamfered granite urban tree pit & dark soil mulch."""
    if with_pit:
        g.revolve_z([(1.55 * scale, -0.05), (1.55 * scale, 0.18), (1.32 * scale, 0.18)], 8, "MAT_Concrete", center=(pos.x, pos.y, pos.z), cap_top=False, uv_scale=0.35)
        g.revolve_z([(1.32 * scale, 0.12), (0.15 * scale, 0.14)], 8, "MAT_Mulch", center=(pos.x, pos.y, pos.z), cap_top=True, uv_scale=0.4)
    yaw = (seed * 2.399963) % (2.0 * math.pi)
    # Urban boulevard & plaza tree pits use sleek Poly Haven `tree_small_02`; open parks mix
    # spreading gnarled `island_tree_02` banyans and `tree_small_02` for natural biodiversity!
    use_urban = with_pit or (seed % 3 == 1)
    prop_id = "szbay_urban_tree" if use_urban else "szbay_banyan"
    prop_scale = scale * (0.94 if use_urban else 0.90)
    min_clear = 13.6 if use_urban else 14.8
    _queue_foliage(prop_id, pos + Vector((0, 0, -0.06)), yaw, prop_scale, min_clear)


def _add_photoreal_palm(g: pk.PbrGeo, pos: Vector, scale: float = 1.0, seed: int = 0) -> None:
    """Place a real CC0 towering Shenzhen Royal Palm (`szbay_palm`) or leaning coastal twin palm (`szbay_palm_twin`)."""
    yaw = (seed * 1.9173) % (2.0 * math.pi)
    if seed % 3 == 0:
        _queue_foliage("szbay_palm_twin", pos + Vector((0, 0, -0.06)), yaw, scale * 0.98, 12.6)
    else:
        _queue_foliage("szbay_palm", pos + Vector((0, 0, -0.08)), yaw, scale * 0.96, 11.4)


def _add_mangrove_cluster(g: pk.PbrGeo, pos: Vector, scale: float = 1.0, with_flowers: bool = False) -> None:
    """Place a real CC0 lush subtropical park shrub (`szbay_shrub`) or flowering bush (`szbay_flower_shrub`)."""
    yaw = (abs(pos.x * 0.37 + pos.y * 0.53)) % (2.0 * math.pi)
    prop_id = "szbay_flower_shrub" if with_flowers else "szbay_shrub"
    _queue_foliage(prop_id, pos + Vector((0, 0, -0.04)), yaw, scale * 1.08, 11.6)


def _add_bougainvillea_bed(g: pk.PbrGeo, center: Vector, length: float, width: float, yaw: float, *, with_curb: bool = True) -> None:
    """Architectural granite planter bed brimming with CC0 3D flowering bushes & lush green shrubs."""
    if with_curb:
        _box(g, center + Vector((0, 0, 0.16)), (length * 0.5, width * 0.5, 0.22), "MAT_Concrete", rot_z=yaw)
        _box(g, center + Vector((0, 0, 0.36)), (length * 0.46, width * 0.40, 0.04), "MAT_Mulch", rot_z=yaw)
    ca, sa = math.cos(yaw), math.sin(yaw)
    axis = Vector((ca, sa, 0.0))
    n_clumps = max(2, min(3, int(round(length / 4.3))))
    for i in range(n_clumps):
        t = ((i + 0.5) / n_clumps - 0.5) * (length * 0.72)
        cp = center + axis * t + Vector((0, 0, 0.30 if with_curb else 0.0))
        prop_id = "szbay_flower_shrub" if i % 2 == 0 else "szbay_shrub"
        _queue_foliage(prop_id, cp, yaw + i * 1.37, 1.02 + (i % 2) * 0.12, 11.8)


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
    # Sculpted chamfered lower body + sleek sloped cabin greenhouse (~72 tris total vs 340!)
    _add_chamfered_prism(g, pos + Vector((0, 0, 0.62)), 2.25, 0.94, 0.34, 0.24, body_mat, rot_z=yaw, taper_top=0.94)
    _add_chamfered_prism(g, pos - fw * 0.16 + Vector((0, 0, 1.14)), 1.16, 0.78, 0.22, 0.16, "MAT_DarkGlass", rot_z=yaw, taper_top=0.80)
    _box(g, pos - fw * 0.20 + Vector((0, 0, 1.38)), (0.82, 0.62, 0.04), body_mat, rot_z=yaw)
    _box(g, pos + fw * 2.24 + Vector((0, 0, 0.68)), (0.04, 0.72, 0.06), "MAT_WarmBulb", rot_z=yaw)
    for sx in (-1.35, 1.35):
        for sy in (-0.86, 0.86):
            _box(g, pos + fw * sx + rh * sy + Vector((0, 0, 0.34)), (0.34, 0.15, 0.32), "MAT_Anthracite", rot_z=yaw)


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
    """China Resources Tower (春笋): museum-grade KPF bullet supertall with true-scale
    woven diagrid glazing, 28 sleek chamfered champagne-silver exoskeleton ribs, 14 pointed
    Gothic diamond lobby arches, 2 recessed refuge rings, glowing inner sky-hall crown
    lantern inside the hollow bamboo-shoot petal crown, and stepped infinity reflecting pool."""
    # Stepped granite waterfront terrace + dark-rimmed infinity reflecting pool + 4 entrance footbridges
    g.revolve_z([(31.0, -1.2), (29.2, 0.35), (27.2, 0.58)], 24, "MAT_CityGround", center=(cx, cy, base_z), cap_top=True, uv_scale=0.04)
    g.revolve_z([(23.2, 0.62), (22.4, 0.65)], 28, "MAT_Lake", center=(cx, cy, base_z), cap_top=True, uv_scale=0.05)
    g.revolve_z([(23.9, 0.52), (23.9, 0.90), (22.8, 0.90)], 28, "MAT_Anthracite", center=(cx, cy, base_z), cap_top=False, uv_scale=0.10)
    # Inner granite plinth island beneath the lobby + 4 radial stone entrance causeways
    g.revolve_z([(16.2, 0.55), (15.8, 0.96)], 28, "MAT_Limestone", center=(cx, cy, base_z), cap_top=True, uv_scale=0.06)
    for bi in range(4):
        ang = bi * (0.5 * math.pi) + 0.35
        ca, sa = math.cos(ang), math.sin(ang)
        mid_b = Vector((cx + ca * 19.6, cy + sa * 19.6, base_z + 0.84))
        _box(g, mid_b, (4.4, 2.35, 0.24), "MAT_CityGround", rot_z=ang)
        for sgn in (-2.25, 2.25):
            side_p = mid_b + Vector((-sa * sgn, ca * sgn, 0.45))
            _box(g, side_p, (4.2, 0.06, 0.42), "MAT_SkyGlass", rot_z=ang)

    # Double-height recessed luxury glass lobby + warm golden atrium core + entrance canopies
    g.revolve_z([(13.3, 0.95), (13.3, 11.2)], 28, "MAT_RetailPodium", center=(cx, cy, base_z), explicit_uv=True, u_repeat=7.0, v_repeat=1.0)
    g.revolve_z([(12.5, 1.0), (12.5, 10.8)], 20, "MAT_WarmLobby", center=(cx, cy, base_z))
    g.revolve_z([(15.0, 10.9), (15.3, 11.7), (14.1, 12.0)], 28, "MAT_ChampagneMetal", center=(cx, cy, base_z), cap_top=True)
    # Cantilevered glass entry canopies at 2 primary plazas
    for ang_e in (0.35, 0.35 + math.pi):
        ca, sa = math.cos(ang_e), math.sin(ang_e)
        ep = Vector((cx + ca * 16.4, cy + sa * 16.4, base_z + 4.85))
        _box(g, ep, (2.2, 4.2, 0.14), "MAT_ChampagneMetal", rot_z=ang_e)
        _box(g, ep + Vector((0, 0, 0.12)), (1.95, 3.9, 0.04), "MAT_SkyGlass", rot_z=ang_e)
        _box(g, ep + Vector((0, 0, -0.15)), (1.75, 3.5, 0.03), "MAT_WarmLobby", rot_z=ang_e)

    # 14 Sculpted Pointed Gothic Diamond Base Arches framing the lobby colonnade!
    n_ribs = 28
    for ai in range(14):
        ang_c = (ai * 2 + 0.5) * (2.0 * math.pi / n_ribs)
        ang_l = (ai * 2) * (2.0 * math.pi / n_ribs)
        ang_r = ((ai * 2 + 1) % n_ribs) * (2.0 * math.pi / n_ribs)
        p_foot = Vector((cx + math.cos(ang_c) * 15.15, cy + math.sin(ang_c) * 15.15, base_z + 0.90))
        p_mid_l = Vector((cx + math.cos(ang_c - 0.055) * 14.95, cy + math.sin(ang_c - 0.055) * 14.95, base_z + 5.8))
        p_mid_r = Vector((cx + math.cos(ang_c + 0.055) * 14.95, cy + math.sin(ang_c + 0.055) * 14.95, base_z + 5.8))
        p_top_l = Vector((cx + math.cos(ang_l) * 14.15, cy + math.sin(ang_l) * 14.15, base_z + 11.4))
        p_top_r = Vector((cx + math.cos(ang_r) * 14.15, cy + math.sin(ang_r) * 14.15, base_z + 11.4))
        g.tube([p_foot, p_mid_l, p_top_l], [0.28, 0.22, 0.19], 4, "MAT_ChampagneMetal")
        g.tube([p_foot, p_mid_r, p_top_r], [0.28, 0.22, 0.19], 4, "MAT_ChampagneMetal")

    # Iconic gently swelling tapered bullet core with FINE true-scale woven diagrid glazing!
    profile = [
        (13.6, 11.4),
        (14.7, total_h * 0.17),
        (15.0, total_h * 0.29),
        (14.3, total_h * 0.43),
        (12.8, total_h * 0.56),
        (10.5, total_h * 0.69),
        (7.8,  total_h * 0.80),
        (5.0,  total_h * 0.885),
        (2.7,  total_h * 0.945),
    ]
    g.revolve_z(
        profile,
        n_ribs,
        "MAT_Chunsun",
        center=(cx, cy, base_z),
        cap_top=True,
        explicit_uv=True,
        u_repeat=3.4,
        v_repeat=4.4,
    )

    # 2 subtle recessed mechanical/refuge collar bands breaking up the tall silhouette
    for r_ref, z_ref in ((14.75, total_h * 0.34), (11.15, total_h * 0.66)):
        g.revolve_z([(r_ref + 0.18, z_ref - 0.8), (r_ref + 0.18, z_ref + 0.8)], n_ribs, "MAT_DarkLouver", center=(cx, cy, base_z))
        g.revolve_z([(r_ref + 0.36, z_ref - 1.0), (r_ref + 0.36, z_ref - 0.72)], n_ribs, "MAT_ChampagneMetal", center=(cx, cy, base_z))
        g.revolve_z([(r_ref + 0.36, z_ref + 0.72), (r_ref + 0.36, z_ref + 1.0)], n_ribs, "MAT_ChampagneMetal", center=(cx, cy, base_z))

    # Recessed illuminated sky-hall lantern core gleaming inside the hollow tapered petal crown!
    g.revolve_z(
        [(4.2, total_h * 0.89), (2.4, total_h * 0.95), (1.1, total_h + 2.2)],
        20,
        "MAT_SkyGlass",
        center=(cx, cy, base_z),
        cap_top=True,
    )
    g.revolve_z([(3.6, total_h * 0.90), (2.0, total_h * 0.955)], 16, "MAT_WarmLobby", center=(cx, cy, base_z))

    # 28 sleek slender chamfered champagne-silver exterior fins converging into the hollow petal crown!
    crown_tip_z = base_z + total_h + 9.2
    for fi in range(n_ribs):
        ang = fi * (2.0 * math.pi / n_ribs)
        ca, sa = math.cos(ang), math.sin(ang)
        rib_pts = [Vector((cx + ca * (r + 0.22), cy + sa * (r + 0.22), base_z + hz)) for r, hz in profile]
        rib_pts.append(Vector((cx + ca * 1.45, cy + sa * 1.45, base_z + total_h + 2.8)))
        rib_pts.append(Vector((cx + ca * 0.34, cy + sa * 0.34, crown_tip_z)))
        rads = [0.19 if k < 4 else (0.15 if k < len(profile) else 0.085) for k in range(len(rib_pts))]
        g.tube(rib_pts, rads, 4, "MAT_ChampagneMetal", cap_start=False, cap_end=False)

    # Crisp thin champagne structural collar rings tying the upper open bamboo crown
    for rr, rz in ((7.95, total_h * 0.80), (5.15, total_h * 0.885), (2.82, total_h * 0.945), (1.52, total_h + 2.6)):
        ring = [
            Vector((cx + math.cos(2 * math.pi * i / 24) * rr, cy + math.sin(2 * math.pi * i / 24) * rr, base_z + rz))
            for i in range(25)
        ]
        g.tube(ring, 0.16, 4, "MAT_ChampagneMetal")

    # Clean slender bare brushed-steel lightning pinnacle spire (no cartoon ball!)
    g.tube([Vector((cx, cy, crown_tip_z - 1.5)), Vector((cx, cy, crown_tip_z + 13.0))], [0.28, 0.05], 6, "MAT_Steel")


def _add_spring_cocoon(g: pk.PbrGeo, cx: float, cy: float, base_z: float, pool_cx: float, pool_cy: float) -> None:
    """Shenzhen Bay Sports Center (春茧): spike-free sculptural white woven-steel cocoon carapace
    with the iconic south-facing cantilevered 'Gate of the Sea' (海之门) bay aperture, 4 inclined
    Tree-of-Life Y-support columns, recessed double-height glazed concourse, visible interior
    stadium bowl fascia, ceremonial waterfront stairs, and glazed link to the Swimming Hall."""
    # Grand stepped granite waterfront plaza terrace (sits cleanly BELOW the front reflecting pool!)
    plaza_cx = (cx + pool_cx) * 0.5
    plaza_cy = (cy + pool_cy) * 0.5
    _add_chamfered_prism(g, Vector((plaza_cx, plaza_cy, base_z + 0.12)), 68.5, 34.5, 0.45, 3.2, "MAT_CityGround", rot_z=-0.03)
    # Stepped granite podium apron under the main cocoon
    g.revolve_z([(49.0, 0.55), (47.2, 1.35), (45.8, 1.95)], 32, "MAT_Limestone", center=(cx, cy, base_z), sx=1.00, sy=0.53, cap_top=True, uv_scale=0.06)

    # Wide gleaming reflecting pool framing the south facade + limestone coping rim + 3 grand entry bridges!
    g.quad(
        Vector((cx - 48.0, cy - 32.8, base_z + 0.72)),
        Vector((cx + 44.0, cy - 32.8, base_z + 0.72)),
        Vector((cx + 44.0, cy - 23.0, base_z + 0.72)),
        Vector((cx - 48.0, cy - 23.0, base_z + 0.72)),
        "MAT_Lake",
    )
    _box(g, Vector((cx - 2.0, cy - 33.1, base_z + 0.68)), (46.5, 0.35, 0.16), "MAT_Limestone")
    _box(g, Vector((cx - 2.0, cy - 22.8, base_z + 0.68)), (46.5, 0.35, 0.16), "MAT_Limestone")
    _box(g, Vector((cx - 48.3, cy - 27.9, base_z + 0.68)), (0.35, 5.2, 0.16), "MAT_Limestone")
    _box(g, Vector((cx + 44.3, cy - 27.9, base_z + 0.68)), (0.35, 5.2, 0.16), "MAT_Limestone")
    for b_ox in (-22.0, 0.0, 22.0):
        _box(g, Vector((cx + b_ox, cy - 27.9, base_z + 0.90)), (4.6, 5.3, 0.22), "MAT_CityGround")
        for sgn in (-4.4, 4.4):
            _box(g, Vector((cx + b_ox + sgn, cy - 27.9, base_z + 1.48)), (0.06, 4.8, 0.42), "MAT_SkyGlass")
            _box(g, Vector((cx + b_ox + sgn, cy - 27.9, base_z + 1.92)), (0.09, 4.9, 0.05), "MAT_Steel")
    # Grand ceremonial granite entrance stairs ascending into 'Gate of the Sea' mouth!
    for si in range(4):
        _box(g, Vector((cx, cy - 22.2 + si * 1.15, base_z + 1.05 + si * 0.26)), (18.5 - si * 0.8, 1.1, 0.20), "MAT_Limestone")

    # Recessed curved double-height glazed concourse curtain wall + bronze vertical fins + warm atrium!
    g.revolve_z([(43.2, 1.8), (43.2, 8.8)], 32, "MAT_RetailPodium", center=(cx, cy, base_z), sx=1.00, sy=0.51, cap_top=False, explicit_uv=True, u_repeat=10.0, v_repeat=1.0)
    g.revolve_z([(42.0, 2.0), (42.0, 8.4)], 28, "MAT_WarmLobby", center=(cx, cy, base_z), sx=0.99, sy=0.50, cap_top=False)
    for mi in range(12):
        ang_m = -math.pi * 0.92 + mi * (math.pi * 0.84 / 11.0)
        mx = cx + math.cos(ang_m) * 43.45
        my = cy + math.sin(ang_m) * (43.45 * 0.51)
        _box(g, Vector((mx, my, base_z + 5.2)), (0.24, 0.24, 3.4), "MAT_BronzeMetal", rot_z=ang_m)
    # Visible sunlit tiered interior stadium seating bowl rim peeking behind the cantilevered south mouth!
    g.revolve_z(
        [(33.5, 4.8), (36.8, 7.6), (39.5, 10.6), (38.0, 11.2)],
        28,
        "MAT_Limestone",
        center=(cx, cy, base_z),
        sx=0.96,
        sy=0.49,
        cap_top=False,
    )
    g.revolve_z(
        [(31.5, 4.2), (34.8, 6.8), (37.2, 9.4)],
        24,
        "MAT_CoralAccent",
        center=(cx, cy, base_z),
        sx=0.96,
        sy=0.49,
        cap_top=False,
    )

    # Spike-free continuous curved keel cocoon shell with soaring south 'Gate of the Sea' mouth!
    rx, ry, h_shell = 52.5, 27.5, 21.0
    rot = 0.04
    cr, sr = math.cos(rot), math.sin(rot)
    u_segs, v_segs = 36, 12

    def _p(u_frac: float, v_frac: float) -> Vector:
        ang = u_frac * 2.0 * math.pi
        elev = v_frac * (math.pi * 0.5)
        cos_e = math.cos(elev)
        sin_e = math.sin(elev)
        # Smooth continuous curved spine at v_frac=1.0 (ly -> 0.0 cleanly, ZERO pole pinch or hooks!)
        lx = math.cos(ang) * rx * (0.54 + 0.46 * cos_e)
        ly = math.sin(ang) * ry * cos_e
        # Gentle organic dome swell + dramatic south-facing parabolic cantilevered bay opening ('海之门')
        crest = 0.94 + 0.12 * (1.0 - math.cos(ang) * math.cos(ang))
        south_open = max(0.0, -math.sin(ang + 0.08))
        mouth_v = max(0.0, 1.0 - v_frac / 0.58)
        lift_mouth = (mouth_v * mouth_v) * (south_open ** 2.6) * 8.6
        lz = base_z + 2.0 + sin_e * h_shell * crest + lift_mouth
        return Vector((cx + lx * cr - ly * sr, cy + lx * sr + ly * cr, lz))

    grid = [[g.vert(_p(i / u_segs, j / v_segs)) for i in range(u_segs)] for j in range(v_segs + 1)]
    for j in range(v_segs):
        for i in range(u_segs):
            i2 = (i + 1) % u_segs
            u0, u1 = (i / u_segs) * 6.5, ((i + 1) / u_segs) * 6.5
            v0, v1 = (j / v_segs) * 2.6, ((j + 1) / v_segs) * 2.6
            g.face(
                (grid[j][i], grid[j][i2], grid[j + 1][i2], grid[j + 1][i]),
                "MAT_Cocoon",
                [(u0, v0), (u1, v0), (u1, v1), (u0, v1)],
            )

    # 7 continuous transverse white steel mega-arch ribs curving seamlessly from south rim over ridge to north rim!
    for ri in range(7):
        u_south = 0.57 + ri * (0.36 / 6.0)   # south flank (~205..335 deg)
        u_north = 1.0 - u_south              # mirror north flank
        arch_pts = [_p(u_south, vf / 8.0) + Vector((0, 0, 0.22)) for vf in range(9)]
        arch_pts.extend([_p(u_north, vf / 8.0) + Vector((0, 0, 0.22)) for vf in range(7, -1, -1)])
        g.tube(arch_pts, 0.30, 5, "MAT_Steel", cap_start=False, cap_end=False)

    # 2 continuous circumferential steel ring purlins + sculpted thick canopy fascia rim
    for vf_ring in (0.34, 0.66):
        r_pts = [_p(i / u_segs, vf_ring) + Vector((0, 0, 0.18)) for i in range(u_segs + 1)]
        g.tube(r_pts, 0.22, 4, "MAT_Steel")
    rim_pts = [_p(i / u_segs, 0.0) for i in range(u_segs + 1)]
    g.tube(rim_pts, 0.56, 6, "MAT_Steel")
    g.tube([p + Vector((0, 0, -0.42)) for p in rim_pts], 0.22, 5, "MAT_WarmLobby")

    # 4 Sculptural 'Tree of Life' inclined V/Y-branching white steel columns cradling the cantilevered south mouth!
    for u_col in (0.66, 0.72, 0.78, 0.84):
        p_rim = _p(u_col, 0.0)
        p_base = Vector((p_rim.x, p_rim.y + 1.4, base_z + 1.85))
        p_fork = p_base.lerp(p_rim, 0.52)
        p_rim_l = _p(u_col - 0.025, 0.0)
        p_rim_r = _p(u_col + 0.025, 0.0)
        _box(g, Vector((p_base.x, p_base.y, base_z + 1.55)), (0.95, 0.95, 0.55), "MAT_Limestone")
        g.tube([p_base, p_fork], [0.46, 0.36], 6, "MAT_Steel")
        g.tube([p_fork, p_rim_l], [0.30, 0.24], 5, "MAT_Steel")
        g.tube([p_fork, p_rim_r], [0.30, 0.24], 5, "MAT_Steel")

    # Connected Swimming Hall wing (`春茧游泳馆`) + glazed architectural concourse link gallery!
    wrx, wry, wh = 26.5, 17.0, 11.8
    wu_s, wv_s = 22, 8

    def _pw(u_f: float, v_f: float) -> Vector:
        ang = u_f * 2.0 * math.pi
        elev = v_f * (math.pi * 0.5)
        cos_e = math.cos(elev)
        lx = math.cos(ang) * wrx * (0.48 + 0.52 * cos_e)
        ly = math.sin(ang) * wry * cos_e
        south_w = max(0.0, -math.sin(ang))
        mv = max(0.0, 1.0 - v_f / 0.55)
        lz = base_z + 1.8 + math.sin(elev) * wh + (mv * mv) * (south_w ** 2.6) * 3.8
        return Vector((pool_cx + lx, pool_cy + ly, lz))

    g.revolve_z([(24.2, 1.2), (24.2, 5.4)], 22, "MAT_RetailPodium", center=(pool_cx, pool_cy, base_z), sx=1.0, sy=0.60, explicit_uv=True, u_repeat=6.0, v_repeat=1.0)
    wgrid = [[g.vert(_pw(i / wu_s, j / wv_s)) for i in range(wu_s)] for j in range(wv_s + 1)]
    for j in range(wv_s):
        for i in range(wu_s):
            i2 = (i + 1) % wu_s
            g.face(
                (wgrid[j][i], wgrid[j][i2], wgrid[j + 1][i2], wgrid[j + 1][i]),
                "MAT_Cocoon",
                [((i / wu_s) * 3.6, (j / wv_s) * 1.5), (((i + 1) / wu_s) * 3.6, (j / wv_s) * 1.5),
                 (((i + 1) / wu_s) * 3.6, ((j + 1) / wv_s) * 1.5), ((i / wu_s) * 3.6, ((j + 1) / wv_s) * 1.5)],
            )
    for ri in range(4):
        us = 0.60 + ri * (0.30 / 3.0)
        un = 1.0 - us
        wpts = [_pw(us, vf / 6.0) + Vector((0, 0, 0.18)) for vf in range(7)] + [_pw(un, vf / 6.0) + Vector((0, 0, 0.18)) for vf in range(5, -1, -1)]
        g.tube(wpts, 0.24, 4, "MAT_Steel", cap_start=False, cap_end=False)
    g.tube([_pw(i / wu_s, 0.0) for i in range(wu_s + 1)], 0.38, 5, "MAT_Steel")

    # Glazed link concourse gallery physically connecting Swimming Hall to Main Arena
    link_c = Vector(((cx - 38.0 + pool_cx + 18.0) * 0.5, (cy + pool_cy) * 0.5, base_z + 4.4))
    _box(g, link_c, (9.5, 6.2, 2.8), "MAT_SkyGlass")
    _box(g, link_c + Vector((0, 0, 2.95)), (10.2, 6.8, 0.34), "MAT_Steel")
    _box(g, link_c + Vector((0, 0, -2.55)), (10.0, 6.6, 0.25), "MAT_WarmLobby")


def _add_starlight_bridge(g: pk.PbrGeo, p0: tuple[float, float], p1: tuple[float, float]) -> None:
    """Contemporary Shenzhen Talent Park Starlight Bridge: twin structural white steel arch ribs
    with vertical suspender rods, continuous dark-glass balustrades & teak handrail, cantilevered
    mid-span scenic viewing balconies, and sculpted tapered architectural V-wing piers."""
    a = Vector((p0[0], p0[1], SEA_LEVEL + 1.82))
    b = Vector((p1[0], p1[1], SEA_LEVEL + 1.82))
    delta = b - a
    length = delta.length
    if length < 8.0:
        return
    fwd = delta.normalized()
    right = Vector((fwd.y, -fwd.x, 0.0)).normalized()
    yaw = math.atan2(fwd.y, fwd.x)
    segs = 24
    hw = 3.55
    deck_l, deck_r, arch_l, arch_r = [], [], [], []
    for i in range(segs + 1):
        t = i / segs
        arch = math.sin(t * math.pi) * 4.9
        center = a + fwd * (t * length) + Vector((0.0, 0.0, arch))
        deck_l.append(center - right * hw)
        deck_r.append(center + right * hw)
        # Graceful structural steel arch rib soaring cleanly above the middle span!
        rib_lift = max(0.0, math.sin(t * math.pi)) ** 1.35 * 6.2
        arch_l.append(center - right * (hw + 0.35) + Vector((0, 0, rib_lift - 0.55)))
        arch_r.append(center + right * (hw + 0.35) + Vector((0, 0, rib_lift - 0.55)))

    for i in range(segs):
        # Teak boardwalk center + light granite edge coping strips (+Z CCW)
        g.quad(deck_r[i], deck_r[i + 1], deck_l[i + 1], deck_l[i], "MAT_Wood", [(0, 0), (1.4, 0), (1.4, 0.7), (0, 0.7)])
        drop = Vector((0, 0, -0.78))
        g.quad(deck_l[i] + drop, deck_l[i], deck_l[i + 1], deck_l[i + 1] + drop, "MAT_Steel")
        g.quad(deck_r[i + 1] + drop, deck_r[i + 1], deck_r[i], deck_r[i] + drop, "MAT_Steel")
        g.quad(deck_l[i] + drop, deck_l[i + 1] + drop, deck_r[i + 1] + drop, deck_r[i] + drop, "MAT_BridgeConcrete")
        # Continuous reflective glass balustrade panels on BOTH sides!
        gh0, gh1 = Vector((0, 0, 0.14)), Vector((0, 0, 1.04))
        g.quad(deck_l[i] + gh0, deck_l[i + 1] + gh0, deck_l[i + 1] + gh1, deck_l[i] + gh1, "MAT_SkyGlass")
        g.quad(deck_r[i + 1] + gh0, deck_r[i] + gh0, deck_r[i] + gh1, deck_r[i + 1] + gh1, "MAT_SkyGlass")

    # Twin sweeping structural white steel arch ribs + overhead tie struts + suspender cables!
    g.tube(arch_l, 0.24, 6, "MAT_Steel")
    g.tube(arch_r, 0.24, 6, "MAT_Steel")
    for hi in range(4, segs - 3, 2):
        g.tube([deck_l[hi], arch_l[hi]], 0.055, 4, "MAT_Cable")
        g.tube([deck_r[hi], arch_r[hi]], 0.055, 4, "MAT_Cable")
    for ti in (8, 12, 16):
        g.tube([arch_l[ti], arch_r[ti]], 0.16, 5, "MAT_Steel")

    # Warm teak handrail & brushed-steel stanchion posts
    g.tube([p + Vector((0, 0, 1.10)) for p in deck_l], 0.075, 4, "MAT_Wood")
    g.tube([p + Vector((0, 0, 1.10)) for p in deck_r], 0.075, 4, "MAT_Wood")
    for i in range(0, segs + 1, 2):
        for side_pts in (deck_l, deck_r):
            _box(g, side_pts[i] + Vector((0, 0, 0.56)), (0.045, 0.045, 0.56), "MAT_Anthracite", rot_z=yaw)

    # Cantilevered mid-span curved viewing overlook balconies on both sides of the crest!
    mid_c = (deck_l[segs // 2] + deck_r[segs // 2]) * 0.5
    for sgn in (-1.0, 1.0):
        bal_c = mid_c + right * (sgn * (hw + 1.35)) + Vector((0, 0, -0.18))
        _add_chamfered_prism(g, bal_c, 3.4, 1.45, 0.24, 0.75, "MAT_Wood", rot_z=yaw)
        _box(g, bal_c + right * (sgn * 1.32) + Vector((0, 0, 0.68)), (2.7, 0.05, 0.46), "MAT_SkyGlass", rot_z=yaw)
        _box(g, bal_c + right * (sgn * 1.32) + Vector((0, 0, 1.16)), (2.8, 0.08, 0.05), "MAT_Wood", rot_z=yaw)
        # Bench seated cleanly inside overlook facing out toward the lake (never clips rail!)
        _add_coastal_bench(g, bal_c - right * (sgn * 0.22) + Vector((0, 0, 0.24)), yaw + (-math.pi * 0.5 if sgn > 0 else math.pi * 0.5))

    # Crisp granite bridgehead abutments anchoring BOTH shores
    for end_pt in (a, b):
        _add_chamfered_prism(g, Vector((end_pt.x, end_pt.y, SEA_LEVEL + 1.55)), 5.8, 5.2, 0.78, 0.9, "MAT_CityGround", rot_z=yaw)

    # Sleek angled modern architectural LED light standards along the deck edge
    for i in range(3, segs - 2, 4):
        for side_pts, sgn in ((deck_l, -1.0), (deck_r, 1.0)):
            base = side_pts[i]
            elbow = base + right * (sgn * 0.45) + Vector((0, 0, 3.8))
            tip = base - right * (sgn * 0.40) + Vector((0, 0, 4.35))
            g.tube([base, elbow, tip], [0.09, 0.065, 0.045], 4, "MAT_Anthracite")
            _box(g, tip + Vector((0, 0, -0.05)), (0.28, 0.11, 0.03), "MAT_WarmBulb", rot_z=yaw)

    # Sculpted tapered architectural V-wing concrete piers with chamfered cutwaters (NO dark cubes!)
    for frac in (0.28, 0.72):
        cp = a + fwd * (frac * length) + Vector((0, 0, math.sin(frac * math.pi) * 4.9 - 0.75))
        h_p = cp.z - (SEA_LEVEL - 1.5)
        _add_chamfered_prism(g, Vector((cp.x, cp.y, (SEA_LEVEL - 1.5) + h_p * 0.5)), 1.35, 3.25, h_p * 0.5, 0.55, "MAT_BridgeConcrete", rot_z=yaw, taper_top=1.18)
        _add_chamfered_prism(g, Vector((cp.x, cp.y, SEA_LEVEL + 0.15)), 1.85, 3.85, 0.55, 0.75, "MAT_Limestone", rot_z=yaw)


def _add_talent_pavilion_on_peninsula(g: pk.PbrGeo, bank_xy: tuple[float, float], pav_xy: tuple[float, float]) -> None:
    """Modern Lingnan Double-Eave Waterfront Tea Pavilion seated on a stepped granite terrace islet:
    glazed octagonal tea-house core w/ warm lantern glow, bronze mullions & louver screens,
    broad lower cantilevered roof w/ warm teak timber soffit, illuminated clerestory band,
    flared upper hip roof w/ bronze ridge ribs, and glass-balustrade timber boardwalk jetty."""
    px, py = pav_xy
    bx, by = bank_xy
    bz = SEA_LEVEL + 1.88
    # Stepped granite & limestone terrace islet reaching down to lakebed + low seating perimeter curb
    g.revolve_z([(10.2, -1.8), (9.4, 0.25), (8.9, 0.40)], 12, "MAT_Concrete", center=(px, py, bz), cap_top=True, uv_scale=0.10)
    g.revolve_z([(8.7, 0.42), (8.3, 0.54)], 12, "MAT_CityGround", center=(px, py, bz), cap_top=True, uv_scale=0.08)
    g.revolve_z([(8.45, 0.54), (8.45, 0.92), (7.95, 0.92), (7.95, 0.54)], 12, "MAT_Limestone", center=(px, py, bz), cap_top=False, uv_scale=0.12)

    # Timber boardwalk jetty with reflective glass balustrades & bronze posts linking to east bank
    a = Vector((bx, by, bz + 0.36))
    b = Vector((px, py, bz + 0.36))
    dv = b - a
    ln = dv.length
    if ln > 2.0:
        fw = dv.normalized()
        rh = Vector((fw.y, -fw.x, 0.0)).normalized()
        hw = 2.2
        g.quad(a + rh * hw, b + rh * hw, b - rh * hw, a - rh * hw, "MAT_Wood", [(0, 0), (ln * 0.2, 0), (ln * 0.2, 1.0), (0, 1.0)])
        g.quad(a - rh * hw, b - rh * hw, b - rh * hw + Vector((0, 0, -0.52)), a - rh * hw + Vector((0, 0, -0.52)), "MAT_BronzeMetal")
        g.quad(b + rh * hw, a + rh * hw, a + rh * hw + Vector((0, 0, -0.52)), b + rh * hw + Vector((0, 0, -0.52)), "MAT_BronzeMetal")
        # Glass balustrade panels + warm teak top rail
        gh0, gh1 = Vector((0, 0, 0.12)), Vector((0, 0, 0.92))
        g.quad(a - rh * hw + gh0, b - rh * hw + gh0, b - rh * hw + gh1, a - rh * hw + gh1, "MAT_SkyGlass")
        g.quad(b + rh * hw + gh0, a + rh * hw + gh0, a + rh * hw + gh1, b + rh * hw + gh1, "MAT_SkyGlass")
        g.tube([a - rh * hw + Vector((0, 0, 0.96)), b - rh * hw + Vector((0, 0, 0.96))], 0.065, 4, "MAT_Wood")
        g.tube([a + rh * hw + Vector((0, 0, 0.96)), b + rh * hw + Vector((0, 0, 0.96))], 0.065, 4, "MAT_Wood")

    # Recessed octagonal luxury glass-and-limestone tea-house core + bronze colonnade & wood louver screens!
    g.revolve_z([(4.85, 0.54), (4.85, 4.65)], 8, "MAT_RetailPodium", center=(px, py, bz), cap_top=False, explicit_uv=True, u_repeat=4.0, v_repeat=1.0)
    for pi in range(8):
        pa = pi * (2.0 * math.pi / 8.0)
        ca, sa = math.cos(pa), math.sin(pa)
        # Outer freestanding colonnade columns supporting the wide lower shade eave
        cb = Vector((px + ca * 6.05, py + sa * 6.05, bz + 0.52))
        g.tube([cb, cb + Vector((0, 0, 4.35))], [0.22, 0.17], 5, "MAT_BronzeMetal")
        # Inner glass-wall bronze mullion posts + subtle vertical architectural wood louver screen on alternating bays
        cm = Vector((px + ca * 4.92, py + sa * 4.92, bz + 2.60))
        _box(g, cm, (0.12, 0.12, 2.08), "MAT_BronzeMetal", rot_z=pa)
        if pi % 2 == 0:
            pa_mid = pa + math.pi / 8.0
            for li in (-0.85, 0.0, 0.85):
                lp = Vector((px + math.cos(pa_mid) * 5.08 - math.sin(pa_mid) * li, py + math.sin(pa_mid) * 5.08 + math.cos(pa_mid) * li, bz + 2.60))
                _box(g, lp, (0.06, 0.18, 2.02), "MAT_Wood", rot_z=pa_mid)

    # Tier 1: Broad cantilevered lower overhanging eave w/ visible warm-teak timber soffit & bronze fascia!
    g.revolve_z([(8.55, 4.78), (4.45, 5.20)], 8, "MAT_Wood", center=(px, py, bz), cap_bottom=False, cap_top=False)
    g.revolve_z([(8.65, 4.76), (8.65, 5.02), (8.35, 5.14)], 8, "MAT_BronzeMetal", center=(px, py, bz), cap_top=False)
    g.revolve_z([(8.45, 5.12), (4.65, 6.22)], 8, "MAT_Anthracite", center=(px, py, bz), cap_top=True)

    # Warm illuminated clerestory lantern tier framed by crisp bronze mullions!
    g.revolve_z([(4.42, 6.15), (4.42, 7.25)], 8, "MAT_WarmLobby", center=(px, py, bz), cap_top=False)
    for pi in range(16):
        pa = pi * (2.0 * math.pi / 16.0)
        _box(g, Vector((px + math.cos(pa) * 4.52, py + math.sin(pa) * 4.52, bz + 6.70)), (0.08, 0.10, 0.56), "MAT_BronzeMetal", rot_z=pa)

    # Tier 2: Sleek flared upper cantilevered Lingnan hip roof w/ bronze ridge ribs & slender architectural finial!
    g.revolve_z([(6.15, 7.22), (3.85, 7.45)], 8, "MAT_Wood", center=(px, py, bz), cap_bottom=False)
    g.revolve_z([(6.22, 7.20), (6.22, 7.42)], 8, "MAT_BronzeMetal", center=(px, py, bz), cap_top=False)
    g.revolve_z([(6.15, 7.40), (3.85, 8.45), (1.35, 9.35), (0.18, 9.85)], 8, "MAT_Anthracite", center=(px, py, bz), cap_top=True)
    for pi in range(8):
        pa = pi * (2.0 * math.pi / 8.0)
        ca, sa = math.cos(pa), math.sin(pa)
        g.tube([Vector((px + ca * 6.25, py + sa * 6.25, bz + 7.42)), Vector((px + ca * 0.18, py + sa * 0.18, bz + 9.90))], [0.11, 0.06], 4, "MAT_BronzeMetal")
    g.tube([Vector((px, py, bz + 9.75)), Vector((px, py, bz + 10.95))], [0.14, 0.03], 5, "MAT_ChampagneMetal")


def _add_shenzhen_bay_bridge(g: pk.PbrGeo) -> None:
    """Iconic sweeping curved Shenzhen Bay Highway Bridge arcing SSE across the open bay
    toward Hong Kong: recessed concrete box girder, sleek chamfered hammerhead T-piers,
    sculpted faceted tapering concrete A-frame cable-stayed pylons, dense 14-pair harp-fan
    stay cables per pylon, highway lighting masts, and cruising EV sedans."""
    segs = 38
    hw = 9.5
    hw_girder = hw - 1.45

    def _bridge_pt(t: float) -> Vector:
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
        if i % 2 == 0:
            g.quad(a + ra * 0.14 + Vector((0, 0, 0.05)), b + rb * 0.14 + Vector((0, 0, 0.05)), b - rb * 0.14 + Vector((0, 0, 0.05)), a - ra * 0.14 + Vector((0, 0, 0.05)), "MAT_LineWhite")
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

        if i % 3 == 1 and 2 <= i <= segs - 2:
            for side_pt, sgn in ((al, -1.0), (ar, 1.0)):
                inward = -sgn * ra
                g.tube([side_pt + par_h, side_pt + par_h + Vector((0, 0, 4.4)), side_pt + par_h + inward * 1.1 + Vector((0, 0, 4.8))], [0.09, 0.06, 0.04], 4, "MAT_Anthracite")

        # Crisp chamfered concrete abutments & sleek tapered hammerhead T-piers (10x leaner & sharper!)
        if i == 0 or i == segs - 1:
            end_i = 0 if i == 0 else segs
            ep = pts_c[end_i]
            yaw_e = math.atan2(f_vecs[end_i].y, f_vecs[end_i].x)
            h_ab = max(2.8, ep.z - (SEA_LEVEL - 2.2))
            _add_chamfered_prism(g, Vector((ep.x, ep.y, (SEA_LEVEL - 2.2) + h_ab * 0.5)), 4.8, hw + 1.4, h_ab * 0.5, 0.65, "MAT_BridgeConcrete", rot_z=yaw_e)
            if i == 0:
                back_pt = ep - f_vecs[0] * 14.0
                _add_chamfered_prism(g, Vector((back_pt.x, back_pt.y, SEA_LEVEL + 0.35)), 12.5, hw + 1.8, 2.35, 0.75, "MAT_Concrete", rot_z=yaw_e)
        if i % 3 == 0 and 0 < i < segs:
            yaw_p = math.atan2(f_vecs[i].y, f_vecs[i].x)
            cap_z = a.z - 2.95
            _add_chamfered_prism(g, Vector((a.x, a.y, cap_z)), 1.20, hw_girder + 0.65, 0.72, 0.35, "MAT_BridgeConcrete", rot_z=yaw_p, taper_top=1.06)
            for sgn in (-0.54, 0.54):
                pp = a + ra * (sgn * hw)
                h_pier = cap_z - 0.5 - (SEA_LEVEL - 1.6)
                _add_chamfered_prism(g, Vector((pp.x, pp.y, (SEA_LEVEL - 1.6) + h_pier * 0.5)), 1.05, 1.48, h_pier * 0.5, 0.34, "MAT_BridgeConcrete", rot_z=yaw_p, taper_top=0.88)
                _add_chamfered_prism(g, Vector((pp.x, pp.y, SEA_LEVEL + 0.35)), 1.68, 2.10, 0.75, 0.62, "MAT_BridgeConcrete", rot_z=yaw_p)

    # Twin sculpted faceted tapering concrete A-frame cable-stayed pylons + 14 pairs dense stay cables!
    for idx_frac, tilt_sign in ((0.34, -1.0), (0.62, 1.0)):
        idx = int(segs * idx_frac)
        base = pts_c[idx]
        fwd = f_vecs[idx]
        right = r_vecs[idx]
        yaw_pyl = math.atan2(fwd.y, fwd.x)
        tower_h = 74.0
        tilt_vec = fwd * (tilt_sign * 9.5)
        p_top = base + tilt_vec + Vector((0, 0, tower_h))
        for sgn in (-1.0, 1.0):
            caisson = base + right * (sgn * (hw + 3.1)) + Vector((0, 0, SEA_LEVEL - base.z - 1.5))
            lower_w = base + right * (sgn * (hw + 2.3)) + tilt_vec * 0.08 + Vector((0, 0, 2.0))
            waist = base + right * (sgn * (hw + 1.45)) + tilt_vec * 0.28 + Vector((0, 0, 21.0))
            upper_t = p_top + right * (sgn * 0.75) + Vector((0, 0, -4.0))
            # Crisp 4-sided faceted architectural concrete pylon leg (not a skinny round pipe!)
            g.tube([caisson, lower_w, waist, upper_t, p_top], [2.95, 2.65, 2.25, 1.55, 1.25], 4, "MAT_BridgeConcrete")
            _add_chamfered_prism(g, Vector((caisson.x, caisson.y, SEA_LEVEL + 0.75)), 4.0, 4.6, 1.45, 1.15, "MAT_BridgeConcrete", rot_z=yaw_pyl)
        # Dual architectural structural cross-beams (deck support strut + upper waist tie beam) + crown cap!
        _add_chamfered_prism(g, base + tilt_vec * 0.08 + Vector((0, 0, -2.2)), 1.65, hw + 2.6, 1.15, 0.35, "MAT_BridgeConcrete", rot_z=yaw_pyl)
        _add_chamfered_prism(g, base + tilt_vec * 0.28 + Vector((0, 0, 21.0)), 1.45, hw + 1.8, 1.25, 0.35, "MAT_Steel", rot_z=yaw_pyl)
        _add_chamfered_prism(g, base + tilt_vec * 0.68 + Vector((0, 0, 49.0)), 1.15, (hw + 1.0) * 0.52, 0.95, 0.28, "MAT_Steel", rot_z=yaw_pyl)
        _add_chamfered_prism(g, p_top + Vector((0, 0, 1.2)), 1.65, 1.85, 1.35, 0.45, "MAT_Steel", rot_z=yaw_pyl, taper_top=0.55)
        g.tube([p_top + Vector((0, 0, 2.4)), p_top + Vector((0, 0, 8.2))], [0.22, 0.05], 4, "MAT_Steel")

        # Dense 14-pair (28 cables per pylon!) harp-fan stay cables anchored symmetrically along the upper pylon!
        for k_c in range(1, 8):
            frac = k_c / 7.0
            for dir_sgn in (-1.0, 1.0):
                t_deck = max(0.03, min(0.97, idx_frac + dir_sgn * (0.024 + frac * 0.195)))
                deck_pt = _bridge_pt(t_deck)
                i_near = min(segs, max(0, int(round(t_deck * segs))))
                rh_d = r_vecs[i_near]
                for side_sgn in (-1.0, 1.0):
                    waist = base + right * (side_sgn * (hw + 1.45)) + tilt_vec * 0.28 + Vector((0, 0, 21.0))
                    anchor_tower = waist.lerp(p_top, 0.26 + 0.68 * frac)
                    anchor_deck = deck_pt + rh_d * (side_sgn * (hw - 0.55)) + Vector((0, 0, 0.95))
                    g.tube([anchor_deck, anchor_tower], 0.15, 3, "MAT_Cable", cap_start=False, cap_end=False)

    # Modern electric sedans cruising both bridge lanes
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
    """Flagship architectural Shenzhen Bay twin-wing motorsport race gantry with stepped
    granite anchor plinths, steel truss cross-bracing, aero canopy & overhead floodlight pods."""
    hw = st["road_width"] * 0.5 + st["shoulder_width"] + 2.45
    rh = ft._flat_right(st)
    tf = ft._flat_tangent(st)
    p = st["pos_b"]
    rz = ft._face_dir(tf.x, tf.y)
    for side in (-1.0, 1.0):
        base = p + rh * (side * hw)
        foot_f = base + tf * 1.95 + Vector((0, 0, -0.4))
        foot_b = base - tf * 1.95 + Vector((0, 0, -0.4))
        mid_f = base + tf * 0.72 + Vector((0, 0, 5.2))
        mid_b = base - tf * 0.72 + Vector((0, 0, 5.2))
        top_in = base - rh * (side * 0.55) + Vector((0, 0, 10.6))
        g.tube([foot_f, mid_f, top_in], [0.58, 0.44, 0.36], 6, "MAT_Steel")
        g.tube([foot_b, mid_b, top_in], [0.58, 0.44, 0.36], 6, "MAT_Steel")
        # Structural truss cross-bracing & gusset beams tying the A-frame legs
        g.tube([foot_f + Vector((0, 0, 1.4)), mid_b], 0.12, 4, "MAT_Anthracite")
        g.tube([foot_b + Vector((0, 0, 1.4)), mid_f], 0.12, 4, "MAT_Anthracite")
        g.tube([mid_f, mid_b], 0.16, 4, "MAT_Anthracite")
        # Stepped chamfered limestone + dark steel anchor pedestal plinth
        _add_chamfered_prism(g, base + Vector((0, 0, 0.18)), 1.32, 2.55, 0.58, 0.25, "MAT_Limestone", rot_z=rz)
        _add_chamfered_prism(g, base + Vector((0, 0, 0.86)), 1.05, 2.25, 0.16, 0.18, "MAT_Anthracite", rot_z=rz)
        g.tube([base - rh * (side * 0.5) + Vector((0, 0, 1.2)), top_in - rh * (side * 0.28) - Vector((0, 0, 0.6))], [0.18, 0.12], 5, "MAT_CyanAccent")
        # Sleek brushed-steel spire finial
        g.tube([top_in, top_in + Vector((0, 0, 3.0))], [0.12, 0.04], 5, "MAT_ChampagneMetal")

    # Overhead curved spoiler banner beam + brushed aluminum end-cap fins
    half_h = 2.05
    th = 0.52
    z_mid = 8.05
    L = p + rh * (-(hw - 0.35))
    R = p + rh * (hw - 0.35)
    _box(g, p + Vector((0, 0, z_mid)), (hw - 0.45, th * 0.86, half_h + 0.18), "MAT_Anthracite", rot_z=rz)
    for side in (-1.0, 1.0):
        _box(g, p + rh * (side * (hw - 0.45)) + Vector((0, 0, z_mid)), (0.28, th * 1.35, half_h + 0.36), "MAT_Steel", rot_z=rz)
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
    # Sculpted curved wing canopy + 3 overhead motorsport LED floodlight pods + timing housing!
    arch_pts = []
    for k in range(13):
        u = -1.0 + 2.0 * k / 12.0
        arch_pts.append(p + rh * (u * (hw + 0.6)) + Vector((0, 0, z_mid + half_h + 0.55 + (1.0 - u * u) * 1.45)))
    g.tube(arch_pts, 0.28, 6, "MAT_Steel")
    g.tube([L + Vector((0, 0, z_mid + half_h + 0.24)), R + Vector((0, 0, z_mid + half_h + 0.24))], 0.16, 6, "MAT_ChampagneMetal")
    g.tube([L + Vector((0, 0, z_mid - half_h - 0.22)), R + Vector((0, 0, z_mid - half_h - 0.22))], 0.16, 6, "MAT_CyanAccent")
    for u_pod in (-0.52, 0.0, 0.52):
        pod_z = z_mid + half_h + 0.45 + (1.0 - u_pod * u_pod) * 1.30
        pod_p = p + rh * (u_pod * (hw - 0.8)) + Vector((0, 0, pod_z))
        _box(g, pod_p, (0.95 if u_pod == 0.0 else 0.58, 0.52, 0.24), "MAT_Anthracite", rot_z=rz)
        _box(g, pod_p + Vector((0, 0, -0.26)), (0.78 if u_pod == 0.0 else 0.44, 0.36, 0.04), "MAT_WarmBulb", rot_z=rz)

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


def _add_rooftop_helipad_and_hvac(
    g: pk.PbrGeo,
    bcx: float,
    bcy: float,
    z_roof: float,
    r_avg: float,
    yaw: float,
    *,
    with_helipad: bool = False,
) -> None:
    """Crisp rooftop mechanical louver enclosures & optional circular helipad visible from drone/TV cams."""
    ca, sa = math.cos(yaw), math.sin(yaw)
    ax = Vector((ca, sa, 0.0))
    ay = Vector((-sa, ca, 0.0))
    if with_helipad and r_avg >= 7.5:
        hr = min(5.4, r_avg * 0.52)
        g.revolve_z([(hr, 0.0), (hr, 0.32), (hr * 0.94, 0.34)], 16, "MAT_Concrete", center=(bcx, bcy, z_roof), cap_top=True, uv_scale=0.12)
        # White circular helipad safety ring + crisp H marking
        ring_pts = [
            Vector((bcx + math.cos(2.0 * math.pi * k / 16) * (hr * 0.76), bcy + math.sin(2.0 * math.pi * k / 16) * (hr * 0.76), z_roof + 0.38))
            for k in range(17)
        ]
        g.tube(ring_pts, 0.14, 3, "MAT_LineWhite")
        bar_l = hr * 0.42
        bar_w = hr * 0.26
        _box(g, Vector((bcx, bcy, z_roof + 0.39)) + ax * (-bar_w), (0.18, bar_l, 0.03), "MAT_LineWhite", rot_z=yaw)
        _box(g, Vector((bcx, bcy, z_roof + 0.39)) + ax * bar_w, (0.18, bar_l, 0.03), "MAT_LineWhite", rot_z=yaw)
        _box(g, Vector((bcx, bcy, z_roof + 0.39)), (bar_w, 0.18, 0.03), "MAT_LineWhite", rot_z=yaw)
    else:
        # Twin rooftop HVAC chiller enclosures + louvered service screen
        sz = min(2.6, max(1.3, r_avg * 0.22))
        for sgn in (-0.85, 0.85):
            c = Vector((bcx, bcy, z_roof + 0.85)) + ax * (sgn * sz * 1.1) + ay * (0.25 * sz)
            _box(g, c, (sz * 0.85, sz * 0.58, 0.85), "MAT_DarkLouver", rot_z=yaw)
            _box(g, c + Vector((0, 0, 0.88)), (sz * 0.90, sz * 0.62, 0.08), "MAT_Steel", rot_z=yaw)


def _add_houhai_tower(
    g: pk.PbrGeo,
    fp: list[tuple[float, float]],
    base_z: float,
    h_world: float,
    kind: str,
    idx: int,
) -> None:
    """High-detail OSM-footprint Houhai CBD architecture with 6 distinct Shenzhen archetypes:
    double-height MixC stone-and-glass colonnade podiums, cantilevered entrance marquees,
    3D corner pilasters & exoskeleton fins, recessed dark-louver refuge floors (避难层),
    stepped setbacks, residential balcony eyebrows, and sculpted slanted/louvered/portal crowns."""
    poly = _clean_ccw_poly(fp)
    if len(poly) < 3:
        return
    bcx, bcy = _centroid(poly)
    n = len(poly)
    r_avg = sum(math.hypot(p[0] - bcx, p[1] - bcy) for p in poly) / n

    # Analyze polygon edges to locate front facade (longest edge) & major building axis
    edges = []
    for i in range(n):
        a, b = poly[i], poly[(i + 1) % n]
        dx, dy = b[0] - a[0], b[1] - a[1]
        ln = math.hypot(dx, dy)
        if ln > 0.5:
            # CCW polygon -> outward normal is (dy/ln, -dx/ln)
            edges.append((ln, i, a, b, dx / ln, dy / ln, dy / ln, -dx / ln))
    if not edges:
        return
    edges_sorted = sorted(edges, key=lambda e: -e[0])
    longest = edges_sorted[0]
    major_yaw = math.atan2(longest[5], longest[4])

    # Architectural palette & archetype assignment (zero cookie-cutter monotony!)
    if kind == "residential":
        side_mat = "MAT_Residential"
        trim_mat = "MAT_Limestone"
        accent_mat = "MAT_BronzeMetal"
        u_sc, v_sc = 0.048, 0.044
    elif kind == "supertall":
        side_mat = ("MAT_GlassChampagne", "MAT_GlassSilver", "MAT_GlassBlue", "MAT_GlassTeal")[idx % 4]
        trim_mat = "MAT_ChampagneMetal" if side_mat == "MAT_GlassChampagne" else ("MAT_Steel", "MAT_ChampagneMetal", "MAT_Anthracite")[idx % 3]
        accent_mat = "MAT_ChampagneMetal" if trim_mat == "MAT_Anthracite" else "MAT_Steel"
        u_sc, v_sc = 0.032, 0.026
    elif kind == "highrise":
        side_mat = ("MAT_GlassBlue", "MAT_GlassChampagne", "MAT_GlassTeal", "MAT_GlassSilver")[idx % 4]
        trim_mat = "MAT_ChampagneMetal" if side_mat == "MAT_GlassChampagne" else ("MAT_Steel", "MAT_Limestone", "MAT_Anthracite")[idx % 3]
        accent_mat = "MAT_BronzeMetal" if trim_mat == "MAT_Limestone" else "MAT_ChampagneMetal"
        u_sc, v_sc = 0.038, 0.031
    else:
        side_mat = ("MAT_GlassChampagne", "MAT_GlassTeal", "MAT_GlassSilver", "MAT_GlassBlue")[idx % 4]
        trim_mat = "MAT_Limestone" if idx % 2 == 0 else "MAT_ChampagneMetal"
        accent_mat = "MAT_BronzeMetal"
        u_sc, v_sc = 0.044, 0.036

    # 1. TRUE 3D ARCHITECTURAL PODIUM (MixC travertine colonnade + recessed retail glazing + canopy!)
    pod_h = min(8.6, max(5.4, h_world * 0.145))
    plinth_fp = _poly_scale(poly, 1.16, bcx, bcy)
    _extrude_footprint(g, plinth_fp, base_z - 0.55, base_z + 0.42, "MAT_Concrete", "MAT_CityGround", u_scale=0.06, v_scale=0.12)

    # Recessed double-height luxury MixC storefront fitted cleanly 0..1 vertically!
    store_fp = _poly_scale(poly, 1.07, bcx, bcy)
    store_h = max(3.6, pod_h - 1.00)
    _extrude_footprint(
        g, store_fp, base_z + 0.40, base_z + 0.40 + store_h,
        "MAT_RetailPodium", "MAT_Concrete",
        u_scale=0.072, v_scale=1.0 / store_h,
    )

    # Freestanding 3D perimeter colonnade piers standing proud around the glazed storefront
    col_fp = _poly_scale(poly, 1.135, bcx, bcy)
    col_mat = "MAT_Limestone" if (kind in ("residential", "midrise") or idx % 3 == 0) else trim_mat
    col_step = max(1, (n + 5) // 6)
    col_placed = 0
    for ci in range(0, n, col_step):
        if col_placed >= 6:
            break
        px, py = col_fp[ci]
        _box(g, Vector((px, py, base_z + 0.40 + store_h * 0.5)), (0.46, 0.46, store_h * 0.52), col_mat, rot_z=major_yaw)
        col_placed += 1
    # Mid-span colonnade columns along the longest front facade
    if longest[0] >= 15.0:
        _, _, a_l, b_l, tx_l, ty_l, nx_l, ny_l = longest
        mid_n = 2 if longest[0] >= 25.0 else 1
        for mi in range(1, mid_n + 1):
            t = mi / (mid_n + 1)
            mx = a_l[0] + (b_l[0] - a_l[0]) * t
            my = a_l[1] + (b_l[1] - a_l[1]) * t
            px = bcx + (mx - bcx) * 1.135
            py = bcy + (my - bcy) * 1.135
            _box(g, Vector((px, py, base_z + 0.40 + store_h * 0.5)), (0.40, 0.40, store_h * 0.52), col_mat, rot_z=major_yaw)

    # Bold podium cornice slab + metallic fascia trim + rooftop terrace green strip on wider podiums
    cornice_fp = _poly_scale(poly, 1.158, bcx, bcy)
    _extrude_footprint(g, cornice_fp, base_z + pod_h - 0.62, base_z + pod_h + 0.36, col_mat, "MAT_CityGround", u_scale=0.06, v_scale=0.14)
    trim_fp = _poly_scale(poly, 1.168, bcx, bcy)
    _extrude_footprint(g, trim_fp, base_z + pod_h + 0.10, base_z + pod_h + 0.42, accent_mat, "MAT_Concrete", u_scale=0.08, v_scale=0.18)
    if r_avg >= 9.0:
        garden_fp = _poly_scale(poly, 1.125, bcx, bcy)
        _add_flat_polygon_fan(g, garden_fp, base_z + pod_h + 0.44, "MAT_Grass", uv_scale=0.06)

    # Cantilevered glass-and-metal entrance drop-off marquee canopy on the primary facade!
    ln_l, _, a_l, b_l, tx_l, ty_l, nx_l, ny_l = longest
    can_w = min(ln_l * 0.36, 7.2)
    can_d = 1.45
    mid_x = (a_l[0] + b_l[0]) * 0.5
    mid_y = (a_l[1] + b_l[1]) * 0.5
    # Seat marquee cleanly outside the 1.135x colonnade line
    edge_out = Vector((bcx + (mid_x - bcx) * 1.13, bcy + (mid_y - bcy) * 1.13, base_z + 4.25)) + Vector((nx_l, ny_l, 0.0)) * can_d
    _box(g, edge_out, (can_w, can_d, 0.16), accent_mat, rot_z=major_yaw)
    _box(g, edge_out + Vector((0, 0, 0.14)), (can_w * 0.92, can_d * 0.86, 0.04), "MAT_SkyGlass", rot_z=major_yaw)
    _box(g, edge_out + Vector((0, 0, -0.17)), (can_w * 0.86, can_d * 0.72, 0.03), "MAT_WarmLobby", rot_z=major_yaw)

    # 2. MAIN SHAFT WITH 3D RECESSED REFUGE FLOORS (避难层) & STEPPED SETBACKS!
    shaft_z0 = base_z + pod_h + 0.36
    has_setback = (h_world >= 52.0 and kind in ("supertall", "highrise") and idx % 2 == 0)
    z_setback = base_z + h_world * 0.79 if has_setback else base_z + h_world
    shaft_fp_top = _poly_scale(poly, 0.84, bcx, bcy) if has_setback else poly

    def _extrude_shaft_with_refuges(cur_fp: list[tuple[float, float]], z_start: float, z_end: float, ref_fracs: tuple[float, ...]) -> None:
        cur_z = z_start
        span = z_end - z_start
        for rf in ref_fracs:
            rz0 = z_start + span * rf
            rz1 = rz0 + 2.15
            if rz0 <= cur_z + 4.0 or rz1 >= z_end - 4.0:
                continue
            _extrude_footprint(g, cur_fp, cur_z, rz0, side_mat, "MAT_Concrete", u_scale=u_sc, v_scale=v_sc)
            # Lower & upper architectural aluminum spandrel eyebrows framing the recessed refuge floor
            ledge_fp = _poly_scale(cur_fp, 1.022, bcx, bcy)
            _extrude_footprint(g, ledge_fp, rz0 - 0.18, rz0 + 0.24, trim_mat, "MAT_Concrete", u_scale=0.06, v_scale=0.14)
            inset_fp = _poly_scale(cur_fp, 0.955, bcx, bcy)
            _extrude_footprint(g, inset_fp, rz0 + 0.20, rz1 - 0.20, "MAT_DarkLouver", "MAT_Concrete", u_scale=0.08, v_scale=0.16)
            _extrude_footprint(g, ledge_fp, rz1 - 0.24, rz1 + 0.18, trim_mat, "MAT_Concrete", u_scale=0.06, v_scale=0.14)
            cur_z = rz1 + 0.14
        _extrude_footprint(g, cur_fp, cur_z, z_end, side_mat, "MAT_Concrete", u_scale=u_sc, v_scale=v_sc)

    if h_world >= 72.0:
        ref_bands = (0.36, 0.68) if not has_setback else (0.46,)
    elif h_world >= 34.0:
        ref_bands = (0.54,)
    else:
        ref_bands = ()
    _extrude_shaft_with_refuges(poly, shaft_z0, z_setback, ref_bands)

    # 3. 3D FACADE ARTICULATION (balcony eyebrows / vertical exoskeleton fins / corner pilasters!)
    if kind == "residential":
        # Protruding horizontal limestone balcony slab eyebrows every ~7.5m + bronze corner blades!
        n_eyebrows = min(4, max(2, int((z_setback - shaft_z0) / 7.8)))
        lip_fp = _poly_scale(poly, 1.034, bcx, bcy)
        for bi in range(1, n_eyebrows + 1):
            zb = shaft_z0 + (z_setback - shaft_z0) * (bi / (n_eyebrows + 0.5))
            _extrude_footprint(g, lip_fp, zb, zb + 0.36, "MAT_Limestone", "MAT_Concrete", u_scale=0.06, v_scale=0.15)
        c_step = max(1, (n + 3) // 4)
        for ci in range(0, n, c_step):
            px, py = poly[ci]
            _box(g, Vector((px, py, (shaft_z0 + z_setback) * 0.5)), (0.34, 0.34, (z_setback - shaft_z0) * 0.5), "MAT_BronzeMetal", rot_z=major_yaw)
    elif h_world >= 28.0 and idx % 3 == 0:
        # Vertical-Fin Exoskeleton HQ: projecting 3D structural aluminum fins along the 2 longest facades!
        fin_h = (z_setback - shaft_z0) * 0.5
        fin_zc = (shaft_z0 + z_setback) * 0.5
        fins_added = 0
        for edge in edges_sorted[:2]:
            ln_e, _, ae, be, txe, tye, nxe, nye = edge
            if ln_e < 9.0:
                continue
            yaw_e = math.atan2(tye, txe)
            n_f = min(4, max(2, int(ln_e / 5.5)))
            for fi in range(n_f):
                if fins_added >= 8:
                    break
                tf = (fi + 0.5) / n_f
                fx = ae[0] + (be[0] - ae[0]) * tf + nxe * 0.24
                fy = ae[1] + (be[1] - ae[1]) * tf + nye * 0.24
                _box(g, Vector((fx, fy, fin_zc)), (0.14, 0.36, fin_h), trim_mat, rot_z=yaw_e)
                fins_added += 1
    else:
        # Crisp 3D corner architectural pilasters framing major building edges
        pil_h = (z_setback - shaft_z0) * 0.5
        pil_zc = (shaft_z0 + z_setback) * 0.5
        c_step = max(1, (n + 5) // 6)
        placed = 0
        for ci in range(0, n, c_step):
            if placed >= 6:
                break
            px, py = poly[ci]
            _box(g, Vector((px, py, pil_zc)), (0.42, 0.42, pil_h), trim_mat, rot_z=major_yaw)
            placed += 1
        if kind == "midrise" and (z_setback - shaft_z0) >= 8.0:
            # Mid-level architectural sun-shading cornice belt on midrises
            mid_lip = _poly_scale(poly, 1.03, bcx, bcy)
            zm = (shaft_z0 + z_setback) * 0.5
            _extrude_footprint(g, mid_lip, zm, zm + 0.38, trim_mat, "MAT_Concrete", u_scale=0.06, v_scale=0.14)

    # Upper stepped setback tier + warm glowing sky-terrace transition collar!
    if has_setback:
        terr_par = _poly_scale(poly, 1.028, bcx, bcy)
        _extrude_footprint(g, terr_par, z_setback - 0.25, z_setback + 1.05, trim_mat, "MAT_CityGround", u_scale=0.06, v_scale=0.15)
        glow_collar = _poly_scale(shaft_fp_top, 1.02, bcx, bcy)
        _extrude_footprint(g, glow_collar, z_setback + 0.25, z_setback + 1.35, "MAT_WarmLobby", "MAT_Concrete", u_scale=0.08, v_scale=0.18)
        _extrude_footprint(g, shaft_fp_top, z_setback + 1.30, base_z + h_world, side_mat, "MAT_Concrete", u_scale=u_sc, v_scale=v_sc)

    # 4. SCULPTED ARCHITECTURAL CROWNS (6 distinct profiles — ZERO blank white blocks!)
    top_z = base_z + h_world
    crown_fp_base = shaft_fp_top
    crown_style = idx % 4

    # Crisp perimeter parapet rim on every building
    par_fp = _poly_scale(crown_fp_base, 1.025, bcx, bcy)
    _extrude_footprint(g, par_fp, top_z - 0.25, top_z + 1.15, trim_mat, "MAT_Concrete", u_scale=0.06, v_scale=0.16)

    if kind == "residential":
        # Luxury rooftop sky-garden terrace + dark-bronze architectural pergola trellis!
        _add_flat_polygon_fan(g, _poly_scale(crown_fp_base, 0.92, bcx, bcy), top_z + 1.18, "MAT_Grass", uv_scale=0.08)
        pr = min(4.8, r_avg * 0.48)
        ca, sa = math.cos(major_yaw), math.sin(major_yaw)
        ax, ay = Vector((ca, sa, 0.0)), Vector((-sa, ca, 0.0))
        for sx in (-1.0, 1.0):
            for sy in (-0.7, 0.7):
                p_post = Vector((bcx, bcy, top_z + 2.45)) + ax * (sx * pr) + ay * (sy * pr)
                _box(g, p_post, (0.22, 0.22, 1.30), "MAT_BronzeMetal", rot_z=major_yaw)
        for bi in range(-2, 3):
            b_pos = Vector((bcx, bcy, top_z + 3.80)) + ax * (bi * pr * 0.48)
            _box(g, b_pos, (0.16, pr * 0.85, 0.16), "MAT_BronzeMetal", rot_z=major_yaw)
        _box(g, Vector((bcx, bcy, top_z + 3.94)), (pr * 1.08, pr * 0.76, 0.06), "MAT_SkyGlass", rot_z=major_yaw)
        return

    if h_world < 28.0:
        # Midrise commercial rooftop garden + skylight lounge pavilion
        _add_flat_polygon_fan(g, _poly_scale(crown_fp_base, 0.90, bcx, bcy), top_z + 1.18, "MAT_Grass", uv_scale=0.08)
        sk_fp = _poly_scale(crown_fp_base, 0.46, bcx, bcy)
        _extrude_footprint(g, sk_fp, top_z + 1.15, top_z + 3.4, "MAT_SkyGlass", trim_mat, u_scale=0.08, v_scale=0.14)
        return

    if crown_style == 0:
        # Archetype A/D: SCULPTED SLOPED DIAGONAL GLASS CROWN (iconic Shenzhen Bay skyline!)
        cr_fp = _poly_scale(crown_fp_base, 0.96, bcx, bcy)
        cr_h_min = 2.6
        cr_h_max = min(14.5, max(6.8, h_world * 0.15))
        ca, sa = math.cos(major_yaw + 0.45), math.sin(major_yaw + 0.45)
        projs = [(p[0] - bcx) * ca + (p[1] - bcy) * sa for p in cr_fp]
        p_min, p_max = min(projs), max(projs)
        p_span = max(1e-3, p_max - p_min)
        z1s = [top_z + 1.0 + cr_h_min + ((pr - p_min) / p_span) * (cr_h_max - cr_h_min) for pr in projs]
        _extrude_sloped_footprint(g, cr_fp, top_z + 1.0, z1s, "MAT_SkyGlass", "MAT_DarkLouver", u_scale=0.05, v_scale=0.05)
        # Crisp diagonal metallic cornice rail hugging the slanted roof perimeter!
        rim_pts = [Vector((cr_fp[i][0], cr_fp[i][1], z1s[i] + 0.25)) for i in range(len(cr_fp))]
        rim_pts.append(rim_pts[0])
        g.tube(rim_pts, 0.34, 4, trim_mat)
        # Twin slender stainless steel pinnacle spires at the high corner
        hi_i = projs.index(p_max)
        hi_p = cr_fp[hi_i]
        spire_h = 11.5 if kind == "supertall" else 6.5
        g.tube([Vector((hi_p[0], hi_p[1], z1s[hi_i])), Vector((hi_p[0], hi_p[1], z1s[hi_i] + spire_h))], [0.28, 0.06], 5, "MAT_Steel")
    elif crown_style == 1:
        # Archetype B: OPEN LOUVERED VERTICAL-FIN CROWN CAGE (contemporary Shenzhen HQ signature!)
        core_h = min(8.2, max(4.2, h_world * 0.095))
        core_fp = _poly_scale(crown_fp_base, 0.68, bcx, bcy)
        _extrude_footprint(g, core_fp, top_z + 1.0, top_z + 1.0 + core_h * 0.78, "MAT_DarkLouver", "MAT_Concrete", u_scale=0.08, v_scale=0.14)
        # Perimeter screen of freestanding slender vertical crown fins + crisp top tie-ring!
        cage_fp = _poly_scale(crown_fp_base, 0.99, bcx, bcy)
        fin_top_z = top_z + 1.0 + core_h
        blade_count = 0
        for i in range(len(cage_fp)):
            a, b = cage_fp[i], cage_fp[(i + 1) % len(cage_fp)]
            ln_e = math.hypot(b[0] - a[0], b[1] - a[1])
            yaw_e = math.atan2(b[1] - a[1], b[0] - a[0])
            n_sub = max(1, min(3, int(ln_e / 4.5)))
            for si in range(n_sub):
                if blade_count >= 12:
                    break
                t = (si + 0.5) / n_sub
                bx = a[0] + (b[0] - a[0]) * t
                by = a[1] + (b[1] - a[1]) * t
                _box(g, Vector((bx, by, top_z + 1.0 + core_h * 0.5)), (0.16, 0.52, core_h * 0.52), trim_mat, rot_z=yaw_e)
                blade_count += 1
        tie_pts = [Vector((p[0], p[1], fin_top_z)) for p in cage_fp] + [Vector((cage_fp[0][0], cage_fp[0][1], fin_top_z))]
        g.tube(tie_pts, 0.28, 4, trim_mat)
        _add_rooftop_helipad_and_hvac(g, bcx, bcy, top_z + 1.0 + core_h * 0.78, r_avg * 0.68, major_yaw, with_helipad=False)
    elif crown_style == 2:
        # Archetype C: TWIN-WING ARCHITECTURAL SKY-PORTAL FRAME (proportioned strictly to crown_fp_base!)
        port_h = min(8.2, max(4.4, h_world * 0.095))
        r_crown = sum(math.hypot(p[0] - bcx, p[1] - bcy) for p in crown_fp_base) / len(crown_fp_base)
        lan_fp = _poly_scale(crown_fp_base, 0.64, bcx, bcy)
        _extrude_footprint(g, lan_fp, top_z + 1.0, top_z + 1.0 + port_h * 0.72, "MAT_SkyGlass", "MAT_Concrete", u_scale=0.06, v_scale=0.10)
        glow_fp = _poly_scale(crown_fp_base, 0.67, bcx, bcy)
        _extrude_footprint(g, glow_fp, top_z + 1.0 + port_h * 0.56, top_z + 1.0 + port_h * 0.72, "MAT_WarmLobby", "MAT_Concrete", u_scale=0.08, v_scale=0.16)
        # Sleek flush twin architectural portal wing walls & overhanging top sky-beam (zero mushroom overhang!)
        ca, sa = math.cos(major_yaw), math.sin(major_yaw)
        ax, ay = Vector((ca, sa, 0.0)), Vector((-sa, ca, 0.0))
        span_x = max(3.2, r_crown * 0.64)
        span_y = max(2.8, r_crown * 0.54)
        portal_mat = "MAT_ChampagneMetal" if trim_mat == "MAT_Anthracite" else trim_mat
        for sgn in (-1.0, 1.0):
            wp = Vector((bcx, bcy, top_z + 1.0 + port_h * 0.5)) + ax * (sgn * span_x)
            _box(g, wp, (0.38, span_y, port_h * 0.52), portal_mat, rot_z=major_yaw)
        _box(g, Vector((bcx, bcy, top_z + 1.0 + port_h + 0.25)), (span_x + 0.45, span_y * 0.84, 0.42), portal_mat, rot_z=major_yaw)
        _box(g, Vector((bcx, bcy, top_z + 1.0 + port_h - 0.20)), (span_x * 0.92, span_y * 0.50, 0.08), "MAT_WarmLobby", rot_z=major_yaw)
    else:
        # Archetype E/F: STEPPED TELESCOPING GLASS PENTHOUSE + HELIPAD / MECHANICAL DECK!
        step_h = min(8.0, max(3.8, h_world * 0.09))
        st_fp = _poly_scale(crown_fp_base, 0.76, bcx, bcy)
        _extrude_footprint(g, st_fp, top_z + 1.0, top_z + 1.0 + step_h, side_mat, "MAT_Concrete", u_scale=u_sc * 1.1, v_scale=v_sc * 1.1)
        ring_fp = _poly_scale(st_fp, 1.045, bcx, bcy)
        _extrude_footprint(g, ring_fp, top_z + 0.85 + step_h, top_z + 1.55 + step_h, accent_mat, "MAT_Concrete", u_scale=0.08, v_scale=0.16)
        _add_rooftop_helipad_and_hvac(
            g, bcx, bcy, top_z + 1.55 + step_h, r_avg * 0.74, major_yaw,
            with_helipad=(kind == "supertall" and h_world >= 58.0),
        )
        if kind == "supertall":
            g.tube(
                [Vector((bcx + r_avg * 0.35, bcy, top_z + 1.5 + step_h)), Vector((bcx + r_avg * 0.35, bcy, top_z + 11.0 + step_h))],
                [0.24, 0.05], 5, "MAT_Steel",
            )


def _add_houhai_skybridge(
    g: pk.PbrGeo,
    p0: tuple[float, float],
    p1: tuple[float, float],
    z_deck: float,
    width: float = 4.6,
    height: float = 3.8,
    frame_mat: str = "MAT_ChampagneMetal",
) -> None:
    """Sleek elevated glazed Vierendeel-truss pedestrian skybridge linking Houhai CBD towers."""
    a = Vector((p0[0], p0[1], z_deck))
    b = Vector((p1[0], p1[1], z_deck))
    dv = b - a
    ln = dv.length
    if ln < 8.0:
        return
    fw = dv.normalized()
    rh = Vector((fw.y, -fw.x, 0.0)).normalized()
    yaw = math.atan2(fw.y, fw.x)
    mid = (a + b) * 0.5
    hw = width * 0.5
    # Structural belly girder + top roof cap + recessed warm glowing floor strip
    _box(g, mid + Vector((0, 0, -0.35)), (ln * 0.5, hw + 0.25, 0.42), "MAT_Anthracite", rot_z=yaw)
    _box(g, mid + Vector((0, 0, height + 0.26)), (ln * 0.5, hw + 0.28, 0.30), frame_mat, rot_z=yaw)
    _box(g, mid + Vector((0, 0, 0.14)), (ln * 0.49, hw * 0.72, 0.12), "MAT_WarmLobby", rot_z=yaw)
    # Recessed reflective architectural glass walls on both sides
    for sgn in (-1.0, 1.0):
        c_wall = mid + rh * (sgn * (hw - 0.10)) + Vector((0, 0, height * 0.5))
        _box(g, c_wall, (ln * 0.5, 0.08, height * 0.48), "MAT_SkyGlass", rot_z=yaw)
    # Crisp rhythmic Vierendeel vertical steel mullions framing the glass span
    n_bays = max(4, int(ln / 4.2))
    for bi in range(n_bays + 1):
        t = bi / n_bays
        bp = a.lerp(b, t)
        for sgn in (-1.0, 1.0):
            _box(g, bp + rh * (sgn * (hw + 0.06)) + Vector((0, 0, height * 0.5)), (0.14, 0.18, height * 0.54), frame_mat, rot_z=yaw)


def _add_mixc_podium_block(
    g: pk.PbrGeo,
    cx: float,
    cy: float,
    base_z: float,
    sx: float,
    sy: float,
    yaw: float,
    *,
    stories: int = 3,
) -> None:
    """Luxury Shenzhen Bay MixC / Coastal City stepped limestone-and-glass retail podium complex
    with overhanging roof wings, glass-balustrade green roof terraces, and warm entry marquees."""
    ca, sa = math.cos(yaw), math.sin(yaw)
    ax, ay = Vector((ca, sa, 0.0)), Vector((-sa, ca, 0.0))

    def _rect_poly(w_h: float, d_h: float, ox: float = 0.0, oy: float = 0.0) -> list[tuple[float, float]]:
        pts = []
        for lx, ly in ((-w_h, -d_h), (w_h, -d_h), (w_h, d_h), (-w_h, d_h)):
            p = Vector((cx, cy, 0.0)) + ax * (ox + lx) + ay * (oy + ly)
            pts.append((p.x, p.y))
        return pts

    # Wide granite plaza terrace base
    p0 = _rect_poly(sx + 3.2, sy + 3.2)
    _extrude_footprint(g, p0, base_z - 0.4, base_z + 0.45, "MAT_Concrete", "MAT_CityGround", u_scale=0.06, v_scale=0.12)

    # Level 1-2: Grand double-height luxury MixC retail facade + perimeter limestone piers
    h1 = 7.8
    fp1 = _rect_poly(sx, sy)
    _extrude_footprint(g, fp1, base_z + 0.45, base_z + 0.45 + h1, "MAT_RetailPodium", "MAT_CityGround", u_scale=0.065, v_scale=1.0 / h1)
    # Sculpted overhanging champagne-rimmed cantilevered canopy slab
    can1 = _rect_poly(sx + 1.8, sy + 1.8)
    _extrude_footprint(g, can1, base_z + 0.45 + h1 - 0.45, base_z + 0.45 + h1 + 0.55, "MAT_Limestone", "MAT_CityGround", u_scale=0.06, v_scale=0.16)
    _extrude_footprint(g, _rect_poly(sx + 1.95, sy + 1.95), base_z + 0.45 + h1 + 0.15, base_z + 0.45 + h1 + 0.48, "MAT_ChampagneMetal", "MAT_Concrete")
    # Perimeter structural limestone columns around all 4 corners + long-side colonnade
    for sx_s in (-1.0, -0.35, 0.35, 1.0):
        for sy_s in (-1.0, 1.0):
            cp = Vector((cx, cy, base_z + 0.45 + h1 * 0.5)) + ax * (sx_s * (sx + 0.75)) + ay * (sy_s * (sy + 0.75))
            _box(g, cp, (0.48, 0.48, h1 * 0.52), "MAT_Limestone", rot_z=yaw)
    # Cantilevered glass entry drop-off canopy on south/front face
    ent_p = Vector((cx, cy, base_z + 4.35)) - ay * (sy + 2.4)
    _box(g, ent_p, (min(sx * 0.45, 8.5), 1.85, 0.16), "MAT_BronzeMetal", rot_z=yaw)
    _box(g, ent_p + Vector((0, 0, 0.15)), (min(sx * 0.42, 8.0), 1.65, 0.04), "MAT_SkyGlass", rot_z=yaw)
    _box(g, ent_p + Vector((0, 0, -0.17)), (min(sx * 0.38, 7.2), 1.40, 0.03), "MAT_WarmLobby", rot_z=yaw)

    # Rooftop landscaped terrace lawn + glass balustrade railing on Level 2 deck
    z2 = base_z + 0.45 + h1 + 0.55
    _add_flat_polygon_fan(g, _rect_poly(sx + 1.1, sy + 1.1), z2 + 0.04, "MAT_Grass", uv_scale=0.06)
    for sy_s in (-1.0, 1.0):
        _box(g, Vector((cx, cy, z2 + 0.62)) + ay * (sy_s * (sy + 1.55)), (sx + 1.55, 0.06, 0.55), "MAT_SkyGlass", rot_z=yaw)
    for sx_s in (-1.0, 1.0):
        _box(g, Vector((cx, cy, z2 + 0.62)) + ax * (sx_s * (sx + 1.55)), (0.06, sy + 1.55, 0.55), "MAT_SkyGlass", rot_z=yaw)

    # Upper stepped luxury glass gallery pavilion (Level 3) + sweeping floating wing roof!
    if stories >= 3:
        h2 = 5.4
        fp2 = _rect_poly(sx * 0.64, sy * 0.62, ox=-sx * 0.12, oy=sy * 0.08)
        _extrude_footprint(g, fp2, z2, z2 + h2, "MAT_GlassChampagne", "MAT_CityGround", u_scale=0.055, v_scale=0.085)
        wing_fp = _rect_poly(sx * 0.78, sy * 0.76, ox=-sx * 0.12, oy=sy * 0.08)
        _extrude_footprint(g, wing_fp, z2 + h2 - 0.15, z2 + h2 + 0.65, "MAT_Steel", "MAT_Concrete", u_scale=0.06, v_scale=0.14)
        _box(g, Vector((cx, cy, z2 + h2 - 0.25)) + ax * (-sx * 0.12) + ay * (sy * 0.08), (sx * 0.72, sy * 0.70, 0.08), "MAT_WarmLobby", rot_z=yaw)
    # Lush rooftop terrace banyan accents framing the stepped podium deck
    for ox, oy in ((sx * 0.68, -sy * 0.52), (sx * 0.68, sy * 0.52)):
        tp = Vector((cx, cy, z2 + 0.05)) + ax * ox + ay * oy
        _add_shade_tree(g, tp, scale=0.72, seed=int(abs(cx + cy + ox)))


def _add_ne_coastal_tower(g: pk.PbrGeo, cx: float, cy: float, base_z: float, w: float, d: float, h: float, yaw: float, idx: int) -> None:
    """Curated Shenzhen Bay Super HQ architectural tower filling the NE granite waterfront."""
    ca, sa = math.cos(yaw), math.sin(yaw)
    hw, hd = w * 0.5, d * 0.5
    ch = min(hw, hd) * 0.22
    local = [
        (hw - ch, -hd), (hw, -hd + ch), (hw, hd - ch), (hw - ch, hd),
        (-hw + ch, hd), (-hw, hd - ch), (-hw, -hd + ch), (-hw + ch, -hd),
    ]
    fp = [(cx + lx * ca - ly * sa, cy + lx * sa + ly * ca) for lx, ly in local]
    _add_houhai_tower(g, fp, base_z, h, "highrise" if h < 62.0 else "supertall", idx)


# ---------------------------------------------------------------------------
# Build full scene
# ---------------------------------------------------------------------------


def _build_track() -> dict:
    _FOLIAGE_QUEUE.clear()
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
    _add_flat_polygon_fan(g, nanshan_poly, SEA_LEVEL + 1.44, "MAT_Grass", uv_scale=0.16)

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
    _add_flat_polygon_fan(g, inner_park, SEA_LEVEL + 1.72, "MAT_Grass", uv_scale=0.16)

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

    # Scenic NE & North Talent Park foreground shade groves (frames Start/Finish straight & Spring Cocoon lawn!)
    for gx_t, gy_t, gsc, gseed in (
        (106.0,   42.0, 1.05, 101), ( 92.0,   68.0, 1.12, 102), ( 78.0,   96.0, 1.00, 103),
        ( 52.0,  112.0, 1.15, 104), ( 22.0,  118.0, 1.08, 105), (-18.0,  114.0, 1.12, 106),
        (-48.0,  136.0, 1.12, 113), (-74.0,  122.0, 1.08, 114), (-88.0,   84.0, 1.10, 115),
        ( 64.0,  138.0, 1.06, 116),
        (104.0,   -4.0, 1.06, 107), (108.0,  -62.0, 1.10, 108), ( 94.0, -138.0, 1.12, 109),
        ( 38.0, -172.0, 1.15, 110), (-42.0, -162.0, 1.12, 111), (-96.0, -148.0, 1.08, 112),
    ):
        if (
            _point_in_poly(gx_t, gy_t, inner_park)
            and not _point_in_poly(gx_t, gy_t, safe_lake)
            and _dist_to_polyline(gx_t, gy_t, safe_lake, closed=True) > 4.0
            and _dist_to_polyline(gx_t, gy_t, track_poly_xy, closed=True) > 16.0
        ):
            _add_shade_tree(g, Vector((gx_t, gy_t, SEA_LEVEL + 1.72)), scale=gsc, seed=gseed)
            _add_mangrove_cluster(g, Vector((gx_t + 4.2, gy_t - 3.2, SEA_LEVEL + 1.72)), scale=0.95, with_flowers=(gseed % 2 == 0))

    # Gentle sculpted Shenzhen Talent Park green lawn berms (breaks flat-plane tabletop look!)
    for bcx_m, bcy_m, brx, bry, bh, byaw in (
        ( 42.0,  112.0, 26.0, 16.0, 0.72,  0.35),
        (-36.0,  116.0, 24.0, 15.0, 0.65, -0.25),
        (-86.0, -152.0, 24.0, 16.0, 0.68,  0.50),
        ( 16.0, -168.0, 28.0, 15.0, 0.70, -0.18),
    ):
        if (
            _point_in_poly(bcx_m, bcy_m, inner_park)
            and not _point_in_poly(bcx_m, bcy_m, safe_lake)
            and _dist_to_polyline(bcx_m, bcy_m, track_poly_xy, closed=True) > max(brx, bry) + 12.0
            and _dist_to_polyline(bcx_m, bcy_m, safe_lake, closed=True) > max(brx, bry) + 5.0
        ):
            _add_park_lawn_berm(g, bcx_m, bcy_m, brx, bry, bh, SEA_LEVEL + 1.72, yaw=byaw)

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

    # 7. Real OSM Houhai CBD skyline (103 filtered real footprints, 6 archetypes + MixC podiums + skybridges!)
    bldg_count = 0
    placed_centers: dict[int, tuple[float, float, float]] = {}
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
        h_world = _scale_height(b["height"])
        base_z = SEA_LEVEL + (1.54 if _point_in_poly(bcx, bcy, cbd_poly_west) else 1.44)
        _add_houhai_tower(g, fp, base_z, h_world, b["kind"], idx)
        placed_centers[idx] = (bcx, bcy, base_z)
        bldg_count += 1

        if idx % 2 == 0:
            tx = bcx + (14.0 if idx % 4 == 0 else -14.0)
            ty = bcy + (-12.0 if idx % 3 == 0 else 12.0)
            if _dist_to_polyline(tx, ty, track_poly_xy, closed=True) > 19.0 and _point_in_poly(tx, ty, nanshan_poly):
                _add_shade_tree(g, Vector((tx, ty, base_z)), scale=1.18 + (idx % 3) * 0.14, seed=idx, with_pit=True)

    # Iconic Houhai CBD Elevated Glazed Skybridges connecting adjacent headquarters towers!
    for ia, ib, dz, bw, bh, fmat in (
        (20, 21, 11.5, 4.4, 3.6, "MAT_ChampagneMetal"),
        (6,  7,  12.0, 5.0, 4.0, "MAT_Steel"),
        (6,  7,  34.0, 5.2, 4.2, "MAT_ChampagneMetal"),  # Twin-deck Tencent-Binhai-style skybridge!
        (50, 74, 10.5, 4.2, 3.5, "MAT_Steel"),
        (14, 32, 11.0, 4.4, 3.6, "MAT_ChampagneMetal"),
        (4,  27, 13.5, 4.8, 3.8, "MAT_Steel"),
    ):
        if ia in placed_centers and ib in placed_centers:
            pa, pb = placed_centers[ia], placed_centers[ib]
            _add_houhai_skybridge(g, (pa[0], pa[1]), (pb[0], pb[1]), max(pa[2], pb[2]) + dz, width=bw, height=bh, frame_mat=fmat)

    # Shenzhen Bay MixC / Coastal Waterfront Luxury Commercial Podiums + NE Super HQ infill
    # (eliminates bare gray granite stretches behind Spring Cocoon & around Spring Bamboo!)
    for mx, my, msx, msy, myaw, mst in (
        (118.0, 296.0, 24.0, 15.0, -0.32, 3),
        (172.0, 342.0, 22.0, 14.0, -0.45, 3),
        (-182.0, 148.0, 19.0, 13.0, 0.12, 3),
        (-88.0, 212.0, 16.0, 11.5, 0.04, 2),
    ):
        _add_mixc_podium_block(g, mx, my, SEA_LEVEL + 1.52, msx, msy, myaw, stories=mst)

    for nti, (ntx, nty, ntw, ntd, nth, ntyaw) in enumerate((
        (150.0, 408.0, 22.0, 18.0, 66.0, -0.22),
        (210.0, 402.0, 20.0, 17.0, 52.0, -0.36),
        (258.0, 412.0, 18.0, 16.0, 42.0, -0.42),
    )):
        _add_ne_coastal_tower(g, ntx, nty, SEA_LEVEL + 1.50, ntw, ntd, nth, ntyaw, idx=200 + nti)

    # Landscaped MixC green lawn pocket & tree-lined plaza boulevard framing the NE pavilions!
    mixc_lawn = [(78.0, 250.0), (148.0, 272.0), (222.0, 326.0), (206.0, 344.0), (132.0, 290.0), (66.0, 268.0)]
    _add_flat_polygon_fan(g, mixc_lawn, SEA_LEVEL + 1.56, "MAT_Grass", uv_scale=0.16)
    for tx, ty, sc in (
        (86.0, 264.0, 1.20), (112.0, 272.0, 1.15), (142.0, 286.0, 1.22), (168.0, 306.0, 1.18),
        (196.0, 326.0, 1.24), (220.0, 346.0, 1.20), (96.0, 322.0, 1.18), (144.0, 354.0, 1.22),
    ):
        _add_shade_tree(g, Vector((tx, ty, SEA_LEVEL + 1.55)), scale=sc, seed=int(tx + ty), with_pit=True)
    _add_bougainvillea_bed(g, Vector((106.0, 276.0, SEA_LEVEL + 1.56)), 14.0, 2.1, -0.32)
    _add_bougainvillea_bed(g, Vector((160.0, 316.0, SEA_LEVEL + 1.56)), 14.0, 2.1, -0.45)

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

    # Photorealistic CC0 Royal Palms (`szbay_palm`) & leaning coastal twin palms (`szbay_palm_twin`)!
    for idx_p, i in enumerate(range(12, len(trk.stations), 28)):
        st = trk.stations[i]
        rh = ft._flat_right(st)
        for s_i, sd in enumerate((-1.0, 1.0)):
            p_palm = st["pos_b"] + rh * (sd * (st["road_width"] * 0.5 + st["shoulder_width"] + 5.8))
            if any(math.hypot(p_palm.x - bx, p_palm.y - by) < 13.5 for bx, by in billboard_pts):
                continue
            if sd < 0 or _point_in_poly(p_palm.x, p_palm.y, nanshan_poly):
                _add_photoreal_palm(
                    g,
                    Vector((p_palm.x, p_palm.y, SEA_LEVEL + 1.62)),
                    scale=0.96 + ((idx_p + s_i) % 3) * 0.12,
                    seed=idx_p * 2 + s_i + 1,
                )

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

    grandstand_pts: list[tuple[float, float]] = []
    for k, sd, extra in ((0.15, -1.0, 11.4), (4.8, 1.0, 12.2), (13.6, -1.0, 11.4)):
        st = trk.at_ctrl(k)
        rh = ft._flat_right(st)
        p = st["pos_b"] + rh * (sd * (st["road_width"] * 0.5 + st["shoulder_width"] + extra))
        yaw = ft._face_dir(st["tangent_b"].x, st["tangent_b"].y) + (-math.pi * 0.5 if sd > 0 else math.pi * 0.5)
        _add_modern_grandstand(g, Vector((p.x, p.y, SEA_LEVEL + 1.62)), yaw)
        grandstand_pts.append((p.x, p.y))

    shelter_pts: list[tuple[float, float]] = []
    for k in (7.8, 8.8, 9.8):
        st = trk.at_ctrl(k)
        rh = ft._flat_right(st)
        p = st["pos_b"] + rh * (st["road_width"] * 0.5 + st["shoulder_width"] + 7.6)
        yaw = ft._face_dir(st["tangent_b"].x, st["tangent_b"].y) - math.pi * 0.5
        _add_modern_bus_shelter(g, Vector((p.x, p.y, SEA_LEVEL + 1.62)), yaw)
        shelter_pts.append((p.x, p.y))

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

    # 10. Instanced decor props (`TRACK_INSTANCES` — strictly outside |d| <= wall + margin!)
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

    # Emit all queued CC0 photorealistic trees, palms & shrubs with strict corridor & architecture clearance!
    emitted_tree_pts: list[tuple[float, float, float]] = []
    for prop_id, pos, rot_z, sc, min_clear in _FOLIAGE_QUEUE:
        if _dist_to_polyline(pos.x, pos.y, track_poly_xy, closed=True) < min_clear:
            continue
        is_tall = prop_id in ("szbay_banyan", "szbay_urban_tree", "szbay_palm", "szbay_palm_twin")
        if is_tall and any(math.hypot(pos.x - gx, pos.y - gy) < 14.0 for gx, gy in grandstand_pts):
            continue
        if is_tall and any(math.hypot(pos.x - sx, pos.y - sy) < 9.0 for sx, sy in shelter_pts):
            continue
        _add_inst(prop_id, pos, rot_z, sc)
        if is_tall and _point_in_poly(pos.x, pos.y, inner_park):
            emitted_tree_pts.append((pos.x, pos.y, pos.z))

    # Place lush 3D Bermuda grass tufts in NATURALISTIC verge strips, tree bases & lakeside banks
    # (avoids isolated dark dots floating in the middle of mowed open lawn!)
    grass_pts: list[tuple[float, float, float, float, float]] = []

    # 1) Soft naturalistic verge strips hugging the promenade lawn edge
    for i in range(2, len(trk.stations), 5):
        st = trk.stations[i]
        rh = ft._flat_right(st)
        wall_d = st["road_width"] * 0.5 + st["shoulder_width"]
        for sd, extra in (
            (-1.0, 3.05 + (i % 3) * 0.65),
            (-1.0, 4.60 + (i % 2) * 0.85),
            (1.0, 3.25 + (i % 3) * 0.75),
        ):
            gp = st["pos_b"] + rh * (sd * (wall_d + extra))
            gx, gy = gp.x, gp.y
            if _dist_to_polyline(gx, gy, track_poly_xy, closed=True) < wall_d + 2.95:
                continue
            if any(math.hypot(gx - sx, gy - sy) < 9.5 for sx, sy in grandstand_pts):
                continue
            if sd < 0:
                if not _point_in_poly(gx, gy, inner_park):
                    continue
                if _point_in_poly(gx, gy, safe_lake) or _dist_to_polyline(gx, gy, safe_lake, closed=True) < 4.2:
                    continue
                gz = SEA_LEVEL + 1.68
            else:
                if not _point_in_poly(gx, gy, nanshan_poly):
                    continue
                if _point_in_poly(gx, gy, cbd_poly_west) or _point_in_poly(gx, gy, cbd_poly_ne):
                    continue
                gz = SEA_LEVEL + 1.40
            if any(math.hypot(gx - ox, gy - oy) < 2.6 for ox, oy, _, _, _ in grass_pts):
                continue
            grass_pts.append((gx, gy, gz, (i * 1.73 + extra) % (2.0 * math.pi), 1.02 + (i % 4) * 0.10))

    # 2) Soft grass collars around park tree/palm trunks so trunks anchor organically into turf
    for ti, (tx, ty, tz) in enumerate(emitted_tree_pts):
        ang = (ti * 2.399) % (2.0 * math.pi)
        gx, gy = tx + math.cos(ang) * 1.35, ty + math.sin(ang) * 1.35
        if (
            _dist_to_polyline(gx, gy, track_poly_xy, closed=True) > 12.8
            and not _point_in_poly(gx, gy, safe_lake)
            and not any(math.hypot(gx - ox, gy - oy) < 2.2 for ox, oy, _, _, _ in grass_pts)
        ):
            grass_pts.append((gx, gy, SEA_LEVEL + 1.68, ang + 0.9, 1.05 + (ti % 3) * 0.12))

    # 3) Lush lakeside sedge/grass fringe along Talent Park lake bank
    for fi in range(0, len(safe_lake), 3):
        px, py = safe_lake[fi]
        dx, dy = px - lcx, py - lcy
        ln = math.hypot(dx, dy) or 1.0
        gx, gy = px + dx / ln * 4.4, py + dy / ln * 4.4
        if (
            _point_in_poly(gx, gy, inner_park)
            and _dist_to_polyline(gx, gy, track_poly_xy, closed=True) > 12.8
            and not any(math.hypot(gx - ox, gy - oy) < 2.8 for ox, oy, _, _, _ in grass_pts)
        ):
            grass_pts.append((gx, gy, SEA_LEVEL + 1.68, (fi * 2.11) % (2.0 * math.pi), 1.05 + (fi % 3) * 0.12))

    # Cap total grass clusters cleanly to ~185 lush patches (~51k STD tris in 1 single InstancedMesh draw call!)
    for gx, gy, gz, gyaw, gsc in grass_pts[:185]:
        _add_inst("szbay_grass_tuft", Vector((gx, gy, gz)), gyaw, gsc)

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
