import { describe, expect, it } from 'vitest';

import { getTrackMeta } from './assets/index.js';
import * as C from './physics/constants.js';
import { computeDraft, isCornerCharging, isDrafting, type DraftableRacer } from './physics/drafting.js';
import { computeRubberBand } from './physics/rubberBand.js';
import { createStartGrid, resolveRacerCollisions, stepRacer, type RacerState } from './physics/step.js';
import { ITEM_IDS, type PlayerInput } from './protocol/messages.js';
import { ITEM_WEIGHTS, rankGroup } from './items/spec.js';
import { createSeedRng, rollItem } from './items/roll.js';
import type { TrackMeta, TrackSample } from './track/spline.js';

const meta = getTrackMeta('graybox_oval');
const DT = 1 / 30;

function input(patch: Partial<PlayerInput> = {}): PlayerInput {
  return { seq: 1, steer: 0, throttle: 1, brake: 0, boost: 0, itemUseSeq: 0, ...patch };
}

function makeFlatMeta(overrides: Partial<TrackSample> = {}, triggers: TrackMeta['triggers'] = []): TrackMeta {
  const base: TrackSample = {
    s: 0,
    pos: [0, 0, 0],
    tangent: [0, 0, 1],
    right: [-1, 0, 0],
    up: [0, 1, 0],
    roadWidth: 12,
    shoulderWidth: 2.5,
    slope: 0,
    bank: 0,
    curvature: 0,
    ...overrides,
  };
  const samples: TrackSample[] = [0, 100, 200, 300].map((s) => ({
    ...base,
    s,
    pos: [base.pos[0], base.pos[1], base.pos[2] + s] as [number, number, number],
  }));
  return {
    ...meta,
    id: 'flat_test',
    totalLength: 400,
    sampleCount: 4,
    sampleStep: 100,
    defaultLaps: 2,
    samples,
    triggers,
    instances: {},
  };
}

describe('drafting rules', () => {
  const self = { id: 'me', s: 100, d: 0, shieldTimer: 0 };
  const ahead = (s: number, d = 0): DraftableRacer => ({ id: 'other', s, d });

  it('detects a car 2..14m ahead within <1.4m lateral offset', () => {
    expect(isDrafting(self, [ahead(102, 1.39)], 1000)).toBe(true);
    expect(isDrafting(self, [ahead(114, -1.39)], 1000)).toBe(true);
    expect(isDrafting(self, [ahead(101.99, 0)], 1000)).toBe(false);
    expect(isDrafting(self, [ahead(114.01, 0)], 1000)).toBe(false);
    expect(isDrafting(self, [ahead(108, 1.4)], 1000)).toBe(false);
  });

  it('works across the s=0 seam and ignores finished racers', () => {
    expect(isDrafting({ ...self, s: 995 }, [ahead(3, 0)], 1000)).toBe(true);
    expect(isDrafting(self, [{ ...ahead(105), finished: true }], 1000)).toBe(false);
  });

  it('aero shield counts as drafting regardless of nearby racers', () => {
    const shielded = { ...self, shieldTimer: 2 };
    expect(isDrafting(shielded, [], 1000)).toBe(true);
    const result = computeDraft(shielded, [], 1000);
    expect(result).toEqual({ active: true, speedMult: C.DRAFT_SPEED_MULT, energyPerSec: 18 });
    expect(computeDraft(self, [], 1000)).toEqual({ active: false, speedMult: 1, energyPerSec: 0 });
  });
});

describe('corner charge rules', () => {
  const sample = (curvature: number): TrackSample => ({ ...makeFlatMeta().samples[0], curvature });

  it('requires curvature, speed and inside line with matching sign', () => {
    expect(isCornerCharging({ d: 3, v: 14 }, sample(0.02))).toBe(true);
    expect(isCornerCharging({ d: -3, v: 14 }, sample(0.02))).toBe(false); // outside on right turn
    expect(isCornerCharging({ d: -3, v: 14 }, sample(-0.02))).toBe(true);
    expect(isCornerCharging({ d: 3, v: 11 }, sample(0.02))).toBe(false); // too slow
    expect(isCornerCharging({ d: 3, v: 14 }, sample(0.002))).toBe(false); // too straight
    expect(isCornerCharging({ d: 3, v: 14, spinTimer: 0.1 }, sample(0.02))).toBe(false);
    expect(isCornerCharging({ d: 3, v: 14, airborne: true }, sample(0.02))).toBe(false);
  });
});

