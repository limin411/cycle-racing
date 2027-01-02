/**
 * Rapier 3D v2 physics tuning constants, collision groups & per-vehicle rigid-body specs.
 * Shared identically by the 60 Hz Node.js Colyseus server and browser client predictor.
 */

export const RAPIER_PHYSICS_HZ = 60;
export const RAPIER_FIXED_DT = 1 / RAPIER_PHYSICS_HZ;
export const RAPIER_MAX_SUBSTEPS = 3;
export const RAPIER_SYNC_HZ_DEFAULT = 20;
export const RAPIER_SYNC_HZ_LAN = 30;

/** Rapier 16-bit membership/filter bitmasks (group << 16 | mask). */
export const CG_WORLD_STATIC = 0x0001;
export const CG_SURFACE_HAZARD = 0x0002;
export const CG_DYNAMIC_PROP = 0x0004;
export const CG_RACER_BODY = 0x0008;
export const CG_PROJECTILE = 0x0010;
export const CG_TRIGGER_SENSOR = 0x0020;

export function makeCollisionGroups(membership: number, filter: number): number {
  return ((membership & 0xffff) << 16) | (filter & 0xffff);
}

export const GROUPS_WORLD_STATIC = makeCollisionGroups(
  CG_WORLD_STATIC,
  CG_RACER_BODY | CG_DYNAMIC_PROP | CG_PROJECTILE,
);
export const GROUPS_RACER_NORMAL = makeCollisionGroups(
  CG_RACER_BODY,
  CG_WORLD_STATIC | CG_SURFACE_HAZARD | CG_DYNAMIC_PROP | CG_RACER_BODY | CG_PROJECTILE | CG_TRIGGER_SENSOR,
);
export const GROUPS_RACER_GHOST = makeCollisionGroups(CG_RACER_BODY, CG_WORLD_STATIC | CG_TRIGGER_SENSOR);
export const GROUPS_PROJECTILE = makeCollisionGroups(
  CG_PROJECTILE,
  CG_WORLD_STATIC | CG_DYNAMIC_PROP | CG_RACER_BODY,
);

export interface RapierVehicleTuning {
  id: string;
  massKg: number;
  /** Half-extents of rounded box chassis collider [x=width/2, y=height/2, z=length/2]. */
  halfExtents: [number, number, number];
  /** Rest length of the raycast suspension springs in meters. */
  suspensionRestLen: number;
  suspensionStiffness: number;
  suspensionDamping: number;
  /** Peak horizontal cruise speed in m/s (before boost / slipstream / surface). */
  baseTopSpeed: number;
  /** Drive acceleration force multiplier in m/s^2. */
  accel: number;
  /** Brake deceleration in m/s^2. */
  brakeDecel: number;
  /** Peak yaw steering rate in rad/s at low/medium speed. */
  steerRateRad: number;
  /** Lateral grip multiplier against side-slip. */
  lateralGrip: number;
  /** Gravity scale (1.0 normal, lower for space/mecha thrust feel). */
  gravityScale: number;
  /** Jump impulse velocity in m/s. */
  hopImpulse: number;
  /** Auto-upright proportional torque gain (keeps party riding accessible). */
  uprightKp: number;
  /** Auto-upright derivative damping gain. */
  uprightKd: number;
  /** Boost speed multiplier while nitro active. */
  boostMult: number;
}

export const RAPIER_DEFAULT_GRAVITY = -19.6;

/**
 * v1-style track-relative "lane" steering for the Rapier bodies (kid-friendly).
 *
 * The bike's heading automatically follows the track tangent, so corners take
 * care of themselves. Steering input only angles the bike towards one side of
 * the road (a lane change at up to `LANE_MAX_LAT_SPEED`); releasing the input
 * holds the current lane and points the bike straight down the track again.
 * Collisions, jumps, knockback spins and item physics remain fully physical.
 */
/**
 * Full-input sideways lane-change speed relative to the track (m/s).
 * Scaled up from v1's 6.5 m/s to preserve v1's ~20° cut angle at v2's 23.5 m/s cruise speed.
 */
