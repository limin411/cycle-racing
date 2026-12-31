#!/usr/bin/env python3
"""Formal gameplay items and party hats (remodeled with the ``Geo`` toolkit)."""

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

def build_item_box() -> None:
    b = MeshBuilder()
    c = "team_sun_yellow"
    # symmetric floating crate: main cube + darker corner caps + straps + face emblems
    b.add_box((0, 0, 0), (0.34, 0.34, 0.34), "MAT_Palette", c)
    b.add_box((0, 0, 0), (0.365, 0.07, 0.365), "MAT_Palette", "team_red")
    b.add_box((0, 0, 0), (0.07, 0.365, 0.365), "MAT_Palette", "team_red")
    for sx in (-1, 1):
        b.add_box((sx * 0.342, 0, 0), (0.012, 0.16, 0.16), "MAT_Palette", "line_white")
        b.add_box((0, sx * 0.342, 0), (0.16, 0.012, 0.16), "MAT_Palette", "line_white")
    # question-mark style badge on top/front faces (still inside original cube bounds)
    b.add_box((0, 0, 0.342), (0.035, 0.14, 0.012), "MAT_Palette", "team_neon_purple")
    b.add_box((0, 0.15, 0.342), (0.035, 0.035, 0.012), "MAT_Palette", "team_neon_purple")
    b.add_box((0, -0.15, 0.342), (0.035, 0.035, 0.012), "MAT_Palette", "team_neon_purple")
    # small glowing corner studs
    for sx in (-1, 1):
        for sy in (-1, 1):
            for sz in (-1, 1):
                b.add_box((sx * 0.31, sy * 0.31, sz * 0.31), (0.045, 0.045, 0.045), "MAT_Palette", "team_cyan")
    save_prop(b, "item_box", "派对道具箱", "center")


def build_item_banana() -> None:
    b = MeshBuilder()
    # curved low-poly banana: 7 stations along a raised arc, 4-sided loft
    n = 7
    rings = []
    for i in range(n):
        u = i / (n - 1)
        ang = math.radians(198.0 + 144.0 * u)
        rad = 1.0 + 0.18 * math.sin(math.pi * u)
        cx = 0.42 * rad * math.cos(ang)
        cy = 0.42 * rad * math.sin(ang)
        # profile tapers to the tips
        prof = math.sin(math.pi * u) ** 0.55
        width = 0.035 + 0.12 * prof
        thick = 0.035 + 0.11 * prof
        # local tangent/right frame in XY
        tx, ty = -math.sin(ang), math.cos(ang)
        # radial direction from arc center is roughly (cos, sin), but bend around center
        nx, ny = math.cos(ang), math.sin(ang)
        ring = []
        for k in range(4):
            # diamond cross section in (radial, Z): 4 verts
            if k == 0:
                r_off, z = width, 0.0
            elif k == 1:
                r_off, z = 0.0, thick
            elif k == 2:
                r_off, z = -width, 0.0
            else:
                r_off, z = 0.0, -thick * 0.45
            ring.append(b.vert((cx + nx * r_off, cy + ny * r_off, z + 0.26)))
        rings.append(ring)
    uvs = PALETTE_UV["team_sun_yellow"]
    uv_dark = PALETTE_UV["wood_dark"]
    for i in range(n - 1):
        a, c = rings[i], rings[i + 1]
        for k in range(4):
            j = (k + 1) % 4
            uv = uv_dark if (i == 0 or i == n - 2) and k in (0, 2) else uvs
            b.add_face([a[k], a[j], c[j], c[k]], "MAT_Palette", uv)
    b.add_face([rings[0][3], rings[0][2], rings[0][1], rings[0][0]], "MAT_Palette", uv_dark)
    b.add_face([rings[-1][0], rings[-1][1], rings[-1][2], rings[-1][3]], "MAT_Palette", uv_dark)
    # brown stem tip
    b.add_box((0.0, 0.0, 0.22), (0.035, 0.035, 0.05), "MAT_Palette", "wood_dark")
    save_prop(b, "item_banana", "香蕉皮", "bottom")


def build_item_cone() -> None:
    b = MeshBuilder()
    b.add_box((0, 0, 0.035), (0.21, 0.21, 0.035), "MAT_Palette", "rubber_black")
    b.add_box((0, 0, 0.075), (0.18, 0.18, 0.025), "MAT_Palette", "team_vivid_orange")
    b.add_frustum_z((0, 0), 0.08, 0.62, 0.16, 0.035, 12, "MAT_Palette", "team_vivid_orange")
    b.add_frustum_z((0, 0), 0.29, 0.40, 0.116, 0.088, 12, "MAT_Palette", "line_white", cap_bottom=False, cap_top=False)
    b.add_frustum_z((0, 0), 0.62, 0.68, 0.04, 0.028, 8, "MAT_Palette", "team_sun_yellow")
    save_prop(b, "item_cone", "路障雪糕筒", "bottom")


