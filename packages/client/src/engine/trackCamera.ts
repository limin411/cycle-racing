/**
 * Road-following chase camera heading (v1 feel).
 *
 * With lane steering the bike body angles up to ~30° away from the road while
 * changing lanes. Following the raw body heading makes the whole view swing on
 * every lane change, so the chase camera follows the track tangent nearest to
 * the focused racer instead (exactly like v1), falling back to the body heading
 * when the rider faces far away from the road direction (spins, wrong way).
 */
import type { TrackMeta } from '@cycle-racing/shared';

export interface TrackHeadingHint {
  idx: number;
}

export interface CameraTrackFrame {
  /** Nearest centerline sample position (variant-aware, world XZ/Y). */
  pos: [number, number, number];
  /** Smoothed unit travel tangent (XZ). */
  tangent: [number, number, number];
  /** Unit screen-right vector (`tangent × up` = `(-tz, 0, tx)`). */
  right: [number, number, number];
  /** Heading of `tangent` as `atan2(x, z)`. */
  yaw: number;
  /** Signed lateral offset of `(x, z)` from centerline along `right` (m). */
  d: number;
}

/** Variant-aware nearest track frame around `(x, z)` for v1-style chase camera rigging. */
export function trackFrameAtPoint(
  meta: TrackMeta | null | undefined,
  layoutVariant: string,
  x: number,
  z: number,
  hint: TrackHeadingHint,
): CameraTrackFrame | null {
  const samples = meta?.samples;
  const n = samples?.length ?? 0;
  if (!samples || n < 8) return null;
  const mirror = layoutVariant === 'mirror' ? -1 : 1;
  const dir = layoutVariant === 'reverse' ? -1 : 1;
  const distSq = (i: number): number => {
    const p = samples[i].pos;
    const dx = x - p[0] * mirror;
    const dz = z - p[2];
    return dx * dx + dz * dz;
  };
  let best = -1;
  let bestD = Number.POSITIVE_INFINITY;
  if (hint.idx >= 0 && hint.idx < n) {
    const window = Math.min(40, Math.floor(n / 2));
    for (let k = -window; k <= window; k += 1) {
      const i = (((hint.idx + k) % n) + n) % n;
      const d2 = distSq(i);
      if (d2 < bestD) {
        bestD = d2;
        best = i;
      }
    }
  }
  if (best < 0 || bestD > 18 * 18) {
    for (let i = 0; i < n; i += 1) {
      const d2 = distSq(i);
      if (d2 < bestD) {
        bestD = d2;
        best = i;
      }
    }
  }
  hint.idx = best;
  // Average a few samples ahead/behind for a smooth heading through corners.
  let sx = 0;
  let sz = 0;
  for (let k = -2; k <= 4; k += 1) {
    const t = samples[(((best + dir * k) % n) + n) % n].tangent;
    sx += t[0] * mirror * dir;
    sz += t[2] * dir;
  }
  const len = Math.hypot(sx, sz) || 1;
  const tx = sx / len;
  const tz = sz / len;
  const rx = -tz;
  const rz = tx;
  const sp = samples[best].pos;
  const px = sp[0] * mirror;
  const py = sp[1];
  const pz = sp[2];
  return {
    pos: [px, py, pz],
    tangent: [tx, 0, tz],
    right: [rx, 0, rz],
    yaw: Math.atan2(tx, tz),
    d: (x - px) * rx + (z - pz) * rz,
  };
}

/** Track tangent yaw (atan2(x, z)) nearest to world point (x, z), variant aware. */
export function trackHeadingNear(
  meta: TrackMeta | null | undefined,
  layoutVariant: string,
  x: number,
  z: number,
  hint: TrackHeadingHint,
): number | null {
  return trackFrameAtPoint(meta, layoutVariant, x, z, hint)?.yaw ?? null;
}

export function wrapAngle(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

/**
 * Chase-camera target yaw: road heading when the rider roughly faces down the
 * road, otherwise the body heading.
 */
export function resolveChaseYaw(bodyYaw: number, roadYaw: number | null, maxDiffRad = 1.2): number {
  if (roadYaw === null) return bodyYaw;
  return Math.abs(wrapAngle(roadYaw - bodyYaw)) <= maxDiffRad ? roadYaw : bodyYaw;
}

/** Exponential angle smoothing that takes the short way around. */
export function smoothAngle(current: number, target: number, alpha: number): number {
  if (!Number.isFinite(current)) return target;
  return wrapAngle(current + wrapAngle(target - current) * Math.min(1, Math.max(0, alpha)));
}
