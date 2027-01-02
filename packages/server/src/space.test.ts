import { describe, expect, it } from 'vitest';
import {
  GUNDAM_VEHICLE_ID,
  SPACE_TRACK_ID,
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
});
