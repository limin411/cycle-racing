#!/usr/bin/env python3
"""Build photorealistic CC0 Shenzhen Bay foliage props (STD + Ultra HD).

Assembles 7 real public-domain (CC0 1.0) botanical props from downloaded open
libraries (Poly Haven, BlenderKit CC0, OpenGameArt CC0 Nobiax) into validated
Blender assets:
  - ``szbay_palm``         Tall Shenzhen Royal/Queen Palm (BlenderKit CC0)
  - ``szbay_palm_twin``    Leaning Twin Coastal Palm (OpenGameArt CC0 Nobiax V3)
  - ``szbay_banyan``       Spreading Coastal Shade Tree (Poly Haven CC0 island_tree_02)
  - ``szbay_urban_tree``   Modern Boulevard Tree (Poly Haven CC0 tree_small_02)
  - ``szbay_shrub``        Lush Subtropical Shrub (BlenderKit CC0 Shrub + LeafSet04)
  - ``szbay_flower_shrub`` Flowering Roadside Shrub (Poly Haven CC0 periwinkle_plant)
  - ``szbay_grass_tuft``   3D Bermuda Park Grass Patch (Poly Haven CC0 grass_bermuda_01 + grass_medium_01)

Every output passes ``common.validator.validate_prop(..., origin='bottom')``
with clean glTF 2.0 Principled BSDF PBR materials, mip-safe alpha-cutout RGBA
textures (edge RGB dilation), single UV layer, and bottom anchored at Z = 0.
"""

from __future__ import annotations

import argparse
import math
import os
import random
import shutil
import sys
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils import Euler, Matrix, Vector

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from common import validator as V  # noqa: E402

REPO_ROOT = Path(__file__).resolve().parents[2]
STD_PROPS_DIR = REPO_ROOT / "blender" / "props"
HD_PROPS_DIR = REPO_ROOT / "blender" / "hd" / "props"
DEFAULT_SRC_DIR = Path(
    "/Users/lijiamin/.gemini/antigravity-cli/brain/693319a6-4c01-45c9-9bfd-14f8cf6221c8/scratch/cc0_sources"
)
WORK_TEX_DIR = Path(
    "/Users/lijiamin/.gemini/antigravity-cli/brain/693319a6-4c01-45c9-9bfd-14f8cf6221c8/scratch/cc0_baked_tex"
)


# ---------------------------------------------------------------------------
# Image & Texture Utilities (clean RGB+Alpha packing + edge RGB dilation)
# ---------------------------------------------------------------------------


def _dilate_rgba(rgba: np.ndarray, iters: int = 16, thresh: float = 0.08) -> np.ndarray:
    """Bleed opaque leaf RGB outward into transparent pixels to prevent dark mip fringes."""
    out = rgba.astype(np.float32).copy()
    rgb = out[:, :, :3]
    alpha = out[:, :, 3]
    valid = alpha > thresh
    if not np.any(valid) or np.all(valid):
        return out
    cur_rgb = np.where(valid[:, :, None], rgb, 0.0)
    cur_w = valid.astype(np.float32)
    for _ in range(iters):
        acc_rgb = np.zeros_like(cur_rgb)
        acc_w = np.zeros_like(cur_w)
        for dy, dx in ((-1, 0), (1, 0), (0, -1), (0, 1), (-1, -1), (-1, 1), (1, -1), (1, 1)):
            s_rgb = np.roll(np.roll(cur_rgb, dy, axis=0), dx, axis=1)
            s_w = np.roll(np.roll(cur_w, dy, axis=0), dx, axis=1)
            acc_rgb += s_rgb
            acc_w += s_w
        fill = (cur_w < 0.5) & (acc_w > 0.5)
        if not np.any(fill):
            break
        cur_rgb = np.where(fill[:, :, None], acc_rgb / np.maximum(acc_w[:, :, None], 1.0), cur_rgb)
        cur_w = np.where(fill, 1.0, cur_w)
    out[:, :, :3] = np.where(valid[:, :, None], rgb, cur_rgb)
    return np.clip(out, 0.0, 1.0)


def _load_rgba_array(path: Path, size: int | None = None, *, is_data: bool = False) -> np.ndarray:
    """Load any image (PNG/JPG/TGA/EXR) via Blender into float32 (H, W, 4) in [0, 1]."""
    im = bpy.data.images.load(str(path), check_existing=False)
    try:
        im.colorspace_settings.name = "Non-Color" if is_data else "sRGB"
    except Exception:
        pass
    if size is not None and (im.size[0] != size or im.size[1] != size):
        im.scale(size, size)
    w, h = im.size[0], im.size[1]
    arr = np.array(im.pixels[:], dtype=np.float32).reshape((h, w, 4))
    bpy.data.images.remove(im)
    return arr


def _write_png_array(arr: np.ndarray, out_path: Path, *, has_alpha: bool = True, is_data: bool = False) -> Path:
    """Save float32 (H, W, 4) array in [0, 1] as clean 8-bit PNG via Blender."""
    out_path.parent.mkdir(parents=True, exist_ok=True)
    h, w, _ = arr.shape
    im = bpy.data.images.new(name="_tmp_write_png", width=w, height=h, alpha=has_alpha, float_buffer=False)
    try:
        im.colorspace_settings.name = "Non-Color" if is_data else "sRGB"
    except Exception:
        pass
    flat = np.clip(arr, 0.0, 1.0).astype(np.float32).ravel()
    im.pixels.foreach_set(flat)
    im.filepath_raw = str(out_path)
    im.file_format = "PNG"
    im.save()
    bpy.data.images.remove(im)
    return out_path


def _save_rgba_png(
    rgb_path: Path,
    alpha_path: Path | None,
    out_path: Path,
    size: int,
    *,
    bright: float = 1.0,
    sat: float = 1.0,
    tint: tuple[float, float, float] | None = None,
    ao_path: Path | None = None,
    ao_strength: float = 0.35,
    use_rgb_alpha: bool = False,
    dilate: bool = True,
) -> Path:
    rgba = _load_rgba_array(rgb_path, size=size, is_data=False)
    rgb = rgba[:, :, :3].copy()
    if sat != 1.0:
        lum = rgb[:, :, 0:1] * 0.299 + rgb[:, :, 1:2] * 0.587 + rgb[:, :, 2:3] * 0.114
        rgb = np.clip(lum + (rgb - lum) * sat, 0.0, 1.0)
    if bright != 1.0:
        rgb = np.clip(rgb * bright, 0.0, 1.0)
    if tint is not None:
        rgb = np.clip(rgb * np.array(tint, dtype=np.float32)[None, None, :], 0.0, 1.0)
    if ao_path is not None:
        ao = _load_rgba_array(ao_path, size=size, is_data=True)[:, :, 0:1]
        rgb = np.clip(rgb * ((1.0 - ao_strength) + ao_strength * ao), 0.0, 1.0)

    if alpha_path is not None or use_rgb_alpha:
        if alpha_path is not None:
            a = _load_rgba_array(alpha_path, size=size, is_data=True)[:, :, 0]
        else:
            a = rgba[:, :, 3]
        out_arr = np.concatenate([rgb, a[:, :, None]], axis=-1)
        if dilate:
            out_arr = _dilate_rgba(out_arr, iters=18)
        return _write_png_array(out_arr, out_path, has_alpha=True, is_data=False)
    else:
        out_arr = np.concatenate([rgb, np.ones((size, size, 1), dtype=np.float32)], axis=-1)
        return _write_png_array(out_arr, out_path, has_alpha=False, is_data=False)


def _save_noncolor_png(src_path: Path, out_path: Path, size: int, *, mode: str = "RGB", invert_spec: bool = False) -> Path:
    """Convert any non-color map (Normal/Roughness/EXR/TGA) cleanly to 8-bit PNG."""
    arr = _load_rgba_array(src_path, size=size, is_data=True)
    if invert_spec:
        spec = arr[:, :, 0:1]
        rgh = np.clip(0.88 - spec * 0.52, 0.18, 0.94)
        arr = np.concatenate([rgh, rgh, rgh, np.ones_like(rgh)], axis=-1)
    elif mode == "L":
        g = arr[:, :, 0:1]
        arr = np.concatenate([g, g, g, np.ones_like(g)], axis=-1)
    else:
        arr[:, :, 3] = 1.0
    return _write_png_array(arr, out_path, has_alpha=False, is_data=True)


