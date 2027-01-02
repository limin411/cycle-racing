#!/usr/bin/env python3
"""High-Precision RG/MG-Style RX-78 Gundam Mobile Suit (`gundam_ms.blend`).

Sculpted angular mechanical geometry (NO raw boxy cubes):
  * Tapered chamfered octagonal armor blocks & custom airfoil wing prisms
  * Edge-split normal shading (razor-crisp armor bevels + silky round nozzles)
  * Dedicated Gunpla panel-line PBR textures + shield decal plate
  * Concentric multi-stage flared vernier rocket bells (pack + calves + soles)
  * Exposed gunmetal inner frame joints, louver vents, hydraulics & vulcan guns
  * True tapered hexagonal Kite Shield + detailed fluted Beam Rifle w/ E-Pac
  * Zero visible bicycle parts; preserves all validator/exporter contracts.
"""

from __future__ import annotations

import math
import sys
from pathlib import Path

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

import bmesh  # noqa: E402
import bpy  # noqa: E402
from mathutils import Euler, Matrix, Vector  # noqa: E402

import create_graybox_samples as gray  # noqa: E402
import pbr_kit as pk  # noqa: E402

FPS = 30
REPO_ROOT = Path(__file__).resolve().parents[2]
TARGET_PATH = REPO_ROOT / "blender" / "vehicles" / "gundam_ms.blend"

CLIP_FRAMES = {
    "Pedal_Sit": 30,
    "Pedal_Sprint": 20,
    "Aero_Tuck": 15,
    "Jump_Air": 24,
    "Hit_Spin": 30,
    "Celebrate": 45,
}


# ---------------------------------------------------------------------------
# Crisp Hard-Surface Sculpting Primitives (all rigidly bone-weighted)
# ---------------------------------------------------------------------------


def _bind_geo(g: pk.PbrGeo, tmp: pk.PbrGeo, bone: str, center=(0.0, 0.0, 0.0), rot=(0.0, 0.0, 0.0)) -> None:
    rm = Euler(rot, "XYZ").to_matrix()
    off = Vector(center)
    idx_map = {}
    for i, v in enumerate(tmp.verts):
        nv = off + (rm @ Vector(v))
        ni = g.vert(nv)
        idx_map[i] = ni
        g.weight(ni, {bone: 1.0})
    for fidxs, fmat, fuvs in tmp.faces:
        g.face([idx_map[i] for i in fidxs], fmat, fuvs)


def _oct_ring(hx: float, hy: float, z: float, c: float, dy: float = 0.0) -> list[tuple[float, float, float]]:
    """8-point planar-chamfered Gunpla octagon ring."""
    cx = min(c, hx * 0.48)
    cy = min(c, hy * 0.48)
    return [
        (hx - cx, -hy + dy, z),
        (hx, -hy + cy + dy, z),
        (hx, hy - cy + dy, z),
        (hx - cx, hy + dy, z),
        (-hx + cx, hy + dy, z),
        (-hx, hy - cy + dy, z),
        (-hx, -hy + cy + dy, z),
        (-hx + cx, -hy + dy, z),
    ]


def _add_chamfer_block(
    g: pk.PbrGeo,
    center,
    half,
    mat: str,
    bone: str,
    *,
    chamfer: float = 0.015,
    top_scale: tuple[float, float] = (1.0, 1.0),
    bot_scale: tuple[float, float] = (1.0, 1.0),
    top_dy: float = 0.0,
    bot_dy: float = 0.0,
    rot: tuple[float, float, float] = (0.0, 0.0, 0.0),
    uv_scale: float = 1.8,
) -> None:
    """Crisp angular tapered armor block with planar 45-degree Gunpla chamfers (~60 tris)."""
    hx, hy, hz = half
    ch = min(chamfer, min(hx, hy, hz) * 0.46)
    tmp = pk.PbrGeo(default_box_uv=uv_scale)
    thx, thy = hx * top_scale[0], hy * top_scale[1]
    bhx, bhy = hx * bot_scale[0], hy * bot_scale[1]
    z0, z1 = -hz, hz
    # Slight vertical chamfer lip top & bottom so light catches crisp bevel highlights!
    rings = [
        _oct_ring(max(bhx - ch * 0.55, 0.002), max(bhy - ch * 0.55, 0.002), z0, ch * 0.65, bot_dy),
        _oct_ring(bhx, bhy, z0 + ch * 0.55, ch, bot_dy * 0.85),
        _oct_ring(thx, thy, z1 - ch * 0.55, ch, top_dy * 0.85),
        _oct_ring(max(thx - ch * 0.55, 0.002), max(thy - ch * 0.55, 0.002), z1, ch * 0.65, top_dy),
    ]
    tmp.loft_rings(rings, mat, cap_start=True, cap_end=True, uv_scale=uv_scale)
    _bind_geo(g, tmp, bone, center=center, rot=rot)


def _add_prism(
    g: pk.PbrGeo,
    pts_front: list[tuple[float, float, float]],
    pts_back: list[tuple[float, float, float]],
    mat: str,
    bone: str,
    *,
    uv_scale: float = 1.8,
) -> None:
    n = len(pts_front)
    fv = [g.vert(p) for p in pts_front]
    bv = [g.vert(p) for p in pts_back]
    for vi in fv + bv:
        g.weight(vi, {bone: 1.0})
    g.face(fv, mat, uv_scale=uv_scale)
    g.face(list(reversed(bv)), mat, uv_scale=uv_scale)
    for i in range(n):
        j = (i + 1) % n
        g.face((fv[i], bv[i], bv[j], fv[j]), mat, uv_scale=uv_scale)


def _add_airfoil_wing(
    g: pk.PbrGeo,
    root_pts: list[tuple[float, float, float]],
    tip_pts: list[tuple[float, float, float]],
    mat: str,
    bone: str,
    *,
    flip: bool = False,
) -> None:
    """Loft a thick chamfered airfoil wing blade between root and tip diamond profiles."""
    r = list(reversed(root_pts)) if flip else list(root_pts)
    t = list(reversed(tip_pts)) if flip else list(tip_pts)
    tmp = pk.PbrGeo(default_box_uv=1.8)
    tmp.loft_rings([r, t], mat, cap_start=True, cap_end=True, uv_scale=1.8)
    _bind_geo(g, tmp, bone)


def _add_cyl(
    g: pk.PbrGeo,
    p0,
    p1,
    r0: float,
    r1: float,
    segs: int,
    mat: str,
    bone: str,
    *,
    cap_start: bool = True,
    cap_end: bool = True,
) -> None:
    tmp = pk.PbrGeo(default_box_uv=2.0)
    tmp.tube([p0, p1], [r0, r1], segs, mat, cap_start=cap_start, cap_end=cap_end)
    _bind_geo(g, tmp, bone)


def _add_tube(
    g: pk.PbrGeo,
    pts: list,
    rads: list[float] | float,
    segs: int,
    mat: str,
    bone: str,
    *,
    cap_start: bool = True,
    cap_end: bool = True,
) -> None:
    tmp = pk.PbrGeo(default_box_uv=2.0)
    tmp.tube(pts, rads, segs, mat, cap_start=cap_start, cap_end=cap_end)
    _bind_geo(g, tmp, bone)


def _add_vernier_nozzle(
    g: pk.PbrGeo,
    base: Vector,
    direction: Vector,
    scale: float,
    bone: str,
    *,
    segs: int = 16,
    glow_mat: str = "MAT_GundamThruster",
) -> None:
    """5-stage deep concentric flared rocket vernier bell with recessed plasma core."""
    d = direction.normalized()
    p0 = base
    p1 = base + d * (0.045 * scale)
    p2 = base + d * (0.105 * scale)
    p3 = base + d * (0.165 * scale)
    # Outer metallic mounting collar
    _add_tube(g, [p0, p1], [0.054 * scale, 0.064 * scale], segs, "MAT_GundamFrame", bone)
    # Flared dark ribbed exhaust shroud (deep hollow bell!)
    _add_tube(g, [p1, p2, p3], [0.060 * scale, 0.078 * scale, 0.094 * scale], segs, "MAT_GundamDark", bone, cap_end=False)
    # Outer lip flange ring
    _add_tube(g, [p3 - d * (0.016 * scale), p3], [0.096 * scale, 0.098 * scale], segs, "MAT_GundamFrame", bone, cap_end=False)
    # Deeply recessed inner bell wall + crisp cyan plasma core back inside the throat!
    _add_tube(g, [p1 + d * (0.012 * scale), p2 - d * (0.008 * scale)], [0.040 * scale, 0.048 * scale], segs, glow_mat, bone)
    # Tiny dark turbine ring framing the recessed core so it reads like a jet nozzle, not a white disk!
    _add_tube(g, [p2 - d * (0.008 * scale), p2 + d * (0.008 * scale)], [0.032 * scale, 0.022 * scale], 10, "MAT_GundamFrame", bone)


