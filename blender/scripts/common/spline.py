"""Direct control-point spline sampling shared by validator, exporter & samples.

Blender 5.3's curve mesh evaluation drops ``radius`` and ``tilt``, so every
consumer samples the spline control points directly:

* ``BEZIER``: ``mathutils.geometry.interpolate_bezier`` per segment with linear
  interpolation of ``radius`` and ``tilt`` along the segment parameter ``t``.
* ``POLY``: control points as-is.

Units: positions are converted to world space with ``curve_obj.matrix_world``.
"""

from __future__ import annotations

import bisect
from mathutils import Vector
from mathutils.geometry import interpolate_bezier


def curve_default_subdiv(curve) -> int:
    """Default Bezier segment subdivision (2x resolution_u, min 8 -> 24/segment)."""
    return max(8, int(getattr(curve, "resolution_u", 12) or 12) * 2)


def sample_curve_control_points(curve_obj, subdiv: int | None = None):
    """Dense polyline from control points preserving ``radius`` and ``tilt``.

    Returns ``(points, cyclic)`` where each point is
    ``(world_position, radius, tilt_radians)``.  Never evaluates the curve
    through the depsgraph / curve mesh conversion.
    """
    curve = curve_obj.data
    if len(curve.splines) == 0:
        return [], False
    spline = curve.splines[0]
    mw = curve_obj.matrix_world
    points: list = []

    if spline.type == "BEZIER":
        bps = spline.bezier_points
        n = len(bps)
        if n == 0:
            return [], bool(spline.use_cyclic_u)
        sub = max(2, int(subdiv if subdiv is not None else curve_default_subdiv(curve)))
        seg_count = n if spline.use_cyclic_u else max(0, n - 1)
        for i in range(seg_count):
            b0 = bps[i]
            b1 = bps[(i + 1) % n]
            # interpolate_bezier returns (resolution) points uniformly in t -> [0, 1]
            bez = interpolate_bezier(
                b0.co.copy(),
                b0.handle_right.copy(),
                b1.handle_left.copy(),
                b1.co.copy(),
                sub + 1,
            )
            dr = b1.radius - b0.radius
            dt = b1.tilt - b0.tilt
            for k in range(sub):
                t = k / sub
                points.append((mw @ bez[k], b0.radius + dr * t, b0.tilt + dt * t))
        if not spline.use_cyclic_u and n > 0:
            last = bps[n - 1]
            points.append((mw @ last.co.copy(), last.radius, last.tilt))
    elif spline.type == "POLY":
        for p in spline.points:
            points.append((mw @ Vector(p.co[:3]), float(p.radius), float(p.tilt)))
    else:
        raise ValueError(f"unsupported spline type '{spline.type}'")
    return points, bool(spline.use_cyclic_u)


def build_cumulative_lengths(points: list, cyclic: bool) -> list[float]:
    """Cumulative arc-length at each polyline vertex (last entry = total)."""
    n = len(points)
    cum = [0.0]
    seg_count = n if cyclic else max(0, n - 1)
    for i in range(seg_count):
        a = points[i][0]
        b = points[(i + 1) % n][0]
        cum.append(cum[-1] + (b - a).length)
    return cum


def sample_at_arclength(points: list, cum: list[float], cyclic: bool, s: float):
    """Interpolate ``(position, radius, tilt)`` at arc length ``s``."""
    total = cum[-1]
    if cyclic:
        s = s % total if total > 0 else 0.0
    else:
        s = max(0.0, min(total, s))
    idx = bisect.bisect_right(cum, s) - 1
    idx = max(0, min(idx, len(cum) - 2))
    seg_len = cum[idx + 1] - cum[idx]
    t = 0.0 if seg_len < 1e-12 else (s - cum[idx]) / seg_len
    n = len(points)
    i0 = idx % n
    i1 = (idx + 1) % n
    p0, r0, t0 = points[i0]
    p1, r1, t1 = points[i1]
    return p0.lerp(p1, t), r0 + (r1 - r0) * t, t0 + (t1 - t0) * t


def nearest_arclength(points: list, cum: list[float], cyclic: bool, target: Vector) -> float:
    """Arc-length coordinate of the closest polyline point to ``target``."""
    n = len(points)
    seg_count = n if cyclic else max(0, n - 1)
    best_d2 = float("inf")
    best_s = 0.0
    for i in range(seg_count):
        a = points[i][0]
        b = points[(i + 1) % n][0]
        ab = b - a
        seg2 = ab.length_squared
        t = 0.0 if seg2 < 1e-12 else max(0.0, min(1.0, (target - a).dot(ab) / seg2))
        closest = a + ab * t
        d2 = (target - closest).length_squared
        if d2 < best_d2:
            best_d2 = d2
            best_s = cum[i] + (cum[i + 1] - cum[i]) * t
    return best_s
