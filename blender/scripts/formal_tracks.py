#!/usr/bin/env python3
"""Formal themed tracks: sunny seaside circuit (day) + neon city overpass (night)."""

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
from mathutils import Matrix, Vector  # noqa: E402

import create_graybox_samples as gray  # noqa: E402
import generate_palette as gp  # noqa: E402
from formal_props import (  # noqa: E402
    PALETTE_UV,
    PROPS_DIR,
    MeshBuilder,
    add_cone_z,
    add_gable_roof,
    add_prism_axis,
    add_ring,
    make_emissive_material,
    normalize_prop,
    save_prop,
    save_prop_geo,
)
from lowpoly import Geo  # noqa: E402

REPO_ROOT = Path(__file__).resolve().parents[2]
TRACKS_DIR = REPO_ROOT / "blender" / "tracks"

# ===========================================================================
# Tracks: sunny seaside circuit + neon city overpass
# ===========================================================================

FPS = 30
TRACK_TARGET_STEP = 2.0

TRACK_SPECS = [
    {
        "id": "sunny_seaside",
        "display": "阳光海滨环道",
        "default_laps": 2,
        "sky_preset": "sunny_day",
        "hidden_in_lobby": False,
        "theme": "seaside",
        "rx": 176.0,
        "ry": 128.0,
        "n_ctrl": 16,
        "mod": [(3, 0.085, 0.55), (2, 0.045, -0.25)],
        "base_width": 11.6,
        "shoulder": 2.6,
        "widths": [1.00, 1.02, 1.06, 1.10, 1.12, 1.08, 1.01, 0.96, 0.94, 0.97, 1.03, 1.09, 1.12, 1.05, 0.99, 0.97],
        "tilts": [0.02, 0.06, 0.10, 0.08, 0.04, 0.02, 0.06, 0.09, 0.07, 0.04, 0.01, 0.05, 0.09, 0.08, 0.04, 0.02],
        "height": lambda a: 4.4 + 1.15 * math.sin(2.0 * a) + 0.45 * math.cos(3.0 * a),
        "checkpoints": 5,
        "boost_pads": [(0.14, -2.8), (0.48, 2.8), (0.82, -2.6)],
        "ramp": (0.43, 0.0),
        "crosswinds": [(0.70, 42.0, 3.8)],
        "box_groups": [0.27, 0.61],
        "props": {
            "tree_palm": {"count": 14, "lateral": 4.7, "scale": (0.9, 1.25)},
            "beach_umbrella": {"count": 10, "lateral": 5.4, "scale": (0.9, 1.1)},
            "lamp_post": {"count": 10, "lateral": 3.4, "scale": (0.95, 1.05)},
            "spectator_stand": {"count": 2, "lateral": 6.8, "scale": (0.9, 1.0)},
        },
    },
    {
        "id": "neon_city",
        "display": "霓虹都市立交",
        "default_laps": 2,
        "sky_preset": "neon_night",
        "hidden_in_lobby": False,
        "theme": "neon",
        "rx": 188.0,
        "ry": 114.0,
        "n_ctrl": 16,
        "mod": [(4, 0.07, 0.65), (2, 0.04, -0.2)],
        "base_width": 11.0,
        "shoulder": 1.9,
        "widths": [1.00, 1.03, 1.07, 1.11, 1.08, 1.02, 0.96, 0.94, 0.97, 1.03, 1.09, 1.12, 1.08, 1.02, 0.98, 0.96],
        "tilts": [0.02, 0.05, 0.08, 0.07, 0.03, 0.01, 0.05, 0.08, 0.07, 0.03, 0.02, 0.06, 0.09, 0.08, 0.04, 0.01],
        "height": lambda a: 5.0 + 0.85 * math.sin(2.0 * a + 0.4) + 0.35 * math.cos(3.0 * a),
        "checkpoints": 5,
        "boost_pads": [(0.16, 2.7), (0.52, -2.7), (0.86, 2.6)],
        "ramp": (0.47, -1.9),
        "crosswinds": [(0.34, 36.0, -4.6), (0.78, 34.0, 4.2)],
        "box_groups": [0.25, 0.63],
        "props": {
            "neon_sign": {"count": 8, "lateral": 4.6, "scale": (0.95, 1.15)},
            "lamp_post": {"count": 12, "lateral": 3.0, "scale": (1.0, 1.15)},
            "spectator_stand": {"count": 2, "lateral": 6.4, "scale": (0.9, 1.0)},
            "tree_pine": {"count": 6, "lateral": 5.6, "scale": (0.65, 0.85)},
        },
    },
]


