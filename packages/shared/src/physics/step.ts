/**
 * Shared arcade physics simulation (02-technical-architecture.md §2.1–2.3).
 *
 * Deterministic fixed-step (30 Hz) kinematics in track coordinates `(s, d, h)`.
 * Pure TypeScript — identical behaviour on server (authoritative) and client
 * (local prediction).
 */

import type { AnyItemId, MutatorId, PlayerInput, Posture } from '../protocol/messages.js';
import {
  findBouncePad,
  findSurfaceZone,
  type TrackFeatures,
} from '../track/features.js';
import {
  arcZoneProgress,
  clamp,
  isInsideArcZone,
  sampleTrack,
  shortestSignedDeltaS,
  wrapArcLength,
  type TrackMeta,
} from '../track/spline.js';
import {
  applyDraftBonus,
  NEUTRAL_VEHICLE_STATS,
  type VehicleStats,
} from '../vehicles/stats.js';
import {
  ACCEL_RATE,
  ALL_ICE_GRIP_MULT,
  BASE_MAX_SPEED,
  BOOST_DRAIN_PER_SEC,
  BOOST_MIN_ENERGY,
  BOOST_PAD_DURATION,
  BOOST_SPEED_MULT,
  BRAKE_DECEL,
  COAST_DECEL,
  COLLISION_DD,
  COLLISION_DH,
  COLLISION_DS,
  COLLISION_PUSH_VD,
  CONE_SPEED_MULT,
  CROSSWIND_GUST_FORCE,
  EMP_SLOW_SPEED_MULT,
  GRAVITY,
  HOP_BUFFER_SEC,
  HOP_COOLDOWN_SEC,
  HOP_LAUNCH_VY,
  IFIELD_REFLECT_VD,
  LANDING_ENERGY,
  LOW_GRAVITY_MULT,
  MAGNET_SPEED_MULT,
  MEGA_BUMP_SPEED_MULT,
  MUD_SLICK_SPEED_MULT,
  OFFROAD_DECEL,
  OFFROAD_SPEED_MULT,
  PERFECT_LANDING_ENERGY,
  SLOPE_ACCEL_FACTOR,
  SLOPE_MAX_SPEED_DELTA,
  STEER_MAX_LAT_SPEED,
  STEER_RESPONSE,
  TRANS_AM_SPEED_MULT,
  TURBO_MUTATOR_ENERGY_MULT,
  TURBO_MUTATOR_SPEED_MULT,
} from './constants.js';

export interface RacerState {
  id: string;
  /** Arc length along the closed track centerline, wrapped to [0, totalLength). */
  s: number;
  /** Lateral offset from centerline: negative = left, positive = right. */
  d: number;
  /** Vertical height above the logic road surface (includes ramp elevation). */
  h: number;
  /** Forward speed along track arc length (m/s). */
  v: number;
  /** Vertical airborne velocity (m/s). */
  vy: number;
  /** Lateral velocity (m/s, positive = right). */
  vd: number;
  /** Current smoothed/latched steering input in [-1, 1]. */
  steer: number;
  /** Lap counter: 0 before the first crossing of s = 0 from the grid. */
  lap: number;
  /** Next CHECKPOINT.order expected (1..K, K+1 once all checkpoints collected). */
  nextCheckpointOrder: number;
  boostEnergy: number;
  posture: Posture;
  boosting: boolean;
  boostPadTimer: number;
  shieldTimer: number;
  spinTimer: number;
  stallTimer: number;
  startBurstTimer: number;
  heldItem: AnyItemId | null;
  /** v0.3: remaining uses on multi-charge items (e.g. triple_drink = 3). */
  heldItemCharges: number;
  /** Second held item slot (key 2; max 2 items held simultaneously). */
  heldItem2: AnyItemId | null;
  /** Remaining uses on the second held item slot. */
  heldItem2Charges: number;
  /** Phase 2: item sealed in the 1.2s roulette roll (not usable yet). */
  pendingItem: AnyItemId | null;
  /** Slot (0 or 1) receiving the currently rolling item. */
  pendingItemSlot: 0 | 1;
  /** Server timestamp (ms) when the current roulette roll completes. */
  itemRollEndsAt?: number;
  /** Phase 2 timers / status. */
  superSprintTimer: number;
  magnetTargetId: string | null;
  magnetTimer: number;
  crosswindTimer: number;
  coneSlowTimer: number;
  /** v0.3: remaining seconds of mud_slick slowdown. */
  mudSlowTimer: number;
  /** v1.3: remaining seconds of mega_bump giant form. */
  megaTimer: number;
  /** v1.3: accumulated score in crown_chase mode. */
  crownScore: number;
  /** v1.4: ghost_soda phase-through timer. */
  ghostTimer: number;
  /** Space colony mecha weapon status timers. */
  empLockTimer: number;
  transAmTimer: number;
  ifieldTimer: number;
  funnelTimer: number;
  funnelCharges: number;
  stealthTimer: number;
  drafting: boolean;
  lastConsumedItemSeq: number;
  /** Party award statistics. */
  itemsUsed: number;
  itemHits: number;
  shieldBlocks: number;
  bananaHits: number;
  lastProcessedSeq: number;
  lastItemUseSeq: number;
  finished: boolean;
  eliminated?: boolean;
  finishTimeMs?: number;
  connected: boolean;
  isAi: boolean;
  maxSpeedSeen: number;
  airTimeTotal: number;
  offroadTimeTotal: number;
  /** Internal jump state (airborne / on ramp / air-trick bonus already granted). */
  airborne: boolean;
  onRamp: boolean;
  airTrickUsed: boolean;
  /** Internal boost-pad latch (kick applied once on entering the pad zone). */
  onBoostPad: boolean;
  /** v0.2: lap timing and air-trick feedback telemetry. */
  currentLapStartMs: number;
  lastLapMs: number | null;
  bestLapMs: number | null;
  airTrickCount: number;
  /** v1.2: bunny-hop dodge state & telemetry. */
  hopCooldownTimer: number;
  hopBufferTimer: number;
  hopActive: boolean;
  hopCount: number;
  perfectDodgeCount: number;
  onBouncePad: boolean;
  /** Transient single-step event hints consumed by RoomManager. */
  stepTriggeredAirTrick?: boolean;
  stepTriggeredBouncePad?: boolean;
  stepLanded?: { energy: number; perfect: boolean } | null;
}

