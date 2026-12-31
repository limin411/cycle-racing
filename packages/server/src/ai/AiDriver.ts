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
  private seq = 0;
  private itemUseSeq = 0;
  private itemUseTimer = 0;
  private hasHeldItem = false;
  private laneBias: number;

  constructor(racerId: string, seed: number) {
    this.rng = createSeedRng((seed ^ hashId(racerId)) >>> 0);
    this.laneBias = (this.rng() * 2 - 1) * 2.2;
  }

  /** Compute the next input; deterministic for a given seed and race history. */
  plan(racer: RacerState, ctx: AiPlanContext, dt: number): PlayerInput {
    this.seq += 1;
    if (racer.heldItem) {
      if (!this.hasHeldItem) {
        this.hasHeldItem = true;
        this.itemUseTimer = 0.5 + this.rng() * 1.0;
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
    const lookahead = sampleTrack(meta, (racer.s + 14) % total);
    if (Math.abs(lookahead.curvature) >= 0.003) {
      targetD = Math.sign(lookahead.curvature) * roadHalf * 0.45 + this.laneBias * 0.3;
    }

    // 2. Seek a nearby active item box when eligible.
    const canPickItem =
      ctx.config.itemsEnabled &&
      racer.heldItem === null &&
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
        if (ds < 0.5 || ds > 46) continue;
        if (!best || ds < best.ds) best = { ds, d: trig.d };
      }
      if (best) targetD = best.d;
    }

    // 3. Avoid hazards in the next ~12 m.
    for (const hazard of ctx.worldItems) {
      const ds = shortestSignedDeltaS(racer.s, hazard.s, total);
      if (ds < -1.5 || ds > 12) continue;
      if (Math.abs(hazard.d - racer.d) > 2.1) continue;
      targetD = hazard.d >= 0 ? hazard.d - 2.6 : hazard.d + 2.6;
    }

    // 4. Light separation from a racer directly ahead in the same lane.
    for (const other of ctx.racers) {
      if (other.id === racer.id || other.finished) continue;
      const ds = shortestSignedDeltaS(racer.s, other.s, total);
      if (ds < 1.2 || ds > 5.5) continue;
      if (Math.abs(other.d - racer.d) > COLLISION_DD * 1.4) continue;
      targetD = Math.abs(other.d) > 0.5 ? 0 : other.d >= 0 ? -2.2 : 2.2;
    }

    targetD = Math.max(-roadHalf * 0.85, Math.min(roadHalf * 0.85, targetD));
    const steer = Math.max(-1, Math.min(1, (targetD - racer.d) * 0.85));

    // 5. Sprint when energy is available and the track is not too curvy.
    const canBoost =
      racer.boostEnergy >= BOOST_MIN_ENERGY &&
      racer.superSprintTimer <= 0 &&
      Math.abs(sample.curvature) < 0.008 &&
      !racer.finished &&
      racer.spinTimer <= 0 &&
      racer.stallTimer <= 0;
    const boost: 0 | 1 = canBoost ? 1 : 0;

    // 6. Use held items after a short thinking delay.
    let itemUseNow = false;
    if (racer.heldItem && this.itemUseTimer <= 0 && !racer.finished) {
      itemUseNow = true;
      this.itemUseSeq += 1;
      this.itemUseTimer = 0.8 + this.rng() * 1.2;
    }

    return {
      seq: this.seq,
      steer,
      throttle: 1,
      brake: 0,
      boost,
      itemUseSeq: this.itemUseSeq,
    };
  }
}