def _add_sphere(g: pk.PbrGeo, center, rx: float, ry: float, rz: float, mat: str, bone: str, *, segs: int = 12, rings: int = 8) -> None:
    tmp = pk.PbrGeo(default_box_uv=2.0)
    tmp.sphere(center, rx, ry, rz, mat, segs=segs, rings=rings)
    _bind_geo(g, tmp, bone)


def _add_dummy_wheel(mat: dict, name: str, loc, parent) -> bpy.types.Object:
    g = pk.PbrGeo(default_box_uv=2.0)
    r, hw, segs = 0.04, 0.012, 10
    left = [g.vert((hw, math.cos(2 * math.pi * i / segs) * r, math.sin(2 * math.pi * i / segs) * r)) for i in range(segs)]
    right = [g.vert((-hw, math.cos(2 * math.pi * i / segs) * r, math.sin(2 * math.pi * i / segs) * r)) for i in range(segs)]
    for i in range(segs):
        j = (i + 1) % segs
        g.face((left[i], left[j], right[j], right[i]), "MAT_GundamFrame")
    g.face(left, "MAT_GundamFrame")
    g.face(list(reversed(right)), "MAT_GundamFrame")
    obj = g.to_object(name, mat, location=loc)
    obj.parent = parent
    return obj


def _add_dummy_box(mat: dict, name: str, loc, parent) -> bpy.types.Object:
    g = pk.PbrGeo(default_box_uv=2.0)
    g.box((0.0, 0.0, 0.0), (0.025, 0.025, 0.025), "MAT_GundamFrame")
    obj = g.to_object(name, mat, location=loc)
    obj.parent = parent
    return obj


# ---------------------------------------------------------------------------
# Crisp Satin-Lacquer Gunpla Materials (no blinding white blowout!)
# ---------------------------------------------------------------------------


def make_gundam_materials() -> dict:
    return {
        # Runtime-tinted hero livery (defaults to rich metallic RX-78 cobalt!)
        "MAT_TeamColor": pk.make_pbr_mat(
            "MAT_TeamColor",
            color=(0.06, 0.25, 0.78),
            normal="gundam_armor_normal.png",
            normal_strength=0.22,
            roughness=0.26,
            metallic=0.38,
            coat=0.72,
            coat_roughness=0.08,
            specular=0.65,
        ),
        "MAT_GundamWhite": pk.make_pbr_mat(
            "MAT_GundamWhite",
            albedo="gundam_armor_albedo.png",
            normal="gundam_armor_normal.png",
            normal_strength=0.45,
            roughness_map="gundam_armor_rough.png",
            roughness=0.34,
            metallic=0.14,
            coat=0.42,
            coat_roughness=0.14,
            specular=0.52,
        ),
        "MAT_GundamGrey": pk.make_pbr_mat(
            "MAT_GundamGrey",
            color=(0.68, 0.72, 0.79),
            normal="gundam_armor_normal.png",
            normal_strength=0.35,
            roughness=0.36,
            metallic=0.24,
            coat=0.25,
        ),
        "MAT_GundamRed": pk.make_pbr_mat(
            "MAT_GundamRed",
            color=(0.74, 0.08, 0.10),
            normal="gundam_armor_normal.png",
            normal_strength=0.25,
            roughness=0.28,
            metallic=0.22,
            coat=0.58,
            coat_roughness=0.10,
        ),
        "MAT_GundamShieldFace": pk.make_pbr_mat(
            "MAT_GundamShieldFace",
            albedo="gundam_shield_decal.png",
            roughness=0.30,
            metallic=0.18,
            coat=0.52,
            coat_roughness=0.12,
        ),
        "MAT_GundamYellow": pk.make_pbr_mat(
            "MAT_GundamYellow",
            color=(0.94, 0.68, 0.08),
            roughness=0.26,
            metallic=0.48,
            coat=0.55,
            coat_roughness=0.10,
        ),
        "MAT_GundamFrame": pk.make_pbr_mat(
            "MAT_GundamFrame",
            albedo="gundam_frame_albedo.png",
            normal="gundam_frame_normal.png",
            normal_strength=0.50,
            roughness=0.38,
            metallic=0.86,
        ),
        "MAT_GundamDark": pk.make_pbr_mat(
            "MAT_GundamDark",
            color=(0.06, 0.07, 0.10),
            roughness=0.46,
            metallic=0.72,
        ),
        "MAT_GundamEye": pk.make_pbr_mat(
            "MAT_GundamEye",
            color=(0.96, 0.90, 0.18),
            emission=(1.0, 0.86, 0.16),
            emission_strength=2.4,
            roughness=0.10,
        ),
        "MAT_GundamCamera": pk.make_pbr_mat(
            "MAT_GundamCamera",
            color=(0.14, 0.96, 0.56),
            emission=(0.12, 0.90, 0.52),
            emission_strength=2.2,
            roughness=0.10,
        ),
        "MAT_GundamThruster": pk.make_pbr_mat(
            "MAT_GundamThruster",
            color=(0.06, 0.58, 1.0),
            emission=(0.06, 0.62, 1.0),
            emission_strength=2.1,
            roughness=0.10,
        ),
        "MAT_BeamPink": pk.make_pbr_mat(
            "MAT_BeamPink",
            color=(1.0, 0.28, 0.64),
            emission=(0.98, 0.22, 0.56),
            emission_strength=1.9,
            roughness=0.12,
        ),
    }


def build_bones_spec() -> list[tuple[str, tuple[float, float, float], tuple[float, float, float], str | None]]:
    return [
        ("Pelvis", (0.0, 0.0, 0.0), (0.0, 0.0, 0.12), None),
        ("Spine", (0.0, 0.0, 0.10), (0.0, 0.0, 0.25), "Pelvis"),
        ("Chest", (0.0, 0.0, 0.24), (0.0, 0.0, 0.56), "Spine"),
        ("Neck", (0.0, 0.0, 0.56), (0.0, 0.0, 0.63), "Chest"),
        ("Head", (0.0, 0.0, 0.63), (0.0, 0.0, 0.89), "Neck"),
        ("UpperArm_L", (0.295, 0.0, 0.46), (0.315, 0.0, 0.18), "Chest"),
        ("Forearm_L", (0.315, 0.0, 0.18), (0.315, 0.0, -0.09), "UpperArm_L"),
        ("Hand_L", (0.315, 0.0, -0.09), (0.315, 0.0, -0.20), "Forearm_L"),
        ("UpperArm_R", (-0.295, 0.0, 0.46), (-0.315, 0.0, 0.18), "Chest"),
        ("Forearm_R", (-0.315, 0.0, 0.18), (-0.315, 0.0, -0.09), "UpperArm_R"),
        ("Hand_R", (-0.315, 0.0, -0.09), (-0.315, 0.0, -0.20), "Forearm_R"),
        ("Thigh_L", (0.142, 0.0, -0.04), (0.155, 0.0, -0.43), "Pelvis"),
        ("Shin_L", (0.155, 0.0, -0.43), (0.165, 0.0, -0.82), "Thigh_L"),
        ("Foot_L", (0.165, 0.0, -0.82), (0.165, -0.16, -0.92), "Shin_L"),
        ("Thigh_R", (-0.142, 0.0, -0.04), (-0.155, 0.0, -0.43), "Pelvis"),
        ("Shin_R", (-0.155, 0.0, -0.43), (-0.165, 0.0, -0.82), "Thigh_R"),
        ("Foot_R", (-0.165, 0.0, -0.82), (-0.165, -0.16, -0.92), "Shin_R"),
    ]


# ---------------------------------------------------------------------------
# High-Precision MG/RG Gundam Sculpt
# ---------------------------------------------------------------------------


