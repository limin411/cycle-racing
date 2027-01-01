#!/usr/bin/env python3
"""Stylized-PBR Q-version (chibi ~3.3 heads tall) vehicle + rider generator.

Replaces the old mannequin/low-poly bikes with plump Mario-Kart / KartRider
proportions while preserving every pipeline contract:
  * Forward = ``-Y``, rider left = ``+X``, drivetrain = ``-X``
  * Required nodes under ``Bike_Root``: ``Frame_Body``, ``Wheel_Front``
    (child of ``Fork_Handlebar``), ``Wheel_Rear``, ``Fork_Handlebar``
    (zero local rot, scale 1), ``Crankset`` (left arm up ``+Z`` in rest pose),
    ``Mount_Hat`` (bone-parented to ``Head``), ``Mount_FX_Boost``,
    ``Rider_Armature``, ``Rider_Mesh``
  * 19-bone armature + 6 analytical-IK NLA clips at 30 FPS
  * Runtime-tinted ``MAT_TeamColor`` (clearcoat frame) & ``MAT_TeamFabric``
    (matte woven jersey / helmet accent)
"""

from __future__ import annotations

import math
from pathlib import Path
from typing import Optional

import bpy
from mathutils import Matrix, Vector

import create_graybox_samples as gray
import pbr_kit as pk

FPS = 30

# ---------------------------------------------------------------------------
# Q-version (~3.25 heads tall) shared rider proportions (armature-local m)
# ---------------------------------------------------------------------------

THIGH = 0.30
SHIN = 0.30
UPPER_ARM = 0.25
FOREARM = 0.24
HAND = 0.085
FOOT = 0.145
TORSO = 0.33
HEAD_RX = 0.205
HEAD_RY = 0.195
HEAD_RZ = 0.195
FOOT_BALL = 0.65
PEDAL_LATERAL = 0.135
PEDAL_HALF_THICKNESS = 0.024
SOLE_DROP = 0.036
CRANK_ARM = 0.135
NEUTRAL_CRANK_ANGLE = math.pi * 0.5

VEHICLE_SPECS = [
    {
        "id": "road_bike",
        "display": "追风公路车",
        "style": "road",
        "wheel_radius": 0.34,
        "tire_half_width": 0.038,
        "rim_inner": 0.24,
        "rear_axle": (0.0, 0.55, 0.34),
        "front_axle": (0.0, -0.55, 0.34),
        "bb": (0.0, 0.07, 0.31),
        "seat_cluster": (0.0, 0.19, 0.62),
        "saddle": (0.21, 0.70),
        "head_top": (0.0, -0.32, 0.75),
        "head_bottom": (0.0, -0.36, 0.61),
        "fork_origin": (0.0, -0.37, 0.595),
        "bar_clamp": (0.0, -0.39, 0.80),
        "grip": (0.225, -0.435, 0.825),
        "grip_tuck": (0.225, -0.47, 0.72),
        "hip": (0.0, 0.215, 0.745),
        "lean": 24.0,
        "lean_sprint": 34.0,
        "lean_tuck": 44.0,
        "shoulder_half_width": 0.155,
        "arm_pole": (0.65, 0.30, -0.35),
    },
    {
        "id": "mountain_bike",
        "display": "山野山地车",
        "style": "mountain",
        "wheel_radius": 0.36,
        "tire_half_width": 0.056,
        "rim_inner": 0.23,
        "rear_axle": (0.0, 0.56, 0.36),
        "front_axle": (0.0, -0.54, 0.36),
        "bb": (0.0, 0.07, 0.325),
        "seat_cluster": (0.0, 0.185, 0.61),
        "saddle": (0.20, 0.69),
        "head_top": (0.0, -0.30, 0.79),
        "head_bottom": (0.0, -0.37, 0.64),
        "fork_origin": (0.0, -0.38, 0.625),
        "bar_clamp": (0.0, -0.40, 0.84),
        "grip": (0.28, -0.385, 0.865),
        "grip_tuck": (0.28, -0.40, 0.84),
        "hip": (0.0, 0.21, 0.735),
        "lean": 18.0,
        "lean_sprint": 28.0,
        "lean_tuck": 36.0,
        "shoulder_half_width": 0.16,
        "arm_pole": (0.85, 0.25, -0.30),
    },
    {
        "id": "bmx_trick",
        "display": "街区特技 BMX",
        "style": "mountain",
        "wheel_radius": 0.29,
        "tire_half_width": 0.052,
        "rim_inner": 0.175,
        "rear_axle": (0.0, 0.46, 0.29),
        "front_axle": (0.0, -0.45, 0.29),
        "bb": (0.0, 0.06, 0.29),
        "seat_cluster": (0.0, 0.17, 0.56),
        "saddle": (0.19, 0.64),
        "head_top": (0.0, -0.27, 0.76),
        "head_bottom": (0.0, -0.32, 0.58),
        "fork_origin": (0.0, -0.33, 0.565),
        "bar_clamp": (0.0, -0.35, 0.89),
        "grip": (0.27, -0.33, 0.915),
        "grip_tuck": (0.27, -0.37, 0.86),
        "hip": (0.0, 0.20, 0.695),
        "lean": 15.0,
        "lean_sprint": 26.0,
        "lean_tuck": 34.0,
        "shoulder_half_width": 0.16,
        "arm_pole": (0.88, 0.24, -0.28),
    },
    {
        "id": "cruiser_fat",
        "display": "厚胎海滩巡航车",
        "style": "mountain",
        "wheel_radius": 0.38,
        "tire_half_width": 0.075,
        "rim_inner": 0.22,
        "rear_axle": (0.0, 0.60, 0.38),
        "front_axle": (0.0, -0.58, 0.38),
        "bb": (0.0, 0.06, 0.34),
        "seat_cluster": (0.0, 0.21, 0.63),
        "saddle": (0.23, 0.72),
        "head_top": (0.0, -0.32, 0.83),
        "head_bottom": (0.0, -0.39, 0.66),
        "fork_origin": (0.0, -0.40, 0.645),
        "bar_clamp": (0.0, -0.38, 0.90),
        "grip": (0.30, -0.29, 0.92),
        "grip_tuck": (0.30, -0.34, 0.88),
        "hip": (0.0, 0.24, 0.765),
        "lean": 12.0,
        "lean_sprint": 22.0,
        "lean_tuck": 30.0,
        "shoulder_half_width": 0.165,
        "arm_pole": (0.90, 0.22, -0.25),
    },
    {
        "id": "aero_vintage",
        "display": "复古竞速钢架车",
        "style": "road",
        "wheel_radius": 0.34,
        "tire_half_width": 0.032,
        "rim_inner": 0.255,
        "rear_axle": (0.0, 0.58, 0.34),
        "front_axle": (0.0, -0.58, 0.34),
        "bb": (0.0, 0.08, 0.31),
        "seat_cluster": (0.0, 0.19, 0.65),
        "saddle": (0.21, 0.73),
        "head_top": (0.0, -0.35, 0.74),
        "head_bottom": (0.0, -0.39, 0.60),
        "fork_origin": (0.0, -0.40, 0.585),
        "bar_clamp": (0.0, -0.42, 0.78),
        "grip": (0.215, -0.46, 0.79),
        "grip_tuck": (0.215, -0.50, 0.69),
        "hip": (0.0, 0.215, 0.76),
        "lean": 28.0,
        "lean_sprint": 38.0,
        "lean_tuck": 46.0,
        "shoulder_half_width": 0.15,
        "arm_pole": (0.62, 0.32, -0.38),
    },
]

CLIP_FRAMES = {
    "Pedal_Sit": 30,
    "Pedal_Sprint": 20,
    "Aero_Tuck": 15,
    "Jump_Air": 24,
    "Hit_Spin": 30,
    "Celebrate": 45,
}


# ---------------------------------------------------------------------------
# Math & IK helpers
# ---------------------------------------------------------------------------


def rot_x(a: float) -> Matrix:
    return Matrix.Rotation(a, 4, "X")


def rot_y(a: float) -> Matrix:
    return Matrix.Rotation(a, 4, "Y")


def rot_z(a: float) -> Matrix:
    return Matrix.Rotation(a, 4, "Z")


def lerp_vec(a: Vector, b: Vector, t: float) -> Vector:
    return a + (b - a) * t


def smooth(t: float) -> float:
    t = max(0.0, min(1.0, t))
    return t * t * (3.0 - 2.0 * t)


def pedal_pos(bb: Vector, side: str, angle: float) -> Vector:
    sign = 1.0 if side == "left" else -1.0
    ang = angle if side == "left" else angle + math.pi
    return bb + Vector((sign * PEDAL_LATERAL, -CRANK_ARM * math.sin(ang), CRANK_ARM * math.cos(ang)))


