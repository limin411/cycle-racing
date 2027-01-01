import { describe, expect, it } from 'vitest';

import {
  FINISH_SLOW_MO_DURATION_SEC,
  FINISH_SLOW_MO_SCALE,
  computeItemSlotState,
  computeRankDelta,
  nextSlowMoTimer,
} from './hudState';

describe('HUD item slot state machine', () => {
  it('transitions empty -> rolling -> ready and uses itemRollEndsAtServerTime for progress', () => {
    const empty = computeItemSlotState(null, null, null, 1000);
    expect(empty).toMatchObject({ mode: 'empty', itemId: null, rolling: false, progress: 0 });
    expect(computeItemSlotState(null, null, null, 1100).key).toBe(empty.key);

    const rollingStart = computeItemSlotState(null, 'banana_peel', 2200, 1000);
    expect(rollingStart).toMatchObject({
      mode: 'rolling',
      itemId: 'banana_peel',
      rolling: true,
      remainingMs: 1200,
      progress: 0,
    });
    const rollingMid = computeItemSlotState(null, 'banana_peel', 2200, 1600);
    expect(rollingMid.remainingMs).toBe(600);
    expect(rollingMid.progress).toBeCloseTo(0.5, 6);
    const rollingExpired = computeItemSlotState(null, 'banana_peel', 2200, 3000);
    expect(rollingExpired.remainingMs).toBe(0);
    expect(rollingExpired.progress).toBe(1);

    const ready = computeItemSlotState('banana_peel', null, null, 3000);
    expect(ready).toMatchObject({
      mode: 'ready',
      itemId: 'banana_peel',
      charges: 1,
      rolling: false,
      remainingMs: 0,
      progress: 1,
    });
    expect(ready.key).not.toBe(rollingStart.key);

    const triple3 = computeItemSlotState('triple_drink', null, null, 3000, 3);
    const triple2 = computeItemSlotState('triple_drink', null, null, 3000, 2);
    expect(triple3.charges).toBe(3);
    expect(triple2.charges).toBe(2);
    expect(triple3.key).not.toBe(triple2.key);
  });

  it('handles missing/non-finite roll timestamps safely', () => {
    const rolling = computeItemSlotState(null, 'aero_shield', null, 1000);
    expect(rolling).toMatchObject({
      mode: 'rolling',
      itemId: 'aero_shield',
      rolling: true,
      remainingMs: 0,
      progress: 0,
    });
    expect(
      computeItemSlotState(null, 'aero_shield', Number.NaN, Number.NaN).mode,
    ).toBe('rolling');
    // held item always takes precedence over pending during transitions
    expect(computeItemSlotState('aero_shield', 'banana_peel', 2200, 1000).mode).toBe('ready');
  });
});

describe('HUD rank delta state machine', () => {
  it('emits positive delta on rank up, negative on rank down and ignores first/non-racing', () => {
    expect(computeRankDelta(null, 1, 'racing')).toBeNull();
    expect(computeRankDelta(2, 2, 'racing')).toBeNull();
    expect(computeRankDelta(3, 1, 'racing')).toBe(2);
    expect(computeRankDelta(1, 4, 'racing')).toBe(-3);
    expect(computeRankDelta(3, 1, 'countdown')).toBeNull();
    expect(computeRankDelta(3, 1, 'results')).toBeNull();
    expect(computeRankDelta(Number.NaN, 1, 'racing')).toBeNull();
  });
});

describe('finish slow-motion timer', () => {
  it('scales visual time for the bounded finish window and then resets', () => {
    expect(FINISH_SLOW_MO_DURATION_SEC).toBeGreaterThan(0);
    expect(FINISH_SLOW_MO_SCALE).toBeGreaterThan(0);
    expect(FINISH_SLOW_MO_SCALE).toBeLessThan(1);
    const first = nextSlowMoTimer(FINISH_SLOW_MO_DURATION_SEC, 0.1);
    expect(first.scale).toBe(FINISH_SLOW_MO_SCALE);
    expect(first.remaining).toBeCloseTo(FINISH_SLOW_MO_DURATION_SEC - 0.1, 6);
    let remaining = first.remaining;
    for (let i = 0; i < 10; i++) remaining = nextSlowMoTimer(remaining, 0.1).remaining;
    expect(remaining).toBe(0);
    expect(nextSlowMoTimer(remaining, 0.1).scale).toBe(1);
    expect(nextSlowMoTimer(0, 0.1)).toEqual({ remaining: 0, scale: 1 });
  });
});
