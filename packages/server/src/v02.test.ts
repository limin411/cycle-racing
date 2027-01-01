import { afterEach, describe, expect, it } from 'vitest';

import {
  DEFAULT_ROOM_CONFIG,
  EMOTE_COOLDOWN_MS,
  type S2CMessage,
} from '@cycle-racing/shared';

import { createServer } from './index.js';
import { getLanInfo, parseLanConfig } from './http/lan.js';
import {
  createPersistenceStore,
  hashSecret,
  MemoryStore,
  SlidingWindowRateLimiter,
  verifySecret,
} from './persistence/index.js';
import { RoomManager, type RoomClient } from './room/RoomManager.js';

function makeClient() {
  const messages: S2CMessage[] = [];
  let closedCode: number | undefined;
  const client: RoomClient = {
    send: (m) => messages.push(m),
    close: (code) => {
      closedCode = code;
    },
  };
  return {
    client,
    messages,
    get closedCode() {
      return closedCode;
    },
    events: (kind: string) =>
      messages.filter((m): m is Extract<S2CMessage, { type: 'event' }> => m.type === 'event' && m.kind === kind),
    last: <T extends S2CMessage['type']>(type: T) =>
      [...messages].reverse().find((m): m is Extract<S2CMessage, { type: T }> => m.type === type),
  };
}

describe('v0.2 persistence, auth & PUBLIC_URL', () => {
  it('hashes and verifies claim secrets with salted scrypt', () => {
    const hashA = hashSecret('party-pass-1');
    const hashB = hashSecret('party-pass-1');
    expect(hashA).not.toBe(hashB);
    expect(verifySecret('party-pass-1', hashA)).toBe(true);
    expect(verifySecret('wrong-pass', hashA)).toBe(false);
    expect(verifySecret('party-pass-1', 'bad-format')).toBe(false);
  });

  it('enforces sliding-window rate limits', () => {
    const limiter = new SlidingWindowRateLimiter(2, 1000);
    expect(limiter.allow('ip1', 100)).toBe(true);
    expect(limiter.allow('ip1', 200)).toBe(true);
    expect(limiter.allow('ip1', 300)).toBe(false);
    expect(limiter.allow('ip1', 1200)).toBe(true);
  });

  it('supports profile upsert, claim binding, cross-device login & track leaderboards in MemoryStore', async () => {
    const store = new MemoryStore();
    await store.init();
    const p1 = await store.ensureProfile({
      displayName: 'Alice',
      preferredColor: '#E63946',
      preferredHatId: 'hat_crown',
      preferredVehicleId: 'road_bike',
    });
    expect((await store.setClaimCredential({ profileId: p1.profileId, handle: 'alice_01', secret: 'secret123' })).ok).toBe(true);
    const dup = await store.setClaimCredential({ profileId: '00000000-0000-0000-0000-000000000001', handle: 'alice_01', secret: 'secret123' });
    expect(dup.ok).toBe(false);
    const login = await store.loginWithClaim('ALICE_01', 'secret123');
    expect(login.ok).toBe(true);
    expect(login.profile?.profileId).toBe(p1.profileId);
    expect((await store.loginWithClaim('alice_01', 'badpass')).ok).toBe(false);

    const rec = await store.recordMatch({
      trackId: 'sunny_seaside',
      mode: 'single',
      laps: 2,
      config: { ...DEFAULT_ROOM_CONFIG },
      startedAtMs: 1000,
      endedAtMs: 121000,
      awards: [],
      participants: [
        {
          playerId: 'p1',
          profileId: p1.profileId,
          isAi: false,
          nameSnapshot: 'Alice',
          color: '#E63946',
          vehicleId: 'road_bike',
          hatId: 'hat_crown',
          rank: 1,
          finishTimeMs: 120000,
          bestLapMs: 58000,
          points: 15,
          maxSpeedKmh: 72,
          airTimeSec: 1.5,
          airTrickCount: 2,
        },
      ],
    });
    expect(rec.personalBests.length).toBe(2);
    expect(rec.trackRecords.length).toBe(2);
    const board = await store.getTrackLeaderboard({ trackId: 'sunny_seaside', recordType: 'best_lap' });
    expect(board[0]?.playerName).toBe('Alice');
    expect(board[0]?.timeMs).toBe(58000);
    const matches = await store.getRecentMatches(5);
    expect(matches.length).toBe(1);
    const updated = await store.getProfile(p1.profileId);
    expect(updated?.wins).toBe(1);
    expect(updated?.matchesPlayed).toBe(1);
  });

  it('falls back to MemoryStore when DATABASE_URL is absent or unreachable', async () => {
    const empty = await createPersistenceStore({ databaseUrl: '' });
    expect(empty.backend).toBe('memory');
    const fallback = await createPersistenceStore({
      databaseUrl: 'postgresql://nobody:nope@127.0.0.1:1/nonexistent',
      dbRequired: false,
    });
    expect(fallback.backend).toBe('memory');
  });

  it('supports PUBLIC_URL override in parseLanConfig and getLanInfo', async () => {
    const cfg = parseLanConfig(['--public-url=http://192.168.8.190:30380/'], {});
    expect(cfg.publicUrl).toBe('http://192.168.8.190:30380');
    const info = await getLanInfo({ port: 3000, publicUrl: 'http://race.lan:30380' });
    expect(info.lanUrl).toBe('http://race.lan:30380');
  });
});

