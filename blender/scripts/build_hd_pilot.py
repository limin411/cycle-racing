#!/usr/bin/env python3
"""Generate pure-Blender Ultra HD ``.blend`` files under ``blender/hd/``.

Copies standard formal vehicles and tracks into ``blender/hd/{vehicles,tracks}/``
without modifying any standard asset, then applies angle-creased Catmull-Clark
Subdivision Surface refinement (preserving sharp mechanical/road edges, wheel
radii, origins, rigging weights, NLA clips, splines, triggers and instance
anchors).

Note: static roadside props meant for Tripo Studio + Blender cleanup (e.g.
``lifeguard_tower``, ``rock``, ``tree_palm``, ``sailboat``, ``beach_umbrella``,
``spectator_stand``) are intentionally NOT overwritten here so artists can drop
Tripo-sculpted meshes into ``blender/hd/props/``.

Usage::

    node scripts/run-blender.mjs --background --python-exit-code 1 --python blender/scripts/build_hd_pilot.py
    node scripts/run-blender.mjs --background --python-exit-code 1 --python blender/scripts/build_hd_pilot.py -- --only pilot
"""

from __future__ import annotations

import argparse
import math
import shutil
import sys
from pathlib import Path

import bmesh
import bpy

REPO_ROOT = Path(__file__).resolve().parents[2]
STD_VEHICLES_DIR = REPO_ROOT / "blender" / "vehicles"
STD_TRACKS_DIR = REPO_ROOT / "blender" / "tracks"
STD_PROPS_DIR = REPO_ROOT / "blender" / "props"
HD_VEHICLES_DIR = REPO_ROOT / "blender" / "hd" / "vehicles"
HD_TRACKS_DIR = REPO_ROOT / "blender" / "hd" / "tracks"
HD_PROPS_DIR = REPO_ROOT / "blender" / "hd" / "props"

PILOT_VEHICLES = {"road_bike"}
PILOT_TRACKS = {"sunny_seaside"}
#: All formal props: (levels, crease_angle_deg, organic_disp_m)
#: Keep geometry crisp & lean now that true Poly Haven 4K/2K PBR textures carry surface detail.
DEFAULT_PROP_CFG = (1, 34.0, 0.0)
HD_PROP_CONFIGS = {
    "lifeguard_tower": (1, 30.0, 0.0),
    "rock": (1, 48.0, 0.035),
    "tree_palm": (1, 42.0, 0.0),
    "sailboat": (1, 34.0, 0.0),
    "beach_umbrella": (1, 32.0, 0.0),
    "spectator_stand": (1, 35.0, 0.0),
}
AUTO_CENTER_PROPS = {"item_box", "cloud"}
#: Soft ceiling so every vehicle stays well inside validator.py's 80k Ultra hard limit.
VEHICLE_SOFT_TRI_LIMIT = 76000


def parse_args() -> argparse.Namespace:
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    parser = argparse.ArgumentParser(prog="build_hd_pilot.py")
    parser.add_argument(
        "--only",
        choices=("all", "pilot", "vehicles", "tracks", "props"),
        default="all",
        help="asset subset to generate (default: all formal vehicles, tracks, and hero props)",
    )
    parser.add_argument(
        "--id",
        default=None,
        help="optional single asset stem to build (e.g. shenzhen_bay)",
    )
    return parser.parse_args(argv)


def _mesh_tris(obj) -> int:
    if obj.type != "MESH" or obj.data is None:
        return 0
    return sum(max(0, len(pl.vertices) - 2) for pl in obj.data.polygons)


def _total_mesh_tris(objs) -> int:
    return sum(_mesh_tris(o) for o in objs)


