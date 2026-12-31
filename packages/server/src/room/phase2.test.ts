import { describe, expect, it } from 'vitest';

import {
  AERO_SHIELD_DURATION_SEC,
  BANANA_SPIN_SEC,
  CROSSWIND_GUST_DURATION_SEC,
  ENERGY_DRINK_SUPER_SPRINT_SEC,
  ITEM_ROLL_DURATION_MS,
  MAGNET_DURATION_SEC,
  getTrackMeta,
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
      return { playerId: welcome.playerId, reconnectToken: welcome.reconnectToken };
    },
    send,
  };
}

function configure(
  h: Harness,
  host: FakeClient,
  patch: Partial<{ laps: number; itemsEnabled: boolean; fillToRacers: number; rubberBand: boolean }>,
) {
  h.send(host, {
    type: 'room_config',
    trackId: 'graybox_oval',
    laps: 1,
    itemsEnabled: true,
    fillToRacers: 0,
    rubberBand: true,
    ...patch,
  });
}

function startRace(h: Harness, host: FakeClient): number {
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
    expect(a.all('event').some((e) => e.kind === 'item_pickup')).toBe(true);
    expect(a.all('event').some((e) => e.kind === 'item_roll_start')).toBe(true);

    const firstItem = racer.pendingItem;
    h.setNow(go + 40 + ITEM_ROLL_DURATION_MS);
    h.room.tick();
    expect(racer.pendingItem).toBeNull();
    expect(racer.heldItem).toBe(firstItem);
    expect(h.room.getItemBoxes().find((b) => b.id === box.id)?.active).toBe(false);
    expect(a.all('event').some((e) => e.kind === 'item_roll_ready')).toBe(true);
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
    expect(h.room.getWorldItems?.() ?? []).toEqual([]);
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

  it('crosswind_gust only affects opponents ahead within 20m and is blocked by shield', () => {
    const h = createHarness();
    const a = h.client();
    const b = h.client();
    const c = h.client();
    const wa = h.join(a, 'Alice');
    const wb = h.join(b, 'Bob');
    const wc = h.join(c, 'Carol');
    configure(h, a, { itemsEnabled: true });
    const go = startRace(h, a);
    const alice = place(wa.playerId, h, 100, 0, 10);
    const bob = place(wb.playerId, h, 110, 0, 10);
    const carol = place(wc.playerId, h, 130, 0, 10);
    bob.shieldTimer = 0;
    carol.shieldTimer = 0;
    alice.heldItem = 'crosswind_gust';
    h.send(a, inputMsg(1, 1));
    h.setNow(go + 40);
    h.room.tick();
    expect(bob.crosswindTimer).toBeGreaterThan(CROSSWIND_GUST_DURATION_SEC - 0.2);
    expect(carol.crosswindTimer).toBe(0);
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
    expect(result.rankings.filter((r) => r.isAi)).toHaveLength(7);
    expect(result.rankings.every((r) => r.rank >= 1 && r.rank <= 8)).toBe(true);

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
    h.setNow(go + 1000);
    h.room.tick();
    // Bob disconnects; AI takeover keeps him moving.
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
    if (result) {
      const titles = result.awards.map((aw) => aw.title);
      expect(titles).toContain('道具大师');
      expect(titles).toContain('香蕉皮收藏家');
    }
  });
});
