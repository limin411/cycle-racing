/**
 * Per-palette-colour PBR metadata for the shared `MAT_Palette` material.
 *
 * The Blender assets map every face to a single palette atlas cell, so the
 * client can derive roughness / metalness / emission / procedural-detail hints
 * for the whole scene without splitting meshes or adding draw calls.  The
 * table below mirrors the 4×16 colour layout in `blender/scripts/generate_palette.py`.
 *
 * Packed data-texture layout (16×16 RGBA, linear):
 *   R = emissive strength / PALETTE_EMISSIVE_SCALE
 *   G = roughness            (used by Three.js `roughnessMap`)
 *   B = metalness            (used by Three.js `metalnessMap`)
 *   A = detail kind id / DETAIL_KIND_MAX
 */

export const PALETTE_GRID_SIZE = 16;

export type PaletteDetailKind =
  | 'none'
  | 'asphalt'
  | 'sand'
  | 'grass'
  | 'wood'
  | 'water'
  | 'roof'
  | 'metal'
  | 'rubber'
  | 'foam'
  | 'neon';

export const DETAIL_KIND_IDS: Record<PaletteDetailKind, number> = {
  none: 0,
  asphalt: 1,
  sand: 2,
  grass: 3,
  wood: 4,
  water: 5,
  roof: 6,
  metal: 7,
  rubber: 8,
  foam: 9,
  neon: 10,
};

export const DETAIL_KIND_MAX = 10;

/** Emissive texture values are stored divided by this scale (shader re-applies it). */
export const PALETTE_EMISSIVE_SCALE = 2.0;

export interface PalettePbrSpec {
  roughness: number;
  metalness: number;
  emissive: number;
  detail: PaletteDetailKind;
}

export const PALETTE_ROWS: readonly (readonly string[])[] = [
  [
    'asphalt_mid',
    'asphalt_light',
    'asphalt_dark',
    'shoulder_sand',
    'grass_light',
    'grass_dark',
    'sand',
    'line_white',
    'curb_red',
    'curb_white',
    'metal_steel',
    'metal_dark_steel',
    'rubber_black',
    'wood_brown',
    'wood_dark',
    'skin_light',
  ],
  [
    'team_red',
    'team_ocean_blue',
    'team_sun_yellow',
    'team_mint_green',
    'team_vivid_orange',
    'team_neon_purple',
    'team_pink',
    'team_cyan',
    'team_lime',
    'team_cobalt',
    'team_coral',
    'team_teal',
    'team_magenta',
    'team_gold',
    'team_sky',
    'team_violet',
  ],
  [
    'neon_boost_cyan',
    'neon_warning_orange',
    'neon_magenta',
    'neon_green',
    'neon_red',
    'neon_blue',
    'neon_yellow',
    'neon_white',
    'emissive_trim_cyan',
    'emissive_trim_amber',
    'boost_pad_deep',
    'boost_pad_mid',
    'warning_stripe_black',
    'warning_stripe_yellow',
    'water_shallow',
    'water_deep',
  ],
  [
    'ocean_foam',
    'roof_coral',
    'boardwalk_wood',
    'shadow_slate',
    'building_mid',
    'building_dark',
    'neon_pink_glow',
    'neon_cyan_glow',
    'neon_purple_glow',
    'neon_teal_glow',
    'bike_olive',
    'bike_rubber',
    'seaside_grass',
    'sail_white',
    'sunset_orange',
    'night_asphalt',
  ],
];

const CELL_INDEX = new Map<string, { col: number; row: number }>();
PALETTE_ROWS.forEach((row, rowIndex) => {
  row.forEach((name, colIndex) => {
    CELL_INDEX.set(name, { col: colIndex, row: rowIndex });
  });
});

const FALLBACK_SPEC: PalettePbrSpec = {
  roughness: 0.85,
  metalness: 0,
  emissive: 0,
  detail: 'none',
};

