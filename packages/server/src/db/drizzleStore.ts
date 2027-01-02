/**
 * Drizzle ORM v2 repository for Cycle Racing v2.0.
 * Provides idempotent DDL bootstrap, v2 ghost replay storage (3D pos+quat),
 * leaderboards, matches, event config, and anonymous profile/claim persistence.
 */
import { randomUUID } from 'node:crypto';
import type { EventConfig } from '@cycle-racing/shared';
import { and, asc, desc, eq, sql } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';

import {
  hashSecret,
  isValidHandle,
  isValidSecret,
  isValidUuid,
  normalizeHandle,
  verifySecret,
} from '../persistence/auth.js';
import type {
  PlayerProfileSummary,
  RecentMatchSummary,
  RecordMatchInput,
  RecordMatchResult,
  RecordType,
  TrackLeaderboardEntry,
  UpsertProfileInput,
} from '../persistence/types.js';
import type { GhostReplayV2 } from './schema.js';
import * as schema from './schema.js';

const V2_BOOTSTRAP_SQL = `
CREATE TABLE IF NOT EXISTS players (
  id UUID PRIMARY KEY,
  display_name VARCHAR(24) NOT NULL,
  preferred_color VARCHAR(7) NOT NULL DEFAULT '#E63946',
  preferred_hat_id VARCHAR(40) NOT NULL DEFAULT 'hat_crown',
  preferred_vehicle_id VARCHAR(40) NOT NULL DEFAULT 'road_bike',
  matches_played INTEGER NOT NULL DEFAULT 0,
  wins INTEGER NOT NULL DEFAULT 0,
  cups_won INTEGER NOT NULL DEFAULT 0,
  unlocked_hats JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS player_credentials (
  player_id UUID PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,
  claim_handle VARCHAR(24) NOT NULL,
  claim_handle_lower VARCHAR(24) NOT NULL UNIQUE,
  secret_hash TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS cups (
  id UUID PRIMARY KEY,
  mode VARCHAR(24) NOT NULL,
  track_ids JSONB NOT NULL,
  config JSONB NOT NULL,
  status VARCHAR(16) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  finished_at TIMESTAMPTZ
);
CREATE TABLE IF NOT EXISTS cup_standings (
  cup_id UUID NOT NULL REFERENCES cups(id) ON DELETE CASCADE,
  player_id UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  total_points INTEGER NOT NULL,
  wins INTEGER NOT NULL DEFAULT 0,
  final_rank INTEGER NOT NULL,
  PRIMARY KEY (cup_id, player_id)
);
CREATE TABLE IF NOT EXISTS matches (
  id UUID PRIMARY KEY,
  cup_id UUID REFERENCES cups(id) ON DELETE SET NULL,
  track_id VARCHAR(48) NOT NULL,
  mode VARCHAR(24) NOT NULL,
  laps INTEGER NOT NULL,
  config JSONB NOT NULL,
  awards JSONB NOT NULL DEFAULT '[]'::jsonb,
  started_at TIMESTAMPTZ NOT NULL,
  ended_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_matches_ended_at ON matches (ended_at DESC);
CREATE TABLE IF NOT EXISTS match_participants (
  id BIGSERIAL PRIMARY KEY,
  match_id UUID NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  player_id UUID REFERENCES players(id) ON DELETE SET NULL,
  is_ai BOOLEAN NOT NULL DEFAULT FALSE,
  team VARCHAR(16),
  name_snapshot VARCHAR(24) NOT NULL,
  color VARCHAR(7) NOT NULL,
  vehicle_id VARCHAR(40) NOT NULL,
  hat_id VARCHAR(40) NOT NULL DEFAULT '',
  rank INTEGER NOT NULL,
  finish_time_ms INTEGER,
  best_lap_ms INTEGER,
  points INTEGER NOT NULL DEFAULT 0,
  stats JSONB NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS idx_match_participants_match_id ON match_participants (match_id);
CREATE TABLE IF NOT EXISTS track_records (
  track_id VARCHAR(48) NOT NULL,
  record_type VARCHAR(16) NOT NULL,
  laps INTEGER NOT NULL,
  player_id UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  player_name VARCHAR(24) NOT NULL,
  vehicle_id VARCHAR(40) NOT NULL,
  time_ms INTEGER NOT NULL,
  match_id UUID REFERENCES matches(id) ON DELETE SET NULL,
  achieved_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (track_id, record_type, laps, player_id)
);
CREATE INDEX IF NOT EXISTS idx_track_records_rank ON track_records (track_id, record_type, laps, time_ms ASC);
CREATE TABLE IF NOT EXISTS event_configs (
  key VARCHAR(48) PRIMARY KEY,
  title VARCHAR(80) NOT NULL,
  subtitle VARCHAR(160) NOT NULL DEFAULT '',
  announcement VARCHAR(240) NOT NULL DEFAULT '',
  theme_tokens JSONB NOT NULL DEFAULT '{}'::jsonb,
  unlock_all_cosmetics BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS ghost_replays_v2 (
  track_id VARCHAR(48) PRIMARY KEY,
  player_name VARCHAR(24) NOT NULL,
  vehicle_id VARCHAR(40) NOT NULL,
  lap_time_ms INTEGER NOT NULL,
  sample_hz INTEGER NOT NULL DEFAULT 20,
  frames_json JSONB NOT NULL,
  achieved_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
`;

