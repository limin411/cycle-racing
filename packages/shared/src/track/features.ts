/**
 * v1.2 Track interactive features (surface zones, dynamic obstacles, bounce pads,
 * shortcut dividers) shared identically between server physics, client prediction,
 * and Three.js rendering.
 *
 * Existing hand-tuned `.blend` tracks remain untouched and unobstructed; these
 * features layer seamlessly on top using real exported Blender props.
 */
import { isInsideArcZone, wrapArcLength, type TrackMeta } from './spline.js';
import type { LayoutVariant } from './variant.js';

export type SurfaceZoneKind = 'ice' | 'mud' | 'water' | 'conveyor_fwd' | 'conveyor_rev';

export interface SurfaceZone {
  id: string;
  kind: SurfaceZoneKind;
  s: number;
  d: number;
  length: number;
  width: number;
  /** Lateral steering response multiplier (lower = slippier drift inertia). */
  gripMult: number;
  /** Max speed multiplier when not boosting/shielded. */
  speedMult: number;
  /** Extra forward speed bias in m/s (used by conveyor belts). */
  pushSpeed?: number;
}

export type DynamicObstacleKind = 'pendulum' | 'barrier' | 'log';

export interface DynamicObstacle {
  id: string;
  kind: DynamicObstacleKind;
  s: number;
  d: number;
  /** Active collision width along `d` (m). */
  width: number;
  /** Active collision height (m) from ground when closed/low. */
  height: number;
  /** Full oscillation period in seconds. */
  periodSec: number;
  /** Phase offset in radians. */
  phase: number;
  /** Lateral sweep amplitude in metres (pendulum / rolling log). */
  ampD: number;
  /** True if bunny-hopping (`h > 0.35m` or hop clear) safely leaps over it. */
  hoppable: boolean;
}

export interface BouncePadZone {
  id: string;
  s: number;
  d: number;
  length: number;
  width: number;
  launchVy: number;
  speedBoostMult?: number;
}

export interface TrackFeatures {
  surfaces: SurfaceZone[];
  obstacles: DynamicObstacle[];
  bouncePads: BouncePadZone[];
}

export interface DynamicObstaclePose {
  d: number;
  /** Vertical clearance of the obstacle's bottom above the road (m). */
  bottomH: number;
  /** Vertical top height above the road (m). */
  topH: number;
  /** Swing angle in radians (pendulum). */
  angle: number;
  /** Roll angle in radians (rolling log). */
  roll: number;
  /** True when actively obstructing riders at ground level. */
  active: boolean;
}

/**
 * Deterministic per-track interactive retrofits across the 7 v1.1 tracks.
 * Future tracks (water_park, toy_factory, etc.) may supply these directly in
 * their own `meta.json` (`surfaces`, `obstacles`, `bouncePads`) or register here.
 */
