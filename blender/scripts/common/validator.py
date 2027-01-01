"""Pre-export validation for cycle-racing Blender assets (Blender 5.3).

Implements every general / vehicle / track rule from
``docs/specs/04-blender-export-pipeline.md`` §3 plus
the prop category / origin rules from §6 (aligned with
``03-blender-asset-spec.md`` §5).

Issue levels:
    ERROR -> blocks export (export scripts exit with code 1)
    WARN  -> printed, export continues

Public API::

    validate_common(report, objects, ...) -> int (triangle count)
    validate_vehicle() -> ValidationReport
    validate_track()   -> ValidationReport
    validate_prop(prop_id, origin="bottom") -> ValidationReport

Helpers reused by the export scripts::

    ensure_object_mode()
    iter_hierarchy(root)
    is_descendant(obj, ancestor)
    local_bbox_bounds(obj, depsgraph=None)
    world_bbox(objects, depsgraph=None)
    count_triangles(objects, depsgraph=None)
    get_mesh_material_names(objects)
    select_objects_for_export(objects, active=None)
"""

from __future__ import annotations

import math
import re
import sys
from dataclasses import dataclass, field
from typing import Iterable, Optional

import bpy
from mathutils import Vector

from .blender_util import (
    DEFAULT_SHOULDER_WIDTH,
    DEFAULT_TRACK_WIDTH,
    curve_prop_float,
)
from .spline import sample_curve_control_points

# ---------------------------------------------------------------------------
# Constants
# ---------------------------------------------------------------------------

ASCII_NAME_RE = re.compile(r"^[A-Za-z0-9_]+$")

VEHICLE_REQUIRED_NODES = (
    "Bike_Root",
    "Frame_Body",
    "Wheel_Front",
    "Wheel_Rear",
    "Fork_Handlebar",
    "Crankset",
    "Mount_Hat",
    "Mount_FX_Boost",
    "Rider_Armature",
    "Rider_Mesh",
)
VEHICLE_WHEELS = ("Wheel_Front", "Wheel_Rear")
VEHICLE_REQUIRED_ANIMS = ("Pedal_Sit", "Pedal_Sprint")
VEHICLE_OPTIONAL_ANIMS = ("Aero_Tuck", "Jump_Air", "Hit_Spin", "Celebrate")
TEAM_COLOR_MATERIAL = "MAT_TeamColor"

VEHICLE_TRI_WARN = 30000
VEHICLE_TRI_ERROR = 36000
TRACK_TRI_WARN = 280000
TRACK_TRI_ERROR = 360000
MAX_DEFORM_BONES = 24

ULTRA_VEHICLE_TRI_WARN = 60000
ULTRA_VEHICLE_TRI_ERROR = 80000
ULTRA_TRACK_TRI_WARN = 560000
ULTRA_TRACK_TRI_ERROR = 720000

TRACK_REQUIRED_COLLECTIONS = ("TRACK_SPLINE", "TRACK_VISUAL", "TRACK_TRIGGERS")
TRACK_TRIGGER_TYPES = (
    "START_FINISH",
    "CHECKPOINT",
    "BOOST_PAD",
    "JUMP_RAMP",
    "ITEM_BOX",
    "CROSSWIND_ZONE",
)
MIN_BEND_CLEARANCE = 2.0
FAR_TRIGGER_FACTOR = 1.5

PROP_TRI_BUDGETS = (("hat_", 10000), ("item_", 10000))
PROP_DEFAULT_TRI_BUDGET = 20000
ULTRA_PROP_TRI_BUDGETS = (("hat_", 20000), ("item_", 20000))
ULTRA_PROP_DEFAULT_TRI_BUDGET = 45000

VALIDATION_PROFILES = ("standard", "ultra")
PROFILE_BUDGETS = {
    "standard": {
        "vehicle_warn": VEHICLE_TRI_WARN,
        "vehicle_error": VEHICLE_TRI_ERROR,
        "track_warn": TRACK_TRI_WARN,
        "track_error": TRACK_TRI_ERROR,
        "prop_budgets": PROP_TRI_BUDGETS,
        "prop_default": PROP_DEFAULT_TRI_BUDGET,
    },
    "ultra": {
        "vehicle_warn": ULTRA_VEHICLE_TRI_WARN,
        "vehicle_error": ULTRA_VEHICLE_TRI_ERROR,
        "track_warn": ULTRA_TRACK_TRI_WARN,
        "track_error": ULTRA_TRACK_TRI_ERROR,
        "prop_budgets": ULTRA_PROP_TRI_BUDGETS,
        "prop_default": ULTRA_PROP_DEFAULT_TRI_BUDGET,
    },
}


def resolve_profile_budgets(profile: str = "standard") -> dict:
    if profile not in PROFILE_BUDGETS:
        raise ValueError(
            f"unknown validation profile '{profile}' (expected one of {VALIDATION_PROFILES})"
        )
    return PROFILE_BUDGETS[profile]
ORIGIN_TOLERANCE = 0.02
TRANSFORM_TOLERANCE = 1e-4
ROTATION_TOLERANCE_RAD = 1e-3