export interface StepRacerOptions {
  /** Optional rubber-band top-speed multiplier (e.g. 1.03 / 0.97); defaults to 1. */
  rubberBand?: number;
  /** Race clock in ms used to stamp `finishTimeMs` when the racer crosses the line. */
  elapsedMs?: number;
  /** Optional drafting/slipstream top-speed multiplier (e.g. 1.15); defaults to 1. */
  draft?: number;
  /** Target lateral offset of the racer locked by slipstream_magnet (if any). */
  magnetTargetD?: number | null;
  /** Optional light per-vehicle trait stats (defaults to NEUTRAL_VEHICLE_STATS). */
  vehicleStats?: Readonly<VehicleStats>;
  /** v1.2: track interactive features (ice/mud/water/conveyor/bouncePads). */
  trackFeatures?: TrackFeatures | null;
  /** v1.2: active party rule mutators. */
  mutators?: readonly MutatorId[];
}

const GRID_FIRST_ROW_OFFSET = 2.5;
const GRID_ROW_SPACING = 3.0;
const GRID_LANE_FRACTION = 0.55;
const AIR_TRICK_MIN_HEIGHT = 0.3;
const TUCK_SLOPE_THRESHOLD = -0.015;
const TUCK_MAX_STEER = 0.25;
const TUCK_MIN_SPEED = BASE_MAX_SPEED * 0.6;

function sanitizeFinite(value: number, fallback = 0): number {
  return Number.isFinite(value) ? value : fallback;
}

interface RampZone {
  surfaceH: number;
  launchVy: number;
}

/** Locate the JUMP_RAMP surface under `(s, d)` (or null when off the ramp). */
function findRamp(meta: TrackMeta, s: number, d: number): RampZone | null {
  for (const trig of meta.triggers) {
    if (trig.type !== 'JUMP_RAMP') continue;
    const length = trig.length ?? 5.0;
    if (!isInsideArcZone(s, trig.s, length, meta.totalLength)) continue;
    const width = trig.width ?? 3.0;
    if (Math.abs(d - trig.d) > width / 2) continue;
    const u = arcZoneProgress(s, trig.s, length, meta.totalLength);
    return {
      surfaceH: u * (trig.height ?? 1.0),
      launchVy: trig.launchVy ?? 7.5,
    };
  }
  return null;
}

