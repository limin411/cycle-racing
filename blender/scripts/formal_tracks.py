#!/usr/bin/env python3
"""Formal themed tracks: sunny seaside circuit (day) + neon city overpass (night).

Both tracks are generated procedurally from a hand-designed control polygon
(``TRACK_SPECS[*]["ctrl"]``):

1. the polygon is uniformly scaled in XY until the closed Bezier centreline
   hits the target lap length (950-1050 m),
2. the curve is resampled every ~2 m into banked road frames (the same
   ``build_frames`` maths the exporter uses, so visuals and gameplay samples
   match to the millimetre),
3. the road cross-section, theme scenery, gameplay triggers and instanced
   decor are laid out in "control-point units" (``k = 3.5`` is halfway
   between control points 3 and 4) or in metres along the lap.

Conventions
-----------
* Blender Z-up, clockwise travel direction => right-hand turns are positive.
* A strip face ``[a_i, b_i, b_j, a_j]`` has normal ``(b - a) x tangent``;
  ``add_side`` takes care of the mirror for the left-hand side of the road.
* Every static mesh lives in ``TRACK_VISUAL`` with identity transforms and
  only palette / emissive materials.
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
from formal_props import (  # noqa: E402
    PALETTE_UV,
    MeshBuilder,
    make_emissive_material,
)
from lowpoly import Geo  # noqa: E402

REPO_ROOT = Path(__file__).resolve().parents[2]
TRACKS_DIR = REPO_ROOT / "blender" / "tracks"

FPS = 30
TRACK_TARGET_STEP = 2.0
CURVE_RESOLUTION_U = 12
SEA_LEVEL = 0.80

# ===========================================================================
# Track specs
# ===========================================================================
# ctrl entries: (x, y, z, width factor, bank in radians)
#   * x / y are design units (scaled to hit ``target_length``)
#   * width factor multiplies ``base_width`` (road width stays inside 9-14 m)
#   * bank > 0 leans the road into a right-hand turn

TRACK_SPECS = [
    {
        "id": "sunny_seaside",
        "display": "阳光海滨环道",
        "default_laps": 2,
        "sky_preset": "sunny_day",
        "hidden_in_lobby": False,
        "theme": "seaside",
        "base_width": 11.6,
        "shoulder": 2.6,
        "target_length": 1000.0,
        "checkpoints": 5,
        "ctrl": [
            (60, -110, 3.0, 1.00, 0.00),   # 0 start / finish (beach straight)
            (0, -110, 3.0, 1.02, 0.00),
            (-60, -110, 3.2, 1.05, 0.01),
            (-115, -95, 3.8, 1.08, 0.05),  # 3 right-hander, start of the climb
            (-145, -50, 6.5, 1.10, 0.09),
            (-140, 10, 10.5, 1.06, 0.07),
            (-110, 65, 13.0, 1.00, 0.05),  # 6 headland summit
            (-65, 95, 12.5, 0.97, 0.04),
            (-20, 78, 10.0, 1.02, -0.03),  # 8 S-bend (left)
            (25, 102, 7.5, 1.06, 0.05),    # 9 S-bend (right)
            (70, 108, 5.5, 1.08, 0.06),
            (105, 85, 4.2, 1.10, 0.09),    # 11 rocky-point chicane
            (100, 45, 3.2, 1.05, 0.08),
            (125, 10, 2.4, 1.00, -0.04),   # 13 causeway start
            (140, -35, 3.3, 0.98, 0.02),   # 14 bridge hump
            (135, -80, 2.5, 1.00, 0.03),
            (105, -105, 2.6, 1.02, 0.06),  # 16 back onto the beach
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
        "base_width": 11.0,
        "shoulder": 1.9,
        "target_length": 1000.0,
        "checkpoints": 5,
        "ctrl": [
            (-110, -102, 12.0, 1.00, 0.00),  # 0 start / finish on the high deck
            (-160, -100, 12.0, 1.03, 0.01),
            (-197, -76, 11.3, 1.06, 0.06),
            (-212, -30, 10.2, 1.09, 0.09),
            (-200, 25, 8.8, 1.08, 0.09),
            (-168, 70, 7.2, 1.04, 0.07),
            (-118, 94, 5.9, 1.00, 0.05),
            (-66, 88, 4.8, 0.97, 0.03),
            (-28, 55, 4.2, 0.96, 0.01),
            (0, 0, 4.0, 1.00, 0.00),         # 9 low pass (under the flyover)
            (28, -50, 4.4, 1.02, -0.02),
            (62, -88, 5.5, 1.05, -0.06),
            (110, -98, 7.0, 1.08, -0.08),
            (155, -75, 8.5, 1.10, -0.09),
            (176, -30, 10.0, 1.10, -0.09),
            (166, 25, 11.5, 1.06, -0.08),
            (130, 72, 12.4, 1.02, -0.06),
            (85, 90, 12.5, 1.00, -0.04),
            (38, 58, 12.2, 0.98, -0.02),
            (0, 0, 12.0, 1.00, 0.00),        # 19 high pass (flyover)
            (-22, -42, 12.0, 1.02, 0.01),
            (-48, -78, 12.0, 1.04, 0.04),
            (-72, -97, 12.0, 1.02, 0.03),
        ],
        "zones": {
            "flyover": (19.0, 19.0),
            "underpass": (9.0, 9.0),
        },
        "boost_pads": [(1.5, 2.7), (3.5, -2.7), (6.5, 2.7), (11.5, -2.7), (14.5, 2.7), (21.0, -2.7)],
        "ramps": [(2.6, 0.0), (12.5, -1.6), (17.5, 1.6)],
        "crosswinds": [(5.5, 36.0, 4.2), (10.5, 36.0, -4.0), (16.5, 36.0, 4.4)],
        "box_groups": [(4.5, [-3.0, 0.0, 3.0]), (7.4, [-3.0, 0.0, 3.0]), (13.5, [-3.0, 0.0, 3.0]), (20.3, [-3.0, 0.0, 3.0])],
    },
]


# ===========================================================================
# Small maths helpers
# ===========================================================================


def _clamp01(t: float) -> float:
    return 0.0 if t <= 0.0 else 1.0 if t >= 1.0 else t


def _smooth(t: float) -> float:
    t = _clamp01(t)
    return t * t * (3.0 - 2.0 * t)


def _lerp(a, b, t):
    return a + (b - a) * t


def _zone(s: float, s0: float, s1: float, ramp: float, total: float) -> float:
    """Smooth 0..1 membership of ``s`` in the cyclic interval ``[s0, s1]``."""
    span = (s1 - s0) % total
    d = (s - s0) % total
    if d <= span:
        inside = min(d, span - d)
    else:
        inside = -min(d - span, total - d)
    return _smooth((inside + 0.5 * ramp) / ramp)


def _face_dir(dx: float, dy: float) -> float:
    """Rotation about Z that turns a prop's ``-Y`` front towards ``(dx, dy)``."""
    return math.atan2(dy, dx) + math.pi * 0.5


def _pt(st: dict, d: float, lift: float = 0.0) -> Vector:
    return st["pos_b"] + st["right_b"] * d + st["up_b"] * lift


def _flat_right(st: dict) -> Vector:
    r = Vector((st["right_b"].x, st["right_b"].y, 0.0))
    if r.length_squared < 1e-9:
        return Vector((1.0, 0.0, 0.0))
    return r.normalized()


def _flat_tangent(st: dict) -> Vector:
    t = Vector((st["tangent_b"].x, st["tangent_b"].y, 0.0))
    if t.length_squared < 1e-9:
        return Vector((0.0, -1.0, 0.0))
    return t.normalized()


# ===========================================================================
# Centreline: fit the control polygon to the target length, then sample
# ===========================================================================


class _Track:
    """Sampled centreline with helpers to address it by arc length / ctrl index."""

    def __init__(self, stations, step, total, ctrl_s, n_ctrl):
        self.st = stations
        self.n = len(stations)
        self.step = step
        self.total = total
        self.ctrl_s = ctrl_s
        self.n_ctrl = n_ctrl

    # -- addressing --------------------------------------------------------
    def s_ctrl(self, k: float) -> float:
        k = k % self.n_ctrl
        i = int(math.floor(k))
        f = k - i
        s0 = self.ctrl_s[i]
        s1 = self.ctrl_s[(i + 1) % self.n_ctrl]
        if i + 1 >= self.n_ctrl:
            s1 += self.total
        return (s0 + (s1 - s0) * f) % self.total

    def at(self, s: float) -> dict:
        s = s % self.total
        f = s / self.step
        i = int(math.floor(f)) % self.n
        j = (i + 1) % self.n
        t = f - math.floor(f)
        a, b = self.st[i], self.st[j]
        out = dict(a)
        out["s"] = s
        out["index"] = i
        out["pos_b"] = a["pos_b"].lerp(b["pos_b"], t)
        out["tangent_b"] = a["tangent_b"].lerp(b["tangent_b"], t).normalized()
        out["right_b"] = a["right_b"].lerp(b["right_b"], t).normalized()
        out["up_b"] = a["up_b"].lerp(b["up_b"], t).normalized()
        out["road_width"] = a["road_width"] + (b["road_width"] - a["road_width"]) * t
        out["curvature"] = a["curvature"] + (b["curvature"] - a["curvature"]) * t
        for key in ("cw", "bw", "hill", "apron", "drop"):
            if key in a and key in b:
                out[key] = a[key] + (b[key] - a[key]) * t
        return out

    def at_ctrl(self, k: float) -> dict:
        return self.at(self.s_ctrl(k))

    # -- spatial queries ---------------------------------------------------
    def min_xy_dist(self, p: Vector, z_gap: float = 0.0, s_ref=None, ds_min: float = 0.0, ds_max=None) -> float:
        """Smallest horizontal distance from ``p`` to the centreline.

        With ``z_gap > 0`` only samples whose height differs from ``p.z`` by
        more than ``z_gap`` are considered (the other deck of the flyover).
        With ``s_ref`` only samples at least ``ds_min`` (and at most
        ``ds_max``) metres of arc length away from ``s_ref`` are considered.
        """
        best = math.inf
        for st in self.st:
            if z_gap > 0.0 and abs(st["pos_b"].z - p.z) < z_gap:
                continue
            if s_ref is not None:
                ds = abs(st["s"] - s_ref)
                ds = min(ds, self.total - ds)
                if ds < ds_min or (ds_max is not None and ds > ds_max):
                    continue
            d = math.hypot(st["pos_b"].x - p.x, st["pos_b"].y - p.y)
            if d < best:
                best = d
        return best

    def max_abs_curvature(self) -> float:
        return max(abs(st["curvature"]) for st in self.st)


