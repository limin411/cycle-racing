#!/usr/bin/env python3
"""Formal vehicle + rider generator (road bike / mountain bike) for cycle-racing.

Everything is procedural: a parametric bike layout, a lofted rider skinned to a
19-bone armature with blended joints, and six NLA clips solved with inverse
kinematics so the feet stay on the pedals and the hands stay on the handlebar.

Coordinate conventions (Blender, Z up): the bike faces ``-Y``, ``+X`` is the
rider's left, the drivetrain sits on the rider's right (``-X``).  The crank
arm on the left points up (``+Z``) in the rest pose; at runtime the client
rotates the ``Crankset`` node about ``+X`` by ``2*pi * clipTime / clipDuration``,
which is exactly the angle used by the pedal solver below.
"""

from __future__ import annotations

import math
from pathlib import Path

import bpy
from mathutils import Matrix, Vector

import create_graybox_samples as gray
from lowpoly import Geo

FPS = 30

# ---------------------------------------------------------------------------
# Shared rider proportions (metres, armature-local)
# ---------------------------------------------------------------------------

THIGH = 0.43
SHIN = 0.43
UPPER_ARM = 0.31
FOREARM = 0.29
HAND = 0.09
FOOT = 0.17
TORSO = 0.50
FOOT_BALL = 0.7  # fraction of the foot bone where the pedal sits
PEDAL_LATERAL = 0.11
PEDAL_HALF_THICKNESS = 0.02
SOLE_DROP = 0.035  # bone line height above the sole bottom
CRANK_ARM = 0.17
NEUTRAL_CRANK_ANGLE = math.pi * 0.5

TEAM = "MAT_TeamColor"
PAL = "MAT_Palette"

VEHICLE_SPECS = [
    {
        "id": "road_bike",
        "display": "追风公路车",
        "style": "road",
        "wheel_radius": 0.34,
        "tire_half_width": 0.021,
        "rear_axle": (0.0, 0.56, 0.34),
        "front_axle": (0.0, -0.54, 0.34),
        "bb": (0.0, 0.08, 0.29),
        "seat_cluster": (0.0, 0.215, 0.80),
        "saddle": (0.25, 0.955),
        "head_top": (0.0, -0.365, 0.905),
        "head_bottom": (0.0, -0.405, 0.745),
        "fork_origin": (0.0, -0.41, 0.73),
        "bar_clamp": (0.0, -0.465, 0.94),
        "grip": (0.21, -0.555, 0.975),
        "grip_tuck": (0.21, -0.575, 0.815),
        "hip": (0.0, 0.245, 1.03),
        "lean": 48.0,
        "lean_sprint": 62.0,
        "lean_tuck": 72.0,
        "shoulder_half_width": 0.185,
        "arm_pole": (0.55, 0.35, -0.45),
    },
    {
        "id": "mountain_bike",
        "display": "山野山地车",
        "style": "mountain",
        "wheel_radius": 0.36,
        "tire_half_width": 0.033,
        "rear_axle": (0.0, 0.57, 0.36),
        "front_axle": (0.0, -0.55, 0.36),
        "bb": (0.0, 0.09, 0.31),
        "seat_cluster": (0.0, 0.20, 0.76),
        "saddle": (0.24, 0.93),
        "head_top": (0.0, -0.34, 0.99),
        "head_bottom": (0.0, -0.42, 0.81),
        "fork_origin": (0.0, -0.425, 0.795),
        "bar_clamp": (0.0, -0.47, 1.03),
        "grip": (0.31, -0.47, 1.05),
        "grip_tuck": (0.31, -0.47, 1.05),
        "hip": (0.0, 0.235, 1.005),
        "lean": 42.0,
        "lean_sprint": 55.0,
        "lean_tuck": 62.0,
        "shoulder_half_width": 0.19,
        "arm_pole": (0.85, 0.25, -0.35),
    },
]


# ---------------------------------------------------------------------------
# Small math helpers
# ---------------------------------------------------------------------------


def rot_x(angle: float) -> Matrix:
    return Matrix.Rotation(angle, 4, "X")


def rot_y(angle: float) -> Matrix:
    return Matrix.Rotation(angle, 4, "Y")


def rot_z(angle: float) -> Matrix:
    return Matrix.Rotation(angle, 4, "Z")


def axis_rotation(axis: Vector, angle: float) -> Matrix:
    return Matrix.Rotation(angle, 4, axis.normalized())


def two_bone_ik(root: Vector, target: Vector, l1: float, l2: float, pole) -> tuple[Vector, Vector]:
    """Return (middle joint, reachable end) for a two-bone chain."""
    d = target - root
    dist = d.length
    direction = d / dist if dist > 1e-9 else Vector((0.0, 0.0, -1.0))
    clamped = max(abs(l1 - l2) + 1e-4, min((l1 + l2) * 0.999, dist))
    a = (l1 * l1 - l2 * l2 + clamped * clamped) / (2.0 * clamped)
    h = math.sqrt(max(l1 * l1 - a * a, 0.0))
    p = Vector(pole)
    perp = p - direction * p.dot(direction)
    if perp.length < 1e-6:
        perp = Vector((0.0, -1.0, 0.0)) + direction * direction.y
    perp.normalize()
    return root + direction * a + perp * h, root + direction * clamped


def lerp(a: float, b: float, t: float) -> float:
    return a + (b - a) * t


def lerp_vec(a: Vector, b: Vector, t: float) -> Vector:
    return a + (b - a) * t


def smooth(t: float) -> float:
    t = max(0.0, min(1.0, t))
    return t * t * (3.0 - 2.0 * t)


# ---------------------------------------------------------------------------
# Layout: world-space bike geometry + rider joints
# ---------------------------------------------------------------------------


def pedal_position(bb: Vector, side: str, angle: float) -> Vector:
    """World position of the pedal centre for a crank angle (left arm starts up)."""
    sign = 1.0 if side == "left" else -1.0
    local = Vector((sign * PEDAL_LATERAL, 0.0, sign * CRANK_ARM))
    return bb + (rot_x(angle) @ local)


def foot_pitch(angle: float, side: str) -> float:
    """Toe-down pitch (radians) through the pedal stroke."""
    phase = angle if side == "left" else angle + math.pi
    return math.radians(11.0 - 7.0 * math.sin(phase))


def foot_direction(pitch: float) -> Vector:
    return Vector((0.0, -math.cos(pitch), -math.sin(pitch)))


def ankle_target(bb: Vector, side: str, angle: float) -> tuple[Vector, Vector]:
    """Ankle position + foot direction so the ball of the foot sits on the pedal."""
    pitch = foot_pitch(angle, side)
    direction = foot_direction(pitch)
    pedal = pedal_position(bb, side, angle)
    up = Vector((0.0, 0.0, 1.0))
    ankle = pedal - direction * (FOOT * FOOT_BALL) + up * (PEDAL_HALF_THICKNESS + SOLE_DROP)
    return ankle, direction


def torso_dir(lean_deg: float) -> Vector:
    lean = math.radians(lean_deg)
    return Vector((0.0, -math.sin(lean), math.cos(lean)))


