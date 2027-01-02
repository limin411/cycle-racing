#!/usr/bin/env python3
"""High-Precision Gundam & Orbital Colony props (Blender 5.3).

Generated `.blend` files under ``blender/props/``:
  Center-origin (floating / weapon-mounted):
    * prop_mecha_bazooka      — Iconic RX-78 Hyper Bazooka (right-shoulder mount)
    * prop_space_item_pod     — Hexagonal orbital weapon supply pod (replaces item_box)
    * prop_space_mine         — Spiked proximity orbital mine w/ pulsing red core
    * prop_space_decoy_pod    — Tilted amber/crimson decoy supply pod
    * prop_space_gravity_well — Tri-emitter micro-singularity beacon w/ violet core
    * prop_space_funnel       — Angular Nu-Gundam fin-funnel wedge drone

  Bottom-origin (Z = 0 track features on space_colony):
    * prop_space_bounce_pad   — Maglev catapult jump pad
    * prop_space_barrier      — Armored laser gate w/ movable ``Barrier_Bar``
    * prop_space_pendulum     — Titanium gantry w/ swinging ``Pendulum_Arm`` plasma drum
    * prop_space_cryo_deck    — Unit-scaled 1m x 1m beveled cryo-frost cooling strip
"""

from __future__ import annotations

import math
import sys
from pathlib import Path

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

import formal_items  # noqa: E402
import pbr_kit as pk  # noqa: E402
from mathutils import Vector  # noqa: E402


def _space_mats() -> dict:
    return {
        "MAT_SpWhite": pk.make_pbr_mat(
            "MAT_SpWhite",
            albedo="gundam_armor_albedo.png",
            normal="gundam_armor_normal.png",
            normal_strength=0.45,
            roughness_map="gundam_armor_rough.png",
            roughness=0.28,
            metallic=0.18,
            coat=0.42,
        ),
        "MAT_SpFrame": pk.make_pbr_mat(
            "MAT_SpFrame",
            albedo="gundam_frame_albedo.png",
            normal="gundam_frame_normal.png",
            normal_strength=0.55,
            roughness=0.38,
            metallic=0.84,
        ),
        "MAT_SpDark": pk.make_pbr_mat(
            "MAT_SpDark",
            color=(0.11, 0.13, 0.17),
            roughness=0.36,
            metallic=0.72,
        ),
        "MAT_SpRed": pk.make_pbr_mat(
            "MAT_SpRed",
            color=(0.86, 0.13, 0.16),
            roughness=0.26,
            metallic=0.25,
            coat=0.48,
        ),
        "MAT_SpYellow": pk.make_pbr_mat(
            "MAT_SpYellow",
            color=(0.98, 0.78, 0.14),
            roughness=0.28,
            metallic=0.28,
            coat=0.40,
        ),
        "MAT_SpCyan": pk.make_pbr_mat(
            "MAT_SpCyan",
            color=(0.14, 0.86, 1.0),
            emission=(0.10, 0.78, 1.0),
            emission_strength=1.55,
            roughness=0.14,
            coat=0.55,
        ),
        "MAT_SpAmber": pk.make_pbr_mat(
            "MAT_SpAmber",
            color=(1.0, 0.56, 0.10),
            emission=(1.0, 0.48, 0.08),
            emission_strength=1.50,
            roughness=0.16,
            coat=0.50,
        ),
        "MAT_SpCrimsonGlow": pk.make_pbr_mat(
            "MAT_SpCrimsonGlow",
            color=(0.95, 0.05, 0.09),
            emission=(0.92, 0.04, 0.08),
            emission_strength=1.55,
            roughness=0.14,
        ),
        "MAT_SpViolet": pk.make_pbr_mat(
            "MAT_SpViolet",
            color=(0.66, 0.22, 1.0),
            emission=(0.60, 0.18, 1.0),
            emission_strength=1.75,
            roughness=0.14,
        ),
        "MAT_SpCryo": pk.make_pbr_mat(
            "MAT_SpCryo",
            albedo="space_cryo_albedo.png",
            roughness=0.14,
            metallic=0.22,
            coat=0.88,
            alpha=0.88,
        ),
    }


