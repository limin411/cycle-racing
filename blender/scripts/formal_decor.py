#!/usr/bin/env python3
"""Formal track-side decorations (seaside + neon-city set).

Every prop is built with the shared-vertex ``Geo`` toolkit from ``lowpoly.py``
(closed shells, outward normals, smooth shading with a 50 degree sharp-edge
angle) and written through ``formal_props.save_prop_geo``.  Only palette
colours from ``generate_palette.ROW_DEFINITIONS`` are used; ``MAT_Emissive_Trim``
is reserved for the ``neon_sign`` and ``billboard`` glow panels.

Conventions: Z up, origin at the bottom of the prop (centre for ``cloud``),
props that face somewhere face ``-Y`` (``car`` front, ``bus_stop`` opening,
``billboard`` screen, ``pedestrian`` face).

Triangle budget: every prop stays within 400-1,200 triangles.
"""

from __future__ import annotations

import math
import sys
from pathlib import Path

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from mathutils import Vector  # noqa: E402

import generate_palette as gp  # noqa: E402
from formal_props import save_prop_geo  # noqa: E402
from lowpoly import Geo  # noqa: E402

PALETTE_UV = gp.PALETTE_UV
PAL = "MAT_Palette"
GLOW = "MAT_Emissive_Trim"

UP = (0.0, 0.0, 1.0)
SIDE = (1.0, 0.0, 0.0)
FRONT = (0.0, 1.0, 0.0)


# ---------------------------------------------------------------------------
# Geometry helpers on top of lowpoly.Geo
# ---------------------------------------------------------------------------


def _signed_area(points) -> float:
    area = 0.0
    for i in range(len(points)):
        x0, y0 = points[i]
        x1, y1 = points[(i + 1) % len(points)]
        area += x0 * y1 - x1 * y0
    return 0.5 * area


def _perp(axis, hint) -> Vector:
    """Unit vector perpendicular to ``axis``, as close to ``hint`` as possible."""
    a = Vector(axis).normalized()
    h = Vector(hint)
    v = h - a * h.dot(a)
    if v.length < 1e-6:
        alt = Vector((1.0, 0.0, 0.0)) if abs(a.x) < 0.9 else Vector((0.0, 1.0, 0.0))
        v = alt - a * alt.dot(a)
    return v.normalized()


def _frame(axis) -> tuple[Vector, Vector]:
    a = Vector(axis).normalized()
    n1 = _perp(a, UP if abs(a.z) < 0.9 else SIDE)
    return n1, a.cross(n1)


def _face_normal(pts) -> Vector:
    n = Vector((0.0, 0.0, 0.0))
    for i in range(len(pts)):
        a, b = pts[i], pts[(i + 1) % len(pts)]
        n.x += (a.y - b.y) * (a.z + b.z)
        n.y += (a.z - b.z) * (a.x + b.x)
        n.z += (a.x - b.x) * (a.y + b.y)
    return n.normalized() if n.length > 1e-12 else Vector((0.0, 0.0, 1.0))


def _hash01(i: int, j: int, seed: float = 0.0) -> float:
    """Deterministic pseudo-random number in [0, 1) (stable across runs)."""
    v = math.sin(i * 127.1 + j * 311.7 + seed * 74.7) * 43758.5453
    return v - math.floor(v)


def paint(g: Geo, start: int, color: str, where=None, end: int | None = None) -> None:
    """Recolour the faces added since face index ``start``.

    ``where(centre, normal)`` optionally restricts the repaint to faces whose
    centroid / normal satisfy the predicate (stripes, glass, decks, undersides).
    """
    uv = PALETTE_UV[color]
    last = len(g.faces) if end is None else min(end, len(g.faces))
    for index in range(start, last):
        if where is not None:
            pts = [Vector(g.verts[v]) for v in g.faces[index]]
            centre = sum(pts, Vector((0.0, 0.0, 0.0))) / len(pts)
            if not where(centre, _face_normal(pts)):
                continue
        g.face_uv[index] = uv


def loft(g: Geo, rings, color: str, axis, material: str = PAL, cap_start: bool = True, cap_end: bool = True) -> int:
    """Skin a list of equally sized rings, fixing the winding automatically.

    ``axis`` is the overall path direction: the rings must run counter-clockwise
    in the right-handed frame ``(n1, n2 = axis x n1)`` for outward normals, so
    the first ring is measured in that frame and every ring is flipped together
    when it is wound the other way.  Returns the face index after the surface.
    """
    rows = [[Vector(p) for p in ring] for ring in rings]
    n1, n2 = _frame(axis)
    if _signed_area([(p.dot(n1), p.dot(n2)) for p in rows[0]]) < 0.0:
        rows = [list(reversed(ring)) for ring in rows]
    g.surface(rows, material, color, cap_start=cap_start, cap_end=cap_end)
    return len(g.faces)


def revolve(
    g: Geo,
    profile,
    segments: int = 12,
    color: str | None = None,
    material: str = PAL,
    center=(0.0, 0.0, 0.0),
    star=None,
    star_dz=None,
    star_count: int = 8,
    start_angle: float = 0.0,
) -> tuple[int, int]:
    """Lathe a ``(radius, height)`` profile around +Z through ``center``.

    The profile must describe a closed cross-section in the ``(r, z)`` half
    plane (ends on the axis, or a closed loop when both ends are capped);
    winding is fixed automatically.  ``star`` / ``star_dz`` are per-profile-point
    amplitudes of a ``cos(star_count * angle)`` radius / height ripple used for
    scalloped rims.  Returns the ``(first, last)`` face index of the surface.
    """
    prof = [(float(r), float(z)) for r, z in profile]
    ripple = [0.0] * len(prof) if star is None else [float(a) for a in star]
    droop = [0.0] * len(prof) if star_dz is None else [float(a) for a in star_dz]
    if _signed_area(prof) < 0.0:
        prof.reverse()
        ripple.reverse()
        droop.reverse()
    c = Vector(center)
    grid = []
    for (r, z), amp, dz in zip(prof, ripple, droop):
        ring = []
        for j in range(segments):
            ang = start_angle + 2.0 * math.pi * j / segments
            wave = math.cos(star_count * ang)
            rr = r * (1.0 + amp * wave)
            ring.append(c + Vector((rr * math.cos(ang), rr * math.sin(ang), z + dz * wave)))
        grid.append(ring)
    start = len(g.faces)
    g.surface(grid, material, color, cap_start=prof[0][0] > 1e-6, cap_end=prof[-1][0] > 1e-6)
    return start, len(g.faces)


def rounded_rect(half_w: float, half_h: float, radius: float, y: float, center_z: float, steps: int = 2) -> list[Vector]:
    """Rounded-rectangle outline in the XZ plane at depth ``y`` (``steps=1`` chamfers the corners)."""
    pts: list[Vector] = []
    corners = (
        (half_w - radius, half_h - radius, 0.0),
        (-(half_w - radius), half_h - radius, 0.5 * math.pi),
        (-(half_w - radius), -(half_h - radius), math.pi),
        (half_w - radius, -(half_h - radius), 1.5 * math.pi),
    )
    for cx, cz, a0 in corners:
        for s in range(steps + 1):
            ang = a0 + 0.5 * math.pi * s / steps
            pts.append(Vector((cx + radius * math.cos(ang), y, center_z + cz + radius * math.sin(ang))))
    return pts


