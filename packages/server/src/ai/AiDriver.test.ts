import { describe, expect, it } from 'vitest';

import {
  createStartGrid,
  getTrackMeta,
  type PlayerInput,
  type RacerState,
  type RoomConfig,
} from '@cycle-racing/shared';

import { AI_DIFFICULTY_PROFILES, AiDriver } from './AiDriver.js';

const meta = getTrackMeta('graybox_oval');
const config: RoomConfig = {
  trackId: 'graybox_oval',
  laps: 1,
  itemsEnabled: true,
  fillToRacers: 0,
  rubberBand: true,
  aiDifficulty: 'medium',
};

function makeRacer(): RacerState {
  const racer = createStartGrid(meta, ['r1'], 1)[0];
  racer.s = 100;
  racer.d = 0;
  racer.v = 10;
  racer.lap = 1;
  return racer;
}

function ctxFor(racer: RacerState) {
  return { meta, racers: [racer], worldItems: [], itemBoxes: [], config };
}

function runSequence(driver: AiDriver, racer: RacerState, ticks: number): PlayerInput[] {
  const inputs: PlayerInput[] = [];
  for (let i = 0; i < ticks; i++) {
    inputs.push(driver.plan(racer, ctxFor(racer), 1 / 30));
  }
  return inputs;
}

describe('AiDriver determinism and item delay', () => {
  it('produces an identical input sequence for the same racer id and seed', () => {
    const racerA = makeRacer();
    const racerB = makeRacer();
    const a = runSequence(new AiDriver('ai_1', 42), racerA, 120);
    const b = runSequence(new AiDriver('ai_1', 42), racerB, 120);
    expect(a).toEqual(b);

    // Different seeds consume RNG differently when an item is held.
    const heldA = makeRacer();
    heldA.heldItem = 'aero_shield';
    const heldB = makeRacer();
    heldB.heldItem = 'aero_shield';
    const seqA = runSequence(new AiDriver('ai_1', 42), heldA, 60);
    const seqB = runSequence(new AiDriver('ai_1', 43), heldB, 60);
    expect(seqA.map((i) => i.itemUseSeq).filter((v) => v > 0).length).toBeGreaterThan(0);
    expect(seqA).not.toEqual(seqB);
  });

  it('uses a 0.5-1.5s medium think delay after acquiring a held item, even after waiting empty-handed', () => {
    const driver = new AiDriver('ai_1', 7);
    const racer = makeRacer();
    // Wait >2s empty-handed so any global/startup timer has already expired.
    for (let i = 0; i < 70; i++) {
      const input = driver.plan(racer, ctxFor(racer), 1 / 30);
      expect(input.itemUseSeq).toBe(0);
    }
    racer.heldItem = 'aero_shield';
    let usedAt = -1;
    const dt = 1 / 30;
    for (let i = 1; i <= 60; i++) {
      const input = driver.plan(racer, ctxFor(racer), dt);
      if (input.itemUseSeq > 0) {
        usedAt = i * dt;
        break;
      }
    }
    expect(usedAt).toBeGreaterThanOrEqual(0.5 - 1e-9);
    expect(usedAt).toBeLessThanOrEqual(1.5 + 1e-9);
  });
});

describe('AiDriver difficulty profiles', () => {
  function firstUseDelay(difficulty: 'easy' | 'medium' | 'hard'): number {
    const driver = new AiDriver('ai_1', 7, difficulty);
    const racer = makeRacer();
    racer.heldItem = 'aero_shield';
    const dt = 1 / 30;
    for (let i = 1; i <= 120; i++) {
      const input = driver.plan(racer, ctxFor(racer), dt);
      if (input.itemUseSeq > 0) return i * dt;
    }
    return Infinity;
  }

  it('orders item thinking delays easy > medium > hard while staying deterministic', () => {
    const easy = firstUseDelay('easy');
    const medium = firstUseDelay('medium');
    const hard = firstUseDelay('hard');
    expect(easy).toBeGreaterThan(medium);
    expect(medium).toBeGreaterThan(hard);
    expect(easy).toBeGreaterThanOrEqual(AI_DIFFICULTY_PROFILES.easy.itemDelayMin - 1e-9);
    expect(easy).toBeLessThanOrEqual(AI_DIFFICULTY_PROFILES.easy.itemDelayMax + 1e-9);
    expect(hard).toBeGreaterThanOrEqual(AI_DIFFICULTY_PROFILES.hard.itemDelayMin - 1e-9);
    expect(hard).toBeLessThanOrEqual(AI_DIFFICULTY_PROFILES.hard.itemDelayMax + 1e-9);
    expect(firstUseDelay('easy')).toBe(easy);
  });

  it('easy periodically lifts throttle while medium/hard always pedal on clear straights', () => {
    for (const difficulty of ['easy', 'medium', 'hard'] as const) {
      const driver = new AiDriver('ai_1', 11, difficulty);
      const racer = makeRacer();
      const inputs = runSequence(driver, racer, 24);
      const lifted = inputs.filter((input) => input.throttle === 0).length;
      if (difficulty === 'easy') {
        expect(lifted).toBeGreaterThanOrEqual(3);
      } else {
        expect(lifted).toBe(0);
      }
    }
  });

  it('hard exploits boosts on bends where medium and easy hold back', () => {
    const curvedMeta = {
      ...meta,
      samples: meta.samples.map((sample) => ({ ...sample, curvature: 0.01 })),
    };
    const result: Record<string, 0 | 1> = {};
    for (const difficulty of ['easy', 'medium', 'hard'] as const) {
      const racer = makeRacer();
      racer.boostEnergy = 100;
      const driver = new AiDriver('ai_1', 9, difficulty);
      const input = driver.plan(
        racer,
        { meta: curvedMeta, racers: [racer], worldItems: [], itemBoxes: [], config },
        1 / 30,
      );
      result[difficulty] = input.boost;
    }
    expect(result).toEqual({ easy: 0, medium: 0, hard: 1 });
  });

  it('profiles are monotonically stronger from easy to hard', () => {
    const { easy, medium, hard } = AI_DIFFICULTY_PROFILES;
    expect(easy.lookahead).toBeLessThan(medium.lookahead);
    expect(medium.lookahead).toBeLessThan(hard.lookahead);
    expect(easy.itemBoxSeekRange).toBeLessThan(medium.itemBoxSeekRange);
    expect(medium.itemBoxSeekRange).toBeLessThan(hard.itemBoxSeekRange);
    expect(easy.itemDelayMin).toBeGreaterThan(medium.itemDelayMin);
    expect(medium.itemDelayMin).toBeGreaterThan(hard.itemDelayMin);
    expect(easy.steerGain).toBeLessThan(medium.steerGain);
    expect(medium.steerGain).toBeLessThan(hard.steerGain);
    expect(easy.boostMaxCurvature).toBeLessThan(medium.boostMaxCurvature);
    expect(medium.boostMaxCurvature).toBeLessThan(hard.boostMaxCurvature);
  });
});
