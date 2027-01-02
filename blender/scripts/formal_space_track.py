#!/usr/bin/env python3
"""Space Colony Orbital Ring (`space_colony.blend`) Stylized-PBR track generator.

Epic Gundam-inspired zero-G orbital racing circuit floating above a sunlit Earth
horizon, framed by a central orbital station hub, Side-07 O'Neill colony
cylinders, a ringed exoplanet, solar arrays, glowing cyan checkpoint gates,
cruiser silhouette, asteroid belt, and continuous safety energy rails.

Preserves all export_track.py / check-track-clearance.mjs contracts:
  * <= 64 draw-call primitives after join()
  * >= 8 distinct materials including MAT_BoostPad
  * Zero corridor intrusions across [-wall, +wall]
"""

from __future__ import annotations

import math
import random
import sys
from pathlib import Path

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

import bpy  # noqa: E402
from mathutils import Vector  # noqa: E402

import create_graybox_samples as gray  # noqa: E402
import formal_tracks as ft  # noqa: E402
import pbr_kit as pk  # noqa: E402

FPS = ft.FPS
REPO_ROOT = Path(__file__).resolve().parents[2]
TARGET_PATH = REPO_ROOT / "blender" / "tracks" / "space_colony.blend"

SPACE_COLONY_SPEC = {
    "id": "space_colony",
    "display": "星际殖民地环道",
    "default_laps": 2,
    "sky_preset": "space_orbit",
    "hidden_in_lobby": False,
    "theme": "space",
    "base_width": 13.4,
    "shoulder": 2.8,
    "target_length": 1120.0,
    "checkpoints": 5,
    "ctrl": [
        (0, -138, 24.0, 1.0, 0.0),
        (-74, -135, 25.5, 1.06, 0.03),
        (-138, -98, 30.0, 1.12, 0.07),
        (-168, -22, 36.5, 1.10, 0.09),
        (-142, 58, 33.0, 1.08, 0.06),
        (-82, 114, 28.0, 1.08, 0.04),
        (-6, 128, 35.5, 1.12, 0.05),
        (76, 112, 38.0, 1.10, 0.08),
        (140, 62, 32.0, 1.08, 0.07),
        (164, -18, 27.5, 1.06, 0.06),
        (134, -92, 24.5, 1.04, 0.04),
        (72, -130, 24.0, 1.02, 0.01),
    ],
    "boost_pads": [(1.1, -2.8), (3.4, 2.8), (5.5, -2.6), (7.6, 2.8), (9.5, -2.6), (11.1, 2.2)],
    "ramps": [(2.2, 0.0), (4.5, -1.8), (6.6, 1.8), (8.6, 0.0), (10.4, -1.6)],
    "crosswinds": [(3.9, 34.0, 4.0), (7.2, 34.0, -4.0), (10.0, 32.0, 3.8)],
    "box_groups": [
        (1.6, [-3.4, 0.0, 3.4]),
        (4.9, [-3.4, 0.0, 3.4]),
        (8.0, [-3.4, 0.0, 3.4]),
        (10.8, [-3.4, 0.0, 3.4]),
    ],
}


def _is_clear(trk: ft._Track, x: float, y: float, margin: float = 4.0) -> bool:
    for st in trk.stations:
        wall = st["road_width"] * 0.5 + st["shoulder_width"] + margin
        dx = x - st["pos_b"].x
        dy = y - st["pos_b"].y
        if dx * dx + dy * dy < wall * wall:
            return False
    return True