def _extract_packed_image(img, out_path: Path) -> Path:
    out_path.parent.mkdir(parents=True, exist_ok=True)
    if img.packed_file is not None:
        out_path.write_bytes(img.packed_file.data)
        return out_path
    if img.filepath:
        src = Path(bpy.path.abspath(img.filepath))
        if src.exists():
            shutil.copyfile(src, out_path)
            return out_path
    img.filepath_raw = str(out_path)
    img.file_format = "PNG"
    img.save()
    return out_path


# ---------------------------------------------------------------------------
# Clean Scene & Material Builders
# ---------------------------------------------------------------------------


def _clear_scene() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)


def _load_packed(path: Path, colorspace: str = "sRGB", name: str | None = None):
    img = bpy.data.images.load(str(path), check_existing=False)
    if name:
        img.name = name
    try:
        img.colorspace_settings.name = colorspace
    except Exception:
        pass
    try:
        img.pack()
    except Exception:
        pass
    return img


def _make_clean_pbr(
    name: str,
    *,
    albedo_path: Path,
    normal_path: Path | None = None,
    rough_path: Path | None = None,
    roughness: float = 0.62,
    normal_strength: float = 0.65,
    specular: float = 0.42,
    alpha_cutout: bool = False,
    alpha_threshold: float = 0.40,
    double_sided: bool = False,
):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    mat.use_backface_culling = not double_sided
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    out.location = (560, 0)
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.location = (220, 0)
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    bsdf.inputs["Roughness"].default_value = float(roughness)
    bsdf.inputs["Metallic"].default_value = 0.0
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = float(specular)

    tex_alb = nt.nodes.new("ShaderNodeTexImage")
    tex_alb.location = (-260, 220)
    tex_alb.image = _load_packed(albedo_path, "sRGB", name=albedo_path.stem)
    nt.links.new(tex_alb.outputs["Color"], bsdf.inputs["Base Color"])
    if alpha_cutout:
        thresh = nt.nodes.new("ShaderNodeMath")
        thresh.operation = "GREATER_THAN"
        thresh.location = (0, 80)
        thresh.inputs[1].default_value = float(alpha_threshold)
        nt.links.new(tex_alb.outputs["Alpha"], thresh.inputs[0])
        nt.links.new(thresh.outputs["Value"], bsdf.inputs["Alpha"])
        try:
            mat.blend_method = "CLIP"
            mat.alpha_threshold = float(alpha_threshold)
        except Exception:
            pass

    if rough_path is not None and rough_path.exists():
        tex_r = nt.nodes.new("ShaderNodeTexImage")
        tex_r.location = (-260, -40)
        tex_r.image = _load_packed(rough_path, "Non-Color", name=rough_path.stem)
        nt.links.new(tex_r.outputs["Color"], bsdf.inputs["Roughness"])

    if normal_path is not None and normal_path.exists():
        tex_n = nt.nodes.new("ShaderNodeTexImage")
        tex_n.location = (-260, -300)
        tex_n.image = _load_packed(normal_path, "Non-Color", name=normal_path.stem)
        nmap = nt.nodes.new("ShaderNodeNormalMap")
        nmap.location = (0, -300)
        nmap.inputs["Strength"].default_value = float(normal_strength)
        nt.links.new(tex_n.outputs["Color"], nmap.inputs["Color"])
        nt.links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])

    return mat


def _normalize_and_save_prop(
    objs: list,
    prop_id: str,
    out_blend: Path,
    *,
    target_height: float | None = None,
    target_width: float | None = None,
    center_xy: bool = True,
    profile: str = "standard",
) -> int:
    """Apply transforms, scale to real world meters, anchor Z_min=0, validate & save."""
    meshes = [o for o in objs if o.type == "MESH"]
    # Ensure every mesh is directly in the active Scene Collection & unhidden (Poly Haven hides GN collections!)
    for o in meshes:
        o.hide_viewport = False
        o.hide_render = False
        if o.name not in bpy.context.scene.collection.objects:
            bpy.context.scene.collection.objects.link(o)
        for col in list(o.users_collection):
            if col != bpy.context.scene.collection:
                col.objects.unlink(o)
        try:
            o.hide_set(False)
        except Exception:
            pass

    bpy.ops.object.select_all(action="DESELECT")
    for o in meshes:
        o.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    # Measure combined bounds
    xs, ys, zs = [], [], []
    for o in meshes:
        for v in o.data.vertices:
            xs.append(v.co.x)
            ys.append(v.co.y)
            zs.append(v.co.z)
    min_x, max_x = min(xs), max(xs)
    min_y, max_y = min(ys), max(ys)
    min_z, max_z = min(zs), max(zs)
    span_x = max(1e-5, max_x - min_x)
    span_y = max(1e-5, max_y - min_y)
    span_z = max(1e-5, max_z - min_z)

    scale = 1.0
    if target_height is not None:
        scale = target_height / span_z
    elif target_width is not None:
        scale = target_width / max(span_x, span_y)

    cx = (min_x + max_x) * 0.5 if center_xy else 0.0
    cy = (min_y + max_y) * 0.5 if center_xy else 0.0
    for o in meshes:
        for v in o.data.vertices:
            v.co.x = (v.co.x - cx) * scale
            v.co.y = (v.co.y - cy) * scale
            v.co.z = (v.co.z - min_z) * scale
        o.data.update()
        o.location = (0.0, 0.0, 0.0)
        o.rotation_euler = (0.0, 0.0, 0.0)
        o.scale = (1.0, 1.0, 1.0)
        # Keep only active single UV map to minimize vertex memory
        if len(o.data.uv_layers) > 1:
            keep = o.data.uv_layers.active_render or o.data.uv_layers.active or o.data.uv_layers[0]
            for uv in list(o.data.uv_layers):
                if uv != keep:
                    o.data.uv_layers.remove(uv)
            o.data.uv_layers[0].name = "UVMap"

    # Join all meshes into a single clean ASCII-named mesh object for 1-object instancing
    if len(meshes) > 1:
        bpy.ops.object.select_all(action="DESELECT")
        for o in meshes:
            o.select_set(True)
        bpy.context.view_layer.objects.active = meshes[0]
        bpy.ops.object.join()
        root_mesh = bpy.context.view_layer.objects.active
    else:
        root_mesh = meshes[0]

    root_mesh.name = prop_id
    root_mesh.data.name = f"{prop_id}_mesh"

    # Remove any stray objects & Poly Haven sub-collections
    for o in list(bpy.data.objects):
        if o != root_mesh:
            bpy.data.objects.remove(o, do_unlink=True)
    for col in list(bpy.data.collections):
        bpy.data.collections.remove(col)
    root_mesh.hide_viewport = False
    root_mesh.hide_render = False
    try:
        root_mesh.hide_set(False)
    except Exception:
        pass
    for block_coll in (bpy.data.meshes, bpy.data.materials, bpy.data.images):
        for b in list(block_coll):
            if b.users == 0:
                block_coll.remove(b)

    report = V.validate_prop(prop_id, origin="bottom", profile=profile)
    if not report.ok:
        report.print_report()
        raise RuntimeError(f"Prop validation FAILED for {prop_id} ({profile})")

    tris = V.count_triangles([root_mesh])
    out_blend.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=str(out_blend), compress=True)
    dims = [round(d, 2) for d in root_mesh.dimensions]
    print(f"  [OK] {prop_id:20s} ({profile:8s}) tris={tris:6d} dims={dims} -> {out_blend.name}")
    return tris


# ---------------------------------------------------------------------------
# 1. Orthographic Blender PBR Baking of Poly Haven 3D Botanical Branch Sprays
# ---------------------------------------------------------------------------


