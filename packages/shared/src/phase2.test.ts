import { describe, expect, it } from 'vitest';

import { getTrackMeta } from './assets/index.js';
import * as C from './physics/constants.js';
import { computeDraft, isCornerCharging, isDrafting, type DraftableRacer } from './physics/drafting.js';
import { computeRubberBand } from './physics/rubberBand.js';
import { computeProgress, createStartGrid, resolveRacerCollisions, stepRacer, type RacerState } from './physics/step.js';
import { ITEM_IDS, type PlayerInput } from './protocol/messages.js';
import { ITEM_SPECS, ITEM_WEIGHTS, rankGroup } from './items/spec.js';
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

  it('detects a car 2..14m ahead within strict <1.4m lateral offset, including exact boundaries', () => {
    expect(isDrafting(self, [ahead(102, 0)], 1000)).toBe(true);
    expect(isDrafting(self, [ahead(114, 0)], 1000)).toBe(true);
    expect(isDrafting(self, [ahead(102, 1.39)], 1000)).toBe(true);
    expect(isDrafting(self, [ahead(114, -1.39)], 1000)).toBe(true);
    expect(isDrafting(self, [ahead(101.99, 0)], 1000)).toBe(false);
    expect(isDrafting(self, [ahead(114.01, 0)], 1000)).toBe(false);
    expect(isDrafting(self, [ahead(108, 1.4)], 1000)).toBe(false);
    expect(isDrafting(self, [ahead(108, -1.4)], 1000)).toBe(false);
    expect(isDrafting(self, [ahead(99.99, 0)], 1000)).toBe(false);
    expect(isDrafting(self, [ahead(95, 0)], 1000)).toBe(false);
  });

  it('works across the s=0 seam, ignores self/finished racers and checks shield precedence', () => {
    expect(isDrafting({ ...self, s: 995 }, [ahead(3, 0)], 1000)).toBe(true);
    expect(isDrafting({ ...self, s: 5 }, [ahead(995, 0)], 1000)).toBe(false);
    expect(isDrafting(self, [ahead(105), { ...ahead(105), id: 'me' }], 1000)).toBe(true);
    expect(isDrafting(self, [{ ...ahead(105), id: 'me' }], 1000)).toBe(false);
    expect(isDrafting(self, [{ ...ahead(105), finished: true }], 1000)).toBe(false);
    expect(isDrafting({ ...self, finished: true, shieldTimer: 2 }, [], 1000)).toBe(false);
  });

  it('aero shield counts as drafting regardless of nearby racers', () => {
    const shielded = { ...self, shieldTimer: 2 };
    expect(isDrafting(shielded, [], 1000)).toBe(true);
    const result = computeDraft(shielded, [], 1000);
    expect(result).toEqual({
      active: true,
      speedMult: C.DRAFT_SPEED_MULT,
      energyPerSec: C.DRAFT_ENERGY_PER_SEC,
    });
    expect(computeDraft(self, [], 1000)).toEqual({ active: false, speedMult: 1, energyPerSec: 0 });
  });
});

describe('corner charge rules', () => {
  const sample = (curvature: number): TrackSample => ({ ...makeFlatMeta().samples[0], curvature });

  it('requires curvature, speed and inside line with exact thresholds and matching sign', () => {
    expect(isCornerCharging({ d: 3, v: 14 }, sample(0.02))).toBe(true);
    expect(isCornerCharging({ d: -3, v: 14 }, sample(0.02))).toBe(false); // outside on right turn
    expect(isCornerCharging({ d: -3, v: 14 }, sample(-0.02))).toBe(true);
    expect(isCornerCharging({ d: 3, v: 11 }, sample(0.02))).toBe(false); // too slow
    expect(isCornerCharging({ d: 3, v: 14 }, sample(0.002))).toBe(false); // too straight
    expect(isCornerCharging({ d: 3, v: 14, spinTimer: 0.1 }, sample(0.02))).toBe(false);
    expect(isCornerCharging({ d: 3, v: 14, airborne: true }, sample(0.02))).toBe(false);

    expect(isCornerCharging({ d: 3, v: 14 }, sample(0.004))).toBe(true);
    expect(isCornerCharging({ d: -3, v: 14 }, sample(-0.004))).toBe(true);
    expect(isCornerCharging({ d: 3, v: 14 }, sample(0.003999))).toBe(false);
    expect(isCornerCharging({ d: 3, v: 12 }, sample(0.02))).toBe(true);
    expect(isCornerCharging({ d: 3, v: 11.999 }, sample(0.02))).toBe(false);
    expect(isCornerCharging({ d: 1.5, v: 14 }, sample(0.02))).toBe(true);
    expect(isCornerCharging({ d: 1.4, v: 14 }, sample(0.02))).toBe(false);
    expect(isCornerCharging({ d: 1.5, v: 14 }, sample(-0.02))).toBe(false);
    expect(isCornerCharging({ d: 0, v: 14 }, sample(0.02))).toBe(false);
    expect(isCornerCharging({ d: 3, v: 14, finished: true }, sample(0.02))).toBe(false);
    expect(isCornerCharging({ d: 3, v: 14, spinTimer: 0 }, sample(0.02))).toBe(true);
  });
});

