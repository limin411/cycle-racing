import { describe, expect, it } from 'vitest';

import {
  DECOY_BOX_SPIN_SEC,
  MUD_SLICK_SLOW_SEC,
  PELOTON_BELL_SPIN_SEC,
  TRIPLE_DRINK_BURST_SEC,
  TRIPLE_DRINK_CHARGES,
  getTrackMeta,
  type C2SMessage,
  type S2CMessage,
} from '@cycle-racing/shared';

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

function inputMsg(seq: number, itemUseSeq: number) {
  return {
    type: 'input' as const,
    data: { seq, steer: 0, throttle: 1 as const, brake: 0 as const, boost: 0 as const, itemUseSeq },
  };
}

function createRaceHarness(trackId = 'forest_trail') {
  let clock = 5_000_000;
  const room = new RoomManager({
    now: () => clock,
    lanUrl: 'http://127.0.0.1:3000',
    countdownMs: 100,
  });
  const send = (client: FakeClient, msg: C2SMessage | Record<string, unknown>) => {
    room.receive(client, JSON.stringify(msg));
  };
  const host = new FakeClient();
  const rival = new FakeClient();
  send(host, { type: 'join', name: 'Alice', color: '#E63946', hatId: 'hat_frog', device: 'pc' });
  send(rival, { type: 'join', name: 'Bob', color: '#2476D6', hatId: 'hat_cowboy', device: 'pc' });
  send(host, {
    type: 'room_config',
    trackId,
    laps: 2,
    itemsEnabled: true,
    fillToRacers: 0,
    rubberBand: false,
    aiDifficulty: 'medium',
    vehicleStatsEnabled: true,
    mode: 'single',
    gpTracks: ['sunny_seaside', 'neon_city', 'forest_trail', 'snow_village'],
  });
  return {
    room,
    host,
    rival,
    send,
    advance: (ms: number) => {
      clock += ms;
    },
    startRace: () => {
      send(rival, { type: 'ready', ready: true });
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

describe('v0.3 tracks, vehicles, hats & expanded items', () => {
  it('accepts all four new tracks, three new bikes and four new hats in lobby & race start', () => {
    const newTracks = ['forest_trail', 'snow_village', 'desert_canyon', 'sky_park'];
    const newBikes = ['bmx_trick', 'cruiser_fat', 'aero_vintage'];
    const newHats = ['hat_frog', 'hat_beanie', 'hat_cowboy', 'hat_party'];

    for (let i = 0; i < newTracks.length; i++) {
      const h = createRaceHarness(newTracks[i]);
      const bike = newBikes[i % newBikes.length];
      const hat = newHats[i];
      h.send(h.host, { type: 'select_vehicle', vehicleId: bike });
      h.send(h.host, { type: 'update_profile', hatId: hat });
      h.startRace();
      const player = h.room.getRoomState().players.find((p) => p.id === 'p1')!;
      expect(player.vehicleId).toBe(bike);
      expect(player.hatId).toBe(hat);
      expect(h.room.getRoomState().activeTrackId).toBe(newTracks[i]);
      expect(h.room.getItemBoxes().length).toBeGreaterThanOrEqual(8);
    }
  });

  it('accepts shenzhen_bay room_config with all 7 formal tracks in gpTracks', () => {
    const allFormalTracks = [
      'sunny_seaside',
      'neon_city',
      'forest_trail',
      'snow_village',
      'desert_canyon',
      'sky_park',
      'shenzhen_bay',
    ];
    const h = createRaceHarness('sunny_seaside');
    h.send(h.host, {
      type: 'room_config',
      trackId: 'shenzhen_bay',
      laps: 1,
      itemsEnabled: true,
      fillToRacers: 8,
      rubberBand: true,
      aiDifficulty: 'medium',
      vehicleStatsEnabled: true,
      mode: 'single',
      gpTracks: allFormalTracks,
    });
    expect(h.room.getRoomState().config.trackId).toBe('shenzhen_bay');
    expect(h.room.getRoomState().config.laps).toBe(1);
    expect(h.room.getRoomState().config.gpTracks).toEqual(allFormalTracks);
    h.startRace();
    expect(h.room.getRoomState().activeTrackId).toBe('shenzhen_bay');
  });

  it('consumes triple_drink across 3 charges and grants super sprint each time', () => {
    const h = createRaceHarness('sky_park');
    h.startRace();
    const p1 = h.room.getRacers().find((r) => r.id === 'p1')!;
    p1.heldItem = 'triple_drink';
    p1.heldItemCharges = TRIPLE_DRINK_CHARGES;
    p1.boostEnergy = 0;

    h.send(h.host, inputMsg(1, 1));
    h.stepTicks(1);
    expect(p1.heldItem).toBe('triple_drink');
    expect(p1.heldItemCharges).toBe(2);
    expect(p1.superSprintTimer).toBeGreaterThanOrEqual(TRIPLE_DRINK_BURST_SEC - 0.05);

    h.send(h.host, inputMsg(2, 2));
    h.stepTicks(1);
    expect(p1.heldItem).toBe('triple_drink');
    expect(p1.heldItemCharges).toBe(1);

    h.send(h.host, inputMsg(3, 3));
    h.stepTicks(1);
    expect(p1.heldItem).toBeNull();
    expect(p1.heldItemCharges).toBe(0);
  });

  it('drops decoy_box that spins a rival and disappears on hit', () => {
    const h = createRaceHarness('desert_canyon');
    h.startRace();
    const p1 = h.room.getRacers().find((r) => r.id === 'p1')!;
    const p2 = h.room.getRacers().find((r) => r.id === 'p2')!;
    p1.s = 120;
    p1.d = 0;
    p1.heldItem = 'decoy_box';
    p1.heldItemCharges = 1;
    p2.s = 110;
    p2.d = 0;

    h.send(h.host, inputMsg(1, 1));
    h.stepTicks(1);
    const decoy = h.room.getWorldItems().find((item) => item.kind === 'decoy_box');
    expect(decoy).toBeDefined();

    // Place rival right on top of decoy box and step physics.
    p2.s = decoy!.s;
    p2.d = decoy!.d;
    p2.v = 12;
    h.stepTicks(1);
    expect(p2.spinTimer).toBeGreaterThanOrEqual(DECOY_BOX_SPIN_SEC - 0.1);
    expect(h.room.getWorldItems().find((item) => item.id === decoy!.id)).toBeUndefined();
  });

  it('drops mud_slick that slows rival and persists on the road', () => {
    const h = createRaceHarness('forest_trail');
    h.startRace();
    const p1 = h.room.getRacers().find((r) => r.id === 'p1')!;
    const p2 = h.room.getRacers().find((r) => r.id === 'p2')!;
    p1.s = 120;
    p1.d = 0.5;
    p1.heldItem = 'mud_slick';
    p1.heldItemCharges = 1;
    p2.s = 100;
    p2.d = 0.5;

    h.send(h.host, inputMsg(1, 1));
    h.stepTicks(1);
    const mud = h.room.getWorldItems().find((item) => item.kind === 'mud_slick');
    expect(mud).toBeDefined();

    p2.s = mud!.s;
    p2.d = mud!.d;
    p2.v = 12;
    h.stepTicks(1);
    expect(p2.mudSlowTimer).toBeGreaterThanOrEqual(MUD_SLICK_SLOW_SEC - 0.1);
    // Mud slick stays on track after slowing the rival.
    expect(h.room.getWorldItems().find((item) => item.id === mud!.id)).toBeDefined();
  });

  it('peloton_bell emits leader_warning, homes to leader, spins unshielded and breaks shield', () => {
    const h = createRaceHarness('snow_village');
    const total = getTrackMeta('snow_village').totalLength;
    h.startRace();
    const p1 = h.room.getRacers().find((r) => r.id === 'p1')!;
    const p2 = h.room.getRacers().find((r) => r.id === 'p2')!;

    // Case 1: unshielded leader gets warned and spun out.
    p1.s = 200;
    p1.d = 0;
    p2.s = 190;
    p2.d = 1.5;
    p2.heldItem = 'peloton_bell';
    p2.heldItemCharges = 1;
    h.host.clear();
    h.send(h.rival, inputMsg(1, 1));
    h.stepTicks(1);

    const warnings = h.host.all('event').filter((e) => e.kind === 'leader_warning');
    expect(warnings).toHaveLength(1);
    expect(warnings[0].payload.targetId).toBe('p1');

    // Step until bell reaches leader.
    p1.v = 0;
    for (let i = 0; i < 40 && p1.spinTimer <= 0; i++) {
      p1.s = 200 % total;
      p1.v = 0;
      h.stepTicks(1);
    }
    expect(p1.spinTimer).toBeGreaterThanOrEqual(PELOTON_BELL_SPIN_SEC - 0.2);

    // Case 2: shielded leader blocks the bell and triggers shield_break.
    p1.spinTimer = 0;
    p1.shieldTimer = 5;
    p1.s = 260;
    p1.d = 0;
    p2.s = 252;
    p2.d = 0;
    p2.heldItem = 'peloton_bell';
    p2.heldItemCharges = 1;
    h.host.clear();
    h.send(h.rival, inputMsg(2, 2));
    for (let i = 0; i < 40 && p1.shieldTimer > 0; i++) {
      p1.s = 260 % total;
      p1.v = 0;
      h.stepTicks(1);
    }
    expect(p1.shieldTimer).toBe(0);
    expect(h.host.all('event').some((e) => e.kind === 'shield_break' && e.payload.itemId === 'peloton_bell')).toBe(true);
  });

  it('enforces unlockAllCosmetics toggle for milestone hats', () => {
    const h = createRaceHarness('forest_trail');
    // Default (undefined -> true): switching to milestone hat_party succeeds.
    h.send(h.host, { type: 'update_profile', hatId: 'hat_party' });
    expect(h.room.getRoomState().players.find((p) => p.id === 'p1')?.hatId).toBe('hat_party');

    // Reset to hat_crown, then host turns unlockAllCosmetics off.
    h.send(h.host, { type: 'update_profile', hatId: 'hat_crown' });
    h.send(h.host, {
      type: 'room_config',
      trackId: 'forest_trail',
      laps: 2,
      itemsEnabled: true,
      fillToRacers: 0,
      rubberBand: false,
      aiDifficulty: 'medium',
      vehicleStatsEnabled: true,
      unlockAllCosmetics: false,
      mode: 'single',
      gpTracks: ['sunny_seaside', 'neon_city', 'forest_trail', 'snow_village'],
    });
    expect(h.room.getRoomState().config.unlockAllCosmetics).toBe(false);

    h.host.clear();
    h.send(h.host, { type: 'update_profile', hatId: 'hat_party' });
    expect(h.room.getRoomState().players.find((p) => p.id === 'p1')?.hatId).toBe('hat_crown');
    expect(h.host.last('error')?.code).toBe('hat_locked');
  });
});
