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
  NetClient,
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

  it('restores and merges heldItem2 and pendingItemSlot', () => {
    const target = racerStateFromSnapshot(
      { ...snapshot, heldItem: 'energy_drink', heldItem2: 'aero_shield', pendingItemSlot: 1 },
      flatMeta(),
    );
    expect(target.heldItem2).toBe('aero_shield');
    expect(target.pendingItemSlot).toBe(1);
    const updated = racerStateFromSnapshot(
      {
        ...snapshot,
        heldItem: null,
        heldItem2: 'banana_peel',
        heldItem2Charges: 2,
        pendingItemSlot: 0,
      },
      flatMeta(),
    );
    mergeAuthoritativeNonPositional(target, updated);
    expect(target.heldItem2).toBe('banana_peel');
    expect(target.heldItem2Charges).toBe(2);
    expect(target.pendingItemSlot).toBe(0);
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

  it('interpolates smoothly between previous and current fixed-step predicted states', () => {
    const client = new NetClient({ autoReconnect: false, storage: null });
    const internal = client as unknown as {
      _playerId: string;
      _room: unknown;
      prevPredictedState: RacerState;
      predictedState: RacerState;
      snapshotBuffer: Array<{ serverTime: number; racers: Map<string, RacerSnapshot> }>;
      latestSnapshot: { racers: RacerSnapshot[] };
    };
    internal._playerId = 'p1';
    internal._room = {
      phase: 'racing',
      activeTrackId: 'graybox_oval',
      config: { trackId: 'graybox_oval', laps: 2, rubberBand: false, vehicleStatsEnabled: false },
      players: [{ id: 'p1', role: 'racer', vehicleId: 'road_bike', color: '#ff0000', hatId: null }],
    };
    const prev = makePredicted();
    prev.s = 100;
    prev.d = 0;
    prev.vd = 4;
    const curr = makePredicted();
    curr.s = 100.6;
    curr.d = 0.2;
    curr.vd = 2;
    internal.prevPredictedState = prev;
    internal.predictedState = curr;
    internal.snapshotBuffer = [{ serverTime: 1000, racers: new Map([['p1', snapshot]]) }];
    internal.latestSnapshot = { racers: [snapshot] };

    const startRender = client.getRenderRacers(1080, 0)[0];
    const midRender = client.getRenderRacers(1080, 1 / 60)[0];
    const endRender = client.getRenderRacers(1080, 1 / 30)[0];
    expect(startRender.s).toBeCloseTo(100, 5);
    expect(midRender.s).toBeCloseTo(100.3, 5);
    expect(midRender.d).toBeCloseTo(0.1, 5);
    expect(midRender.vd).toBeCloseTo(3, 5);
    expect(endRender.s).toBeCloseTo(100.6, 5);
    expect(client.getLocalRacerState()?.s).toBeCloseTo(100.6, 6);
    client.dispose();
  });

  it('absorbs reconciliation deltas in render-only visualError and decays them smoothly', () => {
    const client = new NetClient({ autoReconnect: false, storage: null });
    const internal = client as unknown as {
      _playerId: string;
      _room: unknown;
      prevPredictedState: RacerState;
      predictedState: RacerState;
      snapshotBuffer: Array<{ serverTime: number; racers: Map<string, RacerSnapshot> }>;
      latestSnapshot: { racers: RacerSnapshot[] };
      visualErrorS: number;
      reconcileLocalPrediction: (racers: readonly RacerSnapshot[]) => void;
    };
    internal._playerId = 'p1';
    internal._room = {
      phase: 'racing',
      activeTrackId: 'graybox_oval',
      config: { trackId: 'graybox_oval', laps: 2, rubberBand: false, vehicleStatsEnabled: false },
      players: [{ id: 'p1', role: 'racer', vehicleId: 'road_bike', color: '#ff0000', hatId: null }],
    };
    const predicted = makePredicted();
    predicted.s = 100;
    predicted.v = 16;
    internal.prevPredictedState = { ...predicted };
    internal.predictedState = predicted;
    const aheadSnap: RacerSnapshot = { ...snapshot, s: 100.8, lap: 1, lastProcessedSeq: 1 };
    internal.snapshotBuffer = [{ serverTime: 1000, racers: new Map([['p1', aheadSnap]]) }];
    internal.latestSnapshot = { racers: [aheadSnap] };

    internal.reconcileLocalPrediction([aheadSnap]);
    const immediatelyAfter = client.getRenderRacers(1080, 1 / 30)[0];
    // Authoritative prediction pulled forward by 0.2m, render position stays continuous at 100.0m!
    expect(client.getLocalRacerState()?.s).toBeCloseTo(100.2, 3);
    expect(immediatelyAfter.s).toBeCloseTo(100.0, 3);

    client.stepVisualError(0.1);
    const afterDecay = client.getRenderRacers(1080, 1 / 30)[0];
    expect(afterDecay.s).toBeGreaterThan(100.1);
    expect(afterDecay.s).toBeLessThanOrEqual(100.2);
    client.dispose();
  });

  it('skips reading persisted session credentials when restoreSession is false', () => {
    const data = new Map<string, string>([
      [
        'cycle_racing_session_v1',
        JSON.stringify({ playerId: 'p9', reconnectToken: 'tok-9' }),
      ],
    ]);
    const storage = {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => {
        data.set(key, value);
      },
      removeItem: (key: string) => {
        data.delete(key);
      },
      clear: () => {
        data.clear();
      },
      key: () => null,
      get length() {
        return data.size;
      },
    } as Storage;

    const tvClient = new NetClient({ autoReconnect: false, restoreSession: false, storage });
    expect(tvClient.playerId).toBeNull();
    expect(tvClient.reconnectToken).toBeNull();
    // Does not wipe the player's stored session either.
    expect(data.size).toBe(1);
    tvClient.dispose();

    const playerClient = new NetClient({ autoReconnect: false, storage });
    expect(playerClient.playerId).toBe('p9');
    expect(playerClient.reconnectToken).toBe('tok-9');
    playerClient.dispose();
  });
});
