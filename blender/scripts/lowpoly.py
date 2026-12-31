#!/usr/bin/env python3
"""Low-poly geometry toolkit shared by the formal asset generators.

``create_graybox_samples.MeshBuilder`` builds every face with its own vertices
(flat-shaded boxes / bars).  The formal assets need rounder shapes, so this
module adds a ``Geo`` builder with *shared-vertex* primitives (tubes, lofts,
surfaces of revolution, ellipsoids) that are:

* closed solids with outward winding by construction (no normal recalculation),
* smooth-shaded with a sharp-edge angle (round parts look round, boxes stay
  faceted),
* optionally skinned with per-ring vertex weights (blended joints).

Everything still uses the project palette atlas (``MAT_Palette`` + one UV per
face) and the reserved ``MAT_TeamColor`` material, so no new materials or
textures are introduced.
"""

from __future__ import annotations

import math

from mathutils import Vector

import create_graybox_samples as gray
import generate_palette as gp

PALETTE_UV = gp.PALETTE_UV

Vec = Vector


def _perp(axis: Vector, hint) -> Vector:
    """Unit vector perpendicular to ``axis``, as close to ``hint`` as possible."""
    h = Vector(hint)
    v = h - axis * h.dot(axis)
    if v.length < 1e-6:
        fallback = Vector((1.0, 0.0, 0.0)) if abs(axis.x) < 0.9 else Vector((0.0, 1.0, 0.0))
        v = fallback - axis * fallback.dot(axis)
    return v.normalized()


def frame_for_axis(axis, hint=(0.0, 0.0, 1.0)) -> tuple[Vector, Vector, Vector]:
    """Right-handed frame (e1, e2, axis) with e1 x e2 == axis."""
    a = Vector(axis).normalized()
    e1 = _perp(a, hint)
    e2 = a.cross(e1).normalized()
    return e1, e2, a


def _signed_area(points: list[tuple[float, float]]) -> float:
    area = 0.0
    for i in range(len(points)):
        x0, y0 = points[i]
        x1, y1 = points[(i + 1) % len(points)]
        area += x0 * y1 - x1 * y0
    return 0.5 * area


