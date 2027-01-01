#!/usr/bin/env python3
"""Download genuine 4K CC0 PBR texture sets from Poly Haven into ``blender/textures-4k/cc0/``.

Uses Poly Haven's official public API (no account, no API key, CC0 1.0).
Reuses the exact 9 material roles documented in ``THIRD_PARTY_NOTICES.md``.

Usage::

    python3 scripts/fetch-polyhaven-4k.py [--res 4k]
"""

from __future__ import annotations

import argparse
import json
import sys
import urllib.request
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[1]
OUT_DIR = REPO_ROOT / "blender" / "textures-4k" / "cc0"
MANIFEST_PATH = REPO_ROOT / "blender" / "textures-4k" / "manifest.json"
USER_AGENT = "cycle-racing-asset-builder/1.0"

# Cohesive bright coastal/arcade CC0 texture mapping
ROLE_ASSETS = {
    "asphalt": "clean_asphalt",
    "bark": "palm_tree_bark",
    "concrete": "concrete_floor_01",
    "grass": "leafy_grass",
    "plaster": "beige_wall_001",
    "rock": "rock_face_03",
    "roof": "ceramic_roof_01",
    "sand": "coast_sand_01",
    "wood": "wood_floor",
}

MAP_CANDIDATES = {
    "albedo": ("Diffuse", "diff", "col"),
    "normal": ("nor_gl", "Normal"),
    "rough": ("Rough", "rough"),
}


def fetch_json(url: str) -> dict:
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=30) as resp:
        return json.loads(resp.read().decode("utf-8"))


def download_file(url: str, dest: Path) -> int:
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_suffix(dest.suffix + ".tmp")
    with urllib.request.urlopen(req, timeout=120) as resp:
        data = resp.read()
    tmp.write_bytes(data)
    tmp.replace(dest)
    return len(data)


def pick_map(files_json: dict, candidates: tuple[str, ...], res: str) -> tuple[str, str] | None:
    for key in candidates:
        entry = files_json.get(key)
        if not isinstance(entry, dict):
            continue
        res_entry = entry.get(res)
        if not isinstance(res_entry, dict):
            continue
        for fmt in ("jpg", "png"):
            fmt_entry = res_entry.get(fmt)
            if isinstance(fmt_entry, dict) and fmt_entry.get("url"):
                return fmt_entry["url"], fmt
    return None


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--res", default="4k", choices=("2k", "4k"))
    args = parser.parse_args()

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    manifest: dict = {"license": "CC0-1.0", "source": "https://polyhaven.com/textures", "resolution": args.res, "roles": {}}

    for role, asset_id in ROLE_ASSETS.items():
        files_json = fetch_json(f"https://api.polyhaven.com/files/{asset_id}")
        role_info: dict = {"polyhavenId": asset_id, "url": f"https://polyhaven.com/a/{asset_id}", "maps": {}}
        for map_kind, candidates in MAP_CANDIDATES.items():
            picked = pick_map(files_json, candidates, args.res)
            if picked is None:
                # Fallback to 2k if a map lacks 4k
                picked = pick_map(files_json, candidates, "2k")
                if picked is None:
                    raise RuntimeError(f"missing {map_kind} map for {role} ({asset_id})")
            url, fmt = picked
            dest = OUT_DIR / f"{role}_{map_kind}.{fmt}"
            if dest.exists() and dest.stat().st_size > 10_000:
                size = dest.stat().st_size
                print(f"[ph4k] skip existing {dest.name} ({size / 1e6:.2f} MB)")
            else:
                size = download_file(url, dest)
                print(f"[ph4k] downloaded {dest.name} from {asset_id} ({size / 1e6:.2f} MB)")
            role_info["maps"][map_kind] = {"file": dest.name, "sizeBytes": size, "url": url}
        manifest["roles"][role] = role_info

    MANIFEST_PATH.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"[ph4k] wrote {MANIFEST_PATH}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