describe('v0.2 RoomManager features', () => {
  it('supports live lobby profile edits, kick, countdown cancel, emote cooldown & cheer', () => {
    let now = 10000;
    const room = new RoomManager({ now: () => now, countdownMs: 3000 });
    const host = makeClient();
    const guest = makeClient();
    room.receive(host.client, { type: 'join', name: 'Host', color: '#E63946', hatId: 'hat_crown', device: 'pc' });
    room.receive(guest.client, { type: 'join', name: 'Guest', color: '#2476D6', hatId: 'hat_cap', device: 'mobile' });

    // Live profile edit
    room.receive(guest.client, { type: 'update_profile', name: 'TurboGuest', color: '#40D6A0', hatId: 'hat_bunny' });
    const updatedGuest = room.getRoomState().players.find((p) => p.name === 'TurboGuest');
    expect(updatedGuest?.color).toBe('#40D6A0');
    expect(updatedGuest?.hatId).toBe('hat_bunny');

    // Emote cooldown
    room.receive(host.client, { type: 'emote', emoteId: 'fire', bell: true });
    room.receive(host.client, { type: 'emote', emoteId: 'laugh', bell: false });
    expect(guest.events('emote').length).toBe(1);
    now += EMOTE_COOLDOWN_MS + 10;
    room.receive(host.client, { type: 'emote', emoteId: 'laugh', bell: false });
    expect(guest.events('emote').length).toBe(2);

    // Cheer
    room.receive(guest.client, { type: 'cheer', targetPlayerId: 'p1' });
    expect(host.events('cheer').length).toBe(1);

    // Cancel countdown (guest must be ready when multiple players are in the lobby)
    room.receive(guest.client, { type: 'ready', ready: true });
    room.receive(host.client, { type: 'start_race' });
    expect(room.getPhase()).toBe('countdown');
    room.receive(host.client, { type: 'cancel_countdown' });
    expect(room.getPhase()).toBe('lobby');
    expect(host.events('countdown_cancelled').length).toBe(1);

    // Host kick
    room.receive(host.client, { type: 'host_kick', targetPlayerId: updatedGuest!.id });
    expect(guest.closedCode).toBe(4001);
    expect(room.getRoomState().players.some((p) => p.id === updatedGuest!.id)).toBe(false);
    room.dispose();
  });

  it('runs a 2-round Grand Prix cup with cumulative points and final cup_complete event', () => {
    let now = 10000;
    const room = new RoomManager({ now: () => now, countdownMs: 100 });
    const host = makeClient();
    room.receive(host.client, { type: 'join', name: 'Host', color: '#E63946', hatId: 'hat_crown', device: 'pc' });
    room.receive(host.client, {
      type: 'room_config',
      trackId: 'sunny_seaside',
      laps: 1,
      itemsEnabled: true,
      fillToRacers: 4,
      rubberBand: true,
      aiDifficulty: 'easy',
      vehicleStatsEnabled: true,
      mode: 'grand_prix',
      gpTracks: ['sunny_seaside', 'neon_city'],
    });
    room.receive(host.client, { type: 'start_race' });
    now += 200;
    room.tick(now);
    expect(room.getPhase()).toBe('racing');
    // Force finish round 1 directly via racer states
    const racers1 = room.getRacers();
    racers1[0]!.finished = true;
    racers1[0]!.finishTimeMs = 45000;
    racers1.slice(1).forEach((r, idx) => {
      r.finished = true;
      r.finishTimeMs = 46000 + idx * 1000;
    });
    now += 100;
    room.tick(now);
    expect(room.getPhase()).toBe('results');
    const res1 = host.last('race_result');
    expect(res1?.cup?.roundIndex).toBe(0);
    expect(res1?.cup?.finished).toBe(false);
    expect(res1?.rankings[0]?.pointsEarned).toBe(15);

    // Round 2 advances to neon_city
    room.receive(host.client, { type: 'rematch' });
    expect(room.getRoomState().activeTrackId).toBe('neon_city');
    now += 200;
    room.tick(now);
    const racers2 = room.getRacers();
    racers2.forEach((r, idx) => {
      r.finished = true;
      r.finishTimeMs = 50000 + idx * 500;
    });
    now += 100;
    room.tick(now);
    const res2 = host.last('race_result');
    expect(res2?.cup?.finished).toBe(true);
    expect(host.events('cup_complete').length).toBe(1);
    room.dispose();
  });
});

