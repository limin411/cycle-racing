import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';

import {
  BOOST_START_BURST_SEC,
  BOOST_START_STALL_SEC,
  DEFAULT_ROOM_CONFIG,
  DISCONNECT_TIMEOUT_SEC,
  FINISH_GRACE_SEC,
  createStartGrid,
  getCatalog,
  getTrackMeta,
  type C2SMessage,
  type RacerState,
  type S2CMessage,
} from '@cycle-racing/shared';

import { buildLanNotice, getLanInfo, parseLanConfig, selectLanCandidates } from '../http/lan.js';
import {
  RoomManager,
  computePartyAwards,
  type RoomClient,
  type RoomManagerOptions,
} from './RoomManager.js';
import { createServer, type CycleRacingServer } from '../index.js';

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

const send = (client: FakeClient, msg: C2SMessage | unknown) => {
  // Access private receive via cast-free public API in tests
  (client as unknown as { _room?: RoomManager })._room?.receive(client, JSON.stringify(msg));
};

interface Harness {
  room: RoomManager;
  now: () => number;
  advance: (ms: number) => void;
  setNow: (ms: number) => void;
  client: (id?: string) => FakeClient;
  join: (client: FakeClient, name: string, extra?: Partial<Record<string, unknown>>) => Extract<S2CMessage, { type: 'welcome' }>;
  sendTo: (client: FakeClient, msg: C2SMessage | unknown) => void;
}

function createHarness(options: Partial<RoomManagerOptions> = {}): Harness {
  let clock = 1_000_000;
  const room = new RoomManager({
    now: () => clock,
    lanUrl: 'http://192.168.1.23:3000',
    countdownMs: 3000,
    ...options,
  });
  const clients: FakeClient[] = [];
  const sendTo = (client: FakeClient, msg: C2SMessage | unknown) => {
    room.receive(client, JSON.stringify(msg));
  };
  return {
    room,
    now: () => clock,
    advance: (ms) => {
      clock += ms;
    },
    setNow: (ms) => {
      clock = ms;
    },
    client: () => {
      const c = new FakeClient();
      clients.push(c);
      return c;
    },
    sendTo,
    join: (client, name, extra = {}) => {
      sendTo(client, {
        type: 'join',
        name,
        color: '#E63946',
        hatId: 'hat_crown',
        device: 'pc',
        ...extra,
      });
      const welcome = client.last('welcome');
      if (!welcome) throw new Error(`join did not return welcome for ${name}`);
      return welcome;
    },
  };
}

void send;

// ===========================================================================
// LAN discovery & config
// ===========================================================================

describe('LAN discovery & config', () => {
  const fakeInterfaces = {
    lo0: [{ address: '127.0.0.1', family: 'IPv4', internal: true }],
    utun3: [{ address: '192.168.99.9', family: 'IPv4', internal: false }],
    bridge0: [{ address: '192.168.1.99', family: 'IPv4', internal: false }],
    docker0: [{ address: '172.17.0.1', family: 'IPv4', internal: false }],
    awdl0: [{ address: '169.254.10.1', family: 'IPv4', internal: false }],
    llw0: [{ address: '192.168.1.98', family: 'IPv4', internal: false }],
    en0: [
      { address: 'fe80::1', family: 'IPv6', internal: false },
      { address: '192.168.1.23', family: 'IPv4', internal: false },
    ],
    en1: [{ address: '172.20.5.6', family: 'IPv4', internal: false }],
    en5: [{ address: '10.0.0.8', family: 'IPv4', internal: false }],
    tun0: [{ address: '198.18.0.5', family: 'IPv4', internal: false }],
    en2: [{ address: '8.8.8.8', family: 'IPv4', internal: false }],
    en3: [{ address: '169.254.1.2', family: 'IPv4', internal: false }],
    foo0: [{ address: '192.168.2.77', family: 'IPv4', internal: false }],
  } as unknown as NodeJS.Dict<os.NetworkInterfaceInfo[]>;

  it('selects physical RFC1918 interfaces first and excludes loopback/virtual/proxy ranges', () => {
    const candidates = selectLanCandidates(fakeInterfaces);
    expect(candidates.map((c) => c.address)).toEqual([
      '192.168.1.23',
      '172.20.5.6',
      '10.0.0.8',
      '192.168.2.77',
      '8.8.8.8',
    ]);
    expect(candidates[0]).toMatchObject({ name: 'en0', address: '192.168.1.23' });
    const names = candidates.map((c) => c.name);
    for (const excluded of ['lo0', 'utun3', 'bridge0', 'docker0', 'awdl0', 'llw0', 'tun0', 'en3']) {
      expect(names).not.toContain(excluded);
    }
  });

  it('parseLanConfig honours CLI > env > defaults and ignores invalid port', () => {
    expect(parseLanConfig([], {})).toEqual({ host: undefined, port: 3000 });
    expect(parseLanConfig([], { HOST: '192.168.1.5', PORT: '4000' })).toEqual({
      host: '192.168.1.5',
      port: 4000,
    });
    expect(
      parseLanConfig(['--host', '10.0.0.2', '--port', '8080'], { HOST: '192.168.1.5', PORT: '4000' }),
    ).toEqual({ host: '10.0.0.2', port: 8080 });
    expect(parseLanConfig(['--host=10.0.0.9', '--port=4321'], {})).toEqual({
      host: '10.0.0.9',
      port: 4321,
    });
    expect(parseLanConfig(['--port', 'abc'], {})).toEqual({ host: undefined, port: 3000 });
  });

  it('getLanInfo builds url, candidate list, QR data URL, ASCII QR and notice', async () => {
    const info = await getLanInfo({ port: 3000, interfaces: fakeInterfaces });
    expect(info.port).toBe(3000);
    expect(info.lanUrl).toBe('http://192.168.1.23:3000');
    expect(info.candidates.map((c) => c.address)).toEqual([
      '192.168.1.23',
      '172.20.5.6',
      '10.0.0.8',
      '192.168.2.77',
      '8.8.8.8',
    ]);
    expect(info.qrDataUrl).toMatch(/^data:image\/png;base64,/);
    expect(info.qrDataUrl.length).toBeGreaterThan(200);
    expect(info.qrAscii.length).toBeGreaterThan(50);
    expect(info.notice).toMatch(/AP/);
    expect(info.notice).toMatch(/防火墙|firewall/i);
    expect(info.notice).toContain('3000');
    expect(buildLanNotice(3000)).toBe(info.notice);
  });

  it('host override becomes primary lanUrl and empty interfaces fall back to localhost', async () => {
    const override = await getLanInfo({ port: 3000, host: '10.1.2.3', interfaces: {} });
    expect(override.lanUrl).toBe('http://10.1.2.3:3000');
    const fallback = await getLanInfo({ port: 3456, interfaces: {} });
    expect(fallback.lanUrl).toBe('http://localhost:3456');
    expect(fallback.candidates).toEqual([]);
  });
});

// ===========================================================================
// RoomManager lobby & lifecycle (Slice A)
// ===========================================================================

