/**
 * Light arcade vehicle stat differentiation (09-product-roadmap.md §3.1, 10-v0.2 §1).
 *
 * When `RoomConfig.vehicleStatsEnabled` is false (fair cosmetic mode), every
 * racer uses `NEUTRAL_VEHICLE_STATS` so handling is 100% identical.
 */

export interface VehicleStats {
  /** Multiplier applied to BASE_MAX_SPEED (e.g. 1.03 = +3% top speed). */
  topSpeedMult: number;
  /** Fraction of off-road/shoulder speed penalty absorbed (0..1; 0.55 = 55% softer penalty). */
  offroadResist: number;
  /** Multiplier applied to the bonus part of drafting speed gain (1.0 = normal, 1.15 = +15% stronger draft bonus). */
  draftBonusMult: number;
  /** Multiplier applied to jump landing & air-trick energy gains (1.0 = normal). */
  landingEnergyMult: number;
  /** Multiplier applied to incoming lateral collision push (1.0 = normal, 0.78 = steadier). */
  collisionPushMult: number;
}

/** 0..100 display ratings for the lobby vehicle card stat bars. */
export interface VehicleStatBars {
  speed: number;
  offroad: number;
  air: number;
  stability: number;
}

export const NEUTRAL_VEHICLE_STATS: Readonly<VehicleStats> = {
  topSpeedMult: 1.0,
  offroadResist: 0.0,
  draftBonusMult: 1.0,
  landingEnergyMult: 1.0,
  collisionPushMult: 1.0,
};

export const VEHICLE_STATS: Record<string, VehicleStats> = {
  road_bike: {
    topSpeedMult: 1.03,
    offroadResist: 0.0,
    draftBonusMult: 1.15,
    landingEnergyMult: 1.0,
    collisionPushMult: 1.0,
  },
  mountain_bike: {
    topSpeedMult: 0.985,
    offroadResist: 0.55,
    draftBonusMult: 1.0,
    landingEnergyMult: 1.15,
    collisionPushMult: 0.78,
  },
  bmx_trick: {
    topSpeedMult: 0.965,
    offroadResist: 0.35,
    draftBonusMult: 1.0,
    landingEnergyMult: 1.32,
    collisionPushMult: 0.92,
  },
  cruiser_fat: {
    topSpeedMult: 0.975,
    offroadResist: 0.72,
    draftBonusMult: 0.95,
    landingEnergyMult: 0.95,
    collisionPushMult: 0.58,
  },
  aero_vintage: {
    topSpeedMult: 1.02,
    offroadResist: 0.0,
    draftBonusMult: 1.25,
    landingEnergyMult: 0.95,
    collisionPushMult: 1.05,
  },
  cargo_trike: {
    topSpeedMult: 0.97,
    offroadResist: 0.62,
    draftBonusMult: 0.96,
    landingEnergyMult: 1.0,
    collisionPushMult: 0.52,
  },
  recumbent_bullet: {
    topSpeedMult: 1.045,
    offroadResist: 0.0,
    draftBonusMult: 1.32,
    landingEnergyMult: 0.92,
    collisionPushMult: 1.08,
  },
  folding_pocket: {
    topSpeedMult: 0.975,
    offroadResist: 0.40,
    draftBonusMult: 1.04,
    landingEnergyMult: 1.35,
    collisionPushMult: 0.90,
  },
  gundam_ms: {
    topSpeedMult: 1.04,
    offroadResist: 0.48,
    draftBonusMult: 1.26,
    landingEnergyMult: 1.30,
    collisionPushMult: 0.64,
  },
  graybox_road: { ...NEUTRAL_VEHICLE_STATS },
};