export interface V2DataStore {
  readonly backend: 'memory' | 'postgres';
  init(): Promise<void>;
  close(): Promise<void>;
  getEventConfig(): Promise<EventConfig>;
  saveEventConfig(patch: Partial<EventConfig>): Promise<EventConfig>;
  getGhostV2(trackId: string): Promise<GhostReplayV2 | null>;
  saveGhostV2IfFaster(ghost: GhostReplayV2): Promise<boolean>;
  getLeaderboard(
    trackId: string,
    recordType: RecordType,
    laps?: number,
    limit?: number,
  ): Promise<TrackLeaderboardEntry[]>;
  getRecentMatches(limit?: number): Promise<RecentMatchSummary[]>;
  clearTrackRecords(trackId?: string): Promise<number>;
  recordMatch(input: RecordMatchInput): Promise<RecordMatchResult>;
  upsertProfile(input: UpsertProfileInput): Promise<PlayerProfileSummary>;
  getProfile(profileId: string): Promise<PlayerProfileSummary | null>;
  setClaimCredential(
    profileId: string,
    handle: string,
    secret: string,
  ): Promise<{ ok: boolean; code?: string; profile?: PlayerProfileSummary }>;
  claimProfile(
    handle: string,
    secret: string,
  ): Promise<{ ok: boolean; code?: string; profile?: PlayerProfileSummary }>;
}

const DEFAULT_EVENT_CONFIG: EventConfig = {
  title: process.env.EVENT_TITLE?.trim() || 'Cycle Racing v2',
  subtitle: process.env.EVENT_SUBTITLE?.trim() || 'Rapier 3D • Colyseus Party Edition',
  announcement: process.env.EVENT_ANNOUNCEMENT?.trim() || 'Scan QR to join!',
  accentColor: '#ff6b4a',
  disabledTracks: [],
  defaultMode: 'single',
  unlockAllCosmetics: true,
  updatedAt: new Date(0).toISOString(),
};

export class MemoryV2Store implements V2DataStore {
  readonly backend = 'memory' as const;
  private eventConfig: EventConfig = { ...DEFAULT_EVENT_CONFIG };
  private readonly ghosts = new Map<string, GhostReplayV2>();
  private readonly matches: RecentMatchSummary[] = [];
  private readonly records: TrackLeaderboardEntry[] = [];
  private readonly profiles = new Map<string, PlayerProfileSummary>();
  private readonly creds = new Map<string, { profileId: string; handle: string; secretHash: string }>();