def ankle_target(bb: Vector, side: str, angle: float) -> tuple[Vector, Vector]:
    p = pedal_pos(bb, side, angle)
    foot_dir = Vector((0.0, -1.0, -0.06)).normalized()
    sole_top = p + Vector((0.0, 0.0, PEDAL_HALF_THICKNESS + SOLE_DROP))
    ankle = sole_top - foot_dir * (FOOT * FOOT_BALL)
    return ankle, foot_dir


def two_bone_ik(origin: Vector, target: Vector, len1: float, len2: float, pole: Vector) -> tuple[Vector, Vector]:
    delta = target - origin
    dist = delta.length
    min_d = abs(len1 - len2) + 1e-4
    max_d = len1 + len2 - 1e-4
    if dist < 1e-6:
        dir_v = Vector((0.0, 0.0, -1.0))
        dist = min_d
    else:
        dir_v = delta / dist
    d = max(min_d, min(max_d, dist))
    end = origin + dir_v * d
    cos_a = max(-1.0, min(1.0, (len1 * len1 + d * d - len2 * len2) / (2.0 * len1 * d)))
    sin_a = math.sqrt(max(0.0, 1.0 - cos_a * cos_a))
    bend = pole - dir_v * pole.dot(dir_v)
    if bend.length < 1e-5:
        bend = Vector((0.0, -1.0, 0.0))
        bend = bend - dir_v * bend.dot(dir_v)
    bend.normalize()
    mid = origin + dir_v * (len1 * cos_a) + bend * (len1 * sin_a)
    return mid, end


# ---------------------------------------------------------------------------
# Materials
# ---------------------------------------------------------------------------


def make_vehicle_materials(style: str) -> dict:
    tire_norm = "tire_mtb_normal.png" if style == "mountain" else "tire_road_normal.png"
    mats = {
        "MAT_TeamColor": pk.make_team_frame_mat(),
        "MAT_TeamFabric": pk.make_team_fabric_mat(normal="fabric_normal.png"),
        "MAT_Tire": pk.make_pbr_mat(
            f"MAT_Tire_{style}",
            color=(0.04, 0.045, 0.055),
            normal=tire_norm,
            normal_strength=0.95,
            roughness=0.78,
            metallic=0.0,
            specular=0.35,
        ),
        "MAT_RimAccent": pk.make_pbr_mat(
            "MAT_RimAccent",
            color=(0.95, 0.72, 0.14) if style == "mountain" else (0.09, 0.11, 0.15),
            roughness=0.22,
            metallic=0.58 if style == "mountain" else 0.18,
            coat=0.65,
            coat_roughness=0.08,
        ),
        "MAT_Alloy": pk.make_pbr_mat(
            "MAT_Alloy",
            color=(0.76, 0.80, 0.86),
            roughness_map="metal_rough.png",
            metallic=0.92,
            roughness=0.24,
        ),
        "MAT_DarkMetal": pk.make_pbr_mat(
            "MAT_DarkMetal",
            color=(0.12, 0.14, 0.18),
            roughness=0.34,
            metallic=0.78,
        ),
        "MAT_GoldAnodized": pk.make_pbr_mat(
            "MAT_GoldAnodized",
            color=(0.96, 0.72, 0.16),
            roughness=0.20,
            metallic=0.92,
        ),
        "MAT_Rubber": pk.make_pbr_mat(
            "MAT_Rubber",
            color=(0.06, 0.065, 0.075),
            roughness=0.82,
            metallic=0.0,
            specular=0.25,
        ),
        "MAT_Headlight": pk.make_pbr_mat(
            "MAT_Headlight",
            color=(1.0, 0.98, 0.88),
            emission=(1.0, 0.96, 0.78),
            emission_strength=3.6,
            roughness=0.10,
        ),
        "MAT_Taillight": pk.make_pbr_mat(
            "MAT_Taillight",
            color=(1.0, 0.16, 0.18),
            emission=(1.0, 0.12, 0.16),
            emission_strength=3.4,
            roughness=0.10,
        ),
        "MAT_Bottle": pk.make_pbr_mat(
            "MAT_Bottle",
            color=(0.16, 0.82, 0.88),
            roughness=0.22,
            coat=0.7,
        ),
        "MAT_WhiteTrim": pk.make_pbr_mat(
            "MAT_WhiteTrim",
            color=(0.95, 0.96, 0.98),
            roughness=0.36,
            coat=0.25,
        ),
        "MAT_YellowTrim": pk.make_pbr_mat(
            "MAT_YellowTrim",
            color=(1.0, 0.80, 0.14),
            roughness=0.32,
            coat=0.35,
        ),
        "MAT_ChibiFace": pk.make_pbr_mat(
            "MAT_ChibiFace",
            albedo="chibi_face.png",
            roughness=0.46,
            specular=0.38,
        ),
        "MAT_Skin": pk.make_pbr_mat(
            "MAT_Skin",
            color=(1.0, 0.76, 0.59),
            roughness=0.48,
            specular=0.35,
        ),
        "MAT_Hair": pk.make_pbr_mat(
            "MAT_Hair",
            color=(0.24, 0.12, 0.06),
            roughness=0.42,
            coat=0.35,
            coat_roughness=0.25,
        ),
        "MAT_Shorts": pk.make_pbr_mat(
            "MAT_Shorts",
            color=(0.07, 0.09, 0.13),
            normal="fabric_normal.png",
            normal_strength=0.3,
            roughness=0.76,
        ),
        "MAT_GoggleLens": pk.make_pbr_mat(
            "MAT_GoggleLens",
            color=(0.12, 0.84, 0.96),
            roughness=0.06,
            metallic=0.68,
            coat=1.0,
            coat_roughness=0.03,
        ),
        "MAT_HelmetShell": pk.make_pbr_mat(
            "MAT_HelmetShell",
            color=(0.94, 0.95, 0.98),
            roughness=0.18,
            coat=0.85,
            coat_roughness=0.06,
        ),
    }
    return mats


# ---------------------------------------------------------------------------
# Layout solver
# ---------------------------------------------------------------------------


def compute_layout(spec: dict) -> dict:
    rear_axle = Vector(spec["rear_axle"])
    front_axle = Vector(spec["front_axle"])
    bb = Vector(spec["bb"])
    seat_cluster = Vector(spec["seat_cluster"])
    saddle = Vector((0.0, spec["saddle"][0], spec["saddle"][1]))
    head_top = Vector(spec["head_top"])
    head_bottom = Vector(spec["head_bottom"])
    fork_origin = Vector(spec["fork_origin"])
    bar_clamp = Vector(spec["bar_clamp"])
    hip = Vector(spec["hip"])

    lean = math.radians(spec["lean"])
    torso_dir = Vector((0.0, -math.sin(lean), math.cos(lean))).normalized()
    pelvis_end = torso_dir * (TORSO * 0.25)
    spine_end = torso_dir * (TORSO * 0.62)
    chest_end = torso_dir * TORSO
    neck_end = chest_end + Vector((0.0, -0.02, 0.065))
    # Big adorable chibi head centre!
    head_center = neck_end + Vector((0.0, -0.015, HEAD_RZ * 0.82))
    head_top_pt = head_center + Vector((0.0, 0.0, HEAD_RZ + 0.032))

    sw = spec["shoulder_half_width"]
    shoulder_l = chest_end + Vector((sw, -0.01, -0.025))
    shoulder_r = chest_end + Vector((-sw, -0.01, -0.025))
    hip_l = Vector((0.095, 0.01, -0.02))
    hip_r = Vector((-0.095, 0.01, -0.02))

    grip_l = Vector(spec["grip"])
    grip_r = Vector((-spec["grip"][0], spec["grip"][1], spec["grip"][2]))
    gtuck_l = Vector(spec["grip_tuck"])
    gtuck_r = Vector((-spec["grip_tuck"][0], spec["grip_tuck"][1], spec["grip_tuck"][2]))

    approach = Vector((0.0, 0.05, 0.025))
    arm_pole = Vector(spec["arm_pole"])
    layout = {
        "spec": spec,
        "rear_axle": rear_axle,
        "front_axle": front_axle,
        "bb": bb,
        "seat_cluster": seat_cluster,
        "saddle": saddle,
        "head_top": head_top,
        "head_bottom": head_bottom,
        "fork_origin": fork_origin,
        "bar_clamp": bar_clamp,
        "hip": hip,
        "torso_dir": torso_dir,
        "pelvis_end": pelvis_end,
        "spine_end": spine_end,
        "chest_end": chest_end,
        "neck_end": neck_end,
        "head_center": head_center,
        "head_top_pt": head_top_pt,
        "shoulder_left": shoulder_l,
        "shoulder_right": shoulder_r,
        "hip_joint_left": hip_l,
        "hip_joint_right": hip_r,
        "grip": {"left": grip_l, "right": grip_r},
        "grip_tuck": {"left": gtuck_l, "right": gtuck_r},
        "arm_pole": arm_pole,
    }

    # Neutral pose for mesh construction
    for side, sign in (("left", 1.0), ("right", -1.0)):
        ankle_w, foot_dir = ankle_target(bb, side, NEUTRAL_CRANK_ANGLE)
        ankle = ankle_w - hip
        hip_j = hip_l if sign > 0 else hip_r
        knee, ankle_end = two_bone_ik(hip_j, ankle, THIGH, SHIN, Vector((0.0, -1.0, 0.25)))
        layout[f"knee_{side}"] = knee
        layout[f"ankle_{side}"] = ankle_end
        layout[f"foot_dir_{side}"] = foot_dir

        wrist_w = layout["grip"][side] + approach.normalized() * (HAND * 0.55)
        wrist = wrist_w - hip
        sh = shoulder_l if sign > 0 else shoulder_r
        pole = Vector((sign * arm_pole.x, arm_pole.y, arm_pole.z))
        elbow, wrist_end = two_bone_ik(sh, wrist, UPPER_ARM, FOREARM, pole)
        layout[f"elbow_{side}"] = elbow
        layout[f"wrist_{side}"] = wrist_end
        layout[f"hand_dir_{side}"] = (layout["grip"][side] - wrist_w).normalized()

    layout["bones"] = [
        ("Pelvis", Vector((0, 0, 0)), pelvis_end, None, True),
        ("Spine", pelvis_end, spine_end, "Pelvis", True),
        ("Chest", spine_end, chest_end, "Spine", True),
        ("Neck", chest_end, neck_end, "Chest", True),
        ("Head", neck_end, head_top_pt, "Neck", True),
        ("UpperArm_L", shoulder_l, layout["elbow_left"], "Chest", True),
        ("Forearm_L", layout["elbow_left"], layout["wrist_left"], "UpperArm_L", True),
        ("Hand_L", layout["wrist_left"], layout["wrist_left"] + layout["hand_dir_left"] * HAND, "Forearm_L", True),
        ("UpperArm_R", shoulder_r, layout["elbow_right"], "Chest", True),
        ("Forearm_R", layout["elbow_right"], layout["wrist_right"], "UpperArm_R", True),
        ("Hand_R", layout["wrist_right"], layout["wrist_right"] + layout["hand_dir_right"] * HAND, "Forearm_R", True),
        ("Thigh_L", hip_l, layout["knee_left"], "Pelvis", True),
        ("Shin_L", layout["knee_left"], layout["ankle_left"], "Thigh_L", True),
        ("Foot_L", layout["ankle_left"], layout["ankle_left"] + layout["foot_dir_left"] * FOOT, "Shin_L", True),
        ("Thigh_R", hip_r, layout["knee_right"], "Pelvis", True),
        ("Shin_R", layout["knee_right"], layout["ankle_right"], "Thigh_R", True),
        ("Foot_R", layout["ankle_right"], layout["ankle_right"] + layout["foot_dir_right"] * FOOT, "Shin_R", True),
    ]
    return layout


