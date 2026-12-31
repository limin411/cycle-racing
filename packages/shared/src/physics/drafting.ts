/**
 * Drafting (slipstream) and corner-charge rules (01 §1.2, 06 §5 T2.3).
 * Pure functions shared by server authority and client prediction.
 */
import {
  CORNER_CHARGE_INNER_MIN,
  CORNER_CHARGE_MIN_CURVATURE,
  CORNER_CHARGE_MIN_SPEED_FRAC,
  BASE_MAX_SPEED,
  DRAFT_ENERGY_PER_SEC,
  DRAFT_MAX_DISTANCE,
  DRAFT_MAX_LATERAL,
  DRAFT_MIN_DISTANCE,
  DRAFT_SPEED_MULT,
} from './constants.js';
import { shortestSignedDeltaS, type TrackSample } from '../track/spline.js';

export interface DraftableRacer {
  id: string;
  s: number;
  d: number;
  finished?: boolean;
}

export interface DraftEligibilityState {
  id: string;
  s: number;
  d: number;
  shieldTimer: number;
  finished?: boolean;
}

export interface DraftResult {
  active: boolean;
  speedMult: number;
  energyPerSec: number;
}

/**
 * True when `self` follows another unfinished racer 2~14 m ahead with lateral
 * separation strictly below 1.4 m. Shielded racers are always considered
 * drafting (aero shield rule).
 */
export function isDrafting(
  self: DraftEligibilityState | DraftableRacer,
  field: readonly DraftableRacer[],
  totalLength: number,
): boolean {
  if (self.finished) return false;
  if ('shieldTimer' in self && self.shieldTimer > 0) return true;
  for (const other of field) {
    if (other.id === self.id || other.finished) continue;
    const ahead = shortestSignedDeltaS(self.s, other.s, totalLength);
    if (ahead < DRAFT_MIN_DISTANCE || ahead > DRAFT_MAX_DISTANCE) continue;
    if (Math.abs(other.d - self.d) < DRAFT_MAX_LATERAL) return true;
  }
  return false;
}

/** Compute drafting speed multiplier and energy gain per second. */
export function computeDraft(
  self: DraftEligibilityState,
  field: readonly DraftableRacer[],
  totalLength: number,
): DraftResult {
  const active = isDrafting(self, field, totalLength);
  return {
    active,
    speedMult: active ? DRAFT_SPEED_MULT : 1,
    energyPerSec: active ? DRAFT_ENERGY_PER_SEC : 0,
  };
}

export interface CornerChargeState {
  d: number;
  v: number;
  spinTimer?: number;
  airborne?: boolean;
  finished?: boolean;
}

/** Precise high-speed inner-line cornering grants +10 energy/s. */
export function isCornerCharging(state: CornerChargeState, sample: TrackSample): boolean {
  if (state.finished) return false;
  if ((state.spinTimer ?? 0) > 0 || state.airborne) return false;
  if (Math.abs(sample.curvature) < CORNER_CHARGE_MIN_CURVATURE) return false;
  if (state.v < BASE_MAX_SPEED * CORNER_CHARGE_MIN_SPEED_FRAC) return false;
  if (Math.abs(state.d) < CORNER_CHARGE_INNER_MIN) return false;
  // Right turn kappa > 0, inner line d > 0; left turn kappa < 0, inner line d < 0.
  return sample.curvature * state.d > 0;
}
