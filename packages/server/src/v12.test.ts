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

describe('v1.2 RoomManager mutators, layout variants, voting & hop dodge', () => {
  it('accepts layoutVariant and mutators in room_config and echoes them in room_update', () => {
    let now = 1000;
    const room = new RoomManager({ now: () => now });
    const host = createClient();
    room.receive(host.client, { type: 'join', name: 'Host', color: '#E63946', hatId: '', device: 'pc' });

    room.receive(host.client, {
      type: 'room_config',
      trackId: 'snow_village',
      laps: 2,
      itemsEnabled: true,
      fillToRacers: 4,
      rubberBand: true,
      layoutVariant: 'mirror',
      mutators: ['low_gravity', 'giant_hazards', 'low_gravity'],
    });

    const state = room.getRoomState();
    expect(state.config.layoutVariant).toBe('mirror');
    expect(state.config.mutators).toEqual(['low_gravity', 'giant_hazards']);
  });

  it('runs a 10s map vote and locks the winning candidate into room config', () => {
    let now = 1000;
    const room = new RoomManager({ now: () => now });
    const host = createClient();
    const guest = createClient();
    room.receive(host.client, { type: 'join', name: 'Host', color: '#E63946', hatId: '', device: 'pc' });
    room.receive(guest.client, { type: 'join', name: 'Guest', color: '#2476D6', hatId: '', device: 'pc' });

    room.receive(host.client, { type: 'start_vote' });
    const vote = room.getRoomState().mapVote;
    expect(vote?.active).toBe(true);
    expect(vote?.candidates.length).toBe(3);

    const target = vote!.candidates[1]!;
    room.receive(host.client, { type: 'cast_vote', candidateId: target.id });
    room.receive(guest.client, { type: 'cast_vote', candidateId: target.id });

    now += 10_500;
    room.tick(now);

    const after = room.getRoomState();
    expect(after.mapVote?.active).toBe(false);
    expect(after.mapVote?.winnerId).toBe(target.id);
    expect(after.config.trackId).toBe(target.trackId);
    expect(after.config.layoutVariant).toBe(target.layoutVariant);
  });

  it('accepts hop input and includes hop fields in snapshots', () => {
    let now = 1000;
    const room = new RoomManager({ now: () => now, countdownMs: 500 });
    const host = createClient();
    room.receive(host.client, { type: 'join', name: 'Host', color: '#E63946', hatId: '', device: 'pc' });
    room.receive(host.client, { type: 'start_race' });
    now += 600;
    room.tick(now);

    room.receive(host.client, {
      type: 'input',
      data: { seq: 1, steer: 0, throttle: 1, brake: 0, boost: 0, hop: 1, itemUseSeq: 0 },
    });
    now += 120;
    room.tick(now);

    const snaps = host.messages.filter((m) => m.type === 'snapshot');
    const last = snaps[snaps.length - 1];
    expect(last && last.type === 'snapshot').toBe(true);
    if (last && last.type === 'snapshot') {
      expect(last.racers[0]!.hopCount).toBeGreaterThanOrEqual(1);
    }
  });
});