def _bake_polyhaven_leaf_spray_atlas(
    blend_path: Path,
    branch_names: list[str],
    leaf_names: list[str],
    out_prefix: Path,
    res: int = 1024,
    *,
    leaf_tint: tuple[float, float, float] = (1.12, 1.16, 1.04),
    seed: int = 7,
) -> tuple[Path, Path]:
    """Arrange real Poly Haven 3D twigs & leaves into a lush fan bough and render
    pure-alpha transparent BaseColor RGBA + crisp Normal PNG inside Blender!"""
    alb_out = Path(f"{out_prefix}_rgba.png")
    nrm_out = Path(f"{out_prefix}_normal.png")
    if alb_out.exists() and nrm_out.exists():
        chk = bpy.data.images.load(str(alb_out), check_existing=False)
        w = chk.size[0]
        bpy.data.images.remove(chk)
        if w == res:
            return alb_out, nrm_out

    bpy.ops.wm.open_mainfile(filepath=str(blend_path))
    # Keep only the requested branch/leaf source meshes
    keep = set(branch_names + leaf_names)
    for o in list(bpy.data.objects):
        if o.name not in keep:
            bpy.data.objects.remove(o, do_unlink=True)

    src_branches = [bpy.data.objects[n] for n in branch_names if n in bpy.data.objects]
    src_leaves = [bpy.data.objects[n] for n in leaf_names if n in bpy.data.objects]

    # Hide originals off-screen and place a rich dense botanical spray centered at (0, 0, 0)
    for o in src_branches + src_leaves:
        o.location = (50.0, 50.0, -50.0)

    rng = random.Random(seed)
    placed = []

    def _spawn(src, loc, rot_xyz, scale_f):
        c = src.copy()
        c.data = src.data
        c.location = loc
        c.rotation_euler = Euler(rot_xyz, "XYZ")
        c.scale = (scale_f, scale_f, scale_f)
        c.hide_viewport = False
        c.hide_render = False
        bpy.context.scene.collection.objects.link(c)
        placed.append(c)

    # Radial fan of 3 woody branches rising from bottom center (0, -0.34, 0) -> lush crown
    if src_branches:
        for bi, (ang, sc, y_off) in enumerate(((-0.42, 1.35, -0.24), (0.0, 1.45, -0.26), (0.42, 1.35, -0.24))):
            _spawn(src_branches[bi % len(src_branches)], (math.sin(ang) * 0.07, y_off, -0.02), (0.05, 0.0, ang), sc)

    # Lush overlapping center + rings of Poly Haven 3D botanical leaf clusters forming a rich full spray
    if src_leaves:
        n_rings = [
            (0.00, 0.05, 5, 0.06, 1.72),
            (0.14, 0.04, 9, 0.15, 1.60),
            (0.26, 0.02, 13, 0.26, 1.45),
            (0.34, -0.02, 14, 0.34, 1.24),
        ]
        idx = 0
        for rad, z_base, count, r_xy, sc_base in n_rings:
            for k in range(count):
                ang = (k / max(1, count)) * 2.0 * math.pi + rng.uniform(-0.22, 0.22)
                rr = r_xy * rng.uniform(0.84, 1.08)
                x = math.cos(ang) * rr * 0.96
                y = math.sin(ang) * rr * 0.96 + 0.02
                z = z_base + rng.uniform(-0.04, 0.04)
                yaw = ang + rng.uniform(-0.7, 0.7)
                rx = rng.uniform(-0.28, 0.28)
                ry = rng.uniform(-0.28, 0.28)
                sc = sc_base * rng.uniform(0.85, 1.18)
                _spawn(src_leaves[idx % len(src_leaves)], (x, y, z), (rx, ry, yaw), sc)
                idx += 1

    # Ensure every leaf material uses alpha cutout cleanly in EEVEE & has crisp flat-lit diffuse
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE"
    scene.render.film_transparent = True
    scene.render.resolution_x = res
    scene.render.resolution_y = res
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    scene.view_settings.view_transform = "Standard"
    scene.view_settings.look = "None"
    scene.view_settings.exposure = 0.0

    # Neutral bright top-down studio light for clean photographic albedo (slight soft leaf self-depth!)
    world = bpy.data.worlds.new("BakeWorld")
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = (1.0, 1.0, 1.0, 1.0)
        bg.inputs["Strength"].default_value = 0.95
    scene.world = world

    sun_data = bpy.data.lights.new("SunBake", type="SUN")
    sun_data.energy = 1.65
    sun_obj = bpy.data.objects.new("SunBake", sun_data)
    sun_obj.rotation_euler = (math.radians(18.0), math.radians(12.0), 0.0)
    scene.collection.objects.link(sun_obj)

    cam_data = bpy.data.cameras.new("OrthoCam")
    cam_data.type = "ORTHO"
    cam_data.ortho_scale = 1.12
    cam_obj = bpy.data.objects.new("OrthoCam", cam_data)
    cam_obj.location = (0.0, 0.0, 2.5)
    cam_obj.rotation_euler = (0.0, 0.0, 0.0)
    scene.collection.objects.link(cam_obj)
    scene.camera = cam_obj

    raw_alb = Path(f"{out_prefix}_raw_alb.png")
    raw_alb.parent.mkdir(parents=True, exist_ok=True)
    scene.render.filepath = str(raw_alb)
    bpy.ops.render.render(write_still=True)

    # Second pass: clean object-space/tangent normal render using emission shader of geometry Normal!
    # Map normal (nx, ny, nz) -> (nx*0.5+0.5, ny*0.5+0.5, nz*0.5+0.5)
    nrm_mat = bpy.data.materials.new("MAT_BakeNormal")
    nrm_mat.use_nodes = True
    nt = nrm_mat.node_tree
    nt.nodes.clear()
    out_n = nt.nodes.new("ShaderNodeOutputMaterial")
    em = nt.nodes.new("ShaderNodeEmission")
    geo = nt.nodes.new("ShaderNodeNewGeometry")
    v_mul = nt.nodes.new("ShaderNodeVectorMath")
    v_mul.operation = "MULTIPLY_ADD"
    v_mul.inputs[1].default_value = (0.5, 0.5, 0.5)
    v_mul.inputs[2].default_value = (0.5, 0.5, 0.5)
    nt.links.new(geo.outputs["Normal"], v_mul.inputs[0])
    nt.links.new(v_mul.outputs["Vector"], em.inputs["Color"])
    nt.links.new(em.outputs["Emission"], out_n.inputs["Surface"])

    # Replace surface outputs of each leaf/branch material preserving any alpha cutout!
    for mat in list(bpy.data.materials):
        if mat == nrm_mat or not mat.use_nodes:
            continue
        mnt = mat.node_tree
        bsdf = next((n for n in mnt.nodes if n.type == "BSDF_PRINCIPLED"), None)
        out_m = next((n for n in mnt.nodes if n.type == "OUTPUT_MATERIAL"), None)
        if not bsdf or not out_m:
            continue
        alpha_links = list(bsdf.inputs["Alpha"].links)
        # Keep alpha mask by driving Principled with BaseColor=0, Emission=encoded normal!
        bsdf.inputs["Base Color"].default_value = (0.0, 0.0, 0.0, 1.0)
        bsdf.inputs["Roughness"].default_value = 1.0
        if "Specular IOR Level" in bsdf.inputs:
            bsdf.inputs["Specular IOR Level"].default_value = 0.0
        g_node = mnt.nodes.new("ShaderNodeNewGeometry")
        ma_node = mnt.nodes.new("ShaderNodeVectorMath")
        ma_node.operation = "MULTIPLY_ADD"
        ma_node.inputs[1].default_value = (0.5, 0.5, 0.5)
        ma_node.inputs[2].default_value = (0.5, 0.5, 0.5)
        mnt.links.new(g_node.outputs["Normal"], ma_node.inputs[0])
        if "Emission Color" in bsdf.inputs:
            mnt.links.new(ma_node.outputs["Vector"], bsdf.inputs["Emission Color"])
            bsdf.inputs["Emission Strength"].default_value = 1.0
        # Ensure original alpha link remains intact
        if not alpha_links and "Alpha" in bsdf.inputs:
            bsdf.inputs["Alpha"].default_value = 1.0

    # Turn off lights so only emitted encoded normal renders
    sun_data.energy = 0.0
    if bg:
        bg.inputs["Strength"].default_value = 0.0
    scene.view_settings.view_transform = "Raw"
    raw_nrm = Path(f"{out_prefix}_raw_nrm.png")
    scene.render.filepath = str(raw_nrm)
    bpy.ops.render.render(write_still=True)

    # Post-process: lift sunlit leaf vitality slightly + dilate RGB outward into alpha=0 pixels!
    arr = _load_rgba_array(raw_alb, is_data=False)
    rgb = np.clip(arr[:, :, :3] * np.array(leaf_tint, dtype=np.float32)[None, None, :], 0.0, 1.0)
    lum = rgb[:, :, 0:1] * 0.299 + rgb[:, :, 1:2] * 0.587 + rgb[:, :, 2:3] * 0.114
    rgb = np.clip(lum + (rgb - lum) * 1.14, 0.0, 1.0)
    arr[:, :, :3] = rgb
    arr = _dilate_rgba(arr, iters=22, thresh=0.06)
    _write_png_array(arr, alb_out, has_alpha=True, is_data=False)

    narr = _load_rgba_array(raw_nrm, is_data=True)
    mask = narr[:, :, 3:4] > 0.1
    flat_n = np.array([0.5, 0.5, 1.0], dtype=np.float32)[None, None, :]
    n_rgb = np.where(mask, narr[:, :, :3], flat_n)
    n_out = np.concatenate([n_rgb, np.ones_like(mask, dtype=np.float32)], axis=-1)
    _write_png_array(n_out, nrm_out, has_alpha=False, is_data=True)

    raw_alb.unlink(missing_ok=True)
    raw_nrm.unlink(missing_ok=True)
    print(f"  [BAKE] botanical spray ({res}px) -> {alb_out.name}, {nrm_out.name}")
    return alb_out, nrm_out


