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
import type { ItemId, MechaItemId } from '../protocol/messages.js';

export const ITEM_WEIGHTS: Record<'front' | 'mid' | 'back', Record<ItemId, number>> = {
  front: {
    energy_drink: 0,
    banana_peel: 16,
    traffic_cone: 14,
    crosswind_gust: 6,
    aero_shield: 14,
    slipstream_magnet: 0,
    peloton_bell: 0,
    decoy_box: 12,
    triple_drink: 0,
    mud_slick: 10,
    mega_bump: 4,
    item_swap: 4,
    spring_pad: 8,
    sugar_pulse: 6,
    magnet_confetti: 2,
    ghost_soda: 4,
  },
  mid: {
    energy_drink: 10,
    banana_peel: 8,
    traffic_cone: 8,
    crosswind_gust: 8,
    aero_shield: 8,
    slipstream_magnet: 4,
    peloton_bell: 8,
    decoy_box: 6,
    triple_drink: 4,
    mud_slick: 6,
    mega_bump: 6,
    item_swap: 6,
    spring_pad: 6,
    sugar_pulse: 4,
    magnet_confetti: 4,
    ghost_soda: 4,
  },
  back: {
    energy_drink: 14,
    banana_peel: 2,
    traffic_cone: 2,
    crosswind_gust: 4,
    aero_shield: 4,
    slipstream_magnet: 14,
    peloton_bell: 10,
    decoy_box: 0,
    triple_drink: 14,
    mud_slick: 2,
    mega_bump: 8,
    item_swap: 6,
    spring_pad: 2,
    sugar_pulse: 2,
    magnet_confetti: 8,
    ghost_soda: 8,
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

/** Exclusive orbital mecha drop weights (hyper_bazooka available at every rank!). */
export const MECHA_ITEM_WEIGHTS: Record<RankGroup, Record<MechaItemId, number>> = {
  front: {
    hyper_bazooka: 14,
    funnel_barrage: 10,
    ifield_shield: 18,
    emp_pulse: 10,
    trans_am: 0,
    space_mine: 18,
    gravity_well: 14,
    stealth_mirage: 16,
  },
  mid: {
    hyper_bazooka: 22,
    funnel_barrage: 14,
    ifield_shield: 12,
    emp_pulse: 14,
    trans_am: 12,
    space_mine: 10,
    gravity_well: 8,
    stealth_mirage: 8,
  },
  back: {
    hyper_bazooka: 24,
    funnel_barrage: 16,
    ifield_shield: 6,
    emp_pulse: 12,
    trans_am: 26,
    space_mine: 4,
    gravity_well: 4,
    stealth_mirage: 8,
  },
};
