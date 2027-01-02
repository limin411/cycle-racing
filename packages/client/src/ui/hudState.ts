/** Pure HUD state helpers (06-phase2 §5 T2.6) kept separate from DOM code. */
import { ITEM_ROLL_DURATION_MS, type AnyItemId, type RoomPhase } from '@cycle-racing/shared';

/** Format milliseconds as `MM:SS.cc` (e.g. `01:04.28`). */
export function formatRaceTimeMs(ms: number | null | undefined): string {
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms < 0) return '--:--.--';
  const totalCs = Math.floor(ms / 10);
  const cs = totalCs % 100;
  const totalSec = Math.floor(totalCs / 100);
  const sec = totalSec % 60;
  const min = Math.floor(totalSec / 60);
  return `${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

/** Format signed millisecond delta as `-0.42s` or `+1.05s`. */
export function formatDeltaMs(deltaMs: number): string {
  const sign = deltaMs < 0 ? '-' : '+';
  return `${sign}${(Math.abs(deltaMs) / 1000).toFixed(2)}s`;
}

export type ItemSlotMode = 'empty' | 'rolling' | 'ready';

export interface ItemSlotState {
  mode: ItemSlotMode;
  itemId: AnyItemId | null;
  charges: number;
  rolling: boolean;
  remainingMs: number;
  /** 0..1 progress through the 1.2s roulette roll (1 when ready). */
  progress: number;
  /** Stable cache key for DOM updates. */
  key: string;
}

export function computeItemSlotState(
  heldItem: AnyItemId | null,
  pendingItem: AnyItemId | null,
  itemRollEndsAtServerTime: number | null | undefined,
  serverNow: number,
  heldItemCharges = 1,
): ItemSlotState {
  if (heldItem) {
    const charges = Number.isFinite(heldItemCharges) && heldItemCharges > 0 ? Math.floor(heldItemCharges) : 1;
    return {
      mode: 'ready',
      itemId: heldItem,
      charges,
      rolling: false,
      remainingMs: 0,
      progress: 1,
      key: `ready:${heldItem}:${charges}`,
    };
  }
  if (pendingItem) {
    const hasDeadline =
      typeof itemRollEndsAtServerTime === 'number' &&
      Number.isFinite(itemRollEndsAtServerTime) &&
      Number.isFinite(serverNow);
    if (!hasDeadline) {
      return {
        mode: 'rolling',
        itemId: pendingItem,
        charges: 0,
        rolling: true,
        remainingMs: 0,
        progress: 0,
        key: `rolling:${pendingItem}`,
      };
    }
    const remainingMs = Math.max(0, itemRollEndsAtServerTime - serverNow);
    const progress = Math.min(1, Math.max(0, 1 - remainingMs / ITEM_ROLL_DURATION_MS));
    return {
      mode: 'rolling',
      itemId: pendingItem,
      charges: 0,
      rolling: true,
      remainingMs,
      progress,
      key: `rolling:${pendingItem}`,
    };
  }
  return {
    mode: 'empty',
    itemId: null,
    charges: 0,
    rolling: false,
    remainingMs: 0,
    progress: 0,
    key: 'empty',
  };
}

/** Positive delta means the racer gained places (e.g. 3 -> 1 => +2). */
export function computeRankDelta(
  previousRank: number | null,
  currentRank: number,
  phase: RoomPhase,
): number | null {
  if (phase !== 'racing') return null;
  if (previousRank === null || !Number.isFinite(previousRank) || !Number.isFinite(currentRank)) {
    return null;
  }
  const delta = previousRank - currentRank;
  return delta === 0 ? null : delta;
}

export const FINISH_SLOW_MO_DURATION_SEC = 0.65;
export const FINISH_SLOW_MO_SCALE = 0.35;

export function nextSlowMoTimer(
  remainingSec: number,
  dt: number,
): { remaining: number; scale: number } {
  const remaining = Number.isFinite(remainingSec) ? Math.max(0, remainingSec) : 0;
  const step = Number.isFinite(dt) && dt > 0 ? dt : 0;
  return {
    remaining: Math.max(0, remaining - step),
    scale: remaining > 0 ? FINISH_SLOW_MO_SCALE : 1,
  };
}