def compute_layout(spec: dict) -> dict:
    hip = Vector(spec["hip"])
    bb = Vector(spec["bb"])
    lean = torso_dir(spec["lean"])
    shoulder_hw = spec["shoulder_half_width"]
    layout: dict = {
        "spec": spec,
        "hip": hip,
        "bb": bb,
        "rear_axle": Vector(spec["rear_axle"]),
        "front_axle": Vector(spec["front_axle"]),
        "seat_cluster": Vector(spec["seat_cluster"]),
        "head_top": Vector(spec["head_top"]),
        "head_bottom": Vector(spec["head_bottom"]),
        "fork_origin": Vector(spec["fork_origin"]),
        "bar_clamp": Vector(spec["bar_clamp"]),
        "saddle": Vector((0.0, spec["saddle"][0], spec["saddle"][1])),
        "grip": {
            "left": Vector((spec["grip"][0], spec["grip"][1], spec["grip"][2])),
            "right": Vector((-spec["grip"][0], spec["grip"][1], spec["grip"][2])),
        },
        "grip_tuck": {
            "left": Vector((spec["grip_tuck"][0], spec["grip_tuck"][1], spec["grip_tuck"][2])),
            "right": Vector((-spec["grip_tuck"][0], spec["grip_tuck"][1], spec["grip_tuck"][2])),
        },
        "arm_pole": Vector(spec["arm_pole"]),
        "lean": lean,
    }

    def local(point: Vector) -> Vector:
        return point - hip

    # --- torso chain (armature-local) ---
    neck_base = lean * 0.46
    neck_top = neck_base + Vector((0.0, -0.045, 0.06))
    head_top = neck_top + Vector((0.0, -0.05, 0.20))
    layout["neck_base"] = neck_base
    layout["neck_top"] = neck_top
    layout["head_top"] = head_top
    layout["head_center"] = neck_top + Vector((0.0, -0.035, 0.105))

    # --- arms at rest (neutral riding pose) ---
    for side, sign in (("left", 1.0), ("right", -1.0)):
        shoulder = lean * 0.46 + Vector((sign * shoulder_hw, 0.0, -0.01))
        grip = layout["grip"][side] - hip  # armature-local
        wrist = grip + Vector((0.0, 0.05, 0.025))
        pole = Vector((sign * spec["arm_pole"][0], spec["arm_pole"][1], spec["arm_pole"][2]))
        elbow, wrist = two_bone_ik(shoulder, wrist, UPPER_ARM, FOREARM, pole)
        hand_dir = (grip - wrist).normalized()
        layout[f"shoulder_{side}"] = shoulder
        layout[f"elbow_{side}"] = elbow
        layout[f"wrist_{side}"] = wrist
        layout[f"hand_dir_{side}"] = hand_dir

    # --- legs at rest (neutral crank angle) ---
    for side, sign in (("left", 1.0), ("right", -1.0)):
        hip_joint = Vector((sign * 0.095, 0.0, -0.03))
        ankle_w, foot_dir = ankle_target(bb, side, NEUTRAL_CRANK_ANGLE)
        ankle = local(ankle_w)
        knee, ankle = two_bone_ik(hip_joint, ankle, THIGH, SHIN, Vector((0.0, -1.0, 0.25)))
        layout[f"hip_joint_{side}"] = hip_joint
        layout[f"knee_{side}"] = knee
        layout[f"ankle_{side}"] = ankle
        layout[f"foot_dir_{side}"] = foot_dir

    # --- bone table (armature-local head/tail, parent, deform) ---
    bones = [
        ("Pelvis", Vector((0.0, 0.0, 0.0)), lean * 0.10, None, True),
        ("Spine", lean * 0.10, lean * 0.26, "Pelvis", True),
        ("Chest", lean * 0.26, lean * 0.46, "Spine", True),
        ("Neck", neck_base, neck_top, "Chest", True),
        ("Head", neck_top, head_top, "Neck", True),
    ]
    for side, sign in (("L", 1.0), ("R", -1.0)):
        key = "left" if sign > 0 else "right"
        shoulder = layout[f"shoulder_{key}"]
        elbow = layout[f"elbow_{key}"]
        wrist = layout[f"wrist_{key}"]
        hand_dir = layout[f"hand_dir_{key}"]
        bones += [
            (f"Clavicle_{side}", lean * 0.42 + Vector((sign * 0.05, 0.0, 0.0)), shoulder, "Chest", True),
            (f"UpperArm_{side}", shoulder, elbow, f"Clavicle_{side}", True),
            (f"Forearm_{side}", elbow, wrist, f"UpperArm_{side}", True),
            (f"Hand_{side}", wrist, wrist + hand_dir * HAND, f"Forearm_{side}", True),
        ]
    for side, sign in (("L", 1.0), ("R", -1.0)):
        key = "left" if sign > 0 else "right"
        hip_joint = layout[f"hip_joint_{key}"]
        knee = layout[f"knee_{key}"]
        ankle = layout[f"ankle_{key}"]
        foot_dir = layout[f"foot_dir_{key}"]
        bones += [
            (f"Thigh_{side}", hip_joint, knee, "Pelvis", True),
            (f"Shin_{side}", knee, ankle, f"Thigh_{side}", True),
            (f"Foot_{side}", ankle, ankle + foot_dir * FOOT, f"Shin_{side}", True),
        ]
    bones.append(("CTRL_Test", Vector((0.0, 0.36, 0.10)), Vector((0.0, 0.46, 0.34)), None, False))
    layout["bones"] = bones
    return layout


# ---------------------------------------------------------------------------
# Bike geometry
# ---------------------------------------------------------------------------


def _tube(g: Geo, p0, p1, r0, r1=None, color=None, material=PAL, segments=8, up_hint=(0.0, 0.0, 1.0)):
    g.tube(
        [p0, p1],
        [r0, r0 if r1 is None else r1],
        segments=segments,
        material=material,
        color=color,
        up_hint=up_hint,
    )


def build_wheel(layout: dict) -> Geo:
    spec = layout["spec"]
    style = spec["style"]
    radius = spec["wheel_radius"]
    half_w = spec["tire_half_width"]
    g = Geo()
    if style == "road":
        minor = 0.016
        g.torus((0, 0, 0), (1, 0, 0), radius - minor, minor, 28, 6, PAL, "bike_rubber", minor_y_scale=half_w / minor)
        # deep-section aero rim + brake track
        rim_outer = radius - 2.0 * minor + 0.006
        rim_inner = radius * 0.74
        g.ring((0, 0, 0), (1, 0, 0), rim_inner, rim_outer, 0.011, 28, PAL, "metal_dark_steel")
        g.ring((0, 0, 0), (1, 0, 0), rim_inner, rim_inner + 0.014, 0.0125, 28, PAL, "line_white")
        spoke_count = 20
        hub_flange = 0.024
        hub_len = 0.085
        rotor = (0.062, 0.082)
    else:
        minor = 0.026
        knob = 0.011
        g.torus((0, 0, 0), (1, 0, 0), radius - knob - minor, minor, 24, 6, PAL, "bike_rubber", minor_y_scale=half_w / minor)
        # knobby tread: 24 blocks per row keep the wheel symmetric in Y and Z
        for k in range(24):
            ang = 2.0 * math.pi * k / 24.0
            radial = Vector((0.0, math.cos(ang), math.sin(ang)))
            tangent = Vector((0.0, -math.sin(ang), math.cos(ang)))
            for sx in (-1.0, 1.0):
                centre = radial * (radius - knob * 0.5) + Vector((sx * half_w * 0.52, 0.0, 0.0))
                g.oriented_box(centre, (Vector((1, 0, 0)), radial, tangent), (half_w * 0.36, knob * 0.5, 0.016), PAL, "rubber_black")
        g.ring((0, 0, 0), (1, 0, 0), radius * 0.66, radius * 0.83, 0.016, 24, PAL, "metal_dark_steel")
        g.ring((0, 0, 0), (1, 0, 0), radius * 0.66, radius * 0.70, 0.0175, 24, PAL, "team_sun_yellow")
        spoke_count = 16
        hub_flange = 0.03
        hub_len = 0.10
        rotor = (0.075, 0.10)
    # hub + flanges
    g.disc((0, 0, 0), (1, 0, 0), 0.016, hub_len, 10, PAL, "metal_dark_steel")
    for sx in (-1.0, 1.0):
        g.disc((sx * hub_flange, 0, 0), (1, 0, 0), 0.03, 0.008, 12, PAL, "metal_steel")
    # spokes alternate between the two flanges
    rim_r = radius * (0.76 if style == "road" else 0.69)
    for k in range(spoke_count):
        ang = 2.0 * math.pi * k / spoke_count
        radial = Vector((0.0, math.cos(ang), math.sin(ang)))
        sx = 1.0 if k % 2 == 0 else -1.0
        twist = 0.16 if k % 4 < 2 else -0.16
        hub_pt = Vector((sx * hub_flange, 0.0, 0.0)) + radial * 0.027
        rim_pt = radial * rim_r
        hub_pt = Matrix.Rotation(twist, 3, "X") @ hub_pt
        g.tube([hub_pt, rim_pt], 0.0035, segments=3, material=PAL, color="metal_steel")
    # disc brake rotor on the non-drive side (+X)
    g.ring((0.052, 0, 0), (1, 0, 0), rotor[0], rotor[1], 0.0025, 16, PAL, "metal_steel")
    # valve stem
    g.tube([Vector((0.0, 0.0, rim_r - 0.005)), Vector((0.0, 0.0, rim_r - 0.04))], 0.004, segments=4, material=PAL, color="rubber_black")
    # cassette on the drive side (-X) for the rear wheel is added by the caller
    return g