def _ctrl_points(spec: dict, scale: float) -> list:
    return [Vector((c[0] * scale, c[1] * scale, c[2])) for c in spec["ctrl"]]


def _ctrl_tangents(pts: list) -> list:
    n = len(pts)
    out = []
    for i in range(n):
        t = pts[(i + 1) % n] - pts[(i - 1) % n]
        out.append(t.normalized() if t.length > 1e-6 else Vector((0.0, -1.0, 0.0)))
    return out


def _dense_polyline(spec: dict, scale: float, subdiv: int) -> list:
    """Same Bezier evaluation as ``common.spline.sample_curve_control_points``."""
    pts = _ctrl_points(spec, scale)
    tangents = _ctrl_tangents(pts)
    n = len(pts)
    dense = []
    for i in range(n):
        p0 = pts[i]
        p3 = pts[(i + 1) % n]
        d = (p3 - p0).length / 3.0
        bez = interpolate_bezier(p0, p0 + tangents[i] * d, p3 - tangents[(i + 1) % n] * d, p3, subdiv + 1)
        dense.extend(bez[:subdiv])
    return dense


def _fit_scale(spec: dict) -> float:
    scale = 1.0
    for _ in range(12):
        dense = _dense_polyline(spec, scale, CURVE_RESOLUTION_U * 2)
        total = 0.0
        for i in range(len(dense)):
            total += (dense[(i + 1) % len(dense)] - dense[i]).length
        if abs(total - spec["target_length"]) < 0.02:
            break
        scale *= spec["target_length"] / total
    return scale


def _make_curve(coll, spec: dict, scale: float):
    pts = _ctrl_points(spec, scale)
    tangents = _ctrl_tangents(pts)
    n = len(pts)
    cu = bpy.data.curves.new("Track_Centerline", "CURVE")
    cu.dimensions = "3D"
    cu.twist_mode = "Z_UP"
    cu.resolution_u = CURVE_RESOLUTION_U
    sp = cu.splines.new("BEZIER")
    sp.bezier_points.add(n - 1)
    for i in range(n):
        bp = sp.bezier_points[i]
        pos = pts[i]
        d_prev = (pos - pts[(i - 1) % n]).length
        d_next = (pts[(i + 1) % n] - pos).length
        bp.co = pos
        bp.handle_left_type = "FREE"
        bp.handle_right_type = "FREE"
        bp.handle_left = pos - tangents[i] * (d_prev / 3.0)
        bp.handle_right = pos + tangents[i] * (d_next / 3.0)
        bp.radius = spec["ctrl"][i][3]
        bp.tilt = spec["ctrl"][i][4]
    sp.use_cyclic_u = True
    curve_obj = bpy.data.objects.new("Track_Centerline", cu)
    coll.objects.link(curve_obj)
    curve_obj["default_width"] = spec["base_width"]
    curve_obj["shoulder_width"] = spec["shoulder"]
    curve_obj["default_laps"] = spec["default_laps"]
    curve_obj["sky_preset"] = spec["sky_preset"]
    curve_obj["display_name"] = spec["display"]
    curve_obj["hidden_in_lobby"] = bool(spec.get("hidden_in_lobby", False))
    return curve_obj


def _sample_track(curve_obj, spec: dict) -> _Track:
    dense, cyclic = sample_curve_control_points(curve_obj)
    cum = build_cumulative_lengths(dense, cyclic)
    total = cum[-1]
    n_ctrl = len(spec["ctrl"])
    sub = len(dense) // n_ctrl
    ctrl_s = [cum[i * sub] for i in range(n_ctrl)]
    count = max(16, int(round(total / TRACK_TARGET_STEP)))
    step = total / count
    raw = []
    for i in range(count):
        p, r, t = sample_at_arclength(dense, cum, cyclic, i * step)
        raw.append({"pos_b": p, "radius": r, "tilt": t})
    stations = build_frames(raw, step, spec["base_width"], spec["shoulder"])
    return _Track(stations, step, total, ctrl_s, n_ctrl)


# ===========================================================================
# Strip / primitive helpers
# ===========================================================================


def add_strip(mb: MeshBuilder, trk: _Track, a_fn, b_fn, material: str = "MAT_Palette", color=None, color_fn=None, mask=None) -> None:
    """Quad strip along the lap; face normal = ``(b - a) x tangent``."""
    sts = trk.st
    n = len(sts)
    a_ids: dict[int, int] = {}
    b_ids: dict[int, int] = {}

    def va(i: int) -> int:
        if i not in a_ids:
            a_ids[i] = mb.vert(a_fn(sts[i]))
        return a_ids[i]

    def vb(i: int) -> int:
        if i not in b_ids:
            b_ids[i] = mb.vert(b_fn(sts[i]))
        return b_ids[i]

    for i in range(n):
        if mask is not None and not mask(sts[i]):
            continue
        j = (i + 1) % n
        col = color_fn(sts[i]) if color_fn is not None else color
        uv = PALETTE_UV[col] if col else None
        mb.add_face([va(i), vb(i), vb(j), va(j)], material, uv)


def add_side(mb: MeshBuilder, trk: _Track, side: float, pa, pb, **kw) -> None:
    """Strip on one side of the road; ``pa``/``pb`` are ordered inner -> outer
    (or top -> bottom) so that the face normal points up / outwards on the
    right-hand side; the mirror is swapped for the left-hand side."""
    if side > 0:
        add_strip(mb, trk, pa, pb, **kw)
    else:
        add_strip(mb, trk, pb, pa, **kw)


def add_flat(mb: MeshBuilder, trk: _Track, side: float, d0_fn, d1_fn, lift0=0.0, lift1=0.0, **kw) -> None:
    """Horizontal strip between two lateral offsets (magnitudes, d0 < d1)."""
    def pa(st):
        return _pt(st, side * d0_fn(st), lift0(st) if callable(lift0) else lift0)

    def pb(st):
        return _pt(st, side * d1_fn(st), lift1(st) if callable(lift1) else lift1)

    add_side(mb, trk, side, pa, pb, **kw)


def add_wall(mb: MeshBuilder, trk: _Track, side: float, d_fn, lo, hi, face_out: bool, **kw) -> None:
    """Vertical strip at lateral offset ``side * d_fn`` between lifts lo/hi."""

    def pa(st):
        return _pt(st, side * d_fn(st), lo(st) if callable(lo) else lo)

    def pb(st):
        return _pt(st, side * d_fn(st), hi(st) if callable(hi) else hi)

    if (side > 0) == face_out:
        add_strip(mb, trk, pb, pa, **kw)
    else:
        add_strip(mb, trk, pa, pb, **kw)


def add_disc(mb: MeshBuilder, pts, z: float, material: str, color: str, flip: bool = False) -> None:
    ids = [mb.vert((x, y, z)) for x, y in pts]
    if flip:
        ids.reverse()
    mb.add_face(ids, material, PALETTE_UV[color])


def add_band(mb: MeshBuilder, outer, inner, z: float, color: str) -> None:
    """Flat annulus between two outlines (normal up)."""
    n = len(outer)
    o = [mb.vert((x, y, z)) for x, y in outer]
    i = [mb.vert((x, y, z)) for x, y in inner]
    uv = PALETTE_UV[color]
    for k in range(n):
        j = (k + 1) % n
        mb.add_face([o[k], o[j], i[j], i[k]], "MAT_Palette", uv)


def _blob(cx: float, cy: float, rx: float, ry: float, n: int, wob: float, seed: float, rot: float = 0.0):
    pts = []
    for i in range(n):
        a = 2.0 * math.pi * i / n
        k = 1.0 + wob * math.sin(3.0 * a + seed) + wob * 0.6 * math.sin(5.0 * a + 2.1 * seed)
        x = rx * k * math.cos(a)
        y = ry * k * math.sin(a)
        pts.append((cx + x * math.cos(rot) - y * math.sin(rot), cy + x * math.sin(rot) + y * math.cos(rot)))
    return pts


