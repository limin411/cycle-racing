import { describe, expect, it } from 'vitest';
import {
  NEUTRAL_CRANK_ANGLE,
  clipTimeForCrankAngle,
  crankAngleForClipTime,
  settleCrankAngle,
} from './crankSync';

describe('crankAngleForClipTime', () => {
  it('maps one clip loop to one crank revolution', () => {
    expect(crankAngleForClipTime(0, 1)).toBeCloseTo(0, 6);
    expect(crankAngleForClipTime(0.25, 1)).toBeCloseTo(Math.PI / 2, 6);
    expect(crankAngleForClipTime(0.5, 1)).toBeCloseTo(Math.PI, 6);
    expect(crankAngleForClipTime(1, 1)).toBeCloseTo(0, 6);
    expect(crankAngleForClipTime(1.25, 1)).toBeCloseTo(Math.PI / 2, 6);
    expect(crankAngleForClipTime(0.125, 0.5)).toBeCloseTo(Math.PI / 2, 6);
  });

  it('wraps negative times and tolerates invalid input', () => {
    expect(crankAngleForClipTime(-0.25, 1)).toBeCloseTo((3 * Math.PI) / 2, 6);
    expect(crankAngleForClipTime(Number.NaN, 1)).toBe(0);
    expect(crankAngleForClipTime(0.5, 0)).toBe(0);
    expect(crankAngleForClipTime(0.5, Number.POSITIVE_INFINITY)).toBe(0);
  });
});

describe('clipTimeForCrankAngle', () => {
  it('is the inverse of crankAngleForClipTime for angles in one turn', () => {
    for (const angle of [0, 0.3, Math.PI / 2, Math.PI, 5.9]) {
      expect(crankAngleForClipTime(clipTimeForCrankAngle(angle, 0.667), 0.667)).toBeCloseTo(angle, 6);
    }
    expect(clipTimeForCrankAngle(Math.PI / 2, 1)).toBeCloseTo(0.25, 6);
    expect(clipTimeForCrankAngle(2 * Math.PI + Math.PI, 0.5)).toBeCloseTo(0.25, 6);
    expect(clipTimeForCrankAngle(-Math.PI / 2, 1)).toBeCloseTo(0.75, 6);
    expect(clipTimeForCrankAngle(Number.NaN, 1)).toBe(0);
    expect(clipTimeForCrankAngle(1, 0)).toBe(0);
  });
});

describe('settleCrankAngle', () => {
  it('keeps an already neutral crank still', () => {
    expect(settleCrankAngle(NEUTRAL_CRANK_ANGLE, 0.016)).toBeCloseTo(NEUTRAL_CRANK_ANGLE, 6);
    expect(settleCrankAngle(NEUTRAL_CRANK_ANGLE + 2 * Math.PI, 0.016)).toBeCloseTo(NEUTRAL_CRANK_ANGLE, 6);
  });

  it('does not spin a whole turn when the crank is just past neutral', () => {
    const justPast = NEUTRAL_CRANK_ANGLE + 0.05;
    expect(settleCrankAngle(justPast, 1)).toBeCloseTo(justPast, 6);
  });

  it('rotates forward and stops exactly at neutral', () => {
    const first = settleCrankAngle(0, 0.1);
    expect(first).toBeGreaterThan(0);
    expect(first).toBeLessThan(NEUTRAL_CRANK_ANGLE);
    let angle = 0;
    for (let i = 0; i < 200; i += 1) {
      const next = settleCrankAngle(angle, 1 / 60);
      expect(next).toBeGreaterThanOrEqual(angle - 1e-9);
      angle = next;
    }
    expect(angle).toBeCloseTo(NEUTRAL_CRANK_ANGLE, 6);
    expect(settleCrankAngle(0, 10)).toBeCloseTo(NEUTRAL_CRANK_ANGLE, 6);
  });

  it('treats non-positive or invalid time steps as no movement', () => {
    expect(settleCrankAngle(0, 0)).toBe(0);
    expect(settleCrankAngle(0, -1)).toBe(0);
    expect(settleCrankAngle(0, Number.NaN)).toBe(0);
    expect(settleCrankAngle(Number.NaN, 0.016)).toBe(NEUTRAL_CRANK_ANGLE);
  });
});