function createEmptyRacer(id: string): RacerState {
  return {
    id,
    s: 0,
    d: 0,
    h: 0,
    v: 0,
    vy: 0,
    vd: 0,
    steer: 0,
    lap: 0,
    nextCheckpointOrder: 1,
    boostEnergy: 0,
    posture: 'sit',
    boosting: false,
    boostPadTimer: 0,
    shieldTimer: 0,
    spinTimer: 0,
    stallTimer: 0,
    startBurstTimer: 0,
    heldItem: null,
    heldItemCharges: 0,
    heldItem2: null,
    heldItem2Charges: 0,
    pendingItem: null,
    pendingItemSlot: 0,
    superSprintTimer: 0,
    magnetTargetId: null,
    magnetTimer: 0,
    crosswindTimer: 0,
    coneSlowTimer: 0,
    mudSlowTimer: 0,
    megaTimer: 0,
    crownScore: 0,
    ghostTimer: 0,
    empLockTimer: 0,
    transAmTimer: 0,
    ifieldTimer: 0,
    funnelTimer: 0,
    funnelCharges: 0,
    stealthTimer: 0,
    drafting: false,
    lastConsumedItemSeq: 0,
    itemsUsed: 0,
    itemHits: 0,
    shieldBlocks: 0,
    bananaHits: 0,
    lastProcessedSeq: 0,
    lastItemUseSeq: 0,
    finished: false,
    connected: true,
    isAi: false,
    maxSpeedSeen: 0,
    airTimeTotal: 0,
    offroadTimeTotal: 0,
    airborne: false,
    onRamp: false,
    airTrickUsed: false,
    onBoostPad: false,
    currentLapStartMs: 0,
    lastLapMs: null,
    bestLapMs: null,
    airTrickCount: 0,
    hopCooldownTimer: 0,
    hopBufferTimer: 0,
    hopActive: false,
    hopCount: 0,
    perfectDodgeCount: 0,
    onBouncePad: false,
    stepTriggeredAirTrick: false,
    stepTriggeredBouncePad: false,
    stepLanded: null,
  };
}

/**
 * Build the 4×2 staggered start grid behind the start/finish line (s = 0).
 * Row r (0..3) sits `2.5 + 3*r` metres behind the line; the two columns are
 * offset `±0.55 * roadWidth/2` left/right of the centerline, with `lap = 0`.
 */
export function createStartGrid(
  meta: TrackMeta,
  racerIds: readonly string[],
  laps: number = meta.defaultLaps,
): RacerState[] {
  void laps;
  const total = meta.totalLength;
  return racerIds.map((id, index) => {
    const row = Math.floor(index / 2);
    const column = index % 2;
    const offset = GRID_FIRST_ROW_OFFSET + row * GRID_ROW_SPACING;
    const s = wrapArcLength(-offset, total);
    const roadHalf = sampleTrack(meta, s).roadWidth / 2;
    const d = (column === 0 ? -1 : 1) * GRID_LANE_FRACTION * roadHalf;
    return {
      ...createEmptyRacer(id),
      s,
      d,
    };
  });
}

