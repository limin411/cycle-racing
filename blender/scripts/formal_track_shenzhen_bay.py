#!/usr/bin/env python3
"""OSM-driven Stylized-PBR track generator for Shenzhen Bay (`shenzhen_bay`).

Reads the deterministic OpenStreetMap snapshot ``blender/data/shenzhen_bay_osm.json``
(© OpenStreetMap contributors, ODbL 1.0) and builds ``blender/tracks/shenzhen_bay.blend``
with:
  * Exact exporter/validator spline contract (``TRACK_SPLINE``, ``TRACK_VISUAL``,
    ``TRACK_INSTANCES``, ``TRACK_TRIGGERS``, ``Track_Centerline``, ``twist_mode='Z_UP'``)
  * Clear blue-sky daylight preset (``sky_preset='shenzhen_day'``)
  * Iconic Nanshan / Shenzhen Bay landmarks at their real relative OSM bearings:
      - China Resources Tower ("Spring Bamboo" / 春笋) tapered diagrid skyscraper
      - Shenzhen Bay Sports Center ("Spring Cocoon" / 春茧) white woven shell
      - Shenzhen Talent Park inner lake & Starlight Bridge (人才星光大道)
      - Houhai CBD skyline extruded from real OSM footprints & heights
      - Shenzhen Bay Highway Bridge (cable-stayed twin towers across the bay)
      - Distant Hong Kong hills (south/southeast) & Nanshan hills (west)
  * Zero commercial trademarks or brand logos.

Usage::

    node scripts/run-blender.mjs --background --factory-startup --python-exit-code 1 \
      --python blender/scripts/formal_track_shenzhen_bay.py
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
    """Keep dramatic real-world skyline hierarchy while staying framed in chase cam."""
    if real_h <= 25.0:
        return max(9.0, real_h * 0.50)
    return min(145.0, 12.5 + (real_h - 25.0) * 0.31)


def _load_osm() -> dict:
    return json.loads(OSM_PATH.read_text(encoding="utf-8"))


# ---------------------------------------------------------------------------
# Track loop control points (real OSM coordinates, CCW around Talent Park lake)
# ---------------------------------------------------------------------------

# (osm_x, osm_y, elevation_z, width_mul, bank_tilt_rad)
# Index 0 sits on the east Wanghai Rd / coastal promenade heading NORTH.
CTRL_OSM = [
    (410.0, -240.0, 3.2, 1.00, 0.00),   # 0: Start/Finish waterfront straight
    (425.0,  -35.0, 3.5, 1.02, 0.00),   # 1: Waterfront past inner lake outlet
    (430.0,  165.0, 5.1, 1.04, 0.02),   # 2: Houhai 2nd Bridge gentle rise
    (365.0,  310.0, 4.9, 1.08, 0.06),   # 3: NE sweeping bend (Spring Cocoon ahead!)
    (185.0,  375.0, 3.7, 1.06, 0.04),   # 4: North promenade facing Spring Cocoon
    ( -40.0, 370.0, 3.5, 1.02, 0.03),   # 5: Right south of Spring Cocoon arena
    (-165.0, 260.0, 3.6, 1.02, -0.04),  # 6: Sweeping IN front of Spring Bamboo (tower on RIGHT!)
    (-205.0,  70.0, 3.8, 1.04, 0.05),   # 7: Plaza bend beside China Resources Tower
    (-355.0, -30.0, 3.8, 1.06, -0.05),  # 8: Opening into Keyuan S Rd / Houhai CBD
    (-430.0, -185.0, 3.6, 1.04, 0.04),  # 9: Houhai CBD canyon straight
    (-435.0, -400.0, 3.4, 1.02, 0.00),  # 10: Mid-west bank beside inner lake
    (-390.0, -610.0, 3.6, 1.06, 0.06),  # 11: SW sweeping park bend
    (-220.0, -735.0, 3.7, 1.08, 0.05),  # 12: South Talent Park promenade
    (  45.0, -755.0, 3.5, 1.04, 0.02),  # 13: South bayfront overlook (Shenzhen Bay Bridge view!)
    ( 265.0, -695.0, 3.9, 1.08, 0.07),  # 14: SE coastal bend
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
# Materials (Stylized-PBR clear blue-sky daylight palette)
# ---------------------------------------------------------------------------


def _szbay_materials() -> dict:
    return {
        "MAT_Road": pk.make_pbr_mat(
            "MAT_Road_SzBay",
            albedo="asphalt_sunny_albedo.png",
            normal="asphalt_normal.png",
            roughness_map="asphalt_rough.png",
            normal_strength=0.52,
        ),
        "MAT_Promenade": pk.make_pbr_mat(
            "MAT_Promenade_SzBay",
            albedo="szbay_paver_promenade.png",
            roughness=0.68,
            uv_scale=(1.0, 1.0),
        ),
        "MAT_LineWhite": pk.make_pbr_mat("MAT_LineWhite", color=(0.99, 0.99, 0.98), roughness=0.42),
        "MAT_CurbCyan": pk.make_pbr_mat("MAT_CurbCyan_SzBay", color=(0.14, 0.72, 0.88), roughness=0.40, coat=0.35),
        "MAT_CurbCream": pk.make_pbr_mat("MAT_CurbCream_SzBay", color=(0.96, 0.95, 0.91), roughness=0.46),
        "MAT_Concrete": pk.make_pbr_mat(
            "MAT_Concrete_SzBay",
            color=(0.88, 0.89, 0.90),
            roughness=0.68,
        ),
        "MAT_Grass": pk.make_pbr_mat(
            "MAT_Grass_SzBay",
            albedo="grass_albedo.png",
            normal="grass_normal.png",
            roughness_map="grass_rough.png",
            normal_strength=0.38,
        ),
        "MAT_Sand": pk.make_pbr_mat(
            "MAT_Sand_SzBay",
            albedo="sand_albedo.png",
            roughness_map="sand_rough.png",
        ),
        "MAT_Wood": pk.make_pbr_mat(
            "MAT_Wood_SzBay",
            albedo="wood_albedo.png",
            normal="wood_normal.png",
            roughness_map="wood_rough.png",
            normal_strength=0.48,
        ),
        "MAT_Rock": pk.make_pbr_mat(
            "MAT_Rock_SzBay",
            albedo="rock_albedo.png",
            normal="rock_normal.png",
            roughness_map="rock_rough.png",
            normal_strength=0.65,
        ),
        "MAT_GlassTeal": pk.make_pbr_mat(
            "MAT_GlassTeal_SzBay",
            albedo="szbay_glass_teal.png",
            normal="szbay_glass_normal.png",
            roughness_map="szbay_glass_rough.png",
            normal_strength=0.45,
            metallic=0.18,
            coat=0.55,
            coat_roughness=0.12,
        ),
        "MAT_GlassBlue": pk.make_pbr_mat(
            "MAT_GlassBlue_SzBay",
            albedo="szbay_glass_blue.png",
            normal="szbay_glass_normal.png",
            roughness_map="szbay_glass_rough.png",
            normal_strength=0.45,
            metallic=0.20,
            coat=0.55,
            coat_roughness=0.12,
        ),
        "MAT_GlassSilver": pk.make_pbr_mat(
            "MAT_GlassSilver_SzBay",
            albedo="szbay_glass_silver.png",
            normal="szbay_glass_normal.png",
            roughness_map="szbay_glass_rough.png",
            normal_strength=0.40,
            metallic=0.22,
            coat=0.60,
            coat_roughness=0.10,
        ),
        "MAT_Chunsun": pk.make_pbr_mat(
            "MAT_Chunsun_Diagrid",
            albedo="szbay_chunsun_diagrid.png",
            roughness=0.22,
            metallic=0.22,
            coat=0.70,
            coat_roughness=0.08,
        ),
        "MAT_Cocoon": pk.make_pbr_mat(
            "MAT_Cocoon_Shell",
            albedo="szbay_cocoon_shell.png",
            roughness=0.34,
            metallic=0.10,
            coat=0.45,
            coat_roughness=0.12,
        ),
        "MAT_Residential": pk.make_pbr_mat(
            "MAT_Residential_SzBay",
            albedo="szbay_residential_facade.png",
            roughness=0.52,
            coat=0.22,
        ),
        "MAT_StartBanner": pk.make_pbr_mat(
            "MAT_StartBanner_SzBay",
            albedo="szbay_start_banner.png",
            roughness=0.34,
            coat=0.35,
            double_sided=True,
        ),
        "MAT_BillboardBay": pk.make_pbr_mat(
            "MAT_Billboard_SzBay",
            albedo="szbay_billboard_bay.png",
            emission_map="szbay_billboard_bay.png",
            emission_strength=0.24,
            roughness=0.34,
            coat=0.35,
            double_sided=True,
        ),
        "MAT_Steel": pk.make_pbr_mat(
            "MAT_Steel_White",
            color=(0.95, 0.97, 0.99),
            roughness=0.26,
            metallic=0.30,
            coat=0.55,
        ),
        "MAT_Cable": pk.make_pbr_mat("MAT_BridgeCable_SzBay", color=(0.98, 0.99, 1.0), roughness=0.32),
        "MAT_CyanAccent": pk.make_pbr_mat("MAT_CyanAccent_SzBay", color=(0.10, 0.72, 0.90), roughness=0.30, coat=0.5),
        "MAT_GoldAccent": pk.make_pbr_mat("MAT_GoldAccent_SzBay", color=(1.0, 0.80, 0.22), roughness=0.28, coat=0.45),
        "MAT_CoralAccent": pk.make_pbr_mat("MAT_CoralAccent_SzBay", color=(0.94, 0.36, 0.28), roughness=0.36, coat=0.35),
        "MAT_Foliage": pk.make_pbr_mat("MAT_Foliage_SzBay", color=(0.22, 0.66, 0.30), roughness=0.68),
        "MAT_HillGreen": pk.make_pbr_mat("MAT_HillGreen_SzBay", color=(0.28, 0.60, 0.42), roughness=0.82),
        "MAT_FlowerPink": pk.make_pbr_mat("MAT_FlowerPink_SzBay", color=(0.98, 0.38, 0.62), roughness=0.52),
        "MAT_ParkPath": pk.make_pbr_mat("MAT_ParkPath_SzBay", color=(0.93, 0.90, 0.84), roughness=0.72),
        "MAT_Foam": pk.make_pbr_mat("MAT_Foam_SzBay", color=(0.96, 0.99, 1.0), roughness=0.40),
        "MAT_WarmBulb": pk.make_pbr_mat(
            "MAT_WarmBulb",
            color=(1.0, 0.96, 0.82),
            emission=(1.0, 0.90, 0.62),
            emission_strength=1.8,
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
        # Client upgrades `MAT_Water_ShenzhenBay` to coastal directional GLSL bay shader!
        "MAT_Water": pk.make_water_surface_mat("MAT_Water_ShenzhenBay"),
        "MAT_Lake": pk.make_pbr_mat(
            "MAT_Water_TalentLake",
            color=(0.12, 0.68, 0.82),
            roughness=0.12,
            metallic=0.18,
            coat=0.92,
            coat_roughness=0.05,
        ),
    }


# ---------------------------------------------------------------------------
# Geometry & polygon helpers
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


def _triangulate_ear_clip(pts: list[tuple[float, float]]) -> list[tuple[int, int, int]]:
    """Ear-clipping triangulation for simple (including concave) CCW 2D polygons."""
    poly = _ensure_ccw(pts)
    # Remove consecutive duplicates
    clean: list[tuple[float, float]] = []
    for p in poly:
        if not clean or math.hypot(p[0] - clean[-1][0], p[1] - clean[-1][1]) > 1e-4:
            clean.append(p)
    if len(clean) >= 2 and math.hypot(clean[0][0] - clean[-1][0], clean[0][1] - clean[-1][1]) <= 1e-4:
        clean.pop()
    if len(clean) < 3:
        return []

    def cross(a, b, c):
        return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])

    def pt_in_tri(p, a, b, c):
        return cross(a, b, p) >= -1e-6 and cross(b, c, p) >= -1e-6 and cross(c, a, p) >= -1e-6

    idxs = list(range(len(clean)))
    tris: list[tuple[int, int, int]] = []
    guard = len(idxs) * len(idxs) + 20
    while len(idxs) > 3 and guard > 0:
        guard -= 1
        clipped = False
        m = len(idxs)
        for i in range(m):
            ia, ib, ic = idxs[(i - 1) % m], idxs[i], idxs[(i + 1) % m]
            a, b, c = clean[ia], clean[ib], clean[ic]
            if cross(a, b, c) <= 1e-6:
                continue
            if any(pt_in_tri(clean[k], a, b, c) for k in idxs if k not in (ia, ib, ic)):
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


def _clean_ccw_poly(pts: list[tuple[float, float]]) -> list[tuple[float, float]]:
    poly = _ensure_ccw(pts)
    clean: list[tuple[float, float]] = []
    for p in poly:
        if not clean or math.hypot(p[0] - clean[-1][0], p[1] - clean[-1][1]) > 1e-4:
            clean.append(p)
    if len(clean) >= 2 and math.hypot(clean[0][0] - clean[-1][0], clean[0][1] - clean[-1][1]) <= 1e-4:
        clean.pop()
    return clean


def _extrude_footprint(
    g: pk.PbrGeo,
    pts: list[tuple[float, float]],
    z0: float,
    z1: float,
    side_mat: str,
    roof_mat: str,
    *,
    u_scale: float = 0.045,
    v_scale: float = 0.038,
) -> None:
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
        g.face((top_vs[ia], top_vs[ib], top_vs[ic]), roof_mat, [(0, 0), (1, 0), (0, 1)])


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


def _add_polygon_curb(g: pk.PbrGeo, pts: list[tuple[float, float]], z_bot: float, z_top: float, width: float, mat: str) -> None:
    poly = _ensure_ccw(pts)
    cx, cy = _centroid(poly)
    outer = []
    for p in poly:
        dx, dy = p[0] - cx, p[1] - cy
        ln = math.hypot(dx, dy) or 1.0
        outer.append((p[0] + dx / ln * width, p[1] + dy / ln * width))
    n = len(poly)
    for i in range(n):
        j = (i + 1) % n
        # Top cap rim
        g.quad(
            Vector((poly[i][0], poly[i][1], z_top)),
            Vector((outer[i][0], outer[i][1], z_top)),
            Vector((outer[j][0], outer[j][1], z_top)),
            Vector((poly[j][0], poly[j][1], z_top)),
            mat,
        )
        # Inner wall down to lake water
        g.quad(
            Vector((poly[j][0], poly[j][1], z_bot)),
            Vector((poly[i][0], poly[i][1], z_bot)),
            Vector((poly[i][0], poly[i][1], z_top)),
            Vector((poly[j][0], poly[j][1], z_top)),
            mat,
        )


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
# Hero Shenzhen Bay Landmarks
# ---------------------------------------------------------------------------


def _add_spring_bamboo(g: pk.PbrGeo, cx: float, cy: float, base_z: float, total_h: float) -> None:
    """Iconic tapered bamboo-shoot skyscraper (China Resources Tower / 春笋 silhouette)."""
    # Sleek sunlit stone/glass podium plaza base
    g.revolve_z(
        [(20.5, 0.0), (19.5, 6.0), (16.5, 6.4)],
        16,
        "MAT_Concrete",
        center=(cx, cy, base_z - 1.0),
        cap_top=True,
        uv_scale=0.10,
    )
    # Iconic gently bulging tapered diagrid bullet tower profile
    profile = [
        (13.8, 5.2),
        (14.8, total_h * 0.14),
        (15.2, total_h * 0.28),
        (14.6, total_h * 0.44),
        (13.0, total_h * 0.60),
        (10.5, total_h * 0.75),
        (7.4,  total_h * 0.87),
        (4.2,  total_h * 0.94),
        (1.8,  total_h * 0.985),
        (0.35, total_h),
    ]
    g.revolve_z(
        profile,
        24,
        "MAT_Chunsun",
        center=(cx, cy, base_z),
        cap_top=True,
        explicit_uv=True,
        v_repeat=3.0,
    )
    # Crisp vertical silver architectural fins accentuating the bamboo-shoot curvature
    for fi in range(8):
        ang = fi * (2.0 * math.pi / 8.0)
        ca, sa = math.cos(ang), math.sin(ang)
        fin_pts = [Vector((cx + ca * (r + 0.35), cy + sa * (r + 0.35), base_z + hz)) for r, hz in profile[:-1]]
        g.tube(fin_pts, 0.36, 5, "MAT_Steel")
    # Glowing daylight crown spire tip
    g.tube([Vector((cx, cy, base_z + total_h - 1.0)), Vector((cx, cy, base_z + total_h + 11.0))], [0.95, 0.12], 8, "MAT_Steel")
    g.sphere(Vector((cx, cy, base_z + total_h + 11.4)), 0.75, 0.75, 0.75, "MAT_CyanAccent", segs=8, rings=6)


def _add_spring_cocoon(g: pk.PbrGeo, cx: float, cy: float, base_z: float) -> None:
    """Sweeping white woven shell canopy spanning Shenzhen Bay Sports Center (春茧)."""
    rx, ry, h_shell = 46.0, 24.0, 21.0
    rot = 0.04
    cr, sr = math.cos(rot), math.sin(rot)
    u_segs, v_segs = 28, 12

    def _p(u_frac: float, v_frac: float) -> Vector:
        # Smooth organic oval shell arching over stadium plaza with dramatic east aperture
        ang = u_frac * 2.0 * math.pi
        elev = v_frac * (math.pi * 0.5)
        cos_e = math.cos(elev)
        sin_e = math.sin(elev)
        lx = math.cos(ang) * rx * (0.28 + 0.72 * cos_e)
        ly = math.sin(ang) * ry * (0.36 + 0.64 * cos_e)
        # Slightly higher crest along main arena half
        crest = 1.0 + 0.16 * math.cos(ang)
        lz = base_z + 1.8 + sin_e * h_shell * crest
        return Vector((cx + lx * cr - ly * sr, cy + lx * sr + ly * cr, lz))

    # Concrete plinth deck
    plinth = [
        (cx + math.cos(2 * math.pi * i / 28) * (rx + 4.5), cy + math.sin(2 * math.pi * i / 28) * (ry + 4.0))
        for i in range(28)
    ]
    _extrude_footprint(g, plinth, base_z - 1.5, base_z + 2.0, "MAT_Concrete", "MAT_CurbCream", u_scale=0.05, v_scale=0.1)

    # Smooth white woven lattice outer shell
    grid = [[g.vert(_p(i / u_segs, j / v_segs)) for i in range(u_segs)] for j in range(v_segs + 1)]
    for j in range(v_segs):
        for i in range(u_segs):
            i2 = (i + 1) % u_segs
            u0, u1 = (i / u_segs) * 3.5, ((i + 1) / u_segs) * 3.5
            v0, v1 = (j / v_segs) * 1.4, ((j + 1) / v_segs) * 1.4
            g.face(
                (grid[j][i], grid[j][i2], grid[j + 1][i2], grid[j + 1][i]),
                "MAT_Cocoon",
                [(u0, v0), (u1, v0), (u1, v1), (u0, v1)],
            )
    # Sculpted gleaming steel main arch ribs hugging the cocoon contour
    for ri in range(6):
        uf = ri / 6.0
        rib_pts = [_p(uf, vf / 10.0) + Vector((0, 0, 0.45)) for vf in range(11)]
        g.tube(rib_pts, 0.55, 6, "MAT_Steel")
    # Glowing cyan entrance crescent rim facing south toward the track!
    rim_pts = [_p(i / u_segs, 0.04) for i in range(u_segs + 1)]
    g.tube(rim_pts, 0.42, 6, "MAT_CyanAccent")


def _add_starlight_bridge(g: pk.PbrGeo, p0: tuple[float, float], p1: tuple[float, float]) -> None:
    """Elegant arched white pedestrian Starlight Bridge spanning Talent Park inner lake."""
    a = Vector((p0[0], p0[1], SEA_LEVEL + 0.9))
    b = Vector((p1[0], p1[1], SEA_LEVEL + 0.9))
    delta = b - a
    length = delta.length
    if length < 5.0:
        return
    fwd = delta.normalized()
    right = Vector((-fwd.y, fwd.x, 0.0)).normalized()
    segs = 18
    hw = 3.2
    deck_l, deck_r = [], []
    for i in range(segs + 1):
        t = i / segs
        arch = math.sin(t * math.pi) * 4.4
        center = a + fwd * (t * length) + Vector((0.0, 0.0, arch))
        deck_l.append(center - right * hw)
        deck_r.append(center + right * hw)
    for i in range(segs):
        g.quad(deck_l[i], deck_r[i], deck_r[i + 1], deck_l[i + 1], "MAT_CurbCream", [(0, 0), (1, 0), (1, 0.5), (0, 0.5)])
        # Sleek side fascia skirting
        drop = Vector((0, 0, -0.75))
        g.quad(deck_l[i] + drop, deck_l[i + 1] + drop, deck_l[i + 1], deck_l[i], "MAT_Steel")
        g.quad(deck_r[i + 1] + drop, deck_r[i] + drop, deck_r[i], deck_r[i + 1], "MAT_Steel")
    # Crisp white railings + angled starlight lamp pylons
    g.tube([p + Vector((0, 0, 1.05)) for p in deck_l], 0.14, 5, "MAT_Steel")
    g.tube([p + Vector((0, 0, 1.05)) for p in deck_r], 0.14, 5, "MAT_Steel")
    for i in range(2, segs - 1, 3):
        for side_pts, sgn in ((deck_l, -1.0), (deck_r, 1.0)):
            base = side_pts[i]
            top = base + right * (sgn * 1.1) + Vector((0, 0, 5.2))
            g.tube([base, top], [0.18, 0.09], 5, "MAT_Steel")
            g.sphere(top, 0.30, 0.30, 0.30, "MAT_WarmBulb", segs=6, rings=5)
    # Center twin support piers reaching down into lake
    for frac in (0.33, 0.67):
        cp = a + fwd * (frac * length) + Vector((0, 0, math.sin(frac * math.pi) * 4.4 - 0.5))
        g.beveled_box(Vector((cp.x, cp.y, (cp.z + SEA_LEVEL - 1.5) * 0.5)), (2.0, 2.0, abs(cp.z - SEA_LEVEL + 1.5) * 0.5), "MAT_Concrete", bevel=0.25)


def _add_shenzhen_bay_bridge(g: pk.PbrGeo, bridge_axis_osm: list[list[float]]) -> None:
    """Iconic distant cable-stayed Shenzhen Bay Highway Bridge spanning southeast across the bay."""
    # Preserve real bridge bearing angle (SSE toward Hong Kong), framed cleanly south of the park
    p0_r, p1_r = bridge_axis_osm[0], bridge_axis_osm[-1]
    dx = p1_r[0] - p0_r[0]
    dy = p1_r[1] - p0_r[1]
    ln = math.hypot(dx, dy) or 1.0
    fwd = Vector((dx / ln, dy / ln, 0.0))
    right = Vector((-fwd.y, fwd.x, 0.0))

    start = Vector((-130.0, -345.0, SEA_LEVEL + 9.0))
    total_len = 760.0
    segs = 32
    hw = 9.0
    pts_c = []
    for i in range(segs + 1):
        t = i / segs
        h_bump = math.sin(t * math.pi) * 8.5
        pts_c.append(start + fwd * (t * total_len) + Vector((0.0, 0.0, h_bump)))

    for i in range(segs):
        a, b = pts_c[i], pts_c[i + 1]
        al, ar = a - right * hw, a + right * hw
        bl, br = b - right * hw, b + right * hw
        g.quad(al, ar, br, bl, "MAT_Road", [(0, 0), (1, 0), (1, 0.4), (0, 0.4)])
        drop = Vector((0, 0, -1.8))
        g.quad(al + drop, bl + drop, bl, al, "MAT_Concrete")
        g.quad(br + drop, ar + drop, ar, br, "MAT_Concrete")
        g.quad(ar + drop, al + drop, bl + drop, br + drop, "MAT_Concrete")
        if i % 3 == 0 and 0 < i < segs:
            for sgn in (-0.6, 0.6):
                pp = a + right * (sgn * hw)
                g.beveled_box(
                    Vector((pp.x, pp.y, (pp.z - 1.6 + SEA_LEVEL - 1.5) * 0.5)),
                    (1.5, 1.8, abs(pp.z - 1.6 - SEA_LEVEL + 1.5) * 0.5),
                    "MAT_Concrete",
                    bevel=0.18,
                )

    # Iconic single-plane tilted cable-stayed twin pylons (Shenzhen Bay Bridge signature!)
    for idx_frac in (0.30, 0.64):
        idx = int(segs * idx_frac)
        base = pts_c[idx]
        tower_h = 68.0
        tilt_vec = fwd * (-7.0 if idx_frac < 0.5 else 7.0)
        # Inverted-Y / curved sleek white pylon legs straddling deck
        p_top = base + tilt_vec + Vector((0, 0, tower_h))
        for sgn in (-1.0, 1.0):
            foot = base + right * (sgn * (hw + 2.5)) + Vector((0, 0, SEA_LEVEL - base.z - 1.5))
            g.tube([foot, base + right * (sgn * (hw + 1.0)), p_top], [2.8, 2.2, 1.3], 8, "MAT_Steel")
        g.sphere(p_top + Vector((0, 0, 0.35)), 1.2, 1.2, 1.6, "MAT_CyanAccent", segs=8, rings=5)

        # Crisp fan of white stay cables along both sides of each pylon
        for c_off in (-8, -6, -4, -2, 2, 4, 6, 8):
            ci = max(0, min(segs, idx + c_off))
            anchor_deck = pts_c[ci] + Vector((0, 0, 0.6))
            anchor_tower = base + tilt_vec * (0.45 + 0.5 * (abs(c_off) / 8.0)) + Vector(
                (0, 0, 26.0 + 36.0 * (abs(c_off) / 8.0))
            )
            g.tube([anchor_deck, anchor_tower], 0.24, 4, "MAT_Cable")


def _add_hill_mound(
    g: pk.PbrGeo,
    cx: float,
    cy: float,
    rx: float,
    ry: float,
    h: float,
    seed: float,
    mat: str,
    segs: int = 24,
) -> None:
    rings = 7
    base_z = SEA_LEVEL - 1.5
    ring_vs = []
    for ri in range(rings):
        t = (ri + 1) / rings  # 0.14 .. 1.0 radius
        # Multi-slope organic ridge profile instead of smooth hemisphere dome
        elev = max(0.0, math.pow(math.cos(t * math.pi * 0.5), 1.35))
        vs = []
        for si in range(segs):
            a = 2.0 * math.pi * si / segs
            wob = 1.0 + (0.18 * math.sin(a * 3.0 + seed) + 0.11 * math.cos(a * 5.0 - seed * 1.4)) * (0.35 + 0.65 * t)
            px = cx + math.cos(a) * rx * t * wob
            py = cy + math.sin(a) * ry * t * wob
            ridge = 1.0 - (0.18 * (0.5 - 0.5 * math.sin(a * 2.0 + seed)) + 0.10 * (0.5 - 0.5 * math.cos(a * 4.0 - seed * 0.8))) * t
            pz = base_z + h * elev * ridge
            vs.append(g.vert((px, py, pz)))
        ring_vs.append(vs)
    top_v = g.vert((cx, cy, base_z + h))
    for si in range(segs):
        sj = (si + 1) % segs
        g.face((top_v, ring_vs[0][si], ring_vs[0][sj]), mat, [(0.5, 0.5), (0, 0), (1, 0)])
    for ri in range(rings - 1):
        for si in range(segs):
            sj = (si + 1) % segs
            g.face(
                (ring_vs[ri][si], ring_vs[ri + 1][si], ring_vs[ri + 1][sj], ring_vs[ri][sj]),
                mat,
                [(0, 0), (0, 1), (1, 1), (1, 0)],
            )


def _add_start_arch_szbay(g: pk.PbrGeo, st: dict) -> None:
    hw = st["road_width"] * 0.5 + st["shoulder_width"] + 2.35
    rh = ft._flat_right(st)
    tf = ft._flat_tangent(st)
    p = st["pos_b"]
    rz = ft._face_dir(tf.x, tf.y)
    for side in (-1.0, 1.0):
        base = p + rh * (side * hw)
        # Sleek modern aerodynamic white steel & cyan pylon towers
        g.beveled_box(base + Vector((0, 0, 0.2)), (1.45, 1.55, 1.2), "MAT_Concrete", bevel=0.14, rot_z=rz)
        g.beveled_box(base + Vector((0, 0, 5.2)), (1.05, 1.20, 4.4), "MAT_Steel", bevel=0.18, rot_z=rz)
        g.beveled_box(base + Vector((0, 0, 5.2)) - rh * (side * 0.98), (0.14, 0.22, 4.2), "MAT_CyanAccent", bevel=0.05, rot_z=rz)
        g.beveled_box(base + Vector((0, 0, 10.0)), (1.15, 1.35, 0.35), "MAT_CyanAccent", bevel=0.08, rot_z=rz)
        g.tube([base + Vector((0, 0, 10.2)), base + Vector((0, 0, 13.4))], [0.16, 0.05], 6, "MAT_Steel")
        g.sphere(base + Vector((0, 0, 13.7)), 0.28, 0.28, 0.28, "MAT_GoldAccent", segs=8, rings=5)

    # Overhead crisp double-sided Shenzhen Bay banner beam (reads L->R from BOTH sides!)
    half_h = 2.0
    th = 0.52
    z_mid = 7.9
    L = p + rh * (-hw)
    R = p + rh * hw
    g.beveled_box(p + Vector((0, 0, z_mid)), (hw - 0.6, th * 0.85, half_h + 0.18), "MAT_Steel", bevel=0.10, rot_z=rz)
    # Front face (+tf, seen when looking backward toward start): viewer's left is R, viewer's right is L
    g.quad(
        R + Vector((0, 0, z_mid - half_h)) + tf * th,
        L + Vector((0, 0, z_mid - half_h)) + tf * th,
        L + Vector((0, 0, z_mid + half_h)) + tf * th,
        R + Vector((0, 0, z_mid + half_h)) + tf * th,
        "MAT_StartBanner",
        [(0, 0), (1, 0), (1, 1), (0, 1)],
    )
    # Back face (-tf, seen by racers approaching START_FINISH along +tf): viewer's left is L, viewer's right is R
    g.quad(
        L + Vector((0, 0, z_mid - half_h)) - tf * th,
        R + Vector((0, 0, z_mid - half_h)) - tf * th,
        R + Vector((0, 0, z_mid + half_h)) - tf * th,
        L + Vector((0, 0, z_mid + half_h)) - tf * th,
        "MAT_StartBanner",
        [(0, 0), (1, 0), (1, 1), (0, 1)],
    )
    g.tube([L + Vector((0, 0, z_mid + half_h + 0.25)), R + Vector((0, 0, z_mid + half_h + 0.25))], 0.22, 8, "MAT_GoldAccent")
    g.tube([L + Vector((0, 0, z_mid - half_h - 0.22)), R + Vector((0, 0, z_mid - half_h - 0.22))], 0.20, 8, "MAT_CyanAccent")

    # Crisp checkered finish stripe painted flat on the road (lift 0.045 m — float32 prevents Z-fighting!)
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


def _add_mangrove_cluster(g: pk.PbrGeo, pos: Vector, scale: float = 1.0) -> None:
    offsets = (
        (0.0, 0.0, 1.0, 2.2, 2.0, 1.5),
        (1.8, 0.8, 0.85, 1.6, 1.5, 1.25),
        (-1.6, 0.9, 0.80, 1.5, 1.4, 1.15),
    )
    for ox, oy, oz, rx, ry, rz in offsets:
        g.sphere(
            pos + Vector((ox * scale, oy * scale, oz * scale)),
            rx * scale,
            ry * scale,
            rz * scale,
            "MAT_Foliage",
            segs=8,
            rings=5,
        )


def _add_billboard_panel(g: pk.PbrGeo, pos: Vector, yaw: float, scale: float = 1.0) -> None:
    ca, sa = math.cos(yaw), math.sin(yaw)
    rh = Vector((ca, sa, 0.0))
    fw = Vector((-sa, ca, 0.0))
    hw, hh = 5.2 * scale, 2.6 * scale
    zc = pos.z + 6.4 * scale
    for sgn in (-0.65, 0.65):
        bp = pos + rh * (sgn * hw)
        g.tube([Vector((bp.x, bp.y, pos.z - 0.8)), Vector((bp.x, bp.y, zc - hh))], 0.24 * scale, 6, "MAT_Steel")
    g.beveled_box(Vector((pos.x, pos.y, zc)), (hw + 0.3, 0.22, hh + 0.3), "MAT_Steel", bevel=0.10, rot_z=yaw)
    center = Vector((pos.x, pos.y, zc))
    # Front (+fw) & back (-fw) faces both map left->right cleanly from viewer perspective
    g.quad(
        center + rh * hw - Vector((0, 0, hh)) + fw * 0.25,
        center - rh * hw - Vector((0, 0, hh)) + fw * 0.25,
        center - rh * hw + Vector((0, 0, hh)) + fw * 0.25,
        center + rh * hw + Vector((0, 0, hh)) + fw * 0.25,
        "MAT_BillboardBay",
        [(0, 0), (1, 0), (1, 1), (0, 1)],
    )
    g.quad(
        center - rh * hw - Vector((0, 0, hh)) - fw * 0.25,
        center + rh * hw - Vector((0, 0, hh)) - fw * 0.25,
        center + rh * hw + Vector((0, 0, hh)) - fw * 0.25,
        center - rh * hw + Vector((0, 0, hh)) - fw * 0.25,
        "MAT_BillboardBay",
        [(0, 0), (1, 0), (1, 1), (0, 1)],
    )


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

    # Track centerline polyline for fast building/prop clearance checks
    track_poly_xy = [(st["pos_b"].x, st["pos_b"].y) for st in trk.stations]

    # 1. Roadway + Shenzhen Bay coral-red greenway + concrete curbs + seawall deck
    ft._add_strip(
        g, trk,
        lambda st: ft._pt(st, -st["road_width"] * 0.5, 0.0),
        lambda st: ft._pt(st, st["road_width"] * 0.5, 0.0),
        "MAT_Road", u_scale=0.09, v_scale=0.09,
    )
    # Crisp dashed centerline & solid white edge markings (lift 0.035~0.04 m)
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
        p0 = ft._pt(st0, -0.11, 0.038)
        p1 = ft._pt(st0, 0.11, 0.038)
        p2 = ft._pt(st1, 0.11, 0.038)
        p3 = ft._pt(st1, -0.11, 0.038)
        g.quad(p0, p1, p2, p3, "MAT_LineWhite")

    # Iconic coral-terracotta cycling greenway shoulder strips + alternating cyan/cream curbs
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
        # Coral-red Shenzhen Bay greenway promenade path along the shoulder!
        ft._add_strip(
            g, trk,
            lambda st, sd=sd: ft._pt(st, sd * (st["road_width"] * 0.5 + 0.55), 0.010),
            lambda st, sd=sd: ft._pt(st, sd * (st["road_width"] * 0.5 + st["shoulder_width"] + 0.90), -0.02),
            "MAT_Promenade",
            u_scale=0.14, v_scale=0.14,
            flip=(sd < 0),
        )
        # Structural embankment seawall apron down into water/parkland
        ft._add_strip(
            g, trk,
            lambda st, sd=sd: ft._pt(st, sd * (st["road_width"] * 0.5 + st["shoulder_width"] + 0.90), -0.02),
            lambda st, sd=sd: Vector((
                ft._pt(st, sd * (st["road_width"] * 0.5 + st["shoulder_width"] + 1.80), 0.0).x,
                ft._pt(st, sd * (st["road_width"] * 0.5 + st["shoulder_width"] + 1.80), 0.0).y,
                SEA_LEVEL - 1.6,
            )),
            "MAT_Concrete",
            u_scale=0.08, v_scale=0.08,
            flip=(sd < 0),
        )

    # Clean bayfront white steel & cyan railings strictly outside |d| >= wall + 0.72 m
    for i in range(0, len(trk.stations), 3):
        st = trk.stations[i]
        st_n = trk.stations[(i + 3) % len(trk.stations)]
        rh, rh_n = ft._flat_right(st), ft._flat_right(st_n)
        for sd in (-1.0, 1.0):
            d_rail = sd * (st["road_width"] * 0.5 + st["shoulder_width"] + 0.78)
            d_rail_n = sd * (st_n["road_width"] * 0.5 + st_n["shoulder_width"] + 0.78)
            p0 = st["pos_b"] + rh * d_rail
            p1 = st_n["pos_b"] + rh_n * d_rail_n
            # Top crisp rail + lower mid-bar + clean vertical posts
            g.tube([p0 + Vector((0, 0, 1.02)), p1 + Vector((0, 0, 1.02))], 0.085, 5, "MAT_Steel")
            g.tube([p0 + Vector((0, 0, 0.55)), p1 + Vector((0, 0, 0.55))], 0.05, 5, "MAT_CyanAccent" if i % 6 == 0 else "MAT_Steel")
            if i % 3 == 0:
                g.beveled_box(p0 + Vector((0, 0, 0.54)), (0.12, 0.12, 0.54), "MAT_Steel", bevel=0.025)

    # 2. Vast sparkling Shenzhen Bay water surface (`MAT_Water_ShenzhenBay` -> GLSL shader)
    R_SEA = 1250.0
    segs_sea = 64
    c_sea = g.vert((80.0, -80.0, SEA_LEVEL))
    ring = [
        g.vert((80.0 + math.cos(2 * math.pi * i / segs_sea) * R_SEA, -80.0 + math.sin(2 * math.pi * i / segs_sea) * R_SEA, SEA_LEVEL))
        for i in range(segs_sea)
    ]
    for i in range(segs_sea):
        g.face((c_sea, ring[i], ring[(i + 1) % segs_sea]), "MAT_Water", [(0.5, 0.5), (0, 0), (1, 0)])

    # 3. Smooth curved Nanshan landmass (west/north inland peninsula, east/south open Shenzhen Bay!)
    # Follow outer east/south track embankment cleanly with no boxy ocean corners.
    south_east_coast = []
    for k in (11.0, 11.6, 12.2, 12.8, 13.4, 14.0, 14.6, 15.2, 15.8, 16.4, 0.0, 0.6, 1.2, 1.8, 2.4, 3.0, 3.6):
        st = trk.at_ctrl(k)
        rh = ft._flat_right(st)
        extra = 8.4 if (k >= 11.0 and k <= 14.6) else 6.8
        south_east_coast.append((st["pos_b"].x + rh.x * extra, st["pos_b"].y + rh.y * extra))
    nanshan_poly = [
        (-860.0, -340.0),
        (-520.0, -310.0),
        (-280.0, -255.0),
        *south_east_coast,
        (225.0, 215.0),
        (360.0, 250.0),
        (560.0, 295.0),
        (820.0, 390.0),
        (920.0, 820.0),
        (-860.0, 820.0),
    ]
    _add_flat_polygon_fan(g, nanshan_poly, SEA_LEVEL + 1.45, "MAT_Grass", uv_scale=0.020)
    # Concrete seawall drop along the coastal edge facing Shenzhen Bay
    for i in range(len(nanshan_poly)):
        a = nanshan_poly[i]
        b = nanshan_poly[(i + 1) % len(nanshan_poly)]
        if a[1] < 380.0 and b[1] < 380.0 and a[0] > -300.0:
            g.quad(
                Vector((a[0], a[1], SEA_LEVEL - 1.2)),
                Vector((b[0], b[1], SEA_LEVEL - 1.2)),
                Vector((b[0], b[1], SEA_LEVEL + 1.45)),
                Vector((a[0], a[1], SEA_LEVEL + 1.45)),
                "MAT_Concrete",
            )

    # 4. Inner Talent Park meadow inside the loop + crisp real OSM inner lake (`深圳湾内湖`)!
    inner_park = []
    for st in trk.stations[::4]:
        rh = ft._flat_right(st)
        d_in = -(st["road_width"] * 0.5 + st["shoulder_width"] + 0.5)
        inner_park.append((st["pos_b"].x + rh.x * d_in, st["pos_b"].y + rh.y * d_in))
    _add_flat_polygon_fan(g, inner_park, SEA_LEVEL + 1.72, "MAT_Grass", uv_scale=0.028)

    # Real OSM inner lake polygon inset slightly away from track inner edge (ear-clipped -> zero Z-fighting!)
    raw_lake = [_to_world_xy(p) for p in osm["innerLake"]]
    lcx, lcy = _centroid(raw_lake)
    safe_lake = []
    for px, py in raw_lake:
        cur_x, cur_y = px, py
        for _ in range(12):
            if _dist_to_polyline(cur_x, cur_y, track_poly_xy, closed=True) >= 18.0:
                break
            cur_x = cur_x + (lcx - cur_x) * 0.14
            cur_y = cur_y + (lcy - cur_y) * 0.14
        safe_lake.append((cur_x, cur_y))
    _add_flat_polygon_fan(g, safe_lake, SEA_LEVEL + 1.88, "MAT_Lake", uv_scale=0.02)
    _add_polygon_curb(g, safe_lake, SEA_LEVEL + 1.70, SEA_LEVEL + 2.08, 1.8, "MAT_ParkPath")
    # Waterfront bougainvillea flower clusters along the Talent Park bank & overlook
    for fi in range(0, len(safe_lake), 7):
        px, py = safe_lake[fi]
        dx, dy = px - lcx, py - lcy
        ln = math.hypot(dx, dy) or 1.0
        bx, by = px + dx / ln * 4.5, py + dy / ln * 4.5
        if _dist_to_polyline(bx, by, track_poly_xy, closed=True) > 15.0:
            _add_mangrove_cluster(g, Vector((bx, by, SEA_LEVEL + 1.80)), scale=0.85)
            g.sphere(Vector((bx + 1.2, by - 0.8, SEA_LEVEL + 3.0)), 0.75, 0.75, 0.55, "MAT_FlowerPink", segs=6, rings=4)

    # Small coastal pavilion overlooking Starlight Bridge on Talent Park inner bank
    pav_p = Vector((26.0, -52.0, SEA_LEVEL + 1.95))
    g.revolve_z([(6.5, 0.0), (6.0, 0.65)], 8, "MAT_Concrete", center=(pav_p.x, pav_p.y, pav_p.z), cap_top=True)
    for pi in range(6):
        pa = pi * math.pi / 3.0
        col_b = Vector((pav_p.x + math.cos(pa) * 4.6, pav_p.y + math.sin(pa) * 4.6, pav_p.z + 0.6))
        g.tube([col_b, col_b + Vector((0, 0, 4.4))], 0.24, 6, "MAT_Steel")
    g.revolve_z([(6.8, 5.0), (4.2, 6.8), (0.8, 8.2)], 8, "MAT_CyanAccent", center=(pav_p.x, pav_p.y, pav_p.z), cap_bottom=True)

    # Starlight Bridge across Talent Park inner lake!
    if "starlight_bridge" in osm["landmarks"]:
        sb_pts = [_to_world_xy(p) for p in osm["landmarks"]["starlight_bridge"]["points"]]
        if len(sb_pts) >= 2:
            # Extend slightly inward/outward visually so it touches both lake banks cleanly
            p0, p1 = sb_pts[0], sb_pts[-1]
            _add_starlight_bridge(g, (p0[0] - 8.0, p0[1] - 12.0), (p1[0] + 6.0, p1[1] + 10.0))

    # 5. Hero Landmarks at real OSM positions!
    if "spring_bamboo" in osm["landmarks"]:
        bx, by = _to_world_xy(osm["landmarks"]["spring_bamboo"]["center"])
        # Keep Spring Bamboo majestically towering just outside the NW curve
        _add_spring_bamboo(g, bx - 10.0, by + 18.0, SEA_LEVEL + 1.45, _scale_height(392.5))

    if "spring_cocoon_arena" in osm["landmarks"]:
        ax, ay = _to_world_xy(osm["landmarks"]["spring_cocoon_arena"]["center"])
        # Keep Spring Cocoon prominent right outside the North straight
        _add_spring_cocoon(g, ax, ay - 22.0, SEA_LEVEL + 1.45)

    # Distant cable-stayed Shenzhen Bay Bridge sweeping SSE toward Hong Kong
    _add_shenzhen_bay_bridge(g, osm["shenzhenBayBridgeAxis"])

    # 6. Real OSM Houhai CBD skyline (filtered strictly clear of track & heroes!)
    chunsun_xy = _to_world_xy(osm["landmarks"]["spring_bamboo"]["center"])
    cocoon_xy = _to_world_xy(osm["landmarks"]["spring_cocoon_arena"]["center"])
    bldg_count = 0
    for idx, b in enumerate(osm["buildings"]):
        fp = [_to_world_xy(p) for p in b["footprint"]]
        bcx, bcy = _centroid(fp)
        # Skip if any vertex/center comes near track corridor, inside the inner lake, or clips heroes
        if _dist_to_polyline(bcx, bcy, track_poly_xy, closed=True) < 26.0:
            continue
        if any(_dist_to_polyline(p[0], p[1], track_poly_xy, closed=True) < 16.5 for p in fp):
            continue
        if _point_in_poly(bcx, bcy, inner_park):
            continue
        if math.hypot(bcx - (chunsun_xy[0] - 10.0), bcy - (chunsun_xy[1] + 18.0)) < 28.0:
            continue
        if math.hypot(bcx - cocoon_xy[0], bcy - (cocoon_xy[1] - 22.0)) < 58.0:
            continue
        # Only build landside Houhai / Nanshan towers (west/north)
        if bcx > 130.0 and bcy < 170.0:
            continue

        h_world = _scale_height(b["height"])
        kind = b["kind"]
        if kind == "residential":
            side_mat = "MAT_Residential"
        elif kind == "supertall":
            side_mat = ("MAT_GlassSilver", "MAT_GlassBlue")[idx % 2]
        else:
            side_mat = ("MAT_GlassTeal", "MAT_GlassBlue", "MAT_GlassSilver")[idx % 3]
        roof_mat = "MAT_Concrete"
        _extrude_footprint(g, fp, SEA_LEVEL + 1.40, SEA_LEVEL + 1.40 + h_world, side_mat, roof_mat)

        # Stepped sleek rooftop crown & mechanical penthouse on tall towers
        if h_world >= 38.0:
            crown_fp = [(bcx + (p[0] - bcx) * 0.68, bcy + (p[1] - bcy) * 0.68) for p in fp]
            crown_h = min(10.0, h_world * 0.12)
            _extrude_footprint(
                g,
                crown_fp,
                SEA_LEVEL + 1.40 + h_world,
                SEA_LEVEL + 1.40 + h_world + crown_h,
                "MAT_Steel" if idx % 2 == 0 else "MAT_Concrete",
                "MAT_CyanAccent" if kind == "supertall" else "MAT_Concrete",
                u_scale=0.06,
                v_scale=0.08,
            )
            if kind == "supertall":
                g.tube(
                    [
                        Vector((bcx, bcy, SEA_LEVEL + 1.40 + h_world + crown_h)),
                        Vector((bcx, bcy, SEA_LEVEL + 1.40 + h_world + crown_h + 7.5)),
                    ],
                    [0.45, 0.10],
                    5,
                    "MAT_Steel",
                )
        bldg_count += 1

    # 7. Distant 360° scenic horizon hills: Hong Kong (SE/S across the bay) + Nanshan (W)
    for hx, hy, rx, ry, hh, sd in (
        # Hong Kong New Territories / Lau Fau Shan ridge across Shenzhen Bay (south/east)
        (560.0, -560.0, 260.0, 140.0, 82.0, 0.8),
        (240.0, -680.0, 230.0, 120.0, 68.0, 2.1),
        (760.0, -240.0, 220.0, 150.0, 74.0, 3.3),
        (720.0,  200.0, 240.0, 145.0, 78.0, 4.7),
        # Distant Shenzhen Dananshan / western hills pulled west clear of Houhai towers
        (-690.0, -160.0, 185.0, 205.0, 102.0, 1.4),
        (-650.0,  380.0, 200.0, 165.0,  92.0, 2.9),
        ( -80.0,  580.0, 220.0, 120.0,  58.0, 5.1),
    ):
        _add_hill_mound(g, hx, hy, rx, ry, hh, sd, "MAT_HillGreen", segs=18)

    # Southern mangrove clusters & scenic coastal rocks outside the seawall
    for k in (11.6, 12.2, 13.0, 13.8, 14.5, 1.2, 2.0):
        st = trk.at_ctrl(k)
        rh = ft._flat_right(st)
        mp = st["pos_b"] + rh * (st["road_width"] * 0.5 + st["shoulder_width"] + 7.2)
        _add_mangrove_cluster(g, Vector((mp.x, mp.y, SEA_LEVEL + 0.15)), scale=1.15)

    # Bespoke Shenzhen Bay roadside billboards placed strictly clear of corridor
    for k, sd in ((0.45, -1.0), (5.5, 1.0), (10.1, -1.0)):
        st = trk.at_ctrl(k)
        rh = ft._flat_right(st)
        yaw = ft._face_dir(st["tangent_b"].x, st["tangent_b"].y) + (math.pi * 0.22 if sd < 0 else -math.pi * 0.22)
        bp = st["pos_b"] + rh * (sd * (st["road_width"] * 0.5 + st["shoulder_width"] + 9.2))
        _add_billboard_panel(g, Vector((bp.x, bp.y, SEA_LEVEL + 1.6)), yaw, scale=1.0)

    # 8. Start/Finish arch, boost pads & jump ramps + Triggers
    _add_start_arch_szbay(g, trk.stations[0])
    plan = ft.place_triggers(trk, TRACK_SPEC, c_trig)
    ft._add_boost_and_ramps(g, plan)

    g.to_object("SzBay_Static_Visual", mats, collection=c_visual, smooth=True, recalc_normals=False)

    # 9. Instanced decor props (`TRACK_INSTANCES` — strictly outside |d| <= wall + margin, positive scale!)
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

    # Coastal palms & street lamps lining the promenade & park (balanced rhythm for <=240k decor budget)
    for i in range(0, len(trk.stations), 26):
        st = trk.stations[i]
        rh = ft._flat_right(st)
        rz = ft._face_dir(st["tangent_b"].x, st["tangent_b"].y)
        for sd in (-1.0, 1.0):
            # Seat lamps firmly atop the seawall embankment deck (wall + 1.45 m, deck reaches wall + 1.80 m)
            d_lamp = sd * (st["road_width"] * 0.5 + st["shoulder_width"] + 1.45)
            p_lamp = st["pos_b"] + rh * d_lamp
            _add_inst("lamp_post", Vector((p_lamp.x, p_lamp.y, st["pos_b"].z - 0.12)), rz + (math.pi if sd < 0 else 0.0), 1.0)
    for i in range(0, len(trk.stations), 24):
        st = trk.stations[i]
        rh = ft._flat_right(st)
        rz = ft._face_dir(st["tangent_b"].x, st["tangent_b"].y)
        for sd in (-1.0, 1.0):
            d_palm = sd * (st["road_width"] * 0.5 + st["shoulder_width"] + 5.6)
            p_palm = st["pos_b"] + rh * d_palm
            # Keep outer palms strictly on inland Nanshan park/city ground (never hovering over bay water)
            if sd < 0 or _point_in_poly(p_palm.x, p_palm.y, nanshan_poly):
                _add_inst("tree_palm", Vector((p_palm.x, p_palm.y, SEA_LEVEL + 1.65)), rz + i * 0.4, 0.95 + (i % 3) * 0.12)

    # Spectator stands near Start/Finish & Spring Cocoon plaza (outside corridor!)
    for k, sd, extra in ((0.15, -1.0, 10.2), (4.8, 1.0, 10.8), (13.6, -1.0, 10.2)):
        st = trk.at_ctrl(k)
        rh = ft._flat_right(st)
        p = st["pos_b"] + rh * (sd * (st["road_width"] * 0.5 + st["shoulder_width"] + extra))
        yaw = ft._face_dir(st["tangent_b"].x, st["tangent_b"].y) + (-math.pi * 0.5 if sd > 0 else math.pi * 0.5)
        _add_inst("spectator_stand", Vector((p.x, p.y, SEA_LEVEL + 1.65)), yaw, 0.95)

    # Modern bus stops along Keyuan S Rd / Houhai CBD
    for k in (7.8, 9.8, 11.2):
        st = trk.at_ctrl(k)
        rh = ft._flat_right(st)
        p = st["pos_b"] + rh * (st["road_width"] * 0.5 + st["shoulder_width"] + 7.2)
        yaw = ft._face_dir(st["tangent_b"].x, st["tangent_b"].y) - math.pi * 0.5
        _add_inst("bus_stop", Vector((p.x, p.y, SEA_LEVEL + 1.65)), yaw, 1.0)

    # Waving spectators safely tucked outside the balustrades
    for k, sd in ((0.08, -1.0), (0.28, -1.0), (4.5, 1.0), (5.1, 1.0), (13.3, -1.0), (13.9, -1.0)):
        st = trk.at_ctrl(k)
        rh = ft._flat_right(st)
        p = st["pos_b"] + rh * (sd * (st["road_width"] * 0.5 + st["shoulder_width"] + 5.2))
        yaw = ft._face_dir(st["tangent_b"].x, st["tangent_b"].y) + (-math.pi * 0.5 if sd > 0 else math.pi * 0.5)
        _add_inst("pedestrian", Vector((p.x, p.y, SEA_LEVEL + 1.65)), yaw, 1.05, anim={"kind": "wave", "speed": 1.4, "phase": k, "amp": 0.45})

    # Coastal rocks outside seawall edge along Shenzhen Bay
    for rx, ry, sc in (
        (175.0, -70.0, 1.8), (185.0, -10.0, 1.5), (182.0, 65.0, 1.7),
        (155.0, -195.0, 2.0), (92.0, -250.0, 1.8), (-12.0, -262.0, 1.6),
    ):
        _add_inst("rock", Vector((rx, ry, SEA_LEVEL - 0.15)), rx * 0.05, sc)

    # Gently bobbing sailboats out on sparkling Shenzhen Bay (east & south)!
    for idx, (sx, sy, rot, sc) in enumerate([
        (255.0, -55.0, 0.35, 1.35),
        (295.0, 48.0, -0.55, 1.25),
        (240.0, -185.0, 0.90, 1.40),
        (360.0, -130.0, 2.10, 1.50),
        (120.0, -320.0, -0.25, 1.35),
        (325.0, 155.0, 1.20, 1.20),
    ]):
        _add_inst("sailboat", Vector((sx, sy, SEA_LEVEL)), rot, sc, anim={"kind": "bob", "speed": 0.45, "phase": idx * 1.1, "amp": 0.32})

    # Crisp white fluffy clouds drifting high in the clear blue sky
    for idx, (cx, cy, cz, sc) in enumerate([
        (140.0, 260.0, 118.0, 2.6),
        (-180.0, 180.0, 132.0, 2.9),
        (310.0, -80.0, 124.0, 2.8),
        (40.0, -340.0, 130.0, 3.0),
        (-280.0, -210.0, 116.0, 2.5),
        (260.0, 140.0, 142.0, 2.4),
    ]):
        _add_inst("cloud", Vector((cx, cy, cz)), idx * 0.6, sc, anim={"kind": "drift", "speed": 0.06, "phase": idx * 0.9, "amp": 12.0})

    # Save .blend file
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
