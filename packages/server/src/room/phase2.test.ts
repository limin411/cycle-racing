import { describe, expect, it } from 'vitest';

import {
  AERO_SHIELD_DURATION_SEC,
  BANANA_LIFETIME_SEC,
  BANANA_SPIN_SEC,
  CONE_ROLL_SPEED,
  CONE_TRAVEL_DISTANCE,
  CROSSWIND_GUST_DURATION_SEC,
  CROSSWIND_GUST_RANGE_M,
  DISCONNECT_TIMEOUT_SEC,
  ENERGY_DRINK_SUPER_SPRINT_SEC,
  ITEM_ROLL_DURATION_MS,
  MAGNET_DURATION_SEC,
  createSeedRng,
  getTrackMeta,
  rollItem,
  type C2SMessage,
  type S2CMessage,
} from '@cycle-racing/shared';

import { RoomManager, type RoomClient } from './RoomManager.js';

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

interface Harness {
  room: RoomManager;
  now: () => number;
  setNow: (ms: number) => void;
  advance: (ms: number) => void;
  client: () => FakeClient;
  join: (client: FakeClient, name: string) => { playerId: string; reconnectToken: string };
  readyGuests: () => void;
  send: (client: FakeClient, msg: C2SMessage | Record<string, unknown>) => void;
}

const meta = getTrackMeta('graybox_oval');

function createHarness(): Harness {
  let clock = 2_000_000;
  const room = new RoomManager({
    now: () => clock,
    lanUrl: 'http://192.168.1.23:3000',
    countdownMs: 100,
  });
  const clients = new Map<string, FakeClient>();
  const send = (client: FakeClient, msg: C2SMessage | Record<string, unknown>) => {
    room.receive(client, JSON.stringify(msg));
  };
  return {
    room,
    now: () => clock,
    setNow: (ms) => {
      clock = ms;
    },
    advance: (ms) => {
      clock += ms;
    },
    client: () => new FakeClient(),
    join: (client, name) => {
      send(client, {
        type: 'join',
        name,
        color: '#E63946',
        hatId: 'hat_crown',
        device: 'pc',
      });
      const welcome = client.last('welcome')!;
      clients.set(welcome.playerId, client);
      return { playerId: welcome.playerId, reconnectToken: welcome.reconnectToken };
    },
    readyGuests: () => {
      for (const player of room.getRoomState().players) {
        if (!player.isHost && !player.isAi && player.role === 'racer' && player.connected && !player.ready) {
          const client = clients.get(player.id);
          if (client) send(client, { type: 'ready', ready: true });
        }
      }
    },
    send,
  };
}

function configure(
  h: Harness,
  host: FakeClient,
  patch: Partial<{
    laps: number;
    itemsEnabled: boolean;
    fillToRacers: number;
    rubberBand: boolean;
    aiDifficulty: 'easy' | 'medium' | 'hard';
  }>,
) {
  h.send(host, {
    type: 'room_config',
    trackId: 'graybox_oval',
    laps: 1,
    itemsEnabled: true,
    fillToRacers: 0,
    rubberBand: true,
    aiDifficulty: 'medium',
    ...patch,
  });
}

function startRace(h: Harness, host: FakeClient): number {
  h.readyGuests();
  h.send(host, { type: 'start_race' });
  const countdown = host.last('race_countdown')!;
  const go = countdown.startAtServerTime;
  h.setNow(go);
  h.room.tick();
  return go;
}

function inputMsg(seq: number, itemUseSeq = 0, patch: Partial<Record<string, unknown>> = {}) {
  return {
    type: 'input',
    data: { seq, steer: 0, throttle: 1, brake: 0, boost: 0, itemUseSeq, ...patch },
  };
}

function place(racerId: string, h: Harness, s: number, d: number, v = 10) {
  const racer = h.room.getRacers().find((r) => r.id === racerId)!;
  racer.s = s;
  racer.d = d;
  racer.v = v;
  racer.lap = 1;
  racer.vd = 0;
  return racer;
}

