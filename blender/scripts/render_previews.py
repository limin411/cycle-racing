#!/usr/bin/env python3
"""Render preview stills of a .blend asset (vehicle / prop / track).

Usage::

    blender -b blender/vehicles/road_bike.blend \\
        --python blender/scripts/render_previews.py -- \\
        --out build/previews --name road_bike \\
        [--views front34,side,rear34] [--clip Pedal_Sit --frames 0,8,15,23] \\
        [--team-color "#e4572e"] [--size 960x720] [--samples 24] [--no-ground]

Views are azimuth / elevation pairs around the asset bounding box
(``az=0`` looks at the front, ``az=-90`` at the drive side, ``az=180`` from
behind).  With ``--clip`` the matching NLA track is isolated and each frame in
``--frames`` is rendered from every requested view.
"""

from __future__ import annotations

import argparse
import math
import sys
from pathlib import Path

import bpy
from mathutils import Vector

VIEWS = {
    "front34": (-35.0, 14.0),
    "side": (-90.0, 4.0),
    "left": (90.0, 4.0),
    "rear34": (-145.0, 18.0),
    "rear": (180.0, 12.0),
    "front": (0.0, 10.0),
    "top": (0.0, 88.0),
    "high34": (-40.0, 38.0),
}


def parse_args() -> argparse.Namespace:
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    parser = argparse.ArgumentParser(prog="render_previews.py")
    parser.add_argument("--out", required=True)
    parser.add_argument("--name", required=True)
    parser.add_argument("--views", default="front34,side,rear34")
    parser.add_argument("--clip", default=None)
    parser.add_argument("--frames", default="0")
    parser.add_argument("--team-color", default="#e4572e")
    parser.add_argument("--size", default="960x720")
    parser.add_argument("--samples", type=int, default=24)
    parser.add_argument("--fov", type=float, default=32.0)
    parser.add_argument("--zoom", type=float, default=1.0)
    parser.add_argument("--focus", default=None, help="camera target x,y,z (default: bounding-box centre)")
    parser.add_argument("--radius", type=float, default=None, help="framing radius in metres (default: bounding-box radius)")
    parser.add_argument("--no-ground", action="store_true")
    parser.add_argument("--ground-color", default="#8f99a8")
    parser.add_argument("--background", default="#c9d6e4")
    return parser.parse_args(argv)


def hex_to_rgb(value: str) -> tuple[float, float, float, float]:
    value = value.lstrip("#")
    if len(value) == 3:
        value = "".join(c * 2 for c in value)
    r, g, b = (int(value[i:i + 2], 16) / 255.0 for i in (0, 2, 4))
    return (r, g, b, 1.0)


def srgb_to_linear(c: float) -> float:
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def linear_rgba(value: str) -> tuple[float, float, float, float]:
    r, g, b, a = hex_to_rgb(value)
    return (srgb_to_linear(r), srgb_to_linear(g), srgb_to_linear(b), a)


def world_bounds() -> tuple[Vector, Vector]:
    lo = Vector((1e9, 1e9, 1e9))
    hi = Vector((-1e9, -1e9, -1e9))
    depsgraph = bpy.context.evaluated_depsgraph_get()
    for obj in bpy.data.objects:
        if obj.type != "MESH":
            continue
        evaluated = obj.evaluated_get(depsgraph)
        for vertex in evaluated.data.vertices:
            co = evaluated.matrix_world @ vertex.co
            lo.x, lo.y, lo.z = min(lo.x, co.x), min(lo.y, co.y), min(lo.z, co.z)
            hi.x, hi.y, hi.z = max(hi.x, co.x), max(hi.y, co.y), max(hi.z, co.z)
    return lo, hi


def setup_world(scene, background: str) -> None:
    world = bpy.data.worlds.new("PreviewWorld")
    scene.world = world
    world.use_nodes = True
    tree = world.node_tree
    tree.nodes.clear()
    out = tree.nodes.new("ShaderNodeOutputWorld")
    bg = tree.nodes.new("ShaderNodeBackground")
    tree.links.new(bg.outputs["Background"], out.inputs["Surface"])
    bg.inputs[0].default_value = linear_rgba(background)
    bg.inputs[1].default_value = 0.9


def add_light(scene, name: str, kind: str, energy: float, rotation, color=(1.0, 1.0, 1.0)):
    light = bpy.data.lights.new(name, kind)
    light.energy = energy
    light.color = color
    if kind == "SUN":
        light.angle = math.radians(4.0)
    obj = bpy.data.objects.new(name, light)
    scene.collection.objects.link(obj)
    obj.rotation_euler = rotation
    return obj


def add_ground(scene, center: Vector, radius: float, color: str):
    mesh = bpy.data.meshes.new("PreviewGround")
    size = radius * 6.0
    z = 0.0
    mesh.from_pydata(
        [
            (center.x - size, center.y - size, z),
            (center.x + size, center.y - size, z),
            (center.x + size, center.y + size, z),
            (center.x - size, center.y + size, z),
        ],
        [],
        [(0, 1, 2, 3)],
    )
    mesh.update()
    obj = bpy.data.objects.new("PreviewGround", mesh)
    scene.collection.objects.link(obj)
    material = bpy.data.materials.new("PreviewGround")
    material.use_nodes = True
    tree = material.node_tree
    tree.nodes.clear()
    out = tree.nodes.new("ShaderNodeOutputMaterial")
    bsdf = tree.nodes.new("ShaderNodeBsdfPrincipled")
    tree.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    bsdf.inputs["Base Color"].default_value = linear_rgba(color)
    bsdf.inputs["Roughness"].default_value = 0.95
    mesh.materials.append(material)
    return obj