def build_hat_crown() -> None:
    b = MeshBuilder()
    segs = 8
    r_out, r_in = 0.135, 0.108
    z0, z1 = 0.0, 0.10
    for i in range(segs):
        a0 = 2 * math.pi * i / segs
        a1 = 2 * math.pi * (i + 1) / segs
        def p(r, a, z):
            return b.vert((r * math.cos(a), r * math.sin(a), z))
        ob0, ob1, ot0, ot1 = p(r_out, a0, z0), p(r_out, a1, z0), p(r_out, a0, z1), p(r_out, a1, z1)
        ib0, ib1, it0, it1 = p(r_in, a0, z0), p(r_in, a1, z0), p(r_in, a0, z1), p(r_in, a1, z1)
        gold = PALETTE_UV["team_gold"]
        b.add_face([ob0, ob1, ot1, ot0], "MAT_Palette", gold)
        b.add_face([ib1, ib0, it0, it1], "MAT_Palette", gold)
        b.add_face([ot0, ot1, it1, it0], "MAT_Palette", gold)
        b.add_face([ob1, ob0, ib0, ib1], "MAT_Palette", gold)
    # crown spikes
    for k in range(6):
        ang = 2 * math.pi * k / 6
        ca, sa = math.cos(ang), math.sin(ang)
        rc = (r_out + r_in) * 0.5
        base = Vector((ca * rc, sa * rc, z1))
        apex = Vector((ca * rc, sa * rc, z1 + 0.17))
        sx, sy = -sa, ca
        hw = 0.03
        corners = [
            base + Vector((ca, sa, 0)) * hw + Vector((sx, sy, 0)) * hw,
            base + Vector((ca, sa, 0)) * hw - Vector((sx, sy, 0)) * hw,
            base - Vector((ca, sa, 0)) * hw - Vector((sx, sy, 0)) * hw,
            base - Vector((ca, sa, 0)) * hw + Vector((sx, sy, 0)) * hw,
        ]
        gold = PALETTE_UV["team_gold"]
        for ci in range(4):
            b.add_face([b.vert(corners[ci]), b.vert(corners[(ci + 1) % 4]), b.vert(apex)], "MAT_Palette", gold)
    # gems
    for ang in (0.0, 2 * math.pi / 3, 4 * math.pi / 3):
        b.add_box((math.cos(ang) * (r_out + 0.01), math.sin(ang) * (r_out + 0.01), 0.045), (0.025, 0.018, 0.025), "MAT_Palette", "team_red")
    save_prop(b, "hat_crown", "派对皇冠", "bottom")


def build_hat_cap() -> None:
    b = MeshBuilder()
    # 3-tier dome + rounded visor pointing -Y
    b.add_frustum_z((0, 0), 0.0, 0.07, 0.145, 0.150, 10, "MAT_Palette", "team_red")
    b.add_frustum_z((0, 0), 0.07, 0.145, 0.150, 0.115, 10, "MAT_Palette", "team_red")
    b.add_frustum_z((0, 0), 0.145, 0.18, 0.115, 0.055, 10, "MAT_Palette", "team_red")
    # top button
    b.add_prism((0, 0, 0.19), (0, 0, 1), 0.026, 0.025, 8, "MAT_Palette", "team_sun_yellow")
    # visor: wedge at front (-Y)
    y0, y1 = -0.13, -0.34
    z0, z1 = 0.015, 0.035
    hw0, hw1 = 0.135, 0.09
    p = [
        Vector((-hw0, y0, z0)), Vector((hw0, y0, z0)), Vector((hw1, y1, z0 - 0.015)), Vector((-hw1, y1, z0 - 0.015)),
        Vector((-hw0, y0, z1)), Vector((hw0, y0, z1)), Vector((hw1, y1, z1 - 0.015)), Vector((-hw1, y1, z1 - 0.015)),
    ]
    uv = PALETTE_UV["team_sun_yellow"]
    for face in ([0, 1, 2, 3], [7, 6, 5, 4], [0, 4, 5, 1], [1, 5, 6, 2], [2, 6, 7, 3], [3, 7, 4, 0]):
        b.add_face([b.vert(p[i]) for i in face], "MAT_Palette", uv)
    # stripe around base
    b.add_frustum_z((0, 0), 0.045, 0.075, 0.149, 0.151, 10, "MAT_Palette", "line_white", cap_bottom=False, cap_top=False)
    save_prop(b, "hat_cap", "鸭舌帽", "bottom")