# ---------------------------------------------------------------------------
# 2. Prop Builders (STD + HD)
# ---------------------------------------------------------------------------


def build_szbay_palm(src_dir: Path, tex_dir: Path) -> None:
    """Prop 1: Tall Shenzhen Royal/Queen Palm from BlenderKit CC0 Palm Tree Medium Dense."""
    src_blend = src_dir / "bk_palm_dense.blend"
    raw_dir = tex_dir / "bk_palm_raw"
    raw_dir.mkdir(parents=True, exist_ok=True)

    # Extract original packed 2K textures once
    bpy.ops.wm.open_mainfile(filepath=str(src_blend))
    imgs = {}
    for im in bpy.data.images:
        if im.size[0] > 0:
            imgs[im.name] = _extract_packed_image(im, raw_dir / im.name)

    for profile, out_dir, tex_sz, nrm_sz, dec_ratio, trunk_dec in (
        ("standard", STD_PROPS_DIR, 1024, 512, 0.16, 0.30),
        ("ultra", HD_PROPS_DIR, 2048, 1024, 1.00, 1.00),
    ):
        tdir = tex_dir / f"szbay_palm_{profile}"
        bark1_alb = _save_rgba_png(
            imgs["T_PalmTree_Bark_01_BC.jpg"],
            None,
            tdir / "szbay_palm_bark1_albedo.png",
            tex_sz,
            bright=1.04,
            sat=0.92,
            ao_path=imgs["T_PalmTree_Bark_01_OC.jpg"],
            ao_strength=0.32,
        )
        bark1_nrm = _save_noncolor_png(imgs["T_PalmTree_Bark_01_NM.jpg"], tdir / "szbay_palm_bark1_normal.png", nrm_sz)
        bark1_rgh = _save_noncolor_png(imgs["T_PalmTree_Bark_01_RH.jpg"], tdir / "szbay_palm_bark1_rough.png", nrm_sz, mode="L")

        bark2_alb = _save_rgba_png(
            imgs["T_PalmTree_Bark_02_BC.jpg"],
            None,
            tdir / "szbay_palm_bark2_albedo.png",
            min(tex_sz, 1024),
            bright=1.02,
            ao_path=imgs["T_PalmTree_Bark_02_OC.jpg"],
            ao_strength=0.32,
        )
        bark2_nrm = _save_noncolor_png(imgs["T_PalmTree_Bark_02_NM.jpg"], tdir / "szbay_palm_bark2_normal.png", nrm_sz)
        bark2_rgh = _save_noncolor_png(imgs["T_PalmTree_Bark_02_RH.jpg"], tdir / "szbay_palm_bark2_rough.png", nrm_sz, mode="L")

        leaf1_alb = _save_rgba_png(
            imgs["T_PalmTree_Leaf_01_BC.jpg"],
            imgs["T_PalmTree_Leaf_01_OP.jpg"],
            tdir / "szbay_palm_leaf1_rgba.png",
            tex_sz,
            bright=0.84,
            sat=1.28,
            tint=(0.82, 1.06, 0.74),
            ao_path=imgs["T_PalmTree_Leaf_01_OC.jpg"],
            ao_strength=0.30,
        )
        leaf2_alb = _save_rgba_png(
            imgs["T_PalmTree_Leaf_02_BC.jpg"],
            imgs["T_PalmTree_Leaf_01_OP.jpg"],
            tdir / "szbay_palm_leaf2_rgba.png",
            tex_sz,
            bright=0.82,
            sat=1.24,
            tint=(0.84, 1.04, 0.74),
            ao_path=imgs["T_PalmTree_Leaf_01_OC.jpg"],
            ao_strength=0.30,
        )
        leaf_nrm = _save_noncolor_png(imgs["T_PalmTree_Leaf_01_NM.jpg"], tdir / "szbay_palm_leaf_normal.png", nrm_sz)

        bpy.ops.wm.open_mainfile(filepath=str(src_blend))
        meshes = [bpy.data.objects["Palm Tree_M_01_T"], bpy.data.objects["Palm Tree_M_01_L"]]
        for o in list(bpy.data.objects):
            if o not in meshes:
                bpy.data.objects.remove(o, do_unlink=True)

        # Keep UVmap_0, remove LightMapUV before decimation
        for o in meshes:
            for uv in list(o.data.uv_layers):
                if uv.name != "UVmap_0":
                    o.data.uv_layers.remove(uv)
            o.data.uv_layers[0].name = "UVMap"

        # Clean Principled BSDF materials (glTF-native)
        mat_map = {
            "MI_MWPalmTree_Bark_01": _make_clean_pbr(
                "MAT_SzBayPalmBark1", albedo_path=bark1_alb, normal_path=bark1_nrm, rough_path=bark1_rgh, normal_strength=0.72
            ),
            "MI_MWPalmTree_Bark_02": _make_clean_pbr(
                "MAT_SzBayPalmBark2", albedo_path=bark2_alb, normal_path=bark2_nrm, rough_path=bark2_rgh, normal_strength=0.72
            ),
            "MI_MWPalmTree_Canopy_01": _make_clean_pbr(
                "MAT_SzBayPalmLeaf1", albedo_path=leaf1_alb, normal_path=leaf_nrm, roughness=0.64, normal_strength=0.50, specular=0.26, alpha_cutout=True, alpha_threshold=0.38, double_sided=True
            ),
            "MI_MWPalmTree_Canopy_02": _make_clean_pbr(
                "MAT_SzBayPalmLeaf2", albedo_path=leaf2_alb, normal_path=leaf_nrm, roughness=0.66, normal_strength=0.50, specular=0.26, alpha_cutout=True, alpha_threshold=0.38, double_sided=True
            ),
        }
        for o in meshes:
            for i, m in enumerate(o.data.materials):
                if m and m.name in mat_map:
                    o.data.materials[i] = mat_map[m.name]

        # Gently decimate for Standard while keeping UV boundaries strictly intact
        if dec_ratio < 0.99:
            for o in meshes:
                bpy.ops.object.select_all(action="DESELECT")
                o.select_set(True)
                bpy.context.view_layer.objects.active = o
                mod = o.modifiers.new(name="Decimate", type="DECIMATE")
                mod.decimate_type = "COLLAPSE"
                mod.ratio = trunk_dec if o.name.endswith("_T") else dec_ratio
                mod.delimit = {"UV", "MATERIAL"}
                bpy.ops.object.modifier_apply(modifier=mod.name)

        _normalize_and_save_prop(
            meshes, "szbay_palm", out_dir / "szbay_palm.blend", target_height=11.0, center_xy=True, profile=profile
        )