def hip_roof(g: Geo, center, half_x: float, half_y: float, z0: float, z1: float, ridge_half: float, color: str) -> None:
    """Closed hip roof: rectangular eave at ``z0`` rising to a ridge along X at ``z1``."""
    cx, cy = center
    a = g.vert((cx + half_x, cy - half_y, z0))
    b = g.vert((cx + half_x, cy + half_y, z0))
    c = g.vert((cx - half_x, cy + half_y, z0))
    d = g.vert((cx - half_x, cy - half_y, z0))
    r0 = g.vert((cx + ridge_half, cy, z1))
    r1 = g.vert((cx - ridge_half, cy, z1))
    g.face((a, b, r0), PAL, color)
    g.face((b, c, r1, r0), PAL, color)
    g.face((c, d, r1), PAL, color)
    g.face((d, a, r0, r1), PAL, color)
    g.face((d, c, b, a), PAL, color)


def pennant(g: Geo, pole_top, direction, length: float, half_height: float, color: str, normal=FRONT, thickness: float = 0.02) -> None:
    """Triangular flag as a thin closed prism (two points on the pole, tip along ``direction``)."""
    n = Vector(normal).normalized() * (thickness * 0.5)
    top = Vector(pole_top)
    d = Vector(direction).normalized() * length
    tip = top - Vector((0.0, 0.0, half_height)) + d
    front = [top + n, top - Vector((0.0, 0.0, 2.0 * half_height)) + n, tip + n]
    back = [top - n, top - Vector((0.0, 0.0, 2.0 * half_height)) - n, tip - n]
    loft(g, [front, back], color, axis=-n)


def sail(g: Geo, luff0, luff1, clew, normal, color: str, belly: float = 0.2, thickness: float = 0.03, rows: int = 5, stripe: str | None = None) -> None:
    """Thin curved triangular sail: luff ``luff0 -> luff1``, leech ``clew -> luff1``.

    The cross-section is a lens (sharp luff / leech, thick middle) that bulges
    along ``normal`` and collapses to a point at the head, so the shell stays
    closed.  ``stripe`` recolours the second band for a horizontal sail stripe.
    """
    luff0, luff1, clew = Vector(luff0), Vector(luff1), Vector(clew)
    n = Vector(normal).normalized()
    steps = 3
    grid = []
    for i in range(rows + 1):
        t = i / rows
        a = luff0 + (luff1 - luff0) * t
        chord = (clew + (luff1 - clew) * t) - a
        th = thickness * (1.0 - t)

        def bulge(f: float) -> float:
            return belly * math.sin(math.pi * f) * (1.0 - t) * (0.45 + 0.55 * math.sin(math.pi * min(1.0, t + 0.2)))

        ring = [a + chord * (s / steps) + n * (bulge(s / steps) + (th if 0 < s < steps else 0.0)) for s in range(steps + 1)]
        ring += [a + chord * (s / steps) + n * (bulge(s / steps) - th) for s in range(steps - 1, 0, -1)]
        grid.append(ring)
    start = len(g.faces)
    loft(g, grid, color, axis=luff1 - luff0)
    if stripe is not None:
        paint(g, start + 2 * (2 * steps), stripe, end=start + 3 * (2 * steps))


# ---------------------------------------------------------------------------
# Seaside props
# ---------------------------------------------------------------------------


def build_tree_palm() -> None:
    g = Geo()

    def trunk(t: float) -> Vector:
        return Vector((0.46 * t ** 1.7, 0.10 * t ** 1.5, 2.75 * t))

    # leaning trunk with a flared foot and alternating ring bands
    bands = 9
    pts, radii = [], []
    for i in range(bands + 1):
        t = i / bands
        pts.append(trunk(t))
        r = 0.10 + 0.10 * (1.0 - t) ** 2.2
        if 0 < i < bands:
            r *= 1.07 if i % 2 else 0.94
        radii.append(r)
    start = len(g.faces)
    g.tube(pts, radii, segments=8, material=PAL, color="wood_brown", up_hint=SIDE)
    for band in range(1, bands, 2):
        paint(g, start + band * 8, "wood_dark", end=start + (band + 1) * 8)

    crown = trunk(1.0)
    g.ellipsoid(crown + Vector((0.0, 0.0, -0.03)), (0.16, 0.16, 0.21), 8, 4, PAL, "grass_dark")

    def frond(angle: float, profile, color: str) -> None:
        direction = Vector((math.cos(angle), math.sin(angle), 0.0))
        origin = crown + Vector((0.0, 0.0, 0.04))
        centres = [origin + direction * d + Vector((0.0, 0.0, dz)) for d, dz, _w in profile]
        grid = []
        for i, c in enumerate(centres):
            a = centres[max(i - 1, 0)]
            b = centres[min(i + 1, len(centres) - 1)]
            t = (b - a).normalized()
            n1 = _perp(t, UP)
            n2 = t.cross(n1)
            w = profile[i][2]
            h = 0.025 + 0.06 * w
            # lens cross-section with a raised midrib: CCW from n1 towards n2
            grid.append(
                [
                    c + n1 * h,
                    c + n1 * (0.3 * h) + n2 * w,
                    c - n1 * (0.5 * h) + n2 * (0.55 * w),
                    c - n1 * h,
                    c - n1 * (0.5 * h) - n2 * (0.55 * w),
                    c + n1 * (0.3 * h) - n2 * w,
                ]
            )
        loft(g, grid, color, axis=centres[-1] - centres[0])

    outer = [(0.10, 0.02, 0.05), (0.46, 0.22, 0.19), (0.92, 0.22, 0.23), (1.32, 0.02, 0.19), (1.66, -0.33, 0.11), (1.84, -0.66, 0.02)]
    inner = [(0.06, 0.05, 0.04), (0.32, 0.36, 0.14), (0.64, 0.58, 0.16), (0.94, 0.62, 0.10), (1.15, 0.47, 0.02)]
    for k in range(8):
        frond(2.0 * math.pi * k / 8 + 0.2, outer, "grass_dark" if k % 2 == 0 else "seaside_grass")
    for k in range(5):
        frond(2.0 * math.pi * k / 5 + 0.75, inner, "grass_light")
    for k in range(3):
        ang = 2.0 * math.pi * k / 3 + 0.4
        g.ellipsoid(crown + Vector((0.15 * math.cos(ang), 0.15 * math.sin(ang), -0.17)), (0.085, 0.085, 0.095), 6, 4, PAL, "wood_dark")
    save_prop_geo([("tree_palm", g, None)], "tree_palm", "棕榈树")


def build_tree_pine() -> None:
    g = Geo()
    g.tube([(0, 0, 0), (0, 0, 0.22), (0, 0, 0.8), (0, 0, 1.9)], [0.26, 0.16, 0.13, 0.09], segments=8, material=PAL, color="wood_dark")
    tiers = [  # base height, tier height, radius, colour
        (0.85, 1.30, 1.02, "grass_dark"),
        (1.55, 1.20, 0.86, "seaside_grass"),
        (2.25, 1.10, 0.69, "grass_dark"),
        (2.90, 1.00, 0.52, "seaside_grass"),
        (3.50, 0.95, 0.35, "grass_dark"),
    ]
    for index, (z0, h, r, color) in enumerate(tiers):
        profile = [
            (0.0, z0 + 0.20 * h),
            (0.42 * r, z0 + 0.10 * h),
            (r, z0),
            (0.60 * r, z0 + 0.40 * h),
            (0.28 * r, z0 + 0.74 * h),
            (0.0, z0 + h),
        ]
        start, _end = revolve(
            g,
            profile,
            16,
            color,
            star=[0.0, 0.0, 0.17, 0.05, 0.0, 0.0],
            star_dz=[0.0, 0.0, -0.05, -0.02, 0.0, 0.0],
            start_angle=(math.pi / 16.0) * (index % 2),
        )
        paint(g, start, "grass_dark" if color != "grass_dark" else "shadow_slate", end=start + 16)
    save_prop_geo([("tree_pine", g, None)], "tree_pine", "松树")


