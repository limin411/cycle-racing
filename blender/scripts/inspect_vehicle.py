#!/usr/bin/env python3
"""Inspect a vehicle .blend and print a JSON quality report.

Usage::

    blender -b blender/vehicles/road_bike.blend \\
        --python blender/scripts/inspect_vehicle.py -- [--json]

The report is derived from the *geometry and evaluated animation* of the file
(never from generator internals), so the pipeline tests can assert on it:

* ``orientation`` – per mesh object: closed / inverted shells (wrong winding
  would be invisible at runtime because the materials use back-face culling),
* ``rider`` – skinning statistics (blended joints),
* ``clips`` – per NLA clip: feet on the pedals, hands on the handlebar and
  loop closure, measured against the crank / bar geometry of the model itself.
"""

from __future__ import annotations

import json
import math
import sys
from pathlib import Path

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

import bpy  # noqa: E402
from mathutils import Matrix, Vector  # noqa: E402

import lowpoly  # noqa: E402

PEDALING_CLIPS = ("Pedal_Sit", "Pedal_Sprint", "Aero_Tuck")
STATIC_CLIPS = ("Jump_Air", "Hit_Spin", "Celebrate")
#: crank angle (radians) the rider holds while a non-pedalling clip plays
NEUTRAL_CRANK_ANGLE = math.pi * 0.5
FOOT_BALL_FRACTION = 0.7
PALM_FRACTION = 0.6


def _triangles(mesh) -> int:
    return sum(max(0, len(p.vertices) - 2) for p in mesh.polygons)


def _island_bbox_center(mesh, polygon_indices) -> Vector:
    lo = Vector((1e9, 1e9, 1e9))
    hi = Vector((-1e9, -1e9, -1e9))
    for pi in polygon_indices:
        for vi in mesh.polygons[pi].vertices:
            co = mesh.vertices[vi].co
            lo.x, lo.y, lo.z = min(lo.x, co.x), min(lo.y, co.y), min(lo.z, co.z)
            hi.x, hi.y, hi.z = max(hi.x, co.x), max(hi.y, co.y), max(hi.z, co.z)
    return (lo + hi) * 0.5


def pedal_centers(crank_obj) -> dict[str, Vector]:
    """Local pedal centres: the outermost shell on each side of the crank axle."""
    mesh = crank_obj.data
    islands = lowpoly.mesh_islands(mesh)
    centers = [(_island_bbox_center(mesh, isl), isl) for isl in islands]
    result: dict[str, Vector] = {}
    for side, sign in (("left", 1.0), ("right", -1.0)):
        candidates = [(c, isl) for c, isl in centers if c.x * sign > 0.02]
        if not candidates:
            continue
        farthest = max(abs(c.z) for c, _ in candidates)
        outer = [(c, isl) for c, isl in candidates if abs(c.z) >= farthest - 0.01]
        result[side] = max(outer, key=lambda item: _island_volume(mesh, item[1]))[0]
    return result


def _island_volume(mesh, polygon_indices) -> float:
    lo = Vector((1e9, 1e9, 1e9))
    hi = Vector((-1e9, -1e9, -1e9))
    for pi in polygon_indices:
        for vi in mesh.polygons[pi].vertices:
            co = mesh.vertices[vi].co
            lo.x, lo.y, lo.z = min(lo.x, co.x), min(lo.y, co.y), min(lo.z, co.z)
            hi.x, hi.y, hi.z = max(hi.x, co.x), max(hi.y, co.y), max(hi.z, co.z)
    size = hi - lo
    return abs(size.x * size.y * size.z)


def skin_report(rider_obj) -> dict:
    mesh = rider_obj.data
    group_names = {g.index: g.name for g in rider_obj.vertex_groups}
    blended = 0
    max_influences = 0
    unweighted = 0
    for vertex in mesh.vertices:
        influences = [g for g in vertex.groups if g.weight > 0.01]
        max_influences = max(max_influences, len(influences))
        if len(influences) >= 2:
            blended += 1
        if not influences:
            unweighted += 1
    return {
        "vertices": len(mesh.vertices),
        "blendedVertices": blended,
        "maxInfluences": max_influences,
        "unweightedVertices": unweighted,
        "groups": sorted(group_names.values()),
    }


def _isolate_track(arm, name: str):
    tracks = list(arm.animation_data.nla_tracks) if arm.animation_data else []
    for track in tracks:
        track.mute = track.name != name
    return next((t for t in tracks if t.name == name), None)


