/**
 * Small, pure dynamic-resolution helper for phones.  Full visual effects stay
 * enabled; if the frame rate falls below the comfort floor we gently lower the
 * render pixel ratio, then recover it once there is headroom again.
 */

export const MIN_ADAPTIVE_PIXEL_RATIO = 0.8;
export const ADAPTIVE_FPS_LOW = 42;
export const ADAPTIVE_FPS_HIGH = 54;
const STEP_DOWN = 0.15;
const STEP_UP = 0.08;

export interface AdaptivePixelRatioInput {
  current: number;
  fps: number;
  cap: number;
}

export function nextPixelRatio({ current, fps, cap }: AdaptivePixelRatioInput): number {
  const max = Math.max(MIN_ADAPTIVE_PIXEL_RATIO, Math.min(3, Number.isFinite(cap) ? cap : 1));
  if (Number.isFinite(current) && current > max) return max;
  const base = Number.isFinite(current) && current > 0 ? current : max;
  if (!Number.isFinite(fps) || fps <= 0) return Math.min(max, Math.max(MIN_ADAPTIVE_PIXEL_RATIO, base));
  let next = base;
  if (fps < ADAPTIVE_FPS_LOW) next = base - STEP_DOWN;
  else if (fps > ADAPTIVE_FPS_HIGH) next = base + STEP_UP;
  return Math.min(max, Math.max(MIN_ADAPTIVE_PIXEL_RATIO, Math.round(next * 1000) / 1000));
}
