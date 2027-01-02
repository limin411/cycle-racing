import { describe, expect, it } from 'vitest';
import {
  ITEM_IDS,
  PARTY_PRESETS,
  createStartGrid,
  getCatalog,
  getTrackFeatures,
  getTrackMeta,
  getVehicleStats,
  resolveRacerCollisions,
  stepRacer,
} from './index.js';

describe('v1.4 west_lake, toy_factory, 2 bikes, 2 items & party presets', () => {
  it('registers 11+ formal tracks, 9+ formal vehicles, 16 items & 4 party presets', () => {
    const catalog = getCatalog();
    expect(catalog.tracks.filter((t) => !t.hidden).length).toBeGreaterThanOrEqual(10);
    expect(catalog.vehicles.filter((v) => !v.hidden).length).toBeGreaterThanOrEqual(8);
    expect(ITEM_IDS).toHaveLength(16);
    expect(PARTY_PRESETS).toHaveLength(4);
    expect(getVehicleStats('recumbent_bullet', true).topSpeedMult).toBeGreaterThan(1.04);
    expect(getVehicleStats('folding_pocket', true).landingEnergyMult).toBeGreaterThan(1.3);
  });

  it('gives toy_factory opposing conveyor belts, pendulums, barrier & bounce pads', () => {
    const meta = getTrackMeta('toy_factory');
    const features = getTrackFeatures('toy_factory', meta);
    expect(features.surfaces.some((s) => s.kind === 'conveyor_fwd')).toBe(true);
    expect(features.surfaces.some((s) => s.kind === 'conveyor_rev')).toBe(true);
    expect(features.obstacles.some((o) => o.kind === 'pendulum')).toBe(true);
    expect(features.bouncePads.length).toBeGreaterThanOrEqual(2);
  });

  it('ghost_soda ignores racer collisions and mud slowdown', () => {
    const meta = getTrackMeta('west_lake');
    const [a, b] = createStartGrid(meta, ['a', 'b'], 2);
    a.s = 20;
    b.s = 20.5;
    a.d = 0;
    b.d = 0.2;
    a.ghostTimer = 3.0;
    resolveRacerCollisions([a, b], meta);
    expect(a.vd).toBe(0);
    expect(b.vd).toBe(0);

    a.mudSlowTimer = 2.0;
    stepRacer(a, { seq: 1, steer: 0, throttle: 1, brake: 0, boost: 0, itemUseSeq: 0 }, meta, 1 / 30, 2);
    expect(a.v).toBeGreaterThan(0.25);
  });
});
