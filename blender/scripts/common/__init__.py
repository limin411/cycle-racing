"""Shared helpers for the cycle-racing Blender asset pipeline.

This package is intentionally import-safe under plain ``python3``:
``common.coords`` only performs pure-attribute math (no runtime ``mathutils``
import), while Blender-only code lives in ``common.validator`` (which imports
``bpy`` and is therefore only imported from inside Blender).
"""

from .coords import quat_b2t, scale_b2t, vec3_b2t

__all__ = ["vec3_b2t", "quat_b2t", "scale_b2t"]