def _cyl_axis(g: pk.PbrGeo, p0, p1, r0: float, r1: float, segs: int, mat: str) -> None:
    g.tube([p0, p1], [r0, r1], segs, mat)


def build_prop_mecha_bazooka() -> None:
    """Iconic RX-78 Hyper Bazooka pointing forward (-Y in Blender -> +Z in Three.js)."""
    g = pk.PbrGeo(default_box_uv=1.2)
    # Main cylindrical heavy launch tube (centered near Y=0 so recoil & mount stay balanced!)
    _cyl_axis(g, (0.0, 0.48, 0.0), (0.0, -0.78, 0.0), 0.115, 0.112, 16, "MAT_SpWhite")
    # Reinforced muzzle crown & hollow dark recessed bore + yellow collar
    _cyl_axis(g, (0.0, -0.74, 0.0), (0.0, -0.88, 0.0), 0.136, 0.128, 16, "MAT_SpFrame")
    _cyl_axis(g, (0.0, -0.86, 0.0), (0.0, -0.892, 0.0), 0.098, 0.092, 16, "MAT_SpDark")
    _cyl_axis(g, (0.0, -0.81, 0.0), (0.0, -0.835, 0.0), 0.139, 0.139, 16, "MAT_SpYellow")
    # Mid structural clamping rings + yellow caution collar
    for ry, rr, mat in (
        (-0.46, 0.132, "MAT_SpFrame"),
        (-0.18, 0.135, "MAT_SpYellow"),
        (0.18, 0.136, "MAT_SpFrame"),
    ):
        _cyl_axis(g, (0.0, ry + 0.04, 0.0), (0.0, ry - 0.04, 0.0), rr, rr, 16, mat)
    # Armored upper dorsal rail & optic targeting sight box w/ glowing red lens
    g.beveled_box((0.0, -0.14, 0.145), (0.056, 0.46, 0.036), "MAT_SpFrame", bevel=0.01)
    g.beveled_box((0.0, -0.50, 0.175), (0.052, 0.095, 0.046), "MAT_SpWhite", bevel=0.01)
    _cyl_axis(g, (0.0, -0.59, 0.175), (0.0, -0.635, 0.175), 0.032, 0.028, 12, "MAT_SpDark")
    _cyl_axis(g, (0.0, -0.628, 0.175), (0.0, -0.642, 0.175), 0.022, 0.022, 12, "MAT_SpCrimsonGlow")
    # Heavy rear backblast exhaust bell + tapered inner nozzle
    _cyl_axis(g, (0.0, 0.46, 0.0), (0.0, 0.68, 0.0), 0.115, 0.158, 16, "MAT_SpDark")
    _cyl_axis(g, (0.0, 0.61, 0.0), (0.0, 0.68, 0.0), 0.105, 0.132, 14, "MAT_SpAmber")
    # Bottom curved magazine drum / ammo rack + vertical pistol foregrip
    g.beveled_box((0.0, 0.24, -0.155), (0.088, 0.145, 0.108), "MAT_SpFrame", bevel=0.018)
    g.beveled_box((0.0, 0.24, -0.195), (0.064, 0.115, 0.038), "MAT_SpRed", bevel=0.008)
    g.beveled_box((0.0, -0.22, -0.158), (0.032, 0.042, 0.110), "MAT_SpDark", bevel=0.008)
    # Shoulder bracket cradle cuff on inner side (+X faces torso in Blender)
    g.beveled_box((0.125, -0.02, -0.065), (0.048, 0.125, 0.065), "MAT_SpFrame", bevel=0.012)
    formal_items._save_pbr_prop([("Hyper_Bazooka", g, None)], _space_mats, "prop_mecha_bazooka", "超级火箭筒", mode="center")


