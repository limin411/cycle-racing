#!/usr/bin/env python3
"""Heroic RX-style Gundam Mobile Suit Blender asset generator (`gundam_ms.blend`).

Zero bicycle parts are visible! Preserves every validator / export pipeline
contract so ``export_vehicle.py`` and ``scripts/build-assets.mjs`` work out of
the box:
  * Forward = ``-Y``, left = ``+X``, up = ``+Z``
  * 17-bone rigid-armor armature under ``Rider_Armature`` + ``Rider_Mesh``
  * 6 zero-G hover-glide / jet-dash / aerial / recoil / victory NLA clips at 30 FPS
  * ``MAT_TeamColor`` drives the torso/shoulder/wing accent livery at runtime
    (defaults to iconic RX-78 cobalt blue)
  * Required bike placeholder nodes (``Frame_Body``, ``Wheel_Front``,
    ``Wheel_Rear``, ``Fork_Handlebar``, ``Crankset``) are micro hover-core
    dummies tucked inside the stance and hidden at runtime in Three.js.
"""

from __future__ import annotations

import math
import sys
from pathlib import Path

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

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
# Rigid-weighted geometry helpers for crisp angular mecha armor
# ---------------------------------------------------------------------------


def _add_mat_box(
    g: pk.PbrGeo,
    center,
    half,
    mat: str,
    bone: str,
    *,
    bevel: float = 0.012,
    rot: tuple[float, float, float] = (0.0, 0.0, 0.0),
    uv_scale: float = 1.6,
) -> None:
    """Create a beveled armor block rigidly weighted 1.0 to ``bone``."""
    v0 = len(g.verts)
    cx, cy, cz = center
    hx, hy, hz = half
    rm = Euler(rot, "XYZ").to_matrix()

    def _xform(p: Vector) -> Vector:
        return Vector((cx, cy, cz)) + (rm @ p)

    # Local axis-aligned beveled box built directly into g via temp PbrGeo so
    # we can rotate + weight cleanly.
    tmp = pk.PbrGeo(default_box_uv=uv_scale)
    tmp.beveled_box((0.0, 0.0, 0.0), (hx, hy, hz), mat, bevel=min(bevel, min(hx, hy, hz) * 0.42), uv_scale=uv_scale)
    idx_map = {}
    for i, v in enumerate(tmp.verts):
        nv = _xform(Vector(v))
        idx_map[i] = g.vert(nv)
        g.weight(idx_map[i], {bone: 1.0})
    for fidxs, fmat, fuvs in tmp.faces:
        g.face([idx_map[i] for i in fidxs], fmat, fuvs)
    # Ensure any reused vertex also keeps bone weight if unassigned
    for i in range(v0, len(g.verts)):
        if i not in g.vert_weights:
            g.weight(i, {bone: 1.0})


def _add_mat_tube(
    g: pk.PbrGeo,
    pts: list,
    rads,
    segs: int,
    mat: str,
    bone: str,
    *,
    cap_start: bool = True,
    cap_end: bool = True,
) -> None:
    tmp = pk.PbrGeo(default_box_uv=1.8)
    tmp.tube(pts, rads, segs, mat, cap_start=cap_start, cap_end=cap_end)
    idx_map = {}
    for i, v in enumerate(tmp.verts):
        ni = g.vert(v)
        idx_map[i] = ni
        g.weight(ni, {bone: 1.0})
    for fidxs, fmat, fuvs in tmp.faces:
        g.face([idx_map[i] for i in fidxs], fmat, fuvs)


def _add_mat_prism_wing(
    g: pk.PbrGeo,
    pts_front: list[tuple[float, float, float]],
    pts_back: list[tuple[float, float, float]],
    mat: str,
    bone: str,
) -> None:
    """Create a solid thin beveled polygon plate (wings, V-fin, armor fins)."""
    n = len(pts_front)
    fv = [g.vert(p) for p in pts_front]
    bv = [g.vert(p) for p in pts_back]
    for vi in fv + bv:
        g.weight(vi, {bone: 1.0})
    g.face(fv, mat)
    g.face(list(reversed(bv)), mat)
    for i in range(n):
        j = (i + 1) % n
        g.face((fv[i], bv[i], bv[j], fv[j]), mat)


def _add_mat_sphere(
    g: pk.PbrGeo,
    center,
    rx: float,
    ry: float,
    rz: float,
    mat: str,
    bone: str,
    *,
    segs: int = 10,
    rings: int = 6,
) -> None:
    tmp = pk.PbrGeo(default_box_uv=2.0)
    tmp.sphere(center, rx, ry, rz, mat, segs=segs, rings=rings)
    idx_map = {}
    for i, v in enumerate(tmp.verts):
        ni = g.vert(v)
        idx_map[i] = ni
        g.weight(ni, {bone: 1.0})
    for fidxs, fmat, fuvs in tmp.faces:
        g.face([idx_map[i] for i in fidxs], fmat, fuvs)


