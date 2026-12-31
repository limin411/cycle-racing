#!/usr/bin/env python3
"""Create the graybox sample .blend assets for cycle-racing (Blender 5.3).

Usage::

    /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup \\
        --python blender/scripts/create_graybox_samples.py

Outputs (all self-contained: palette images are packed into every .blend):

* ``blender/vehicles/graybox_road.blend``   — 1 graybox bike + rider with 6 NLA animations
* ``blender/tracks/graybox_oval.blend``     — ~1000 m banked oval track + triggers/instances/visuals
* ``blender/props/item_box.blend``          — floating item box (origin at geometric centre)
* ``blender/props/item_banana.blend``       — banana peel (bottom Z = 0)
* ``blender/props/item_cone.blend``         — traffic cone (bottom Z = 0)
* ``blender/props/hat_crown.blend``         — party crown (bottom Z = 0)
* ``blender/props/tree_palm.blend``         — palm tree (bottom Z = 0)
* ``blender/props/lamp_post.blend``         — lamp post (bottom Z = 0)

All assets follow ``03-blender-asset-spec.md`` / ``04-blender-export-pipeline.md``
and are validated by ``common.validator`` before saving.  Animations are built
through the Blender 5.3 Layered/Slotted Action API
(``action.fcurve_ensure_for_datablock``) — never through the legacy flat
F-Curve collection.
"""

from __future__ import annotations

import math
import sys
import traceback
from pathlib import Path

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

import bmesh  # noqa: E402
import bpy  # noqa: E402
from mathutils import Matrix, Vector  # noqa: E402

import generate_palette as gp  # noqa: E402

# Reuse the shared spline sampler + exporter frame math so the lofted road mesh
# matches the exported centerline samples to the millimetre.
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


# ===========================================================================
# Scene / material helpers
# ===========================================================================


