#!/usr/bin/env python3
"""Formal track-side decorations (existing set + seaside / neon-city additions)."""

from __future__ import annotations

import math
import sys
from pathlib import Path

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

import bpy  # noqa: E402
from mathutils import Matrix, Vector  # noqa: E402

import create_graybox_samples as gray  # noqa: E402
import generate_palette as gp  # noqa: E402
from formal_props import (  # noqa: E402
    PALETTE_UV,
    PROPS_DIR,
    MeshBuilder,
    add_cone_z,
    add_gable_roof,
    add_prism_axis,
    add_ring,
    make_emissive_material,
    normalize_prop,
    save_prop,
    save_prop_geo,
)
from lowpoly import Geo  # noqa: E402

def build_tree_palm() -> None:
    b = MeshBuilder()
    # gently leaning trunk made of 4 tapered 6-gon segments
    seg_h = 0.68
    r_base, r_top = 0.18, 0.095
    lean_x, lean_y = 0.0, 0.025
    prev_x, prev_y = 0.0, 0.0
    for i in range(4):
        t0, t1 = i / 4, (i + 1) / 4
        x0, y0 = lean_x * (t0 ** 1.7) * 4, lean_y * (t0 ** 1.7) * 4
        x1, y1 = lean_x * (t1 ** 1.7) * 4, lean_y * (t1 ** 1.7) * 4
        # use prism axis approximated vertical; small lean ignored for simplicity? build frustum and offset verts
        start = len(b.verts)
        b.add_frustum_z((0, 0), 0.0, seg_h, r_base + (r_top - r_base) * t0, r_base + (r_top - r_base) * t1, 6, "MAT_Palette", "wood_brown")
        dx, dy, dz = x1 - x0, y1 - y0, i * seg_h
        for j in range(start, len(b.verts)):
            x, y, z = b.verts[j]
            b.verts[j] = (x + x1, y + y1, z + dz)
    top_x, top_y, top_z = lean_x * 4, lean_y * 4, 4 * seg_h
    # 7 curved frond shells (double-sided solid leaf strip) around the top
    for k in range(7):
        ang = 2 * math.pi * k / 7 + 0.25
        dx, dzside = math.cos(ang), math.sin(ang)
        side = Vector((-math.sin(ang), math.cos(ang), 0.0))
        p0 = Vector((top_x, top_y, top_z))
        # 3 stations along the frond with a droop and serrated width profile
        stations = [
            (0.05, 0.0, 0.10),
            (0.55, 0.04, 0.26),
            (1.15, -0.18, 0.20),
            (1.60, -0.52, 0.04),
        ]
        for s0, s1 in zip(stations, stations[1:]):
            def make_ridge(d, dz, w):
                c = p0 + Vector((dx * d, dzside * d, dz))
                left = c + side * w
                right = c - side * w
                up = Vector((0, 0, 0.035 if w > 0.08 else 0.012))
                return left, right, left - up, right - up
            l0, r0, l0b, r0b = make_ridge(*s0)
            l1, r1, l1b, r1b = make_ridge(*s1)
            uv = PALETTE_UV["grass_dark"] if k % 2 == 0 else PALETTE_UV["grass_light"]
            # top and bottom quads (closed thin shell)
            b.add_face([b.vert(l0), b.vert(r0), b.vert(r1), b.vert(l1)], "MAT_Palette", uv)
            b.add_face([b.vert(l0b), b.vert(l1b), b.vert(r1b), b.vert(r0b)], "MAT_Palette", uv)
            # edges
            b.add_face([b.vert(l0), b.vert(l1), b.vert(l1b), b.vert(l0b)], "MAT_Palette", uv)
            b.add_face([b.vert(r0), b.vert(r0b), b.vert(r1b), b.vert(r1)], "MAT_Palette", uv)
    # coconuts cluster
    for ang in (0.2, 2.3, 4.4):
        b.add_prism((top_x + math.cos(ang) * 0.13, top_y + math.sin(ang) * 0.13, top_z - 0.05), (0, 0, 1), 0.085, 0.10, 6, "MAT_Palette", "wood_dark")
    save_prop(b, "tree_palm", "棕榈树", "bottom")


def build_tree_pine() -> None:
    b = MeshBuilder()
    b.add_frustum_z((0, 0), 0.0, 1.35, 0.14, 0.10, 6, "MAT_Palette", "wood_brown")
    # 3 stacked pine tiers
    tiers = [(1.0, 2.1, 0.95, 0.38), (1.85, 2.95, 0.78, 0.28), (2.65, 3.75, 0.56, 0.12)]
    for idx, (z0, z1, r0, r1) in enumerate(tiers):
        col = "grass_dark" if idx % 2 == 0 else "grass_light"
        b.add_frustum_z((0, 0), z0, z1, r0, r1, 8, "MAT_Palette", col)
    b.add_frustum_z((0, 0), 3.75, 4.0, 0.10, 0.015, 6, "MAT_Palette", "grass_light")
    save_prop(b, "tree_pine", "松树", "bottom")