def _add_mat_quad_plate(
    g: pk.PbrGeo,
    a,
    b,
    c,
    d,
    mat: str,
    bone: str,
) -> None:
    va, vb, vc, vd = g.vert(a), g.vert(b), g.vert(c), g.vert(d)
    for vi in (va, vb, vc, vd):
        g.weight(vi, {bone: 1.0})
    g.face((va, vb, vc, vd), mat)


def _add_dummy_wheel(mat: dict, name: str, loc, parent) -> bpy.types.Object:
    g = pk.PbrGeo(default_box_uv=2.0)
    r = 0.04
    hw = 0.012
    segs = 10
    left = []
    right = []
    for i in range(segs):
        a = 2.0 * math.pi * i / segs
        y, z = math.cos(a) * r, math.sin(a) * r
        left.append(g.vert((hw, y, z)))
        right.append(g.vert((-hw, y, z)))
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
# Materials (crisp cel-mech PBR with subtle panel normals & glowing sensors)
# ---------------------------------------------------------------------------


def make_gundam_materials() -> dict:
    return {
        # Runtime-tinted hero livery (defaults to classic RX-78 cobalt blue!)
        "MAT_TeamColor": pk.make_pbr_mat(
            "MAT_TeamColor",
            color=(0.08, 0.28, 0.78),
            roughness=0.22,
            metallic=0.26,
            coat=0.80,
            coat_roughness=0.07,
            specular=0.70,
        ),
        "MAT_GundamWhite": pk.make_pbr_mat(
            "MAT_GundamWhite",
            color=(0.94, 0.96, 0.99),
            normal="space_hull_normal.png",
            normal_strength=0.22,
            roughness=0.26,
            metallic=0.14,
            coat=0.68,
            coat_roughness=0.09,
        ),
        "MAT_GundamRed": pk.make_pbr_mat(
            "MAT_GundamRed",
            color=(0.82, 0.11, 0.13),
            roughness=0.24,
            metallic=0.20,
            coat=0.76,
            coat_roughness=0.08,
        ),
        "MAT_GundamYellow": pk.make_pbr_mat(
            "MAT_GundamYellow",
            color=(0.99, 0.76, 0.10),
            roughness=0.24,
            metallic=0.35,
            coat=0.72,
            coat_roughness=0.08,
        ),
        "MAT_GundamFrame": pk.make_pbr_mat(
            "MAT_GundamFrame",
            color=(0.15, 0.17, 0.22),
            roughness=0.38,
            metallic=0.86,
        ),
        "MAT_GundamDark": pk.make_pbr_mat(
            "MAT_GundamDark",
            color=(0.07, 0.08, 0.11),
            roughness=0.45,
            metallic=0.72,
        ),
        "MAT_GundamEye": pk.make_pbr_mat(
            "MAT_GundamEye",
            color=(1.0, 0.92, 0.22),
            emission=(1.0, 0.88, 0.18),
            emission_strength=4.2,
            roughness=0.08,
        ),
        "MAT_GundamCamera": pk.make_pbr_mat(
            "MAT_GundamCamera",
            color=(0.18, 1.0, 0.62),
            emission=(0.12, 0.96, 0.56),
            emission_strength=3.8,
            roughness=0.08,
        ),
        "MAT_GundamThruster": pk.make_pbr_mat(
            "MAT_GundamThruster",
            color=(0.24, 0.86, 1.0),
            emission=(0.18, 0.78, 1.0),
            emission_strength=4.8,
            roughness=0.06,
        ),
        "MAT_BeamPink": pk.make_pbr_mat(
            "MAT_BeamPink",
            color=(1.0, 0.28, 0.64),
            emission=(1.0, 0.20, 0.58),
            emission_strength=2.8,
            roughness=0.12,
        ),
    }


# ---------------------------------------------------------------------------
# Skeleton layout (17 deform bones — crisp rigid Gunpla joints)
# ---------------------------------------------------------------------------

