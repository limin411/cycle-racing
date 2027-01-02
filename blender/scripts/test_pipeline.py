#!/usr/bin/env python3
"""End-to-end pipeline tests for the cycle-racing Blender asset pipeline.

Runs under plain ``python3`` (no ``bpy`` required — Blender is invoked headless
as a subprocess):

1. **Positive exports** — exports ``graybox_road`` (vehicle), ``graybox_oval``
   (track) and all 6 props into a temporary directory, then verifies output
   schemas, glTF structure and coordinate conventions.
2. **Negative validator cases** — mutates temp copies of the graybox .blend
   files (off-centre wheel, wrong Mount_Hat parent, rotated fork, missing
   START_FINISH, twist_mode='MINIMUM', negative instance scale, missing
   required node, over-budget hat) and asserts every export exits with code 1
   and a descriptive ERROR message.

Usage::

    python3 blender/scripts/test_pipeline.py
"""

from __future__ import annotations

import json
import os
import shutil
import struct
import subprocess
import sys
import tempfile
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
BLENDER_DIR = REPO_ROOT / "blender"
SCRIPTS_DIR = BLENDER_DIR / "scripts"
VEHICLES_DIR = BLENDER_DIR / "vehicles"
TRACKS_DIR = BLENDER_DIR / "tracks"
PROPS_DIR = BLENDER_DIR / "props"
PALETTE_DIR = BLENDER_DIR / "palettes"

DEFAULT_BLENDER = "/Applications/Blender.app/Contents/MacOS/Blender"
BLENDER = os.environ.get("BLENDER_PATH") or (
    shutil.which("blender") or DEFAULT_BLENDER
)

VEHICLE_BLEND = VEHICLES_DIR / "graybox_road.blend"
TRACK_BLEND = TRACKS_DIR / "graybox_oval.blend"
PROP_IDS = [
    "item_box", "item_banana", "item_cone",
    "hat_crown", "hat_cap", "hat_helmet", "hat_bunny",
    "tree_palm", "tree_pine", "lamp_post", "beach_umbrella", "spectator_stand", "neon_sign",
    "sailboat", "rock", "lifeguard_tower", "cloud",
    "car", "pedestrian", "bus_stop", "billboard",
]
#: minimum triangle count per prop category (keeps the detailed remodel from
#: silently regressing to blocky placeholder geometry)
PROP_TRI_FLOOR = {"item": 300, "hat": 300, "decor": 400}

FORMAL_VEHICLES = {
    "road_bike": {"displayName": "追风公路车", "wheelRadius": 0.34, "wheelbase": 1.06, "wheelbaseTol": 0.06},
    "mountain_bike": {"displayName": "山野山地车", "wheelRadius": 0.36, "wheelbase": 1.12, "wheelbaseTol": 0.06},
}
#: triangle window for the Stylized-PBR formal vehicles (matches validator.py)
FORMAL_VEHICLE_TRIS = (4000, 30000)
#: motion quality thresholds for the formal vehicles
FOOT_PEDAL_TOLERANCE = 0.07
FOOT_LATERAL_TOLERANCE = 0.07
HAND_BAR_TOLERANCE = 0.06
MIN_HAND_LATERAL = 0.12
LOOP_CLOSURE_TOLERANCE = 1e-3
MIN_BLENDED_VERTICES = 40

#: dense trigger layout agreed for the remodeled tracks (08-modeling-optimization.md)
TRACK_TRIGGER_COUNTS = {"BOOST_PAD": 6, "JUMP_RAMP": 3, "ITEM_BOX": 12, "CROSSWIND_ZONE": 3}
TRACK_LENGTH_RANGE = (950.0, 1050.0)
TRACK_STATIC_TRI_LIMIT = 280000
#: Stylized-PBR budget for instanced decor meshes per track (raised for dense
#: formal coastal/city tracks; InstancedMesh keeps draw calls constant)
TRACK_DECOR_INSTANCE_TRI_LIMIT = 240000
#: safe upper bound per decor prop when the exported asset is not available yet
DECOR_PROP_TRI_FALLBACK = 20000

FORMAL_TRACKS = {
    "sunny_seaside": {
        "displayName": "阳光海滨环道",
        "skyPreset": "sunny_day",
        "lengthRange": (900.0, 1100.0),
        "widthRange": (9.0, 14.0),
        "triggers": {"BOOST_PAD": 6, "JUMP_RAMP": 3, "ITEM_BOX": 12, "CROSSWIND_ZONE": 3},
        "decor": [
            "beach_umbrella", "cloud", "lamp_post", "lifeguard_tower",
            "rock", "sailboat", "spectator_stand", "tree_palm",
        ],
        "animated": {"sailboat": "bob", "cloud": "drift"},
        "minInstances": 60,
    },
    "neon_city": {
        "displayName": "霓虹都市立交",
        "skyPreset": "neon_night",
        "lengthRange": (900.0, 1100.0),
        "widthRange": (9.0, 14.0),
        "triggers": {"BOOST_PAD": 6, "JUMP_RAMP": 3, "ITEM_BOX": 12, "CROSSWIND_ZONE": 3},
        "decor": [
            "billboard", "bus_stop", "car", "lamp_post",
            "neon_sign", "pedestrian", "spectator_stand", "tree_pine",
        ],
        "animated": {"car": "drive", "pedestrian": "wave"},
        "minInstances": 60,
    },
    "forest_trail": {
        "displayName": "苍翠林道越野",
        "skyPreset": "forest_morning",
        "lengthRange": (1000.0, 1160.0),
        "widthRange": (9.0, 15.0),
        "triggers": {"BOOST_PAD": 5, "JUMP_RAMP": 5, "ITEM_BOX": 12, "CROSSWIND_ZONE": 2},
        "decor": ["cloud", "lamp_post", "rock", "spectator_stand", "tree_pine"],
        "animated": {"cloud": "drift"},
        "minInstances": 55,
    },
    "snow_village": {
        "displayName": "雪山木屋小镇",
        "skyPreset": "snow_dusk",
        "lengthRange": (1040.0, 1200.0),
        "widthRange": (9.0, 15.5),
        "triggers": {"BOOST_PAD": 4, "JUMP_RAMP": 4, "ITEM_BOX": 12, "CROSSWIND_ZONE": 3},
        "decor": ["cloud", "lamp_post", "rock", "spectator_stand", "tree_pine"],
        "animated": {"cloud": "drift"},
        "minInstances": 50,
    },
    "desert_canyon": {
        "displayName": "赤岩峡谷环道",
        "skyPreset": "desert_noon",
        "lengthRange": (1160.0, 1320.0),
        "widthRange": (9.0, 16.0),
        "triggers": {"BOOST_PAD": 8, "JUMP_RAMP": 3, "ITEM_BOX": 12, "CROSSWIND_ZONE": 4},
        "decor": ["cloud", "lamp_post", "rock", "spectator_stand", "tree_palm"],
        "animated": {"cloud": "drift"},
        "minInstances": 45,
    },
    "sky_park": {
        "displayName": "云端糖果乐园",
        "skyPreset": "sky_candy",
        "lengthRange": (880.0, 1020.0),
        "widthRange": (9.0, 15.0),
        "triggers": {"BOOST_PAD": 7, "JUMP_RAMP": 6, "ITEM_BOX": 16, "CROSSWIND_ZONE": 2},
        "decor": ["beach_umbrella", "cloud", "spectator_stand"],
        "animated": {"cloud": "drift"},
        "minInstances": 30,
    },
    "shenzhen_bay": {
        "displayName": "深圳湾滨海环道",
        "skyPreset": "shenzhen_day",
        "lengthRange": (1100.0, 1380.0),
        "widthRange": (9.0, 16.0),
        "triggers": {"BOOST_PAD": 6, "JUMP_RAMP": 3, "ITEM_BOX": 12, "CROSSWIND_ZONE": 3},
        "decor": [
            "cloud", "pedestrian", "sailboat",
            "szbay_banyan", "szbay_flower_shrub", "szbay_grass_tuft",
            "szbay_palm", "szbay_palm_twin", "szbay_shrub", "szbay_urban_tree",
        ],
        "animated": {"cloud": "drift", "pedestrian": "wave", "sailboat": "bob"},
        "minInstances": 250,
        "decorTriLimit": 560000,
    },
}

