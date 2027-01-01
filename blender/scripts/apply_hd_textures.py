#!/usr/bin/env python3
"""Swap packed PBR textures inside ``blender/hd/**/*.blend`` with genuine 4K/2K HD maps.

Reads color-graded textures from ``blender/textures-4k/final/`` and replaces any
matching packed image inside each HD `.blend` while preserving image names,
UV tiling, node links, and proper colorspace (``sRGB`` for albedo, ``Non-Color``
for normal/roughness).

Usage::

    node scripts/run-blender.mjs --background --python-exit-code 1 --python blender/scripts/apply_hd_textures.py
"""

from __future__ import annotations

from pathlib import Path

import bpy

REPO_ROOT = Path(__file__).resolve().parents[2]
HD_ROOT = REPO_ROOT / "blender" / "hd"
TEX_HD_DIR = REPO_ROOT / "blender" / "textures-4k" / "final"


def _is_non_color(name: str) -> bool:
    low = name.lower()
    return ("normal" in low) or ("rough" in low) or ("metal" in low)


def _find_hd_file(img_name: str) -> Path | None:
    stem = img_name.split(".")[0]
    candidate = TEX_HD_DIR / f"{stem}.png"
    if candidate.exists():
        return candidate
    return None


def _polish_seaside_materials(blend_path: Path) -> None:
    """Lift coastal cliff rock slightly so sunlit seaside hills read bright and cohesive."""
    if blend_path.stem not in ("sunny_seaside", "rock"):
        return
    for mat in bpy.data.materials:
        if not mat.use_nodes or not mat.node_tree:
            continue
        if "rock" not in mat.name.lower() and "cliff" not in mat.name.lower():
            continue
        for node in mat.node_tree.nodes:
            if node.type == "BUMP":
                node.inputs["Strength"].default_value = min(1.0, node.inputs["Strength"].default_value * 1.15)
            elif node.type == "NORMAL_MAP":
                node.inputs["Strength"].default_value = min(1.2, max(0.85, node.inputs["Strength"].default_value))


def process_blend(blend_path: Path) -> int:
    bpy.ops.wm.open_mainfile(filepath=str(blend_path))
    replaced = 0
    for img in list(bpy.data.images):
        if img.source != "FILE":
            continue
        hd_path = _find_hd_file(img.name)
        if hd_path is None:
            continue
        non_color = _is_non_color(img.name)
        # Unpack old embedded data before swapping filepath so reload reads the 4K/2K file.
        if img.packed_file is not None:
            try:
                img.unpack(method="REMOVE")
            except Exception:
                pass
        img.filepath = str(hd_path)
        try:
            img.colorspace_settings.name = "Non-Color" if non_color else "sRGB"
        except Exception:
            pass
        img.reload()
        img.pack()
        replaced += 1

    _polish_seaside_materials(blend_path)
    if replaced > 0 or blend_path.stem in ("sunny_seaside", "rock"):
        bpy.ops.wm.save_as_mainfile(filepath=str(blend_path))
    return replaced


def main() -> int:
    if not TEX_HD_DIR.exists():
        raise FileNotFoundError(f"missing HD texture dir: {TEX_HD_DIR} (run build_textures_hd.py first)")
    targets = sorted(
        list((HD_ROOT / "tracks").glob("*.blend"))
        + list((HD_ROOT / "props").glob("*.blend"))
        + list((HD_ROOT / "vehicles").glob("*.blend"))
    )
    total_replaced = 0
    for p in targets:
        n = process_blend(p)
        total_replaced += n
        print(f"[apply_hd_tex] {p.relative_to(REPO_ROOT)}: replaced={n}")
    print(f"[apply_hd_tex] DONE files={len(targets)} total_swapped={total_replaced}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
