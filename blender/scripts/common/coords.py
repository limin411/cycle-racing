"""Blender (Z-Up, right-handed) -> glTF / Three.js (Y-Up, right-handed) conversions.

Blender's glTF exporter applies ``C = R_x(-90 deg)`` when ``export_yup=True``.
Every position / direction / quaternion / scale written to JSON metadata MUST
use the exact same transform so that metadata and exported meshes line up.

Reference: docs/tasks/activate/20261230-18-init/04-blender-export-pipeline.md §2.

The helpers only read attributes (``.x``, ``.y``, ``.z``, ``.w``) so they work
with ``mathutils.Vector`` / ``mathutils.Quaternion`` as well as with plain
duck-typed test doubles under a standalone ``python3`` interpreter.
"""

from __future__ import annotations

from typing import Protocol


class _Vec3Like(Protocol):  # pragma: no cover - typing helper
    x: float
    y: float
    z: float


class _QuatLike(Protocol):  # pragma: no cover - typing helper
    w: float
    x: float
    y: float
    z: float


def _round(value: float, digits: int) -> float:
    """Round and normalise ``-0.0`` to ``0.0`` for clean JSON output."""
    result = round(float(value), digits)
    return 0.0 if result == 0.0 else result


def vec3_b2t(v: _Vec3Like) -> list[float]:
    """Blender ``(x, y, z)`` -> Three.js ``[x, z, -y]``."""
    return [_round(v.x, 4), _round(v.z, 4), _round(-v.y, 4)]


def quat_b2t(q: _QuatLike) -> list[float]:
    """Blender ``Quaternion(w, x, y, z)`` -> Three.js ``[x, y, z, w]``."""
    return [_round(q.x, 5), _round(q.z, 5), _round(-q.y, 5), _round(q.w, 5)]


def scale_b2t(s: _Vec3Like) -> list[float]:
    """Blender ``Scale(sx, sy, sz)`` -> Three.js ``[sx, sz, sy]``."""
    return [_round(s.x, 4), _round(s.z, 4), _round(s.y, 4)]
