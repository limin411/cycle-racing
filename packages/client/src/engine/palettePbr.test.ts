import { describe, expect, it } from 'vitest';

import {
  DETAIL_KIND_IDS,
  DETAIL_KIND_MAX,
  PALETTE_GRID_SIZE,
  PALETTE_ROWS,
  buildPaletteTextureData,
  getPaletteCell,
  getPalettePbrSpec,
} from './palettePbr';

describe('palettePbr', () => {
  it('mirrors the 4x16 palette layout used by generate_palette.py', () => {
    expect(PALETTE_ROWS).toHaveLength(4);
    for (const row of PALETTE_ROWS) expect(row).toHaveLength(16);
    const flat = PALETTE_ROWS.flat();
    expect(new Set(flat).size).toBe(flat.length);
    expect(getPaletteCell('asphalt_mid')).toEqual({ col: 0, row: 0 });
    expect(getPaletteCell('sand')).toEqual({ col: 6, row: 0 });
    expect(getPaletteCell('water_deep')).toEqual({ col: 15, row: 2 });
    expect(getPaletteCell('night_asphalt')).toEqual({ col: 15, row: 3 });
    expect(getPaletteCell('not_a_color')).toBeNull();
  });

  it('assigns richer PBR parameters and detail kinds per palette colour', () => {
    const asphalt = getPalettePbrSpec('asphalt_mid');
    expect(asphalt.detail).toBe('asphalt');
    expect(asphalt.roughness).toBeGreaterThan(0.65);
    expect(asphalt.metalness).toBe(0);

    const steel = getPalettePbrSpec('metal_steel');
    expect(steel.detail).toBe('metal');
    expect(steel.metalness).toBeGreaterThanOrEqual(0.8);
    expect(steel.roughness).toBeLessThan(0.4);

    const water = getPalettePbrSpec('water_deep');
    expect(water.detail).toBe('water');
    expect(water.roughness).toBeLessThan(0.9);
    expect(water.emissive).toBeGreaterThan(0);

    const glass = getPalettePbrSpec('building_dark');
    expect(glass.roughness).toBeLessThanOrEqual(0.2);
    expect(glass.metalness).toBeGreaterThanOrEqual(0.15);

    const neon = getPalettePbrSpec('neon_boost_cyan');
    expect(neon.detail).toBe('neon');
    expect(neon.emissive).toBeGreaterThanOrEqual(1);

    expect(getPalettePbrSpec('rubber_black').detail).toBe('rubber');
    expect(getPalettePbrSpec('boardwalk_wood').detail).toBe('wood');
    expect(getPalettePbrSpec('roof_coral').detail).toBe('roof');
    expect(getPalettePbrSpec('sand').detail).toBe('sand');
    expect(getPalettePbrSpec('grass_light').detail).toBe('grass');
    expect(getPalettePbrSpec('ocean_foam').detail).toBe('foam');
  });

  it('falls back to a neutral matte spec for unknown names', () => {
    const fallback = getPalettePbrSpec('does_not_exist');
    expect(fallback).toEqual({ roughness: 0.85, metalness: 0, emissive: 0, detail: 'none' });
  });

  it('packs roughness/metalness/emission/detail into one 16x16 data texture', () => {
    const data = buildPaletteTextureData();
    expect(data).toBeInstanceOf(Uint8Array);
    expect(data.length).toBe(PALETTE_GRID_SIZE * PALETTE_GRID_SIZE * 4);

    const cellOffset = (col: number, row: number) => (row * PALETTE_GRID_SIZE + col) * 4;

    const asphalt = cellOffset(0, 0);
    expect(data[asphalt + 0]).toBe(0);
    expect(data[asphalt + 1]).toBe(Math.round(getPalettePbrSpec('asphalt_mid').roughness * 255));
    expect(data[asphalt + 2]).toBe(0);
    expect(data[asphalt + 3]).toBe(Math.round((DETAIL_KIND_IDS.asphalt / DETAIL_KIND_MAX) * 255));

    const steel = cellOffset(10, 0); // metal_steel
    expect(data[steel + 2]).toBe(Math.round(0.9 * 255));
    expect(data[steel + 3]).toBe(Math.round((DETAIL_KIND_IDS.metal / DETAIL_KIND_MAX) * 255));

    const water = cellOffset(15, 2);
    expect(data[water + 0]).toBeGreaterThan(0);
    expect(data[water + 3]).toBe(Math.round((DETAIL_KIND_IDS.water / DETAIL_KIND_MAX) * 255));

    // reserved cells beyond the four defined rows stay neutral / detail none
    const unused = cellOffset(0, 10);
    expect(data[unused + 1]).toBe(Math.round(0.85 * 255));
    expect(data[unused + 2]).toBe(0);
    expect(data[unused + 3]).toBe(0);
  });

  it('keeps detail ids unique and within the encoded range', () => {
    const ids = Object.values(DETAIL_KIND_IDS);
    expect(new Set(ids).size).toBe(ids.length);
    expect(Math.min(...ids)).toBe(0);
    expect(Math.max(...ids)).toBe(DETAIL_KIND_MAX);
  });
});