class Geo:
    """Shared-vertex mesh builder with skin weights and smooth shading."""

    def __init__(self) -> None:
        self.verts: list[tuple[float, float, float]] = []
        self.faces: list[tuple[int, ...]] = []
        self.face_material: list[str] = []
        self.face_uv: list = []
        self.vweights: list[dict[str, float]] = []
        self._weights: dict[str, float] = {}

    # -- skin weights ------------------------------------------------------
    def group(self, *bones: str) -> None:
        """Rigidly bind subsequently created vertices to ``bones``."""
        self._weights = {b: 1.0 for b in bones}
        if len(bones) > 1:
            share = 1.0 / len(bones)
            self._weights = {b: share for b in bones}

    def blend(self, weights: dict[str, float]) -> None:
        """Blend subsequently created vertices across several bones."""
        total = sum(weights.values())
        if total <= 0.0:
            raise ValueError("blend weights must be positive")
        self._weights = {k: v / total for k, v in weights.items() if v > 0.0}

    def _push_weights(self, weights: dict[str, float] | None) -> None:
        if weights is not None:
            self.blend(weights)

    # -- low level ---------------------------------------------------------
    def vert(self, co) -> int:
        self.verts.append((float(co[0]), float(co[1]), float(co[2])))
        self.vweights.append(dict(self._weights))
        return len(self.verts) - 1

    def face(self, indices, material: str, color: str | None = None) -> None:
        ids: list[int] = []
        for i in indices:
            if not ids or ids[-1] != i:
                ids.append(i)
        if len(ids) > 1 and ids[0] == ids[-1]:
            ids.pop()
        if len(ids) < 3:
            return
        self.faces.append(tuple(ids))
        self.face_material.append(material)
        self.face_uv.append(PALETTE_UV[color] if color else None)

    def triangle_count(self) -> int:
        return sum(max(0, len(f) - 2) for f in self.faces)

    # -- generic surface ---------------------------------------------------
    def surface(
        self,
        grid,
        material: str,
        color: str | None = None,
        loop_u: bool = False,
        cap_start: bool = False,
        cap_end: bool = False,
        weights: list[dict[str, float]] | None = None,
    ) -> None:
        """Skin a grid of points ``grid[u][v]``.

        ``u`` runs along the path (rings), ``v`` around each ring.  Rings must
        be ordered counter-clockwise in the right-handed frame
        ``(n1, n2 = tangent x n1)``; collapsed rings / columns become poles.
        """
        rows = [[Vector(p) for p in ring] for ring in grid]
        u_count = len(rows)
        v_count = len(rows[0])
        idx: list[list[int]] = [[-1] * v_count for _ in range(u_count)]
        previous_weights = dict(self._weights)
        for u in range(u_count):
            ring = rows[u]
            if len(ring) != v_count:
                raise ValueError("surface rows must have equal length")
            collapsed = all((p - ring[0]).length < 1e-7 for p in ring)
            self._push_weights(weights[u] if weights else None)
            for v in range(v_count):
                if collapsed and v > 0:
                    idx[u][v] = idx[u][0]
                else:
                    idx[u][v] = self.vert(ring[v])
        self._weights = previous_weights
        for v in range(v_count):
            first = rows[0][v]
            if all((rows[u][v] - first).length < 1e-7 for u in range(u_count)):
                for u in range(1, u_count):
                    idx[u][v] = idx[0][v]
        last_u = u_count if loop_u else u_count - 1
        for u in range(last_u):
            u2 = (u + 1) % u_count
            for v in range(v_count):
                v2 = (v + 1) % v_count
                self.face((idx[u][v], idx[u][v2], idx[u2][v2], idx[u2][v]), material, color)
        if not loop_u:
            if cap_start:
                self.face(list(reversed(idx[0])), material, color)
            if cap_end:
                self.face(idx[-1], material, color)

    # -- primitives --------------------------------------------------------
    def tube(
        self,
        points,
        radii,
        segments: int = 8,
        material: str = "MAT_Palette",
        color: str | None = None,
        cap_start: bool = True,
        cap_end: bool = True,
        up_hint=(0.0, 0.0, 1.0),
        weights: list[dict[str, float]] | None = None,
        phase: float = 0.0,
        closed: bool = False,
    ) -> None:
        """Round / elliptical tube through ``points``.

        ``radii`` is a number, a list of numbers or a list of ``(rx, ry)``
        pairs (rx along the transported ``up_hint`` axis).  ``closed=True``
        joins the last point back to the first (no caps).
        """
        pts = [Vector(p) for p in points]
        count = len(pts)
        if count < 2:
            return
        if isinstance(radii, (int, float)):
            radii = [float(radii)] * count
        radii = [
            (float(r), float(r)) if isinstance(r, (int, float)) else (float(r[0]), float(r[1]))
            for r in radii
        ]
        if len(radii) != count:
            raise ValueError("tube radii length must match points")

        def tangent(i: int) -> Vector:
            if closed:
                a = pts[(i - 1) % count]
                b = pts[(i + 1) % count]
                return ((b - pts[i]).normalized() + (pts[i] - a).normalized()).normalized()
            if i == 0:
                return (pts[1] - pts[0]).normalized()
            if i == count - 1:
                return (pts[-1] - pts[-2]).normalized()
            return ((pts[i + 1] - pts[i]).normalized() + (pts[i] - pts[i - 1]).normalized()).normalized()

        tangents = [tangent(i) for i in range(count)]
        n1 = _perp(tangents[0], up_hint)
        frames: list[tuple[Vector, Vector, float]] = []
        for i in range(count):
            t = tangents[i]
            if i > 0:
                q = tangents[i - 1].rotation_difference(t)
                n1 = q @ n1
                n1 = (n1 - t * n1.dot(t)).normalized()
            n2 = t.cross(n1)
            miter = 1.0
            if closed or 0 < i < count - 1:
                d0 = (pts[i] - pts[(i - 1) % count]).normalized()
                d1 = (pts[(i + 1) % count] - pts[i]).normalized()
                half = math.acos(max(-1.0, min(1.0, d0.dot(d1)))) * 0.5
                miter = 1.0 / max(0.55, math.cos(half))
            frames.append((n1, n2, miter))
        seam_twist = 0.0
        if closed:
            # parallel transport does not close on its own: spread the leftover
            # twist over the whole loop so the seam is not pinched
            carried = frames[-1][0]
            q = tangents[-1].rotation_difference(tangents[0])
            carried = (q @ carried)
            carried = (carried - tangents[0] * carried.dot(tangents[0])).normalized()
            seam_twist = math.atan2(carried.cross(frames[0][0]).dot(tangents[0]), carried.dot(frames[0][0]))
        grid: list[list[Vector]] = []
        for i in range(count):
            n1, n2, miter = frames[i]
            rx, ry = radii[i]
            ring = []
            for j in range(segments):
                ang = phase + 2.0 * math.pi * j / segments - seam_twist * (i / count)
                ring.append(pts[i] + n1 * (math.cos(ang) * rx * miter) + n2 * (math.sin(ang) * ry * miter))
            grid.append(ring)
        if closed:
            self.surface(grid, material, color, loop_u=True, weights=weights)
        else:
            self.surface(grid, material, color, cap_start=cap_start, cap_end=cap_end, weights=weights)

    def sweep_around(
        self,
        center,
        axis,
        profile,
        segments: int,
        material: str = "MAT_Palette",
        color: str | None = None,
        closed_profile: bool = True,
        hint=(0.0, 0.0, 1.0),
        start_angle: float = 0.0,
    ) -> None:
        """Revolve a ``(radius, height)`` profile around ``axis`` through ``center``.

        ``closed_profile=True`` sweeps a closed cross-section (ring / torus);
        ``False`` sweeps an open profile (disc / hub / bottle) whose ends are
        capped automatically, with ``radius == 0`` ends collapsing to poles.
        """
        c = Vector(center)
        e1, e2, ax = frame_for_axis(axis, hint)
        prof = [(float(r), float(z)) for r, z in profile]
        # frame along the path is (n1 = radial, n2 = tangent x n1 = -axis)
        if _signed_area([(r, -z) for r, z in prof]) < 0.0:
            prof = list(reversed(prof))
        grid: list[list[Vector]] = []
        for j in range(segments):
            ang = start_angle + 2.0 * math.pi * j / segments
            radial = e1 * math.cos(ang) + e2 * math.sin(ang)
            grid.append([c + radial * r + ax * z for r, z in prof])
        self.surface(grid, material, color, loop_u=True)

    def disc(
        self,
        center,
        axis,
        radius: float,
        length: float,
        segments: int = 12,
        material: str = "MAT_Palette",
        color: str | None = None,
        radius_top: float | None = None,
        hint=(0.0, 0.0, 1.0),
    ) -> None:
        """Solid cylinder / cone frustum centred on ``center`` along ``axis``."""
        r1 = radius if radius_top is None else radius_top
        half = length * 0.5
        self.sweep_around(
            center,
            axis,
            [(0.0, -half), (radius, -half), (r1, half), (0.0, half)],
            segments,
            material,
            color,
            closed_profile=False,
            hint=hint,
        )

    def ring(
        self,
        center,
        axis,
        r_inner: float,
        r_outer: float,
        half_thickness: float,
        segments: int = 16,
        material: str = "MAT_Palette",
        color: str | None = None,
        hint=(0.0, 0.0, 1.0),
    ) -> None:
        """Flat washer / annulus around ``axis``."""
        h = half_thickness
        self.sweep_around(
            center,
            axis,
            [(r_inner, -h), (r_outer, -h), (r_outer, h), (r_inner, h)],
            segments,
            material,
            color,
            closed_profile=True,
            hint=hint,
        )

    def torus(
        self,
        center,
        axis,
        major_radius: float,
        minor_radius: float,
        major_segments: int = 24,
        minor_segments: int = 6,
        material: str = "MAT_Palette",
        color: str | None = None,
        hint=(0.0, 0.0, 1.0),
        minor_y_scale: float = 1.0,
    ) -> None:
        """Torus around ``axis`` (optionally squashed along the axis)."""
        prof = []
        for k in range(minor_segments):
            b = 2.0 * math.pi * k / minor_segments
            prof.append((major_radius + minor_radius * math.cos(b), minor_radius * math.sin(b) * minor_y_scale))
        self.sweep_around(center, axis, prof, major_segments, material, color, closed_profile=True, hint=hint)

    def ellipsoid(
        self,
        center,
        radii,
        u_segments: int = 10,
        v_segments: int = 6,
        material: str = "MAT_Palette",
        color: str | None = None,
        axis=(0.0, 0.0, 1.0),
        hint=(1.0, 0.0, 0.0),
        v_start: float = -0.5,
        v_end: float = 0.5,
    ) -> None:
        """Ellipsoid (or a latitude band of one) around ``axis``.

        ``v_start`` / ``v_end`` are fractions of the pole-to-pole sweep
        (``-0.5`` = bottom pole, ``0.5`` = top pole); a band is capped flat.
        """
        c = Vector(center)
        e1, e2, ax = frame_for_axis(axis, hint)
        rx, ry, rz = (float(r) for r in radii)
        grid: list[list[Vector]] = []
        for k in range(v_segments + 1):
            frac = v_start + (v_end - v_start) * k / v_segments
            lat = math.pi * frac
            ring = []
            for j in range(u_segments):
                ang = 2.0 * math.pi * j / u_segments
                ring.append(
                    c
                    + e1 * (math.cos(ang) * math.cos(lat) * rx)
                    + e2 * (math.sin(ang) * math.cos(lat) * ry)
                    + ax * (math.sin(lat) * rz)
                )
            grid.append(ring)
        pole_lo = abs(v_start + 0.5) < 1e-6
        pole_hi = abs(v_end - 0.5) < 1e-6
        self.surface(grid, material, color, cap_start=not pole_lo, cap_end=not pole_hi)

    def box(self, center, half, material: str = "MAT_Palette", color: str | None = None) -> None:
        """Axis-aligned solid box with shared vertices."""
        cx, cy, cz = center
        hx, hy, hz = half
        grid = []
        for z in (cz - hz, cz + hz):
            grid.append(
                [
                    Vector((cx + hx, cy - hy, z)),
                    Vector((cx + hx, cy + hy, z)),
                    Vector((cx - hx, cy + hy, z)),
                    Vector((cx - hx, cy - hy, z)),
                ]
            )
        # rings are CCW around +Z (n1 = +X, n2 = +Y)
        self.surface(grid, material, color, cap_start=True, cap_end=True)

    def oriented_box(self, center, basis, half, material: str = "MAT_Palette", color: str | None = None) -> None:
        """Box with explicit right-handed basis (e1, e2, e3)."""
        e1, e2, e3 = (Vector(b) for b in basis)
        c = Vector(center)
        hx, hy, hz = half
        grid = []
        for s in (-1.0, 1.0):
            grid.append(
                [
                    c + e1 * hx - e2 * hy + e3 * (s * hz),
                    c + e1 * hx + e2 * hy + e3 * (s * hz),
                    c - e1 * hx + e2 * hy + e3 * (s * hz),
                    c - e1 * hx - e2 * hy + e3 * (s * hz),
                ]
            )
        self.surface(grid, material, color, cap_start=True, cap_end=True)

    def bar(
        self,
        p0,
        p1,
        half: float,
        material: str = "MAT_Palette",
        color: str | None = None,
        up_hint=(0.0, 0.0, 1.0),
        half_end: float | None = None,
    ) -> None:
        """Square-section bar between two points (optionally tapered)."""
        scale = math.sqrt(2.0)
        self.tube(
            [p0, p1],
            [half * scale, (half if half_end is None else half_end) * scale],
            segments=4,
            material=material,
            color=color,
            up_hint=up_hint,
            phase=math.pi * 0.25,
        )

    def polyline(
        self,
        points,
        radius: float,
        material: str = "MAT_Palette",
        color: str | None = None,
        segments: int = 4,
        closed: bool = False,
        up_hint=(0.0, 0.0, 1.0),
    ) -> None:
        """Thin tube along a polyline (cables, chains, bars); closed loops supported."""
        self.tube(
            points,
            radius,
            segments=segments,
            material=material,
            color=color,
            up_hint=up_hint,
            closed=closed,
        )

    # -- output ------------------------------------------------------------
    def to_object(
        self,
        name: str,
        mat_lookup: dict,
        parent=None,
        location=(0.0, 0.0, 0.0),
        collection=None,
        smooth_angle: float = 50.0,
    ):
        import bpy  # local import: module is also imported outside Blender for tests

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
            for li in poly.loop_indices:
                uv_layer.data[li].uv = (float(uv[0]), float(uv[1]))

        me.validate()
        me.update()
        if smooth_angle is not None:
            for poly in me.polygons:
                poly.use_smooth = True
            me.set_sharp_from_angle(angle=math.radians(smooth_angle))
            me.update()

        ob = bpy.data.objects.new(name, me)
        (collection or bpy.context.scene.collection).objects.link(ob)
        ob.location = location
        if parent is not None:
            ob.parent = parent

        groups: dict[str, list[tuple[int, float]]] = {}
        for index, weights in enumerate(self.vweights):
            for bone, weight in weights.items():
                groups.setdefault(bone, []).append((index, weight))
        for bone, entries in groups.items():
            vg = ob.vertex_groups.new(name=bone)
            for index, weight in entries:
                vg.add([index], weight, "REPLACE")
        return ob