def apply_team_color(value: str) -> None:
    material = bpy.data.materials.get("MAT_TeamColor")
    if material is None or not material.use_nodes:
        return
    for node in material.node_tree.nodes:
        if node.type == "BSDF_PRINCIPLED":
            node.inputs["Base Color"].default_value = linear_rgba(value)


PEDALING_CLIPS = {"Pedal_Sit", "Pedal_Sprint", "Aero_Tuck"}
NEUTRAL_CRANK_ANGLE = math.pi * 0.5


def apply_crank_angle(clip: str | None, frame: int | None, frames: int) -> None:
    """Rotate the Crankset like the game client (one turn per pedalling clip)."""
    crank = bpy.data.objects.get("Crankset")
    if crank is None or clip is None:
        return
    angle = 2.0 * math.pi * frame / frames if clip in PEDALING_CLIPS else NEUTRAL_CRANK_ANGLE
    crank.rotation_euler = (angle, 0.0, 0.0)


def isolate_clip(name: str) -> None:
    for obj in bpy.data.objects:
        if obj.type != "ARMATURE" or obj.animation_data is None:
            continue
        for track in obj.animation_data.nla_tracks:
            track.mute = track.name != name


def main() -> int:
    args = parse_args()
    scene = bpy.context.scene
    out_dir = Path(args.out)
    out_dir.mkdir(parents=True, exist_ok=True)

    arm = next((o for o in bpy.data.objects if o.type == "ARMATURE"), None)
    if arm is not None:
        arm.data.pose_position = "REST"
    bpy.context.view_layer.update()
    lo, hi = world_bounds()
    if arm is not None and args.clip:
        arm.data.pose_position = "POSE"
    elif arm is not None:
        # rest-pose model view: no clip selected, so keep the armature at rest
        for track in arm.animation_data.nla_tracks if arm.animation_data else []:
            track.mute = True
    center = (lo + hi) * 0.5
    radius = max((hi - lo).length * 0.5, 0.05)
    if args.focus:
        center = Vector(tuple(float(v) for v in args.focus.split(",")))
    if args.radius is not None and args.radius > 0:
        radius = args.radius

    setup_world(scene, args.background)
    add_light(scene, "PreviewSun", "SUN", 3.2, (math.radians(52), 0.0, math.radians(-38)))
    add_light(scene, "PreviewFill", "SUN", 0.9, (math.radians(65), 0.0, math.radians(140)), (0.85, 0.92, 1.0))
    if not args.no_ground:
        add_ground(scene, center, radius, args.ground_color)
    apply_team_color(args.team_color)

    cam_data = bpy.data.cameras.new("PreviewCamera")
    cam_data.lens_unit = "FOV"
    cam_data.angle = math.radians(args.fov)
    cam = bpy.data.objects.new("PreviewCamera", cam_data)
    scene.collection.objects.link(cam)
    scene.camera = cam

    width, height = (int(v) for v in args.size.lower().split("x"))
    scene.render.engine = "BLENDER_EEVEE"
    scene.render.resolution_x = width
    scene.render.resolution_y = height
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    try:
        scene.eevee.taa_render_samples = args.samples
    except Exception:
        pass
    try:
        scene.view_settings.view_transform = "Standard"
    except Exception:
        pass

    views = [v.strip() for v in args.views.split(",") if v.strip()]
    frames = [int(f) for f in args.frames.split(",") if f.strip()]
    clip_frames = 0
    if args.clip:
        isolate_clip(args.clip)
        for obj in bpy.data.objects:
            if obj.type == "ARMATURE" and obj.animation_data:
                for track in obj.animation_data.nla_tracks:
                    if track.name == args.clip and track.strips:
                        strip = track.strips[0]
                        clip_frames = int(round(strip.frame_end - strip.frame_start))
    written: list[str] = []
    for view in views:
        az_deg, el_deg = VIEWS.get(view, (float(view.split(":")[0]), float(view.split(":")[1])) if ":" in view else (-35.0, 14.0))
        az = math.radians(az_deg)
        el = math.radians(el_deg)
        direction = Vector((math.sin(az) * math.cos(el), -math.cos(az) * math.cos(el), math.sin(el)))
        distance = radius / math.tan(math.radians(args.fov) * 0.5) * 1.12 / max(0.1, args.zoom)
        # the default 100 m far clip hides large scenes (tracks) from the preview camera
        cam_data.clip_start = max(0.01, distance * 0.001)
        cam_data.clip_end = distance * 2.0 + radius * 4.0 + 100.0
        cam.location = center + direction * distance
        cam.rotation_euler = (center - cam.location).to_track_quat("-Z", "Y").to_euler()
        for frame in frames if args.clip else [None]:
            if frame is not None:
                scene.frame_set(frame)
                apply_crank_angle(args.clip, frame, clip_frames)
                bpy.context.view_layer.update()
                stem = f"{args.name}_{args.clip}_{frame:02d}_{view}"
            else:
                stem = f"{args.name}_{view}"
            path = out_dir / f"{stem}.png"
            scene.render.filepath = str(path)
            bpy.ops.render.render(write_still=True)
            written.append(str(path))
    for path in written:
        print(f"PREVIEW {path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