  async init(): Promise<void> {}
  async close(): Promise<void> {}

  async getEventConfig(): Promise<EventConfig> {
    return { ...this.eventConfig };
  }

  async saveEventConfig(patch: Partial<EventConfig>): Promise<EventConfig> {
    this.eventConfig = {
      ...this.eventConfig,
      ...(patch.title ? { title: patch.title } : {}),
      ...(patch.subtitle !== undefined ? { subtitle: patch.subtitle } : {}),
      ...(patch.announcement !== undefined ? { announcement: patch.announcement } : {}),
      ...(patch.accentColor ? { accentColor: patch.accentColor } : {}),
      ...(patch.disabledTracks ? { disabledTracks: [...patch.disabledTracks] } : {}),
      ...(patch.defaultMode ? { defaultMode: patch.defaultMode } : {}),
      ...(typeof patch.unlockAllCosmetics === 'boolean'
        ? { unlockAllCosmetics: patch.unlockAllCosmetics }
        : {}),
      updatedAt: new Date().toISOString(),
    };
    return { ...this.eventConfig };
  }

  async getGhostV2(trackId: string): Promise<GhostReplayV2 | null> {
    return this.ghosts.get(trackId) ?? null;
  }

  async saveGhostV2IfFaster(ghost: GhostReplayV2): Promise<boolean> {
    const prev = this.ghosts.get(ghost.trackId);
    if (prev && prev.lapTimeMs <= ghost.lapTimeMs) return false;
    this.ghosts.set(ghost.trackId, ghost);
    return true;
  }

  async getLeaderboard(
    trackId: string,
    recordType: RecordType,
    laps = 2,
    limit = 20,
  ): Promise<TrackLeaderboardEntry[]> {
    return this.records
      .filter((r) => r.trackId === trackId && r.recordType === recordType && r.laps === laps)
      .sort((a, b) => a.timeMs - b.timeMs)
      .slice(0, limit)
      .map((r, i) => ({ ...r, rank: i + 1 }));
  }

  async getRecentMatches(limit = 20): Promise<RecentMatchSummary[]> {
    return this.matches.slice(0, limit);
  }

  async clearTrackRecords(trackId?: string): Promise<number> {
    const before = this.records.length;
    if (!trackId) {
      this.records.length = 0;
      this.ghosts.clear();
      return before;
    }
    for (let i = this.records.length - 1; i >= 0; i -= 1) {
      if (this.records[i].trackId === trackId) this.records.splice(i, 1);
    }
    this.ghosts.delete(trackId);
    return before - this.records.length;
  }

