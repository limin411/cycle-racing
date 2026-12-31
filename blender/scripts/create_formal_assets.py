#!/usr/bin/env python3
"""Create Phase 3 formal low-poly .blend assets for cycle-racing (Blender 5.3).

Usage::

    /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup \\
        --python blender/scripts/create_formal_assets.py [-- --only vehicles|props|tracks|all]

Outputs (self-contained packed palette textures):

* ``blender/vehicles/road_bike.blend``      — formal road bike + rider (6 NLA clips)
* ``blender/vehicles/mountain_bike.blend``  — formal mountain bike + rider (6 NLA clips)
* ``blender/tracks/sunny_seaside.blend``    — sunny seaside circuit (day)
* ``blender/tracks/neon_city.blend``        — neon city overpass (night)
* ``blender/props/*.blend``                 — formal items, hats and themed decor

Follows 03-blender-asset-spec.md / 04-blender-export-pipeline.md; every .blend
is validated by ``common.validator`` before export via scripts/build-assets.mjs.
"""

from __future__ import annotations

import math
import sys
import traceback
from pathlib import Path

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

import bpy  # noqa: E402
from mathutils import Matrix, Vector  # noqa: E402

import create_graybox_samples as gray  # noqa: E402
import generate_palette as gp  # noqa: E402
from common.spline import (  # noqa: E402
    build_cumulative_lengths,
    sample_at_arclength,
    sample_curve_control_points,
)
from export_track import build_frames  # noqa: E402

REPO_ROOT = Path(__file__).resolve().parents[2]
BLENDER_DIR = REPO_ROOT / "blender"
PALETTE_DIR = BLENDER_DIR / "palettes"
VEHICLES_DIR = BLENDER_DIR / "vehicles"
TRACKS_DIR = BLENDER_DIR / "tracks"
PROPS_DIR = BLENDER_DIR / "props"

FPS = 30
MeshBuilder = gray.MeshBuilder
PALETTE_UV = gp.PALETTE_UV


# ===========================================================================
# Small geometry helpers on top of MeshBuilder
# ===========================================================================


def add_ring(mb: MeshBuilder, r_outer: float, r_inner: float, half_w: float, segments: int, material: str, color: str) -> None:
    """Annular cylinder around local X (wheel tyre / rim), centred at origin."""
    uv = PALETTE_UV[color]
    for i in range(segments):
        a0 = 2.0 * math.pi * i / segments
        a1 = 2.0 * math.pi * (i + 1) / segments
        def pt(x, r, a):
            return (x, r * math.cos(a), r * math.sin(a))
        o_l0, o_l1 = pt(-half_w, r_outer, a0), pt(-half_w, r_outer, a1)
        o_r0, o_r1 = pt(half_w, r_outer, a0), pt(half_w, r_outer, a1)
        i_l0, i_l1 = pt(-half_w, r_inner, a0), pt(-half_w, r_inner, a1)
        i_r0, i_r1 = pt(half_w, r_inner, a0), pt(half_w, r_inner, a1)
        # outer tread
        mb.add_quad([o_l0, o_l1, o_r1, o_r0], material, uv)
        # inner wall
        mb.add_quad([i_l1, i_l0, i_r0, i_r1], material, uv)
        # left cap (normal -X)
        mb.add_quad([o_l1, o_l0, i_l0, i_l1], material, uv)
        # right cap (normal +X)
        mb.add_quad([o_r0, o_r1, i_r1, i_r0], material, uv)


def add_cone_z(mb: MeshBuilder, center_xy, z0: float, z1: float, r0: float, r1: float, segments: int, material: str, color: str) -> None:
    """Tapered n-gon frustum with bottom/top caps (reuse wheel/trunk shapes)."""
    mb.add_frustum_z(center_xy, z0, z1, r0, r1, segments, material, color)


def add_prism_axis(mb: MeshBuilder, center, axis, radius, length, segments, material, color) -> None:
    mb.add_prism(center, axis, radius, length, segments, material, color)


def make_emissive_material(name: str, base_rgb, emission_rgb, strength: float = 1.5):
    mat, _nt, bsdf = gray._new_principled(name)
    mat.use_backface_culling = True
    bsdf.inputs["Base Color"].default_value = (*base_rgb, 1.0)
    bsdf.inputs["Roughness"].default_value = 0.3
    bsdf.inputs["Emission Color"].default_value = (*emission_rgb, 1.0)
    bsdf.inputs["Emission Strength"].default_value = strength
    return mat


def add_gable_roof(mb: MeshBuilder, center, half_x, half_y, z0, height, material, color) -> None:
    """Low-poly gable roof on top of a box (two sloped quads + two triangles)."""
    cx, cy = center
    uv = PALETTE_UV[color]
    a = Vector((cx - half_x, cy - half_y, z0))
    b = Vector((cx + half_x, cy - half_y, z0))
    c = Vector((cx + half_x, cy + half_y, z0))
    d = Vector((cx - half_x, cy + half_y, z0))
    r0 = Vector((cx, cy - half_y, z0 + height))
    r1 = Vector((cx, cy + half_y, z0 + height))
    mb.add_quad([a, b, r0], material, uv)
    mb.add_quad([a, r0, r1, d], material, uv)
    mb.add_quad([b, c, r1, r0], material, uv)
    mb.add_quad([c, d, r1], material, uv)


def add_wheel(mb: MeshBuilder, radius: float, tire_width: float, rim_color: str = "metal_steel", hub_color: str = "metal_dark_steel") -> None:
    # Tyre ring + rim ring + hub + 8 spokes, all centred on the origin and
    # symmetric in Y/Z so validator wheel roundness/origin checks pass.
    add_ring(mb, radius, radius * 0.78, tire_width * 0.5, 16, "MAT_Palette", "bike_rubber")
    add_ring(mb, radius * 0.77, radius * 0.64, tire_width * 0.30, 16, "MAT_Palette", rim_color)
    add_prism_axis(mb, (0, 0, 0), (1, 0, 0), radius * 0.13, tire_width * 1.25, 8, "MAT_Palette", hub_color)
    for k in range(8):
        ang = 2.0 * math.pi * k / 8.0
        cy, cz = math.cos(ang), math.sin(ang)
        r0 = radius * 0.14
        r1 = radius * 0.65
        mb.add_bar((0.0, cy * r0, cz * r0), (0.0, cy * r1, cz * r1), radius * 0.028, "MAT_Palette", rim_color)


# ===========================================================================
# Vehicle + rider
# ===========================================================================