/** Advance one racer by a single fixed step. Mutates and returns `state`. */
export function stepRacer(
  state: RacerState,
  input: PlayerInput,
  meta: TrackMeta,
  dt: number,
  totalLaps: number,
  options: StepRacerOptions = {},
): RacerState {
  if (!(dt > 0) || !Number.isFinite(dt)) return state;

  const prevS = state.s;
  const prevD = state.d;
  const vStats = options.vehicleStats ?? NEUTRAL_VEHICLE_STATS;
  const mutators = options.mutators ?? [];
  const lowGravity = mutators.includes('low_gravity');
  const turboMutator = mutators.includes('turbo_boost');
  const allIce = mutators.includes('all_ice');
  const effGravity = GRAVITY * (lowGravity ? LOW_GRAVITY_MULT : 1);
  state.stepTriggeredAirTrick = false;
  state.stepTriggeredBouncePad = false;
  state.stepLanded = null;

  // 1. Decrement action timers
  state.shieldTimer = Math.max(0, state.shieldTimer - dt);
  state.boostPadTimer = Math.max(0, state.boostPadTimer - dt);
  state.spinTimer = Math.max(0, state.spinTimer - dt);
  state.stallTimer = Math.max(0, state.stallTimer - dt);
  state.startBurstTimer = Math.max(0, state.startBurstTimer - dt);
  state.superSprintTimer = Math.max(0, state.superSprintTimer - dt);
  state.magnetTimer = Math.max(0, state.magnetTimer - dt);
  state.crosswindTimer = Math.max(0, state.crosswindTimer - dt);
  state.coneSlowTimer = Math.max(0, state.coneSlowTimer - dt);
  state.mudSlowTimer = Math.max(0, state.mudSlowTimer - dt);
  state.megaTimer = Math.max(0, state.megaTimer - dt);
  state.ghostTimer = Math.max(0, state.ghostTimer - dt);
  state.empLockTimer = Math.max(0, (state.empLockTimer ?? 0) - dt);
  state.transAmTimer = Math.max(0, (state.transAmTimer ?? 0) - dt);
  state.ifieldTimer = Math.max(0, (state.ifieldTimer ?? 0) - dt);
  state.funnelTimer = Math.max(0, (state.funnelTimer ?? 0) - dt);
  if (state.funnelTimer <= 0) state.funnelCharges = 0;
  state.stealthTimer = Math.max(0, (state.stealthTimer ?? 0) - dt);
  state.hopCooldownTimer = Math.max(0, state.hopCooldownTimer - dt);
  state.hopBufferTimer = Math.max(0, state.hopBufferTimer - dt);

  // 2. Sample the track at current progress
  const sample = sampleTrack(meta, state.s);
  const steer = clamp(sanitizeFinite(input.steer), -1, 1);
  state.steer = steer;
  const throttle = input.throttle === 1 ? 1 : 0;
  const brake = input.brake === 1 ? 1 : 0;
  const boostPressed = input.boost === 1;
  if (Number.isFinite(input.seq)) {
    state.lastProcessedSeq = Math.max(state.lastProcessedSeq, input.seq);
  }
  if (Number.isFinite(input.itemUseSeq)) {
    state.lastItemUseSeq = Math.max(state.lastItemUseSeq, input.itemUseSeq);
  }

  // 3. Timed action states
  const spinning = state.spinTimer > 0;
  const stalled = state.stallTimer > 0;

  // 4. Boost energy state (ground sprint)
  const canStartBoost = state.boostEnergy >= BOOST_MIN_ENERGY;
  const boosting =
    boostPressed &&
    !state.finished &&
    !state.airborne &&
    (state.boosting ? state.boostEnergy > 0 : canStartBoost);
  state.boosting = boosting;
  if (boosting && state.superSprintTimer <= 0) {
    state.boostEnergy = Math.max(0, state.boostEnergy - BOOST_DRAIN_PER_SEC * dt);
  }
  if (turboMutator && !state.finished) {
    state.boostEnergy = clamp(state.boostEnergy + 12 * TURBO_MUTATOR_ENERGY_MULT * dt, 0, 100);
  }

  // 4b. v1.2 Bunny-hop input buffering (free short-cooldown dodge)
  if (input.hop === 1 && !state.finished && !spinning && !stalled) {
    state.hopBufferTimer = HOP_BUFFER_SEC;
  }
  if (
    state.hopBufferTimer > 0 &&
    state.hopCooldownTimer <= 0 &&
    !state.airborne &&
    !state.finished &&
    !spinning &&
    !stalled
  ) {
    state.hopBufferTimer = 0;
    state.hopCooldownTimer = HOP_COOLDOWN_SEC;
    state.airborne = true;
    state.hopActive = true;
    state.airTrickUsed = false;
    state.vy = HOP_LAUNCH_VY * (lowGravity ? 0.92 : 1);
    state.h = Math.max(state.h, 0.02);
    state.hopCount += 1;
  }

  // 5. Target top speed
  const surface = findSurfaceZone(options.trackFeatures, state.s, state.d, meta.totalLength);
  const slopeMod = clamp(
    1 - sample.slope * (SLOPE_ACCEL_FACTOR / BASE_MAX_SPEED),
    1 - SLOPE_MAX_SPEED_DELTA,
    1 + SLOPE_MAX_SPEED_DELTA,
  );
  const offroad = Math.abs(state.d) > sample.roadWidth / 2;
  const superSprint = state.superSprintTimer > 0;
  const transAm = (state.transAmTimer ?? 0) > 0;
  const phased = state.ghostTimer > 0 || (state.stealthTimer ?? 0) > 0;
  const shielded = state.shieldTimer > 0 || (state.ifieldTimer ?? 0) > 0;
  const sprintActive =
    boosting || superSprint || transAm || state.startBurstTimer > 0 || state.boostPadTimer > 0;
  const bypassOffroad = sprintActive;
  const baseOffroadPenalty = 1 - OFFROAD_SPEED_MULT;
  const adjustedOffroadMult = 1 - baseOffroadPenalty * (1 - clamp(vStats.offroadResist, 0, 1));
  const offroadMod = offroad && !bypassOffroad && !phased ? adjustedOffroadMult : 1;
  const surfaceSpeedMod =
    surface && !state.airborne && !(bypassOffroad && surface.speedMult < 1) && !(shielded && surface.speedMult < 1)
      ? surface.speedMult < 1
        ? 1 - (1 - surface.speedMult) * (1 - clamp(vStats.offroadResist, 0, 1) * 0.5)
        : surface.speedMult
      : 1;
  const boostMod = transAm ? TRANS_AM_SPEED_MULT : sprintActive ? BOOST_SPEED_MULT : 1;
  const turboMod = turboMutator ? TURBO_MUTATOR_SPEED_MULT : 1;
  const rubberBand = sanitizeFinite(options.rubberBand ?? 1, 1);
  const rawDraft = sanitizeFinite(options.draft ?? 1, 1);
  const draft = applyDraftBonus(rawDraft, vStats);
  const magnetActive = state.magnetTimer > 0 && state.magnetTargetId !== null;
  const magnetMod = magnetActive ? MAGNET_SPEED_MULT : 1;
  const coneMod = state.coneSlowTimer > 0 ? CONE_SPEED_MULT : 1;
  const empMod = (state.empLockTimer ?? 0) > 0 && !transAm && !shielded ? EMP_SLOW_SPEED_MULT : 1;
  const mudMod =
    state.mudSlowTimer > 0 && !bypassOffroad && !shielded && state.megaTimer <= 0 && !phased
      ? MUD_SLICK_SPEED_MULT
      : 1;
  const megaMod = state.megaTimer > 0 ? MEGA_BUMP_SPEED_MULT : 1;
  const target = stalled
    ? 0
    : Math.max(
        0,
        BASE_MAX_SPEED *
          vStats.topSpeedMult *
          slopeMod *
          offroadMod *
          surfaceSpeedMod *
          boostMod *
          turboMod *
          megaMod *
          rubberBand *
          draft *
          magnetMod *
          coneMod *
          empMod *
          mudMod +
          (surface && !state.airborne && surface.pushSpeed ? surface.pushSpeed : 0),
      );

  // 6. Longitudinal velocity update
  if (stalled || spinning) {
    state.v = Math.max(0, state.v - BRAKE_DECEL * dt);
  } else if (brake === 1) {
    state.v = Math.max(0, state.v - BRAKE_DECEL * dt);
  } else if (state.v < target) {
    const accel = throttle === 1 ? ACCEL_RATE : -COAST_DECEL;
    state.v = clamp(state.v + accel * dt, 0, target);
  } else if (state.v > target) {
    const decel = COAST_DECEL + (offroad && !bypassOffroad ? OFFROAD_DECEL : 0);
    state.v = Math.max(target, state.v - decel * dt);
  }
  state.maxSpeedSeen = Math.max(state.maxSpeedSeen, state.v);

  // 7. Curvature inner-line arc-length advance (02 §2.3): right turn kappa > 0, d > 0 faster
  const curvatureFactor = clamp(1 - sample.curvature * state.d, 0.75, 1.25);
  const ds = (state.v * dt) / curvatureFactor;

  // 8. Lateral steering velocity (+ crosswind lateral force) and wall clamp
  const locked = spinning || stalled;
  const magnetSteerVd =
    magnetActive && typeof options.magnetTargetD === 'number' && Number.isFinite(options.magnetTargetD)
      ? clamp(
          (options.magnetTargetD - state.d) * 4,
          -STEER_MAX_LAT_SPEED * 1.2,
          STEER_MAX_LAT_SPEED * 1.2,
        )
      : null;
  const targetVd = locked ? 0 : magnetSteerVd !== null ? magnetSteerVd : steer * STEER_MAX_LAT_SPEED;
  // Smooth continuous arcade lane control: preserve STEER_RESPONSE on turn-in,
  // and gently increase damping on release or counter-steer proportional to |steer|
  // so crossing zero never produces a sudden lateral jerk cliff.
  const reversing =
    !locked &&
    magnetSteerVd === null &&
    targetVd !== 0 &&
    state.vd !== 0 &&
    Math.sign(targetVd) !== Math.sign(state.vd);
  const centering =
    !locked &&
    magnetSteerVd === null &&
    state.crosswindTimer <= 0 &&
    Math.abs(steer) < 1e-4 &&
    Math.abs(state.vd) > 0;
  const gripMult = allIce
    ? ALL_ICE_GRIP_MULT
    : surface && !state.airborne
      ? clamp(surface.gripMult, 0.2, 1.0)
      : 1.0;
  const latResponse = (reversing
    ? STEER_RESPONSE * (1.2 + 0.65 * Math.abs(steer))
    : centering
      ? STEER_RESPONSE * 1.45
      : STEER_RESPONSE) * gripMult;
  state.vd += (targetVd - state.vd) * Math.min(1, latResponse * dt);
  if (centering && gripMult >= 0.8 && Math.abs(state.vd) < 0.04) state.vd = 0;
  if (!locked && state.shieldTimer <= 0 && (state.ifieldTimer ?? 0) <= 0) {
    let windForce = 0;
    for (const trig of meta.triggers) {
      if (trig.type !== 'CROSSWIND_ZONE') continue;
      const length = trig.length ?? 20;
      if (!isInsideArcZone(state.s, trig.s, length, meta.totalLength)) continue;
      const width = trig.width ?? sample.roadWidth + 2 * sample.shoulderWidth;
      if (Math.abs(state.d - trig.d) > width / 2) continue;
      windForce += trig.force ?? 0;
    }
    // Phase 2 crosswind_gust item pushes towards the nearest track edge.
    if (state.crosswindTimer > 0) {
      windForce += (state.d >= 0 ? 1 : -1) * CROSSWIND_GUST_FORCE;
    }
    state.vd += windForce * dt;
  }
  state.d += state.vd * dt;
  const wall = sample.roadWidth / 2 + sample.shoulderWidth;
  if (state.d > wall) {
    state.d = wall;
    if (state.vd > 0) state.vd = 0;
  } else if (state.d < -wall) {
    state.d = -wall;
    if (state.vd < 0) state.vd = 0;
  }
  if (Math.abs(state.d) > sample.roadWidth / 2) {
    state.offroadTimeTotal += dt;
  }

  // 9. Arc-length advance + ordered CHECKPOINT / lap / finish state machine
  const unwrappedS = prevS + ds;
  const newS = wrapArcLength(unwrappedS, meta.totalLength);
  if (!state.finished && ds > 0) {
    let maxCheckpointOrder = 0;
    for (const trig of meta.triggers) {
      if (trig.type === 'CHECKPOINT') {
        maxCheckpointOrder = Math.max(maxCheckpointOrder, trig.order ?? 0);
      }
    }
    // Ordered checkpoints: only the expected next order can advance.
    while (state.nextCheckpointOrder <= maxCheckpointOrder) {
      const expected = state.nextCheckpointOrder;
      const cp = meta.triggers.find(
        (trig) => trig.type === 'CHECKPOINT' && (trig.order ?? 0) === expected,
      );
      if (!cp) break;
      const distToCp = wrapArcLength(cp.s - prevS, meta.totalLength);
      if (distToCp >= 0 && distToCp <= ds) {
        state.nextCheckpointOrder += 1;
      } else {
        break;
      }
    }
    // Forward crossing of the s = 0 / totalLength start-finish seam.
    if (unwrappedS >= meta.totalLength) {
      const elapsedNow = sanitizeFinite(options.elapsedMs ?? 0, 0);
      if (state.lap === 0) {
        // First crossing from the start grid enters lap 1 without checkpoints.
        state.lap = 1;
        state.currentLapStartMs = elapsedNow;
      } else if (state.nextCheckpointOrder > maxCheckpointOrder) {
        const lapDuration = Math.max(0, Math.round(elapsedNow - state.currentLapStartMs));
        if (lapDuration > 0) {
          state.lastLapMs = lapDuration;
          state.bestLapMs =
            state.bestLapMs === null ? lapDuration : Math.min(state.bestLapMs, lapDuration);
        }
        state.currentLapStartMs = elapsedNow;
        state.lap += 1;
        state.nextCheckpointOrder = 1;
        if (state.lap >= totalLaps + 1) {
          state.finished = true;
          state.finishTimeMs = elapsedNow;
        }
      }
      // Missing checkpoints -> anti-cheat: no lap increment, order preserved.
    }
  }
  state.s = newS;

  // 10. BOOST_PAD instant speed kick + boost window (once on entering the zone)
  let onBoostPad = false;
  for (const trig of meta.triggers) {
    if (trig.type !== 'BOOST_PAD') continue;
    const length = trig.length ?? 6.0;
    if (!isInsideArcZone(state.s, trig.s, length, meta.totalLength)) continue;
    const width = trig.width ?? 2.5;
    if (Math.abs(state.d - trig.d) > width / 2) continue;
    onBoostPad = true;
    if (!state.onBoostPad) {
      const power = trig.power ?? 1.4;
      state.v = Math.max(state.v, BASE_MAX_SPEED * power);
      state.boostPadTimer = Math.max(state.boostPadTimer, BOOST_PAD_DURATION);
    }
    break;
  }
  state.onBoostPad = onBoostPad;

  // 10b. v1.2 Bounce pads launch racers upward with a small speed kick.
  const bouncePad = !state.airborne ? findBouncePad(options.trackFeatures, state.s, state.d, meta.totalLength) : null;
  if (bouncePad) {
    if (!state.onBouncePad) {
      state.onBouncePad = true;
      state.airborne = true;
      state.hopActive = false;
      state.airTrickUsed = false;
      state.vy = bouncePad.launchVy;
      state.h = Math.max(state.h, 0.05);
      if (bouncePad.speedBoostMult && bouncePad.speedBoostMult > 1) {
        state.v = Math.max(state.v, BASE_MAX_SPEED * bouncePad.speedBoostMult);
      }
      state.stepTriggeredBouncePad = true;
    }
  } else {
    state.onBouncePad = false;
  }

  // 11. JUMP_RAMP surface elevation, launch, gravity and air tricks
  const rampNow = findRamp(meta, state.s, state.d);
  const rampPrev = findRamp(meta, prevS, prevD);
  const rampSurfaceNow = rampNow ? rampNow.surfaceH : 0;
  if (state.airborne) {
    state.vy -= effGravity * dt;
    state.h += state.vy * dt;
    if (state.h <= rampSurfaceNow) {
      state.h = rampSurfaceNow;
      state.vy = 0;
      state.airborne = false;
      const wasHop = state.hopActive;
      state.hopActive = false;
      state.onRamp = rampNow !== null;
      if (rampNow === null && !wasHop) {
        // Landing always grants +25 (scaled by vehicle landingEnergyMult);
        // an air trick performed during this jump adds +15 perfect-landing bonus.
        const baseEnergy = Math.round(LANDING_ENERGY * vStats.landingEnergyMult);
        const bonusEnergy = state.airTrickUsed
          ? Math.round(PERFECT_LANDING_ENERGY * vStats.landingEnergyMult)
          : 0;
        const totalEnergy = baseEnergy + bonusEnergy;
        state.boostEnergy = clamp(state.boostEnergy + totalEnergy, 0, 100);
        state.stepLanded = { energy: totalEnergy, perfect: state.airTrickUsed };
      }
    }
  } else if (rampNow) {
    state.onRamp = true;
    state.airborne = false;
    state.hopActive = false;
    state.vy = 0;
    state.h = rampSurfaceNow;
    if (!rampPrev) state.airTrickUsed = false;
  } else {
    state.onRamp = false;
    if (rampPrev && state.v > 0.1) {
      state.airborne = true;
      state.hopActive = false;
      state.vy = rampPrev.launchVy;
      state.h = Math.max(state.h, rampPrev.surfaceH);
      state.airTrickUsed = false;
    } else {
      state.airborne = false;
      state.hopActive = false;
      state.vy = 0;
      state.h = 0;
    }
  }
  if (state.airborne) {
    state.airTimeTotal += dt;
    if (state.h > AIR_TRICK_MIN_HEIGHT && boostPressed && !state.airTrickUsed && !state.hopActive) {
      state.airTrickUsed = true;
      state.airTrickCount += 1;
      state.stepTriggeredAirTrick = true;
    }
  }

  // 12. Posture
  if (spinning) {
    state.posture = 'spin';
  } else if (state.airborne) {
    state.posture = 'air';
  } else if (state.finished) {
    state.posture = 'celebrate';
  } else if (boosting || superSprint) {
    state.posture = 'sprint';
  } else if (
    sample.slope < TUCK_SLOPE_THRESHOLD &&
    Math.abs(steer) < TUCK_MAX_STEER &&
    state.v > TUCK_MIN_SPEED
  ) {
    state.posture = 'tuck';
  } else {
    state.posture = 'sit';
  }

  return state;
}

