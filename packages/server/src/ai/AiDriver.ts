/**
 * Deterministic arcade AI driver for fill-in racers and disconnected-player
 * takeover (06-phase2 §5 T2.4). Decisions run once per 30 Hz tick and output a
 * normal PlayerInput so AI and humans share the exact same physics path.
 */
import {
  BOOST_MIN_ENERGY,
  COLLISION_DD,
  createSeedRng,
  sampleTrack,
  shortestSignedDeltaS,
  type AiDifficulty,
  type BoxState,
  type PlayerInput,
  type RacerState,
  type RoomConfig,
  type SeedRng,
  type TrackMeta,
  type WorldHazard,
} from '@cycle-racing/shared';

export interface AiPlanContext {
  meta: TrackMeta;
  racers: readonly RacerState[];
  worldItems: readonly WorldHazard[];
  itemBoxes: readonly BoxState[];
  config: RoomConfig;
}

export interface AiDifficultyProfile {
  lookahead: number;
  cornerEntryCurvature: number;
  insideLineFactor: number;
  laneBiasFactor: number;
  itemBoxSeekRange: number;
  hazardLookahead: number;
  hazardLateralClearance: number;
  separationRange: number;
  boostMaxCurvature: number;
  itemDelayMin: number;
  itemDelayMax: number;
  itemReuseMin: number;
  itemReuseMax: number;
  steerGain: number;
  /** 0 = always pedal; N = lift throttle every Nth tick (easy AI pace handicap). */
  throttleLiftEvery: number;
}

export const AI_DIFFICULTY_PROFILES: Record<AiDifficulty, AiDifficultyProfile> = {
  easy: {
    lookahead: 10,
    cornerEntryCurvature: 0.004,
    insideLineFactor: 0.32,
    laneBiasFactor: 0.35,
    itemBoxSeekRange: 30,
    hazardLookahead: 8,
    hazardLateralClearance: 1.7,
    separationRange: 4.5,
    boostMaxCurvature: 0.005,
    itemDelayMin: 1.2,
    itemDelayMax: 2.4,
    itemReuseMin: 1.4,
    itemReuseMax: 2.8,
    steerGain: 0.62,
    throttleLiftEvery: 8,
  },
  medium: {
    lookahead: 14,
    cornerEntryCurvature: 0.003,
    insideLineFactor: 0.45,
    laneBiasFactor: 0.3,
    itemBoxSeekRange: 46,
    hazardLookahead: 12,
    hazardLateralClearance: 2.1,
    separationRange: 5.5,
    boostMaxCurvature: 0.008,
    itemDelayMin: 0.5,
    itemDelayMax: 1.5,
    itemReuseMin: 0.8,
    itemReuseMax: 2.0,
    steerGain: 0.85,
    throttleLiftEvery: 0,
  },
  hard: {
    lookahead: 18,
    cornerEntryCurvature: 0.002,
    insideLineFactor: 0.52,
    laneBiasFactor: 0.22,
    itemBoxSeekRange: 62,
    hazardLookahead: 16,
    hazardLateralClearance: 2.6,
    separationRange: 6.6,
    boostMaxCurvature: 0.012,
    itemDelayMin: 0.25,
    itemDelayMax: 0.75,
    itemReuseMin: 0.4,
    itemReuseMax: 1.0,
    steerGain: 1.05,
    throttleLiftEvery: 0,
  },
};