describe('RoomManager lobby & round lifecycle', () => {
  it('join assigns playerId + reconnectToken; first joiner is host', () => {
    const h = createHarness();
    const a = h.client();
    const b = h.client();
    const welcomeA = h.join(a, 'Alice');
    expect(welcomeA.type).toBe('welcome');
    expect(welcomeA.playerId).toBeTruthy();
    expect(welcomeA.reconnectToken).toMatch(/^[a-f0-9]{16,}$/);
    expect(welcomeA.isHost).toBe(true);
    expect(welcomeA.role).toBe('racer');
    expect(welcomeA.lanUrl).toBe('http://192.168.1.23:3000');
    expect(welcomeA.serverTime).toBe(h.now());
    expect(welcomeA.room.phase).toBe('lobby');
    expect(welcomeA.room.config).toEqual(DEFAULT_ROOM_CONFIG);

    const welcomeB = h.join(b, 'Bob');
    expect(welcomeB.isHost).toBe(false);
    expect(welcomeB.role).toBe('racer');
    expect(welcomeB.playerId).not.toBe(welcomeA.playerId);
    expect(welcomeB.room.players.map((p) => p.name)).toEqual(['Alice', 'Bob']);
    // room_update broadcast includes both players
    const update = a.last('room_update');
    expect(update?.room.players).toHaveLength(2);
  });

  it('ping replies pong immediately with serverTime', () => {
    const h = createHarness();
    const a = h.client();
    h.join(a, 'Alice');
    h.sendTo(a, { type: 'ping', clientTime: 123456 });
    const pong = a.last('pong');
    expect(pong).toMatchObject({ type: 'pong', clientTime: 123456, serverTime: h.now() });
    // invalid clientTime is coerced safely
    h.sendTo(a, { type: 'ping', clientTime: 'nope' });
    expect(a.last('pong')?.clientTime).toBe(0);
  });

  it('handles malformed JSON and unknown/invalid messages with error responses', () => {
    const h = createHarness();
    const a = h.client();
    h.room.receive(a, '{not valid json');
    expect(a.last('error')?.code).toBe('invalid_json');
    h.room.receive(a, JSON.stringify({ type: 'nope' }));
    expect(a.last('error')?.code).toBe('invalid_message');
    h.room.receive(a, JSON.stringify(null));
    expect(a.last('error')?.code).toBe('invalid_message');
    h.join(a, 'Alice');
    // non-host? no — first user is host; select invalid vehicle
    h.sendTo(a, { type: 'select_vehicle', vehicleId: 'missing_vehicle' });
    expect(a.last('error')?.code).toBe('invalid_vehicle');
  });

  it('ready and select_vehicle update player state and broadcast room_update', () => {
    const h = createHarness();
    const a = h.client();
    const b = h.client();
    h.join(a, 'Alice');
    h.join(b, 'Bob');
    h.sendTo(b, { type: 'ready', ready: true });
    expect(b.last('room_update')?.room.players.find((p) => p.name === 'Bob')?.ready).toBe(true);
    h.sendTo(b, { type: 'select_vehicle', vehicleId: getCatalog().vehicles[0].id });
    expect(b.last('room_update')?.room.players.find((p) => p.name === 'Bob')?.vehicleId).toBe(
      getCatalog().vehicles[0].id,
    );
  });

  it('room_config is host-only and validates track/laps/fillToRacers', () => {
    const h = createHarness();
    const a = h.client();
    const b = h.client();
    h.join(a, 'Alice');
    h.join(b, 'Bob');

    h.sendTo(b, { ...DEFAULT_ROOM_CONFIG, type: 'room_config', laps: 3 });
    expect(b.last('error')?.code).toBe('not_host');

    for (const bad of [
      { ...DEFAULT_ROOM_CONFIG, trackId: 'missing_track', laps: 2 },
      { ...DEFAULT_ROOM_CONFIG, laps: 9 },
      { ...DEFAULT_ROOM_CONFIG, fillToRacers: 5 },
    ]) {
      h.sendTo(a, { type: 'room_config', ...bad });
      expect(a.last('error')?.code).toBe('invalid_room_config');
    }

    h.sendTo(a, {
      type: 'room_config',
      trackId: 'graybox_oval',
      laps: 3,
      itemsEnabled: false,
      fillToRacers: 4,
      rubberBand: false,
    });
    const update = b.last('room_update');
    expect(update?.room.config).toEqual({
      trackId: 'graybox_oval',
      laps: 3,
      itemsEnabled: false,
      fillToRacers: 4,
      rubberBand: false,
      aiDifficulty: 'medium',
      vehicleStatsEnabled: true,
      mode: 'single',
      gpTracks: ['sunny_seaside', 'neon_city', 'forest_trail', 'snow_village'],
      layoutVariant: 'normal',
      mutators: [],
    });
  });

  it('room_config validates aiDifficulty, accepts three levels and keeps prior value when omitted', () => {
    const h = createHarness();
    const a = h.client();
    const b = h.client();
    h.join(a, 'Alice');
    h.join(b, 'Bob');

    const base = { ...h.room.getRoomState().config, type: 'room_config' as const };
    h.sendTo(a, { ...base, aiDifficulty: 'easy' });
    expect(b.last('room_update')?.room.config.aiDifficulty).toBe('easy');

    h.sendTo(a, { ...base, aiDifficulty: 'hard' });
    expect(b.last('room_update')?.room.config.aiDifficulty).toBe('hard');

    h.sendTo(a, { ...base, aiDifficulty: 'nightmare' as never });
    expect(a.last('error')?.code).toBe('invalid_room_config');
    expect(h.room.getRoomState().config.aiDifficulty).toBe('hard');

    // Old clients that omit aiDifficulty keep the current room setting.
    const { aiDifficulty: _omitted, ...legacy } = base;
    h.sendTo(a, { ...legacy, laps: 1 });
    expect(b.last('room_update')?.room.config).toMatchObject({
      laps: 1,
      aiDifficulty: 'hard',
    });
  });

  it('supports themed Phase 3 tracks, formal vehicles and AI difficulty end-to-end', () => {
    const h = createHarness();
    const host = h.client();
    h.join(host, 'Host');
    h.sendTo(host, {
      type: 'room_config',
      trackId: 'neon_city',
      laps: 1,
      itemsEnabled: true,
      fillToRacers: 4,
      rubberBand: true,
      aiDifficulty: 'hard',
    });
    expect(host.last('room_update')?.room.config).toMatchObject({
      trackId: 'neon_city',
      aiDifficulty: 'hard',
    });

    h.sendTo(host, { type: 'select_vehicle', vehicleId: 'road_bike' });
    expect(host.last('room_update')?.room.players.find((p) => p.id === 'p1')?.vehicleId).toBe('road_bike');

    h.sendTo(host, { type: 'start_race' });
    const countdown = host.last('race_countdown');
    expect(countdown).toMatchObject({ type: 'race_countdown', trackId: 'neon_city' });
    const go = countdown!.startAtServerTime;
    h.setNow(go);
    h.room.tick();
    const racers = h.room.getRacers();
    expect(racers).toHaveLength(4);
    const ai = racers.filter((racer) => racer.isAi);
    expect(ai).toHaveLength(3);
    const formalVehicleIds = getCatalog()
      .vehicles.filter((v) => v.hidden !== true)
      .map((v) => v.id);
    expect(
      ai.every((racer) =>
        formalVehicleIds.includes(
          h.room.getRoomState().players.find((p) => p.id === racer.id)?.vehicleId ?? '',
        ),
      ),
    ).toBe(true);
    expect(h.room.getItemBoxes()).toHaveLength(12);
    expect(h.room.getRoomState().activeTrackId).toBe('neon_city');
    expect(h.room.getRoomState().players.find((p) => p.id === 'p1')?.vehicleId).toBe('road_bike');
  });

  it('start_race is host-only and emits room_update + race_countdown with start grid', () => {
    const h = createHarness();
    const a = h.client();
    const b = h.client();
    h.join(a, 'Alice');
    h.join(b, 'Bob');

    h.sendTo(b, { type: 'start_race' });
    expect(b.last('error')?.code).toBe('not_host');

    h.sendTo(a, { ...DEFAULT_ROOM_CONFIG, type: 'room_config', fillToRacers: 0 });
    h.sendTo(b, { type: 'ready', ready: true });
    const startNow = h.now();
    h.sendTo(a, { type: 'start_race' });
    const countdown = b.last('race_countdown');
    expect(countdown).toBeDefined();
    expect(countdown).toMatchObject({
      type: 'race_countdown',
      countdownMs: 3000,
      startAtServerTime: startNow + 3000,
      trackId: DEFAULT_ROOM_CONFIG.trackId,
    });
    expect(typeof countdown?.seed).toBe('number');
    const update = b.last('room_update');
    expect(update?.room.phase).toBe('countdown');
    expect(update?.room.activeTrackId).toBe(DEFAULT_ROOM_CONFIG.trackId);
    expect(update?.room.finishDeadlineServerTime).toBeUndefined();

    const meta = getTrackMeta(DEFAULT_ROOM_CONFIG.trackId);
    const rac = h.room.getRacers();
    expect(rac).toHaveLength(2);
    const expectedGrid = createStartGrid(meta, rac.map((r) => r.id), 2);
    expect(rac.map((r) => r.lap)).toEqual([0, 0]);
    expect(rac.map((r) => r.s)).toEqual(expectedGrid.map((r) => r.s));
    expect(rac.map((r) => r.d)).toEqual(expectedGrid.map((r) => r.d));
    expect(h.room.getItemBoxes().length).toBeGreaterThan(0);
  });
});