STANDARD_ANIMATIONS = {
    "Pedal_Sit": {"duration": 1.0, "loop": True, "baseSpeedRef": 14.0},
    "Pedal_Sprint": {"duration": 0.667, "loop": True, "baseSpeedRef": 20.0},
    "Aero_Tuck": {"duration": 0.5, "loop": True},
    "Jump_Air": {"duration": 0.8, "loop": False},
    "Hit_Spin": {"duration": 1.0, "loop": False},
    "Celebrate": {"duration": 1.5, "loop": True},
}

PROP_SPECS = {
    "item_box": {"origin": "center", "budget": 10000, "floor": PROP_TRI_FLOOR["item"]},
    "item_banana": {"origin": "bottom", "budget": 10000, "floor": PROP_TRI_FLOOR["item"]},
    "item_cone": {"origin": "bottom", "budget": 10000, "floor": PROP_TRI_FLOOR["item"]},
    "hat_crown": {"origin": "bottom", "budget": 10000, "floor": PROP_TRI_FLOOR["hat"]},
    "hat_cap": {"origin": "bottom", "budget": 10000, "floor": PROP_TRI_FLOOR["hat"]},
    "hat_helmet": {"origin": "bottom", "budget": 10000, "floor": PROP_TRI_FLOOR["hat"]},
    "hat_bunny": {"origin": "bottom", "budget": 10000, "floor": PROP_TRI_FLOOR["hat"]},
    "tree_palm": {"origin": "bottom", "budget": 20000, "floor": PROP_TRI_FLOOR["decor"]},
    "tree_pine": {"origin": "bottom", "budget": 20000, "floor": PROP_TRI_FLOOR["decor"]},
    "lamp_post": {"origin": "bottom", "budget": 20000, "floor": PROP_TRI_FLOOR["decor"]},
    "beach_umbrella": {"origin": "bottom", "budget": 20000, "floor": PROP_TRI_FLOOR["decor"]},
    "spectator_stand": {"origin": "bottom", "budget": 20000, "floor": PROP_TRI_FLOOR["decor"]},
    "neon_sign": {"origin": "bottom", "budget": 20000, "floor": PROP_TRI_FLOOR["decor"], "emissive_mats": ("MAT_NeonCyan", "MAT_NeonPink", "MAT_SignPanel")},
    "sailboat": {"origin": "bottom", "budget": 20000, "floor": PROP_TRI_FLOOR["decor"]},
    "rock": {"origin": "bottom", "budget": 20000, "floor": PROP_TRI_FLOOR["decor"]},
    "lifeguard_tower": {"origin": "bottom", "budget": 20000, "floor": PROP_TRI_FLOOR["decor"]},
    "cloud": {"origin": "center", "budget": 20000, "floor": PROP_TRI_FLOOR["decor"]},
    "car": {"origin": "bottom", "budget": 20000, "floor": PROP_TRI_FLOOR["decor"]},
    "pedestrian": {"origin": "bottom", "budget": 20000, "floor": PROP_TRI_FLOOR["decor"], "parts": ["pedestrian", "Arm"]},
    "bus_stop": {"origin": "bottom", "budget": 20000, "floor": PROP_TRI_FLOOR["decor"]},
    "billboard": {"origin": "bottom", "budget": 20000, "floor": PROP_TRI_FLOOR["decor"], "emissive_mats": ("MAT_BbPoster", "MAT_BbPink", "MAT_BbLamp")},
}


# ---------------------------------------------------------------------------
# Tiny test harness
# ---------------------------------------------------------------------------


class TestRunner:
    def __init__(self) -> None:
        self.passed = 0
        self.failed: list[tuple[str, str]] = []

    def section(self, title: str) -> None:
        print(f"\n=== {title} ===")

    def check(self, name: str, condition: bool, detail: str = "") -> bool:
        if condition:
            self.passed += 1
            print(f"PASS {name}")
            return True
        self.failed.append((name, detail))
        print(f"FAIL {name} :: {detail}" if detail else f"FAIL {name}")
        return False


# ---------------------------------------------------------------------------
# Subprocess & GLB helpers
# ---------------------------------------------------------------------------


def run_blender(blend: Path | str, script: Path | str, script_args: list[str], timeout: int = 300):
    cmd = [
        BLENDER,
        "-b",
        str(blend),
        "--python-exit-code",
        "1",
        "--python",
        str(script),
        "--",
        *script_args,
    ]
    proc = subprocess.run(
        cmd,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        timeout=timeout,
        cwd=str(REPO_ROOT),
    )
    return proc.returncode, proc.stdout


def ensure_samples() -> None:
    missing = []
    if not VEHICLE_BLEND.exists():
        missing.append(VEHICLE_BLEND)
    if not TRACK_BLEND.exists():
        missing.append(TRACK_BLEND)
    for prop_id in PROP_IDS:
        p = PROPS_DIR / f"{prop_id}.blend"
        if not p.exists():
            missing.append(p)
    for vehicle_id in FORMAL_VEHICLES:
        p = VEHICLES_DIR / f"{vehicle_id}.blend"
        if not p.exists():
            missing.append(p)
    for track_id in FORMAL_TRACKS:
        p = TRACKS_DIR / f"{track_id}.blend"
        if not p.exists():
            missing.append(p)
    if missing:
        print(f"[test_pipeline] missing {len(missing)} .blend file(s); generating...")
        for script, extra_args in (
            ("create_graybox_samples.py", ["--", "--only", "base"]),
            ("create_formal_assets.py", ["--", "--only", "all"]),
        ):
            proc = subprocess.run(
                [
                    BLENDER,
                    "-b",
                    "--factory-startup",
                    "--python-exit-code",
                    "1",
                    "--python",
                    str(SCRIPTS_DIR / script),
                    *extra_args,
                ],
                stdout=subprocess.PIPE,
                stderr=subprocess.STDOUT,
                text=True,
                timeout=300,
                cwd=str(REPO_ROOT),
            )
            if proc.returncode != 0:
                print(proc.stdout[-3000:])
                raise SystemExit(f"failed to generate sample blends via {script}")
    for png in ("palette_main.png", "boost_pad_arrow.png"):
        if not (PALETTE_DIR / png).exists():
            raise SystemExit(f"missing palette texture blender/palettes/{png}; run generate_palette.py")


def read_glb(path: Path) -> dict:
    data = Path(path).read_bytes()
    if len(data) < 20 or data[:4] != b"glTF":
        raise ValueError(f"{path} is not a binary glTF file")
    version, _total = struct.unpack("<II", data[4:12])
    if version != 2:
        raise ValueError(f"{path}: unsupported glTF version {version}")
    chunk_len, chunk_type = struct.unpack("<I4s", data[12:20])
    if chunk_type != b"JSON":
        raise ValueError(f"{path}: first chunk is not JSON")
    return json.loads(data[20:20 + chunk_len].decode("utf-8"))


def glb_parent_map(doc: dict) -> dict[int, int]:
    parent: dict[int, int] = {}
    for idx, node in enumerate(doc.get("nodes", [])):
        for child in node.get("children", []):
            parent[child] = idx
    return parent


def node_index(doc: dict, name: str):
    for idx, node in enumerate(doc.get("nodes", [])):
        if node.get("name") == name:
            return idx
    return None


def glb_node_materials(doc: dict, name: str) -> set[str]:
    idx = node_index(doc, name)
    if idx is None:
        return set()
    node = doc["nodes"][idx]
    if "mesh" not in node:
        return set()
    mesh = doc.get("meshes", [])[node["mesh"]]
    names: set[str] = set()
    for prim in mesh.get("primitives", []):
        if "material" in prim:
            mat = doc.get("materials", [])[prim["material"]]
            names.add(str(mat.get("name", "")))
    return names