def build_wheel_with_cassette(layout: dict) -> Geo:
    g = build_wheel(layout)
    style = layout["spec"]["style"]
    base = 0.058 if style == "road" else 0.07
    for i in range(5):
        r = base - i * 0.008
        g.disc((-0.034 - i * 0.005, 0, 0), (1, 0, 0), r, 0.004, 12, PAL, "metal_dark_steel" if i % 2 else "metal_steel")
    return g


def build_frame(layout: dict) -> Geo:
    spec = layout["spec"]
    style = spec["style"]
    bb = layout["bb"]
    sc = layout["seat_cluster"]
    ht = layout["head_top"]
    hb = layout["head_bottom"]
    ra = layout["rear_axle"]
    saddle = layout["saddle"]
    g = Geo()

    if style == "road":
        _tube(g, sc + Vector((0, 0, 0.01)), ht + Vector((0, 0.01, -0.03)), 0.019, 0.017, material=TEAM)
        _tube(g, sc, bb, 0.019, 0.021, material=TEAM)
        _tube(g, hb + Vector((0, 0.01, 0.02)), bb, 0.024, 0.022, material=TEAM)
        _tube(g, ht, hb, 0.026, 0.027, material=TEAM)
        stay_r = 0.010
        chain_r = 0.012
        dropout_x = 0.066
    else:
        _tube(g, sc + Vector((0, 0, 0.01)), ht + Vector((0, 0.02, -0.05)), 0.022, 0.020, material=TEAM)
        _tube(g, sc, bb, 0.022, 0.024, material=TEAM)
        _tube(g, hb + Vector((0, 0.015, 0.03)), bb, 0.028, 0.026, material=TEAM)
        _tube(g, ht, hb, 0.030, 0.032, material=TEAM)
        stay_r = 0.012
        chain_r = 0.014
        dropout_x = 0.074
        # head-tube gusset + top-tube brace
        _tube(g, ht + Vector((0, 0.06, -0.02)), hb + Vector((0, 0.03, 0.05)), 0.012, material=TEAM)

    # bottom bracket shell
    g.disc(bb, (1, 0, 0), 0.03, 0.086, 12, PAL, "metal_dark_steel")
    # seat clamp + seat post
    g.disc(sc + Vector((0, 0.004, 0.012)), (0, 0.26, 0.97), 0.026, 0.03, 10, PAL, "metal_steel")
    post_top = saddle + Vector((0.0, 0.0, -0.03))
    _tube(g, sc, post_top, 0.0145, 0.0145, color="metal_dark_steel")
    # saddle: lofted shell with a narrow nose pointing forward (-Y)
    saddle_path = [
        saddle + Vector((0.0, 0.13, -0.012)),
        saddle + Vector((0.0, 0.07, -0.004)),
        saddle + Vector((0.0, 0.0, -0.006)),
        saddle + Vector((0.0, -0.07, -0.01)),
        saddle + Vector((0.0, -0.135, -0.016)),
    ]
    widths = [(0.058, 0.014), (0.074, 0.02), (0.062, 0.019), (0.036, 0.017), (0.02, 0.013)]
    g.tube(saddle_path, widths, segments=10, material=PAL, color="rubber_black", up_hint=(1.0, 0.0, 0.0))
    for sx in (-1.0, 1.0):
        _tube(g, saddle + Vector((sx * 0.03, 0.08, -0.035)), saddle + Vector((sx * 0.015, -0.08, -0.035)), 0.005, color="metal_steel", segments=4)

    # rear triangle
    for sx in (-1.0, 1.0):
        _tube(g, bb + Vector((sx * 0.034, 0, 0)), ra + Vector((sx * dropout_x, 0, 0)), chain_r, chain_r * 0.8, material=TEAM)
        _tube(g, sc + Vector((sx * 0.022, 0, -0.03)), ra + Vector((sx * dropout_x, 0, 0)), stay_r, stay_r * 0.8, material=TEAM)
        g.box(ra + Vector((sx * dropout_x, 0, 0)), (0.008, 0.022, 0.022), PAL, "metal_dark_steel")
    # seat-stay bridge + rear brake caliper
    bridge = (sc + ra) * 0.5 + Vector((0, 0, 0.02))
    _tube(g, bridge + Vector((-0.04, 0, 0)), bridge + Vector((0.04, 0, 0)), 0.008, color="metal_dark_steel", segments=6)
    g.box(bridge + Vector((0.0, 0.0, -0.01)), (0.022, 0.02, 0.03), PAL, "metal_steel")

    # drivetrain (rider's right = -X): rear derailleur + chain
    rd = ra + Vector((-0.058, 0.02, -0.075))
    g.box(rd, (0.012, 0.02, 0.03), PAL, "metal_dark_steel")
    g.box(rd + Vector((0.0, -0.012, -0.055)), (0.01, 0.014, 0.04), PAL, "metal_steel")
    for offset in (-0.02, -0.085):
        g.disc(rd + Vector((0.0, -0.012, offset)), (1, 0, 0), 0.02, 0.008, 8, PAL, "rubber_black")
    ring_r = 0.098 if style == "road" else 0.088
    cassette_r = 0.05 if style == "road" else 0.058
    chain_x = -0.05
    chain_pts = []
    for k in range(7):  # chainring: bottom -> front -> top
        ang = math.radians(270.0 - 180.0 * k / 6.0)
        chain_pts.append(Vector((chain_x, bb.y + math.cos(ang) * ring_r, bb.z + math.sin(ang) * ring_r)))
    for k in range(5):  # top run, then cassette: top -> back -> bottom
        ang = math.radians(90.0 - 180.0 * k / 4.0)
        chain_pts.append(Vector((chain_x, ra.y + math.cos(ang) * cassette_r, ra.z + math.sin(ang) * cassette_r)))
    chain_pts.append(Vector((chain_x, rd.y - 0.012, rd.z - 0.02)))
    chain_pts.append(Vector((chain_x, rd.y - 0.012, rd.z - 0.085)))
    g.polyline(chain_pts, 0.0055, PAL, "metal_dark_steel", segments=4, closed=True)

    # bottle + cage on the down tube
    dt_dir = (bb - hb).normalized()
    bottle_c = hb + dt_dir * 0.26 + Vector((0.0, 0.0, 0.045))
    bottle_axis = Vector((0.0, dt_dir.y, dt_dir.z)).normalized()
    g.disc(bottle_c, bottle_axis, 0.034, 0.17, 10, PAL, "team_mint_green" if style == "road" else "team_sky")
    g.disc(bottle_c + bottle_axis * 0.1, bottle_axis, 0.02, 0.035, 8, PAL, "line_white")
    g.disc(bottle_c - bottle_axis * 0.07, bottle_axis, 0.036, 0.02, 10, PAL, "rubber_black")
    if style == "mountain":
        # frame bag under the top tube
        bag_c = (sc + ht) * 0.5 + Vector((0.0, 0.0, -0.075))
        bag_dir = (ht - sc).normalized()
        bag_up = Vector((1.0, 0.0, 0.0)).cross(bag_dir)
        g.oriented_box(bag_c, (Vector((1, 0, 0)), bag_dir, bag_up), (0.05, 0.13, 0.05), PAL, "bike_olive")
        g.oriented_box(bag_c - bag_up * 0.055, (Vector((1, 0, 0)), bag_dir, bag_up), (0.052, 0.03, 0.012), PAL, "team_sun_yellow")
    return g