// ===========================================================================
// RoomManager racing simulation, spectators, reconnect, disconnect, results
// ===========================================================================

/** Start a race as host and advance the fake clock to GO! (phase becomes racing). */
function startAndGo(h: Harness, clients: FakeClient[], trackId?: string): number {
  // Legacy Phase 1 tests exercise human-only rooms; Phase 2 AI tests opt in explicitly.
  h.sendTo(clients[0], {
    type: 'room_config',
    ...h.room.getRoomState().config,
    ...(trackId ? { trackId } : {}),
    fillToRacers: 0,
  });
  for (const guest of clients.slice(1)) {
    h.sendTo(guest, { type: 'ready', ready: true });
  }
  h.sendTo(clients[0], { type: 'start_race' });
  const countdown = clients[0].last('race_countdown');
  if (!countdown) throw new Error('missing race_countdown');
  const go = countdown.startAtServerTime;
  h.setNow(go);
  h.room.tick();
  return go;
}

/** Advance fake clock in chunks until the room reaches `phase` (or limit fails). */
function advanceUntilPhase(h: Harness, phase: ReturnType<RoomManager['getPhase']>, fromNow: number, stepMs = 2000, maxSteps = 120) {
  let now = fromNow;
  for (let i = 0; i < maxSteps; i++) {
    if (h.room.getPhase() === phase) return now;
    now += stepMs;
    h.setNow(now);
    h.room.tick();
  }
  if (h.room.getPhase() !== phase) {
    throw new Error(`did not reach phase ${phase} (still ${h.room.getPhase()})`);
  }
  return now;
}

describe('RoomManager racing simulation', () => {
  it('countdown -> racing at GO applies boost_start burst vs early boost_stall', () => {
    const h = createHarness({ countdownMs: 3000 });
    const a = h.client();
    const b = h.client();
    const wa = h.join(a, 'Alice');
    const wb = h.join(b, 'Bob');
    h.sendTo(b, { type: 'ready', ready: true });
    h.sendTo(a, { type: 'start_race' });
    const countdown = a.last('race_countdown')!;
    const go = countdown.startAtServerTime;

    // Bob presses boost too early (2000ms before GO, outside 1000ms window)
    h.setNow(go - 2000);
    h.sendTo(b, { type: 'input', data: { seq: 1, steer: 0, throttle: 1, brake: 0, boost: 1, itemUseSeq: 0 } });
    // Alice presses inside the 1000ms window
    h.setNow(go - 500);
    h.sendTo(a, { type: 'input', data: { seq: 1, steer: 0, throttle: 1, brake: 0, boost: 1, itemUseSeq: 0 } });

    h.setNow(go);
    h.room.tick();
    expect(h.room.getPhase()).toBe('racing');
    const update = a.last('room_update')!;
    expect(update.room.phase).toBe('racing');
    expect(update.room.raceStartedAtServerTime).toBe(go);

    const events = a.all('event');
    expect(events.some((e) => e.kind === 'boost_start' && e.payload.playerId === wa.playerId)).toBe(true);
    expect(events.some((e) => e.kind === 'boost_stall' && e.payload.playerId === wb.playerId)).toBe(true);
    expect(events.some((e) => e.kind === 'boost_start' && e.payload.playerId === wb.playerId)).toBe(false);
    expect(events.some((e) => e.kind === 'boost_stall' && e.payload.playerId === wa.playerId)).toBe(false);

    const ra = h.room.getRacers().find((r) => r.id === wa.playerId)!;
    const rb = h.room.getRacers().find((r) => r.id === wb.playerId)!;
    expect(ra.startBurstTimer).toBeCloseTo(BOOST_START_BURST_SEC, 6);
    expect(rb.stallTimer).toBeCloseTo(BOOST_START_STALL_SEC, 6);

    h.setNow(go + 400);
    h.room.tick();
    expect(ra.v).toBeGreaterThan(1);
    expect(rb.v).toBe(0);

    h.setNow(go + 1000);
    h.room.tick();
    expect(rb.v).toBeGreaterThan(1);
  });

  it('steps fixed 30Hz physics, emits ~20Hz snapshots, lap_complete and boost_pad events', () => {
    const h = createHarness({ countdownMs: 100 });
    const a = h.client();
    const wa = h.join(a, 'Alice');
    // Deterministic test oval: first boost pad sits at s ≈ 150 m on the grid lane.
    const go = startAndGo(h, [a], 'graybox_oval');
    a.clear();

    h.setNow(go + 1000);
    h.room.tick();
    const snaps = a.all('snapshot');
    expect(snaps.length).toBeGreaterThanOrEqual(19);
    expect(snaps.length).toBeLessThanOrEqual(21);
    const lastSnap = a.last('snapshot')!;
    expect(lastSnap.racers).toHaveLength(1);
    const racer = lastSnap.racers[0];
    expect(racer.v).toBeGreaterThan(5);
    expect(racer.lap).toBe(1);
    expect(racer.s).toBeLessThan(60);
    expect(lastSnap.tick).toBe(30);
    const activeTrackId = h.room.getRoomState().activeTrackId ?? DEFAULT_ROOM_CONFIG.trackId;
    const expectedBoxCount = getTrackMeta(activeTrackId).triggers.filter(
      (trigger) => trigger.type === 'ITEM_BOX',
    ).length;
    expect(lastSnap.itemBoxes).toHaveLength(expectedBoxCount);
    expect(lastSnap.itemBoxes.every((box) => box.active)).toBe(true);
    expect(a.all('event').some((e) => e.kind === 'lap_complete' && e.payload.playerId === wa.playerId)).toBe(true);

    // Advance far enough to cross the first boost pad (s ≈ 150m); grid lane d=-3.3 hits d=-3 pad
    h.setNow(go + 11000);
    h.room.tick();
    expect(a.all('event').some((e) => e.kind === 'boost_pad' && e.payload.playerId === wa.playerId)).toBe(true);
    const later = a.last('snapshot')!.racers[0];
    expect(later.s).toBeGreaterThan(150);
  });

  it('validates input payloads, clamps steer, and ignores stale seq/itemUseSeq', () => {
    const h = createHarness({ countdownMs: 100 });
    const a = h.client();
    h.join(a, 'Alice');
    const go = startAndGo(h, [a]);

    h.sendTo(a, { type: 'input', data: { seq: 1, steer: 'x', throttle: 1, brake: 0, boost: 0, itemUseSeq: 0 } });
    expect(a.last('error')?.code).toBe('invalid_input');
    h.sendTo(a, { type: 'input', data: null });
    expect(a.last('error')?.code).toBe('invalid_input');
    h.sendTo(a, { type: 'input', data: { seq: 1, steer: 0, throttle: 2, brake: 0, boost: 0, itemUseSeq: 0 } });
    expect(a.last('error')?.code).toBe('invalid_input');

    h.sendTo(a, { type: 'input', data: { seq: 5, steer: 9, throttle: 1, brake: 0, boost: 0, itemUseSeq: 3 } });
    h.setNow(go + 100);
    h.room.tick();
    const racer = h.room.getRacers()[0];
    expect(racer.steer).toBeCloseTo(1, 5);
    expect(racer.lastProcessedSeq).toBe(5);
    expect(racer.lastItemUseSeq).toBe(3);

    // stale sequence and stale itemUseSeq must be ignored
    h.sendTo(a, { type: 'input', data: { seq: 2, steer: -1, throttle: 1, brake: 0, boost: 0, itemUseSeq: 1 } });
    h.setNow(go + 200);
    h.room.tick();
    expect(racer.lastProcessedSeq).toBe(5);
    expect(racer.lastItemUseSeq).toBe(3);
    expect(racer.steer).toBeCloseTo(1, 3);
  });
});