# ---------------------------------------------------------------------------
# Issue / report
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class Issue:
    level: str  # "ERROR" | "WARN"
    code: str
    message: str

    def __str__(self) -> str:
        return f"[{self.level}] {self.code}: {self.message}"


@dataclass
class ValidationReport:
    target: str
    issues: list[Issue] = field(default_factory=list)

    # -- recording ---------------------------------------------------------
    def error(self, code: str, message: str) -> None:
        self.issues.append(Issue("ERROR", code, message))

    def warn(self, code: str, message: str) -> None:
        self.issues.append(Issue("WARN", code, message))

    # -- queries -----------------------------------------------------------
    @property
    def errors(self) -> list[Issue]:
        return [i for i in self.issues if i.level == "ERROR"]

    @property
    def warnings(self) -> list[Issue]:
        return [i for i in self.issues if i.level == "WARN"]

    @property
    def ok(self) -> bool:
        return len(self.errors) == 0

    def __bool__(self) -> bool:
        return self.ok

    def format_report(self) -> str:
        lines = [
            f"=== Validator [{self.target}]: {len(self.errors)} error(s), "
            f"{len(self.warnings)} warning(s) ==="
        ]
        for issue in self.issues:
            lines.append(str(issue))
        if self.ok:
            lines.append(f"Validator [{self.target}]: PASS")
        else:
            lines.append(f"Validator [{self.target}]: FAIL (fix ERROR items before exporting)")
        return "\n".join(lines)

    def print_report(self, stream=None) -> None:
        stream = stream or sys.stdout
        print(self.format_report(), file=stream)

    def summary(self) -> dict:
        return {
            "target": self.target,
            "ok": self.ok,
            "errors": [str(i) for i in self.errors],
            "warnings": [str(i) for i in self.warnings],
        }


# ---------------------------------------------------------------------------
# Blender generic helpers (also reused by the export scripts)
# ---------------------------------------------------------------------------


def ensure_object_mode() -> None:
    """Force Blender back into OBJECT mode before validating / exporting."""
    try:
        if bpy.context.mode == "OBJECT":
            return
    except Exception:
        return
    try:
        view_layer = bpy.context.view_layer
        if view_layer.objects.active is None:
            for obj in list(view_layer.objects) or list(bpy.data.objects):
                view_layer.objects.active = obj
                break
        bpy.ops.object.mode_set(mode="OBJECT")
    except Exception as exc:  # pragma: no cover - defensive
        print(f"[validator] WARN: could not switch to OBJECT mode ({exc})")


def iter_hierarchy(root) -> list:
    """Return ``root`` and all of its descendants (BFS, stable order)."""
    if root is None:
        return []
    ordered: list = []
    seen: set[str] = set()
    queue = [root]
    while queue:
        obj = queue.pop(0)
        if obj is None or obj.name in seen:
            continue
        seen.add(obj.name)
        ordered.append(obj)
        queue.extend(obj.children)
    return ordered


def is_descendant(obj, ancestor) -> bool:
    """True if ``ancestor`` appears in ``obj``'s parent chain."""
    if obj is None or ancestor is None:
        return False
    cur = obj.parent
    while cur is not None:
        if cur == ancestor:
            return True
        cur = cur.parent
    return False


def describe_ancestors(obj) -> str:
    names: list[str] = []
    cur = obj.parent if obj is not None else None
    while cur is not None:
        names.append(cur.name)
        cur = cur.parent
    return " -> ".join(names) if names else "<no parent>"


def local_bbox_bounds(obj, depsgraph=None) -> Optional[tuple[Vector, Vector]]:
    """Local-space (min, max) of ``obj``'s evaluated geometry (modifiers applied)."""
    if obj.type == "MESH":
        depsgraph = depsgraph or bpy.context.evaluated_depsgraph_get()
        eval_obj = obj.evaluated_get(depsgraph)
        mesh = eval_obj.to_mesh()
        try:
            verts = mesh.vertices
            if len(verts) > 0:
                mn = Vector((math.inf, math.inf, math.inf))
                mx = Vector((-math.inf, -math.inf, -math.inf))
                for v in verts:
                    co = v.co
                    if co.x < mn.x:
                        mn.x = co.x
                    if co.y < mn.y:
                        mn.y = co.y
                    if co.z < mn.z:
                        mn.z = co.z
                    if co.x > mx.x:
                        mx.x = co.x
                    if co.y > mx.y:
                        mx.y = co.y
                    if co.z > mx.z:
                        mx.z = co.z
                return mn, mx
        finally:
            eval_obj.to_mesh_clear()
    corners = getattr(obj, "bound_box", None)
    if corners:
        pts = [Vector(c) for c in corners]
        mn = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
        mx = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
        if (mx - mn).length > 0.0:
            return mn, mx
    return None


