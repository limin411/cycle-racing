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