def build_lamp_post() -> None:
    b = MeshBuilder()
    # base plate + fluted pole + curved arm + lantern with warm glow panel
    b.add_box((0, 0, 0.06), (0.16, 0.16, 0.06), "MAT_Palette", "metal_dark_steel")
    b.add_prism((0, 0, 1.65), (0, 0, 1), 0.065, 3.10, 8, "MAT_Palette", "metal_dark_steel")
    b.add_prism((0, 0, 3.2), (0, 0, 1), 0.09, 0.12, 8, "MAT_Palette", "metal_steel")
    b.add_bar((0.0, 0.0, 3.2), (0.0, -0.22, 3.48), 0.05, "MAT_Palette", "metal_dark_steel")
    b.add_bar((0.0, -0.22, 3.48), (0.0, -0.55, 3.48), 0.045, "MAT_Palette", "metal_dark_steel")
    b.add_box((0.0, -0.60, 3.44), (0.13, 0.20, 0.05), "MAT_Palette", "metal_dark_steel")
    b.add_box((0.0, -0.60, 3.36), (0.10, 0.16, 0.075), "MAT_Palette", "neon_yellow")
    b.add_box((0.0, -0.60, 3.27), (0.12, 0.18, 0.025), "MAT_Palette", "metal_dark_steel")
    save_prop(b, "lamp_post", "海滨路灯", "bottom")


def build_beach_umbrella() -> None:
    b = MeshBuilder()
    # pole + striped canopy cone shell + ground base
    b.add_prism((0, 0, 1.15), (0, 0, 1), 0.045, 2.30, 6, "MAT_Palette", "wood_brown")
    b.add_box((0, 0, 0.045), (0.22, 0.22, 0.045), "MAT_Palette", "sand")
    segs = 10
    apex_top = Vector((0, 0, 2.62))
    apex_bot = Vector((0, 0, 2.57))
    ring_top, ring_bot = [], []
    for k in range(segs):
        ang = 2 * math.pi * k / segs
        # slight scalloped rim
        r = 1.18
        z = 1.94 + (0.05 if k % 2 == 0 else -0.03)
        ring_top.append(Vector((r * math.cos(ang), r * math.sin(ang), z)))
        ring_bot.append(Vector((r * math.cos(ang), r * math.sin(ang), z - 0.035)))
    for k in range(segs):
        j = (k + 1) % segs
        uv = PALETTE_UV["roof_coral"] if k % 2 == 0 else PALETTE_UV["sail_white"]
        b.add_face([b.vert(apex_top), b.vert(ring_top[k]), b.vert(ring_top[j])], "MAT_Palette", uv)
        b.add_face([b.vert(apex_bot), b.vert(ring_bot[j]), b.vert(ring_bot[k])], "MAT_Palette", PALETTE_UV["ocean_foam"])
        # tiny rim edge
        b.add_face([b.vert(ring_top[k]), b.vert(ring_bot[k]), b.vert(ring_bot[j]), b.vert(ring_top[j])], "MAT_Palette", PALETTE_UV["ocean_foam"])
    b.add_prism((0, 0, 2.64), (0, 0, 1), 0.04, 0.05, 6, "MAT_Palette", "team_sun_yellow")
    # towel beside pole (small flat mat) keeps XY centering manageable via normalize
    save_prop(b, "beach_umbrella", "沙滩遮阳伞", "bottom")