def glb_image_names(doc: dict) -> list[str]:
    return [str(img.get("name", "")) for img in doc.get("images", [])]


def glb_material_names(doc: dict) -> list[str]:
    return [str(m.get("name", "")) for m in doc.get("materials", [])]


def glb_triangle_count(doc: dict) -> int:
    accessors = doc.get("accessors", [])
    total = 0
    for mesh in doc.get("meshes", []):
        for prim in mesh.get("primitives", []):
            if "indices" in prim:
                total += accessors[prim["indices"]]["count"] // 3
            else:
                total += accessors[prim["attributes"]["POSITION"]]["count"] // 3
    return total


def glb_bbox(doc: dict):
    """Return (min, max) across POSITION accessor bounds in world space.

    Node transforms matter for multi-part props (e.g. a separately pivoted
    arm), so the accessor bounds are transformed by the node chain.
    """
    nodes = doc.get("nodes", [])
    parents = glb_parent_map(doc)

    def quat_rotate(q, v):
        x, y, z, w = q
        vx, vy, vz = v
        tx = 2.0 * (y * vz - z * vy)
        ty = 2.0 * (z * vx - x * vz)
        tz = 2.0 * (x * vy - y * vx)
        return (
            vx + w * tx + (y * tz - z * ty),
            vy + w * ty + (z * tx - x * tz),
            vz + w * tz + (x * ty - y * tx),
        )

    def world_point(index: int, point):
        chain = []
        while index is not None:
            chain.append(index)
            index = parents.get(index)
        vec = list(point)
        for node_index in chain:
            node = nodes[node_index]
            scale = node.get("scale", [1.0, 1.0, 1.0])
            vec = [vec[i] * scale[i] for i in range(3)]
            vec = list(quat_rotate(node.get("rotation", [0.0, 0.0, 0.0, 1.0]), vec))
            translation = node.get("translation", [0.0, 0.0, 0.0])
            vec = [vec[i] + translation[i] for i in range(3)]
        return vec

    mins, maxs = [], []
    for index, node in enumerate(nodes):
        mesh_index = node.get("mesh")
        if mesh_index is None:
            continue
        for prim in doc["meshes"][mesh_index].get("primitives", []):
            acc = doc["accessors"][prim["attributes"]["POSITION"]]
            if "min" not in acc or "max" not in acc:
                continue
            lo, hi = acc["min"], acc["max"]
            for cx in (lo[0], hi[0]):
                for cy in (lo[1], hi[1]):
                    for cz in (lo[2], hi[2]):
                        mins.append(world_point(index, (cx, cy, cz)))
                        maxs.append(world_point(index, (cx, cy, cz)))
    if not mins:
        return None, None
    mn = [min(v[i] for v in mins) for i in range(3)]
    mx = [max(v[i] for v in maxs) for i in range(3)]
    return mn, mx


def _cross(a, b):
    return [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ]


def _dot(a, b):
    return sum(x * y for x, y in zip(a, b))


# ---------------------------------------------------------------------------
# Positive tests
# ---------------------------------------------------------------------------


def test_vehicle(runner: TestRunner, tmp: Path) -> None:
    runner.section("Positive export: vehicle (graybox_road)")
    out_dir = tmp / "vehicles" / "graybox_road"
    code, out = run_blender(
        VEHICLE_BLEND,
        SCRIPTS_DIR / "export_vehicle.py",
        ["--id", "graybox_road", "--out", str(out_dir)],
    )
    runner.check("vehicle export exits 0", code == 0, out[-900:])
    runner.check("vehicle validator passes", "Validator [vehicle]: PASS" in out, out[-900:])

    manifest_path = out_dir / "vehicle_manifest.json"
    glb_path = out_dir / "vehicle.glb"
    runner.check("vehicle.glb + vehicle_manifest.json exist", manifest_path.exists() and glb_path.exists())
    if not manifest_path.exists() or not glb_path.exists():
        return

    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    runner.check(
        "manifest schemaVersion/id/modelFile",
        manifest.get("schemaVersion") == 1
        and manifest.get("id") == "graybox_road"
        and manifest.get("modelFile") == "vehicle.glb",
    )
    runner.check(
        "manifest Chinese displayName",
        manifest.get("displayName") == "灰盒公路车",
        str(manifest.get("displayName")),
    )

    metrics = manifest.get("metrics", {})
    rf = metrics.get("wheelRadiusFront", -1)
    rr = metrics.get("wheelRadiusRear", -1)
    runner.check(
        "wheelRadiusFront ≈ wheelRadiusRear ≈ 0.34",
        abs(rf - rr) <= 0.005 and abs(rf - 0.34) <= 0.01 and abs(rr - 0.34) <= 0.01,
        f"front={rf} rear={rr}",
    )
    runner.check("wheelbase ≈ 1.10 m", abs(metrics.get("wheelbase", 0) - 1.10) <= 0.02, str(metrics.get("wheelbase")))
    runner.check(
        "crankCenter is vec3",
        isinstance(metrics.get("crankCenter"), list) and len(metrics["crankCenter"]) == 3,
        str(metrics.get("crankCenter")),
    )
    runner.check(
        "length 1.6–1.9 m and height ≈ 1.55 m",
        1.6 <= metrics.get("length", 0) <= 1.9 and 1.45 <= metrics.get("height", 0) <= 1.7,
        f"length={metrics.get('length')} height={metrics.get('height')}",
    )

    anims = manifest.get("animations", {})
    runner.check(
        "manifest contains all 6 standard animations",
        set(anims) == set(STANDARD_ANIMATIONS),
        str(sorted(anims)),
    )
    runner.check(
        "manifest animation durations match 30 FPS spec",
        all(
            abs(anims.get(name, {}).get("duration", -1) - spec["duration"]) <= 0.01
            for name, spec in STANDARD_ANIMATIONS.items()
        ),
        str({k: v.get("duration") for k, v in anims.items()}),
    )
    runner.check(
        "baseSpeedRef fallbacks Pedal_Sit 14.0 / Pedal_Sprint 20.0",
        anims.get("Pedal_Sit", {}).get("baseSpeedRef") == 14.0
        and anims.get("Pedal_Sprint", {}).get("baseSpeedRef") == 20.0,
        str({k: v.get("baseSpeedRef") for k, v in anims.items()}),
    )
    runner.check(
        "animation loop flags match spec",
        all(anims.get(name, {}).get("loop") is spec["loop"] for name, spec in STANDARD_ANIMATIONS.items()),
    )
    runner.check(
        "stats: bones <= 24 and triangles <= 8000",
        manifest.get("stats", {}).get("bones", 99) <= 24
        and manifest.get("stats", {}).get("triangles", 99999) <= 8000,
        str(manifest.get("stats")),
    )

    gltf = read_glb(glb_path)
    anim_names = [a.get("name") for a in gltf.get("animations", [])]
    runner.check(
        "GLB contains exactly the 6 standard animations",
        len(anim_names) == 6 and set(anim_names) == set(STANDARD_ANIMATIONS),
        str(anim_names),
    )

    nodes = gltf.get("nodes", [])
    parents = glb_parent_map(gltf)
    name_of = lambda idx: nodes[idx].get("name") if idx is not None else None
    wf = node_index(gltf, "Wheel_Front")
    fh = node_index(gltf, "Fork_Handlebar")
    mh = node_index(gltf, "Mount_Hat")
    head = node_index(gltf, "Head")
    runner.check(
        "GLB Wheel_Front is a child of Fork_Handlebar",
        wf is not None and fh is not None and parents.get(wf) == fh,
        f"Wheel_Front parent={name_of(parents.get(wf))}",
    )
    runner.check(
        "GLB Mount_Hat is a child of Head bone",
        mh is not None and head is not None and parents.get(mh) == head,
        f"Mount_Hat parent={name_of(parents.get(mh))}",
    )

    skins = gltf.get("skins", [])
    joint_names = [name_of(j) for j in skins[0].get("joints", [])] if skins else []
    runner.check("GLB skin includes deform bone Head", "Head" in joint_names, str(joint_names))
    runner.check("GLB skin excludes non-deform CTRL_Test", "CTRL_Test" not in joint_names, str(joint_names))
    runner.check(
        "GLB skin has 18-24 deform joints matching manifest stats.bones",
        18 <= len(joint_names) <= 24 and len(joint_names) == manifest.get("stats", {}).get("bones"),
        f"joints={len(joint_names)} manifest_bones={manifest.get('stats', {}).get('bones')}",
    )

    image_names = glb_image_names(gltf)
    runner.check("GLB contains palette_main texture", any("palette_main" in n for n in image_names), str(image_names))
    runner.check(
        "palette_main is embedded as image/png",
        any(
            "palette_main" in str(img.get("name", "")) and img.get("mimeType") == "image/png"
            for img in gltf.get("images", [])
        ),
    )
    runner.check(
        "GLB has MAT_TeamColor and MAT_Palette",
        {"MAT_TeamColor", "MAT_Palette"} <= set(glb_material_names(gltf)),
        str(glb_material_names(gltf)),
    )
    runner.check(
        "GLB palette texture uses nearest filtering",
        any(s.get("magFilter") == 9728 for s in gltf.get("samplers", [])),
        str(gltf.get("samplers")),
    )