# ---------------------------------------------------------------------------
# Bike builders (plump stylized PBR)
# ---------------------------------------------------------------------------


def _add_wheel_geo(g: pk.PbrGeo, spec: dict, *, with_cassette: bool = False) -> None:
    R = spec["wheel_radius"]
    hw = spec["tire_half_width"]
    ri = spec["rim_inner"]
    style = spec["style"]
    segs = 32
    tube_segs = 14

    # Plump rounded tire torus around X axis (outer radius strictly equals R!)
    tire_inner_r = ri + 0.025
    tire_mid_r = (R + tire_inner_r) * 0.5
    tire_tube_r = (R - tire_inner_r) * 0.5
    rings = []
    for i in range(segs):
        a = 2.0 * math.pi * i / segs
        cy, cz = math.cos(a), math.sin(a)
        row = []
        for j in range(tube_segs):
            b = 2.0 * math.pi * j / tube_segs
            rad = tire_mid_r + math.cos(b) * tire_tube_r
            x = math.sin(b) * hw
            row.append((x, cy * rad, cz * rad))
        rings.append(row)
    g.loft_rings(rings, "MAT_Tire", closed_u=True, explicit_uv=True, u_repeat=1.0, v_repeat=4.0)

    # Knobby MTB tread lugs around circumference (purely inside radius R so roundness stays exact)
    if style == "mountain":
        n_lugs = 24
        for i in range(n_lugs):
            a = 2.0 * math.pi * i / n_lugs
            rad = R - 0.009
            for sx in (-1.0, 0.0, 1.0):
                ang = a + (0.0 if sx == 0.0 else math.pi / n_lugs * (0.55 if sx > 0 else -0.55))
                py, pz = math.cos(ang) * rad, math.sin(ang) * rad
                g.sphere((sx * hw * 0.58, py, pz), 0.012, 0.015, 0.015, "MAT_Tire", segs=6, rings=4)

    # Deep-section stylized rim
    rim_rings = []
    r_o = ri + 0.032
    r_i = ri - 0.026 if style == "road" else ri - 0.016
    rhw = hw * 0.68
    rim_prof = [(-rhw, r_o), (rhw, r_o), (rhw * 0.78, r_i), (-rhw * 0.78, r_i)]
    for i in range(segs):
        a = 2.0 * math.pi * i / segs
        cy, cz = math.cos(a), math.sin(a)
        rim_rings.append([(x, cy * r, cz * r) for x, r in rim_prof])
    g.loft_rings(rim_rings, "MAT_RimAccent", closed_u=True, uv_scale=2.0)

    # Glossy brake strip stripe on rim sides
    stripe_rings = []
    rs_o = ri + 0.028
    rs_i = ri + 0.012
    for side in (-1.0, 1.0):
        x = side * (rhw * 0.92 + 0.003)
        for i in range(segs):
            a0 = 2.0 * math.pi * i / segs
            a1 = 2.0 * math.pi * (i + 1) / segs
            pts = [
                (x, math.cos(a0) * rs_i, math.sin(a0) * rs_i),
                (x, math.cos(a1) * rs_i, math.sin(a1) * rs_i),
                (x, math.cos(a1) * rs_o, math.sin(a1) * rs_o),
                (x, math.cos(a0) * rs_o, math.sin(a0) * rs_o),
            ]
            if side < 0:
                pts.reverse()
            g.quad(*pts, "MAT_WhiteTrim" if i % 8 < 2 else "MAT_Alloy")

    # Chunky center hub
    g.tube([(-hw * 1.15, 0, 0), (hw * 1.15, 0, 0)], 0.040, 16, "MAT_DarkMetal")
    for side in (-1.0, 1.0):
        g.tube([(side * 0.044, 0, 0), (side * 0.056, 0, 0)], 0.056, 16, "MAT_Alloy")

    # Disc brake rotor (rider's left +X)
    dr = 0.095 if style == "mountain" else 0.078
    dx = hw * 0.72 + 0.018
    for i in range(16):
        a0 = 2.0 * math.pi * i / 16
        a1 = 2.0 * math.pi * (i + 1) / 16
        g.quad(
            (dx, math.cos(a0) * 0.036, math.sin(a0) * 0.036),
            (dx, math.cos(a1) * 0.036, math.sin(a1) * 0.036),
            (dx, math.cos(a1) * dr, math.sin(a1) * dr),
            (dx, math.cos(a0) * dr, math.sin(a0) * dr),
            "MAT_Alloy",
        )
        g.quad(
            (dx - 0.005, math.cos(a0) * dr, math.sin(a0) * dr),
            (dx - 0.005, math.cos(a1) * dr, math.sin(a1) * dr),
            (dx - 0.005, math.cos(a1) * 0.036, math.sin(a1) * 0.036),
            (dx - 0.005, math.cos(a0) * 0.036, math.sin(a0) * 0.036),
            "MAT_Alloy",
        )

    # Spokes (12 clean radial pairs)
    for i in range(12):
        a = 2.0 * math.pi * i / 12
        side = 1.0 if i % 2 == 0 else -1.0
        p0 = (side * 0.048, math.cos(a + 0.14) * 0.045, math.sin(a + 0.14) * 0.045)
        p1 = (0.0, math.cos(a) * r_i, math.sin(a) * r_i)
        g.tube([p0, p1], 0.0055, 6, "MAT_Alloy")

    # Rear cassette stack on drivetrain side (-X)
    if with_cassette:
        for k, (cr, cx) in enumerate(((0.088, -0.058), (0.068, -0.070), (0.048, -0.082))):
            g.tube([(cx - 0.005, 0, 0), (cx + 0.005, 0, 0)], cr, 16, "MAT_Alloy" if k % 2 == 0 else "MAT_DarkMetal")