def build_spectator_stand() -> None:
    b = MeshBuilder()
    # 3-tier bleacher + back wall + canopy + flags + low-poly crowd blocks
    width_half = 1.65
    for tier in range(3):
        z = 0.25 + tier * 0.32
        y = 0.15 + tier * 0.48
        b.add_box((0, y, z * 0.5), (width_half, 0.22, z * 0.5), "MAT_Palette", "asphalt_light")
        b.add_box((0, y - 0.10, z + 0.03), (width_half, 0.12, 0.045), "MAT_Palette", "team_sky" if tier % 2 == 0 else "roof_coral")
    # back wall
    b.add_box((0, 1.25, 0.85), (width_half, 0.10, 0.85), "MAT_Palette", "building_mid")
    # canopy posts + roof
    for sx in (-1, 1):
        for sy in (0.05, 1.25):
            b.add_prism((sx * (width_half - 0.10), sy, 1.85), (0, 0, 1), 0.045, 2.1, 6, "MAT_Palette", "metal_steel")
    b.add_box((0, 0.65, 2.95), (width_half + 0.12, 0.85, 0.065), "MAT_Palette", "team_ocean_blue")
    b.add_box((0, 0.65, 2.88), (width_half - 0.1, 0.75, 0.035), "MAT_Palette", "line_white")
    # crowd blocks (deterministic colors, sitting on steps)
    crowd_colors = ["team_red", "team_ocean_blue", "team_sun_yellow", "team_mint_green", "team_vivid_orange", "team_pink"]
    for row in range(3):
        for i, x in enumerate((-1.15, -0.45, 0.25, 0.95)):
            col = crowd_colors[(row * 4 + i) % len(crowd_colors)]
            y = 0.13 + row * 0.48
            z = 0.25 + row * 0.32
            b.add_box((x, y, z + 0.16), (0.13, 0.11, 0.16), "MAT_Palette", col)
            b.add_box((x, y, z + 0.36), (0.095, 0.095, 0.09), "MAT_Palette", "skin_light")
    # flags on roof corners
    for sx in (-1, 1):
        b.add_prism((sx * (width_half + 0.02), 0.65, 3.35), (0, 0, 1), 0.025, 0.8, 6, "MAT_Palette", "metal_steel")
        b.add_box((sx * (width_half + 0.02) + 0.16, 0.65, 3.55), (0.18, 0.02, 0.10), "MAT_Palette", "team_sun_yellow")
    save_prop(b, "spectator_stand", "观众看台", "bottom")


def build_neon_sign() -> None:
    b = MeshBuilder()
    # base + twin pole + angled billboard frame with emissive panels
    b.add_box((0, 0, 0.08), (0.40, 0.24, 0.08), "MAT_Palette", "metal_dark_steel")
    for sx in (-0.28, 0.28):
        b.add_prism((sx, 0, 1.75), (0, 0, 1), 0.07, 3.40, 6, "MAT_Palette", "metal_dark_steel")
    # billboard body (front/back faces in -Y/+Y)
    b.add_box((0, 0, 3.05), (0.92, 0.10, 0.62), "MAT_Palette", "building_dark")
    b.add_box((0, 0, 3.05), (0.78, 0.12, 0.48), "MAT_Emissive_Trim")
    # neon border bars
    b.add_box((0, 0, 3.64), (0.95, 0.12, 0.045), "MAT_Emissive_Trim")
    b.add_box((0, 0, 2.46), (0.95, 0.12, 0.045), "MAT_Emissive_Trim")
    # arrow chevrons on both faces using palette colors
    for sy in (-1, 1):
        b.add_box((0, sy * 0.135, 3.05), (0.50, 0.025, 0.09), "MAT_Palette", "neon_pink_glow")
        b.add_box((-0.28, sy * 0.135, 3.15), (0.10, 0.025, 0.22), "MAT_Palette", "neon_cyan_glow")
        b.add_box((0.28, sy * 0.135, 3.15), (0.10, 0.025, 0.22), "MAT_Palette", "neon_cyan_glow")
    # small base accent
    b.add_box((0, 0, 0.18), (0.34, 0.18, 0.025), "MAT_Emissive_Trim")
    save_prop(b, "neon_sign", "霓虹灯牌", "bottom", with_emissive=True)


# ---------------------------------------------------------------------------
# Placeholder builders for the seaside / neon-city additions (to be detailed)
# ---------------------------------------------------------------------------


def build_sailboat() -> None:
    g = Geo()
    g.tube([(0, -1.2, 0.25), (0, 0, 0.1), (0, 1.2, 0.25)], [(0.2, 0.25), (0.5, 0.3), (0.3, 0.25)], segments=8, color="roof_coral", up_hint=(1, 0, 0))
    g.tube([(0, 0.1, 0.3), (0, 0.1, 2.2)], 0.04, segments=6, color="wood_brown")
    g.box((0, 0.1, 1.3), (0.02, 0.55, 0.8), "MAT_Palette", "line_white")
    save_prop_geo([("sailboat", g, None)], "sailboat", "帆船")


def build_rock() -> None:
    g = Geo()
    g.ellipsoid((0, 0, 0.45), (0.9, 0.7, 0.6), 8, 5, "MAT_Palette", "shadow_slate")
    g.ellipsoid((0.6, 0.3, 0.25), (0.45, 0.4, 0.35), 7, 4, "MAT_Palette", "building_mid")
    save_prop_geo([("rock", g, None)], "rock", "礁石")