BONE_DEFS = [
    ("Pelvis", (0.0, 0.0, 0.0), (0.0, 0.0, 0.12), None, True),
    ("Spine", (0.0, 0.0, 0.12), (0.0, -0.08, 0.26), "Pelvis", True),
    ("Chest", (0.0, -0.08, 0.26), (0.0, -0.15, 0.38), "Spine", True),
    ("Neck", (0.0, -0.15, 0.38), (0.0, -0.17, 0.45), "Chest", True),
    ("Head", (0.0, -0.17, 0.45), (0.0, -0.18, 0.57), "Neck", True),
    ("Clavicle_L", (0.06, -0.11, 0.36), (0.16, -0.12, 0.36), "Chest", True),
    ("UpperArm_L", (0.16, -0.12, 0.36), (0.21, -0.42, 0.22), "Clavicle_L", True),
    ("Forearm_L", (0.21, -0.42, 0.22), (0.25, -0.60, 0.07), "UpperArm_L", True),
    ("Hand_L", (0.25, -0.60, 0.07), (0.25, -0.66, 0.05), "Forearm_L", True),
    ("Clavicle_R", (-0.06, -0.11, 0.36), (-0.16, -0.12, 0.36), "Chest", True),
    ("UpperArm_R", (-0.16, -0.12, 0.36), (-0.21, -0.42, 0.22), "Clavicle_R", True),
    ("Forearm_R", (-0.21, -0.42, 0.22), (-0.25, -0.60, 0.07), "UpperArm_R", True),
    ("Hand_R", (-0.25, -0.60, 0.07), (-0.25, -0.66, 0.05), "Forearm_R", True),
    ("Thigh_L", (0.09, 0.01, 0.0), (0.10, -0.16, -0.27), "Pelvis", True),
    ("Shin_L", (0.10, -0.16, -0.27), (0.10, -0.06, -0.57), "Thigh_L", True),
    ("Foot_L", (0.10, -0.06, -0.57), (0.10, -0.20, -0.57), "Shin_L", True),
    ("Thigh_R", (-0.09, 0.01, 0.0), (-0.10, -0.16, -0.27), "Pelvis", True),
    ("Shin_R", (-0.10, -0.16, -0.27), (-0.10, -0.06, -0.57), "Thigh_R", True),
    ("Foot_R", (-0.10, -0.06, -0.57), (-0.10, -0.20, -0.57), "Shin_R", True),
    ("CTRL_Test", (0.0, 0.36, 0.10), (0.0, 0.46, 0.34), None, False),
]

VEHICLE_SPECS = [
    {
        "id": "road_bike",
        "display": "追风公路车",
        "wheel_radius": 0.34,
        "tire_width": 0.075,
        "rear_axle": Vector((0.0, 0.56, 0.34)),
        "front_axle": Vector((0.0, -0.54, 0.34)),
        "fork_location": Vector((0.0, -0.42, 0.82)),
        "crank_center": Vector((0.0, 0.06, 0.31)),
        "armature_location": Vector((0.0, 0.18, 0.97)),
        "style": "road",
    },
    {
        "id": "mountain_bike",
        "display": "山野山地车",
        "wheel_radius": 0.36,
        "tire_width": 0.17,
        "rear_axle": Vector((0.0, 0.57, 0.36)),
        "front_axle": Vector((0.0, -0.55, 0.36)),
        "fork_location": Vector((0.0, -0.42, 0.86)),
        "crank_center": Vector((0.0, 0.06, 0.32)),
        "armature_location": Vector((0.0, 0.18, 0.99)),
        "style": "mountain",
    },
]


def build_frame_builder(spec: dict) -> MeshBuilder:
    b = MeshBuilder()
    style = spec["style"]
    r = spec["wheel_radius"]
    ra = spec["rear_axle"]
    fa = spec["front_axle"]
    crank = spec["crank_center"]
    head_top = Vector((0.0, -0.38, 0.94 if style == "road" else 0.98))
    head_bottom = Vector((0.0, -0.42, 0.72 if style == "road" else 0.80))
    seat_top = Vector((0.0, 0.17, 0.90 if style == "road" else 0.96))
    seat_post_top = seat_top + Vector((0.0, 0.03, 0.14 if style == "road" else 0.12))
    thick = 0.026 if style == "road" else 0.036
    # main triangle
    b.add_bar(seat_top, head_top, thick, "MAT_TeamColor")
    b.add_bar(seat_top, crank, thick * 1.05, "MAT_TeamColor")
    b.add_bar(crank, head_bottom, thick * 1.15, "MAT_TeamColor")
    b.add_bar(head_top, head_bottom, thick * 1.2, "MAT_TeamColor")
    # head tube collar + seat post
    b.add_box(head_top, (0.055, 0.05, 0.035), "MAT_Palette", "metal_steel")
    b.add_bar(seat_top, seat_post_top, 0.020 if style == "road" else 0.024, "MAT_Palette", "metal_dark_steel")
    # saddle (narrow nose pointing -Y)
    b.add_box(seat_post_top + Vector((0, -0.03, 0.012)), (0.075 if style == "road" else 0.085, 0.14, 0.022), "MAT_Palette", "rubber_black")
    # rear triangle: chain stays + seat stays
    for sx in (-0.058, 0.058):
        b.add_bar((sx, crank.y, crank.z), (sx * 1.05, ra.y, ra.z), 0.017 if style == "road" else 0.024, "MAT_TeamColor")
        b.add_bar((sx * 0.75, seat_top.y, seat_top.z - 0.04), (sx * 1.05, ra.y, ra.z), 0.015 if style == "road" else 0.022, "MAT_TeamColor")
    # chain + rear dropout + kickstand detail
    b.add_bar((0.04, crank.y, crank.z), (0.04, ra.y, ra.z), 0.012, "MAT_Palette", "metal_dark_steel")
    b.add_box((0, ra.y, ra.z), (0.085, 0.035, 0.035), "MAT_Palette", "metal_dark_steel")
    # bottle / frame accents
    if style == "road":
        b.add_prism((0.0, -0.02, 0.62), (0.0, 0.12, 0.99), 0.038, 0.18, 6, "MAT_Palette", "team_mint_green")
        b.add_box((0.0, 0.08, 0.45), (0.035, 0.10, 0.045), "MAT_Palette", "metal_steel")  # aero chainring guard
    else:
        b.add_box((0.0, 0.02, 0.60), (0.10, 0.11, 0.11), "MAT_Palette", "bike_olive")  # frame bag
        b.add_box((0.0, 0.02, 0.71), (0.11, 0.025, 0.022), "MAT_Palette", "team_sun_yellow")
        b.add_prism((-0.07, 0.0, 0.45), (0.0, 0.1, 0.99), 0.038, 0.16, 6, "MAT_Palette", "team_sky")
    return b