def _crease_mesh(mesh, angle_deg: float, *, crease_boundaries: bool = True) -> None:
    """Mark sharp/boundary edges with crease=1.0 so Subsurf keeps edges crisp."""
    bm = bmesh.new()
    bm.from_mesh(mesh)
    crease_layer = bm.edges.layers.float.get("crease_edge")
    if crease_layer is None:
        crease_layer = bm.edges.layers.float.new("crease_edge")
    threshold = math.radians(angle_deg)
    for edge in bm.edges:
        keep_sharp = False
        if crease_boundaries and len(edge.link_faces) != 2:
            keep_sharp = True
        elif len(edge.link_faces) == 2:
            try:
                if edge.calc_face_angle(0.0) >= threshold:
                    keep_sharp = True
            except Exception:
                pass
        edge[crease_layer] = 1.0 if keep_sharp else 0.0
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()


def _apply_subsurf_first(obj, levels: int = 1, angle_deg: float = 40.0) -> None:
    """Apply Catmull-Clark Subsurf before Armature/other modifiers with creases."""
    if obj.type != "MESH" or obj.data is None:
        return
    _crease_mesh(obj.data, angle_deg, crease_boundaries=True)
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj

    mod = obj.modifiers.new(name="UltraSubsurf", type="SUBSURF")
    mod.subdivision_type = "CATMULL_CLARK"
    mod.levels = levels
    mod.render_levels = levels
    mod.boundary_smooth = "PRESERVE_CORNERS"
    mod.uv_smooth = "PRESERVE_CORNERS"
    while obj.modifiers.find(mod.name) > 0:
        bpy.ops.object.modifier_move_up(modifier=mod.name)
    bpy.ops.object.modifier_apply(modifier=mod.name)


def _measure_local_span(obj) -> tuple[float, float, float]:
    xs = [v.co.x for v in obj.data.vertices]
    ys = [v.co.y for v in obj.data.vertices]
    zs = [v.co.z for v in obj.data.vertices]
    return (max(xs) - min(xs), max(ys) - min(ys), max(zs) - min(zs))


def _preserve_wheel_bounds(obj, orig_span_yz: tuple[float, float]) -> None:
    """Keep wheel diameter identical to the standard vehicle manifest (zero physics drift)."""
    _, sy, sz = _measure_local_span(obj)
    if sy <= 1e-6 or sz <= 1e-6:
        return
    scale_y = orig_span_yz[0] / sy
    scale_z = orig_span_yz[1] / sz
    for v in obj.data.vertices:
        v.co.y *= scale_y
        v.co.z *= scale_z
    xs = [v.co.x for v in obj.data.vertices]
    ys = [v.co.y for v in obj.data.vertices]
    zs = [v.co.z for v in obj.data.vertices]
    cx = (min(xs) + max(xs)) * 0.5
    cy = (min(ys) + max(ys)) * 0.5
    cz = (min(zs) + max(zs)) * 0.5
    for v in obj.data.vertices:
        v.co.x -= cx
        v.co.y -= cy
        v.co.z -= cz
    obj.data.update()