def build_gundam_mesh() -> pk.PbrGeo:
    g = pk.PbrGeo(default_box_uv=1.8)

    # ===== PELVIS & LAYERED WAIST SKIRT ARMOR (bone: Pelvis) =====
    _add_chamfer_block(g, (0.0, 0.0, 0.015), (0.155, 0.112, 0.072), "MAT_GundamFrame", "Pelvis", chamfer=0.014, top_scale=(0.92, 0.92))
    _add_chamfer_block(g, (0.0, 0.0, 0.032), (0.165, 0.118, 0.046), "MAT_GundamWhite", "Pelvis", chamfer=0.012)
    # Tapered crimson front codpiece + angled yellow V-crest emblem
    _add_chamfer_block(g, (0.0, -0.112, -0.052), (0.050, 0.048, 0.098), "MAT_GundamRed", "Pelvis", chamfer=0.012, top_scale=(1.12, 1.0), bot_scale=(0.68, 0.72), rot=(0.14, 0.0, 0.0))
    _add_chamfer_block(g, (0.0, -0.152, 0.014), (0.036, 0.014, 0.022), "MAT_GundamYellow", "Pelvis", chamfer=0.004, rot=(0.14, 0.0, 0.0))
    # Rear crotch keel housing + yellow latch
    _add_chamfer_block(g, (0.0, 0.104, -0.038), (0.056, 0.046, 0.088), "MAT_GundamWhite", "Pelvis", chamfer=0.012, bot_scale=(0.76, 0.85))
    _add_chamfer_block(g, (0.0, 0.150, 0.024), (0.038, 0.018, 0.028), "MAT_GundamYellow", "Pelvis", chamfer=0.005)
    _add_chamfer_block(g, (0.0, 0.156, -0.032), (0.028, 0.014, 0.022), "MAT_GundamFrame", "Pelvis", chamfer=0.004)

    for sx in (-1.0, 1.0):
        # Tapered front skirt armor plates with dark inner frame backing & recessed gold panel
        _add_chamfer_block(g, (sx * 0.128, -0.130, -0.058), (0.072, 0.018, 0.108), "MAT_GundamWhite", "Pelvis", chamfer=0.010, top_scale=(0.86, 1.0), bot_scale=(1.12, 1.0), rot=(0.20, 0.0, sx * -0.08))
        _add_chamfer_block(g, (sx * 0.128, -0.114, -0.058), (0.058, 0.010, 0.088), "MAT_GundamDark", "Pelvis", chamfer=0.004, rot=(0.20, 0.0, sx * -0.08))
        _add_chamfer_block(g, (sx * 0.128, -0.148, -0.030), (0.034, 0.010, 0.022), "MAT_GundamYellow", "Pelvis", chamfer=0.003, rot=(0.20, 0.0, sx * -0.08))
        _add_chamfer_block(g, (sx * 0.130, -0.155, -0.115), (0.044, 0.009, 0.018), "MAT_GundamGrey", "Pelvis", chamfer=0.003, rot=(0.20, 0.0, sx * -0.08))
        # Angled side skirts with dual beveled layers
        _add_chamfer_block(g, (sx * 0.212, 0.0, -0.052), (0.024, 0.098, 0.100), "MAT_GundamWhite", "Pelvis", chamfer=0.010, bot_scale=(1.0, 1.15), rot=(0.0, sx * -0.18, 0.0))
        _add_chamfer_block(g, (sx * 0.232, 0.0, -0.072), (0.010, 0.056, 0.024), "MAT_GundamFrame", "Pelvis", chamfer=0.003, rot=(0.0, sx * -0.18, 0.0))
        # Heroic rear waist skirts with twin micro-vernier thrusters!
        _add_chamfer_block(g, (sx * 0.130, 0.136, -0.062), (0.082, 0.022, 0.118), "MAT_GundamWhite", "Pelvis", chamfer=0.012, top_scale=(0.86, 1.0), bot_scale=(1.14, 1.0), rot=(-0.22, 0.0, sx * 0.06))
        _add_chamfer_block(g, (sx * 0.130, 0.162, -0.066), (0.046, 0.014, 0.036), "MAT_GundamFrame", "Pelvis", chamfer=0.005, rot=(-0.22, 0.0, sx * 0.06))
        _add_chamfer_block(g, (sx * 0.130, 0.172, -0.072), (0.028, 0.008, 0.020), "MAT_GundamThruster", "Pelvis", chamfer=0.002, rot=(-0.22, 0.0, sx * 0.06))

    # ===== ABDOMEN & WAIST HYDRAULICS (bone: Spine) =====
    _add_chamfer_block(g, (0.0, 0.0, 0.135), (0.125, 0.098, 0.055), "MAT_GundamFrame", "Spine", chamfer=0.010)
    # Tapered athletic crimson core-block waist
    _add_chamfer_block(g, (0.0, -0.006, 0.195), (0.140, 0.106, 0.068), "MAT_GundamRed", "Spine", chamfer=0.016, bot_scale=(0.88, 0.90), top_scale=(1.08, 1.06))
    _add_chamfer_block(g, (0.0, -0.008, 0.258), (0.132, 0.102, 0.032), "MAT_GundamFrame", "Spine", chamfer=0.008)
    for sx in (-1.0, 1.0):
        # Exposed metallic side waist hydraulic pistons
        _add_cyl(g, (sx * 0.128, -0.02, 0.09), (sx * 0.142, -0.02, 0.24), 0.014, 0.014, 10, "MAT_GundamGrey", "Spine")
        _add_cyl(g, (sx * 0.128, 0.03, 0.09), (sx * 0.142, 0.03, 0.24), 0.012, 0.012, 10, "MAT_GundamFrame", "Spine")
        # Rear armor spine ribs
        _add_chamfer_block(g, (sx * 0.086, 0.108, 0.175), (0.026, 0.022, 0.068), "MAT_GundamFrame", "Spine", chamfer=0.006)

    # ===== ATHLETIC V-TAPERED CHEST (bone: Chest) =====
    # Inner gunmetal chassis (tucked cleanly inside blue pectoral armor with zero z-fight!)
    _add_chamfer_block(g, (0.0, 0.006, 0.375), (0.188, 0.125, 0.125), "MAT_GundamFrame", "Chest", chamfer=0.018, bot_scale=(0.82, 0.90), top_scale=(1.06, 0.96))
    # Twin sculpted angled pectoral armor halves (team-color cobalt lacquer!)
    for sx in (-1.0, 1.0):
        _add_chamfer_block(
            g,
            (sx * 0.122, -0.025, 0.405),
            (0.118, 0.150, 0.142),
            "MAT_TeamColor",
            "Chest",
            chamfer=0.022,
            bot_scale=(0.84, 0.88),
            top_scale=(1.08, 1.02),
            rot=(0.06, sx * -0.04, sx * -0.10),
        )
        # Upper sloped pectoral brow hood (sleek angled aerospace armor!)
        _add_chamfer_block(
            g,
            (sx * 0.124, -0.068, 0.502),
            (0.112, 0.124, 0.048),
            "MAT_TeamColor",
            "Chest",
            chamfer=0.014,
            bot_scale=(1.05, 1.05),
            top_scale=(0.86, 0.78),
            rot=(0.28, sx * -0.05, sx * -0.08),
        )
        # Clean flush grey shoulder intake trim plate seated ON TOP of blue brow
        _add_chamfer_block(g, (sx * 0.172, -0.015, 0.548), (0.048, 0.072, 0.014), "MAT_GundamGrey", "Chest", chamfer=0.004, rot=(0.06, 0.0, sx * -0.06))

        # 3-SLAT REAL LOUVERED YELLOW CHEST COOLING VENTS!
        _add_chamfer_block(g, (sx * 0.130, -0.175, 0.415), (0.056, 0.028, 0.052), "MAT_GundamYellow", "Chest", chamfer=0.008, rot=(0.22, 0.0, sx * -0.12))
        _add_chamfer_block(g, (sx * 0.130, -0.194, 0.415), (0.044, 0.010, 0.040), "MAT_GundamDark", "Chest", chamfer=0.002, rot=(0.22, 0.0, sx * -0.12))
        for lz in (-0.020, 0.0, 0.020):
            _add_chamfer_block(g, (sx * 0.130, -0.205, 0.415 + lz), (0.044, 0.010, 0.007), "MAT_GundamYellow", "Chest", chamfer=0.002, rot=(0.35, 0.0, sx * -0.12))

    # Central crimson sculpted cockpit hatch & recessed bezel
    _add_chamfer_block(g, (0.0, -0.155, 0.390), (0.054, 0.044, 0.126), "MAT_GundamRed", "Chest", chamfer=0.012, top_scale=(0.86, 0.90), rot=(0.14, 0.0, 0.0))
    _add_chamfer_block(g, (0.0, -0.192, 0.432), (0.036, 0.014, 0.042), "MAT_GundamWhite", "Chest", chamfer=0.004, rot=(0.24, 0.0, 0.0))
    _add_chamfer_block(g, (0.0, -0.194, 0.348), (0.026, 0.010, 0.018), "MAT_GundamYellow", "Chest", chamfer=0.003, rot=(0.08, 0.0, 0.0))

    # High protective Gundam collar + yellow rim + twin exposed neck socket drums
    _add_chamfer_block(g, (0.0, 0.008, 0.548), (0.118, 0.104, 0.032), "MAT_GundamYellow", "Chest", chamfer=0.009, top_scale=(0.90, 0.88))
    _add_chamfer_block(g, (0.0, 0.038, 0.586), (0.112, 0.068, 0.036), "MAT_GundamWhite", "Chest", chamfer=0.008, rot=(-0.22, 0.0, 0.0))
    _add_chamfer_block(g, (0.0, 0.01, 0.566), (0.072, 0.068, 0.028), "MAT_GundamFrame", "Chest", chamfer=0.006)
    for sx in (-1.0, 1.0):
        _add_cyl(g, (sx * 0.20, 0.0, 0.458), (sx * 0.285, 0.0, 0.458), 0.056, 0.050, 12, "MAT_GundamFrame", "Chest")

    # ===== HEROIC MULTI-TIER SPACE BACKPACK + 5-STAGE VERNIERS + AIRFOIL WINGS =====
    # Central armored pack chassis
    _add_chamfer_block(g, (0.0, 0.215, 0.405), (0.170, 0.092, 0.168), "MAT_GundamFrame", "Chest", chamfer=0.018, top_scale=(1.08, 0.92), bot_scale=(0.88, 1.05))
    # Layered white outer armor casing + team-color lower fairing + grey heatsink ribs
    _add_chamfer_block(g, (0.0, 0.282, 0.448), (0.128, 0.044, 0.096), "MAT_GundamWhite", "Chest", chamfer=0.012, top_scale=(0.90, 0.88))
    _add_chamfer_block(g, (0.0, 0.296, 0.340), (0.078, 0.046, 0.052), "MAT_TeamColor", "Chest", chamfer=0.010, bot_scale=(0.82, 0.92))
    for rz in (0.415, 0.445, 0.475):
        _add_chamfer_block(g, (0.0, 0.328, rz), (0.062, 0.010, 0.008), "MAT_GundamDark", "Chest", chamfer=0.002)
    _add_chamfer_block(g, (0.0, 0.330, 0.502), (0.036, 0.010, 0.018), "MAT_GundamYellow", "Chest", chamfer=0.003)

    for sx in (-1.0, 1.0):
        # Primary twin deep 5-stage flared vernier rocket bells!
        _add_vernier_nozzle(g, Vector((sx * 0.105, 0.258, 0.305)), Vector((sx * 0.06, 0.68, -0.73)), 1.02, "Chest", segs=16)
        # Upper-outer auxiliary booster vents
        _add_vernier_nozzle(g, Vector((sx * 0.148, 0.268, 0.488)), Vector((sx * 0.28, 0.88, -0.35)), 0.44, "Chest", segs=12)

        # Articulated Beam Saber rack & ribbed hilt angled sharply upward!
        s0 = Vector((sx * 0.148, 0.228, 0.525))
        s1 = Vector((sx * 0.215, 0.302, 0.835))
        sdir = (s1 - s0).normalized()
        _add_chamfer_block(g, s0 + Vector((0, 0, 0.02)), (0.034, 0.038, 0.056), "MAT_GundamFrame", "Chest", chamfer=0.007, rot=(0.24, sx * 0.22, 0.0))
        _add_tube(g, [s0, s1], [0.020, 0.018], 12, "MAT_GundamWhite", "Chest")
        for f in (0.32, 0.52, 0.72):
            p = s0 + (s1 - s0) * f
            _add_tube(g, [p - sdir * 0.012, p + sdir * 0.012], [0.024, 0.024], 12, "MAT_GundamGrey", "Chest")
        _add_tube(g, [s1, s1 + sdir * 0.032], [0.022, 0.015], 12, "MAT_BeamPink", "Chest")

        # --- SCULPTED BROAD-CHORD AIRFOIL SPACE WING BINDERS (heroic Strike/Freedom silhouette!) ---
        # Articulated wing root pylon hinge
        _add_cyl(g, (sx * 0.150, 0.242, 0.428), (sx * 0.215, 0.285, 0.448), 0.038, 0.034, 10, "MAT_GundamFrame", "Chest")

        # Broad swept upper wing binder facing rear chase camera!
        r_prof = [
            (sx * 0.19, 0.270, 0.560),
            (sx * 0.19, 0.248, 0.455),
            (sx * 0.19, 0.272, 0.345),
            (sx * 0.19, 0.305, 0.455),
        ]
        t_prof = [
            (sx * 0.72, 0.465, 0.785),
            (sx * 0.72, 0.450, 0.715),
            (sx * 0.72, 0.465, 0.635),
            (sx * 0.72, 0.486, 0.712),
        ]
        _add_airfoil_wing(g, r_prof, t_prof, "MAT_GundamWhite", "Chest", flip=(sx < 0))
        # Crisp titanium leading-edge spar frame on main wing
        lr = [
            (sx * 0.19, 0.264, 0.578),
            (sx * 0.19, 0.246, 0.535),
            (sx * 0.19, 0.266, 0.532),
            (sx * 0.19, 0.292, 0.556),
        ]
        lt = [
            (sx * 0.73, 0.468, 0.800),
            (sx * 0.73, 0.454, 0.772),
            (sx * 0.73, 0.468, 0.768),
            (sx * 0.73, 0.484, 0.784),
        ]
        _add_airfoil_wing(g, lr, lt, "MAT_GundamFrame", "Chest", flip=(sx < 0))

        # Broad mid secondary aero feather blade (team-color cobalt metallic!)
        mr = [
            (sx * 0.20, 0.285, 0.432),
            (sx * 0.20, 0.268, 0.375),
            (sx * 0.20, 0.285, 0.318),
            (sx * 0.20, 0.312, 0.375),
        ]
        mt = [
            (sx * 0.64, 0.435, 0.462),
            (sx * 0.64, 0.422, 0.418),
            (sx * 0.64, 0.435, 0.372),
            (sx * 0.64, 0.454, 0.418),
        ]
        _add_airfoil_wing(g, mr, mt, "MAT_TeamColor", "Chest", flip=(sx < 0))

        # Lower swept stabilizer fin (crisp grey metallic)
        br = [
            (sx * 0.19, 0.278, 0.340),
            (sx * 0.19, 0.264, 0.305),
            (sx * 0.19, 0.278, 0.272),
            (sx * 0.19, 0.302, 0.306),
        ]
        bt = [
            (sx * 0.50, 0.398, 0.228),
            (sx * 0.50, 0.388, 0.202),
            (sx * 0.50, 0.398, 0.174),
            (sx * 0.50, 0.414, 0.202),
        ]
        _add_airfoil_wing(g, br, bt, "MAT_GundamGrey", "Chest", flip=(sx < 0))

        # Subtle glowing tip navigation light
        _add_chamfer_block(g, (sx * 0.71, 0.468, 0.712), (0.016, 0.014, 0.020), "MAT_GundamThruster", "Chest", chamfer=0.004)

    # ===== NECK HYDRAULICS (bone: Neck) =====
    _add_cyl(g, (0.0, 0.0, 0.555), (0.0, -0.010, 0.648), 0.046, 0.042, 12, "MAT_GundamFrame", "Neck")
    for sx in (-1.0, 1.0):
        _add_cyl(g, (sx * 0.042, -0.022, 0.558), (sx * 0.032, -0.022, 0.640), 0.010, 0.009, 8, "MAT_GundamGrey", "Neck")

    # ===== SCULPTED ICONIC GUNDAM HEAD (bone: Head, center ~ z=0.735 -> world 1.695) =====
    hc = Vector((0.0, -0.016, 0.738))
    # Tapered sleek angular helmet crown (NOT a cube!)
    _add_chamfer_block(g, hc + Vector((0.0, 0.004, 0.008)), (0.106, 0.118, 0.102), "MAT_GundamWhite", "Head", chamfer=0.032, bot_scale=(1.08, 1.04), top_scale=(0.82, 0.88))
    # Swept forward brow visor overhang
    _add_chamfer_block(g, hc + Vector((0.0, -0.098, 0.032)), (0.096, 0.036, 0.022), "MAT_GundamWhite", "Head", chamfer=0.008, rot=(0.24, 0.0, 0.0))
    # Twin 60mm Vulcan gun muzzle barrels recessed in forehead brow!
    for sx in (-1.0, 1.0):
        _add_cyl(g, hc + Vector((sx * 0.056, -0.098, 0.068)), hc + Vector((sx * 0.056, -0.126, 0.068)), 0.012, 0.011, 8, "MAT_GundamDark", "Head")
        # Sculpted angled cheek guards framing faceplate
        _add_chamfer_block(g, hc + Vector((sx * 0.102, -0.006, -0.022)), (0.024, 0.092, 0.088), "MAT_GundamWhite", "Head", chamfer=0.010, bot_scale=(1.18, 0.96), rot=(0.08, sx * -0.16, sx * -0.10))
        # Circular side ear intake drum
        _add_cyl(g, hc + Vector((sx * 0.118, 0.014, -0.008)), hc + Vector((sx * 0.132, 0.014, -0.008)), 0.028, 0.024, 10, "MAT_GundamGrey", "Head")
        _add_cyl(g, hc + Vector((sx * 0.128, 0.014, -0.008)), hc + Vector((sx * 0.136, 0.014, -0.008)), 0.016, 0.014, 10, "MAT_GundamDark", "Head")

    # Sculpted top main camera crest + front/rear crisp emerald sensors
    _add_chamfer_block(g, hc + Vector((0.0, 0.006, 0.118)), (0.036, 0.102, 0.038), "MAT_GundamWhite", "Head", chamfer=0.010, top_scale=(0.82, 0.92))
    _add_chamfer_block(g, hc + Vector((0.0, -0.092, 0.118)), (0.024, 0.012, 0.022), "MAT_GundamDark", "Head", chamfer=0.003)
    _add_chamfer_block(g, hc + Vector((0.0, -0.100, 0.118)), (0.019, 0.006, 0.016), "MAT_GundamCamera", "Head", chamfer=0.002)
    _add_chamfer_block(g, hc + Vector((0.0, 0.106, 0.118)), (0.022, 0.008, 0.018), "MAT_GundamCamera", "Head", chamfer=0.002)
    # Recessed dark visor eye pocket & fierce narrow angular eyes!
    _add_chamfer_block(g, hc + Vector((0.0, -0.104, 0.002)), (0.080, 0.020, 0.028), "MAT_GundamDark", "Head", chamfer=0.003)
    for sx in (-1.0, 1.0):
        _add_chamfer_block(g, hc + Vector((sx * 0.038, -0.120, 0.004)), (0.025, 0.007, 0.008), "MAT_GundamEye", "Head", chamfer=0.002, rot=(0.0, sx * 0.18, sx * -0.14))
    # Tapered sloped Gundam faceplate + dual recessed horizontal mouth vents!
    _add_chamfer_block(g, hc + Vector((0.0, -0.106, -0.062)), (0.058, 0.028, 0.050), "MAT_GundamWhite", "Head", chamfer=0.009, bot_scale=(0.76, 0.85), rot=(-0.18, 0.0, 0.0))
    for vz in (-0.056, -0.074):
        _add_chamfer_block(g, hc + Vector((0.0, -0.132, vz)), (0.028, 0.006, 0.004), "MAT_GundamDark", "Head", chamfer=0.001, rot=(-0.18, 0.0, 0.0))
    # Angular sculpted crimson chin guard
    _add_chamfer_block(g, hc + Vector((0.0, -0.118, -0.104)), (0.025, 0.022, 0.018), "MAT_GundamRed", "Head", chamfer=0.005, bot_scale=(0.74, 0.80))
    # Rear helmet radiator vent block
    _add_chamfer_block(g, hc + Vector((0.0, 0.118, -0.026)), (0.062, 0.016, 0.044), "MAT_GundamFrame", "Head", chamfer=0.005)
    for sx in (-1.0, 1.0):
        # Primary razor-tapered lance-section Golden V-Fin Antenna!
        vr = [
            (sx * 0.012, -0.142, hc.z + 0.048),
            (sx * 0.012, -0.154, hc.z + 0.062),
            (sx * 0.012, -0.142, hc.z + 0.080),
            (sx * 0.012, -0.126, hc.z + 0.062),
        ]
        vt = [
            (sx * 0.305, -0.068, hc.z + 0.218),
            (sx * 0.308, -0.074, hc.z + 0.222),
            (sx * 0.305, -0.068, hc.z + 0.226),
            (sx * 0.300, -0.060, hc.z + 0.222),
        ]
        _add_airfoil_wing(g, vr, vt, "MAT_GundamYellow", "Head", flip=(sx < 0))
        # Secondary inner swept white sub-antenna blade (Strike/Nu styling!)
        sr = [
            (sx * 0.018, -0.136, hc.z + 0.078),
            (sx * 0.018, -0.146, hc.z + 0.088),
            (sx * 0.018, -0.136, hc.z + 0.098),
            (sx * 0.018, -0.124, hc.z + 0.088),
        ]
        st = [
            (sx * 0.165, -0.085, hc.z + 0.205),
            (sx * 0.167, -0.089, hc.z + 0.208),
            (sx * 0.165, -0.085, hc.z + 0.212),
            (sx * 0.161, -0.079, hc.z + 0.208),
        ]
        _add_airfoil_wing(g, sr, st, "MAT_GundamWhite", "Head", flip=(sx < 0))

    # Crimson forehead pentagon sensor block
    _add_chamfer_block(g, hc + Vector((0.0, -0.148, 0.062)), (0.026, 0.018, 0.036), "MAT_GundamRed", "Head", chamfer=0.006, bot_scale=(0.82, 0.90))

    # ===== MULTI-LAYER SHOULDERS & SCULPTED ARTICULATED ARMS =====
    for side, sx in (("L", 1.0), ("R", -1.0)):
        b_up, b_fo, b_ha = f"UpperArm_{side}", f"Forearm_{side}", f"Hand_{side}"

        # Layered chamfered pauldron housing + angled brow overhang + recessed thruster vent!
        _add_chamfer_block(g, (sx * 0.348, 0.0, 0.482), (0.112, 0.116, 0.098), "MAT_GundamWhite", b_up, chamfer=0.020, top_scale=(0.90, 0.92), bot_scale=(1.08, 1.04), rot=(0.0, sx * -0.14, 0.0))
        _add_chamfer_block(g, (sx * 0.398, 0.0, 0.525), (0.076, 0.122, 0.024), "MAT_TeamColor", b_up, chamfer=0.007, rot=(0.0, sx * -0.14, 0.0))
        _add_chamfer_block(g, (sx * 0.352, 0.0, 0.562), (0.072, 0.092, 0.016), "MAT_GundamGrey", b_up, chamfer=0.005, rot=(0.0, sx * -0.14, 0.0))
        # Dark recessed shoulder side vent w/ inner fin
        _add_chamfer_block(g, (sx * 0.456, 0.0, 0.455), (0.012, 0.056, 0.038), "MAT_GundamDark", b_up, chamfer=0.003, rot=(0.0, sx * -0.14, 0.0))
        _add_chamfer_block(g, (sx * 0.464, 0.0, 0.455), (0.006, 0.044, 0.008), "MAT_GundamYellow", b_up, chamfer=0.002, rot=(0.0, sx * -0.14, 0.0))
        # Front/rear shoulder micro vernier trim
        _add_chamfer_block(g, (sx * 0.365, -0.116, 0.458), (0.040, 0.012, 0.026), "MAT_GundamFrame", b_up, chamfer=0.003, rot=(0.0, sx * -0.14, 0.0))
        _add_chamfer_block(g, (sx * 0.365, 0.116, 0.458), (0.040, 0.012, 0.026), "MAT_GundamFrame", b_up, chamfer=0.003, rot=(0.0, sx * -0.14, 0.0))

        # Tapered sculpted upper arm + dark inner elbow drum joint!
        _add_chamfer_block(g, (sx * 0.308, 0.0, 0.312), (0.058, 0.064, 0.112), "MAT_GundamWhite", b_up, chamfer=0.014, bot_scale=(0.88, 0.90))
        _add_cyl(g, (sx * 0.256, 0.0, 0.180), (sx * 0.364, 0.0, 0.180), 0.050, 0.050, 12, "MAT_GundamFrame", b_fo)
        _add_cyl(g, (sx * 0.246, 0.0, 0.180), (sx * 0.374, 0.0, 0.180), 0.028, 0.028, 10, "MAT_GundamGrey", b_fo)

        # Contoured flared forearm gauntlet + wrist cuff + dorsal mount plate
        _add_chamfer_block(g, (sx * 0.312, 0.0, 0.046), (0.066, 0.072, 0.118), "MAT_GundamWhite", b_fo, chamfer=0.014, top_scale=(0.90, 0.92), bot_scale=(1.08, 1.06))
        _add_chamfer_block(g, (sx * 0.312, 0.068, 0.055), (0.036, 0.014, 0.068), "MAT_GundamGrey", b_fo, chamfer=0.004)
        _add_chamfer_block(g, (sx * 0.312, 0.0, -0.076), (0.054, 0.058, 0.022), "MAT_GundamFrame", b_fo, chamfer=0.005)
        # Sculpted armored manipulator fist w/ knuckle plate
        _add_chamfer_block(g, (sx * 0.312, -0.008, -0.145), (0.048, 0.056, 0.052), "MAT_GundamFrame", b_ha, chamfer=0.012)
        _add_chamfer_block(g, (sx * 0.348, -0.008, -0.145), (0.012, 0.046, 0.036), "MAT_GundamWhite", b_ha, chamfer=0.004)

    # ===== LEFT ARM (+X): SCULPTED HEXAGONAL RX-78 KITE SHIELD w/ DECAL =====
    sc = Vector((0.422, -0.018, 0.02))
    # Tapered hexagonal outer white shield shell (broad top shoulders, pointed chevron tip!)
    sf = [
        (sc.x + 0.018, sc.y - 0.125, sc.z + 0.370),
        (sc.x + 0.018, sc.y + 0.125, sc.z + 0.370),
        (sc.x + 0.018, sc.y + 0.172, sc.z + 0.250),
        (sc.x + 0.018, sc.y + 0.150, sc.z - 0.230),
        (sc.x + 0.018, sc.y + 0.0, sc.z - 0.388),
        (sc.x + 0.018, sc.y - 0.150, sc.z - 0.230),
        (sc.x + 0.018, sc.y - 0.172, sc.z + 0.250),
    ]
    sb = [(x - 0.042, y, z) for (x, y, z) in sf]
    _add_prism(g, sf, sb, "MAT_GundamWhite", "Forearm_L")
    # Stepped inner red plate explicitly UV-mapped with gundam_shield_decal.png!
    rf = [
        (sc.x + 0.038, sc.y - 0.098, sc.z + 0.326),
        (sc.x + 0.038, sc.y + 0.098, sc.z + 0.326),
        (sc.x + 0.038, sc.y + 0.132, sc.z + 0.230),
        (sc.x + 0.038, sc.y + 0.114, sc.z - 0.206),
        (sc.x + 0.038, sc.y + 0.0, sc.z - 0.328),
        (sc.x + 0.038, sc.y - 0.114, sc.z - 0.206),
        (sc.x + 0.038, sc.y - 0.132, sc.z + 0.230),
    ]
    rb = [(x - 0.022, y, z) for (x, y, z) in rf]
    _add_prism(g, rf, rb, "MAT_GundamRed", "Forearm_L")
    # Crisp flat decal overlay quad on outer red shield face
    decal_uv = [(0.0, 1.0), (1.0, 1.0), (1.0, 0.0), (0.0, 0.0)]
    dv = [
        g.vert((sc.x + 0.041, sc.y - 0.105, sc.z + 0.28)),
        g.vert((sc.x + 0.041, sc.y + 0.105, sc.z + 0.28)),
        g.vert((sc.x + 0.041, sc.y + 0.105, sc.z - 0.22)),
        g.vert((sc.x + 0.041, sc.y - 0.105, sc.z - 0.22)),
    ]
    for vi in dv:
        g.weight(vi, {"Forearm_L": 1.0})
    g.face(dv, "MAT_GundamShieldFace", decal_uv)
    # Raised beveled Federation golden cross & dark viewport slit
    _add_chamfer_block(g, sc + Vector((0.052, 0.0, -0.02)), (0.012, 0.024, 0.175), "MAT_GundamYellow", "Forearm_L", chamfer=0.004)
    _add_chamfer_block(g, sc + Vector((0.052, 0.0, 0.048)), (0.012, 0.088, 0.024), "MAT_GundamYellow", "Forearm_L", chamfer=0.004)
    _add_chamfer_block(g, sc + Vector((0.048, 0.0, 0.195)), (0.010, 0.072, 0.018), "MAT_GundamDark", "Forearm_L", chamfer=0.003)
    # Inner arm mounting grip frame
    _add_chamfer_block(g, sc + Vector((-0.056, 0.0, 0.03)), (0.028, 0.042, 0.068), "MAT_GundamFrame", "Forearm_L", chamfer=0.006)

    # ===== RIGHT ARM (-X): DETAILED FLUTED BEAM RIFLE w/ E-PAC & SCOPE =====
    rc = Vector((-0.312, -0.23, -0.145))
    # Contoured main receiver + rear stock + side cooling vents
    _add_chamfer_block(g, rc, (0.030, 0.230, 0.054), "MAT_GundamFrame", "Hand_R", chamfer=0.009)
    _add_chamfer_block(g, rc + Vector((0.0, 0.155, -0.010)), (0.022, 0.072, 0.042), "MAT_GundamDark", "Hand_R", chamfer=0.006)
    # Energy capacitor (E-Pac) side/bottom magazine + under-barrel foregrip
    _add_chamfer_block(g, rc + Vector((0.0, -0.115, -0.066)), (0.020, 0.046, 0.032), "MAT_GundamGrey", "Hand_R", chamfer=0.005)
    _add_cyl(g, rc + Vector((0.0, -0.165, -0.042)), rc + Vector((0.0, -0.195, -0.105)), 0.013, 0.012, 8, "MAT_GundamFrame", "Hand_R")
    # Fluted cylindrical barrel + 3 cooling shroud rings + muzzle brake!
    _add_cyl(g, rc + Vector((0.0, -0.220, 0.006)), rc + Vector((0.0, -0.455, 0.006)), 0.020, 0.016, 12, "MAT_GundamWhite", "Hand_R")
    for by in (-0.265, -0.325, -0.385):
        _add_cyl(g, rc + Vector((0.0, by, 0.006)), rc + Vector((0.0, by - 0.022, 0.006)), 0.025, 0.025, 12, "MAT_GundamGrey", "Hand_R")
    _add_cyl(g, rc + Vector((0.0, -0.450, 0.006)), rc + Vector((0.0, -0.495, 0.006)), 0.024, 0.022, 12, "MAT_GundamDark", "Hand_R")
    _add_cyl(g, rc + Vector((0.0, -0.486, 0.006)), rc + Vector((0.0, -0.502, 0.006)), 0.016, 0.014, 12, "MAT_GundamThruster", "Hand_R")
    # Top sensor scope housing + crisp recessed circular optic lens!
    _add_chamfer_block(g, rc + Vector((0.0, -0.035, 0.072)), (0.022, 0.068, 0.024), "MAT_GundamYellow", "Hand_R", chamfer=0.005)
    _add_cyl(g, rc + Vector((0.0, -0.100, 0.072)), rc + Vector((0.0, -0.116, 0.072)), 0.018, 0.016, 10, "MAT_GundamDark", "Hand_R")
    _add_cyl(g, rc + Vector((0.0, -0.112, 0.072)), rc + Vector((0.0, -0.120, 0.072)), 0.013, 0.013, 10, "MAT_GundamEye", "Hand_R")

    # ===== ATHLETIC TAPERED LEGS, CALF VERNIERS & 2-PIECE MECHA FEET =====
    for side, sx in (("L", 1.0), ("R", -1.0)):
        b_th, b_sh, b_ft = f"Thigh_{side}", f"Shin_{side}", f"Foot_{side}"

        # Hip ball-drum joint + tapered armored thigh + outer layered armor plate
        _add_sphere(g, (sx * 0.142, 0.0, -0.055), 0.062, 0.062, 0.062, "MAT_GundamFrame", b_th, segs=12, rings=8)
        _add_chamfer_block(g, (sx * 0.150, 0.0, -0.246), (0.086, 0.096, 0.172), "MAT_GundamWhite", b_th, chamfer=0.022, top_scale=(1.06, 1.05), bot_scale=(0.84, 0.88))
        _add_chamfer_block(g, (sx * 0.228, 0.008, -0.252), (0.012, 0.062, 0.118), "MAT_GundamGrey", b_th, chamfer=0.004)
        _add_chamfer_block(g, (sx * 0.150, 0.092, -0.242), (0.056, 0.014, 0.068), "MAT_GundamFrame", b_th, chamfer=0.004)

        # Exposed mechanical knee drum + double-layered floating Gundam knee wedge!
        _add_cyl(g, (sx * 0.094, 0.0, -0.430), (sx * 0.216, 0.0, -0.430), 0.058, 0.058, 12, "MAT_GundamFrame", b_sh)
        _add_chamfer_block(g, (sx * 0.155, -0.114, -0.432), (0.062, 0.036, 0.092), "MAT_GundamWhite", b_sh, chamfer=0.012, top_scale=(0.88, 0.82), bot_scale=(1.04, 1.0), rot=(0.10, 0.0, 0.0))
        _add_chamfer_block(g, (sx * 0.155, -0.144, -0.402), (0.040, 0.014, 0.030), "MAT_TeamColor", b_sh, chamfer=0.004, rot=(0.12, 0.0, 0.0))

        # Dramatic muscular flared calf greaves (narrow upper -> bold broad ankle cuff!)
        _add_chamfer_block(g, (sx * 0.160, 0.008, -0.580), (0.088, 0.106, 0.142), "MAT_GundamWhite", b_sh, chamfer=0.022, top_scale=(0.88, 0.92), bot_scale=(1.08, 1.12))
        _add_chamfer_block(g, (sx * 0.165, 0.016, -0.732), (0.104, 0.126, 0.104), "MAT_GundamWhite", b_sh, chamfer=0.022, top_scale=(0.94, 0.94), bot_scale=(1.10, 1.08))
        # Crisp front shin ridge accent strip
        _add_chamfer_block(g, (sx * 0.162, -0.118, -0.635), (0.030, 0.016, 0.132), "MAT_GundamGrey", b_sh, chamfer=0.005, rot=(-0.08, 0.0, 0.0))
        # Twin Sculpted Rear Calf Vernier Thruster Pods (hero chase-camera detail!)
        _add_chamfer_block(g, (sx * 0.160, 0.128, -0.592), (0.056, 0.036, 0.072), "MAT_GundamFrame", b_sh, chamfer=0.009)
        _add_vernier_nozzle(g, Vector((sx * 0.160, 0.152, -0.618)), Vector((0.0, 0.62, -0.78)), 0.56, b_sh, segs=12)
        # Exposed hydraulic ankle piston cylinders + floating lateral ankle armor plates!
        _add_cyl(g, (sx * 0.165, -0.055, -0.790), (sx * 0.165, -0.075, -0.875), 0.015, 0.013, 8, "MAT_GundamGrey", b_sh)
        _add_chamfer_block(g, (sx * 0.165, -0.015, -0.822), (0.108, 0.122, 0.042), "MAT_GundamWhite", b_sh, chamfer=0.012, top_scale=(0.90, 0.92), bot_scale=(1.08, 1.06))
        _add_chamfer_block(g, (sx * 0.264, -0.012, -0.818), (0.012, 0.058, 0.038), "MAT_GundamGrey", b_sh, chamfer=0.004)

        # Articulated 2-piece crimson Gundam foot (toe cap + heel spur + dark inner sole + hover thrusters!)
        _add_chamfer_block(g, (sx * 0.165, -0.108, -0.892), (0.092, 0.126, 0.048), "MAT_GundamRed", b_ft, chamfer=0.015, top_scale=(0.82, 0.88), rot=(0.08, 0.0, 0.0))
        _add_chamfer_block(g, (sx * 0.165, -0.132, -0.854), (0.068, 0.076, 0.030), "MAT_GundamRed", b_ft, chamfer=0.010, rot=(0.38, 0.0, 0.0))
        _add_chamfer_block(g, (sx * 0.165, 0.058, -0.894), (0.088, 0.068, 0.048), "MAT_GundamRed", b_ft, chamfer=0.014, top_scale=(0.84, 0.86))
        _add_chamfer_block(g, (sx * 0.165, -0.022, -0.928), (0.096, 0.158, 0.020), "MAT_GundamFrame", b_ft, chamfer=0.006)
        # Dual recessed hover sole turbine vents (ringed with dark housing!)
        for ny in (-0.11, 0.04):
            _add_cyl(g, (sx * 0.165, ny, -0.936), (sx * 0.165, ny, -0.950), 0.048, 0.042, 12, "MAT_GundamDark", b_ft, cap_end=False)
            _add_cyl(g, (sx * 0.165, ny, -0.934), (sx * 0.165, ny, -0.941), 0.032, 0.030, 12, "MAT_GundamThruster", b_ft)
            _add_cyl(g, (sx * 0.165, ny, -0.938), (sx * 0.165, ny, -0.945), 0.014, 0.010, 8, "MAT_GundamFrame", b_ft)

    return g