const BUILTIN_TRACK_FEATURES: Record<string, TrackFeatures> = {
  sunny_seaside: {
    surfaces: [
      { id: 'ss_water_1', kind: 'water', s: 185, d: 2.2, length: 28, width: 3.8, gripMult: 0.72, speedMult: 0.76 },
      { id: 'ss_water_2', kind: 'water', s: 640, d: -2.0, length: 24, width: 3.6, gripMult: 0.72, speedMult: 0.76 },
    ],
    obstacles: [],
    bouncePads: [
      { id: 'ss_bounce_1', s: 340, d: 0.0, length: 3.2, width: 2.8, launchVy: 8.6, speedBoostMult: 1.18 },
      { id: 'ss_bounce_2', s: 825, d: 1.4, length: 3.2, width: 2.8, launchVy: 8.6, speedBoostMult: 1.18 },
    ],
  },
  neon_city: {
    surfaces: [],
    obstacles: [
      { id: 'nc_bar_1', kind: 'barrier', s: 210, d: 0.0, width: 3.8, height: 1.15, periodSec: 3.6, phase: 0.0, ampD: 0, hoppable: true },
      { id: 'nc_bar_2', kind: 'barrier', s: 520, d: -1.8, width: 3.8, height: 1.15, periodSec: 3.2, phase: 1.6, ampD: 0, hoppable: true },
      { id: 'nc_bar_3', kind: 'barrier', s: 790, d: 1.8, width: 3.8, height: 1.15, periodSec: 3.4, phase: 0.9, ampD: 0, hoppable: true },
    ],
    bouncePads: [
      { id: 'nc_bounce_1', s: 380, d: 0.0, length: 3.0, width: 2.8, launchVy: 8.4, speedBoostMult: 1.2 },
    ],
  },
  forest_trail: {
    surfaces: [
      { id: 'ft_mud_1', kind: 'mud', s: 155, d: 1.6, length: 30, width: 4.0, gripMult: 0.65, speedMult: 0.72 },
      { id: 'ft_mud_2', kind: 'mud', s: 560, d: -1.5, length: 32, width: 4.2, gripMult: 0.65, speedMult: 0.72 },
    ],
    obstacles: [
      { id: 'ft_log_1', kind: 'log', s: 310, d: 0.0, width: 3.0, height: 0.68, periodSec: 4.8, phase: 0.0, ampD: 2.6, hoppable: true },
      { id: 'ft_log_2', kind: 'log', s: 740, d: 0.0, width: 3.0, height: 0.68, periodSec: 4.4, phase: 2.2, ampD: 2.8, hoppable: true },
      { id: 'ft_log_3', kind: 'log', s: 940, d: 0.0, width: 3.0, height: 0.68, periodSec: 5.0, phase: 1.1, ampD: 2.4, hoppable: true },
    ],
    bouncePads: [
      { id: 'ft_bounce_1', s: 445, d: 0.0, length: 3.0, width: 2.8, launchVy: 8.8, speedBoostMult: 1.14 },
    ],
  },
  snow_village: {
    surfaces: [
      { id: 'sv_ice_1', kind: 'ice', s: 140, d: 0.0, length: 95, width: 7.5, gripMult: 0.34, speedMult: 1.04 },
      { id: 'sv_ice_2', kind: 'ice', s: 470, d: 0.0, length: 110, width: 7.8, gripMult: 0.32, speedMult: 1.05 },
      { id: 'sv_ice_3', kind: 'ice', s: 820, d: 0.0, length: 90, width: 7.5, gripMult: 0.34, speedMult: 1.04 },
    ],
    obstacles: [],
    bouncePads: [
      { id: 'sv_bounce_1', s: 320, d: -1.4, length: 3.0, width: 2.8, launchVy: 8.2, speedBoostMult: 1.12 },
      { id: 'sv_bounce_2', s: 690, d: 1.4, length: 3.0, width: 2.8, launchVy: 8.2, speedBoostMult: 1.12 },
    ],
  },
  desert_canyon: {
    surfaces: [
      // Dual-path shortcut cue: outer wide safe lane vs inner fast shelf strip.
      { id: 'dc_fast_1', kind: 'conveyor_fwd', s: 250, d: -2.4, length: 58, width: 2.8, gripMult: 0.95, speedMult: 1.08, pushSpeed: 3.6 },
      { id: 'dc_mud_1', kind: 'mud', s: 250, d: 2.2, length: 38, width: 3.4, gripMult: 0.68, speedMult: 0.80 },
      { id: 'dc_fast_2', kind: 'conveyor_fwd', s: 780, d: 2.4, length: 62, width: 2.8, gripMult: 0.95, speedMult: 1.08, pushSpeed: 3.6 },
      { id: 'dc_mud_2', kind: 'mud', s: 780, d: -2.2, length: 42, width: 3.4, gripMult: 0.68, speedMult: 0.80 },
    ],
    obstacles: [
      { id: 'dc_log_1', kind: 'log', s: 470, d: 0.0, width: 3.0, height: 0.68, periodSec: 4.2, phase: 0.6, ampD: 3.0, hoppable: true },
    ],
    bouncePads: [
      { id: 'dc_bounce_1', s: 615, d: 0.0, length: 3.2, width: 3.0, launchVy: 9.2, speedBoostMult: 1.2 },
    ],
  },
  sky_park: {
    surfaces: [],
    obstacles: [
      { id: 'sp_pend_1', kind: 'pendulum', s: 205, d: 0.0, width: 1.9, height: 2.2, periodSec: 3.2, phase: 0.0, ampD: 3.2, hoppable: false },
      { id: 'sp_pend_2', kind: 'pendulum', s: 525, d: 0.0, width: 1.9, height: 2.2, periodSec: 2.8, phase: 1.5, ampD: 3.2, hoppable: false },
      { id: 'sp_pend_3', kind: 'pendulum', s: 785, d: 0.0, width: 1.9, height: 2.2, periodSec: 3.0, phase: 0.8, ampD: 3.2, hoppable: false },
    ],
    bouncePads: [
      { id: 'sp_bounce_1', s: 120, d: 0.0, length: 3.2, width: 3.0, launchVy: 9.4, speedBoostMult: 1.22 },
      { id: 'sp_bounce_2', s: 365, d: 0.0, length: 3.2, width: 3.0, launchVy: 9.4, speedBoostMult: 1.22 },
      { id: 'sp_bounce_3', s: 660, d: 0.0, length: 3.2, width: 3.0, launchVy: 9.4, speedBoostMult: 1.22 },
    ],
  },
  shenzhen_bay: {
    surfaces: [
      { id: 'sz_water_1', kind: 'water', s: 310, d: 2.3, length: 30, width: 3.4, gripMult: 0.72, speedMult: 0.78 },
      { id: 'sz_water_2', kind: 'water', s: 860, d: 2.3, length: 28, width: 3.4, gripMult: 0.72, speedMult: 0.78 },
    ],
    obstacles: [
      { id: 'sz_bar_1', kind: 'barrier', s: 540, d: -1.6, width: 3.6, height: 0.72, periodSec: 4.0, phase: 0.0, ampD: 0, hoppable: true },
      { id: 'sz_bar_2', kind: 'barrier', s: 1010, d: 1.2, width: 3.6, height: 0.72, periodSec: 3.8, phase: 1.7, ampD: 0, hoppable: true },
    ],
    bouncePads: [
      { id: 'sz_bounce_1', s: 685, d: 0.0, length: 3.2, width: 2.8, launchVy: 8.6, speedBoostMult: 1.18 },
    ],
  },
  water_park: {
    surfaces: [
      { id: 'wp_water_1', kind: 'water', s: 170, d: 0.0, length: 36, width: 6.2, gripMult: 0.72, speedMult: 0.94 },
      { id: 'wp_water_2', kind: 'water', s: 490, d: -2.0, length: 32, width: 4.8, gripMult: 0.72, speedMult: 0.92 },
      { id: 'wp_water_3', kind: 'conveyor_fwd', s: 730, d: 2.2, length: 48, width: 3.2, gripMult: 0.94, speedMult: 1.08, pushSpeed: 3.4 },
    ],
    obstacles: [],
    bouncePads: [
      { id: 'wp_bounce_1', s: 295, d: -1.6, length: 3.2, width: 3.0, launchVy: 9.4, speedBoostMult: 1.2 },
      { id: 'wp_bounce_2', s: 610, d: 1.6, length: 3.2, width: 3.0, launchVy: 9.4, speedBoostMult: 1.2 },
      { id: 'wp_bounce_3', s: 860, d: 0.0, length: 3.2, width: 3.0, launchVy: 9.2, speedBoostMult: 1.22 },
    ],
  },
  west_lake: {
    surfaces: [
      { id: 'wl_water_1', kind: 'water', s: 240, d: 2.3, length: 32, width: 3.8, gripMult: 0.72, speedMult: 0.78 },
      { id: 'wl_water_2', kind: 'water', s: 760, d: -2.2, length: 30, width: 3.8, gripMult: 0.72, speedMult: 0.78 },
    ],
    obstacles: [],
    bouncePads: [
      { id: 'wl_bounce_1', s: 470, d: 0.0, length: 3.2, width: 2.8, launchVy: 8.6, speedBoostMult: 1.18 },
      { id: 'wl_bounce_2', s: 940, d: 0.0, length: 3.2, width: 2.8, launchVy: 8.6, speedBoostMult: 1.18 },
    ],
  },
  toy_factory: {
    surfaces: [
      { id: 'tf_belt_1', kind: 'conveyor_fwd', s: 165, d: -2.4, length: 54, width: 3.0, gripMult: 0.95, speedMult: 1.08, pushSpeed: 4.0 },
      { id: 'tf_belt_2', kind: 'conveyor_rev', s: 165, d: 2.4, length: 42, width: 3.0, gripMult: 0.85, speedMult: 0.92, pushSpeed: -2.6 },
      { id: 'tf_belt_3', kind: 'conveyor_fwd', s: 650, d: 2.4, length: 58, width: 3.0, gripMult: 0.95, speedMult: 1.08, pushSpeed: 4.2 },
    ],
    obstacles: [
      { id: 'tf_pend_1', kind: 'pendulum', s: 360, d: 0.0, width: 1.9, height: 2.2, periodSec: 2.9, phase: 0.0, ampD: 3.2, hoppable: false },
      { id: 'tf_bar_1', kind: 'barrier', s: 520, d: 0.0, width: 3.8, height: 1.1, periodSec: 3.1, phase: 1.2, ampD: 0, hoppable: true },
      { id: 'tf_pend_2', kind: 'pendulum', s: 850, d: 0.0, width: 1.9, height: 2.2, periodSec: 2.7, phase: 1.8, ampD: 3.2, hoppable: false },
    ],
    bouncePads: [
      { id: 'tf_bounce_1', s: 280, d: 0.0, length: 3.2, width: 3.0, launchVy: 9.4, speedBoostMult: 1.22 },
      { id: 'tf_bounce_2', s: 750, d: 0.0, length: 3.2, width: 3.0, launchVy: 9.4, speedBoostMult: 1.22 },
    ],
  },
  space_colony: {
    surfaces: [
      { id: 'sc_mag_1', kind: 'conveyor_fwd', s: 175, d: -2.6, length: 62, width: 3.2, gripMult: 0.96, speedMult: 1.1, pushSpeed: 4.5 },
      { id: 'sc_cryo_1', kind: 'ice', s: 470, d: 0.0, length: 78, width: 7.4, gripMult: 0.36, speedMult: 1.06 },
      { id: 'sc_mag_2', kind: 'conveyor_fwd', s: 840, d: 2.6, length: 64, width: 3.2, gripMult: 0.96, speedMult: 1.1, pushSpeed: 4.5 },
    ],
    obstacles: [
      { id: 'sc_bar_1', kind: 'barrier', s: 310, d: 0.0, width: 4.0, height: 1.1, periodSec: 3.3, phase: 0.0, ampD: 0, hoppable: true },
      { id: 'sc_pend_1', kind: 'pendulum', s: 640, d: 0.0, width: 1.9, height: 2.2, periodSec: 2.9, phase: 0.8, ampD: 3.3, hoppable: false },
      { id: 'sc_bar_2', kind: 'barrier', s: 960, d: 0.0, width: 4.0, height: 1.1, periodSec: 3.1, phase: 1.5, ampD: 0, hoppable: true },
    ],
    bouncePads: [
      { id: 'sc_bounce_1', s: 255, d: 0.0, length: 3.2, width: 3.0, launchVy: 10.2, speedBoostMult: 1.24 },
      { id: 'sc_bounce_2', s: 560, d: 1.6, length: 3.2, width: 3.0, launchVy: 10.2, speedBoostMult: 1.24 },
      { id: 'sc_bounce_3', s: 760, d: -1.6, length: 3.2, width: 3.0, launchVy: 10.2, speedBoostMult: 1.24 },
    ],
  },
};

