import { describe, expect, it } from 'vitest';
import type { S2CMessage } from '@cycle-racing/shared';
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

describe('v1.3 Crown Chase mode & Highlight Replay', () => {
  it('initializes crown state in crown_chase mode and emits highlightReplay on race end', () => {
    let now = 1000;
    const room = new RoomManager({ now: () => now, countdownMs: 400 });
    const host = createClient();
    room.receive(host.client, { type: 'join', name: 'Host', color: '#E63946', hatId: '', device: 'pc' });
    room.receive(host.client, {
      type: 'room_config',
      trackId: 'water_park',
      laps: 1,
      itemsEnabled: true,
      fillToRacers: 4,
      rubberBand: true,
      mode: 'crown_chase',
    });
    room.receive(host.client, { type: 'start_race' });
    now += 500;
    room.tick(now);

    const state = room.getRoomState();
    expect(state.phase).toBe('racing');
    expect(state.crown).toBeDefined();
    expect(state.crown?.remainingSec).toBeGreaterThan(80);

    // Advance past 90s match timer in 1s chunks so highlight ring buffer collects frames.
    for (let i = 0; i < 92; i++) {
      now += 1000;
      room.tick(now);
      if (room.getRoomState().phase === 'results') break;
    }

    expect(room.getRoomState().phase).toBe('results');
    const resultMsg = [...host.messages].reverse().find((m) => m.type === 'race_result');
    expect(resultMsg && resultMsg.type === 'race_result').toBe(true);
    if (resultMsg && resultMsg.type === 'race_result') {
      expect(resultMsg.rankings.length).toBeGreaterThanOrEqual(4);
      expect(resultMsg.highlightReplay?.frames.length).toBeGreaterThanOrEqual(6);
    }
  });
});