def test_track(runner: TestRunner, tmp: Path) -> None:
    runner.section("Positive export: track (graybox_oval)")
    out_dir = tmp / "tracks" / "graybox_oval"
    code, out = run_blender(
        TRACK_BLEND,
        SCRIPTS_DIR / "export_track.py",
        ["--id", "graybox_oval", "--step", "2.0", "--out", str(out_dir)],
    )
    runner.check("track export exits 0", code == 0, out[-900:])
    runner.check("track validator passes", "Validator [track]: PASS" in out, out[-900:])

    meta_path = out_dir / "track_meta.json"
    glb_path = out_dir / "track.glb"
    runner.check("track.glb + track_meta.json exist", meta_path.exists() and glb_path.exists())
    if not meta_path.exists() or not glb_path.exists():
        return

    meta = json.loads(meta_path.read_text(encoding="utf-8"))
    total_length = meta.get("totalLength", 0.0)
    count = meta.get("sampleCount", 0)
    step = meta.get("sampleStep", 0.0)
    samples = meta.get("samples", [])

    runner.check(
        "track meta schemaVersion/id/displayName",
        meta.get("schemaVersion") == 1
        and meta.get("id") == "graybox_oval"
        and meta.get("displayName") == "灰盒测试环道",
    )
    runner.check("track length within 900–1500 m (~1000 m)", 900.0 <= total_length <= 1500.0, str(total_length))
    runner.check("samples length == sampleCount >= 16", len(samples) == count and count >= 16, f"{len(samples)} vs {count}")
    runner.check(
        "sampleStep * sampleCount ≈ totalLength",
        abs(step * count - total_length) <= 1e-3,
        f"{step}*{count}={step * count} vs {total_length}",
    )
    runner.check(
        "samples uniformly spaced (s == i * sampleStep)",
        all(abs(s["s"] - i * step) <= 0.002 for i, s in enumerate(samples)),
    )
    required_fields = {"s", "pos", "tangent", "right", "up", "roadWidth", "shoulderWidth", "slope", "bank", "curvature"}
    runner.check(
        "sample fields complete",
        all(required_fields <= set(s) for s in samples),
    )
    s0 = samples[0]
    runner.check("sample[0].s == 0.0", s0["s"] == 0.0, str(s0["s"]))
    runner.check(
        "frames are unit-length",
        all(abs(sum(c * c for c in s0[k]) - 1.0) <= 0.01 for k in ("tangent", "right", "up")),
    )
    runner.check(
        "frames are orthonormal (T·R = T·U = R·U = 0)",
        max(
            abs(_dot(s0["tangent"], s0["right"])),
            abs(_dot(s0["tangent"], s0["up"])),
            abs(_dot(s0["right"], s0["up"])),
        ) <= 0.01,
    )
    runner.check(
        "right == tangent × up (Y-Up right-handed frame)",
        max(abs(a - b) for a, b in zip(_cross(s0["tangent"], s0["up"]), s0["right"])) <= 0.02,
        f"cross={_cross(s0['tangent'], s0['up'])} right={s0['right']}",
    )
    runner.check(
        "slope equals tangent.y (Y-Up)",
        all(abs(s["slope"] - s["tangent"][1]) <= 1e-4 for s in samples),
    )
    max_slope = max(abs(s["slope"]) for s in samples)
    runner.check("gentle hills (0.005 < max |slope| < 0.12)", 0.005 < max_slope < 0.12, str(max_slope))
    max_bank = max(abs(s["bank"]) for s in samples)
    runner.check("banked turns (max |bank| > 0.05 rad)", max_bank > 0.05, str(max_bank))
    widths = [s["roadWidth"] for s in samples]
    runner.check(
        "varying roadWidth (radius modulation) within 9–14 m",
        max(widths) - min(widths) > 1.0 and min(widths) >= 9.0 and max(widths) <= 14.0,
        f"min={min(widths)} max={max(widths)}",
    )

    # Curvature sign convention: right-hand turns are positive
    max_idx = max(range(count), key=lambda i: abs(samples[i]["curvature"]))
    tight = samples[max_idx]
    runner.check(
        "tightest bend has positive curvature (right-hand oval)",
        tight["curvature"] > 0.005,
        f"curvature={tight['curvature']} at s={tight['s']}",
    )
    prev_s = samples[(max_idx - 1) % count]
    next_s = samples[(max_idx + 1) % count]
    delta_t = [(next_s["tangent"][k] - prev_s["tangent"][k]) / (2.0 * step) for k in range(3)]
    recomputed = _dot(delta_t, tight["right"])
    runner.check(
        "curvature matches ((T[i+1]-T[i-1])/(2*step))·right with right-turn positive sign",
        recomputed > 0.005 and abs(recomputed - tight["curvature"]) <= 0.002,
        f"recomputed={recomputed:.6f} exported={tight['curvature']}",
    )

    # Triggers
    triggers = meta.get("triggers", [])
    by_type: dict[str, list[dict]] = {}
    for trig in triggers:
        by_type.setdefault(trig.get("type", ""), []).append(trig)

    sf = by_type.get("START_FINISH", [])
    runner.check(
        "exactly 1 START_FINISH at s ≈ 0",
        len(sf) == 1 and abs(sf[0]["s"]) <= 0.05 and abs(sf[0]["d"]) <= 0.05,
        str(sf),
    )
    cps = by_type.get("CHECKPOINT", [])
    runner.check(
        "4 CHECKPOINTs ordered 1..4 along the track",
        sorted(t.get("order") for t in cps) == [1, 2, 3, 4]
        and [t["s"] for t in sorted(cps, key=lambda t: t.get("order", 0))] == sorted(t["s"] for t in cps),
        str([(t.get("order"), t["s"]) for t in cps]),
    )
    pads = by_type.get("BOOST_PAD", [])
    runner.check(
        "2 BOOST_PADs with length/width/power",
        len(pads) == 2
        and all({"length", "width", "power"} <= set(t) for t in pads)
        and all(0 < abs(t["d"]) < 6.0 for t in pads),
        str(pads),
    )
    ramps = by_type.get("JUMP_RAMP", [])
    runner.check(
        "1 JUMP_RAMP with height 1.0 and launchVy 7.5",
        len(ramps) == 1
        and ramps[0].get("height") == 1.0
        and ramps[0].get("launchVy") == 7.5
        and ramps[0].get("length") == 5.0
        and ramps[0].get("width") == 3.0,
        str(ramps),
    )
    winds = by_type.get("CROSSWIND_ZONE", [])
    if len(winds) == 1:
        w = winds[0]
        near_w = samples[int(round(w["s"] / step)) % count]["roadWidth"]
        expected_w = near_w + 2.0 * 2.5
        runner.check(
            "1 CROSSWIND_ZONE length 45, force 3.5, default width = roadWidth + 2*shoulder",
            w.get("length") == 45.0
            and w.get("force") == 3.5
            and abs(w.get("width", 0) - expected_w) <= 0.6,
            f"width={w.get('width')} expected≈{expected_w}",
        )
    else:
        runner.check("1 CROSSWIND_ZONE length 45, force 3.5, default width", False, str(winds))

    boxes = by_type.get("ITEM_BOX", [])
    runner.check(
        "6 ITEM_BOX triggers with auto ids box_01..box_06",
        len(boxes) == 6 and [b.get("id") for b in boxes] == [f"box_{i:02d}" for i in range(1, 7)],
        str([b.get("id") for b in boxes]),
    )
    group_counts: dict[str, int] = {}
    for b in boxes:
        group_counts[b.get("groupId", "")] = group_counts.get(b.get("groupId", ""), 0) + 1
    runner.check(
        "ITEM_BOX groups: grp_01 x3 and grp_02 x3",
        group_counts == {"grp_01": 3, "grp_02": 3},
        str(group_counts),
    )

    # Instances
    instances = meta.get("instances", {})
    runner.check(
        "instances grouped by prop_id (tree_palm & lamp_post present)",
        {"tree_palm", "lamp_post"} <= set(instances)
        and len(instances.get("tree_palm", [])) >= 8
        and len(instances.get("lamp_post", [])) >= 4,
        str({k: len(v) for k, v in instances.items()}),
    )
    all_instances = [item for group in instances.values() for item in group]
    runner.check(
        "instances have pos/quat/scale with positive scale only",
        all(
            len(it.get("pos", [])) == 3
            and len(it.get("quat", [])) == 4
            and len(it.get("scale", [])) == 3
            and all(c > 0 for c in it["scale"])
            for it in all_instances
        ),
    )

    # GLB checks
    gltf = read_glb(glb_path)
    mesh_names = [m.get("name") for m in gltf.get("meshes", [])]
    runner.check(
        "track.glb contains road, arch, ramp and boost pad meshes",
        {"Road_Surface_mesh", "Start_Arch_mesh", "Jump_Ramp_Visual_mesh", "Boost_Pad_1_mesh", "Boost_Pad_2_mesh"}
        <= set(mesh_names),
        str(mesh_names),
    )
    runner.check(
        "track.glb materials include MAT_Palette / MAT_BoostPad / MAT_Emissive_Trim",
        {"MAT_Palette", "MAT_BoostPad", "MAT_Emissive_Trim"} <= set(glb_material_names(gltf)),
        str(glb_material_names(gltf)),
    )
    image_names = glb_image_names(gltf)
    runner.check(
        "track.glb embeds palette_main and boost_pad_arrow textures",
        any("palette_main" in n for n in image_names) and any("boost_pad_arrow" in n for n in image_names),
        str(image_names),
    )
    runner.check(
        "track.glb is static (no animations/skins)",
        not gltf.get("animations") and not gltf.get("skins"),
    )
    tris = glb_triangle_count(gltf)
    runner.check("track.glb triangle count < 35000", 0 < tris < 35000, str(tris))