def build_fork_builder(spec: dict) -> MeshBuilder:
    b = MeshBuilder()
    style = spec["style"]
    fork_loc = spec["fork_location"]
    front_local = spec["front_axle"] - fork_loc
    thick = 0.020 if style == "road" else 0.030
    # crown
    b.add_box((0.0, -0.02, 0.02), (0.095, 0.038, 0.04), "MAT_TeamColor")
    # fork blades
    for sx in (-0.062, 0.062):
        b.add_bar((sx, 0.0, 0.04), (sx, front_local.y, front_local.z), thick, "MAT_TeamColor")
    if style == "mountain":
        # visible suspension sliders + bridge
        for sx in (-0.062, 0.062):
            b.add_box((sx, front_local.y * 0.55, 0.18), (0.028, 0.032, 0.13), "MAT_Palette", "metal_steel")
        b.add_box((0.0, front_local.y * 0.55, 0.25), (0.085, 0.022, 0.025), "MAT_Palette", "metal_dark_steel")
    # stem + handlebar
    b.add_bar((0.0, 0.0, 0.06), (0.0, -0.04, 0.24 if style == "road" else 0.28), 0.022, "MAT_Palette", "metal_dark_steel")
    bar_z = 0.25 if style == "road" else 0.30
    bar_y = -0.04 if style == "road" else -0.02
    if style == "road":
        # drop handlebar: horizontal tops + curved drops
        b.add_bar((-0.25, bar_y, bar_z), (0.25, bar_y, bar_z), 0.017, "MAT_Palette", "metal_dark_steel")
        for sx in (-1.0, 1.0):
            b.add_bar((sx * 0.25, bar_y, bar_z), (sx * 0.26, bar_y - 0.08, bar_z - 0.02), 0.016, "MAT_Palette", "metal_dark_steel")
            b.add_bar((sx * 0.26, bar_y - 0.08, bar_z - 0.02), (sx * 0.26, bar_y - 0.13, bar_z - 0.14), 0.015, "MAT_Palette", "metal_dark_steel")
            b.add_box((sx * 0.26, bar_y - 0.14, bar_z - 0.16), (0.022, 0.055, 0.020), "MAT_Palette", "rubber_black")
        b.add_box((0.0, bar_y, bar_z), (0.045, 0.026, 0.024), "MAT_Palette", "rubber_black")
    else:
        b.add_bar((-0.31, bar_y, bar_z), (0.31, bar_y, bar_z), 0.020, "MAT_Palette", "metal_dark_steel")
        for sx in (-1.0, 1.0):
            b.add_bar((sx * 0.24, bar_y, bar_z), (sx * 0.31, bar_y, bar_z), 0.024, "MAT_Palette", "rubber_black")
            b.add_bar((sx * 0.31, bar_y, bar_z), (sx * 0.33, bar_y + 0.05, bar_z + 0.02), 0.018, "MAT_Palette", "team_sun_yellow")
        b.add_box((0.0, bar_y, bar_z), (0.07, 0.035, 0.028), "MAT_Palette", "metal_steel")
    return b


def build_crankset_builder(spec: dict) -> MeshBuilder:
    b = MeshBuilder()
    style = spec["style"]
    ring_r = 0.10 if style == "road" else 0.09
    arm = 0.165
    b.add_prism((0.048, 0, 0), (1, 0, 0), ring_r, 0.012, 12, "MAT_Palette", "metal_steel")
    b.add_prism((0.0, 0, 0), (1, 0, 0), 0.032, 0.16, 8, "MAT_Palette", "metal_dark_steel")
    for sx in (1.0, -1.0):
        b.add_bar((sx * 0.07, 0, 0), (sx * 0.07, 0, sx * arm), 0.016, "MAT_Palette", "metal_dark_steel")
        b.add_box((sx * 0.11, 0, sx * arm), (0.055, 0.045, 0.012), "MAT_Palette", "rubber_black")
    return b


def build_rider_builder():
    """Rider mesh in armature-local coords with per-bone vertex groups."""
    b = MeshBuilder()
    groups: list[tuple[str, list[int]]] = []

    def begin():
        return len(b.verts)

    def end(bone_name: str, start: int):
        groups.append((bone_name, list(range(start, len(b.verts)))))

    # torso: jersey + shoulders + stripe
    s = begin()
    b.add_bar((0.0, 0.03, 0.05), (0.0, -0.10, 0.32), 0.112, "MAT_TeamColor")
    b.add_bar((0.0, -0.10, 0.32), (0.0, -0.14, 0.38), 0.118, "MAT_TeamColor")
    b.add_box((0.0, 0.01, 0.10), (0.095, 0.035, 0.055), "MAT_Palette", "line_white")
    b.add_box((0.0, -0.11, 0.33), (0.11, 0.02, 0.035), "MAT_TeamColor")
    end("Chest", s)
    # hips / shorts
    s = begin()
    b.add_box((0.0, 0.03, 0.02), (0.125, 0.095, 0.065), "MAT_Palette", "asphalt_dark")
    b.add_box((0.0, -0.07, 0.02), (0.10, 0.03, 0.045), "MAT_Palette", "team_sun_yellow")
    end("Pelvis", s)
    # neck
    s = begin()
    b.add_bar((0.0, -0.16, 0.39), (0.0, -0.17, 0.46), 0.038, "MAT_Palette", "skin_light")
    end("Neck", s)
    # head + aero helmet + visor
    s = begin()
    b.add_box((0.0, -0.18, 0.49), (0.082, 0.088, 0.072), "MAT_Palette", "skin_light")
    b.add_box((0.0, -0.18, 0.535), (0.115, 0.135, 0.065), "MAT_TeamColor")
    b.add_box((0.0, -0.245, 0.535), (0.10, 0.075, 0.045), "MAT_TeamColor")
    b.add_box((0.0, -0.315, 0.51), (0.075, 0.012, 0.028), "MAT_Palette", "rubber_black")
    b.add_box((0.0, -0.18, 0.61), (0.045, 0.095, 0.018), "MAT_Palette", "line_white")
    end("Head", s)

    for side, sx in (("L", 1.0), ("R", -1.0)):
        s = begin()
        b.add_bar((sx * 0.16, -0.12, 0.36), (sx * 0.21, -0.42, 0.22), 0.040, "MAT_TeamColor")
        b.add_box((sx * 0.17, -0.18, 0.34), (0.04, 0.04, 0.045), "MAT_TeamColor")
        end(f"UpperArm_{side}", s)
        s = begin()
        b.add_bar((sx * 0.21, -0.42, 0.22), (sx * 0.25, -0.60, 0.07), 0.032, "MAT_Palette", "skin_light")
        b.add_box((sx * 0.225, -0.48, 0.18), (0.036, 0.06, 0.036), "MAT_Palette", "team_sky")
        end(f"Forearm_{side}", s)
        s = begin()
        b.add_bar((sx * 0.25, -0.60, 0.07), (sx * 0.25, -0.66, 0.05), 0.038, "MAT_Palette", "rubber_black")
        end(f"Hand_{side}", s)
        s = begin()
        b.add_bar((sx * 0.09, 0.01, 0.0), (sx * 0.10, -0.16, -0.27), 0.058, "MAT_Palette", "asphalt_dark")
        b.add_box((sx * 0.095, 0.0, -0.04), (0.06, 0.07, 0.045), "MAT_Palette", "asphalt_dark")
        end(f"Thigh_{side}", s)
        s = begin()
        b.add_bar((sx * 0.10, -0.16, -0.27), (sx * 0.10, -0.06, -0.57), 0.045, "MAT_Palette", "skin_light")
        b.add_box((sx * 0.10, -0.14, -0.30), (0.048, 0.05, 0.035), "MAT_Palette", "bike_rubber")
        end(f"Shin_{side}", s)
        s = begin()
        b.add_bar((sx * 0.10, -0.06, -0.57), (sx * 0.10, -0.20, -0.57), 0.045, "MAT_Palette", "rubber_black")
        b.add_box((sx * 0.10, -0.10, -0.575), (0.048, 0.085, 0.032), "MAT_Palette", "team_sun_yellow")
        end(f"Foot_{side}", s)

    return b, groups


