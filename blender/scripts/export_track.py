#!/usr/bin/env python3
"""Export a Blender track (.blend) to track.glb + track_meta.json.

Usage::

    /Applications/Blender.app/Contents/MacOS/Blender \\
      -b blender/tracks/sunny_coast.blend \\
      --python blender/scripts/export_track.py \\
      -- --id sunny_coast --step 2.0 --out build/raw/tracks/sunny_coast

Implementation notes (04 §5):
* The centerline is sampled DIRECTLY from spline control points using
  ``mathutils.geometry.interpolate_bezier`` — never via depsgraph curve mesh
  evaluation, which drops ``radius`` and ``tilt`` in Blender 5.3.
* Samples are uniformly spaced with ``sampleStep = totalLength / sampleCount``
  and shifted so the ``START_FINISH`` trigger sits at ``s = 0.0``.
* Frames use the verified Z-Up banking formula from 04 §5.2.
* Signed horizontal curvature is positive for right-hand turns.
* Trigger / instance / sample coordinates are converted to Three.js Y-Up with
  ``common.coords``.
"""

from __future__ import annotations

import argparse
import json
import math
import sys
from pathlib import Path

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

import bpy  # noqa: E402
from mathutils import Vector  # noqa: E402

from common import validator as V  # noqa: E402
from common.blender_util import (  # noqa: E402
    DEFAULT_SHOULDER_WIDTH,
    DEFAULT_TRACK_WIDTH,
    curve_prop,
    idprop_get,
    resolve_out_target,
)
from common.coords import quat_b2t, scale_b2t, vec3_b2t  # noqa: E402
from common.spline import (  # noqa: E402,F401  (re-exported for create_graybox_samples)
    build_cumulative_lengths,
    nearest_arclength,
    sample_at_arclength,
    sample_curve_control_points,
)

SCHEMA_VERSION = 1
DEFAULT_STEP = 2.0
DEFAULT_WIDTH = DEFAULT_TRACK_WIDTH
DEFAULT_LAPS = 2
DEFAULT_SKY_PRESET = "sunny_day"

TRIGGER_TYPES = V.TRACK_TRIGGER_TYPES
FLOAT_TRIGGER_KEYS = {"length", "width", "height", "power", "force", "launchVy"}
INT_TRIGGER_KEYS = {"order"}
TRIGGER_DEFAULTS = {
    "BOOST_PAD": {"length": 6.0, "width": 2.5, "power": 1.4},
    "JUMP_RAMP": {"length": 5.0, "width": 3.0, "height": 1.0, "launchVy": 7.5},
}


# ---------------------------------------------------------------------------
# CLI / small helpers
# ---------------------------------------------------------------------------


def parse_args() -> argparse.Namespace:
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    parser = argparse.ArgumentParser(prog="export_track.py")
    parser.add_argument("--id", required=True, dest="track_id", help="track id")
    parser.add_argument("--out", required=True, help="output directory (or .glb path)")
    parser.add_argument("--step", type=float, default=DEFAULT_STEP, help="target sample step in meters")
    parser.add_argument("--display-name", default=None, help="display name override")
    parser.add_argument(
        "--profile",
        choices=V.VALIDATION_PROFILES,
        default="standard",
        help="validation triangle budget profile (default: standard)",
    )
    return parser.parse_args(argv)


def snake_to_camel(name: str) -> str:
    parts = [p for p in str(name).split("_") if p != ""]
    if not parts:
        return str(name)
    head, *tail = parts
    return head + "".join(p[:1].upper() + p[1:] for p in tail)


def custom_props_camel(obj) -> dict:
    """Read Blender custom properties, converting snake_case keys to camelCase."""
    result: dict = {}
    try:
        keys = list(obj.keys())
    except Exception:
        return result
    for key in keys:
        if not isinstance(key, str) or key.startswith("_") or key == "trigger_type":
            continue
        try:
            value = obj[key]
        except Exception:
            continue
        if hasattr(value, "to_list"):
            value = list(value.to_list())
        elif not isinstance(value, (int, float, str, bool)):
            value = str(value)
        result[snake_to_camel(key)] = value
    return result


def _to_float_prop(value, default: float) -> float:
    try:
        return round(float(value), 4)
    except (TypeError, ValueError):
        return round(float(default), 4)


# ---------------------------------------------------------------------------
# Frames, curvature, serialization
# ---------------------------------------------------------------------------