def build_fork(layout: dict) -> Geo:
    """Fork + cockpit in Fork_Handlebar-local space (origin on the steering axis)."""
    spec = layout["spec"]
    style = spec["style"]
    origin = layout["fork_origin"]
    axle = layout["front_axle"] - origin
    clamp = layout["bar_clamp"] - origin
    grip = layout["grip"]["left"] - origin
    grip_tuck = layout["grip_tuck"]["left"] - origin
    g = Geo()

    def local(p: Vector) -> Vector:
        return p - origin

    if style == "road":
        crown_z = 0.02
        for sx in (-1.0, 1.0):
            _tube(g, Vector((sx * 0.05, 0.0, crown_z)), Vector((sx * 0.05, axle.y, axle.z)), 0.013, 0.008, material=TEAM)
        g.tube([Vector((-0.062, -0.005, crown_z)), Vector((0.062, -0.005, crown_z))], 0.017, segments=8, material=TEAM)
        steerer_top = local(layout["head_top"]) + Vector((0.0, 0.0, 0.035))
        _tube(g, Vector((0, 0, crown_z)), steerer_top, 0.016, color="metal_dark_steel")
        # spacers + stem
        g.disc(local(layout["head_top"]) + Vector((0, 0, 0.012)), (0, 0, 1), 0.02, 0.024, 10, PAL, "rubber_black")
        _tube(g, steerer_top + Vector((0, 0.01, -0.01)), clamp, 0.017, 0.016, color="metal_dark_steel")
        g.box(clamp, (0.03, 0.022, 0.022), PAL, "metal_dark_steel")
        # drop bar: tops -> ramps -> hoods -> drops, as one swept tube per side
        bar_r = 0.0125
        centre = clamp
        for sx in (-1.0, 1.0):
            pts = [
                centre,
                centre + Vector((sx * 0.19, 0.0, 0.0)),
                Vector((sx * 0.205, grip.y + 0.05, grip.z - 0.02)),
                Vector((sx * 0.21, grip.y - 0.01, grip.z - 0.035)),
                Vector((sx * 0.21, grip_tuck.y - 0.035, grip_tuck.z + 0.04)),
                Vector((sx * 0.21, grip_tuck.y - 0.02, grip_tuck.z - 0.02)),
                Vector((sx * 0.21, grip_tuck.y + 0.06, grip_tuck.z - 0.035)),
            ]
            g.tube(pts, bar_r, segments=8, material=PAL, color="metal_dark_steel")
            # bar tape on the drops + hood body + brake lever
            g.tube(pts[3:], bar_r + 0.003, segments=8, material=PAL, color="rubber_black")
            hood = Vector((sx * 0.21, grip.y - 0.015, grip.z + 0.005))
            g.ellipsoid(hood, (0.02, 0.045, 0.026), 8, 5, PAL, "rubber_black", axis=(0, -1, 0.35), hint=(1, 0, 0))
            lever_top = hood + Vector((0.0, -0.03, -0.02))
            lever_bottom = Vector((sx * 0.21, grip_tuck.y - 0.045, grip_tuck.z + 0.01))
            g.tube([lever_top, lerp_vec(lever_top, lever_bottom, 0.5) + Vector((0, -0.012, 0)), lever_bottom], 0.006, segments=4, material=PAL, color="metal_steel")
        # front brake caliper
        g.box(Vector((0.0, axle.y * 0.25 - 0.02, axle.z * 0.25 + 0.03)), (0.02, 0.02, 0.028), PAL, "metal_steel")
    else:
        crown_z = 0.01
        # suspension fork: crown, stanchions, lowers with arch
        g.tube([Vector((-0.075, 0.0, crown_z)), Vector((0.075, 0.0, crown_z))], 0.02, segments=8, material=TEAM)
        for sx in (-1.0, 1.0):
            top = Vector((sx * 0.068, 0.0, crown_z))
            mid = lerp_vec(top, Vector((sx * 0.068, axle.y, axle.z)), 0.45)
            _tube(g, top, mid, 0.014, color="metal_steel")
            _tube(g, mid, Vector((sx * 0.068, axle.y, axle.z)), 0.021, 0.019, color="metal_dark_steel")
            g.box(Vector((sx * 0.068, axle.y, axle.z)), (0.012, 0.02, 0.02), PAL, "metal_dark_steel")
        arch = lerp_vec(Vector((0.0, 0.0, crown_z)), axle, 0.47)
        g.tube([Vector((-0.068, arch.y, arch.z)), Vector((0.0, arch.y - 0.03, arch.z + 0.02)), Vector((0.068, arch.y, arch.z))], 0.012, segments=6, material=PAL, color="metal_dark_steel")
        steerer_top = local(layout["head_top"]) + Vector((0.0, 0.0, 0.04))
        _tube(g, Vector((0, 0, crown_z)), steerer_top, 0.018, color="metal_dark_steel")
        g.disc(local(layout["head_top"]) + Vector((0, 0, 0.014)), (0, 0, 1), 0.022, 0.028, 10, PAL, "rubber_black")
        _tube(g, steerer_top + Vector((0, 0.01, -0.01)), clamp, 0.019, 0.017, color="metal_dark_steel")
        g.box(clamp, (0.035, 0.024, 0.024), PAL, "metal_steel")
        # wide flat bar with rise, grips and brake levers
        half = abs(grip.x)
        for sx in (-1.0, 1.0):
            pts = [
                clamp,
                Vector((sx * 0.11, clamp.y + 0.012, clamp.z + 0.012)),
                Vector((sx * (half - 0.07), grip.y, grip.z - 0.005)),
                Vector((sx * (half + 0.02), grip.y + 0.006, grip.z)),
            ]
            g.tube(pts, 0.013, segments=8, material=PAL, color="metal_dark_steel")
            g.tube([Vector((sx * (half - 0.06), grip.y, grip.z - 0.004)), Vector((sx * (half + 0.022), grip.y + 0.006, grip.z))], 0.0175, segments=8, material=PAL, color="rubber_black")
            g.disc(Vector((sx * (half + 0.024), grip.y + 0.006, grip.z)), (1, 0, 0), 0.019, 0.006, 8, PAL, "team_sun_yellow")
            lever_a = Vector((sx * (half - 0.075), grip.y - 0.012, grip.z - 0.012))
            lever_b = Vector((sx * (half - 0.02), grip.y - 0.05, grip.z - 0.03))
            g.tube([lever_a, lever_b], [0.008, 0.005], segments=4, material=PAL, color="metal_steel")
        g.box(Vector((0.0, axle.y * 0.3 - 0.03, axle.z * 0.3 + 0.05)), (0.022, 0.02, 0.03), PAL, "metal_steel")
    return g