def add_roof(mb: MeshBuilder, center, e1, e2, e3, hx: float, hy: float, height: float, material: str, color: str) -> None:
    """Gable roof on top of a box.

    ``e1`` is the slope axis, ``e2`` the ridge axis and ``e3`` the up axis of a
    right-handed basis; ``center`` is the middle of the roof's base rectangle.
    (Local copy: ``formal_props.add_gable_roof`` cannot be used because it
    references an unimported ``Vector``.)
    """
    c = Vector(center)
    a = c - e1 * hx - e2 * hy
    b = c + e1 * hx - e2 * hy
    cc = c + e1 * hx + e2 * hy
    d = c - e1 * hx + e2 * hy
    r0 = c - e2 * hy + e3 * height
    r1 = c + e2 * hy + e3 * height
    uv = PALETTE_UV[color]
    mb.add_quad([a, b, r0], material, uv)
    mb.add_quad([a, r0, r1, d], material, uv)
    mb.add_quad([b, cc, r1, r0], material, uv)
    mb.add_quad([cc, d, r1], material, uv)


def _island(mb: MeshBuilder, cx: float, cy: float, rx: float, ry: float, top_z: float, seed: float, n: int = 14, rock: bool = False) -> None:
    """Small sand (or rock) islet rising out of the lagoon, with a foam ring."""
    shore = _blob(cx, cy, rx, ry, n, 0.10, seed)
    top = _blob(cx, cy, rx * 0.72, ry * 0.72, n, 0.10, seed)
    foam = _blob(cx, cy, rx * 1.18, ry * 1.18, n, 0.10, seed)
    add_disc(mb, foam, SEA_LEVEL + 0.03, "MAT_Palette", "ocean_foam")
    add_disc(mb, shore, top_z, "MAT_Palette", "shadow_slate" if rock else "sand")
    uv = PALETTE_UV["shadow_slate" if rock else "sand"]
    o = [mb.vert((x, y, top_z)) for x, y in shore]
    t = [mb.vert((x, y, top_z + 0.25)) for x, y in top]
    for k in range(n):
        j = (k + 1) % n
        mb.add_face([o[k], o[j], t[j], t[k]], "MAT_Palette", uv)
    add_disc(mb, top, top_z + 0.25, "MAT_Palette", "building_mid" if rock else "sand")


# ===========================================================================
# Shared gameplay visuals (start arch, boost pads, jump ramps)
# ===========================================================================


def build_start_arch(mb: MeshBuilder, st: dict, theme: str) -> None:
    pos = st["pos_b"]
    rh = _flat_right(st)
    th = _flat_tangent(st)
    up = Vector((0.0, 0.0, 1.0))
    half_span = st["road_width"] * 0.5 + 1.25
    floor = Vector((pos.x, pos.y, pos.z))
    if theme == "seaside":
        post_col, beam_col, banner_col = "sail_white", "roof_coral", "ocean_foam"
        accent_mat = "MAT_Emissive_Trim"
    else:
        post_col, beam_col, banner_col = "building_dark", "neon_purple_glow", "building_mid"
        accent_mat = "MAT_Emissive_Pink"
    for side in (-1.0, 1.0):
        foot = floor + rh * (side * half_span)
        mb.add_bar(foot - up * 0.5, foot + up * 5.3, 0.30, "MAT_Palette", post_col)
        mb.add_bar(foot + rh * (-side * 0.38) + up * 0.9, foot + rh * (-side * 0.38) + up * 5.0, 0.055, accent_mat)
        # footing block + finial
        mb.add_box((foot.x, foot.y, floor.z + 0.2), (0.45, 0.45, 0.35), "MAT_Palette", "metal_dark_steel" if theme == "neon" else "boardwalk_wood")
        mb.add_box((foot.x, foot.y, floor.z + 5.62), (0.16, 0.16, 0.16), "MAT_Palette", "team_sun_yellow" if theme == "seaside" else "neon_cyan_glow")
    beam_z = floor + up * 5.3
    mb.add_bar(beam_z - rh * half_span, beam_z + rh * half_span, 0.30, "MAT_Palette", beam_col)
    basis = (rh, th, up)
    mb.add_oriented_box(floor + up * 4.65, basis, (half_span - 0.5, 0.09, 0.33), "MAT_Palette", banner_col)
    mb.add_oriented_box(floor + up * 4.23, basis, (half_span - 0.5, 0.055, 0.05), accent_mat)
    # chequered banner blocks (readable from the grandstand side)
    for k in range(-4, 5):
        c = floor + rh * (k * (half_span - 1.2) / 4.5) + up * 4.65 - th * 0.1
        mb.add_oriented_box(c, basis, (0.32, 0.02, 0.2), "MAT_Palette", "curb_white" if k % 2 == 0 else "rubber_black")
    if theme == "neon":
        mb.add_oriented_box(floor + up * 5.72, basis, (half_span + 0.15, 0.12, 0.055), "MAT_Emissive_Amber")
        mb.add_oriented_box(floor + up * 5.95, basis, (half_span * 0.55, 0.10, 0.16), "MAT_Emissive_Trim")
    else:
        for k in range(-3, 4):
            x = k * (half_span / 4.0)
            flag = floor + rh * x + up * 5.75
            mb.add_box((flag.x, flag.y, flag.z), (0.055, 0.055, 0.18), "MAT_Palette", "team_sun_yellow" if k % 2 == 0 else "team_cyan")
    # chequered start line on the road (uses the banked road basis)
    road_basis = (st["right_b"], st["tangent_b"], st["up_b"])
    cols = 12
    for row in (-1, 1):
        for i in range(cols):
            d = (-0.5 + (i + 0.5) / cols) * st["road_width"]
            c = st["pos_b"] + st["right_b"] * d + st["up_b"] * 0.04 + st["tangent_b"] * (row * 0.32)
            dark = (i + (0 if row < 0 else 1)) % 2 == 0
            mb.add_oriented_box(c, road_basis, (st["road_width"] / cols * 0.46, 0.30, 0.012), "MAT_Palette", "rubber_black" if dark else "curb_white")


def add_boost_pad_visual(mb: MeshBuilder, st: dict, length: float, width: float, d_off: float) -> None:
    T, R, U = st["tangent_b"], st["right_b"], st["up_b"]
    c = st["pos_b"] + R * d_off + U * 0.045
    hl, hw = length * 0.5, width * 0.5
    pts = [c - T * hl - R * hw, c - T * hl + R * hw, c + T * hl + R * hw, c + T * hl - R * hw]
    mb.add_face([mb.vert(p) for p in pts], "MAT_BoostPad", [(0.0, 0.0), (1.0, 0.0), (1.0, 1.0), (0.0, 1.0)])
    # glowing frame so the pad reads from far away
    for sign in (-1.0, 1.0):
        e0 = c + R * (sign * (hw + 0.12)) - T * hl
        e1 = c + R * (sign * (hw + 0.12)) + T * hl
        mb.add_bar(e0 + U * 0.02, e1 + U * 0.02, 0.05, "MAT_Emissive_Trim")


def add_ramp_visual(mb: MeshBuilder, st: dict, length: float, width: float, height: float, d_off: float) -> None:
    T, R, U = st["tangent_b"], st["right_b"], st["up_b"]
    base = st["pos_b"] + R * d_off + U * 0.02
    hl, hw = length * 0.5, width * 0.5
    tl = base - T * hl - R * hw
    tr = base - T * hl + R * hw
    bl = base + T * hl - R * hw
    br = base + T * hl + R * hw
    top_l = bl + U * height
    top_r = br + U * height
    uv_y = PALETTE_UV["warning_stripe_yellow"]
    uv_d = PALETTE_UV["metal_dark_steel"]
    mb.add_face([mb.vert(tl), mb.vert(tr), mb.vert(top_r), mb.vert(top_l)], "MAT_Palette", uv_y)
    mb.add_face([mb.vert(tl), mb.vert(top_l), mb.vert(bl)], "MAT_Palette", uv_d)
    mb.add_face([mb.vert(tr), mb.vert(br), mb.vert(top_r)], "MAT_Palette", uv_d)
    mb.add_face([mb.vert(top_l), mb.vert(top_r), mb.vert(br), mb.vert(bl)], "MAT_Palette", uv_d)
    mb.add_face([mb.vert(tl), mb.vert(bl), mb.vert(br), mb.vert(tr)], "MAT_Palette", uv_d)
    mb.add_bar(top_l + U * 0.05, top_r + U * 0.05, 0.045, "MAT_Emissive_Trim")
    # hazard chevrons on the ramp face
    for k in (-0.6, 0.0, 0.6):
        c = base + R * (k * hw) + T * (hl * 0.1) + U * (height * 0.55)
        mb.add_bar(c - R * 0.22 - U * 0.16, c + R * 0.22 + U * 0.16, 0.03, "MAT_Palette", "warning_stripe_black")


def add_box_group_mark(mb: MeshBuilder, st: dict, material: str, color) -> None:
    """Painted line across the road where a group of item boxes floats."""
    T, R, U = st["tangent_b"], st["right_b"], st["up_b"]
    hw = st["road_width"] * 0.5 - 0.5
    c = st["pos_b"] + U * 0.04
    pts = [c - R * hw - T * 0.22, c + R * hw - T * 0.22, c + R * hw + T * 0.22, c - R * hw + T * 0.22]
    mb.add_face([mb.vert(p) for p in pts], material, PALETTE_UV[color] if color else None)


# ===========================================================================
# Theme: sunny seaside
# ===========================================================================