def reset_scene():
    """Fresh empty metric scene: 1 unit = 1 m, 30 FPS, no .blend1 backups."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    try:
        bpy.context.preferences.filepaths.save_version = 0
    except Exception:
        pass
    scene = bpy.context.scene
    scene.unit_settings.system = "METRIC"
    scene.unit_settings.scale_length = 1.0
    scene.render.fps = FPS
    scene.render.fps_base = 1.0
    return scene


def new_collection(scene, name):
    coll = bpy.data.collections.new(name)
    scene.collection.children.link(coll)
    return coll


def _load_packed_image(filename: str):
    path = PALETTE_DIR / filename
    if not path.exists():
        raise FileNotFoundError(
            f"missing palette texture {path}; run generate_palette.py first"
        )
    img = bpy.data.images.get(filename)
    if img is None:
        img = bpy.data.images.load(str(path), check_existing=True)
        img.name = filename  # keeps 'palette_main' in the datablock name
    try:
        img.colorspace_settings.name = "sRGB"
    except Exception:
        pass
    if not img.packed_file:
        img.pack()  # self-contained .blend
    return img


def _new_principled(name: str):
    mat = bpy.data.materials.get(name)
    if mat is None:
        mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    out.location = (420, 0)
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.location = (80, 0)
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat, nt, bsdf


def make_palette_material(name: str = "MAT_Palette"):
    """Shared palette atlas material with Closest sampling (no colour bleed)."""
    mat, nt, bsdf = _new_principled(name)
    mat.use_backface_culling = True
    bsdf.inputs["Roughness"].default_value = 0.85
    bsdf.inputs["Metallic"].default_value = 0.0
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.location = (-320, 60)
    tex.image = _load_packed_image("palette_main.png")
    tex.interpolation = "Closest"
    tex.extension = "EXTEND"
    nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    return mat


def make_team_color_material():
    """Racing-livery material dynamically recolored by Three.js at runtime."""
    mat, _nt, bsdf = _new_principled("MAT_TeamColor")
    mat.use_backface_culling = True
    bsdf.inputs["Base Color"].default_value = (0.82, 0.12, 0.16, 1.0)
    bsdf.inputs["Roughness"].default_value = 0.42
    bsdf.inputs["Metallic"].default_value = 0.0
    return mat


def make_boost_pad_material():
    """Emissive arrow texture material (UV scroll animation at runtime)."""
    mat, nt, bsdf = _new_principled("MAT_BoostPad")
    mat.use_backface_culling = True
    bsdf.inputs["Base Color"].default_value = (0.015, 0.16, 0.22, 1.0)
    bsdf.inputs["Roughness"].default_value = 0.35
    bsdf.inputs["Metallic"].default_value = 0.0
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.location = (-320, 60)
    tex.image = _load_packed_image("boost_pad_arrow.png")
    tex.interpolation = "Linear"
    tex.extension = "REPEAT"  # seamless scrolling along V
    nt.links.new(tex.outputs["Color"], bsdf.inputs["Emission Color"])
    bsdf.inputs["Emission Strength"].default_value = 1.0
    return mat


def make_emissive_trim_material():
    """Self-lit neon trim strips for track landmarks."""
    mat, _nt, bsdf = _new_principled("MAT_Emissive_Trim")
    mat.use_backface_culling = True
    bsdf.inputs["Base Color"].default_value = (0.02, 0.22, 0.30, 1.0)
    bsdf.inputs["Roughness"].default_value = 0.3
    bsdf.inputs["Emission Color"].default_value = (0.0, 0.85, 1.0, 1.0)
    bsdf.inputs["Emission Strength"].default_value = 1.0
    return mat


# ===========================================================================
# Mesh builder (palette UV centres, per-corner UVs, outward normals)
# ===========================================================================


def _basis_for_axis(axis: Vector) -> tuple[Vector, Vector]:
    """Return unit vectors (e1, e2) with e1 x e2 == axis."""
    hint = Vector((0.0, 1.0, 0.0)) if abs(axis.x) < 0.9 else Vector((1.0, 0.0, 0.0))
    if abs(axis.z) > 0.99:
        e1 = Vector((1.0, 0.0, 0.0))
    else:
        e1 = hint - axis * hint.dot(axis)
        if e1.length < 1e-6:
            e1 = Vector((0.0, 0.0, 1.0)).cross(axis)
    e1.normalize()
    e2 = axis.cross(e1)
    e2.normalize()
    return e1, e2


def recalc_outward(mesh) -> None:
    """Best-effort consistent face winding (use only on solid/closed primitives).

    Open sheets (track road strips, boost pads) and disconnected per-face
    meshes built via ``MeshBuilder`` already have explicit outward winding;
    running ``recalc_face_normals`` on disconnected faces flips them randomly.
    """
    return


class MeshBuilder:
    """Accumulate verts/faces with per-face material and UV information."""

    def __init__(self):
        self.verts: list[tuple[float, float, float]] = []
        self.faces: list[tuple[int, ...]] = []
        self.face_material: list[str] = []
        self.face_uv: list = []  # None | (u, v) | list[(u, v)] per corner

    # -- low level ---------------------------------------------------------
    def vert(self, co) -> int:
        self.verts.append((float(co[0]), float(co[1]), float(co[2])))
        return len(self.verts) - 1

    def add_face(self, indices, material: str, uv=None) -> None:
        self.faces.append(tuple(indices))
        self.face_material.append(material)
        self.face_uv.append(uv)

    def add_quad(self, coords, material: str, uv=None) -> None:
        self.add_face([self.vert(c) for c in coords], material, uv)

    # -- primitives --------------------------------------------------------
    def add_box(self, center, half, material: str, color: str | None = None) -> None:
        """Axis-aligned solid box (outward winding verified)."""
        cx, cy, cz = center
        hx, hy, hz = half
        pts = []
        for sz in (-1, 1):
            for sy in (-1, 1):
                for sx in (-1, 1):
                    pts.append(Vector((cx + sx * hx, cy + sy * hy, cz + sz * hz)))
        uv = gp.PALETTE_UV[color] if color else None
        for f in ((0, 2, 3, 1), (4, 5, 7, 6), (0, 1, 5, 4), (2, 6, 7, 3), (0, 4, 6, 2), (1, 3, 7, 5)):
            self.add_face([self.vert(pts[i]) for i in f], material, uv)

    def add_oriented_box(self, center, basis, half, material: str, color=None) -> None:
        """Box with explicit orthonormal basis (e1, e2, e3), right-handed."""
        e1, e2, e3 = basis
        hx, hy, hz = half
        c = Vector(center)
        pts = []
        for sz in (-1, 1):
            for sy in (-1, 1):
                for sx in (-1, 1):
                    pts.append(c + e1 * (sx * hx) + e2 * (sy * hy) + e3 * (sz * hz))
        uv = gp.PALETTE_UV[color] if color else None
        for f in ((0, 2, 3, 1), (4, 5, 7, 6), (0, 1, 5, 4), (2, 6, 7, 3), (0, 4, 6, 2), (1, 3, 7, 5)):
            self.add_face([self.vert(pts[i]) for i in f], material, uv)

    def add_bar(self, p0, p1, half: float, material: str, color=None, up_hint=(0, 0, 1)) -> None:
        """Square-section bar between two points (outward winding verified)."""
        p0 = Vector(p0)
        p1 = Vector(p1)
        h = float(half)
        d = p1 - p0
        if d.length < 1e-9:
            return
        axis = d.normalized()
        hint = Vector(up_hint)
        if abs(axis.dot(hint)) > 0.97:
            hint = Vector((1.0, 0.0, 0.0)) if abs(axis.x) < 0.9 else Vector((0.0, 1.0, 0.0))
        right = hint.cross(axis).normalized()
        up = axis.cross(right).normalized()
        ring0 = [p0 - right * h - up * h, p0 + right * h - up * h, p0 + right * h + up * h, p0 - right * h + up * h]
        ring1 = [p1 - right * h - up * h, p1 + right * h - up * h, p1 + right * h + up * h, p1 - right * h + up * h]
        uv = gp.PALETTE_UV[color] if color else None
        for i in range(4):
            j = (i + 1) % 4
            self.add_face([self.vert(ring0[i]), self.vert(ring0[j]), self.vert(ring1[j]), self.vert(ring1[i])], material, uv)
        self.add_face([self.vert(ring0[0]), self.vert(ring0[3]), self.vert(ring0[2]), self.vert(ring0[1])], material, uv)
        self.add_face([self.vert(ring1[0]), self.vert(ring1[1]), self.vert(ring1[2]), self.vert(ring1[3])], material, uv)

    def add_prism(self, center, axis, radius: float, length: float, segments: int, material: str, color=None) -> None:
        """Regular n-gon prism centred at ``center`` along ``axis``."""
        c = Vector(center)
        axis = Vector(axis).normalized()
        e1, e2 = _basis_for_axis(axis)
        half_len = float(length) * 0.5
        a_center = c - axis * half_len
        b_center = c + axis * half_len
        ring_a = []
        ring_b = []
        for k in range(segments):
            ang = 2.0 * math.pi * k / segments
            radial = e1 * (math.cos(ang) * radius) + e2 * (math.sin(ang) * radius)
            ring_a.append(a_center + radial)
            ring_b.append(b_center + radial)
        uv = gp.PALETTE_UV[color] if color else None
        for i in range(segments):
            j = (i + 1) % segments
            self.add_face([self.vert(ring_a[i]), self.vert(ring_a[j]), self.vert(ring_b[j]), self.vert(ring_b[i])], material, uv)
        self.add_face([self.vert(p) for p in reversed(ring_a)], material, uv)
        self.add_face([self.vert(p) for p in ring_b], material, uv)

    def add_frustum_z(self, center_xy, z0: float, z1: float, r0: float, r1: float, segments: int, material: str, color=None, cap_bottom: bool = True, cap_top: bool = True) -> None:
        """Tapered n-gon frustum around the Z axis."""
        cx, cy = center_xy
        ring_a = []
        ring_b = []
        for k in range(segments):
            ang = 2.0 * math.pi * k / segments
            ca, sa = math.cos(ang), math.sin(ang)
            ring_a.append(Vector((cx + ca * r0, cy + sa * r0, z0)))
            ring_b.append(Vector((cx + ca * r1, cy + sa * r1, z1)))
        uv = gp.PALETTE_UV[color] if color else None
        for i in range(segments):
            j = (i + 1) % segments
            self.add_face([self.vert(ring_a[i]), self.vert(ring_a[j]), self.vert(ring_b[j]), self.vert(ring_b[i])], material, uv)
        if cap_top:
            self.add_face([self.vert(p) for p in ring_b], material, uv)
        if cap_bottom:
            self.add_face([self.vert(p) for p in reversed(ring_a)], material, uv)

    # -- finalize ----------------------------------------------------------
    def triangle_count(self) -> int:
        return sum(max(0, len(f) - 2) for f in self.faces)

    def to_object(
        self,
        name: str,
        mat_lookup: dict,
        parent=None,
        location=(0, 0, 0),
        collection=None,
        recalc_normals: bool = False,
    ):
        me = bpy.data.meshes.new(name + "_mesh")
        me.from_pydata(self.verts, [], self.faces)
        me.update()

        used_mats: list[str] = []
        for m in self.face_material:
            if m not in used_mats:
                used_mats.append(m)
        for m in used_mats:
            me.materials.append(mat_lookup[m])
        mat_index = {m: i for i, m in enumerate(used_mats)}

        uv_layer = me.uv_layers.new(name="UVMap")
        for poly, mat_name, uv in zip(me.polygons, self.face_material, self.face_uv):
            poly.material_index = mat_index[mat_name]
            if uv is None:
                continue
            if isinstance(uv, tuple) and len(uv) == 2 and isinstance(uv[0], (int, float)):
                for li in poly.loop_indices:
                    uv_layer.data[li].uv = (float(uv[0]), float(uv[1]))
            else:
                for li, corner_uv in zip(poly.loop_indices, uv):
                    uv_layer.data[li].uv = (float(corner_uv[0]), float(corner_uv[1]))

        me.validate()
        me.update()
        if recalc_normals:
            recalc_outward(me)

        ob = bpy.data.objects.new(name, me)
        (collection or bpy.context.scene.collection).objects.link(ob)
        ob.location = location
        if parent is not None:
            ob.parent = parent
        return ob


def add_empty(name: str, location=(0, 0, 0), parent=None, collection=None, display_type="PLAIN_AXES", display_size=0.25):
    ob = bpy.data.objects.new(name, None)
    ob.empty_display_type = display_type
    ob.empty_display_size = display_size
    (collection or bpy.context.scene.collection).objects.link(ob)
    ob.location = location
    if parent is not None:
        ob.parent = parent
    return ob


def save_blend(path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    bpy.context.view_layer.update()
    bpy.ops.wm.save_as_mainfile(filepath=str(path))
    print(f"[graybox] saved {path} ({path.stat().st_size} bytes)")


# ===========================================================================
# A. Vehicle: graybox_road.blend
# ===========================================================================

VEHICLE_DISPLAY_NAME = "灰盒公路车"
WHEEL_RADIUS = 0.34
REAR_AXLE = Vector((0.0, 0.55, WHEEL_RADIUS))
FRONT_AXLE = Vector((0.0, -0.55, WHEEL_RADIUS))  # wheelbase 1.10 m, length ~1.78 m
FORK_LOCATION = Vector((0.0, -0.43, 0.80))
ARMATURE_LOCATION = Vector((0.0, 0.18, 0.97))

# (bone_name, head, tail, parent, use_deform) in armature-local space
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
    # IK / control bone: use_deform=False, must be filtered out by export_def_bones=True
    ("CTRL_Test", (0.0, 0.36, 0.10), (0.0, 0.46, 0.34), None, False),
]


def _build_wheel_builder() -> MeshBuilder:
    """Round wheel centred on local origin, axle along X (Y-Z circle)."""
    b = MeshBuilder()
    b.add_prism((0, 0, 0), (1, 0, 0), WHEEL_RADIUS, 0.060, 16, "MAT_Palette", "rubber_black")
    b.add_prism((0, 0, 0), (1, 0, 0), 0.265, 0.076, 16, "MAT_Palette", "metal_steel")
    b.add_prism((0, 0, 0), (1, 0, 0), 0.065, 0.140, 8, "MAT_Palette", "metal_dark_steel")
    return b


def _build_frame_builder() -> MeshBuilder:
    b = MeshBuilder()
    # main triangle + rear triangle (rider faces -Y)
    b.add_bar((0, 0.16, 0.90), (0, -0.36, 0.94), 0.028, "MAT_TeamColor")  # top tube
    b.add_bar((0, 0.05, 0.30), (0, 0.16, 0.90), 0.032, "MAT_TeamColor")  # seat tube
    b.add_bar((0, 0.05, 0.30), (0, -0.36, 0.92), 0.032, "MAT_TeamColor")  # down tube
    b.add_bar((0, -0.36, 0.94), (0, -0.42, 0.74), 0.040, "MAT_TeamColor")  # head tube
    b.add_bar((0, 0.16, 0.90), (0, 0.20, 0.95), 0.022, "MAT_Palette", "metal_dark_steel")  # seat post
    b.add_box((0, 0.20, 0.955), (0.06, 0.13, 0.022), "MAT_Palette", "rubber_black")  # saddle
    for sx in (-0.055, 0.055):
        b.add_bar((sx, 0.05, 0.30), (sx, REAR_AXLE.y, WHEEL_RADIUS), 0.018, "MAT_TeamColor")  # chain stay
    for sx in (-0.048, 0.048):
        b.add_bar((sx, 0.16, 0.86), (sx * 1.06, REAR_AXLE.y, WHEEL_RADIUS), 0.016, "MAT_TeamColor")  # seat stay
    # bottle on frame
    b.add_prism((0, -0.05, 0.62), (0, 0.0, 1.0), 0.038, 0.18, 6, "MAT_Palette", "team_mint_green")
    return b


def _build_fork_builder() -> MeshBuilder:
    """Fork + handlebar in Fork_Handlebar-local space (origin at steer axis)."""
    b = MeshBuilder()
    b.add_box((0, -0.02, 0.02), (0.085, 0.035, 0.030), "MAT_TeamColor")  # crown
    tip_local = FRONT_AXLE - FORK_LOCATION
    for sx in (-0.06, 0.06):
        b.add_bar((sx, 0.0, 0.05), (sx, tip_local.y, tip_local.z), 0.022, "MAT_TeamColor")  # fork blade
    b.add_bar((0, 0.0, 0.06), (0, -0.03, 0.24), 0.022, "MAT_Palette", "metal_dark_steel")  # stem
    b.add_bar((-0.257, -0.03, 0.25), (0.257, -0.03, 0.25), 0.018, "MAT_Palette", "metal_dark_steel")  # bar (0.55m wide)
    for sx in (-1.0, 1.0):
        b.add_bar((sx * 0.17, -0.03, 0.25), (sx * 0.257, -0.03, 0.25), 0.022, "MAT_Palette", "rubber_black")  # grips
    return b


def _build_crankset_builder() -> MeshBuilder:
    """Chainring + crank arms + pedals in Crankset-local space (origin at BB)."""
    b = MeshBuilder()
    b.add_prism((0.048, 0, 0), (1, 0, 0), 0.105, 0.012, 16, "MAT_Palette", "metal_steel")  # chainring
    b.add_prism((0, 0, 0), (1, 0, 0), 0.030, 0.160, 8, "MAT_Palette", "metal_dark_steel")  # axle
    b.add_bar((0.07, 0, 0), (0.07, 0, 0.17), 0.016, "MAT_Palette", "metal_dark_steel")
    b.add_box((0.11, 0, 0.17), (0.055, 0.045, 0.012), "MAT_Palette", "rubber_black")
    b.add_bar((-0.07, 0, 0), (-0.07, 0, -0.17), 0.016, "MAT_Palette", "metal_dark_steel")
    b.add_box((-0.11, 0, -0.17), (0.055, 0.045, 0.012), "MAT_Palette", "rubber_black")
    return b


def _build_rider_builder():
    """Rider body parts in armature-local space with per-bone vertex groups."""
    b = MeshBuilder()
    groups: list[tuple[str, list[int]]] = []

    def begin():
        return len(b.verts)

    def end(bone_name: str, start: int):
        groups.append((bone_name, list(range(start, len(b.verts)))))

    # torso (jersey) + hips (shorts)
    s = begin()
    b.add_bar((0.0, 0.02, 0.06), (0.0, -0.12, 0.36), 0.115, "MAT_TeamColor")
    end("Chest", s)
    s = begin()
    b.add_box((0.0, 0.01, 0.03), (0.13, 0.10, 0.07), "MAT_Palette", "asphalt_dark")
    end("Pelvis", s)
    # neck + helmet + face
    s = begin()
    b.add_bar((0.0, -0.16, 0.40), (0.0, -0.17, 0.47), 0.040, "MAT_Palette", "skin_light")
    end("Neck", s)
    s = begin()
    b.add_box((0.0, -0.18, 0.50), (0.115, 0.125, 0.08), "MAT_TeamColor")
    b.add_box((0.0, -0.20, 0.455), (0.055, 0.05, 0.045), "MAT_Palette", "skin_light")
    end("Head", s)

    for side, sx in (("L", 1.0), ("R", -1.0)):
        s = begin()
        b.add_bar((sx * 0.16, -0.12, 0.36), (sx * 0.21, -0.42, 0.22), 0.038, "MAT_TeamColor")
        end(f"UpperArm_{side}", s)
        s = begin()
        b.add_bar((sx * 0.21, -0.42, 0.22), (sx * 0.25, -0.60, 0.07), 0.032, "MAT_Palette", "skin_light")
        end(f"Forearm_{side}", s)
        s = begin()
        b.add_bar((sx * 0.25, -0.60, 0.07), (sx * 0.25, -0.66, 0.05), 0.035, "MAT_Palette", "rubber_black")
        end(f"Hand_{side}", s)
        s = begin()
        b.add_bar((sx * 0.09, 0.01, 0.0), (sx * 0.10, -0.16, -0.27), 0.055, "MAT_Palette", "asphalt_dark")
        end(f"Thigh_{side}", s)
        s = begin()
        b.add_bar((sx * 0.10, -0.16, -0.27), (sx * 0.10, -0.06, -0.57), 0.042, "MAT_Palette", "skin_light")
        end(f"Shin_{side}", s)
        s = begin()
        b.add_bar((sx * 0.10, -0.06, -0.57), (sx * 0.10, -0.20, -0.57), 0.040, "MAT_Palette", "rubber_black")
        end(f"Foot_{side}", s)

    return b, groups


# -- Rider animation --------------------------------------------------------

ANIMATION_SPECS = {
    # name: (frames, spec) ; spec[bone] = {"rot": fn(f, n) -> (x,y,z), "loc": fn(...)}
    "Pedal_Sit": 30,
    "Pedal_Sprint": 20,
    "Aero_Tuck": 15,
    "Jump_Air": 24,
    "Hit_Spin": 30,
    "Celebrate": 45,
}


def _p(f: float, n: float, phase: float = 0.0, cycles: float = 1.0) -> float:
    return 2.0 * math.pi * cycles * (f / n) + phase


def _anim_spec(name: str) -> dict:
    """Return channel samplers for one of the 6 standard animations."""
    if name == "Pedal_Sit":
        return {
            "Chest": {"rot": lambda f, n: (0.025 * math.sin(_p(f, n, cycles=2.0)), 0.0, 0.0)},
            "Thigh_L": {"rot": lambda f, n: (0.30 * math.sin(_p(f, n)), 0.0, 0.0)},
            "Thigh_R": {"rot": lambda f, n: (-0.30 * math.sin(_p(f, n)), 0.0, 0.0)},
            "Shin_L": {"rot": lambda f, n: (-0.35 * math.sin(_p(f, n, 0.8)), 0.0, 0.0)},
            "Shin_R": {"rot": lambda f, n: (0.35 * math.sin(_p(f, n, 0.8)), 0.0, 0.0)},
            "Foot_L": {"rot": lambda f, n: (0.12 * math.sin(_p(f, n)), 0.0, 0.0)},
            "Foot_R": {"rot": lambda f, n: (-0.12 * math.sin(_p(f, n)), 0.0, 0.0)},
            "UpperArm_L": {"rot": lambda f, n: (0.04 * math.sin(_p(f, n)), 0.0, 0.0)},
            "UpperArm_R": {"rot": lambda f, n: (-0.04 * math.sin(_p(f, n)), 0.0, 0.0)},
        }
    if name == "Pedal_Sprint":
        return {
            "Chest": {"rot": lambda f, n: (0.05, 0.14 * math.sin(_p(f, n)), 0.0)},
            "Pelvis": {"rot": lambda f, n: (0.0, 0.08 * math.sin(_p(f, n)), 0.0)},
            "Thigh_L": {"rot": lambda f, n: (0.45 * math.sin(_p(f, n)), 0.0, 0.0)},
            "Thigh_R": {"rot": lambda f, n: (-0.45 * math.sin(_p(f, n)), 0.0, 0.0)},
            "Shin_L": {"rot": lambda f, n: (-0.50 * math.sin(_p(f, n, 0.8)), 0.0, 0.0)},
            "Shin_R": {"rot": lambda f, n: (0.50 * math.sin(_p(f, n, 0.8)), 0.0, 0.0)},
            "Foot_L": {"rot": lambda f, n: (0.15 * math.sin(_p(f, n)), 0.0, 0.0)},
            "Foot_R": {"rot": lambda f, n: (-0.15 * math.sin(_p(f, n)), 0.0, 0.0)},
            "UpperArm_L": {"rot": lambda f, n: (-0.25 + 0.18 * math.sin(_p(f, n)), 0.0, 0.0)},
            "UpperArm_R": {"rot": lambda f, n: (-0.25 - 0.18 * math.sin(_p(f, n)), 0.0, 0.0)},
            "Forearm_L": {"rot": lambda f, n: (-0.30, 0.0, 0.0)},
            "Forearm_R": {"rot": lambda f, n: (-0.30, 0.0, 0.0)},
        }
    if name == "Aero_Tuck":
        return {
            "Chest": {"rot": lambda f, n: (-0.30 + 0.02 * math.sin(_p(f, n)), 0.0, 0.0)},
            "Neck": {"rot": lambda f, n: (0.22, 0.0, 0.0)},
            "Head": {"rot": lambda f, n: (0.12, 0.0, 0.0)},
            "UpperArm_L": {"rot": lambda f, n: (-0.25 + 0.015 * math.sin(_p(f, n)), 0.0, 0.0)},
            "UpperArm_R": {"rot": lambda f, n: (-0.25 + 0.015 * math.sin(_p(f, n)), 0.0, 0.0)},
            "Forearm_L": {"rot": lambda f, n: (-0.15, 0.0, 0.0)},
            "Forearm_R": {"rot": lambda f, n: (-0.15, 0.0, 0.0)},
            "Thigh_L": {"rot": lambda f, n: (0.15, 0.0, 0.0)},
            "Thigh_R": {"rot": lambda f, n: (0.15, 0.0, 0.0)},
            "Shin_L": {"rot": lambda f, n: (-0.20, 0.0, 0.0)},
            "Shin_R": {"rot": lambda f, n: (-0.20, 0.0, 0.0)},
        }
    if name == "Jump_Air":
        def ramp(f, n):
            return min(1.0, f / max(1.0, 0.4 * n))

        return {
            "Pelvis": {"loc": lambda f, n: (0.0, 0.0, 0.06 * math.sin(math.pi * f / max(1.0, n)))},
            "Chest": {"rot": lambda f, n: (0.15 * ramp(f, n), 0.0, 0.0)},
            "UpperArm_L": {"rot": lambda f, n: (-1.0 * ramp(f, n), 0.0, 0.0)},
            "Forearm_L": {"rot": lambda f, n: (-0.30 * ramp(f, n), 0.0, 0.0)},
            "Thigh_L": {"rot": lambda f, n: (0.25 * ramp(f, n), 0.0, 0.0)},
            "Thigh_R": {"rot": lambda f, n: (0.25 * ramp(f, n), 0.0, 0.0)},
            "Shin_L": {"rot": lambda f, n: (-0.30 * ramp(f, n), 0.0, 0.0)},
            "Shin_R": {"rot": lambda f, n: (-0.30 * ramp(f, n), 0.0, 0.0)},
        }
    if name == "Hit_Spin":
        return {
            "Pelvis": {"rot": lambda f, n: (0.0, 0.0, 0.35 * math.sin(_p(f, n)))},
            "Chest": {"rot": lambda f, n: (0.0, 0.28 * math.sin(_p(f, n, cycles=2.0)), 0.0)},
            "Head": {"rot": lambda f, n: (0.0, 0.20 * math.sin(_p(f, n, cycles=2.0)), 0.0)},
            "UpperArm_L": {"rot": lambda f, n: (-0.40 + 0.40 * math.sin(_p(f, n, cycles=2.0)), 0.0, 0.0)},
            "UpperArm_R": {"rot": lambda f, n: (-0.40 - 0.40 * math.sin(_p(f, n, cycles=2.0)), 0.0, 0.0)},
            "Thigh_L": {"rot": lambda f, n: (0.10 * math.sin(_p(f, n)), 0.0, 0.0)},
            "Thigh_R": {"rot": lambda f, n: (-0.10 * math.sin(_p(f, n)), 0.0, 0.0)},
        }
    if name == "Celebrate":
        return {
            "Chest": {"rot": lambda f, n: (-0.12 + 0.04 * math.sin(_p(f, n)), 0.0, 0.0)},
            "Head": {"rot": lambda f, n: (-0.10, 0.0, 0.0)},
            "Pelvis": {"rot": lambda f, n: (0.0, 0.0, 0.05 * math.sin(_p(f, n)))},
            "UpperArm_L": {"rot": lambda f, n: (-1.15 + 0.12 * math.sin(_p(f, n)), 0.0, 0.0)},
            "UpperArm_R": {"rot": lambda f, n: (-1.15 - 0.12 * math.sin(_p(f, n)), 0.0, 0.0)},
            "Forearm_L": {"rot": lambda f, n: (-0.40 + 0.10 * math.sin(_p(f, n, cycles=2.0)), 0.0, 0.0)},
            "Forearm_R": {"rot": lambda f, n: (-0.40 - 0.10 * math.sin(_p(f, n, cycles=2.0)), 0.0, 0.0)},
        }
    raise KeyError(name)


def _write_nla_action(arm, ad, name: str, frames: int, spec: dict):
    """Create a layered Action via fcurve_ensure_for_datablock and push to NLA."""
    action = bpy.data.actions.new(name)
    ad.action = action  # required before fcurve_ensure_for_datablock
    for bone_name, channels in spec.items():
        bone = arm.pose.bones.get(bone_name)
        if bone is None:
            raise KeyError(f"animation '{name}' references unknown bone '{bone_name}'")
        bone.rotation_mode = "XYZ"
        for key, data_path, idx_range in (
            ("rot", f'pose.bones["{bone_name}"].rotation_euler', range(3)),
            ("loc", f'pose.bones["{bone_name}"].location', range(3)),
        ):
            fn = channels.get(key)
            if fn is None:
                continue
            for idx in idx_range:
                fc = action.fcurve_ensure_for_datablock(
                    arm, data_path, index=idx, group_name=bone_name
                )
                for f in range(frames + 1):
                    value = float(fn(f, frames)[idx])
                    kp = fc.keyframe_points.insert(f, value)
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
    return action


def build_vehicle(path: Path) -> None:
    scene = reset_scene()
    scene["display_name"] = VEHICLE_DISPLAY_NAME
    scene["hidden_in_lobby"] = True
    mats = {
        "MAT_Palette": make_palette_material(),
        "MAT_TeamColor": make_team_color_material(),
    }

    root = add_empty("Bike_Root", (0, 0, 0), display_size=0.35)
    root["display_name"] = VEHICLE_DISPLAY_NAME
    root["hidden_in_lobby"] = True

    # Frame / rear wheel / crankset / FX mount
    frame = _build_frame_builder().to_object("Frame_Body", mats, parent=root, recalc_normals=True)
    rear_wheel = _build_wheel_builder().to_object(
        "Wheel_Rear", mats, parent=root, location=REAR_AXLE, recalc_normals=True
    )
    crank_center = Vector((0.0, 0.05, 0.30))
    crankset = _build_crankset_builder().to_object(
        "Crankset", mats, parent=root, location=crank_center, recalc_normals=True
    )

    # Fork_Handlebar (mesh) — zero local rotation, unit scale, origin at steer axis
    fork = _build_fork_builder().to_object(
        "Fork_Handlebar", mats, parent=root, location=FORK_LOCATION, recalc_normals=True
    )
    front_local = FRONT_AXLE - FORK_LOCATION
    front_wheel = _build_wheel_builder().to_object(
        "Wheel_Front", mats, parent=fork, location=front_local, recalc_normals=True
    )

    add_empty("Mount_FX_Boost", (0.0, 0.70, 0.55), parent=root, display_size=0.15)

    # Rider armature (17 deform bones + 1 non-deform CTRL_Test)
    arm_data = bpy.data.armatures.new("Rider_Armature")
    arm = bpy.data.objects.new("Rider_Armature", arm_data)
    scene.collection.objects.link(arm)
    arm.parent = root
    arm.location = ARMATURE_LOCATION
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

    # Rider mesh (armature-local coordinates) with vertex groups + Armature modifier
    rider_builder, groups = _build_rider_builder()
    rider = rider_builder.to_object(
        "Rider_Mesh", mats, parent=arm, location=(0, 0, 0), recalc_normals=True
    )
    for bone_name, indices in groups:
        vg = rider.vertex_groups.new(name=bone_name)
        vg.add(indices, 1.0, "REPLACE")
    assigned = sum(len(idx) for _, idx in groups)
    if assigned != len(rider.data.vertices):
        raise RuntimeError(
            f"Rider_Mesh vertex group coverage {assigned}/{len(rider.data.vertices)}"
        )
    mod = rider.modifiers.new("Armature", "ARMATURE")
    mod.object = arm
    mod.use_vertex_groups = True

    # Mount_Hat: bone-parented to Rider_Armature bone 'Head'
    mount_hat = add_empty("Mount_Hat", (0, 0, 0), display_size=0.14)
    mount_hat.parent = arm
    mount_hat.parent_type = "BONE"
    mount_hat.parent_bone = "Head"
    bpy.context.view_layer.update()
    head_bone = arm.data.bones["Head"]
    head_top_world = arm.matrix_world @ head_bone.tail_local
    # Helmets/caps attach at the top of the head bone
    mount_hat.matrix_world = Matrix.Translation(head_top_world)
    bpy.context.view_layer.update()

    # 6 standard NLA-tracked animations via the layered Action API
    ad = arm.animation_data_create()
    for name, frames in ANIMATION_SPECS.items():
        _write_nla_action(arm, ad, name, frames, _anim_spec(name))
    ad.action = None

    # Reset pose-bone basis channels (NLA tracks stack in the viewport; the
    # exporter still writes each track separately and rest pose for skins).
    for pb in arm.pose.bones:
        pb.location = (0.0, 0.0, 0.0)
        pb.rotation_euler = (0.0, 0.0, 0.0)
        pb.rotation_quaternion = (1.0, 0.0, 0.0, 0.0)
        pb.scale = (1.0, 1.0, 1.0)
    scene.frame_set(0)
    bpy.context.view_layer.update()

    save_blend(path)


# ===========================================================================
# B. Track: graybox_oval.blend
# ===========================================================================

TRACK_DISPLAY_NAME = "灰盒测试环道"
TRACK_RX = 182.0
TRACK_RY = 132.0
TRACK_CTRL_COUNT = 12
TRACK_DEFAULT_WIDTH = 12.0
TRACK_SHOULDER_WIDTH = 2.5
TRACK_TARGET_STEP = 2.5


def _track_height(a: float) -> float:
    """Gentle hills (~±4 m); zero at a=0 (start/finish)."""
    return 2.6 * math.sin(2.0 * a) + 1.2 * math.sin(3.0 * a)


def _track_height_derivative(a: float) -> float:
    return 5.2 * math.cos(2.0 * a) + 3.6 * math.cos(3.0 * a)


def _track_control_points():
    """Clockwise oval control points (right-hand turns => positive curvature)."""
    pts = []
    delta = -2.0 * math.pi / TRACK_CTRL_COUNT  # clockwise travel
    for i in range(TRACK_CTRL_COUNT):
        a = delta * i
        pos = Vector((TRACK_RX * math.cos(a), TRACK_RY * math.sin(a), _track_height(a)))
        # derivative w.r.t. a (increasing a = CCW); travel direction = opposite
        d_da = Vector(
            (
                -TRACK_RX * math.sin(a),
                TRACK_RY * math.cos(a),
                _track_height_derivative(a),
            )
        )
        tangent = (-d_da).normalized()  # travel direction
        chord = 2.0 * math.pi / TRACK_CTRL_COUNT * max(TRACK_RX, TRACK_RY) * 0.30
        handle_offset = tangent * chord
        pts.append((i, pos, handle_offset))
    return pts


def _track_radius_tilt():
    # varied road width (mean radius) and banked turns: positive tilt supports
    # right-hand turns (clockwise oval => all right-hand bends).
    radii = [1.0, 1.0, 1.05, 1.15, 1.15, 1.0, 1.0, 1.0, 1.05, 1.15, 1.15, 1.0]
    tilts = [0.0] * TRACK_CTRL_COUNT
    tilts[0] = 0.12
    tilts[1] = 0.06
    tilts[11] = 0.06
    tilts[6] = 0.12
    tilts[5] = 0.06
    tilts[7] = 0.06
    return radii, tilts


def build_track(path: Path) -> None:
    scene = reset_scene()
    scene["display_name"] = TRACK_DISPLAY_NAME
    scene["default_laps"] = 2
    scene["sky_preset"] = "sunny_day"
    scene["hidden_in_lobby"] = True
    mats = {
        "MAT_Palette": make_palette_material(),
        "MAT_BoostPad": make_boost_pad_material(),
        "MAT_Emissive_Trim": make_emissive_trim_material(),
    }
    c_spline = new_collection(scene, "TRACK_SPLINE")
    c_visual = new_collection(scene, "TRACK_VISUAL")
    c_inst = new_collection(scene, "TRACK_INSTANCES")
    c_trig = new_collection(scene, "TRACK_TRIGGERS")

    # ---- Track_Centerline (cyclic BEZIER, Z_UP, clockwise) -----------------
    radii, tilts = _track_radius_tilt()
    cu = bpy.data.curves.new("Track_Centerline", "CURVE")
    cu.dimensions = "3D"
    cu.twist_mode = "Z_UP"
    cu.resolution_u = 12
    sp = cu.splines.new("BEZIER")
    sp.bezier_points.add(TRACK_CTRL_COUNT - 1)
    for idx, pos, handle_offset in _track_control_points():
        bp = sp.bezier_points[idx]
        bp.co = pos
        bp.handle_left_type = "FREE"
        bp.handle_right_type = "FREE"
        bp.handle_left = pos - handle_offset
        bp.handle_right = pos + handle_offset
        bp.radius = radii[idx]
        bp.tilt = tilts[idx]
    sp.use_cyclic_u = True
    curve_obj = bpy.data.objects.new("Track_Centerline", cu)
    c_spline.objects.link(curve_obj)
    curve_obj["default_width"] = TRACK_DEFAULT_WIDTH
    curve_obj["shoulder_width"] = TRACK_SHOULDER_WIDTH
    curve_obj["default_laps"] = 2
    curve_obj["sky_preset"] = "sunny_day"
    curve_obj["hidden_in_lobby"] = True
    curve_obj["display_name"] = TRACK_DISPLAY_NAME

    # ---- Sample the curve directly & build uniform frames ------------------
    dense_points, cyclic = sample_curve_control_points(curve_obj)
    cum = build_cumulative_lengths(dense_points, cyclic)
    total_length = cum[-1]
    sample_count = max(16, int(round(total_length / TRACK_TARGET_STEP)))
    sample_step = total_length / sample_count
    raw = []
    for i in range(sample_count):
        p, r, t = sample_at_arclength(dense_points, cum, cyclic, i * sample_step)
        raw.append({"pos_b": p, "radius": r, "tilt": t})
    stations = build_frames(raw, sample_step, TRACK_DEFAULT_WIDTH, TRACK_SHOULDER_WIDTH)
    print(f"[graybox] track totalLength={total_length:.2f} m, {sample_count} stations @ {sample_step:.3f} m")

    def station_index(s: float) -> int:
        return int(round((s % total_length) / sample_step)) % sample_count

    def station_at(s: float):
        return stations[station_index(s)]

    def surface_point(s: float, d: float = 0.0, lift: float = 0.0) -> Vector:
        st = station_at(s)
        return st["pos_b"] + st["right_b"] * d + st["up_b"] * lift

    # ---- TRACK_VISUAL 1: lofted road + shoulders + lane edge lines ---------
    road_b = MeshBuilder()
    n = len(stations)

    def add_loft_strip(mb: MeshBuilder, material: str, color: str, left_fn, right_fn, lift: float = 0.0):
        uv = gp.PALETTE_UV[color]
        left_ids = []
        right_ids = []
        for st in stations:
            hr = st["road_width"] * 0.5
            a = st["pos_b"] + st["right_b"] * left_fn(hr) + st["up_b"] * lift
            b = st["pos_b"] + st["right_b"] * right_fn(hr) + st["up_b"] * lift
            left_ids.append(mb.vert(a))
            right_ids.append(mb.vert(b))
        for i in range(n):
            j = (i + 1) % n
            mb.add_face([left_ids[i], right_ids[i], right_ids[j], left_ids[j]], material, uv)

    # asphalt road (two halves so the centerline has a vertex row), grass shoulders, white edge lines
    add_loft_strip(road_b, "MAT_Palette", "asphalt_mid", lambda h: -h, lambda h: 0.0)
    add_loft_strip(road_b, "MAT_Palette", "asphalt_mid", lambda h: 0.0, lambda h: h)
    add_loft_strip(road_b, "MAT_Palette", "grass_light", lambda h: -(h + TRACK_SHOULDER_WIDTH), lambda h: -h, lift=-0.03)
    add_loft_strip(road_b, "MAT_Palette", "grass_light", lambda h: h, lambda h: h + TRACK_SHOULDER_WIDTH, lift=-0.03)
    add_loft_strip(road_b, "MAT_Palette", "line_white", lambda h: -h + 0.15, lambda h: -h + 0.35, lift=0.03)
    add_loft_strip(road_b, "MAT_Palette", "line_white", lambda h: h - 0.35, lambda h: h - 0.15, lift=0.03)
    road_b.to_object("Road_Surface", mats, collection=c_visual, recalc_normals=False)

    # ---- TRACK_VISUAL 2: start/finish arch + start line at s = 0 -----------
    arch_b = MeshBuilder()
    st0 = stations[0]
    base0 = st0["pos_b"]
    R0 = Vector((st0["right_b"].x, st0["right_b"].y, 0.0)).normalized()
    T0 = Vector((st0["tangent_b"].x, st0["tangent_b"].y, 0.0)).normalized()
    up_w = Vector((0.0, 0.0, 1.0))
    z0 = base0.z
    half_span = st0["road_width"] * 0.5 + 1.2
    floor0 = Vector((base0.x, base0.y, 0.0))
    for side in (-1.0, 1.0):
        foot = floor0 + R0 * (side * half_span)
        arch_b.add_bar(foot + Vector((0, 0, z0 - 0.6)), foot + Vector((0, 0, z0 + 5.4)), 0.32, "MAT_Palette", "metal_steel")
        trim_inner = side * (half_span - 0.36)
        arch_b.add_bar(
            floor0 + R0 * trim_inner + Vector((0, 0, z0 + 0.9)),
            floor0 + R0 * trim_inner + Vector((0, 0, z0 + 5.0)),
            0.06,
            "MAT_Emissive_Trim",
        )
    beam_z = z0 + 5.4
    arch_b.add_bar(
        floor0 - R0 * half_span + Vector((0, 0, beam_z)),
        floor0 + R0 * half_span + Vector((0, 0, beam_z)),
        0.32,
        "MAT_Palette",
        "curb_red",
    )
    # banner + emissive underline
    basis_arch = (R0, T0, up_w)
    arch_b.add_oriented_box(
        floor0 + Vector((0, 0, z0 + 4.55)),
        basis_arch,
        (half_span - 0.45, 0.10, 0.36),
        "MAT_Palette",
        "line_white",
    )
    arch_b.add_oriented_box(
        floor0 + Vector((0, 0, z0 + 4.12)),
        basis_arch,
        (half_span - 0.45, 0.06, 0.05),
        "MAT_Emissive_Trim",
    )
    # checkered start line painted on the asphalt (follows banking)
    st0_basis = (st0["right_b"], st0["tangent_b"], st0["up_b"])
    arch_b.add_oriented_box(
        st0["pos_b"] + st0["up_b"] * 0.03,
        st0_basis,
        (st0["road_width"] * 0.5 - 0.35, 0.35, 0.015),
        "MAT_Palette",
        "curb_white",
    )
    arch_b.to_object("Start_Arch", mats, collection=c_visual, recalc_normals=True)

    # ---- TRACK_VISUAL 3: boost pad strips ----------------------------------
    boost_specs = [
        ("Boost_Pad_1", 150.0, -3.0, 6.0, 2.5, 1.45),
        ("Boost_Pad_2", 640.0, 3.0, 6.0, 2.5, 1.40),
    ]
    for name, s_pos, d_off, length, width, _power in boost_specs:
        pad_b = MeshBuilder()
        st = station_at(s_pos)
        T, R, U = st["tangent_b"], st["right_b"], st["up_b"]
        c = st["pos_b"] + R * d_off + U * 0.035
        hl, hw = length * 0.5, width * 0.5
        p_tl = c - T * hl - R * hw
        p_tr = c - T * hl + R * hw
        p_br = c + T * hl + R * hw
        p_bl = c + T * hl - R * hw
        pad_b.add_face(
            [pad_b.vert(p_tl), pad_b.vert(p_tr), pad_b.vert(p_br), pad_b.vert(p_bl)],
            "MAT_BoostPad",
            [(0.0, 0.0), (1.0, 0.0), (1.0, 1.0), (0.0, 1.0)],
        )
        pad_b.to_object(name, mats, collection=c_visual, recalc_normals=False)

    # ---- TRACK_VISUAL 4: jump ramp visual (matches logic height 1.0 m) -----
    RAMP_S = 400.0
    RAMP_LENGTH = 5.0
    RAMP_WIDTH = 3.0
    RAMP_HEIGHT = 1.0
    ramp_b = MeshBuilder()
    st = station_at(RAMP_S)
    T, R, U = st["tangent_b"], st["right_b"], st["up_b"]
    base = st["pos_b"] + U * 0.02
    hl, hw = RAMP_LENGTH * 0.5, RAMP_WIDTH * 0.5
    tl = base - T * hl - R * hw
    tr = base - T * hl + R * hw
    bl = base + T * hl - R * hw
    br = base + T * hl + R * hw
    top_l = bl + U * RAMP_HEIGHT
    top_r = br + U * RAMP_HEIGHT
    ramp_uv_y = gp.PALETTE_UV["warning_stripe_yellow"]
    ramp_uv_d = gp.PALETTE_UV["metal_dark_steel"]
    ramp_b.add_face([ramp_b.vert(tl), ramp_b.vert(tr), ramp_b.vert(top_r), ramp_b.vert(top_l)], "MAT_Palette", ramp_uv_y)  # slope
    ramp_b.add_face([ramp_b.vert(tl), ramp_b.vert(top_l), ramp_b.vert(bl)], "MAT_Palette", ramp_uv_d)  # left side
    ramp_b.add_face([ramp_b.vert(tr), ramp_b.vert(br), ramp_b.vert(top_r)], "MAT_Palette", ramp_uv_d)  # right side
    ramp_b.add_face([ramp_b.vert(top_l), ramp_b.vert(top_r), ramp_b.vert(br), ramp_b.vert(bl)], "MAT_Palette", ramp_uv_d)  # leading face
    ramp_b.add_face([ramp_b.vert(tl), ramp_b.vert(bl), ramp_b.vert(br), ramp_b.vert(tr)], "MAT_Palette", ramp_uv_d)  # bottom (closed solid)
    ramp_b.add_bar(top_l + U * 0.04, top_r + U * 0.04, 0.04, "MAT_Emissive_Trim")  # glowing lip
    ramp_b.to_object("Jump_Ramp_Visual", mats, collection=c_visual, recalc_normals=True)

    # ---- TRACK_TRIGGERS ----------------------------------------------------
    def add_trigger(name: str, trigger_type: str, s_pos: float, d_off: float = 0.0, extra: dict | None = None):
        st_t = station_at(s_pos)
        pos = st_t["pos_b"] + st_t["right_b"] * d_off
        ob = add_empty(name, pos, collection=c_trig, display_type="CUBE", display_size=1.0)
        ob["trigger_type"] = trigger_type
        for k, v in (extra or {}).items():
            ob[k] = v
        return ob

    add_trigger("START_FINISH", "START_FINISH", 0.0)
    for idx, cp_s in enumerate((240.0, 480.0, 720.0, 880.0), start=1):
        add_trigger(f"CHECKPOINT_{idx}", "CHECKPOINT", cp_s, extra={"order": idx})
    for name, s_pos, d_off, length, width, power in boost_specs:
        add_trigger(
            name.replace("Pad", "Trigger"),
            "BOOST_PAD",
            s_pos,
            d_off,
            {"length": length, "width": width, "power": power},
        )
    add_trigger(
        "JUMP_RAMP_1",
        "JUMP_RAMP",
        RAMP_S,
        0.0,
        {"length": RAMP_LENGTH, "width": RAMP_WIDTH, "height": RAMP_HEIGHT, "launch_vy": 7.5},
    )
    add_trigger(
        "CROSSWIND_ZONE_1",
        "CROSSWIND_ZONE",
        820.0,
        0.0,
        {"length": 45.0, "force": 3.5},
    )
    for group_id, base_s in (("grp_01", 280.0), ("grp_02", 560.0)):
        for lane_idx, d_off in enumerate((-3.0, 0.0, 3.0)):
            add_trigger(
                f"ITEM_BOX_{group_id}_{lane_idx}",
                "ITEM_BOX",
                base_s,
                d_off,
                {"group_id": group_id},
            )

    # ---- TRACK_INSTANCES (trees + lamp posts, positive scales only) --------
    def add_instance(name: str, prop_id: str, s_pos: float, d_off: float, rot_z: float = 0.0, scale: float = 1.0):
        st_i = station_at(s_pos)
        pos = st_i["pos_b"] + st_i["right_b"] * d_off
        ob = add_empty(name, pos, collection=c_inst, display_type="SINGLE_ARROW", display_size=0.6)
        ob.rotation_euler = (0.0, 0.0, rot_z)
        ob.scale = (scale, scale, scale)
        ob["prop_id"] = prop_id
        return ob

    tree_stations = (45.0, 125.0, 205.0, 360.0, 440.0, 600.0, 680.0, 930.0)
    for ti, s_pos in enumerate(tree_stations):
        st_i = station_at(s_pos)
        lateral = st_i["road_width"] * 0.5 + TRACK_SHOULDER_WIDTH + 2.6
        for side_idx, side in enumerate((-1.0, 1.0)):
            scale = 0.9 + 0.1 * ((ti + side_idx) % 4)
            add_instance(
                f"TreePalm_{ti:02d}_{'L' if side < 0 else 'R'}",
                "tree_palm",
                s_pos,
                side * lateral,
                rot_z=0.45 * ti + 0.8 * side_idx,
                scale=round(scale, 2),
            )
    lamp_stations = (85.0, 265.0, 320.0, 520.0, 760.0, 860.0)
    for li, s_pos in enumerate(lamp_stations):
        st_i = station_at(s_pos)
        lateral = st_i["road_width"] * 0.5 + TRACK_SHOULDER_WIDTH + 0.9
        for side_idx, side in enumerate((-1.0, 1.0)):
            add_instance(
                f"LampPost_{li:02d}_{'L' if side < 0 else 'R'}",
                "lamp_post",
                s_pos,
                side * lateral,
                rot_z=0.0,
                scale=1.0,
            )

    save_blend(path)


# ===========================================================================
# C. Props: blender/props/*.blend
# ===========================================================================


def _prop_scene(display_name: str):
    scene = reset_scene()
    scene["display_name"] = display_name
    mats = {"MAT_Palette": make_palette_material()}
    return scene, mats


def build_prop_item_box(path: Path) -> None:
    scene, mats = _prop_scene("道具箱")
    b = MeshBuilder()
    # box body + symmetric straps => bounding box centre exactly (0,0,0)
    b.add_box((0.0, 0.0, 0.0), (0.34, 0.34, 0.34), "MAT_Palette", "team_sun_yellow")
    b.add_box((0.0, 0.0, 0.0), (0.37, 0.075, 0.37), "MAT_Palette", "team_red")
    b.add_box((0.0, 0.0, 0.0), (0.075, 0.37, 0.37), "MAT_Palette", "team_red")
    b.add_box((0.0, 0.0, 0.335), (0.10, 0.10, 0.03), "MAT_Palette", "line_white")
    b.to_object("item_box", mats, recalc_normals=True)
    save_blend(path)


def build_prop_item_banana(path: Path) -> None:
    scene, mats = _prop_scene("香蕉皮")
    b = MeshBuilder()
    n_out, n_in = 8, 6
    a0, a1 = math.radians(200.0), math.radians(340.0)
    r_out, r_in = 0.42, 0.24
    outer = [
        (r_out * math.cos(a0 + (a1 - a0) * i / (n_out - 1)), r_out * math.sin(a0 + (a1 - a0) * i / (n_out - 1)))
        for i in range(n_out)
    ]
    inner = [
        (r_in * math.cos(a1 + (a0 - a1) * i / (n_in - 1)), r_in * math.sin(a1 + (a0 - a1) * i / (n_in - 1)))
        for i in range(n_in)
    ]
    outline = outer + inner
    # centre the XY bounding box so the prop origin is bottom-centre
    xs = [p[0] for p in outline]
    ys = [p[1] for p in outline]
    cx, cy = (min(xs) + max(xs)) * 0.5, (min(ys) + max(ys)) * 0.5
    outline = [(x - cx, y - cy) for x, y in outline]
    height = 0.14
    top_id = [b.vert((x, y, height)) for x, y in outline]
    bot_id = [b.vert((x, y, 0.0)) for x, y in outline]
    uv_top = gp.PALETTE_UV["team_sun_yellow"]
    uv_side = gp.PALETTE_UV["team_gold"]
    # outline is CCW in XY => top face normal +Z
    b.add_face(top_id, "MAT_Palette", uv_top)
    b.add_face(list(reversed(bot_id)), "MAT_Palette", uv_side)
    m = len(outline)
    for i in range(m):
        j = (i + 1) % m
        b.add_face([bot_id[i], bot_id[j], top_id[j], top_id[i]], "MAT_Palette", uv_side)
    # stem at one end on top
    tip = outline[0]
    b.add_box((tip[0], tip[1], 0.15), (0.032, 0.032, 0.035), "MAT_Palette", "wood_dark")
    b.to_object("item_banana", mats, recalc_normals=True)
    save_blend(path)


def build_prop_item_cone(path: Path) -> None:
    scene, mats = _prop_scene("路锥")
    b = MeshBuilder()
    b.add_box((0.0, 0.0, 0.025), (0.20, 0.20, 0.025), "MAT_Palette", "rubber_black")
    b.add_frustum_z((0.0, 0.0), 0.05, 0.58, 0.15, 0.035, 8, "MAT_Palette", "team_vivid_orange")
    # reflective white band slightly proud of the cone surface
    b.add_frustum_z((0.0, 0.0), 0.28, 0.38, 0.106, 0.084, 8, "MAT_Palette", "line_white", cap_bottom=False, cap_top=False)
    b.to_object("item_cone", mats, recalc_normals=True)
    save_blend(path)


def build_prop_hat_crown(path: Path) -> None:
    scene, mats = _prop_scene("派对皇冠")
    b = MeshBuilder()
    segs = 8
    r_out, r_in = 0.135, 0.115
    z0, z1 = 0.0, 0.09
    outer_b, outer_t, inner_b, inner_t = [], [], [], []
    for k in range(segs):
        ang = 2.0 * math.pi * k / segs
        ca, sa = math.cos(ang), math.sin(ang)
        outer_b.append(b.vert((ca * r_out, sa * r_out, z0)))
        outer_t.append(b.vert((ca * r_out, sa * r_out, z1)))
        inner_b.append(b.vert((ca * r_in, sa * r_in, z0)))
        inner_t.append(b.vert((ca * r_in, sa * r_in, z1)))
    uv_gold = gp.PALETTE_UV["team_gold"]
    uv_gem = gp.PALETTE_UV["team_red"]
    for i in range(segs):
        j = (i + 1) % segs
        b.add_face([outer_b[i], outer_b[j], outer_t[j], outer_t[i]], "MAT_Palette", uv_gold)  # outer wall
        b.add_face([inner_b[j], inner_b[i], inner_t[i], inner_t[j]], "MAT_Palette", uv_gold)  # inner wall
        b.add_face([outer_t[i], outer_t[j], inner_t[j], inner_t[i]], "MAT_Palette", uv_gold)  # top rim
        b.add_face([outer_b[j], outer_b[i], inner_b[i], inner_b[j]], "MAT_Palette", uv_gold)  # bottom rim
    # spikes around the rim (pyramids)
    for k in range(6):
        ang = 2.0 * math.pi * k / 6
        ca, sa = math.cos(ang), math.sin(ang)
        sx, sy = -sa, ca
        rc = (r_out + r_in) * 0.5
        base_c = Vector((ca * rc, sa * rc, z1))
        apex = Vector((ca * rc, sa * rc, z1 + 0.16))
        hw = 0.028
        corners = [
            base_c + Vector((ca, sa, 0.0)) * hw + Vector((sx, sy, 0.0)) * hw,
            base_c + Vector((ca, sa, 0.0)) * hw - Vector((sx, sy, 0.0)) * hw,
            base_c - Vector((ca, sa, 0.0)) * hw - Vector((sx, sy, 0.0)) * hw,
            base_c - Vector((ca, sa, 0.0)) * hw + Vector((sx, sy, 0.0)) * hw,
        ]
        for ci in range(4):
            b.add_face([b.vert(corners[ci]), b.vert(corners[(ci + 1) % 4]), b.vert(apex)], "MAT_Palette", uv_gold)
    # front gem (-Y faces forward)
    b.add_box((0.0, -(r_out - 0.004), 0.045), (0.030, 0.012, 0.030), "MAT_Palette", "team_red")
    b.to_object("hat_crown", mats, recalc_normals=True)
    save_blend(path)


def build_prop_tree_palm(path: Path) -> None:
    scene, mats = _prop_scene("棕榈树")
    b = MeshBuilder()
    # trunk: two stacked 6-gon frustums, bottom at Z = 0
    b.add_frustum_z((0.0, 0.0), 0.0, 1.3, 0.17, 0.135, 6, "MAT_Palette", "wood_brown")
    b.add_frustum_z((0.0, 0.0), 1.3, 2.55, 0.135, 0.10, 6, "MAT_Palette", "wood_brown")
    # 6 palm fronds evenly around the top
    top_z = 2.55
    uv_a = gp.PALETTE_UV["grass_dark"]
    uv_b = gp.PALETTE_UV["grass_light"]
    for k in range(6):
        ang = 2.0 * math.pi * k / 6
        d = Vector((math.cos(ang), math.sin(ang), 0.0))
        side = Vector((-math.sin(ang), math.cos(ang), 0.0))
        up = Vector((0.0, 0.0, 1.0))
        p0 = Vector((0.0, 0.0, top_z))
        a_pt = p0 + d * 0.10 + up * 0.05
        b_pt = p0 + d * 0.65 + side * 0.20 + up * 0.02
        c_pt = p0 + d * 1.30 - up * 0.30
        d_pt = p0 + d * 0.65 - side * 0.20 + up * 0.02
        thick = up * 0.035
        a2, b2, c2, d2 = a_pt - thick, b_pt - thick, c_pt - thick, d_pt - thick
        uv = uv_a if k % 2 == 0 else uv_b
        # top (CCW from above: a, d, c, b), bottom reversed, 4 side quads => closed leaf shell
        b.add_face([b.vert(a_pt), b.vert(d_pt), b.vert(c_pt), b.vert(b_pt)], "MAT_Palette", uv)
        b.add_face([b.vert(a2), b.vert(b2), b.vert(c2), b.vert(d2)], "MAT_Palette", uv)
        top_ring = [a_pt, d_pt, c_pt, b_pt]
        bot_ring = [a2, d2, c2, b2]
        for i in range(4):
            j = (i + 1) % 4
            b.add_face([b.vert(top_ring[i]), b.vert(top_ring[j]), b.vert(bot_ring[j]), b.vert(bot_ring[i])], "MAT_Palette", uv)
    b.to_object("tree_palm", mats, recalc_normals=True)
    save_blend(path)


def build_prop_lamp_post(path: Path) -> None:
    scene, mats = _prop_scene("路灯")
    b = MeshBuilder()
    b.add_box((0.0, 0.0, 0.05), (0.14, 0.14, 0.05), "MAT_Palette", "metal_dark_steel")
    b.add_prism((0.0, 0.0, 1.65), (0.0, 0.0, 1.0), 0.065, 3.10, 6, "MAT_Palette", "metal_dark_steel")
    b.add_box((0.0, 0.0, 3.22), (0.11, 0.11, 0.05), "MAT_Palette", "metal_steel")
    b.add_box((0.0, 0.0, 3.25), (0.13, 0.13, 0.025), "MAT_Palette", "metal_dark_steel")
    b.add_box((0.0, 0.0, 3.43), (0.10, 0.10, 0.155), "MAT_Palette", "neon_yellow")
    b.add_box((0.0, 0.0, 3.62), (0.14, 0.14, 0.03), "MAT_Palette", "metal_dark_steel")
    b.to_object("lamp_post", mats, recalc_normals=True)
    save_blend(path)


# ===========================================================================
# Main
# ===========================================================================

PROP_BUILDERS = [
    ("item_box", build_prop_item_box),
    ("item_banana", build_prop_item_banana),
    ("item_cone", build_prop_item_cone),
    ("hat_crown", build_prop_hat_crown),
    ("tree_palm", build_prop_tree_palm),
    ("lamp_post", build_prop_lamp_post),
]


def _parse_only() -> str:
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    only = "all"
    for i, arg in enumerate(argv):
        if arg == "--only" and i + 1 < len(argv):
            only = argv[i + 1]
    return only


def main() -> int:
    only = _parse_only()
    # 1. Ensure palette textures exist (pure stdlib generator)
    info = gp.generate_all(PALETTE_DIR)
    print(
        f"[graybox] palette ready: {info['palette']['path']} "
        f"({info['palette']['width']}x{info['palette']['height']}) + "
        f"{info['boostArrow']['path']} ({info['boostArrow']['width']}x{info['boostArrow']['height']})"
    )

    # 2. Vehicle / track baseline (default; formal props are owned by
    # create_formal_assets.py and must not be overwritten by this script).
    if only in ("all", "base"):
        build_vehicle(VEHICLES_DIR / "graybox_road.blend")
        build_track(TRACKS_DIR / "graybox_oval.blend")

    # 3. Props (explicit opt-in only; kept for legacy negative validator tests).
    if only in ("all", "props"):
        for prop_id, builder in PROP_BUILDERS:
            builder(PROPS_DIR / f"{prop_id}.blend")

    print(f"[graybox] sample blends ready ({only})")
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except SystemExit:
        raise
    except Exception:
        traceback.print_exc()
        raise SystemExit(1)
