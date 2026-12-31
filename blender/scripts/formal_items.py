#!/usr/bin/env python3
"""Formal gameplay items and party hats (remodeled with the ``Geo`` toolkit).

Every prop is assembled from closed, outward-facing ``Geo`` shells (bevelled
lofts, lathed bodies, lofted peels), so the runtime back-face culling never
shows a hole and the pipeline shell check passes.

Origin rules:

* ``item_box`` floats and spins, so it is centred on its bounding box.
* ``item_banana`` / ``item_cone`` are grounded (``Z = 0``) and centred in XY.
* the party hats sit on the rider's helmet: ``Z = 0`` is the mount point and
  the helmet axis is ``X = Y = 0`` with the hat front facing ``-Y``.  Hats
  with a visor or a tail are not symmetric, so they are saved with an explicit
  pivot (the ``origin`` slot of ``save_prop_geo``): the *world* bounding box
  stays centred (validator rule) while the mesh origin stays on the helmet.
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
from formal_props import PALETTE_UV, PROPS_DIR, save_prop_geo  # noqa: E402
from lowpoly import Geo  # noqa: E402

PAL = "MAT_Palette"
SQRT2 = math.sqrt(2.0)
HAT_PIVOT = Vector((0.0, 0.0, 0.0))


# ---------------------------------------------------------------------------
# Local Geo helpers (same conventions as ``lowpoly.Geo``)
# ---------------------------------------------------------------------------


def _signed_area(points: list[tuple[float, float]]) -> float:
    area = 0.0
    for i in range(len(points)):
        x0, y0 = points[i]
        x1, y1 = points[(i + 1) % len(points)]
        area += x0 * y1 - x1 * y0
    return 0.5 * area


def _skin(
    g: Geo,
    rows,
    color: str | None = None,
    color_for=None,
    *,
    loop_u: bool = False,
    cap_start: bool = False,
    cap_end: bool = False,
) -> None:
    """``Geo.surface`` with a per-face colour (``color_for(u, v)``).

    ``u`` indexes the rows (along the path), ``v`` the points around a row;
    rows must run counter-clockwise around the direction of travel and
    collapsed rows / columns become poles, exactly like ``Geo.surface``.
    """
    pts = [[Vector(p) for p in row] for row in rows]
    u_count = len(pts)
    v_count = len(pts[0])
    idx = [[-1] * v_count for _ in range(u_count)]
    for u, row in enumerate(pts):
        if len(row) != v_count:
            raise ValueError("rows must have equal length")
        collapsed = all((p - row[0]).length < 1e-7 for p in row)
        for v in range(v_count):
            idx[u][v] = idx[u][0] if (collapsed and v > 0) else g.vert(row[v])
    for v in range(v_count):
        if all((pts[u][v] - pts[0][v]).length < 1e-7 for u in range(u_count)):
            for u in range(1, u_count):
                idx[u][v] = idx[0][v]

    def face_color(u: int, v: int) -> str:
        return color_for(u, v) if color_for is not None else color

    last_u = u_count if loop_u else u_count - 1
    for u in range(last_u):
        u2 = (u + 1) % u_count
        for v in range(v_count):
            v2 = (v + 1) % v_count
            g.face((idx[u][v], idx[u][v2], idx[u2][v2], idx[u2][v]), PAL, face_color(u, v))
    if not loop_u:
        if cap_start:
            g.face(list(reversed(idx[0])), PAL, face_color(0, 0))
        if cap_end:
            g.face(idx[-1], PAL, face_color(max(0, u_count - 2), 0))


def _revolve(
    g: Geo,
    profile,
    segments: int,
    bands=None,
    color: str | None = None,
    *,
    sx: float = 1.0,
    sy: float = 1.0,
    closed: bool = False,
    start_angle: float = 0.0,
) -> None:
    """Revolve a ``(radius, height)`` profile around +Z as ONE closed shell.

    ``closed=False`` sweeps an open profile whose two ends must sit on the
    axis (they collapse to poles); ``closed=True`` sweeps a closed cross
    section (band / ring).  ``bands`` holds one palette name per profile
    segment, ``sx`` / ``sy`` squash the result into an ellipse.
    """
    prof = [(float(r), float(z)) for r, z in profile]
    count = len(prof) if closed else len(prof) - 1
    cols = list(bands) if bands is not None else [color] * count
    if len(cols) != count:
        raise ValueError("one colour per profile segment is required")
    if _signed_area([(r, -z) for r, z in prof]) < 0.0:
        prof.reverse()
        cols.reverse()
    rows = []
    for j in range(segments):
        ang = start_angle + 2.0 * math.pi * j / segments
        ca, sa = math.cos(ang) * sx, math.sin(ang) * sy
        rows.append([(ca * r, sa * r, z) for r, z in prof])
    _skin(g, rows, color_for=lambda u, v: cols[v % count], loop_u=True)


def _round_rect(half_x: float, half_y: float, radius: float, corner_segments: int = 2):
    """Counter-clockwise (seen from +Z) outline of a rounded rectangle."""
    pts = []
    for cx, cy, a0 in ((1.0, 1.0, 0.0), (-1.0, 1.0, 90.0), (-1.0, -1.0, 180.0), (1.0, -1.0, 270.0)):
        ox = cx * (half_x - radius)
        oy = cy * (half_y - radius)
        for k in range(corner_segments + 1):
            a = math.radians(a0 + 90.0 * k / corner_segments)
            pts.append((ox + radius * math.cos(a), oy + radius * math.sin(a)))
    return pts


def _save(g: Geo, prop_id: str, display_name: str, mode: str = "bottom", pivot: Vector | None = None) -> None:
    save_prop_geo([(prop_id, g, pivot)], prop_id, display_name, mode=mode)
    print(f"[item] {prop_id}: {g.triangle_count()} tris")


# ---------------------------------------------------------------------------
# item_box: floating gift / question crate
# ---------------------------------------------------------------------------

BOX_HALF = 0.30
BOX_BEVEL = 0.036
BOX_CORNER = 0.062


def _crate_body(g: Geo, color: str) -> None:
    """Rounded cube: bevelled edges with support rings so faces stay flat."""
    a, e, s = BOX_HALF, BOX_BEVEL, 0.03
    k = 1.0 - math.sqrt(0.5)
    levels = [
        (-a, e + s),
        (-a, e),
        (-a + e * k, e * k),
        (-a + e, 0.0),
        (-a + e + s, 0.0),
        (a - e - s, 0.0),
        (a - e, 0.0),
        (a - e * k, e * k),
        (a, e),
        (a, e + s),
    ]
    rows = []
    for z, inset in levels:
        half = a - inset
        rows.append([(x, y, z) for x, y in _round_rect(half, half, max(BOX_CORNER - inset, 0.01), 2)])
    _skin(g, rows, color=color, cap_start=True, cap_end=True)


def _crate_ribbon(g: Geo, plane: str, offset: float, half_thick: float, half_width: float, color: str) -> None:
    """Flat band wrapped around the crate in the XZ (``plane='x'``) or YZ plane."""
    centre = BOX_HALF + offset
    outline = _round_rect(centre, centre, BOX_BEVEL + offset, 2)
    if plane == "x":  # loop in the XZ plane, width along Y
        points = [(x, 0.0, z) for x, z in outline]
        up_hint = (0.0, 1.0, 0.0)
    else:  # loop in the YZ plane, width along X
        points = [(0.0, y, z) for y, z in outline]
        up_hint = (1.0, 0.0, 0.0)
    g.tube(
        points,
        [(half_width * SQRT2, half_thick * SQRT2)] * len(points),
        segments=4,
        color=color,
        up_hint=up_hint,
        phase=math.pi * 0.25,
        closed=True,
    )


def _crate_bow(g: Geo, center: Vector, color: str) -> None:
    """Two puffy ribbon loops and a knot on the lid."""
    stations = 10
    for sign in (1.0, -1.0):
        points = []
        for i in range(stations):
            phi = 2.0 * math.pi * i / stations
            out = 0.5 * (1.0 - math.cos(phi))  # 0 at the knot, 1 at the far end
            points.append(
                center
                + Vector((sign * 0.188 * out, 0.088 * math.sin(phi) * (0.3 + 0.7 * out), 0.082 * out ** 1.3))
            )
        g.tube(points, [(0.031, 0.035)] * stations, segments=5, color=color, up_hint=(0.0, 0.0, 1.0), closed=True)
    g.ellipsoid(center + Vector((0.0, 0.0, 0.014)), (0.056, 0.062, 0.050), 8, 4, PAL, color)


def _question_badge(g: Geo, normal, badge: str, mark: str) -> None:
    """Round badge with a chunky '?' on one vertical face of the crate."""
    n = Vector(normal)
    up = Vector((0.0, 0.0, 1.0))
    right = up.cross(n)
    # domed badge: flat back inside the crate, soft rounded rim
    g.sweep_around(
        n * (BOX_HALF + 0.004),
        n,
        [(0.0, -0.012), (0.152, -0.012), (0.152, 0.004), (0.140, 0.017), (0.118, 0.021), (0.0, 0.021)],
        14,
        PAL,
        badge,
        closed_profile=False,
        hint=(0.0, 0.0, 1.0),
    )
    face = n * (BOX_HALF + 0.025)

    def place(s: float, t: float, lift: float = 0.0) -> Vector:
        return face + right * s + up * t + n * lift

    hook = []
    for deg in (200.0, 140.0, 80.0, 20.0, -40.0):
        a = math.radians(deg)
        hook.append(place(0.060 * math.cos(a), 0.062 + 0.060 * math.sin(a), 0.004))
    hook += [place(0.022, -0.020, 0.004), place(0.0, -0.044, 0.004), place(0.0, -0.064, 0.004)]
    g.tube(
        hook,
        [(0.011 * SQRT2, 0.019 * SQRT2)] * len(hook),
        segments=4,
        color=mark,
        up_hint=n,
        phase=math.pi * 0.25,
    )
    g.oriented_box(place(0.0, -0.108, 0.004), (right, up, n), (0.022, 0.022, 0.011), PAL, mark)


def build_item_box() -> None:
    g = Geo()
    body, ribbon = "team_sun_yellow", "team_red"
    _crate_body(g, body)
    _crate_ribbon(g, "x", 0.002, 0.012, 0.056, ribbon)
    _crate_ribbon(g, "y", 0.005, 0.014, 0.056, ribbon)
    _crate_bow(g, Vector((0.0, 0.0, BOX_HALF + 0.030)), ribbon)
    for normal in ((1.0, 0.0, 0.0), (-1.0, 0.0, 0.0), (0.0, 1.0, 0.0), (0.0, -1.0, 0.0)):
        _question_badge(g, normal, "team_neon_purple", "line_white")
    _save(g, "item_box", "派对道具箱", mode="center")


# ---------------------------------------------------------------------------
# item_banana: banana-peel hazard
# ---------------------------------------------------------------------------

# (radius, height, half width, half thickness) along one peel flap, from the
# fruit stub out over the road to the curled-up tip
PEEL_PROFILE = [
    (0.040, 0.100, 0.050, 0.024),
    (0.095, 0.130, 0.076, 0.029),
    (0.165, 0.116, 0.090, 0.030),
    (0.235, 0.070, 0.094, 0.028),
    (0.305, 0.037, 0.086, 0.026),
    (0.372, 0.027, 0.070, 0.023),
    (0.428, 0.050, 0.050, 0.019),
    (0.462, 0.100, 0.026, 0.011),
]


def _peel_flap(g: Geo, azimuth: float, reach: float, skin: str, inner: str, tip: str) -> None:
    """One splayed peel strip: a trough-shaped loft lying on the road."""
    ca, sa = math.cos(azimuth), math.sin(azimuth)
    radial = Vector((ca, sa, 0.0))
    side = Vector((sa, -ca, 0.0))  # = tangent x up, keeps the rows CCW
    up = Vector((0.0, 0.0, 1.0))
    path = [(r * reach, z) for r, z, _w, _t in PEEL_PROFILE]
    rows = []
    for i, (r, z, w, th) in enumerate(PEEL_PROFILE):
        r *= reach
        p0 = path[max(i - 1, 0)]
        p1 = path[min(i + 1, len(path) - 1)]
        tr, tz = p1[0] - p0[0], p1[1] - p0[1]
        length = math.hypot(tr, tz)
        tr, tz = tr / length, tz / length
        normal = radial * (-tz) + up * tr  # in-plane, pointing up
        centre = radial * r + up * z
        # trough cross-section: concave pale inner face, rounded yellow rims
        section = (
            (-0.15 * th, 0.0),
            (0.85 * th, 0.55 * w),
            (0.55 * th, 0.92 * w),
            (-0.10 * th, w),
            (-0.70 * th, 0.70 * w),
            (-th, 0.0),
            (-0.70 * th, -0.70 * w),
            (-0.10 * th, -w),
            (0.55 * th, -0.92 * w),
            (0.85 * th, -0.55 * w),
        )
        rows.append([centre + normal * a + side * b for a, b in section])

    def face_color(u: int, v: int) -> str:
        if v in (0, 9):
            return inner
        return tip if u == len(rows) - 2 else skin

    _skin(g, rows, color_for=face_color, cap_start=True, cap_end=True)


def build_item_banana() -> None:
    g = Geo()
    skin, inner, tip = "team_sun_yellow", "sand", "wood_dark"
    # exposed fruit stub with the stem on top
    g.tube([(0, 0, -0.004), (0, 0, 0.085), (0, 0, 0.140), (0, 0, 0.172)], [0.080, 0.076, 0.060, 0.038], segments=8, color=inner)
    g.tube([(0, 0, 0.160), (0, 0, 0.198), (0, 0, 0.222)], [0.022, 0.020, 0.028], segments=6, color=tip)
    for k, (jitter, reach) in enumerate(((0.0, 1.0), (9.0, 0.94), (-7.0, 1.03), (5.0, 0.97))):
        _peel_flap(g, math.radians(90.0 * k + jitter), reach, skin, inner, tip)
    _save(g, "item_banana", "香蕉皮")


# ---------------------------------------------------------------------------
# item_cone: traffic cone
# ---------------------------------------------------------------------------


def build_item_cone() -> None:
    g = Geo()
    orange, white, black = "team_vivid_orange", "line_white", "rubber_black"
    # rounded rubber base slab
    rows = []
    for half, radius, z in ((0.215, 0.058, 0.0), (0.215, 0.058, 0.026), (0.197, 0.046, 0.044)):
        rows.append([(x, y, z) for x, y in _round_rect(half, half, radius, 2)])
    _skin(g, rows, color=black, cap_start=True, cap_end=True)

    # lathed body: flared collar, two reflective stripes, open top
    def radius_at(z: float) -> float:
        return 0.128 - 0.166 * (z - 0.078)

    profile = [(0.0, 0.030), (0.150, 0.030), (0.152, 0.050), (0.128, 0.078)]
    bands = [orange, orange, orange]
    for z, color in ((0.200, orange), (0.320, white), (0.420, orange), (0.530, white), (0.645, orange)):
        profile.append((radius_at(z), z))
        bands.append(color)
    profile += [(0.034, 0.686), (0.026, 0.700), (0.024, 0.672), (0.0, 0.672)]
    bands += [orange, orange, black, black]
    _revolve(g, profile, 16, bands)
    _save(g, "item_cone", "路障雪糕筒")


# ---------------------------------------------------------------------------
# Party hats (origin = helmet mount point, front faces -Y)
# ---------------------------------------------------------------------------


def build_hat_crown() -> None:
    g = Geo()
    gold, rim, jewel, pearl = "team_gold", "team_sun_yellow", "team_red", "line_white"
    # flared band with a rolled lower rim
    band = [(0.100, 0.0), (0.122, 0.0), (0.131, 0.016), (0.126, 0.034), (0.134, 0.088), (0.116, 0.088)]
    _revolve(g, band, 10, [gold, rim, rim, gold, gold, gold], closed=True)
    for k in range(5):
        ang = math.radians(54.0 + 72.0 * k)  # one point faces -Y
        radial = Vector((math.cos(ang), math.sin(ang), 0.0))
        up = Vector((0.0, 0.0, 1.0))
        base = radial * 0.119 + up * 0.074
        tip = radial * 0.133 + up * 0.236
        g.tube(
            [base, tip],
            [(0.012 * SQRT2, 0.043 * SQRT2), (0.005 * SQRT2, 0.006 * SQRT2)],
            segments=4,
            color=gold,
            up_hint=radial,
            phase=math.pi * 0.25,
        )
        g.ellipsoid(tip + up * 0.008, (0.022, 0.022, 0.022), 6, 4, PAL, pearl)
        g.ellipsoid(radial * 0.128 + up * 0.050, (0.027, 0.019, 0.013), 4, 2, PAL, jewel, axis=radial, hint=(0.0, 0.0, 1.0))
    _save(g, "hat_crown", "派对皇冠", pivot=HAT_PIVOT)


def _cap_visor(g: Geo, color: str, rx: float, ry: float) -> None:
    """Rounded, drooping peak hugging the front of the cap."""
    half_w, length = 0.134, 0.172
    stations = 8
    rows = []
    for i in range(stations + 1):
        x = -half_w + 2.0 * half_w * i / stations
        k = max(0.0, 1.0 - (x / half_w) ** 2)  # 1 on the centre line, 0 at the tips
        y_root = -ry * math.sqrt(max(0.0, 1.0 - (x / rx) ** 2)) + 0.040
        y_front = y_root - length * k ** 0.55
        z_root = 0.036 - 0.014 * (x / half_w) ** 2

        def point(d: float, lift: float, y_shift: float = 0.0):
            y = y_root + (y_front - y_root) * d
            z = z_root - 0.026 * d ** 1.3 * k ** 0.5
            thick = (0.030 - 0.012 * d) * k ** 0.4
            return (x, y + y_shift, z + lift * thick)

        rows.append(
            [
                point(1.0, 0.0, 0.008 * k ** 0.5),  # rounded front edge
                point(0.94, -0.5),
                point(0.5, -0.5),
                point(0.0, -0.5),
                point(0.0, 0.5),
                point(0.5, 0.5),
                point(0.94, 0.5),
            ]
        )
    _skin(g, rows, color=color)


def build_hat_cap() -> None:
    g = Geo()
    red, white, yellow = "team_red", "line_white", "team_sun_yellow"
    rx, ry, rz = 0.150, 0.162, 0.172
    # dome: slightly flat-topped profile, longer front to back
    profile = [(0.0, 0.0)]
    for deg in (0.0, 17.0, 34.0, 51.0, 68.0, 82.0):
        a = math.radians(deg)
        profile.append((rx * math.cos(a), rz * math.sin(a) ** 0.9))
    profile.append((0.0, rz))
    _revolve(g, profile, 14, [red] * (len(profile) - 1), sy=ry / rx)
    # white band around the base
    band = [(0.955 * rx, 0.004), (1.022 * rx, 0.004), (1.022 * rx, 0.048), (0.955 * rx, 0.048)]
    _revolve(g, band, 14, [white] * 4, sy=ry / rx, closed=True)
    _cap_visor(g, yellow, rx, ry)
    g.ellipsoid((0.0, 0.0, rz - 0.004), (0.032, 0.032, 0.018), 6, 3, PAL, yellow)
    _save(g, "hat_cap", "鸭舌帽", pivot=HAT_PIVOT)


def build_hat_helmet() -> None:
    g = Geo()
    shell, tail, white, dark = "team_cyan", "team_ocean_blue", "line_white", "rubber_black"
    # lofted aero shell, nose (-Y) to tail (+Y): (y, half width, height)
    stations = [
        (-0.180, 0.056, 0.050),
        (-0.160, 0.098, 0.096),
        (-0.125, 0.124, 0.132),
        (-0.075, 0.138, 0.156),
        (-0.015, 0.144, 0.168),
        (0.050, 0.141, 0.166),
        (0.110, 0.127, 0.150),
        (0.165, 0.104, 0.124),
        (0.210, 0.076, 0.096),
        (0.245, 0.044, 0.062),
        (0.270, 0.016, 0.028),
    ]
    # section angles: the two faces around the crown line form the stripe
    angles = (180.0, 156.0, 134.0, 116.0, 100.0, 80.0, 64.0, 46.0, 24.0, 0.0)
    rows = []
    for y, w, h in stations:
        row = []
        for deg in angles:
            c, s = math.cos(math.radians(deg)), math.sin(math.radians(deg))
            row.append((w * math.copysign(abs(c) ** 0.85, c), y, h * abs(s) ** 0.9))
        rows.append(row)

    def face_color(u: int, v: int) -> str:
        if u >= 6:
            return tail
        if v == 4 and 1 <= u <= 5:
            return white
        return shell

    _skin(g, rows, color_for=face_color, cap_start=True, cap_end=True)
    def shell_height(x: float, y: float) -> float:
        """Height of the lofted shell above ``(x, y)`` (linear between stations)."""
        for (y0, w0, h0), (y1, w1, h1) in zip(stations, stations[1:]):
            if y0 <= y <= y1:
                t = (y - y0) / (y1 - y0)
                w = w0 + (w1 - w0) * t
                h = h0 + (h1 - h0) * t
                c = min(1.0, abs(x) / w) ** (1.0 / 0.85)
                return h * math.sqrt(max(0.0, 1.0 - c * c)) ** 0.9
        return 0.0

    # vents either side of the stripe, half sunk into the shell
    for sx in (-1.0, 1.0):
        for y in (-0.064, 0.044):
            x = sx * 0.070
            z = shell_height(x, y)
            dx = (shell_height(x + 0.01, y) - shell_height(x - 0.01, y)) / 0.02
            dy = (shell_height(x, y + 0.01) - shell_height(x, y - 0.01)) / 0.02
            normal = Vector((-dx, -dy, 1.0)).normalized()
            g.ellipsoid((x, y, z), (0.048, 0.021, 0.012), 6, 3, PAL, dark, axis=normal, hint=(0.0, 1.0, 0.0))
    # short dark peak and a red tail light
    g.ellipsoid((0.0, -0.172, 0.026), (0.088, 0.058, 0.017), 8, 3, PAL, dark)
    g.ellipsoid((0.0, 0.266, 0.026), (0.020, 0.014, 0.016), 6, 3, PAL, "team_red")
    _save(g, "hat_helmet", "骑行头盔", pivot=HAT_PIVOT)


def build_hat_bunny() -> None:
    g = Geo()
    pink, white = "team_pink", "line_white"
    band = [(0.118, 0.0), (0.136, 0.0), (0.143, 0.012), (0.144, 0.028), (0.138, 0.044), (0.122, 0.050)]
    _revolve(g, band, 16, [pink] * len(band), closed=True)
    for sx in (1.0, -1.0):
        path = [
            (sx * 0.066, 0.0, 0.030),
            (sx * 0.080, 0.0, 0.110),
            (sx * 0.094, 0.0, 0.200),
            (sx * 0.106, 0.0, 0.280),
            (sx * 0.114, 0.0, 0.336),
            (sx * 0.117, 0.0, 0.364),
        ]
        radii = [(0.022, 0.028), (0.024, 0.045), (0.024, 0.058), (0.023, 0.056), (0.018, 0.043), (0.007, 0.015)]
        g.tube(path, radii, segments=8, color=white, up_hint=(0.0, 1.0, 0.0))
        # pink inner ear on the front (-Y) face
        inner_path = [(x, y - 0.019, z) for x, y, z in path[1:5]]
        inner_radii = [(0.007 * SQRT2, 0.62 * r[1] * SQRT2) for r in radii[1:5]]
        g.tube(inner_path, inner_radii, segments=4, color=pink, up_hint=(0.0, 1.0, 0.0), phase=math.pi * 0.25)
    _save(g, "hat_bunny", "兔耳发箍", pivot=HAT_PIVOT)


ITEM_BUILDERS = [
    ("item_box", build_item_box),
    ("item_banana", build_item_banana),
    ("item_cone", build_item_cone),
    ("hat_crown", build_hat_crown),
    ("hat_cap", build_hat_cap),
    ("hat_helmet", build_hat_helmet),
    ("hat_bunny", build_hat_bunny),
]