export const LANE_MAX_LAT_SPEED = 8.5;
/** Largest angle the bike may point away from the track tangent (rad, ~32°). */
export const LANE_MAX_SLIP_RAD = 0.56;
/** Reference forward speed floor used to convert lateral speed into a heading angle (m/s). */
export const LANE_SLIP_REF_SPEED = 6;
/** Steering inputs below this magnitude count as "released" (lane hold). */
export const LANE_STEER_DEADZONE = 0.06;
/** Lane-hold correction gain (1/s) and its max sideways speed (m/s). */
export const LANE_HOLD_GAIN = 2.0;
export const LANE_HOLD_MAX_SPEED = 2.0;
/** Lead time (s) projecting `laneD` along `vd` on release so light taps settle without spring-back. */
export const LANE_HOLD_LEAD_SEC = 0.06;
/** Proportional heading gain (1/s) and yaw-rate correction cap (rad/s). */
export const LANE_HEADING_GAIN = 7.0;
export const LANE_MAX_YAW_CORRECTION = 3.5;
/** How fast the body's yaw rate converges on the desired yaw rate (1/s). */
export const LANE_YAW_RESPONSE = 22.0;
/** How fast sideways (track-relative) speed converges on the lane target (1/s). */
export const LANE_LAT_RESPONSE = 12.0;
/** Release centering response multiplier (matches v1). */
export const LANE_HOLD_RESPONSE_MULT = 1.45;
/** Counter-steer response multipliers (matches v1: 1.2 + 0.65 * |steer|). */
export const LANE_REVERSE_RESPONSE_BASE = 1.2;
export const LANE_REVERSE_RESPONSE_GAIN = 0.65;
/** Lateral response scale while airborne (hops/bumps/ramps still allow gentle lane shifts). */
export const LANE_AIR_RESPONSE_MULT = 0.55;
/** Launch ghosting duration (s) so packed riders can steer off the grid cleanly (matches v1). */
export const RAPIER_LAUNCH_GRACE_SEC = 2.5;
/** Distance inside the outer shoulder edge where outward steering fades out (m). */
export const LANE_EDGE_SOFT_ZONE = 0.9;
/** Inward speed used to nudge riders back once they pass the shoulder edge (m/s). */
export const LANE_EDGE_RETURN_SPEED = 2.0;
/** Upward speed given when a rider leaves a jump ramp lip while riding forwards (m/s). */
export const RAMP_LAUNCH_VY = 7.0;

export const RAPIER_FAIR_VEHICLE_TUNING: RapierVehicleTuning = {
  id: 'fair_default',
  massKg: 82,
  halfExtents: [0.44, 0.56, 0.92],
  suspensionRestLen: 0.62,
  suspensionStiffness: 62,
  suspensionDamping: 8.5,
  baseTopSpeed: 23.5,
  accel: 19.5,
  brakeDecel: 26.0,
  steerRateRad: 2.35,
  lateralGrip: 9.8,
  gravityScale: 1.0,
  hopImpulse: 7.4,
  uprightKp: 26.0,
  uprightKd: 6.2,
  boostMult: 1.38,
};