describe('RoomManager spectators, reconnect & disconnect handling', () => {
  it('mid-race joiner is a spectator with live snapshots; promoted to racer on return_to_lobby', () => {
    const h = createHarness({ countdownMs: 100, snapshotIntervalMs: 1000 });
    const a = h.client();
    const wa = h.join(a, 'Alice');
    h.sendTo(a, {
      type: 'room_config',
      trackId: 'graybox_oval',
      laps: 1,
      itemsEnabled: true,
      fillToRacers: 8,
      rubberBand: true,
    });
    const go = startAndGo(h, [a]);
    h.setNow(go + 500);
    h.room.tick();

    const b = h.client();
    const wb = h.join(b, 'Bob');
    expect(wb.role).toBe('spectator');
    expect(wb.isHost).toBe(false);
    expect(wb.room.phase).toBe('racing');
    expect(wb.room.activeTrackId).toBe('graybox_oval');
    expect(b.all('snapshot').length).toBeGreaterThanOrEqual(1);
    h.setNow(go + 1500);
    h.room.tick();
    expect(b.all('snapshot').length).toBeGreaterThanOrEqual(2);
    expect(h.room.getRacers().map((r) => r.id)).toEqual([wa.playerId]);

    // finish the race (single racer, laps=1) -> results
    const t = advanceUntilPhase(h, 'results', go + 1500, 3000, 60);
    expect(h.room.getPhase()).toBe('results');
    expect(b.all('race_result').length).toBeGreaterThanOrEqual(1);

    // host returns to lobby -> spectator promoted, ready reset
    h.setNow(t + 100);
    h.sendTo(a, { type: 'return_to_lobby' });
    const state = h.room.getRoomState();
    expect(state.phase).toBe('lobby');
    expect(state.players.map((p) => p.name)).toEqual(['Alice', 'Bob']);
    expect(state.players.find((p) => p.id === wb.playerId)?.role).toBe('racer');
    expect(state.players.every((p) => p.ready === false)).toBe(true);
    expect(h.room.getRacers()).toHaveLength(0);
  });

  it('spectator joining during results gets race_result; rematch promotes & removes disconnected', () => {
    const h = createHarness({ countdownMs: 100, snapshotIntervalMs: 1000 });
    const a = h.client();
    const wa = h.join(a, 'Alice');
    h.sendTo(a, {
      type: 'room_config',
      trackId: 'graybox_oval',
      laps: 1,
      itemsEnabled: true,
      fillToRacers: 8,
      rubberBand: true,
    });
    const go = startAndGo(h, [a]);
    const b = h.client();
    const wb = h.join(b, 'Bob'); // spectator mid-race
    const t = advanceUntilPhase(h, 'results', go, 3000, 60);
    const c = h.client();
    const wc = h.join(c, 'Carol'); // spectator during results
    expect(wc.role).toBe('spectator');
    expect(c.all('race_result').length).toBeGreaterThanOrEqual(1);
    expect(b.all('race_result').length).toBeGreaterThanOrEqual(1);

    // Carol disconnects in results; should be dropped on rematch
    h.room.disconnect(c);
    h.setNow(t + 100);
    h.sendTo(a, { type: 'rematch' });
    expect(h.room.getPhase()).toBe('countdown');
    expect(a.last('race_countdown')).toBeDefined();
    const state = h.room.getRoomState();
    expect(state.players.map((p) => p.name)).toEqual(['Alice', 'Bob']);
    expect(state.players.find((p) => p.id === wb.playerId)?.role).toBe('racer');
    const racerIds = h.room.getRacers().map((r) => r.id);
    expect(racerIds).toEqual([wa.playerId, wb.playerId]);
    expect(h.room.getRacers().every((r) => r.lap === 0)).toBe(true);
  });

  it('reconnect with valid token restores seat/control & cancels 10s timeout; invalid token errors', () => {
    const h = createHarness({ countdownMs: 100 });
    const a = h.client();
    const b = h.client();
    const wa = h.join(a, 'Alice');
    h.join(b, 'Bob');
    const go = startAndGo(h, [a, b]);
    h.setNow(go + 500);
    h.room.tick();

    const c = h.client();
    h.sendTo(c, { type: 'reconnect', playerId: wa.playerId, reconnectToken: 'bad-token' });
    expect(c.last('error')?.code).toBe('invalid_reconnect');

    h.room.disconnect(a);
    expect(h.room.getRoomState().players.find((p) => p.id === wa.playerId)?.connected).toBe(false);
    h.setNow(go + 5000);
    h.room.tick();
    expect(h.room.getRoomState().players.find((p) => p.id === wa.playerId)?.isHost).toBe(true);

    const a2 = h.client();
    h.sendTo(a2, { type: 'reconnect', playerId: wa.playerId, reconnectToken: wa.reconnectToken });
    const welcome2 = a2.last('welcome')!;
    expect(welcome2.playerId).toBe(wa.playerId);
    expect(welcome2.reconnectToken).toBe(wa.reconnectToken);
    expect(welcome2.role).toBe('racer');
    expect(welcome2.isHost).toBe(true);
    expect(h.room.getRoomState().players.find((p) => p.id === wa.playerId)?.connected).toBe(true);

    h.sendTo(a2, { type: 'input', data: { seq: 2, steer: 1, throttle: 1, brake: 0, boost: 0, itemUseSeq: 0 } });
    h.setNow(go + 6000);
    h.room.tick();
    const racer = h.room.getRacers().find((r) => r.id === wa.playerId)!;
    expect(racer.connected).toBe(true);
    expect(racer.steer).toBe(1);

    // timeout was cancelled: well past original 10s window host is still Alice & connected
    h.setNow(go + 500 + DISCONNECT_TIMEOUT_SEC * 1000 + 2000);
    h.room.tick();
    const state = h.room.getRoomState();
    expect(state.players.find((p) => p.id === wa.playerId)?.isHost).toBe(true);
    expect(state.players.find((p) => p.id === wa.playerId)?.connected).toBe(true);
  });

  it('host disconnect in lobby removes player immediately and transfers host to earliest joiner', () => {
    const h = createHarness();
    const a = h.client();
    const b = h.client();
    const c = h.client();
    h.join(a, 'Alice');
    const wb = h.join(b, 'Bob');
    h.join(c, 'Carol');
    h.room.disconnect(a);
    const state = h.room.getRoomState();
    expect(state.players.map((p) => p.name)).toEqual(['Bob', 'Carol']);
    expect(state.players.find((p) => p.id === wb.playerId)?.isHost).toBe(true);
    expect(b.last('room_update')?.room.players.find((p) => p.id === wb.playerId)?.isHost).toBe(true);
  });

  it('host disconnect mid-race keeps auto-cruising, transfers host only after 10s timeout', () => {
    const h = createHarness({ countdownMs: 100 });
    const a = h.client();
    const b = h.client();
    const wa = h.join(a, 'Alice');
    const wb = h.join(b, 'Bob');
    const go = startAndGo(h, [a, b]);
    h.setNow(go + 500);
    h.room.tick();
    const aliceBefore = h.room.getRacers().find((r) => r.id === wa.playerId)!;
    const beforeLap = aliceBefore.lap;
    const sBefore = aliceBefore.s;

    h.room.disconnect(a);
    expect(h.room.getRoomState().players.find((p) => p.id === wa.playerId)?.connected).toBe(false);
    h.setNow(go + 3000);
    h.room.tick();
    const alice = h.room.getRacers().find((r) => r.id === wa.playerId)!;
    expect(alice.connected).toBe(false);
    // progressed across the start seam (lap 0 -> 1 or wrapped s > sBefore)
    expect(alice.lap > beforeLap || (alice.lap === beforeLap && alice.s > sBefore)).toBe(true);
    expect(alice.v).toBeGreaterThan(5);
    expect(h.room.getRoomState().players.find((p) => p.id === wa.playerId)?.isHost).toBe(true);

    h.setNow(go + 500 + DISCONNECT_TIMEOUT_SEC * 1000 + 100);
    h.room.tick();
    const state = h.room.getRoomState();
    expect(state.players.find((p) => p.id === wa.playerId)?.connected).toBe(false);
    expect(state.players.find((p) => p.id === wb.playerId)?.isHost).toBe(true);
    expect(b.last('room_update')?.room.players.find((p) => p.id === wb.playerId)?.isHost).toBe(true);
    expect(h.room.getRacers().find((r) => r.id === wa.playerId)?.v).toBeGreaterThan(5);
  });
});