def _make_space_materials() -> dict:
    return {
        "MAT_Road_Space": pk.make_pbr_mat(
            "MAT_Road_Space",
            albedo="space_deck_albedo.png",
            emission_map="space_deck_emissive.png",
            emission_strength=1.45,
            roughness=0.28,
            metallic=0.58,
            coat=0.45,
        ),
        "MAT_Shoulder_Space": pk.make_pbr_mat(
            "MAT_Shoulder_Space",
            albedo="space_hull_albedo.png",
            normal="space_hull_normal.png",
            normal_strength=0.45,
            roughness=0.38,
            metallic=0.42,
        ),
        "MAT_HullWhite": pk.make_pbr_mat(
            "MAT_HullWhite",
            albedo="space_hull_albedo.png",
            normal="space_hull_normal.png",
            normal_strength=0.35,
            roughness=0.32,
            metallic=0.35,
            coat=0.4,
        ),
        "MAT_HullDark": pk.make_pbr_mat(
            "MAT_HullDark",
            color=(0.14, 0.18, 0.25),
            roughness=0.42,
            metallic=0.78,
        ),
        "MAT_SpaceCyan": pk.make_pbr_mat(
            "MAT_SpaceCyan",
            color=(0.18, 0.88, 1.0),
            emission=(0.14, 0.80, 1.0),
            emission_strength=1.9,
            roughness=0.14,
            coat=0.6,
        ),
        "MAT_SpaceAmber": pk.make_pbr_mat(
            "MAT_SpaceAmber",
            color=(1.0, 0.76, 0.16),
            emission=(1.0, 0.68, 0.12),
            emission_strength=1.7,
            roughness=0.18,
        ),
        "MAT_SpaceCrimson": pk.make_pbr_mat(
            "MAT_SpaceCrimson",
            color=(0.94, 0.22, 0.26),
            emission=(0.88, 0.16, 0.22),
            emission_strength=1.4,
            roughness=0.28,
        ),
        "MAT_Solar": pk.make_pbr_mat(
            "MAT_Solar",
            albedo="space_solar_albedo.png",
            roughness=0.16,
            metallic=0.75,
            coat=0.85,
            double_sided=True,
        ),
        "MAT_Earth": pk.make_pbr_mat(
            "MAT_Earth",
            albedo="space_earth_albedo.png",
            emission_map="space_earth_albedo.png",
            emission_strength=0.45,
            roughness=0.55,
            metallic=0.0,
        ),
        "MAT_EarthHalo": pk.make_pbr_mat(
            "MAT_EarthHalo",
            color=(0.24, 0.68, 1.0),
            emission=(0.22, 0.64, 1.0),
            emission_strength=1.35,
            roughness=0.5,
            alpha=0.16,
            double_sided=True,
        ),
        "MAT_GasPlanet": pk.make_pbr_mat(
            "MAT_GasPlanet",
            albedo="space_gas_planet_albedo.png",
            emission_map="space_gas_planet_albedo.png",
            emission_strength=0.35,
            roughness=0.62,
        ),
        "MAT_PlanetRing": pk.make_pbr_mat(
            "MAT_PlanetRing",
            color=(0.56, 0.80, 0.98),
            emission=(0.28, 0.56, 0.88),
            emission_strength=0.65,
            roughness=0.45,
            alpha=0.42,
            double_sided=True,
        ),
        "MAT_Asteroid": pk.make_pbr_mat(
            "MAT_Asteroid",
            color=(0.40, 0.39, 0.42),
            roughness=0.88,
            metallic=0.12,
        ),
        "MAT_LineWhite": pk.make_pbr_mat("MAT_LineWhite", color=(0.95, 0.98, 1.0), roughness=0.40),
        "MAT_Steel": pk.make_pbr_mat(
            "MAT_Steel_Space",
            color=(0.76, 0.84, 0.94),
            roughness=0.28,
            metallic=0.78,
        ),
        "MAT_BoostPad": pk.make_boost_pad_mat(),
        "MAT_Ramp": pk.make_pbr_mat(
            "MAT_Ramp",
            color=(1.0, 0.72, 0.14),
            emission=(1.0, 0.62, 0.10),
            emission_strength=1.15,
            roughness=0.22,
            coat=0.5,
        ),
        "MAT_Banner": pk.make_pbr_mat(
            "MAT_StartBanner_Space",
            albedo="start_banner_space.png",
            emission_map="start_banner_space_emissive.png",
            emission_strength=1.55,
            roughness=0.30,
            double_sided=True,
        ),
        "MAT_Billboard": pk.make_pbr_mat(
            "MAT_BbSpace",
            albedo="billboard_space_colony.png",
            emission_map="billboard_space_colony_emissive.png",
            emission_strength=1.45,
            roughness=0.30,
            coat=0.35,
        ),
    }