def build_szbay_palm_twin(src_dir: Path, tex_dir: Path) -> None:
    """Prop 2: Leaning Coastal Twin Palm from OpenGameArt CC0 Nobiax Palm Pack V3."""
    v3_dir = src_dir / "oga_palm_v3"

    for profile, out_dir, tex_sz, nrm_sz in (
        ("standard", STD_PROPS_DIR, 1024, 512),
        ("ultra", HD_PROPS_DIR, 2048, 1024),
    ):
        tdir = tex_dir / f"szbay_palm_twin_{profile}"
        alb_p = _save_rgba_png(
            v3_dir / "diffuse.tga",
            None,
            tdir / "szbay_palm_twin_rgba.png",
            tex_sz,
            bright=1.34,
            sat=1.12,
            tint=(1.02, 1.08, 0.94),
            use_rgb_alpha=True,
        )
        nrm_p = _save_noncolor_png(v3_dir / "normal.tga", tdir / "szbay_palm_twin_normal.png", nrm_sz)
        rgh_p = _save_noncolor_png(v3_dir / "specular.tga", tdir / "szbay_palm_twin_rough.png", nrm_sz, invert_spec=True)

        _clear_scene()
        bpy.ops.wm.obj_import(filepath=str(v3_dir / "palm_dual.obj"))
        meshes = [o for o in bpy.data.objects if o.type == "MESH"]
        mat = _make_clean_pbr(
            "MAT_SzBayPalmTwinLeaf",
            albedo_path=alb_p,
            normal_path=nrm_p,
            rough_path=rgh_p,
            normal_strength=0.65,
            alpha_cutout=True,
            alpha_threshold=0.38,
            double_sided=True,
        )
        for o in meshes:
            o.data.materials.clear()
            o.data.materials.append(mat)
            for p in o.data.polygons:
                p.use_smooth = True

        _normalize_and_save_prop(
            meshes, "szbay_palm_twin", out_dir / "szbay_palm_twin.blend", target_height=9.2, center_xy=True, profile=profile
        )


def _voxel_cluster_points(pts: np.ndarray, voxel_size: float, max_clusters: int, seed: int = 0) -> list[Vector]:
    """Deterministically reduce dense leaf vertex cloud to evenly-spaced canopy branch centroids."""
    if len(pts) == 0:
        return []
    keys = np.floor(pts / voxel_size).astype(np.int32)
    buckets: dict[tuple[int, int, int], list[np.ndarray]] = {}
    for k, p in zip(keys, pts):
        tk = (int(k[0]), int(k[1]), int(k[2]))
        if tk not in buckets:
            buckets[tk] = [p]
        else:
            buckets[tk].append(p)
    centers = [np.mean(v, axis=0) for v in buckets.values()]
    rng = random.Random(seed)
    rng.shuffle(centers)
    if len(centers) > max_clusters:
        centers = centers[:max_clusters]
    return [Vector((float(c[0]), float(c[1]), float(c[2]))) for c in centers]


def _build_canopy_card_mesh(
    name: str,
    centers: list[Vector],
    card_size: float,
    mat,
    *,
    seed: int = 0,
) -> bpy.types.Object:
    """Build curved 2-quad folded botanical foliage cards with outward-ellipsoid normals!"""
    rng = random.Random(seed)
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")

    # Compute canopy centroid & radii for smooth outward normal shading (AAA SpeedTree trick!)
    if centers:
        cx = sum(c.x for c in centers) / len(centers)
        cy = sum(c.y for c in centers) / len(centers)
        cz = sum(c.z for c in centers) / len(centers) - 0.15
        canopy_center = Vector((cx, cy, cz))
    else:
        canopy_center = Vector((0, 0, 1))

    for idx, c in enumerate(centers):
        sz = card_size * rng.uniform(0.82, 1.24)
        hw = sz * 0.50
        hh = sz * 0.50
        # Orient card outward from canopy center with natural organic tilt variation
        out = (c - canopy_center)
        if out.length < 1e-4:
            out = Vector((0, 0, 1))
        else:
            out.normalize()
        # Create two crossed curved cards per cluster so tree looks voluminous from ANY camera angle!
        for pair in range(2):
            yaw = math.atan2(out.y, out.x) + pair * (math.pi * 0.48) + rng.uniform(-0.45, 0.45)
            pitch = (0.35 + 0.55 * max(0.0, out.z)) + pair * 0.35 + rng.uniform(-0.25, 0.25)
            roll = rng.uniform(-0.45, 0.45)
            rot = Euler((pitch, roll, yaw), "XYZ").to_matrix()
            # 2-quad gently V-folded spray (convex arch toward sky/outward!)
            fold = hw * 0.26
            pts_local = [
                Vector((-hw, -hh, -fold)),
                Vector((0.0, -hh, 0.0)),
                Vector((hw, -hh, -fold)),
                Vector((-hw, hh, -fold)),
                Vector((0.0, hh, 0.0)),
                Vector((hw, hh, -fold)),
            ]
            jitter = Vector((rng.uniform(-0.08, 0.08), rng.uniform(-0.08, 0.08), rng.uniform(-0.06, 0.06))) * card_size
            bvs = [bm.verts.new(c + jitter + (rot @ lp)) for lp in pts_local]
            quads = [
                ((bvs[0], bvs[1], bvs[4], bvs[3]), [(0.0, 0.0), (0.5, 0.0), (0.5, 1.0), (0.0, 1.0)]),
                ((bvs[1], bvs[2], bvs[5], bvs[4]), [(0.5, 0.0), (1.0, 0.0), (1.0, 1.0), (0.5, 1.0)]),
            ]
            for qv, quv in quads:
                try:
                    f = bm.faces.new(qv)
                    f.smooth = True
                    for loop, uv in zip(f.loops, quv):
                        loop[uv_layer].uv = uv
                except ValueError:
                    pass

    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    mesh.materials.append(mat)

    # Set smooth outward-ellipsoid custom split normals so sunlight wraps naturally across crown!
    custom_nrms = []
    for poly in mesh.polygons:
        for li in poly.loop_indices:
            vi = mesh.loops[li].vertex_index
            p = mesh.vertices[vi].co
            n = Vector((p.x - canopy_center.x, p.y - canopy_center.y, (p.z - canopy_center.z) * 1.15 + 0.35))
            if n.length < 1e-5:
                n = Vector((0, 0, 1))
            else:
                n.normalize()
            custom_nrms.append(tuple(n))
    mesh.normals_split_custom_set(custom_nrms)
    mesh.update()

    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    return obj


