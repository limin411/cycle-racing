/**
 * Pure HUD state helpers (06-phase2 §5 T2.6) kept separate from DOM code so
 * item-slot, rank-delta and finish slow-motion transitions are unit-testable.
 */
import { ITEM_ROLL_DURATION_MS, type ItemId, type RoomPhase } from '@cycle-racing/shared';

export type ItemSlotMode = 'empty' | 'rolling' | 'ready';

export interface ItemSlotState {
  mode: ItemSlotMode;
  itemId: ItemId | null;
  rolling: boolean;
  remainingMs: number;
  /** 0..1 progress through the 1.2s roulette roll (1 when ready). */
  progress: number;
  /** Stable cache key for DOM updates. */
  key: string;
}

export function computeItemSlotState(
  heldItem: ItemId | null,
  pendingItem: ItemId | null,
  itemRollEndsAtServerTime: number | null | undefined,
  serverNow: number,
): ItemSlotState {
  if (heldItem) {
    return {
      mode: 'ready',
      itemId: heldItem,
      rolling: false,
      remainingMs: 0,
      progress: 1,
      key: `ready:${heldItem}`,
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
      rolling: true,
      remainingMs,
      progress,
      key: `rolling:${pendingItem}`,
    };
  }
  return {
    mode: 'empty',
    itemId: null,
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
