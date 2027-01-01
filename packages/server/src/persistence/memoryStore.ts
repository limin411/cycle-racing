/**
 * Zero-DB in-memory PersistenceStore fallback so open-source LAN users get full
 * leaderboard, personal-best, match-history and optional claim flows out of the
 * box without running PostgreSQL.
 */
import { randomUUID } from 'node:crypto';
import type { EventConfig, GhostReplay } from '@cycle-racing/shared';

import {
  hashSecret,
  isValidHandle,
  isValidSecret,
  isValidUuid,
  normalizeHandle,
  verifySecret,
} from './auth.js';
import type {
  ClaimCredentialInput,
  ClaimResult,
  PersistenceStore,
  PlayerProfileSummary,
  RecentMatchSummary,
  RecordMatchInput,
  RecordMatchResult,
  RecordType,
  TrackLeaderboardEntry,
  UpsertProfileInput,
} from './types.js';

interface MemoryPlayer {
  profileId: string;
  displayName: string;
  preferredColor: string;
  preferredHatId: string;
  preferredVehicleId: string;
  claimHandle: string | null;
  secretHash: string | null;
  matchesPlayed: number;
  wins: number;
  cupsWon: number;
  createdAt: string;
  lastSeenAt: string;
}

interface MemoryRecord {
  trackId: string;
  recordType: RecordType;
  laps: number;
  profileId: string;
  playerName: string;
  vehicleId: string;
  timeMs: number;
  achievedAt: string;
}

const MAX_RECENT_MATCHES = 100;

export class MemoryStore implements PersistenceStore {
  readonly backend = 'memory' as const;
  private readonly players = new Map<string, MemoryPlayer>();
  private readonly handleToId = new Map<string, string>();
  private readonly records = new Map<string, MemoryRecord>();
  private readonly matches: RecentMatchSummary[] = [];
  private readonly ghosts = new Map<string, GhostReplay>();
  private eventConfig: EventConfig | null = null;

  async init(): Promise<void> {
    /* zero setup required */
  }

  async close(): Promise<void> {
    /* nothing to close */
  }

  private recordKey(trackId: string, recordType: RecordType, laps: number, profileId: string): string {
    return `${trackId}|${recordType}|${laps}|${profileId}`;
  }

  private toSummary(player: MemoryPlayer): PlayerProfileSummary {
    const bestLaps: Record<string, number> = {};
    for (const rec of this.records.values()) {
      if (rec.profileId !== player.profileId || rec.recordType !== 'best_lap') continue;
      const cur = bestLaps[rec.trackId];
      if (cur === undefined || rec.timeMs < cur) bestLaps[rec.trackId] = rec.timeMs;
    }
    return {
      profileId: player.profileId,
      displayName: player.displayName,
      preferredColor: player.preferredColor,
      preferredHatId: player.preferredHatId,
      preferredVehicleId: player.preferredVehicleId,
      claimHandle: player.claimHandle,
      matchesPlayed: player.matchesPlayed,
      wins: player.wins,
      cupsWon: player.cupsWon,
      bestLaps,
      createdAt: player.createdAt,
      lastSeenAt: player.lastSeenAt,
    };
  }

  async ensureProfile(input: UpsertProfileInput): Promise<PlayerProfileSummary> {
    const now = new Date().toISOString();
    const id = input.profileId && isValidUuid(input.profileId) ? input.profileId : randomUUID();
    const existing = this.players.get(id);
    if (existing) {
      existing.displayName = input.displayName.slice(0, 24) || existing.displayName;
      existing.preferredColor = input.preferredColor || existing.preferredColor;
      existing.preferredHatId = input.preferredHatId;
      existing.preferredVehicleId = input.preferredVehicleId || existing.preferredVehicleId;
      existing.lastSeenAt = now;
      return this.toSummary(existing);
    }
    const created: MemoryPlayer = {
      profileId: id,
      displayName: input.displayName.slice(0, 24) || 'Racer',
      preferredColor: input.preferredColor || '#E63946',
      preferredHatId: input.preferredHatId ?? '',
      preferredVehicleId: input.preferredVehicleId || 'road_bike',
      claimHandle: null,
      secretHash: null,
      matchesPlayed: 0,
      wins: 0,
      cupsWon: 0,
      createdAt: now,
      lastSeenAt: now,
    };
    this.players.set(id, created);
    return this.toSummary(created);
  }