describe('RoomManager race results & awards', () => {
  function setupOneLap(h: Harness, name: string) {
    const a = h.client();
    h.join(a, name);
    h.sendTo(a, {
      type: 'room_config',
      trackId: 'graybox_oval',
      laps: 1,
      itemsEnabled: true,
      fillToRacers: 8,
      rubberBand: true,
    });
    return a;
  }

  it('all connected racers finishing transitions to results with rankings & awards', () => {
    const h = createHarness({ countdownMs: 100, snapshotIntervalMs: 1000 });
    const a = setupOneLap(h, 'Alice');
    const go = startAndGo(h, [a]);
    advanceUntilPhase(h, 'results', go, 3000, 80);
    expect(h.room.getPhase()).toBe('results');
    const result = a.last('race_result')!;
    expect(result).toBeDefined();
    expect(result.rankings).toHaveLength(1);
    const row = result.rankings[0];
    expect(row).toMatchObject({
      playerId: expect.any(String),
      name: 'Alice',
      rank: 1,
      finished: true,
      disconnected: false,
      isAi: false,
      hatId: 'hat_crown',
    });
    expect(row.finishTimeMs).toBeGreaterThan(0);
    expect(row.maxSpeedKmh).toBeGreaterThan(40);
    expect(row.airTimeSec).toBeGreaterThanOrEqual(0);
    const titles = result.awards.map((aw) => aw.title);
    expect(titles).toContain('极速先锋');
    expect(titles).toContain('弯道稳健王');
    expect(titles).toContain('完赛铁人');
    for (const award of result.awards) {
      expect(award).toMatchObject({
        id: expect.any(String),
        title: expect.any(String),
        description: expect.any(String),
        playerId: expect.any(String),
        playerName: expect.any(String),
        valueLabel: expect.any(String),
      });
    }
  });

  it('first finisher sets 15s grace deadline; remaining unfinished changes to results at deadline', () => {
    const h = createHarness({ countdownMs: 100, snapshotIntervalMs: 1000 });
    const a = h.client();
    const b = h.client();
    const wa = h.join(a, 'Alice');
    const wb = h.join(b, 'Bob');
    h.sendTo(a, {
      type: 'room_config',
      trackId: 'graybox_oval',
      laps: 1,
      itemsEnabled: true,
      fillToRacers: 8,
      rubberBand: true,
    });
    const go = startAndGo(h, [a, b]);
    // Bob brakes at the grid forever so he never finishes
    h.sendTo(b, { type: 'input', data: { seq: 1, steer: 0, throttle: 0, brake: 1, boost: 0, itemUseSeq: 0 } });

    let now = go;
    let deadline: number | undefined;
    let finishTime = 0;
    for (let i = 0; i < 80; i++) {
      now += 2000;
      h.setNow(now);
      h.room.tick();
      const alice = h.room.getRacers().find((r) => r.id === wa.playerId)!;
      if (alice.finished) {
        deadline = h.room.getRoomState().finishDeadlineServerTime;
        finishTime = alice.finishTimeMs ?? 0;
        break;
      }
    }
    expect(deadline).toBeDefined();
    expect(finishTime).toBeGreaterThan(0);
    expect(deadline! - go - finishTime).toBeGreaterThan(FINISH_GRACE_SEC * 1000 - 100);
    expect(deadline! - go - finishTime).toBeLessThan(FINISH_GRACE_SEC * 1000 + 100);
    expect(h.room.getPhase()).toBe('racing');

    // before deadline still racing
    h.setNow(deadline! - 1000);
    h.room.tick();
    expect(h.room.getPhase()).toBe('racing');

    // at deadline -> results with Bob unfinished
    h.setNow(deadline! + 500);
    h.room.tick();
    expect(h.room.getPhase()).toBe('results');
    const result = a.last('race_result')!;
    expect(result.rankings.map((r) => r.playerId)).toEqual([wa.playerId, wb.playerId]);
    expect(result.rankings[0]).toMatchObject({ rank: 1, finished: true });
    expect(result.rankings[1]).toMatchObject({ rank: 2, finished: false, disconnected: false });
    expect(result.rankings[1].finishTimeMs).toBeNull();
  });

  it('computePartyAwards selects speed/air/line/iron winners with value labels', () => {
    const flat = getTrackMeta('graybox_oval');
    const base = {
      id: 'x',
      s: 0,
      d: 0,
      h: 0,
      v: 0,
      vy: 0,
      vd: 0,
      steer: 0,
      lap: 1,
      nextCheckpointOrder: 1,
      boostEnergy: 0,
      posture: 'sit' as const,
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
      pendingItemSlot: 0 as const,
      superSprintTimer: 0,
      magnetTargetId: null,
      magnetTimer: 0,
      crosswindTimer: 0,
      coneSlowTimer: 0,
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
    } satisfies RacerState;
    void flat;
    const racers: RacerState[] = [
      { ...base, id: 'a', maxSpeedSeen: 20, airTimeTotal: 1.5, offroadTimeTotal: 2.0, finished: true, finishTimeMs: 50000 },
      { ...base, id: 'b', maxSpeedSeen: 18, airTimeTotal: 0, offroadTimeTotal: 0.2, finished: false },
    ];
    const names: Record<string, string> = { a: 'Alice', b: 'Bob' };
    const awards = computePartyAwards(racers, (id) => names[id] ?? id);
    const byId = Object.fromEntries(awards.map((aw) => [aw.id, aw]));
    expect(byId.speed_demon).toMatchObject({ playerId: 'a', playerName: 'Alice' });
    expect(byId.speed_demon.valueLabel).toContain('72');
    expect(byId.air_master).toMatchObject({ playerId: 'a' });
    expect(byId.line_master).toMatchObject({ playerId: 'b', playerName: 'Bob' });
    expect(byId.iron_finisher).toMatchObject({ playerId: 'a' });

    // no finishers, no air time -> only speed + line awards
    const minimal = computePartyAwards(
      [
        { ...base, id: 'c', maxSpeedSeen: 10, airTimeTotal: 0, offroadTimeTotal: 1 },
        { ...base, id: 'd', maxSpeedSeen: 9, airTimeTotal: 0, offroadTimeTotal: 3 },
      ],
      (id) => id,
    );
    expect(minimal.map((aw) => aw.id).sort()).toEqual(['line_master', 'speed_demon']);

    // Phase 2 item awards are included when item stats exist.
    const itemAwards = computePartyAwards(
      [
        { ...base, id: 'e', itemsUsed: 2, itemHits: 1 },
        { ...base, id: 'f', bananaHits: 2 },
      ],
      (id) => id,
    );
    const itemById = Object.fromEntries(itemAwards.map((aw) => [aw.id, aw]));
    expect(itemById.item_master).toMatchObject({ playerId: 'e', valueLabel: '2 次' });
    expect(itemById.banana_collector).toMatchObject({ playerId: 'f', valueLabel: '2 次' });
  });

  it('return_to_lobby removes disconnected racers and promotes connected spectators', () => {
    const h = createHarness({ countdownMs: 100, snapshotIntervalMs: 1000 });
    const a = setupOneLap(h, 'Alice');
    const go = startAndGo(h, [a]);
    const b = h.client();
    const wb = h.join(b, 'Bob'); // spectator mid-race
    const c = h.client();
    const wc = h.join(c, 'Carol'); // spectator mid-race
    expect(wb.role).toBe('spectator');
    expect(wc.role).toBe('spectator');
    const t = advanceUntilPhase(h, 'results', go, 3000, 80);
    // Bob disconnects during results -> dropped on return_to_lobby
    h.room.disconnect(b);
    h.setNow(t + 100);
    h.sendTo(a, { type: 'return_to_lobby' });
    const state = h.room.getRoomState();
    expect(state.phase).toBe('lobby');
    expect(state.players.map((p) => p.name)).toEqual(['Alice', 'Carol']);
    expect(state.players.find((p) => p.id === wc.playerId)?.role).toBe('racer');
    expect(state.players.every((p) => p.ready === false)).toBe(true);
    expect(h.room.getRacers()).toHaveLength(0);
  });
});

// ===========================================================================
// HTTP + WebSocket server integration
// ===========================================================================

interface WsHarness {
  ws: WebSocket;
  opened: Promise<void>;
  send: (msg: unknown) => void;
  waitFor: <T extends S2CMessage['type']>(
    type: T,
    pred?: (msg: Extract<S2CMessage, { type: T }>) => boolean,
    timeoutMs?: number,
  ) => Promise<Extract<S2CMessage, { type: T }>>;
  close: () => Promise<void>;
}