def _add_frame(layout: dict) -> pk.PbrGeo:
    g = pk.PbrGeo(default_box_uv=1.8)
    spec = layout["spec"]
    style = spec["style"]
    rear = layout["rear_axle"]
    bb = layout["bb"]
    sc = layout["seat_cluster"]
    saddle = layout["saddle"]
    ht = layout["head_top"]
    hb = layout["head_bottom"]
    hw = spec["tire_half_width"]

    # Chunky hydroformed stylized team-colored tubes
    t_main = 0.036 if style == "mountain" else 0.032
    t_top = 0.030 if style == "mountain" else 0.027
    # Main triangle
    g.tube([bb, hb], [t_main * 1.12, t_main * 1.05], 12, "MAT_TeamColor")
    g.tube([bb, sc], [t_main, t_top], 12, "MAT_TeamColor")
    g.tube([sc, ht], [t_top * 0.96, t_top * 1.06], 12, "MAT_TeamColor")
    # Beefy head tube
    g.tube([hb - Vector((0, 0, 0.022)), ht + Vector((0, 0, 0.022))], t_main * 1.15, 14, "MAT_TeamColor")
    g.tube([ht + Vector((0, 0, 0.018)), ht + Vector((0, 0, 0.038))], t_main * 1.24, 14, "MAT_GoldAnodized")
    g.tube([hb - Vector((0, 0, 0.034)), hb - Vector((0, 0, 0.016))], t_main * 1.24, 14, "MAT_DarkMetal")
    # BB shell
    g.tube([(-0.072, bb.y, bb.z), (0.072, bb.y, bb.z)], 0.048, 16, "MAT_DarkMetal")
    # Rear stays (wide enough to clear plump tire!)
    stay_x = hw + 0.030
    for s in (-1.0, 1.0):
        drop = Vector((s * stay_x, rear.y, rear.z))
        g.tube([bb + Vector((s * 0.056, 0.0, 0.0)), Vector((s * (stay_x + 0.008), bb.y + 0.22, rear.z - 0.02)), drop], 0.021, 10, "MAT_TeamColor")
        g.tube([sc + Vector((s * 0.024, 0.01, -0.025)), drop], 0.018, 10, "MAT_TeamColor")
        g.sphere(drop, 0.028, 0.028, 0.028, "MAT_DarkMetal", segs=10, rings=6)

    # Seatpost + anodized collar + plush cartoon saddle
    g.tube([sc, sc + Vector((0, 0.01, 0.026))], 0.038, 12, "MAT_GoldAnodized")
    g.tube([sc, saddle - Vector((0, 0.0, 0.025))], 0.022, 12, "MAT_DarkMetal")
    # Saddle shell (wide cozy racing seat)
    g.sphere(saddle, 0.095, 0.145, 0.034, "MAT_Rubber", segs=16, rings=10)
    g.sphere(saddle + Vector((0, -0.085, 0.004)), 0.045, 0.085, 0.026, "MAT_Rubber", segs=12, rings=8)
    g.sphere(saddle + Vector((0, 0.06, 0.018)), 0.086, 0.075, 0.018, "MAT_TeamColor", segs=12, rings=6)
    # Glowing red LED taillight under saddle (blooms gorgeously in neon night!)
    tail_c = saddle + Vector((0, 0.142, 0.004))
    g.beveled_box(tail_c, (0.042, 0.014, 0.018), "MAT_DarkMetal", bevel=0.006)
    g.beveled_box(tail_c + Vector((0, 0.012, 0.0)), (0.034, 0.008, 0.012), "MAT_Taillight", bevel=0.004)

    # Water bottle & cage on down tube
    bt = lerp_vec(bb, hb, 0.42) + Vector((0, 0.02, 0.075))
    bdir = (hb - bb).normalized()
    g.tube([bt - bdir * 0.07, bt + bdir * 0.07], [0.038, 0.042], 12, "MAT_Bottle")
    g.tube([bt + bdir * 0.068, bt + bdir * 0.095], [0.038, 0.030], 12, "MAT_WhiteTrim")
    g.tube([bt + bdir * 0.094, bt + bdir * 0.118], 0.016, 10, "MAT_DarkMetal")

    # Cute subtle chainring guard & rear derailleur + chain line on -X
    g.tube([(-0.076, rear.y, rear.z - 0.02), (-0.076, bb.y, bb.z + 0.085)], 0.008, 8, "MAT_Alloy")
    g.tube([(-0.076, rear.y, rear.z - 0.05), (-0.076, bb.y, bb.z - 0.085)], 0.008, 8, "MAT_Alloy")
    g.beveled_box((-0.078, rear.y + 0.015, rear.z - 0.065), (0.018, 0.024, 0.042), "MAT_DarkMetal", bevel=0.006)

    # Rear sport fender on MTB
    if style == "mountain":
        pts = []
        for k in range(7):
            a = math.radians(10 + k * 14)
            pts.append(Vector((0, rear.y + math.cos(a) * 0.39, rear.z + math.sin(a) * 0.39)))
        g.tube(pts, [0.045] * len(pts), 8, "MAT_DarkMetal")
    return g


def _add_fork(layout: dict) -> pk.PbrGeo:
    g = pk.PbrGeo(default_box_uv=1.8)
    spec = layout["spec"]
    style = spec["style"]
    fo = layout["fork_origin"]
    fa = layout["front_axle"] - fo
    ht = layout["head_top"] - fo
    bc = layout["bar_clamp"] - fo
    hw = spec["tire_half_width"]
    leg_x = hw + 0.032

    # Crown + twin fork blades
    g.beveled_box((0.0, 0.0, 0.012), (leg_x + 0.024, 0.034, 0.026), "MAT_GoldAnodized" if style == "mountain" else "MAT_TeamColor", bevel=0.010)
    for s in (-1.0, 1.0):
        top = Vector((s * leg_x, 0.0, 0.006))
        bot = Vector((s * leg_x, fa.y, fa.z))
        if style == "mountain":
            mid = lerp_vec(top, bot, 0.44)
            g.tube([top, mid], 0.022, 12, "MAT_GoldAnodized")
            g.tube([mid - Vector((0, 0, -0.01)), bot], 0.030, 12, "MAT_TeamColor")
        else:
            g.tube([top, bot], [0.028, 0.020], 12, "MAT_TeamColor")
        g.sphere(bot, 0.028, 0.028, 0.028, "MAT_DarkMetal", segs=10, rings=6)

    # Fork arch + cute front mudguard on MTB
    if style == "mountain":
        g.tube([(-leg_x, -0.04, -0.08), (0.0, -0.075, -0.04), (leg_x, -0.04, -0.08)], 0.018, 10, "MAT_DarkMetal")

    # Steerer & stem
    g.tube([Vector((0, 0, 0.02)), ht + Vector((0, 0, 0.035))], 0.026, 12, "MAT_DarkMetal")
    g.tube([ht + Vector((0, 0, 0.035)), bc], 0.028, 12, "MAT_DarkMetal")
    g.sphere(bc, 0.034, 0.034, 0.034, "MAT_GoldAnodized", segs=12, rings=8)

    # Cute bright round retro-sport headlight facing -Y (blooms softly at night!)
    hl = bc + Vector((0, -0.055, -0.025))
    g.tube([hl + Vector((0, 0.025, 0)), hl - Vector((0, 0.030, 0))], [0.034, 0.044], 14, "MAT_DarkMetal")
    g.sphere(hl - Vector((0, 0.030, 0)), 0.038, 0.014, 0.038, "MAT_Headlight", segs=14, rings=8)

    # Handlebars
    if style == "road":
        gl = layout["grip"]["left"] - fo
        # Swept aero drop bars
        pts = [
            Vector((-gl.x, gl.y - 0.055, gl.z - 0.13)),
            Vector((-gl.x, gl.y - 0.095, gl.z - 0.04)),
            Vector((-gl.x, gl.y, gl.z)),
            Vector((-gl.x * 0.55, bc.y - 0.01, bc.z + 0.01)),
            bc,
            Vector((gl.x * 0.55, bc.y - 0.01, bc.z + 0.01)),
            Vector((gl.x, gl.y, gl.z)),
            Vector((gl.x, gl.y - 0.095, gl.z - 0.04)),
            Vector((gl.x, gl.y - 0.055, gl.z - 0.13)),
        ]
        g.tube(pts, 0.021, 10, "MAT_Rubber")
        for s in (-1.0, 1.0):
            g.beveled_box((s * gl.x, gl.y - 0.025, gl.z + 0.032), (0.022, 0.030, 0.036), "MAT_Rubber", bevel=0.008)
            g.tube([Vector((s * gl.x, gl.y - 0.05, gl.z + 0.01)), Vector((s * gl.x, gl.y - 0.07, gl.z - 0.09))], 0.008, 6, "MAT_Alloy")
    else:
        gl = layout["grip"]["left"] - fo
        pts = [
            Vector((-gl.x - 0.03, gl.y + 0.01, gl.z + 0.005)),
            Vector((-gl.x * 0.5, bc.y, bc.z + 0.022)),
            bc,
            Vector((gl.x * 0.5, bc.y, bc.z + 0.022)),
            Vector((gl.x + 0.03, gl.y + 0.01, gl.z + 0.005)),
        ]
        g.tube(pts, 0.021, 10, "MAT_DarkMetal")
        for s in (-1.0, 1.0):
            g.tube([Vector((s * (gl.x - 0.06), gl.y + 0.005, gl.z)), Vector((s * (gl.x + 0.036), gl.y + 0.012, gl.z + 0.006))], 0.028, 12, "MAT_TeamColor")
            # Cute brass bell on left bar!
            if s > 0:
                g.sphere((gl.x - 0.09, gl.y - 0.01, gl.z + 0.038), 0.024, 0.024, 0.020, "MAT_GoldAnodized", segs=12, rings=8)
    return g