def build_bones_spec() -> list[tuple[str, tuple[float, float, float], tuple[float, float, float], str | None]]:
    # Armature placed at world (0, 0, 0.96) = hip/pelvis pivot
    return [
        ("Pelvis", (0.0, 0.0, 0.0), (0.0, 0.0, 0.12), None),
        ("Spine", (0.0, 0.0, 0.10), (0.0, 0.0, 0.25), "Pelvis"),
        ("Chest", (0.0, 0.0, 0.24), (0.0, 0.0, 0.56), "Spine"),
        ("Neck", (0.0, 0.0, 0.56), (0.0, 0.0, 0.63), "Chest"),
        ("Head", (0.0, 0.0, 0.63), (0.0, 0.0, 0.89), "Neck"),
        # Arms (wide heroic shoulders at x = +-0.30, z = 0.45 -> world 1.41)
        ("UpperArm_L", (0.29, 0.0, 0.46), (0.31, 0.0, 0.18), "Chest"),
        ("Forearm_L", (0.31, 0.0, 0.18), (0.31, 0.0, -0.09), "UpperArm_L"),
        ("Hand_L", (0.31, 0.0, -0.09), (0.31, 0.0, -0.20), "Forearm_L"),
        ("UpperArm_R", (-0.29, 0.0, 0.46), (-0.31, 0.0, 0.18), "Chest"),
        ("Forearm_R", (-0.31, 0.0, 0.18), (-0.31, 0.0, -0.09), "UpperArm_R"),
        ("Hand_R", (-0.31, 0.0, -0.09), (-0.31, 0.0, -0.20), "Forearm_R"),
        # Legs (hip joints at x = +-0.135, z = -0.04 -> world 0.92; ankle at z = -0.82 -> world 0.14)
        ("Thigh_L", (0.14, 0.0, -0.04), (0.155, 0.0, -0.43), "Pelvis"),
        ("Shin_L", (0.155, 0.0, -0.43), (0.165, 0.0, -0.82), "Thigh_L"),
        ("Foot_L", (0.165, 0.0, -0.82), (0.165, -0.16, -0.92), "Shin_L"),
        ("Thigh_R", (-0.14, 0.0, -0.04), (-0.155, 0.0, -0.43), "Pelvis"),
        ("Shin_R", (-0.155, 0.0, -0.43), (-0.165, 0.0, -0.82), "Thigh_R"),
        ("Foot_R", (-0.165, 0.0, -0.82), (-0.165, -0.16, -0.92), "Shin_R"),
    ]


# ---------------------------------------------------------------------------
# Heroic RX-78 Gundam Mesh (in Rider_Armature local space, hip at z=0 -> world 0.96)
# ---------------------------------------------------------------------------