def build_prop_space_item_pod() -> None:
    """Floating hexagonal orbital weapon supply pod (replaces terrestrial gift box)."""
    g = pk.PbrGeo(default_box_uv=1.0)
    # Chamfered hexagonal titanium core hull
    g.revolve_z(
        [
            (0.0, -0.44),
            (0.32, -0.40),
            (0.48, -0.20),
            (0.48, 0.20),
            (0.32, 0.40),
            (0.0, 0.44),
        ],
        6,
        "MAT_SpWhite",
        cap_bottom=False,
        cap_top=False,
    )
    # Dark armored end caps & vertical corner bumper ribs
    g.revolve_z([(0.0, 0.40), (0.28, 0.40), (0.24, 0.48), (0.0, 0.48)], 6, "MAT_SpFrame")
    g.revolve_z([(0.0, -0.48), (0.24, -0.48), (0.28, -0.40), (0.0, -0.40)], 6, "MAT_SpFrame")
    # Glowing cyan central telemetry band
    g.revolve_z([(0.50, -0.085), (0.515, 0.0), (0.50, 0.085)], 6, "MAT_SpCyan")
    # Diagonal orbiting gyro stabilizer ring
    r_major = 0.64
    pts = []
    segs = 20
    tilt = math.radians(28.0)
    ct, st = math.cos(tilt), math.sin(tilt)
    for i in range(segs):
        a = 2.0 * math.pi * i / segs
        x = math.cos(a) * r_major
        y = math.sin(a) * r_major * ct
        z = math.sin(a) * r_major * st
        pts.append((x, y, z))
    g.tube(pts, 0.036, 8, "MAT_SpCyan", closed=True)
    # Corner amber lock nodes
    for k in range(6):
        a = 2.0 * math.pi * k / 6.0
        g.sphere((math.cos(a) * 0.49, math.sin(a) * 0.49, 0.0), 0.055, 0.055, 0.055, "MAT_SpAmber", segs=8, rings=6)
    formal_items._save_pbr_prop([("Space_Item_Pod", g, None)], _space_mats, "prop_space_item_pod", "轨道武器补给舱", mode="center")


def build_prop_space_mine() -> None:
    """Spiked proximity space mine with pulsing crimson detonator core."""
    g = pk.PbrGeo(default_box_uv=1.2)
    g.sphere((0.0, 0.0, 0.0), 0.42, 0.42, 0.42, "MAT_SpDark", segs=14, rings=10)
    # Equatorial warning armor ring
    g.revolve_z([(0.44, -0.065), (0.48, 0.0), (0.44, 0.065)], 14, "MAT_SpFrame")
    # 6 cardinal + 8 diagonal spiked magnetic trigger prongs
    dirs = [
        (1, 0, 0), (-1, 0, 0), (0, 1, 0), (0, -1, 0), (0, 0, 1), (0, 0, -1),
        (0.58, 0.58, 0.58), (-0.58, 0.58, 0.58), (0.58, -0.58, 0.58), (-0.58, -0.58, 0.58),
        (0.58, 0.58, -0.58), (-0.58, 0.58, -0.58), (0.58, -0.58, -0.58), (-0.58, -0.58, -0.58),
    ]
    for dx, dy, dz in dirs:
        d = Vector((dx, dy, dz)).normalized()
        p0 = d * 0.36
        p1 = d * 0.68
        _cyl_axis(g, p0, p1, 0.072, 0.022, 8, "MAT_SpFrame")
        g.sphere(p1, 0.052, 0.052, 0.052, "MAT_SpCrimsonGlow", segs=8, rings=6)
    # Top & bottom glowing beacons
    g.sphere((0.0, 0.0, 0.42), 0.14, 0.14, 0.10, "MAT_SpCrimsonGlow", segs=10, rings=6)
    formal_items._save_pbr_prop([("Space_Mine", g, None)], _space_mats, "prop_space_mine", "感应太空水雷", mode="center")


