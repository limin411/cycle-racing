#!/usr/bin/env python3
"""Generate the shared palette textures with pure Python stdlib (struct + zlib).

Outputs (to ``blender/palettes/`` by default):

* ``palette_main.png`` — 256x256 RGBA, 16x16 grid of 16x16 px colour cells.
  Row 0 = neutral / base materials, Row 1 = saturated team & party colours,
  Row 2 = neon / emissive accents, Row 3 = Phase 3 seaside & neon-city theme
  accents, remaining cells = reserved dark filler.
* ``boost_pad_arrow.png`` — 256x256 RGBA glowing chevron arrows, vertically
  tileable (scrolling ``map.offset.y`` loops seamlessly).

This module is importable from plain ``python3`` (no ``bpy`` / ``mathutils``
required) and exposes ``PALETTE_COLORS`` plus ``palette_uv(col, row)`` so
asset-generation scripts can park UVs on exact cell centres.

UV convention: ``palette_uv`` returns Blender UV coordinates (origin bottom-left,
V grows upward).  PNG row 0 is the top row, so row ``r`` maps to
``V = 1 - (r + 0.5) / 16``.  The glTF exporter flips V back to top-left origin,
so the sampled colour matches the PNG cell either way.
"""

from __future__ import annotations

import argparse
import math
import struct
import zlib
from pathlib import Path

IMAGE_SIZE = 256
GRID_COLS = 16
GRID_ROWS = 16
CELL_SIZE = IMAGE_SIZE // GRID_COLS  # 16 px

DEFAULT_OUT_DIR = Path(__file__).resolve().parent.parent / "palettes"
PNG_SIGNATURE = b"\x89PNG\r\n\x1a\n"

# Reserved-cell filler (dark neutral, obviously unused).
FILLER_RGBA = (24, 24, 28, 255)

# (name, (r, g, b, a)) laid out col 0..15 for rows 0..2.
ROW_DEFINITIONS: list[list[tuple[str, tuple[int, int, int, int]]]] = [
    # ---- Row 0: neutrals & base materials ---------------------------------
    [
        ("asphalt_mid", (58, 62, 68, 255)),
        ("asphalt_light", (94, 100, 108, 255)),
        ("asphalt_dark", (38, 41, 46, 255)),
        ("shoulder_sand", (214, 184, 122, 255)),
        ("grass_light", (108, 190, 78, 255)),
        ("grass_dark", (64, 140, 56, 255)),
        ("sand", (232, 214, 160, 255)),
        ("line_white", (244, 244, 248, 255)),
        ("curb_red", (214, 58, 52, 255)),
        ("curb_white", (240, 240, 240, 255)),
        ("metal_steel", (168, 176, 188, 255)),
        ("metal_dark_steel", (84, 92, 104, 255)),
        ("rubber_black", (26, 27, 30, 255)),
        ("wood_brown", (150, 102, 62, 255)),
        ("wood_dark", (110, 72, 44, 255)),
        ("skin_light", (242, 198, 160, 255)),
    ],
    # ---- Row 1: saturated team & party colours ----------------------------
    [
        ("team_red", (230, 57, 70, 255)),
        ("team_ocean_blue", (36, 118, 214, 255)),
        ("team_sun_yellow", (250, 204, 60, 255)),
        ("team_mint_green", (64, 214, 160, 255)),
        ("team_vivid_orange", (250, 132, 48, 255)),
        ("team_neon_purple", (162, 70, 232, 255)),
        ("team_pink", (246, 96, 168, 255)),
        ("team_cyan", (44, 198, 222, 255)),
        ("team_lime", (170, 232, 64, 255)),
        ("team_cobalt", (64, 84, 220, 255)),
        ("team_coral", (255, 116, 102, 255)),
        ("team_teal", (32, 158, 156, 255)),
        ("team_magenta", (224, 64, 196, 255)),
        ("team_gold", (238, 176, 44, 255)),
        ("team_sky", (120, 188, 246, 255)),
        ("team_violet", (128, 96, 236, 255)),
    ],
    # ---- Row 2: neon & emissive accents -----------------------------------
    [
        ("neon_boost_cyan", (60, 240, 255, 255)),
        ("neon_warning_orange", (255, 148, 36, 255)),
        ("neon_magenta", (255, 64, 196, 255)),
        ("neon_green", (92, 255, 128, 255)),
        ("neon_red", (255, 64, 84, 255)),
        ("neon_blue", (72, 140, 255, 255)),
        ("neon_yellow", (255, 236, 96, 255)),
        ("neon_white", (236, 252, 255, 255)),
        ("emissive_trim_cyan", (0, 224, 255, 255)),
        ("emissive_trim_amber", (255, 190, 60, 255)),
        ("boost_pad_deep", (12, 88, 120, 255)),
        ("boost_pad_mid", (24, 156, 196, 255)),
        ("warning_stripe_black", (30, 30, 34, 255)),
        ("warning_stripe_yellow", (250, 212, 46, 255)),
        ("water_shallow", (96, 188, 224, 255)),
        ("water_deep", (36, 108, 168, 255)),
    ],
    # ---- Row 3: Phase 3 seaside & neon-city theme accents ------------------
    [
        ("ocean_foam", (214, 245, 250, 255)),
        ("roof_coral", (230, 104, 86, 255)),
        ("boardwalk_wood", (184, 136, 86, 255)),
        ("shadow_slate", (40, 48, 66, 255)),
        ("building_mid", (82, 94, 122, 255)),
        ("building_dark", (30, 36, 54, 255)),
        ("neon_pink_glow", (255, 86, 196, 255)),
        ("neon_cyan_glow", (66, 236, 255, 255)),
        ("neon_purple_glow", (164, 92, 255, 255)),
        ("neon_teal_glow", (42, 226, 186, 255)),
        ("bike_olive", (106, 124, 74, 255)),
        ("bike_rubber", (36, 38, 42, 255)),
        ("seaside_grass", (88, 178, 112, 255)),
        ("sail_white", (246, 244, 236, 255)),
        ("sunset_orange", (255, 154, 92, 255)),
        ("night_asphalt", (26, 30, 44, 255)),
    ],
]