def build_gundam_mesh() -> pk.PbrGeo:
    g = pk.PbrGeo(default_box_uv=1.8)

    # ===== PELVIS & WAIST ARMOR SKIRTS (bone: Pelvis) =====
    _add_mat_box(g, (0.0, 0.0, 0.01), (0.17, 0.115, 0.085), "MAT_GundamWhite", "Pelvis", bevel=0.016)
    # Central red crotch armor block + iconic yellow V-emblem plate
    _add_mat_box(g, (0.0, -0.105, -0.045), (0.052, 0.055, 0.095), "MAT_GundamRed", "Pelvis", bevel=0.012, rot=(0.14, 0.0, 0.0))
    _add_mat_box(g, (0.0, -0.158, 0.015), (0.032, 0.012, 0.025), "MAT_GundamYellow", "Pelvis", bevel=0.005)
    # Rear crotch block (high detail for chase camera!)
    _add_mat_box(g, (0.0, 0.10, -0.035), (0.062, 0.048, 0.082), "MAT_GundamWhite", "Pelvis", bevel=0.012)
    # Articulated front, side, and rear armor skirts
    for sx in (-1.0, 1.0):
        # Front skirt plates
        _add_mat_box(g, (sx * 0.125, -0.135, -0.05), (0.072, 0.022, 0.10), "MAT_GundamWhite", "Pelvis", bevel=0.012, rot=(0.18, 0.0, sx * -0.08))
        _add_mat_box(g, (sx * 0.125, -0.152, -0.025), (0.036, 0.010, 0.024), "MAT_GundamYellow", "Pelvis", bevel=0.004, rot=(0.18, 0.0, sx * -0.08))
        # Side skirts
        _add_mat_box(g, (sx * 0.215, 0.0, -0.045), (0.026, 0.10, 0.095), "MAT_GundamWhite", "Pelvis", bevel=0.012, rot=(0.0, sx * -0.16, 0.0))
        # Rear skirts (prominent from chase camera!)
        _add_mat_box(g, (sx * 0.128, 0.138, -0.055), (0.080, 0.026, 0.11), "MAT_GundamWhite", "Pelvis", bevel=0.012, rot=(-0.22, 0.0, sx * 0.06))
        _add_mat_box(g, (sx * 0.128, 0.164, -0.065), (0.045, 0.010, 0.032), "MAT_GundamFrame", "Pelvis", bevel=0.004, rot=(-0.22, 0.0, sx * 0.06))
    # Rear bazooka latch accent
    _add_mat_box(g, (0.0, 0.155, 0.015), (0.038, 0.022, 0.030), "MAT_GundamYellow", "Pelvis", bevel=0.006)

    # ===== ABDOMEN / CORE (bone: Spine) =====
    _add_mat_box(g, (0.0, 0.0, 0.17), (0.145, 0.112, 0.095), "MAT_GundamRed", "Spine", bevel=0.018)
    _add_mat_box(g, (0.0, -0.01, 0.24), (0.132, 0.105, 0.045), "MAT_GundamFrame", "Spine", bevel=0.010)
    # Waist power pipe trim details on back
    for sx in (-1.0, 1.0):
        _add_mat_box(g, (sx * 0.085, 0.112, 0.16), (0.028, 0.022, 0.065), "MAT_GundamFrame", "Spine", bevel=0.006)

    # ===== CHEST & HEROIC BACKPACK (bone: Chest) =====
    # Main torso armor block (MAT_TeamColor -> cobalt blue default, tints per player!)
    _add_mat_box(g, (0.0, -0.01, 0.39), (0.215, 0.155, 0.155), "MAT_TeamColor", "Chest", bevel=0.022)
    # Upper angled chest brow overhang
    _add_mat_box(g, (0.0, -0.06, 0.495), (0.205, 0.135, 0.068), "MAT_TeamColor", "Chest", bevel=0.018, rot=(0.24, 0.0, 0.0))
    # Central crimson cockpit block projecting forward
    _add_mat_box(g, (0.0, -0.165, 0.385), (0.056, 0.042, 0.125), "MAT_GundamRed", "Chest", bevel=0.012, rot=(0.14, 0.0, 0.0))
    # Twin golden-yellow chest cooling vents
    for sx in (-1.0, 1.0):
        _add_mat_box(g, (sx * 0.125, -0.172, 0.41), (0.052, 0.024, 0.044), "MAT_GundamYellow", "Chest", bevel=0.008, rot=(0.20, 0.0, sx * -0.06))
        _add_mat_box(g, (sx * 0.125, -0.194, 0.41), (0.040, 0.008, 0.032), "MAT_GundamDark", "Chest", bevel=0.002, rot=(0.20, 0.0, sx * -0.06))
    # Iconic collar frame + yellow rim around neck base
    _add_mat_box(g, (0.0, 0.01, 0.548), (0.118, 0.105, 0.038), "MAT_GundamYellow", "Chest", bevel=0.010)
    _add_mat_box(g, (0.0, 0.01, 0.562), (0.078, 0.075, 0.032), "MAT_GundamFrame", "Chest", bevel=0.006)
    # Shoulder socket rings
    for sx in (-1.0, 1.0):
        _add_mat_sphere(g, (sx * 0.24, 0.0, 0.455), 0.062, 0.062, 0.062, "MAT_GundamFrame", "Chest", segs=10, rings=6)

    # --- ICONIC TWIN-THRUSTER BACKPACK + BEAM SABERS + AERO WINGS (hero view from chase cam!) ---
    _add_mat_box(g, (0.0, 0.215, 0.395), (0.165, 0.095, 0.160), "MAT_GundamFrame", "Chest", bevel=0.018)
    _add_mat_box(g, (0.0, 0.275, 0.445), (0.125, 0.052, 0.088), "MAT_GundamWhite", "Chest", bevel=0.012)
    _add_mat_box(g, (0.0, 0.295, 0.345), (0.068, 0.042, 0.048), "MAT_TeamColor", "Chest", bevel=0.010)
    # Center cooling slit plate
    _add_mat_box(g, (0.0, 0.328, 0.455), (0.045, 0.012, 0.052), "MAT_GundamYellow", "Chest", bevel=0.004)

    for sx in (-1.0, 1.0):
        # Twin angled vernier thruster bells with dark gunmetal collar + plasma cyan core!
        vx = sx * 0.105
        _add_mat_tube(
            g,
            [(vx, 0.255, 0.295), (vx, 0.345, 0.212)],
            [0.056, 0.074],
            12,
            "MAT_GundamFrame",
            "Chest",
        )
        _add_mat_tube(
            g,
            [(vx, 0.330, 0.226), (vx, 0.352, 0.205)],
            [0.048, 0.050],
            12,
            "MAT_GundamDark",
            "Chest",
        )
        _add_mat_tube(
            g,
            [(vx, 0.336, 0.220), (vx, 0.358, 0.199)],
            [0.036, 0.038],
            12,
            "MAT_GundamThruster",
            "Chest",
        )
        # Upper outer secondary vernier vents
        _add_mat_box(g, (sx * 0.135, 0.265, 0.495), (0.038, 0.045, 0.036), "MAT_GundamDark", "Chest", bevel=0.006)
        _add_mat_box(g, (sx * 0.135, 0.308, 0.495), (0.025, 0.010, 0.022), "MAT_GundamThruster", "Chest", bevel=0.003)

        # Iconic twin Beam Saber hilts angled heroically upward over shoulders!
        s0 = Vector((sx * 0.145, 0.235, 0.505))
        s1 = Vector((sx * 0.205, 0.295, 0.805))
        _add_mat_tube(g, [s0, s1], [0.022, 0.020], 10, "MAT_GundamWhite", "Chest")
        _add_mat_tube(g, [s1, s1 + (s1 - s0).normalized() * 0.035], [0.024, 0.016], 10, "MAT_BeamPink", "Chest")
        _add_mat_box(g, s0 + Vector((0, 0, 0.04)), (0.034, 0.036, 0.048), "MAT_GundamFrame", "Chest", bevel=0.006)

        # Sleek Space-Use Flight Wing Binders (makes silhouette unforgettable from behind!)
        wf = [
            (sx * 0.16, 0.24, 0.46),
            (sx * 0.54, 0.40, 0.64),
            (sx * 0.62, 0.46, 0.56),
            (sx * 0.30, 0.30, 0.33),
            (sx * 0.16, 0.24, 0.34),
        ]
        wb = [(x, y + 0.032, z) for (x, y, z) in wf]
        if sx < 0:
            wf = list(reversed(wf))
            wb = list(reversed(wb))
        _add_mat_prism_wing(g, wf, wb, "MAT_GundamWhite", "Chest")

        # Team-color lower feather accent blade on each wing
        af = [
            (sx * 0.20, 0.255, 0.36),
            (sx * 0.48, 0.40, 0.30),
            (sx * 0.54, 0.43, 0.24),
            (sx * 0.22, 0.26, 0.28),
        ]
        ab = [(x, y + 0.026, z) for (x, y, z) in af]
        if sx < 0:
            af = list(reversed(af))
            ab = list(reversed(ab))
        _add_mat_prism_wing(g, af, ab, "MAT_TeamColor", "Chest")

        # Tiny glowing tip nav beacon on main wing tips
        _add_mat_box(g, (sx * 0.57, 0.43, 0.585), (0.022, 0.018, 0.026), "MAT_GundamThruster", "Chest", bevel=0.005)

    # ===== NECK (bone: Neck) =====
    _add_mat_tube(g, [(0.0, 0.0, 0.555), (0.0, -0.01, 0.65)], [0.052, 0.048], 10, "MAT_GundamFrame", "Neck")

    # ===== ICONIC GUNDAM HEAD (bone: Head, center ~ z=0.74 -> world 1.70) =====
    hc = Vector((0.0, -0.015, 0.74))
    # Main crisp white angular helmet shell
    _add_mat_box(g, hc, (0.118, 0.125, 0.115), "MAT_GundamWhite", "Head", bevel=0.028)
    # Side helmet flare / ear guard plates
    for sx in (-1.0, 1.0):
        _add_mat_box(g, hc + Vector((sx * 0.112, 0.01, -0.015)), (0.026, 0.088, 0.092), "MAT_GundamWhite", "Head", bevel=0.010, rot=(0.0, sx * -0.10, 0.0))
        _add_mat_box(g, hc + Vector((sx * 0.135, 0.01, -0.01)), (0.008, 0.032, 0.038), "MAT_GundamFrame", "Head", bevel=0.003)
    # Iconic top head camera crest (front + rear green glowing cameras!)
    _add_mat_box(g, hc + Vector((0.0, 0.0, 0.126)), (0.038, 0.105, 0.044), "MAT_GundamWhite", "Head", bevel=0.010)
    _add_mat_box(g, hc + Vector((0.0, -0.102, 0.126)), (0.028, 0.012, 0.028), "MAT_GundamCamera", "Head", bevel=0.004)
    _add_mat_box(g, hc + Vector((0.0, 0.102, 0.126)), (0.028, 0.012, 0.028), "MAT_GundamCamera", "Head", bevel=0.004)
    # Recessed dark visor bay
    _add_mat_box(g, hc + Vector((0.0, -0.112, -0.005)), (0.086, 0.024, 0.036), "MAT_GundamDark", "Head", bevel=0.004)
    # Twin fierce glowing yellow Gundam eyes
    for sx in (-1.0, 1.0):
        _add_mat_box(g, hc + Vector((sx * 0.044, -0.132, -0.002)), (0.028, 0.010, 0.014), "MAT_GundamEye", "Head", bevel=0.002, rot=(0.0, sx * 0.14, sx * -0.10))
    # White faceplate mask + red chin guard!
    _add_mat_box(g, hc + Vector((0.0, -0.118, -0.068)), (0.064, 0.026, 0.048), "MAT_GundamWhite", "Head", bevel=0.009, rot=(-0.12, 0.0, 0.0))
    _add_mat_box(g, hc + Vector((0.0, -0.128, -0.106)), (0.028, 0.022, 0.020), "MAT_GundamRed", "Head", bevel=0.005)
    # Subtle rear vent detail on back of helmet
    _add_mat_box(g, hc + Vector((0.0, 0.125, -0.025)), (0.072, 0.014, 0.048), "MAT_GundamFrame", "Head", bevel=0.004)
    # Iconic sweeping Golden-Yellow V-Fin Antenna + Crimson Forehead Pentagon!
    for sx in (-1.0, 1.0):
        vf = [
            (sx * 0.015, -0.144, hc.z + 0.042),
            (sx * 0.290, -0.095, hc.z + 0.195),
            (sx * 0.252, -0.102, hc.z + 0.218),
            (sx * 0.012, -0.149, hc.z + 0.082),
        ]
        vb = [(x, y + 0.016, z) for (x, y, z) in vf]
        if sx < 0:
            vf = list(reversed(vf))
            vb = list(reversed(vb))
        _add_mat_prism_wing(g, vf, vb, "MAT_GundamYellow", "Head")
    _add_mat_box(g, hc + Vector((0.0, -0.150, 0.058)), (0.030, 0.018, 0.038), "MAT_GundamRed", "Head", bevel=0.006)

    # ===== ARMS, PAULDRONS, SHIELD (L), BEAM RIFLE (R) =====
    for side, sx in (("L", 1.0), ("R", -1.0)):
        b_up = f"UpperArm_{side}"
        b_fo = f"Forearm_{side}"
        b_ha = f"Hand_{side}"

        # Chunky iconic shoulder pauldron box + team-color stripe trim!
        _add_mat_box(g, (sx * 0.345, 0.0, 0.48), (0.115, 0.118, 0.105), "MAT_GundamWhite", b_up, bevel=0.020, rot=(0.0, sx * -0.12, 0.0))
        _add_mat_box(g, (sx * 0.395, 0.0, 0.52), (0.072, 0.124, 0.024), "MAT_TeamColor", b_up, bevel=0.006, rot=(0.0, sx * -0.12, 0.0))
        _add_mat_box(g, (sx * 0.462, 0.0, 0.455), (0.012, 0.055, 0.036), "MAT_GundamDark", b_up, bevel=0.003, rot=(0.0, sx * -0.12, 0.0))

        # Upper arm white armor block + elbow drum joint
        _add_mat_box(g, (sx * 0.305, 0.0, 0.31), (0.062, 0.066, 0.115), "MAT_GundamWhite", b_up, bevel=0.014)
        _add_mat_box(g, (sx * 0.31, 0.0, 0.18), (0.058, 0.060, 0.048), "MAT_GundamFrame", b_fo, bevel=0.012)

        # Forearm gauntlet
        _add_mat_box(g, (sx * 0.31, 0.0, 0.045), (0.068, 0.074, 0.122), "MAT_GundamWhite", b_fo, bevel=0.014)
        _add_mat_box(g, (sx * 0.31, 0.0, -0.072), (0.056, 0.060, 0.022), "MAT_GundamFrame", b_fo, bevel=0.006)

        # Manipulator armored fist
        _add_mat_box(g, (sx * 0.31, -0.01, -0.145), (0.052, 0.058, 0.056), "MAT_GundamFrame", b_ha, bevel=0.014)

    # LEFT ARM (+X): Iconic RX-78 Kite Shield!
    sc = Vector((0.425, -0.02, 0.03))
    _add_mat_box(g, sc, (0.028, 0.165, 0.365), "MAT_GundamWhite", "Forearm_L", bevel=0.014)
    _add_mat_box(g, sc + Vector((0.024, 0.0, 0.0)), (0.018, 0.132, 0.320), "MAT_GundamRed", "Forearm_L", bevel=0.010)
    # Raised golden yellow federation cross!
    _add_mat_box(g, sc + Vector((0.044, 0.0, -0.02)), (0.010, 0.026, 0.185), "MAT_GundamYellow", "Forearm_L", bevel=0.004)
    _add_mat_box(g, sc + Vector((0.044, 0.0, 0.045)), (0.010, 0.095, 0.026), "MAT_GundamYellow", "Forearm_L", bevel=0.004)
    # Dark recessed visor slit above cross
    _add_mat_box(g, sc + Vector((0.042, 0.0, 0.185)), (0.008, 0.078, 0.022), "MAT_GundamDark", "Forearm_L", bevel=0.003)

    # RIGHT ARM (-X): Sleek Beam Rifle pointing forward (-Y) from Hand_R!
    rc = Vector((-0.31, -0.22, -0.145))
    _add_mat_box(g, rc, (0.032, 0.24, 0.052), "MAT_GundamFrame", "Hand_R", bevel=0.010)
    _add_mat_box(g, rc + Vector((0.0, -0.24, 0.005)), (0.020, 0.16, 0.024), "MAT_GundamWhite", "Hand_R", bevel=0.006)
    _add_mat_tube(g, [rc + Vector((0.0, -0.38, 0.005)), rc + Vector((0.0, -0.45, 0.005))], [0.022, 0.024], 10, "MAT_GundamThruster", "Hand_R")
    # Glowing yellow optical scope on top of rifle
    _add_mat_box(g, rc + Vector((0.0, -0.04, 0.075)), (0.024, 0.068, 0.028), "MAT_GundamYellow", "Hand_R", bevel=0.006)
    _add_mat_box(g, rc + Vector((0.0, -0.108, 0.075)), (0.018, 0.010, 0.020), "MAT_GundamEye", "Hand_R", bevel=0.002)

    # ===== LEGS, KNEE ARMOR, CALF THRUSTERS & HEAVY MECHA FEET =====
    for side, sx in (("L", 1.0), ("R", -1.0)):
        b_th = f"Thigh_{side}"
        b_sh = f"Shin_{side}"
        b_ft = f"Foot_{side}"

        # Hip ball joint & sturdy white armored thigh
        _add_mat_sphere(g, (sx * 0.14, 0.0, -0.055), 0.068, 0.068, 0.068, "MAT_GundamFrame", b_th, segs=10, rings=6)
        _add_mat_box(g, (sx * 0.15, 0.0, -0.245), (0.086, 0.095, 0.172), "MAT_GundamWhite", b_th, bevel=0.020)

        # Knee joint + bold forward-projecting Gundam knee guard armor!
        _add_mat_box(g, (sx * 0.155, 0.0, -0.43), (0.074, 0.078, 0.056), "MAT_GundamFrame", b_sh, bevel=0.014)
        _add_mat_box(g, (sx * 0.155, -0.118, -0.435), (0.066, 0.036, 0.086), "MAT_GundamWhite", b_sh, bevel=0.012, rot=(0.08, 0.0, 0.0))
        _add_mat_box(g, (sx * 0.155, -0.148, -0.415), (0.044, 0.014, 0.028), "MAT_TeamColor", b_sh, bevel=0.004)

        # Flared muscular Gundam lower leg greave (upper narrower, lower wider!)
        _add_mat_box(g, (sx * 0.16, 0.005, -0.58), (0.088, 0.105, 0.145), "MAT_GundamWhite", b_sh, bevel=0.022)
        _add_mat_box(g, (sx * 0.165, 0.015, -0.73), (0.102, 0.125, 0.105), "MAT_GundamWhite", b_sh, bevel=0.022)
        # Rear calf thruster vernier nozzles (awesome detail from chase camera!)
        _add_mat_box(g, (sx * 0.16, 0.132, -0.605), (0.046, 0.030, 0.065), "MAT_GundamFrame", b_sh, bevel=0.008)
        _add_mat_box(g, (sx * 0.16, 0.162, -0.618), (0.032, 0.010, 0.040), "MAT_GundamThruster", b_sh, bevel=0.003)
        # Ankle collar armor cuff
        _add_mat_box(g, (sx * 0.165, -0.02, -0.825), (0.104, 0.122, 0.042), "MAT_GundamWhite", b_sh, bevel=0.012)

        # Heavy wide articulated crimson Gundam foot (world Z bottom ~ 0.02 -> floating slightly on hover jets!)
        _add_mat_box(g, (sx * 0.165, -0.065, -0.895), (0.095, 0.165, 0.052), "MAT_GundamRed", b_ft, bevel=0.016)
        _add_mat_box(g, (sx * 0.165, -0.135, -0.855), (0.072, 0.088, 0.036), "MAT_GundamRed", b_ft, bevel=0.012, rot=(0.32, 0.0, 0.0))
        _add_mat_box(g, (sx * 0.165, 0.02, -0.925), (0.098, 0.145, 0.024), "MAT_GundamFrame", b_ft, bevel=0.008)
        # Glowing hover sole ring under each foot!
        _add_mat_box(g, (sx * 0.165, -0.06, -0.946), (0.065, 0.105, 0.008), "MAT_GundamThruster", b_ft, bevel=0.002)

    return g