  async recordMatch(input: RecordMatchInput): Promise<RecordMatchResult> {
    const matchId = randomUUID();
    const sorted = [...input.participants].sort((a, b) => a.rank - b.rank);
    const winner = sorted[0];
    this.matches.unshift({
      id: matchId,
      trackId: input.trackId,
      mode: input.mode,
      laps: input.laps,
      startedAt: new Date(input.startedAtMs).toISOString(),
      endedAt: new Date(input.endedAtMs).toISOString(),
      winnerName: winner?.nameSnapshot ?? '—',
      winnerVehicleId: winner?.vehicleId ?? 'road_bike',
      participantCount: sorted.length,
      rankings: sorted.map((p) => ({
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
    if (this.matches.length > 60) this.matches.length = 60;

    const personalBests: RecordMatchResult['personalBests'] = [];
    const trackRecords: RecordMatchResult['trackRecords'] = [];
    for (const p of sorted) {
      if (p.isAi || !p.profileId) continue;
      const prof = this.profiles.get(p.profileId);
      if (prof) {
        prof.matchesPlayed += 1;
        if (p.rank === 1) prof.wins += 1;
        prof.lastSeenAt = new Date().toISOString();
      }
      for (const [rt, tm] of [
        ['best_lap', p.bestLapMs],
        ['best_race', p.finishTimeMs],
      ] as const) {
        if (!tm || tm <= 0) continue;
        const existing = this.records.find(
          (r) =>
            r.trackId === input.trackId &&
            r.recordType === rt &&
            r.laps === input.laps &&
            r.profileId === p.profileId,
        );
        const top = this.records
          .filter((r) => r.trackId === input.trackId && r.recordType === rt && r.laps === input.laps)
          .sort((a, b) => a.timeMs - b.timeMs)[0];
        if (!existing || tm < existing.timeMs) {
          if (existing) {
            existing.timeMs = tm;
            existing.playerName = p.nameSnapshot;
            existing.vehicleId = p.vehicleId;
            existing.achievedAt = new Date().toISOString();
          } else {
            this.records.push({
              rank: 0,
              trackId: input.trackId,
              recordType: rt,
              laps: input.laps,
              profileId: p.profileId,
              playerName: p.nameSnapshot,
              vehicleId: p.vehicleId,
              timeMs: tm,
              achievedAt: new Date().toISOString(),
            });
          }
          personalBests.push({ profileId: p.profileId, recordType: rt, timeMs: tm });
          if (!top || tm < top.timeMs) {
            trackRecords.push({ profileId: p.profileId, recordType: rt, timeMs: tm });
          }
        }
      }
    }
    return { matchId, personalBests, trackRecords };
  }

  async upsertProfile(input: UpsertProfileInput): Promise<PlayerProfileSummary> {
    const id = input.profileId && isValidUuid(input.profileId) ? input.profileId : randomUUID();
    const now = new Date().toISOString();
    const existing = this.profiles.get(id);
    if (existing) {
      existing.displayName = input.displayName;
      existing.preferredColor = input.preferredColor;
      existing.preferredHatId = input.preferredHatId;
      existing.preferredVehicleId = input.preferredVehicleId;
      existing.lastSeenAt = now;
      return { ...existing };
    }
    const created: PlayerProfileSummary = {
      profileId: id,
      displayName: input.displayName,
      preferredColor: input.preferredColor,
      preferredHatId: input.preferredHatId,
      preferredVehicleId: input.preferredVehicleId,
      claimHandle: null,
      matchesPlayed: 0,
      wins: 0,
      cupsWon: 0,
      bestLaps: {},
      createdAt: now,
      lastSeenAt: now,
    };
    this.profiles.set(id, created);
    return { ...created };
  }

  async getProfile(profileId: string): Promise<PlayerProfileSummary | null> {
    const p = this.profiles.get(profileId);
    return p ? { ...p } : null;
  }

  async setClaimCredential(profileId: string, handle: string, secret: string) {
    if (!isValidHandle(handle)) return { ok: false, code: 'invalid_handle' };
    if (!isValidSecret(secret)) return { ok: false, code: 'invalid_secret' };
    const prof = this.profiles.get(profileId);
    if (!prof) return { ok: false, code: 'profile_not_found' };
    const lower = normalizeHandle(handle);
    const holder = this.creds.get(lower);
    if (holder && holder.profileId !== profileId) return { ok: false, code: 'handle_taken' };
    const secretHash = await hashSecret(secret);
    this.creds.set(lower, { profileId, handle, secretHash });
    prof.claimHandle = handle;
    return { ok: true, profile: { ...prof } };
  }

  async claimProfile(handle: string, secret: string) {
    const entry = this.creds.get(normalizeHandle(handle));
    if (!entry) return { ok: false, code: 'invalid_credentials' };
    const ok = await verifySecret(secret, entry.secretHash);
    if (!ok) return { ok: false, code: 'invalid_credentials' };
    const prof = this.profiles.get(entry.profileId);
    return prof ? { ok: true, profile: { ...prof } } : { ok: false, code: 'profile_not_found' };
  }
}

export class DrizzlePostgresStore implements V2DataStore {
  readonly backend = 'postgres' as const;
  private readonly pool: Pool;
  private readonly db: NodePgDatabase<typeof schema>;

  constructor(connectionString: string) {
    this.pool = new Pool({ connectionString, max: 6, idleTimeoutMillis: 30_000 });
    this.db = drizzle(this.pool, { schema });
  }

  async init(): Promise<void> {
    await this.pool.query(V2_BOOTSTRAP_SQL);
  }

  async close(): Promise<void> {
    await this.pool.end();
  }

  async getEventConfig(): Promise<EventConfig> {
    const rows = await this.db
      .select()
      .from(schema.eventConfigsV2)
      .where(eq(schema.eventConfigsV2.key, 'default'))
      .limit(1);
    const row = rows[0];
    if (!row) return { ...DEFAULT_EVENT_CONFIG };
    return {
      title: row.title,
      subtitle: row.subtitle,
      announcement: row.announcement,
      accentColor: row.themeTokens?.accentColor || DEFAULT_EVENT_CONFIG.accentColor,
      disabledTracks: (row.themeTokens?.disabledTracks ?? '').split(',').filter(Boolean),
      defaultMode: (row.themeTokens?.defaultMode || 'single') as EventConfig['defaultMode'],
      unlockAllCosmetics: row.unlockAllCosmetics,
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  async saveEventConfig(patch: Partial<EventConfig>): Promise<EventConfig> {
    const current = await this.getEventConfig();
    const next: EventConfig = {
      title: patch.title ?? current.title,
      subtitle: patch.subtitle ?? current.subtitle,
      announcement: patch.announcement ?? current.announcement,
      accentColor: patch.accentColor ?? current.accentColor,
      disabledTracks: patch.disabledTracks ?? current.disabledTracks,
      defaultMode: patch.defaultMode ?? current.defaultMode,
      unlockAllCosmetics: patch.unlockAllCosmetics ?? current.unlockAllCosmetics,
      updatedAt: new Date().toISOString(),
    };
    const tokens: Record<string, string> = {
      accentColor: next.accentColor,
      disabledTracks: next.disabledTracks.join(','),
      defaultMode: next.defaultMode,
    };
    await this.db
      .insert(schema.eventConfigsV2)
      .values({
        key: 'default',
        title: next.title,
        subtitle: next.subtitle,
        announcement: next.announcement,
        themeTokens: tokens,
        unlockAllCosmetics: next.unlockAllCosmetics,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: schema.eventConfigsV2.key,
        set: {
          title: next.title,
          subtitle: next.subtitle,
          announcement: next.announcement,
          themeTokens: tokens,
          unlockAllCosmetics: next.unlockAllCosmetics,
          updatedAt: new Date(),
        },
      });
    return next;
  }

  async getGhostV2(trackId: string): Promise<GhostReplayV2 | null> {
    const rows = await this.db
      .select()
      .from(schema.ghostReplaysV2)
      .where(eq(schema.ghostReplaysV2.trackId, trackId))
      .limit(1);
    const row = rows[0];
    if (!row) return null;
    return {
      trackId: row.trackId,
      playerName: row.playerName,
      vehicleId: row.vehicleId,
      lapTimeMs: row.lapTimeMs,
      sampleHz: row.sampleHz,
      frames: row.framesJson,
      achievedAt: row.achievedAt.toISOString(),
    };
  }

  async saveGhostV2IfFaster(ghost: GhostReplayV2): Promise<boolean> {
    const existing = await this.getGhostV2(ghost.trackId);
    if (existing && existing.lapTimeMs <= ghost.lapTimeMs) return false;
    await this.db
      .insert(schema.ghostReplaysV2)
      .values({
        trackId: ghost.trackId,
        playerName: ghost.playerName,
        vehicleId: ghost.vehicleId,
        lapTimeMs: ghost.lapTimeMs,
        sampleHz: ghost.sampleHz,
        framesJson: ghost.frames,
        achievedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: schema.ghostReplaysV2.trackId,
        set: {
          playerName: ghost.playerName,
          vehicleId: ghost.vehicleId,
          lapTimeMs: ghost.lapTimeMs,
          sampleHz: ghost.sampleHz,
          framesJson: ghost.frames,
          achievedAt: new Date(),
        },
      });
    return true;
  }

  async getLeaderboard(
    trackId: string,
    recordType: RecordType,
    laps = 2,
    limit = 20,
  ): Promise<TrackLeaderboardEntry[]> {
    const rows = await this.db
      .select()
      .from(schema.trackRecordsV2)
      .where(
        and(
          eq(schema.trackRecordsV2.trackId, trackId),
          eq(schema.trackRecordsV2.recordType, recordType),
          eq(schema.trackRecordsV2.laps, laps),
        ),
      )
      .orderBy(asc(schema.trackRecordsV2.timeMs))
      .limit(limit);
    return rows.map((r, i) => ({
      rank: i + 1,
      trackId: r.trackId,
      recordType: r.recordType as RecordType,
      laps: r.laps,
      profileId: r.playerId,
      playerName: r.playerName,
      vehicleId: r.vehicleId,
      timeMs: r.timeMs,
      achievedAt: r.achievedAt.toISOString(),
    }));
  }

  async getRecentMatches(limit = 20): Promise<RecentMatchSummary[]> {
    const matchRows = await this.db
      .select()
      .from(schema.matchesV2)
      .orderBy(desc(schema.matchesV2.endedAt))
      .limit(limit);
    const out: RecentMatchSummary[] = [];
    for (const m of matchRows) {
      const parts = await this.db
        .select()
        .from(schema.matchParticipantsV2)
        .where(eq(schema.matchParticipantsV2.matchId, m.id))
        .orderBy(asc(schema.matchParticipantsV2.rank));
      const winner = parts[0];
      out.push({
        id: m.id,
        trackId: m.trackId,
        mode: m.mode as RecentMatchSummary['mode'],
        laps: m.laps,
        startedAt: m.startedAt.toISOString(),
        endedAt: m.endedAt.toISOString(),
        winnerName: winner?.nameSnapshot ?? '—',
        winnerVehicleId: winner?.vehicleId ?? 'road_bike',
        participantCount: parts.length,
        rankings: parts.map((p) => ({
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
    }
    return out;
  }

  async clearTrackRecords(trackId?: string): Promise<number> {
    if (!trackId) {
      const res = await this.db
        .delete(schema.trackRecordsV2)
        .returning({ id: schema.trackRecordsV2.trackId });
      await this.db.delete(schema.ghostReplaysV2);
      return res.length;
    }
    const res = await this.db
      .delete(schema.trackRecordsV2)
      .where(eq(schema.trackRecordsV2.trackId, trackId))
      .returning({ id: schema.trackRecordsV2.trackId });
    await this.db.delete(schema.ghostReplaysV2).where(eq(schema.ghostReplaysV2.trackId, trackId));
    return res.length;
  }

  async recordMatch(input: RecordMatchInput): Promise<RecordMatchResult> {
    const matchId = randomUUID();
    await this.db.insert(schema.matchesV2).values({
      id: matchId,
      trackId: input.trackId,
      mode: input.mode,
      laps: input.laps,
      config: input.config as unknown as Record<string, unknown>,
      awards: input.awards,
      startedAt: new Date(input.startedAtMs),
      endedAt: new Date(input.endedAtMs),
    });
    const sorted = [...input.participants].sort((a, b) => a.rank - b.rank);
    if (sorted.length > 0) {
      await this.db.insert(schema.matchParticipantsV2).values(
        sorted.map((p) => ({
          matchId,
          playerId: !p.isAi && p.profileId && isValidUuid(p.profileId) ? p.profileId : null,
          isAi: p.isAi,
          nameSnapshot: p.nameSnapshot,
          color: p.color,
          vehicleId: p.vehicleId,
          hatId: p.hatId,
          rank: p.rank,
          finishTimeMs: p.finishTimeMs,
          bestLapMs: p.bestLapMs,
          points: p.points,
          stats: { maxSpeedKmh: p.maxSpeedKmh, airTimeSec: p.airTimeSec, airTrickCount: p.airTrickCount },
        })),
      );
    }
    const personalBests: RecordMatchResult['personalBests'] = [];
    const trackRecords: RecordMatchResult['trackRecords'] = [];
    for (const p of sorted) {
      if (p.isAi || !p.profileId || !isValidUuid(p.profileId)) continue;
      await this.db
        .update(schema.playersV2)
        .set({
          matchesPlayed: sql`${schema.playersV2.matchesPlayed} + 1`,
          wins: sql`${schema.playersV2.wins} + ${p.rank === 1 ? 1 : 0}`,
          lastSeenAt: new Date(),
        })
        .where(eq(schema.playersV2.id, p.profileId));
      for (const [rt, tm] of [
        ['best_lap', p.bestLapMs],
        ['best_race', p.finishTimeMs],
      ] as const) {
        if (!tm || tm <= 0) continue;
        const prevRows = await this.db
          .select()
          .from(schema.trackRecordsV2)
          .where(
            and(
              eq(schema.trackRecordsV2.trackId, input.trackId),
              eq(schema.trackRecordsV2.recordType, rt),
              eq(schema.trackRecordsV2.laps, input.laps),
              eq(schema.trackRecordsV2.playerId, p.profileId),
            ),
          )
          .limit(1);
        if (!prevRows[0] || tm < prevRows[0].timeMs) {
          const bestRows = await this.getLeaderboard(input.trackId, rt, input.laps, 1);
          await this.db
            .insert(schema.trackRecordsV2)
            .values({
              trackId: input.trackId,
              recordType: rt,
              laps: input.laps,
              playerId: p.profileId,
              playerName: p.nameSnapshot,
              vehicleId: p.vehicleId,
              timeMs: tm,
              matchId,
              achievedAt: new Date(),
            })
            .onConflictDoUpdate({
              target: [
                schema.trackRecordsV2.trackId,
                schema.trackRecordsV2.recordType,
                schema.trackRecordsV2.laps,
                schema.trackRecordsV2.playerId,
              ],
              set: {
                playerName: p.nameSnapshot,
                vehicleId: p.vehicleId,
                timeMs: tm,
                matchId,
                achievedAt: new Date(),
              },
            });
          personalBests.push({ profileId: p.profileId, recordType: rt, timeMs: tm });
          if (!bestRows[0] || tm < bestRows[0].timeMs) {
            trackRecords.push({ profileId: p.profileId, recordType: rt, timeMs: tm });
          }
        }
      }
    }
    return { matchId, personalBests, trackRecords };
  }

  async upsertProfile(input: UpsertProfileInput): Promise<PlayerProfileSummary> {
    const id = input.profileId && isValidUuid(input.profileId) ? input.profileId : randomUUID();
    await this.db
      .insert(schema.playersV2)
      .values({
        id,
        displayName: input.displayName,
        preferredColor: input.preferredColor,
        preferredHatId: input.preferredHatId,
        preferredVehicleId: input.preferredVehicleId,
        lastSeenAt: new Date(),
      })
      .onConflictDoUpdate({
        target: schema.playersV2.id,
        set: {
          displayName: input.displayName,
          preferredColor: input.preferredColor,
          preferredHatId: input.preferredHatId,
          preferredVehicleId: input.preferredVehicleId,
          lastSeenAt: new Date(),
        },
      });
    return (await this.getProfile(id))!;
  }

  async getProfile(profileId: string): Promise<PlayerProfileSummary | null> {
    if (!isValidUuid(profileId)) return null;
    const rows = await this.db
      .select()
      .from(schema.playersV2)
      .where(eq(schema.playersV2.id, profileId))
      .limit(1);
    const p = rows[0];
    if (!p) return null;
    const credRows = await this.db
      .select()
      .from(schema.playerCredentialsV2)
      .where(eq(schema.playerCredentialsV2.playerId, profileId))
      .limit(1);
    return {
      profileId: p.id,
      displayName: p.displayName,
      preferredColor: p.preferredColor,
      preferredHatId: p.preferredHatId,
      preferredVehicleId: p.preferredVehicleId,
      claimHandle: credRows[0]?.claimHandle ?? null,
      matchesPlayed: p.matchesPlayed,
      wins: p.wins,
      cupsWon: p.cupsWon,
      bestLaps: {},
      createdAt: p.createdAt.toISOString(),
      lastSeenAt: p.lastSeenAt.toISOString(),
    };
  }

  async setClaimCredential(profileId: string, handle: string, secret: string) {
    if (!isValidHandle(handle)) return { ok: false, code: 'invalid_handle' };
    if (!isValidSecret(secret)) return { ok: false, code: 'invalid_secret' };
    const prof = await this.getProfile(profileId);
    if (!prof) return { ok: false, code: 'profile_not_found' };
    const lower = normalizeHandle(handle);
    const existing = await this.db
      .select()
      .from(schema.playerCredentialsV2)
      .where(eq(schema.playerCredentialsV2.claimHandleLower, lower))
      .limit(1);
    if (existing[0] && existing[0].playerId !== profileId) return { ok: false, code: 'handle_taken' };
    const secretHash = await hashSecret(secret);
    await this.db
      .insert(schema.playerCredentialsV2)
      .values({
        playerId: profileId,
        claimHandle: handle,
        claimHandleLower: lower,
        secretHash,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: schema.playerCredentialsV2.playerId,
        set: { claimHandle: handle, claimHandleLower: lower, secretHash, updatedAt: new Date() },
      });
    return { ok: true, profile: (await this.getProfile(profileId)) ?? prof };
  }

  async claimProfile(handle: string, secret: string) {
    const lower = normalizeHandle(handle);
    const rows = await this.db
      .select()
      .from(schema.playerCredentialsV2)
      .where(eq(schema.playerCredentialsV2.claimHandleLower, lower))
      .limit(1);
    const row = rows[0];
    if (!row) return { ok: false, code: 'invalid_credentials' };
    const valid = await verifySecret(secret, row.secretHash);
    if (!valid) return { ok: false, code: 'invalid_credentials' };
    const prof = await this.getProfile(row.playerId);
    return prof ? { ok: true, profile: prof } : { ok: false, code: 'profile_not_found' };
  }
}

export async function createV2DataStore(options?: {
  databaseUrl?: string;
  dbRequired?: boolean;
}): Promise<V2DataStore> {
  const url = (options?.databaseUrl ?? process.env.DATABASE_URL ?? '').trim();
  const required = options?.dbRequired ?? /^(1|true|yes)$/i.test((process.env.DB_REQUIRED ?? '').trim());
  if (!url) {
    const mem = new MemoryV2Store();
    await mem.init();
    return mem;
  }
  const pg = new DrizzlePostgresStore(url);
  try {
    await pg.init();
    console.log('[cycle-racing v2] persistence ready: PostgreSQL (Drizzle ORM)');
    return pg;
  } catch (err) {
    await pg.close().catch(() => undefined);
    if (required) throw err;
    console.warn(
      '[cycle-racing v2] PostgreSQL unavailable, falling back to MemoryV2Store:',
      err instanceof Error ? err.message : String(err),
    );
    const mem = new MemoryV2Store();
    await mem.init();
    return mem;
  }
}
