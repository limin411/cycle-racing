import { describe, expect, it } from 'vitest';

import { getTrackMeta } from '@cycle-racing/shared';
import { buildMiniMapProjection } from './MiniMap';

describe('MiniMap projection', () => {
  it('projects all track samples inside the padded minimap box', () => {
    const meta = getTrackMeta('graybox_oval');
    const proj = buildMiniMapProjection(meta, 120, 120, 10);
    expect(proj.points.length).toBe(meta.samples.length);
    for (const point of proj.points) {
      expect(point.x).toBeGreaterThanOrEqual(9.5);
      expect(point.x).toBeLessThanOrEqual(110.5);
      expect(point.y).toBeGreaterThanOrEqual(9.5);
      expect(point.y).toBeLessThanOrEqual(110.5);
    }
  });

  it('offsets racers laterally using track right vectors', () => {
    const meta = getTrackMeta('graybox_oval');
    const proj = buildMiniMapProjection(meta, 200, 200, 10);
    const center = proj.project(0, 0);
    const right = proj.project(0, 5);
    expect(Math.hypot(right.x - center.x, right.y - center.y)).toBeGreaterThan(0.5);
  });
});

describe('MiniMap projection edge cases', () => {
  it('handles an empty track gracefully and returns the canvas center fallback', () => {
    const meta = getTrackMeta('graybox_oval');
    const empty = { ...meta, samples: [], sampleCount: 0 };
    const proj = buildMiniMapProjection(empty, 120, 80, 10);
    expect(proj.points).toEqual([]);
    expect(proj.project(10, 2)).toEqual({ x: 62, y: 40 });
  });

  it('clamps usable projection dimensions for tiny canvases or oversized padding', () => {
    const meta = getTrackMeta('graybox_oval');
    const proj = buildMiniMapProjection(meta, 10, 10, 20);
    expect(proj.points.length).toBe(meta.samples.length);
    for (const p of proj.points) {
      expect(Number.isFinite(p.x)).toBe(true);
      expect(Number.isFinite(p.y)).toBe(true);
    }
  });
});