def test_props(runner: TestRunner, tmp: Path) -> None:
    runner.section("Positive export: 21 formal Stylized-PBR props")
    for prop_id, spec in PROP_SPECS.items():
        blend = PROPS_DIR / f"{prop_id}.blend"
        out_dir = tmp / "props"
        code, out = run_blender(
            blend,
            SCRIPTS_DIR / "export_prop.py",
            ["--id", prop_id, "--origin", spec["origin"], "--out", str(out_dir)],
        )
        glb_path = out_dir / f"{prop_id}.glb"
        runner.check(
            f"prop {prop_id}: export exits 0, validator PASS, {prop_id}.glb exists",
            code == 0
            and f"Validator [prop:{prop_id}]: PASS" in out
            and glb_path.exists(),
            out[-700:],
        )
        if not glb_path.exists():
            continue
        doc = read_glb(glb_path)
        mat_names = glb_material_names(doc)
        runner.check(
            f"prop {prop_id}: has PBR materials",
            len(mat_names) >= 1,
            f"mats={mat_names} images={glb_image_names(doc)}",
        )
        tris = glb_triangle_count(doc)
        runner.check(
            f"prop {prop_id}: {spec['floor']} <= {tris} tris <= budget {spec['budget']}",
            spec["floor"] <= tris <= spec['budget'],
            str(tris),
        )
        emissive_mats = spec.get("emissive_mats")
        if emissive_mats:
            runner.check(
                f"prop {prop_id}: includes glow materials",
                bool(set(emissive_mats) & set(mat_names)),
                str(mat_names),
            )
        if spec.get("parts"):
            node_names = {n.get("name") for n in doc.get("nodes", [])}
            runner.check(
                f"prop {prop_id}: separate parts {spec['parts']}",
                all(part in node_names for part in spec["parts"]),
                str(sorted(n for n in node_names if n)),
            )
        mn, mx = glb_bbox(doc)
        if mn is None:
            runner.check(f"prop {prop_id}: has POSITION bounds", False)
            continue
        if spec["origin"] == "bottom":
            runner.check(
                f"prop {prop_id}: bottom grounded (minY ≈ 0 in glTF Y-Up)",
                abs(mn[1]) <= 0.02,
                f"minY={mn[1]:.4f}",
            )
        else:
            center = [(mn[i] + mx[i]) * 0.5 for i in range(3)]
            runner.check(
                f"prop {prop_id}: origin at geometric centre (center ≈ 0)",
                max(abs(c) for c in center) <= 0.02,
                f"center={[round(c, 4) for c in center]}",
            )


# ---------------------------------------------------------------------------
# Formal Phase 3 assets
# ---------------------------------------------------------------------------