describe('rubber band', () => {
  it('returns 1 when disabled or inputs are non-finite', () => {
    expect(computeRubberBand(0, 500, false)).toBe(1);
    expect(computeRubberBand(100, 0, false)).toBe(1);
    expect(computeRubberBand(100, 1000, false)).toBe(1);
    expect(computeRubberBand(Number.NaN, 100, true)).toBe(1);
    expect(computeRubberBand(0, Number.POSITIVE_INFINITY, true)).toBe(1);
  });

  it('ramps trailing >80m to +6% over 80m and leading >100m to -3% over 100m', () => {
    expect(computeRubberBand(100, 180, true)).toBe(1);
    expect(computeRubberBand(100, 180.01, true)).toBeGreaterThan(1);
    expect(computeRubberBand(100, 200, true)).toBeCloseTo(1.015, 6);
    expect(computeRubberBand(100, 220, true)).toBeCloseTo(1.03, 6);
    expect(computeRubberBand(100, 260, true)).toBeCloseTo(1.06, 6);
    expect(computeRubberBand(100, 400, true)).toBeCloseTo(1.06, 6);

    expect(computeRubberBand(100, 0, true)).toBe(1);
    expect(computeRubberBand(100, -0.01, true)).toBeLessThan(1);
    expect(computeRubberBand(100, -0.01, true)).toBeCloseTo(1, 4);
    expect(computeRubberBand(200, 50, true)).toBeCloseTo(0.985, 6);
    expect(computeRubberBand(200, 0.01, true)).toBeCloseTo(0.97, 4);
    expect(computeRubberBand(500, 0, true)).toBeCloseTo(0.97, 6);
  });

  it('integrates with computeProgress lap*length+s including negative start-grid offsets', () => {
    const leader = computeProgress({ lap: 1, s: 0 }, 1000);
    const trail = computeProgress({ lap: 0, s: 990 }, 1000);
    expect(leader).toBe(1000);
    expect(trail).toBe(-10);
    expect(computeRubberBand(trail, leader, true)).toBeCloseTo(1.06, 6);
  });
});