def _add_earth_sphere(g: pk.PbrGeo, center: Vector, radius: float, segs: int = 32, rings: int = 18) -> None:
    # UV sphere with explicit equirectangular UVs so continents wrap seamlessly
    verts_grid = []
    for r in range(rings + 1):
        v = r / rings
        phi = math.pi * v
        row = []
        for s in range(segs + 1):
            u = s / segs
            theta = 2.0 * math.pi * u
            x = center.x + radius * math.sin(phi) * math.cos(theta)
            y = center.y + radius * math.sin(phi) * math.sin(theta)
            z = center.z + radius * math.cos(phi)
            row.append((g.vert((x, y, z)), (u, 1.0 - v)))
        verts_grid.append(row)
    for r in range(rings):
        for s in range(segs):
            a, uva = verts_grid[r][s]
            b, uvb = verts_grid[r][s + 1]
            c, uvc = verts_grid[r + 1][s + 1]
            d, uvd = verts_grid[r + 1][s]
            g.face((a, d, c, b), "MAT_Earth", [uva, uvd, uvc, uvb])


def _add_gas_planet_with_ring(g: pk.PbrGeo, center: Vector, radius: float) -> None:
    segs, rings = 24, 14
    verts_grid = []
    for r in range(rings + 1):
        v = r / rings
        phi = math.pi * v
        row = []
        for s in range(segs + 1):
            u = s / segs
            theta = 2.0 * math.pi * u
            x = center.x + radius * math.sin(phi) * math.cos(theta)
            y = center.y + radius * math.sin(phi) * math.sin(theta)
            z = center.z + radius * math.cos(phi)
            row.append((g.vert((x, y, z)), (u, 1.0 - v)))
        verts_grid.append(row)
    for r in range(rings):
        for s in range(segs):
            a, uva = verts_grid[r][s]
            b, uvb = verts_grid[r][s + 1]
            c, uvc = verts_grid[r + 1][s + 1]
            d, uvd = verts_grid[r + 1][s]
            g.face((a, d, c, b), "MAT_GasPlanet", [uva, uvd, uvc, uvb])

    # Tilted translucent ring
    r_in = radius * 1.42
    r_out = radius * 2.25
    tilt_x = math.radians(24.0)
    tilt_y = math.radians(-18.0)
    cx, sx = math.cos(tilt_x), math.sin(tilt_x)
    cy, sy = math.cos(tilt_y), math.sin(tilt_y)

    def _tilt(px: float, py: float, pz: float) -> Vector:
        y1 = py * cx - pz * sx
        z1 = py * sx + pz * cx
        x2 = px * cy + z1 * sy
        z2 = -px * sy + z1 * cy
        return center + Vector((x2, y1, z2))

    rsegs = 36
    for i in range(rsegs):
        a0 = 2.0 * math.pi * i / rsegs
        a1 = 2.0 * math.pi * (i + 1) / rsegs
        p0 = _tilt(math.cos(a0) * r_in, math.sin(a0) * r_in, 0.0)
        p1 = _tilt(math.cos(a0) * r_out, math.sin(a0) * r_out, 0.0)
        p2 = _tilt(math.cos(a1) * r_out, math.sin(a1) * r_out, 0.0)
        p3 = _tilt(math.cos(a1) * r_in, math.sin(a1) * r_in, 0.0)
        g.quad(p0, p1, p2, p3, "MAT_PlanetRing")