def test_formal_vehicles(runner: TestRunner, tmp: Path) -> None:
    runner.section("Positive export: formal vehicles (road_bike / mountain_bike)")
    for vehicle_id, spec in FORMAL_VEHICLES.items():
        blend = VEHICLES_DIR / f"{vehicle_id}.blend"
        out_dir = tmp / "vehicles" / vehicle_id
        code, out = run_blender(
            blend,
            SCRIPTS_DIR / "export_vehicle.py",
            ["--id", vehicle_id, "--out", str(out_dir)],
        )
        runner.check(
            f"formal vehicle {vehicle_id}: export PASS",
            code == 0 and "Validator [vehicle]: PASS" in out,
            out[-900:],
        )
        manifest_path = out_dir / "vehicle_manifest.json"
        glb_path = out_dir / "vehicle.glb"
        if not manifest_path.exists() or not glb_path.exists():
            runner.check(f"formal vehicle {vehicle_id}: outputs exist", False)
            continue
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        metrics = manifest.get("metrics", {})
        runner.check(
            f"formal vehicle {vehicle_id}: id/displayName",
            manifest.get("id") == vehicle_id and manifest.get("displayName") == spec["displayName"],
            str(manifest.get("displayName")),
        )
        runner.check(
            f"formal vehicle {vehicle_id}: wheel radii & wheelbase",
            abs(metrics.get("wheelRadiusFront", 0) - spec["wheelRadius"]) <= 0.015
            and abs(metrics.get("wheelRadiusRear", 0) - spec["wheelRadius"]) <= 0.015
            and abs(metrics.get("wheelbase", 0) - spec["wheelbase"]) <= spec.get("wheelbaseTol", 0.03),
            f"metrics={metrics}",
        )
        runner.check(
            f"formal vehicle {vehicle_id}: length 1.6-1.9m, height 1.45-1.7m",
            1.6 <= metrics.get("length", 0) <= 1.9 and 1.45 <= metrics.get("height", 0) <= 1.7,
            f"length={metrics.get('length')} height={metrics.get('height')}",
        )
        anims = manifest.get("animations", {})
        runner.check(
            f"formal vehicle {vehicle_id}: 6 standard 30FPS animations",
            set(anims) == set(STANDARD_ANIMATIONS)
            and all(
                abs(anims.get(name, {}).get("duration", -1) - anim_spec["duration"]) <= 0.01
                for name, anim_spec in STANDARD_ANIMATIONS.items()
            ),
            str({k: v.get("duration") for k, v in anims.items()}),
        )
        tris = manifest.get("stats", {}).get("triangles", 0)
        runner.check(
            f"formal vehicle {vehicle_id}: bones <= 24, "
            f"{FORMAL_VEHICLE_TRIS[0]} <= triangles <= {FORMAL_VEHICLE_TRIS[1]}",
            manifest.get("stats", {}).get("bones", 99) <= 24
            and FORMAL_VEHICLE_TRIS[0] <= tris <= FORMAL_VEHICLE_TRIS[1],
            str(manifest.get("stats")),
        )
        gltf = read_glb(glb_path)
        nodes = gltf.get("nodes", [])
        parents = glb_parent_map(gltf)
        wf = node_index(gltf, "Wheel_Front")
        fh = node_index(gltf, "Fork_Handlebar")
        mh = node_index(gltf, "Mount_Hat")
        head = node_index(gltf, "Head")
        runner.check(
            f"formal vehicle {vehicle_id}: GLB hierarchy + Stylized-PBR team materials",
            wf is not None
            and fh is not None
            and parents.get(wf) == fh
            and mh is not None
            and head is not None
            and parents.get(mh) == head
            and {"MAT_TeamColor", "MAT_TeamFabric", "MAT_ChibiFace"} <= set(glb_material_names(gltf))
            and any("chibi_face" in n for n in glb_image_names(gltf)),
            f"mats={glb_material_names(gltf)} images={glb_image_names(gltf)}",
        )
        rider_mats = glb_node_materials(gltf, "Rider_Mesh")
        frame_mats = glb_node_materials(gltf, "Frame_Body")
        runner.check(
            f"formal vehicle {vehicle_id}: Rider_Mesh uses MAT_TeamFabric (not glossy MAT_TeamColor)",
            "MAT_TeamFabric" in rider_mats
            and "MAT_TeamColor" not in rider_mats
            and "MAT_TeamColor" in frame_mats,
            f"rider={sorted(rider_mats)} frame={sorted(frame_mats)}",
        )


def _inspect_json(output: str) -> dict | None:
    for line in output.splitlines():
        if line.startswith("INSPECT_JSON "):
            return json.loads(line[len("INSPECT_JSON "):])
    return None


def test_formal_vehicle_motion(runner: TestRunner, tmp: Path) -> None:
    """Geometry orientation, rider skinning and animation quality of the formal vehicles."""
    runner.section("Formal vehicles: orientation, skinning and motion quality")
    for vehicle_id in FORMAL_VEHICLES:
        blend = VEHICLES_DIR / f"{vehicle_id}.blend"
        code, out = run_blender(blend, SCRIPTS_DIR / "inspect_vehicle.py", [])
        report = _inspect_json(out)
        if not runner.check(
            f"formal vehicle {vehicle_id}: inspect_vehicle.py reports JSON",
            code == 0 and report is not None,
            out[-900:],
        ):
            continue
        orientation = report.get("orientation", {})
        inverted = {name: r["invertedIslands"] for name, r in orientation.items() if r["invertedIslands"]}
        runner.check(
            f"formal vehicle {vehicle_id}: zero inverted shells (open trim bands allowed)",
            bool(orientation) and not inverted,
            f"inverted={inverted}",
        )
        materials = set(report.get("materials", []))
        runner.check(
            f"formal vehicle {vehicle_id}: Stylized-PBR team/face materials present",
            {"MAT_TeamColor", "MAT_TeamFabric", "MAT_ChibiFace"} <= materials,
            str(sorted(materials)),
        )
        rider = report.get("rider", {})
        runner.check(
            f"formal vehicle {vehicle_id}: rider joints are blended (>= {MIN_BLENDED_VERTICES} vertices, <= 4 influences)",
            rider.get("unweightedVertices") == 0
            and rider.get("blendedVertices", 0) >= MIN_BLENDED_VERTICES
            and rider.get("maxInfluences", 9) <= 4,
            str(rider),
        )
        clips = report.get("clips", {})
        runner.check(
            f"formal vehicle {vehicle_id}: all 6 standard clips evaluated",
            set(clips) == set(STANDARD_ANIMATIONS),
            str(sorted(clips)),
        )
        for name in STANDARD_ANIMATIONS:
            clip = clips.get(name)
            if not clip:
                continue
            runner.check(
                f"formal vehicle {vehicle_id}: {name} feet stay on the pedals",
                clip["maxFootPedalDistance"] <= FOOT_PEDAL_TOLERANCE
                and clip["maxFootLateral"] <= FOOT_LATERAL_TOLERANCE,
                str(clip),
            )
            if clip["pedalling"]:
                runner.check(
                    f"formal vehicle {vehicle_id}: {name} hands stay on the handlebar",
                    clip["maxHandBarDistance"] <= HAND_BAR_TOLERANCE
                    and clip["minHandLateral"] >= MIN_HAND_LATERAL,
                    str(clip),
                )
            runner.check(
                f"formal vehicle {vehicle_id}: {name} loops seamlessly",
                clip["loopClosureError"] <= LOOP_CLOSURE_TOLERANCE,
                str(clip),
            )


def test_prop_quality(runner: TestRunner, tmp: Path) -> None:
    """Every prop shell faces outward (double-sided foliage/canopy/banner quads allowed)."""
    runner.section("Props: outward-facing shells (zero inverted islands)")
    for prop_id in PROP_IDS:
        blend = PROPS_DIR / f"{prop_id}.blend"
        if not blend.exists():
            runner.check(f"prop {prop_id}: .blend exists", False)
            continue
        code, out = run_blender(blend, SCRIPTS_DIR / "inspect_prop.py", [])
        report = _inspect_json(out)
        if not runner.check(
            f"prop {prop_id}: inspect_prop.py reports JSON",
            code == 0 and report is not None,
            out[-700:],
        ):
            continue
        objects = report.get("objects", {})
        inverted = {name: r["invertedIslands"] for name, r in objects.items() if r["invertedIslands"]}
        runner.check(
            f"prop {prop_id}: zero inverted shells",
            bool(objects) and not inverted,
            f"inverted={inverted}",
        )


def decor_prop_triangles(prop_id: str) -> int:
    """Triangle count of an exported decor prop (falls back to the budget)."""
    glb = REPO_ROOT / "packages" / "client" / "public" / "assets" / "props" / f"{prop_id}.glb"
    if not glb.exists():
        return DECOR_PROP_TRI_FALLBACK
    try:
        return min(glb_triangle_count(read_glb(glb)), DECOR_PROP_TRI_FALLBACK)
    except Exception:
        return DECOR_PROP_TRI_FALLBACK


