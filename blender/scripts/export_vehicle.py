#!/usr/bin/env python3
"""Export a Blender vehicle (.blend) to vehicle.glb + vehicle_manifest.json.

Usage::

    /Applications/Blender.app/Contents/MacOS/Blender \\
      -b blender/vehicles/road_racer.blend \\
      --python blender/scripts/export_vehicle.py \\
      -- --id road_racer --out build/raw/vehicles/road_racer

Blender 5.3 notes:
* Layered / slotted Actions do not reliably expose a flat legacy F-Curve list;
  this script never reads that legacy collection.  Animation durations are read
  from NLA Track strips ``(frame_end - frame_start) / fps``.  (Authoring scripts
  should create F-Curves via the layered Action API
  ``action.fcurve_ensure_for_datablock(...)`` / layers / slots.)
* ``export_rest_position_armature=True`` prevents the current frame pose from
  polluting the rest pose, and ``export_def_bones=True`` strips IK / control
  bones from the exported skeleton.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

import bpy  # noqa: E402
from common import validator as V  # noqa: E402
from common.blender_util import idprop_get, resolve_out_target  # noqa: E402
from common.coords import vec3_b2t  # noqa: E402

SCHEMA_VERSION = 1

#: loop flags for the 6 standard animations (03 §3.3)
ANIMATION_LOOP = {
    "Pedal_Sit": True,
    "Pedal_Sprint": True,
    "Aero_Tuck": True,
    "Jump_Air": False,
    "Hit_Spin": False,
    "Celebrate": True,
}

#: fallback baseSpeedRef values (04 §4.2)
BASE_SPEED_FALLBACK = {
    "Pedal_Sit": 14.0,
    "Pedal_Sprint": 20.0,
}

EXPECTED_NODES = {
    "root": "Bike_Root",
    "wheelFront": "Wheel_Front",
    "wheelRear": "Wheel_Rear",
    "forkHandlebar": "Fork_Handlebar",
    "crankset": "Crankset",
    "mountHat": "Mount_Hat",
    "mountFxBoost": "Mount_FX_Boost",
}


def parse_args() -> argparse.Namespace:
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    parser = argparse.ArgumentParser(prog="export_vehicle.py")
    parser.add_argument("--id", required=True, dest="vehicle_id", help="vehicle id (e.g. road_racer)")
    parser.add_argument("--out", required=True, help="output directory (or .glb path)")
    parser.add_argument("--display-name", default=None, help="display name override")
    parser.add_argument(
        "--profile",
        choices=V.VALIDATION_PROFILES,
        default="standard",
        help="validation triangle budget profile (default: standard)",
    )
    return parser.parse_args(argv)


def _wheel_radius(wheel_obj, depsgraph) -> float:
    bounds = V.local_bbox_bounds(wheel_obj, depsgraph)
    if bounds is None:
        return 0.0
    mn, mx = bounds
    return round((mx.z - mn.z) / 2.0, 4)


def collect_animations(arm_obj, scene) -> dict:
    """Read animation metadata from NLA Tracks only (no legacy F-Curve access)."""
    animations: dict = {}
    base_fps = scene.render.fps_base or 1.0
    fps = scene.render.fps / base_fps
    ad = arm_obj.animation_data
    tracks = list(ad.nla_tracks) if ad is not None else []
    for track in tracks:
        strips = list(track.strips)
        action_strips = [s for s in strips if s.action is not None]
        active_strips = action_strips or strips
        if not active_strips:
            continue
        frame_start = min(s.frame_start for s in active_strips)
        frame_end = max(s.frame_end for s in active_strips)
        duration = round((frame_end - frame_start) / fps, 3) if fps > 0 else 0.0
        entry: dict = {
            "duration": duration,
            "loop": bool(ANIMATION_LOOP.get(track.name, False)),
        }
        # baseSpeedRef: prefer NLA Track / Action custom property "base_speed_ref"
        base_speed = idprop_get(track, "base_speed_ref")
        if base_speed is None:
            for strip in action_strips:
                base_speed = idprop_get(strip.action, "base_speed_ref")
                if base_speed is not None:
                    break
        if base_speed is None:
            base_speed = BASE_SPEED_FALLBACK.get(track.name)
        if base_speed is not None:
            entry["baseSpeedRef"] = round(float(base_speed), 3)
        animations[track.name] = entry
    return animations


def build_manifest(vehicle_id: str, display_name: str, scene) -> dict:
    objects = {obj.name: obj for obj in bpy.data.objects}
    depsgraph = bpy.context.evaluated_depsgraph_get()

    bike_root = objects["Bike_Root"]
    wheel_front = objects["Wheel_Front"]
    wheel_rear = objects["Wheel_Rear"]
    crankset = objects["Crankset"]
    arm = objects["Rider_Armature"]

    hierarchy = V.iter_hierarchy(bike_root)
    meshes = [o for o in hierarchy if o.type == "MESH"]

    wheel_radius_front = _wheel_radius(wheel_front, depsgraph)
    wheel_radius_rear = _wheel_radius(wheel_rear, depsgraph)

    wf_pos = wheel_front.matrix_world.translation
    wr_pos = wheel_rear.matrix_world.translation
    # Horizontal distance along the forward axis (Blender forward = -Y)
    wheelbase = round(abs(wf_pos.y - wr_pos.y), 4)

    # Crankset world origin relative to Bike_Root, converted to Three.js space
    rel_crank = bike_root.matrix_world.inverted() @ crankset.matrix_world.translation
    crank_center = vec3_b2t(rel_crank)

    # Measure overall bounds in REST pose so stacked NLA tracks at the current
    # frame cannot distort the reported model length / height.
    rest_restore = None
    if arm.type == "ARMATURE":
        rest_restore = arm.data.pose_position
        arm.data.pose_position = "REST"
        bpy.context.view_layer.update()
        depsgraph = bpy.context.evaluated_depsgraph_get()
    min_b, max_b = V.world_bbox(meshes, depsgraph)
    if min_b is not None and max_b is not None:
        length = round(max_b.y - min_b.y, 4)  # Blender Y is the forward/back axis
        height = round(max_b.z - min_b.z, 4)
    else:  # pragma: no cover - validator already rejects empty vehicles
        length = 0.0
        height = 0.0
    if rest_restore is not None:
        arm.data.pose_position = rest_restore
        bpy.context.view_layer.update()

    triangles = V.count_triangles(meshes, depsgraph)
    deform_bones = [b for b in arm.data.bones if b.use_deform] if arm.type == "ARMATURE" else []

    return {
        "schemaVersion": SCHEMA_VERSION,
        "id": vehicle_id,
        "displayName": display_name,
        "modelFile": "vehicle.glb",
        "stats": {
            "triangles": triangles,
            "bones": len(deform_bones),
        },
        "metrics": {
            "wheelRadiusFront": wheel_radius_front,
            "wheelRadiusRear": wheel_radius_rear,
            "wheelbase": wheelbase,
            "crankCenter": crank_center,
            "length": length,
            "height": height,
        },
        "nodes": dict(EXPECTED_NODES),
        "teamColorMaterial": V.TEAM_COLOR_MATERIAL,
        "hiddenInLobby": bool(
            idprop_get(bike_root, "hidden_in_lobby")
            or idprop_get(scene, "hidden_in_lobby")
        ),
        "animations": collect_animations(arm, scene),
    }


def main() -> int:
    args = parse_args()

    # 1. Reset to OBJECT mode so hierarchy objects are visible / selectable
    V.ensure_object_mode()

    # 2. Validator gate (exit code 1 on any ERROR)
    report = V.validate_vehicle(profile=args.profile)
    report.print_report()
    if not report.ok:
        print("[export_vehicle] validation FAILED — aborting export", file=sys.stderr)
        return 1

    out_dir, glb_name = resolve_out_target(args.out, "vehicle.glb")
    out_dir.mkdir(parents=True, exist_ok=True)
    glb_path = out_dir / glb_name

    scene = bpy.context.scene
    bike_root = bpy.data.objects["Bike_Root"]
    display_name = (
        args.display_name
        or idprop_get(bike_root, "display_name")
        or idprop_get(scene, "display_name")
        or args.vehicle_id
    )

    # 3. Auto-measure physical / render parameters
    manifest = build_manifest(args.vehicle_id, str(display_name), scene)
    manifest["modelFile"] = glb_name

    # 4. Select Bike_Root + entire hierarchy and export GLB
    hierarchy = V.iter_hierarchy(bike_root)
    selected = V.select_objects_for_export(hierarchy, active=bike_root)
    if bike_root not in selected:
        print(
            "[export_vehicle] ERROR: could not select 'Bike_Root' for export",
            file=sys.stderr,
        )
        return 1

    result = bpy.ops.export_scene.gltf(
        filepath=str(glb_path),
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_apply=True,
        export_rest_position_armature=True,
        export_def_bones=True,
        export_animations=True,
        export_animation_mode="NLA_TRACKS",
        export_skins=True,
        export_materials="EXPORT",
        export_draco_mesh_compression_enable=False,
    )
    if "FINISHED" not in result:
        print(f"[export_vehicle] ERROR: glTF export failed ({result})", file=sys.stderr)
        return 1

    # 5. Write manifest JSON
    manifest_path = out_dir / "vehicle_manifest.json"
    manifest_path.write_text(
        json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8"
    )

    metrics = manifest["metrics"]
    print(
        f"[export_vehicle] wrote {glb_path} ({glb_path.stat().st_size} bytes)\n"
        f"[export_vehicle] wrote {manifest_path}\n"
        f"[export_vehicle] id={args.vehicle_id} profile={args.profile} tris={manifest['stats']['triangles']} "
        f"bones={manifest['stats']['bones']} "
        f"wheelR=({metrics['wheelRadiusFront']}, {metrics['wheelRadiusRear']}) "
        f"wheelbase={metrics['wheelbase']} anims={sorted(manifest['animations'])}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
