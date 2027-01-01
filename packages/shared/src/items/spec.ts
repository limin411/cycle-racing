/**
 * Party item definitions and rank-weighted drop table (01 §2.1–2.2, 06 §3/§5).
 */
import {
  AERO_SHIELD_DURATION_SEC,
  BANANA_LIFETIME_SEC,
  BANANA_SPIN_SEC,
  BANANA_SPEED_MULT,
  CONE_ROLL_SPEED,
  CONE_SLOW_DURATION_SEC,
  CONE_SPEED_MULT,
  CONE_TRAVEL_DISTANCE,
  CROSSWIND_GUST_DURATION_SEC,
  CROSSWIND_GUST_FORCE,
  CROSSWIND_GUST_RANGE_M,
  ENERGY_DRINK_SUPER_SPRINT_SEC,
  MAGNET_DURATION_SEC,
  MAGNET_RANGE_M,
  MAGNET_SPEED_MULT,
} from '../physics/constants.js';
import type { ItemId } from '../protocol/messages.js';

export const ITEM_WEIGHTS: Record<'front' | 'mid' | 'back', Record<ItemId, number>> = {
  front: {
    energy_drink: 0,
    banana_peel: 22,
    traffic_cone: 20,
    crosswind_gust: 8,
    aero_shield: 22,
    slipstream_magnet: 0,
    peloton_bell: 0,
    decoy_box: 16,
    triple_drink: 0,
    mud_slick: 12,
  },
  mid: {
    energy_drink: 16,
    banana_peel: 12,
    traffic_cone: 12,
    crosswind_gust: 12,
    aero_shield: 12,
    slipstream_magnet: 4,
    peloton_bell: 10,
    decoy_box: 8,
    triple_drink: 6,
    mud_slick: 8,
  },
  back: {
    energy_drink: 24,
    banana_peel: 2,
    traffic_cone: 2,
    crosswind_gust: 6,
    aero_shield: 8,
    slipstream_magnet: 20,
    peloton_bell: 16,
    decoy_box: 0,
    triple_drink: 20,
    mud_slick: 2,
  },
};

export type RankGroup = keyof typeof ITEM_WEIGHTS;

export function rankGroup(rank: number): RankGroup {
  if (rank <= 2) return 'front';
  if (rank <= 5) return 'mid';
  return 'back';
}

export const ITEM_SPECS = {
  energy_drink: {
    superSprintSec: ENERGY_DRINK_SUPER_SPRINT_SEC,
  },
  banana_peel: {
    lifetimeSec: BANANA_LIFETIME_SEC,
    spinSec: BANANA_SPIN_SEC,
    speedMult: BANANA_SPEED_MULT,
  },
  traffic_cone: {
    travelDistance: CONE_TRAVEL_DISTANCE,
    rollSpeed: CONE_ROLL_SPEED,
    slowSec: CONE_SLOW_DURATION_SEC,
    speedMult: CONE_SPEED_MULT,
  },
  crosswind_gust: {
    rangeM: CROSSWIND_GUST_RANGE_M,
    durationSec: CROSSWIND_GUST_DURATION_SEC,
    force: CROSSWIND_GUST_FORCE,
  },
  aero_shield: {
    durationSec: AERO_SHIELD_DURATION_SEC,
  },
  slipstream_magnet: {
    durationSec: MAGNET_DURATION_SEC,
    rangeM: MAGNET_RANGE_M,
    speedMult: MAGNET_SPEED_MULT,
  },
} as const;