describe('v0.2 HTTP records & claim APIs', () => {
  const closers: Array<() => Promise<void>> = [];
  afterEach(async () => {
    while (closers.length) await closers.pop()!();
  });

  it('serves /health db status, /api/leaderboards, /api/matches and profile claim/login', async () => {
    const srv = await createServer({ port: 0, host: '127.0.0.1' });
    closers.push(() => srv.close());

    const health = await fetch(`${srv.url}/health`).then((r) => r.json() as Promise<{ ok: boolean; db: string }>);
    expect(health.ok).toBe(true);
    expect(health.db).toBe('memory');

    const profile = await srv.persistence.ensureProfile({
      displayName: 'Speedy',
      preferredColor: '#E63946',
      preferredHatId: 'hat_crown',
      preferredVehicleId: 'road_bike',
    });

    const claimRes = await fetch(`${srv.url}/api/profile/claim`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ profileId: profile.profileId, handle: 'speedy99', secret: 'my-secret-pw' }),
    });
    expect(claimRes.status).toBe(200);

    const loginRes = await fetch(`${srv.url}/api/profile/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ handle: 'speedy99', secret: 'my-secret-pw' }),
    });
    expect(loginRes.status).toBe(200);
    const loginJson = (await loginRes.json()) as { profile: { profileId: string } };
    expect(loginJson.profile.profileId).toBe(profile.profileId);

    const lbRes = await fetch(`${srv.url}/api/leaderboards/sunny_seaside?type=best_lap`).then(
      (r) => r.json() as Promise<{ entries: unknown[]; backend: string }>,
    );
    expect(lbRes.backend).toBe('memory');
    expect(Array.isArray(lbRes.entries)).toBe(true);

    const matchesRes = await fetch(`${srv.url}/api/matches`).then(
      (r) => r.json() as Promise<{ matches: unknown[] }>,
    );
    expect(Array.isArray(matchesRes.matches)).toBe(true);
  });
});
