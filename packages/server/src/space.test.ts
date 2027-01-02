import { describe, expect, it } from 'vitest';
import {
  GUNDAM_VEHICLE_ID,
  SPACE_TRACK_ID,
  getTrackMeta,
  sampleTrack,
  transformTrackMetaForVariant,
  type S2CMessage,
} from '@cycle-racing/shared';
import { RoomManager, type RoomClient } from './room/RoomManager.js';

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
  it('configures and starts a race on space_colony with gundam_ms selectable', () => {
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
    expect(room.getRoomState().players[0]?.vehicleId).toBe(GUNDAM_VEHICLE_ID);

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
});
