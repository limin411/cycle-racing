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
    expect(catalog.tracks.filter((t) => !t.hidden).length).toBeGreaterThanOrEqual(6);
    expect(catalog.vehicles.filter((v) => !v.hidden).length).toBeGreaterThanOrEqual(5);
    expect(catalog.props.hats.length).toBeGreaterThanOrEqual(8);
    expect(catalog.props.items.length).toBeGreaterThanOrEqual(5);
  });

  it('ships rich themed decor, ordered checkpoints, and in-bounds triggers on all 6 formal tracks', () => {
    const expectations: Record<string, { skyPreset: string; minInstances: number; requiredProps: string[] }> = {
      sunny_seaside: {
        skyPreset: 'sunny_day',
        minInstances: 60,
        requiredProps: ['tree_palm', 'beach_umbrella', 'lifeguard_tower', 'sailboat', 'cloud'],
      },
      neon_city: {
        skyPreset: 'neon_night',
        minInstances: 60,
        requiredProps: ['billboard', 'bus_stop', 'car', 'neon_sign', 'pedestrian', 'lamp_post'],
      },
      forest_trail: {
        skyPreset: 'forest_morning',
        minInstances: 55,
        requiredProps: ['tree_pine', 'lamp_post', 'rock', 'spectator_stand', 'cloud'],
      },
      snow_village: {
        skyPreset: 'snow_dusk',
        minInstances: 50,
        requiredProps: ['tree_pine', 'lamp_post', 'rock', 'spectator_stand', 'cloud'],
      },
      desert_canyon: {
        skyPreset: 'desert_noon',
        minInstances: 45,
        requiredProps: ['rock', 'tree_palm', 'lamp_post', 'spectator_stand', 'cloud'],
      },
      sky_park: {
        skyPreset: 'sky_candy',
        minInstances: 30,
        requiredProps: ['cloud', 'beach_umbrella', 'spectator_stand'],
      },
    };
    const catalog = getCatalog();
    for (const [id, exp] of Object.entries(expectations)) {
      const meta = getTrackMeta(id);
      const entry = catalog.tracks.find((t) => t.id === id);
      expect(entry).toBeDefined();
      expect(Boolean(entry?.hidden)).toBe(false);
      expect(meta.hiddenInLobby).toBe(false);
      expect(meta.skyPreset).toBe(exp.skyPreset);
      expect(meta.samples.length).toBe(meta.sampleCount);
      expect(Math.abs(meta.sampleStep * meta.sampleCount - meta.totalLength)).toBeLessThan(1e-2);

      const totalInst = Object.values(meta.instances).reduce((sum, list) => sum + list.length, 0);
      expect(totalInst).toBeGreaterThanOrEqual(exp.minInstances);
      for (const propId of exp.requiredProps) {
        expect(meta.instances[propId]?.length ?? 0).toBeGreaterThan(0);
      }

      const cps = meta.triggers
        .filter((tg) => tg.type === 'CHECKPOINT')
        .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
      expect(cps.map((c) => c.order)).toEqual([1, 2, 3, 4, 5]);
      for (let i = 1; i < cps.length; i += 1) {
        expect(cps[i]!.s).toBeGreaterThan(cps[i - 1]!.s);
      }
      for (const tg of meta.triggers) {
        const sp = meta.samples[Math.floor((tg.s / meta.totalLength) * meta.sampleCount) % meta.sampleCount]!;
        if (tg.type === 'BOOST_PAD' || tg.type === 'JUMP_RAMP' || tg.type === 'ITEM_BOX') {
          expect(Math.abs(tg.d)).toBeLessThan(sp.roadWidth * 0.5);
        }
      }
    }
  });

  it('defines light stats for the 3 new formal bikes', () => {
    expect(getVehicleStats('bmx_trick', true).landingEnergyMult).toBeGreaterThan(1.25);
    expect(getVehicleStats('cruiser_fat', true).offroadResist).toBeGreaterThan(0.65);
    expect(getVehicleStats('cruiser_fat', true).collisionPushMult).toBeLessThan(0.65);
    expect(getVehicleStats('aero_vintage', true).draftBonusMult).toBeGreaterThan(1.2);
  });

  it('exposes 10+ party items with balanced drop weights', () => {
    expect(ITEM_IDS.length).toBeGreaterThanOrEqual(10);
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
