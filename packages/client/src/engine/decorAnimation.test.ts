import { describe, expect, it } from 'vitest';

import type { TrackInstance, TrackMeta } from '@cycle-racing/shared';

import {
  decorDrivePose,
  decorInstancePose,
  decorWaveAngle,
  decorBobOffset,
  decorDriftOffset,
} from './decorAnimation';

function straightTrack(): TrackMeta {
  const step = 10;
  const count = 10;
  const samples = Array.from({ length: count }, (_, i) => ({
    s: i * step,
    pos: [0, 0, i * step] as [number, number, number],
    tangent: [0, 0, 1] as [number, number, number],
    right: [-1, 0, 0] as [number, number, number],
    up: [0, 1, 0] as [number, number, number],
    roadWidth: 10,
    shoulderWidth: 2.5,
    slope: 0,
    bank: 0,
    curvature: 0,
  }));
  return {
    schemaVersion: 1,
    id: 'test_track',
    displayName: 'test',
    modelFile: 'track.glb',
    totalLength: step * count,
    sampleCount: count,
    sampleStep: step,
    defaultShoulderWidth: 2.5,
    defaultLaps: 2,
    skyPreset: 'sunny_day',
    samples,
    triggers: [],
    instances: {},
  };
}

function instance(anim?: TrackInstance['anim']): TrackInstance {
  return { pos: [5, 2, 7], quat: [0, 0, 0, 1], scale: [1, 1, 1], anim };
}

describe('decorBobOffset', () => {
  it('bobs vertically with the given amplitude, frequency and phase', () => {
    const anim = { kind: 'bob' as const, speed: 0.5, amp: 0.4, phase: 0 };
    expect(decorBobOffset(anim, 0).dy).toBeCloseTo(0, 6);
    expect(decorBobOffset(anim, 0.5).dy).toBeCloseTo(0.4, 6); // quarter period
    expect(decorBobOffset(anim, 1).dy).toBeCloseTo(0, 6);
    expect(decorBobOffset(anim, 1.5).dy).toBeCloseTo(-0.4, 6);
    expect(decorBobOffset(anim, 2).dy).toBeCloseTo(0, 6);
  });

  it('rocks slightly out of phase with the bob and falls back to defaults', () => {
    const anim = { kind: 'bob' as const, speed: 0.5, amp: 0.4, phase: 0 };
    expect(decorBobOffset(anim, 0).roll).not.toBeCloseTo(0, 3);
    const fallback = decorBobOffset({ kind: 'bob' }, 0.25);
    expect(Number.isFinite(fallback.dy)).toBe(true);
    expect(Number.isFinite(fallback.roll)).toBe(true);
    const sanitized = decorBobOffset({ kind: 'bob', speed: Number.NaN, amp: Number.NaN, phase: Number.NaN }, 1);
    expect(Number.isFinite(sanitized.dy)).toBe(true);
    expect(Math.abs(sanitized.dy)).toBeLessThanOrEqual(0.25 + 1e-9);
  });
});

describe('decorDriftOffset', () => {
  it('drifts horizontally without touching height', () => {
    const anim = { kind: 'drift' as const, speed: 0.1, amp: 6, phase: 0 };
    const start = decorDriftOffset(anim, 0);
    expect(start.dx).toBeCloseTo(0, 6);
    expect(start.dz).toBeCloseTo(6 * 0.6, 6);
    const later = decorDriftOffset(anim, 2.5);
    expect(later.dx).toBeCloseTo(6, 6);
    expect(Math.hypot(later.dx, later.dz)).toBeLessThanOrEqual(6.0001);
  });
});

describe('decorWaveAngle', () => {
  it('swings the arm symmetrically around zero', () => {
    const anim = { kind: 'wave' as const, speed: 1, amp: 0.5, phase: 0 };
    expect(decorWaveAngle(anim, 0)).toBeCloseTo(0, 6);
    expect(decorWaveAngle(anim, 0.25)).toBeCloseTo(0.5, 6);
    expect(decorWaveAngle(anim, 0.75)).toBeCloseTo(-0.5, 6);
    expect(decorWaveAngle({ kind: 'wave' }, 0.1)).toBeGreaterThan(0);
  });
});