def _add_colony_cylinder(g: pk.PbrGeo, center: Vector, length: float, radius: float, yaw: float) -> None:
    """Iconic Side-07 O'Neill rotating space colony cylinder with glowing light strips."""
    ca, sa = math.cos(yaw), math.sin(yaw)
    axis = Vector((ca, sa, 0.14)).normalized()
    up = Vector((0.0, 0.0, 1.0))
    side = axis.cross(up).normalized()
    up2 = side.cross(axis).normalized()

    def _ring(offset: float, r: float, segs: int = 18) -> list[Vector]:
        c = center + axis * offset
        return [c + (side * math.cos(2 * math.pi * i / segs) + up2 * math.sin(2 * math.pi * i / segs)) * r for i in range(segs)]

    r_back = _ring(-length * 0.5, radius)
    r_mid1 = _ring(-length * 0.18, radius)
    r_mid2 = _ring(length * 0.18, radius)
    r_front = _ring(length * 0.5, radius)
    # Alternate solid white hull ribs & glowing cyan habitat glass strips!
    segs = len(r_back)
    for ring_a, ring_b, is_window in ((r_back, r_mid1, False), (r_mid1, r_mid2, True), (r_mid2, r_front, False)):
        for i in range(segs):
            j = (i + 1) % segs
            mat = "MAT_SpaceCyan" if (is_window and i % 3 == 0) else "MAT_HullWhite"
            g.quad(ring_a[i], ring_a[j], ring_b[j], ring_b[i], mat)
    # End docking caps + glowing ring collar
    cap_f = _ring(length * 0.5 + 4.0, radius * 0.34)
    cap_b = _ring(-length * 0.5 - 4.0, radius * 0.34)
    for i in range(segs):
        j = (i + 1) % segs
        g.quad(r_front[i], r_front[j], cap_f[j], cap_f[i], "MAT_HullDark")
        g.quad(cap_b[i], cap_b[j], r_back[j], r_back[i], "MAT_HullDark")
    # Solar collector mirror petals fanning outward from back cap
    for k in range(3):
        a = 2.0 * math.pi * k / 3.0 + 0.4
        radial = side * math.cos(a) + up2 * math.sin(a)
        tan = (-side * math.sin(a) + up2 * math.cos(a)) * (radius * 0.28)
        p0 = center - axis * (length * 0.45) + radial * (radius * 1.15)
        p1 = center - axis * (length * 0.96) + radial * (radius * 2.15)
        g.quad(p0 - tan, p0 + tan, p1 + tan * 1.4, p1 - tan * 1.4, "MAT_Solar", [(0, 0), (1, 0), (1, 2), (0, 2)])


def _add_central_station_hub(g: pk.PbrGeo, center: Vector) -> None:
    """Monumental orbital control tower & rotating dock ring inside the track loop."""
    cx, cy, cz = center.x, center.y, center.z
    # Tall sleek spindle core
    g.revolve_z(
        [(16.0, -36.0), (18.0, -14.0), (10.5, 4.0), (14.5, 22.0), (9.0, 38.0), (3.8, 56.0), (0.9, 78.0)],
        16,
        "MAT_HullWhite",
        center=(cx, cy, cz),
        cap_bottom=True,
        cap_top=True,
        uv_scale=0.06,
    )
    # Glowing cyan reactor collar rings
    for rz, rr in ((-10.0, 19.2), (20.0, 16.0), (36.0, 10.6)):
        g.revolve_z([(rr, rz - 1.5), (rr + 0.8, rz), (rr, rz + 1.5)], 18, "MAT_SpaceCyan", center=(cx, cy, cz))
    # Huge equatorial docking torus ring (radius ~42m, well inside ~130m track!)
    ring_segs = 28
    r_major = 42.0
    ring_pts = [Vector((cx + math.cos(2 * math.pi * i / ring_segs) * r_major, cy + math.sin(2 * math.pi * i / ring_segs) * r_major, cz + 6.0)) for i in range(ring_segs)]
    g.tube(ring_pts, 4.2, 8, "MAT_HullDark", closed=True)
    accent_pts = [Vector((cx + math.cos(2 * math.pi * i / ring_segs) * (r_major + 4.3), cy + math.sin(2 * math.pi * i / ring_segs) * (r_major + 4.3), cz + 6.0)) for i in range(ring_segs)]
    g.tube(accent_pts, 0.72, 6, "MAT_SpaceCyan", closed=True)
    # 4 radial spoke trusses + massive solar panels
    for k in range(4):
        a = k * math.pi * 0.5
        dx, dy = math.cos(a), math.sin(a)
        g.tube([(cx + dx * 10.0, cy + dy * 10.0, cz + 6.0), (cx + dx * 41.0, cy + dy * 41.0, cz + 6.0)], 2.2, 6, "MAT_HullWhite")
        # Angled solar sails above ring spokes
        tx, ty = -dy, dx
        for side in (-1.0, 1.0):
            s0 = Vector((cx + dx * 20.0 + tx * side * 3.0, cy + dy * 20.0 + ty * side * 3.0, cz + 22.0))
            s1 = Vector((cx + dx * 52.0 + tx * side * 3.0, cy + dy * 52.0 + ty * side * 3.0, cz + 22.0))
            g.quad(s0, s1, s1 + Vector((tx * side * 12.0, ty * side * 12.0, 0.0)), s0 + Vector((tx * side * 12.0, ty * side * 12.0, 0.0)), "MAT_Solar", [(0, 0), (2, 0), (2, 1), (0, 1)])
    # Top beacon sphere
    g.sphere((cx, cy, cz + 79.0), 2.4, 2.4, 2.4, "MAT_SpaceAmber", segs=10, rings=6)