describe('rubber band', () => {
  it('returns 1 when disabled', () => {
    expect(computeRubberBand(0, 500, false)).toBe(1);
  });
  it('ramps trailing >80m up to +6% and leading >100m down to -3%', () => {
    expect(computeRubberBand(100, 170, true)).toBeCloseTo(1, 6);
    expect(computeRubberBand(100, 180, true)).toBe(1);
    expect(computeRubberBand(100, 190, true)).toBeGreaterThan(1);
    expect(computeRubberBand(100, 300, true)).toBeCloseTo(1.06, 6);
    expect(computeRubberBand(100, 0, true)).toBe(1);
    expect(computeRubberBand(200, 0, true)).toBeCloseTo(0.97, 6);
    expect(computeRubberBand(50, 50, true)).toBe(1);
  });
});

describe('item roll table', () => {
  it('maps ranks to front/mid/back and never drops magnet for rank 1-2', () => {
    expect(rankGroup(1)).toBe('front');
    expect(rankGroup(2)).toBe('front');
    expect(rankGroup(3)).toBe('mid');
    expect(rankGroup(5)).toBe('mid');
    expect(rankGroup(6)).toBe('back');
    expect(rankGroup(8)).toBe('back');
    const rng = createSeedRng(7);
    for (let i = 0; i < 500; i++) {
      const id = rollItem(1, 8, rng);
      expect(ITEM_IDS).toContain(id);
      expect(id).not.toBe('slipstream_magnet');
      expect(id).not.toBe('energy_drink');
    }
  });

  it('matches ring weight distribution within 1 percent over seeded samples', () => {
    for (const group of ['front', 'mid', 'back'] as const) {
      const rank = group === 'front' ? 1 : group === 'mid' ? 4 : 7;
      const rng = createSeedRng(12345);
      const counts: Record<string, number> = {};
      const n = 20000;
      for (let i = 0; i < n; i++) {
        const id = rollItem(rank, 8, rng);
        counts[id] = (counts[id] ?? 0) + 1;
      }
      const totalWeight = ITEM_IDS.reduce((sum, id) => sum + ITEM_WEIGHTS[group][id], 0);
      for (const id of ITEM_IDS) {
        const expected = ITEM_WEIGHTS[group][id] / totalWeight;
        const actual = (counts[id] ?? 0) / n;
        expect(Math.abs(actual - expected)).toBeLessThan(0.01);
      }
    }
  });
});

describe('Phase 2 stepRacer state fields', () => {
  it('initializes all Phase 2 fields on the start grid', () => {
    const [r] = createStartGrid(makeFlatMeta(), ['p1'], 2);
    expect(r.pendingItem).toBeNull();
    expect(r.superSprintTimer).toBe(0);
    expect(r.drafting).toBe(false);
    expect(r.magnetTargetId).toBeNull();
    expect(r.crosswindTimer).toBe(0);
    expect(r.coneSlowTimer).toBe(0);
    expect(r.lastConsumedItemSeq).toBe(0);
  });

  it('super sprint ignores offroad slowdown and energy drink drains no boost energy', () => {
    const track = makeFlatMeta({ slope: 0 });
    const normal = createStartGrid(track, ['normal'], 2)[0];
    const superRacer = createStartGrid(track, ['super'], 2)[0];
    superRacer.superSprintTimer = 2.5;
    superRacer.boostEnergy = 100;
    for (const r of [normal, superRacer]) {
      r.s = 150;
      r.d = 8; // beyond roadWidth/2 (6) into shoulder
      for (let i = 0; i < 60; i++) stepRacer(r, input({ boost: 1 }), track, DT, 2);
    }
    expect(superRacer.v).toBeGreaterThan(normal.v * 1.2);
    expect(superRacer.boostEnergy).toBe(100);
    expect(superRacer.posture).toBe('sprint');
  });

  it('crosswind item pushes a racer toward the nearest edge while unlocked', () => {
    const track = makeFlatMeta();
    const r = createStartGrid(track, ['p1'], 2)[0];
    r.s = 150;
    r.d = 2;
    r.crosswindTimer = 2;
    r.v = 10;
    for (let i = 0; i < 60; i++) stepRacer(r, input(), track, DT, 2);
    expect(r.d).toBeGreaterThan(4);
    expect(r.crosswindTimer).toBeLessThan(0.5);
  });

  it('energy drink super sprint ignores light racer collisions', () => {
    const track = makeFlatMeta();
    const racers = createStartGrid(track, ['a', 'b'], 2);
    for (const r of racers) {
      r.s = 50;
      r.d = 0;
      r.lap = 1;
      r.v = 10;
    }
    racers[0].superSprintTimer = 2;
    resolveRacerCollisions(racers, track);
    expect(racers[0].vd).toBe(0);
    expect(racers[1].vd).toBe(0);
  });
});