def build_prop_space_decoy_pod() -> None:
    """Deceptive supply pod tinted with red/amber warning accents."""
    g = pk.PbrGeo(default_box_uv=1.0)
    g.revolve_z(
        [
            (0.0, -0.44),
            (0.32, -0.40),
            (0.48, -0.20),
            (0.48, 0.20),
            (0.32, 0.40),
            (0.0, 0.44),
        ],
        6,
        "MAT_SpWhite",
        cap_bottom=False,
        cap_top=False,
    )
    g.revolve_z([(0.0, 0.40), (0.28, 0.40), (0.24, 0.48), (0.0, 0.48)], 6, "MAT_SpRed")
    g.revolve_z([(0.0, -0.48), (0.24, -0.48), (0.28, -0.40), (0.0, -0.40)], 6, "MAT_SpRed")
    g.revolve_z([(0.50, -0.085), (0.515, 0.0), (0.50, 0.085)], 6, "MAT_SpAmber")
    pts = []
    segs = 20
    tilt = math.radians(-26.0)
    ct, st = math.cos(tilt), math.sin(tilt)
    for i in range(segs):
        a = 2.0 * math.pi * i / segs
        pts.append((math.cos(a) * 0.64, math.sin(a) * 0.64 * ct, math.sin(a) * 0.64 * st))
    g.tube(pts, 0.036, 8, "MAT_SpCrimsonGlow", closed=True)
    formal_items._save_pbr_prop([("Space_Decoy_Pod", g, None)], _space_mats, "prop_space_decoy_pod", "诱饵补给舱", mode="center")


def build_prop_space_gravity_well() -> None:
    """Tri-emitter micro-singularity gravity beacon."""
    g = pk.PbrGeo(default_box_uv=1.2)
    # Dark event-horizon core + violet plasma halo
    g.sphere((0.0, 0.0, 0.0), 0.28, 0.28, 0.28, "MAT_SpDark", segs=14, rings=10)
    g.sphere((0.0, 0.0, 0.0), 0.34, 0.34, 0.34, "MAT_SpViolet", segs=12, rings=8)
    # Dual crossed accretion rings
    for tilt_deg, r_maj in ((18.0, 0.66), (-32.0, 0.84)):
        t = math.radians(tilt_deg)
        ct, st = math.cos(t), math.sin(t)
        pts = [(math.cos(2 * math.pi * i / 24) * r_maj, math.sin(2 * math.pi * i / 24) * r_maj * ct, math.sin(2 * math.pi * i / 24) * r_maj * st) for i in range(24)]
        g.tube(pts, 0.042, 8, "MAT_SpViolet" if r_maj < 0.75 else "MAT_SpCyan", closed=True)
    # 3 armored field emitter fins
    for k in range(3):
        a = 2.0 * math.pi * k / 3.0
        px, py = math.cos(a) * 0.56, math.sin(a) * 0.56
        g.beveled_box((px, py, 0.0), (0.09, 0.14, 0.28), "MAT_SpFrame", bevel=0.02, rot_z=a)
        g.sphere((px, py, 0.26), 0.06, 0.06, 0.06, "MAT_SpViolet", segs=8, rings=6)
    formal_items._save_pbr_prop([("Space_Gravity_Well", g, None)], _space_mats, "prop_space_gravity_well", "奇点引力陷阱", mode="center")


def build_prop_space_funnel() -> None:
    """Sleek angular Nu-Gundam style fin-funnel orbiting drone."""
    g = pk.PbrGeo(default_box_uv=1.2)
    g.beveled_box((0.0, 0.0, 0.0), (0.065, 0.28, 0.115), "MAT_SpWhite", bevel=0.015)
    g.beveled_box((0.0, 0.09, 0.09), (0.055, 0.16, 0.045), "MAT_SpRed", bevel=0.01)
    g.beveled_box((0.0, 0.18, 0.0), (0.058, 0.06, 0.095), "MAT_SpYellow", bevel=0.01)
    # Forward split beam-emitter prongs
    for sx in (-0.042, 0.042):
        g.beveled_box((sx, -0.34, 0.0), (0.018, 0.14, 0.036), "MAT_SpFrame", bevel=0.004)
    g.sphere((0.0, -0.30, 0.0), 0.034, 0.042, 0.034, "MAT_SpCyan", segs=8, rings=6)
    g.sphere((0.0, 0.29, 0.0), 0.028, 0.055, 0.028, "MAT_SpAmber", segs=8, rings=6)
    formal_items._save_pbr_prop([("Space_Funnel", g, None)], _space_mats, "prop_space_funnel", "浮游炮", mode="center")