def world_bbox(objects: Iterable, depsgraph=None) -> tuple[Optional[Vector], Optional[Vector]]:
    """World-space (min, max) over evaluated mesh vertices of ``objects``."""
    depsgraph = depsgraph or bpy.context.evaluated_depsgraph_get()
    mn = Vector((math.inf, math.inf, math.inf))
    mx = Vector((-math.inf, -math.inf, -math.inf))
    found = False
    for obj in objects:
        if obj.type != "MESH":
            continue
        eval_obj = obj.evaluated_get(depsgraph)
        mesh = eval_obj.to_mesh()
        try:
            mw = eval_obj.matrix_world
            for v in mesh.vertices:
                w = mw @ v.co
                found = True
                if w.x < mn.x:
                    mn.x = w.x
                if w.y < mn.y:
                    mn.y = w.y
                if w.z < mn.z:
                    mn.z = w.z
                if w.x > mx.x:
                    mx.x = w.x
                if w.y > mx.y:
                    mx.y = w.y
                if w.z > mx.z:
                    mx.z = w.z
        finally:
            eval_obj.to_mesh_clear()
    if not found:
        return None, None
    return mn, mx


def count_triangles(objects: Iterable, depsgraph=None) -> int:
    """Total triangle count of evaluated meshes (modifiers applied)."""
    depsgraph = depsgraph or bpy.context.evaluated_depsgraph_get()
    total = 0
    for obj in objects:
        if obj.type != "MESH":
            continue
        eval_obj = obj.evaluated_get(depsgraph)
        mesh = eval_obj.to_mesh()
        try:
            mesh.calc_loop_triangles()
            total += len(mesh.loop_triangles)
        finally:
            eval_obj.to_mesh_clear()
    return total


def get_mesh_material_names(objects: Iterable) -> set[str]:
    names: set[str] = set()
    for obj in objects:
        if obj.type != "MESH":
            continue
        for slot in getattr(obj, "material_slots", None) or []:
            mat = slot.material
            if mat is not None:
                names.add(mat.name)
        data = getattr(obj, "data", None)
        if data is not None:
            for mat in getattr(data, "materials", None) or []:
                if mat is not None:
                    names.add(mat.name)
    return names


def select_objects_for_export(objects: Iterable, active=None) -> list:
    """Deselect everything, make ``objects`` visible & selected, set active."""
    for obj in list(bpy.context.view_layer.objects):
        try:
            obj.select_set(False)
        except Exception:
            pass
    selected: list = []
    for obj in objects:
        try:
            obj.hide_set(False)
        except Exception:
            pass
        try:
            obj.hide_viewport = False
            obj.hide_render = False
        except Exception:
            pass
        try:
            obj.hide_select = False
        except Exception:
            pass
        try:
            obj.select_set(True)
            selected.append(obj)
        except RuntimeError:
            pass
    target = active if active is not None else (selected[0] if selected else None)
    if target is not None:
        try:
            bpy.context.view_layer.objects.active = target
        except Exception:
            pass
    return selected


def _local_rotation_angle(obj) -> float:
    """Magnitude (radians) of the object's local rotation relative to identity."""
    try:
        quat = obj.matrix_local.to_quaternion()
        angle = abs(float(quat.angle))
    except Exception:
        euler = obj.rotation_euler
        angle = max(abs(euler.x), abs(euler.y), abs(euler.z))
    return angle


def _is_hidden_in_viewport(obj) -> bool:
    try:
        return bool(obj.hide_get())
    except Exception:
        return False


# ---------------------------------------------------------------------------
# General validation (04 §3.1)
# ---------------------------------------------------------------------------


def validate_common(
    report: ValidationReport,
    objects: Iterable,
    *,
    tri_warn: Optional[int] = None,
    tri_error: Optional[int] = None,
    triangle_label: str = "asset",
    triangle_objects: Optional[Iterable] = None,
    check_mesh_transforms: bool = True,
    check_names: bool = True,
    depsgraph=None,
) -> int:
    """Run the general checks and return the triangle count."""
    objs = list(objects)
    meshes = [o for o in objs if o.type == "MESH"]

    # 1. Applied transforms on meshes (negative scale / unapplied scale | rotation)
    if check_mesh_transforms:
        for obj in sorted(meshes, key=lambda o: o.name):
            sx, sy, sz = obj.scale
            if sx < -TRANSFORM_TOLERANCE or sy < -TRANSFORM_TOLERANCE or sz < -TRANSFORM_TOLERANCE:
                report.error(
                    "common.negative_scale",
                    f"Mesh '{obj.name}' has negative scale ({sx:.4f}, {sy:.4f}, {sz:.4f}); "
                    "flip normals and apply positive scale",
                )
            elif (
                abs(sx - 1.0) > TRANSFORM_TOLERANCE
                or abs(sy - 1.0) > TRANSFORM_TOLERANCE
                or abs(sz - 1.0) > TRANSFORM_TOLERANCE
            ):
                report.error(
                    "common.unapplied_scale",
                    f"Mesh '{obj.name}' has unapplied scale ({sx:.4f}, {sy:.4f}, {sz:.4f}); "
                    "apply transforms (Ctrl+A -> Rotation & Scale)",
                )
            rot_angle = _local_rotation_angle(obj)
            if rot_angle > ROTATION_TOLERANCE_RAD:
                report.error(
                    "common.unapplied_rotation",
                    f"Mesh '{obj.name}' has unapplied rotation ({math.degrees(rot_angle):.2f} deg); "
                    "apply transforms (Ctrl+A -> Rotation & Scale)",
                )

    # 2. ASCII-only names for objects and materials
    if check_names:
        for obj in sorted(objs, key=lambda o: o.name):
            if not ASCII_NAME_RE.match(obj.name):
                report.error(
                    "common.invalid_object_name",
                    f"Object name '{obj.name}' contains characters outside [A-Za-z0-9_]",
                )
        for mat_name in sorted(get_mesh_material_names(meshes)):
            if not ASCII_NAME_RE.match(mat_name):
                report.error(
                    "common.invalid_material_name",
                    f"Material name '{mat_name}' contains characters outside [A-Za-z0-9_]",
                )

    # 3. Triangle budget
    tri_objs = list(triangle_objects) if triangle_objects is not None else meshes
    triangles = count_triangles([o for o in tri_objs if o.type == "MESH"], depsgraph)
    if tri_error is not None and triangles > tri_error:
        report.error(
            "common.tri_budget_exceeded",
            f"{triangle_label} has {triangles} triangles (hard limit {tri_error})",
        )
    elif tri_warn is not None and triangles > tri_warn:
        report.warn(
            "common.tri_budget_warning",
            f"{triangle_label} has {triangles} triangles (warning threshold {tri_warn}, "
            f"hard limit {tri_error if tri_error is not None else 'n/a'})",
        )
    return triangles


