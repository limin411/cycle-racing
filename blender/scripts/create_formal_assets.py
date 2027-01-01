#!/usr/bin/env python3
"""Create the formal low-poly .blend assets for cycle-racing (Blender 5.3).

Usage::

    /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup \
        --python blender/scripts/create_formal_assets.py [-- --only vehicles|props|tracks|all] [--force]

By default any existing formal ``.blend`` listed in ``blender/manual_assets.json``
is treated as a hand-maintained source file and skipped; pass ``--force`` to
overwrite it from the procedural generators.

Outputs (self-contained packed palette textures):

* ``blender/vehicles/{road_bike,mountain_bike}.blend`` — see ``formal_vehicle.py``
* ``blender/props/*.blend`` — see ``formal_items.py`` / ``formal_decor.py``
* ``blender/tracks/{sunny_seaside,neon_city}.blend`` — see ``formal_tracks.py``

Every .blend is validated by ``common.validator`` before export via
``scripts/build-assets.mjs``.
"""

from __future__ import annotations

import json
import sys
import traceback
from pathlib import Path

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

import formal_decor  # noqa: E402
import formal_items  # noqa: E402
import formal_tracks  # noqa: E402
import formal_tracks_v03  # noqa: E402
import formal_vehicle  # noqa: E402
import generate_palette as gp  # noqa: E402

REPO_ROOT = Path(__file__).resolve().parents[2]
BLENDER_DIR = REPO_ROOT / "blender"
PALETTE_DIR = BLENDER_DIR / "palettes"
VEHICLES_DIR = BLENDER_DIR / "vehicles"
TRACKS_DIR = BLENDER_DIR / "tracks"
PROPS_DIR = BLENDER_DIR / "props"
MANUAL_REGISTRY = BLENDER_DIR / "manual_assets.json"


def parse_args() -> tuple[str, bool]:
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    only = "all"
    for i, arg in enumerate(argv):
        if arg == "--only" and i + 1 < len(argv):
            only = argv[i + 1]
    return only, "--force" in argv


def load_manual_assets() -> set[Path]:
    if not MANUAL_REGISTRY.exists():
        return set()
    try:
        data = json.loads(MANUAL_REGISTRY.read_text(encoding="utf-8"))
    except Exception:
        return set()
    protected: set[Path] = set()
    for entry in data.get("assets", []):
        if not isinstance(entry, dict) or not entry.get("manual", False):
            continue
        rel = entry.get("path")
        if isinstance(rel, str):
            protected.add((REPO_ROOT / rel).resolve())
    return protected


def should_skip(path: Path, protected: set[Path], force: bool) -> bool:
    if force:
        return False
    return path.exists() and path.resolve() in protected


def main() -> int:
    only, force = parse_args()
    protected = load_manual_assets()
    info = gp.generate_all(PALETTE_DIR)
    print(f"[formal] palette ready: {info['palette']['path']} ({info['paletteColorCount']} cells)")
    if only in ("all", "vehicles"):
        for spec in formal_vehicle.VEHICLE_SPECS:
            target = VEHICLES_DIR / f"{spec['id']}.blend"
            if should_skip(target, protected, force):
                print(f"[formal] skip manual source {target}")
                continue
            formal_vehicle.build_vehicle(spec, target)
    if only in ("all", "props"):
        for prop_id, builder in formal_items.ITEM_BUILDERS + formal_decor.DECOR_BUILDERS:
            target = PROPS_DIR / f"{prop_id}.blend"
            if should_skip(target, protected, force):
                print(f"[formal] skip manual source {target}")
                continue
            builder()
    if only in ("all", "tracks"):
        for spec in formal_tracks.TRACK_SPECS:
            target = TRACKS_DIR / f"{spec['id']}.blend"
            if should_skip(target, protected, force):
                print(f"[formal] skip manual source {target}")
                continue
            formal_tracks.build_track(spec, target)
        for spec in formal_tracks_v03.TRACK_SPECS_V03:
            target = TRACKS_DIR / f"{spec['id']}.blend"
            if should_skip(target, protected, force):
                print(f"[formal] skip manual source {target}")
                continue
            formal_tracks_v03.build_track_v03(spec, target)
    print("[formal] done", only, "(forced)" if force else "")
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except SystemExit:
        raise
    except Exception:
        traceback.print_exc()
        raise SystemExit(1)