def _loop_positions(rx: float, ry: float, n: int, mods, height_fn):
    pts = []
    for i in range(n):
        a = -2.0 * math.pi * i / n  # clockwise travel => right-hand turns positive
        scale = 1.0
        for k, amp, phase in mods:
            scale += amp * math.sin(k * a + phase)
        pts.append(Vector((rx * scale * math.cos(a), ry * scale * math.sin(a), height_fn(a))))
    return pts


def _bezier_curve(scene, spec: dict, coll):
    pts = _loop_positions(spec["rx"], spec["ry"], spec["n_ctrl"], spec["mod"], spec["height"])
    n = len(pts)
    tangents = []
    for i in range(n):
        t = pts[(i + 1) % n] - pts[(i - 1) % n]
        tangents.append(t.normalized() if t.length > 1e-6 else Vector((0, -1, 0)))
    cu = bpy.data.curves.new("Track_Centerline", "CURVE")
    cu.dimensions = "3D"
    cu.twist_mode = "Z_UP"
    cu.resolution_u = 12
    sp = cu.splines.new("BEZIER")
    sp.bezier_points.add(n - 1)
    widths = spec["widths"]
    tilts = spec["tilts"]
    for i in range(n):
        bp = sp.bezier_points[i]
        pos = pts[i]
        prev = pts[(i - 1) % n]
        nxt = pts[(i + 1) % n]
        d_prev = (pos - prev).length
        d_next = (nxt - pos).length
        t = tangents[i]
        bp.co = pos
        bp.handle_left_type = "FREE"
        bp.handle_right_type = "FREE"
        bp.handle_left = pos - t * (d_prev / 3.0)
        bp.handle_right = pos + t * (d_next / 3.0)
        bp.radius = widths[i % len(widths)]
        bp.tilt = tilts[i % len(tilts)]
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


def add_strip(mb: MeshBuilder, stations, material: str, color: str | None, left_fn, right_fn, lift: float = 0.0):
    uv = PALETTE_UV[color] if color else None
    left_ids, right_ids = [], []
    for st in stations:
        hr = st["road_width"] * 0.5
        l = st["pos_b"] + st["right_b"] * left_fn(hr) + st["up_b"] * lift
        r = st["pos_b"] + st["right_b"] * right_fn(hr) + st["up_b"] * lift
        left_ids.append(mb.vert(l))
        right_ids.append(mb.vert(r))
    n = len(stations)
    for i in range(n):
        j = (i + 1) % n
        mb.add_face([left_ids[i], right_ids[i], right_ids[j], left_ids[j]], material, uv)


def add_skirt(mb: MeshBuilder, stations, material: str, color: str, d_fn, top_lift: float, bottom_z_fn) -> None:
    """Vertical/sloping skirt strip down from an edge (beach banks, deck walls)."""
    uv = PALETTE_UV[color]
    top_ids, bot_ids = [], []
    for st in stations:
        hr = st["road_width"] * 0.5
        top = st["pos_b"] + st["right_b"] * d_fn(hr) + st["up_b"] * top_lift
        bottom = Vector((top.x, top.y, bottom_z_fn(top.z)))
        top_ids.append(mb.vert(top))
        bot_ids.append(mb.vert(bottom))
    n = len(stations)
    for i in range(n):
        j = (i + 1) % n
        mb.add_face([top_ids[i], bot_ids[i], bot_ids[j], top_ids[j]], material, uv)


def add_strip_between(mb: MeshBuilder, stations, material: str, color: str, left_fn, right_fn, lift_fn):
    uv = PALETTE_UV[color]
    left_ids, right_ids = [], []
    for st in stations:
        hr = st["road_width"] * 0.5
        l = st["pos_b"] + st["right_b"] * left_fn(hr) + st["up_b"] * lift_fn(hr)
        r = st["pos_b"] + st["right_b"] * right_fn(hr) + st["up_b"] * lift_fn(hr)
        left_ids.append(mb.vert(l))
        right_ids.append(mb.vert(r))
    n = len(stations)
    for i in range(n):
        j = (i + 1) % n
        mb.add_face([left_ids[i], right_ids[i], right_ids[j], left_ids[j]], material, uv)