const SPECS: Record<string, PalettePbrSpec> = {
  // neutrals & base materials (row 0)
  asphalt_mid: { roughness: 0.74, metalness: 0, emissive: 0, detail: 'asphalt' },
  asphalt_light: { roughness: 0.76, metalness: 0, emissive: 0, detail: 'asphalt' },
  asphalt_dark: { roughness: 0.72, metalness: 0, emissive: 0, detail: 'asphalt' },
  shoulder_sand: { roughness: 0.92, metalness: 0, emissive: 0, detail: 'sand' },
  grass_light: { roughness: 0.95, metalness: 0, emissive: 0, detail: 'grass' },
  grass_dark: { roughness: 0.95, metalness: 0, emissive: 0, detail: 'grass' },
  sand: { roughness: 0.9, metalness: 0, emissive: 0, detail: 'sand' },
  line_white: { roughness: 0.58, metalness: 0, emissive: 0, detail: 'none' },
  curb_red: { roughness: 0.42, metalness: 0, emissive: 0, detail: 'none' },
  curb_white: { roughness: 0.48, metalness: 0, emissive: 0, detail: 'none' },
  metal_steel: { roughness: 0.26, metalness: 0.9, emissive: 0, detail: 'metal' },
  metal_dark_steel: { roughness: 0.36, metalness: 0.85, emissive: 0, detail: 'metal' },
  rubber_black: { roughness: 0.84, metalness: 0, emissive: 0, detail: 'rubber' },
  wood_brown: { roughness: 0.68, metalness: 0, emissive: 0, detail: 'wood' },
  wood_dark: { roughness: 0.68, metalness: 0, emissive: 0, detail: 'wood' },
  skin_light: { roughness: 0.48, metalness: 0, emissive: 0, detail: 'none' },

  // team / party colours (row 1)
  team_red: { roughness: 0.52, metalness: 0, emissive: 0, detail: 'none' },
  team_ocean_blue: { roughness: 0.52, metalness: 0, emissive: 0, detail: 'none' },
  team_sun_yellow: { roughness: 0.46, metalness: 0, emissive: 0.04, detail: 'none' },
  team_mint_green: { roughness: 0.52, metalness: 0, emissive: 0, detail: 'none' },
  team_vivid_orange: { roughness: 0.52, metalness: 0, emissive: 0, detail: 'none' },
  team_neon_purple: { roughness: 0.5, metalness: 0, emissive: 0, detail: 'none' },
  team_pink: { roughness: 0.5, metalness: 0, emissive: 0, detail: 'none' },
  team_cyan: { roughness: 0.5, metalness: 0, emissive: 0, detail: 'none' },
  team_lime: { roughness: 0.52, metalness: 0, emissive: 0, detail: 'none' },
  team_cobalt: { roughness: 0.5, metalness: 0, emissive: 0, detail: 'none' },
  team_coral: { roughness: 0.5, metalness: 0, emissive: 0, detail: 'none' },
  team_teal: { roughness: 0.5, metalness: 0, emissive: 0, detail: 'none' },
  team_magenta: { roughness: 0.5, metalness: 0, emissive: 0, detail: 'none' },
  team_gold: { roughness: 0.4, metalness: 0.15, emissive: 0, detail: 'none' },
  team_sky: { roughness: 0.52, metalness: 0, emissive: 0, detail: 'none' },
  team_violet: { roughness: 0.52, metalness: 0, emissive: 0, detail: 'none' },

  // neon / emissive accents (row 2)
  neon_boost_cyan: { roughness: 0.3, metalness: 0, emissive: 1.4, detail: 'neon' },
  neon_warning_orange: { roughness: 0.3, metalness: 0, emissive: 1.4, detail: 'neon' },
  neon_magenta: { roughness: 0.3, metalness: 0, emissive: 1.4, detail: 'neon' },
  neon_green: { roughness: 0.3, metalness: 0, emissive: 1.4, detail: 'neon' },
  neon_red: { roughness: 0.3, metalness: 0, emissive: 1.4, detail: 'neon' },
  neon_blue: { roughness: 0.3, metalness: 0, emissive: 1.4, detail: 'neon' },
  neon_yellow: { roughness: 0.3, metalness: 0, emissive: 1.4, detail: 'neon' },
  neon_white: { roughness: 0.3, metalness: 0, emissive: 1.4, detail: 'neon' },
  emissive_trim_cyan: { roughness: 0.3, metalness: 0, emissive: 1.4, detail: 'neon' },
  emissive_trim_amber: { roughness: 0.3, metalness: 0, emissive: 1.4, detail: 'neon' },
  boost_pad_deep: { roughness: 0.35, metalness: 0, emissive: 0.5, detail: 'none' },
  boost_pad_mid: { roughness: 0.35, metalness: 0, emissive: 0.5, detail: 'none' },
  warning_stripe_black: { roughness: 0.55, metalness: 0, emissive: 0, detail: 'none' },
  warning_stripe_yellow: { roughness: 0.55, metalness: 0, emissive: 0, detail: 'none' },
  water_shallow: { roughness: 0.78, metalness: 0, emissive: 0.75, detail: 'water' },
  water_deep: { roughness: 0.72, metalness: 0, emissive: 0.85, detail: 'water' },

  // seaside / neon-city theme accents (row 3)
  ocean_foam: { roughness: 0.28, metalness: 0, emissive: 0.06, detail: 'foam' },
  roof_coral: { roughness: 0.52, metalness: 0, emissive: 0, detail: 'roof' },
  boardwalk_wood: { roughness: 0.68, metalness: 0, emissive: 0, detail: 'wood' },
  shadow_slate: { roughness: 0.55, metalness: 0, emissive: 0, detail: 'none' },
  building_mid: { roughness: 0.72, metalness: 0, emissive: 0, detail: 'none' },
  building_dark: { roughness: 0.16, metalness: 0.22, emissive: 0, detail: 'none' },
  neon_pink_glow: { roughness: 0.25, metalness: 0, emissive: 1.4, detail: 'neon' },
  neon_cyan_glow: { roughness: 0.25, metalness: 0, emissive: 1.4, detail: 'neon' },
  neon_purple_glow: { roughness: 0.25, metalness: 0, emissive: 1.4, detail: 'neon' },
  neon_teal_glow: { roughness: 0.25, metalness: 0, emissive: 1.4, detail: 'neon' },
  bike_olive: { roughness: 0.55, metalness: 0, emissive: 0, detail: 'none' },
  bike_rubber: { roughness: 0.86, metalness: 0, emissive: 0, detail: 'rubber' },
  seaside_grass: { roughness: 0.92, metalness: 0, emissive: 0, detail: 'grass' },
  sail_white: { roughness: 0.65, metalness: 0, emissive: 0, detail: 'none' },
  sunset_orange: { roughness: 0.5, metalness: 0, emissive: 0, detail: 'none' },
  night_asphalt: { roughness: 0.46, metalness: 0.05, emissive: 0, detail: 'asphalt' },
};