describe('Phase 2 item system', () => {
  it('picks up an item box, rolls 1.2s, then moves pendingItem into heldItem', () => {
    const h = createHarness();
    const a = h.client();
    const wa = h.join(a, 'Alice');
    configure(h, a, { itemsEnabled: true });
    const go = startRace(h, a);
    const box = meta.triggers.find((t) => t.type === 'ITEM_BOX')!;
    place(wa.playerId, h, box.s, box.d, 10);
    h.setNow(go + 40);
    h.room.tick();
    const racer = h.room.getRacers()[0];
    expect(racer.pendingItem).not.toBeNull();
    expect(racer.heldItem).toBeNull();
    expect(racer.itemRollEndsAt).toBeGreaterThan(h.now());
    expect(h.room.getItemBoxes().find((b) => b.id === box.id)?.active).toBe(false);
    const pickup = a.all('event').find((e) => e.kind === 'item_pickup');
    expect(pickup?.payload).toMatchObject({ playerId: wa.playerId, boxId: box.id });
    const rollStart = a.all('event').find((e) => e.kind === 'item_roll_start');
    expect(rollStart?.payload).toMatchObject({
      playerId: wa.playerId,
      boxId: box.id,
      itemId: racer.pendingItem,
      endsAtServerTime: racer.itemRollEndsAt,
    });

    const firstItem = racer.pendingItem;
    h.setNow(go + 40 + ITEM_ROLL_DURATION_MS);
    h.room.tick();
    expect(racer.pendingItem).toBeNull();
    expect(racer.heldItem).toBe(firstItem);
    expect(h.room.getItemBoxes().find((b) => b.id === box.id)?.active).toBe(false);
    expect(a.all('event').find((e) => e.kind === 'item_roll_ready')?.payload).toMatchObject({
      playerId: wa.playerId,
      itemId: firstItem,
    });
    h.setNow(go + 40 + 5000);
    h.room.tick();
    expect(h.room.getItemBoxes().find((b) => b.id === box.id)?.active).toBe(true);
  });

  it('applies energy_drink super sprint and aero_shield effects', () => {
    const h = createHarness();
    const a = h.client();
    const wa = h.join(a, 'Alice');
    configure(h, a, { itemsEnabled: true });
    const go = startRace(h, a);
    const racer = place(wa.playerId, h, 60, 0, 10);
    racer.heldItem = 'energy_drink';
    h.send(a, inputMsg(1, 1));
    h.setNow(go + 40);
    h.room.tick();
    expect(racer.itemsUsed).toBe(1);
    expect(a.all('event').find((e) => e.kind === 'item_use')?.payload).toMatchObject({
      playerId: wa.playerId,
      itemId: 'energy_drink',
    });
    expect(racer.boostEnergy).toBe(100);
    expect(racer.superSprintTimer).toBeGreaterThan(ENERGY_DRINK_SUPER_SPRINT_SEC - 0.1);
    expect(racer.posture).toBe('sprint');

    racer.heldItem = 'aero_shield';
    h.send(a, inputMsg(2, 2));
    h.setNow(go + 80);
    h.room.tick();
    expect(racer.shieldTimer).toBeGreaterThan(AERO_SHIELD_DURATION_SEC - 0.1);
  });

  it('consumes itemUseSeq idempotently (replay ignored, newer seq uses next item)', () => {
    const h = createHarness();
    const a = h.client();
    const wa = h.join(a, 'Alice');
    configure(h, a, { itemsEnabled: true });
    const go = startRace(h, a);
    const racer = place(wa.playerId, h, 60, 0, 10);
    racer.heldItem = 'energy_drink';
    h.send(a, inputMsg(1, 5));
    h.setNow(go + 40);
    h.room.tick();
    expect(racer.heldItem).toBeNull();
    racer.heldItem = 'aero_shield';
    h.send(a, inputMsg(2, 5));
    h.setNow(go + 80);
    h.room.tick();
    expect(racer.heldItem).toBe('aero_shield');
    expect(racer.shieldTimer).toBe(0);
    h.send(a, inputMsg(3, 6));
    h.setNow(go + 120);
    h.room.tick();
    expect(racer.heldItem).toBeNull();
    expect(racer.shieldTimer).toBeGreaterThan(0);
  });

  it('banana peel hits a trailing opponent: spin 1.2s and 60% speed cut', () => {
    const h = createHarness();
    const a = h.client();
    const b = h.client();
    const wa = h.join(a, 'Alice');
    const wb = h.join(b, 'Bob');
    configure(h, a, { itemsEnabled: true });
    const go = startRace(h, a);
    const alice = place(wa.playerId, h, 100, 0, 10);
    const bob = place(wb.playerId, h, 98.5, 0, 10);
    alice.heldItem = 'banana_peel';
    h.send(a, inputMsg(1, 1));
    let now = go + 40;
    h.setNow(now);
    h.room.tick();
    for (let i = 0; i < 20 && bob.bananaHits === 0; i++) {
      now += 40;
      h.setNow(now);
      h.room.tick();
    }
    expect(bob.spinTimer).toBeGreaterThan(BANANA_SPIN_SEC - 0.2);
    expect(bob.spinTimer).toBeLessThanOrEqual(BANANA_SPIN_SEC);
    expect(bob.v).toBeLessThan(7);
    expect(bob.bananaHits).toBe(1);
    expect(h.room.getWorldItems()).toEqual([]);
    const hit = a.all('event').find((e) => e.kind === 'item_hit');
    expect(hit?.payload).toMatchObject({ victimId: wb.playerId, attackerId: wa.playerId, itemId: 'banana_peel', blocked: false });
  });

  it('aero shield absorbs one hazard hit then breaks', () => {
    const h = createHarness();
    const a = h.client();
    const b = h.client();
    const wa = h.join(a, 'Alice');
    const wb = h.join(b, 'Bob');
    configure(h, a, { itemsEnabled: true });
    const go = startRace(h, a);
    const alice = place(wa.playerId, h, 100, 0, 10);
    const bob = place(wb.playerId, h, 98.5, 0, 10);
    bob.shieldTimer = 5;
    alice.heldItem = 'banana_peel';
    h.send(a, inputMsg(1, 1));
    let now = go + 40;
    h.setNow(now);
    h.room.tick();
    for (let i = 0; i < 20 && bob.shieldBlocks === 0; i++) {
      now += 40;
      h.setNow(now);
      h.room.tick();
    }
    expect(bob.spinTimer).toBe(0);
    expect(bob.shieldTimer).toBe(0);
    expect(bob.shieldBlocks).toBe(1);
    expect(bob.bananaHits).toBe(0);
    expect(a.all('event').some((e) => e.kind === 'shield_break')).toBe(true);
    const hit = a.all('event').find((e) => e.kind === 'item_hit');
    expect(hit?.payload).toMatchObject({ victimId: wb.playerId, blocked: true });
  });

  it('traffic cone rolls forward and slows the first opponent it hits', () => {
    const h = createHarness();
    const a = h.client();
    const b = h.client();
    const wa = h.join(a, 'Alice');
    const wb = h.join(b, 'Bob');
    configure(h, a, { itemsEnabled: true });
    const go = startRace(h, a);
    const alice = place(wa.playerId, h, 100, 0, 10);
    const bob = place(wb.playerId, h, 102.8, 0, 10);
    alice.heldItem = 'traffic_cone';
    h.send(a, inputMsg(1, 1));
    let now = go + 40;
    h.setNow(now);
    h.room.tick();
    expect(alice.coneSlowTimer).toBe(0); // owner immune
    for (let i = 0; i < 50 && bob.coneSlowTimer <= 0; i++) {
      now += 50;
      h.setNow(now);
      h.room.tick();
    }
    expect(bob.coneSlowTimer).toBeGreaterThan(0);
    expect(a.all('event').some((e) => e.kind === 'item_hit' && e.payload.itemId === 'traffic_cone')).toBe(true);
  });

  it('crosswind_gust affects only opponents ahead within 20m and is blocked by shield', () => {
    const h = createHarness();
    const a = h.client();
    const b = h.client();
    const c = h.client();
    const d = h.client();
    const e = h.client();
    const wa = h.join(a, 'Alice');
    const wb = h.join(b, 'Bob');
    const wc = h.join(c, 'Carol');
    const wd = h.join(d, 'Dave');
    const we = h.join(e, 'Eve');
    configure(h, a, { fillToRacers: 0, itemsEnabled: true, rubberBand: false });
    const go = startRace(h, a);
    const alice = place(wa.playerId, h, 100, 0, 10);
    const bob = place(wb.playerId, h, 100 + 10, 0, 10);
    const carol = place(wc.playerId, h, 100 + CROSSWIND_GUST_RANGE_M, 0, 10);
    const dave = place(wd.playerId, h, 100 + CROSSWIND_GUST_RANGE_M + 0.5, 0, 10);
    const eve = place(we.playerId, h, 95, 0, 10);
    bob.shieldTimer = 0;
    carol.shieldTimer = AERO_SHIELD_DURATION_SEC;
    alice.heldItem = 'crosswind_gust';
    h.send(a, inputMsg(1, 1));
    h.setNow(go + 40);
    h.room.tick();
    expect(bob.crosswindTimer).toBeGreaterThan(CROSSWIND_GUST_DURATION_SEC - 0.2);
    expect(carol.shieldTimer).toBe(0);
    expect(carol.shieldBlocks).toBe(1);
    expect(carol.crosswindTimer).toBe(0);
    expect(dave.crosswindTimer).toBe(0);
    expect(eve.crosswindTimer).toBe(0);
    const hitEvents = a.all('event').filter((ev) => ev.kind === 'item_hit');
    expect(hitEvents.find((ev) => ev.payload.victimId === wb.playerId)?.payload).toMatchObject({
      attackerId: wa.playerId,
      itemId: 'crosswind_gust',
      blocked: false,
    });
    expect(hitEvents.find((ev) => ev.payload.victimId === wc.playerId)?.payload).toMatchObject({
      attackerId: wa.playerId,
      itemId: 'crosswind_gust',
      blocked: true,
    });
    expect(a.all('event').some((ev) => ev.kind === 'shield_break' && ev.payload.victimId === wc.playerId)).toBe(true);
  });

  it('slipstream_magnet locks nearest racer ahead and expires after 3.5s', () => {
    const h = createHarness();
    const a = h.client();
    const b = h.client();
    const c = h.client();
    const wa = h.join(a, 'Alice');
    const wb = h.join(b, 'Bob');
    const wc = h.join(c, 'Carol');
    configure(h, a, { itemsEnabled: true });
    const go = startRace(h, a);
    const alice = place(wa.playerId, h, 100, -2, 10);
    place(wb.playerId, h, 110, -2, 10);
    place(wc.playerId, h, 120, -2, 10);
    alice.heldItem = 'slipstream_magnet';
    h.send(a, inputMsg(1, 1));
    let now = go + 40;
    h.setNow(now);
    h.room.tick();
    expect(alice.magnetTargetId).toBe(wb.playerId);
    expect(alice.magnetTimer).toBeGreaterThan(MAGNET_DURATION_SEC - 0.2);
    const targetD = h.room.getRacers().find((r) => r.id === wb.playerId)!.d;
    for (let i = 0; i < 30; i++) {
      now += 50;
      h.setNow(now);
      h.room.tick();
    }
    expect(Math.abs(alice.d - targetD)).toBeLessThan(0.5);
    now += MAGNET_DURATION_SEC * 1000;
    h.setNow(now);
    h.room.tick();
    expect(alice.magnetTargetId).toBeNull();
    expect(a.all('event').some((e) => e.kind === 'item_expire' && e.payload.itemId === 'slipstream_magnet')).toBe(true);
  });

  it('itemsEnabled=false disables item boxes and pickups', () => {
    const h = createHarness();
    const a = h.client();
    const wa = h.join(a, 'Alice');
    configure(h, a, { itemsEnabled: false });
    const go = startRace(h, a);
    expect(h.room.getItemBoxes()).toHaveLength(0);
    const box = meta.triggers.find((t) => t.type === 'ITEM_BOX')!;
    const racer = place(wa.playerId, h, box.s, box.d, 10);
    h.setNow(go + 40);
    h.room.tick();
    expect(racer.pendingItem).toBeNull();
    expect(racer.heldItem).toBeNull();
    expect(h.room.getWorldItems()).toHaveLength(0);
    expect(a.all('event').filter((e) => e.kind.startsWith('item_')).length).toBe(0);
  });
});