def _add_crankset(layout: dict) -> pk.PbrGeo:
    """Rest pose: left (+X) crank arm points straight UP (+Z)."""
    g = pk.PbrGeo(default_box_uv=2.0)
    # Chainring spider + outer ring on -X (drivetrain side)
    g.tube([(-0.088, 0, 0), (-0.074, 0, 0)], 0.096, 20, "MAT_DarkMetal")
    g.tube([(-0.092, 0, 0), (-0.085, 0, 0)], 0.104, 24, "MAT_Alloy")
    for k in range(5):
        a = 2.0 * math.pi * k / 5
        g.tube([(-0.090, 0, 0), (-0.090, math.cos(a) * 0.09, math.sin(a) * 0.09)], 0.012, 6, "MAT_Alloy")
    # Axle
    g.tube([(-0.105, 0, 0), (0.105, 0, 0)], 0.020, 10, "MAT_Alloy")
    # Left arm (+Z) & Right arm (-Z)
    for sign, zdir in ((1.0, 1.0), (-1.0, -1.0)):
        ax = sign * 0.098
        g.beveled_box((ax, 0.0, zdir * CRANK_ARM * 0.5), (0.014, 0.022, CRANK_ARM * 0.55), "MAT_Alloy", bevel=0.006)
        # Wide chunky cartoon pedal w/ yellow side reflector
        pc = (sign * PEDAL_LATERAL, 0.0, zdir * CRANK_ARM)
        g.beveled_box(pc, (0.046, 0.056, PEDAL_HALF_THICKNESS), "MAT_Rubber", bevel=0.008)
        g.beveled_box((pc[0], pc[1] + 0.056, pc[2]), (0.028, 0.006, 0.012), "MAT_YellowTrim", bevel=0.002)
        g.beveled_box((pc[0], pc[1] - 0.056, pc[2]), (0.028, 0.006, 0.012), "MAT_YellowTrim", bevel=0.002)
    return g


# ---------------------------------------------------------------------------
# Adorable Chibi Rider (~3.25 heads tall, smooth blended weights!)
# ---------------------------------------------------------------------------


def _add_weighted_tube(
    g: pk.PbrGeo,
    points: list[Vector],
    radii: list[float],
    segments: int,
    mat: str,
    ring_weights: list[dict[str, float]],
    *,
    cap_start: bool = True,
    cap_end: bool = True,
    sx: float = 1.0,
    sy: float = 1.0,
) -> None:
    rings = []
    ring_indices = []
    prev_up = Vector((0.0, -1.0, 0.0))
    prev_tan = None
    n = len(points)
    for i in range(n):
        if i == 0:
            tan = (points[1] - points[0]).normalized()
        elif i == n - 1:
            tan = (points[-1] - points[-2]).normalized()
        else:
            tan = (points[i + 1] - points[i - 1]).normalized()
        if prev_tan is None:
            up = prev_up if abs(tan.dot(prev_up)) < 0.92 else Vector((1.0, 0.0, 0.0))
            right = tan.cross(up).normalized()
            up = right.cross(tan).normalized()
        else:
            rot = prev_tan.rotation_difference(tan)
            up = (rot @ prev_up).normalized()
            right = tan.cross(up).normalized()
            up = right.cross(tan).normalized()
        prev_up = up
        prev_tan = tan
        r = radii[i]
        row_idx = []
        row_pos = []
        for s in range(segments):
            a = 2.0 * math.pi * s / segments
            pt = points[i] + right * (math.cos(a) * r * sx) + up * (math.sin(a) * r * sy)
            vi = g.vert(pt)
            g.weight(vi, ring_weights[i])
            row_idx.append(vi)
            row_pos.append(pt)
        rings.append(row_pos)
        ring_indices.append(row_idx)
    for i in range(n - 1):
        for s in range(segments):
            s2 = (s + 1) % segments
            g.face((ring_indices[i][s], ring_indices[i][s2], ring_indices[i + 1][s2], ring_indices[i + 1][s]), mat)
    if cap_start:
        g.face(list(reversed(ring_indices[0])), mat)
    if cap_end:
        g.face(ring_indices[-1], mat)


def _add_weighted_sphere(
    g: pk.PbrGeo,
    center: Vector,
    rx: float,
    ry: float,
    rz: float,
    mat: str,
    bone_w: dict[str, float],
    *,
    segs: int = 20,
    rings: int = 14,
    face_uv_front: bool = False,
) -> None:
    pole_s = g.vert(center + Vector((0, 0, -rz)))
    pole_n = g.vert(center + Vector((0, 0, rz)))
    g.weight(pole_s, bone_w)
    g.weight(pole_n, bone_w)
    rows = []
    for i in range(1, rings):
        phi = -math.pi * 0.5 + math.pi * i / rings
        cp, sp = math.cos(phi), math.sin(phi)
        row = []
        for j in range(segs):
            th = 2.0 * math.pi * j / segs
            p = center + Vector((rx * cp * math.cos(th), ry * cp * math.sin(th), rz * sp))
            vi = g.vert(p)
            g.weight(vi, bone_w)
            row.append((vi, p))
        rows.append(row)

    def _uv(vi: int) -> tuple[float, float]:
        if not face_uv_front:
            p = g.verts[vi]
            return (p[0] * 2.0, p[2] * 2.0)
        lp = Vector(g.verts[vi]) - center
        # Front faces -Y: map +X -> right (u=1) from rider's perspective facing camera?
        # Camera looking from front (-Y) sees rider's left (+X) on image RIGHT!
        u = 0.5 + (lp.x / (rx * 1.48))
        v = 0.5 + (lp.z / (rz * 1.48))
        return (max(0.02, min(0.98, u)), max(0.02, min(0.98, v)))

    def _face_mat(vs: tuple[int, ...]) -> tuple[str, list[tuple[float, float]] | None]:
        if not face_uv_front:
            return mat, None
        avg_y = sum(g.verts[v][1] - center.y for v in vs) / len(vs)
        avg_z = sum(g.verts[v][2] - center.z for v in vs) / len(vs)
        if avg_y < -ry * 0.25 and avg_z < rz * 0.52 and avg_z > -rz * 0.85:
            return "MAT_ChibiFace", [_uv(v) for v in vs]
        return "MAT_Skin", None

    for j in range(segs):
        j2 = (j + 1) % segs
        f1 = (pole_s, rows[0][j2][0], rows[0][j][0])
        m1, u1 = _face_mat(f1)
        g.face(f1, m1, u1)
        f2 = (pole_n, rows[-1][j][0], rows[-1][j2][0])
        m2, u2 = _face_mat(f2)
        g.face(f2, m2, u2)
    for i in range(len(rows) - 1):
        for j in range(segs):
            j2 = (j + 1) % segs
            fq = (rows[i][j][0], rows[i][j2][0], rows[i + 1][j2][0], rows[i + 1][j][0])
            mq, uq = _face_mat(fq)
            g.face(fq, mq, uq)