# ---------------------------------------------------------------------------
# Vehicle validation (04 §3.2)
# ---------------------------------------------------------------------------


def validate_vehicle(profile: str = "standard") -> ValidationReport:
    ensure_object_mode()
    budgets = resolve_profile_budgets(profile)
    report = ValidationReport(f"vehicle:{profile}" if profile != "standard" else "vehicle")
    scene = bpy.context.scene
    depsgraph = bpy.context.evaluated_depsgraph_get()
    objects = {obj.name: obj for obj in bpy.data.objects}

    # 1. Required nodes + Bike_Root ancestry
    for name in VEHICLE_REQUIRED_NODES:
        if name not in objects:
            report.error(
                "vehicle.missing_node",
                f"required node '{name}' is missing from the scene",
            )

    root = objects.get("Bike_Root")
    if root is not None:
        for name in VEHICLE_REQUIRED_NODES:
            if name == "Bike_Root":
                continue
            obj = objects.get(name)
            if obj is not None and not is_descendant(obj, root):
                report.error(
                    "vehicle.orphan_node",
                    f"node '{name}' is not a descendant of 'Bike_Root' "
                    f"(parent chain: {describe_ancestors(obj)})",
                )
        hierarchy = iter_hierarchy(root)
    else:
        hierarchy = list(bpy.data.objects)

    # 2. Parent relationships
    wheel_front = objects.get("Wheel_Front")
    fork = objects.get("Fork_Handlebar")
    if wheel_front is not None and fork is not None and wheel_front.parent != fork:
        report.error(
            "vehicle.wheel_front_parent",
            f"'Wheel_Front' must be a child of 'Fork_Handlebar' "
            f"(parent is {describe_ancestors(wheel_front)})",
        )

    mount_hat = objects.get("Mount_Hat")
    arm = objects.get("Rider_Armature")
    if mount_hat is not None and arm is not None:
        problems: list[str] = []
        if mount_hat.parent != arm:
            problems.append(
                f"parent is '{mount_hat.parent.name if mount_hat.parent else None}' "
                "(expected 'Rider_Armature')"
            )
        if mount_hat.parent_type != "BONE":
            problems.append(
                f"parent_type is '{mount_hat.parent_type}' (expected 'BONE')"
            )
        if mount_hat.parent_bone != "Head":
            problems.append(
                f"parent_bone is '{mount_hat.parent_bone}' (expected 'Head')"
            )
        if problems:
            report.error(
                "vehicle.mount_hat_parent",
                "'Mount_Hat' must be bone-parented to 'Rider_Armature' bone 'Head': "
                + "; ".join(problems),
            )

    # 3. Fork_Handlebar transform
    if fork is not None:
        rot_angle = _local_rotation_angle(fork)
        if rot_angle > ROTATION_TOLERANCE_RAD:
            report.error(
                "vehicle.fork_rotation",
                f"'Fork_Handlebar' local rotation must be (0,0,0) "
                f"(got {math.degrees(rot_angle):.2f} deg)",
            )
        fsx, fsy, fsz = fork.scale
        if (
            abs(fsx - 1.0) > TRANSFORM_TOLERANCE
            or abs(fsy - 1.0) > TRANSFORM_TOLERANCE
            or abs(fsz - 1.0) > TRANSFORM_TOLERANCE
        ):
            report.error(
                "vehicle.fork_scale",
                f"'Fork_Handlebar' local scale must be (1,1,1) "
                f"(got ({fsx:.4f}, {fsy:.4f}, {fsz:.4f}))",
            )

    # 4. Wheel origin / ground contact / roundness
    for name in VEHICLE_WHEELS:
        obj = objects.get(name)
        if obj is None:
            continue
        if obj.type != "MESH":
            report.error(
                "vehicle.wheel_type",
                f"'{name}' must be a Mesh object (got {obj.type})",
            )
            continue
        bounds = local_bbox_bounds(obj, depsgraph)
        if bounds is None:
            report.error("vehicle.wheel_empty", f"'{name}' has no geometry")
            continue
        mn, mx = bounds
        center = (mn + mx) * 0.5
        if center.length > ORIGIN_TOLERANCE:
            report.error(
                "vehicle.wheel_origin",
                f"'{name}' local bounding-box center is off origin by "
                f"{center.length:.4f} m ({center.x:.4f}, {center.y:.4f}, {center.z:.4f}) "
                f"(must be within {ORIGIN_TOLERANCE} m of (0,0,0))",
            )
        span_z = mx.z - mn.z
        span_y = mx.y - mn.y
        if abs(span_z - span_y) > ORIGIN_TOLERANCE:
            report.error(
                "vehicle.wheel_roundness",
                f"'{name}' is not round: local Z span {span_z:.4f} m vs "
                f"Y span {span_y:.4f} m (difference must be <= {ORIGIN_TOLERANCE} m)",
            )
        mw = obj.matrix_world
        corners = [
            Vector((x, y, z))
            for x in (mn.x, mx.x)
            for y in (mn.y, mx.y)
            for z in (mn.z, mx.z)
        ]
        min_z = min((mw @ c).z for c in corners)
        if abs(min_z) > ORIGIN_TOLERANCE:
            report.error(
                "vehicle.wheel_ground",
                f"'{name}' lowest point is at world Z={min_z:.4f} m "
                f"(must touch ground Z=0 within {ORIGIN_TOLERANCE} m)",
            )

    # 5. Bones + 7. NLA animations
    if arm is not None:
        if arm.type != "ARMATURE":
            report.error(
                "vehicle.armature_type",
                f"'Rider_Armature' must be an Armature object (got {arm.type})",
            )
        else:
            bones = arm.data.bones
            deform_bones = [b for b in bones if b.use_deform]
            if len(deform_bones) > MAX_DEFORM_BONES:
                report.error(
                    "vehicle.deform_bones_budget",
                    f"'Rider_Armature' has {len(deform_bones)} deform bones "
                    f"(maximum {MAX_DEFORM_BONES})",
                )
            head = bones.get("Head")
            if head is None or not head.use_deform:
                report.error(
                    "vehicle.missing_head_bone",
                    "'Rider_Armature' must contain a deform bone named 'Head'",
                )

            ad = arm.animation_data
            tracks = list(ad.nla_tracks) if ad is not None else []
            track_names = {t.name for t in tracks}
            for anim in VEHICLE_REQUIRED_ANIMS:
                if anim not in track_names:
                    report.error(
                        "vehicle.missing_animation",
                        f"'Rider_Armature' is missing required NLA track '{anim}'",
                    )
            for anim in VEHICLE_OPTIONAL_ANIMS:
                if anim not in track_names:
                    report.warn(
                        "vehicle.missing_optional_animation",
                        f"'Rider_Armature' is missing optional NLA track '{anim}'",
                    )
            for track in tracks:
                if track.mute and track.name in VEHICLE_REQUIRED_ANIMS:
                    report.warn(
                        "vehicle.muted_animation",
                        f"NLA track '{track.name}' is muted; exporter may skip it",
                    )
                if track.name not in VEHICLE_REQUIRED_ANIMS + VEHICLE_OPTIONAL_ANIMS:
                    report.warn(
                        "vehicle.unexpected_animation",
                        f"NLA track '{track.name}' is not one of the 6 standard animations "
                        "(it will still be exported as an NLA_TRACKS animation)",
                    )

    # 6. Team color material slot
    material_names = get_mesh_material_names([o for o in hierarchy if o.type == "MESH"])
    if TEAM_COLOR_MATERIAL not in material_names:
        report.warn(
            "vehicle.missing_team_color",
            f"no material slot named '{TEAM_COLOR_MATERIAL}' found "
            "(runtime team color recoloring will not work)",
        )

    # Rider_Mesh armature modifier (03 §3.2)
    rider_mesh = objects.get("Rider_Mesh")
    if rider_mesh is not None and rider_mesh.type == "MESH" and arm is not None:
        has_modifier = any(
            m.type == "ARMATURE" and m.object == arm for m in rider_mesh.modifiers
        )
        if not has_modifier:
            report.warn(
                "vehicle.missing_armature_modifier",
                "'Rider_Mesh' has no Armature modifier bound to 'Rider_Armature' "
                "(skinning data will be empty)",
            )

    # Scene frame rate (03 §3.3: 30 FPS)
    fps = scene.render.fps / (scene.render.fps_base or 1.0)
    if abs(fps - 30.0) > 1e-3:
        report.warn(
            "vehicle.scene_fps",
            f"scene frame rate is {fps:g} FPS (standard animations are authored at 30 FPS)",
        )

    # General checks (transforms, names, triangle budget)
    validate_common(
        report,
        hierarchy,
        tri_warn=budgets["vehicle_warn"],
        tri_error=budgets["vehicle_error"],
        triangle_label="vehicle + rider",
        check_mesh_transforms=True,
        check_names=True,
        depsgraph=depsgraph,
    )

    return report


