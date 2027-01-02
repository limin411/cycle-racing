import { getTrackMeta } from '@cycle-racing/shared';
import { describe, expect, it } from 'vitest';
import { resolveChaseYaw, smoothAngle, trackFrameAtPoint, trackHeadingNear, wrapAngle } from './trackCamera';

describe('road-following chase camera heading', () => {
  const meta = getTrackMeta('sunny_seaside');
  const n = meta.samples.length;

  it('returns the local track tangent heading next to the road (normal/mirror/reverse)', () => {
    for (const idx of [0, Math.floor(n / 3), Math.floor((2 * n) / 3)]) {
      const s = meta.samples[idx];
      const expected = Math.atan2(s.tangent[0], s.tangent[2]);
      const yaw = trackHeadingNear(meta, 'normal', s.pos[0] + s.right[0] * 3, s.pos[2] + s.right[2] * 3, {
        idx: -1,
      });
      expect(Math.abs(wrapAngle(yaw! - expected))).toBeLessThan(0.25);

      const mirrored = trackHeadingNear(meta, 'mirror', -s.pos[0], s.pos[2], { idx: -1 });
      expect(Math.abs(wrapAngle(mirrored! - Math.atan2(-s.tangent[0], s.tangent[2])))).toBeLessThan(0.25);

      const reversed = trackHeadingNear(meta, 'reverse', s.pos[0], s.pos[2], { idx: -1 });
      expect(Math.abs(wrapAngle(reversed! - wrapAngle(expected + Math.PI)))).toBeLessThan(0.25);
    }
  });

  it('returns orthonormal track frame with accurate signed lateral offset d', () => {
    const s = meta.samples[10];
    const tf = trackFrameAtPoint(meta, 'normal', s.pos[0] + s.right[0] * 3.5, s.pos[2] + s.right[2] * 3.5, {
      idx: -1,
    })!;
    expect(tf).not.toBeNull();
    expect(Math.hypot(tf.tangent[0], tf.tangent[2])).toBeCloseTo(1, 5);
    expect(Math.hypot(tf.right[0], tf.right[2])).toBeCloseTo(1, 5);
    expect(tf.tangent[0] * tf.right[0] + tf.tangent[2] * tf.right[2]).toBeCloseTo(0, 5);
    expect(tf.d).toBeCloseTo(3.5, 0.25);

    const tfMirror = trackFrameAtPoint(
      meta,
      'mirror',
      -s.pos[0] - s.right[0] * 2.5,
      s.pos[2] + s.right[2] * 2.5,
      {
        idx: -1,
      },
    )!;
    expect(Math.abs(tfMirror.d)).toBeCloseTo(2.5, 0.25);
  });

  it('keeps the road heading during a lane change but follows the body when spun around', () => {
    expect(resolveChaseYaw(0.3, 0)).toBe(0);
    expect(resolveChaseYaw(Math.PI, 0)).toBe(Math.PI);
    expect(resolveChaseYaw(0.5, null)).toBe(0.5);
  });

  it('smooths angles the short way around the ±π seam', () => {
    const next = smoothAngle(Math.PI - 0.1, -Math.PI + 0.1, 0.5);
    expect(Math.abs(Math.abs(next) - Math.PI)).toBeLessThan(0.01);
    expect(smoothAngle(Number.NaN, 1.2, 0.1)).toBe(1.2);
  });
});
