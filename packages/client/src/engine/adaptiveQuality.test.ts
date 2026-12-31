import { describe, expect, it } from 'vitest';

import { MIN_ADAPTIVE_PIXEL_RATIO, nextPixelRatio } from './adaptiveQuality';

describe('adaptive pixel ratio', () => {
  it('lowers resolution when the frame rate drops below the comfort floor', () => {
    const next = nextPixelRatio({ current: 1.5, fps: 30, cap: 1.5 });
    expect(next).toBeLessThan(1.5);
    expect(next).toBeCloseTo(1.35, 5);
  });

  it('clamps at the minimum ratio and never drops below it', () => {
    expect(nextPixelRatio({ current: MIN_ADAPTIVE_PIXEL_RATIO, fps: 20, cap: 1.5 })).toBe(
      MIN_ADAPTIVE_PIXEL_RATIO,
    );
    expect(nextPixelRatio({ current: 0.85, fps: 20, cap: 1.0 })).toBe(MIN_ADAPTIVE_PIXEL_RATIO);
  });

  it('recovers resolution gradually when there is comfortable headroom', () => {
    const next = nextPixelRatio({ current: 1.0, fps: 60, cap: 1.5 });
    expect(next).toBeGreaterThan(1.0);
    expect(next).toBeCloseTo(1.08, 5);
    expect(nextPixelRatio({ current: 1.48, fps: 60, cap: 1.5 })).toBe(1.5);
  });

  it('keeps the ratio unchanged in the dead band between 42 and 54 fps', () => {
    expect(nextPixelRatio({ current: 1.2, fps: 48, cap: 1.5 })).toBe(1.2);
    expect(nextPixelRatio({ current: 1.2, fps: 42, cap: 1.5 })).toBe(1.2);
    expect(nextPixelRatio({ current: 1.2, fps: 54, cap: 1.5 })).toBe(1.2);
  });

  it('treats invalid input conservatively and respects the cap', () => {
    expect(nextPixelRatio({ current: 1.2, fps: Number.NaN, cap: 1.5 })).toBe(1.2);
    expect(nextPixelRatio({ current: 2.0, fps: 48, cap: 1.5 })).toBe(1.5);
    expect(nextPixelRatio({ current: 1.2, fps: 60, cap: 0.9 })).toBe(0.9);
  });
});