def build_crankset(layout: dict) -> Geo:
    """Chainring + crank arms + pedals in Crankset-local space (origin at the BB)."""
    spec = layout["spec"]
    style = spec["style"]
    g = Geo()
    ring_r = 0.098 if style == "road" else 0.088
    drive_x = -0.05
    # chainring with spider arms (drive side = rider's right = -X)
    g.ring((drive_x, 0, 0), (1, 0, 0), ring_r * 0.72, ring_r, 0.004, 24, PAL, "metal_steel")
    g.ring((drive_x, 0, 0), (1, 0, 0), ring_r * 0.9, ring_r * 1.03, 0.003, 24, PAL, "metal_dark_steel")
    for k in range(5):
        ang = 2.0 * math.pi * k / 5.0
        radial = Vector((0.0, math.cos(ang), math.sin(ang)))
        _tube(g, Vector((drive_x, 0, 0)) + radial * 0.02, Vector((drive_x, 0, 0)) + radial * (ring_r * 0.75), 0.009, 0.007, color="metal_dark_steel", segments=4)
    g.disc((0, 0, 0), (1, 0, 0), 0.022, 0.15, 10, PAL, "metal_dark_steel")
    for sign in (1.0, -1.0):
        arm_x = sign * 0.075
        tip = Vector((arm_x, 0.0, sign * CRANK_ARM))
        g.tube([Vector((arm_x, 0.0, 0.0)), tip], [(0.012, 0.02), (0.01, 0.015)], segments=8, material=PAL, color="metal_dark_steel", up_hint=(1, 0, 0))
        # pedal: spindle + platform (outermost shell on each side = pedal centre)
        pedal_x = sign * PEDAL_LATERAL
        g.tube([tip, Vector((pedal_x, 0.0, sign * CRANK_ARM))], 0.008, segments=6, material=PAL, color="metal_steel")
        g.box(Vector((pedal_x, 0.0, sign * CRANK_ARM)), (0.05, 0.045, PEDAL_HALF_THICKNESS), PAL, "rubber_black")
        for sy in (-1.0, 1.0):
            g.box(Vector((pedal_x, sy * 0.045, sign * CRANK_ARM)), (0.04, 0.004, 0.012), PAL, "team_sun_yellow")
    return g


# ---------------------------------------------------------------------------
# Rider mesh (armature-local, blended joints)
# ---------------------------------------------------------------------------