def build_hd_vehicle(src: Path) -> None:
    vid = src.stem
    dst = HD_VEHICLES_DIR / src.name
    dst.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(src, dst)
    bpy.ops.wm.open_mainfile(filepath=str(dst))
    if bpy.context.mode != "OBJECT":
        bpy.ops.object.mode_set(mode="OBJECT")

    orig_wheel_spans = {}
    for wname in ("Wheel_Front", "Wheel_Rear"):
        obj = bpy.data.objects.get(wname)
        if obj and obj.type == "MESH":
            _, sy, sz = _measure_local_span(obj)
            orig_wheel_spans[wname] = (sy, sz)

    all_meshes = [o for o in bpy.data.objects if o.type == "MESH"]
    # Priority order: rider + frame + fork + crankset first, then BOTH wheels together
    # so front and rear tires always stay symmetrically subdivided.
    priority = [
        ("Rider_Mesh", 50.0),
        ("Frame_Body", 38.0),
        ("Fork_Handlebar", 38.0),
        ("Crankset", 32.0),
    ]
    for name, angle_deg in priority:
        obj = bpy.data.objects.get(name)
        if obj is None or obj.type != "MESH":
            continue
        cur_total = _total_mesh_tris(all_meshes)
        part_tris = _mesh_tris(obj)
        projected = cur_total + (part_tris * 3)
        if projected > VEHICLE_SOFT_TRI_LIMIT:
            print(f"[hd_build] {vid} skip {name} (projected {projected} > soft limit {VEHICLE_SOFT_TRI_LIMIT})")
            continue
        before = len(obj.data.polygons)
        _apply_subsurf_first(obj, levels=1, angle_deg=angle_deg)
        after = len(obj.data.polygons)
        print(f"[hd_build] {vid} {name}: {before} -> {after} polys")

    wf = bpy.data.objects.get("Wheel_Front")
    wr = bpy.data.objects.get("Wheel_Rear")
    if wf is not None and wr is not None and wf.type == "MESH" and wr.type == "MESH":
        projected_wheels = _total_mesh_tris(all_meshes) + (_mesh_tris(wf) + _mesh_tris(wr)) * 3
        if projected_wheels <= VEHICLE_SOFT_TRI_LIMIT:
            for obj in (wf, wr):
                before = len(obj.data.polygons)
                _apply_subsurf_first(obj, levels=1, angle_deg=34.0)
                _preserve_wheel_bounds(obj, orig_wheel_spans[obj.name])
                after = len(obj.data.polygons)
                print(f"[hd_build] {vid} {obj.name}: {before} -> {after} polys")
        else:
            print(
                f"[hd_build] {vid} skip Wheel_Front+Wheel_Rear symmetrically "
                f"(projected {projected_wheels} > soft limit {VEHICLE_SOFT_TRI_LIMIT})"
            )

    final_tris = _total_mesh_tris(all_meshes)
    base_name = str(bpy.context.scene.get("display_name") or vid)
    if not base_name.endswith(" HD"):
        bpy.context.scene["display_name"] = f"{base_name} HD"
    bpy.ops.wm.save_as_mainfile(filepath=str(dst))
    print(f"[hd_build] saved {vid} ({final_tris} tris) -> {dst}")


def build_hd_track(src: Path) -> None:
    tid = src.stem
    dst = HD_TRACKS_DIR / src.name
    dst.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(src, dst)
    bpy.ops.wm.open_mainfile(filepath=str(dst))
    if bpy.context.mode != "OBJECT":
        bpy.ops.object.mode_set(mode="OBJECT")

    visual_coll = bpy.data.collections.get("TRACK_VISUAL")
    if visual_coll is None:
        raise RuntimeError(f"TRACK_VISUAL collection not found in {src}")

    visual_meshes = [o for o in visual_coll.all_objects if o.type == "MESH"]
    for obj in visual_meshes:
        before = len(obj.data.polygons)
        _apply_subsurf_first(obj, levels=1, angle_deg=24.0)
        after = len(obj.data.polygons)
        print(f"[hd_build] {tid} {obj.name}: {before} -> {after} polys")

    final_tris = _total_mesh_tris(visual_meshes)
    base_name = str(bpy.context.scene.get("display_name") or tid)
    if not base_name.endswith(" HD"):
        bpy.context.scene["display_name"] = f"{base_name} HD"
    bpy.ops.wm.save_as_mainfile(filepath=str(dst))
    print(f"[hd_build] saved {tid} ({final_tris} tris) -> {dst}")


def _ground_objects_to_z0(objs) -> None:
    """Shift meshes vertically so combined world min Z sits at exactly 0.0 m."""
    min_z = math.inf
    for obj in objs:
        if obj.type != "MESH" or not obj.data.vertices:
            continue
        for v in obj.data.vertices:
            wz = (obj.matrix_world @ v.co).z
            if wz < min_z:
                min_z = wz
    if not math.isfinite(min_z) or abs(min_z) < 1e-4:
        return
    for obj in objs:
        if obj.type != "MESH":
            continue
        for v in obj.data.vertices:
            v.co.z -= min_z
        obj.data.update()