# ---------------------------------------------------------------------------
# Edge-Split Normal Shading (razor-sharp Gunpla bevels + silky round nozzles!)
# ---------------------------------------------------------------------------


def _apply_gunpla_shading(obj: bpy.types.Object, crease_deg: float = 42.0) -> None:
    if obj.type != "MESH" or obj.data is None:
        return
    mesh = obj.data
    bm = bmesh.new()
    bm.from_mesh(mesh)
    for f in bm.faces:
        f.smooth = True
    thresh = math.radians(crease_deg)
    sharp_edges = [e for e in bm.edges if len(e.link_faces) == 2 and e.calc_face_angle(0.0) > thresh]
    if sharp_edges:
        bmesh.ops.split_edges(bm, edges=sharp_edges)
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()


# ---------------------------------------------------------------------------
# Pure FK Mecha Pose Solver & Blender 5.3 NLA Action Writer
# ---------------------------------------------------------------------------


class MechaRig:
    def __init__(self, arm) -> None:
        self.rest = {b.name: b.matrix_local.copy() for b in arm.data.bones}
        self.parent = {b.name: (b.parent.name if b.parent else None) for b in arm.data.bones}
        depth: dict[str, int] = {}
        for b in arm.data.bones:
            d, p = 0, b.parent
            while p is not None:
                d += 1
                p = p.parent
            depth[b.name] = d
        self.order = [k for k, _ in sorted(depth.items(), key=lambda kv: kv[1])]

    def solve(self, pose: dict) -> dict[str, Matrix]:
        basis: dict[str, Matrix] = {}
        posed: dict[str, Matrix] = {}
        rot = pose.get("rot", {})
        move = pose.get("move", {})
        for name in self.order:
            rest = self.rest[name]
            parent = self.parent[name]
            carried = rest.copy() if parent is None else posed[parent] @ self.rest[parent].inverted() @ rest
            cr = carried.to_3x3()
            local = Matrix.Identity(4)
            if name in rot:
                local = (cr.inverted() @ rot[name].to_3x3() @ cr).to_4x4()
            if name in move:
                local = Matrix.Translation(cr.inverted() @ Vector(move[name])) @ local
            basis[name] = local
            posed[name] = carried @ local
        return basis