function connectWs(url: string): WsHarness {
  const ws = new WebSocket(url);
  const messages: S2CMessage[] = [];
  interface Waiter {
    match: (m: S2CMessage) => boolean;
    resolve: (m: S2CMessage) => void;
    timer: ReturnType<typeof setTimeout>;
  }
  const waiters: Waiter[] = [];
  ws.on('message', (data) => {
    let parsed: S2CMessage;
    try {
      parsed = JSON.parse(data.toString()) as S2CMessage;
    } catch {
      return;
    }
    messages.push(parsed);
    for (let i = waiters.length - 1; i >= 0; i--) {
      const waiter = waiters[i];
      if (waiter.match(parsed)) {
        clearTimeout(waiter.timer);
        waiters.splice(i, 1);
        waiter.resolve(parsed);
      }
    }
  });
  const opened = new Promise<void>((resolve, reject) => {
    ws.once('open', () => resolve());
    ws.once('error', reject);
  });
  return {
    ws,
    opened,
    send: (msg) => ws.send(typeof msg === 'string' ? msg : JSON.stringify(msg)),
    waitFor: <T extends S2CMessage['type']>(
      type: T,
      pred?: (msg: Extract<S2CMessage, { type: T }>) => boolean,
      timeoutMs = 3000,
    ) =>
      new Promise<Extract<S2CMessage, { type: T }>>((resolve, reject) => {
        const match = (m: S2CMessage): m is Extract<S2CMessage, { type: T }> =>
          m.type === type &&
          (!pred || pred(m as Extract<S2CMessage, { type: T }>));
        for (let i = messages.length - 1; i >= 0; i--) {
          if (match(messages[i])) {
            resolve(messages[i] as Extract<S2CMessage, { type: T }>);
            return;
          }
        }
        const waiter: Waiter = {
          match: (m) => match(m),
          resolve: (m) => resolve(m as Extract<S2CMessage, { type: T }>),
          timer: setTimeout(() => {
            const idx = waiters.indexOf(waiter);
            if (idx >= 0) waiters.splice(idx, 1);
            reject(new Error(`timeout waiting for ${type}`));
          }, timeoutMs),
        };
        waiters.push(waiter);
      }),
    close: () =>
      new Promise<void>((resolve) => {
        if (ws.readyState === WebSocket.CLOSED) {
          resolve();
          return;
        }
        ws.once('close', () => resolve());
        ws.close();
      }),
  };
}

describe('HTTP + WebSocket server integration', () => {
  let instance: CycleRacingServer;
  let tmpDir: string;
  const staticFiles: Record<string, string> = {
    'index.html': '<!doctype html><html><body><div id="root">cycle-racing app</div></body></html>',
    'app.js': 'console.log("app");',
    'style.css': 'body { margin: 0; }',
    'data.json': '{"ok":true}',
    'model.glb': 'glb-bytes',
    'tex.png': 'png-bytes',
    'tex.webp': 'webp-bytes',
    'mod.wasm': 'wasm-bytes',
    'icon.svg': '<svg xmlns="http://www.w3.org/2000/svg"></svg>',
  };

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cycle-racing-static-'));
    for (const [name, content] of Object.entries(staticFiles)) {
      fs.writeFileSync(path.join(tmpDir, name), content, 'utf8');
    }
    instance = await createServer({
      port: 0,
      host: '127.0.0.1',
      staticDir: tmpDir,
      roomOptions: { countdownMs: 80, snapshotIntervalMs: 40 },
    });
  });

  afterAll(async () => {
    await instance.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('serves /health and /api/lan-info', async () => {
    const base = `http://127.0.0.1:${instance.port}`;
    const healthRes = await fetch(`${base}/health`);
    expect(healthRes.status).toBe(200);
    expect(healthRes.headers.get('content-type')).toContain('application/json');
    const health = (await healthRes.json()) as {
      ok: boolean;
      phase: string;
      players: number;
      tvWatchers: number;
      db: string;
    };
    expect(health).toEqual({ ok: true, phase: 'lobby', players: 0, tvWatchers: 0, db: 'memory' });

    const lanRes = await fetch(`${base}/api/lan-info`);
    expect(lanRes.status).toBe(200);
    const lan = (await lanRes.json()) as {
      lanUrl: string;
      port: number;
      candidates: string[];
      qrDataUrl: string;
      notice: string;
    };
    expect(lan.lanUrl).toBe(`http://127.0.0.1:${instance.port}`);
    expect(lan.port).toBe(instance.port);
    expect(Array.isArray(lan.candidates)).toBe(true);
    expect(lan.candidates).toContain('127.0.0.1');
    expect(lan.qrDataUrl).toMatch(/^data:image\/png;base64,/);
    expect(lan.notice).toMatch(/AP/);
    expect(lan.notice).toContain(String(instance.port));

    const missingApi = await fetch(`${base}/api/unknown`);
    expect(missingApi.status).toBe(404);
  });

  it('serves static files with correct MIME types and SPA fallback', async () => {
    const base = `http://127.0.0.1:${instance.port}`;
    const expectations: Array<[string, string]> = [
      ['/', 'text/html'],
      ['/index.html', 'text/html'],
      ['/app.js', 'text/javascript'],
      ['/style.css', 'text/css'],
      ['/data.json', 'application/json'],
      ['/model.glb', 'model/gltf-binary'],
      ['/tex.png', 'image/png'],
      ['/tex.webp', 'image/webp'],
      ['/mod.wasm', 'application/wasm'],
      ['/icon.svg', 'image/svg+xml'],
    ];
    for (const [urlPath, expectedType] of expectations) {
      const res = await fetch(`${base}${urlPath}`);
      expect(res.status, urlPath).toBe(200);
      expect(res.headers.get('content-type') ?? '', urlPath).toContain(expectedType);
    }
    const rootRes = await fetch(`${base}/`);
    expect(await rootRes.text()).toContain('cycle-racing app');

    const spa = await fetch(`${base}/lobby/abc123`);
    expect(spa.status).toBe(200);
    expect(spa.headers.get('content-type')).toContain('text/html');
    expect(await spa.text()).toContain('cycle-racing app');

    const missingAsset = await fetch(`${base}/assets/missing.js`);
    expect(missingAsset.status).toBe(404);
  });

  it('guards against path traversal and null bytes', async () => {
    const base = `http://127.0.0.1:${instance.port}`;
    const attempts = [
      `/%2e%2e/%2e%2e/package.json`,
      `/%2e%2e%2f%2e%2e%2fpackage.json`,
      `/assets/%2e%2e%2f%2e%2e%2fpackage.json`,
      `/..%2f..%2fpackages/server/package.json`,
      `/index.html%00.js`,
    ];
    for (const attempt of attempts) {
      const res = await fetch(`${base}${attempt}`);
      expect([400, 403, 404], attempt).toContain(res.status);
      const body = await res.text();
      expect(body).not.toContain('"name": "cycle-racing"');
      expect(body).not.toContain('@cycle-racing/server');
    }
  });

  it('handles WebSocket join/config/race/snapshot/spectator lifecycle end-to-end', async () => {
    const port = instance.port;
    const wsUrl = `ws://127.0.0.1:${port}/ws`;
    const base = `http://127.0.0.1:${port}`;

    const alice = connectWs(wsUrl);
    await alice.opened;
    alice.send('{broken json');
    const jsonErr = await alice.waitFor('error');
    expect(jsonErr.code).toBe('invalid_json');

    alice.send({ type: 'join', name: 'Alice', color: '#E63946', hatId: 'hat_crown', device: 'pc' });
    const welcomeA = await alice.waitFor('welcome');
    expect(welcomeA.isHost).toBe(true);
    expect(welcomeA.role).toBe('racer');
    expect(welcomeA.lanUrl).toBe(`http://127.0.0.1:${port}`);

    const bob = connectWs(wsUrl);
    await bob.opened;
    bob.send({ type: 'join', name: 'Bob', color: '#2476D6', hatId: 'hat_crown', device: 'mobile' });
    const welcomeB = await bob.waitFor('welcome');
    expect(welcomeB.isHost).toBe(false);
    expect(welcomeB.role).toBe('racer');

    bob.send({ type: 'select_vehicle', vehicleId: 'does_not_exist' });
    expect((await bob.waitFor('error', (e) => e.code === 'invalid_vehicle')).code).toBe('invalid_vehicle');
    bob.send({ type: 'select_vehicle', vehicleId: 'graybox_road' });
    await bob.waitFor('room_update', (m) =>
      m.room.players.some((p) => p.name === 'Bob' && p.vehicleId === 'graybox_road'),
    );

    alice.send({ type: 'room_config', trackId: 'graybox_oval', laps: 1, itemsEnabled: true, fillToRacers: 0, rubberBand: true });
    await alice.waitFor('room_update', (m) => m.room.config.laps === 1);

    bob.send({ type: 'ready', ready: true });
    await alice.waitFor('room_update', (m) => m.room.players.some((p) => p.name === 'Bob' && p.ready));

    alice.send({ type: 'start_race' });
    const countdown = await alice.waitFor('race_countdown');
    expect(countdown.countdownMs).toBe(80);
    expect(countdown.trackId).toBe('graybox_oval');
    expect(countdown.startAtServerTime).toBeGreaterThan(0);
    await alice.waitFor('room_update', (m) => m.room.phase === 'racing', 4000);

    alice.send({ type: 'input', data: { seq: 1, steer: 0, throttle: 1, brake: 0, boost: 0, itemUseSeq: 0 } });
    bob.send({ type: 'input', data: { seq: 1, steer: 0, throttle: 1, brake: 0, boost: 0, itemUseSeq: 0 } });
    const snap1 = await alice.waitFor('snapshot', (s) => s.racers.length === 2 && s.racers.some((r) => r.v > 0.5), 4000);
    expect(snap1.racers.every((r) => r.connected)).toBe(true);
    await alice.waitFor('snapshot', (s) => s.tick > snap1.tick, 4000);

    // mid-race spectator
    const carol = connectWs(wsUrl);
    await carol.opened;
    carol.send({ type: 'join', name: 'Carol', color: '#2CC6DE', hatId: 'hat_crown', device: 'mobile' });
    const welcomeC = await carol.waitFor('welcome');
    expect(welcomeC.role).toBe('spectator');
    expect(welcomeC.room.phase).toBe('racing');
    expect(welcomeC.room.activeTrackId).toBe('graybox_oval');
    await carol.waitFor('snapshot', (s) => s.racers.length === 2, 4000);
    await carol.waitFor('snapshot', (s) => s.tick > snap1.tick, 4000);

    const health = (await (await fetch(`${base}/health`)).json()) as {
      ok: boolean;
      phase: string;
      players: number;
    };
    expect(health.ok).toBe(true);
    expect(health.phase).toBe('racing');
    expect(health.players).toBe(3);

    // disconnect one socket; server stays healthy
    await alice.close();
    const healthAfter = await fetch(`${base}/health`);
    expect(healthAfter.status).toBe(200);

    await bob.close();
    await carol.close();
  });
});