def build_vehicle(spec: dict, path: Path) -> None:
    scene = gray.reset_scene()
    scene["display_name"] = spec["display"]
    scene["vehicle_style"] = spec["style"]
    mats = {
        "MAT_Palette": gray.make_palette_material(),
        "MAT_TeamColor": gray.make_team_color_material(),
    }
    root = gray.add_empty("Bike_Root", (0, 0, 0), display_size=0.35)
    root["display_name"] = spec["display"]

    frame = build_frame_builder(spec).to_object("Frame_Body", mats, parent=root, recalc_normals=True)
    rear_wheel = add_wheel_builder(spec).to_object(
        "Wheel_Rear", mats, parent=root, location=spec["rear_axle"], recalc_normals=True
    )
    crankset = build_crankset_builder(spec).to_object(
        "Crankset", mats, parent=root, location=spec["crank_center"], recalc_normals=True
    )
    fork = build_fork_builder(spec).to_object(
        "Fork_Handlebar", mats, parent=root, location=spec["fork_location"], recalc_normals=True
    )
    front_local = spec["front_axle"] - spec["fork_location"]
    wheel_front = add_wheel_builder(spec).to_object(
        "Wheel_Front", mats, parent=fork, location=front_local, recalc_normals=True
    )
    gray.add_empty("Mount_FX_Boost", (0.0, 0.72, 0.55), parent=root, display_size=0.15)

    # Rider armature
    arm_data = bpy.data.armatures.new("Rider_Armature")
    arm = bpy.data.objects.new("Rider_Armature", arm_data)
    scene.collection.objects.link(arm)
    arm.parent = root
    arm.location = spec["armature_location"]
    bpy.context.view_layer.objects.active = arm
    arm.select_set(True)
    bpy.ops.object.mode_set(mode="EDIT")
    edit_bones = {}
    for bone_name, head, tail, parent_name, use_deform in BONE_DEFS:
        eb = arm_data.edit_bones.new(bone_name)
        eb.head = Vector(head)
        eb.tail = Vector(tail)
        eb.use_deform = use_deform
        if parent_name is not None:
            eb.parent = edit_bones[parent_name]
            eb.use_connect = False
        edit_bones[bone_name] = eb
    bpy.ops.object.mode_set(mode="OBJECT")

    rider_builder, groups = build_rider_builder()
    rider = rider_builder.to_object(
        "Rider_Mesh", mats, parent=arm, location=(0, 0, 0), recalc_normals=True
    )
    for bone_name, indices in groups:
        vg = rider.vertex_groups.new(name=bone_name)
        vg.add(indices, 1.0, "REPLACE")
    assigned = sum(len(idx) for _, idx in groups)
    if assigned != len(rider.data.vertices):
        raise RuntimeError(f"Rider_Mesh vertex group coverage {assigned}/{len(rider.data.vertices)}")
    mod = rider.modifiers.new("Armature", "ARMATURE")
    mod.object = arm
    mod.use_vertex_groups = True

    # Mount_Hat bone-parented to Head
    mount_hat = gray.add_empty("Mount_Hat", (0, 0, 0), display_size=0.14)
    mount_hat.parent = arm
    mount_hat.parent_type = "BONE"
    mount_hat.parent_bone = "Head"
    bpy.context.view_layer.update()
    head_bone = arm.data.bones["Head"]
    head_top_world = arm.matrix_world @ head_bone.tail_local
    mount_hat.matrix_world = Matrix.Translation(head_top_world + Vector((0.0, 0.0, 0.015)))
    bpy.context.view_layer.update()

    # Standard 6 NLA animations (layered Action API via graybox helper)
    ad = arm.animation_data_create()
    for name, frames in gray.ANIMATION_SPECS.items():
        gray._write_nla_action(arm, ad, name, frames, gray._anim_spec(name))
    ad.action = None
    for pb in arm.pose.bones:
        pb.location = (0.0, 0.0, 0.0)
        pb.rotation_euler = (0.0, 0.0, 0.0)
        pb.rotation_quaternion = (1.0, 0.0, 0.0, 0.0)
        pb.scale = (1.0, 1.0, 1.0)
    scene.frame_set(0)
    bpy.context.view_layer.update()

    gray.save_blend(path)


def add_wheel_builder(spec: dict) -> MeshBuilder:
    b = MeshBuilder()
    add_wheel(b, spec["wheel_radius"], spec["tire_width"])
    return b


# ===========================================================================
# Props: formal items, hats and themed decor
# ===========================================================================


def normalize_prop(mb: MeshBuilder, mode: str = "bottom") -> None:
    """Centre prop XY (and Z for bottom/centre) so validator origin rules pass."""
    xs = [v[0] for v in mb.verts]
    ys = [v[1] for v in mb.verts]
    zs = [v[2] for v in mb.verts]
    dx = -(min(xs) + max(xs)) * 0.5
    dy = -(min(ys) + max(ys)) * 0.5
    if mode == "center":
        dz = -(min(zs) + max(zs)) * 0.5
    else:
        dz = -min(zs)
    mb.verts = [(x + dx, y + dy, z + dz) for (x, y, z) in mb.verts]