def _rot_xyz(rx: float, ry: float, rz: float) -> Matrix:
    return Euler((rx, ry, rz), "XYZ").to_matrix().to_4x4()


def clip_pose(clip: str, frame: int, frames: int) -> dict:
    phase = 2.0 * math.pi * frame / frames
    s1 = math.sin(phase)
    c1 = math.cos(phase)
    pose: dict = {"rot": {}, "move": {}}
    r, m = pose["rot"], pose["move"]

    if clip == "Pedal_Sit":
        m["Pelvis"] = Vector((0.028 * s1, 0.0, 0.09 + 0.028 * math.cos(2.0 * phase)))
        r["Pelvis"] = _rot_xyz(0.20, 0.04 * s1, 0.04 * c1)
        r["Spine"] = _rot_xyz(0.08, -0.03 * s1, 0.0)
        r["Chest"] = _rot_xyz(0.08, 0.03 * s1, 0.02 * math.sin(2.0 * phase))
        r["Head"] = _rot_xyz(-0.28, 0.0, -0.05 * s1)
        r["UpperArm_L"] = _rot_xyz(-0.36 + 0.05 * s1, -0.28, -0.18)
        r["Forearm_L"] = _rot_xyz(-0.58, 0.0, 0.24)
        r["UpperArm_R"] = _rot_xyz(-0.32 - 0.05 * s1, 0.18, 0.06)
        r["Forearm_R"] = _rot_xyz(-0.88, 0.0, 0.0)
        r["Thigh_L"] = _rot_xyz(-0.28 + 0.16 * s1, -0.10, 0.0)
        r["Shin_L"] = _rot_xyz(0.46 + 0.08 * s1, 0.0, 0.0)
        r["Foot_L"] = _rot_xyz(0.10, 0.0, 0.0)
        r["Thigh_R"] = _rot_xyz(-0.28 - 0.16 * s1, 0.10, 0.0)
        r["Shin_R"] = _rot_xyz(0.46 - 0.08 * s1, 0.0, 0.0)
        r["Foot_R"] = _rot_xyz(0.10, 0.0, 0.0)
    elif clip == "Pedal_Sprint":
        m["Pelvis"] = Vector((0.0, -0.06, 0.17 + 0.025 * math.sin(2.0 * phase)))
        r["Pelvis"] = _rot_xyz(0.50, 0.04 * s1, 0.03 * c1)
        r["Chest"] = _rot_xyz(0.18, -0.04 * s1, 0.0)
        r["Head"] = _rot_xyz(-0.56, 0.0, 0.04 * s1)
        r["UpperArm_L"] = _rot_xyz(-0.74, -0.36, -0.22)
        r["Forearm_L"] = _rot_xyz(-0.50, 0.0, 0.20)
        r["UpperArm_R"] = _rot_xyz(0.44, 0.22, 0.10)
        r["Forearm_R"] = _rot_xyz(-0.64, 0.0, 0.0)
        r["Thigh_L"] = _rot_xyz(0.24 + 0.14 * s1, -0.08, 0.0)
        r["Shin_L"] = _rot_xyz(0.58, 0.0, 0.0)
        r["Foot_L"] = _rot_xyz(0.32, 0.0, 0.0)
        r["Thigh_R"] = _rot_xyz(0.42 - 0.14 * s1, 0.08, 0.0)
        r["Shin_R"] = _rot_xyz(0.40, 0.0, 0.0)
        r["Foot_R"] = _rot_xyz(0.38, 0.0, 0.0)
    elif clip == "Aero_Tuck":
        m["Pelvis"] = Vector((0.0, -0.08, 0.24 + 0.02 * s1))
        r["Pelvis"] = _rot_xyz(0.76, 0.02 * s1, 0.0)
        r["Chest"] = _rot_xyz(0.14, 0.0, 0.0)
        r["Head"] = _rot_xyz(-0.72, 0.0, 0.0)
        r["UpperArm_L"] = _rot_xyz(0.45, -0.22, -0.08)
        r["Forearm_L"] = _rot_xyz(-0.32, 0.0, 0.10)
        r["UpperArm_R"] = _rot_xyz(0.48, 0.22, 0.08)
        r["Forearm_R"] = _rot_xyz(-0.28, 0.0, 0.0)
        r["Thigh_L"] = _rot_xyz(0.32, -0.04, 0.0)
        r["Shin_L"] = _rot_xyz(0.36, 0.0, 0.0)
        r["Foot_L"] = _rot_xyz(0.48, 0.0, 0.0)
        r["Thigh_R"] = _rot_xyz(0.38, 0.04, 0.0)
        r["Shin_R"] = _rot_xyz(0.34, 0.0, 0.0)
        r["Foot_R"] = _rot_xyz(0.48, 0.0, 0.0)
    elif clip == "Jump_Air":
        p = math.sin(math.pi * frame / frames)
        m["Pelvis"] = Vector((0.0, 0.0, 0.16 + 0.10 * p))
        r["Pelvis"] = _rot_xyz(0.16 * p, 0.12 * p, 0.0)
        r["Chest"] = _rot_xyz(0.08 * p, -0.10 * p, 0.0)
        r["Head"] = _rot_xyz(-0.20 * p, 0.0, 0.08 * p)
        r["UpperArm_L"] = _rot_xyz(-0.46 * p, -0.52 * p, -0.20 * p)
        r["Forearm_L"] = _rot_xyz(-0.62 * p, 0.0, 0.18 * p)
        r["UpperArm_R"] = _rot_xyz(-1.12 * p, 0.16 * p, 0.0)
        r["Forearm_R"] = _rot_xyz(-0.22 * p, 0.0, 0.0)
        r["Thigh_L"] = _rot_xyz(-0.88 * p, -0.10 * p, 0.0)
        r["Shin_L"] = _rot_xyz(1.12 * p, 0.0, 0.0)
        r["Foot_L"] = _rot_xyz(0.28 * p, 0.0, 0.0)
        r["Thigh_R"] = _rot_xyz(0.46 * p, 0.10 * p, 0.0)
        r["Shin_R"] = _rot_xyz(0.32 * p, 0.0, 0.0)
        r["Foot_R"] = _rot_xyz(0.42 * p, 0.0, 0.0)
    elif clip == "Hit_Spin":
        p = math.sin(math.pi * frame / frames)
        w1 = math.sin(2.0 * phase)
        w2 = math.sin(2.0 * phase + 1.3)
        m["Pelvis"] = Vector((0.0, 0.0, 0.08 + 0.06 * p))
        r["Pelvis"] = _rot_xyz(-0.28 * p, 0.24 * p * w1, 0.22 * p * w2)
        r["Chest"] = _rot_xyz(-0.18 * p, -0.22 * p * w1, 0.0)
        r["Head"] = _rot_xyz(-0.20 * p, 0.0, 0.22 * p * w2)
        r["UpperArm_L"] = _rot_xyz(-0.45 * p, -0.95 * p, -0.35 * p * w1)
        r["UpperArm_R"] = _rot_xyz(-0.35 * p, 0.95 * p, 0.35 * p * w2)
        r["Thigh_L"] = _rot_xyz(-0.30 * p, -0.18 * p, 0.0)
        r["Thigh_R"] = _rot_xyz(0.25 * p, 0.18 * p, 0.0)
    elif clip == "Celebrate":
        m["Pelvis"] = Vector((0.0, 0.0, 0.04 + 0.03 * math.sin(phase)))
        r["Pelvis"] = _rot_xyz(0.0, 0.04 * s1, 0.0)
        r["Chest"] = _rot_xyz(-0.10, -0.05 * s1, 0.0)
        r["Head"] = _rot_xyz(-0.16, 0.0, 0.06 * s1)
        r["UpperArm_R"] = _rot_xyz(-2.95 + 0.08 * s1, 0.14, 0.0)
        r["Forearm_R"] = _rot_xyz(0.0, 0.0, 0.0)
        r["Hand_R"] = _rot_xyz(-0.25, 0.0, 0.0)
        r["UpperArm_L"] = _rot_xyz(-0.24, -0.48 - 0.10 * s1, -0.15)
        r["Forearm_L"] = _rot_xyz(-0.55, 0.0, 0.18)
        r["Thigh_L"] = _rot_xyz(-0.06, -0.14, 0.0)
        r["Shin_L"] = _rot_xyz(0.12, 0.0, 0.0)
        r["Thigh_R"] = _rot_xyz(0.06, 0.14, 0.0)
        r["Shin_R"] = _rot_xyz(0.10, 0.0, 0.0)
    return pose