def _clip_frames(track) -> tuple[int, int]:
    strips = [s for s in track.strips if s.action is not None] or list(track.strips)
    start = int(round(min(s.frame_start for s in strips)))
    end = int(round(max(s.frame_end for s in strips)))
    return start, end


def _pose(arm, frame: int) -> dict[str, Matrix]:
    bpy.context.scene.frame_set(frame)
    bpy.context.view_layer.update()
    world = arm.matrix_world
    return {pb.name: world @ pb.matrix for pb in arm.pose.bones}


def _bone_point(arm, bone_name: str, matrix: Matrix, fraction: float) -> Vector:
    bone = arm.data.bones[bone_name]
    length = bone.length
    return matrix @ Vector((0.0, length * fraction, 0.0))


def motion_report(arm, crank_obj, fork_obj) -> dict:
    crank_world = crank_obj.matrix_world
    pedals = pedal_centers(crank_obj)
    fork_world = fork_obj.matrix_world
    fork_points = [fork_world @ v.co for v in fork_obj.data.vertices]
    report: dict[str, dict] = {}
    for track in list(arm.animation_data.nla_tracks):
        name = track.name
        _isolate_track(arm, name)
        start, end = _clip_frames(track)
        frames = max(1, end - start)
        pedalling = name in PEDALING_CLIPS
        max_foot = 0.0
        max_foot_lateral = 0.0
        max_hand = 0.0
        min_hand_x = 1e9
        first = _pose(arm, start)
        last = _pose(arm, end)
        closure = 0.0
        for bone_name, m0 in first.items():
            m1 = last[bone_name]
            closure = max(closure, max(abs(m0[r][c] - m1[r][c]) for r in range(4) for c in range(4)))
        for frame in range(start, end + 1):
            pose = first if frame == start else _pose(arm, frame)
            angle = (2.0 * math.pi * (frame - start) / frames) if pedalling else NEUTRAL_CRANK_ANGLE
            rotation = crank_world @ Matrix.Rotation(angle, 4, "X")
            for side, foot in (("left", "Foot_L"), ("right", "Foot_R")):
                if side not in pedals:
                    continue
                pedal = rotation @ pedals[side]
                ball = _bone_point(arm, foot, pose[foot], FOOT_BALL_FRACTION)
                max_foot = max(max_foot, math.hypot(ball.y - pedal.y, ball.z - pedal.z))
                max_foot_lateral = max(max_foot_lateral, abs(ball.x - pedal.x))
            if pedalling:
                for side, hand in (("left", "Hand_L"), ("right", "Hand_R")):
                    palm = _bone_point(arm, hand, pose[hand], PALM_FRACTION)
                    min_hand_x = min(min_hand_x, abs(palm.x))
                    nearest = min((palm - p).length for p in fork_points)
                    max_hand = max(max_hand, nearest)
        report[name] = {
            "frames": frames,
            "pedalling": pedalling,
            "maxFootPedalDistance": round(max_foot, 4),
            "maxFootLateral": round(max_foot_lateral, 4),
            "maxHandBarDistance": round(max_hand, 4) if pedalling else None,
            "minHandLateral": round(min_hand_x, 4) if pedalling else None,
            "loopClosureError": round(closure, 6),
        }
    for track in list(arm.animation_data.nla_tracks):
        track.mute = False
    return report


def build_report() -> dict:
    objects = {obj.name: obj for obj in bpy.data.objects}
    root = objects.get("Bike_Root")
    hierarchy = []
    if root is not None:
        stack = [root]
        while stack:
            obj = stack.pop()
            hierarchy.append(obj)
            stack.extend(obj.children)
    meshes = [o for o in hierarchy if o.type == "MESH"]
    orientation = {o.name: lowpoly.orientation_report(o.data) for o in meshes}
    triangles = {o.name: _triangles(o.data) for o in meshes}
    arm = objects.get("Rider_Armature")
    report = {
        "triangles": triangles,
        "totalTriangles": sum(triangles.values()),
        "orientation": orientation,
        "materials": sorted({m.name for o in meshes for m in o.data.materials if m is not None}),
    }
    if arm is not None and objects.get("Rider_Mesh") is not None:
        report["rider"] = skin_report(objects["Rider_Mesh"])
    if arm is not None and objects.get("Crankset") is not None and objects.get("Fork_Handlebar") is not None:
        report["clips"] = motion_report(arm, objects["Crankset"], objects["Fork_Handlebar"])
    return report


def main() -> int:
    report = build_report()
    print("INSPECT_JSON " + json.dumps(report, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