def build_frames(
    raw_samples: list,
    sample_step: float,
    default_width: float,
    shoulder_width: float,
) -> list[dict]:
    """Compute Z-Up right/up banking frames and signed horizontal curvature."""
    n = len(raw_samples)
    pos = [s["pos_b"] for s in raw_samples]
    tangents: list[Vector] = []
    for i in range(n):
        t = pos[(i + 1) % n] - pos[(i - 1) % n]
        if t.length_squared < 1e-12:
            t = Vector((0.0, -1.0, 0.0))
        tangents.append(t.normalized())

    up_axis = Vector((0.0, 0.0, 1.0))
    samples: list[dict] = []
    for i in range(n):
        p = pos[i]
        radius = raw_samples[i]["radius"]
        tilt = raw_samples[i]["tilt"]
        tangent = tangents[i]

        # Right-handed Z-Up frame (verified against Blender 5.3, tilt=+30 deg, forward -Y)
        r0 = tangent.cross(up_axis)
        if r0.length_squared < 1e-10:
            # Degenerate near-vertical tangent: reuse previous horizontal right vector
            r0 = samples[-1]["right_b"].copy() if samples else Vector((1.0, 0.0, 0.0))
            r0.z = 0.0
            if r0.length_squared < 1e-10:
                r0 = Vector((1.0, 0.0, 0.0))
        r0.normalize()
        u_flat = r0.cross(tangent)
        u_flat.normalize()
        ct = math.cos(tilt)
        st = math.sin(tilt)
        right = (ct * r0) - (st * u_flat)
        up = (st * r0) + (ct * u_flat)
        if right.length_squared < 1e-12:
            right = r0.copy()
        if up.length_squared < 1e-12:
            up = u_flat.copy()
        right.normalize()
        up.normalize()

        samples.append(
            {
                "index": i,
                "s": i * sample_step,
                "pos_b": p,
                "tangent_b": tangent,
                "right_b": right,
                "up_b": up,
                "radius": radius,
                "tilt": tilt,
                "road_width": default_width * radius,
                "shoulder_width": shoulder_width,
            }
        )

    # Signed horizontal curvature: right turns positive, left turns negative
    for i in range(n):
        t_next = samples[(i + 1) % n]["tangent_b"]
        t_prev = samples[(i - 1) % n]["tangent_b"]
        derivative = (t_next - t_prev) / (2.0 * sample_step)
        curvature = derivative.dot(samples[i]["right_b"])
        samples[i]["curvature"] = curvature
    return samples


def serialize_sample(sample: dict) -> dict:
    tangent_t = vec3_b2t(sample["tangent_b"])
    return {
        "s": round(sample["s"], 4),
        "pos": vec3_b2t(sample["pos_b"]),
        "tangent": tangent_t,
        "right": vec3_b2t(sample["right_b"]),
        "up": vec3_b2t(sample["up_b"]),
        "roadWidth": round(sample["road_width"], 4),
        "shoulderWidth": round(sample["shoulder_width"], 4),
        "slope": tangent_t[1],
        "bank": round(sample["tilt"], 5),
        "curvature": round(sample["curvature"], 6),
    }


# ---------------------------------------------------------------------------
# Trigger projection & serialization
# ---------------------------------------------------------------------------


def project_point_to_samples(
    point: Vector,
    samples: list[dict],
    sample_step: float,
    total_length: float,
):
    """Project a world point onto the sampled closed centerline.

    Returns ``(s, d, road_width, shoulder_width)``.
    """
    n = len(samples)
    best_d2 = math.inf
    best_i = 0
    best_t = 0.0
    best_closest = None
    for i in range(n):
        a = samples[i]["pos_b"]
        b = samples[(i + 1) % n]["pos_b"]
        ab = b - a
        seg2 = ab.length_squared
        t = 0.0 if seg2 < 1e-12 else max(0.0, min(1.0, (point - a).dot(ab) / seg2))
        closest = a + ab * t
        d2 = (point - closest).length_squared
        if d2 < best_d2:
            best_d2 = d2
            best_i = i
            best_t = t
            best_closest = closest

    i = best_i
    t = best_t
    i1 = (i + 1) % n
    s = ((i + t) * sample_step) % total_length if total_length > 0 else 0.0

    right = samples[i]["right_b"].lerp(samples[i1]["right_b"], t)
    if right.length_squared < 1e-12:
        right = samples[i]["right_b"].copy()
    right.normalize()
    offset = point - best_closest
    d = offset.dot(right)

    road_w = samples[i]["road_width"] + (samples[i1]["road_width"] - samples[i]["road_width"]) * t
    shoulder_w = (
        samples[i]["shoulder_width"]
        + (samples[i1]["shoulder_width"] - samples[i]["shoulder_width"]) * t
    )
    return s, d, road_w, shoulder_w