def build_prop_space_bounce_pad() -> None:
    """Magnetic catapult launch pad replacing the yellow spring trampoline."""
    g = pk.PbrGeo(default_box_uv=0.8)
    g.beveled_box((0.0, 0.0, 0.07), (1.35, 1.35, 0.07), "MAT_SpDark", bevel=0.06)
    g.beveled_box((0.0, 0.0, 0.15), (1.18, 1.18, 0.04), "MAT_SpFrame", bevel=0.04)
    # Corner armored stabilizer pads
    for sx in (-1.0, 1.0):
        for sy in (-1.0, 1.0):
            g.beveled_box((sx * 1.15, sy * 1.15, 0.19), (0.24, 0.24, 0.08), "MAT_SpWhite", bevel=0.03)
    # Glowing cyan magnetic levitation rings + amber chevron arrows
    pts = [(math.cos(2 * math.pi * i / 24) * 0.92, math.sin(2 * math.pi * i / 24) * 0.92, 0.22) for i in range(24)]
    g.tube(pts, 0.065, 8, "MAT_SpCyan", closed=True)
    pts2 = [(math.cos(2 * math.pi * i / 20) * 0.52, math.sin(2 * math.pi * i / 20) * 0.52, 0.24) for i in range(20)]
    g.tube(pts2, 0.055, 8, "MAT_SpAmber", closed=True)
    g.revolve_z([(0.0, 0.18), (0.34, 0.18), (0.34, 0.23), (0.0, 0.23)], 16, "MAT_SpCyan")
    formal_items._save_pbr_prop([("Space_Bounce_Pad", g, None)], _space_mats, "prop_space_bounce_pad", "磁力弹射台", mode="bottom")


def build_prop_space_barrier() -> None:
    """Twin armored laser gate pylons + rising crimson ``Barrier_Bar``."""
    base = pk.PbrGeo(default_box_uv=0.8)
    for sx in (-1.0, 1.0):
        px = sx * 2.05
        base.beveled_box((px, 0.0, 0.14), (0.32, 0.36, 0.14), "MAT_SpDark", bevel=0.04)
        base.beveled_box((px, 0.0, 0.72), (0.20, 0.22, 0.56), "MAT_SpWhite", bevel=0.04)
        base.beveled_box((px, 0.0, 1.32), (0.26, 0.26, 0.10), "MAT_SpFrame", bevel=0.03)
        base.sphere((px, 0.0, 1.48), 0.11, 0.11, 0.11, "MAT_SpAmber", segs=10, rings=6)

    bar = pk.PbrGeo(default_box_uv=0.8)
    bar.beveled_box((0.0, 0.0, 0.62), (1.88, 0.06, 0.10), "MAT_SpCrimsonGlow", bevel=0.02)
    bar.beveled_box((0.0, 0.0, 0.96), (1.88, 0.06, 0.10), "MAT_SpCrimsonGlow", bevel=0.02)
    bar.beveled_box((0.0, 0.0, 0.79), (1.85, 0.04, 0.22), "MAT_SpDark", bevel=0.01)
    for kx in (-1.2, -0.4, 0.4, 1.2):
        bar.beveled_box((kx, 0.0, 0.79), (0.14, 0.075, 0.22), "MAT_SpYellow", bevel=0.01)

    formal_items._save_pbr_prop(
        [("Barrier_Base", base, None), ("Barrier_Bar", bar, None)],
        _space_mats,
        "prop_space_barrier",
        "激光能量闸门",
        mode="bottom",
    )


