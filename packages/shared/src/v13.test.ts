import { describe, expect, it } from 'vitest';
import {
  GAME_MODES,
  ITEM_IDS,
  ITEM_WEIGHTS,
  MEGA_BUMP_SPEED_MULT,
  createStartGrid,
  getCatalog,
  getTrackFeatures,
  getTrackMeta,
  getVehicleStats,
  stepRacer,
} from './index.js';

describe('v1.3 crown_chase, 4 new items, water_park & cargo_trike', () => {
  it('registers crown_chase mode and 14+ party items across drop tables', () => {
    expect(GAME_MODES).toContain('crown_chase');
    expect(ITEM_IDS.length).toBeGreaterThanOrEqual(14);
    for (const id of ['mega_bump', 'item_swap', 'spring_pad', 'sugar_pulse'] as const) {
      expect(ITEM_IDS).toContain(id);
      const sum = ITEM_WEIGHTS.front[id] + ITEM_WEIGHTS.mid[id] + ITEM_WEIGHTS.back[id];
      expect(sum).toBeGreaterThan(0);
    }
  });

  it('loads water_park track meta and cargo_trike vehicle stats', () => {
    const meta = getTrackMeta('water_park');
    expect(meta.id).toBe('water_park');
    expect(meta.totalLength).toBeGreaterThan(850);
    const features = getTrackFeatures('water_park', meta);
    expect(features.surfaces.length).toBeGreaterThan(0);
    expect(features.bouncePads.length).toBeGreaterThan(0);

    const catalog = getCatalog();
    expect(catalog.tracks.some((t) => t.id === 'water_park')).toBe(true);
    expect(catalog.vehicles.some((v) => v.id === 'cargo_trike')).toBe(true);
    const stats = getVehicleStats('cargo_trike', true);
    expect(stats.collisionPushMult).toBeLessThan(0.6);
  });

  it('mega_bump speeds up and ignores mud slowdown', () => {
    const meta = getTrackMeta('water_park');
    const [rNormal] = createStartGrid(meta, ['n'], 2);
    const [rMega] = createStartGrid(meta, ['m'], 2);
    rNormal.mudSlowTimer = 2;
    rMega.mudSlowTimer = 2;
    rMega.megaTimer = 5;
    for (let i = 1; i <= 75; i++) {
      rNormal.mudSlowTimer = 2;
      rMega.mudSlowTimer = 2;
      stepRacer(rNormal, { seq: i, steer: 0, throttle: 1, brake: 0, boost: 0, itemUseSeq: 0 }, meta, 1 / 30, 2);
      stepRacer(rMega, { seq: i, steer: 0, throttle: 1, brake: 0, boost: 0, itemUseSeq: 0 }, meta, 1 / 30, 2);
    }
    expect(MEGA_BUMP_SPEED_MULT).toBeGreaterThan(1);
    expect(rMega.v).toBeGreaterThan(rNormal.v * 1.3);
  });
});