// ---------------------------------------------------------------------------
// Racers interactions, progress & ranking
// ---------------------------------------------------------------------------

/**
 * Gentle lateral separation between nearby racers (02 §2.3): triggers when
 * `|Δs| < COLLISION_DS`, `|Δd| < COLLISION_DD`, `|Δh| < COLLISION_DH` and adds
 * an opposite lateral velocity impulse scaled by lateral overlap. Mutates
 * `racers` in place.
 */
export function resolveRacerCollisions(
  racers: RacerState[],
  meta: TrackMeta,
  getStats?: (racerId: string) => Readonly<VehicleStats>,
  shouldSkipPair?: (a: RacerState, b: RacerState) => boolean,
  onIfieldReflect?: (defender: RacerState, attacker: RacerState) => void,
): void {
  const count = racers.length;
  if (count < 2) return;
  const total = meta.totalLength;
  for (let i = 0; i < count; i++) {
    const a = racers[i];
    for (let j = i + 1; j < count; j++) {
      const b = racers[j];
      if (shouldSkipPair?.(a, b)) continue;
      // Super sprint, ghost_soda, or stealth_mirage ignores light racer collisions.
      const aPhased = a.ghostTimer > 0 || (a.stealthTimer ?? 0) > 0;
      const bPhased = b.ghostTimer > 0 || (b.stealthTimer ?? 0) > 0;
      if (a.superSprintTimer > 0 || b.superSprintTimer > 0 || aPhased || bPhased) continue;
      // Racers on different laps (e.g. lapped traffic) do not collide.
      if (a.lap !== b.lap) continue;
      const ds = shortestSignedDeltaS(a.s, b.s, total);
      if (Math.abs(ds) >= COLLISION_DS) continue;
      const dd = b.d - a.d;
      if (Math.abs(dd) >= COLLISION_DD) continue;
      const dh = b.h - a.h;
      if (Math.abs(dh) >= COLLISION_DH) continue;
      // +1: b is to the right of a -> push a left, b right; ties break by index
      const sepSign = dd > 0 ? 1 : dd < 0 ? -1 : 1;
      const aIfield = (a.ifieldTimer ?? 0) > 0;
      const bIfield = (b.ifieldTimer ?? 0) > 0;
      const aTransAm = (a.transAmTimer ?? 0) > 0;
      const bTransAm = (b.transAmTimer ?? 0) > 0;
      if (aIfield && !bIfield) {
        b.vd += IFIELD_REFLECT_VD * sepSign;
        b.v = Math.max(0, b.v * 0.85);
        onIfieldReflect?.(a, b);
      } else if (bIfield && !aIfield) {
        a.vd -= IFIELD_REFLECT_VD * sepSign;
        a.v = Math.max(0, a.v * 0.85);
        onIfieldReflect?.(b, a);
      } else if (aTransAm && !bTransAm) {
        b.vd += IFIELD_REFLECT_VD * 0.82 * sepSign;
      } else if (bTransAm && !aTransAm) {
        a.vd -= IFIELD_REFLECT_VD * 0.82 * sepSign;
      } else {
        const overlapFactor = 1 - Math.abs(dd) / COLLISION_DD;
        const push = COLLISION_PUSH_VD * overlapFactor;
        const aPushMult = getStats ? getStats(a.id).collisionPushMult : 1;
        const bPushMult = getStats ? getStats(b.id).collisionPushMult : 1;
        a.vd -= push * sepSign * aPushMult;
        b.vd += push * sepSign * bPushMult;
      }
      // Gentle positional depenetration prevents racers/AI from visibly phasing
      // through one another during dense pack starts.
      const aPushMult = getStats ? getStats(a.id).collisionPushMult : 1;
      const bPushMult = getStats ? getStats(b.id).collisionPushMult : 1;
      const sampA = sampleTrack(meta, a.s);
      const sampB = sampleTrack(meta, b.s);
      const halfRoadA = sampA.roadWidth * 0.5 + sampA.shoulderWidth;
      const halfRoadB = sampB.roadWidth * 0.5 + sampB.shoulderWidth;
      const sepPos = Math.min(0.18, (COLLISION_DD - Math.abs(dd)) * 0.25);
      const aPosMult = aPushMult / (aPushMult + bPushMult);
      const bPosMult = bPushMult / (aPushMult + bPushMult);
      a.d = clamp(a.d - sepPos * sepSign * aPosMult * 2, -halfRoadA, halfRoadA);
      b.d = clamp(b.d + sepPos * sepSign * bPosMult * 2, -halfRoadB, halfRoadB);
    }
  }
}