def save_prop(mb: MeshBuilder, prop_id: str, display_name: str, mode: str = "bottom", with_emissive: bool = False) -> None:
    scene = gray.reset_scene()
    scene["display_name"] = display_name
    mats = {"MAT_Palette": gray.make_palette_material()}
    if with_emissive:
        mats["MAT_Emissive_Trim"] = gray.make_emissive_trim_material()
    normalize_prop(mb, mode)
    mb.to_object(prop_id, mats, recalc_normals=True)
    gray.save_blend(PROPS_DIR / f"{prop_id}.blend")


def build_item_box() -> None:
    b = MeshBuilder()
    c = "team_sun_yellow"
    # symmetric floating crate: main cube + darker corner caps + straps + face emblems
    b.add_box((0, 0, 0), (0.34, 0.34, 0.34), "MAT_Palette", c)
    b.add_box((0, 0, 0), (0.365, 0.07, 0.365), "MAT_Palette", "team_red")
    b.add_box((0, 0, 0), (0.07, 0.365, 0.365), "MAT_Palette", "team_red")
    for sx in (-1, 1):
        b.add_box((sx * 0.342, 0, 0), (0.012, 0.16, 0.16), "MAT_Palette", "line_white")
        b.add_box((0, sx * 0.342, 0), (0.16, 0.012, 0.16), "MAT_Palette", "line_white")
    # question-mark style badge on top/front faces (still inside original cube bounds)
    b.add_box((0, 0, 0.342), (0.035, 0.14, 0.012), "MAT_Palette", "team_neon_purple")
    b.add_box((0, 0.15, 0.342), (0.035, 0.035, 0.012), "MAT_Palette", "team_neon_purple")
    b.add_box((0, -0.15, 0.342), (0.035, 0.035, 0.012), "MAT_Palette", "team_neon_purple")
    # small glowing corner studs
    for sx in (-1, 1):
        for sy in (-1, 1):
            for sz in (-1, 1):
                b.add_box((sx * 0.31, sy * 0.31, sz * 0.31), (0.045, 0.045, 0.045), "MAT_Palette", "team_cyan")
    save_prop(b, "item_box", "派对道具箱", "center")


def build_item_banana() -> None:
    b = MeshBuilder()
    # curved low-poly banana: 7 stations along a raised arc, 4-sided loft
    n = 7
    rings = []
    for i in range(n):
        u = i / (n - 1)
        ang = math.radians(198.0 + 144.0 * u)
        rad = 1.0 + 0.18 * math.sin(math.pi * u)
        cx = 0.42 * rad * math.cos(ang)
        cy = 0.42 * rad * math.sin(ang)
        # profile tapers to the tips
        prof = math.sin(math.pi * u) ** 0.55
        width = 0.035 + 0.12 * prof
        thick = 0.035 + 0.11 * prof
        # local tangent/right frame in XY
        tx, ty = -math.sin(ang), math.cos(ang)
        # radial direction from arc center is roughly (cos, sin), but bend around center
        nx, ny = math.cos(ang), math.sin(ang)
        ring = []
        for k in range(4):
            # diamond cross section in (radial, Z): 4 verts
            if k == 0:
                r_off, z = width, 0.0
            elif k == 1:
                r_off, z = 0.0, thick
            elif k == 2:
                r_off, z = -width, 0.0
            else:
                r_off, z = 0.0, -thick * 0.45
            ring.append(b.vert((cx + nx * r_off, cy + ny * r_off, z + 0.26)))
        rings.append(ring)
    uvs = PALETTE_UV["team_sun_yellow"]
    uv_dark = PALETTE_UV["wood_dark"]
    for i in range(n - 1):
        a, c = rings[i], rings[i + 1]
        for k in range(4):
            j = (k + 1) % 4
            uv = uv_dark if (i == 0 or i == n - 2) and k in (0, 2) else uvs
            b.add_face([a[k], a[j], c[j], c[k]], "MAT_Palette", uv)
    b.add_face([rings[0][3], rings[0][2], rings[0][1], rings[0][0]], "MAT_Palette", uv_dark)
    b.add_face([rings[-1][0], rings[-1][1], rings[-1][2], rings[-1][3]], "MAT_Palette", uv_dark)
    # brown stem tip
    b.add_box((0.0, 0.0, 0.22), (0.035, 0.035, 0.05), "MAT_Palette", "wood_dark")
    save_prop(b, "item_banana", "香蕉皮", "bottom")


def build_item_cone() -> None:
    b = MeshBuilder()
    b.add_box((0, 0, 0.035), (0.21, 0.21, 0.035), "MAT_Palette", "rubber_black")
    b.add_box((0, 0, 0.075), (0.18, 0.18, 0.025), "MAT_Palette", "team_vivid_orange")
    b.add_frustum_z((0, 0), 0.08, 0.62, 0.16, 0.035, 12, "MAT_Palette", "team_vivid_orange")
    b.add_frustum_z((0, 0), 0.29, 0.40, 0.116, 0.088, 12, "MAT_Palette", "line_white", cap_bottom=False, cap_top=False)
    b.add_frustum_z((0, 0), 0.62, 0.68, 0.04, 0.028, 8, "MAT_Palette", "team_sun_yellow")
    save_prop(b, "item_cone", "路障雪糕筒", "bottom")


def build_hat_crown() -> None:
    b = MeshBuilder()
    segs = 8
    r_out, r_in = 0.135, 0.108
    z0, z1 = 0.0, 0.10
    for i in range(segs):
        a0 = 2 * math.pi * i / segs
        a1 = 2 * math.pi * (i + 1) / segs
        def p(r, a, z):
            return b.vert((r * math.cos(a), r * math.sin(a), z))
        ob0, ob1, ot0, ot1 = p(r_out, a0, z0), p(r_out, a1, z0), p(r_out, a0, z1), p(r_out, a1, z1)
        ib0, ib1, it0, it1 = p(r_in, a0, z0), p(r_in, a1, z0), p(r_in, a0, z1), p(r_in, a1, z1)
        gold = PALETTE_UV["team_gold"]
        b.add_face([ob0, ob1, ot1, ot0], "MAT_Palette", gold)
        b.add_face([ib1, ib0, it0, it1], "MAT_Palette", gold)
        b.add_face([ot0, ot1, it1, it0], "MAT_Palette", gold)
        b.add_face([ob1, ob0, ib0, ib1], "MAT_Palette", gold)
    # crown spikes
    for k in range(6):
        ang = 2 * math.pi * k / 6
        ca, sa = math.cos(ang), math.sin(ang)
        rc = (r_out + r_in) * 0.5
        base = Vector((ca * rc, sa * rc, z1))
        apex = Vector((ca * rc, sa * rc, z1 + 0.17))
        sx, sy = -sa, ca
        hw = 0.03
        corners = [
            base + Vector((ca, sa, 0)) * hw + Vector((sx, sy, 0)) * hw,
            base + Vector((ca, sa, 0)) * hw - Vector((sx, sy, 0)) * hw,
            base - Vector((ca, sa, 0)) * hw - Vector((sx, sy, 0)) * hw,
            base - Vector((ca, sa, 0)) * hw + Vector((sx, sy, 0)) * hw,
        ]
        gold = PALETTE_UV["team_gold"]
        for ci in range(4):
            b.add_face([b.vert(corners[ci]), b.vert(corners[(ci + 1) % 4]), b.vert(apex)], "MAT_Palette", gold)
    # gems
    for ang in (0.0, 2 * math.pi / 3, 4 * math.pi / 3):
        b.add_box((math.cos(ang) * (r_out + 0.01), math.sin(ang) * (r_out + 0.01), 0.045), (0.025, 0.018, 0.025), "MAT_Palette", "team_red")
    save_prop(b, "hat_crown", "派对皇冠", "bottom")