def _add_cruiser_ship(g: pk.PbrGeo, pos: Vector, yaw: float) -> None:
    """White-Base inspired heroic space carrier cruising past the orbital circuit."""
    ca, sa = math.cos(yaw), math.sin(yaw)

    def _p(lx: float, ly: float, lz: float) -> Vector:
        return pos + Vector((lx * ca - ly * sa, lx * sa + ly * ca, lz))

    # Central hull body
    g.beveled_box(_p(0, 0, 0), (8.0, 34.0, 6.2), "MAT_HullWhite", bevel=1.4, rot_z=yaw)
    # Forward red prow accent
    g.beveled_box(_p(0, -34, 1.5), (6.5, 8.0, 4.5), "MAT_SpaceCrimson", bevel=1.0, rot_z=yaw)
    # Elevated bridge tower
    g.beveled_box(_p(0, 12, 10.5), (5.5, 9.0, 6.5), "MAT_HullWhite", bevel=1.0, rot_z=yaw)
    g.beveled_box(_p(0, 4.0, 12.0), (5.0, 1.2, 2.0), "MAT_SpaceCyan", bevel=0.2, rot_z=yaw)
    # Twin side mobile-suit hangar pods ("legs")
    for sx in (-1.0, 1.0):
        g.beveled_box(_p(sx * 16.5, -10.0, -1.0), (6.2, 26.0, 5.8), "MAT_HullWhite", bevel=1.2, rot_z=yaw)
        g.beveled_box(_p(sx * 16.5, -36.5, -1.0), (4.8, 1.6, 4.2), "MAT_SpaceAmber", bevel=0.4, rot_z=yaw)
        # Wing strut connecting pod to hull
        g.beveled_box(_p(sx * 10.5, -4.0, 0.0), (6.5, 7.0, 2.4), "MAT_HullDark", bevel=0.4, rot_z=yaw)
        # Twin rear engine glow nozzles
        g.tube([_p(sx * 16.5, 16.0, -1.0), _p(sx * 16.5, 22.0, -1.0)], [4.4, 5.2], 10, "MAT_SpaceCyan")


