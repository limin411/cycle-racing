import { describe, expect, it } from 'vitest';

import {
  CHAOS_EVENT_INTERVAL_SEC,
  CHAOS_RESPAWN_MS,
  type C2SMessage,
  type S2CMessage,
} from '@cycle-racing/shared';

import { createServer } from './index.js';
import { RoomManager, type RoomClient } from './room/RoomManager.js';

class FakeClient implements RoomClient {
  messages: S2CMessage[] = [];
  send(message: S2CMessage): void {
    this.messages.push(message);
  }
  all<T extends S2CMessage['type']>(type: T): Extract<S2CMessage, { type: T }>[] {
    return this.messages.filter((m): m is Extract<S2CMessage, { type: T }> => m.type === type);
  }
  last<T extends S2CMessage['type']>(type: T): Extract<S2CMessage, { type: T }> | undefined {
    const list = this.all(type);
    return list[list.length - 1];
  }
  clear(): void {
    this.messages.length = 0;
  }
}

function createHarness(mode: 'elimination' | 'team_battle' | 'party_chaos' | 'time_trial', laps = 2) {
  let clock = 8_000_000;
  const room = new RoomManager({
    now: () => clock,
    lanUrl: 'http://127.0.0.1:3000',
    countdownMs: 100,
  });
  const send = (client: FakeClient, msg: C2SMessage | Record<string, unknown>) => {
    room.receive(client, JSON.stringify(msg));
  };
  const host = new FakeClient();
  const p2 = new FakeClient();
  const p3 = new FakeClient();
  send(host, { type: 'join', name: 'Alice', color: '#E63946', hatId: 'hat_crown', device: 'pc' });
  send(p2, { type: 'join', name: 'Bob', color: '#2476D6', hatId: 'hat_cap', device: 'pc' });
  send(p3, { type: 'join', name: 'Cara', color: '#40D6A0', hatId: 'hat_bunny', device: 'pc' });
  send(host, {
    type: 'room_config',
    trackId: 'sunny_seaside',
    laps,
    itemsEnabled: true,
    fillToRacers: 0,
    rubberBand: false,
    aiDifficulty: 'medium',
    vehicleStatsEnabled: true,
    mode,
    gpTracks: ['sunny_seaside', 'neon_city'],
  });
  return {
    room,
    host,
    p2,
    p3,
    send,
    now: () => clock,
    startRace: () => {
      send(p2, { type: 'ready', ready: true });
      send(p3, { type: 'ready', ready: true });
      send(host, { type: 'start_race' });
      const cd = host.last('race_countdown')!;
      clock = cd.startAtServerTime;
      room.tick();
    },
    stepTicks: (count: number) => {
      for (let i = 0; i < count; i++) {
        clock += 35;
        room.tick();
      }
    },
  };
}