def build_triggers(
    triggers_coll,
    samples: list[dict],
    sample_step: float,
    total_length: float,
) -> list[dict]:
    triggers_out: list[dict] = []
    if triggers_coll is None:
        return triggers_out
    box_index = 0
    for obj in triggers_coll.all_objects:
        raw_type = obj.get("trigger_type", None)
        if not isinstance(raw_type, str) or raw_type not in TRIGGER_TYPES:
            continue  # validator already reported the ERROR
        point = obj.matrix_world.translation.copy()
        s, d, road_w, shoulder_w = project_point_to_samples(
            point, samples, sample_step, total_length
        )
        props = custom_props_camel(obj)
        props.pop("triggerType", None)

        if raw_type == "START_FINISH":
            defaults = {"width": road_w}
        elif raw_type == "CHECKPOINT":
            defaults = {"order": 1, "width": road_w}
        elif raw_type == "CROSSWIND_ZONE":
            defaults = {
                "length": 20.0,
                "width": road_w + 2.0 * shoulder_w,
                "force": 3.0,
            }
        elif raw_type == "ITEM_BOX":
            defaults = {}
        else:
            defaults = {k: v for k, v in TRIGGER_DEFAULTS.get(raw_type, {}).items()}

        merged = dict(defaults)
        merged.update(props)
        for key in list(merged.keys()):
            if key in FLOAT_TRIGGER_KEYS:
                merged[key] = _to_float_prop(merged[key], defaults.get(key, 0.0))
            elif key in INT_TRIGGER_KEYS:
                try:
                    merged[key] = int(round(float(merged[key])))
                except (TypeError, ValueError):
                    merged[key] = int(defaults.get(key, 1))
        if raw_type == "ITEM_BOX":
            box_index += 1
            merged.pop("id", None)
        if raw_type == "CROSSWIND_ZONE" and "width" not in props:
            merged["width"] = round(merged["width"], 4)

        entry: dict = {"type": raw_type}
        if raw_type == "ITEM_BOX":
            entry["id"] = f"box_{box_index:02d}"
        entry["s"] = round(s, 3)
        entry["d"] = round(d, 3)
        for key in sorted(merged.keys()):
            entry[key] = merged[key]
        triggers_out.append(entry)
    return triggers_out


# ---------------------------------------------------------------------------
# Instances & visuals
# ---------------------------------------------------------------------------


#: instance animation kinds understood by the client (see decorAnimation.ts)
ANIM_KINDS = ("bob", "drift", "drive", "wave")
ANIM_FIELDS = (
    ("anim_speed", "speed"),
    ("anim_phase", "phase"),
    ("anim_amp", "amp"),
    ("anim_offset", "offset"),
    ("anim_dir", "dir"),
)


def instance_anim(obj) -> dict | None:
    """Read the optional ``anim_*`` custom properties of an instance empty."""
    kind = obj.get("anim_kind", None)
    if not isinstance(kind, str) or kind.strip() not in ANIM_KINDS:
        return None
    anim: dict = {"kind": kind.strip()}
    for prop, key in ANIM_FIELDS:
        value = obj.get(prop, None)
        if isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(float(value)):
            anim[key] = float(value)
    return anim


def collect_instances(instances_coll) -> dict:
    grouped: dict[str, list[dict]] = {}
    if instances_coll is None:
        return grouped
    for obj in instances_coll.all_objects:
        prop_id = obj.get("prop_id", None)
        if not isinstance(prop_id, str) or prop_id.strip() == "":
            continue
        loc, rot, scale = obj.matrix_world.decompose()
        entry = {
            "pos": vec3_b2t(loc),
            "quat": quat_b2t(rot),
            "scale": scale_b2t(scale),
        }
        anim = instance_anim(obj)
        if anim is not None:
            entry["anim"] = anim
        grouped.setdefault(prop_id.strip(), []).append(entry)
    return grouped


def collect_visual_meshes(visual_coll) -> list:
    if visual_coll is None:
        return []
    meshes = []
    for obj in visual_coll.all_objects:
        if obj.type != "MESH":
            continue
        if obj.hide_render or obj.hide_viewport:
            continue
        try:
            if obj.hide_get():
                continue
        except Exception:
            pass
        meshes.append(obj)
    return meshes


# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------