describe('decorDrivePose', () => {
  const meta = straightTrack();

  it('drives along the centreline with a lateral offset and wraps around the lap', () => {
    const anim = { kind: 'drive' as const, speed: 10, phase: 5, offset: -8, dir: 1 };
    const start = decorDrivePose(anim, 0, meta, instance().pos, instance().quat);
    expect(start.pos[0]).toBeCloseTo(8, 3); // right vector is -X, so d = -8 is +8
    expect(start.pos[2]).toBeCloseTo(5, 3);
    const later = decorDrivePose(anim, 3, meta, instance().pos, instance().quat);
    expect(later.pos[2]).toBeCloseTo(35, 3);
    const wrapped = decorDrivePose(anim, 9.7, meta, instance().pos, instance().quat);
    expect(wrapped.pos[2]).toBeCloseTo(2, 3); // 5 + 97 = 102 -> wraps to 2
  });

  it('faces the travel direction and flips when driving against the racers', () => {
    const forward = decorDrivePose({ kind: 'drive', speed: 10, phase: 0, offset: 0, dir: 1 }, 0, meta, [0, 0, 0], [0, 0, 0, 1]);
    const backward = decorDrivePose({ kind: 'drive', speed: 10, phase: 0, offset: 0, dir: -1 }, 0, meta, [0, 0, 0], [0, 0, 0, 1]);
    // forward model axis (+Z) must map to +Z for dir=+1 and to -Z for dir=-1
    const rotate = (q: number[], v: [number, number, number]) => {
      const [x, y, z, w] = q;
      const [vx, vy, vz] = v;
      const tx = 2 * (y * vz - z * vy);
      const ty = 2 * (z * vx - x * vz);
      const tz = 2 * (x * vy - y * vx);
      return [vx + w * tx + (y * tz - z * ty), vy + w * ty + (z * tx - x * tz), vz + w * tz + (x * ty - y * tx)];
    };
    expect(rotate(forward.quat, [0, 0, 1])[2]).toBeCloseTo(1, 3);
    expect(rotate(backward.quat, [0, 0, 1])[2]).toBeCloseTo(-1, 3);
  });

  it('keeps the static placement when there is no track metadata', () => {
    const pose = decorDrivePose({ kind: 'drive', speed: 10 }, 1, null, [1, 2, 3], [0, 0, 0, 1]);
    expect(pose.pos).toEqual([1, 2, 3]);
    expect(pose.quat).toEqual([0, 0, 0, 1]);
  });
});

describe('decorInstancePose', () => {
  const meta = straightTrack();

  it('leaves static instances untouched', () => {
    const base = instance();
    expect(decorInstancePose(base, 3.3, meta)).toEqual({ pos: base.pos, quat: base.quat });
  });

  it('applies bob and drift offsets to the static placement', () => {
    const bob = decorInstancePose(instance({ kind: 'bob', speed: 0.5, amp: 0.4 }), 0.5, meta);
    expect(bob.pos[1]).toBeCloseTo(2.4, 6);
    expect(bob.pos[0]).toBeCloseTo(5, 6);
    const drift = decorInstancePose(instance({ kind: 'drift', speed: 0.1, amp: 6 }), 2.5, meta);
    expect(drift.pos[0]).toBeCloseTo(11, 6);
    expect(drift.pos[1]).toBeCloseTo(2, 6);
  });

  it('replaces the placement for driving instances', () => {
    const pose = decorInstancePose(instance({ kind: 'drive', speed: 10, phase: 20, offset: 0, dir: 1 }), 0, meta);
    expect(pose.pos[2]).toBeCloseTo(20, 3);
  });

  it('ignores unknown animation kinds', () => {
    const base = instance({ kind: 'teleport' as never });
    expect(decorInstancePose(base, 1, meta)).toEqual({ pos: base.pos, quat: base.quat });
  });
});