describe('RoomManager item box respawn & clean shutdown', () => {
  it('respawns inactive item boxes after 4 seconds', () => {
    const h = createHarness({ countdownMs: 100 });
    const a = h.client();
    h.join(a, 'Alice');
    const go = startAndGo(h, [a]);
    const boxes = h.room.getItemBoxes();
    expect(boxes).toHaveLength(
      getTrackMeta(DEFAULT_ROOM_CONFIG.trackId).triggers.filter(
        (trigger) => trigger.type === 'ITEM_BOX',
      ).length,
    );
    boxes[0].active = false;
    boxes[0].respawnAtServerTime = go + 4000;
    h.setNow(go + 3900);
    h.room.tick();
    expect(boxes[0].active).toBe(false);
    h.setNow(go + 4100);
    h.room.tick();
    expect(boxes[0].active).toBe(true);
    expect(boxes[0].respawnAtServerTime).toBeUndefined();
  });

  it('close() shuts down HTTP/WS server and clears timers', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cycle-racing-close-'));
    fs.writeFileSync(path.join(tmp, 'index.html'), '<html>ok</html>');
    const inst = await createServer({ port: 0, host: '127.0.0.1', staticDir: tmp });
    const base = `http://127.0.0.1:${inst.port}`;
    expect((await fetch(`${base}/health`)).status).toBe(200);
    await inst.close();
    await expect(globalThis.fetch(`${base}/health`)).rejects.toThrow();
    fs.rmSync(tmp, { recursive: true, force: true });
  });
});

describe('RoomManager audit edge cases (TDD fixes)', () => {
  it('results host loss: new joiner becomes host (spectator) and can return_to_lobby', () => {
    const h = createHarness({ countdownMs: 100, snapshotIntervalMs: 1000 });
    const a = h.client();
    h.join(a, 'Alice');
    h.sendTo(a, {
      type: 'room_config',
      trackId: 'graybox_oval',
      laps: 1,
      itemsEnabled: true,
      fillToRacers: 8,
      rubberBand: true,
    });
    const go = startAndGo(h, [a]);
    advanceUntilPhase(h, 'results', go, 3000, 80);
    h.room.disconnect(a);
    expect(h.room.getRoomState().players.every((p) => !p.isHost)).toBe(true);

    const b = h.client();
    const welcome = h.join(b, 'Bob');
    expect(welcome.role).toBe('spectator');
    expect(welcome.isHost).toBe(true);
    h.sendTo(b, { type: 'return_to_lobby' });
    const state = h.room.getRoomState();
    expect(state.phase).toBe('lobby');
    expect(state.players).toEqual([
      expect.objectContaining({ name: 'Bob', role: 'racer', isHost: true }),
    ]);
  });

  it('host disconnect just before race end transfers host when entering results', () => {
    const h = createHarness({ countdownMs: 100, snapshotIntervalMs: 1000 });
    const a = h.client();
    const b = h.client();
    const wa = h.join(a, 'Alice');
    const wb = h.join(b, 'Bob');
    h.sendTo(a, {
      type: 'room_config',
      trackId: 'graybox_oval',
      laps: 1,
      itemsEnabled: true,
      fillToRacers: 8,
      rubberBand: true,
    });
    const go = startAndGo(h, [a, b]);
    let now = go;
    let disconnected = false;
    for (let i = 0; i < 120 && h.room.getPhase() === 'racing'; i++) {
      now += 1000;
      h.setNow(now);
      h.room.tick();
      if (h.room.getPhase() !== 'racing') break;
      const bob = h.room.getRacers().find((r) => r.id === wb.playerId);
      if (!disconnected && bob && bob.lap === 1 && bob.s > 900) {
        h.room.disconnect(a);
        disconnected = true;
      }
    }
    expect(disconnected).toBe(true);
    expect(h.room.getPhase()).toBe('results');
    const state = h.room.getRoomState();
    expect(state.players.find((p) => p.id === wb.playerId)?.isHost).toBe(true);
    expect(state.players.find((p) => p.id === wa.playerId)?.connected).toBe(false);
  });

  it('reconnect from an already-joined socket is rejected without ghost players', () => {
    const h = createHarness();
    const a = h.client();
    const b = h.client();
    h.join(a, 'Alice');
    const wb = h.join(b, 'Bob');
    h.sendTo(a, { type: 'reconnect', playerId: wb.playerId, reconnectToken: wb.reconnectToken });
    expect(a.last('error')?.code).toBe('already_joined');
    expect(h.room.getRoomState().players.every((p) => p.connected)).toBe(true);
    h.room.disconnect(a);
    const state = h.room.getRoomState();
    expect(state.players.map((p) => p.name)).toEqual(['Bob']);
    expect(state.players[0].isHost).toBe(true);
  });

  it('enforces MAX_RACERS = 8 cap in the lobby', () => {
    const h = createHarness();
    for (let i = 0; i < 8; i++) {
      const c = h.client();
      h.join(c, `P${i + 1}`);
    }
    expect(h.room.getRoomState().players).toHaveLength(8);
    const ninth = h.client();
    h.sendTo(ninth, { type: 'join', name: 'Ninth', color: '#E63946', hatId: 'hat_crown', device: 'pc' });
    expect(ninth.last('error')?.code).toBe('room_full');
    expect(ninth.last('welcome')).toBeUndefined();
    expect(h.room.getRoomState().players).toHaveLength(8);
  });

  it('reconnect restores host control when no online host exists', () => {
    const h = createHarness({ countdownMs: 100, snapshotIntervalMs: 1000 });
    const a = h.client();
    const wa = h.join(a, 'Alice');
    h.sendTo(a, {
      type: 'room_config',
      trackId: 'graybox_oval',
      laps: 1,
      itemsEnabled: true,
      fillToRacers: 8,
      rubberBand: true,
    });
    const go = startAndGo(h, [a]);
    advanceUntilPhase(h, 'results', go, 3000, 80);
    h.room.disconnect(a);
    expect(h.room.getRoomState().players.every((p) => !p.isHost)).toBe(true);
    const a2 = h.client();
    h.sendTo(a2, { type: 'reconnect', playerId: wa.playerId, reconnectToken: wa.reconnectToken });
    expect(a2.last('welcome')?.isHost).toBe(true);
    expect(h.room.getRoomState().players.find((p) => p.id === wa.playerId)?.isHost).toBe(true);
  });

  it('boost press just after GO (before the transition tick) still counts as boost_start', () => {
    const h = createHarness({ countdownMs: 3000 });
    const a = h.client();
    const wa = h.join(a, 'Alice');
    h.sendTo(a, { ...h.room.getRoomState().config, type: 'room_config', fillToRacers: 0 });
    h.sendTo(a, { type: 'start_race' });
    const go = a.last('race_countdown')!.startAtServerTime;
    h.setNow(go + 10);
    h.sendTo(a, { type: 'input', data: { seq: 1, steer: 0, throttle: 1, brake: 0, boost: 1, itemUseSeq: 0 } });
    h.room.tick();
    expect(h.room.getPhase()).toBe('racing');
    expect(a.all('event').some((e) => e.kind === 'boost_start' && e.payload.playerId === wa.playerId)).toBe(true);
    const racer = h.room.getRacers().find((r) => r.id === wa.playerId)!;
    expect(racer.startBurstTimer).toBeGreaterThan(1.4);
    expect(racer.stallTimer).toBe(0);
  });
});