describe('item roll table', () => {
  it('locks the documented weight table and item specs literally', () => {
    expect(ITEM_WEIGHTS).toEqual({
      front: {
        energy_drink: 0,
        banana_peel: 22,
        traffic_cone: 20,
        crosswind_gust: 8,
        aero_shield: 22,
        slipstream_magnet: 0,
        peloton_bell: 0,
        decoy_box: 16,
        triple_drink: 0,
        mud_slick: 12,
      },
      mid: {
        energy_drink: 16,
        banana_peel: 12,
        traffic_cone: 12,
        crosswind_gust: 12,
        aero_shield: 12,
        slipstream_magnet: 4,
        peloton_bell: 10,
        decoy_box: 8,
        triple_drink: 6,
        mud_slick: 8,
      },
      back: {
        energy_drink: 24,
        banana_peel: 2,
        traffic_cone: 2,
        crosswind_gust: 6,
        aero_shield: 8,
        slipstream_magnet: 20,
        peloton_bell: 16,
        decoy_box: 0,
        triple_drink: 20,
        mud_slick: 2,
      },
    });
    expect(ITEM_SPECS).toEqual({
      energy_drink: { superSprintSec: 2.5 },
      banana_peel: { lifetimeSec: 25, spinSec: 1.2, speedMult: 0.4 },
      traffic_cone: { travelDistance: 18, rollSpeed: 18, slowSec: 1, speedMult: 0.5 },
      crosswind_gust: { rangeM: 20, durationSec: 2, force: 18 },
      aero_shield: { durationSec: 6 },
      slipstream_magnet: { durationSec: 3.5, rangeM: 120, speedMult: 1.18 },
    });
  });

  it('maps ranks to front/mid/back and never drops top items for rank 1-2', () => {
    expect(rankGroup(1)).toBe('front');
    expect(rankGroup(2)).toBe('front');
    expect(rankGroup(3)).toBe('mid');
    expect(rankGroup(4)).toBe('mid');
    expect(rankGroup(5)).toBe('mid');
    expect(rankGroup(6)).toBe('back');
    expect(rankGroup(7)).toBe('back');
    expect(rankGroup(8)).toBe('back');
    for (const rank of [1, 2]) {
      const rng = createSeedRng(7 + rank);
      for (let i = 0; i < 500; i++) {
        const id = rollItem(rank, 8, rng);
        expect(ITEM_IDS).toContain(id);
        expect(id).not.toBe('slipstream_magnet');
        expect(id).not.toBe('energy_drink');
        expect(id).not.toBe('peloton_bell');
        expect(id).not.toBe('triple_drink');
      }
    }
  });

  it('matches documented weights within 1 percent over seeded samples', () => {
    // Independent literal weights (not recomputed from ITEM_WEIGHTS).
    const expectedWeights = {
      front: [0, 22, 20, 8, 22, 0, 0, 16, 0, 12],
      mid: [16, 12, 12, 12, 12, 4, 10, 8, 6, 8],
      back: [24, 2, 2, 6, 8, 20, 16, 0, 20, 2],
    } as const;
    for (const group of ['front', 'mid', 'back'] as const) {
      const rank = group === 'front' ? 1 : group === 'mid' ? 4 : 7;
      const rng = createSeedRng(12345);
      const counts: Record<string, number> = {};
      const n = 20000;
      for (let i = 0; i < n; i++) {
        const id = rollItem(rank, 8, rng);
        counts[id] = (counts[id] ?? 0) + 1;
      }
      const weights = expectedWeights[group];
      const totalWeight = weights.reduce((sum, value) => sum + value, 0);
      ITEM_IDS.forEach((id, index) => {
        const expected = weights[index] / totalWeight;
        const actual = (counts[id] ?? 0) / n;
        expect(Math.abs(actual - expected), `${group}:${id}`).toBeLessThan(0.01);
      });
    }
  });

  it('supports deterministic seeded PRNG and clamped roll edges', () => {
    const a = createSeedRng(42);
    const b = createSeedRng(42);
    for (let i = 0; i < 100; i++) {
      const value = a();
      expect(value).toBe(b());
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
    expect(a.seed).toBe(42);
    expect(createSeedRng(42)()).not.toBe(createSeedRng(43)());

    expect(rollItem(1, 8, () => 0)).toBe('banana_peel');
    expect(rollItem(1, 8, () => 1)).toBe('mud_slick');
    expect(rollItem(1, 8, () => Number.NaN)).toBe('banana_peel');
    expect(rollItem(1, 8, () => -1)).toBe('banana_peel');
    expect(rollItem(4, 8, () => 1 - Number.EPSILON)).toBe('mud_slick');
    expect(rollItem(7, 8, () => 1)).toBe('mud_slick');
  });
});

describe('Phase 2 stepRacer state fields', () => {
  it('initializes all Phase 2 fields on the start grid', () => {
    const [r] = createStartGrid(makeFlatMeta(), ['p1'], 2);
    expect(r.pendingItem).toBeNull();
    expect(r.superSprintTimer).toBe(0);
    expect(r.drafting).toBe(false);
    expect(r.magnetTargetId).toBeNull();
    expect(r.magnetTimer).toBe(0);
    expect(r.crosswindTimer).toBe(0);
    expect(r.coneSlowTimer).toBe(0);
    expect(r.itemRollEndsAt).toBeUndefined();
    expect(r.lastConsumedItemSeq).toBe(0);
    expect(r.itemsUsed).toBe(0);
    expect(r.itemHits).toBe(0);
    expect(r.shieldBlocks).toBe(0);
    expect(r.bananaHits).toBe(0);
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

  it('applies draft speed multiplier and sanitises non-finite option', () => {
    const track = makeFlatMeta();
    const draftRacer = createStartGrid(track, ['draft'], 2)[0];
    const normalRacer = createStartGrid(track, ['normal'], 2)[0];
    for (const r of [draftRacer, normalRacer]) {
      r.s = 150;
      r.v = 16;
    }
    for (let i = 0; i < 30; i++) {
      stepRacer(draftRacer, input(), track, DT, 2, { draft: C.DRAFT_SPEED_MULT });
      stepRacer(normalRacer, input(), track, DT, 2, { draft: 1 });
    }
    expect(draftRacer.v).toBeCloseTo(C.BASE_MAX_SPEED * C.DRAFT_SPEED_MULT, 2);
    expect(normalRacer.v).toBeCloseTo(C.BASE_MAX_SPEED, 2);

    const bad = createStartGrid(track, ['bad'], 2)[0];
    bad.s = 150;
    bad.v = 16;
    for (let i = 0; i < 30; i++) stepRacer(bad, input(), track, DT, 2, { draft: Number.NaN });
    expect(bad.v).toBeCloseTo(C.BASE_MAX_SPEED, 2);
  });

  it('applies coneSlow speed multiplier, magnet pull/speed and shield-blocks crosswind', () => {
    const track = makeFlatMeta();
    const slowed = createStartGrid(track, ['slow'], 2)[0];
    slowed.s = 150;
    slowed.v = C.BASE_MAX_SPEED * C.CONE_SPEED_MULT;
    slowed.coneSlowTimer = 1;
    for (let i = 0; i < 10; i++) stepRacer(slowed, input(), track, DT, 2);
    expect(slowed.v).toBeCloseTo(C.BASE_MAX_SPEED * C.CONE_SPEED_MULT, 3);
    expect(slowed.coneSlowTimer).toBeCloseTo(2 / 3, 3);

    const magnet = createStartGrid(track, ['magnet'], 2)[0];
    magnet.s = 150;
    magnet.d = -3;
    magnet.v = 16;
    magnet.magnetTargetId = 'target';
    magnet.magnetTimer = 1;
    for (let i = 0; i < 15; i++) {
      stepRacer(magnet, input(), track, DT, 2, { magnetTargetD: 2 });
    }
    expect(magnet.d).toBeGreaterThan(-2.5);
    expect(magnet.v).toBeCloseTo(C.BASE_MAX_SPEED * C.MAGNET_SPEED_MULT, 2);

    const shielded = createStartGrid(track, ['shield'], 2)[0];
    shielded.s = 150;
    shielded.d = 2;
    shielded.crosswindTimer = 2;
    shielded.shieldTimer = 2;
    for (let i = 0; i < 30; i++) stepRacer(shielded, input(), track, DT, 2);
    expect(Math.abs(shielded.d)).toBeLessThan(2.1);
  });

  it('super sprint expires and resumes normal boost drain and collision push', () => {
    const track = makeFlatMeta();
    const r = createStartGrid(track, ['r'], 2)[0];
    r.s = 150;
    r.v = 16;
    r.boostEnergy = 100;
    r.superSprintTimer = C.ENERGY_DRINK_SUPER_SPRINT_SEC;
    for (let i = 0; i < 90; i++) stepRacer(r, input({ boost: 1 }), track, DT, 2);
    expect(r.superSprintTimer).toBe(0);
    expect(r.boostEnergy).toBeLessThan(100);
    expect(r.boostEnergy).toBeGreaterThanOrEqual(0);

    const racers = createStartGrid(track, ['a', 'b'], 2);
    for (const racer of racers) {
      racer.s = 50;
      racer.d = 0;
      racer.lap = 1;
      racer.v = 10;
    }
    resolveRacerCollisions(racers, track);
    expect(Math.abs(racers[0].vd)).toBeGreaterThan(0);
    expect(Math.abs(racers[1].vd)).toBeGreaterThan(0);
  });

  it('clamps landing energy to 100 and grants air trick bonus at most once per jump', () => {
    const ramp = meta.triggers.find((t) => t.type === 'JUMP_RAMP')!;
    const r = createStartGrid(meta, ['jumper'], 2)[0];
    r.s = ramp.s - (ramp.length ?? 5) / 2 - 0.2;
    r.d = ramp.d;
    r.v = 16;
    r.boostEnergy = 90;
    let sawAir = false;
    let trickAwards = 0;
    for (let i = 0; i < 120; i++) {
      const before = r.boostEnergy;
      stepRacer(r, input({ throttle: 1, boost: 1 }), meta, DT, 2);
      if (r.airborne) sawAir = true;
      if (!r.airborne && sawAir && r.boostEnergy > before) {
        // Landing +25 and at most one +15 trick bonus; never above 100.
        trickAwards += 1;
        expect(r.boostEnergy).toBeLessThanOrEqual(100);
      }
      if (!r.airborne && sawAir && r.boostEnergy >= 100) break;
    }
    expect(sawAir).toBe(true);
    expect(trickAwards).toBeGreaterThanOrEqual(1);
    expect(r.boostEnergy).toBe(100);
  });
});
