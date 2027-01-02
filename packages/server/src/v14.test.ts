import { describe, expect, it } from 'vitest';
import { PARTY_PRESETS, type S2CMessage } from '@cycle-racing/shared';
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

describe('v1.4 presets, west_lake & toy_factory tracks', () => {
  it('applies every party preset cleanly through room_config and starts a race on toy_factory', () => {
    let now = 1000;
    const room = new RoomManager({ now: () => now, countdownMs: 400 });
    const host = createClient();
    room.receive(host.client, { type: 'join', name: 'Host', color: '#E63946', hatId: '', device: 'pc' });

    for (const preset of PARTY_PRESETS) {
      room.receive(host.client, {
        type: 'room_config',
        trackId: preset.trackId,
        laps: preset.laps,
        itemsEnabled: preset.itemsEnabled,
        fillToRacers: 4,
        rubberBand: true,
        mode: preset.mode,
        layoutVariant: preset.layoutVariant,
        mutators: preset.mutators,
        vehicleStatsEnabled: preset.vehicleStatsEnabled,
      });
      const st = room.getRoomState();
      expect(st.config.trackId).toBe(preset.trackId);
      expect(st.config.mode).toBe(preset.mode);
    }

    room.receive(host.client, { type: 'start_race' });
    now += 500;
    room.tick(now);
    expect(room.getRoomState().phase).toBe('racing');
  });
});