def _add_chibi_helmet(g: pk.PbrGeo, hc: Vector) -> None:
    """Oversized glossy retro-aero chibi helmet + pushed-up chunky goggles + rear LED."""
    bone_w = {"Head": 1.0}
    rx = HEAD_RX * 1.13
    ry = HEAD_RY * 1.16
    rz = HEAD_RZ * 1.05
    segs = 28
    # Dome spanning from tilt line upward so the big cute face shows cleanly underneath!
    lat_rows = []
    n_rings = 10
    for i in range(n_rings + 1):
        t = i / n_rings
        phi = -0.14 + t * (math.pi * 0.5 + 0.14)
        cp, sp = math.cos(phi), math.sin(phi)
        # Slight aero tail stretch toward +Y
        row = []
        for j in range(segs):
            th = 2.0 * math.pi * j / segs
            sy_pos = math.sin(th)
            # Tilt back slightly so bangs & big eyes peek out!
            y_off = ry * cp * sy_pos + (0.045 * max(0.0, sy_pos) * (1.0 - t) if sy_pos > 0 else 0.0)
            z_off = rz * sp + 0.025 + 0.045 * max(0.0, -sy_pos) * (1.0 - t)
            x_off = rx * cp * math.cos(th)
            vi = g.vert(hc + Vector((x_off, y_off, z_off)))
            g.weight(vi, bone_w)
            row.append((vi, x_off, y_off))
        lat_rows.append(row)
    # Close inner rim bottom cap slightly indented so helmet looks solid thick shell
    inner_row = []
    for j in range(segs):
        vi0, x0, y0 = lat_rows[0][j]
        p0 = Vector(g.verts[vi0])
        pi = g.vert(Vector((hc.x + x0 * 0.85, hc.y + y0 * 0.85, p0.z + 0.015)))
        g.weight(pi, bone_w)
        inner_row.append(pi)
    for j in range(segs):
        j2 = (j + 1) % segs
        g.face((inner_row[j], inner_row[j2], lat_rows[0][j2][0], lat_rows[0][j][0]), "MAT_DarkMetal")
    pole_n = g.vert(hc + Vector((0, 0.01, rz + 0.026)))
    g.weight(pole_n, bone_w)
    for i in range(n_rings - 1):
        for j in range(segs):
            j2 = (j + 1) % segs
            x_avg = 0.25 * (lat_rows[i][j][1] + lat_rows[i][j2][1] + lat_rows[i + 1][j2][1] + lat_rows[i + 1][j][1])
            mat = "MAT_WhiteTrim" if abs(x_avg) < 0.042 else "MAT_TeamFabric"
            g.face((lat_rows[i][j][0], lat_rows[i][j2][0], lat_rows[i + 1][j2][0], lat_rows[i + 1][j][0]), mat)
    for j in range(segs):
        j2 = (j + 1) % segs
        x_avg = 0.5 * (lat_rows[-1][j][1] + lat_rows[-1][j2][1])
        mat = "MAT_WhiteTrim" if abs(x_avg) < 0.042 else "MAT_TeamFabric"
        g.face((lat_rows[-1][j][0], lat_rows[-1][j2][0], pole_n), mat)

    # Dark sculpted racing vents along crown sides
    for sx in (-1.0, 1.0):
        for vy, vz in ((-0.06, 0.20), (0.04, 0.205)):
            _add_weighted_sphere(g, hc + Vector((sx * 0.095, vy, vz)), 0.026, 0.046, 0.012, "MAT_DarkMetal", bone_w, segs=8, rings=5)

    # Pushed-up chunky racing goggles sitting across helmet brow!
    goggle_y = -ry * 0.87
    goggle_z = 0.095
    # Thick rubber strap wrapping helmet sides
    strap_pts = []
    for k in range(17):
        a = math.radians(-165 + k * (330 / 16.0))
        strap_pts.append(hc + Vector((math.sin(a) * (rx + 0.012), -math.cos(a) * (ry + 0.012), goggle_z + 0.010 * math.cos(a))))
    _add_weighted_tube(g, strap_pts, [0.022] * len(strap_pts), 8, "MAT_Rubber", [bone_w] * len(strap_pts))
    # Big chunky dual-lens frame & glossy reflective cyan lenses!
    for sx in (-1.0, 1.0):
        gc = hc + Vector((sx * 0.072, goggle_y - 0.028, goggle_z + 0.008))
        _add_weighted_sphere(g, gc, 0.068, 0.036, 0.056, "MAT_Rubber", bone_w, segs=14, rings=8)
        _add_weighted_sphere(g, gc + Vector((0, -0.020, 0)), 0.054, 0.022, 0.044, "MAT_GoggleLens", bone_w, segs=14, rings=8)
    _add_weighted_sphere(g, hc + Vector((0, goggle_y - 0.030, goggle_z + 0.006)), 0.026, 0.024, 0.022, "MAT_Rubber", bone_w, segs=8, rings=6)

    # Glowing rear safety LED on back of helmet
    led_c = hc + Vector((0, ry * 1.05, 0.055))
    _add_weighted_sphere(g, led_c, 0.026, 0.016, 0.018, "MAT_Taillight", bone_w, segs=8, rings=6)


def build_rider(layout: dict) -> pk.PbrGeo:
    g = pk.PbrGeo(default_box_uv=1.8)
    pe = layout["pelvis_end"]
    se = layout["spine_end"]
    ce = layout["chest_end"]
    ne = layout["neck_end"]
    hc = layout["head_center"]
    td = layout["torso_dir"]

    # --- Chubby smooth rounded pelvis & shorts ---
    _add_weighted_sphere(g, Vector((0, 0.01, 0.01)), 0.145, 0.132, 0.118, "MAT_Shorts", {"Pelvis": 1.0}, segs=16, rings=10)
    # Continuous smooth torso (shorts rim -> jersey -> white stripe -> collar)
    _add_weighted_tube(
        g,
        [Vector((0, 0, 0.03)), pe, lerp_vec(pe, se, 0.5), se, lerp_vec(se, ce, 0.55), ce],
        [0.132, 0.144, 0.150, 0.156, 0.146, 0.120],
        18,
        "MAT_TeamFabric",
        [
            {"Pelvis": 1.0},
            {"Pelvis": 0.75, "Spine": 0.25},
            {"Spine": 1.0},
            {"Spine": 0.5, "Chest": 0.5},
            {"Chest": 1.0},
            {"Chest": 0.9, "Neck": 0.1},
        ],
        sx=1.08,
        sy=0.92,
    )
    # Crisp white chest racing band + back pocket badge
    band0 = lerp_vec(se, ce, 0.22)
    band1 = lerp_vec(se, ce, 0.44)
    _add_weighted_tube(
        g,
        [band0, band1],
        [0.160, 0.155],
        18,
        "MAT_WhiteTrim",
        [{"Chest": 1.0}, {"Chest": 1.0}],
        cap_start=False,
        cap_end=False,
        sx=1.08,
        sy=0.92,
    )
    # Back jersey pocket pill
    _add_weighted_sphere(g, pe + Vector((0, 0.135, 0.03)), 0.088, 0.034, 0.044, "MAT_Shorts", {"Pelvis": 0.4, "Spine": 0.6}, segs=10, rings=6)

    # Neck
    _add_weighted_tube(
        g,
        [ce - td * 0.02, ne + Vector((0, 0, 0.025))],
        [0.068, 0.062],
        12,
        "MAT_Skin",
        [{"Chest": 0.4, "Neck": 0.6}, {"Neck": 0.6, "Head": 0.4}],
    )
    # Cute white jersey collar ring
    _add_weighted_tube(g, [ce - td * 0.015, ce + td * 0.028], [0.092, 0.078], 14, "MAT_WhiteTrim", [{"Chest": 0.8, "Neck": 0.2}, {"Chest": 0.5, "Neck": 0.5}], cap_start=False, cap_end=False)

    # --- BIG ADORABLE CHIBI HEAD + FACE UV + EARS + HAIR + HELMET ---
    _add_weighted_sphere(g, hc, HEAD_RX, HEAD_RY, HEAD_RZ, "MAT_Skin", {"Head": 1.0}, segs=28, rings=18, face_uv_front=True)
    # Cute round ears
    for sx in (-1.0, 1.0):
        _add_weighted_sphere(g, hc + Vector((sx * (HEAD_RX - 0.008), 0.01, -0.02)), 0.036, 0.032, 0.044, "MAT_Skin", {"Head": 1.0}, segs=10, rings=8)
    # Playful chunky hair bangs peeking above eyes & fluffy ponytail puff at back
    for bx, bz, br in ((-0.08, 0.115, 0.046), (0.0, 0.125, 0.052), (0.08, 0.115, 0.046)):
        _add_weighted_sphere(g, hc + Vector((bx, -HEAD_RY * 0.82, bz)), br, 0.040, 0.040, "MAT_Hair", {"Head": 1.0}, segs=10, rings=6)
    _add_weighted_sphere(g, hc + Vector((0, HEAD_RY * 0.94, -0.06)), 0.068, 0.064, 0.062, "MAT_Hair", {"Head": 1.0}, segs=12, rings=8)
    _add_chibi_helmet(g, hc)

    # --- Smooth continuous arms (blended into torso — ZERO floating ball joints!) ---
    for side, sign in (("L", 1.0), ("R", -1.0)):
        key = "left" if sign > 0 else "right"
        sh = layout[f"shoulder_{key}"]
        el = layout[f"elbow_{key}"]
        wr = layout[f"wrist_{key}"]
        hd = layout[f"hand_dir_{key}"]
        # Short puffy jersey sleeve
        sleeve_end = lerp_vec(sh, el, 0.56)
        _add_weighted_tube(
            g,
            [sh + Vector((-sign * 0.035, 0, 0)), sh, sleeve_end],
            [0.068, 0.066, 0.058],
            12,
            "MAT_TeamFabric",
            [{"Chest": 0.75, f"UpperArm_{side}": 0.25}, {"Chest": 0.35, f"UpperArm_{side}": 0.65}, {f"UpperArm_{side}": 1.0}],
        )
        # Sleeve cuff stripe
        _add_weighted_tube(g, [sleeve_end - (el - sh).normalized() * 0.015, sleeve_end + (el - sh).normalized() * 0.012], [0.060, 0.058], 12, "MAT_WhiteTrim", [{f"UpperArm_{side}": 1.0}, {f"UpperArm_{side}": 1.0}], cap_start=False, cap_end=False)
        # Smooth plump arm (upper arm -> elbow -> wrist)
        _add_weighted_tube(
            g,
            [sleeve_end, el, lerp_vec(el, wr, 0.5), wr],
            [0.050, 0.048, 0.046, 0.042],
            12,
            "MAT_Skin",
            [{f"UpperArm_{side}": 1.0}, {f"UpperArm_{side}": 0.5, f"Forearm_{side}": 0.5}, {f"Forearm_{side}": 1.0}, {f"Forearm_{side}": 0.55, f"Hand_{side}": 0.45}],
        )
        # Cute plump padded cycling glove/mitten
        _add_weighted_sphere(g, wr + hd * 0.048, 0.046, 0.046, 0.044, "MAT_Shorts", {f"Hand_{side}": 1.0}, segs=12, rings=8)
        _add_weighted_tube(g, [wr - hd * 0.015, wr + hd * 0.016], [0.046, 0.046], 10, "MAT_WhiteTrim", [{f"Forearm_{side}": 0.4, f"Hand_{side}": 0.6}, {f"Hand_{side}": 1.0}], cap_start=False, cap_end=False)

    # --- Chubby smooth legs + sporty socks + chunky sneakers ---
    for side, sign in (("L", 1.0), ("R", -1.0)):
        key = "left" if sign > 0 else "right"
        hj = layout[f"hip_joint_{key}"]
        kn = layout[f"knee_{key}"]
        ak = layout[f"ankle_{key}"]
        fd = layout[f"foot_dir_{key}"]
        th_dir = (kn - hj).normalized()
        sh_end = hj + th_dir * (THIGH * 0.58)
        _add_weighted_tube(
            g,
            [hj + Vector((0, 0, 0.03)), lerp_vec(hj, kn, 0.3), sh_end],
            [0.088, 0.082, 0.072],
            12,
            "MAT_Shorts",
            [{"Pelvis": 0.55, f"Thigh_{side}": 0.45}, {f"Thigh_{side}": 1.0}, {f"Thigh_{side}": 1.0}],
        )
        _add_weighted_tube(
            g,
            [sh_end - th_dir * 0.014, sh_end + th_dir * 0.012],
            [0.074, 0.073],
            12,
            "MAT_YellowTrim",
            [{f"Thigh_{side}": 1.0}, {f"Thigh_{side}": 1.0}],
            cap_start=False,
            cap_end=False,
        )
        _add_weighted_tube(
            g,
            [sh_end, kn, lerp_vec(kn, ak, 0.45), ak],
            [0.064, 0.060, 0.056, 0.048],
            12,
            "MAT_Skin",
            [{f"Thigh_{side}": 1.0}, {f"Thigh_{side}": 0.5, f"Shin_{side}": 0.5}, {f"Shin_{side}": 1.0}, {f"Shin_{side}": 0.65, f"Foot_{side}": 0.35}],
        )
        # Cute white crew sock
        _add_weighted_tube(
            g,
            [lerp_vec(kn, ak, 0.66), ak],
            [0.056, 0.050],
            12,
            "MAT_WhiteTrim",
            [{f"Shin_{side}": 1.0}, {f"Shin_{side}": 0.5, f"Foot_{side}": 0.5}],
        )
        # Plump cartoon sneaker!
        shoe_c = ak + fd * (FOOT * 0.46) - Vector((0, 0, 0.004))
        _add_weighted_sphere(g, shoe_c, 0.056, 0.095, 0.044, "MAT_Shorts", {f"Foot_{side}": 1.0}, segs=12, rings=8)
        _add_weighted_sphere(g, shoe_c + Vector((0, 0, -0.025)), 0.058, 0.098, 0.016, "MAT_WhiteTrim", {f"Foot_{side}": 1.0}, segs=12, rings=6)
        _add_weighted_sphere(g, shoe_c + fd * 0.045 + Vector((0, 0, 0.010)), 0.046, 0.044, 0.026, "MAT_YellowTrim", {f"Foot_{side}": 1.0}, segs=10, rings=6)

    return g