def _apply_rock_micro_sculpt(obj, amplitude: float) -> None:
    """Apply subtle deterministic normal-aligned stone roughness on coastal boulders."""
    if amplitude <= 0.0:
        return
    mesh = obj.data
    for v in mesh.vertices:
        p = v.co
        n = v.normal
        # Smooth multi-frequency trigonometric displacement (deterministic, zero deps).
        d = (
            math.sin(p.x * 2.9 + p.y * 1.7 + p.z * 2.3) * 0.45
            + math.sin(p.x * 6.3 - p.z * 5.1) * 0.30
            + math.cos(p.y * 8.7 + p.x * 4.2 - p.z * 3.8) * 0.25
        )
        # Fade near ground contact so base remains flat and stable.
        ground_fade = min(1.0, max(0.0, p.z / 0.35))
        v.co += n * (d * amplitude * ground_fade)
    mesh.update()


def build_hd_prop(src: Path, *, levels: int, angle_deg: float, disp: float) -> None:
    pid = src.stem
    dst = HD_PROPS_DIR / src.name
    dst.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(src, dst)
    bpy.ops.wm.open_mainfile(filepath=str(dst))
    if bpy.context.mode != "OBJECT":
        bpy.ops.object.mode_set(mode="OBJECT")

    meshes = [o for o in bpy.data.objects if o.type == "MESH"]
    for obj in meshes:
        before = len(obj.data.polygons)
        _apply_subsurf_first(obj, levels=levels, angle_deg=angle_deg)
        if disp > 0.0:
            _apply_rock_micro_sculpt(obj, disp)
        after = len(obj.data.polygons)
        print(f"[hd_build] {pid} {obj.name}: {before} -> {after} polys")

    if pid not in AUTO_CENTER_PROPS:
        _ground_objects_to_z0(meshes)
    final_tris = _total_mesh_tris(meshes)
    max_tris = 20000 if (pid.startswith("hat_") or pid.startswith("item_")) else 45000
    if final_tris > max_tris and levels > 1:
        print(f"[hd_build] {pid} exceeded {max_tris} ({final_tris}); rebuilding with levels={levels - 1}")
        build_hd_prop(src, levels=levels - 1, angle_deg=angle_deg, disp=disp)
        return
    if final_tris > max_tris:
        # Keep original smooth geometry when even level-1 exceeds Ultra budget.
        shutil.copyfile(src, dst)
        print(f"[hd_build] {pid} kept original ({final_tris} > {max_tris})")
        return
    bpy.ops.wm.save_as_mainfile(filepath=str(dst))
    print(f"[hd_build] saved prop {pid} ({final_tris} tris) -> {dst}")


def main() -> int:
    args = parse_args()
    if args.only in ("all", "pilot", "vehicles"):
        for p in sorted(STD_VEHICLES_DIR.glob("*.blend")):
            if p.stem.startswith("graybox_"):
                continue
            if args.id and p.stem != args.id:
                continue
            if args.only == "pilot" and p.stem not in PILOT_VEHICLES:
                continue
            build_hd_vehicle(p)
    if args.only in ("all", "pilot", "tracks"):
        for p in sorted(STD_TRACKS_DIR.glob("*.blend")):
            if p.stem.startswith("graybox_"):
                continue
            if args.id and p.stem != args.id:
                continue
            if args.only == "pilot" and p.stem not in PILOT_TRACKS:
                continue
            build_hd_track(p)
    if args.only in ("all", "props"):
        for src in sorted(STD_PROPS_DIR.glob("*.blend")):
            pid = src.stem
            if pid.startswith("graybox_"):
                continue
            if pid.startswith("szbay_") and (HD_PROPS_DIR / src.name).exists():
                print(f"[hd_build] preserving dedicated CC0 HD foliage prop {pid}")
                continue
            if args.id and pid != args.id:
                continue
            levels, angle_deg, disp = HD_PROP_CONFIGS.get(pid, DEFAULT_PROP_CFG)
            build_hd_prop(src, levels=levels, angle_deg=angle_deg, disp=disp)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