def build_start_arch(mb: MeshBuilder, st: dict, theme: str) -> None:
    pos = st["pos_b"]
    R = st["right_b"]
    T = st["tangent_b"]
    U = st["up_b"]
    # arch uses horizontal right/tangent at floor level; keep banking mild
    rh = Vector((R.x, R.y, 0.0))
    if rh.length_squared < 1e-6:
        rh = Vector((1.0, 0.0, 0.0))
    rh.normalize()
    th = Vector((T.x, T.y, 0.0))
    if th.length_squared < 1e-6:
        th = Vector((0.0, -1.0, 0.0))
    th.normalize()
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
    beam_z = floor + up * 5.3
    mb.add_bar(beam_z - rh * half_span, beam_z + rh * half_span, 0.30, "MAT_Palette", beam_col)
    basis = (rh, th, up)
    mb.add_oriented_box(floor + up * 4.65, basis, (half_span - 0.5, 0.09, 0.33), "MAT_Palette", banner_col)
    mb.add_oriented_box(floor + up * 4.23, basis, (half_span - 0.5, 0.055, 0.05), accent_mat)
    if theme == "neon":
        mb.add_oriented_box(floor + up * 5.72, basis, (half_span + 0.15, 0.12, 0.055), "MAT_Emissive_Amber")
    if theme == "seaside":
        # little flags along the arch beam
        for k in range(-3, 4):
            x = k * (half_span / 4.0)
            flag = floor + rh * x + up * 5.75
            mb.add_box((flag.x, flag.y, flag.z), (0.055, 0.055, 0.18), "MAT_Palette", "team_sun_yellow" if k % 2 == 0 else "team_cyan")
    # checkered start line on road (uses road-banked basis)
    road_basis = (st["right_b"], st["tangent_b"], st["up_b"])
    cols = 10
    for i in range(cols):
        d = (-0.5 + (i + 0.5) / cols) * st["road_width"]
        c = st["pos_b"] + st["right_b"] * d + st["up_b"] * 0.04
        mb.add_oriented_box(c, road_basis, (st["road_width"] / cols * 0.46, 0.32, 0.015), "MAT_Palette", "curb_white" if i % 2 == 0 else "rubber_black")


def build_boost_pad_visual(mb: MeshBuilder, st: dict, length: float, width: float, d_off: float, name: str, mats: dict) -> None:
    T, R, U = st["tangent_b"], st["right_b"], st["up_b"]
    c = st["pos_b"] + R * d_off + U * 0.04
    hl, hw = length * 0.5, width * 0.5
    pts = [c - T * hl - R * hw, c - T * hl + R * hw, c + T * hl + R * hw, c + T * hl - R * hw]
    pad = MeshBuilder()
    pad.add_face([pad.vert(pts[0]), pad.vert(pts[1]), pad.vert(pts[2]), pad.vert(pts[3])], "MAT_BoostPad", [(0.0, 0.0), (1.0, 0.0), (1.0, 1.0), (0.0, 1.0)])
    pad.to_object(name, mats, collection=bpy.data.collections["TRACK_VISUAL"], recalc_normals=False)


def build_ramp_visual(mb: MeshBuilder, st: dict, length: float, width: float, height: float, d_off: float) -> None:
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