# ---------------------------------------------------------------------------
# Pose solver (FK + IK) & Blender 5.3 layered Action writer
# ---------------------------------------------------------------------------


class RiderRig:
    def __init__(self, arm, layout: dict) -> None:
        self.layout = layout
        self.rest = {b.name: b.matrix_local.copy() for b in arm.data.bones}
        self.parent = {b.name: (b.parent.name if b.parent else None) for b in arm.data.bones}
        depth: dict[str, int] = {}
        for b in arm.data.bones:
            d = 0
            p = b.parent
            while p is not None:
                d += 1
                p = p.parent
            depth[b.name] = d
        self.order = [k for k, _ in sorted(depth.items(), key=lambda kv: kv[1])]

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
            cr = carried.to_3x3()
            local = Matrix.Identity(4)
            if name in rot:
                local = (cr.inverted() @ rot[name].to_3x3() @ cr).to_4x4()
            elif name in ("Thigh_L", "Thigh_R"):
                side = "left" if name.endswith("_L") else "right"
                ankle, _fd = legs[side]
                head = carried.translation
                knee, end = two_bone_ik(head, ankle, THIGH, SHIN, Vector((0.0, -1.0, 0.25)))
                ends[name] = end
                local = self._aim(cr, knee - head)
            elif name in ("Shin_L", "Shin_R"):
                target = ends.get(name.replace("Shin", "Thigh"), carried.translation)
                local = self._aim(cr, target - carried.translation)
            elif name in ("Foot_L", "Foot_R"):
                side = "left" if name.endswith("_L") else "right"
                local = self._aim(cr, legs[side][1])
            elif name in ("UpperArm_L", "UpperArm_R"):
                side = "left" if name.endswith("_L") else "right"
                wrist, _hd, pole = arms[side]
                head = carried.translation
                elbow, end = two_bone_ik(head, wrist, UPPER_ARM, FOREARM, pole)
                ends[name] = end
                local = self._aim(cr, elbow - head)
            elif name in ("Forearm_L", "Forearm_R"):
                target = ends.get(name.replace("Forearm", "UpperArm"), carried.translation)
                local = self._aim(cr, target - carried.translation)
            elif name in ("Hand_L", "Hand_R"):
                side = "left" if name.endswith("_L") else "right"
                local = self._aim(cr, arms[side][1])
            if name in move:
                local = Matrix.Translation(cr.inverted() @ Vector(move[name])) @ local
            basis[name] = local
            posed[name] = carried @ local
        return basis

    @staticmethod
    def _aim(cr: Matrix, direction: Vector) -> Matrix:
        cur = cr.col[1].normalized()
        delta = cur.rotation_difference(Vector(direction).normalized()).to_matrix()
        return (cr.inverted() @ delta @ cr).to_4x4()


def _wrist_for(grip: Vector, approach: Vector) -> Vector:
    return grip + approach.normalized() * (HAND * 0.55)