def _add_start_arch(g: pk.PbrGeo, st: dict) -> None:
    hw = st["road_width"] * 0.5 + st["shoulder_width"] + 2.4
    rh = ft._flat_right(st)
    tf = ft._flat_tangent(st)
    p = st["pos_b"]
    rz = ft._face_dir(tf.x, tf.y)
    L = p - rh * hw
    R = p + rh * hw
    z_mid = 8.4
    half_h = 2.05
    th = 0.55

    for side in (-1.0, 1.0):
        base = p + rh * (side * hw)
        g.beveled_box(base + Vector((0, 0, 2.6)), (1.45, 1.65, 5.2), "MAT_HullDark", bevel=0.20, rot_z=rz)
        g.beveled_box(base + Vector((0, 0, 6.2)), (1.15, 1.25, 4.6), "MAT_HullWhite", bevel=0.16, rot_z=rz)
        g.beveled_box(base + Vector((0, 0, 11.4)), (1.55, 1.55, 0.45), "MAT_SpaceCyan", bevel=0.08, rot_z=rz)
        g.beveled_box(base + Vector((0, 0, 13.0)), (0.35, 0.35, 1.6), "MAT_HullWhite", bevel=0.05, rot_z=rz)
        g.sphere(base + Vector((0, 0, 14.8)), 0.48, 0.48, 0.48, "MAT_SpaceAmber", segs=8, rings=6)

    g.beveled_box(p + Vector((0, 0, z_mid)), (hw - 0.65, th * 0.9, half_h + 0.25), "MAT_HullDark", bevel=0.14, rot_z=rz)
    g.beveled_box(p + Vector((0, 0, z_mid + half_h + 0.35)), (hw - 0.4, th + 0.2, 0.22), "MAT_SpaceCyan", bevel=0.06, rot_z=rz)
    g.beveled_box(p + Vector((0, 0, z_mid - half_h - 0.30)), (hw - 0.4, th + 0.2, 0.18), "MAT_SpaceAmber", bevel=0.05, rot_z=rz)

    fit = [(0, 0), (1, 0), (1, 1), (0, 1)]
    fit_flip = [(1, 0), (0, 0), (0, 1), (1, 1)]
    g.quad(
        L + Vector((0, 0, z_mid - half_h)) + tf * th,
        R + Vector((0, 0, z_mid - half_h)) + tf * th,
        R + Vector((0, 0, z_mid + half_h)) + tf * th,
        L + Vector((0, 0, z_mid + half_h)) + tf * th,
        "MAT_Banner",
        fit_flip,
    )
    g.quad(
        R + Vector((0, 0, z_mid - half_h)) - tf * th,
        L + Vector((0, 0, z_mid - half_h)) - tf * th,
        L + Vector((0, 0, z_mid + half_h)) - tf * th,
        R + Vector((0, 0, z_mid + half_h)) - tf * th,
        "MAT_Banner",
        fit_flip,
    )

    # Glowing finish line checker strip flat on deck (0.042m above road)
    for col_i in range(10):
        d0 = -st["road_width"] * 0.5 + (st["road_width"] * col_i / 10.0)
        d1 = -st["road_width"] * 0.5 + (st["road_width"] * (col_i + 1) / 10.0)
        for row_i in range(2):
            f0 = (row_i - 1) * 1.15
            f1 = f0 + 1.15
            m = "MAT_LineWhite" if (col_i + row_i) % 2 == 0 else "MAT_SpaceCyan"
            g.quad(
                ft._pt(st, d0, 0.042) + st["tangent_b"] * f0,
                ft._pt(st, d1, 0.042) + st["tangent_b"] * f0,
                ft._pt(st, d1, 0.042) + st["tangent_b"] * f1,
                ft._pt(st, d0, 0.042) + st["tangent_b"] * f1,
                m,
            )


def _add_billboard(g: pk.PbrGeo, pos: Vector, rot_z: float) -> None:
    czr, szr = math.cos(rot_z), math.sin(rot_z)

    def _p(x, y, z):
        return pos + Vector((x * czr - y * szr, x * szr + y * czr, z))

    fit = [(0, 0), (1, 0), (1, 1), (0, 1)]
    for sx in (-4.8, 4.8):
        g.tube([_p(sx, 0, -4.5), _p(sx, 0, 9.6)], 0.36, 8, "MAT_HullDark")
        g.sphere(_p(sx, 0, 10.0), 0.45, 0.45, 0.45, "MAT_SpaceCyan", segs=8, rings=6)
    g.beveled_box(_p(0, 0, 6.6), (6.0, 0.45, 3.3), "MAT_HullWhite", bevel=0.14, rot_z=rot_z)
    g.quad(_p(-5.6, -0.50, 3.65), _p(5.6, -0.50, 3.65), _p(5.6, -0.50, 9.55), _p(-5.6, -0.50, 9.55), "MAT_Billboard", fit)
    g.quad(_p(5.6, 0.50, 3.65), _p(-5.6, 0.50, 3.65), _p(-5.6, 0.50, 9.55), _p(5.6, 0.50, 9.55), "MAT_Billboard", fit)