def write_clips(arm) -> None:
    rig = MechaRig(arm)
    ad = arm.animation_data_create()
    bone_names = [b.name for b in arm.data.bones if b.use_deform]
    for name, frames in CLIP_FRAMES.items():
        action = bpy.data.actions.new(name)
        ad.action = action
        tracks: dict[str, list[tuple[Vector, Vector]]] = {b: [] for b in bone_names}
        for frame in range(frames + 1):
            basis = rig.solve(clip_pose(name, frame, frames))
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


def build_gundam(path: Path = TARGET_PATH) -> None:
    scene = gray.reset_scene()
    scene["display_name"] = "高达机动战士"
    scene["vehicle_style"] = "mecha"
    scene.render.fps = FPS
    mats = make_gundam_materials()

    root = gray.add_empty("Bike_Root", (0.0, 0.0, 0.0), display_size=0.35)
    root["display_name"] = "高达机动战士"
    root["vehicle_kind"] = "mecha"

    _add_dummy_box(mats, "Frame_Body", (0.0, 0.0, 0.96), root)
    _add_dummy_box(mats, "Crankset", (0.0, 0.0, 0.96), root)
    fork_obj = _add_dummy_box(mats, "Fork_Handlebar", (0.0, 0.0, 0.96), root)
    _add_dummy_wheel(mats, "Wheel_Rear", (0.0, 0.14, 0.04), root)
    _add_dummy_wheel(mats, "Wheel_Front", (0.0, -0.14, -0.92), fork_obj)

    gray.add_empty("Mount_FX_Boost", (0.0, 0.36, 1.24), parent=root, display_size=0.14)

    hip_world = Vector((0.0, 0.0, 0.96))
    arm_data = bpy.data.armatures.new("Rider_Armature")
    arm = bpy.data.objects.new("Rider_Armature", arm_data)
    scene.collection.objects.link(arm)
    arm.parent = root
    arm.location = hip_world
    bpy.context.view_layer.objects.active = arm
    arm.select_set(True)
    bpy.ops.object.mode_set(mode="EDIT")
    ebs = {}
    for bname, head, tail, pname in build_bones_spec():
        eb = arm_data.edit_bones.new(bname)
        eb.head = Vector(head)
        eb.tail = Vector(tail)
        eb.use_deform = True
        if pname:
            eb.parent = ebs[pname]
            eb.use_connect = False
        ebs[bname] = eb
    bpy.ops.object.mode_set(mode="OBJECT")

    rider_obj = build_gundam_mesh().to_object("Rider_Mesh", mats, armature_obj=arm)
    _apply_gunpla_shading(rider_obj, crease_deg=42.0)

    mount_hat = gray.add_empty("Mount_Hat", (0.0, 0.0, 0.0), display_size=0.12)
    mount_hat.parent = arm
    mount_hat.parent_type = "BONE"
    mount_hat.parent_bone = "Head"
    bpy.context.view_layer.update()
    mount_hat.matrix_world = Matrix.Translation(hip_world + Vector((0.0, 0.04, 0.905)))
    bpy.context.view_layer.update()

    write_clips(arm)
    scene.frame_set(0)
    bpy.context.view_layer.update()
    gray.save_blend(path)
    tris = sum(len(p.vertices) - 2 for p in rider_obj.data.polygons)
    print(f"[formal_gundam] saved high-precision Gundam ({tris} tris) -> {path}")


if __name__ == "__main__":
    build_gundam()