def clip_pose(layout: dict, clip: str, frame: int, frames: int) -> dict:
    spec = layout["spec"]
    hip = layout["hip"]
    bb = layout["bb"]
    pedalling = clip in ("Pedal_Sit", "Pedal_Sprint", "Aero_Tuck")
    angle = 2.0 * math.pi * frame / frames if pedalling else NEUTRAL_CRANK_ANGLE
    phase = 2.0 * math.pi * frame / frames

    def local(pt: Vector) -> Vector:
        return pt - hip

    pose: dict = {"rot": {}, "move": {}, "leg": {}, "arm": {}}
    for side in ("left", "right"):
        ankle, foot_dir = ankle_target(bb, side, angle)
        pose["leg"][side] = (local(ankle), foot_dir)

    grips = layout["grip"]
    approach = Vector((0.0, 0.05, 0.025))
    pb = layout["arm_pole"]

    def set_arms(gmap: dict, ap: Vector = approach, ps: float = 1.0) -> None:
        for side, sign in (("left", 1.0), ("right", -1.0)):
            gr = gmap[side]
            wr = _wrist_for(gr, ap)
            pose["arm"][side] = (local(wr), (gr - wr).normalized(), Vector((sign * pb.x * ps, pb.y, pb.z)))

    lean = math.radians(spec["lean"])
    ls = math.radians(spec["lean_sprint"])
    lt = math.radians(spec["lean_tuck"])

    if clip == "Pedal_Sit":
        set_arms(grips)
        rock = math.sin(phase)
        pose["rot"]["Pelvis"] = rot_y(0.04 * rock) @ rot_z(0.025 * rock)
        pose["rot"]["Spine"] = rot_y(-0.03 * rock)
        pose["rot"]["Chest"] = rot_y(-0.03 * rock) @ rot_x(0.025 * math.sin(2 * phase))
        pose["rot"]["Head"] = rot_y(0.05 * rock) @ rot_x(-0.02)
    elif clip == "Pedal_Sprint":
        set_arms(grips, Vector((0, 0.045, 0.04)), ps=1.2)
        rock = math.sin(phase)
        pose["move"]["Pelvis"] = Vector((0.0, -0.05, 0.035))
        pose["rot"]["Pelvis"] = rot_x((ls - lean) * 0.5) @ rot_y(0.11 * rock) @ rot_z(0.06 * rock)
        pose["rot"]["Chest"] = rot_x((ls - lean) * 0.3) @ rot_y(-0.10 * rock)
        pose["rot"]["Head"] = rot_x(-0.10) @ rot_y(0.08 * rock)
    elif clip == "Aero_Tuck":
        set_arms(layout["grip_tuck"], Vector((0, 0.05, 0.03)), ps=0.7)
        pose["move"]["Pelvis"] = Vector((0.0, 0.015, -0.01))
        pose["rot"]["Pelvis"] = rot_x((lt - lean) * 0.55)
        pose["rot"]["Chest"] = rot_x((lt - lean) * 0.3)
        pose["rot"]["Head"] = rot_x(-0.22)
    elif clip == "Jump_Air":
        p = smooth(math.sin(math.pi * frame / frames))
        set_arms(grips)
        sh_l = layout["shoulder_left"]
        raised = sh_l + Vector((0.14, -0.04, 0.34))
        gl = local(_wrist_for(grips["left"], approach))
        wl = lerp_vec(gl, raised, p)
        pose["arm"]["left"] = (wl, Vector((0.1, -0.2, 1.0)).normalized(), Vector((pb.x, pb.y + 0.3, pb.z + 0.3)))
        pose["move"]["Pelvis"] = Vector((0, -0.015 * p, 0.04 * p))
        pose["rot"]["Head"] = rot_x(-0.14 * p) @ rot_z(0.16 * p)
    elif clip == "Hit_Spin":
        p = smooth(math.sin(math.pi * frame / frames))
        w1 = math.sin(2.0 * phase)
        w2 = math.sin(2.0 * phase + 1.4)
        set_arms(grips)
        for side, sign, w in (("left", 1.0, w1), ("right", -1.0, w2)):
            base = _wrist_for(grips[side], approach)
            flung = base + Vector((sign * 0.16, 0.05, 0.24)) * (0.55 + 0.45 * w) * p
            pose["arm"][side] = (local(lerp_vec(base, flung, p)), Vector((sign * 0.4, -0.3, 0.86)).normalized(), Vector((sign * pb.x, pb.y + 0.3, pb.z + 0.4)))
        pose["rot"]["Pelvis"] = rot_z(0.28 * p * w1)
        pose["rot"]["Chest"] = rot_z(-0.24 * p * w1) @ rot_y(-0.12 * p * w2)
        pose["rot"]["Head"] = rot_z(0.22 * p * w2)
    elif clip == "Celebrate":
        wave = math.sin(phase)
        bob = 0.5 - 0.5 * math.cos(phase)
        for side, sign in (("left", 1.0), ("right", -1.0)):
            sh = layout[f"shoulder_{side}"]
            raised = sh + Vector((sign * (0.14 + 0.08 * wave), -0.03, 0.36 + 0.04 * bob))
            pose["arm"][side] = (raised, Vector((sign * 0.2, -0.1, 1.0)).normalized(), Vector((sign * 0.9, 0.2, -0.2)))
        pose["move"]["Pelvis"] = Vector((0.0, 0.0, 0.025 * bob))
        pose["rot"]["Chest"] = rot_x(-0.08) @ rot_y(0.06 * wave)
        pose["rot"]["Head"] = rot_x(-0.12) @ rot_y(-0.10 * wave)
    return pose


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
                m = basis[bone]
                q = m.to_quaternion()
                prev = tracks[bone][-1][0] if tracks[bone] else None
                if prev is not None and prev.dot(q) < 0.0:
                    q.negate()
                tracks[bone].append((q.copy(), m.translation.copy()))
        for bone in bone_names:
            pb = arm.pose.bones[bone]
            pb.rotation_mode = "QUATERNION"
            has_move = any(abs(loc.length) > 1e-6 for _q, loc in tracks[bone])
            for idx in range(4):
                fc = action.fcurve_ensure_for_datablock(arm, f'pose.bones["{bone}"].rotation_quaternion', index=idx, group_name=bone)
                for frame, (q, _l) in enumerate(tracks[bone]):
                    kp = fc.keyframe_points.insert(frame, float(q[idx]))
                    kp.interpolation = "LINEAR"
                fc.update()
            if has_move:
                for idx in range(3):
                    fc = action.fcurve_ensure_for_datablock(arm, f'pose.bones["{bone}"].location', index=idx, group_name=bone)
                    for frame, (_q, l) in enumerate(tracks[bone]):
                        kp = fc.keyframe_points.insert(frame, float(l[idx]))
                        kp.interpolation = "LINEAR"
                    fc.update()
        ad.action = None
        tr = ad.nla_tracks.new()
        tr.name = name
        st = tr.strips.new(name, 0, action)
        st.action_frame_start = 0.0
        st.action_frame_end = float(frames)
        st.frame_start = 0.0
        st.frame_end = float(frames)
    ad.action = None
    for tr in ad.nla_tracks:
        tr.mute = tr.name != "Pedal_Sit"
    for pb in arm.pose.bones:
        pb.location = (0, 0, 0)
        pb.rotation_quaternion = (1, 0, 0, 0)
        pb.scale = (1, 1, 1)


def _attach(obj, parent) -> None:
    obj.parent = parent


def build_vehicle(spec: dict, path: Path) -> None:
    scene = gray.reset_scene()
    scene["display_name"] = spec["display"]
    scene["vehicle_style"] = spec["style"]
    scene.render.fps = FPS
    mats = make_vehicle_materials(spec["style"])
    layout = compute_layout(spec)

    root = gray.add_empty("Bike_Root", (0, 0, 0), display_size=0.35)
    root["display_name"] = spec["display"]

    frame_obj = _add_frame(layout).to_object("Frame_Body", mats)
    _attach(frame_obj, root)

    wr_geo = pk.PbrGeo(default_box_uv=2.0)
    _add_wheel_geo(wr_geo, spec, with_cassette=True)
    wr_obj = wr_geo.to_object("Wheel_Rear", mats, location=layout["rear_axle"])
    _attach(wr_obj, root)

    crank_obj = _add_crankset(layout).to_object("Crankset", mats, location=layout["bb"])
    _attach(crank_obj, root)

    fork_obj = _add_fork(layout).to_object("Fork_Handlebar", mats, location=layout["fork_origin"])
    _attach(fork_obj, root)

    wf_geo = pk.PbrGeo(default_box_uv=2.0)
    _add_wheel_geo(wf_geo, spec, with_cassette=False)
    wf_obj = wf_geo.to_object("Wheel_Front", mats, location=layout["front_axle"] - layout["fork_origin"])
    _attach(wf_obj, fork_obj)

    gray.add_empty("Mount_FX_Boost", (0.0, 0.72, 0.50), parent=root, display_size=0.15)

    arm_data = bpy.data.armatures.new("Rider_Armature")
    arm = bpy.data.objects.new("Rider_Armature", arm_data)
    scene.collection.objects.link(arm)
    arm.parent = root
    arm.location = layout["hip"]
    bpy.context.view_layer.objects.active = arm
    arm.select_set(True)
    bpy.ops.object.mode_set(mode="EDIT")
    ebs = {}
    for bname, head, tail, pname, udef in layout["bones"]:
        eb = arm_data.edit_bones.new(bname)
        eb.head = Vector(head)
        eb.tail = Vector(tail)
        eb.use_deform = udef
        if pname:
            eb.parent = ebs[pname]
            eb.use_connect = False
        ebs[bname] = eb
    bpy.ops.object.mode_set(mode="OBJECT")

    rider = build_rider(layout).to_object("Rider_Mesh", mats, armature_obj=arm)

    mount_hat = gray.add_empty("Mount_Hat", (0, 0, 0), display_size=0.14)
    mount_hat.parent = arm
    mount_hat.parent_type = "BONE"
    mount_hat.parent_bone = "Head"
    bpy.context.view_layer.update()
    # Seat hats snug on the big adorable chibi helmet crown!
    helmet_top = layout["hip"] + layout["head_center"] + Vector((0.0, 0.015, HEAD_RZ * 1.05 + 0.025 - 0.055))
    mount_hat.matrix_world = Matrix.Translation(helmet_top)
    bpy.context.view_layer.update()

    write_clips(arm, layout)
    scene.frame_set(0)
    bpy.context.view_layer.update()
    gray.save_blend(path)
    print(f"[formal_vehicle] saved chibi PBR {spec['id']} -> {path}")