def test_formal_tracks(runner: TestRunner, tmp: Path) -> None:
    runner.section("Positive export: all 6 formal themed tracks")
    for track_id, spec in FORMAL_TRACKS.items():
        len_lo, len_hi = spec.get("lengthRange", TRACK_LENGTH_RANGE)
        w_lo, w_hi = spec.get("widthRange", (9.0, 14.0))
        trig_counts = spec.get("triggers", TRACK_TRIGGER_COUNTS)
        min_instances = spec.get("minInstances", 1)
        blend = TRACKS_DIR / f"{track_id}.blend"
        out_dir = tmp / "tracks" / track_id
        code, out = run_blender(
            blend,
            SCRIPTS_DIR / "export_track.py",
            ["--id", track_id, "--step", "2.0", "--out", str(out_dir)],
        )
        runner.check(
            f"formal track {track_id}: export PASS",
            code == 0 and "Validator [track]: PASS" in out,
            out[-900:],
        )
        meta_path = out_dir / "track_meta.json"
        glb_path = out_dir / "track.glb"
        if not meta_path.exists() or not glb_path.exists():
            runner.check(f"formal track {track_id}: outputs exist", False)
            continue
        meta = json.loads(meta_path.read_text(encoding="utf-8"))
        total_length = meta.get("totalLength", 0.0)
        samples = meta.get("samples", [])
        runner.check(
            f"formal track {track_id}: displayName/skyPreset/hiddenInLobby",
            meta.get("displayName") == spec["displayName"]
            and meta.get("skyPreset") == spec["skyPreset"]
            and meta.get("hiddenInLobby") is False,
            f"{meta.get('displayName')} {meta.get('skyPreset')} hidden={meta.get('hiddenInLobby')}",
        )
        runner.check(
            f"formal track {track_id}: length {len_lo:.0f}-{len_hi:.0f}m, uniform samples",
            len_lo <= total_length <= len_hi
            and len(samples) == meta.get("sampleCount")
            and abs(meta["sampleStep"] * meta["sampleCount"] - total_length) <= 1e-3,
            f"length={total_length} count={len(samples)}",
        )
        widths = [s["roadWidth"] for s in samples]
        runner.check(
            f"formal track {track_id}: road width {w_lo:.0f}-{w_hi:.0f}m, gentle slopes",
            min(widths) >= w_lo
            and max(widths) <= w_hi
            and max(abs(s["slope"]) for s in samples) < 0.12,
            f"widths={min(widths):.2f}..{max(widths):.2f}",
        )
        triggers = meta.get("triggers", [])
        by_type: dict[str, list[dict]] = {}
        for trig in triggers:
            by_type.setdefault(trig.get("type", ""), []).append(trig)
        checkpoints = sorted(by_type.get("CHECKPOINT", []), key=lambda t: t.get("order", 0))
        runner.check(
            f"formal track {track_id}: expected triggers {trig_counts}",
            len(by_type.get("START_FINISH", [])) == 1
            and [c.get("order") for c in checkpoints] == [1, 2, 3, 4, 5]
            and [c["s"] for c in checkpoints] == sorted(c["s"] for c in checkpoints)
            and all(len(by_type.get(kind, [])) == count for kind, count in trig_counts.items()),
            str({k: len(v) for k, v in by_type.items()}),
        )
        instances = meta.get("instances", {})
        inst_total = sum(len(group) for group in instances.values())
        runner.check(
            f"formal track {track_id}: themed decor instances (>= {min_instances})",
            sorted(instances) == sorted(spec["decor"])
            and all(len(group) >= 1 for group in instances.values())
            and inst_total >= min_instances
            and all(
                all(c > 0 for c in inst["scale"])
                for group in instances.values()
                for inst in group
            ),
            f"total={inst_total} { {k: len(v) for k, v in instances.items()} }",
        )
        anim_kinds = {
            prop_id: sorted({inst.get("anim", {}).get("kind") for inst in group if inst.get("anim")})
            for prop_id, group in instances.items()
        }
        runner.check(
            f"formal track {track_id}: animated decor {spec['animated']}",
            all(anim_kinds.get(prop_id) == [kind] for prop_id, kind in spec["animated"].items())
            and all(len(group) >= 1 for group in instances.values()),
            str({k: v for k, v in anim_kinds.items() if v}),
        )
        decor_tris = sum(
            decor_prop_triangles(prop_id) * len(group) for prop_id, group in instances.items()
        )
        decor_tri_limit = spec.get("decorTriLimit", TRACK_DECOR_INSTANCE_TRI_LIMIT)
        runner.check(
            f"formal track {track_id}: decor instances {decor_tris} tris <= {decor_tri_limit}",
            0 < decor_tris <= decor_tri_limit,
            str({prop_id: len(group) for prop_id, group in instances.items()}),
        )
        gltf = read_glb(glb_path)
        track_mats = set(glb_material_names(gltf))
        runner.check(
            f"formal track {track_id}: Stylized-PBR materials + boost_pad_arrow texture + static",
            "MAT_BoostPad" in track_mats
            and len(track_mats) >= 8
            and any("boost_pad_arrow" in n for n in glb_image_names(gltf))
            and not gltf.get("animations")
            and not gltf.get("skins"),
            f"mats={sorted(track_mats)} images={glb_image_names(gltf)}",
        )
        tris = glb_triangle_count(gltf)
        runner.check(
            f"formal track {track_id}: {tris} tris <= {TRACK_STATIC_TRI_LIMIT}",
            0 < tris <= TRACK_STATIC_TRI_LIMIT,
            str(tris),
        )


# ---------------------------------------------------------------------------
# Negative validator cases
# ---------------------------------------------------------------------------


def mutate_blend(tmp: Path, name: str, src_blend: Path, mutation_expr: str) -> Path:
    dst = tmp / "negative" / f"{name}.blend"
    dst.parent.mkdir(parents=True, exist_ok=True)
    expr = (
        "import bpy\n"
        f"{mutation_expr}\n"
        f"bpy.ops.wm.save_as_mainfile(filepath=r'{dst}')"
    )
    proc = subprocess.run(
        [
            BLENDER,
            "-b",
            "--factory-startup",
            "--python-exit-code",
            "1",
            str(src_blend),
            "--python-expr",
            expr,
        ],
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        timeout=180,
        cwd=str(REPO_ROOT),
    )
    if proc.returncode != 0 or not dst.exists():
        raise RuntimeError(f"failed to build mutated blend '{name}':\n{proc.stdout[-2000:]}")
    return dst