function transformZoneForVariant<T extends { s: number; d: number }>(
  zone: T,
  totalLength: number,
  variant: LayoutVariant,
): T {
  if (variant === 'normal' || !(totalLength > 0)) return zone;
  if (variant === 'mirror') return { ...zone, d: -zone.d };
  return {
    ...zone,
    s: wrapArcLength(totalLength - zone.s, totalLength),
    d: -zone.d,
  };
}

/**
 * Resolve interactive features for a track + layout variant.
 * Returns fresh arrays safe to read on both server and client.
 */
export function getTrackFeatures(
  trackId: string,
  meta: Pick<TrackMeta, 'totalLength'> & Partial<{ surfaces: SurfaceZone[]; obstacles: DynamicObstacle[]; bouncePads: BouncePadZone[] }>,
  variant: LayoutVariant = 'normal',
): TrackFeatures {
  const builtin = BUILTIN_TRACK_FEATURES[trackId];
  const base: TrackFeatures = {
    surfaces: meta.surfaces ?? builtin?.surfaces ?? [],
    obstacles: meta.obstacles ?? builtin?.obstacles ?? [],
    bouncePads: meta.bouncePads ?? builtin?.bouncePads ?? [],
  };
  const total = meta.totalLength;
  return {
    surfaces: base.surfaces.map((z) => {
      const transformed = transformZoneForVariant(z, total, variant);
      if (variant === 'reverse' && z.pushSpeed) {
        return { ...transformed, pushSpeed: transformed.pushSpeed };
      }
      return transformed;
    }),
    obstacles: base.obstacles.map((o) => transformZoneForVariant(o, total, variant)),
    bouncePads: base.bouncePads.map((b) => transformZoneForVariant(b, total, variant)),
  };
}