def _build_grid() -> list[list[tuple[int, int, int, int]]]:
    grid = [[FILLER_RGBA for _ in range(GRID_COLS)] for _ in range(GRID_ROWS)]
    for row_idx, entries in enumerate(ROW_DEFINITIONS):
        if row_idx >= GRID_ROWS:
            break
        for col_idx, (_name, rgba) in enumerate(entries):
            if col_idx >= GRID_COLS:
                break
            grid[row_idx][col_idx] = rgba
    return grid


PALETTE_GRID: list[list[tuple[int, int, int, int]]] = _build_grid()

#: name -> (col, row) inside the 16x16 palette grid
PALETTE_COLORS: dict[str, tuple[int, int]] = {
    name: (col_idx, row_idx)
    for row_idx, entries in enumerate(ROW_DEFINITIONS)
    for col_idx, (name, _rgba) in enumerate(entries)
}

#: name -> RGBA tuple
PALETTE_RGBA: dict[str, tuple[int, int, int, int]] = {
    name: rgba for entries in ROW_DEFINITIONS for (name, rgba) in entries
}


def palette_uv(col: int, row: int) -> tuple[float, float]:
    """Return the Blender UV centre of grid cell ``(col, row)``.

    ``col`` runs left -> right (0..15), ``row`` runs top -> bottom of the PNG
    (0..15).  V is flipped because Blender UV space has its origin at the
    bottom-left while PNG row 0 is the top row.
    """
    if not isinstance(col, int) or not 0 <= col < GRID_COLS:
        raise ValueError(f"col must be an int in [0, {GRID_COLS - 1}], got {col!r}")
    if not isinstance(row, int) or not 0 <= row < GRID_ROWS:
        raise ValueError(f"row must be an int in [0, {GRID_ROWS - 1}], got {row!r}")
    u = (col + 0.5) / GRID_COLS
    v = 1.0 - (row + 0.5) / GRID_ROWS
    return (round(u, 6), round(v, 6))


#: name -> UV centre (Blender UV space)
PALETTE_UV: dict[str, tuple[float, float]] = {
    name: palette_uv(col, row) for name, (col, row) in PALETTE_COLORS.items()
}


# ---------------------------------------------------------------------------
# Minimal PNG encoder / header reader (stdlib only)
# ---------------------------------------------------------------------------


def _png_chunk(chunk_type: bytes, data: bytes) -> bytes:
    crc = zlib.crc32(chunk_type + data) & 0xFFFFFFFF
    return struct.pack(">I", len(data)) + chunk_type + data + struct.pack(">I", crc)


def encode_png(width: int, height: int, rows: list[bytes]) -> bytes:
    """Encode RGBA8 rows (each ``width * 4`` bytes) into an 8-bit RGBA PNG."""
    if len(rows) != height:
        raise ValueError(f"expected {height} rows, got {len(rows)}")
    expected_len = width * 4
    raw = bytearray()
    for row in rows:
        if len(row) != expected_len:
            raise ValueError(f"row has {len(row)} bytes, expected {expected_len}")
        raw.append(0)  # filter type 0 (None)
        raw.extend(row)
    ihdr = struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0)  # 8-bit RGBA
    return (
        PNG_SIGNATURE
        + _png_chunk(b"IHDR", ihdr)
        + _png_chunk(b"IDAT", zlib.compress(bytes(raw), 9))
        + _png_chunk(b"IEND", b"")
    )