describe('v0.4 modes, ghost replay & /tv broadcast watcher', () => {
  it('supports tv_watch without consuming a player seat and streams snapshots', () => {
    const h = createHarness('party_chaos');
    const tv = new FakeClient();
    h.send(tv, { type: 'tv_watch' });
    expect(h.room.getTvWatcherCount()).toBe(1);
    expect(h.room.getRoomState().players).toHaveLength(3);
    h.startRace();
    h.stepTicks(3);
    expect(tv.last('race_countdown')).toBeDefined();
    expect(tv.last('snapshot')).toBeDefined();
    h.room.disconnect(tv);
    expect(h.room.getTvWatcherCount()).toBe(0);
  });

  it('keeps tv_watch and player sockets mutually exclusive and cleans up players on disconnect', () => {
    const h = createHarness('single', 1);
    const beforeCount = h.room.getRoomState().players.length;

    // An active player socket cannot also register as a TV watcher.
    h.send(h.host, { type: 'tv_watch' });
    expect(h.host.last('error')?.code).toBe('already_joined');
    expect(h.room.getTvWatcherCount()).toBe(0);

    // A TV watcher that later joins on the same socket is removed from tvClients
    // and properly removed from the room on disconnect.
    const switcher = new FakeClient();
    h.send(switcher, { type: 'tv_watch' });
    expect(h.room.getTvWatcherCount()).toBe(1);
    h.send(switcher, { type: 'join', name: 'FormerTv', color: '#22c55e', hatId: 'hat_cap', device: 'pc' });
    expect(h.room.getTvWatcherCount()).toBe(0);
    expect(h.room.getRoomState().players).toHaveLength(beforeCount + 1);
    h.room.disconnect(switcher);
    expect(h.room.getRoomState().players).toHaveLength(beforeCount);
    expect(h.room.getTvWatcherCount()).toBe(0);
  });

  it('eliminates the trailing racer on lap completion in elimination mode', () => {
    const h = createHarness('elimination', 3);
    h.startRace();
    const [r1, r2, r3] = h.room.getRacers();
    r1.lap = 2; r1.s = 20;
    r2.lap = 2; r2.s = 10;
    r3.lap = 1; r3.s = 100;
    h.host.clear();
    h.stepTicks(1);
    expect(r3.eliminated).toBe(true);
    expect(r3.finished).toBe(true);
    const elimEvent = h.host.all('event').find((e) => e.kind === 'player_eliminated');
    expect(elimEvent?.payload.playerId).toBe(r3.id);
    expect(elimEvent?.payload.rank).toBe(3);
  });

  it('supports team assignment, skips teammate collisions and scores team_battle results', () => {
    const h = createHarness('team_battle', 1);
    h.send(h.host, { type: 'set_team', targetPlayerId: 'p1', team: 'red' });
    h.send(h.host, { type: 'set_team', targetPlayerId: 'p2', team: 'red' });
    h.send(h.host, { type: 'set_team', targetPlayerId: 'p3', team: 'blue' });
    h.startRace();
    const [r1, r2, r3] = h.room.getRacers();
    // Overlapping red teammates should receive zero lateral push.
    r1.s = 50; r1.d = 0; r1.vd = 0; r1.h = 0;
    r2.s = 50.1; r2.d = 0; r2.vd = 0; r2.h = 0;
    r3.s = 200; r3.d = 0;
    h.stepTicks(1);
    expect(Math.abs(r1.vd)).toBe(0);
    expect(Math.abs(r2.vd)).toBe(0);

    // Finish all 3 racers: p1 (red) #1, p2 (red) #2, p3 (blue) #3.
    r1.finished = true; r1.finishTimeMs = 10000; r1.lap = 2; r1.s = 10;
    r2.finished = true; r2.finishTimeMs = 11000; r2.lap = 2; r2.s = 9;
    r3.finished = true; r3.finishTimeMs = 12000; r3.lap = 2; r3.s = 8;
    h.stepTicks(1);
    const result = h.host.last('race_result')!;
    expect(result.teamBattle).toEqual({ red: 27, blue: 10, winner: 'red' });
  });

  it('uses fast respawn and triggers chaos_event in party_chaos mode', () => {
    const h = createHarness('party_chaos', 2);
    h.startRace();
    const ticksForEvent = Math.ceil((CHAOS_EVENT_INTERVAL_SEC + 1) * 30);
    h.stepTicks(ticksForEvent);
    expect(h.host.all('event').some((e) => e.kind === 'chaos_event')).toBe(true);
    expect(CHAOS_RESPAWN_MS).toBe(2000);
  });

  it('records ghost replay in time_trial and serves it via GET /api/ghosts/:trackId', async () => {
    const srv = await createServer({ port: 0, host: '127.0.0.1' });
    try {
      const host = new FakeClient();
      srv.room.receive(host, { type: 'join', name: 'Ghoster', color: '#E63946', hatId: 'hat_crown', device: 'pc' });
      srv.room.receive(host, {
        type: 'room_config',
        trackId: 'sunny_seaside',
        laps: 1,
        itemsEnabled: true,
        fillToRacers: 0,
        rubberBand: false,
        aiDifficulty: 'medium',
        vehicleStatsEnabled: true,
        mode: 'time_trial',
        gpTracks: ['sunny_seaside'],
      });
      srv.room.receive(host, { type: 'start_race' });
      const cd = host.last('race_countdown')!;
      srv.room.tick(cd.startAtServerTime);
      for (let i = 1; i <= 15; i++) {
        srv.room.tick(cd.startAtServerTime + i * 50);
      }
      const r1 = srv.room.getRacers()[0]!;
      r1.finished = true;
      r1.finishTimeMs = 12345;
      srv.room.tick(cd.startAtServerTime + 800);
      await new Promise((r) => setTimeout(r, 40));

      const res = await fetch(`${srv.url}/api/ghosts/sunny_seaside`).then((r) => r.json()) as {
        trackId: string;
        ghost: { lapTimeMs: number; frames: unknown[]; playerName: string } | null;
      };
      expect(res.trackId).toBe('sunny_seaside');
      expect(res.ghost).not.toBeNull();
      expect(res.ghost!.playerName).toBe('Ghoster');
      expect(res.ghost!.lapTimeMs).toBe(12345);
      expect(res.ghost!.frames.length).toBeGreaterThanOrEqual(2);

      const health = await fetch(`${srv.url}/health`).then((r) => r.json()) as { tvWatchers: number };
      expect(health.tvWatchers).toBe(0);
    } finally {
      await srv.close();
    }
  });
});
