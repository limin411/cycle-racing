"""Small Blender helpers shared by the validator and export scripts."""

from __future__ import annotations

from pathlib import Path

import bpy

DEFAULT_TRACK_WIDTH = 10.0
DEFAULT_SHOULDER_WIDTH = 2.5


def idprop_get(holder, key):
    """Read a Blender custom property if the data-block supports ID properties."""
    if holder is None:
        return None
    try:
        if key in holder.keys():
            return holder[key]
    except Exception:
        return None
    return None


def curve_prop(curve_obj, key, default):
    """Look up a custom property on the curve object, its data, or the scene."""
    for holder in (curve_obj, getattr(curve_obj, "data", None), bpy.context.scene):
        value = idprop_get(holder, key)
        if value is not None:
            return value
    return default


def curve_prop_float(curve_obj, key, default) -> float:
    return float(curve_prop(curve_obj, key, default))


def resolve_out_target(out_arg: str, default_glb_name: str) -> tuple[Path, str]:
    """Resolve ``--out``: ``*.glb`` path => (parent, filename); else (dir, default)."""
    out_path = Path(out_arg)
    if out_path.suffix.lower() == ".glb":
        return out_path.parent, out_path.name
    return out_path, default_glb_name