# ---------------------------------------------------------------------------
# Inspection helpers (used by the pipeline tests)
# ---------------------------------------------------------------------------


def mesh_islands(mesh) -> list[list[int]]:
    """Connected components (by shared vertices) of a mesh, as polygon index lists."""
    parent = list(range(len(mesh.vertices)))

    def find(i: int) -> int:
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    for poly in mesh.polygons:
        verts = list(poly.vertices)
        root = find(verts[0])
        for v in verts[1:]:
            other = find(v)
            if other != root:
                parent[other] = root
    islands: dict[int, list[int]] = {}
    for poly in mesh.polygons:
        islands.setdefault(find(poly.vertices[0]), []).append(poly.index)
    return list(islands.values())


def island_signed_volume(mesh, polygon_indices) -> float:
    """Signed volume of an island (positive = outward-facing closed shell)."""
    volume = 0.0
    for pi in polygon_indices:
        poly = mesh.polygons[pi]
        pts = [mesh.vertices[v].co for v in poly.vertices]
        for k in range(1, len(pts) - 1):
            volume += pts[0].dot(pts[k].cross(pts[k + 1])) / 6.0
    return volume


def island_is_closed(mesh, polygon_indices) -> bool:
    """True when every edge of the island is shared by exactly two faces."""
    counts: dict[tuple[int, int], int] = {}
    for pi in polygon_indices:
        verts = list(mesh.polygons[pi].vertices)
        for k in range(len(verts)):
            a, b = verts[k], verts[(k + 1) % len(verts)]
            key = (a, b) if a < b else (b, a)
            counts[key] = counts.get(key, 0) + 1
    return all(c == 2 for c in counts.values())


def orientation_report(mesh) -> dict:
    """Summarise closed / inverted islands of a mesh."""
    islands = mesh_islands(mesh)
    inverted = 0
    open_islands = 0
    for polygon_indices in islands:
        if not island_is_closed(mesh, polygon_indices):
            open_islands += 1
            continue
        if island_signed_volume(mesh, polygon_indices) < 0.0:
            inverted += 1
    return {
        "islands": len(islands),
        "invertedIslands": inverted,
        "openIslands": open_islands,
    }