def _build_polyhaven_tree(
    *,
    prop_id: str,
    src_blend: Path,
    src_tex_dir: Path,
    trunk_obj_name: str,
    lod1_obj_name: str,
    trunk_mat_name: str,
    leaf_mat_name: str,
    branch_spray_names: list[str],
    leaf_spray_names: list[str],
    bark_diff_name: str,
    bark_nrm_name: str,
    bark_rgh_name: str,
    target_height: float,
    voxel_std: float,
    max_cards_std: int,
    card_sz_std: float,
    voxel_hd: float,
    max_cards_hd: int,
    card_sz_hd: float,
    leaf_tint: tuple[float, float, float],
    tex_dir: Path,
    seed: int,
) -> None:
    """AAA SpeedTree-style Poly Haven CC0 tree: real photogrammetry trunk + baked 3D botanical sprays."""
    # 1. Bake real Poly Haven 3D branch+leaf cluster textures at 1024px (STD) and 2048px (HD)
    spray_std_alb, spray_std_nrm = _bake_polyhaven_leaf_spray_atlas(
        src_blend, branch_spray_names, leaf_spray_names, tex_dir / f"{prop_id}_spray_std", res=1024, leaf_tint=leaf_tint, seed=seed
    )
    spray_hd_alb, spray_hd_nrm = _bake_polyhaven_leaf_spray_atlas(
        src_blend, branch_spray_names, leaf_spray_names, tex_dir / f"{prop_id}_spray_hd", res=2048, leaf_tint=leaf_tint, seed=seed
    )

    # 2. Extract exact canopy leaf vertex cloud from Poly Haven's real photogrammetry LOD1
    bpy.ops.wm.open_mainfile(filepath=str(src_blend))
    lod1 = bpy.data.objects[lod1_obj_name]
    mat_idx_leaf = next((i for i, m in enumerate(lod1.data.materials) if m and m.name == leaf_mat_name), -1)
    leaf_pts_list = []
    wm = lod1.matrix_world
    for poly in lod1.data.polygons:
        if poly.material_index == mat_idx_leaf:
            c = wm @ poly.center
            leaf_pts_list.append((c.x, c.y, c.z))
    leaf_pts = np.array(leaf_pts_list, dtype=np.float32)

    for profile, out_dir, tex_sz, nrm_sz, trunk_dec, voxel_sz, max_c, card_sz, sp_alb, sp_nrm in (
        ("standard", STD_PROPS_DIR, 1024, 512, 0.036, voxel_std, max_cards_std, card_sz_std, spray_std_alb, spray_std_nrm),
        ("ultra", HD_PROPS_DIR, 1024, 1024, 0.22, voxel_hd, max_cards_hd, card_sz_hd, spray_hd_alb, spray_hd_nrm),
    ):
        tdir = tex_dir / f"{prop_id}_{profile}"
        bark_alb = _save_rgba_png(
            src_tex_dir / bark_diff_name, None, tdir / f"{prop_id}_bark_albedo.png", tex_sz, bright=1.10, sat=0.95
        )
        bark_nrm = _save_noncolor_png(src_tex_dir / bark_nrm_name, tdir / f"{prop_id}_bark_normal.png", nrm_sz)
        bark_rgh = _save_noncolor_png(src_tex_dir / bark_rgh_name, tdir / f"{prop_id}_bark_rough.png", 512, mode="L")
        sp_nrm_sized = _save_noncolor_png(sp_nrm, tdir / f"{prop_id}_spray_normal.png", nrm_sz)

        bpy.ops.wm.open_mainfile(filepath=str(src_blend))
        trunk = bpy.data.objects[trunk_obj_name]
        # Remove any Geometry Nodes modifiers so we keep only the real sculpted photogrammetry trunk & limbs!
        for mod in list(trunk.modifiers):
            trunk.modifiers.remove(mod)
        for o in list(bpy.data.objects):
            if o != trunk:
                bpy.data.objects.remove(o, do_unlink=True)

        trunk.hide_viewport = False
        trunk.hide_render = False
        if trunk.name not in bpy.context.scene.collection.objects:
            bpy.context.scene.collection.objects.link(trunk)
        for col in list(trunk.users_collection):
            if col != bpy.context.scene.collection:
                col.objects.unlink(trunk)
        try:
            trunk.hide_set(False)
        except Exception:
            pass

        bpy.ops.object.select_all(action="DESELECT")
        trunk.select_set(True)
        bpy.context.view_layer.objects.active = trunk
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

        # Trim Poly Haven photogrammetry ground-patch skirt polygons around trunk base (island_tree_02)
        if prop_id == "szbay_banyan":
            bm_t = bmesh.new()
            bm_t.from_mesh(trunk.data)
            bm_t.verts.ensure_lookup_table()
            zs_t = [v.co.z for v in bm_t.verts]
            zmin_t = min(zs_t)
            # Remove flat ground skirt faces extending > 0.36m radially near bottom z < zmin + 0.14m
            cx_b = sum(v.co.x for v in bm_t.verts if v.co.z < zmin_t + 0.35) / max(1, sum(1 for v in bm_t.verts if v.co.z < zmin_t + 0.35))
            cy_b = sum(v.co.y for v in bm_t.verts if v.co.z < zmin_t + 0.35) / max(1, sum(1 for v in bm_t.verts if v.co.z < zmin_t + 0.35))
            skirt = [
                f for f in bm_t.faces
                if f.calc_center_median().z < zmin_t + 0.16
                and math.hypot(f.calc_center_median().x - cx_b, f.calc_center_median().y - cy_b) > 0.34
            ]
            if skirt:
                bmesh.ops.delete(bm_t, geom=skirt, context="FACES")
            bm_t.to_mesh(trunk.data)
            bm_t.free()

        # Clean decimation preserving sculpted gnarls & UV seam boundaries
        mod = trunk.modifiers.new(name="TrunkDecimate", type="DECIMATE")
        mod.decimate_type = "COLLAPSE"
        mod.ratio = trunk_dec
        mod.delimit = {"UV"}
        bpy.ops.object.modifier_apply(modifier=mod.name)
        for p in trunk.data.polygons:
            p.use_smooth = True

        mat_bark = _make_clean_pbr(
            f"MAT_{prop_id}_Bark", albedo_path=bark_alb, normal_path=bark_nrm, rough_path=bark_rgh, normal_strength=0.78
        )
        trunk.data.materials.clear()
        trunk.data.materials.append(mat_bark)

        mat_leaf = _make_clean_pbr(
            f"MAT_{prop_id}_Leaf",
            albedo_path=sp_alb,
            normal_path=sp_nrm_sized,
            roughness=0.72,
            normal_strength=0.45,
            specular=0.22,
            alpha_cutout=True,
            alpha_threshold=0.38,
            double_sided=True,
        )
        centers = _voxel_cluster_points(leaf_pts, voxel_sz, max_c, seed=seed)
        canopy = _build_canopy_card_mesh(f"{prop_id}_Canopy", centers, card_sz, mat_leaf, seed=seed)

        _normalize_and_save_prop(
            [trunk, canopy], prop_id, out_dir / f"{prop_id}.blend", target_height=target_height, center_xy=True, profile=profile
        )


def build_szbay_banyan_and_urban_trees(src_dir: Path, tex_dir: Path) -> None:
    """Props 3 & 4: Wide Coastal Shade Tree (island_tree_02) + Urban Boulevard Tree (tree_small_02)."""
    _build_polyhaven_tree(
        prop_id="szbay_banyan",
        src_blend=src_dir / "ph_island_tree_02" / "island_tree_02_1k.blend",
        src_tex_dir=src_dir / "ph_island_tree_02" / "textures",
        trunk_obj_name="island_tree_02_geometry_nodes",
        lod1_obj_name="island_tree_02_LOD1",
        trunk_mat_name="island_tree_02",
        leaf_mat_name="island_tree_02_leaves",
        branch_spray_names=["island_tree_branches_a_LOD0", "island_tree_branches_b_LOD0", "island_tree_branches_c_LOD0"],
        leaf_spray_names=["island_tree_leaves_a_LOD0", "island_tree_leaves_b_LOD0", "island_tree_leaves_c_LOD0"],
        bark_diff_name="island_tree_02_diff_1k.jpg",
        bark_nrm_name="island_tree_02_nor_gl_1k.exr",
        bark_rgh_name="island_tree_02_rough_1k.exr",
        target_height=7.4,
        voxel_std=0.46,
        max_cards_std=105,
        card_sz_std=1.08,
        voxel_hd=0.24,
        max_cards_hd=540,
        card_sz_hd=0.70,
        leaf_tint=(0.86, 1.04, 0.78),
        tex_dir=tex_dir,
        seed=11,
    )

    _build_polyhaven_tree(
        prop_id="szbay_urban_tree",
        src_blend=src_dir / "ph_tree_small_02" / "tree_small_02_1k.blend",
        src_tex_dir=src_dir / "ph_tree_small_02" / "textures",
        trunk_obj_name="tree_small_02_trunk",
        lod1_obj_name="tree_small_02_LOD1",
        trunk_mat_name="tree_small_02_trunk",
        leaf_mat_name="tree_small_02_leaves",
        branch_spray_names=[],
        leaf_spray_names=["tree_small_02_leaves_a_LOD0", "tree_small_02_leaves_b_LOD0", "tree_small_02_leaves_c_LOD0", "tree_small_02_leaves_d_LOD0"],
        bark_diff_name="tree_small_02_diff_1k.jpg",
        bark_nrm_name="tree_small_02_nor_gl_1k.exr",
        bark_rgh_name="tree_small_02_rough_1k.exr",
        target_height=8.0,
        voxel_std=0.48,
        max_cards_std=95,
        card_sz_std=1.10,
        voxel_hd=0.26,
        max_cards_hd=480,
        card_sz_hd=0.74,
        leaf_tint=(0.84, 1.02, 0.76),
        tex_dir=tex_dir,
        seed=23,
    )