  async updateProfile(
    profileId: string,
    patch: Partial<Omit<UpsertProfileInput, 'profileId'>>,
  ): Promise<PlayerProfileSummary | null> {
    const player = this.players.get(profileId);
    if (!player) return null;
    if (typeof patch.displayName === 'string' && patch.displayName.trim()) {
      player.displayName = patch.displayName.trim().slice(0, 24);
    }
    if (typeof patch.preferredColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(patch.preferredColor)) {
      player.preferredColor = patch.preferredColor;
    }
    if (typeof patch.preferredHatId === 'string') {
      player.preferredHatId = patch.preferredHatId.slice(0, 40);
    }
    if (typeof patch.preferredVehicleId === 'string' && patch.preferredVehicleId) {
      player.preferredVehicleId = patch.preferredVehicleId.slice(0, 40);
    }
    player.lastSeenAt = new Date().toISOString();
    return this.toSummary(player);
  }

  async getProfile(profileId: string): Promise<PlayerProfileSummary | null> {
    const player = this.players.get(profileId);
    return player ? this.toSummary(player) : null;
  }

  async setClaimCredential(input: ClaimCredentialInput): Promise<ClaimResult> {
    if (!isValidHandle(input.handle)) return { ok: false, code: 'invalid_handle' };
    if (!isValidSecret(input.secret)) return { ok: false, code: 'invalid_secret' };
    const player = this.players.get(input.profileId);
    if (!player) return { ok: false, code: 'profile_not_found' };
    const normalized = normalizeHandle(input.handle).toLowerCase();
    const owner = this.handleToId.get(normalized);
    if (owner && owner !== player.profileId) return { ok: false, code: 'handle_taken' };
    if (player.claimHandle) {
      this.handleToId.delete(player.claimHandle.toLowerCase());
    }
    player.claimHandle = normalizeHandle(input.handle);
    player.secretHash = hashSecret(input.secret);
    this.handleToId.set(normalized, player.profileId);
    return { ok: true, profile: this.toSummary(player) };
  }

  async loginWithClaim(handle: string, secret: string): Promise<ClaimResult> {
    if (!isValidHandle(handle) || !isValidSecret(secret)) {
      return { ok: false, code: 'invalid_credentials' };
    }
    const id = this.handleToId.get(normalizeHandle(handle).toLowerCase());
    if (!id) return { ok: false, code: 'invalid_credentials' };
    const player = this.players.get(id);
    if (!player || !player.secretHash || !verifySecret(secret, player.secretHash)) {
      return { ok: false, code: 'invalid_credentials' };
    }
    player.lastSeenAt = new Date().toISOString();
    return { ok: true, profile: this.toSummary(player) };
  }

  async recordMatch(input: RecordMatchInput): Promise<RecordMatchResult> {
    const matchId = randomUUID();
    const achievedAt = new Date(input.endedAtMs).toISOString();
    const personalBests: RecordMatchResult['personalBests'] = [];
    const trackRecords: RecordMatchResult['trackRecords'] = [];

    const checkAndStore = (
      profileId: string,
      playerName: string,
      vehicleId: string,
      recordType: RecordType,
      laps: number,
      timeMs: number,
    ) => {
      if (!(timeMs > 0) || !Number.isFinite(timeMs)) return;
      const scopeLaps = recordType === 'best_lap' ? 0 : laps;
      // Current overall best across everyone for this track + recordType + laps
      let currentBest = Number.POSITIVE_INFINITY;
      for (const rec of this.records.values()) {
        if (rec.trackId === input.trackId && rec.recordType === recordType && rec.laps === scopeLaps) {
          currentBest = Math.min(currentBest, rec.timeMs);
        }
      }
      const key = this.recordKey(input.trackId, recordType, scopeLaps, profileId);
      const existing = this.records.get(key);
      if (!existing || timeMs < existing.timeMs) {
        this.records.set(key, {
          trackId: input.trackId,
          recordType,
          laps: scopeLaps,
          profileId,
          playerName,
          vehicleId,
          timeMs,
          achievedAt,
        });
        personalBests.push({ profileId, recordType, timeMs });
        if (timeMs < currentBest) {
          trackRecords.push({ profileId, recordType, timeMs });
        }
      }
    };

    for (const p of input.participants) {
      if (p.isAi || !p.profileId) continue;
      const player = this.players.get(p.profileId);
      if (!player) continue;
      player.matchesPlayed += 1;
      if (p.rank === 1) player.wins += 1;
      if (input.cup?.finished) {
        const standing = input.cup.standings.find((s) => s.playerId === p.playerId);
        if (standing?.rank === 1) player.cupsWon += 1;
      }
      player.lastSeenAt = achievedAt;
      if (p.bestLapMs !== null && p.bestLapMs > 0) {
        checkAndStore(p.profileId, p.nameSnapshot, p.vehicleId, 'best_lap', input.laps, p.bestLapMs);
      }
      if (p.finishTimeMs !== null && p.finishTimeMs > 0) {
        checkAndStore(p.profileId, p.nameSnapshot, p.vehicleId, 'best_race', input.laps, p.finishTimeMs);
      }
    }

    const winner = input.participants.find((p) => p.rank === 1) ?? input.participants[0];
    this.matches.unshift({
      id: matchId,
      trackId: input.trackId,
      mode: input.mode,
      laps: input.laps,
      startedAt: new Date(input.startedAtMs).toISOString(),
      endedAt: achievedAt,
      winnerName: winner?.nameSnapshot ?? '',
      winnerVehicleId: winner?.vehicleId ?? '',
      participantCount: input.participants.length,
      rankings: input.participants.slice(0, 8).map((p) => ({
        name: p.nameSnapshot,
        color: p.color,
        vehicleId: p.vehicleId,
        rank: p.rank,
        finishTimeMs: p.finishTimeMs,
        bestLapMs: p.bestLapMs,
        isAi: p.isAi,
        pointsEarned: p.points,
      })),
    });
    if (this.matches.length > MAX_RECENT_MATCHES) {
      this.matches.length = MAX_RECENT_MATCHES;
    }

    return { matchId, personalBests, trackRecords };
  }