def build_hat_cap() -> None:
    b = MeshBuilder()
    # 3-tier dome + rounded visor pointing -Y
    b.add_frustum_z((0, 0), 0.0, 0.07, 0.145, 0.150, 10, "MAT_Palette", "team_red")
    b.add_frustum_z((0, 0), 0.07, 0.145, 0.150, 0.115, 10, "MAT_Palette", "team_red")
    b.add_frustum_z((0, 0), 0.145, 0.18, 0.115, 0.055, 10, "MAT_Palette", "team_red")
    # top button
    b.add_prism((0, 0, 0.19), (0, 0, 1), 0.026, 0.025, 8, "MAT_Palette", "team_sun_yellow")
    # visor: wedge at front (-Y)
    y0, y1 = -0.13, -0.34
    z0, z1 = 0.015, 0.035
    hw0, hw1 = 0.135, 0.09
    p = [
        Vector((-hw0, y0, z0)), Vector((hw0, y0, z0)), Vector((hw1, y1, z0 - 0.015)), Vector((-hw1, y1, z0 - 0.015)),
        Vector((-hw0, y0, z1)), Vector((hw0, y0, z1)), Vector((hw1, y1, z1 - 0.015)), Vector((-hw1, y1, z1 - 0.015)),
    ]
    uv = PALETTE_UV["team_sun_yellow"]
    for face in ([0, 1, 2, 3], [7, 6, 5, 4], [0, 4, 5, 1], [1, 5, 6, 2], [2, 6, 7, 3], [3, 7, 4, 0]):
        b.add_face([b.vert(p[i]) for i in face], "MAT_Palette", uv)
    # stripe around base
    b.add_frustum_z((0, 0), 0.045, 0.075, 0.149, 0.151, 10, "MAT_Palette", "line_white", cap_bottom=False, cap_top=False)
    save_prop(b, "hat_cap", "鸭舌帽", "bottom")


def build_hat_helmet() -> None:
    b = MeshBuilder()
    # low-poly aero shell: main tapered shell + rear tail + vents + straps
    b.add_frustum_z((0, 0), 0.0, 0.10, 0.135, 0.145, 10, "MAT_Palette", "team_cyan")
    b.add_frustum_z((0, 0), 0.10, 0.19, 0.145, 0.095, 10, "MAT_Palette", "team_cyan")
    b.add_frustum_z((0, 0), 0.19, 0.225, 0.095, 0.035, 8, "MAT_Palette", "team_ocean_blue")
    # elongated front/rear tail
    b.add_box((0, -0.08, 0.11), (0.09, 0.12, 0.055), "MAT_Palette", "team_cyan")
    b.add_box((0, 0.095, 0.11), (0.075, 0.075, 0.045), "MAT_Palette", "team_ocean_blue")
    # white center stripe
    b.add_box((0, -0.005, 0.202), (0.035, 0.125, 0.016), "MAT_Palette", "line_white")
    # vents: dark slots on top sides
    for sx in (-1, 1):
        for yy in (-0.045, 0.04):
            b.add_box((sx * 0.075, yy, 0.17), (0.022, 0.05, 0.018), "MAT_Palette", "rubber_black")
    # chin straps
    for sx in (-1, 1):
        b.add_bar((sx * 0.115, -0.06, 0.055), (sx * 0.10, -0.09, 0.005), 0.012, "MAT_Palette", "rubber_black")
    save_prop(b, "hat_helmet", "骑行头盔", "bottom")


def build_hat_bunny() -> None:
    b = MeshBuilder()
    # headband ring
    segs = 10
    r_out, r_in, z0, z1 = 0.135, 0.115, 0.0, 0.055
    for i in range(segs):
        a0, a1 = 2 * math.pi * i / segs, 2 * math.pi * (i + 1) / segs
        def v(r, a, z):
            return b.vert((r * math.cos(a), r * math.sin(a), z))
        ob0, ob1, ot0, ot1 = v(r_out, a0, z0), v(r_out, a1, z0), v(r_out, a0, z1), v(r_out, a1, z1)
        ib0, ib1, it0, it1 = v(r_in, a0, z0), v(r_in, a1, z0), v(r_in, a0, z1), v(r_in, a1, z1)
        pink = PALETTE_UV["team_pink"]
        b.add_face([ob0, ob1, ot1, ot0], "MAT_Palette", pink)
        b.add_face([ib1, ib0, it0, it1], "MAT_Palette", pink)
        b.add_face([ot0, ot1, it1, it0], "MAT_Palette", pink)
        b.add_face([ob1, ob0, ib0, ib1], "MAT_Palette", pink)
    # two tall ears
    for sx in (-1, 1):
        base_x = sx * 0.075
        ear = MeshBuilder()
        ear.add_frustum_z((0, 0), 0.0, 0.14, 0.042, 0.036, 6, "MAT_Palette", "line_white")
        ear.add_frustum_z((0, 0), 0.14, 0.30, 0.036, 0.018, 6, "MAT_Palette", "line_white")
        inner_start = len(ear.verts)
        ear.add_frustum_z((0, 0), 0.01, 0.25, 0.020, 0.010, 6, "MAT_Palette", "team_pink")
        for vi in range(inner_start, len(ear.verts)):
            x, y, z = ear.verts[vi]
            ear.verts[vi] = (x, y - 0.035, z)
        base_index = len(b.verts)
        for (x, y, z) in ear.verts:
            b.verts.append((x + base_x, y + 0.01, z + 0.045))
        for face, mat, uv in zip(ear.faces, ear.face_material, ear.face_uv):
            b.add_face([base_index + i for i in face], mat, uv)
    save_prop(b, "hat_bunny", "兔耳发箍", "bottom")


