/**
 * Gentle rubber-banding top-speed multiplier (01 §2.2, 06 §5 T2.3).
 * Trailing > 80 m ramps to at most +6%; leading > 100 m ramps down to at most -3%.
 */
import {
  RUBBER_BAND_LEAD_MAX,
  RUBBER_BAND_LEAD_START_M,
  RUBBER_BAND_TRAIL_MAX,
  RUBBER_BAND_TRAIL_START_M,
} from './constants.js';
import { clamp } from '../track/spline.js';

const TRAIL_RAMP_M = 80;
const LEAD_RAMP_M = 100;

export function computeRubberBand(
  selfProgress: number,
  leaderProgress: number,
  enabled: boolean,
): number {
  if (!enabled) return 1;
  if (!Number.isFinite(selfProgress) || !Number.isFinite(leaderProgress)) return 1;
  const gap = leaderProgress - selfProgress;
  if (gap > RUBBER_BAND_TRAIL_START_M) {
    const t = clamp((gap - RUBBER_BAND_TRAIL_START_M) / TRAIL_RAMP_M, 0, 1);
    return 1 + (RUBBER_BAND_TRAIL_MAX - 1) * t;
  }
  if (gap < -RUBBER_BAND_LEAD_START_M) {
    const t = clamp((-gap - RUBBER_BAND_LEAD_START_M) / LEAD_RAMP_M, 0, 1);
    return 1 + (RUBBER_BAND_LEAD_MAX - 1) * t;
  }
  return 1;
}