export function getPaletteCell(name: string): { col: number; row: number } | null {
  return CELL_INDEX.get(name) ?? null;
}

export function getPalettePbrSpec(name: string): PalettePbrSpec {
  return SPECS[name] ?? FALLBACK_SPEC;
}

/** Build the 16×16 RGBA lookup texture data consumed by the shared palette material. */
export function buildPaletteTextureData(): Uint8Array {
  const size = PALETTE_GRID_SIZE;
  const data = new Uint8Array(size * size * 4);
  const fallbackRoughness = Math.round(FALLBACK_SPEC.roughness * 255);
  for (let i = 0; i < size * size; i += 1) {
    const offset = i * 4;
    data[offset + 0] = 0;
    data[offset + 1] = fallbackRoughness;
    data[offset + 2] = 0;
    data[offset + 3] = 0;
  }
  for (let row = 0; row < PALETTE_ROWS.length; row += 1) {
    for (let col = 0; col < PALETTE_ROWS[row].length; col += 1) {
      const name = PALETTE_ROWS[row][col];
      const spec = getPalettePbrSpec(name);
      const offset = (row * size + col) * 4;
      data[offset + 0] = Math.round(
        Math.min(1, spec.emissive / PALETTE_EMISSIVE_SCALE) * 255,
      );
      data[offset + 1] = Math.round(spec.roughness * 255);
      data[offset + 2] = Math.round(spec.metalness * 255);
      data[offset + 3] = Math.round((DETAIL_KIND_IDS[spec.detail] / DETAIL_KIND_MAX) * 255);
    }
  }
  return data;
}