def build_seaside(trk: _Track, spec: dict, mats: dict, c_visual, plan: dict) -> None:
    hw = spec["shoulder"]
    total = trk.total
    zones = spec["zones"]

    def zone_fn(name: str, ramp: float):
        s0, s1 = trk.s_ctrl(zones[name][0]), trk.s_ctrl(zones[name][1])
        return lambda s: _zone(s, s0, s1, ramp, total)

    causeway = zone_fn("causeway", 16.0)
    boardwalk = zone_fn("boardwalk", 12.0)
    hill = zone_fn("hill", 24.0)

    def h(st):
        return st["road_width"] * 0.5

    for st in trk.st:
        s = st["s"]
        cw = causeway(s)
        st["cw"] = cw
        st["bw"] = boardwalk(s)
        st["hill"] = hill(s)
        st["apron"] = (8.2 + 2.4 * math.sin(s * 0.019) + 1.5 * math.sin(s * 0.043 + 1.3)) * (1.0 - cw) + 0.95 * cw
        st["drop"] = 1.25 * (1.0 - cw)

    # ---- water ------------------------------------------------------------
    ground = MeshBuilder()
    add_disc(ground, _blob(0.0, 0.0, 680.0, 680.0, 40, 0.0, 0.0), SEA_LEVEL - 0.03, "MAT_Palette", "water_deep")
    lagoon = _blob(0.0, 0.0, 300.0, 252.0, 44, 0.035, 0.7)
    add_disc(ground, lagoon, SEA_LEVEL + 0.02, "MAT_Palette", "water_shallow")
    add_band(ground, _blob(0.0, 0.0, 304.0, 256.0, 44, 0.035, 0.7), lagoon, SEA_LEVEL + 0.035, "ocean_foam")
    add_band(ground, _blob(0.0, 0.0, 288.0, 240.0, 44, 0.030, 1.9), _blob(0.0, 0.0, 284.0, 236.0, 44, 0.030, 1.9), SEA_LEVEL + 0.03, "water_deep")
    # sand bars with foam
    for (bx, by, brx, bry, seed) in [(60.0, -20.0, 22.0, 13.0, 0.4), (-45.0, 30.0, 12.0, 8.0, 2.2), (95.0, 20.0, 10.0, 7.0, 4.1)]:
        _island(ground, bx, by, brx, bry, SEA_LEVEL + 0.25, seed)
    ground.to_object("Ground_Or_Water", mats, collection=c_visual, recalc_normals=False)

    # ---- road cross-section ----------------------------------------------
    road = MeshBuilder()
    add_strip(road, trk, lambda st: _pt(st, -h(st)), lambda st: _pt(st, h(st)), color="asphalt_mid")
    for side in (-1.0, 1.0):
        add_flat(road, trk, side, lambda st: h(st) - 0.38, lambda st: h(st) - 0.16, 0.035, 0.035, color="line_white")
        add_flat(
            road, trk, side, lambda st: h(st) + 0.02, lambda st: h(st) + 0.58, 0.03, 0.03,
            color_fn=lambda st: "curb_red" if (st["index"] // 2) % 2 == 0 else "curb_white",
            mask=lambda st: abs(st["curvature"]) > 0.0105,
        )
        add_flat(
            road, trk, side, lambda st: h(st), lambda st: h(st) + hw, -0.02, -0.02,
            color_fn=lambda st: "boardwalk_wood" if (st["bw"] > 0.5 or st["cw"] > 0.5) else "sand",
        )
        add_flat(
            road, trk, side, lambda st: h(st) + hw, lambda st: h(st) + hw + st["apron"],
            -0.02, lambda st: -0.02 - st["drop"],
            color_fn=lambda st: "boardwalk_wood" if st["cw"] > 0.5 else ("seaside_grass" if st["hill"] > 0.5 else "sand"),
        )

        def e_outer(st, sd=side):
            return _pt(st, sd * (h(st) + hw + st["apron"]), -0.02 - st["drop"])

        def bank_mid(st, sd=side):
            e = e_outer(st, sd)
            z = _lerp(max(SEA_LEVEL, e.z - 2.6), e.z - 0.5, st["cw"])
            return Vector((e.x, e.y, z)) + _flat_right(st) * (sd * 1.4 * (1.0 - st["cw"]))

        def bank_bot(st, sd=side):
            e = e_outer(st, sd)
            z = _lerp(SEA_LEVEL, e.z - 0.5, st["cw"])
            return Vector((e.x, e.y, z)) + _flat_right(st) * (sd * 3.2 * (1.0 - st["cw"]))

        add_side(
            road, trk, side, e_outer, bank_mid,
            color_fn=lambda st: "wood_dark" if st["cw"] > 0.5 else ("grass_dark" if st["hill"] > 0.5 else "sand"),
        )
        add_side(
            road, trk, side, bank_mid, bank_bot,
            color_fn=lambda st: "asphalt_light" if st["pos_b"].z - SEA_LEVEL > 4.6 else "shoulder_sand",
            mask=lambda st: st["cw"] < 0.97,
        )
        # foam line where the beach meets the lagoon
        add_side(
            road, trk, side, bank_bot,
            lambda st, sd=side: Vector((bank_bot(st, sd).x, bank_bot(st, sd).y, SEA_LEVEL + 0.03)) + _flat_right(st) * (sd * 1.4),
            color="ocean_foam",
            mask=lambda st: st["cw"] < 0.9,
        )
    # dashed centre line
    add_strip(
        road, trk, lambda st: _pt(st, -0.09, 0.035), lambda st: _pt(st, 0.09, 0.035),
        color="line_white", mask=lambda st: (st["index"] // 2) % 2 == 0,
    )
    # causeway deck underside
    add_strip(
        road, trk,
        lambda st: _pt(st, h(st) + hw + st["apron"], -0.52),
        lambda st: _pt(st, -(h(st) + hw + st["apron"]), -0.52),
        color="wood_dark", mask=lambda st: st["cw"] > 0.5,
    )
    for st in plan["box_marks"]:
        add_box_group_mark(road, st, "MAT_Palette", "line_white")
    road.to_object("Road_Surface", mats, collection=c_visual, recalc_normals=False)

    # ---- causeway rails + piers ------------------------------------------
    lm = MeshBuilder()
    rail_posts = []
    for st in trk.st:
        if st["cw"] < 0.6:
            rail_posts = []
            continue
        edge = h(st) + hw + st["apron"] - 0.12
        rail_posts.append((st, edge))
        if st["index"] % 2 == 0:
            for side in (-1.0, 1.0):
                foot = _pt(st, side * edge, 0.0)
                lm.add_bar(foot, foot + st["up_b"] * 1.05, 0.06, "MAT_Palette", "sail_white")
                lm.add_box((foot.x, foot.y, foot.z + 1.12), (0.09, 0.09, 0.07), "MAT_Palette", "roof_coral")
        if len(rail_posts) >= 2 and st["index"] % 2 == 0:
            (st0, e0), (st1, e1) = rail_posts[-2], rail_posts[-1]
            for side in (-1.0, 1.0):
                a0 = _pt(st0, side * e0, 1.0)
                a1 = _pt(st1, side * e1, 1.0)
                lm.add_bar(a0, a1, 0.045, "MAT_Emissive_Trim")
                b0 = _pt(st0, side * e0, 0.55)
                b1 = _pt(st1, side * e1, 0.55)
                lm.add_bar(b0, b1, 0.035, "MAT_Palette", "sail_white")
    # piers under the deck
    for st in trk.st:
        if st["cw"] < 0.85 or st["index"] % 6 != 0:
            continue
        edge = h(st) + hw + st["apron"] - 1.6
        top = st["pos_b"].z - 0.5
        rh = _flat_right(st)
        for side in (-1.0, 1.0):
            p = st["pos_b"] + rh * (side * edge)
            lm.add_bar((p.x, p.y, SEA_LEVEL - 0.2), (p.x, p.y, top), 0.32, "MAT_Palette", "wood_dark")
            lm.add_box((p.x, p.y, SEA_LEVEL + 0.12), (0.62, 0.62, 0.12), "MAT_Palette", "ocean_foam")
        lm.add_bar(
            (st["pos_b"] - rh * (edge + 0.5)).to_tuple()[:2] + (top - 0.15,),
            (st["pos_b"] + rh * (edge + 0.5)).to_tuple()[:2] + (top - 0.15,),
            0.20, "MAT_Palette", "wood_brown",
        )
    lm.to_object("Causeway_Structure", mats, collection=c_visual, recalc_normals=False)

    # ---- landmarks --------------------------------------------------------
    g = Geo()
    # lighthouse on its own islet in the lagoon
    lx, ly = -70.0, 12.0
    isle = MeshBuilder()
    _island(isle, lx, ly, 19.0, 16.0, SEA_LEVEL + 0.55, 1.1, n=16)
    isle.to_object("Lighthouse_Islet", mats, collection=c_visual, recalc_normals=False)
    base_z = SEA_LEVEL + 0.8
    g.ellipsoid((lx, ly, base_z + 0.2), (6.2, 5.4, 1.5), 10, 4, "MAT_Palette", "shadow_slate")
    g.ellipsoid((lx + 4.2, ly - 2.0, base_z + 0.1), (2.6, 2.2, 1.0), 8, 3, "MAT_Palette", "building_mid")
    bands = [("sail_white", 2.7, 2.45), ("roof_coral", 2.45, 2.2), ("sail_white", 2.2, 1.98), ("roof_coral", 1.98, 1.78), ("sail_white", 1.78, 1.62)]
    z = base_z + 1.0
    for col, r0, r1 in bands:
        g.tube([(lx, ly, z), (lx, ly, z + 2.6)], [r0, r1], segments=10, color=col)
        z += 2.6
    g.disc((lx, ly, z + 0.12), (0, 0, 1), 2.35, 0.24, 12, "MAT_Palette", "metal_dark_steel")
    g.torus((lx, ly, z + 0.75), (0, 0, 1), 2.2, 0.05, 12, 4, "MAT_Palette", "sail_white")
    for k in range(6):
        a = 2.0 * math.pi * k / 6
        g.bar((lx + 2.2 * math.cos(a), ly + 2.2 * math.sin(a), z + 0.2), (lx + 2.2 * math.cos(a), ly + 2.2 * math.sin(a), z + 0.78), 0.04, "MAT_Palette", "sail_white")
    g.tube([(lx, ly, z + 0.25), (lx, ly, z + 2.0)], 1.32, segments=8, material="MAT_Emissive_Trim")
    g.disc((lx, ly, z + 2.55), (0, 0, 1), 1.75, 1.15, 10, "MAT_Palette", "roof_coral", radius_top=0.12)
    g.bar((lx, ly, z + 3.1), (lx, ly, z + 4.0), 0.05, "MAT_Palette", "metal_dark_steel")
    # keeper's cottage next to the tower (gable roof added onto deco below)
    g.box((lx + 7.5, ly + 1.5, base_z + 1.5), (2.6, 2.0, 1.5), "MAT_Palette", "sail_white")
    g.box((lx + 7.5, ly - 0.52, base_z + 1.1), (0.45, 0.05, 0.9), "MAT_Palette", "wood_dark")

    # jetty from the start straight towards the lighthouse
    st_j = trk.at_ctrl(1.0)
    rh = _flat_right(st_j)
    th = _flat_tangent(st_j)
    start = st_j["pos_b"] + rh * (h(st_j) + hw + st_j["apron"] - 1.5)
    deck_z = start.z - 1.25
    basis = (rh, th, Vector((0, 0, 1)))
    for k in range(5):
        c = start + rh * (2.0 + k * 4.0)
        g.oriented_box(Vector((c.x, c.y, deck_z)), basis, (2.05, 1.6, 0.12), "MAT_Palette", "boardwalk_wood" if k % 2 == 0 else "wood_brown")
        for sgn in (-1.0, 1.0):
            p = c + th * (sgn * 1.45)
            g.bar((p.x, p.y, SEA_LEVEL - 0.3), (p.x, p.y, deck_z + 0.55), 0.11, "MAT_Palette", "wood_dark")
    end = start + rh * 22.0
    g.oriented_box(Vector((end.x, end.y, deck_z)), basis, (2.6, 3.4, 0.12), "MAT_Palette", "boardwalk_wood")
    for sx in (-2.2, 2.2):
        for sy in (-3.0, 3.0):
            p = end + rh * sx + th * sy
            g.bar((p.x, p.y, SEA_LEVEL - 0.3), (p.x, p.y, deck_z + 0.6), 0.12, "MAT_Palette", "wood_dark")
    # small pavilion at the end of the jetty (gable roof added onto deco below)
    for sx in (-1.8, 1.8):
        for sy in (-2.4, 2.4):
            p = end + rh * sx + th * sy
            g.bar((p.x, p.y, deck_z), (p.x, p.y, deck_z + 2.6), 0.09, "MAT_Palette", "sail_white")
    g.to_object("Theme_Landmarks", mats, collection=c_visual)

    # ---- beach huts, flags, umbrella rows (static, merged scenery) --------
    deco = MeshBuilder()
    # proper flat-based gable roofs for the keeper's cottage & jetty pavilion
    add_roof(
        deco, (lx + 7.5, ly + 1.5, base_z + 3.0),
        Vector((0, 1, 0)), Vector((-1, 0, 0)), Vector((0, 0, 1)),
        2.35, 2.95, 1.35, "MAT_Palette", "roof_coral",
    )
    add_roof(
        deco, (end.x, end.y, deck_z + 2.6),
        rh, th, Vector((0, 0, 1)),
        2.45, 3.15, 1.35, "MAT_Palette", "roof_coral",
    )
    hut_colors = ["roof_coral", "team_sky", "team_sun_yellow", "team_mint_green", "sail_white", "team_pink"]
    for row_idx, (k0, k1, side, count) in enumerate([(-0.9, 1.9, -1.0, 5), (0.6, 2.4, 1.0, 3)]):
        for i in range(count):
            st = trk.at_ctrl(_lerp(k0, k1, i / max(1, count - 1)))
            d = side * (h(st) + hw + 5.6 + 0.9 * ((i + row_idx) % 2))
            c = _pt(st, d, -0.75)
            rh = _flat_right(st)
            th = _flat_tangent(st)
            up = Vector((0, 0, 1))
            b = (rh, th, up)
            col = hut_colors[(i + row_idx * 2) % len(hut_colors)]
            deco.add_oriented_box(c + up * 1.15, b, (1.25, 1.35, 1.15), "MAT_Palette", col)
            add_roof(deco, c + up * 2.3, -th, rh, up, 1.55, 1.45, 0.85, "MAT_Palette", "sail_white" if i % 2 == 0 else "roof_coral")
            deco.add_oriented_box(c + up * 0.95 - rh * (side * 1.27), b, (0.04, 0.42, 0.85), "MAT_Palette", "wood_dark")
            deco.add_oriented_box(c + up * 1.55 - rh * (side * 1.27) + th * 0.75, b, (0.04, 0.22, 0.22), "MAT_Palette", "ocean_foam")
    # pennant strings over the start straight
    for k in (-0.8, 0.2, 1.2, 2.2):
        st = trk.at_ctrl(k)
        a = _pt(st, -(h(st) + hw - 0.3), 0.0)
        b = _pt(st, (h(st) + hw - 0.3), 0.0)
        for side_pt in (a, b):
            deco.add_bar(side_pt, side_pt + Vector((0, 0, 5.2)), 0.07, "MAT_Palette", "sail_white")
        n_flags = 13
        prev = None
        for i in range(n_flags + 1):
            t = i / n_flags
            p = a.lerp(b, t) + Vector((0, 0, 5.1 - 1.1 * math.sin(math.pi * t)))
            if prev is not None:
                deco.add_bar(prev, p, 0.02, "MAT_Palette", "sail_white")
            if 0 < i < n_flags:
                col = ["team_red", "team_sun_yellow", "team_cyan", "team_mint_green", "team_vivid_orange"][i % 5]
                deco.add_bar(p, p + Vector((0, 0, -0.55)), 0.11, "MAT_Palette", col)
            prev = p
    # windsocks at the crosswind zones
    for (k, zone_len, force) in spec["crosswinds"]:
        s_c = trk.s_ctrl(k)
        for ds in (-zone_len * 0.42, 0.0, zone_len * 0.42):
            st = trk.at(s_c + ds)
            side = -1.0 if force > 0 else 1.0
            foot = _pt(st, side * (h(st) + hw - 0.5), 0.0)
            deco.add_bar(foot, foot + Vector((0, 0, 4.2)), 0.07, "MAT_Palette", "sail_white")
            top = foot + Vector((0, 0, 4.1))
            wdir = _flat_right(st) * (1.0 if force > 0 else -1.0)
            deco.add_bar(top, top + wdir * 1.6 + Vector((0, 0, -0.25)), 0.20, "MAT_Palette", "team_vivid_orange")
            deco.add_bar(top + wdir * 1.6 + Vector((0, 0, -0.25)), top + wdir * 2.4 + Vector((0, 0, -0.45)), 0.13, "MAT_Palette", "sail_white")
    # buoys + channel markers in the lagoon
    for (bx, by) in [(150.0, -20.0), (-190.0, 40.0), (20.0, 175.0), (-20.0, -178.0), (150.0, 150.0), (-150.0, -150.0)]:
        deco.add_bar((bx, by, SEA_LEVEL - 0.2), (bx, by, SEA_LEVEL + 1.3), 0.22, "MAT_Palette", "team_red" if (int(bx) % 2 == 0) else "team_sun_yellow")
        deco.add_box((bx, by, SEA_LEVEL + 1.45), (0.3, 0.3, 0.2), "MAT_Palette", "sail_white")
    deco.to_object("Beach_Scenery", mats, collection=c_visual, recalc_normals=False)


# ===========================================================================
# Theme: neon city
# ===========================================================================


def build_neon(trk: _Track, spec: dict, mats: dict, c_visual, plan: dict) -> None:
    hw = spec["shoulder"]
    total = trk.total
    LANE = 5.4
    DECK_DROP = 0.62
    BARRIER = 0.92
    BARRIER_W = 0.30

    def h(st):
        return st["road_width"] * 0.5

    def d_out(st):
        return h(st) + hw + LANE

    def deck_half(st):
        return d_out(st) + BARRIER_W

    # ---- ground: night asphalt, glowing street grid, dark city blocks -----
    ground = MeshBuilder()
    add_disc(ground, _blob(0.0, 0.0, 700.0, 700.0, 40, 0.0, 0.0), -0.02, "MAT_Palette", "night_asphalt")
    block = 46.0
    pitch = 62.0
    for ix in range(-5, 6):
        for iy in range(-4, 5):
            cx, cy = ix * pitch + 8.0, iy * pitch + 4.0
            if math.hypot(cx, cy) > 380.0:
                continue
            ground.add_box((cx, cy, 0.12), (block * 0.5, block * 0.5, 0.12), "MAT_Palette", "building_dark" if (ix + iy) % 2 == 0 else "shadow_slate")
    for ix in range(-5, 7):
        gx = ix * pitch - 23.0
        ground.add_box((gx, 0.0, 0.05), (0.30, 300.0, 0.05), "MAT_Emissive_Trim" if ix % 2 == 0 else "MAT_Emissive_Pink")
    for iy in range(-4, 6):
        gy = iy * pitch - 27.0
        ground.add_box((0.0, gy, 0.05), (340.0, 0.30, 0.05), "MAT_Emissive_Amber" if iy % 2 == 0 else "MAT_Emissive_Trim")
    ground.to_object("Ground_Or_Water", mats, collection=c_visual, recalc_normals=False)

    # ---- deck cross-section ----------------------------------------------
    road = MeshBuilder()
    add_strip(road, trk, lambda st: _pt(st, -h(st)), lambda st: _pt(st, h(st)), color="night_asphalt")
    for side in (-1.0, 1.0):
        add_flat(road, trk, side, lambda st: h(st) - 0.32, lambda st: h(st) - 0.12, 0.035, 0.035, color="line_white")
        add_flat(road, trk, side, lambda st: h(st) - 0.60, lambda st: h(st) - 0.42, 0.04, 0.04, material="MAT_Emissive_Trim")
        add_flat(road, trk, side, lambda st: h(st) - 0.78, lambda st: h(st) - 0.70, 0.04, 0.04, material="MAT_Emissive_Amber")
        add_flat(
            road, trk, side, lambda st: h(st) + 0.02, lambda st: h(st) + 0.52, 0.03, 0.03,
            color_fn=lambda st: "curb_red" if (st["index"] // 2) % 2 == 0 else "curb_white",
            mask=lambda st: abs(st["curvature"]) > 0.0105,
        )
        add_flat(road, trk, side, lambda st: h(st), lambda st: h(st) + hw, -0.02, -0.02, color="building_mid")
        add_flat(road, trk, side, lambda st: h(st) + hw, d_out, -0.02, -0.02, color="asphalt_dark")
        add_flat(road, trk, side, lambda st: h(st) + hw + 0.06, lambda st: h(st) + hw + 0.24, 0.02, 0.02, material="MAT_Emissive_Amber")
        add_flat(
            road, trk, side, lambda st: h(st) + hw + LANE * 0.5 - 0.08, lambda st: h(st) + hw + LANE * 0.5 + 0.08, 0.03, 0.03,
            color="line_white", mask=lambda st: (st["index"] // 2) % 2 == 0,
        )
        # barrier: inner face, glowing top, outer face
        add_wall(road, trk, side, d_out, -0.02, BARRIER, False, color="building_dark")
        add_flat(road, trk, side, d_out, lambda st: d_out(st) + BARRIER_W, BARRIER, BARRIER, color="metal_dark_steel")
        add_flat(
            road, trk, side, lambda st: d_out(st) + 0.06, lambda st: d_out(st) + BARRIER_W - 0.06, BARRIER + 0.02, BARRIER + 0.02,
            material="MAT_Emissive_Trim" if side > 0 else "MAT_Emissive_Pink",
        )
        add_wall(road, trk, side, lambda st: d_out(st) + BARRIER_W, -DECK_DROP, BARRIER, True, color="building_dark")
    add_strip(
        road, trk, lambda st: _pt(st, -0.09, 0.035), lambda st: _pt(st, 0.09, 0.035),
        color="line_white", mask=lambda st: (st["index"] // 2) % 2 == 0,
    )
    add_strip(
        road, trk,
        lambda st: _pt(st, deck_half(st), -DECK_DROP),
        lambda st: _pt(st, -deck_half(st), -DECK_DROP),
        color="building_dark",
    )
    for st in plan["box_marks"]:
        add_box_group_mark(road, st, "MAT_Emissive_Trim", None)
    road.to_object("Road_Surface", mats, collection=c_visual, recalc_normals=False)

    # ---- pillars, crossbeams, flyover arch --------------------------------
    lm = MeshBuilder()
    g = Geo()
    neon_mats = ["MAT_Emissive_Trim", "MAT_Emissive_Pink", "MAT_Emissive_Amber"]
    pillar_step = 12
    for st in trk.st:
        if st["index"] % pillar_step != 0:
            continue
        pos = st["pos_b"]
        top_z = pos.z - DECK_DROP
        if top_z <= 0.6:
            continue
        rh = _flat_right(st)
        th = _flat_tangent(st)
        off = deck_half(st) - 2.6
        skip = False
        for side in (-1.0, 1.0):
            p = pos + rh * (side * off)
            if trk.min_xy_dist(Vector((p.x, p.y, pos.z)), z_gap=2.5) < deck_half(st) + 2.5:
                skip = True
        if skip or trk.min_xy_dist(Vector((pos.x, pos.y, pos.z)), z_gap=2.5) < deck_half(st) + 2.5:
            continue
        for side in (-1.0, 1.0):
            p = pos + rh * (side * off)
            g.tube([(p.x, p.y, 0.0), (p.x, p.y, top_z)], 0.62, segments=8, color="building_mid")
            g.tube([(p.x, p.y, 1.2), (p.x, p.y, 1.5)], 0.70, segments=8, material=neon_mats[(st["index"] // pillar_step) % 3])
        b = (rh, th, Vector((0, 0, 1)))
        lm.add_oriented_box(Vector((pos.x, pos.y, top_z - 0.28)), b, (deck_half(st) - 0.4, 0.55, 0.28), "MAT_Palette", "building_dark")
    # flyover arch over the low pass
    s_hp = trk.s_ctrl(spec["zones"]["flyover"][0])
    span = 30.0
    n_seg = 10
    for side in (-1.0, 1.0):
        pts = []
        for i in range(n_seg + 1):
            t = i / n_seg
            st = trk.at(s_hp - span + 2.0 * span * t)
            p = _pt(st, side * (deck_half(st) - 0.15), 0.0)
            pts.append(Vector((p.x, p.y, p.z + 9.5 * math.sin(math.pi * t))))
        g.tube(pts, 0.42, segments=6, color="metal_dark_steel")
        g.tube([p + Vector((0, 0, 0.5)) for p in pts], 0.14, segments=4, material="MAT_Emissive_Pink" if side > 0 else "MAT_Emissive_Trim")
        for i in range(1, n_seg):
            p = pts[i]
            st = trk.at(s_hp - span + 2.0 * span * (i / n_seg))
            q = _pt(st, side * (deck_half(st) - 0.15), 0.0)
            g.bar((q.x, q.y, q.z), p, 0.07, "MAT_Palette", "metal_steel")
            if i % 2 == 0:
                g.disc((p.x, p.y, p.z - 0.55), (0, 0, 1), 0.22, 0.16, 6, "MAT_Emissive_Amber")
    # neon gantries at the checkpoints + light rings
    for i in range(1, spec["checkpoints"] + 1):
        st = trk.at(total * i / (spec["checkpoints"] + 1))
        pos = st["pos_b"]
        rh = _flat_right(st)
        th = _flat_tangent(st)
        b = (rh, th, Vector((0, 0, 1)))
        half_span = h(st) + hw + 0.15
        for side in (-1.0, 1.0):
            foot = pos + rh * (side * half_span)
            lm.add_bar(foot - Vector((0, 0, 0.4)), foot + Vector((0, 0, 5.9)), 0.22, "MAT_Palette", "building_dark")
            lm.add_bar(foot + rh * (-side * 0.30) + Vector((0, 0, 1.0)), foot + rh * (-side * 0.30) + Vector((0, 0, 5.5)), 0.05, "MAT_Emissive_Pink")
        top = pos + Vector((0, 0, 5.9))
        lm.add_bar(top - rh * half_span, top + rh * half_span, 0.24, "MAT_Palette", "building_dark")
        lm.add_oriented_box(pos + Vector((0, 0, 5.35)), b, (half_span - 0.35, 0.10, 0.30), "MAT_Palette", "neon_purple_glow")
        lm.add_oriented_box(pos + Vector((0, 0, 4.95)), b, (half_span - 0.35, 0.08, 0.06), "MAT_Emissive_Amber")
    for k in (4.0, 11.0, 13.2, 20.6):
        st = trk.at_ctrl(k)
        pos = st["pos_b"]
        rh = _flat_right(st)
        half_span = h(st) + hw + 0.2
        ring = []
        for i in range(9):
            a = math.pi * i / 8
            p = pos + rh * (half_span * math.cos(a)) + Vector((0, 0, 0.4 + 6.4 * math.sin(a)))
            ring.append(p)
        g.tube(ring, 0.20, segments=5, material="MAT_Emissive_Trim" if int(k) % 2 == 0 else "MAT_Emissive_Pink")
        g.tube([p + Vector((0, 0, -0.28)) for p in ring], 0.09, segments=4, color="building_dark")
    # wind pylons at the crosswind zones
    for (k, zone_len, force) in spec["crosswinds"]:
        s_c = trk.s_ctrl(k)
        side = -1.0 if force > 0 else 1.0
        for ds in (-zone_len * 0.4, -zone_len * 0.13, zone_len * 0.13, zone_len * 0.4):
            st = trk.at(s_c + ds)
            foot = _pt(st, side * (d_out(st) - 0.55), 0.0)
            lm.add_bar(foot, foot + Vector((0, 0, 3.4)), 0.08, "MAT_Palette", "metal_dark_steel")
            wdir = _flat_right(st) * (1.0 if force > 0 else -1.0)
            tip = foot + Vector((0, 0, 3.1)) + wdir * 1.5
            lm.add_bar(foot + Vector((0, 0, 3.1)), tip, 0.07, "MAT_Emissive_Trim")
            lm.add_bar(tip, tip - wdir * 0.5 + Vector((0, 0, 0.35)), 0.07, "MAT_Emissive_Trim")
            lm.add_bar(tip, tip - wdir * 0.5 - Vector((0, 0, 0.35)), 0.07, "MAT_Emissive_Trim")
    lm.to_object("Overpass_Structure", mats, collection=c_visual, recalc_normals=False)

    # ---- towers flanking the deck + skyline -------------------------------
    tw = MeshBuilder()
    tower_colors = ["building_mid", "asphalt_light", "shadow_slate", "building_dark"]
    fracs = [0.02, 0.09, 0.16, 0.23, 0.30, 0.37, 0.44, 0.51, 0.58, 0.65, 0.72, 0.79, 0.86, 0.93]
    placed = 0
    for ti, frac in enumerate(fracs):
        st = trk.at(frac * total)
        rh = _flat_right(st)
        th = _flat_tangent(st)
        b = (rh, th, Vector((0, 0, 1)))
        for side_idx, side in enumerate((-1.0, 1.0)):
            width = 8.0 + ((ti * 3 + side_idx) % 4) * 1.6
            depth = 8.0 + ((ti * 2 + side_idx) % 3) * 1.8
            radius = math.hypot(width, depth) * 0.5
            lateral = deck_half(st) + 2.6 + width * 0.5 + ((ti + side_idx) % 3) * 2.5 + (0.0 if side > 0 else 1.5)
            c_xy = st["pos_b"] + rh * (side * lateral)
            near = trk.min_xy_dist(c_xy, s_ref=st["s"], ds_max=60.0)
            far = trk.min_xy_dist(c_xy, s_ref=st["s"], ds_min=60.0)
            if near < deck_half(st) + width * 0.5 + 1.5 or far < deck_half(st) + radius + 1.5:
                continue
            height = max(16.0, st["pos_b"].z + 9.0) + ((ti * 5 + side_idx * 3) % 7) * 2.4
            c = Vector((c_xy.x, c_xy.y, height * 0.5))
            col = tower_colors[(ti * 2 + side_idx) % len(tower_colors)]
            tw.add_oriented_box(c, b, (width * 0.5, depth * 0.5, height * 0.5), "MAT_Palette", col)
            placed += 1
            inward = -side
            rows = max(3, int(height / 3.6))
            for row in range(rows):
                z_row = 2.6 + row * 3.4
                if z_row > height - 1.5:
                    break
                for col_i in (-1, 0, 1):
                    if (ti + row + col_i) % 4 == 0:
                        continue
                    c_band = Vector((c_xy.x, c_xy.y, z_row)) + rh * (inward * (width * 0.5 + 0.04)) + th * (col_i * depth * 0.26)
                    tw.add_oriented_box(c_band, b, (0.06, depth * 0.09, 0.42), neon_mats[(ti + side_idx + row + col_i) % 3])
            # side face windows (only the face that looks along the lap)
            for row in range(1, rows, 2):
                z_row = 2.6 + row * 3.4
                if z_row > height - 1.5:
                    break
                c_band = Vector((c_xy.x, c_xy.y, z_row)) + th * (depth * 0.5 + 0.04) + rh * (inward * width * 0.18)
                tw.add_oriented_box(c_band, b, (width * 0.22, 0.06, 0.42), neon_mats[(ti + row) % 3])
            # vertical blade sign + rooftop band + street-level light strip
            blade = Vector((c_xy.x, c_xy.y, min(height - 4.0, st["pos_b"].z + 5.0))) + rh * (inward * (width * 0.5 + 0.30)) + th * ((-1 if ti % 2 == 0 else 1) * depth * 0.36)
            tw.add_oriented_box(blade, b, (0.16, depth * 0.11, 3.4), neon_mats[(ti + side_idx) % 3])
            tw.add_oriented_box(Vector((c_xy.x, c_xy.y, height + 0.2)), b, (width * 0.40, depth * 0.40, 0.16), neon_mats[(ti + side_idx + 2) % 3])
            tw.add_oriented_box(Vector((c_xy.x, c_xy.y, height + 0.9)), b, (width * 0.14, depth * 0.14, 0.55), "MAT_Palette", "metal_dark_steel")
            tw.add_oriented_box(Vector((c_xy.x, c_xy.y, 1.15)) + rh * (inward * (width * 0.5 + 0.05)), b, (0.07, depth * 0.34, 0.14), "MAT_Emissive_Amber")
    skyline_n = 26
    for idx in range(skyline_n):
        ang = 2.0 * math.pi * idx / skyline_n + 0.19
        rx = 300.0 + 16.0 * ((idx * 3) % 4)
        ry = 250.0 + 14.0 * ((idx * 5) % 3)
        bx, by = rx * math.cos(ang), ry * math.sin(ang)
        bw = 11.0 + (idx % 4) * 3.2
        bd = 10.0 + ((idx * 2) % 3) * 2.6
        bh = 20.0 + ((idx * 7) % 9) * 3.2
        tw.add_box((bx, by, bh * 0.5), (bw * 0.5, bd * 0.5, bh * 0.5), "MAT_Palette", tower_colors[idx % len(tower_colors)])
        tw.add_box((bx, by, bh + 0.35), (bw * 0.32, bd * 0.32, 0.22), neon_mats[idx % 3])
        tw.add_box((bx, by, bh * 0.55), (bw * 0.5 + 0.12, bd * 0.16, 0.30), neon_mats[(idx + 1) % 3])
        tw.add_box((bx, by, bh * 0.80), (bw * 0.16, bd * 0.5 + 0.12, 0.26), neon_mats[(idx + 2) % 3])
    tw.to_object("City_Towers", mats, collection=c_visual, recalc_normals=False)
    g.to_object("Theme_Landmarks", mats, collection=c_visual)
    print(f"[formal] neon_city towers placed: {placed}")


# ===========================================================================
# Triggers and instances
# ===========================================================================


def place_triggers(trk: _Track, spec: dict, c_trig) -> dict:
    """Create the gameplay trigger empties and return the resolved plan."""
    total = trk.total

    def add(name: str, trigger_type: str, st: dict, d_off: float = 0.0, extra=None):
        pos = st["pos_b"] + st["right_b"] * d_off
        ob = gray.add_empty(name, pos, collection=c_trig, display_type="CUBE", display_size=1.0)
        ob["trigger_type"] = trigger_type
        for k, v in (extra or {}).items():
            ob[k] = v
        return ob

    add("START_FINISH", "START_FINISH", trk.at(0.0))
    n_cp = spec["checkpoints"]
    for idx in range(1, n_cp + 1):
        add(f"CHECKPOINT_{idx}", "CHECKPOINT", trk.at(total * idx / (n_cp + 1)), 0.0, {"order": idx})

    pads = []
    for idx, (k, d_off) in enumerate(spec["boost_pads"], start=1):
        st = trk.at_ctrl(k)
        length, width, power = 6.0, 2.6, 1.42
        add(f"Boost_Pad_{idx}", "BOOST_PAD", st, d_off, {"length": length, "width": width, "power": power})
        pads.append((st, d_off, length, width))

    ramps = []
    for idx, (k, d_off) in enumerate(spec["ramps"], start=1):
        st = trk.at_ctrl(k)
        length, width, height, launch = 5.0, 3.2, 1.0, 7.5
        add(f"JUMP_RAMP_{idx}", "JUMP_RAMP", st, d_off, {"length": length, "width": width, "height": height, "launch_vy": launch})
        ramps.append((st, d_off, length, width, height))

    winds = []
    for idx, (k, zone_len, force) in enumerate(spec["crosswinds"], start=1):
        st = trk.at_ctrl(k)
        add(f"CROSSWIND_ZONE_{idx}", "CROSSWIND_ZONE", st, 0.0, {"length": zone_len, "force": force})
        winds.append((st, zone_len, force))

    box_marks = []
    for gi, (k, offsets) in enumerate(spec["box_groups"], start=1):
        group_id = f"grp_{gi:02d}"
        st = trk.at_ctrl(k)
        box_marks.append(st)
        for lane_idx, d_off in enumerate(offsets):
            add(f"ITEM_BOX_{group_id}_{lane_idx}", "ITEM_BOX", st, d_off, {"group_id": group_id})
    return {"pads": pads, "ramps": ramps, "winds": winds, "box_marks": box_marks}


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
        """Instance beside the road: ``d`` is a signed lateral offset from the
        centreline; by default the prop faces the road."""
        st = trk.at(trk.s_ctrl(k)) if s is None else trk.at(s)
        pos = st["pos_b"] + st["right_b"] * d
        if rot is None:
            rh = _flat_right(st)
            rot = _face_dir(-rh.x * (1.0 if d > 0 else -1.0), -rh.y * (1.0 if d > 0 else -1.0))
        return add_abs(prop_id, pos, rot, scale, anim)

    if theme == "seaside":
        hw = spec["shoulder"]

        def edge(st, extra: float) -> float:
            return st["road_width"] * 0.5 + hw + extra

        # palms: beach straight, hill climb, S-bend, rocky point
        for i, (k, side, extra, sc) in enumerate([
            (-0.6, -1.0, 6.5, 1.15), (0.7, -1.0, 7.5, 1.0), (1.9, -1.0, 6.0, 1.25), (2.7, 1.0, 6.5, 1.05),
            (4.2, -1.0, 5.5, 1.2), (5.4, -1.0, 6.5, 1.0), (8.4, 1.0, 6.0, 1.15), (11.3, 1.0, 6.5, 1.1),
        ]):
            st = trk.at_ctrl(k)
            add("tree_palm", k, side * edge(st, extra), sc, rot=0.9 * i + 0.4 * side)
        for i, (k, side, extra, sc) in enumerate([
            (0.3, 1.0, 4.2, 1.0), (1.3, 1.0, 5.0, 1.05), (2.2, 1.0, 4.4, 0.95), (10.7, 1.0, 4.6, 1.0), (12.3, 1.0, 4.4, 1.05),
        ]):
            st = trk.at_ctrl(k)
            add("beach_umbrella", k, side * edge(st, extra), sc, rot=0.7 * i)
        for i, (k, side) in enumerate([(-0.9, -1.0), (0.5, 1.0), (1.7, -1.0), (13.3, 1.0), (14.3, -1.0), (15.3, 1.0)]):
            st = trk.at_ctrl(k)
            add("lamp_post", k, side * edge(st, 0.45 if st["cw"] > 0.5 else 0.9), 1.0)
        for i, (k, side, extra) in enumerate([(1.5, 1.0, 7.5), (11.0, -1.0, 7.0)]):
            st = trk.at_ctrl(k)
            add("lifeguard_tower", k, side * edge(st, extra), 1.15)
        for i, (k, side, extra, sc) in enumerate([
            (10.9, 1.0, 8.0, 1.7), (11.8, 1.0, 8.5, 1.3), (6.3, -1.0, 7.5, 1.8), (4.6, -1.0, 7.0, 1.4),
        ]):
            st = trk.at_ctrl(k)
            add("rock", k, side * edge(st, extra), sc, rot=1.3 * i)
        for i, (bx, by, rot, sc) in enumerate([
            (205.0, 35.0, 0.6, 1.9), (-215.0, -35.0, 2.4, 1.7), (25.0, 182.0, 1.2, 2.0), (20.0, -30.0, -0.7, 1.6),
        ]):
            add_abs("sailboat", Vector((bx, by, SEA_LEVEL - 0.05)), rot, sc, {
                "anim_kind": "bob", "anim_speed": 0.28 + 0.05 * i, "anim_phase": 1.1 * i, "anim_amp": 0.22 + 0.03 * i,
            })
        for i, (s_off, side) in enumerate([(-28.0, -1.0), (-28.0, 1.0), (52.0, -1.0)]):
            st = trk.at(s_off)
            add("spectator_stand", 0.0, side * edge(st, 4.6), 1.0, s=s_off)
        for i, (k, dx, dz, sc) in enumerate([
            (1.0, 0.0, 34.0, 3.2), (5.5, 6.0, 42.0, 3.8), (11.5, -8.0, 30.0, 2.8),
        ]):
            st = trk.at_ctrl(k)
            p = st["pos_b"] + Vector((dx, 0.0, dz))
            add_abs("cloud", p, 0.5 * i, sc, {
                "anim_kind": "drift", "anim_speed": 0.03 + 0.01 * i, "anim_phase": 2.0 * i, "anim_amp": 6.0 + 1.5 * i,
            })
    else:
        hw = spec["shoulder"]
        LANE = 5.4

        def shoulder_edge(st, extra: float = 0.55) -> float:
            return st["road_width"] * 0.5 + hw + extra

        def deck_edge(st, extra: float = 0.9) -> float:
            return st["road_width"] * 0.5 + hw + LANE - extra

        for i, (k, side) in enumerate([(0.6, -1.0), (2.2, 1.0), (4.0, -1.0), (6.0, 1.0), (11.2, 1.0), (13.0, -1.0), (15.0, 1.0), (20.0, 1.0)]):
            st = trk.at_ctrl(k)
            add("lamp_post", k, side * deck_edge(st, 0.75), 1.05)
        for i, (k, side) in enumerate([(1.2, 1.0), (3.2, -1.0), (5.2, 1.0), (14.2, -1.0), (22.3, 1.0)]):
            st = trk.at_ctrl(k)
            add("neon_sign", k, side * shoulder_edge(st, 0.45), 1.0 + 0.08 * (i % 3))
        for i, (k, side) in enumerate([(0.2, 1.0), (4.8, -1.0), (12.0, 1.0), (18.6, 1.0)]):
            st = trk.at_ctrl(k)
            add("tree_pine", k, side * shoulder_edge(st, 0.75), 0.75 + 0.1 * (i % 3), rot=0.8 * i)
        for i, (k, side) in enumerate([(2.9, 1.0), (14.9, -1.0)]):
            st = trk.at_ctrl(k)
            add("bus_stop", k, side * deck_edge(st, 1.35), 1.0)
        for i, (k, side) in enumerate([(7.0, -1.0), (10.0, -1.0), (16.9, -1.0)]):
            st = trk.at_ctrl(k)
            add("billboard", k, side * deck_edge(st, 0.55), 1.0)
        for i, (s_off, side) in enumerate([(-28.0, -1.0), (-28.0, 1.0), (46.0, 1.0)]):
            st = trk.at(s_off)
            add("spectator_stand", 0.0, side * deck_edge(st, 1.45), 1.0, s=s_off)
        for i, (k, side) in enumerate([(-0.7, -1.0), (-0.3, 1.0), (0.35, -1.0), (0.9, 1.0), (1.6, -1.0)]):
            st = trk.at_ctrl(k)
            add("pedestrian", k, side * shoulder_edge(st, 0.35), 1.0, anim={
                "anim_kind": "wave", "anim_speed": 0.55 + 0.07 * i, "anim_phase": 0.9 * i, "anim_amp": 0.55 + 0.05 * (i % 3),
            })
        # traffic: same-direction cars share a lane and a speed so they never overlap
        lanes = [(1.0, 12.0, [40.0, 370.0, 700.0]), (-1.0, 9.5, [180.0, 520.0])]
        for direction, speed, phases in lanes:
            for phase in phases:
                st = trk.at(phase)
                d = direction * (st["road_width"] * 0.5 + hw + 3.1)
                pos = st["pos_b"] + st["right_b"] * d
                th = _flat_tangent(st) * direction
                add_abs("car", pos, _face_dir(th.x, th.y), 1.0, {
                    "anim_kind": "drive", "anim_speed": speed, "anim_phase": phase, "anim_offset": round(d, 3), "anim_dir": direction,
                })
    print(f"[formal] {spec['id']} instances: " + ", ".join(f"{k}={v}" for k, v in sorted(counter.items())))


# ===========================================================================
# Entry point
# ===========================================================================


def _materials(theme: str) -> dict:
    mats = {
        "MAT_Palette": gray.make_palette_material(),
        "MAT_BoostPad": gray.make_boost_pad_material(),
        "MAT_Emissive_Trim": gray.make_emissive_trim_material(),
    }
    if theme == "neon":
        mats["MAT_Emissive_Pink"] = make_emissive_material("MAT_Emissive_Pink", (0.35, 0.04, 0.25), (1.0, 0.20, 0.72), 1.5)
        mats["MAT_Emissive_Amber"] = make_emissive_material("MAT_Emissive_Amber", (0.35, 0.18, 0.03), (1.0, 0.62, 0.12), 1.4)
    return mats


def build_track(spec: dict, path: Path) -> None:
    theme = spec["theme"]
    scene = gray.reset_scene()
    scene["display_name"] = spec["display"]
    scene["default_laps"] = spec["default_laps"]
    scene["sky_preset"] = spec["sky_preset"]
    scene["hidden_in_lobby"] = bool(spec.get("hidden_in_lobby", False))
    mats = _materials(theme)
    c_spline = gray.new_collection(scene, "TRACK_SPLINE")
    c_visual = gray.new_collection(scene, "TRACK_VISUAL")
    c_inst = gray.new_collection(scene, "TRACK_INSTANCES")
    c_trig = gray.new_collection(scene, "TRACK_TRIGGERS")

    scale = _fit_scale(spec)
    curve_obj = _make_curve(c_spline, spec, scale)
    trk = _sample_track(curve_obj, spec)
    max_slope = max(abs(st["tangent_b"].z) for st in trk.st)
    print(
        f"[formal] track {spec['id']} scale={scale:.4f} totalLength={trk.total:.2f} m, "
        f"{trk.n} stations @ {trk.step:.3f} m, maxSlope={max_slope:.4f}, maxCurv={trk.max_abs_curvature():.4f}"
    )

    plan = place_triggers(trk, spec, c_trig)

    if theme == "seaside":
        build_seaside(trk, spec, mats, c_visual, plan)
    else:
        build_neon(trk, spec, mats, c_visual, plan)

    # ---- start arch + boost pads + jump ramps ----------------------------
    arch_b = MeshBuilder()
    build_start_arch(arch_b, trk.at(0.0), theme)
    arch_b.to_object("Start_Arch", mats, collection=c_visual, recalc_normals=False)

    pad_b = MeshBuilder()
    for st, d_off, length, width in plan["pads"]:
        add_boost_pad_visual(pad_b, st, length, width, d_off)
    pad_b.to_object("Boost_Pads", mats, collection=c_visual, recalc_normals=False)

    ramp_b = MeshBuilder()
    for st, d_off, length, width, height in plan["ramps"]:
        add_ramp_visual(ramp_b, st, length, width, height, d_off)
    ramp_b.to_object("Jump_Ramps", mats, collection=c_visual, recalc_normals=False)

    place_instances(trk, spec, c_inst)
    gray.save_blend(path)