describe('Phase 2 energy, rubber band and AI', () => {
  it('drafting charges boost energy and applies speed multiplier; disabled items do not interfere', () => {
    const h = createHarness();
    const a = h.client();
    const b = h.client();
    const wa = h.join(a, 'Alice');
    const wb = h.join(b, 'Bob');
    configure(h, a, { itemsEnabled: false, rubberBand: false });
    const go = startRace(h, a);
    const alice = place(wa.playerId, h, 100, 0, 15);
    place(wb.playerId, h, 108, 0.5, 15);
    alice.boostEnergy = 0;
    h.setNow(go + 40);
    h.room.tick();
    expect(alice.drafting).toBe(true);
    expect(alice.boostEnergy).toBeGreaterThan(0);
  });

  it('rubberBand toggle changes trailing racer top speed', () => {
    const run = (enabled: boolean) => {
      const h = createHarness();
      const a = h.client();
      const b = h.client();
      const wa = h.join(a, 'Alice');
      const wb = h.join(b, 'Bob');
      configure(h, a, { itemsEnabled: false, rubberBand: enabled });
      const go = startRace(h, a);
      const leader = place(wb.playerId, h, 300, 0, 16);
      const trailer = place(wa.playerId, h, 100, 0, 16);
      leader.finished = false;
      trailer.boostEnergy = 0;
      for (let i = 0; i < 30; i++) {
        h.setNow(go + 40 + i * 40);
        h.room.tick();
      }
      return trailer.v;
    };
    expect(run(true)).toBeGreaterThan(run(false));
  });

  it('fillToRacers=8 spawns AI to target total, keeps them through results, clears on return to lobby', () => {
    const h = createHarness();
    const a = h.client();
    const wa = h.join(a, 'Alice');
    configure(h, a, { fillToRacers: 8, itemsEnabled: false, laps: 1 });
    const go = startRace(h, a);
    const racers = h.room.getRacers();
    expect(racers).toHaveLength(8);
    expect(racers.filter((r) => r.isAi)).toHaveLength(7);
    expect(h.room.getRoomState().players.filter((p) => p.isAi)).toHaveLength(7);
    expect(h.room.getRoomState().players.find((p) => p.id === wa.playerId)?.isHost).toBe(true);
    for (const ai of h.room.getRoomState().players.filter((p) => p.isAi)) {
      expect(ai.isHost).toBe(false);
      expect(ai.ready).toBe(true);
    }

    // AI drives and eventually completes the race / triggers results.
    let now = go;
    for (let i = 0; i < 200 && h.room.getPhase() === 'racing'; i++) {
      now += 1000;
      h.setNow(now);
      h.room.tick();
    }
    expect(h.room.getPhase()).toBe('results');
    const result = a.last('race_result')!;
    expect(result.rankings).toHaveLength(8);
    const aiRows = result.rankings.filter((r) => r.isAi);
    expect(aiRows).toHaveLength(7);
    expect(aiRows.every((r) => r.finished && typeof r.finishTimeMs === 'number' && r.finishTimeMs > 0)).toBe(true);
    expect(result.rankings.every((r) => r.rank >= 1 && r.rank <= 8)).toBe(true);
    expect(a.all('event').filter((e) => e.kind === 'finish' && aiRows.some((row) => row.playerId === e.payload.playerId)).length).toBeGreaterThanOrEqual(1);

    h.send(a, { type: 'return_to_lobby' });
    expect(h.room.getRoomState().players.filter((p) => p.isAi)).toHaveLength(0);
    expect(h.room.getRoomState().players.map((p) => p.name)).toEqual(['Alice']);
    expect(h.room.getRacers()).toHaveLength(0);
  });

  it('fillToRacers=0 adds no AI and target 4 with 1 human adds 3', () => {
    const h = createHarness();
    const a = h.client();
    h.join(a, 'Alice');
    configure(h, a, { fillToRacers: 0 });
    startRace(h, a);
    expect(h.room.getRacers()).toHaveLength(1);
    // Return to lobby only selectable from results; create fresh room for target 4.
    const h2 = createHarness();
    const a2 = h2.client();
    h2.join(a2, 'Alice');
    configure(h2, a2, { fillToRacers: 4 });
    startRace(h2, a2);
    expect(h2.room.getRacers()).toHaveLength(4);
    expect(h2.room.getRacers().filter((r) => r.isAi)).toHaveLength(3);
  });

  it('disconnect mid-race is AI-controlled and returns control on reconnect', () => {
    const h = createHarness();
    const a = h.client();
    const b = h.client();
    const wa = h.join(a, 'Alice');
    const wb = h.join(b, 'Bob');
    configure(h, a, { fillToRacers: 0, itemsEnabled: false });
    const go = startRace(h, a);
    // Bob's last human input is idle; movement after disconnect proves AI takeover.
    h.send(b, inputMsg(1, 0, { throttle: 0 }));
    h.setNow(go + 40);
    h.room.tick();
    const bobBefore = h.room.getRacers().find((r) => r.id === wb.playerId)!;
    const startS = bobBefore.s;
    expect(bobBefore.v).toBeLessThan(1);
    h.room.disconnect(b);
    let now = go + 1000;
    for (let i = 0; i < 40; i++) {
      now += 50;
      h.setNow(now);
      h.room.tick();
    }
    const bob = h.room.getRacers().find((r) => r.id === wb.playerId)!;
    expect(bob.connected).toBe(false);
    expect(bob.v).toBeGreaterThan(5);
    expect(bob.s).not.toBe(startS);
    // Reconnect within 10s: control returns to player; next input applies.
    const b2 = h.client();
    h.send(b2, { type: 'reconnect', playerId: wb.playerId, reconnectToken: wb.reconnectToken });
    h.send(b2, inputMsg(1, 0, { steer: 1 }));
    now += 50;
    h.setNow(now);
    h.room.tick();
    expect(bob.connected).toBe(true);
    expect(bob.steer).toBe(1);
    void wa;
  });

  it('adds item party awards when item stats exist', () => {
    const h = createHarness();
    const a = h.client();
    const b = h.client();
    const wa = h.join(a, 'Alice');
    const wb = h.join(b, 'Bob');
    configure(h, a, { fillToRacers: 0, itemsEnabled: true, laps: 1 });
    const go = startRace(h, a);
    const alice = place(wa.playerId, h, 100, 0, 10);
    const bob = place(wb.playerId, h, 98.5, 0, 10);
    alice.heldItem = 'banana_peel';
    h.send(a, inputMsg(1, 1));
    let now = go + 40;
    h.setNow(now);
    h.room.tick();
    for (let i = 0; i < 20 && bob.bananaHits === 0; i++) {
      now += 40;
      h.setNow(now);
      h.room.tick();
    }
    expect(bob.bananaHits).toBe(1);
    // Force finish quickly by marking both racers finished and ticking.
    alice.finished = true;
    alice.finishTimeMs = 1000;
    alice.lap = 2;
    bob.finished = true;
    bob.finishTimeMs = 2000;
    bob.lap = 2;
    h.setNow(now + 1000);
    h.room.tick();
    const result = a.last('race_result');
    expect(result).toBeDefined();
    const titles = result!.awards.map((aw) => aw.title);
    expect(titles).toContain('道具大师');
    expect(titles).toContain('香蕉皮收藏家');
  });

  it('serializes Phase 2 snapshot fields including magnetTimer and deep-copies worldItems', () => {
    const h = createHarness();
    const a = h.client();
    const b = h.client();
    const wa = h.join(a, 'Alice');
    h.join(b, 'Bob');
    configure(h, a, { fillToRacers: 0, itemsEnabled: true, rubberBand: false });
    const go = startRace(h, a);
    const alice = place(wa.playerId, h, 100, 0, 10);
    place(h.room.getRacers()[1].id, h, 110, 3, 10);
    alice.heldItem = 'slipstream_magnet';
    h.send(a, inputMsg(1, 1));
    for (let i = 1; i <= 3; i++) {
      h.setNow(go + i * 40);
      h.room.tick();
    }
    let snap = a.last('snapshot')!;
    let aliceSnap = snap.racers.find((r) => r.id === wa.playerId)!;
    expect(aliceSnap.magnetTargetId).toBe(h.room.getRacers()[1].id);
    expect(aliceSnap.magnetTimer).toBeGreaterThan(MAGNET_DURATION_SEC - 0.2);
    expect(aliceSnap).toMatchObject({
      pendingItem: null,
      heldItem: null,
      drafting: false,
      crosswindTimer: 0,
      coneSlowTimer: 0,
    });

    alice.heldItem = 'banana_peel';
    h.send(a, inputMsg(2, 2));
    for (let i = 4; i <= 6; i++) {
      h.setNow(go + i * 40);
      h.room.tick();
    }
    snap = a.last('snapshot')!;
    expect(snap.worldItems).toHaveLength(1);
    expect(typeof h.room.getWorldItems).toBe('function');
    expect(snap.worldItems[0]).not.toBe(h.room.getWorldItems()[0]);
    const originalS = h.room.getWorldItems()[0].s;
    snap.worldItems[0].s = 999;
    expect(h.room.getWorldItems()[0].s).toBe(originalS);
  });
});