def build_lifeguard_tower() -> None:
    g = Geo()
    for sx in (-0.6, 0.6):
        for sy in (-0.6, 0.6):
            g.bar((sx, sy, 0), (sx, sy, 2.0), 0.06, "MAT_Palette", "wood_brown")
    g.box((0, 0, 2.1), (0.9, 0.9, 0.08), "MAT_Palette", "wood_brown")
    g.box((0, 0, 2.7), (0.7, 0.7, 0.5), "MAT_Palette", "line_white")
    g.tube([(0, 0, 3.2), (0, 0, 3.8)], 0.06, segments=6, material="MAT_Palette", color="wood_brown")
    g.box((0, 0, 3.8), (0.9, 0.9, 0.05), "MAT_Palette", "roof_coral")
    save_prop_geo([("lifeguard_tower", g, None)], "lifeguard_tower", "救生塔")


def build_cloud() -> None:
    g = Geo()
    g.ellipsoid((0, 0, 0.9), (1.6, 1.0, 0.7), 10, 6, "MAT_Palette", "line_white")
    g.ellipsoid((1.1, 0.2, 0.7), (1.0, 0.8, 0.55), 8, 5, "MAT_Palette", "line_white")
    g.ellipsoid((-1.1, -0.1, 0.65), (0.9, 0.7, 0.5), 8, 5, "MAT_Palette", "line_white")
    save_prop_geo([("cloud", g, None)], "cloud", "云朵", mode="center")


def build_car() -> None:
    g = Geo()
    g.box((0, 0, 0.55), (0.9, 2.0, 0.3), "MAT_Palette", "team_cyan")
    g.box((0, 0.2, 1.05), (0.8, 1.0, 0.25), "MAT_Palette", "building_dark")
    for sx in (-0.9, 0.9):
        for sy in (-1.2, 1.2):
            g.disc((sx, sy, 0.32), (1, 0, 0), 0.32, 0.2, 10, "MAT_Palette", "rubber_black")
    save_prop_geo([("car", g, None)], "car", "汽车")


def build_pedestrian() -> None:
    body = Geo()
    body.tube([(0, 0, 0.0), (0, 0, 0.8)], [0.16, 0.2], segments=8, color="asphalt_dark")
    body.tube([(0, 0, 0.8), (0, 0, 1.35)], [0.22, 0.2], segments=8, material="MAT_Palette", color="team_sky")
    body.ellipsoid((0, 0, 1.55), (0.16, 0.16, 0.18), 8, 5, "MAT_Palette", "skin_light")
    body.tube([(-0.22, 0, 1.3), (-0.3, 0, 0.85)], 0.06, segments=6, color="skin_light")
    arm = Geo()
    arm.tube([(0, 0, 0), (0.1, 0, 0.55)], 0.06, segments=6, color="skin_light")
    save_prop_geo([("pedestrian", body, None), ("Arm", arm, Vector((0.22, 0.0, 1.3)))], "pedestrian", "行人")


def build_bus_stop() -> None:
    g = Geo()
    g.box((0, 0, 1.3), (1.6, 0.06, 1.3), "MAT_Palette", "building_dark")
    g.box((0, 0.5, 2.65), (1.8, 0.8, 0.06), "MAT_Palette", "metal_dark_steel")
    for sx in (-1.6, 1.6):
        g.bar((sx, -0.5, 0), (sx, -0.5, 2.6), 0.05, "MAT_Palette", "metal_steel")
    g.box((0, 0.4, 0.45), (1.3, 0.2, 0.05), "MAT_Palette", "team_sun_yellow")
    save_prop_geo([("bus_stop", g, None)], "bus_stop", "公交站")


def build_billboard() -> None:
    g = Geo()
    for sx in (-1.2, 1.2):
        g.bar((sx, 0, 0), (sx, 0, 3.0), 0.08, "MAT_Palette", "metal_dark_steel")
    g.box((0, 0, 4.0), (2.2, 0.12, 1.1), "MAT_Palette", "night_asphalt")
    g.box((0, -0.13, 4.0), (2.0, 0.02, 0.9), "MAT_Emissive_Trim", None)
    save_prop_geo([("billboard", g, None)], "billboard", "广告塔", emissive=True)


DECOR_BUILDERS = [
    ("tree_palm", build_tree_palm),
    ("tree_pine", build_tree_pine),
    ("lamp_post", build_lamp_post),
    ("beach_umbrella", build_beach_umbrella),
    ("spectator_stand", build_spectator_stand),
    ("neon_sign", build_neon_sign),
    ("sailboat", build_sailboat),
    ("rock", build_rock),
    ("lifeguard_tower", build_lifeguard_tower),
    ("cloud", build_cloud),
    ("car", build_car),
    ("pedestrian", build_pedestrian),
    ("bus_stop", build_bus_stop),
    ("billboard", build_billboard),
]