def build_rider(layout: dict) -> Geo:
    g = Geo()
    g.group("Pelvis")
    lean = layout["lean"]

    def ring_at(t: float, offset: Vector | None = None) -> Vector:
        return lean * t + (offset or Vector((0.0, 0.0, 0.0)))

    # --- hips / shorts ---
    g.tube(
        [ring_at(-0.05), ring_at(0.02), ring_at(0.10)],
        [(0.10, 0.085), (0.135, 0.10), (0.128, 0.094)],
        segments=12,
        material=PAL,
        color="asphalt_dark",
        up_hint=(1.0, 0.0, 0.0),
        weights=[{"Pelvis": 1.0}, {"Pelvis": 1.0}, {"Pelvis": 0.5, "Spine": 0.5}],
    )
    # --- torso / jersey ---
    g.tube(
        [ring_at(0.10), ring_at(0.20), ring_at(0.30), ring_at(0.40), ring_at(0.46), ring_at(0.505)],
        [(0.128, 0.094), (0.118, 0.088), (0.132, 0.096), (0.150, 0.10), (0.150, 0.092), (0.095, 0.07)],
        segments=12,
        material=TEAM,
        up_hint=(1.0, 0.0, 0.0),
        weights=[
            {"Pelvis": 0.5, "Spine": 0.5},
            {"Spine": 1.0},
            {"Spine": 0.5, "Chest": 0.5},
            {"Chest": 1.0},
            {"Chest": 1.0},
            {"Chest": 1.0},
        ],
    )
    # chest stripe + collar + back pockets
    g.tube(
        [ring_at(0.335), ring_at(0.375)],
        [(0.142, 0.103), (0.149, 0.104)],
        segments=12,
        material=PAL,
        color="line_white",
        up_hint=(1.0, 0.0, 0.0),
        weights=[{"Chest": 0.7, "Spine": 0.3}, {"Chest": 1.0}],
    )
    g.tube(
        [ring_at(0.485), ring_at(0.515)],
        [(0.105, 0.078), (0.07, 0.06)],
        segments=12,
        material=PAL,
        color="line_white",
        up_hint=(1.0, 0.0, 0.0),
        weights=[{"Chest": 1.0}, {"Chest": 0.6, "Neck": 0.4}],
    )
    back = lean.cross(Vector((1.0, 0.0, 0.0))).normalized()  # points to the rider's back
    g.blend({"Spine": 0.6, "Pelvis": 0.4})
    for sx in (-0.06, 0.0, 0.06):
        pocket = ring_at(0.16, offset=back * 0.088 + Vector((sx, 0.0, 0.0)))
        g.oriented_box(pocket, (Vector((1, 0, 0)), back, lean), (0.026, 0.012, 0.045), PAL, "asphalt_dark")
    g.group("Spine")

    # --- neck + head ---
    neck_base = layout["neck_base"]
    neck_top = layout["neck_top"]
    g.tube([neck_base + lean * 0.02, neck_top], [0.05, 0.043], segments=10, material=PAL, color="skin_light", weights=[{"Chest": 0.5, "Neck": 0.5}, {"Neck": 0.5, "Head": 0.5}])
    head_c = layout["head_center"]
    g.group("Head")
    g.ellipsoid(head_c, (0.098, 0.108, 0.118), 12, 8, PAL, "skin_light", axis=(0, 0, 1), hint=(1, 0, 0))
    # helmet shell (upper band) + tucked aero tail + vents + visor
    helmet_c = head_c + Vector((0.0, 0.016, 0.024))
    hx, hy, hz = 0.114, 0.142, 0.120
    g.ellipsoid(helmet_c, (hx, hy, hz), 14, 5, TEAM, axis=(0, 0, 1), hint=(1, 0, 0), v_start=0.06, v_end=0.5)
    g.ellipsoid(helmet_c + Vector((0.0, 0.10, -0.012)), (0.07, 0.09, 0.045), 10, 6, TEAM, axis=(0, 0.2, 1), hint=(1, 0, 0))
    for sx in (-0.05, 0.0, 0.05):
        y = -0.02
        z = hz * math.sqrt(max(1.0 - (sx / hx) ** 2 - (y / hy) ** 2, 0.0))
        g.ellipsoid(helmet_c + Vector((sx, y, z - 0.003)), (0.012, 0.055, 0.008), 8, 4, PAL, "rubber_black")
    g.ellipsoid(head_c + Vector((0.0, -0.098, 0.03)), (0.085, 0.03, 0.032), 10, 4, PAL, "rubber_black", axis=(0, 0, 1), hint=(1, 0, 0))
    # sunglasses + nose + ears
    g.ellipsoid(head_c + Vector((0.0, -0.094, 0.012)), (0.08, 0.028, 0.026), 10, 4, PAL, "rubber_black", axis=(0, 0, 1), hint=(1, 0, 0))
    g.ellipsoid(head_c + Vector((0.0, -0.108, -0.022)), (0.016, 0.022, 0.022), 6, 4, PAL, "skin_light")
    for sx in (-1.0, 1.0):
        g.ellipsoid(head_c + Vector((sx * 0.098, 0.01, -0.005)), (0.014, 0.024, 0.03), 6, 4, PAL, "skin_light")

    # --- arms ---
    for side, sign in (("L", 1.0), ("R", -1.0)):
        key = "left" if sign > 0 else "right"
        shoulder = layout[f"shoulder_{key}"]
        elbow = layout[f"elbow_{key}"]
        wrist = layout[f"wrist_{key}"]
        hand_dir = layout[f"hand_dir_{key}"]
        upper_mid = lerp_vec(shoulder, elbow, 0.55)
        fore_mid = lerp_vec(elbow, wrist, 0.45)
        g.blend({f"UpperArm_{side}": 0.6, f"Clavicle_{side}": 0.4})
        g.ellipsoid(shoulder, (0.062, 0.062, 0.06), 10, 6, TEAM)
        arm_dir = (elbow - shoulder).normalized()
        g.tube(
            [shoulder - arm_dir * 0.03, lerp_vec(shoulder, elbow, 0.28), upper_mid],
            [0.05, 0.054, 0.049],
            segments=10,
            material=TEAM,
            weights=[{f"UpperArm_{side}": 0.6, f"Clavicle_{side}": 0.4}, {f"UpperArm_{side}": 1.0}, {f"UpperArm_{side}": 1.0}],
        )
        g.tube(
            [lerp_vec(shoulder, elbow, 0.5), upper_mid + (elbow - shoulder).normalized() * 0.012],
            [0.051, 0.051],
            segments=10,
            material=PAL,
            color="line_white",
            weights=[{f"UpperArm_{side}": 1.0}, {f"UpperArm_{side}": 1.0}],
        )
        g.tube(
            [upper_mid, elbow, fore_mid, wrist],
            [0.044, 0.041, 0.04, 0.03],
            segments=10,
            material=PAL,
            color="skin_light",
            weights=[
                {f"UpperArm_{side}": 1.0},
                {f"UpperArm_{side}": 0.5, f"Forearm_{side}": 0.5},
                {f"Forearm_{side}": 1.0},
                {f"Forearm_{side}": 0.6, f"Hand_{side}": 0.4},
            ],
        )
        g.tube(
            [lerp_vec(elbow, wrist, 0.72), lerp_vec(elbow, wrist, 0.95)],
            [0.036, 0.033],
            segments=10,
            material=PAL,
            color="line_white",
            weights=[{f"Forearm_{side}": 1.0}, {f"Forearm_{side}": 1.0}],
        )
        # glove
        hand_c = wrist + hand_dir * 0.05
        g.group(f"Hand_{side}")
        g.ellipsoid(hand_c, (0.034, 0.03, 0.05), 8, 5, PAL, "rubber_black", axis=hand_dir, hint=(1, 0, 0))

    # --- legs ---
    for side, sign in (("L", 1.0), ("R", -1.0)):
        key = "left" if sign > 0 else "right"
        hip_joint = layout[f"hip_joint_{key}"]
        knee = layout[f"knee_{key}"]
        ankle = layout[f"ankle_{key}"]
        foot_dir = layout[f"foot_dir_{key}"]
        thigh_dir = (knee - hip_joint).normalized()
        shin_dir = (ankle - knee).normalized()
        shorts_end = hip_joint + thigh_dir * (THIGH * 0.56)
        g.tube(
            [hip_joint + Vector((0.0, 0.0, 0.02)), lerp_vec(hip_joint, knee, 0.3), shorts_end],
            [0.09, 0.086, 0.074],
            segments=10,
            material=PAL,
            color="asphalt_dark",
            weights=[{f"Thigh_{side}": 0.6, "Pelvis": 0.4}, {f"Thigh_{side}": 1.0}, {f"Thigh_{side}": 1.0}],
        )
        g.tube(
            [shorts_end - thigh_dir * 0.012, shorts_end + thigh_dir * 0.012],
            [0.076, 0.076],
            segments=10,
            material=PAL,
            color="team_sun_yellow",
            weights=[{f"Thigh_{side}": 1.0}, {f"Thigh_{side}": 1.0}],
        )
        g.tube(
            [shorts_end, knee, lerp_vec(knee, ankle, 0.35), lerp_vec(knee, ankle, 0.8), ankle],
            [0.07, 0.058, 0.06, 0.044, 0.038],
            segments=10,
            material=PAL,
            color="skin_light",
            weights=[
                {f"Thigh_{side}": 1.0},
                {f"Thigh_{side}": 0.5, f"Shin_{side}": 0.5},
                {f"Shin_{side}": 1.0},
                {f"Shin_{side}": 1.0},
                {f"Shin_{side}": 0.6, f"Foot_{side}": 0.4},
            ],
        )
        # sock
        g.tube(
            [lerp_vec(knee, ankle, 0.74), ankle],
            [0.046, 0.041],
            segments=10,
            material=PAL,
            color="line_white",
            weights=[{f"Shin_{side}": 1.0}, {f"Shin_{side}": 0.6, f"Foot_{side}": 0.4}],
        )
        # shoe: lofted upper + sole
        up = Vector((0.0, 0.0, 1.0))
        sole_n = (up - foot_dir * up.dot(foot_dir)).normalized()
        g.group(f"Foot_{side}")
        sole_down = Vector((1.0, 0.0, 0.0)).cross(foot_dir)
        heel = ankle - foot_dir * 0.055 - sole_n * 0.01
        toe = ankle + foot_dir * (FOOT + 0.012) - sole_n * 0.012
        g.tube(
            [heel, lerp_vec(heel, toe, 0.3), lerp_vec(heel, toe, 0.7), toe],
            [(0.036, 0.036), (0.04, 0.042), (0.042, 0.034), (0.028, 0.02)],
            segments=8,
            material=PAL,
            color="rubber_black",
            up_hint=(1.0, 0.0, 0.0),
        )
        sole_c = lerp_vec(heel, toe, 0.5) - sole_n * (SOLE_DROP + 0.006)
        g.oriented_box(sole_c, (Vector((1, 0, 0)), foot_dir, sole_down), (0.04, (toe - heel).length * 0.5, 0.008), PAL, "line_white")
        g.oriented_box(lerp_vec(heel, toe, 0.55) + sole_n * 0.03, (Vector((1, 0, 0)), foot_dir, sole_down), (0.02, 0.03, 0.008), PAL, "team_sun_yellow")
    return g


# ---------------------------------------------------------------------------
# Pose solver (FK + IK) and clip authoring
# ---------------------------------------------------------------------------