def _build_visual(trk: ft._Track, spec: dict, mats: dict, c_visual, plan: dict) -> None:
    g = pk.PbrGeo(default_box_uv=0.14)
    hw_s = spec["shoulder"]

    # 1. Floating high-tech orbital highway deck
    ft._add_strip(
        g,
        trk,
        lambda st: ft._pt(st, -st["road_width"] * 0.5, 0.0),
        lambda st: ft._pt(st, st["road_width"] * 0.5, 0.0),
        "MAT_Road_Space",
        u_scale=0.16,
        v_scale=0.16,
    )
    ft._add_strip(
        g,
        trk,
        lambda st: ft._pt(st, -0.14, 0.036),
        lambda st: ft._pt(st, 0.14, 0.036),
        "MAT_SpaceCyan",
        mat_fn=lambda i, _st: "MAT_SpaceCyan" if (i % 6) < 3 else "MAT_Road_Space",
    )

    for sd in (-1.0, 1.0):
        # Crisp white lane line inside edge
        ft._add_strip(
            g,
            trk,
            lambda st, s=sd: ft._pt(st, s * (st["road_width"] * 0.5 - 0.34), 0.035),
            lambda st, s=sd: ft._pt(st, s * (st["road_width"] * 0.5 - 0.08), 0.035),
            "MAT_LineWhite",
            flip=(sd < 0),
        )
        # Alternating cyan/amber high-tech rumble curbs
        ft._add_strip(
            g,
            trk,
            lambda st, s=sd: ft._pt(st, s * (st["road_width"] * 0.5), 0.075),
            lambda st, s=sd: ft._pt(st, s * (st["road_width"] * 0.5 + 0.62), 0.075),
            "MAT_SpaceCyan",
            mat_fn=lambda i, _st: "MAT_SpaceCyan" if (i % 4) < 2 else "MAT_LineWhite",
            flip=(sd < 0),
        )
        # Armored bulkhead shoulder
        ft._add_strip(
            g,
            trk,
            lambda st, s=sd: ft._pt(st, s * (st["road_width"] * 0.5 + 0.62), 0.02),
            lambda st, s=sd: ft._pt(st, s * (st["road_width"] * 0.5 + hw_s), 0.0),
            "MAT_Shoulder_Space",
            u_scale=0.18,
            v_scale=0.18,
            flip=(sd < 0),
        )
        # Thick sleek side hull fascia dropping down 2.6m into space (just outside wall)
        ft._add_strip(
            g,
            trk,
            lambda st, s=sd: ft._pt(st, s * (st["road_width"] * 0.5 + hw_s + 0.08), -2.6),
            lambda st, s=sd: ft._pt(st, s * (st["road_width"] * 0.5 + hw_s + 0.08), 0.04),
            "MAT_HullDark",
            u_scale=0.14,
            v_scale=0.14,
            flip=(sd > 0),
            ensure_up=False,
        )
        # Glowing cyan edge strip running continuously along the outer viaduct wall
        rail_d = lambda st, s=sd: s * (st["road_width"] * 0.5 + hw_s + 0.35)
        ft._add_strip(
            g,
            trk,
            lambda st, s=sd: ft._pt(st, s * (st["road_width"] * 0.5 + hw_s + 0.18), 0.92),
            lambda st, s=sd: ft._pt(st, s * (st["road_width"] * 0.5 + hw_s + 0.42), 1.08),
            "MAT_SpaceCyan" if sd > 0 else "MAT_SpaceAmber",
            flip=(sd < 0),
            ensure_up=False,
        )
        # Guard rail stanchions outside +-wall so zero corridor intrusion!
        for i in range(0, len(trk.stations), 4):
            st = trk.stations[i]
            base = ft._pt(st, rail_d(st, sd), -0.4)
            top = ft._pt(st, rail_d(st, sd), 1.25)
            g.tube([base, top], 0.16, 6, "MAT_HullWhite")

    # Viaduct underside soffit + glowing keel energy ribs
    ft._add_strip(
        g,
        trk,
        lambda st: ft._pt(st, -(st["road_width"] * 0.5 + hw_s), -2.6),
        lambda st: ft._pt(st, (st["road_width"] * 0.5 + hw_s), -2.6),
        "MAT_HullDark",
        flip=True,
        ensure_up=False,
    )
    for i in range(0, len(trk.stations), 12):
        st = trk.stations[i]
        p = st["pos_b"]
        g.sphere(p - Vector((0, 0, 3.6)), 2.2, 2.2, 0.9, "MAT_SpaceCyan", segs=8, rings=5)

    # 2. Iconic orbital checkpoint gate arches spanning high above the circuit
    for i in range(1, spec["checkpoints"] + 1):
        st = trk.at(trk.total * i / (spec["checkpoints"] + 1))
        rh = ft._flat_right(st)
        span = st["road_width"] * 0.5 + hw_s + 2.8
        pts = [st["pos_b"] + rh * (math.cos(math.pi * j / 14.0) * span) + Vector((0, 0, math.sin(math.pi * j / 14.0) * 12.2)) for j in range(15)]
        g.tube(pts, 0.85, 8, "MAT_HullWhite")
        inner_pts = [st["pos_b"] + rh * (math.cos(math.pi * j / 14.0) * (span - 0.95)) + Vector((0, 0, math.sin(math.pi * j / 14.0) * 11.1)) for j in range(15)]
        g.tube(inner_pts, 0.34, 6, "MAT_SpaceCyan" if i % 2 == 1 else "MAT_SpaceAmber")

    # 3. Trackside holographic GP billboards (strictly outside corridor!)
    for k, sd in ((1.8, 1.0), (6.1, -1.0), (9.4, 1.0)):
        st = trk.at_ctrl(k)
        rh = ft._flat_right(st)
        bp = st["pos_b"] + rh * (sd * (st["road_width"] * 0.5 + hw_s + 8.0))
        if _is_clear(trk, bp.x, bp.y, 2.6):
            _add_billboard(g, bp, ft._face_dir(-rh.x * sd, -rh.y * sd))

    # 4. Grand Orbital Vista: Sunlit Earth, Ringed Exoplanet, Central Hub, O'Neill Colonies, Cruiser & Asteroids!
    _add_earth_sphere(g, Vector((110.0, -210.0, -400.0)), 320.0)
    _add_gas_planet_with_ring(g, Vector((-430.0, 340.0, 155.0)), 84.0)
    _add_central_station_hub(g, Vector((0.0, 0.0, 26.0)))
    _add_colony_cylinder(g, Vector((-325.0, 185.0, 102.0)), 175.0, 26.0, 0.55)
    _add_colony_cylinder(g, Vector((345.0, -135.0, 92.0)), 155.0, 23.0, -0.72)
    _add_cruiser_ship(g, Vector((245.0, 195.0, 92.0)), 2.25)

    # Outer asteroid belt ring (dramatic space framing, far clear of the highway!)
    rng = random.Random(2027)
    for i in range(44):
        a = (2.0 * math.pi * i) / 44.0 + rng.uniform(-0.08, 0.08)
        r = rng.uniform(225.0, 365.0)
        z = rng.uniform(-18.0, 82.0)
        ax, ay = math.cos(a) * r, math.sin(a) * r
        if _is_clear(trk, ax, ay, 18.0):
            sr = rng.uniform(4.2, 14.0)
            g.sphere(
                (ax, ay, z),
                sr * rng.uniform(0.75, 1.35),
                sr * rng.uniform(0.75, 1.35),
                sr * rng.uniform(0.65, 1.15),
                "MAT_Asteroid",
                segs=7,
                rings=5,
            )

    _add_start_arch(g, trk.at(0.0))
    ft._add_boost_and_ramps(g, plan)
    g.to_object("Track_space_colony_Visual", mats, collection=c_visual, recalc_normals=False)


def build_space_colony(path: Path = TARGET_PATH) -> None:
    scene = gray.reset_scene()
    scene["display_name"] = SPACE_COLONY_SPEC["display"]
    scene.render.fps = FPS
    c_spline = gray.new_collection(scene, "TRACK_SPLINE")
    c_visual = gray.new_collection(scene, "TRACK_VISUAL")
    gray.new_collection(scene, "TRACK_INSTANCES")
    c_trig = gray.new_collection(scene, "TRACK_TRIGGERS")

    scale = ft._fit_scale(SPACE_COLONY_SPEC)
    curve_obj = ft._make_curve(c_spline, SPACE_COLONY_SPEC, scale)
    trk = ft._sample_track(curve_obj, SPACE_COLONY_SPEC)
    plan = ft.place_triggers(trk, SPACE_COLONY_SPEC, c_trig)
    mats = _make_space_materials()
    _build_visual(trk, SPACE_COLONY_SPEC, mats, c_visual, plan)
    gray.save_blend(path)
    print(f"[formal_space_track] saved Space Colony Orbital Ring -> {path}")


if __name__ == "__main__":
    build_space_colony()
