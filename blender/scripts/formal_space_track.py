#!/usr/bin/env python3
"""High-Precision Space Colony Orbital Ring (`space_colony.blend`) generator.

Architectural Gundam-inspired zero-G orbital highway:
  * Brushed dark titanium maglev deck w/ Albedo + Normal + Rough + Emissive maps
  * Beveled outer crash parapets, recessed slim LED channels & steel truss braces
  * Deep sculpted underside keel, cross-girder ribs & stabilizer thruster pods
  * Angular chamfered Orbital Gate checkpoint portals & F1/MS start catapult gantry
  * Craggy crater-displaced basalt asteroids textured w/ procedural rock PBR maps
  * Monumental sunlit Earth w/ city lights & Rayleigh halo, Saturn-like ringed gas
    giant (Cassini-division RGBA rings), 30-seg O'Neill colony cylinders w/ lit
    city habitat valleys, multi-tier Central Citadel & detailed White Base carrier.

Preserves all export_track.py / check-track-clearance.mjs contracts:
  * <= 64 draw-call primitives after join()
  * >= 8 distinct materials including MAT_BoostPad and MAT_Steel_Space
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
            normal="space_deck_normal.png",
            normal_strength=0.68,
            roughness_map="space_deck_rough.png",
            emission_map="space_deck_emissive.png",
            emission_strength=1.08,
            roughness=0.34,
            metallic=0.62,
            coat=0.35,
        ),
        "MAT_Shoulder_Space": pk.make_pbr_mat(
            "MAT_Shoulder_Space",
            albedo="space_hull_albedo.png",
            normal="space_hull_normal.png",
            normal_strength=0.65,
            roughness_map="space_hull_rough.png",
            roughness=0.38,
            metallic=0.44,
        ),
        "MAT_HullWhite": pk.make_pbr_mat(
            "MAT_HullWhite",
            albedo="space_hull_albedo.png",
            normal="space_hull_normal.png",
            normal_strength=0.52,
            roughness_map="space_hull_rough.png",
            roughness=0.34,
            metallic=0.38,
            coat=0.30,
        ),
        "MAT_HullDark": pk.make_pbr_mat(
            "MAT_HullDark",
            albedo="gundam_frame_albedo.png",
            normal="gundam_frame_normal.png",
            normal_strength=0.55,
            roughness=0.42,
            metallic=0.82,
        ),
        "MAT_SpaceCyan": pk.make_pbr_mat(
            "MAT_SpaceCyan",
            color=(0.12, 0.80, 1.0),
            emission=(0.10, 0.72, 1.0),
            emission_strength=1.45,
            roughness=0.14,
            coat=0.55,
        ),
        "MAT_SpaceAmber": pk.make_pbr_mat(
            "MAT_SpaceAmber",
            color=(1.0, 0.72, 0.14),
            emission=(1.0, 0.62, 0.10),
            emission_strength=1.35,
            roughness=0.18,
        ),
        "MAT_SpaceCrimson": pk.make_pbr_mat(
            "MAT_SpaceCrimson",
            color=(0.82, 0.14, 0.18),
            roughness=0.28,
            metallic=0.28,
            coat=0.45,
        ),
        "MAT_ColonyWindow": pk.make_pbr_mat(
            "MAT_ColonyWindow",
            albedo="space_colony_window_albedo.png",
            emission_map="space_colony_window_emissive.png",
            emission_strength=1.25,
            roughness=0.16,
            metallic=0.12,
            coat=0.72,
        ),
        "MAT_Solar": pk.make_pbr_mat(
            "MAT_Solar",
            albedo="space_solar_albedo.png",
            normal="space_solar_normal.png",
            normal_strength=0.60,
            roughness_map="space_solar_rough.png",
            roughness=0.18,
            metallic=0.80,
            coat=0.82,
            double_sided=True,
        ),
        "MAT_Earth": pk.make_pbr_mat(
            "MAT_Earth",
            albedo="space_earth_albedo.png",
            emission_map="space_earth_emissive.png",
            emission_strength=0.62,
            roughness=0.62,
            metallic=0.0,
        ),
        "MAT_EarthHalo": pk.make_pbr_mat(
            "MAT_EarthHalo",
            color=(0.24, 0.72, 1.0),
            emission=(0.20, 0.68, 1.0),
            emission_strength=1.20,
            roughness=0.5,
            alpha=0.16,
            double_sided=True,
        ),
        "MAT_GasPlanet": pk.make_pbr_mat(
            "MAT_GasPlanet",
            albedo="space_gas_planet_albedo.png",
            emission_map="space_gas_planet_albedo.png",
            emission_strength=0.38,
            roughness=0.65,
        ),
        "MAT_PlanetRing": pk.make_pbr_mat(
            "MAT_PlanetRing",
            albedo="space_planet_ring_albedo.png",
            emission_map="space_planet_ring_albedo.png",
            emission_strength=0.45,
            roughness=0.48,
            alpha=0.78,
            double_sided=True,
        ),
        "MAT_Asteroid": pk.make_pbr_mat(
            "MAT_Asteroid",
            albedo="space_asteroid_albedo.png",
            normal="space_asteroid_normal.png",
            normal_strength=1.15,
            roughness_map="space_asteroid_rough.png",
            roughness=0.92,
            metallic=0.08,
        ),
        "MAT_LineWhite": pk.make_pbr_mat("MAT_LineWhite", color=(0.94, 0.97, 1.0), roughness=0.42),
        "MAT_Steel": pk.make_pbr_mat(
            "MAT_Steel_Space",
            color=(0.74, 0.82, 0.92),
            roughness=0.28,
            metallic=0.80,
        ),
        "MAT_BoostPad": pk.make_boost_pad_mat(),
        "MAT_Ramp": pk.make_pbr_mat(
            "MAT_Ramp",
            color=(1.0, 0.70, 0.14),
            emission=(1.0, 0.60, 0.08),
            emission_strength=1.08,
            roughness=0.22,
            coat=0.45,
        ),
        "MAT_Banner": pk.make_pbr_mat(
            "MAT_StartBanner_Space",
            albedo="start_banner_space.png",
            emission_map="start_banner_space_emissive.png",
            emission_strength=1.35,
            roughness=0.30,
            double_sided=True,
        ),
        "MAT_Billboard": pk.make_pbr_mat(
            "MAT_BbSpace",
            albedo="billboard_space_colony.png",
            emission_map="billboard_space_colony_emissive.png",
            emission_strength=1.28,
            roughness=0.28,
            coat=0.35,
        ),
        "MAT_HangarWall": pk.make_pbr_mat(
            "MAT_HangarWall",
            albedo="space_hangar_wall_albedo.png",
            emission_map="space_hangar_wall_emissive.png",
            emission_strength=1.18,
            roughness=0.42,
            metallic=0.58,
            double_sided=False,
        ),
        "MAT_MechaBlue": pk.make_pbr_mat(
            "MAT_MechaBlue",
            color=(0.12, 0.30, 0.72),
            roughness=0.28,
            metallic=0.32,
            coat=0.48,
        ),
    }


# ---------------------------------------------------------------------------
# High-Detail Celestial Bodies & Craggy Displaced Asteroids
# ---------------------------------------------------------------------------


def _add_uv_sphere(g: pk.PbrGeo, center: Vector, radius: float, mat: str, segs: int = 44, rings: int = 26) -> None:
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
            g.face((a, d, c, b), mat, [uva, uvd, uvc, uvb])


def _add_gas_planet_with_ring(g: pk.PbrGeo, center: Vector, radius: float) -> None:
    _add_uv_sphere(g, center, radius, "MAT_GasPlanet", segs=44, rings=26)

    # Radially UV-mapped Cassini-division Saturn ring disk!
    r_in = radius * 1.38
    r_out = radius * 2.38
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

    rsegs = 56
    for i in range(rsegs):
        a0 = 2.0 * math.pi * i / rsegs
        a1 = 2.0 * math.pi * (i + 1) / rsegs
        p0 = _tilt(math.cos(a0) * r_in, math.sin(a0) * r_in, 0.0)
        p1 = _tilt(math.cos(a0) * r_out, math.sin(a0) * r_out, 0.0)
        p2 = _tilt(math.cos(a1) * r_out, math.sin(a1) * r_out, 0.0)
        p3 = _tilt(math.cos(a1) * r_in, math.sin(a1) * r_in, 0.0)
        g.quad(p0, p1, p2, p3, "MAT_PlanetRing", [(0.0, 0.2), (1.0, 0.2), (1.0, 0.8), (0.0, 0.8)])


def _add_craggy_asteroid(g: pk.PbrGeo, center: Vector, rx: float, ry: float, rz: float, seed: int) -> None:
    """Irregular faceted cratered basalt asteroid (subdivided sphere w/ 3D ridged displacement)."""
    rng = random.Random(seed)
    craters = []
    for _ in range(rng.randint(3, 6)):
        d = Vector((rng.uniform(-1, 1), rng.uniform(-1, 1), rng.uniform(-1, 1))).normalized()
        craters.append((d, rng.uniform(0.32, 0.62), rng.uniform(0.10, 0.24)))
    ph1, ph2, ph3 = rng.uniform(0, 6.28), rng.uniform(0, 6.28), rng.uniform(0, 6.28)
    segs, rings = 14, 9
    grid = []
    for r in range(rings + 1):
        v = r / rings
        phi = math.pi * v
        row = []
        for s in range(segs + 1):
            u = s / segs
            th = 2.0 * math.pi * u
            n = Vector((math.sin(phi) * math.cos(th), math.sin(phi) * math.sin(th), math.cos(phi)))
            # Multi-frequency asymmetric ridge noise
            disp = (
                1.0
                + 0.16 * math.sin(n.x * 3.1 + ph1) * math.cos(n.y * 2.8 + ph2)
                + 0.11 * math.cos(n.z * 4.4 - n.x * 3.3 + ph3)
                + 0.06 * math.sin((n.x + n.y - n.z) * 6.5 + ph1)
            )
            # Stamp sharp concave crater bowls + subtle rim ridges
            for cd, crad, cdepth in craters:
                ang = math.acos(max(-1.0, min(1.0, n.dot(cd))))
                if ang < crad:
                    t = ang / crad
                    disp -= cdepth * (1.0 - t * t)
                elif ang < crad * 1.25:
                    t = (ang - crad) / (crad * 0.25)
                    disp += cdepth * 0.28 * (1.0 - t)
            pt = center + Vector((n.x * rx * disp, n.y * ry * disp, n.z * rz * disp))
            row.append((g.vert(pt), (u * 2.0, v * 2.0)))
        grid.append(row)
    for r in range(rings):
        for s in range(segs):
            a, uva = grid[r][s]
            b, uvb = grid[r][s + 1]
            c, uvc = grid[r + 1][s + 1]
            d, uvd = grid[r + 1][s]
            g.face((a, d, c, b), "MAT_Asteroid", [uva, uvd, uvc, uvb])


# ---------------------------------------------------------------------------
# High-Precision Space Architecture: O'Neill Colonies, Citadel, White Base
# ---------------------------------------------------------------------------


def _add_colony_cylinder(g: pk.PbrGeo, center: Vector, length: float, radius: float, yaw: float) -> None:
    """Detailed 30-seg Side-07 O'Neill habitat cylinder w/ alternating land-window valleys."""
    ca, sa = math.cos(yaw), math.sin(yaw)
    axis = Vector((ca, sa, 0.12)).normalized()
    up = Vector((0.0, 0.0, 1.0))
    side = axis.cross(up).normalized()
    up2 = side.cross(axis).normalized()
    segs = 30

    def _ring(offset: float, r: float) -> list[Vector]:
        c = center + axis * offset
        return [c + (side * math.cos(2 * math.pi * i / segs) + up2 * math.sin(2 * math.pi * i / segs)) * r for i in range(segs)]

    slices = [
        (-length * 0.50, radius * 0.96, False),
        (-length * 0.44, radius * 1.04, False),  # structural end ring
        (-length * 0.36, radius, True),
        (-length * 0.02, radius, False),
        (length * 0.02, radius * 1.05, False),   # mid stabilizer rib
        (length * 0.06, radius, True),
        (length * 0.38, radius, False),
        (length * 0.44, radius * 1.04, False),   # front structural end ring
        (length * 0.50, radius * 0.96, False),
    ]
    rings = [_ring(off, r) for off, r, _ in slices]
    for k in range(len(slices) - 1):
        is_hab = slices[k][2]
        ra, rb = rings[k], rings[k + 1]
        for i in range(segs):
            j = (i + 1) % segs
            # 3 huge glass habitat valleys alternating with 3 solid armored hull bands!
            sector = (i // 5) % 2 == 0
            if is_hab and sector:
                u0, u1 = (i % 5) / 5.0 * 2.0, ((i % 5) + 1) / 5.0 * 2.0
                g.quad(ra[i], ra[j], rb[j], rb[i], "MAT_ColonyWindow", [(u0, 0.0), (u1, 0.0), (u1, 1.5), (u0, 1.5)])
            else:
                mat = "MAT_HullDark" if slices[k][1] > radius * 1.02 else "MAT_HullWhite"
                g.quad(ra[i], ra[j], rb[j], rb[i], mat)

    # Rotating docking hub ring collars at front & rear caps + beacon antenna
    for sign in (-1.0, 1.0):
        base_r = rings[-1] if sign > 0 else rings[0]
        mid_r = _ring(sign * (length * 0.50 + 10.0), radius * 0.42)
        tip_r = _ring(sign * (length * 0.50 + 18.0), radius * 0.22)
        for i in range(segs):
            j = (i + 1) % segs
            if sign > 0:
                g.quad(base_r[i], base_r[j], mid_r[j], mid_r[i], "MAT_HullDark")
                g.quad(mid_r[i], mid_r[j], tip_r[j], tip_r[i], "MAT_HullWhite")
            else:
                g.quad(mid_r[i], mid_r[j], base_r[j], base_r[i], "MAT_HullDark")
                g.quad(tip_r[i], tip_r[j], mid_r[j], mid_r[i], "MAT_HullWhite")
        g.tube([center + axis * (sign * (length * 0.5 + 16.0)), center + axis * (sign * (length * 0.5 + 34.0))], [1.4, 0.4], 8, "MAT_HullWhite")
        g.sphere(center + axis * (sign * (length * 0.5 + 35.0)), 1.9, 1.9, 1.9, "MAT_SpaceCyan" if sign > 0 else "MAT_SpaceAmber", segs=8, rings=6)

    # 3 giant hinged solar collector mirror petals with dark steel back-trusses!
    for k in range(3):
        a = 2.0 * math.pi * k / 3.0 + 0.35
        radial = side * math.cos(a) + up2 * math.sin(a)
        tan = (-side * math.sin(a) + up2 * math.cos(a)) * (radius * 0.30)
        p0 = center - axis * (length * 0.46) + radial * (radius * 1.12)
        p1 = center - axis * (length * 1.04) + radial * (radius * 2.25)
        g.quad(p0 - tan, p0 + tan, p1 + tan * 1.45, p1 - tan * 1.45, "MAT_Solar", [(0, 0), (2, 0), (2, 3), (0, 3)])
        g.tube([p0, p1], [1.4, 0.9], 6, "MAT_HullDark")
        g.tube([center - axis * (length * 0.48), p0], 1.6, 6, "MAT_HullDark")


def _add_central_station_hub(g: pk.PbrGeo, center: Vector) -> None:
    """Multi-tiered orbital citadel spire & counter-offset truss docking rings."""
    cx, cy, cz = center.x, center.y, center.z
    g.revolve_z(
        [
            (18.0, -48.0),
            (22.0, -24.0),
            (14.5, -8.0),
            (18.5, 4.0),
            (12.0, 14.0),
            (16.5, 24.0),
            (10.0, 38.0),
            (12.5, 46.0),
            (6.2, 56.0),
            (2.8, 72.0),
            (0.9, 92.0),
        ],
        24,
        "MAT_HullWhite",
        center=(cx, cy, cz),
        cap_bottom=True,
        cap_top=True,
        uv_scale=0.055,
    )
    # Glowing habitat window bands + structural armor rings
    for rz, rr, mat in (
        (-22.0, 22.8, "MAT_ColonyWindow"),
        (4.0, 19.2, "MAT_SpaceCyan"),
        (24.0, 17.2, "MAT_ColonyWindow"),
        (46.0, 13.0, "MAT_SpaceCyan"),
    ):
        g.revolve_z([(rr, rz - 2.2), (rr + 0.7, rz), (rr, rz + 2.2)], 24, mat, center=(cx, cy, cz))
    # Dual offset docking rings (primary r=44m, secondary upper r=28m!)
    for r_major, rz, tube_r in ((44.0, 6.0, 4.4), (29.0, 30.0, 2.6)):
        segs = 32
        ring_pts = [Vector((cx + math.cos(2 * math.pi * i / segs) * r_major, cy + math.sin(2 * math.pi * i / segs) * r_major, cz + rz)) for i in range(segs)]
        g.tube(ring_pts, tube_r, 8, "MAT_HullDark", closed=True)
        accent = [Vector((cx + math.cos(2 * math.pi * i / segs) * (r_major + tube_r + 0.1), cy + math.sin(2 * math.pi * i / segs) * (r_major + tube_r + 0.1), cz + rz)) for i in range(segs)]
        g.tube(accent, 0.52, 6, "MAT_SpaceCyan", closed=True)
    # 4 radial truss bridges + framed solar sail wings
    for k in range(4):
        a = k * math.pi * 0.5
        dx, dy = math.cos(a), math.sin(a)
        tx, ty = -dy, dx
        g.tube([(cx + dx * 12.0, cy + dy * 12.0, cz + 6.0), (cx + dx * 43.0, cy + dy * 43.0, cz + 6.0)], 2.0, 6, "MAT_HullWhite")
        g.tube([(cx + dx * 12.0, cy + dy * 12.0, cz + 30.0), (cx + dx * 28.0, cy + dy * 28.0, cz + 30.0)], 1.2, 6, "MAT_HullDark")
        for sd in (-1.0, 1.0):
            s0 = Vector((cx + dx * 20.0 + tx * sd * 3.5, cy + dy * 20.0 + ty * sd * 3.5, cz + 20.0))
            s1 = Vector((cx + dx * 56.0 + tx * sd * 3.5, cy + dy * 56.0 + ty * sd * 3.5, cz + 20.0))
            off_w = Vector((tx * sd * 13.0, ty * sd * 13.0, 0.0))
            g.quad(s0, s1, s1 + off_w, s0 + off_w, "MAT_Solar", [(0, 0), (2, 0), (2, 1), (0, 1)])
            g.tube([s0 + off_w * 0.5, s1 + off_w * 0.5], 0.55, 6, "MAT_HullDark")
    g.sphere((cx, cy, cz + 93.0), 2.4, 2.4, 2.4, "MAT_SpaceAmber", segs=10, rings=6)


def _add_cruiser_ship(g: pk.PbrGeo, pos: Vector, yaw: float) -> None:
    """High-detail White-Base assault carrier with MS catapult bays & vernier pods."""
    ca, sa = math.cos(yaw), math.sin(yaw)

    def _p(lx: float, ly: float, lz: float) -> Vector:
        return pos + Vector((lx * ca - ly * sa, lx * sa + ly * ca, lz))

    # Central sculpted fuselage + armored dorsal keel
    g.beveled_box(_p(0, 0, 0), (8.2, 36.0, 6.2), "MAT_HullWhite", bevel=1.4, rot_z=yaw)
    g.beveled_box(_p(0, -10.0, 7.2), (5.2, 16.0, 2.2), "MAT_HullDark", bevel=0.5, rot_z=yaw)
    g.beveled_box(_p(0, -37.0, 1.0), (6.4, 9.0, 4.6), "MAT_SpaceCrimson", bevel=1.1, rot_z=yaw)
    # Iconic elevated bridge superstructure + dual comms masts + cyan visor band
    g.beveled_box(_p(0, 12.0, 11.2), (5.8, 9.5, 6.8), "MAT_HullWhite", bevel=1.0, rot_z=yaw)
    g.beveled_box(_p(0, 3.0, 12.8), (5.2, 1.2, 1.8), "MAT_SpaceCyan", bevel=0.2, rot_z=yaw)
    for sx in (-3.2, 3.2):
        g.tube([_p(sx, 14.0, 18.0), _p(sx, 15.5, 29.0)], [0.55, 0.22], 6, "MAT_HullWhite")
    # Twin dorsal turret domes
    for ty in (-18.0, -4.0):
        g.sphere(_p(0, ty, 9.8), 2.4, 2.4, 1.6, "MAT_HullWhite", segs=10, rings=6)
        g.tube([_p(-0.8, ty - 1.5, 10.2), _p(-0.8, ty - 7.5, 10.8)], 0.35, 6, "MAT_HullDark")
        g.tube([_p(0.8, ty - 1.5, 10.2), _p(0.8, ty - 7.5, 10.8)], 0.35, 6, "MAT_HullDark")
    # Flank mobile-suit launch hangar pods ("legs") w/ recessed glowing bays & twin nozzles
    for sx in (-1.0, 1.0):
        g.beveled_box(_p(sx * 17.2, -10.0, -1.0), (6.4, 28.0, 6.0), "MAT_HullWhite", bevel=1.2, rot_z=yaw)
        g.beveled_box(_p(sx * 17.2, -37.2, -1.0), (4.6, 1.8, 4.0), "MAT_HullDark", bevel=0.3, rot_z=yaw)
        g.beveled_box(_p(sx * 17.2, -38.4, -1.0), (3.6, 0.8, 2.8), "MAT_SpaceAmber", bevel=0.2, rot_z=yaw)
        # Wing girder strut + ventral stabilizer fin
        g.beveled_box(_p(sx * 10.8, -4.0, 0.0), (7.0, 8.2, 2.6), "MAT_HullDark", bevel=0.4, rot_z=yaw)
        g.beveled_box(_p(sx * 24.5, 4.0, -2.0), (3.8, 12.0, 0.8), "MAT_HullWhite", bevel=0.2, rot_z=yaw)
        # Recessed concentric main thruster engine bells
        g.tube([_p(sx * 17.2, 16.5, -1.0), _p(sx * 17.2, 23.0, -1.0)], [4.6, 5.6], 14, "MAT_HullDark")
        g.tube([_p(sx * 17.2, 18.0, -1.0), _p(sx * 17.2, 21.8, -1.0)], [3.2, 3.8], 14, "MAT_SpaceCyan")


# ---------------------------------------------------------------------------
# Architectural Checkpoint Gate Portals, Start Catapult Gantry & Billboards
# ---------------------------------------------------------------------------


def _add_checkpoint_portal(g: pk.PbrGeo, st: dict, idx: int, hw_s: float) -> None:
    """Chamfered multi-part sci-fi Orbital Gate gantry (NO thin garden-hose tubes!)."""
    rh = ft._flat_right(st)
    tf = ft._flat_tangent(st)
    rz = ft._face_dir(tf.x, tf.y)
    span = st["road_width"] * 0.5 + hw_s + 2.4
    p = st["pos_b"]
    accent = "MAT_SpaceCyan" if idx % 2 == 1 else "MAT_SpaceAmber"

    for side in (-1.0, 1.0):
        base = p + rh * (side * span)
        # Heavy stepped armored pylon tower outside corridor
        g.beveled_box(base + Vector((0, 0, 1.6)), (1.45, 1.75, 3.6), "MAT_HullDark", bevel=0.20, rot_z=rz)
        g.beveled_box(base + Vector((0, 0, 6.4)), (1.05, 1.25, 4.4), "MAT_HullWhite", bevel=0.14, rot_z=rz)
        g.beveled_box(base + Vector((0, 0, 10.6)), (1.35, 1.55, 0.9), "MAT_HullDark", bevel=0.14, rot_z=rz)
        # Recessed vertical glowing telemetry strip facing oncoming racers
        g.beveled_box(base + Vector((0, 0, 6.4)) - tf * 1.28, (0.28, 0.14, 3.8), accent, bevel=0.04, rot_z=rz)
        g.beveled_box(base + Vector((0, 0, 6.4)) + tf * 1.28, (0.28, 0.14, 3.8), accent, bevel=0.04, rot_z=rz)
        # Rooftop comms mast + strobe
        g.tube([base + Vector((0, 0, 11.4)), base + Vector((0, 0, 14.2))], [0.28, 0.12], 6, "MAT_HullWhite")
        g.sphere(base + Vector((0, 0, 14.5)), 0.36, 0.36, 0.36, accent, segs=8, rings=6)

    # Overhead heavy chamfered gantry beam + recessed dual glowing guide bars
    g.beveled_box(p + Vector((0, 0, 10.8)), (span - 0.8, 0.95, 0.88), "MAT_HullDark", bevel=0.16, rot_z=rz)
    g.beveled_box(p + Vector((0, 0, 11.55)), (span - 1.2, 0.72, 0.28), "MAT_HullWhite", bevel=0.08, rot_z=rz)
    g.beveled_box(p + Vector((0, 0, 9.95)), (span - 2.2, 0.35, 0.18), accent, bevel=0.04, rot_z=rz)
    for k in (-3, -1, 1, 3):
        off = rh * (k * 2.2)
        g.beveled_box(p + off + Vector((0, 0, 10.8)) - tf * 0.96, (0.72, 0.10, 0.42), accent, bevel=0.02, rot_z=rz)
        g.beveled_box(p + off + Vector((0, 0, 10.8)) + tf * 0.96, (0.72, 0.10, 0.42), accent, bevel=0.02, rot_z=rz)


def _add_start_arch(g: pk.PbrGeo, st: dict) -> None:
    # Flush-mount cleanly inside Tunnel 1 Launch Catapult Bay (zero exterior poking!).
    hw = st["road_width"] * 0.5 + st["shoulder_width"] + 1.55
    rh = ft._flat_right(st)
    tf = ft._flat_tangent(st)
    p = st["pos_b"]
    rz = ft._face_dir(tf.x, tf.y)
    L = p - rh * hw
    R = p + rh * hw
    z_mid = 8.4
    half_h = 1.95
    th = 0.56

    for side in (-1.0, 1.0):
        base = p + rh * (side * hw)
        g.beveled_box(base + Vector((0, 0, 2.4)), (0.65, 1.45, 5.4), "MAT_HullDark", bevel=0.14, rot_z=rz)
        g.beveled_box(base + Vector((0, 0, 6.8)), (0.58, 1.25, 4.0), "MAT_HullWhite", bevel=0.12, rot_z=rz)
        g.beveled_box(base + Vector((0, 0, 10.6)), (0.68, 1.45, 0.42), "MAT_SpaceCyan", bevel=0.06, rot_z=rz)

    g.beveled_box(p + Vector((0, 0, z_mid)), (hw - 0.55, th * 0.92, half_h + 0.30), "MAT_HullDark", bevel=0.16, rot_z=rz)
    g.beveled_box(p + Vector((0, 0, z_mid + half_h + 0.42)), (hw - 0.3, th + 0.25, 0.26), "MAT_SpaceCyan", bevel=0.06, rot_z=rz)
    g.beveled_box(p + Vector((0, 0, z_mid - half_h - 0.34)), (hw - 0.3, th + 0.25, 0.20), "MAT_SpaceAmber", bevel=0.05, rot_z=rz)

    # Suspended MS catapult 5-light start bay under gantry!
    for k in range(-2, 3):
        lp = p + rh * (k * 1.4) + Vector((0, 0, z_mid - half_h - 0.85))
        g.beveled_box(lp, (0.42, 0.45, 0.32), "MAT_HullDark", bevel=0.05, rot_z=rz)
        g.sphere(lp - tf * 0.46, 0.22, 0.14, 0.22, "MAT_SpaceCyan" if k % 2 == 0 else "MAT_SpaceAmber", segs=8, rings=6)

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

    # Crisp launch bay checker strip flat on deck (0.042m above road)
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
        g.tube([_p(sx, 0, -4.5), _p(sx, 0, 9.8)], 0.38, 8, "MAT_HullDark")
        g.sphere(_p(sx, 0, 10.2), 0.42, 0.42, 0.42, "MAT_SpaceCyan", segs=8, rings=6)
    g.beveled_box(_p(0, 0, 6.6), (6.1, 0.52, 3.4), "MAT_HullDark", bevel=0.14, rot_z=rot_z)
    g.beveled_box(_p(0, 0, 6.6), (6.2, 0.28, 3.5), "MAT_HullWhite", bevel=0.10, rot_z=rot_z)
    g.quad(_p(-5.6, -0.56, 3.65), _p(5.6, -0.56, 3.65), _p(5.6, -0.56, 9.55), _p(-5.6, -0.56, 9.55), "MAT_Billboard", fit)
    g.quad(_p(5.6, 0.56, 3.65), _p(-5.6, 0.56, 3.65), _p(-5.6, 0.56, 9.55), _p(5.6, 0.56, 9.55), "MAT_Billboard", fit)


# ---------------------------------------------------------------------------
# Enclosed Catapult Hangar Tunnels & Trackside Mecha Infrastructure
# ---------------------------------------------------------------------------


def _station_arc_in_range(i: int, n: int, s_start: int, s_end: int) -> bool:
    if s_start <= s_end:
        return s_start <= i <= s_end
    return i >= s_start or i <= s_end


def _add_hangar_tunnel_segment(
    g: pk.PbrGeo,
    trk: ft._Track,
    hw_s: float,
    idx_start: int,
    idx_end: int,
    accent: str,
) -> None:
    """Enclosed armored catapult hangar bay with tall camera-safe ceiling (14.5m)."""
    n = len(trk.stations)
    indices = []
    cur = idx_start % n
    end_mod = idx_end % n
    while True:
        indices.append(cur)
        if cur == end_mod:
            break
        cur = (cur + 1) % n
        if len(indices) > n:
            break

    w_pad = hw_s + 2.35
    h_shoulder = 6.4
    h_roof = 14.4
    h_outer = 16.0
    r_top_frac = 0.78

    def _wall_pts(st: dict, sd: float):
        hw = st["road_width"] * 0.5 + w_pad
        p0 = ft._pt(st, sd * hw, -0.4)
        p1 = ft._pt(st, sd * (hw + 1.25), h_shoulder)
        p2 = ft._pt(st, sd * (hw * r_top_frac), h_roof)
        p0o = ft._pt(st, sd * (hw + 2.1), -0.9)
        p1o = ft._pt(st, sd * (hw + 3.25), h_shoulder + 0.7)
        p2o = ft._pt(st, sd * (hw * r_top_frac + 1.6), h_outer)
        return p0, p1, p2, p0o, p1o, p2o

    for k in range(len(indices) - 1):
        sa = trk.stations[indices[k]]
        sb = trk.stations[indices[k + 1]]
        u0 = (k % 8) / 8.0 * 2.0
        u1 = ((k % 8) + 1) / 8.0 * 2.0
        la0, la1, la2, lao0, lao1, lao2 = _wall_pts(sa, -1.0)
        ra0, ra1, ra2, rao0, rao1, rao2 = _wall_pts(sa, 1.0)
        lb0, lb1, lb2, lbo0, lbo1, lbo2 = _wall_pts(sb, -1.0)
        rb0, rb1, rb2, rbo0, rbo1, rbo2 = _wall_pts(sb, 1.0)

        # Interior illuminated hangar walls & dark armored ceiling shell (continuous UV floor->ceiling, facing INWARD!)
        uv_l_low = [(u0, 0.0), (u1, 0.0), (u1, 0.55), (u0, 0.55)]
        uv_l_hi = [(u0, 0.55), (u1, 0.55), (u1, 1.0), (u0, 1.0)]
        uv_r_low = [(u0, 0.0), (u1, 0.0), (u1, 0.55), (u0, 0.55)]
        uv_r_hi = [(u0, 0.55), (u1, 0.55), (u1, 1.0), (u0, 1.0)]
        g.quad(la0, lb0, lb1, la1, "MAT_HangarWall", uv_l_low)
        g.quad(la1, lb1, lb2, la2, "MAT_HangarWall", uv_l_hi)
        g.quad(rb0, ra0, ra1, rb1, "MAT_HangarWall", uv_r_low)
        g.quad(rb1, ra1, ra2, rb2, "MAT_HangarWall", uv_r_hi)
        g.quad(la2, lb2, rb2, ra2, "MAT_HullDark")

        # Solid thick outer carapace hull (both sides face OUTWARD — zero interior bleed!)
        g.quad(lao0, lao1, lbo1, lbo0, "MAT_HullWhite")
        g.quad(lao1, lao2, lbo2, lbo1, "MAT_HullDark")
        g.quad(rao0, rbo0, rbo1, rao1, "MAT_HullWhite")
        g.quad(rao1, rbo1, rbo2, rao2, "MAT_HullDark")
        g.quad(rao2, rbo2, lbo2, lao2, "MAT_HullWhite")
        # Close outer-to-inner fascia rim at entry/exit portals!
        if k == 0:
            g.quad(la0, la1, lao1, lao0, "MAT_HullDark")
            g.quad(la1, la2, lao2, lao1, "MAT_HullDark")
            g.quad(ra0, rao0, rao1, ra1, "MAT_HullDark")
            g.quad(ra1, rao1, rao2, ra2, "MAT_HullDark")
            g.quad(la2, lao2, rao2, ra2, "MAT_HullDark")
        if k == len(indices) - 2:
            g.quad(lbo0, lbo1, lb1, lb0, "MAT_HullDark")
            g.quad(lbo1, lbo2, lb2, lb1, "MAT_HullDark")
            g.quad(rb0, rb1, rbo1, rbo0, "MAT_HullDark")
            g.quad(rb1, rb2, rbo2, rbo1, "MAT_HullDark")
            g.quad(rb2, rbo2, lbo2, lb2, "MAT_HullDark")

        # Overhead recessed twin launch light strips along ceiling!
        if k % 2 == 0:
            ca0 = ft._pt(sa, -3.2, h_roof - 0.14)
            ca1 = ft._pt(sa, 3.2, h_roof - 0.14)
            cb0 = ft._pt(sb, -3.2, h_roof - 0.14)
            cb1 = ft._pt(sb, 3.2, h_roof - 0.14)
            g.quad(ca0, cb0, cb1, ca1, accent)

        # Periodic heavy steel arch rib frames + blast door entry/exit collars
        is_portal = k == 0 or k == len(indices) - 2
        if is_portal or k % 5 == 0:
            rz = ft._face_dir(sa["tangent_b"].x, sa["tangent_b"].y)
            p_rib = sa["pos_b"]
            rib_mat = "MAT_SpaceAmber" if is_portal else "MAT_HullDark"
            hw = sa["road_width"] * 0.5 + w_pad
            for sd in (-1.0, 1.0):
                g.beveled_box(
                    ft._pt(sa, sd * (hw + 0.15), h_shoulder * 0.5),
                    (0.55, 0.65 if is_portal else 0.36, h_shoulder * 0.5),
                    rib_mat if not is_portal else "MAT_HullDark",
                    bevel=0.10,
                    rot_z=rz,
                )
            g.beveled_box(
                p_rib + Vector((0, 0, h_roof - 0.18)),
                (hw * r_top_frac + 0.8, 0.85 if is_portal else 0.42, 0.58 if is_portal else 0.38),
                rib_mat,
                bevel=0.12,
                rot_z=rz,
            )


def _add_mecha_docking_cradle(g: pk.PbrGeo, pos: Vector, yaw: float, with_ms: bool = True) -> None:
    """Open trackside mobile-suit service deck with optional towering parked Gundam silhouette."""
    ca, sa = math.cos(yaw), math.sin(yaw)

    def _p(x: float, y: float, z: float) -> Vector:
        return pos + Vector((x * ca - y * sa, x * sa + y * ca, z))

    # Armored cantilevered service platform + warning apron strip
    g.beveled_box(_p(0, 0, -1.6), (7.6, 10.5, 1.6), "MAT_HullDark", bevel=0.35, rot_z=yaw)
    g.beveled_box(_p(0, 0, 0.22), (6.9, 9.8, 0.26), "MAT_HullWhite", bevel=0.18, rot_z=yaw)
    g.beveled_box(_p(0, -9.2, 0.45), (6.5, 0.42, 0.18), "MAT_SpaceAmber", bevel=0.05, rot_z=yaw)

    # Rear steel scaffolding service gantry tower + maintenance catwalks
    for sx in (-5.4, 5.4):
        g.beveled_box(_p(sx, 5.8, 12.2), (0.95, 1.15, 12.4), "MAT_HullDark", bevel=0.16, rot_z=yaw)
        g.beveled_box(_p(sx, 2.4, 15.6), (0.65, 3.6, 0.45), "MAT_HullWhite", bevel=0.08, rot_z=yaw)
        g.sphere(_p(sx, 5.8, 25.0), 0.55, 0.55, 0.55, "MAT_SpaceCyan", segs=8, rings=6)
    for hz in (6.5, 13.0, 19.5):
        g.beveled_box(_p(0, 5.8, hz), (5.8, 0.85, 0.42), "MAT_HullDark", bevel=0.08, rot_z=yaw)
    # Articulated side maintenance crane arms
    g.tube([_p(-5.2, 2.2, 11.2), _p(-3.4, -2.5, 13.8)], [0.42, 0.28], 6, "MAT_SpaceAmber")
    g.tube([_p(5.2, 2.2, 11.2), _p(3.4, -2.5, 13.8)], [0.42, 0.28], 6, "MAT_SpaceAmber")

    if not with_ms:
        return

    # Colossal parked RX-style Gundam Mobile Suit silhouette (18m scale!) standing in cradle
    for sx in (-1.9, 1.9):
        g.beveled_box(_p(sx, -0.4, 1.1), (1.15, 2.0, 0.85), "MAT_SpaceCrimson", bevel=0.18, rot_z=yaw)
        g.beveled_box(_p(sx, 0.0, 5.8), (1.25, 1.45, 4.1), "MAT_HullWhite", bevel=0.22, rot_z=yaw)
        g.beveled_box(_p(sx, 0.0, 11.0), (1.05, 1.25, 2.1), "MAT_HullWhite", bevel=0.18, rot_z=yaw)
    # Waist + armored skirts
    g.beveled_box(_p(0, 0.0, 13.4), (2.7, 1.75, 1.2), "MAT_HullWhite", bevel=0.22, rot_z=yaw)
    g.beveled_box(_p(0, -1.65, 13.4), (0.65, 0.45, 1.15), "MAT_SpaceAmber", bevel=0.08, rot_z=yaw)
    # Iconic Blue Armored Core Chest + twin yellow vents
    g.beveled_box(_p(0, 0.0, 16.5), (3.1, 2.15, 2.25), "MAT_MechaBlue", bevel=0.28, rot_z=yaw)
    for sx in (-1.5, 1.5):
        g.beveled_box(_p(sx, -2.05, 16.9), (0.72, 0.35, 0.65), "MAT_SpaceAmber", bevel=0.06, rot_z=yaw)
        # Broad white shoulder pauldrons + arms
        g.beveled_box(_p(sx * 2.55, 0.0, 17.6), (1.45, 1.65, 1.35), "MAT_HullWhite", bevel=0.20, rot_z=yaw)
        g.beveled_box(_p(sx * 2.85, -0.35, 13.8), (0.85, 1.05, 2.85), "MAT_HullWhite", bevel=0.16, rot_z=yaw)
    # Backpack & twin beam saber hilts
    g.beveled_box(_p(0, 2.6, 16.8), (2.1, 0.95, 1.9), "MAT_HullDark", bevel=0.18, rot_z=yaw)
    for sx in (-1.4, 1.4):
        g.tube([_p(sx, 2.6, 18.6), _p(sx * 1.15, 3.0, 21.6)], [0.22, 0.16], 6, "MAT_HullWhite")
    # Helmet + glowing cyan visor + golden V-fin!
    g.beveled_box(_p(0, -0.1, 20.1), (1.28, 1.32, 1.25), "MAT_HullWhite", bevel=0.22, rot_z=yaw)
    g.beveled_box(_p(0, -1.42, 20.15), (0.92, 0.18, 0.34), "MAT_SpaceCyan", bevel=0.04, rot_z=yaw)
    for sx in (-1.0, 1.0):
        g.tube([_p(0.0, -1.48, 20.75), _p(sx * 2.35, -1.45, 22.0)], [0.24, 0.08], 6, "MAT_SpaceAmber")
    # Massive left-arm shield
    g.beveled_box(_p(5.4, -0.8, 13.8), (0.35, 1.85, 4.4), "MAT_SpaceCrimson", bevel=0.12, rot_z=yaw)
    g.beveled_box(_p(5.68, -0.8, 13.8), (0.16, 1.35, 3.8), "MAT_HullWhite", bevel=0.08, rot_z=yaw)


def _add_defense_turret(g: pk.PbrGeo, pos: Vector, yaw: float) -> None:
    """Twin-barrel point-defense orbital beam turret on armored outrigger."""
    ca, sa = math.cos(yaw), math.sin(yaw)

    def _p(x: float, y: float, z: float) -> Vector:
        return pos + Vector((x * ca - y * sa, x * sa + y * ca, z))

    g.beveled_box(_p(0, 0, -2.5), (3.8, 3.8, 2.8), "MAT_HullDark", bevel=0.35, rot_z=yaw)
    g.revolve_z([(2.8, 0.2), (2.5, 2.2), (1.8, 3.1)], 10, "MAT_HullWhite", center=(pos.x, pos.y, pos.z))
    g.beveled_box(_p(0, 0.2, 3.8), (2.1, 2.6, 1.15), "MAT_HullDark", bevel=0.22, rot_z=yaw)
    for sx in (-0.85, 0.85):
        g.tube([_p(sx, -2.0, 3.9), _p(sx, -8.8, 5.4)], [0.34, 0.24], 8, "MAT_HullWhite")
        g.sphere(_p(sx, -8.9, 5.42), 0.30, 0.30, 0.30, "MAT_SpaceCyan", segs=8, rings=6)


def _add_accelerator_ring(g: pk.PbrGeo, st: dict, hw_s: float) -> None:
    """Sweeping sci-fi conduit arch ring cleanly overarching fast open stretches."""
    rh = ft._flat_right(st)
    tf = ft._flat_tangent(st)
    rz = ft._face_dir(tf.x, tf.y)
    span = st["road_width"] * 0.5 + hw_s + 2.0
    p = st["pos_b"]
    pts = []
    segs = 14
    for i in range(segs + 1):
        ang = math.pi * i / segs
        off = rh * (math.cos(ang) * span)
        z = math.sin(ang) * 13.8
        pts.append(p + off + Vector((0, 0, z)))
    g.tube(pts, 0.48, 8, "MAT_HullDark")
    inner_pts = []
    for i in range(segs + 1):
        ang = math.pi * i / segs
        off = rh * (math.cos(ang) * (span - 0.62))
        z = math.sin(ang) * 13.1
        inner_pts.append(p + off + Vector((0, 0, z)))
    g.tube(inner_pts, 0.16, 6, "MAT_SpaceCyan")
    for sd in (-1.0, 1.0):
        g.beveled_box(p + rh * (sd * span) + Vector((0, 0, 1.2)), (0.95, 1.25, 2.2), "MAT_HullWhite", bevel=0.14, rot_z=rz)


def _add_escort_frigate(g: pk.PbrGeo, pos: Vector, yaw: float, scale: float = 1.0) -> None:
    """Sleek Salamis/Magellan-style orbital escort ship flanking closer to the circuit."""
    ca, sa = math.cos(yaw), math.sin(yaw)

    def _p(x: float, y: float, z: float) -> Vector:
        return pos + Vector(((x * ca - y * sa) * scale, (x * sa + y * ca) * scale, z * scale))

    g.beveled_box(_p(0, 0, 0), (3.4 * scale, 18.0 * scale, 2.8 * scale), "MAT_HullWhite", bevel=0.7 * scale, rot_z=yaw)
    g.beveled_box(_p(0, -18.5, 0.2), (2.2 * scale, 5.2 * scale, 1.8 * scale), "MAT_SpaceCrimson", bevel=0.45 * scale, rot_z=yaw)
    g.beveled_box(_p(0, 5.0, 4.4), (2.2 * scale, 4.2 * scale, 2.4 * scale), "MAT_HullDark", bevel=0.45 * scale, rot_z=yaw)
    g.beveled_box(_p(0, 0.6, 5.2), (1.9 * scale, 0.6 * scale, 0.8 * scale), "MAT_SpaceCyan", bevel=0.15 * scale, rot_z=yaw)
    for sx in (-4.4, 4.4):
        g.beveled_box(_p(sx, 11.2, 0.0), (1.6 * scale, 6.2 * scale, 1.5 * scale), "MAT_HullDark", bevel=0.32 * scale, rot_z=yaw)
        g.sphere(_p(sx, 17.5, 0.0), 1.45 * scale, 1.2 * scale, 1.45 * scale, "MAT_SpaceCyan", segs=8, rings=6)
    g.beveled_box(_p(0, 4.0, -3.5), (0.4 * scale, 5.5 * scale, 1.9 * scale), "MAT_HullWhite", bevel=0.1 * scale, rot_z=yaw)


# ---------------------------------------------------------------------------
# Track Visual Builder
# ---------------------------------------------------------------------------


def _build_visual(trk: ft._Track, spec: dict, mats: dict, c_visual, plan: dict) -> None:
    g = pk.PbrGeo(default_box_uv=0.14)
    hw_s = spec["shoulder"]

    # 1. Brushed titanium maglev deck (u_scale/v_scale tuned for crisp panel grain!)
    ft._add_strip(
        g,
        trk,
        lambda st: ft._pt(st, -st["road_width"] * 0.5, 0.0),
        lambda st: ft._pt(st, st["road_width"] * 0.5, 0.0),
        "MAT_Road_Space",
        u_scale=0.11,
        v_scale=0.11,
    )

    for sd in (-1.0, 1.0):
        # Crisp white lane boundary
        ft._add_strip(
            g,
            trk,
            lambda st, s=sd: ft._pt(st, s * (st["road_width"] * 0.5 - 0.34), 0.036),
            lambda st, s=sd: ft._pt(st, s * (st["road_width"] * 0.5 - 0.08), 0.036),
            "MAT_LineWhite",
            flip=(sd < 0),
        )
        # Alternating high-tech rumble curbs
        ft._add_strip(
            g,
            trk,
            lambda st, s=sd: ft._pt(st, s * (st["road_width"] * 0.5), 0.072),
            lambda st, s=sd: ft._pt(st, s * (st["road_width"] * 0.5 + 0.56), 0.072),
            "MAT_SpaceCyan",
            mat_fn=lambda i, _st: "MAT_SpaceCyan" if (i % 6) < 2 else "MAT_HullDark",
            flip=(sd < 0),
        )
        # Armored bulkhead shoulder deck w/ normal & roughness maps
        ft._add_strip(
            g,
            trk,
            lambda st, s=sd: ft._pt(st, s * (st["road_width"] * 0.5 + 0.56), 0.02),
            lambda st, s=sd: ft._pt(st, s * (st["road_width"] * 0.5 + hw_s), 0.0),
            "MAT_Shoulder_Space",
            u_scale=0.12,
            v_scale=0.12,
            flip=(sd < 0),
        )
        # Tapered dark titanium side hull fascia dropping down into orbit
        ft._add_strip(
            g,
            trk,
            lambda st, s=sd: ft._pt(st, s * (st["road_width"] * 0.5 + hw_s + 0.14), -3.2),
            lambda st, s=sd: ft._pt(st, s * (st["road_width"] * 0.5 + hw_s + 0.08), 0.06),
            "MAT_HullDark",
            u_scale=0.12,
            v_scale=0.12,
            flip=(sd > 0),
            ensure_up=False,
        )
        # Armored parapet barrier housing + SLIM recessed linear LED channel (NOT a giant neon noodle!)
        ft._add_strip(
            g,
            trk,
            lambda st, s=sd: ft._pt(st, s * (st["road_width"] * 0.5 + hw_s + 0.12), 0.65),
            lambda st, s=sd: ft._pt(st, s * (st["road_width"] * 0.5 + hw_s + 0.52), 0.92),
            "MAT_HullDark",
            flip=(sd < 0),
            ensure_up=False,
        )
        ft._add_strip(
            g,
            trk,
            lambda st, s=sd: ft._pt(st, s * (st["road_width"] * 0.5 + hw_s + 0.14), 0.92),
            lambda st, s=sd: ft._pt(st, s * (st["road_width"] * 0.5 + hw_s + 0.24), 1.00),
            "MAT_SpaceCyan" if sd > 0 else "MAT_SpaceAmber",
            flip=(sd < 0),
            ensure_up=False,
        )
        ft._add_strip(
            g,
            trk,
            lambda st, s=sd: ft._pt(st, s * (st["road_width"] * 0.5 + hw_s + 0.24), 1.00),
            lambda st, s=sd: ft._pt(st, s * (st["road_width"] * 0.5 + hw_s + 0.56), 1.16),
            "MAT_HullWhite",
            flip=(sd < 0),
            ensure_up=False,
        )
        # Heavy angled structural bracket pylons cleanly outside +-wall & tangent-aligned
        for i in range(0, len(trk.stations), 4):
            st = trk.stations[i]
            pd = sd * (st["road_width"] * 0.5 + hw_s + 0.64)
            rz = ft._face_dir(st["tangent_b"].x, st["tangent_b"].y)
            base = ft._pt(st, pd, -2.2)
            top = ft._pt(st, pd, 1.32)
            g.tube([base, top], [0.24, 0.18], 6, "MAT_HullDark")
            g.beveled_box(ft._pt(st, pd, 0.15), (0.24, 0.34, 0.55), "MAT_HullWhite", bevel=0.05, rot_z=rz)

    # Viaduct underside keel + cross-girder ribs + stabilizer thruster pods
    ft._add_strip(
        g,
        trk,
        lambda st: ft._pt(st, -(st["road_width"] * 0.5 + hw_s), -3.2),
        lambda st: ft._pt(st, (st["road_width"] * 0.5 + hw_s), -3.2),
        "MAT_HullDark",
        flip=True,
        ensure_up=False,
    )
    for i in range(0, len(trk.stations), 10):
        st = trk.stations[i]
        p = st["pos_b"]
        rh = ft._flat_right(st)
        rz = ft._face_dir(st["tangent_b"].x, st["tangent_b"].y)
        g.beveled_box(p - Vector((0, 0, 3.6)), (st["road_width"] * 0.5 + hw_s + 0.3, 0.85, 0.55), "MAT_HullWhite", bevel=0.10, rot_z=rz)
        g.sphere(p - Vector((0, 0, 4.35)), 2.0, 2.0, 0.72, "MAT_SpaceCyan", segs=10, rings=6)
        # Side stabilizer fins jutting cleanly OUT below viaduct deck
        for sd in (-1.0, 1.0):
            fin_p = p + rh * (sd * (st["road_width"] * 0.5 + hw_s + 2.2)) - Vector((0, 0, 2.1))
            g.beveled_box(fin_p, (1.8, 1.0, 0.22), "MAT_HullWhite", bevel=0.05, rot_z=rz)

    # 2. Two Epic Enclosed Catapult Hangar Tunnels (~27% of total track!)
    n_st = len(trk.stations)
    n_ctrl = len(spec["ctrl"])
    t1_s = int(round(n_st * (11.15 / n_ctrl)))
    t1_e = int(round(n_st * (0.95 / n_ctrl)))
    t2_s = int(round(n_st * (5.25 / n_ctrl)))
    t2_e = int(round(n_st * (6.75 / n_ctrl)))
    _add_hangar_tunnel_segment(g, trk, hw_s, t1_s, t1_e, "MAT_SpaceCyan")
    _add_hangar_tunnel_segment(g, trk, hw_s, t2_s, t2_e, "MAT_SpaceAmber")

    # 3. Sweeping Orbital Conduit Accelerator Rings on fast open stretches
    for k in (1.7, 2.7, 3.5, 4.3, 7.6, 8.6, 9.6, 10.45):
        _add_accelerator_ring(g, trk.at_ctrl(k), hw_s)

    # 4. Trackside Mecha Docking Cradles w/ towering parked RX-style Gundam statues!
    for k, sd, with_ms in (
        (1.45, -1.0, True),
        (3.15, 1.0, True),
        (4.75, -1.0, False),
        (7.25, 1.0, True),
        (9.15, -1.0, True),
        (10.65, 1.0, False),
    ):
        st = trk.at_ctrl(k)
        rh = ft._flat_right(st)
        dp = st["pos_b"] + rh * (sd * (st["road_width"] * 0.5 + hw_s + 14.5))
        if _is_clear(trk, dp.x, dp.y, 4.2):
            _add_mecha_docking_cradle(g, dp, ft._face_dir(-rh.x * sd, -rh.y * sd), with_ms=with_ms)

    # 5. Point-Defense Orbital Beam Turrets flanking curves outside corridor!
    for k, sd in ((2.3, 1.0), (4.0, 1.0), (8.1, -1.0), (10.1, -1.0)):
        st = trk.at_ctrl(k)
        rh = ft._flat_right(st)
        tp = st["pos_b"] + rh * (sd * (st["road_width"] * 0.5 + hw_s + 11.2))
        if _is_clear(trk, tp.x, tp.y, 3.0):
            _add_defense_turret(g, tp, ft._face_dir(-rh.x * sd, -rh.y * sd))

    # 6. Multi-part angular Orbital Gate checkpoint portals (outside tunnels)
    for i in range(1, spec["checkpoints"] + 1):
        st_idx = int(round(n_st * i / (spec["checkpoints"] + 1)))
        if _station_arc_in_range(st_idx, n_st, t1_s, t1_e) or _station_arc_in_range(st_idx, n_st, t2_s, t2_e):
            continue
        st = trk.at(trk.total * i / (spec["checkpoints"] + 1))
        _add_checkpoint_portal(g, st, i, hw_s)

    # 7. Trackside holographic GP billboards (strictly outside corridor!)
    for k, sd in ((1.95, 1.0), (7.85, 1.0), (9.85, 1.0)):
        st = trk.at_ctrl(k)
        rh = ft._flat_right(st)
        bp = st["pos_b"] + rh * (sd * (st["road_width"] * 0.5 + hw_s + 8.6))
        if _is_clear(trk, bp.x, bp.y, 2.6):
            _add_billboard(g, bp, ft._face_dir(-rh.x * sd, -rh.y * sd))

    # 8. Close Escort Frigates flanking beside & soaring above the orbital ring!
    _add_escort_frigate(g, Vector((-198.0, -78.0, 56.0)), 0.72, scale=1.25)
    _add_escort_frigate(g, Vector((196.0, -56.0, 52.0)), -2.15, scale=1.18)
    _add_escort_frigate(g, Vector((122.0, 142.0, 68.0)), 2.55, scale=1.35)

    # 4. Grand Orbital Vista (positioned for breathtaking lobby & start-line framing!)
    # Monumental sunlit Earth curving dramatically across the far horizon!
    earth_c = Vector((-275.0, 155.0, -455.0))
    _add_uv_sphere(g, earth_c, 455.0, "MAT_Earth", segs=56, rings=32)
    _add_uv_sphere(g, earth_c, 468.0, "MAT_EarthHalo", segs=40, rings=24)

    # Saturn-style ringed exoplanet soaring upper-left across the orbital sky!
    _add_gas_planet_with_ring(g, Vector((-475.0, 85.0, 195.0)), 88.0)

    # Multi-tier Central Station Citadel inside the ring (far from lobby turntable!)
    _add_central_station_hub(g, Vector((0.0, 0.0, 24.0)))

    # Twin 30-seg Side-07 O'Neill habitat colonies floating dramatically flanking the circuit
    _add_colony_cylinder(g, Vector((-355.0, -210.0, 108.0)), 185.0, 28.0, 0.62)
    _add_colony_cylinder(g, Vector((345.0, -135.0, 96.0)), 165.0, 25.0, -0.72)

    # Heroic White-Base Assault Carrier cruising high past the orbital highway
    _add_cruiser_ship(g, Vector((240.0, 185.0, 96.0)), 2.28)

    # Craggy cratered basalt asteroid field + smaller rocky debris (clear of landmarks!)
    avoid_pts = [
        (Vector((-355.0, -210.0, 108.0)), 115.0),
        (Vector((345.0, -135.0, 96.0)), 105.0),
        (Vector((240.0, 185.0, 96.0)), 75.0),
    ]
    rng = random.Random(2027)
    placed = 0
    attempts = 0
    while placed < 38 and attempts < 220:
        attempts += 1
        a = rng.uniform(0.0, 2.0 * math.pi)
        r = rng.uniform(238.0, 390.0)
        z = rng.uniform(-22.0, 96.0)
        pos = Vector((math.cos(a) * r, math.sin(a) * r, z))
        if not _is_clear(trk, pos.x, pos.y, 24.0):
            continue
        if any((pos - ap).length < ar for ap, ar in avoid_pts):
            continue
        sr = rng.uniform(4.8, 15.5)
        _add_craggy_asteroid(
            g,
            pos,
            sr * rng.uniform(0.80, 1.38),
            sr * rng.uniform(0.75, 1.35),
            sr * rng.uniform(0.65, 1.15),
            3000 + placed * 17,
        )
        # Occasional smaller companion debris rock
        if rng.random() < 0.55:
            off = Vector((rng.uniform(-16, 16), rng.uniform(-16, 16), rng.uniform(-10, 10)))
            dr = sr * rng.uniform(0.24, 0.42)
            _add_craggy_asteroid(g, pos + off, dr * 1.2, dr, dr * 0.85, 5000 + placed * 23)
        placed += 1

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
    obj = bpy.data.objects["Track_space_colony_Visual"]
    tris = sum(len(p.vertices) - 2 for p in obj.data.polygons)
    print(f"[formal_space_track] saved high-precision Space Colony ({tris} tris, {len(obj.data.materials)} mats) -> {path}")


if __name__ == "__main__":
    build_space_colony()