def main() -> int:
    args = parse_args()
    if not math.isfinite(args.step) or args.step <= 0:
        print(f"[export_track] ERROR: --step must be a finite number > 0 (got {args.step})", file=sys.stderr)
        return 1

    # 1. Reset to OBJECT mode
    V.ensure_object_mode()

    # 2. Validator gate (exit code 1 on any ERROR)
    report = V.validate_track(profile=args.profile)
    report.print_report()
    if not report.ok:
        print("[export_track] validation FAILED — aborting export", file=sys.stderr)
        return 1

    scene = bpy.context.scene
    curve_obj = bpy.data.objects["Track_Centerline"]
    default_width = float(curve_prop(curve_obj, "default_width", DEFAULT_WIDTH))
    shoulder_width = float(curve_prop(curve_obj, "shoulder_width", DEFAULT_SHOULDER_WIDTH))
    default_laps = int(round(float(curve_prop(curve_obj, "default_laps", DEFAULT_LAPS))))
    sky_preset = str(curve_prop(curve_obj, "sky_preset", DEFAULT_SKY_PRESET))
    hidden_in_lobby = bool(curve_prop(curve_obj, "hidden_in_lobby", False))
    display_name = str(
        args.display_name
        or idprop_get(scene, "display_name")
        or idprop_get(curve_obj, "display_name")
        or args.track_id
    )

    # 3. Direct control-point sampling (preserves radius & tilt)
    dense_points, cyclic = sample_curve_control_points(curve_obj)
    if len(dense_points) < 3:
        print(
            f"[export_track] ERROR: centerline produced only {len(dense_points)} control samples",
            file=sys.stderr,
        )
        return 1
    cum = build_cumulative_lengths(dense_points, cyclic)
    total_length = cum[-1]
    if total_length <= 1e-6:
        print("[export_track] ERROR: centerline total length is zero", file=sys.stderr)
        return 1

    # Locate START_FINISH and circularly shift so it becomes s = 0.0
    triggers_coll = bpy.data.collections.get("TRACK_TRIGGERS")
    start_finish_pos = None
    if triggers_coll is not None:
        for obj in triggers_coll.all_objects:
            if obj.get("trigger_type", None) == "START_FINISH":
                start_finish_pos = obj.matrix_world.translation.copy()
                break
    s_start = (
        nearest_arclength(dense_points, cum, cyclic, start_finish_pos)
        if start_finish_pos is not None
        else 0.0
    )

    # 4. Uniform closed resampling: sampleStep = totalLength / sampleCount
    sample_count = max(16, int(round(total_length / args.step)))
    sample_step = total_length / sample_count
    raw_samples: list[dict] = []
    for i in range(sample_count):
        s = s_start + i * sample_step
        if cyclic:
            s = s % total_length
        p, radius, tilt = sample_at_arclength(dense_points, cum, cyclic, s)
        raw_samples.append({"pos_b": p, "radius": radius, "tilt": tilt})

    samples = build_frames(raw_samples, sample_step, default_width, shoulder_width)
    serialized_samples = [serialize_sample(sample) for sample in samples]

    # 5. Triggers -> (s, d) + camelCase props
    triggers = build_triggers(triggers_coll, samples, sample_step, total_length)

    # 6. Instances grouped by prop_id
    instances_coll = bpy.data.collections.get("TRACK_INSTANCES")
    instances = collect_instances(instances_coll)

    # 7. Export TRACK_VISUAL visible meshes to track.glb
    out_dir, glb_name = resolve_out_target(args.out, "track.glb")
    out_dir.mkdir(parents=True, exist_ok=True)
    glb_path = out_dir / glb_name

    visual_coll = bpy.data.collections.get("TRACK_VISUAL")
    visual_meshes = collect_visual_meshes(visual_coll)
    if not visual_meshes:
        print(
            "[export_track] ERROR: 'TRACK_VISUAL' has no visible Mesh objects to export",
            file=sys.stderr,
        )
        return 1
    selected = V.select_objects_for_export(visual_meshes, active=visual_meshes[0])
    if not selected:
        print("[export_track] ERROR: could not select TRACK_VISUAL meshes", file=sys.stderr)
        return 1

    result = bpy.ops.export_scene.gltf(
        filepath=str(glb_path),
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_apply=True,
        export_animations=False,
        export_skins=False,
        export_materials="EXPORT",
        export_draco_mesh_compression_enable=False,
    )
    if "FINISHED" not in result:
        print(f"[export_track] ERROR: glTF export failed ({result})", file=sys.stderr)
        return 1

    # 8. Write track_meta.json
    meta = {
        "schemaVersion": SCHEMA_VERSION,
        "id": args.track_id,
        "displayName": display_name,
        "modelFile": glb_name,
        "totalLength": round(total_length, 4),
        "sampleCount": sample_count,
        "sampleStep": round(sample_step, 6),
        "defaultShoulderWidth": round(shoulder_width, 4),
        "defaultLaps": default_laps,
        "skyPreset": sky_preset,
        "hiddenInLobby": hidden_in_lobby,
        "samples": serialized_samples,
        "triggers": triggers,
        "instances": instances,
    }
    meta_path = out_dir / "track_meta.json"
    meta_path.write_text(
        json.dumps(meta, indent=2, ensure_ascii=False) + "\n", encoding="utf-8"
    )

    print(
        f"[export_track] wrote {glb_path} ({glb_path.stat().st_size} bytes)\n"
        f"[export_track] wrote {meta_path}\n"
        f"[export_track] id={args.track_id} profile={args.profile} totalLength={meta['totalLength']} "
        f"sampleCount={sample_count} sampleStep={meta['sampleStep']} "
        f"triggers={len(triggers)} instanceGroups={len(instances)} "
        f"visualMeshes={len(selected)}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
