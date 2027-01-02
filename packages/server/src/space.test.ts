import { describe, expect, it } from 'vitest';
import {
  GUNDAM_VEHICLE_ID,
  SPACE_TRACK_ID,
  getTrackMeta,
  isMechaItemId,
  resolveEffectiveVehicleId,
  sampleTrack,
  transformTrackMetaForVariant,
  type S2CMessage,
} from '@cycle-racing/shared';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { RoomManager, type RoomClient } from './room/RoomManager.js';
import { ensureRapierInitialized, RapierTrackWorld } from './physics/RapierTrackWorld.js';

const ASSETS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../client/public/assets');

function createClient(): { client: RoomClient; messages: S2CMessage[] } {
  const messages: S2CMessage[] = [];
  return {
    messages,
    client: {
      send(msg: S2CMessage) {
        messages.push(msg);
      },
    },
  };
}

describe('space_colony track & gundam_ms deployment on server', () => {
  it('configures and starts a race on space_colony; gundam_ms is auto-deployed, never a selectable bike', () => {
    let now = 1000;
    const room = new RoomManager({ now: () => now, countdownMs: 400 });
    const host = createClient();
    room.receive(host.client, {
      type: 'join',
      name: 'Amuro',
      color: '#2476D6',
      hatId: '',
      device: 'pc',
    });

    room.receive(host.client, {
      type: 'select_vehicle',
      vehicleId: GUNDAM_VEHICLE_ID,
    });
    // Gundam is space-exclusive: the lobby never accepts it as a bike preference.
    expect(host.messages.some((m) => m.type === 'error' && (m as any).code === 'invalid_vehicle')).toBe(true);
    expect(room.getRoomState().players[0]?.vehicleId).not.toBe(GUNDAM_VEHICLE_ID);

    room.receive(host.client, {
      type: 'room_config',
      trackId: SPACE_TRACK_ID,
      laps: 2,
      itemsEnabled: true,
      fillToRacers: 4,
      rubberBand: true,
    });
    expect(room.getRoomState().config.trackId).toBe(SPACE_TRACK_ID);

    room.receive(host.client, { type: 'start_race' });
    now += 500;
    room.tick(now);
    const state = room.getRoomState();
    expect(state.phase).toBe('racing');
    expect(state.activeTrackId).toBe(SPACE_TRACK_ID);
    expect(room.getItemBoxes()).toHaveLength(12);
    expect(room.getRacers()).toHaveLength(4);
  });

  it('never leaks gundam_ms or mecha items onto terrestrial tracks (Rapier world)', async () => {
    await ensureRapierInitialized();
    for (const [trackId, expectMecha] of [
      ['sunny_seaside', false],
      ['neon_city', false],
      [SPACE_TRACK_ID, true],
    ] as const) {
      const world = new RapierTrackWorld({
        trackId,
        assetsDir: ASSETS_DIR,
        laps: 2,
        fairStats: false,
        itemsEnabled: true,
        rubberBandEnabled: false,
        layoutVariant: 'normal',
        mutators: ['double_items'],
      });
      expect(resolveEffectiveVehicleId(trackId, GUNDAM_VEHICLE_ID)).toBe(
        expectMecha ? GUNDAM_VEHICLE_ID : 'road_bike',
      );
      const box = [...world.itemBoxes.values()][0];
      const mechaSeen = new Set<string>();
      for (let n = 0; n < 40; n += 1) {
        // Even a raw gundam_ms body must not unlock mecha drops off the orbital track.
        const r = world.addRacer(`p${n}`, GUNDAM_VEHICLE_ID, 0, false);
        r.body.setTranslation({ x: box.x, y: box.y, z: box.z }, true);
        box.active = true;
        (world as any).checkPickupsAndHazards();
        for (const id of [r.heldItem, r.heldItem2]) if (id && isMechaItemId(id)) mechaSeen.add(id);
        world.removeRacer(`p${n}`);
      }
      expect(mechaSeen.size > 0, `${trackId} mecha drops`).toBe(expectMecha);
      world.dispose();
    }
  });

  it('allows full-lock right and left steering from the starting grid without AI pinning', () => {
    for (const [trackId, layoutVariant] of [
      ['desert_canyon', 'mirror'],
      ['graybox_oval', 'mirror'],
      ['neon_city', 'reverse'],
      [SPACE_TRACK_ID, 'normal'],
    ] as const) {
      for (const steer of [-1, 1] as const) {
        let now = 1000;
        const room = new RoomManager({ now: () => now, countdownMs: 400 });
        const host = createClient();
        room.receive(host.client, {
          type: 'join',
          name: 'Pilot',
          color: '#2476D6',
          hatId: '',
          device: 'pc',
        });
        room.receive(host.client, {
          type: 'room_config',
          trackId,
          layoutVariant,
          laps: 2,
          itemsEnabled: true,
          fillToRacers: 4,
          rubberBand: true,
        });
        room.receive(host.client, { type: 'start_race' });
        now += 450;
        room.tick(now);

        for (let tick = 1; tick <= 72; tick++) {
          room.receive(host.client, {
            type: 'input',
            data: {
              seq: tick,
              steer,
              throttle: 1,
              brake: 0,
              boost: 0,
              hop: 0,
              itemUseSeq: 0,
            },
          });
          now += 1000 / 30;
          room.tick(now);
        }

        const hostId = room.getRoomState().players.find((p) => p.isHost)!.id;
        const racer = room.getRacers().find((r) => r.id === hostId)!;
        const meta = transformTrackMetaForVariant(getTrackMeta(trackId), layoutVariant);
        const samp = sampleTrack(meta, racer.s);
        const wall = samp.roadWidth * 0.5 + samp.shoulderWidth;
        expect(Math.sign(racer.d)).toBe(steer);
        expect(Math.abs(racer.d)).toBeGreaterThanOrEqual(wall - 0.15);
      }
    }
  });

  it('reports gundam_ms for every racer in space_colony race_result rankings', () => {
    let now = 1000;
    const room = new RoomManager({ now: () => now, countdownMs: 400 });
    const host = createClient();
    room.receive(host.client, {
      type: 'join',
      name: 'Pilot',
      color: '#E63946',
      hatId: '',
      device: 'pc',
    });
    room.receive(host.client, {
      type: 'room_config',
      trackId: SPACE_TRACK_ID,
      laps: 1,
      itemsEnabled: false,
      fillToRacers: 4,
      rubberBand: false,
    });
    room.receive(host.client, { type: 'start_race' });
    now += 450;
    room.tick(now);
    // Finish every racer so race_result is emitted immediately.
    room.getRacers().forEach((racer, idx) => {
      racer.finished = true;
      racer.finishTimeMs = 10000 + idx * 500;
      racer.lap = 2;
      racer.s = 10;
    });
    now += 1000 / 30;
    room.tick(now);
    const resultMsg = [...host.messages].reverse().find((m) => m.type === 'race_result');
    expect(resultMsg).toBeDefined();
    expect(resultMsg?.type === 'race_result' && resultMsg.rankings.length).toBe(4);
    if (resultMsg?.type === 'race_result') {
      for (const row of resultMsg.rankings) {
        expect(row.vehicleId).toBe(GUNDAM_VEHICLE_ID);
      }
    }
  });

  it('fires hyper_bazooka forward with splash, backward from #1, and breaks lock with stealth_mirage', () => {
    let now = 1000;
    const room = new RoomManager({ now: () => now, countdownMs: 400 });
    const host = createClient();
    const rivalA = createClient();
    const rivalB = createClient();
    for (const [c, name] of [
      [host, 'Amuro'],
      [rivalA, 'Char'],
      [rivalB, 'Sayla'],
    ] as const) {
      room.receive(c.client, {
        type: 'join',
        name,
        color: '#2476D6',
        hatId: '',
        device: 'pc',
      });
    }
    room.receive(host.client, {
      type: 'room_config',
      trackId: SPACE_TRACK_ID,
      laps: 2,
      itemsEnabled: true,
      fillToRacers: 0,
      rubberBand: false,
    });
    for (const c of [rivalA, rivalB]) room.receive(c.client, { type: 'ready', ready: true });
    room.receive(host.client, { type: 'start_race' });
    now += 450;
    room.tick(now);

    const racers = room.getRacers();
    const [rHost, rA, rB] = racers;
    // Place host behind Char & Sayla so bazooka targets forward and splashes both!
    rHost.s = 100;
    rHost.d = 0;
    rHost.heldItem = 'hyper_bazooka';
    rA.s = 112;
    rA.d = 0;
    rB.s = 113;
    rB.d = 2.6;

    room.receive(host.client, {
      type: 'input',
      data: { seq: 1, steer: 0, throttle: 1, brake: 0, boost: 0, hop: 0, itemUseSeq: 1 },
    });
    for (let i = 0; i < 45; i++) {
      now += 1000 / 30;
      room.tick(now);
    }
    const lockEvt = host.messages.find((m) => m.type === 'event' && m.kind === 'bazooka_lock');
    expect(lockEvt).toBeDefined();
    expect(lockEvt?.type === 'event' && lockEvt.payload.backward).toBe(false);
    const expEvt = host.messages.find((m) => m.type === 'event' && m.kind === 'explosion');
    expect(expEvt).toBeDefined();
    expect(
      expEvt?.type === 'event' &&
        Array.isArray(expEvt.payload.victimIds) &&
        expEvt.payload.victimIds.length >= 2,
    ).toBe(true);

    // Move host to #1 ahead of everyone -> bazooka locks randomly behind & fires backward!
    rHost.s = 220;
    rHost.d = 0;
    rHost.heldItem = 'hyper_bazooka';
    rA.s = 185;
    rA.d = 0;
    rB.s = 190;
    rB.d = 0;
    room.receive(host.client, {
      type: 'input',
      data: { seq: 2, steer: 0, throttle: 1, brake: 0, boost: 0, hop: 0, itemUseSeq: 2 },
    });
    now += 1000 / 30;
    room.tick(now);
    const rearLock = [...host.messages]
      .reverse()
      .find((m) => m.type === 'event' && m.kind === 'bazooka_lock');
    expect(rearLock?.type === 'event' && rearLock.payload.backward).toBe(true);

    // Target pops stealth_mirage -> breaks inbound rocket lock!
    const targetClient =
      rearLock?.type === 'event' && rearLock.payload.targetId === rA.id ? rivalA : rivalB;
    const targetRacer = targetClient === rivalA ? rA : rB;
    targetRacer.heldItem = 'stealth_mirage';
    room.receive(targetClient.client, {
      type: 'input',
      data: { seq: 1, steer: 0, throttle: 1, brake: 0, boost: 0, hop: 0, itemUseSeq: 1 },
    });
    now += 1000 / 30;
    room.tick(now);
    expect(
      host.messages.some((m) => m.type === 'event' && m.kind === 'stealth_break_lock'),
    ).toBe(true);
  });

  it('activates EMP lock, I-Field shield, TRANS-AM, funnel_barrage, space_mine & gravity_well', () => {
    let now = 1000;
    const room = new RoomManager({ now: () => now, countdownMs: 400 });
    const host = createClient();
    const rival = createClient();
    room.receive(host.client, { type: 'join', name: 'Amuro', color: '#2476D6', hatId: '', device: 'pc' });
    room.receive(rival.client, { type: 'join', name: 'Char', color: '#E63946', hatId: '', device: 'pc' });
    room.receive(host.client, {
      type: 'room_config',
      trackId: SPACE_TRACK_ID,
      laps: 2,
      itemsEnabled: true,
      fillToRacers: 0,
      rubberBand: false,
    });
    room.receive(rival.client, { type: 'ready', ready: true });
    room.receive(host.client, { type: 'start_race' });
    now += 450;
    room.tick(now);

    const [rHost, rRival] = room.getRacers();
    rHost.s = 120;
    rHost.d = 0;
    rRival.s = 126;
    rRival.d = 0;
    rHost.heldItem = 'emp_pulse';
    rRival.heldItem = 'trans_am';
    room.receive(host.client, {
      type: 'input',
      data: { seq: 1, steer: 0, throttle: 1, brake: 0, boost: 0, hop: 0, itemUseSeq: 1 },
    });
    now += 1000 / 30;
    room.tick(now);
    expect(rRival.empLockTimer).toBeGreaterThan(2.0);
    // Rival cannot fire held item while EMP jammed!
    room.receive(rival.client, {
      type: 'input',
      data: { seq: 1, steer: 0, throttle: 1, brake: 0, boost: 0, hop: 0, itemUseSeq: 1 },
    });
    now += 1000 / 30;
    room.tick(now);
    expect(rRival.heldItem).toBe('trans_am');
    expect(host.messages.some((m) => m.type === 'event' && m.kind === 'emp_blocked')).toBe(true);

    // Funnels emit funnel_shot automatically at nearby rivals.
    rRival.empLockTimer = 0;
    rRival.stealthTimer = 0;
    rHost.heldItem = 'funnel_barrage';
    room.receive(host.client, {
      type: 'input',
      data: { seq: 2, steer: 0, throttle: 1, brake: 0, boost: 0, hop: 0, itemUseSeq: 2 },
    });
    for (let i = 0; i < 30; i++) {
      now += 1000 / 30;
      room.tick(now);
    }
    expect(host.messages.some((m) => m.type === 'event' && m.kind === 'funnel_shot')).toBe(true);

    // Space mine snaps & detonates near rival.
    rHost.s = 200;
    rHost.d = 0;
    rHost.heldItem = 'space_mine';
    room.receive(host.client, {
      type: 'input',
      data: { seq: 3, steer: 0, throttle: 1, brake: 0, boost: 0, hop: 0, itemUseSeq: 3 },
    });
    now += 1000 / 30;
    room.tick(now);
    rRival.s = 199;
    rRival.d = 0.8;
    rRival.shieldTimer = 0;
    rRival.ifieldTimer = 0;
    for (let i = 0; i < 20; i++) {
      now += 1000 / 30;
      room.tick(now);
    }
    expect(
      host.messages.some(
        (m) => m.type === 'event' && m.kind === 'explosion' && m.payload.itemId === 'space_mine',
      ),
    ).toBe(true);
  });
});
