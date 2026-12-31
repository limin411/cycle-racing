import { describe, expect, it } from 'vitest';

import {
  createStartGrid,
  getTrackMeta,
  type PlayerInput,
  type RacerState,
  type RoomConfig,
} from '@cycle-racing/shared';

import { AiDriver } from './AiDriver.js';

const meta = getTrackMeta('graybox_oval');
const config: RoomConfig = {
  trackId: 'graybox_oval',
  laps: 1,
  itemsEnabled: true,
  fillToRacers: 0,
  rubberBand: true,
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

  it('uses a 0.5-1.5s think delay after acquiring a held item, even after waiting empty-handed', () => {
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
