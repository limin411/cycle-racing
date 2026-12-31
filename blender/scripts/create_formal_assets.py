#!/usr/bin/env python3
"""Create the formal low-poly .blend assets for cycle-racing (Blender 5.3).

Usage::

    /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup \
        --python blender/scripts/create_formal_assets.py [-- --only vehicles|props|tracks|all]

Outputs (self-contained packed palette textures):

* ``blender/vehicles/{road_bike,mountain_bike}.blend`` — see ``formal_vehicle.py``
* ``blender/props/*.blend`` — see ``formal_items.py`` / ``formal_decor.py``
* ``blender/tracks/{sunny_seaside,neon_city}.blend`` — see ``formal_tracks.py``

Every .blend is validated by ``common.validator`` before export via
``scripts/build-assets.mjs``.
"""

from __future__ import annotations

import sys
import traceback
from pathlib import Path

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

import formal_decor  # noqa: E402
import formal_items  # noqa: E402
import formal_tracks  # noqa: E402
import formal_vehicle  # noqa: E402
import generate_palette as gp  # noqa: E402

REPO_ROOT = Path(__file__).resolve().parents[2]
BLENDER_DIR = REPO_ROOT / "blender"
PALETTE_DIR = BLENDER_DIR / "palettes"
VEHICLES_DIR = BLENDER_DIR / "vehicles"
TRACKS_DIR = BLENDER_DIR / "tracks"
PROPS_DIR = BLENDER_DIR / "props"


def parse_only() -> str:
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    only = "all"
    for i, arg in enumerate(argv):
        if arg == "--only" and i + 1 < len(argv):
            only = argv[i + 1]
    return only


def main() -> int:
    only = parse_only()
    info = gp.generate_all(PALETTE_DIR)
    print(f"[formal] palette ready: {info['palette']['path']} ({info['paletteColorCount']} cells)")
    if only in ("all", "vehicles"):
        for spec in formal_vehicle.VEHICLE_SPECS:
            formal_vehicle.build_vehicle(spec, VEHICLES_DIR / f"{spec['id']}.blend")
    if only in ("all", "props"):
        for prop_id, builder in formal_items.ITEM_BUILDERS + formal_decor.DECOR_BUILDERS:
            builder()
    if only in ("all", "tracks"):
        for spec in formal_tracks.TRACK_SPECS:
            formal_tracks.build_track(spec, TRACKS_DIR / f"{spec['id']}.blend")
    print("[formal] done", only)
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except SystemExit:
        raise
    except Exception:
        traceback.print_exc()
        raise SystemExit(1)
