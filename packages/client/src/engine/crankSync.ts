/**
 * Crank / pedal synchronisation helpers (pure, unit-tested).
 *
 * The vehicle clips are authored so that the rider's feet sit on the pedals
 * when the crank angle equals `2*pi * clipTime / clipDuration` for the three
 * pedalling clips (Pedal_Sit / Pedal_Sprint / Aero_Tuck) and the fixed neutral
 * angle for the clips where the crank stands still (Jump_Air / Hit_Spin /
 * Celebrate).  The view derives the crank rotation from these functions so the
 * pedals always stay under the feet, even across posture changes.
 */

export const NEUTRAL_CRANK_ANGLE = Math.PI / 2;

const TWO_PI = Math.PI * 2;

/** Smallest angular window that already counts as "neutral" (radians). */
const NEUTRAL_TOLERANCE = 0.25;

/** Crank angle (radians) for a clip time; wraps for looping clips. */
export function crankAngleForClipTime(time: number, duration: number): number {
  if (!Number.isFinite(time) || !Number.isFinite(duration) || duration <= 0) return 0;
  const wrapped = ((time % duration) + duration) % duration;
  return (wrapped / duration) * TWO_PI;
}

/** Clip time that matches a crank angle (inverse of {@link crankAngleForClipTime}). */
export function clipTimeForCrankAngle(angle: number, duration: number): number {
  if (!Number.isFinite(angle) || !Number.isFinite(duration) || duration <= 0) return 0;
  const wrapped = ((angle % TWO_PI) + TWO_PI) % TWO_PI;
  return (wrapped / TWO_PI) * duration;
}

/**
 * Ease the crank forward to the neutral angle used by the non-pedalling clips.
 * Rotation is forward only (like a freewheel spinning down) and stops at the
 * neutral angle; an angle that is already within {@link NEUTRAL_TOLERANCE}
 * past neutral is left untouched instead of spinning a whole turn.
 */
export function settleCrankAngle(angle: number, dt: number, rate = 12): number {
  if (!Number.isFinite(angle)) return NEUTRAL_CRANK_ANGLE;
  const wrapped = ((angle % TWO_PI) + TWO_PI) % TWO_PI;
  let delta = NEUTRAL_CRANK_ANGLE - wrapped;
  if (delta < 0) delta += TWO_PI;
  if (delta > TWO_PI - NEUTRAL_TOLERANCE) return wrapped;
  const step = Number.isFinite(dt) && dt > 0 ? dt * rate : 0;
  if (delta <= step) return NEUTRAL_CRANK_ANGLE;
  return wrapped + step;
}