def build_tree_palm() -> None:
    b = MeshBuilder()
    # gently leaning trunk made of 4 tapered 6-gon segments
    seg_h = 0.68
    r_base, r_top = 0.18, 0.095
    lean_x, lean_y = 0.0, 0.025
    prev_x, prev_y = 0.0, 0.0
    for i in range(4):
        t0, t1 = i / 4, (i + 1) / 4
        x0, y0 = lean_x * (t0 ** 1.7) * 4, lean_y * (t0 ** 1.7) * 4
        x1, y1 = lean_x * (t1 ** 1.7) * 4, lean_y * (t1 ** 1.7) * 4
        # use prism axis approximated vertical; small lean ignored for simplicity? build frustum and offset verts
        start = len(b.verts)
        b.add_frustum_z((0, 0), 0.0, seg_h, r_base + (r_top - r_base) * t0, r_base + (r_top - r_base) * t1, 6, "MAT_Palette", "wood_brown")
        dx, dy, dz = x1 - x0, y1 - y0, i * seg_h
        for j in range(start, len(b.verts)):
            x, y, z = b.verts[j]
            b.verts[j] = (x + x1, y + y1, z + dz)
    top_x, top_y, top_z = lean_x * 4, lean_y * 4, 4 * seg_h
    # 7 curved frond shells (double-sided solid leaf strip) around the top
    for k in range(7):
        ang = 2 * math.pi * k / 7 + 0.25
        dx, dzside = math.cos(ang), math.sin(ang)
        side = Vector((-math.sin(ang), math.cos(ang), 0.0))
        p0 = Vector((top_x, top_y, top_z))
        # 3 stations along the frond with a droop and serrated width profile
        stations = [
            (0.05, 0.0, 0.10),
            (0.55, 0.04, 0.26),
            (1.15, -0.18, 0.20),
            (1.60, -0.52, 0.04),
        ]
        for s0, s1 in zip(stations, stations[1:]):
            def make_ridge(d, dz, w):
                c = p0 + Vector((dx * d, dzside * d, dz))
                left = c + side * w
                right = c - side * w
                up = Vector((0, 0, 0.035 if w > 0.08 else 0.012))
                return left, right, left - up, right - up
            l0, r0, l0b, r0b = make_ridge(*s0)
            l1, r1, l1b, r1b = make_ridge(*s1)
            uv = PALETTE_UV["grass_dark"] if k % 2 == 0 else PALETTE_UV["grass_light"]
            # top and bottom quads (closed thin shell)
            b.add_face([b.vert(l0), b.vert(r0), b.vert(r1), b.vert(l1)], "MAT_Palette", uv)
            b.add_face([b.vert(l0b), b.vert(l1b), b.vert(r1b), b.vert(r0b)], "MAT_Palette", uv)
            # edges
            b.add_face([b.vert(l0), b.vert(l1), b.vert(l1b), b.vert(l0b)], "MAT_Palette", uv)
            b.add_face([b.vert(r0), b.vert(r0b), b.vert(r1b), b.vert(r1)], "MAT_Palette", uv)
    # coconuts cluster
    for ang in (0.2, 2.3, 4.4):
        b.add_prism((top_x + math.cos(ang) * 0.13, top_y + math.sin(ang) * 0.13, top_z - 0.05), (0, 0, 1), 0.085, 0.10, 6, "MAT_Palette", "wood_dark")
    save_prop(b, "tree_palm", "棕榈树", "bottom")


def build_tree_pine() -> None:
    b = MeshBuilder()
    b.add_frustum_z((0, 0), 0.0, 1.35, 0.14, 0.10, 6, "MAT_Palette", "wood_brown")
    # 3 stacked pine tiers
    tiers = [(1.0, 2.1, 0.95, 0.38), (1.85, 2.95, 0.78, 0.28), (2.65, 3.75, 0.56, 0.12)]
    for idx, (z0, z1, r0, r1) in enumerate(tiers):
        col = "grass_dark" if idx % 2 == 0 else "grass_light"
        b.add_frustum_z((0, 0), z0, z1, r0, r1, 8, "MAT_Palette", col)
    b.add_frustum_z((0, 0), 3.75, 4.0, 0.10, 0.015, 6, "MAT_Palette", "grass_light")
    save_prop(b, "tree_pine", "松树", "bottom")


def build_lamp_post() -> None:
    b = MeshBuilder()
    # base plate + fluted pole + curved arm + lantern with warm glow panel
    b.add_box((0, 0, 0.06), (0.16, 0.16, 0.06), "MAT_Palette", "metal_dark_steel")
    b.add_prism((0, 0, 1.65), (0, 0, 1), 0.065, 3.10, 8, "MAT_Palette", "metal_dark_steel")
    b.add_prism((0, 0, 3.2), (0, 0, 1), 0.09, 0.12, 8, "MAT_Palette", "metal_steel")
    b.add_bar((0.0, 0.0, 3.2), (0.0, -0.22, 3.48), 0.05, "MAT_Palette", "metal_dark_steel")
    b.add_bar((0.0, -0.22, 3.48), (0.0, -0.55, 3.48), 0.045, "MAT_Palette", "metal_dark_steel")
    b.add_box((0.0, -0.60, 3.44), (0.13, 0.20, 0.05), "MAT_Palette", "metal_dark_steel")
    b.add_box((0.0, -0.60, 3.36), (0.10, 0.16, 0.075), "MAT_Palette", "neon_yellow")
    b.add_box((0.0, -0.60, 3.27), (0.12, 0.18, 0.025), "MAT_Palette", "metal_dark_steel")
    save_prop(b, "lamp_post", "海滨路灯", "bottom")


def build_beach_umbrella() -> None:
    b = MeshBuilder()
    # pole + striped canopy cone shell + ground base
    b.add_prism((0, 0, 1.15), (0, 0, 1), 0.045, 2.30, 6, "MAT_Palette", "wood_brown")
    b.add_box((0, 0, 0.045), (0.22, 0.22, 0.045), "MAT_Palette", "sand")
    segs = 10
    apex_top = Vector((0, 0, 2.62))
    apex_bot = Vector((0, 0, 2.57))
    ring_top, ring_bot = [], []
    for k in range(segs):
        ang = 2 * math.pi * k / segs
        # slight scalloped rim
        r = 1.18
        z = 1.94 + (0.05 if k % 2 == 0 else -0.03)
        ring_top.append(Vector((r * math.cos(ang), r * math.sin(ang), z)))
        ring_bot.append(Vector((r * math.cos(ang), r * math.sin(ang), z - 0.035)))
    for k in range(segs):
        j = (k + 1) % segs
        uv = PALETTE_UV["roof_coral"] if k % 2 == 0 else PALETTE_UV["sail_white"]
        b.add_face([b.vert(apex_top), b.vert(ring_top[k]), b.vert(ring_top[j])], "MAT_Palette", uv)
        b.add_face([b.vert(apex_bot), b.vert(ring_bot[j]), b.vert(ring_bot[k])], "MAT_Palette", PALETTE_UV["ocean_foam"])
        # tiny rim edge
        b.add_face([b.vert(ring_top[k]), b.vert(ring_bot[k]), b.vert(ring_bot[j]), b.vert(ring_top[j])], "MAT_Palette", PALETTE_UV["ocean_foam"])
    b.add_prism((0, 0, 2.64), (0, 0, 1), 0.04, 0.05, 6, "MAT_Palette", "team_sun_yellow")
    # towel beside pole (small flat mat) keeps XY centering manageable via normalize
    save_prop(b, "beach_umbrella", "沙滩遮阳伞", "bottom")