def read_png_header(path: str | Path) -> dict:
    """Read back width/height/bit-depth/colour-type from a PNG header."""
    data = Path(path).read_bytes()
    if not data.startswith(PNG_SIGNATURE):
        raise ValueError(f"{path} is not a PNG file")
    if data[12:16] != b"IHDR":
        raise ValueError(f"{path} is missing the IHDR chunk")
    width, height, bit_depth, color_type = struct.unpack(">IIBB", data[16:26])
    return {
        "width": width,
        "height": height,
        "bitDepth": bit_depth,
        "colorType": color_type,  # 6 == RGBA
        "bytes": len(data),
    }


# ---------------------------------------------------------------------------
# Image builders
# ---------------------------------------------------------------------------


def create_palette_rows(size: int = IMAGE_SIZE) -> list[bytes]:
    """Build the 256x256 palette atlas rows from ``PALETTE_GRID``."""
    if size != IMAGE_SIZE:
        raise ValueError(f"palette atlas must be {IMAGE_SIZE}x{IMAGE_SIZE}, got {size}")
    rows: list[bytes] = []
    for row_idx in range(GRID_ROWS):
        cell_row = bytearray()
        for col_idx in range(GRID_COLS):
            r, g, b, a = PALETTE_GRID[row_idx][col_idx]
            cell_row.extend(bytes((r, g, b, a)) * CELL_SIZE)
        row_bytes = bytes(cell_row)
        for _ in range(CELL_SIZE):
            rows.append(row_bytes)
    return rows


def create_boost_arrow_rows(size: int = IMAGE_SIZE) -> list[bytes]:
    """Build a vertically tileable glowing chevron arrow texture (transparent bg)."""
    period = size // 2  # two chevrons per tile -> seamless scrolling loop
    center_x = (size - 1) / 2.0
    slope = 0.55
    edge_fade_px = 28.0
    ks = list(range(-period, size + period, period))
    rows: list[bytes] = []
    for y in range(size):
        row = bytearray()
        for x in range(size):
            ax = abs(x - center_x)
            best = 1e9
            for k in ks:
                cy = k + ax * slope
                dist = abs(y - cy)
                if dist < best:
                    best = dist
            core = math.exp(-((best / 3.5) ** 2))
            glow = math.exp(-((best / 15.0) ** 2))
            halo = math.exp(-((best / 32.0) ** 2))
            edge = min(x, size - 1 - x) / edge_fade_px
            fade = 1.0 if edge >= 1.0 else max(0.0, edge)
            fade *= fade
            alpha_f = max(core, glow * 0.80, halo * 0.30) * fade
            alpha = int(round(max(0.0, min(1.0, alpha_f)) * 255))
            if alpha <= 2:
                row.extend(b"\x00\x00\x00\x00")
                continue
            r = int(round(min(255.0, 70.0 + 185.0 * core)))
            g = int(round(min(255.0, 205.0 + 50.0 * core)))
            b = 255
            row.extend((r, g, b, alpha))
        rows.append(bytes(row))
    return rows


def generate(out_dir: str | Path | None = None) -> dict:
    """Write ``palette_main.png`` and ``boost_pad_arrow.png`` into ``out_dir``."""
    out = Path(out_dir) if out_dir is not None else DEFAULT_OUT_DIR
    out.mkdir(parents=True, exist_ok=True)

    palette_path = out / "palette_main.png"
    palette_path.write_bytes(encode_png(IMAGE_SIZE, IMAGE_SIZE, create_palette_rows()))

    arrow_path = out / "boost_pad_arrow.png"
    arrow_path.write_bytes(encode_png(IMAGE_SIZE, IMAGE_SIZE, create_boost_arrow_rows()))

    return {
        "outDir": str(out),
        "palette": {"path": str(palette_path), **read_png_header(palette_path)},
        "boostArrow": {"path": str(arrow_path), **read_png_header(arrow_path)},
        "paletteColorCount": len(PALETTE_COLORS),
    }


def generate_all(out_dir: str | Path | None = None) -> dict:
    """(Re)generate every palette texture; alias used by asset-build scripts."""
    return generate(out_dir)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument(
        "--out",
        default=str(DEFAULT_OUT_DIR),
        help="output directory (default: blender/palettes)",
    )
    args = parser.parse_args()
    info = generate(args.out)
    p = info["palette"]
    a = info["boostArrow"]
    print(
        f"[generate_palette] wrote {p['path']} "
        f"({p['width']}x{p['height']} RGBA, {p['bytes']} bytes)"
    )
    print(
        f"[generate_palette] wrote {a['path']} "
        f"({a['width']}x{a['height']} RGBA, {a['bytes']} bytes)"
    )
    print(f"[generate_palette] {info['paletteColorCount']} named palette cells (16x16 grid)")
    for item in (p, a):
        if item["width"] != IMAGE_SIZE or item["height"] != IMAGE_SIZE:
            print("[generate_palette] ERROR: unexpected PNG dimensions")
            return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