describe('Phase 2 hardening invariants', () => {
  const itemBoxes = meta.triggers.filter((t) => t.type === 'ITEM_BOX');

  it('banana peel expires after 25s and broadcasts item_expire', () => {
    const h = createHarness();
    const a = h.client();
    const wa = h.join(a, 'Alice');
    configure(h, a, { fillToRacers: 0, itemsEnabled: true, rubberBand: false });
    const go = startRace(h, a);
    const alice = place(wa.playerId, h, 60, 0, 0);
    h.send(a, inputMsg(1, 0, { throttle: 0 }));
    alice.heldItem = 'banana_peel';
    h.send(a, inputMsg(2, 1, { throttle: 0 }));
    h.setNow(go + 40);
    h.room.tick();
    expect(h.room.getWorldItems()).toHaveLength(1);
    h.setNow(go + 40 + BANANA_LIFETIME_SEC * 1000 + 50);
    h.room.tick();
    expect(h.room.getWorldItems()).toHaveLength(0);
    const expire = a.all('event').find((e) => e.kind === 'item_expire');
    expect(expire?.payload).toMatchObject({ itemId: 'banana_peel', ownerId: wa.playerId });
  });

  it('traffic cone rolls at CONE_ROLL_SPEED and expires after CONE_TRAVEL_DISTANCE', () => {
    const h = createHarness();
    const a = h.client();
    const wa = h.join(a, 'Alice');
    configure(h, a, { fillToRacers: 0, itemsEnabled: true, rubberBand: false });
    const go = startRace(h, a);
    const alice = place(wa.playerId, h, 60, 0, 0);
    h.send(a, inputMsg(1, 0, { throttle: 0 }));
    alice.heldItem = 'traffic_cone';
    h.send(a, inputMsg(2, 1, { throttle: 0 }));
    h.setNow(go + 40);
    h.room.tick();
    const spawned = h.room.getWorldItems();
    expect(spawned).toHaveLength(1);
    expect(spawned[0]).toMatchObject({ kind: 'traffic_cone', v: CONE_ROLL_SPEED });
    const spawnS = spawned[0].s;
    h.setNow(go + 140);
    h.room.tick();
    expect(h.room.getWorldItems()[0].s).toBeGreaterThan(spawnS);
    h.setNow(go + 40 + (CONE_TRAVEL_DISTANCE / CONE_ROLL_SPEED + 0.5) * 1000);
    h.room.tick();
    expect(h.room.getWorldItems()).toHaveLength(0);
    const expire = a.all('event').find((e) => e.kind === 'item_expire');
    expect(expire?.payload).toMatchObject({ itemId: 'traffic_cone', ownerId: wa.playerId });
  });

  it('keeps at most two held items and ignores extra boxes while rolling or full', () => {
    const h = createHarness();
    const a = h.client();
    const wa = h.join(a, 'Alice');
    configure(h, a, { fillToRacers: 0, itemsEnabled: true, rubberBand: false });
    const go = startRace(h, a);
    const alice = place(wa.playerId, h, itemBoxes[0].s, itemBoxes[0].d, 0);
    h.send(a, inputMsg(1, 0, { throttle: 0 }));
    h.setNow(go + 40);
    h.room.tick();
    const pending = alice.pendingItem;
    expect(pending).not.toBeNull();
    expect(alice.pendingItemSlot).toBe(0);
    expect(h.room.getItemBoxes().find((b) => b.id === itemBoxes[0].id)?.active).toBe(false);

    // Extra box while slot 0 is still rolling must be ignored.
    alice.s = itemBoxes[1].s;
    alice.d = itemBoxes[1].d;
    h.setNow(go + 80);
    h.room.tick();
    expect(alice.pendingItem).toBe(pending);
    expect(h.room.getItemBoxes().find((b) => b.id === itemBoxes[1].id)?.active).toBe(true);

    // Move clear of box 2 while slot 0 completes, then drive onto box 2 for slot 1.
    alice.s = itemBoxes[1].s + 20;
    h.setNow(go + 40 + ITEM_ROLL_DURATION_MS + 20);
    h.room.tick();
    expect(alice.pendingItem).toBeNull();
    expect(alice.heldItem).toBe(pending);

    // Second slot accepts the next box after slot 0 finishes rolling.
    alice.s = itemBoxes[1].s;
    alice.d = itemBoxes[1].d;
    h.setNow(go + 40 + ITEM_ROLL_DURATION_MS + 60);
    h.room.tick();
    expect(alice.heldItem).toBe(pending);
    expect(alice.pendingItem).not.toBeNull();
    expect(alice.pendingItemSlot).toBe(1);
    expect(h.room.getItemBoxes().find((b) => b.id === itemBoxes[1].id)?.active).toBe(false);

    const pending2 = alice.pendingItem;
    h.setNow(go + 40 + ITEM_ROLL_DURATION_MS * 2 + 80);
    h.room.tick();
    expect(alice.pendingItem).toBeNull();
    expect(alice.heldItem2).toBe(pending2);

    // Third box while both slots are full must be ignored.
    if (itemBoxes[2]) {
      alice.s = itemBoxes[2].s;
      alice.d = itemBoxes[2].d;
      h.setNow(go + 40 + ITEM_ROLL_DURATION_MS * 2 + 120);
      h.room.tick();
      expect(alice.pendingItem).toBeNull();
      expect(h.room.getItemBoxes().find((b) => b.id === itemBoxes[2].id)?.active).toBe(true);
    }
  });

  it('records itemUseSeq while empty/pending but consumes only newer seq when holding an item', () => {
    const h = createHarness();
    const a = h.client();
    const wa = h.join(a, 'Alice');
    configure(h, a, { fillToRacers: 0, itemsEnabled: true, rubberBand: false });
    const go = startRace(h, a);
    const alice = place(wa.playerId, h, 60, 0, 0);
    h.send(a, inputMsg(1, 5, { throttle: 0 }));
    h.setNow(go + 40);
    h.room.tick();
    expect(alice.heldItem).toBeNull();
    expect(alice.lastConsumedItemSeq).toBe(5);
    expect(alice.itemsUsed).toBe(0);

    alice.pendingItem = 'energy_drink';
    h.send(a, inputMsg(2, 6, { throttle: 0 }));
    h.setNow(go + 80);
    h.room.tick();
    expect(alice.pendingItem).toBe('energy_drink');
    expect(alice.heldItem).toBeNull();
    expect(alice.lastConsumedItemSeq).toBe(6);
    expect(alice.itemsUsed).toBe(0);

    alice.pendingItem = null;
    alice.heldItem = 'aero_shield';
    h.send(a, inputMsg(3, 6, { throttle: 0 }));
    h.setNow(go + 120);
    h.room.tick();
    expect(alice.heldItem).toBe('aero_shield');
    expect(alice.shieldTimer).toBe(0);
    h.send(a, inputMsg(4, 7, { throttle: 0 }));
    h.setNow(go + 160);
    h.room.tick();
    expect(alice.heldItem).toBeNull();
    expect(alice.shieldTimer).toBeGreaterThan(0);
    expect(alice.itemsUsed).toBe(1);
  });

  it('excludes finished racers and spectators from pickups and item use', () => {
    const h = createHarness();
    const a = h.client();
    const b = h.client();
    const wa = h.join(a, 'Alice');
    h.join(b, 'Bob');
    configure(h, a, { fillToRacers: 0, itemsEnabled: true, rubberBand: false });
    const go = startRace(h, a);
    const alice = place(wa.playerId, h, itemBoxes[0].s, itemBoxes[0].d, 0);
    alice.finished = true;
    alice.finishTimeMs = 1000;
    alice.lap = 2;
    alice.heldItem = 'energy_drink';
    h.send(a, inputMsg(1, 1, { throttle: 0 }));
    const spectator = h.client();
    h.join(spectator, 'Spectator');
    expect(h.room.getRoomState().players.find((p) => p.name === 'Spectator')?.role).toBe('spectator');
    expect(h.room.getRacers().some((r) => r.id === h.room.getRoomState().players.find((p) => p.name === 'Spectator')?.id)).toBe(false);
    h.setNow(go + 40);
    h.room.tick();
    expect(alice.heldItem).toBe('energy_drink');
    expect(alice.pendingItem).toBeNull();
    expect(alice.itemsUsed).toBe(0);
    expect(alice.lastConsumedItemSeq).toBe(1);
    expect(h.room.getItemBoxes().find((box) => box.id === itemBoxes[0].id)?.active).toBe(true);
  });

  it('uses the seeded RNG and rank weighting in a real RoomManager pickup', () => {
    const h = createHarness();
    const a = h.client();
    const b = h.client();
    const wa = h.join(a, 'Alice');
    const wb = h.join(b, 'Bob');
    configure(h, a, { fillToRacers: 0, itemsEnabled: true, rubberBand: false });
    const go = startRace(h, a);
    const seed = a.last('race_countdown')!.seed;
    place(wb.playerId, h, itemBoxes[0].s + 20, 0, 0);
    const alice = place(wa.playerId, h, itemBoxes[0].s, itemBoxes[0].d, 0);
    h.send(a, inputMsg(1, 0, { throttle: 0 }));
    h.send(b, inputMsg(1, 0, { throttle: 0 }));
    h.setNow(go + 40);
    h.room.tick();
    const expected = rollItem(2, 2, createSeedRng((seed * 0x9e3779b1) >>> 0));
    expect(alice.pendingItem).toBe(expected);
  });

  it('fillToRacers covers 0/4/6/8 with multiple humans and target below human count', () => {
    const run = (target: number, humans: number) => {
      const h = createHarness();
      const host = h.client();
      h.join(host, 'Host');
      for (let i = 1; i < humans; i++) h.join(h.client(), `Human${i}`);
      configure(h, host, { fillToRacers: target, itemsEnabled: false, rubberBand: false });
      startRace(h, host);
      const racers = h.room.getRacers();
      return { total: racers.length, ai: racers.filter((r) => r.isAi).length };
    };
    expect(run(0, 2)).toEqual({ total: 2, ai: 0 });
    expect(run(4, 2)).toEqual({ total: 4, ai: 2 });
    expect(run(4, 3)).toEqual({ total: 4, ai: 1 });
    expect(run(6, 2)).toEqual({ total: 6, ai: 4 });
    expect(run(8, 2)).toEqual({ total: 8, ai: 6 });
    expect(run(4, 5)).toEqual({ total: 5, ai: 0 });
  });

  it('rematch rebuilds AI seats and return_to_lobby clears them', () => {
    const h = createHarness();
    const a = h.client();
    h.join(a, 'Alice');
    configure(h, a, { fillToRacers: 4, itemsEnabled: false, rubberBand: false });
    const go = startRace(h, a);
    const oldAiIds = h.room.getRoomState().players.filter((p) => p.isAi).map((p) => p.id);
    expect(oldAiIds).toHaveLength(3);
    for (const racer of h.room.getRacers()) {
      racer.finished = true;
      racer.finishTimeMs = 1000;
      racer.lap = 2;
    }
    h.setNow(go + 40);
    h.room.tick();
    expect(h.room.getPhase()).toBe('results');
    h.send(a, { type: 'rematch' });
    expect(h.room.getPhase()).toBe('countdown');
    const newAiIds = h.room.getRoomState().players.filter((p) => p.isAi).map((p) => p.id);
    expect(newAiIds).toHaveLength(3);
    expect(newAiIds.some((id) => oldAiIds.includes(id))).toBe(false);
    expect(h.room.getRoomState().players.find((p) => p.name === 'Alice')?.isHost).toBe(true);
  });

  it('host migration during a race never promotes AI seats', () => {
    const h = createHarness();
    const a = h.client();
    const b = h.client();
    h.join(a, 'Alice');
    const wb = h.join(b, 'Bob');
    configure(h, a, { fillToRacers: 4, itemsEnabled: false, rubberBand: false });
    const go = startRace(h, a);
    h.send(a, inputMsg(1, 0, { throttle: 0 }));
    h.send(b, inputMsg(1, 0, { throttle: 0 }));
    h.setNow(go + 40);
    h.room.tick();
    h.room.disconnect(a);
    h.setNow(go + 40 + DISCONNECT_TIMEOUT_SEC * 1000 + 100);
    h.room.tick();
    const players = h.room.getRoomState().players;
    expect(players.find((p) => p.id === wb.playerId)?.isHost).toBe(true);
    expect(players.filter((p) => p.isAi).every((p) => p.isHost === false && p.ready === true && p.connected === true)).toBe(true);
    const ai = players.find((p) => p.isAi)!;
    expect(ai).toMatchObject({ role: 'racer', connected: true, device: 'pc', isAi: true });
    expect(ai.id).toMatch(/^ai_\d+$/);
    expect(ai.name).toMatch(/^AI /);
  });

  it('disconnect timeout leaves the result row marked disconnected while AI keeps racing', () => {
    const h = createHarness();
    const a = h.client();
    const b = h.client();
    const wa = h.join(a, 'Alice');
    const wb = h.join(b, 'Bob');
    configure(h, a, { fillToRacers: 0, itemsEnabled: false, rubberBand: false, laps: 1 });
    const go = startRace(h, a);
    h.send(b, inputMsg(1, 0, { throttle: 0 }));
    h.setNow(go + 40);
    h.room.tick();
    const bob = h.room.getRacers().find((r) => r.id === wb.playerId)!;
    const beforeS = bob.s;
    h.room.disconnect(b);
    let now = go + 40;
    for (let i = 0; i < 40; i++) {
      now += 50;
      h.setNow(now);
      h.room.tick();
    }
    expect(bob.connected).toBe(false);
    expect(bob.v).toBeGreaterThan(5);
    expect(Math.abs(bob.s - beforeS)).toBeGreaterThan(2);
    for (let i = 0; i < 120 && h.room.getPhase() === 'racing'; i++) {
      now += 1000;
      h.setNow(now);
      h.room.tick();
    }
    expect(h.room.getPhase()).toBe('results');
    const result = a.last('race_result')!;
    const bobRow = result.rankings.find((r) => r.playerId === wb.playerId)!;
    expect(bobRow.disconnected).toBe(true);
    expect(bobRow.isAi).toBe(false);
    void wa;
  });

  it('settlement includes AI rows and item awards attributed to an AI racer', () => {
    const h = createHarness();
    const a = h.client();
    const wa = h.join(a, 'Alice');
    configure(h, a, { fillToRacers: 4, itemsEnabled: true, rubberBand: false, laps: 1 });
    const go = startRace(h, a);
    const racers = h.room.getRacers();
    const ai = racers.find((r) => r.isAi)!;
    ai.itemsUsed = 3;
    ai.itemHits = 2;
    for (const racer of racers) {
      racer.finished = true;
      racer.finishTimeMs = racer.id === wa.playerId ? 2000 : 3000;
      racer.lap = 2;
    }
    h.setNow(go + 40);
    h.room.tick();
    const result = a.last('race_result')!;
    expect(result.rankings.filter((r) => r.isAi)).toHaveLength(3);
    const master = result.awards.find((aw) => aw.id === 'item_master');
    expect(master?.playerId).toBe(ai.id);
    expect(master?.valueLabel).toBe('3 次');
  });

  it('holds up to 2 independent items and routes explicit itemUseSlot 0/1', () => {
    const h = createHarness();
    const a = h.client();
    const wa = h.join(a, 'Alice');
    configure(h, a, { itemsEnabled: true });
    const go = startRace(h, a);
    const boxes = meta.triggers.filter((t) => t.type === 'ITEM_BOX');
    expect(boxes.length).toBeGreaterThanOrEqual(2);

    // Pick up first item -> rolls into slot 0.
    const box1 = boxes[0]!;
    place(wa.playerId, h, box1.s, box1.d, 10);
    let now = go + 40;
    h.setNow(now);
    h.room.tick();
    const racer = h.room.getRacers()[0]!;
    expect(racer.pendingItemSlot).toBe(0);
    now += ITEM_ROLL_DURATION_MS;
    h.setNow(now);
    h.room.tick();
    expect(racer.heldItem).not.toBeNull();
    expect(racer.heldItem2).toBeNull();

    // Pick up second item -> rolls into slot 1.
    const box2 = boxes[1]!;
    place(wa.playerId, h, box2.s, box2.d, 10);
    now += 40;
    h.setNow(now);
    h.room.tick();
    expect(racer.pendingItemSlot).toBe(1);
    now += ITEM_ROLL_DURATION_MS;
    h.setNow(now);
    h.room.tick();
    expect(racer.heldItem).not.toBeNull();
    expect(racer.heldItem2).not.toBeNull();

    // Cannot pick up a third item when both slots are full.
    if (boxes[2]) {
      place(wa.playerId, h, boxes[2].s, boxes[2].d, 10);
      now += 40;
      h.setNow(now);
      h.room.tick();
      expect(racer.pendingItem).toBeNull();
    }

    // Set known items and test explicit slot selection.
    racer.heldItem = 'energy_drink';
    racer.heldItem2 = 'aero_shield';
    h.send(a, inputMsg(1, 1, { itemUseSlot: 1 }));
    now += 40;
    h.setNow(now);
    h.room.tick();
    expect(racer.heldItem).toBe('energy_drink');
    expect(racer.heldItem2).toBeNull();
    expect(racer.shieldTimer).toBeGreaterThan(0);

    // Explicit slot 1 when empty must not consume slot 0.
    h.send(a, inputMsg(2, 2, { itemUseSlot: 1 }));
    now += 40;
    h.setNow(now);
    h.room.tick();
    expect(racer.heldItem).toBe('energy_drink');

    // Explicit slot 0 consumes energy_drink.
    h.send(a, inputMsg(3, 3, { itemUseSlot: 0 }));
    now += 40;
    h.setNow(now);
    h.room.tick();
    expect(racer.heldItem).toBeNull();
    expect(racer.superSprintTimer).toBeGreaterThan(0);

    // Omitted itemUseSlot consumes slot 1 if slot 0 is empty.
    racer.heldItem = null;
    racer.heldItem2 = 'energy_drink';
    h.send(a, inputMsg(4, 4));
    now += 40;
    h.setNow(now);
    h.room.tick();
    expect(racer.heldItem2).toBeNull();
  });
});