def build_szbay_shrub(src_dir: Path, tex_dir: Path) -> None:
    """Prop 5: Lush Subtropical Park Shrub from BlenderKit CC0 Shrub (LeafSet04 2K PBR)."""
    src_blend = src_dir / "bk_shrub_a.blend"
    raw_dir = tex_dir / "bk_shrub_raw"
    raw_dir.mkdir(parents=True, exist_ok=True)

    bpy.ops.wm.open_mainfile(filepath=str(src_blend))
    imgs = {}
    for im in bpy.data.images:
        if im.size[0] > 0:
            imgs[im.name] = _extract_packed_image(im, raw_dir / im.name)

    for profile, out_dir, tex_sz, nrm_sz, keep_leaf_frac, leaf_grow, stem_dec in (
        ("standard", STD_PROPS_DIR, 1024, 512, 0.042, 2.05, 0.04),
        ("ultra", HD_PROPS_DIR, 2048, 1024, 0.28, 1.32, 0.24),
    ):
        tdir = tex_dir / f"szbay_shrub_{profile}"
        leaf_alb = _save_rgba_png(
            imgs["LeafSet04_col.jpg"],
            imgs["LeafSet04_mask.jpg"],
            tdir / "szbay_shrub_leaf_rgba.png",
            tex_sz,
            bright=1.12,
            sat=1.10,
            tint=(1.00, 1.08, 0.96),
        )
        leaf_nrm = _save_noncolor_png(imgs["LeafSet04_nrm.jpg"], tdir / "szbay_shrub_leaf_normal.png", nrm_sz)
        leaf_rgh = _save_noncolor_png(imgs["LeafSet04_rgh.jpg"], tdir / "szbay_shrub_leaf_rough.png", 512, mode="L")

        bpy.ops.wm.open_mainfile(filepath=str(src_blend))
        ob = bpy.data.objects["tree.001"]
        for o in list(bpy.data.objects):
            if o != ob:
                bpy.data.objects.remove(o, do_unlink=True)
        # Keep UVMap (render UV) and drop automap!
        for uv in list(ob.data.uv_layers):
            if uv.name != "UVMap":
                ob.data.uv_layers.remove(uv)

        # Split woody stems (mat 0) and leaves (mat 1) so stems can decimate cleanly
        # while leaves are spatially subsampled + scaled up WITHOUT mangling leaf card UVs!
        bm = bmesh.new()
        bm.from_mesh(ob.data)
        bm.faces.ensure_lookup_table()
        stem_mat_idx = next((i for i, m in enumerate(ob.data.materials) if m and "pine" in m.name), 0)
        leaf_mat_idx = 1 - stem_mat_idx

        # Extract leaf faces into a clean subsampled mesh (each connected leaf island kept/dropped whole!)
        bm_leaves = bm.copy()
        to_del_stem = [f for f in bm_leaves.faces if f.material_index != leaf_mat_idx]
        bmesh.ops.delete(bm_leaves, geom=to_del_stem, context="FACES")

        # Find connected leaf islands so we keep whole intact leaves!
        visited = set()
        islands = []
        for f in bm_leaves.faces:
            if f in visited:
                continue
            comp = []
            stack = [f]
            visited.add(f)
            while stack:
                cur = stack.pop()
                comp.append(cur)
                for e in cur.edges:
                    for nf in e.link_faces:
                        if nf not in visited:
                            visited.add(nf)
                            stack.append(nf)
            islands.append(comp)

        rng = random.Random(31)
        rng.shuffle(islands)
        keep_n = max(60, int(len(islands) * keep_leaf_frac))
        drop_faces = []
        for comp in islands[keep_n:]:
            drop_faces.extend(comp)
        if drop_faces:
            bmesh.ops.delete(bm_leaves, geom=drop_faces, context="FACES")

        # Slightly enlarge kept leaf islands around their own centroid so foliage stays lush & full!
        kept_visited = set()
        for f in bm_leaves.faces:
            if f in kept_visited:
                continue
            comp_verts = set()
            stack = [f]
            kept_visited.add(f)
            while stack:
                cur = stack.pop()
                for v in cur.verts:
                    comp_verts.add(v)
                for e in cur.edges:
                    for nf in e.link_faces:
                        if nf not in kept_visited:
                            kept_visited.add(nf)
                            stack.append(nf)
            c = sum((v.co for v in comp_verts), Vector()) / max(1, len(comp_verts))
            for v in comp_verts:
                v.co = c + (v.co - c) * leaf_grow

        leaf_mesh = bpy.data.meshes.new("szbay_shrub_leaves_me")
        bm_leaves.to_mesh(leaf_mesh)
        bm_leaves.free()
        leaf_obj = bpy.data.objects.new("szbay_shrub_leaves", leaf_mesh)
        bpy.context.scene.collection.objects.link(leaf_obj)

        # Keep woody stems in original object & decimate cleanly
        to_del_leaf = [f for f in bm.faces if f.material_index != stem_mat_idx]
        bmesh.ops.delete(bm, geom=to_del_leaf, context="FACES")
        bm.to_mesh(ob.data)
        bm.free()

        bpy.ops.object.select_all(action="DESELECT")
        ob.select_set(True)
        bpy.context.view_layer.objects.active = ob
        mod = ob.modifiers.new(name="StemDec", type="DECIMATE")
        mod.decimate_type = "COLLAPSE"
        mod.ratio = stem_dec
        bpy.ops.object.modifier_apply(modifier=mod.name)

        # Clean wood/bark material (uses project CC0 bark texture!)
        mat_stem = bpy.data.materials.new("MAT_SzBayShrubStem")
        mat_stem.use_nodes = True
        bsdf_s = next(n for n in mat_stem.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
        bsdf_s.inputs["Base Color"].default_value = (0.19, 0.14, 0.09, 1.0)
        bsdf_s.inputs["Roughness"].default_value = 0.86

        mat_leaf = _make_clean_pbr(
            "MAT_SzBayShrubLeaf",
            albedo_path=leaf_alb,
            normal_path=leaf_nrm,
            rough_path=leaf_rgh,
            normal_strength=0.60,
            alpha_cutout=True,
            alpha_threshold=0.42,
            double_sided=True,
        )
        ob.data.materials.clear()
        ob.data.materials.append(mat_stem)
        leaf_obj.data.materials.clear()
        leaf_obj.data.materials.append(mat_leaf)
        for o in (ob, leaf_obj):
            for p in o.data.polygons:
                p.use_smooth = True

        _normalize_and_save_prop(
            [ob, leaf_obj], "szbay_shrub", out_dir / "szbay_shrub.blend", target_width=2.3, center_xy=True, profile=profile
        )


def build_szbay_flower_shrub(src_dir: Path, tex_dir: Path) -> None:
    """Prop 6: Flowering Bougainvillea/Periwinkle Roadside Bush (Poly Haven CC0 periwinkle_plant)."""
    ph_dir = src_dir / "ph_periwinkle_plant"
    src_blend = ph_dir / "periwinkle_plant_1k.blend"
    src_tex = ph_dir / "textures"

    for profile, out_dir, tex_sz, nrm_sz, inner_lod, outer_lod in (
        ("standard", STD_PROPS_DIR, 1024, 512, "LOD5", "LOD6"),
        ("ultra", HD_PROPS_DIR, 1024, 1024, "LOD2", "LOD3"),
    ):
        tdir = tex_dir / f"szbay_flower_shrub_{profile}"
        alb_p = _save_rgba_png(
            src_tex / "periwinkle_plant_diff_1k.jpg",
            src_tex / "periwinkle_plant_opacity_1k.png",
            tdir / "szbay_flower_shrub_rgba.png",
            tex_sz,
            bright=1.18,
            sat=1.28,
            tint=(1.06, 1.02, 1.04),
        )
        nrm_p = _save_noncolor_png(src_tex / "periwinkle_plant_nor_gl_1k.exr", tdir / "szbay_flower_shrub_normal.png", nrm_sz)
        rgh_p = _save_noncolor_png(src_tex / "periwinkle_plant_rough_1k.exr", tdir / "szbay_flower_shrub_rough.png", 512, mode="L")

        bpy.ops.wm.open_mainfile(filepath=str(src_blend))
        stems_in = [
            bpy.data.objects[f"periwinkle_plant_0{i}_{inner_lod}"]
            for i in (1, 2, 3, 4)
            if f"periwinkle_plant_0{i}_{inner_lod}" in bpy.data.objects
        ]
        stems_out = [
            bpy.data.objects[f"periwinkle_plant_0{i}_{outer_lod}"]
            for i in (1, 2, 3, 4)
            if f"periwinkle_plant_0{i}_{outer_lod}" in bpy.data.objects
        ]

        # Arrange 7 lush tightly-packed overlapping flowering stems into a dense overflowing Shenzhen bush!
        layout = [
            (True,  0, ( 0.00,  0.00, 0.0), ( 0.08, -0.06, 0.2), (1.38, 1.38, 0.86)),
            (True,  1, (-0.16,  0.04, 0.0), (-0.14,  0.10, 1.4), (1.30, 1.30, 0.78)),
            (True,  2, ( 0.17, -0.03, 0.0), ( 0.12,  0.12, 2.7), (1.32, 1.32, 0.82)),
            (False, 3, (-0.08, -0.13, 0.0), ( 0.18, -0.10, 4.1), (1.26, 1.26, 0.72)),
            (False, 1, ( 0.10,  0.13, 0.0), (-0.14, -0.14, 5.2), (1.24, 1.24, 0.74)),
            (False, 2, (-0.24, -0.05, 0.0), ( 0.22, -0.18, 0.9), (1.18, 1.18, 0.64)),
            (False, 3, ( 0.24,  0.06, 0.0), (-0.20,  0.16, 3.3), (1.18, 1.18, 0.64)),
        ]
        clones = []
        for is_in, s_idx, loc, rot_xyz, sc_xyz in layout:
            pool = stems_in if is_in else stems_out
            src_o = pool[s_idx % len(pool)]
            c = src_o.copy()
            c.data = src_o.data.copy()
            xs = [v.co.x for v in c.data.vertices]
            ys = [v.co.y for v in c.data.vertices]
            zs = [v.co.z for v in c.data.vertices]
            cx, cy, mz = (min(xs) + max(xs)) * 0.5, (min(ys) + max(ys)) * 0.5, min(zs)
            for v in c.data.vertices:
                v.co.x -= cx
                v.co.y -= cy
                v.co.z -= mz
            c.data.update()
            c.location = loc
            c.rotation_euler = Euler(rot_xyz, "XYZ")
            c.scale = sc_xyz
            bpy.context.scene.collection.objects.link(c)
            clones.append(c)

        for o in list(bpy.data.objects):
            if o not in clones:
                bpy.data.objects.remove(o, do_unlink=True)

        mat = _make_clean_pbr(
            "MAT_SzBayFlowerLeaf",
            albedo_path=alb_p,
            normal_path=nrm_p,
            rough_path=rgh_p,
            normal_strength=0.60,
            alpha_cutout=True,
            alpha_threshold=0.38,
            double_sided=True,
        )
        for o in clones:
            o.data.materials.clear()
            o.data.materials.append(mat)
            for p in o.data.polygons:
                p.use_smooth = True

        _normalize_and_save_prop(
            clones, "szbay_flower_shrub", out_dir / "szbay_flower_shrub.blend", target_width=2.15, center_xy=True, profile=profile
        )


def build_szbay_grass_tuft(src_dir: Path, tex_dir: Path) -> None:
    """Prop 7: Ultra-lean 3D Subtropical Bermuda Park Lawn Cluster (Poly Haven CC0 grass_bermuda_01)."""
    ph_dir = src_dir / "ph_grass_bermuda_01"
    src_blend = ph_dir / "grass_bermuda_01_1k.blend"
    src_tex = ph_dir / "textures"

    pool_names = [
        "grass_bermuda_01_medium_a",
        "grass_bermuda_01_medium_b",
        "grass_bermuda_01_medium_c",
        "grass_bermuda_01_medium_d",
        "grass_bermuda_01_medium_e",
        "grass_bermuda_01_medium_f",
        "grass_bermuda_01_small_a",
        "grass_bermuda_01_small_b",
        "grass_bermuda_01_small_c",
        "grass_bermuda_01_small_d",
    ]

    for profile, out_dir, tex_sz, nrm_sz, n_tufts in (
        ("standard", STD_PROPS_DIR, 512, 256, 16),
        ("ultra", HD_PROPS_DIR, 1024, 512, 42),
    ):
        tdir = tex_dir / f"szbay_grass_tuft_{profile}"
        alb_p = _save_rgba_png(
            src_tex / "grass_bermuda_01_diff_1k.jpg",
            src_tex / "grass_bermuda_01_alpha_1k.png",
            tdir / "szbay_grass_tuft_rgba.png",
            tex_sz,
            bright=1.42,
            sat=1.16,
            tint=(1.02, 1.16, 0.76),
        )
        nrm_p = _save_noncolor_png(src_tex / "grass_bermuda_01_nor_gl_1k.exr", tdir / "szbay_grass_tuft_normal.png", nrm_sz)
        rgh_p = _save_noncolor_png(src_tex / "grass_bermuda_01_rough_1k.exr", tdir / "szbay_grass_tuft_rough.png", nrm_sz, mode="L")

        bpy.ops.wm.open_mainfile(filepath=str(src_blend))
        sources = [bpy.data.objects[n] for n in pool_names if n in bpy.data.objects]

        rng = random.Random(47)
        clones = []
        for k in range(n_tufts):
            src_o = sources[k % len(sources)]
            c = src_o.copy()
            c.data = src_o.data.copy()
            xs = [v.co.x for v in c.data.vertices]
            ys = [v.co.y for v in c.data.vertices]
            zs = [v.co.z for v in c.data.vertices]
            cx, cy, mz = (min(xs) + max(xs)) * 0.5, (min(ys) + max(ys)) * 0.5, min(zs)
            for v in c.data.vertices:
                v.co.x -= cx
                v.co.y -= cy
                v.co.z -= mz
            c.data.update()
            ang = k * 2.3999632 + rng.uniform(-0.24, 0.24)
            rad = math.sqrt((k + 0.30) / n_tufts) * 1.48
            c.location = (math.cos(ang) * rad, math.sin(ang) * rad, 0.0)
            c.rotation_euler = (rng.uniform(-0.14, 0.14), rng.uniform(-0.14, 0.14), rng.uniform(0, 2 * math.pi))
            sc_xy = rng.uniform(4.4, 6.4)
            sc_z = rng.uniform(2.0, 3.0)
            c.scale = (sc_xy, sc_xy, sc_z)
            bpy.context.scene.collection.objects.link(c)
            clones.append(c)

        for o in list(bpy.data.objects):
            if o not in clones:
                bpy.data.objects.remove(o, do_unlink=True)

        mat = _make_clean_pbr(
            "MAT_SzBayGrassBlade",
            albedo_path=alb_p,
            normal_path=nrm_p,
            rough_path=rgh_p,
            roughness=0.76,
            normal_strength=0.25,
            specular=0.18,
            alpha_cutout=True,
            alpha_threshold=0.35,
            double_sided=True,
        )
        for o in clones:
            o.data.materials.clear()
            o.data.materials.append(mat)
            for p in o.data.polygons:
                p.use_smooth = True
            # Soft upward-blended normals so grass blends naturally into sunlit lawn (no dark harsh spikes!)
            v_nrms = []
            for v in o.data.vertices:
                nv = Vector((v.co.x * 0.22, v.co.y * 0.22, 1.0)).normalized()
                v_nrms.append((nv.x, nv.y, nv.z))
            o.data.normals_split_custom_set_from_vertices(v_nrms)
            o.data.update()

        _normalize_and_save_prop(
            clones, "szbay_grass_tuft", out_dir / "szbay_grass_tuft.blend", target_width=3.5, center_xy=True, profile=profile
        )


def main() -> int:
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    parser = argparse.ArgumentParser(prog="build_szbay_foliage_props.py")
    parser.add_argument("--src", type=Path, default=DEFAULT_SRC_DIR)
    parser.add_argument("--tex-cache", type=Path, default=WORK_TEX_DIR)
    parser.add_argument("--only", default="all", help="all or comma-separated prop names")
    args = parser.parse_args(argv)
    only = None if args.only == "all" else {s.strip() for s in args.only.split(",") if s.strip()}

    args.tex_cache.mkdir(parents=True, exist_ok=True)
    print(f"[szbay_foliage] building CC0 photorealistic props (only={args.only}) from {args.src}")
    if only is None or "szbay_palm" in only:
        build_szbay_palm(args.src, args.tex_cache)
    if only is None or "szbay_palm_twin" in only:
        build_szbay_palm_twin(args.src, args.tex_cache)
    if only is None or "szbay_banyan" in only or "szbay_urban_tree" in only:
        build_szbay_banyan_and_urban_trees(args.src, args.tex_cache)
    if only is None or "szbay_shrub" in only:
        build_szbay_shrub(args.src, args.tex_cache)
    if only is None or "szbay_flower_shrub" in only:
        build_szbay_flower_shrub(args.src, args.tex_cache)
    if only is None or "szbay_grass_tuft" in only:
        build_szbay_grass_tuft(args.src, args.tex_cache)
    print("[szbay_foliage] ALL 7 CC0 foliage props (14 .blend files) built & validated!")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