describe('T1.4 review regression fixes', () => {
  it('reconnect resets input seq baseline and resends race_countdown during countdown', () => {
    const h = createHarness({ countdownMs: 3000 });
    const a = h.client();
    const wa = h.join(a, 'Alice');
    h.sendTo(a, { ...h.room.getRoomState().config, type: 'room_config', fillToRacers: 0 });
    h.sendTo(a, { type: 'start_race' });
    const go = a.last('race_countdown')!.startAtServerTime;
    h.setNow(go - 1000);
    h.room.tick();
    h.room.disconnect(a);
    h.setNow(go - 500);
    const reClient = h.client();
    h.sendTo(reClient, { type: 'reconnect', playerId: wa.playerId, reconnectToken: wa.reconnectToken });
    expect(reClient.last('welcome')?.playerId).toBe(wa.playerId);
    expect(reClient.last('race_countdown')?.startAtServerTime).toBe(go);
    expect(reClient.all('snapshot').length).toBeGreaterThanOrEqual(1);

    h.setNow(go);
    h.room.tick();
    h.setNow(go + 500);
    h.room.tick();
    h.sendTo(reClient, { type: 'input', data: { seq: 30, steer: 1, throttle: 1, brake: 0, boost: 0, itemUseSeq: 5 } });
    h.setNow(go + 600);
    h.room.tick();
    expect(h.room.getRacers()[0].lastProcessedSeq).toBe(30);
    h.room.disconnect(reClient);
    h.setNow(go + 700);
    const reClient2 = h.client();
    h.sendTo(reClient2, { type: 'reconnect', playerId: wa.playerId, reconnectToken: wa.reconnectToken });
    expect(reClient2.last('welcome')).toBeDefined();
    h.sendTo(reClient2, { type: 'input', data: { seq: 1, steer: -1, throttle: 1, brake: 0, boost: 0, itemUseSeq: 0 } });
    h.setNow(go + 800);
    h.room.tick();
    const racer = h.room.getRacers()[0];
    expect(racer.lastProcessedSeq).toBeLessThanOrEqual(1);
    expect(racer.steer).toBe(-1);
  });

  it('preserves empty hatId (no hat) and starts grace deadline when all racers disconnect', () => {
    const h = createHarness({ countdownMs: 100 });
    const a = h.client();
    const w = h.join(a, 'Alice', { hatId: '' });
    expect(h.room.getRoomState().players.find((p) => p.id === w.playerId)?.hatId).toBe('');
    const go = startAndGo(h, [a]);
    h.room.disconnect(a);
    h.setNow(go + 200);
    h.room.tick();
    const state = h.room.getRoomState();
    expect(state.finishDeadlineServerTime).toBeDefined();
    expect(state.finishDeadlineServerTime! - go).toBeGreaterThan(1000);
  });

  it('waits for all non-host racers to be ready when multiple players join the lobby', () => {
    const h = createHarness({ countdownMs: 100 });
    const host = h.client();
    const bob = h.client();
    const carol = h.client();
    h.join(host, 'Alice');
    h.join(bob, 'Bob');

    // Multiple players: host cannot start while Bob is unready (host stays ready: false)
    h.sendTo(host, { type: 'start_race' });
    expect(host.last('error')?.code).toBe('players_not_ready');
    expect(h.room.getPhase()).toBe('lobby');

    // Bob readies up, then Carol joins unready -> still blocked
    h.sendTo(bob, { type: 'ready', ready: true });
    h.join(carol, 'Carol');
    h.sendTo(host, { type: 'start_race' });
    expect(host.last('error')?.code).toBe('players_not_ready');
    expect(h.room.getPhase()).toBe('lobby');

    // Carol readies up, then Bob cancels ready -> still blocked
    h.sendTo(carol, { type: 'ready', ready: true });
    h.sendTo(bob, { type: 'ready', ready: false });
    h.sendTo(host, { type: 'start_race' });
    expect(host.last('error')?.code).toBe('players_not_ready');
    expect(h.room.getPhase()).toBe('lobby');

    // Bob readies up again -> host can start without readying up
    h.sendTo(bob, { type: 'ready', ready: true });
    expect(h.room.getRoomState().players.find((p) => p.name === 'Alice')?.ready).toBe(false);
    h.sendTo(host, { type: 'start_race' });
    expect(h.room.getPhase()).toBe('countdown');
  });

  it('lets host start immediately after unready guest disconnects or host transfers', () => {
    const h = createHarness({ countdownMs: 100 });
    const host = h.client();
    const bob = h.client();
    const carol = h.client();
    h.join(host, 'Alice');
    h.join(bob, 'Bob');
    h.join(carol, 'Carol');

    // Carol ready, Bob unready -> Alice disconnects -> Bob becomes host and can start immediately
    h.sendTo(carol, { type: 'ready', ready: true });
    h.room.disconnect(host);
    expect(h.room.getRoomState().players.find((p) => p.name === 'Bob')?.isHost).toBe(true);
    h.sendTo(bob, { type: 'start_race' });
    expect(h.room.getPhase()).toBe('countdown');

    // Solo host after disconnecting the only other unready player
    const h2 = createHarness({ countdownMs: 100 });
    const solo = h2.client();
    const quitter = h2.client();
    h2.join(solo, 'Solo');
    h2.join(quitter, 'Quitter');
    h2.sendTo(solo, { type: 'start_race' });
    expect(solo.last('error')?.code).toBe('players_not_ready');
    h2.room.disconnect(quitter);
    h2.sendTo(solo, { type: 'start_race' });
    expect(h2.room.getPhase()).toBe('countdown');
  });

  it('allows rematch from results without requiring ready flags', () => {
    const h = createHarness({ countdownMs: 100 });
    const host = h.client();
    const bob = h.client();
    h.join(host, 'Alice');
    h.join(bob, 'Bob');
    const go = startAndGo(h, [host, bob]);
    for (const r of h.room.getRacers()) {
      r.finished = true;
      r.finishTimeMs = 10000;
    }
    h.setNow(go + 100);
    h.room.tick();
    expect(h.room.getPhase()).toBe('results');
    h.sendTo(host, { type: 'rematch' });
    expect(h.room.getPhase()).toBe('countdown');
  });
});
