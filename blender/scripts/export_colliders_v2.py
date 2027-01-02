#!/usr/bin/env node
/**
 * Blender 5.3 v2 collider export helper.
 * Exports authored COL_* collections (when present) into <out>/collider.glb
 * preserving surface_tag custom properties in node extras.
 *
 * Usage:
 *   node scripts/run-blender.mjs --background --python-exit-code 1 \
 *     --python blender/scripts/export_colliders_v2.py -- --out build/raw/tracks/<id>
 */

from __future__ import annotations

import argparse
import sys
from pathlib import Path

import bpy


def parse_args() -> argparse.Namespace:
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    parser = argparse.ArgumentParser(prog="export_colliders_v2.py")
    parser.add_argument("--out", required=True)
    return parser.parse_args(argv)


def main() -> int:
    args = parse_args()
    out_dir = Path(args.out)
    out_dir.mkdir(parents=True, exist_ok=True)

    col_objs = []
    for coll in bpy.data.collections:
        if coll.name.upper().startswith("COL_"):
            for obj in coll.all_objects:
                if obj.type == "MESH":
                    col_objs.append(obj)

    if not col_objs:
        print("[export_colliders_v2] no COL_* collection found; downstream Node builder will synthesize decimated collider.glb")
        return 0

    bpy.ops.object.select_all(action="DESELECT")
    for obj in col_objs:
        obj.hide_set(False)
        obj.hide_viewport = False
        obj.select_set(True)
    bpy.context.view_layer.objects.active = col_objs[0]

    dst = out_dir / "collider.glb"
    res = bpy.ops.export_scene.gltf(
        filepath=str(dst),
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_apply=True,
        export_animations=False,
        export_skins=False,
        export_materials="EXPORT",
        export_extras=True,
    )
    if "FINISHED" not in res:
        print(f"[export_colliders_v2] ERROR: glTF export returned {res}", file=sys.stderr)
        return 1

    print(f"[export_colliders_v2] exported {len(col_objs)} meshes -> {dst} ({dst.stat().st_size} bytes)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