# ---------------------------------------------------------------------------
# Track validation (04 §3.3)
# ---------------------------------------------------------------------------


def _min_horizontal_bend_radius(samples: list, cyclic: bool):
    """Return ``(min_radius, position)`` based on horizontal turning angles."""
    n = len(samples)
    if n < 3:
        return math.inf, None
    min_radius = math.inf
    min_pos = None
    indices = range(n) if cyclic else range(1, n - 1)
    for i in indices:
        p_prev = samples[(i - 1) % n][0]
        p_cur = samples[i][0]
        p_next = samples[(i + 1) % n][0]
        v1x, v1y = p_cur.x - p_prev.x, p_cur.y - p_prev.y
        v2x, v2y = p_next.x - p_cur.x, p_next.y - p_cur.y
        l1 = math.hypot(v1x, v1y)
        l2 = math.hypot(v2x, v2y)
        if l1 < 1e-6 or l2 < 1e-6:
            continue
        cross = v1x * v2y - v1y * v2x
        dot = v1x * v2x + v1y * v2y
        turn = math.atan2(cross, dot)
        if abs(turn) < 1e-7:
            continue
        curvature = abs(turn) / (0.5 * (l1 + l2))
        radius = 1.0 / curvature
        if radius < min_radius:
            min_radius = radius
            min_pos = p_cur
    return min_radius, min_pos