def build_track(spec: dict, path: Path) -> None:
    theme = spec["theme"]
    scene = gray.reset_scene()
    scene["display_name"] = spec["display"]
    scene["default_laps"] = spec["default_laps"]
    scene["sky_preset"] = spec["sky_preset"]
    scene["hidden_in_lobby"] = bool(spec.get("hidden_in_lobby", False))
    mats = {
        "MAT_Palette": gray.make_palette_material(),
        "MAT_BoostPad": gray.make_boost_pad_material(),
        "MAT_Emissive_Trim": gray.make_emissive_trim_material(),
    }
    if theme == "neon":
        mats["MAT_Emissive_Pink"] = make_emissive_material(
            "MAT_Emissive_Pink", (0.35, 0.04, 0.25), (1.0, 0.20, 0.72), 1.5
        )
        mats["MAT_Emissive_Amber"] = make_emissive_material(
            "MAT_Emissive_Amber", (0.35, 0.18, 0.03), (1.0, 0.62, 0.12), 1.4
        )
    c_spline = gray.new_collection(scene, "TRACK_SPLINE")
    c_visual = gray.new_collection(scene, "TRACK_VISUAL")
    c_inst = gray.new_collection(scene, "TRACK_INSTANCES")
    c_trig = gray.new_collection(scene, "TRACK_TRIGGERS")

    curve_obj = _bezier_curve(scene, spec, c_spline)
    dense_points, cyclic = sample_curve_control_points(curve_obj)
    cum = build_cumulative_lengths(dense_points, cyclic)
    total_length = cum[-1]
    sample_count = max(16, int(round(total_length / TRACK_TARGET_STEP)))
    sample_step = total_length / sample_count
    raw = []
    for i in range(sample_count):
        p, r, t = sample_at_arclength(dense_points, cum, cyclic, i * sample_step)
        raw.append({"pos_b": p, "radius": r, "tilt": t})
    stations = build_frames(raw, sample_step, spec["base_width"], spec["shoulder"])
    print(f"[formal] track {spec['id']} totalLength={total_length:.2f} m, {sample_count} stations @ {sample_step:.3f} m")

    def station_index(s: float) -> int:
        return int(round((s % total_length) / sample_step)) % sample_count

    def station_at(s: float):
        return stations[station_index(s)]

    def add_trigger(name: str, trigger_type: str, s_pos: float, d_off: float = 0.0, extra: dict | None = None):
        st_t = station_at(s_pos)
        pos = st_t["pos_b"] + st_t["right_b"] * d_off
        ob = gray.add_empty(name, pos, collection=c_trig, display_type="CUBE", display_size=1.0)
        ob["trigger_type"] = trigger_type
        for k, v in (extra or {}).items():
            ob[k] = v
        return ob

    # ---- ground / water ----------------------------------------------------
    ground = MeshBuilder()
    if theme == "seaside":
        # deep ocean to the horizon + broad turquoise lagoon around the atoll track
        ground.add_frustum_z((0, 0), 0.78, 0.82, 650.0, 650.0, 36, "MAT_Palette", "water_deep")
        ground.add_frustum_z((0, 0), 0.82, 0.87, 252.0, 246.0, 32, "MAT_Palette", "water_shallow")
        # scattered foam shoals for a bit of sea texture
        for (fx, fy, fr) in [(120, -80, 14), (-135, 70, 12), (30, 165, 10), (-80, -145, 11)]:
            ground.add_frustum_z((fx, fy), 0.87, 0.89, fr, fr * 0.7, 12, "MAT_Palette", "ocean_foam")
    else:
        ground.add_frustum_z((0, 0), -0.15, 0.02, 650.0, 650.0, 36, "MAT_Palette", "night_asphalt")
        # bright cyberpunk street grid on the ground plane
        for (gx, gy, hw, hd, col) in [(-70, 25, 20, 15, "building_dark"), (55, -45, 18, 16, "building_dark"), (110, 15, 15, 22, "shadow_slate"), (-20, -75, 26, 14, "building_dark")]:
            ground.add_box((gx, gy, 0.18), (hw, hd, 0.16), "MAT_Palette", col)
        for idx, gx in enumerate((-150, -75, 0, 75, 150)):
            ground.add_box((gx, 0, 0.06), (0.35, 300, 0.05), "MAT_Emissive_Trim" if idx % 2 == 0 else "MAT_Emissive_Pink")
        for idx, gy in enumerate((-120, -50, 20, 100)):
            ground.add_box((0, gy, 0.06), (330, 0.35, 0.05), "MAT_Emissive_Amber" if idx % 2 == 0 else "MAT_Emissive_Trim")
        # glowing plaza pads around the loop
        for idx in range(10):
            ang = 2.0 * math.pi * idx / 10 + 0.3
            px, py = 225.0 * math.cos(ang), 150.0 * math.sin(ang)
            ground.add_prism((px, py, 0.06), (0, 0, 1), 12.0, 0.05, 10, "MAT_Palette", "shadow_slate")
            ground.add_frustum_z((px, py), 0.10, 0.14, 8.0, 7.0, 10, "MAT_Emissive_Trim" if idx % 2 == 0 else "MAT_Emissive_Pink", cap_bottom=False, cap_top=False)
    ground.to_object("Ground_Or_Water", mats, collection=c_visual, recalc_normals=True)

    # ---- road + shoulders + theme edge ribbons -----------------------------
    road_b = MeshBuilder()
    hw = spec["shoulder"]
    if theme == "seaside":
        add_strip(road_b, stations, "MAT_Palette", "asphalt_mid", lambda h: -h, lambda h: 0.0)
        add_strip(road_b, stations, "MAT_Palette", "asphalt_mid", lambda h: 0.0, lambda h: h)
        add_strip(road_b, stations, "MAT_Palette", "sand", lambda h: -(h + hw), lambda h: -h, lift=-0.02)
        add_strip(road_b, stations, "MAT_Palette", "sand", lambda h: h, lambda h: h + hw, lift=-0.02)
        add_strip(road_b, stations, "MAT_Palette", "line_white", lambda h: -h + 0.15, lambda h: -h + 0.36, lift=0.035)
        add_strip(road_b, stations, "MAT_Palette", "line_white", lambda h: h - 0.36, lambda h: h - 0.15, lift=0.035)
        # sandy beach apron (wider, gently sloped) + skirt to ocean
        add_strip_between(
            road_b,
            stations,
            "MAT_Palette",
            "sand",
            lambda h: -(h + hw + 9.5),
            lambda h: -(h + hw),
            lambda h: -0.55 - 1.3,
        )
        add_strip_between(
            road_b,
            stations,
            "MAT_Palette",
            "sand",
            lambda h: h + hw,
            lambda h: h + hw + 9.5,
            lambda h: -1.3 - 0.55,
        )
        add_skirt(road_b, stations, "MAT_Palette", "ocean_foam", lambda h: -(h + hw + 9.5), -1.85, lambda z: 0.82)
        add_skirt(road_b, stations, "MAT_Palette", "ocean_foam", lambda h: h + hw + 9.5, -1.85, lambda z: 0.82)
    else:
        add_strip(road_b, stations, "MAT_Palette", "night_asphalt", lambda h: -h, lambda h: 0.0)
        add_strip(road_b, stations, "MAT_Palette", "night_asphalt", lambda h: 0.0, lambda h: h)
        add_strip(road_b, stations, "MAT_Palette", "building_mid", lambda h: -(h + hw), lambda h: -h, lift=-0.02)
        add_strip(road_b, stations, "MAT_Palette", "building_mid", lambda h: h, lambda h: h + hw, lift=-0.02)
        add_strip(road_b, stations, "MAT_Palette", "line_white", lambda h: -h + 0.12, lambda h: -h + 0.30, lift=0.035)
        add_strip(road_b, stations, "MAT_Palette", "line_white", lambda h: h - 0.30, lambda h: h - 0.12, lift=0.035)
        add_strip(road_b, stations, "MAT_Emissive_Trim", None, lambda h: -h + 0.40, lambda h: -h + 0.58, lift=0.04)
        add_strip(road_b, stations, "MAT_Emissive_Trim", None, lambda h: h - 0.58, lambda h: h - 0.40, lift=0.04)
        add_strip(road_b, stations, "MAT_Emissive_Amber", None, lambda h: -h + 0.66, lambda h: -h + 0.74, lift=0.04)
        add_strip(road_b, stations, "MAT_Emissive_Amber", None, lambda h: h - 0.74, lambda h: h - 0.66, lift=0.04)
        # deck side walls down 0.55 m so the elevated overpass reads as a slab
        add_skirt(road_b, stations, "MAT_Palette", "building_dark", lambda h: -(h + hw), -0.03, lambda z: z - 0.55)
        add_skirt(road_b, stations, "MAT_Palette", "building_dark", lambda h: h + hw, -0.03, lambda z: z - 0.55)
    road_b.to_object("Road_Surface", mats, collection=c_visual, recalc_normals=False)

    # ---- start arch ---------------------------------------------------------
    st0 = stations[0]
    arch_b = MeshBuilder()
    build_start_arch(arch_b, st0, theme)
    arch_b.to_object("Start_Arch", mats, collection=c_visual, recalc_normals=True)

    # ---- boost pads + jump ramp visuals ------------------------------------
    pad_specs = []
    for idx, (frac, d_off) in enumerate(spec["boost_pads"], start=1):
        s_pos = frac * total_length
        length, width, power = 6.0, 2.6, 1.42
        pad_specs.append((f"Boost_Pad_{idx}", s_pos, d_off, length, width, power))
        build_boost_pad_visual(
            MeshBuilder(), station_at(s_pos), length, width, d_off, f"Boost_Pad_{idx}", mats
        )

    ramp_frac, ramp_d = spec["ramp"]
    ramp_s = ramp_frac * total_length
    ramp_length, ramp_width, ramp_height, ramp_launch = 5.0, 3.2, 1.0, 7.5
    ramp_b = MeshBuilder()
    build_ramp_visual(ramp_b, station_at(ramp_s), ramp_length, ramp_width, ramp_height, ramp_d)
    ramp_b.to_object("Jump_Ramp_Visual", mats, collection=c_visual, recalc_normals=True)

    # ---- theme-specific static landmarks -----------------------------------
    landmark_b = MeshBuilder()
    if theme == "seaside":
        # lighthouse on a small sand island in the infield
        lx, ly = -22.0, 18.0
        landmark_b.add_frustum_z((lx, ly), 0.82, 1.55, 14.0, 11.5, 12, "MAT_Palette", "sand")
        landmark_b.add_prism((lx, ly, 6.5), (0, 0, 1), 3.0, 10.0, 10, "MAT_Palette", "sail_white")
        landmark_b.add_frustum_z((lx, ly), 4.2, 6.4, 3.25, 3.05, 10, "MAT_Palette", "roof_coral", cap_bottom=False, cap_top=False)
        landmark_b.add_frustum_z((lx, ly), 8.4, 10.4, 2.95, 2.7, 10, "MAT_Palette", "roof_coral", cap_bottom=False, cap_top=False)
        landmark_b.add_frustum_z((lx, ly), 11.5, 12.4, 3.5, 3.3, 10, "MAT_Palette", "metal_dark_steel")
        landmark_b.add_frustum_z((lx, ly), 12.4, 14.2, 2.4, 2.2, 10, "MAT_Emissive_Trim")
        landmark_b.add_frustum_z((lx, ly), 14.2, 15.2, 2.7, 0.3, 10, "MAT_Palette", "roof_coral")
        # bridge / crosswind zone rails on both sides
        for frac, zone_len, _force in spec["crosswinds"]:
            center_s = frac * total_length
            n_posts = max(4, int(zone_len / 4.0))
            for idx in range(n_posts + 1):
                s_p = center_s - zone_len / 2 + zone_len * idx / n_posts
                st_p = station_at(s_p)
                for side in (-1.0, 1.0):
                    edge_d = side * (st_p["road_width"] * 0.5 + hw - 0.15)
                    foot = st_p["pos_b"] + st_p["right_b"] * edge_d
                    landmark_b.add_bar(foot, foot + st_p["up_b"] * 1.05, 0.075, "MAT_Palette", "sail_white")
            for side in (-1.0, 1.0):
                for idx in range(n_posts):
                    s0 = center_s - zone_len / 2 + zone_len * idx / n_posts
                    s1 = center_s - zone_len / 2 + zone_len * (idx + 1) / n_posts
                    a = station_at(s0)["pos_b"] + station_at(s0)["right_b"] * (side * (station_at(s0)["road_width"] * 0.5 + hw - 0.15)) + station_at(s0)["up_b"] * 1.0
                    b = station_at(s1)["pos_b"] + station_at(s1)["right_b"] * (side * (station_at(s1)["road_width"] * 0.5 + hw - 0.15)) + station_at(s1)["up_b"] * 1.0
                    landmark_b.add_bar(a, b, 0.065, "MAT_Emissive_Trim")
    else:
        # overpass pillars + crossbeams + emissive accents
        pillar_count = 16
        for idx in range(pillar_count):
            s_p = total_length * idx / pillar_count
            st_p = station_at(s_p)
            pos = st_p["pos_b"]
            bottom_z = 0.0
            top_z = pos.z - 0.55
            if top_z <= 0.4:
                continue
            landmark_b.add_box((pos.x, pos.y, (bottom_z + top_z) * 0.5), (0.42, 0.42, (top_z - bottom_z) * 0.5), "MAT_Palette", "building_mid")
            R_h = Vector((st_p["right_b"].x, st_p["right_b"].y, 0.0)).normalized()
            T_h = Vector((st_p["tangent_b"].x, st_p["tangent_b"].y, 0.0)).normalized()
            basis = (R_h, T_h, Vector((0, 0, 1)))
            landmark_b.add_oriented_box(Vector((pos.x, pos.y, pos.z - 0.62)), basis, (st_p["road_width"] * 0.42, 0.42, 0.22), "MAT_Palette", "building_dark")
            # neon collar on pillar
            landmark_b.add_box((pos.x, pos.y, min(top_z - 0.35, 2.6)), (0.47, 0.47, 0.14), "MAT_Emissive_Trim" if idx % 2 == 0 else "MAT_Emissive_Pink")
        # foreground city towers flanking the track
        tower_fractions = [0.01, 0.07, 0.14, 0.21, 0.28, 0.35, 0.42, 0.50, 0.57, 0.64, 0.71, 0.78, 0.85, 0.92, 0.98]
        tower_colors = ["building_mid", "asphalt_light", "shadow_slate", "building_mid", "asphalt_light", "shadow_slate"]
        neon_mats = ["MAT_Emissive_Trim", "MAT_Emissive_Pink", "MAT_Emissive_Amber"]
        for ti, frac in enumerate(tower_fractions):
            s_t = frac * total_length
            st_t = station_at(s_t)
            R_h = Vector((st_t["right_b"].x, st_t["right_b"].y, 0.0)).normalized()
            T_h = Vector((st_t["tangent_b"].x, st_t["tangent_b"].y, 0.0)).normalized()
            basis = (R_h, T_h, Vector((0, 0, 1)))
            for side_idx, side in enumerate((-1.0, 1.0)):
                height = 10.0 + ((ti * 5 + side_idx * 3) % 9) * 1.8
                width = 5.2 + ((ti + side_idx) % 3) * 1.0
                depth = 5.0 + ((ti * 2 + side_idx) % 2) * 1.4
                lateral = st_t["road_width"] * 0.5 + hw + 8.5 + ((ti + side_idx) % 3) * 3.4 + (0 if side > 0 else 1.8)
                center_xy = Vector((st_t["pos_b"].x, st_t["pos_b"].y, 0.0)) + R_h * (side * lateral)
                center = Vector((center_xy.x, center_xy.y, height * 0.5))
                landmark_b.add_oriented_box(center, basis, (width * 0.5, depth * 0.5, height * 0.5), "MAT_Palette", tower_colors[(ti * 2 + side_idx) % len(tower_colors)])
                inward = -side
                # glowing window grid facing the track (4 rows x 3 columns)
                for row in range(4):
                    z_row = height * (0.20 + row * 0.19)
                    for col in (-1, 0, 1):
                        c_band = (
                            Vector((center_xy.x, center_xy.y, z_row))
                            + R_h * (inward * (width * 0.5 + 0.05))
                            + T_h * (col * depth * 0.24)
                        )
                        mat_name = neon_mats[(ti + side_idx + row + (col + 1)) % len(neon_mats)]
                        landmark_b.add_oriented_box(c_band, basis, (0.10, depth * 0.11, 0.34), mat_name)
                # vertical neon blade sign near the street corner
                blade_c = (
                    Vector((center_xy.x, center_xy.y, height * 0.62))
                    + R_h * (inward * (width * 0.5 + 0.32))
                    + T_h * ((-1 if ti % 2 == 0 else 1) * depth * 0.38)
                )
                landmark_b.add_oriented_box(blade_c, basis, (0.18, depth * 0.12, height * 0.28), neon_mats[(ti + side_idx) % len(neon_mats)])
                # rooftop neon sign
                if height > 15.5:
                    top_c = Vector((center_xy.x, center_xy.y, height + 0.22))
                    landmark_b.add_oriented_box(top_c, basis, (width * 0.36, depth * 0.32, 0.16), neon_mats[(ti + side_idx + 2) % len(neon_mats)])
                # warm lobby light strip at street level
                base_c = Vector((center_xy.x, center_xy.y, 1.15)) + R_h * (inward * (width * 0.5 + 0.06))
                landmark_b.add_oriented_box(base_c, basis, (0.08, depth * 0.34, 0.13), "MAT_Emissive_Amber")
        # distant skyline silhouettes around the horizon
        skyline_n = 22
        for idx in range(skyline_n):
            ang = 2.0 * math.pi * idx / skyline_n + 0.19
            radius_x = 285.0 + 14.0 * ((idx * 3) % 4)
            radius_y = 230.0 + 12.0 * ((idx * 5) % 3)
            bx, by = radius_x * math.cos(ang), radius_y * math.sin(ang)
            bw = 10.0 + (idx % 4) * 3.0
            bd = 9.0 + ((idx * 2) % 3) * 2.5
            bh = 18.0 + ((idx * 7) % 9) * 2.8
            landmark_b.add_box((bx, by, bh * 0.5), (bw * 0.5, bd * 0.5, bh * 0.5), "MAT_Palette", tower_colors[idx % len(tower_colors)])
            # distant glowing rooftop band
            landmark_b.add_box((bx, by, bh + 0.35), (bw * 0.32, bd * 0.32, 0.22), neon_mats[idx % len(neon_mats)])
            landmark_b.add_box((bx, by, bh * 0.55), (bw * 0.5 + 0.12, bd * 0.16, 0.28), neon_mats[(idx + 1) % len(neon_mats)])
        # overhead neon gantries at checkpoints
        for frac in (0.36, 0.72):
            st_g = station_at(frac * total_length)
            pos = st_g["pos_b"]
            R_h = Vector((st_g["right_b"].x, st_g["right_b"].y, 0.0)).normalized()
            T_h = Vector((st_g["tangent_b"].x, st_g["tangent_b"].y, 0.0)).normalized()
            basis = (R_h, T_h, Vector((0, 0, 1)))
            half_span = st_g["road_width"] * 0.5 + 1.0
            for side in (-1.0, 1.0):
                foot = Vector((pos.x, pos.y, pos.z)) + R_h * (side * half_span)
                landmark_b.add_bar(foot - Vector((0, 0, 0.4)), foot + Vector((0, 0, 5.8)), 0.24, "MAT_Palette", "building_dark")
                landmark_b.add_bar(foot + R_h * (-side * 0.32) + Vector((0, 0, 1.0)), foot + R_h * (-side * 0.32) + Vector((0, 0, 5.4)), 0.055, "MAT_Emissive_Pink")
            top = Vector((pos.x, pos.y, pos.z + 5.8))
            landmark_b.add_bar(top - R_h * half_span, top + R_h * half_span, 0.26, "MAT_Palette", "building_dark")
            landmark_b.add_oriented_box(Vector((pos.x, pos.y, pos.z + 5.25)), basis, (half_span - 0.35, 0.10, 0.30), "MAT_Palette", "neon_purple_glow")
            landmark_b.add_oriented_box(Vector((pos.x, pos.y, pos.z + 4.86)), basis, (half_span - 0.35, 0.08, 0.06), "MAT_Emissive_Amber")
    landmark_b.to_object("Theme_Landmarks", mats, collection=c_visual, recalc_normals=True)

    # ---- triggers -----------------------------------------------------------
    add_trigger("START_FINISH", "START_FINISH", 0.0)
    n_cp = spec["checkpoints"]
    for idx in range(1, n_cp + 1):
        add_trigger(f"CHECKPOINT_{idx}", "CHECKPOINT", total_length * idx / (n_cp + 1), extra={"order": idx})
    for name, s_pos, d_off, length, width, power in pad_specs:
        add_trigger(name.replace("Pad", "Trigger"), "BOOST_PAD", s_pos, d_off, {"length": length, "width": width, "power": power})
    add_trigger(
        "JUMP_RAMP_1",
        "JUMP_RAMP",
        ramp_s,
        ramp_d,
        {"length": ramp_length, "width": ramp_width, "height": ramp_height, "launch_vy": ramp_launch},
    )
    for idx, (frac, zone_len, force) in enumerate(spec["crosswinds"], start=1):
        add_trigger(
            f"CROSSWIND_ZONE_{idx}",
            "CROSSWIND_ZONE",
            frac * total_length,
            0.0,
            {"length": zone_len, "force": force},
        )
    for gi, frac in enumerate(spec["box_groups"], start=1):
        group_id = f"grp_{gi:02d}"
        base_s = frac * total_length
        st_g = station_at(base_s)
        road_half = st_g["road_width"] * 0.5
        offsets = [-3.2, -1.1, 1.1, 3.2] if road_half >= 5.2 else [-2.6, -0.85, 0.85, 2.6]
        for lane_idx, d_off in enumerate(offsets):
            add_trigger(
                f"ITEM_BOX_{group_id}_{lane_idx}",
                "ITEM_BOX",
                base_s,
                d_off,
                {"group_id": group_id},
            )

    # ---- instanced props ----------------------------------------------------
    def add_instance(name: str, prop_id: str, s_pos: float, d_off: float, rot_z: float = 0.0, scale: float = 1.0):
        st_i = station_at(s_pos)
        pos = st_i["pos_b"] + st_i["right_b"] * d_off
        ob = gray.add_empty(name, pos, collection=c_inst, display_type="SINGLE_ARROW", display_size=0.6)
        ob.rotation_euler = (0.0, 0.0, rot_z)
        ob.scale = (scale, scale, scale)
        ob["prop_id"] = prop_id
        return ob

    prop_plan = spec["props"]
    for prop_id, plan in prop_plan.items():
        count = int(plan["count"])
        lateral = float(plan["lateral"])
        s_min, s_max = plan["scale"]
        for idx in range(count):
            # spread around the loop; pair both sides for trees/lamps/signs
            s_p = (idx + 0.45) * total_length / count
            st_p = station_at(s_p)
            if prop_id == "spectator_stand":
                # place near start/finish on both sides
                side = -1.0 if idx % 2 == 0 else 1.0
                s_p = (total_length - 28.0) if idx == 0 else 38.0
                d = side * (st_p["road_width"] * 0.5 + hw + lateral)
                rot = 0.0 if side < 0 else math.pi
                add_instance(f"{prop_id}_{idx:02d}", prop_id, s_p, d, rot, 1.0)
            else:
                side = -1.0 if idx % 2 == 0 else 1.0
                d = side * (st_p["road_width"] * 0.5 + hw + lateral * (0.75 + 0.35 * ((idx * 3) % 4) / 3.0))
                scale = s_min + (s_max - s_min) * (((idx * 7) % 11) / 10.0)
                rot = 0.37 * idx + 0.6 * side
                add_instance(f"{prop_id}_{idx:02d}", prop_id, s_p, d, rot, round(scale, 2))

    gray.save_blend(path)