export const VEHICLE_STAT_BARS: Record<string, VehicleStatBars> = {
  road_bike: {
    speed: 90,
    offroad: 42,
    air: 65,
    stability: 60,
  },
  mountain_bike: {
    speed: 68,
    offroad: 94,
    air: 88,
    stability: 86,
  },
  bmx_trick: {
    speed: 62,
    offroad: 76,
    air: 98,
    stability: 68,
  },
  cruiser_fat: {
    speed: 65,
    offroad: 96,
    air: 60,
    stability: 98,
  },
  aero_vintage: {
    speed: 94,
    offroad: 38,
    air: 58,
    stability: 62,
  },
  cargo_trike: {
    speed: 64,
    offroad: 90,
    air: 62,
    stability: 99,
  },
  recumbent_bullet: {
    speed: 99,
    offroad: 34,
    air: 54,
    stability: 58,
  },
  folding_pocket: {
    speed: 66,
    offroad: 80,
    air: 99,
    stability: 70,
  },
  gundam_ms: {
    speed: 96,
    offroad: 86,
    air: 96,
    stability: 92,
  },
  graybox_road: {
    speed: 70,
    offroad: 70,
    air: 70,
    stability: 70,
  },
};

export const SPACE_TRACK_ID = 'space_colony';
export const GUNDAM_VEHICLE_ID = 'gundam_ms';

/** Placeholder bike node names tucked inside humanoid mecha rigs and hidden at runtime. */
export const MECHA_HIDDEN_NODE_NAMES: readonly string[] = [
  'Frame_Body',
  'Wheel_Front',
  'Wheel_Rear',
  'Fork_Handlebar',
  'Crankset',
];

export function isMechaVehicle(vehicleId: string | undefined | null): boolean {
  return vehicleId === GUNDAM_VEHICLE_ID;
}

/** Bike used whenever a space-exclusive suit would otherwise appear on a terrestrial track. */
export const TERRESTRIAL_FALLBACK_VEHICLE_ID = 'road_bike';

/** Vehicles that exist only on the orbital space track and are never a player's bike choice. */
export const SPACE_EXCLUSIVE_VEHICLE_IDS: readonly string[] = [GUNDAM_VEHICLE_ID];

export function isSpaceExclusiveVehicle(vehicleId: string | undefined | null): boolean {
  return typeof vehicleId === 'string' && SPACE_EXCLUSIVE_VEHICLE_IDS.includes(vehicleId);
}

/**
 * Whether `vehicleId` may be *chosen* by a player as a persistent preference.
 * Space-exclusive suits are deployed automatically on the space track only.
 */
export function isPlayerSelectableVehicle(vehicleId: string | undefined | null): boolean {
  return typeof vehicleId === 'string' && vehicleId.length > 0 && !isSpaceExclusiveVehicle(vehicleId);
}

/**
 * In the orbital space track, every racer deploys as a Gundam mobile suit
 * instead of riding a bicycle. On every other track the Gundam is unavailable:
 * a stale/forged Gundam preference falls back to a regular bike, and each
 * player's saved bike choice is preserved when returning to terrestrial tracks.
 */
export function resolveEffectiveVehicleId(
  trackId: string | undefined | null,
  vehicleId: string,
): string {
  if (trackId === SPACE_TRACK_ID) return GUNDAM_VEHICLE_ID;
  if (isSpaceExclusiveVehicle(vehicleId)) return TERRESTRIAL_FALLBACK_VEHICLE_ID;
  return vehicleId;
}

export function getVehicleStats(vehicleId: string, enabled: boolean): Readonly<VehicleStats> {
  if (!enabled) return NEUTRAL_VEHICLE_STATS;
  return VEHICLE_STATS[vehicleId] ?? NEUTRAL_VEHICLE_STATS;
}

export function getVehicleStatBars(vehicleId: string, enabled = true): VehicleStatBars {
  if (!enabled) {
    return { speed: 75, offroad: 75, air: 75, stability: 75 };
  }
  return VEHICLE_STAT_BARS[vehicleId] ?? { speed: 75, offroad: 75, air: 75, stability: 75 };
}

/**
 * Compute effective draft multiplier with vehicle bonus applied only to the
 * extra speed above 1.0 (e.g. 1.15 with 1.15 bonus => 1.1725).
 */
export function applyDraftBonus(baseDraftMult: number, stats?: Readonly<VehicleStats>): number {
  if (baseDraftMult <= 1 || !stats) return baseDraftMult;
  return 1 + (baseDraftMult - 1) * stats.draftBonusMult;
}
