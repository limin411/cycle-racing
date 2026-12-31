#!/usr/bin/env python3
"""Shared helpers for the formal prop generators (items, hats, decor).

Prop builders live in ``formal_items.py`` (gameplay items + party hats) and
``formal_decor.py`` (track-side decorations).  Both use the shared-vertex
``Geo`` builder from ``lowpoly.py`` and the palette materials from
``create_graybox_samples.py``; nothing here introduces new materials or
textures.
"""

from __future__ import annotations

import sys
from pathlib import Path

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from mathutils import Vector  # noqa: E402

import create_graybox_samples as gray  # noqa: E402
import generate_palette as gp  # noqa: E402

REPO_ROOT = Path(__file__).resolve().parents[2]
BLENDER_DIR = REPO_ROOT / "blender"
PROPS_DIR = BLENDER_DIR / "props"

MeshBuilder = gray.MeshBuilder
PALETTE_UV = gp.PALETTE_UV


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


# ---------------------------------------------------------------------------
# Geo-based prop output (closed shells, smooth shading with sharp edges)
# ---------------------------------------------------------------------------


def normalize_geo(geo: "Geo", delta) -> None:
    dx, dy, dz = delta
    geo.verts = [(x + dx, y + dy, z + dz) for x, y, z in geo.verts]


def save_prop_geo(parts, prop_id: str, display_name: str, mode: str = "bottom", emissive: bool = False) -> None:
    """Write a prop .blend from one or more ``Geo`` parts.

    ``parts`` is a list of ``(name, geo, origin)`` tuples.  ``origin`` is
    ``None`` for the main body (object origin at the prop origin) or a
    ``Vector`` in prop space for a separately pivoted part (e.g. a waving arm
    whose origin sits on the shoulder).
    """
    from mathutils import Vector

    scene = gray.reset_scene()
    scene["display_name"] = display_name
    mats = {"MAT_Palette": gray.make_palette_material()}
    if emissive:
        mats["MAT_Emissive_Trim"] = gray.make_emissive_trim_material()
    xs = [v[0] for _n, geo, _o in parts for v in geo.verts]
    ys = [v[1] for _n, geo, _o in parts for v in geo.verts]
    zs = [v[2] for _n, geo, _o in parts for v in geo.verts]
    dx = -(min(xs) + max(xs)) * 0.5
    dy = -(min(ys) + max(ys)) * 0.5
    dz = -(min(zs) + max(zs)) * 0.5 if mode == "center" else -min(zs)
    for name, geo, origin in parts:
        normalize_geo(geo, (dx, dy, dz))
        if origin is None:
            geo.to_object(name, mats)
        else:
            pivot = Vector(origin) + Vector((dx, dy, dz))
            geo.verts = [(x - pivot.x, y - pivot.y, z - pivot.z) for x, y, z in geo.verts]
            geo.to_object(name, mats, location=pivot)
    gray.save_blend(PROPS_DIR / f"{prop_id}.blend")