def build_lamp_post() -> None:
    g = Geo()
    revolve(g, [(0.0, 0.0), (0.21, 0.0), (0.21, 0.07), (0.15, 0.11), (0.125, 0.42), (0.10, 0.50), (0.0, 0.50)], 10, "metal_dark_steel")
    g.tube([(0, 0, 0.46), (0, 0, 1.7), (0, 0, 2.95)], [0.062, 0.054, 0.046], segments=8, material=PAL, color="metal_dark_steel")
    g.disc((0, 0, 1.05), UP, 0.085, 0.08, 8, PAL, "metal_steel")
    g.ellipsoid((0, 0, 3.0), (0.075, 0.075, 0.085), 8, 4, PAL, "metal_steel")
    # curved arm reaching towards -Y with a scroll ornament
    arm = [(0, 0, 2.92), (0, -0.07, 3.22), (0, -0.28, 3.45), (0, -0.56, 3.52), (0, -0.80, 3.45)]
    g.tube(arm, [0.042, 0.04, 0.036, 0.034, 0.032], segments=8, material=PAL, color="metal_dark_steel", up_hint=SIDE)
    g.torus((0, -0.19, 3.19), SIDE, 0.10, 0.018, 8, 6, PAL, "metal_dark_steel")
    # lantern: dome shade with a warm lens underneath
    start, _end = revolve(
        g,
        [(0.0, 3.10), (0.11, 3.13), (0.18, 3.20), (0.20, 3.25), (0.09, 3.39), (0.05, 3.46), (0.0, 3.46)],
        10,
        "metal_dark_steel",
        center=(0.0, -0.84, 0.0),
    )
    paint(g, start, "neon_yellow", end=start + 20)
    g.disc((0, -0.84, 3.49), UP, 0.035, 0.07, 6, PAL, "metal_steel")
    save_prop_geo([("lamp_post", g, None)], "lamp_post", "海滨路灯")