def test_negatives(runner: TestRunner, tmp: Path) -> None:
    runner.section("Negative validator cases (all must exit 1 with descriptive errors)")

    cases = [
        {
            "name": "off_center_wheel",
            "src": VEHICLE_BLEND,
            "mutation": (
                "ob = bpy.data.objects['Wheel_Rear']\n"
                "for v in ob.data.vertices:\n"
                "    v.co.x += 0.10"
            ),
            "script": "export_vehicle.py",
            "args": ["--id", "bad_vehicle", "--out", str(tmp / "negative" / "out_vehicle")],
            "expect": ["vehicle.wheel_origin"],
        },
        {
            "name": "mount_hat_wrong_parent",
            "src": VEHICLE_BLEND,
            "mutation": (
                "hat = bpy.data.objects['Mount_Hat']\n"
                "hat.parent_type = 'OBJECT'\n"
                "hat.parent_bone = ''"
            ),
            "script": "export_vehicle.py",
            "args": ["--id", "bad_vehicle", "--out", str(tmp / "negative" / "out_vehicle")],
            "expect": ["vehicle.mount_hat_parent"],
        },
        {
            "name": "fork_rotated",
            "src": VEHICLE_BLEND,
            "mutation": "bpy.data.objects['Fork_Handlebar'].rotation_euler.z = 0.35",
            "script": "export_vehicle.py",
            "args": ["--id", "bad_vehicle", "--out", str(tmp / "negative" / "out_vehicle")],
            "expect": ["vehicle.fork_rotation"],
        },
        {
            "name": "unapplied_mesh_scale",
            "src": VEHICLE_BLEND,
            "mutation": "bpy.data.objects['Frame_Body'].scale = (2.0, 1.0, 1.0)",
            "script": "export_vehicle.py",
            "args": ["--id", "bad_vehicle", "--out", str(tmp / "negative" / "out_vehicle")],
            "expect": ["common.unapplied_scale"],
        },
        {
            "name": "missing_required_node",
            "src": VEHICLE_BLEND,
            "mutation": "bpy.data.objects.remove(bpy.data.objects['Mount_FX_Boost'])",
            "script": "export_vehicle.py",
            "args": ["--id", "bad_vehicle", "--out", str(tmp / "negative" / "out_vehicle")],
            "expect": ["vehicle.missing_node"],
        },
        {
            "name": "missing_start_finish",
            "src": TRACK_BLEND,
            "mutation": "bpy.data.objects.remove(bpy.data.objects['START_FINISH'])",
            "script": "export_track.py",
            "args": ["--id", "bad_track", "--out", str(tmp / "negative" / "out_track")],
            "expect": ["track.start_finish_count"],
        },
        {
            "name": "twist_mode_minimum",
            "src": TRACK_BLEND,
            "mutation": "bpy.data.objects['Track_Centerline'].data.twist_mode = 'MINIMUM'",
            "script": "export_track.py",
            "args": ["--id", "bad_track", "--out", str(tmp / "negative" / "out_track")],
            "expect": ["track.twist_mode"],
        },
        {
            "name": "negative_instance_scale",
            "src": TRACK_BLEND,
            "mutation": "bpy.data.objects['TreePalm_00_L'].scale.x = -1.0",
            "script": "export_track.py",
            "args": ["--id", "bad_track", "--out", str(tmp / "negative" / "out_track")],
            "expect": ["track.instance_negative_scale"],
        },
        {
            "name": "invalid_trigger_type",
            "src": TRACK_BLEND,
            "mutation": "bpy.data.objects['CHECKPOINT_1']['trigger_type'] = 'TELEPORTER'",
            "script": "export_track.py",
            "args": ["--id", "bad_track", "--out", str(tmp / "negative" / "out_track")],
            "expect": ["track.trigger_type_invalid"],
        },
        {
            "name": "hat_bad_over_budget",
            "src": PROPS_DIR / "hat_crown.blend",
            "mutation": (
                "ob = bpy.data.objects['hat_crown']\n"
                "bpy.context.view_layer.objects.active = ob\n"
                "ob.select_set(True)\n"
                "bpy.ops.object.mode_set(mode='EDIT')\n"
                "bpy.ops.mesh.select_all(action='SELECT')\n"
                "for _ in range(2):\n"
                "    bpy.ops.mesh.subdivide()\n"
                "bpy.ops.object.mode_set(mode='OBJECT')"
            ),
            "script": "export_prop.py",
            "args": ["--id", "hat_bad", "--origin", "bottom", "--out", str(tmp / "negative" / "out_props")],
            "expect": ["common.tri_budget_exceeded", "hat_bad"],
        },
    ]

    for case in cases:
        mutated = mutate_blend(tmp, case["name"], case["src"], case["mutation"])
        code, out = run_blender(mutated, SCRIPTS_DIR / case["script"], case["args"])
        missing_msgs = [msg for msg in case["expect"] if msg not in out]
        has_error_line = "[ERROR]" in out
        runner.check(
            f"negative {case['name']}: exit code 1 + ERROR {case['expect']}",
            code == 1 and has_error_line and not missing_msgs,
            f"exit={code} missing={missing_msgs} output={out[-600:]}",
        )


def test_manual_registry(runner: TestRunner) -> None:
    """Hand-maintained .blend registry + generator skip behavior."""
    runner.section("Manual asset registry (Blender-maintained sources)")
    registry_path = BLENDER_DIR / "manual_assets.json"
    runner.check("blender/manual_assets.json exists", registry_path.exists(), str(registry_path))
    if not registry_path.exists():
        return
    data = json.loads(registry_path.read_text(encoding="utf-8"))
    entries = data.get("assets", [])
    listed = {entry.get("path") for entry in entries if isinstance(entry, dict) and entry.get("manual")}
    expected = set()
    for vehicle_id in FORMAL_VEHICLES:
        expected.add(f"blender/vehicles/{vehicle_id}.blend")
    for track_id in FORMAL_TRACKS:
        expected.add(f"blender/tracks/{track_id}.blend")
    for prop_id in PROP_IDS:
        expected.add(f"blender/props/{prop_id}.blend")
    runner.check(
        "manual registry covers all formal vehicle/prop/track .blend files",
        data.get("schemaVersion") == 1 and expected <= listed,
        f"missing={sorted(expected - listed)}",
    )
    missing_files = [rel for rel in sorted(listed) if not (REPO_ROOT / rel).exists()]
    runner.check("every registered manual source exists on disk", not missing_files, str(missing_files))

    # Generators must skip hand-maintained sources unless --force is passed.
    proc = subprocess.run(
        [
            BLENDER,
            "-b",
            "--factory-startup",
            "--python-exit-code",
            "1",
            "--python",
            str(SCRIPTS_DIR / "create_formal_assets.py"),
            "--",
            "--only",
            "vehicles",
        ],
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        timeout=180,
        cwd=str(REPO_ROOT),
    )
    runner.check(
        "create_formal_assets skips registered manual .blend sources",
        proc.returncode == 0
        and proc.stdout.count("[formal] skip manual source") >= len(FORMAL_VEHICLES),
        proc.stdout[-500:],
    )


# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------


def test_ultra_profile(runner: TestRunner, tmp: Path) -> None:
    """--profile ultra raises budgets while --profile standard keeps existing limits."""
    runner.section("Ultra HD validation profile (--profile ultra)")
    mutated = mutate_blend(
        tmp,
        "hat_ultra_mid",
        PROPS_DIR / "hat_crown.blend",
        (
            "ob = bpy.data.objects['hat_crown']\n"
            "bpy.context.view_layer.objects.active = ob\n"
            "ob.select_set(True)\n"
            "bpy.ops.object.mode_set(mode='EDIT')\n"
            "bpy.ops.mesh.select_all(action='SELECT')\n"
            "for _ in range(2):\n"
            "    bpy.ops.mesh.subdivide()\n"
            "bpy.ops.object.mode_set(mode='OBJECT')"
        ),
    )
    out_dir = tmp / "ultra" / "props"
    # 25,662 tris exceeds standard decor limit (20k) but fits ultra decor limit (45k).
    code_std, out_std = run_blender(
        mutated,
        SCRIPTS_DIR / "export_prop.py",
        ["--id", "decor_ultra_mid", "--origin", "bottom", "--profile", "standard", "--out", str(out_dir)],
    )
    runner.check(
        "standard profile rejects subdivided decor (>20k tris)",
        code_std == 1 and "common.tri_budget_exceeded" in out_std,
        f"exit={code_std} out={out_std[-400:]}",
    )
    code_ultra, out_ultra = run_blender(
        mutated,
        SCRIPTS_DIR / "export_prop.py",
        ["--id", "decor_ultra_mid", "--origin", "bottom", "--profile", "ultra", "--out", str(out_dir)],
    )
    runner.check(
        "ultra profile accepts subdivided decor (<=45k tris) and logs profile=ultra",
        code_ultra == 0 and "profile=ultra" in out_ultra and (out_dir / "decor_ultra_mid.glb").exists(),
        f"exit={code_ultra} out={out_ultra[-400:]}",
    )


def main() -> int:
    print(f"[test_pipeline] Blender: {BLENDER}")
    if not Path(BLENDER).exists():
        print(f"[test_pipeline] ERROR: Blender executable not found: {BLENDER}")
        return 2
    ensure_samples()

    runner = TestRunner()
    with tempfile.TemporaryDirectory(prefix="cycle_racing_t03_") as tmp_str:
        tmp = Path(tmp_str)
        print(f"[test_pipeline] temp export dir: {tmp}")
        test_vehicle(runner, tmp)
        test_track(runner, tmp)
        test_formal_vehicles(runner, tmp)
        test_formal_vehicle_motion(runner, tmp)
        test_formal_tracks(runner, tmp)
        test_props(runner, tmp)
        test_prop_quality(runner, tmp)
        test_manual_registry(runner)
        test_ultra_profile(runner, tmp)
        test_negatives(runner, tmp)

    print()
    if runner.failed:
        print(f"PIPELINE TESTS FAILED: {len(runner.failed)} failed, {runner.passed} passed")
        for name, detail in runner.failed:
            print(f"  - {name}")
        return 1
    print(f"ALL PIPELINE TESTS PASSED ({runner.passed} checks)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