class RiderRig:
    """Solve bone basis transforms so limbs hit their targets every frame."""

    def __init__(self, arm, layout: dict) -> None:
        self.layout = layout
        self.rest = {b.name: b.matrix_local.copy() for b in arm.data.bones}
        self.parent = {b.name: (b.parent.name if b.parent else None) for b in arm.data.bones}
        depth: dict[str, int] = {}
        for bone in arm.data.bones:
            d = 0
            p = bone.parent
            while p is not None:
                d += 1
                p = p.parent
            depth[bone.name] = d
        self.order = [name for name, _ in sorted(depth.items(), key=lambda kv: kv[1])]

    def solve(self, pose: dict) -> dict[str, Matrix]:
        basis: dict[str, Matrix] = {}
        posed: dict[str, Matrix] = {}
        ends: dict[str, Vector] = {}
        rot = pose.get("rot", {})
        move = pose.get("move", {})
        legs = pose.get("leg", {})
        arms = pose.get("arm", {})
        for name in self.order:
            rest = self.rest[name]
            parent = self.parent[name]
            carried = rest.copy() if parent is None else posed[parent] @ self.rest[parent].inverted() @ rest
            carried_rot = carried.to_3x3()
            local = Matrix.Identity(4)
            if name in rot:
                delta = rot[name].to_3x3()
                local = (carried_rot.inverted() @ delta @ carried_rot).to_4x4()
            elif name in ("Thigh_L", "Thigh_R"):
                side = "left" if name.endswith("_L") else "right"
                ankle, _foot_dir = legs[side]
                head = carried.translation
                knee, end = two_bone_ik(head, ankle, THIGH, SHIN, Vector((0.0, -1.0, 0.25)))
                ends[name] = end
                local = self._aim(carried_rot, knee - head)
            elif name in ("Shin_L", "Shin_R"):
                thigh = name.replace("Shin", "Thigh")
                target = ends.get(thigh, carried.translation)
                local = self._aim(carried_rot, target - carried.translation)
            elif name in ("Foot_L", "Foot_R"):
                side = "left" if name.endswith("_L") else "right"
                local = self._aim(carried_rot, legs[side][1])
            elif name in ("UpperArm_L", "UpperArm_R"):
                side = "left" if name.endswith("_L") else "right"
                wrist, _hand_dir, pole = arms[side]
                head = carried.translation
                elbow, end = two_bone_ik(head, wrist, UPPER_ARM, FOREARM, pole)
                ends[name] = end
                local = self._aim(carried_rot, elbow - head)
            elif name in ("Forearm_L", "Forearm_R"):
                upper = name.replace("Forearm", "UpperArm")
                target = ends.get(upper, carried.translation)
                local = self._aim(carried_rot, target - carried.translation)
            elif name in ("Hand_L", "Hand_R"):
                side = "left" if name.endswith("_L") else "right"
                local = self._aim(carried_rot, arms[side][1])
            if name in move:
                local = Matrix.Translation(carried_rot.inverted() @ Vector(move[name])) @ local
            basis[name] = local
            posed[name] = carried @ local
        return basis

    @staticmethod
    def _aim(carried_rot: Matrix, direction: Vector) -> Matrix:
        current = carried_rot.col[1].normalized()
        delta = current.rotation_difference(Vector(direction).normalized()).to_matrix()
        return (carried_rot.inverted() @ delta @ carried_rot).to_4x4()


def _wrist_for(grip: Vector, approach: Vector) -> Vector:
    """Wrist position that puts the palm of the hand on ``grip``."""
    return grip + approach.normalized() * (HAND * 0.6)


def clip_pose(layout: dict, clip: str, frame: int, frames: int) -> dict:
    """Pose description for one frame of one of the six standard clips."""
    spec = layout["spec"]
    hip = layout["hip"]
    bb = layout["bb"]
    pedalling = clip in ("Pedal_Sit", "Pedal_Sprint", "Aero_Tuck")
    angle = 2.0 * math.pi * frame / frames if pedalling else NEUTRAL_CRANK_ANGLE
    phase = 2.0 * math.pi * frame / frames

    def local(point: Vector) -> Vector:
        return point - hip

    pose: dict = {"rot": {}, "move": {}, "leg": {}, "arm": {}}
    for side in ("left", "right"):
        ankle, foot_dir = ankle_target(bb, side, angle)
        pose["leg"][side] = (local(ankle), foot_dir)

    grips = layout["grip"]
    approach = Vector((0.0, 0.05, 0.025))
    pole_base = layout["arm_pole"]

    def set_arms(grip_map: dict, approach_vec: Vector = approach, pole_scale: float = 1.0) -> None:
        for side, sign in (("left", 1.0), ("right", -1.0)):
            grip = grip_map[side]
            wrist = _wrist_for(grip, approach_vec)
            hand_dir = (grip - wrist).normalized()
            pole = Vector((sign * pole_base.x * pole_scale, pole_base.y, pole_base.z))
            pose["arm"][side] = (local(wrist), hand_dir, pole)

    lean = math.radians(spec["lean"])
    lean_sprint = math.radians(spec["lean_sprint"])
    lean_tuck = math.radians(spec["lean_tuck"])

    if clip == "Pedal_Sit":
        set_arms(grips)
        rock = math.sin(phase)
        pose["rot"]["Pelvis"] = rot_y(0.035 * rock) @ rot_z(0.02 * rock)
        pose["rot"]["Spine"] = rot_y(-0.03 * rock)
        pose["rot"]["Chest"] = rot_y(-0.035 * rock) @ rot_x(0.02 * math.sin(2.0 * phase))
        pose["rot"]["Neck"] = rot_x(-0.03)
        pose["rot"]["Head"] = rot_y(0.03 * rock) @ rot_x(-0.02)
    elif clip == "Pedal_Sprint":
        set_arms(grips, Vector((0.0, 0.045, 0.04)), pole_scale=1.25)
        rock = math.sin(phase)
        pose["move"]["Pelvis"] = Vector((0.0, -0.075, 0.045))
        pose["rot"]["Pelvis"] = rot_x((lean_sprint - lean) * 0.55) @ rot_y(0.10 * rock) @ rot_z(0.05 * rock)
        pose["rot"]["Spine"] = rot_x((lean_sprint - lean) * 0.25) @ rot_y(-0.08 * rock)
        pose["rot"]["Chest"] = rot_x((lean_sprint - lean) * 0.2) @ rot_y(-0.10 * rock)
        pose["rot"]["Neck"] = rot_x(-0.12)
        pose["rot"]["Head"] = rot_x(-0.10) @ rot_y(0.06 * rock)
    elif clip == "Aero_Tuck":
        set_arms(layout["grip_tuck"], Vector((0.0, 0.05, 0.03)), pole_scale=0.7)
        breath = math.sin(phase)
        pose["move"]["Pelvis"] = Vector((0.0, 0.02, -0.01))
        pose["rot"]["Pelvis"] = rot_x((lean_tuck - lean) * 0.55)
        pose["rot"]["Spine"] = rot_x((lean_tuck - lean) * 0.25)
        pose["rot"]["Chest"] = rot_x((lean_tuck - lean) * 0.2 + 0.01 * breath)
        pose["rot"]["Neck"] = rot_x(-0.30)
        pose["rot"]["Head"] = rot_x(-0.28)
    elif clip == "Jump_Air":
        t = math.sin(math.pi * frame / frames)
        p = smooth(t)
        set_arms(grips)
        shoulder_l = layout["shoulder_left"]
        raised = shoulder_l + Vector((0.16, -0.02, 0.46))
        grip_l = local(_wrist_for(grips["left"], approach))
        wrist_l = lerp_vec(grip_l, raised, p)
        hand_dir_l = lerp_vec((local(grips["left"]) - grip_l).normalized(), Vector((0.0, -0.2, 1.0)).normalized(), p)
        pose["arm"]["left"] = (wrist_l, hand_dir_l, Vector((pole_base.x, pole_base.y + 0.4, pole_base.z + 0.3)))
        pose["move"]["Pelvis"] = Vector((0.0, -0.02 * p, 0.05 * p))
        pose["rot"]["Chest"] = rot_x(-0.10 * p)
        pose["rot"]["Neck"] = rot_x(-0.10 * p)
        pose["rot"]["Head"] = rot_x(-0.12 * p) @ rot_z(0.18 * p)
    elif clip == "Hit_Spin":
        t = math.sin(math.pi * frame / frames)
        p = smooth(t)
        wob = math.sin(2.0 * phase)
        wob2 = math.sin(2.0 * phase + 1.3)
        set_arms(grips)
        for side, sign, w in (("left", 1.0, wob), ("right", -1.0, wob2)):
            base = _wrist_for(grips[side], approach)
            flung = base + Vector((sign * 0.20, 0.06, 0.30)) * (0.55 + 0.45 * w) * p
            wrist = lerp_vec(base, flung, p)
            hand_dir = lerp_vec((grips[side] - base).normalized(), Vector((sign * 0.4, -0.3, 0.86)).normalized(), p)
            pose["arm"][side] = (local(wrist), hand_dir, Vector((sign * pole_base.x, pole_base.y + 0.3, pole_base.z + 0.5)))
        pose["rot"]["Pelvis"] = rot_z(0.30 * p * wob)
        pose["rot"]["Spine"] = rot_y(0.10 * p * wob2)
        pose["rot"]["Chest"] = rot_z(-0.26 * p * wob) @ rot_y(-0.12 * p * wob2)
        pose["rot"]["Head"] = rot_z(0.22 * p * wob2) @ rot_x(-0.10 * p)
    elif clip == "Celebrate":
        wave = math.sin(phase)
        bob = 0.5 - 0.5 * math.cos(phase)
        for side, sign in (("left", 1.0), ("right", -1.0)):
            shoulder = layout[f"shoulder_{side}"]
            raised = shoulder + Vector((sign * (0.16 + 0.07 * wave), -0.03, 0.50 + 0.03 * bob))
            pose["arm"][side] = (raised, Vector((sign * 0.15, -0.1, 1.0)).normalized(), Vector((sign * 0.9, 0.2, -0.2)))
        pose["move"]["Pelvis"] = Vector((0.0, 0.0, 0.02 * bob))
        pose["rot"]["Pelvis"] = rot_x(-0.10)
        pose["rot"]["Spine"] = rot_x(-0.08)
        pose["rot"]["Chest"] = rot_x(-0.08) @ rot_y(0.05 * wave)
        pose["rot"]["Neck"] = rot_x(-0.08)
        pose["rot"]["Head"] = rot_x(-0.10) @ rot_y(-0.08 * wave)
    else:
        raise KeyError(clip)
    return pose


