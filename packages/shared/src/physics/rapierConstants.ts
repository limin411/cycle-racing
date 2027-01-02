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