function hashId(id: string): number {
  let hash = 2166136261;
  for (let i = 0; i < id.length; i++) {
    hash ^= id.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export class AiDriver {
  private readonly rng: SeedRng;
  private readonly profile: AiDifficultyProfile;
  private seq = 0;
  private itemUseSeq = 0;
  private itemUseTimer = 0;
  private hasHeldItem = false;
  private laneBias: number;

  constructor(racerId: string, seed: number, difficulty: AiDifficulty = 'medium') {
    this.rng = createSeedRng((seed ^ hashId(racerId)) >>> 0);
    this.profile = AI_DIFFICULTY_PROFILES[difficulty] ?? AI_DIFFICULTY_PROFILES.medium;
    this.laneBias = (this.rng() * 2 - 1) * 2.2;
  }

  /** Compute the next input; deterministic for a given seed and race history. */
  plan(racer: RacerState, ctx: AiPlanContext, dt: number): PlayerInput {
    this.seq += 1;
    const hasHeldItem = racer.heldItem !== null || racer.heldItem2 !== null;
    if (hasHeldItem) {
      if (!this.hasHeldItem) {
        this.hasHeldItem = true;
        this.itemUseTimer =
          this.profile.itemDelayMin +
          this.rng() * (this.profile.itemDelayMax - this.profile.itemDelayMin);
      }
      this.itemUseTimer -= dt;
    } else {
      this.hasHeldItem = false;
      this.itemUseTimer = 0;
    }
    const { meta } = ctx;
    const total = meta.totalLength;
    const sample = sampleTrack(meta, racer.s);
    const roadHalf = sample.roadWidth / 2;
    let targetD = this.laneBias;

    // 1. Follow the inside line through corners.
    const lookahead = sampleTrack(meta, (racer.s + this.profile.lookahead) % total);
    if (Math.abs(lookahead.curvature) >= this.profile.cornerEntryCurvature) {
      targetD =
        Math.sign(lookahead.curvature) * roadHalf * this.profile.insideLineFactor +
        this.laneBias * this.profile.laneBiasFactor;
    }

    // 2. Seek a nearby active item box when eligible.
    const canPickItem =
      ctx.config.itemsEnabled &&
      (racer.heldItem === null || racer.heldItem2 === null) &&
      racer.pendingItem === null &&
      racer.itemRollEndsAt === undefined &&
      !racer.finished;
    if (canPickItem) {
      let best: { ds: number; d: number } | null = null;
      for (const box of ctx.itemBoxes) {
        if (!box.active) continue;
        const trig = meta.triggers.find((t) => t.type === 'ITEM_BOX' && t.id === box.id);
        if (!trig) continue;
        const ds = shortestSignedDeltaS(racer.s, trig.s, total);
        if (ds < 0.5 || ds > this.profile.itemBoxSeekRange) continue;
        if (!best || ds < best.ds) best = { ds, d: trig.d };
      }
      if (best) targetD = best.d;
    }

    // 3. Avoid hazards in the next ~12 m.
    for (const hazard of ctx.worldItems) {
      const ds = shortestSignedDeltaS(racer.s, hazard.s, total);
      if (ds < -1.5 || ds > this.profile.hazardLookahead) continue;
      if (Math.abs(hazard.d - racer.d) > this.profile.hazardLateralClearance) continue;
      targetD = hazard.d >= 0 ? hazard.d - 2.6 : hazard.d + 2.6;
    }

    // 4. Light separation from a racer directly ahead in the same lane.
    for (const other of ctx.racers) {
      if (other.id === racer.id || other.finished) continue;
      const ds = shortestSignedDeltaS(racer.s, other.s, total);
      if (ds < 1.2 || ds > this.profile.separationRange) continue;
      if (Math.abs(other.d - racer.d) > COLLISION_DD * 1.4) continue;
      targetD = Math.abs(other.d) > 0.5 ? 0 : other.d >= 0 ? -2.2 : 2.2;
    }

    targetD = Math.max(-roadHalf * 0.85, Math.min(roadHalf * 0.85, targetD));
    const steer = Math.max(-1, Math.min(1, (targetD - racer.d) * this.profile.steerGain));

    // 5. Sprint when energy is available and the track is not too curvy.
    const canBoost =
      racer.boostEnergy >= BOOST_MIN_ENERGY &&
      racer.superSprintTimer <= 0 &&
      Math.abs(sample.curvature) < this.profile.boostMaxCurvature &&
      !racer.finished &&
      racer.spinTimer <= 0 &&
      racer.stallTimer <= 0;
    const boost: 0 | 1 = canBoost ? 1 : 0;

    // 6. Use held items after a short thinking delay.
    let itemUseNow = false;
    if (hasHeldItem && this.itemUseTimer <= 0 && !racer.finished) {
      itemUseNow = true;
      this.itemUseSeq += 1;
      this.itemUseTimer =
        this.profile.itemReuseMin +
        this.rng() * (this.profile.itemReuseMax - this.profile.itemReuseMin);
    }

    const throttle: 0 | 1 =
      !racer.finished &&
      racer.spinTimer <= 0 &&
      racer.stallTimer <= 0 &&
      this.profile.throttleLiftEvery > 0 &&
      this.seq % this.profile.throttleLiftEvery === 0
        ? 0
        : 1;

    return {
      seq: this.seq,
      steer,
      throttle,
      brake: 0,
      boost,
      itemUseSeq: this.itemUseSeq,
    };
  }
}
