#!/usr/bin/env python3
"""Inspect a prop .blend and print a JSON quality report.

Usage::

    blender -b blender/props/item_box.blend --python blender/scripts/inspect_prop.py

Reports, per mesh object, whether every shell is closed and faces outward
(wrong winding is invisible at runtime because the materials use back-face
culling), plus the triangle count and the part names.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

import bpy  # noqa: E402

import lowpoly  # noqa: E402


def build_report() -> dict:
    report: dict = {"objects": {}, "parts": [], "triangles": 0}
    for obj in bpy.data.objects:
        if obj.type != "MESH":
            continue
        report["objects"][obj.name] = lowpoly.orientation_report(obj.data)
        report["parts"].append(obj.name)
        report["triangles"] += sum(max(0, len(p.vertices) - 2) for p in obj.data.polygons)
    return report


def main() -> int:
    print("INSPECT_JSON " + json.dumps(build_report(), ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