def build_hat_helmet() -> None:
    b = MeshBuilder()
    # low-poly aero shell: main tapered shell + rear tail + vents + straps
    b.add_frustum_z((0, 0), 0.0, 0.10, 0.135, 0.145, 10, "MAT_Palette", "team_cyan")
    b.add_frustum_z((0, 0), 0.10, 0.19, 0.145, 0.095, 10, "MAT_Palette", "team_cyan")
    b.add_frustum_z((0, 0), 0.19, 0.225, 0.095, 0.035, 8, "MAT_Palette", "team_ocean_blue")
    # elongated front/rear tail
    b.add_box((0, -0.08, 0.11), (0.09, 0.12, 0.055), "MAT_Palette", "team_cyan")
    b.add_box((0, 0.095, 0.11), (0.075, 0.075, 0.045), "MAT_Palette", "team_ocean_blue")
    # white center stripe
    b.add_box((0, -0.005, 0.202), (0.035, 0.125, 0.016), "MAT_Palette", "line_white")
    # vents: dark slots on top sides
    for sx in (-1, 1):
        for yy in (-0.045, 0.04):
            b.add_box((sx * 0.075, yy, 0.17), (0.022, 0.05, 0.018), "MAT_Palette", "rubber_black")
    # chin straps
    for sx in (-1, 1):
        b.add_bar((sx * 0.115, -0.06, 0.055), (sx * 0.10, -0.09, 0.005), 0.012, "MAT_Palette", "rubber_black")
    save_prop(b, "hat_helmet", "骑行头盔", "bottom")


def build_hat_bunny() -> None:
    b = MeshBuilder()
    # headband ring
    segs = 10
    r_out, r_in, z0, z1 = 0.135, 0.115, 0.0, 0.055
    for i in range(segs):
        a0, a1 = 2 * math.pi * i / segs, 2 * math.pi * (i + 1) / segs
        def v(r, a, z):
            return b.vert((r * math.cos(a), r * math.sin(a), z))
        ob0, ob1, ot0, ot1 = v(r_out, a0, z0), v(r_out, a1, z0), v(r_out, a0, z1), v(r_out, a1, z1)
        ib0, ib1, it0, it1 = v(r_in, a0, z0), v(r_in, a1, z0), v(r_in, a0, z1), v(r_in, a1, z1)
        pink = PALETTE_UV["team_pink"]
        b.add_face([ob0, ob1, ot1, ot0], "MAT_Palette", pink)
        b.add_face([ib1, ib0, it0, it1], "MAT_Palette", pink)
        b.add_face([ot0, ot1, it1, it0], "MAT_Palette", pink)
        b.add_face([ob1, ob0, ib0, ib1], "MAT_Palette", pink)
    # two tall ears
    for sx in (-1, 1):
        base_x = sx * 0.075
        ear = MeshBuilder()
        ear.add_frustum_z((0, 0), 0.0, 0.14, 0.042, 0.036, 6, "MAT_Palette", "line_white")
        ear.add_frustum_z((0, 0), 0.14, 0.30, 0.036, 0.018, 6, "MAT_Palette", "line_white")
        inner_start = len(ear.verts)
        ear.add_frustum_z((0, 0), 0.01, 0.25, 0.020, 0.010, 6, "MAT_Palette", "team_pink")
        for vi in range(inner_start, len(ear.verts)):
            x, y, z = ear.verts[vi]
            ear.verts[vi] = (x, y - 0.035, z)
        base_index = len(b.verts)
        for (x, y, z) in ear.verts:
            b.verts.append((x + base_x, y + 0.01, z + 0.045))
        for face, mat, uv in zip(ear.faces, ear.face_material, ear.face_uv):
            b.add_face([base_index + i for i in face], mat, uv)
    save_prop(b, "hat_bunny", "兔耳发箍", "bottom")




ITEM_BUILDERS = [
    ("item_box", build_item_box),
    ("item_banana", build_item_banana),
    ("item_cone", build_item_cone),
    ("hat_crown", build_hat_crown),
    ("hat_cap", build_hat_cap),
    ("hat_helmet", build_hat_helmet),
    ("hat_bunny", build_hat_bunny),
]
