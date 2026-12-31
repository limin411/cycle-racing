import { describe, expect, it } from 'vitest';

import {
  createStartGrid,
  getTrackMeta,
  type RacerSnapshot,
  type RacerState,
} from '@cycle-racing/shared';

import {
  buildPredictionStepOptions,
  mergeAuthoritativeNonPositional,
  racerStateFromSnapshot,
} from './NetClient';

const snapshot: RacerSnapshot = {
  id: 'p1',
  s: 100,
  d: 1.5,
  h: 0,
  v: 12,
  vy: 0,
  vd: 0,
  steer: 0.25,
  lap: 1,
  rank: 2,
  nextCheckpointOrder: 1,
  boostEnergy: 55,
  posture: 'sit',
  boosting: false,
  boostPadTimer: 0,
  shieldTimer: 2.5,
  spinTimer: 0,
  stallTimer: 0,
  startBurstTimer: 0,
  heldItem: 'slipstream_magnet',
  pendingItem: null,
  itemRollEndsAtServerTime: 123456,
  superSprintTimer: 1.5,
  drafting: true,
  magnetTargetId: 'p2',
  magnetTimer: 2.25,
  crosswindTimer: 0.5,
  coneSlowTimer: 0.25,
  lastProcessedSeq: 7,
  lastItemUseSeq: 3,
  finished: false,
  connected: true,
  isAi: false,
  maxSpeedSeen: 16,
  airTimeTotal: 0,
  offroadTimeTotal: 0,
};

function flatMeta() {
  return getTrackMeta('graybox_oval');
}

describe('NetClient snapshot synchronization', () => {
  it('restores every Phase 2 snapshot field including magnetTimer', () => {
    const state = racerStateFromSnapshot(snapshot, flatMeta());
    expect(state).toMatchObject({
      id: 'p1',
      pendingItem: null,
      heldItem: 'slipstream_magnet',
      superSprintTimer: 1.5,
      drafting: true,
      magnetTargetId: 'p2',
      magnetTimer: 2.25,
      crosswindTimer: 0.5,
      coneSlowTimer: 0.25,
      shieldTimer: 2.5,
      lastConsumedItemSeq: 3,
    });
    expect(state.itemRollEndsAt).toBe(123456);
  });

  it('merges authoritative Phase 2 fields onto a predicted state', () => {
    const target = racerStateFromSnapshot(snapshot, flatMeta());
    const source = racerStateFromSnapshot(
      {
        ...snapshot,
        heldItem: null,
        pendingItem: 'energy_drink',
        itemRollEndsAtServerTime: 999,
        superSprintTimer: 0.4,
        drafting: false,
        magnetTargetId: 'p3',
        magnetTimer: 1.1,
        crosswindTimer: 0,
        coneSlowTimer: 0,
        shieldTimer: 0,
        lastItemUseSeq: 4,
      },
      flatMeta(),
    );
    mergeAuthoritativeNonPositional(target, source);
    expect(target).toMatchObject({
      heldItem: null,
      pendingItem: 'energy_drink',
      superSprintTimer: 0.4,
      drafting: false,
      magnetTargetId: 'p3',
      magnetTimer: 1.1,
      crosswindTimer: 0,
      coneSlowTimer: 0,
      shieldTimer: 0,
      lastConsumedItemSeq: 4,
    });
    expect(target.itemRollEndsAt).toBe(999);
  });
});

describe('NetClient prediction options', () => {
  const meta = flatMeta();
  const makePredicted = (): RacerState => {
    const racer = createStartGrid(meta, ['p1'], 2)[0];
    racer.s = 100;
    racer.d = 0;
    racer.lap = 1;
    return racer;
  };

  it('matches server draft, rubber band and magnet target inputs', () => {
    const predicted = makePredicted();
    predicted.magnetTargetId = 'p2';
    predicted.magnetTimer = 2;
    const latest = [
      { id: 'p2', s: 108, d: 0.5, finished: false, lap: 1 },
      { id: 'p3', s: 300, d: 0, finished: false, lap: 2 },
    ];
    const options = buildPredictionStepOptions(predicted, latest, meta, true, 5000);
    expect(options.elapsedMs).toBe(5000);
    expect(options.draft).toBeCloseTo(1.15, 6);
    expect(options.rubberBand).toBeCloseTo(1.06, 6);
    expect(options.magnetTargetD).toBe(0.5);

    const disabled = buildPredictionStepOptions(predicted, latest, meta, false, 5000);
    expect(disabled.rubberBand).toBe(1);

    predicted.shieldTimer = 2;
    const shielded = buildPredictionStepOptions(predicted, [], meta, false, 0);
    expect(shielded.draft).toBeCloseTo(1.15, 6);
  });
});