/** Evaluate the active surface zone under `(s, d)` (null = normal road). */
export function findSurfaceZone(
  features: TrackFeatures | null | undefined,
  s: number,
  d: number,
  totalLength: number,
): SurfaceZone | null {
  if (!features || features.surfaces.length === 0) return null;
  for (const zone of features.surfaces) {
    if (!isInsideArcZone(s, zone.s, zone.length, totalLength)) continue;
    if (Math.abs(d - zone.d) <= zone.width / 2) return zone;
  }
  return null;
}

/** Locate a bounce pad under `(s, d)` (null = none). */
export function findBouncePad(
  features: TrackFeatures | null | undefined,
  s: number,
  d: number,
  totalLength: number,
): BouncePadZone | null {
  if (!features || features.bouncePads.length === 0) return null;
  for (const pad of features.bouncePads) {
    if (!isInsideArcZone(s, pad.s, pad.length, totalLength)) continue;
    if (Math.abs(d - pad.d) <= pad.width / 2) return pad;
  }
  return null;
}

/**
 * Pure deterministic time-pose for a dynamic obstacle — shared identically by
 * server hit detection and Three.js rendering.
 */
export function getDynamicObstaclePose(
  obs: DynamicObstacle,
  timeSec: number,
): DynamicObstaclePose {
  const period = Math.max(0.8, obs.periodSec);
  const theta = (timeSec * Math.PI * 2) / period + obs.phase;
  const s = Math.sin(theta);

  if (obs.kind === 'pendulum') {
    const angle = s * 0.72;
    return {
      d: obs.d + Math.sin(angle) * obs.ampD,
      bottomH: 0.45 + (1 - Math.cos(angle)) * 1.4,
      topH: 2.35,
      angle,
      roll: 0,
      active: true,
    };
  }

  if (obs.kind === 'log') {
    const lateral = s * obs.ampD;
    return {
      d: obs.d + lateral,
      bottomH: 0,
      topH: obs.height,
      angle: 0,
      roll: lateral * 2.5,
      active: true,
    };
  }

  // 'barrier': smoothly rises up (blocking) and lowers underground (clearable / hoppable).
  const cycle = 0.5 + 0.5 * s; // 0..1
  const raised = cycle * 1.05;
  return {
    d: obs.d,
    bottomH: 0,
    topH: raised * obs.height,
    angle: 0,
    roll: 0,
    active: cycle > 0.25,
  };
}