def build_prop_space_pendulum() -> None:
    """Dark titanium reactor gantry + swinging plasma core ``Pendulum_Arm``."""
    frame = pk.PbrGeo(default_box_uv=0.6)
    span_x = 4.6
    top_z = 5.4
    for sx in (-1.0, 1.0):
        px = sx * span_x
        frame.beveled_box((px, 0.0, 0.35), (0.58, 0.68, 0.35), "MAT_SpDark", bevel=0.08)
        frame.beveled_box((px, 0.0, 2.85), (0.36, 0.44, 2.35), "MAT_SpWhite", bevel=0.08)
        frame.beveled_box((px, 0.0, top_z), (0.48, 0.56, 0.38), "MAT_SpFrame", bevel=0.08)
        frame.sphere((px, 0.0, top_z + 0.52), 0.22, 0.22, 0.22, "MAT_SpCyan", segs=10, rings=6)
    frame.beveled_box((0.0, 0.0, top_z), (span_x, 0.36, 0.32), "MAT_SpDark", bevel=0.08)
    frame.beveled_box((0.0, 0.0, top_z + 0.28), (span_x - 0.6, 0.22, 0.10), "MAT_SpCyan", bevel=0.03)
    frame.sphere((0.0, 0.0, top_z), 0.52, 0.50, 0.50, "MAT_SpFrame", segs=14, rings=10)

    arm = pk.PbrGeo(default_box_uv=0.8)
    arm_len = 3.95
    _cyl_axis(arm, (0.0, 0.0, top_z), (0.0, 0.0, top_z - arm_len + 0.65), 0.15, 0.13, 12, "MAT_SpFrame")
    for cz in (top_z - 1.1, top_z - 2.1):
        arm.beveled_box((0.0, 0.0, cz), (0.24, 0.24, 0.18), "MAT_SpYellow", bevel=0.04)
    drum_z = top_z - arm_len
    arm.beveled_box((0.0, 0.0, drum_z), (0.86, 0.48, 0.64), "MAT_SpDark", bevel=0.12)
    arm.beveled_box((0.0, 0.0, drum_z), (0.64, 0.56, 0.42), "MAT_SpCrimsonGlow", bevel=0.08)
    arm.beveled_box((0.0, 0.0, drum_z - 0.62), (0.38, 0.26, 0.16), "MAT_SpAmber", bevel=0.05)

    formal_items._save_pbr_prop(
        [("Pendulum_Frame", frame, None), ("Pendulum_Arm", arm, (0.0, 0.0, top_z))],
        _space_mats,
        "prop_space_pendulum",
        "反应堆摆锤闸门",
        mode="bottom",
    )


def build_prop_space_cryo_deck() -> None:
    """Unit-scaled 1m x 1m beveled frosted cryogenic deck plate."""
    g = pk.PbrGeo(default_box_uv=0.5)
    g.beveled_box((0.0, 0.0, 0.015), (0.50, 0.50, 0.015), "MAT_SpCryo", bevel=0.012)
    g.beveled_box((0.0, 0.0, 0.008), (0.50, 0.50, 0.006), "MAT_SpCyan", bevel=0.004)
    formal_items._save_pbr_prop([("Space_Cryo_Deck", g, None)], _space_mats, "prop_space_cryo_deck", "低温冷冻甲板", mode="bottom")


def main() -> None:
    build_prop_mecha_bazooka()
    build_prop_space_item_pod()
    build_prop_space_mine()
    build_prop_space_decoy_pod()
    build_prop_space_gravity_well()
    build_prop_space_funnel()
    build_prop_space_bounce_pad()
    build_prop_space_barrier()
    build_prop_space_pendulum()
    build_prop_space_cryo_deck()
    print("[formal_space_props] built 10 space/mecha props")


if __name__ == "__main__":
    main()
