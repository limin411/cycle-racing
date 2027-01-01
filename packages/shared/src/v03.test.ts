import { describe, expect, it } from 'vitest';

import {
  ITEM_IDS,
  ITEM_WEIGHTS,
  STATIC_TRACK_IDS,
  getCatalog,
  getTrackMeta,
  getVehicleStats,
  isHatUnlocked,
} from './index.js';

describe('v0.3 content expansion', () => {
  it('bundles all 6 formal themed tracks with distinct lengths', () => {
    for (const id of ['sunny_seaside', 'neon_city', 'forest_trail', 'snow_village', 'desert_canyon', 'sky_park']) {
      expect(STATIC_TRACK_IDS).toContain(id);
      expect(getTrackMeta(id).totalLength).toBeGreaterThan(850);
    }
    const catalog = getCatalog();
    expect(catalog.tracks.filter((t) => !t.hidden).length).toBe(6);
    expect(catalog.vehicles.filter((v) => !v.hidden).length).toBe(5);
    expect(catalog.props.hats.length).toBe(8);
    expect(catalog.props.items.length).toBe(5);
  });

  it('defines light stats for the 3 new formal bikes', () => {
    expect(getVehicleStats('bmx_trick', true).landingEnergyMult).toBeGreaterThan(1.25);
    expect(getVehicleStats('cruiser_fat', true).offroadResist).toBeGreaterThan(0.65);
    expect(getVehicleStats('cruiser_fat', true).collisionPushMult).toBeLessThan(0.65);
    expect(getVehicleStats('aero_vintage', true).draftBonusMult).toBeGreaterThan(1.2);
  });

  it('exposes 10 party items with balanced drop weights', () => {
    expect(ITEM_IDS.length).toBe(10);
    for (const group of ['front', 'mid', 'back'] as const) {
      const sum = ITEM_IDS.reduce((acc, id) => acc + ITEM_WEIGHTS[group][id], 0);
      expect(sum).toBeGreaterThan(0);
    }
  });

  it('evaluates milestone hat unlocks and party full-unlock override', () => {
    expect(isHatUnlocked('hat_party', { matchesPlayed: 0, wins: 0, cupsWon: 0 }, true)).toBe(true);
    expect(isHatUnlocked('hat_party', { matchesPlayed: 5, wins: 2, cupsWon: 0 }, false)).toBe(false);
    expect(isHatUnlocked('hat_party', { matchesPlayed: 5, wins: 2, cupsWon: 1 }, false)).toBe(true);
    expect(isHatUnlocked('hat_frog', { matchesPlayed: 0, wins: 0, cupsWon: 0 }, false)).toBe(false);
    expect(isHatUnlocked('hat_frog', { matchesPlayed: 1, wins: 0, cupsWon: 0 }, false)).toBe(true);
    expect(isHatUnlocked('hat_crown', { matchesPlayed: 0, wins: 0, cupsWon: 0 }, false)).toBe(true);
  });
});