def build_spectator_stand() -> None:
    b = MeshBuilder()
    # 3-tier bleacher + back wall + canopy + flags + low-poly crowd blocks
    width_half = 1.65
    for tier in range(3):
        z = 0.25 + tier * 0.32
        y = 0.15 + tier * 0.48
        b.add_box((0, y, z * 0.5), (width_half, 0.22, z * 0.5), "MAT_Palette", "asphalt_light")
        b.add_box((0, y - 0.10, z + 0.03), (width_half, 0.12, 0.045), "MAT_Palette", "team_sky" if tier % 2 == 0 else "roof_coral")
    # back wall
    b.add_box((0, 1.25, 0.85), (width_half, 0.10, 0.85), "MAT_Palette", "building_mid")
    # canopy posts + roof
    for sx in (-1, 1):
        for sy in (0.05, 1.25):
            b.add_prism((sx * (width_half - 0.10), sy, 1.85), (0, 0, 1), 0.045, 2.1, 6, "MAT_Palette", "metal_steel")
    b.add_box((0, 0.65, 2.95), (width_half + 0.12, 0.85, 0.065), "MAT_Palette", "team_ocean_blue")
    b.add_box((0, 0.65, 2.88), (width_half - 0.1, 0.75, 0.035), "MAT_Palette", "line_white")
    # crowd blocks (deterministic colors, sitting on steps)
    crowd_colors = ["team_red", "team_ocean_blue", "team_sun_yellow", "team_mint_green", "team_vivid_orange", "team_pink"]
    for row in range(3):
        for i, x in enumerate((-1.15, -0.45, 0.25, 0.95)):
            col = crowd_colors[(row * 4 + i) % len(crowd_colors)]
            y = 0.13 + row * 0.48
            z = 0.25 + row * 0.32
            b.add_box((x, y, z + 0.16), (0.13, 0.11, 0.16), "MAT_Palette", col)
            b.add_box((x, y, z + 0.36), (0.095, 0.095, 0.09), "MAT_Palette", "skin_light")
    # flags on roof corners
    for sx in (-1, 1):
        b.add_prism((sx * (width_half + 0.02), 0.65, 3.35), (0, 0, 1), 0.025, 0.8, 6, "MAT_Palette", "metal_steel")
        b.add_box((sx * (width_half + 0.02) + 0.16, 0.65, 3.55), (0.18, 0.02, 0.10), "MAT_Palette", "team_sun_yellow")
    save_prop(b, "spectator_stand", "观众看台", "bottom")


def build_neon_sign() -> None:
    b = MeshBuilder()
    # base + twin pole + angled billboard frame with emissive panels
    b.add_box((0, 0, 0.08), (0.40, 0.24, 0.08), "MAT_Palette", "metal_dark_steel")
    for sx in (-0.28, 0.28):
        b.add_prism((sx, 0, 1.75), (0, 0, 1), 0.07, 3.40, 6, "MAT_Palette", "metal_dark_steel")
    # billboard body (front/back faces in -Y/+Y)
    b.add_box((0, 0, 3.05), (0.92, 0.10, 0.62), "MAT_Palette", "building_dark")
    b.add_box((0, 0, 3.05), (0.78, 0.12, 0.48), "MAT_Emissive_Trim")
    # neon border bars
    b.add_box((0, 0, 3.64), (0.95, 0.12, 0.045), "MAT_Emissive_Trim")
    b.add_box((0, 0, 2.46), (0.95, 0.12, 0.045), "MAT_Emissive_Trim")
    # arrow chevrons on both faces using palette colors
    for sy in (-1, 1):
        b.add_box((0, sy * 0.135, 3.05), (0.50, 0.025, 0.09), "MAT_Palette", "neon_pink_glow")
        b.add_box((-0.28, sy * 0.135, 3.15), (0.10, 0.025, 0.22), "MAT_Palette", "neon_cyan_glow")
        b.add_box((0.28, sy * 0.135, 3.15), (0.10, 0.025, 0.22), "MAT_Palette", "neon_cyan_glow")
    # small base accent
    b.add_box((0, 0, 0.18), (0.34, 0.18, 0.025), "MAT_Emissive_Trim")
    save_prop(b, "neon_sign", "霓虹灯牌", "bottom", with_emissive=True)


PROP_BUILDERS = [
    ("item_box", build_item_box),
    ("item_banana", build_item_banana),
    ("item_cone", build_item_cone),
    ("hat_crown", build_hat_crown),
    ("hat_cap", build_hat_cap),
    ("hat_helmet", build_hat_helmet),
    ("hat_bunny", build_hat_bunny),
    ("tree_palm", build_tree_palm),
    ("tree_pine", build_tree_pine),
    ("lamp_post", build_lamp_post),
    ("beach_umbrella", build_beach_umbrella),
    ("spectator_stand", build_spectator_stand),
    ("neon_sign", build_neon_sign),
]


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





def parse_only() -> str:
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    only = "all"
    for i, arg in enumerate(argv):
        if arg == "--only" and i + 1 < len(argv):
            only = argv[i + 1]
    return only


def main() -> int:
    only = parse_only()
    info = gp.generate_all(PALETTE_DIR)
    print(f"[formal] palette ready: {info['palette']['path']} ({info['paletteColorCount']} cells)")
    if only in ("all", "vehicles"):
        for spec in VEHICLE_SPECS:
            build_vehicle(spec, VEHICLES_DIR / f"{spec['id']}.blend")
    if only in ("all", "props"):
        for prop_id, builder in PROP_BUILDERS:
            builder()
    if only in ("all", "tracks"):
        for spec in TRACK_SPECS:
            build_track(spec, TRACKS_DIR / f"{spec['id']}.blend")
    print("[formal] done", only)
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except SystemExit:
        raise
    except Exception:
        traceback.print_exc()
        raise SystemExit(1)
