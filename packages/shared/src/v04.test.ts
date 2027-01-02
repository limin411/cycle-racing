import { describe, expect, it } from 'vitest';

import {
  CHAOS_EVENTS,
  GAME_MODES,
  computeTeamBattleScores,
  createSeedRng,
  createStartGrid,
  getLobbyStartReadiness,
  getTrackMeta,
  interpolateGhostFrame,
  isGameMode,
  isTeamId,
  quantizeGhostFrame,
  resolveRacerCollisions,
  rollChaosItem,
  type RoomPlayer,
} from './index.js';

function makePlayer(overrides: Partial<RoomPlayer>): RoomPlayer {
  return {
    id: 'p1',
    name: 'Rider',
    color: '#E63946',
    hatId: '',
    vehicleId: 'road_bike',
    device: 'pc',
    role: 'racer',
    isHost: false,
    isAi: false,
    ready: false,
    connected: true,
    ...overrides,
  };
}

describe('v0.4 modes, ghost replay & team battle helpers', () => {
  it('exposes all 6 game modes and validates mode/team ids', () => {
    expect(GAME_MODES).toEqual([
      'single',
      'grand_prix',
      'elimination',
      'team_battle',
      'party_chaos',
      'time_trial',
      'crown_chase',
    ]);
    for (const mode of GAME_MODES) expect(isGameMode(mode)).toBe(true);
    expect(isGameMode('unknown')).toBe(false);
    expect(isTeamId('red')).toBe(true);
    expect(isTeamId('blue')).toBe(true);
    expect(isTeamId('green')).toBe(false);
  });

  it('quantizes and smoothly interpolates ghost frames including lap wrap-around', () => {
    const f1 = quantizeGhostFrame({ tMs: 0, s: 995.126, d: -1.234, h: -0.5, steer: 2.0, posture: 'sit' });
    const f2 = quantizeGhostFrame({ tMs: 100, s: 5.0, d: 1.0, h: 0.8, steer: -0.5, posture: 'air' });
    expect(f1).toEqual({ tMs: 0, s: 995.13, d: -1.23, h: 0, steer: 1, posture: 'sit' });
    const mid = interpolateGhostFrame([f1, f2], 50, 1000)!;
    expect(mid.s).toBeCloseTo(0.065, 2);
    expect(mid.d).toBeCloseTo(-0.115, 2);
    expect(mid.h).toBeCloseTo(0.4, 2);
    expect(mid.posture).toBe('air');
  });

  it('skips lateral collision impulse for paired teammates via shouldSkipPair', () => {
    const meta = getTrackMeta('graybox_oval');
    const [a, b] = createStartGrid(meta, ['a', 'b'], 2);
    a.s = 100; a.d = 0; a.vd = 0;
    b.s = 100.2; b.d = 0; b.vd = 0;
    resolveRacerCollisions([a, b], meta, undefined, () => true);
    expect(a.vd).toBe(0);
    expect(b.vd).toBe(0);
    expect(a.d).toBe(0);
    expect(b.d).toBe(0);
  });

  it('computes team battle scores and rolls valid chaos items', () => {
    const summary = computeTeamBattleScores([
      { rank: 1, team: 'red' },
      { rank: 2, team: 'blue' },
      { rank: 3, team: 'blue' },
      { rank: 4, team: 'red' },
    ]);
    expect(summary).toEqual({ red: 23, blue: 22, winner: 'red' });
    expect(CHAOS_EVENTS).toEqual(['crosswind_storm', 'tailwind_frenzy', 'banana_rain']);
    const rng = createSeedRng(99);
    for (let i = 0; i < 100; i++) {
      expect(rollChaosItem(rng)).toBeTruthy();
    }
  });

  it('evaluates lobby start readiness requiring non-host racers only', () => {
    expect(getLobbyStartReadiness([])).toEqual({
      totalRacers: 0,
      guestsTotal: 0,
      guestsReady: 0,
      unreadyCount: 0,
      canStart: false,
    });
    expect(getLobbyStartReadiness([makePlayer({ id: 'h', isHost: true, ready: false })])).toEqual({
      totalRacers: 1,
      guestsTotal: 0,
      guestsReady: 0,
      unreadyCount: 0,
      canStart: true,
    });
    expect(
      getLobbyStartReadiness([
        makePlayer({ id: 'h', isHost: true, ready: false }),
        makePlayer({ id: 'g1', ready: false }),
        makePlayer({ id: 'g2', ready: true }),
        makePlayer({ id: 'ai1', isAi: true, ready: false }),
        makePlayer({ id: 'spec', role: 'spectator', ready: false }),
        makePlayer({ id: 'off', connected: false, ready: false }),
      ]),
    ).toEqual({
      totalRacers: 3,
      guestsTotal: 2,
      guestsReady: 1,
      unreadyCount: 1,
      canStart: false,
    });
    expect(
      getLobbyStartReadiness([
        makePlayer({ id: 'h', isHost: true, ready: false }),
        makePlayer({ id: 'g1', ready: true }),
        makePlayer({ id: 'g2', ready: true }),
        makePlayer({ id: 'spec', role: 'spectator', ready: false }),
      ]),
    ).toEqual({
      totalRacers: 3,
      guestsTotal: 2,
      guestsReady: 2,
      unreadyCount: 0,
      canStart: true,
    });
  });
});
