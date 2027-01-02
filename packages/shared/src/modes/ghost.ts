/**
 * v0.4 mode helpers: Ghost replay quantization/interpolation, Party Chaos events,
 * and Team Battle scoring (09-product-roadmap.md §3.3, 12-v0.4 §1).
 */
import type {
  ChaosEventId,
  GhostFrame,
  ItemId,
  MechaItemId,
  Posture,
  RaceResultRow,
  TeamBattleSummary,
  TeamId,
} from '../protocol/messages.js';
import { pointsForRank } from '../protocol/messages.js';
import { shortestSignedDeltaS, wrapArcLength } from '../track/spline.js';

export const GHOST_SAMPLE_HZ = 10;
export const GHOST_MAX_FRAMES = 1800; // 3 minutes at 10 Hz
export const CHAOS_EVENT_INTERVAL_SEC = 25;
export const CHAOS_RESPAWN_MS = 2000;

export const CHAOS_EVENTS: readonly ChaosEventId[] = [
  'crosswind_storm',
  'tailwind_frenzy',
  'banana_rain',
];

export const SPACE_CHAOS_EVENTS: readonly ChaosEventId[] = [
  'solar_storm',
  'ion_surge',
  'space_mine_rain',
];

export const MECHA_CHAOS_ITEM_WEIGHTS: Record<MechaItemId, number> = {
  hyper_bazooka: 22,
  funnel_barrage: 16,
  ifield_shield: 10,
  emp_pulse: 16,
  trans_am: 14,
  space_mine: 8,
  gravity_well: 8,
  stealth_mirage: 6,
};

export function rollMechaChaosItem(rng: () => number): MechaItemId {
  const entries = Object.entries(MECHA_CHAOS_ITEM_WEIGHTS) as Array<[MechaItemId, number]>;
  const total = entries.reduce((sum, [, w]) => sum + w, 0);
  const raw = rng();
  const clamped = Number.isFinite(raw) ? Math.min(1, Math.max(0, raw)) : 0;
  let target = clamped * total;
  for (const [id, weight] of entries) {
    if (weight <= 0) continue;
    target -= weight;
    if (target <= 0) return id;
  }
  return 'hyper_bazooka';
}

/** High-energy weights used when RoomConfig.mode === 'party_chaos'. */
export const CHAOS_ITEM_WEIGHTS: Record<ItemId, number> = {
  energy_drink: 6,
  banana_peel: 8,
  traffic_cone: 6,
  crosswind_gust: 8,
  aero_shield: 4,
  slipstream_magnet: 6,
  peloton_bell: 8,
  decoy_box: 6,
  triple_drink: 8,
  mud_slick: 6,
  mega_bump: 8,
  item_swap: 6,
  spring_pad: 6,
  sugar_pulse: 6,
  magnet_confetti: 4,
  ghost_soda: 4,
};

export function rollChaosItem(rng: () => number): ItemId {
  const entries = Object.entries(CHAOS_ITEM_WEIGHTS) as Array<[ItemId, number]>;
  const total = entries.reduce((sum, [, w]) => sum + w, 0);
  const raw = rng();
  const clamped = Number.isFinite(raw) ? Math.min(1, Math.max(0, raw)) : 0;
  let target = clamped * total;
  for (const [id, weight] of entries) {
    if (weight <= 0) continue;
    target -= weight;
    if (target <= 0) return id;
  }
  return 'triple_drink';
}

export function quantizeGhostFrame(input: {
  tMs: number;
  s: number;
  d: number;
  h: number;
  steer: number;
  posture: Posture;
}): GhostFrame {
  return {
    tMs: Math.max(0, Math.round(input.tMs)),
    s: Math.round(input.s * 100) / 100,
    d: Math.round(input.d * 100) / 100,
    h: Math.round(Math.max(0, input.h) * 100) / 100,
    steer: Math.round(Math.max(-1, Math.min(1, input.steer)) * 100) / 100,
    posture: input.posture,
  };
}

export function interpolateGhostFrame(
  frames: readonly GhostFrame[],
  elapsedMs: number,
  trackLength: number,
): GhostFrame | null {
  if (frames.length === 0) return null;
  if (elapsedMs <= frames[0]!.tMs) return frames[0]!;
  const last = frames[frames.length - 1]!;
  if (elapsedMs >= last.tMs) return last;
  let lo = 0;
  let hi = frames.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (frames[mid]!.tMs <= elapsedMs) lo = mid;
    else hi = mid;
  }
  const a = frames[lo]!;
  const b = frames[hi]!;
  const span = Math.max(1, b.tMs - a.tMs);
  const alpha = Math.max(0, Math.min(1, (elapsedMs - a.tMs) / span));
  const ds = shortestSignedDeltaS(a.s, b.s, trackLength);
  return {
    tMs: elapsedMs,
    s: wrapArcLength(a.s + ds * alpha, trackLength),
    d: a.d + (b.d - a.d) * alpha,
    h: a.h + (b.h - a.h) * alpha,
    steer: a.steer + (b.steer - a.steer) * alpha,
    posture: alpha < 0.5 ? a.posture : b.posture,
  };
}

export function computeTeamBattleScores(
  rows: ReadonlyArray<Pick<RaceResultRow, 'rank' | 'team'>>,
): TeamBattleSummary {
  let red = 0;
  let blue = 0;
  for (const row of rows) {
    const pts = pointsForRank(row.rank);
    if (row.team === 'red') red += pts;
    else if (row.team === 'blue') blue += pts;
  }
  const winner: TeamId | 'draw' = red > blue ? 'red' : blue > red ? 'blue' : 'draw';
  return { red, blue, winner };
}