# ---------------------------------------------------------------------------
# Pure FK Mecha Pose Solver & Blender 5.3 NLA Action Writer
# ---------------------------------------------------------------------------


def _set_hard_surface_shading(obj: bpy.types.Object, angle_deg: float = 38.0) -> None:
    """Keep crisp Bandai Gunpla armor edges while smoothing round thruster bells."""
    if obj.type != "MESH" or obj.data is None:
        return
    mesh = obj.data
    try:
        mesh.polygons.foreach_set("use_smooth", [False] * len(mesh.polygons))
        mesh.update()
    except Exception:
        pass
    _ = angle_deg


class MechaRig:
    def __init__(self, arm) -> None:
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
    """Right-hand rule around +X (left) in Blender Z-up, forward = -Y:
      * Upward bone (+Z torso/head): +rx leans FORWARD (-Y), -rx tilts UP/BACK (+Y)
      * Downward bone (-Z arm/leg): -rx swings FORWARD (-Y), +rx swings BACK (+Y)
    """
    phase = 2.0 * math.pi * frame / frames
    s1 = math.sin(phase)
    c1 = math.cos(phase)
    pose: dict = {"rot": {}, "move": {}}
    r = pose["rot"]
    m = pose["move"]

    if clip == "Pedal_Sit":
        # Heroic high-speed zero-G Gundam hover-skate glide!
        m["Pelvis"] = Vector((0.03 * s1, 0.0, 0.08 + 0.03 * math.cos(2.0 * phase)))
        r["Pelvis"] = _rot_xyz(0.22, 0.04 * s1, 0.04 * c1)
        r["Spine"] = _rot_xyz(0.08, -0.03 * s1, 0.0)
        r["Chest"] = _rot_xyz(0.08, 0.03 * s1, 0.02 * math.sin(2.0 * phase))
        r["Head"] = _rot_xyz(-0.30, 0.0, -0.05 * s1)
        # Left arm braces kite shield heroically forward-out (-rx = forward)
        r["UpperArm_L"] = _rot_xyz(-0.38 + 0.06 * s1, -0.26, -0.18)
        r["Forearm_L"] = _rot_xyz(-0.55, 0.0, 0.25)
        # Right arm holds beam rifle aimed forward (-rx = forward!)
        r["UpperArm_R"] = _rot_xyz(-0.34 - 0.06 * s1, 0.16, 0.06)
        r["Forearm_R"] = _rot_xyz(-0.85, 0.0, 0.0)
        # Athletic hover-skate stance: knees slightly bent, alternating glide
        r["Thigh_L"] = _rot_xyz(-0.28 + 0.18 * s1, -0.08, 0.0)
        r["Shin_L"] = _rot_xyz(0.46 + 0.10 * s1, 0.0, 0.0)
        r["Foot_L"] = _rot_xyz(0.10, 0.0, 0.0)
        r["Thigh_R"] = _rot_xyz(-0.28 - 0.18 * s1, 0.08, 0.0)
        r["Shin_R"] = _rot_xyz(0.46 - 0.10 * s1, 0.0, 0.0)
        r["Foot_R"] = _rot_xyz(0.10, 0.0, 0.0)

    elif clip == "Pedal_Sprint":
        # Full-burner Gundam jet-dash boost pose! (aggressive FORWARD dive!)
        m["Pelvis"] = Vector((0.0, -0.05, 0.16 + 0.03 * math.sin(2.0 * phase)))
        r["Pelvis"] = _rot_xyz(0.48, 0.04 * s1, 0.03 * c1)
        r["Chest"] = _rot_xyz(0.18, -0.04 * s1, 0.0)
        r["Head"] = _rot_xyz(-0.54, 0.0, 0.04 * s1)
        # Shield angled forward slicing cosmic dust; rifle aimed sleekly forward/down!
        r["UpperArm_L"] = _rot_xyz(-0.72, -0.34, -0.22)
        r["Forearm_L"] = _rot_xyz(-0.48, 0.0, 0.20)
        r["UpperArm_R"] = _rot_xyz(0.42, 0.22, 0.10)
        r["Forearm_R"] = _rot_xyz(-0.62, 0.0, 0.0)
        # Trailing swept-back booster legs (+rx = back!)
        r["Thigh_L"] = _rot_xyz(0.24 + 0.14 * s1, -0.08, 0.0)
        r["Shin_L"] = _rot_xyz(0.58, 0.0, 0.0)
        r["Foot_L"] = _rot_xyz(0.32, 0.0, 0.0)
        r["Thigh_R"] = _rot_xyz(0.40 - 0.14 * s1, 0.08, 0.0)
        r["Shin_R"] = _rot_xyz(0.40, 0.0, 0.0)
        r["Foot_R"] = _rot_xyz(0.38, 0.0, 0.0)

    elif clip == "Aero_Tuck":
        # Ultra-sleek supersonic MA-flight tuck!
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
        # Dramatic mid-air Gundam booster leap / heroic shooting silhouette!
        p = math.sin(math.pi * frame / frames)
        m["Pelvis"] = Vector((0.0, 0.0, 0.16 + 0.10 * p))
        r["Pelvis"] = _rot_xyz(0.16 * p, 0.12 * p, 0.0)
        r["Chest"] = _rot_xyz(0.08 * p, -0.10 * p, 0.0)
        r["Head"] = _rot_xyz(-0.20 * p, 0.0, 0.08 * p)
        r["UpperArm_L"] = _rot_xyz(-0.46 * p, -0.52 * p, -0.20 * p)
        r["Forearm_L"] = _rot_xyz(-0.62 * p, 0.0, 0.18 * p)
        r["UpperArm_R"] = _rot_xyz(-1.12 * p, 0.16 * p, 0.0)
        r["Forearm_R"] = _rot_xyz(-0.22 * p, 0.0, 0.0)
        # Left knee driven HIGH forward (-rx thigh, +rx shin), right leg trails back!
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
        # Iconic triumphant Last-Shooting / victory skyward arm raise!
        m["Pelvis"] = Vector((0.0, 0.0, 0.04 + 0.03 * math.sin(phase)))
        r["Pelvis"] = _rot_xyz(0.0, 0.04 * s1, 0.0)
        r["Chest"] = _rot_xyz(-0.10, -0.05 * s1, 0.0)
        r["Head"] = _rot_xyz(-0.16, 0.0, 0.06 * s1)
        # Right arm raises beam rifle triumphantly straight up skyward (-rx)!
        r["UpperArm_R"] = _rot_xyz(-2.95 + 0.08 * s1, 0.14, 0.0)
        r["Forearm_R"] = _rot_xyz(0.0, 0.0, 0.0)
        r["Hand_R"] = _rot_xyz(-0.25, 0.0, 0.0)
        # Left shield held heroically wide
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

    # Tiny hidden interior/ground-plane placeholder nodes to satisfy validator.py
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
    _set_hard_surface_shading(rider_obj)

    mount_hat = gray.add_empty("Mount_Hat", (0.0, 0.0, 0.0), display_size=0.12)
    mount_hat.parent = arm
    mount_hat.parent_type = "BONE"
    mount_hat.parent_bone = "Head"
    bpy.context.view_layer.update()
    # Seat optional hats gently on top crest behind V-fin
    mount_hat.matrix_world = Matrix.Translation(hip_world + Vector((0.0, 0.04, 0.905)))
    bpy.context.view_layer.update()

    write_clips(arm)
    scene.frame_set(0)
    bpy.context.view_layer.update()
    gray.save_blend(path)
    print(f"[formal_gundam] saved Gundam Mobile Suit -> {path}")


if __name__ == "__main__":
    build_gundam()