CLIP_FRAMES = {
    "Pedal_Sit": 30,
    "Pedal_Sprint": 20,
    "Aero_Tuck": 15,
    "Jump_Air": 24,
    "Hit_Spin": 30,
    "Celebrate": 45,
}


def write_clips(arm, layout: dict) -> None:
    rig = RiderRig(arm, layout)
    ad = arm.animation_data_create()
    bone_names = [b.name for b in arm.data.bones if b.use_deform]
    for name, frames in CLIP_FRAMES.items():
        action = bpy.data.actions.new(name)
        ad.action = action
        tracks: dict[str, list[tuple[Vector, Vector]]] = {b: [] for b in bone_names}
        for frame in range(frames + 1):
            basis = rig.solve(clip_pose(layout, name, frame, frames))
            for bone in bone_names:
                matrix = basis[bone]
                quat = matrix.to_quaternion()
                previous = tracks[bone][-1][0] if tracks[bone] else None
                if previous is not None and previous.dot(quat) < 0.0:
                    quat.negate()
                tracks[bone].append((quat.copy(), matrix.translation.copy()))
        for bone in bone_names:
            pose_bone = arm.pose.bones[bone]
            pose_bone.rotation_mode = "QUATERNION"
            has_move = any(abs(loc.length) > 1e-6 for _q, loc in tracks[bone])
            for index in range(4):
                fc = action.fcurve_ensure_for_datablock(
                    arm, f'pose.bones["{bone}"].rotation_quaternion', index=index, group_name=bone
                )
                for frame, (quat, _loc) in enumerate(tracks[bone]):
                    kp = fc.keyframe_points.insert(frame, float(quat[index]))
                    kp.interpolation = "LINEAR"
                fc.update()
            if has_move:
                for index in range(3):
                    fc = action.fcurve_ensure_for_datablock(
                        arm, f'pose.bones["{bone}"].location', index=index, group_name=bone
                    )
                    for frame, (_quat, loc) in enumerate(tracks[bone]):
                        kp = fc.keyframe_points.insert(frame, float(loc[index]))
                        kp.interpolation = "LINEAR"
                    fc.update()
        ad.action = None
        track = ad.nla_tracks.new()
        track.name = name
        strip = track.strips.new(name, 0, action)
        strip.action_frame_start = 0.0
        strip.action_frame_end = float(frames)
        strip.frame_start = 0.0
        strip.frame_end = float(frames)
    ad.action = None
    for pose_bone in arm.pose.bones:
        pose_bone.location = (0.0, 0.0, 0.0)
        pose_bone.rotation_quaternion = (1.0, 0.0, 0.0, 0.0)
        pose_bone.scale = (1.0, 1.0, 1.0)


# ---------------------------------------------------------------------------
# Assembly
# ---------------------------------------------------------------------------


def build_vehicle(spec: dict, path: Path) -> None:
    scene = gray.reset_scene()
    scene["display_name"] = spec["display"]
    scene["vehicle_style"] = spec["style"]
    scene.render.fps = FPS
    mats = {"MAT_Palette": gray.make_palette_material(), "MAT_TeamColor": gray.make_team_color_material()}
    layout = compute_layout(spec)

    root = gray.add_empty("Bike_Root", (0, 0, 0), display_size=0.35)
    root["display_name"] = spec["display"]

    build_frame(layout).to_object("Frame_Body", mats, parent=root)
    build_wheel_with_cassette(layout).to_object("Wheel_Rear", mats, parent=root, location=layout["rear_axle"])
    build_crankset(layout).to_object("Crankset", mats, parent=root, location=layout["bb"])
    fork = build_fork(layout).to_object("Fork_Handlebar", mats, parent=root, location=layout["fork_origin"])
    build_wheel(layout).to_object("Wheel_Front", mats, parent=fork, location=layout["front_axle"] - layout["fork_origin"])
    gray.add_empty("Mount_FX_Boost", (0.0, 0.72, 0.55), parent=root, display_size=0.15)

    # --- armature ---
    arm_data = bpy.data.armatures.new("Rider_Armature")
    arm = bpy.data.objects.new("Rider_Armature", arm_data)
    scene.collection.objects.link(arm)
    arm.parent = root
    arm.location = layout["hip"]
    bpy.context.view_layer.objects.active = arm
    arm.select_set(True)
    bpy.ops.object.mode_set(mode="EDIT")
    edit_bones = {}
    for bone_name, head, tail, parent_name, use_deform in layout["bones"]:
        eb = arm_data.edit_bones.new(bone_name)
        eb.head = Vector(head)
        eb.tail = Vector(tail)
        eb.use_deform = use_deform
        if parent_name is not None:
            eb.parent = edit_bones[parent_name]
            eb.use_connect = False
        edit_bones[bone_name] = eb
    bpy.ops.object.mode_set(mode="OBJECT")

    rider = build_rider(layout).to_object("Rider_Mesh", mats, parent=arm, location=(0, 0, 0))
    mod = rider.modifiers.new("Armature", "ARMATURE")
    mod.object = arm
    mod.use_vertex_groups = True

    # --- hat mount on top of the helmet, bone-parented to Head ---
    mount_hat = gray.add_empty("Mount_Hat", (0, 0, 0), display_size=0.14)
    mount_hat.parent = arm
    mount_hat.parent_type = "BONE"
    mount_hat.parent_bone = "Head"
    bpy.context.view_layer.update()
    # Hats are modelled with their rim at Z=0, so the mount sits a little BELOW the
    # helmet apex: the rim then touches the shell instead of hovering above it.
    helmet_top = layout["hip"] + layout["head_center"] + Vector((0.0, 0.016, 0.024 + 0.120 - 0.050))
    mount_hat.matrix_world = Matrix.Translation(helmet_top)
    bpy.context.view_layer.update()

    write_clips(arm, layout)
    scene.frame_set(0)
    bpy.context.view_layer.update()
    gray.save_blend(path)