/**
 * Rank progress metric (02 §2.1): `lap * totalLength + s`, with lap 0
 * (start grid behind the line) mapped to the negative offset `s - totalLength`.
 */
export function computeProgress(
  state: Pick<RacerState, 'lap' | 's'>,
  totalLength: number,
): number {
  if (state.lap === 0) return state.s - totalLength;
  return state.lap * totalLength + state.s;
}

type RankableRacer = Pick<RacerState, 'id' | 'lap' | 's' | 'finished' | 'finishTimeMs'>;

function compareIds(a: RankableRacer, b: RankableRacer): number {
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/**
 * Return a new array of racers ranked for the leaderboard: finished racers
 * first ordered by ascending `finishTimeMs`, then unfinished racers ordered by
 * descending progress (`computeProgress`), tie-breaking deterministically by id.
 */
export function rankRacers<T extends RankableRacer>(
  racers: readonly T[],
  totalLength: number,
): T[] {
  return [...racers].sort((a, b) => {
    if (a.finished && b.finished) {
      const aTime = a.finishTimeMs ?? Number.POSITIVE_INFINITY;
      const bTime = b.finishTimeMs ?? Number.POSITIVE_INFINITY;
      if (aTime !== bTime) return aTime - bTime;
      return compareIds(a, b);
    }
    if (a.finished) return -1;
    if (b.finished) return 1;
    const pa = computeProgress(a, totalLength);
    const pb = computeProgress(b, totalLength);
    if (pa !== pb) return pb - pa;
    return compareIds(a, b);
  });
}