def _project_to_dense_polyline(samples: list, cyclic: bool, point: Vector):
    """Nearest-point projection onto the dense polyline, measuring horizontal distance."""
    n = len(samples)
    if n == 0:
        return None
    seg_count = n if cyclic else n - 1
    if seg_count <= 0:
        return None
    best_dist = math.inf
    best_closest = None
    best_radius = 1.0
    for i in range(seg_count):
        a = samples[i][0]
        b = samples[(i + 1) % n][0]
        ab = b - a
        seg2 = ab.length_squared
        t = 0.0 if seg2 < 1e-12 else max(0.0, min(1.0, (point - a).dot(ab) / seg2))
        closest = a + ab * t
        dist = math.hypot(point.x - closest.x, point.y - closest.y)
        if dist < best_dist:
            best_dist = dist
            best_closest = closest
            r0 = samples[i][1]
            r1 = samples[(i + 1) % n][1]
            best_radius = r0 + (r1 - r0) * t
    if best_closest is None:
        return None
    return best_dist, best_closest, best_radius


def validate_track(profile: str = "standard") -> ValidationReport:
    ensure_object_mode()
    budgets = resolve_profile_budgets(profile)
    report = ValidationReport(f"track:{profile}" if profile != "standard" else "track")
    depsgraph = bpy.context.evaluated_depsgraph_get()
    collections = {
        name: bpy.data.collections.get(name)
        for name in ("TRACK_SPLINE", "TRACK_VISUAL", "TRACK_INSTANCES", "TRACK_TRIGGERS")
    }

    # 1. Required collections
    for name in TRACK_REQUIRED_COLLECTIONS:
        if collections[name] is None:
            report.error(
                "track.missing_collection",
                f"required collection '{name}' not found in the scene",
            )

    # 2. Track_Centerline checks
    curve_obj = None
    spline_coll = collections["TRACK_SPLINE"]
    if spline_coll is not None:
        sp_objs = list(spline_coll.all_objects)
        curves = [o for o in sp_objs if o.type == "CURVE"]
        if len(curves) != 1:
            report.error(
                "track.centerline_count",
                "'TRACK_SPLINE' must contain exactly 1 Curve object "
                f"(found {len(curves)}: {[o.name for o in curves]})",
            )
        if len(curves) == 1:
            curve_obj = curves[0]
            if curve_obj.name != "Track_Centerline":
                report.error(
                    "track.centerline_name",
                    "centerline curve must be named 'Track_Centerline' "
                    f"(got '{curve_obj.name}')",
                )
        others = [o.name for o in sp_objs if o.type != "CURVE"]
        if others:
            report.warn(
                "track.spline_extra_objects",
                f"'TRACK_SPLINE' contains non-curve objects that will be ignored: {others}",
            )

    default_width = DEFAULT_TRACK_WIDTH
    shoulder_width = DEFAULT_SHOULDER_WIDTH
    dense_samples: list = []
    cyclic = False

    if curve_obj is not None:
        data = curve_obj.data
        default_width = curve_prop_float(curve_obj, "default_width", DEFAULT_TRACK_WIDTH)
        shoulder_width = curve_prop_float(curve_obj, "shoulder_width", DEFAULT_SHOULDER_WIDTH)

        if len(data.splines) != 1:
            report.error(
                "track.centerline_splines",
                f"'Track_Centerline' must contain exactly 1 spline (found {len(data.splines)})",
            )
        else:
            spline = data.splines[0]
            if spline.type not in ("BEZIER", "POLY"):
                report.error(
                    "track.centerline_type",
                    f"'Track_Centerline' spline type must be 'BEZIER' or 'POLY' (got '{spline.type}')",
                )
            if not spline.use_cyclic_u:
                report.error(
                    "track.centerline_cyclic",
                    "'Track_Centerline' spline must be cyclic (use_cyclic_u=True)",
                )
        if data.twist_mode != "Z_UP":
            report.error(
                "track.twist_mode",
                f"'Track_Centerline' curve.twist_mode must be 'Z_UP' (got '{data.twist_mode}')",
            )
        csx, csy, csz = curve_obj.scale
        if (
            abs(csx - 1.0) > TRANSFORM_TOLERANCE
            or abs(csy - 1.0) > TRANSFORM_TOLERANCE
            or abs(csz - 1.0) > TRANSFORM_TOLERANCE
        ):
            report.error(
                "track.centerline_scale",
                f"'Track_Centerline' scale must be (1, 1, 1) (got ({csx:.4f}, {csy:.4f}, {csz:.4f}))",
            )

        try:
            # Same default discretization as export_track.py (shared impl)
            dense_samples, cyclic = sample_curve_control_points(curve_obj)
        except Exception:
            dense_samples, cyclic = [], False

        # 3. Minimum bend radius
        if dense_samples:
            max_half_width = max(
                (default_width * sample[1] / 2.0) for sample in dense_samples
            )
            required_radius = max_half_width + shoulder_width + MIN_BEND_CLEARANCE
            min_radius, min_pos = _min_horizontal_bend_radius(dense_samples, cyclic)
            if min_radius < required_radius - 1e-6:
                loc = (
                    f" near ({min_pos.x:.2f}, {min_pos.y:.2f}, {min_pos.z:.2f})"
                    if min_pos is not None
                    else ""
                )
                report.error(
                    "track.min_bend_radius",
                    f"minimum horizontal bend radius {min_radius:.3f} m{loc} is below the required "
                    f"{required_radius:.3f} m (max(roadWidth/2) + shoulderWidth + {MIN_BEND_CLEARANCE})",
                )

    # 4./5. Triggers
    triggers_coll = collections["TRACK_TRIGGERS"]
    trigger_objs = list(triggers_coll.all_objects) if triggers_coll is not None else []
    start_finish_count = 0
    for obj in trigger_objs:
        tt_raw = obj.get("trigger_type", None)
        tt = tt_raw if isinstance(tt_raw, str) else None
        if tt == "START_FINISH":
            start_finish_count += 1
        if obj.type != "EMPTY":
            report.error(
                "track.trigger_type_object",
                f"trigger '{obj.name}' must be an Empty object (got {obj.type})",
            )
        if tt is None or tt not in TRACK_TRIGGER_TYPES:
            report.error(
                "track.trigger_type_invalid",
                f"trigger '{obj.name}' has missing/invalid trigger_type '{tt_raw}' "
                f"(allowed: {', '.join(TRACK_TRIGGER_TYPES)})",
            )
            continue
        if tt == "JUMP_RAMP" and "height" not in obj.keys():
            report.warn(
                "track.jump_ramp_height_default",
                f"JUMP_RAMP trigger '{obj.name}' is missing 'height'; "
                "falling back to default 1.0",
            )
        if tt == "CHECKPOINT" and "order" not in obj.keys():
            report.warn(
                "track.checkpoint_order_default",
                f"CHECKPOINT trigger '{obj.name}' is missing required 'order'; "
                "falling back to default 1",
            )
        if tt == "CROSSWIND_ZONE":
            if "length" not in obj.keys():
                report.warn(
                    "track.crosswind_length_default",
                    f"CROSSWIND_ZONE trigger '{obj.name}' is missing required 'length'; "
                    "falling back to default 20.0",
                )
            if "force" not in obj.keys():
                report.warn(
                    "track.crosswind_force_default",
                    f"CROSSWIND_ZONE trigger '{obj.name}' is missing required 'force'; "
                    "falling back to default 3.0",
                )
        if dense_samples:
            projection = _project_to_dense_polyline(
                dense_samples, cyclic, obj.matrix_world.translation
            )
            if projection is not None:
                dist, _closest, radius = projection
                road_w = default_width * radius
                limit = FAR_TRIGGER_FACTOR * (road_w / 2.0 + shoulder_width)
                if dist > limit + 1e-6:
                    report.warn(
                        "track.trigger_far_from_centerline",
                        f"trigger '{obj.name}' ({tt}) is {dist:.2f} m from the centerline "
                        f"(limit {limit:.2f} m = {FAR_TRIGGER_FACTOR} x local half width)",
                    )
    if start_finish_count != 1:
        report.error(
            "track.start_finish_count",
            "'TRACK_TRIGGERS' must contain exactly one START_FINISH trigger "
            f"(found {start_finish_count})",
        )

    # 5. Instances
    inst_coll = collections["TRACK_INSTANCES"]
    inst_objs = list(inst_coll.all_objects) if inst_coll is not None else []
    for obj in inst_objs:
        sx, sy, sz = obj.scale
        if sx < -1e-6 or sy < -1e-6 or sz < -1e-6:
            report.error(
                "track.instance_negative_scale",
                f"instance '{obj.name}' has negative scale ({sx:.4f}, {sy:.4f}, {sz:.4f}); "
                "instanced meshes would render with flipped normals",
            )
        prop_id = obj.get("prop_id", None)
        if not isinstance(prop_id, str) or prop_id.strip() == "":
            report.warn(
                "track.instance_missing_prop_id",
                f"object '{obj.name}' in 'TRACK_INSTANCES' has no 'prop_id' custom property "
                "and will be skipped by the exporter",
            )

    # Visual meshes + general checks
    visual_coll = collections["TRACK_VISUAL"]
    visual_objs = list(visual_coll.all_objects) if visual_coll is not None else []
    visual_meshes = [o for o in visual_objs if o.type == "MESH"]
    visible_meshes = [
        o
        for o in visual_meshes
        if not o.hide_render and not o.hide_viewport and not _is_hidden_in_viewport(o)
    ]
    if not visible_meshes:
        report.warn(
            "track.no_visible_meshes",
            "'TRACK_VISUAL' contains no visible Mesh objects to export to track.glb",
        )

    # Only objects that are actually exported/recorded are validated
    check_objs = list(
        {o.name: o for o in (visible_meshes + inst_objs + trigger_objs)}.values()
    )
    validate_common(
        report,
        check_objs,
        tri_warn=budgets["track_warn"],
        tri_error=budgets["track_error"],
        triangle_label="track static meshes",
        triangle_objects=visible_meshes,
        check_mesh_transforms=True,
        check_names=True,
        depsgraph=depsgraph,
    )

    return report


