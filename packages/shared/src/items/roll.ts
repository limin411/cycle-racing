/**
 * Rank-weighted random item roll. Accepts an injectable RNG so server tests and
 * race replays are deterministic.
 */
import {
  ITEM_IDS,
  MECHA_ITEM_IDS,
  type AnyItemId,
  type ItemId,
  type MechaItemId,
} from '../protocol/messages.js';
import { SPACE_TRACK_ID } from '../vehicles/stats.js';
import { ITEM_WEIGHTS, MECHA_ITEM_WEIGHTS, rankGroup } from './spec.js';

export function rollItem(
  rank: number,
  _totalRacers: number,
  rng: () => number = Math.random,
): ItemId {
  const group = rankGroup(rank);
  const weights = ITEM_WEIGHTS[group];
  let total = 0;
  for (const id of ITEM_IDS) total += weights[id];
  if (total <= 0) return ITEM_IDS[0];
  const raw = rng();
  const r = Number.isFinite(raw) ? Math.min(Math.max(raw, 0), 1 - Number.EPSILON) : 0;
  let threshold = r * total;
  for (const id of ITEM_IDS) {
    const w = weights[id];
    if (w <= 0) continue;
    threshold -= w;
    if (threshold < 0) return id;
  }
  // Floating-point fallback: last item with positive weight.
  for (let i = ITEM_IDS.length - 1; i >= 0; i--) {
    if (weights[ITEM_IDS[i]] > 0) return ITEM_IDS[i];
  }
  return ITEM_IDS[0];
}

export function rollMechaItem(
  rank: number,
  _totalRacers: number,
  rng: () => number = Math.random,
): MechaItemId {
  const group = rankGroup(rank);
  const weights = MECHA_ITEM_WEIGHTS[group];
  let total = 0;
  for (const id of MECHA_ITEM_IDS) total += weights[id];
  if (total <= 0) return MECHA_ITEM_IDS[0];
  const raw = rng();
  const r = Number.isFinite(raw) ? Math.min(Math.max(raw, 0), 1 - Number.EPSILON) : 0;
  let threshold = r * total;
  for (const id of MECHA_ITEM_IDS) {
    const w = weights[id];
    if (w <= 0) continue;
    threshold -= w;
    if (threshold < 0) return id;
  }
  for (let i = MECHA_ITEM_IDS.length - 1; i >= 0; i--) {
    if (weights[MECHA_ITEM_IDS[i]] > 0) return MECHA_ITEM_IDS[i];
  }
  return MECHA_ITEM_IDS[0];
}

export function rollItemForTrack(
  trackId: string | undefined | null,
  rank: number,
  totalRacers: number,
  rng: () => number = Math.random,
): AnyItemId {
  if (trackId === SPACE_TRACK_ID) {
    return rollMechaItem(rank, totalRacers, rng);
  }
  return rollItem(rank, totalRacers, rng);
}

export interface SeedRng {
  (): number;
  seed: number;
}

/** Small deterministic PRNG (mulberry32) used for race item rolls. */
export function createSeedRng(seed: number): SeedRng {
  let state = (Math.floor(seed) >>> 0) || 0x9e3779b9;
  const rng = (() => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }) as SeedRng;
  rng.seed = seed;
  return rng;
}