def build_beach_umbrella() -> None:
    g = Geo()
    revolve(g, [(0.0, 0.0), (0.27, 0.0), (0.27, 0.05), (0.17, 0.11), (0.07, 0.14), (0.0, 0.14)], 10, "sand")
    g.tube([(0, 0, 0.10), (0, 0, 2.66)], 0.04, segments=8, material=PAL, color="wood_brown")
    # canopy: underside -> scalloped valance -> striped top, as one closed shell
    profile = [
        (0.0, 2.47),
        (0.50, 2.40),
        (1.08, 1.98),
        (1.13, 1.87),
        (1.17, 1.86),
        (1.18, 2.03),
        (0.55, 2.50),
        (0.0, 2.64),
    ]
    start, end = revolve(
        g,
        profile,
        16,
        "sail_white",
        star=[0.0, 0.0, 0.03, 0.03, 0.04, 0.04, 0.0, 0.0],
        star_dz=[0.0, 0.0, 0.05, 0.05, 0.05, 0.05, 0.0, 0.0],
    )
    for index in range(start, end):
        pts = [Vector(g.verts[v]) for v in g.faces[index]]
        centre = sum(pts, Vector((0.0, 0.0, 0.0))) / len(pts)
        normal = _face_normal(pts)
        if normal.z < -0.15:
            g.face_uv[index] = PALETTE_UV["ocean_foam"]
            continue
        wedge = int(math.floor((math.atan2(centre.y, centre.x) % (2.0 * math.pi)) / (2.0 * math.pi / 16.0))) % 16
        gore = (wedge // 2) % 2
        if centre.z < 2.0 and math.hypot(centre.x, centre.y) > 1.1:
            gore = 1 - gore  # valance swaps the gore colours
        g.face_uv[index] = PALETTE_UV["roof_coral" if gore == 0 else "sail_white"]
    for k in range(8):
        ang = 2.0 * math.pi * k / 8
        g.tube([(0, 0, 2.44), (1.16 * math.cos(ang), 1.16 * math.sin(ang), 2.03)], 0.014, segments=4, material=PAL, color="wood_brown")
    g.ellipsoid((0, 0, 2.69), (0.06, 0.06, 0.075), 8, 4, PAL, "team_sun_yellow")
    # beach ball + towel at the foot of the pole
    start = len(g.faces)
    g.ellipsoid((0.62, -0.45, 0.17), (0.17, 0.17, 0.17), 8, 5, PAL, "line_white")
    for index in range(start, len(g.faces)):
        pts = [Vector(g.verts[v]) for v in g.faces[index]]
        centre = sum(pts, Vector((0.0, 0.0, 0.0))) / len(pts)
        if centre.z > 0.29:
            g.face_uv[index] = PALETTE_UV["team_sun_yellow"]
            continue
        wedge = int(math.floor((math.atan2(centre.y - 0.62, centre.x + 0.45) % (2.0 * math.pi)) / (2.0 * math.pi / 8.0))) % 8
        if wedge % 2 == 0:
            g.face_uv[index] = PALETTE_UV["team_ocean_blue"]
    for i, color in enumerate(("roof_coral", "sail_white", "roof_coral")):
        g.box((-1.03 + 0.28 * i, 0.28, 0.012), (0.14, 0.72, 0.012), PAL, color)
    save_prop_geo([("beach_umbrella", g, None)], "beach_umbrella", "沙滩遮阳伞")


def build_spectator_stand() -> None:
    g = Geo()
    half_w = 1.65
    for tier in range(3):
        z = 0.25 + tier * 0.32
        y = 0.15 + tier * 0.48
        g.box((0, y, z * 0.5), (half_w, 0.24, z * 0.5), PAL, "building_mid")
        g.box((0, y - 0.08, z + 0.03), (half_w - 0.05, 0.14, 0.03), PAL, "team_sky" if tier % 2 == 0 else "roof_coral")
    g.box((0, -0.105, 0.19), (half_w, 0.02, 0.19), PAL, "team_ocean_blue")
    g.box((0, 1.42, 0.95), (half_w, 0.07, 0.95), PAL, "building_mid")
    g.box((0, 1.34, 1.56), (half_w, 0.02, 0.13), PAL, "sail_white")
    # side handrails
    for sx in (-1.0, 1.0):
        x = sx * (half_w - 0.03)
        g.bar((x, -0.06, 0.80), (x, 1.36, 1.42), 0.028, PAL, "metal_steel", up_hint=SIDE)
        for y, z0, z1 in ((-0.06, 0.25, 0.80), (0.63, 0.57, 1.10), (1.30, 0.89, 1.40)):
            g.bar((x, y, z0), (x, y, z1), 0.024, PAL, "metal_steel", up_hint=FRONT)
    # canopy: four posts, arched roof with a white underside and a front valance
    for sx in (-1.0, 1.0):
        g.tube([(sx * 1.55, -0.02, 0.25), (sx * 1.55, -0.02, 2.93)], 0.045, segments=6, material=PAL, color="metal_steel")
        g.tube([(sx * 1.55, 1.54, 0.0), (sx * 1.55, 1.54, 2.93)], 0.045, segments=6, material=PAL, color="metal_steel")

    def roof_z(y: float) -> float:
        return 2.92 + 0.17 * (1.0 - ((y - 0.70) / 1.0) ** 2)

    ys = [-0.30, 0.20, 0.70, 1.20, 1.70]
    start = len(g.faces)
    for x in (-1.82, 1.82):
        ring = [Vector((x, y, roof_z(y))) for y in reversed(ys)] + [Vector((x, y, roof_z(y) - 0.06)) for y in ys]
        if x < 0:
            rings = [ring]
        else:
            rings.append(ring)
    loft(g, rings, "team_ocean_blue", axis=SIDE)
    paint(g, start, "sail_white", where=lambda c, n: n.z < -0.3)
    g.box((0, -0.31, 2.85), (1.82, 0.015, 0.075), PAL, "sail_white")
    # pennants on the back corners
    for sx in (-1.0, 1.0):
        top = Vector((sx * 1.72, 1.60, 3.78))
        g.tube([(sx * 1.72, 1.60, 2.90), top], 0.022, segments=6, material=PAL, color="metal_steel")
        pennant(g, top, (-sx, 0.0, 0.0), 0.46, 0.13, "team_sun_yellow" if sx < 0 else "team_red")

    # low-poly crowd
    shirts = ["team_red", "team_ocean_blue", "team_sun_yellow", "team_mint_green", "team_vivid_orange", "team_pink"]
    hairs = ["wood_dark", "asphalt_dark", "wood_brown"]

    def spectator(x: float, y: float, z: float, shirt: str, hair: str, cheering: bool) -> None:
        g.tube([(x, y, z), (x, y, z + 0.30)], [0.105, 0.12], segments=6, material=PAL, color=shirt)
        start = len(g.faces)
        g.ellipsoid((x, y, z + 0.40), (0.085, 0.085, 0.095), 6, 4, PAL, "skin_light")
        paint(g, start, hair, where=lambda c, n: n.z > 0.45)
        if cheering:
            for sx in (-1.0, 1.0):
                g.tube([(x + sx * 0.11, y, z + 0.24), (x + sx * 0.19, y - 0.02, z + 0.50)], 0.03, segments=4, material=PAL, color="skin_light")

    seats = [(-1.15, 0), (-0.45, 1), (0.25, 0), (0.95, 1), (-0.80, 2), (-0.10, 0), (0.60, 1), (1.20, 0), (-1.15, 1), (0.25, 2)]
    for index, (x, row) in enumerate(seats):
        y = 0.12 + row * 0.48
        z = 0.31 + row * 0.32
        spectator(x, y, z, shirts[index % len(shirts)], hairs[index % len(hairs)], cheering=index % 3 == 0)
    save_prop_geo([("spectator_stand", g, None)], "spectator_stand", "观众看台")


def build_neon_sign() -> None:
    g = Geo()
    g.box((0, 0, 0.07), (0.62, 0.24, 0.07), PAL, "metal_dark_steel")
    g.box((0, 0, 0.155), (0.50, 0.17, 0.015), GLOW)
    for sx in (-0.50, 0.50):
        g.tube([(sx, 0, 0.12), (sx, 0, 3.72)], [0.065, 0.055], segments=8, material=PAL, color="metal_dark_steel")
    # main board with an emissive screen poking through both faces
    center_z = 3.05
    loft(g, [rounded_rect(0.92, 0.62, 0.12, -0.10, center_z), rounded_rect(0.92, 0.62, 0.12, 0.10, center_z)], "building_dark", axis=FRONT)
    loft(g, [rounded_rect(0.78, 0.48, 0.08, -0.115, center_z), rounded_rect(0.78, 0.48, 0.08, 0.115, center_z)], None, axis=FRONT, material=GLOW)
    for sy in (-1.0, 1.0):
        y = sy * 0.135
        g.tube(rounded_rect(0.86, 0.56, 0.10, y, center_z, steps=1), 0.022, segments=4, material=PAL, color="neon_pink_glow", closed=True, up_hint=FRONT)
        for x0 in (-0.50, -0.22, 0.06):
            tip = (x0 + 0.20, y, center_z)
            g.bar((x0, y, center_z - 0.20), tip, 0.03, PAL, "neon_purple_glow", up_hint=FRONT)
            g.bar(tip, (x0, y, center_z + 0.20), 0.03, PAL, "neon_purple_glow", up_hint=FRONT)
    # secondary tag under the board + neon arch on top
    g.box((0, 0, 2.12), (0.45, 0.06, 0.16), PAL, "building_dark")
    g.box((0, 0, 2.12), (0.38, 0.075, 0.10), GLOW)
    arch = [Vector((0.62 * math.cos(math.pi * k / 6.0), 0.0, 3.72 + 0.50 * math.sin(math.pi * k / 6.0))) for k in range(7)]
    g.tube(arch, 0.028, segments=4, material=PAL, color="neon_cyan_glow", up_hint=FRONT)
    save_prop_geo([("neon_sign", g, None)], "neon_sign", "霓虹灯牌", emissive=True)


def build_sailboat() -> None:
    g = Geo()
    stations = [  # y, half beam, keel height, sheer height
        (-3.50, 0.04, 0.78, 1.12),
        (-3.10, 0.44, 0.30, 1.05),
        (-2.50, 0.80, 0.07, 0.98),
        (-1.60, 1.04, 0.00, 0.92),
        (-0.60, 1.14, 0.00, 0.88),
        (0.50, 1.14, 0.00, 0.86),
        (1.60, 1.07, 0.02, 0.88),
        (2.60, 0.95, 0.10, 0.93),
        (3.50, 0.84, 0.22, 0.98),
    ]
    rings = []
    for y, b, k, s in stations:
        mid = 0.5 * (s + k) - 0.08
        section = [
            (b, s),
            (0.97 * b, s - 0.15),
            (0.80 * b, mid),
            (0.38 * b, k + 0.07),
            (0.0, k),
            (-0.38 * b, k + 0.07),
            (-0.80 * b, mid),
            (-0.97 * b, s - 0.15),
            (-b, s),
            (-0.5 * b, s + 0.035),
            (0.0, s + 0.05),
            (0.5 * b, s + 0.035),
        ]
        rings.append([Vector((x, y, z)) for x, z in section])
    start = len(g.faces)
    loft(g, rings, "sail_white", axis=FRONT)
    band_colors = ["roof_coral", "sail_white", "water_deep", "water_deep", "water_deep", "water_deep", "sail_white", "roof_coral", "boardwalk_wood", "boardwalk_wood", "boardwalk_wood", "boardwalk_wood"]
    for u in range(len(stations) - 1):
        for v, color in enumerate(band_colors):
            paint(g, start + u * 12 + v, color)

    # trunk cabin
    def cabin_ring(y: float, wb: float, zt: float) -> list[Vector]:
        zb = 0.80
        return [
            Vector((wb, y, zb)),
            Vector((0.0, y, zb - 0.02)),
            Vector((-wb, y, zb)),
            Vector((-wb, y, zt - 0.10)),
            Vector((-0.75 * wb, y, zt)),
            Vector((0.0, y, zt + 0.02)),
            Vector((0.75 * wb, y, zt)),
            Vector((wb, y, zt - 0.10)),
        ]

    start = len(g.faces)
    loft(g, [cabin_ring(-1.05, 0.50, 0.95), cabin_ring(-0.65, 0.58, 1.24), cabin_ring(1.05, 0.58, 1.24), cabin_ring(1.45, 0.50, 0.95)], "sail_white", axis=FRONT)
    paint(g, start, "shadow_slate", where=lambda c, n: abs(n.x) > 0.8 and c.z > 0.95)

    mast_y = -0.75
    g.tube([(0, mast_y, 0.85), (0, mast_y, 7.55)], [0.06, 0.035], segments=8, material=PAL, color="metal_steel")
    g.tube([(0, mast_y + 0.03, 1.78), (0, 2.85, 1.88)], 0.04, segments=6, material=PAL, color="metal_steel")
    sail(g, (0.0, mast_y + 0.07, 1.86), (0.0, mast_y + 0.07, 7.25), (0.0, 2.70, 1.96), SIDE, "sail_white", belly=0.24, stripe="roof_coral")
    sail(g, (0.0, -3.35, 1.14), (0.0, mast_y - 0.10, 6.90), (0.0, mast_y - 0.45, 1.70), SIDE, "sunset_orange", belly=0.16)
    pennant(g, (0.0, mast_y, 7.55), (0.0, 1.0, 0.0), 0.55, 0.13, "team_sun_yellow", normal=SIDE)
    g.box((0, 3.62, 0.42), (0.03, 0.20, 0.36), PAL, "wood_brown")
    g.bar((0, 3.55, 0.95), (0, 2.95, 1.04), 0.025, PAL, "wood_brown", up_hint=SIDE)
    g.polyline([(0, -3.35, 1.15), (0, mast_y - 0.05, 7.30)], 0.012, PAL, "metal_steel", segments=4)
    g.polyline([(0, 3.40, 1.00), (0, mast_y + 0.03, 7.40)], 0.012, PAL, "metal_steel", segments=4)
    start = len(g.faces)
    g.torus((0.61, 0.25, 1.05), SIDE, 0.17, 0.05, 10, 6, PAL, "roof_coral")
    for j in range(10):
        if j % 2:
            paint(g, start + j * 6, "line_white", end=start + (j + 1) * 6)
    save_prop_geo([("sailboat", g, None)], "sailboat", "帆船")


def build_rock() -> None:
    g = Geo()

    def boulder(center, radii, u_seg: int, v_seg: int, seed: float) -> None:
        cx, cy, cz = center
        rx, ry, rz = radii
        floor = -0.62 * rz
        grid = []
        for k in range(v_seg + 1):
            lat = -0.5 * math.pi + math.pi * k / v_seg
            ring = []
            for j in range(u_seg):
                ang = 2.0 * math.pi * j / u_seg
                lump = 1.0
                if 0 < k < v_seg:
                    lump += 0.16 * math.sin(3.0 * ang + seed) + 0.10 * math.sin(5.0 * ang + 2.3 * seed + 2.0 * lat) + 0.18 * (_hash01(j, k, seed) - 0.5)
                x = rx * math.cos(lat) * math.cos(ang) * lump
                y = ry * math.cos(lat) * math.sin(ang) * lump
                if 0 < k < v_seg:
                    z = max(rz * math.sin(lat) * (0.9 + 0.2 * _hash01(k, j + 7, seed)), floor)
                else:
                    z = max(rz * math.sin(lat), floor)  # poles stay collapsed
                ring.append(Vector((cx + x, cy + y, cz + z)))
            grid.append(ring)
        start = len(g.faces)
        loft(g, grid, "building_mid", axis=UP)
        paint(g, start, "asphalt_light", where=lambda c, n: n.z > 0.55)
        paint(g, start, "shadow_slate", where=lambda c, n: n.z < -0.45)

    boulder((-0.10, 0.05, 0.50), (1.05, 0.85, 0.80), 14, 7, 1.3)
    boulder((0.78, -0.42, 0.26), (0.60, 0.50, 0.42), 10, 5, 4.1)
    boulder((-0.72, 0.62, 0.20), (0.46, 0.40, 0.32), 8, 5, 7.7)
    boulder((0.25, -0.95, 0.07), (0.20, 0.16, 0.12), 6, 4, 2.2)
    boulder((-0.30, -0.85, 0.06), (0.15, 0.13, 0.10), 6, 4, 5.9)
    boulder((1.05, 0.35, 0.08), (0.22, 0.18, 0.13), 6, 4, 9.4)
    boulder((-1.02, -0.25, 0.07), (0.17, 0.15, 0.11), 6, 4, 3.3)
    save_prop_geo([("rock", g, None)], "rock", "礁石")


def build_lifeguard_tower() -> None:
    g = Geo()
    wood, wood_dark = "wood_brown", "wood_dark"

    def leg(sx: float, sy: float, t: float) -> Vector:
        return Vector((sx * (0.98 - 0.18 * t), sy * (0.98 - 0.18 * t), 2.26 * t))

    for sx in (-1.0, 1.0):
        for sy in (-1.0, 1.0):
            g.tube([leg(sx, sy, 0.0), leg(sx, sy, 1.0)], [0.075, 0.065], segments=8, material=PAL, color=wood)
    for a, b in (((-1, -1), (1, -1)), ((-1, 1), (1, 1)), ((-1, -1), (-1, 1)), ((1, -1), (1, 1))):
        g.bar(leg(a[0], a[1], 0.12), leg(b[0], b[1], 0.88), 0.028, PAL, wood_dark, up_hint=UP)
        g.bar(leg(b[0], b[1], 0.12), leg(a[0], a[1], 0.88), 0.028, PAL, wood_dark, up_hint=UP)
    g.box((0, 0, 2.30), (1.08, 1.08, 0.06), PAL, "boardwalk_wood")
    # cabin
    g.box((0, 0.05, 3.16), (0.78, 0.74, 0.80), PAL, "sail_white")
    g.box((0, 0.05, 2.56), (0.80, 0.76, 0.11), PAL, "roof_coral")
    g.box((0, -0.70, 3.42), (0.60, 0.02, 0.34), PAL, "shadow_slate")
    for sx in (-1.0, 1.0):
        g.box((sx * 0.79, 0.05, 3.42), (0.02, 0.50, 0.34), PAL, "shadow_slate")
    g.box((0, 0.80, 3.05), (0.30, 0.02, 0.62), PAL, wood)
    hip_roof(g, (0.0, 0.05), 1.12, 1.08, 3.96, 4.52, 0.45, "roof_coral")
    g.box((0, 0.05, 3.925), (1.12, 1.08, 0.035), PAL, "sail_white")
    # flag
    flag_top = Vector((0.45, 0.05, 5.0))
    g.tube([(0.45, 0.05, 4.40), flag_top], 0.025, segments=6, material=PAL, color="metal_steel")
    pennant(g, flag_top, (1.0, 0.0, 0.0), 0.50, 0.13, "team_red", normal=FRONT)
    # lifebuoy on the front wall
    start = len(g.faces)
    g.torus((0.42, -0.745, 2.82), FRONT, 0.17, 0.05, 10, 6, PAL, "roof_coral")
    for j in range(10):
        if j % 2:
            paint(g, start + j * 6, "line_white", end=start + (j + 1) * 6)
    # ladder
    for sx in (-0.28, 0.28):
        g.bar((sx, -1.48, 0.0), (sx, -1.06, 2.36), 0.035, PAL, wood, up_hint=SIDE)
    for i in range(6):
        t = (i + 0.8) / 6.6
        y, z = -1.48 + 0.42 * t, 2.36 * t
        g.bar((-0.28, y, z), (0.28, y, z), 0.025, PAL, wood_dark, up_hint=FRONT)
    # railing
    posts = [(-1.02, -1.02), (1.02, -1.02), (-1.02, 1.02), (1.02, 1.02), (0.0, 1.02), (-1.02, 0.0), (1.02, 0.0), (-0.42, -1.02), (0.42, -1.02)]
    for x, y in posts:
        g.tube([(x, y, 2.34), (x, y, 3.06)], 0.03, segments=4, material=PAL, color="metal_steel", up_hint=SIDE)
    for a, b in (((-1.02, 1.02), (1.02, 1.02)), ((-1.02, -1.02), (-1.02, 1.02)), ((1.02, -1.02), (1.02, 1.02)), ((-1.02, -1.02), (-0.42, -1.02)), ((0.42, -1.02), (1.02, -1.02))):
        g.bar((a[0], a[1], 3.04), (b[0], b[1], 3.04), 0.028, PAL, "metal_steel", up_hint=UP)
    # rescue board leaning on the left legs
    g.ellipsoid((-1.03, -0.25, 1.02), (0.055, 0.23, 0.98), 8, 5, PAL, "team_sun_yellow", axis=(0.0, -0.2, 0.98), hint=SIDE)
    save_prop_geo([("lifeguard_tower", g, None)], "lifeguard_tower", "救生塔")


def build_cloud() -> None:
    g = Geo()
    puffs = [  # centre, radii, u segments, v segments
        ((0.0, 0.0, 0.25), (2.30, 1.75, 1.45), 12, 6),
        ((-2.60, 0.15, -0.05), (1.80, 1.50, 1.15), 10, 5),
        ((2.55, -0.10, 0.00), (1.85, 1.50, 1.20), 10, 5),
        ((-4.05, -0.10, -0.35), (1.00, 0.95, 0.75), 8, 5),
        ((4.05, 0.10, -0.35), (0.95, 0.90, 0.72), 8, 5),
        ((0.90, -1.20, -0.30), (1.40, 1.05, 0.85), 10, 5),
        ((-1.00, 1.15, -0.25), (1.50, 1.10, 0.90), 10, 5),
    ]
    for centre, radii, u_seg, v_seg in puffs:
        start = len(g.faces)
        g.ellipsoid(centre, radii, u_seg, v_seg, PAL, "line_white", v_start=-0.3)
        paint(g, start, "ocean_foam", where=lambda c, n: n.z < -0.3)
    save_prop_geo([("cloud", g, None)], "cloud", "云朵", mode="center")


# ---------------------------------------------------------------------------
# Neon-city props
# ---------------------------------------------------------------------------


def build_car() -> None:
    g = Geo()
    body, glass = "team_vivid_orange", "shadow_slate"
    wheel_r, arch_r, wheel_z = 0.32, 0.39, 0.32
    wheel_y = (-1.30, 1.32)
    wheel_x = 0.775

    def arch(y: float) -> float:
        for wy in wheel_y:
            d = abs(y - wy)
            if 1e-6 < d < arch_r - 1e-6:
                return wheel_z + math.sqrt(arch_r * arch_r - d * d)
        return 0.0

    stations = [  # y, half width, underside, top, crown
        (-2.15, 0.62, 0.38, 0.62, 0.00),
        (-2.03, 0.78, 0.27, 0.74, 0.01),
        (-1.69, 0.86, 0.21, 0.84, 0.02),
        (-1.534, 0.87, 0.21, 0.86, 0.025),
        (-1.30, 0.87, 0.21, 0.875, 0.03),
        (-1.066, 0.87, 0.21, 0.885, 0.03),
        (-0.91, 0.87, 0.21, 0.89, 0.03),
        (0.93, 0.87, 0.21, 0.90, 0.03),
        (1.086, 0.87, 0.21, 0.90, 0.03),
        (1.32, 0.87, 0.21, 0.895, 0.03),
        (1.554, 0.87, 0.21, 0.885, 0.025),
        (1.71, 0.86, 0.21, 0.87, 0.02),
        (2.03, 0.79, 0.27, 0.80, 0.01),
        (2.15, 0.66, 0.37, 0.68, 0.00),
    ]
    rings = []
    for y, w, zb, zt, crown in stations:
        zl = max(zb, arch(y))
        section = [
            (0.88 * w, zt),
            (w, zt - 0.07),
            (w, zl),
            (0.70 * w, zl),
            (0.66 * w, zb),
            (-0.66 * w, zb),
            (-0.70 * w, zl),
            (-w, zl),
            (-w, zt - 0.07),
            (-0.88 * w, zt),
            (-0.17 * w, zt + 0.85 * crown),
            (0.0, zt + crown),
            (0.17 * w, zt + 0.85 * crown),
        ]
        rings.append([Vector((x, y, z)) for x, z in section])
    start = len(g.faces)
    loft(g, rings, body, axis=FRONT)
    paint(g, start, "line_white", where=lambda c, n: n.z > 0.5 and abs(c.x) < 0.16)
    paint(g, start, "asphalt_dark", where=lambda c, n: n.z < -0.5)

    # greenhouse
    cabin = [(-0.98, 0.80, 0.76, 0.87), (-0.36, 0.80, 0.66, 1.41), (0.55, 0.80, 0.66, 1.44), (1.05, 0.80, 0.68, 1.39), (1.64, 0.80, 0.76, 0.88)]
    rings = []
    for y, wb, wt, zt in cabin:
        section = [
            (wb, 0.80),
            (0.0, 0.78),
            (-wb, 0.80),
            (-wt, zt - 0.05),
            (-0.82 * wt, zt),
            (-0.15, zt + 0.015),
            (0.15, zt + 0.015),
            (0.82 * wt, zt),
            (wt, zt - 0.05),
        ]
        rings.append([Vector((x, y, z)) for x, z in section])
    start = len(g.faces)
    loft(g, rings, glass, axis=FRONT)
    paint(g, start, body, where=lambda c, n: c.z > 1.36)
    paint(g, start, "line_white", where=lambda c, n: c.z > 1.36 and abs(c.x) < 0.16)
    for sx in (-1.0, 1.0):
        e3 = Vector((-sx * 0.2747, 0.0, 0.9615))
        e2 = Vector((0.0, 1.0, 0.0))
        e1 = e2.cross(e3)
        for y in (0.12, 1.00):
            g.oriented_box(Vector((sx * 0.735, y, 1.125)), (e1, e2, e3), (0.014, 0.05, 0.26), PAL, body)

    # wheels: rim face outboard, tyre with a shoulder
    for sx in (-1.0, 1.0):
        for wy in wheel_y:
            centre = Vector((sx * wheel_x, wy, wheel_z))
            start = len(g.faces)
            g.sweep_around(
                centre,
                (sx, 0.0, 0.0),
                [(0.0, 0.095), (0.20, 0.095), (0.215, 0.075), (0.305, 0.09), (0.32, 0.04), (0.32, -0.09), (0.0, -0.09)],
                10,
                PAL,
                "rubber_black",
                closed_profile=False,
            )
            for index in range(start, len(g.faces)):
                pts = [Vector(g.verts[v]) for v in g.faces[index]]
                c = sum(pts, Vector((0.0, 0.0, 0.0))) / len(pts)
                radial = math.hypot(c.y - wy, c.z - wheel_z)
                if radial < 0.19 and (c.x - centre.x) * sx > 0.05:
                    g.face_uv[index] = PALETTE_UV["metal_steel" if (index - start) % 2 == 0 else "metal_dark_steel"]
                elif radial < 0.225 and (c.x - centre.x) * sx > 0.04:
                    g.face_uv[index] = PALETTE_UV["metal_steel"]

    # lights, bumpers, mirrors, spoiler, underglow
    for sx in (-1.0, 1.0):
        g.box((sx * 0.44, -2.135, 0.57), (0.13, 0.03, 0.055), PAL, "neon_yellow")
        g.box((sx * 0.46, 2.135, 0.62), (0.14, 0.03, 0.05), PAL, "neon_red")
        g.box((sx * 0.90, -0.55, 0.99), (0.05, 0.045, 0.045), PAL, body)
        g.box((sx * 0.875, 0.0, 0.235), (0.012, 0.86, 0.02), PAL, "neon_cyan_glow")
        g.box((sx * 0.52, 1.95, 0.97), (0.03, 0.05, 0.08), PAL, "asphalt_dark")
    g.box((0, -2.155, 0.47), (0.26, 0.02, 0.05), PAL, "asphalt_dark")
    g.bar((-0.76, -2.10, 0.33), (0.76, -2.10, 0.33), 0.05, PAL, "asphalt_dark", up_hint=FRONT)
    g.bar((-0.78, 2.10, 0.35), (0.78, 2.10, 0.35), 0.05, PAL, "asphalt_dark", up_hint=FRONT)
    g.box((0, 2.16, 0.50), (0.20, 0.012, 0.055), PAL, "line_white")
    g.box((0, 1.97, 1.06), (0.74, 0.10, 0.022), PAL, body)
    save_prop_geo([("car", g, None)], "car", "汽车")


def build_pedestrian() -> None:
    body = Geo()
    arm = Geo()
    skin, shirt, shorts, hair = "skin_light", "team_cyan", "asphalt_dark", "wood_dark"
    for sx in (-1.0, 1.0):
        x = sx * 0.085
        body.tube(
            [(x, 0.075, 0.05), (x, -0.02, 0.055), (x, -0.155, 0.04)],
            [(0.045, 0.05), (0.052, 0.055), (0.042, 0.032)],
            segments=8,
            material=PAL,
            color="line_white",
            up_hint=SIDE,
        )
        body.tube([(x, 0.0, 0.07), (x, 0.0, 0.20)], [0.05, 0.054], segments=8, material=PAL, color="line_white")
        body.tube([(x, 0.0, 0.19), (x, -0.012, 0.47)], [0.05, 0.064], segments=8, material=PAL, color=skin)
        body.tube([(x, -0.012, 0.43), (x, 0.0, 0.80)], [0.088, 0.102], segments=8, material=PAL, color=shorts)
    body.tube([(0, 0, 0.76), (0, 0, 0.98)], [(0.17, 0.115), (0.165, 0.11)], segments=10, material=PAL, color=shorts, up_hint=SIDE)
    body.tube(
        [(0, 0, 0.95), (0, 0, 1.10), (0, -0.005, 1.27), (0, -0.005, 1.385)],
        [(0.16, 0.108), (0.165, 0.112), (0.178, 0.115), (0.125, 0.09)],
        segments=10,
        material=PAL,
        color=shirt,
        up_hint=SIDE,
    )
    body.tube([(0, 0, 1.12), (0, -0.004, 1.20)], [(0.172, 0.118), (0.181, 0.119)], segments=10, material=PAL, color="line_white", up_hint=SIDE)
    body.tube([(0, -0.005, 1.37), (0, -0.01, 1.47)], [0.052, 0.048], segments=8, material=PAL, color=skin)
    body.ellipsoid((0, -0.012, 1.565), (0.10, 0.112, 0.125), 10, 6, PAL, skin)
    body.ellipsoid((0, 0.0, 1.585), (0.107, 0.118, 0.118), 10, 4, PAL, hair, v_start=0.02)
    for sx in (-1.0, 1.0):
        body.box((sx * 0.04, -0.118, 1.585), (0.014, 0.01, 0.02), PAL, "rubber_black")
    body.ellipsoid((0, -0.128, 1.555), (0.016, 0.02, 0.022), 6, 3, PAL, skin)
    body.box((0, -0.117, 1.515), (0.03, 0.008, 0.007), PAL, "team_red")
    body.box((0, 0.125, 1.17), (0.115, 0.055, 0.15), PAL, "team_vivid_orange")
    # resting arm (the pedestrian's right, -X)
    body.tube([(-0.185, 0, 1.37), (-0.235, 0.0, 1.22)], [0.062, 0.058], segments=8, material=PAL, color=shirt)
    body.tube([(-0.225, 0, 1.26), (-0.25, 0.01, 1.09), (-0.24, -0.035, 0.87)], [0.047, 0.043, 0.036], segments=8, material=PAL, color=skin)
    body.ellipsoid((-0.24, -0.045, 0.80), (0.03, 0.04, 0.06), 6, 4, PAL, skin)

    # waving arm (object origin = shoulder pivot): upper arm out, forearm up
    shoulder = Vector((0.20, 0.0, 1.36))
    arm.tube([shoulder + Vector((-0.03, 0.0, -0.03)), shoulder + Vector((0.07, 0.0, 0.015))], [0.062, 0.058], segments=8, material=PAL, color=shirt)
    arm.tube([shoulder + Vector((0.03, 0.0, 0.0)), shoulder + Vector((0.165, -0.015, 0.03))], [0.05, 0.045], segments=8, material=PAL, color=skin)
    arm.tube([shoulder + Vector((0.165, -0.015, 0.03)), shoulder + Vector((0.185, -0.04, 0.27))], [0.045, 0.036], segments=8, material=PAL, color=skin)
    arm.ellipsoid(shoulder + Vector((0.19, -0.05, 0.345)), (0.032, 0.045, 0.065), 8, 4, PAL, skin, axis=(0.1, -0.1, 1.0), hint=SIDE)
    arm.ellipsoid(shoulder + Vector((0.165, -0.088, 0.32)), (0.016, 0.016, 0.035), 6, 3, PAL, skin)
    save_prop_geo([("pedestrian", body, None), ("Arm", arm, shoulder)], "pedestrian", "行人")


def build_bus_stop() -> None:
    g = Geo()
    g.box((0, 0, 0.04), (2.0, 0.9, 0.04), PAL, "asphalt_light")
    g.box((0, -0.86, 0.088), (2.0, 0.05, 0.012), PAL, "warning_stripe_yellow")
    for x, y in ((-1.85, 0.62), (-0.62, 0.62), (0.62, 0.62), (1.85, 0.62), (-1.85, -0.55), (1.85, -0.55)):
        g.tube([(x, y, 0.08), (x, y, 2.66)], 0.05, segments=6, material=PAL, color="metal_steel")
    # back wall: glass bays with an advertising lightbox in the middle
    for x in (-1.235, 1.235):
        g.box((x, 0.62, 1.30), (0.565, 0.018, 0.85), PAL, "shadow_slate")
    g.box((0, 0.62, 2.22), (1.85, 0.03, 0.04), PAL, "metal_steel")
    g.box((0, 0.60, 1.30), (0.50, 0.035, 0.72), PAL, "building_dark")
    g.box((0, 0.565, 1.30), (0.42, 0.012, 0.64), PAL, "neon_pink_glow")
    for sx in (-1.0, 1.0):
        g.box((sx * 1.85, 0.035, 1.30), (0.018, 0.53, 0.85), PAL, "shadow_slate")
    g.box((-1.87, -0.30, 1.45), (0.012, 0.20, 0.28), PAL, "line_white")
    # bench
    g.box((-0.95, 0.32, 0.50), (0.80, 0.17, 0.03), PAL, "team_sun_yellow")
    g.box((-0.95, 0.52, 0.80), (0.80, 0.025, 0.10), PAL, "team_sun_yellow")
    for x in (-1.60, -0.30):
        g.box((x, 0.32, 0.27), (0.03, 0.14, 0.21), PAL, "metal_dark_steel")
    # curved roof with neon fascia and a light strip underneath
    def roof_z(y: float) -> float:
        return 2.66 + 0.14 * (1.0 - ((y - 0.05) / 0.95) ** 2)

    ys = [-0.90, -0.55, -0.20, 0.15, 0.50, 0.85]
    rings = []
    for x in (-2.0, 2.0):
        rings.append([Vector((x, y, roof_z(y))) for y in reversed(ys)] + [Vector((x, y, roof_z(y) - 0.07)) for y in ys])
    loft(g, rings, "building_dark", axis=SIDE)
    g.box((0, -0.92, 2.60), (2.0, 0.02, 0.035), PAL, "neon_cyan_glow")
    g.box((0, -0.25, 2.70), (1.5, 0.04, 0.012), PAL, "neon_white")
    # stop sign + bin
    g.tube([(1.55, -0.75, 0.08), (1.55, -0.75, 2.45)], 0.035, segments=6, material=PAL, color="metal_steel")
    g.disc((1.55, -0.75, 2.45), FRONT, 0.27, 0.05, 12, PAL, "team_ocean_blue")
    g.disc((1.55, -0.775, 2.45), FRONT, 0.17, 0.03, 10, PAL, "line_white")
    revolve(g, [(0.0, 0.0), (0.16, 0.0), (0.19, 0.55), (0.16, 0.60), (0.0, 0.60)], 8, "metal_dark_steel", center=(1.25, 0.30, 0.08))
    save_prop_geo([("bus_stop", g, None)], "bus_stop", "公交站")


def build_billboard() -> None:
    g = Geo()
    for sx in (-1.6, 1.6):
        g.box((sx, 0, 0.09), (0.32, 0.30, 0.09), PAL, "asphalt_light")
        g.box((sx, 0, 1.95), (0.15, 0.13, 1.95), PAL, "metal_dark_steel")
    g.bar((-1.6, 0, 0.35), (1.6, 0, 2.30), 0.035, PAL, "metal_dark_steel", up_hint=FRONT)
    g.bar((1.6, 0, 0.35), (-1.6, 0, 2.30), 0.035, PAL, "metal_dark_steel", up_hint=FRONT)
    g.bar((-1.6, 0, 2.45), (1.6, 0, 2.45), 0.05, PAL, "metal_dark_steel", up_hint=FRONT)
    # panel body, emissive screen, frame
    g.box((0, 0, 5.20), (3.0, 0.16, 1.50), PAL, "building_dark")
    g.box((0, -0.165, 5.20), (2.72, 0.02, 1.24), GLOW)
    for z in (3.76, 6.64):
        g.box((0, -0.18, z), (3.0, 0.04, 0.06), PAL, "metal_dark_steel")
    for x in (-2.94, 2.94):
        g.box((x, -0.18, 5.20), (0.06, 0.04, 1.38), PAL, "metal_dark_steel")
    # poster art on the screen
    g.disc((1.55, -0.195, 5.45), FRONT, 0.62, 0.03, 12, PAL, "neon_pink_glow")
    g.box((-0.75, -0.195, 5.80), (1.20, 0.015, 0.14), PAL, "building_dark")
    g.box((-0.95, -0.195, 5.35), (1.00, 0.015, 0.11), PAL, "building_dark")
    g.box((-1.15, -0.195, 4.95), (0.80, 0.015, 0.09), PAL, "building_dark")
    g.box((0, -0.195, 4.22), (2.72, 0.015, 0.10), PAL, "neon_purple_glow")
    # back side: dark sheet with ribs
    g.box((0, 0.165, 5.20), (2.85, 0.02, 1.36), PAL, "night_asphalt")
    for x in (-2.1, -0.7, 0.7, 2.1):
        g.box((x, 0.20, 5.20), (0.06, 0.03, 1.36), PAL, "metal_dark_steel")
    # catwalk with railing
    g.box((0, -0.50, 3.62), (2.90, 0.32, 0.035), PAL, "metal_dark_steel")
    g.bar((-2.90, -0.80, 4.25), (2.90, -0.80, 4.25), 0.025, PAL, "metal_steel", up_hint=UP)
    g.bar((-2.90, -0.80, 3.95), (2.90, -0.80, 3.95), 0.02, PAL, "metal_steel", up_hint=UP)
    for i in range(6):
        x = -2.90 + 5.80 * i / 5.0
        g.bar((x, -0.80, 3.64), (x, -0.80, 4.25), 0.022, PAL, "metal_steel", up_hint=FRONT)
    # gooseneck lamps over the top edge
    for x in (-2.0, 0.0, 2.0):
        g.tube([(x, 0.0, 6.70), (x, -0.25, 6.98), (x, -0.58, 6.92)], 0.03, segments=4, material=PAL, color="metal_steel", up_hint=SIDE)
        g.box((x, -0.62, 6.86), (0.13, 0.08, 0.04), PAL, "metal_dark_steel")
        g.box((x, -0.62, 6.815), (0.10, 0.055, 0.012), PAL, "neon_white")
    # ladder behind the right leg
    for x in (1.45, 1.75):
        g.bar((x, 0.20, 0.0), (x, 0.20, 3.60), 0.022, PAL, "metal_steel", up_hint=FRONT)
    for i in range(7):
        z = 0.35 + 0.45 * i
        g.bar((1.45, 0.20, z), (1.75, 0.20, z), 0.018, PAL, "metal_steel", up_hint=FRONT)
    save_prop_geo([("billboard", g, None)], "billboard", "广告塔", emissive=True)


DECOR_BUILDERS = [
    ("tree_palm", build_tree_palm),
    ("tree_pine", build_tree_pine),
    ("lamp_post", build_lamp_post),
    ("beach_umbrella", build_beach_umbrella),
    ("spectator_stand", build_spectator_stand),
    ("neon_sign", build_neon_sign),
    ("sailboat", build_sailboat),
    ("rock", build_rock),
    ("lifeguard_tower", build_lifeguard_tower),
    ("cloud", build_cloud),
    ("car", build_car),
    ("pedestrian", build_pedestrian),
    ("bus_stop", build_bus_stop),
    ("billboard", build_billboard),
]
