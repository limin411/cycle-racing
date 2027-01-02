#!/usr/bin/env python3
"""Export a Blender prop / hat / decoration (.blend) to ``<id>.glb``.

Usage::

    /Applications/Blender.app/Contents/MacOS/Blender \\
      -b blender/props/item_box.blend \\
      --python blender/scripts/export_prop.py \\
      -- --id item_box --out build/raw/props/item_box [--origin bottom|center]

Origin rules (04 §6):
* ``--origin bottom`` (default): mesh bottom must sit on ``Z = 0``.
* ``item_box`` and ``cloud`` default to ``--origin center`` automatically (their origin must be
  the geometric centre so it can spin / float in-game).
"""

from __future__ import annotations

import argparse
import shutil
import sys
from pathlib import Path

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

import bpy  # noqa: E402

from common import validator as V  # noqa: E402

AUTO_CENTER_IDS = {
    "item_box",
    "cloud",
    "prop_mecha_bazooka",
    "prop_space_item_pod",
    "prop_space_mine",
    "prop_space_decoy_pod",
    "prop_space_gravity_well",
    "prop_space_funnel",
}


def parse_args() -> argparse.Namespace:
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    parser = argparse.ArgumentParser(prog="export_prop.py")
    parser.add_argument("--id", required=True, dest="prop_id", help="prop id (e.g. item_box)")
    parser.add_argument(
        "--out",
        required=True,
        help="output directory (or .glb path); a directory receives <id>.glb",
    )
    parser.add_argument(
        "--origin",
        choices=("bottom", "center"),
        default=None,
        help="required origin convention (default: bottom, or center for item_box)",
    )
    parser.add_argument(
        "--profile",
        choices=V.VALIDATION_PROFILES,
        default="standard",
        help="validation triangle budget profile (default: standard)",
    )
    return parser.parse_args(argv)


def resolve_origin(prop_id: str, origin: str | None) -> str:
    if origin is not None:
        return origin
    return "center" if prop_id in AUTO_CENTER_IDS else "bottom"


def resolve_outputs(out_arg: str, prop_id: str) -> tuple[list[Path], Path]:
    """Return (all GLB paths to write, primary GLB path).

    * ``--out foo/bar.glb``                  -> exact file
    * ``--out build/raw/props``              -> build/raw/props/<id>.glb
    * ``--out build/raw/props/<id>`` (dir)   -> build/raw/props/<id>/<id>.glb
      plus a compatibility copy at build/raw/props/<id>.glb (docs table layout)
    """
    out_path = Path(out_arg)
    if out_path.suffix.lower() == ".glb":
        return [out_path], out_path

    out_path.mkdir(parents=True, exist_ok=True)
    primary = out_path / f"{prop_id}.glb"
    paths = [primary]
    if out_path.name == prop_id:
        paths.append(out_path.parent / f"{prop_id}.glb")
    return paths, primary


def collect_export_objects() -> list:
    objs = []
    for obj in bpy.data.objects:
        if obj.type in ("CAMERA", "LIGHT", "SPEAKER"):
            continue
        if obj.hide_render or obj.hide_viewport:
            continue
        try:
            if obj.hide_get():
                continue
        except Exception:
            pass
        objs.append(obj)
    return objs


def main() -> int:
    args = parse_args()
    origin = resolve_origin(args.prop_id, args.origin)

    # 1. Reset to OBJECT mode
    V.ensure_object_mode()

    # 2. Validator gate (exit code 1 on any ERROR)
    report = V.validate_prop(args.prop_id, origin, profile=args.profile)
    report.print_report()
    if not report.ok:
        print("[export_prop] validation FAILED — aborting export", file=sys.stderr)
        return 1

    paths, primary = resolve_outputs(args.out, args.prop_id)
    primary.parent.mkdir(parents=True, exist_ok=True)

    # 3. Select visible objects and export single GLB
    export_objects = collect_export_objects()
    meshes = [o for o in export_objects if o.type == "MESH"]
    if not meshes:
        print("[export_prop] ERROR: no visible Mesh objects to export", file=sys.stderr)
        return 1
    selected = V.select_objects_for_export(export_objects, active=meshes[0])
    if not selected:
        print("[export_prop] ERROR: could not select objects for export", file=sys.stderr)
        return 1

    result = bpy.ops.export_scene.gltf(
        filepath=str(primary),
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_apply=True,
        export_animations=False,
        export_materials="EXPORT",
        export_draco_mesh_compression_enable=False,
    )
    if "FINISHED" not in result:
        print(f"[export_prop] ERROR: glTF export failed ({result})", file=sys.stderr)
        return 1

    mirrored = []
    for extra in paths[1:]:
        extra.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(primary, extra)
        mirrored.append(extra)

    triangles = V.count_triangles(meshes)
    print(
        f"[export_prop] id={args.prop_id} profile={args.profile} origin={origin} tris={triangles} "
        f"budget={V.prop_triangle_budget(args.prop_id, profile=args.profile)}\n"
        f"[export_prop] wrote {primary} ({primary.stat().st_size} bytes)"
        + "".join(f"\n[export_prop] wrote {p} (compat copy)" for p in mirrored)
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