# ---------------------------------------------------------------------------
# Prop validation (04 §3.1 + §6, 03 §5)
# ---------------------------------------------------------------------------


def prop_triangle_budget(prop_id: str, profile: str = "standard") -> int:
    budgets = resolve_profile_budgets(profile)
    for prefix, budget in budgets["prop_budgets"]:
        if prop_id.startswith(prefix):
            return budget
    return budgets["prop_default"]


def validate_prop(prop_id: str, origin: str = "bottom", profile: str = "standard") -> ValidationReport:
    ensure_object_mode()
    resolve_profile_budgets(profile)
    report = ValidationReport(
        f"prop:{prop_id}:{profile}" if profile != "standard" else f"prop:{prop_id}"
    )
    depsgraph = bpy.context.evaluated_depsgraph_get()

    if origin not in ("bottom", "center"):
        report.error(
            "prop.invalid_origin",
            f"--origin must be 'bottom' or 'center' (got '{origin}')",
        )

    # Match export_prop.collect_export_objects() exactly
    export_objs = [
        o
        for o in bpy.data.objects
        if o.type not in ("CAMERA", "LIGHT", "SPEAKER")
        and not o.hide_render
        and not o.hide_viewport
        and not _is_hidden_in_viewport(o)
    ]
    meshes = [o for o in export_objs if o.type == "MESH"]
    if not meshes:
        report.error("prop.missing_mesh", "scene contains no visible Mesh objects")
        return report

    budget = prop_triangle_budget(prop_id, profile=profile)
    validate_common(
        report,
        export_objs,
        tri_warn=None,
        tri_error=budget,
        triangle_label=f"prop '{prop_id}'",
        triangle_objects=meshes,
        check_mesh_transforms=True,
        check_names=True,
        depsgraph=depsgraph,
    )

    mn, mx = world_bbox(meshes, depsgraph)
    if mn is None or mx is None:
        report.error("prop.empty_geometry", "mesh objects contain no vertices")
        return report
    center = (mn + mx) * 0.5
    if origin == "bottom":
        if abs(mn.z) > ORIGIN_TOLERANCE:
            report.error(
                "prop.origin_bottom",
                f"prop '{prop_id}' bottom is at Z={mn.z:.4f} m "
                f"(must be 0.0 +/- {ORIGIN_TOLERANCE} m)",
            )
        if math.hypot(center.x, center.y) > ORIGIN_TOLERANCE:
            report.warn(
                "prop.origin_xy_center",
                f"prop '{prop_id}' bounding-box XY center is "
                f"({center.x:.4f}, {center.y:.4f}) m (expected near (0, 0))",
            )
    elif origin == "center":
        offset = center.length
        if offset > ORIGIN_TOLERANCE:
            report.error(
                "prop.origin_center",
                f"prop '{prop_id}' bounding-box center is off origin by {offset:.4f} m "
                f"({center.x:.4f}, {center.y:.4f}, {center.z:.4f}); "
                f"must be (0, 0, 0) within {ORIGIN_TOLERANCE} m",
            )
    return report