  async getTrackLeaderboard(options: {
    trackId: string;
    recordType: RecordType;
    laps?: number;
    limit?: number;
  }): Promise<TrackLeaderboardEntry[]> {
    const scopeLaps = options.recordType === 'best_lap' ? 0 : options.laps ?? 2;
    const limit = Math.min(50, Math.max(1, options.limit ?? 20));
    const list = [...this.records.values()]
      .filter(
        (rec) =>
          rec.trackId === options.trackId &&
          rec.recordType === options.recordType &&
          rec.laps === scopeLaps,
      )
      .sort((a, b) => a.timeMs - b.timeMs || a.achievedAt.localeCompare(b.achievedAt))
      .slice(0, limit);
    return list.map((rec, index) => ({
      rank: index + 1,
      trackId: rec.trackId,
      recordType: rec.recordType,
      laps: rec.laps,
      profileId: rec.profileId,
      playerName: rec.playerName,
      vehicleId: rec.vehicleId,
      timeMs: rec.timeMs,
      achievedAt: rec.achievedAt,
    }));
  }

  async getRecentMatches(limit = 20): Promise<RecentMatchSummary[]> {
    const capped = Math.min(50, Math.max(1, limit));
    return this.matches.slice(0, capped).map((m) => ({
      ...m,
      rankings: m.rankings.map((r) => ({ ...r })),
    }));
  }

  async saveGhostReplay(ghost: GhostReplay): Promise<boolean> {
    if (!ghost.trackId || ghost.frames.length < 2 || !Number.isFinite(ghost.lapTimeMs) || ghost.lapTimeMs <= 0) {
      return false;
    }
    const existing = this.ghosts.get(ghost.trackId);
    if (existing && existing.lapTimeMs <= ghost.lapTimeMs) return false;
    this.ghosts.set(ghost.trackId, {
      ...ghost,
      frames: ghost.frames.map((f) => ({ ...f })),
    });
    return true;
  }

  async getBestGhostReplay(trackId: string): Promise<GhostReplay | null> {
    const found = this.ghosts.get(trackId);
    if (!found) return null;
    return { ...found, frames: found.frames.map((f) => ({ ...f })) };
  }

  async getEventConfig(): Promise<EventConfig | null> {
    return this.eventConfig ? { ...this.eventConfig, disabledTracks: [...this.eventConfig.disabledTracks] } : null;
  }

  async saveEventConfig(config: EventConfig): Promise<EventConfig> {
    const saved: EventConfig = {
      ...config,
      disabledTracks: [...config.disabledTracks],
      updatedAt: new Date().toISOString(),
    };
    this.eventConfig = saved;
    return { ...saved, disabledTracks: [...saved.disabledTracks] };
  }

  async clearRecords(): Promise<void> {
    this.records.clear();
    this.matches.length = 0;
    this.ghosts.clear();
  }
}