export const RAPIER_VEHICLE_TUNINGS: Record<string, RapierVehicleTuning> = {
  road_bike: {
    ...RAPIER_FAIR_VEHICLE_TUNING,
    id: 'road_bike',
    massKg: 78,
    baseTopSpeed: 24.4,
    accel: 19.6,
    steerRateRad: 2.32,
  },
  mountain_bike: {
    ...RAPIER_FAIR_VEHICLE_TUNING,
    id: 'mountain_bike',
    massKg: 86,
    suspensionRestLen: 0.7,
    suspensionStiffness: 58,
    lateralGrip: 10.6,
    hopImpulse: 7.8,
    baseTopSpeed: 23.0,
    accel: 20.6,
  },
  bmx_trick: {
    ...RAPIER_FAIR_VEHICLE_TUNING,
    id: 'bmx_trick',
    massKg: 74,
    steerRateRad: 2.65,
    hopImpulse: 8.6,
    accel: 20.8,
    baseTopSpeed: 22.8,
  },
  cruiser_fat: {
    ...RAPIER_FAIR_VEHICLE_TUNING,
    id: 'cruiser_fat',
    massKg: 102,
    halfExtents: [0.5, 0.58, 0.98],
    lateralGrip: 11.2,
    baseTopSpeed: 23.2,
    accel: 18.8,
    uprightKp: 30.0,
  },
  aero_vintage: {
    ...RAPIER_FAIR_VEHICLE_TUNING,
    id: 'aero_vintage',
    massKg: 80,
    baseTopSpeed: 24.8,
    accel: 18.9,
    boostMult: 1.42,
  },
  cargo_trike: {
    ...RAPIER_FAIR_VEHICLE_TUNING,
    id: 'cargo_trike',
    massKg: 116,
    halfExtents: [0.62, 0.58, 1.08],
    lateralGrip: 11.8,
    steerRateRad: 2.15,
    uprightKp: 34.0,
    baseTopSpeed: 22.9,
  },
  recumbent_bullet: {
    ...RAPIER_FAIR_VEHICLE_TUNING,
    id: 'recumbent_bullet',
    massKg: 79,
    halfExtents: [0.42, 0.44, 1.08],
    baseTopSpeed: 25.0,
    accel: 19.0,
    boostMult: 1.41,
    steerRateRad: 2.2,
  },
  folding_pocket: {
    ...RAPIER_FAIR_VEHICLE_TUNING,
    id: 'folding_pocket',
    massKg: 70,
    halfExtents: [0.4, 0.52, 0.78],
    steerRateRad: 2.75,
    hopImpulse: 8.1,
    accel: 21.2,
    baseTopSpeed: 22.6,
  },
  gundam_ms: {
    ...RAPIER_FAIR_VEHICLE_TUNING,
    id: 'gundam_ms',
    massKg: 120,
    halfExtents: [0.56, 0.72, 0.98],
    suspensionRestLen: 0.78,
    gravityScale: 0.88,
    hopImpulse: 9.2,
    baseTopSpeed: 24.8,
    accel: 21.4,
    boostMult: 1.46,
  },
};

export function getRapierVehicleTuning(vehicleId: string, fairStats: boolean): RapierVehicleTuning {
  if (fairStats) return RAPIER_FAIR_VEHICLE_TUNING;
  return RAPIER_VEHICLE_TUNINGS[vehicleId] ?? RAPIER_FAIR_VEHICLE_TUNING;
}

/** Max length of each 4-point suspension ray measured from the rigid-body origin (m). */
export function getRapierMaxRayDist(tuning: RapierVehicleTuning): number {
  return tuning.suspensionRestLen + tuning.halfExtents[1] + 0.18;
}

/** Static equilibrium distance from the rigid-body origin down to the ground along `-up` (m). */
export function getRapierEquilibriumRideHeight(
  tuning: RapierVehicleTuning,
  gravityY: number = RAPIER_DEFAULT_GRAVITY,
): number {
  const maxRayDist = getRapierMaxRayDist(tuning);
  const weightPerMass = Math.abs(gravityY) * tuning.gravityScale;
  const eqComp = Math.min(0.75, Math.max(0.05, weightPerMass / tuning.suspensionStiffness));
  return maxRayDist * (1 - eqComp);
}

/** Track/mutator world gravity (m/s^2, negative Y-down). Shared by server and client. */
export function resolveRapierTrackGravity(trackId: string, mutators: readonly string[]): number {
  if (mutators.includes('low_gravity')) return RAPIER_DEFAULT_GRAVITY * 0.55;
  if (trackId === 'space_colony') return RAPIER_DEFAULT_GRAVITY * 0.85;
  return RAPIER_DEFAULT_GRAVITY;
}
