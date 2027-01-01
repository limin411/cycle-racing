/**
 * PostgreSQL PersistenceStore (09-product-roadmap.md §4, 10-v0.2 §1).
 *
 * Uses idempotent schema migrations, strictly parameterized queries and salted
 * scrypt secret hashes. All callers must keep database I/O off the 30 Hz sim loop.
 */
import { randomUUID } from 'node:crypto';
import { isGameMode, type EventConfig, type GhostReplay } from '@cycle-racing/shared';
import { Pool, type PoolClient } from 'pg';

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

const MIGRATION_001_SQL = `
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

CREATE INDEX IF NOT EXISTS idx_track_records_rank
  ON track_records (track_id, record_type, laps, time_ms ASC);

CREATE TABLE IF NOT EXISTS event_configs (
  key VARCHAR(48) PRIMARY KEY,
  title VARCHAR(80) NOT NULL,
  subtitle VARCHAR(160) NOT NULL DEFAULT '',
  announcement VARCHAR(240) NOT NULL DEFAULT '',
  theme_tokens JSONB NOT NULL DEFAULT '{}'::jsonb,
  unlock_all_cosmetics BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
`;

const MIGRATION_002_SQL = `
CREATE TABLE IF NOT EXISTS ghost_replays (
  track_id VARCHAR(48) PRIMARY KEY,
  player_name VARCHAR(24) NOT NULL,
  vehicle_id VARCHAR(40) NOT NULL,
  lap_time_ms INTEGER NOT NULL,
  sample_hz INTEGER NOT NULL DEFAULT 10,
  storage_backend VARCHAR(16) NOT NULL DEFAULT 'postgres',
  frames JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
`;

export interface PostgresStoreOptions {
  connectionString: string;
  maxPoolSize?: number;
  connectionTimeoutMs?: number;
}

export class PostgresStore implements PersistenceStore {
  readonly backend = 'postgres' as const;
  private readonly pool: Pool;

  constructor(options: PostgresStoreOptions) {
    this.pool = new Pool({
      connectionString: options.connectionString,
      max: options.maxPoolSize ?? 8,
      connectionTimeoutMillis: options.connectionTimeoutMs ?? 5000,
    });
  }

  async init(): Promise<void> {
    const client = await this.pool.connect();
    try {
      await client.query(`
        CREATE TABLE IF NOT EXISTS schema_migrations (
          version VARCHAR(32) PRIMARY KEY,
          applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);
      const existing = await client.query(
        'SELECT 1 FROM schema_migrations WHERE version = $1',
        ['001_init'],
      );
      if (existing.rowCount === 0) {
        await client.query('BEGIN');
        try {
          await client.query(MIGRATION_001_SQL);
          await client.query('INSERT INTO schema_migrations (version) VALUES ($1)', ['001_init']);
          await client.query('COMMIT');
        } catch (error) {
          await client.query('ROLLBACK');
          throw error;
        }
      }
      const existing002 = await client.query(
        'SELECT 1 FROM schema_migrations WHERE version = $1',
        ['002_ghost_replays'],
      );
      if (existing002.rowCount === 0) {
        await client.query('BEGIN');
        try {
          await client.query(MIGRATION_002_SQL);
          await client.query('INSERT INTO schema_migrations (version) VALUES ($1)', ['002_ghost_replays']);
          await client.query('COMMIT');
        } catch (error) {
          await client.query('ROLLBACK');
          throw error;
        }
      }
    } finally {
      client.release();
    }
  }

  async close(): Promise<void> {
    await this.pool.end();
  }

  private async fetchProfileSummary(
    client: PoolClient | Pool,
    profileId: string,
  ): Promise<PlayerProfileSummary | null> {
    const res = await client.query(
      `SELECT p.id, p.display_name, p.preferred_color, p.preferred_hat_id, p.preferred_vehicle_id,
              p.matches_played, p.wins, p.cups_won, p.created_at, p.last_seen_at,
              c.claim_handle
         FROM players p
         LEFT JOIN player_credentials c ON c.player_id = p.id
        WHERE p.id = $1`,
      [profileId],
    );
    const row = res.rows[0];
    if (!row) return null;
    const lapsRes = await client.query(
      `SELECT track_id, MIN(time_ms) AS best_ms
         FROM track_records
        WHERE player_id = $1 AND record_type = 'best_lap'
        GROUP BY track_id`,
      [profileId],
    );
    const bestLaps: Record<string, number> = {};
    for (const lapRow of lapsRes.rows) {
      bestLaps[String(lapRow.track_id)] = Number(lapRow.best_ms);
    }
    return {
      profileId: String(row.id),
      displayName: String(row.display_name),
      preferredColor: String(row.preferred_color),
      preferredHatId: String(row.preferred_hat_id),
      preferredVehicleId: String(row.preferred_vehicle_id),
      claimHandle: row.claim_handle ? String(row.claim_handle) : null,
      matchesPlayed: Number(row.matches_played),
      wins: Number(row.wins),
      cupsWon: Number(row.cups_won),
      bestLaps,
      createdAt: new Date(row.created_at).toISOString(),
      lastSeenAt: new Date(row.last_seen_at).toISOString(),
    };
  }

  async ensureProfile(input: UpsertProfileInput): Promise<PlayerProfileSummary> {
    const id = input.profileId && isValidUuid(input.profileId) ? input.profileId : randomUUID();
    const displayName = (input.displayName || 'Racer').slice(0, 24);
    await this.pool.query(
      `INSERT INTO players (id, display_name, preferred_color, preferred_hat_id, preferred_vehicle_id)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (id) DO UPDATE SET
         display_name = EXCLUDED.display_name,
         preferred_color = EXCLUDED.preferred_color,
         preferred_hat_id = EXCLUDED.preferred_hat_id,
         preferred_vehicle_id = EXCLUDED.preferred_vehicle_id,
         last_seen_at = NOW()`,
      [id, displayName, input.preferredColor || '#E63946', input.preferredHatId ?? '', input.preferredVehicleId || 'road_bike'],
    );
    const summary = await this.fetchProfileSummary(this.pool, id);
    if (!summary) throw new Error('Failed to load profile after upsert');
    return summary;
  }

  async updateProfile(
    profileId: string,
    patch: Partial<Omit<UpsertProfileInput, 'profileId'>>,
  ): Promise<PlayerProfileSummary | null> {
    if (!isValidUuid(profileId)) return null;
    const fields: string[] = ['last_seen_at = NOW()'];
    const values: unknown[] = [profileId];
    let idx = 2;
    if (typeof patch.displayName === 'string' && patch.displayName.trim()) {
      fields.push(`display_name = $${idx++}`);
      values.push(patch.displayName.trim().slice(0, 24));
    }
    if (typeof patch.preferredColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(patch.preferredColor)) {
      fields.push(`preferred_color = $${idx++}`);
      values.push(patch.preferredColor);
    }
    if (typeof patch.preferredHatId === 'string') {
      fields.push(`preferred_hat_id = $${idx++}`);
      values.push(patch.preferredHatId.slice(0, 40));
    }
    if (typeof patch.preferredVehicleId === 'string' && patch.preferredVehicleId) {
      fields.push(`preferred_vehicle_id = $${idx++}`);
      values.push(patch.preferredVehicleId.slice(0, 40));
    }
    await this.pool.query(`UPDATE players SET ${fields.join(', ')} WHERE id = $1`, values);
    return this.fetchProfileSummary(this.pool, profileId);
  }

  async getProfile(profileId: string): Promise<PlayerProfileSummary | null> {
    if (!isValidUuid(profileId)) return null;
    return this.fetchProfileSummary(this.pool, profileId);
  }

  async setClaimCredential(input: ClaimCredentialInput): Promise<ClaimResult> {
    if (!isValidHandle(input.handle)) return { ok: false, code: 'invalid_handle' };
    if (!isValidSecret(input.secret)) return { ok: false, code: 'invalid_secret' };
    if (!isValidUuid(input.profileId)) return { ok: false, code: 'profile_not_found' };
    const handle = normalizeHandle(input.handle);
    const handleLower = handle.toLowerCase();
    const secretHash = hashSecret(input.secret);
    const client = await this.pool.connect();
    try {
      const playerRes = await client.query('SELECT id FROM players WHERE id = $1', [input.profileId]);
      if (playerRes.rowCount === 0) return { ok: false, code: 'profile_not_found' };
      const ownerRes = await client.query(
        'SELECT player_id FROM player_credentials WHERE claim_handle_lower = $1',
        [handleLower],
      );
      if (ownerRes.rows[0] && String(ownerRes.rows[0].player_id) !== input.profileId) {
        return { ok: false, code: 'handle_taken' };
      }
      await client.query(
        `INSERT INTO player_credentials (player_id, claim_handle, claim_handle_lower, secret_hash, updated_at)
         VALUES ($1, $2, $3, $4, NOW())
         ON CONFLICT (player_id) DO UPDATE SET
           claim_handle = EXCLUDED.claim_handle,
           claim_handle_lower = EXCLUDED.claim_handle_lower,
           secret_hash = EXCLUDED.secret_hash,
           updated_at = NOW()`,
        [input.profileId, handle, handleLower, secretHash],
      );
      const profile = await this.fetchProfileSummary(client, input.profileId);
      return profile ? { ok: true, profile } : { ok: false, code: 'profile_not_found' };
    } finally {
      client.release();
    }
  }

  async loginWithClaim(handle: string, secret: string): Promise<ClaimResult> {
    if (!isValidHandle(handle) || !isValidSecret(secret)) {
      return { ok: false, code: 'invalid_credentials' };
    }
    const handleLower = normalizeHandle(handle).toLowerCase();
    const res = await this.pool.query(
      'SELECT player_id, secret_hash FROM player_credentials WHERE claim_handle_lower = $1',
      [handleLower],
    );
    const row = res.rows[0];
    if (!row || !verifySecret(secret, String(row.secret_hash))) {
      return { ok: false, code: 'invalid_credentials' };
    }
    const profileId = String(row.player_id);
    await this.pool.query('UPDATE players SET last_seen_at = NOW() WHERE id = $1', [profileId]);
    const profile = await this.fetchProfileSummary(this.pool, profileId);
    return profile ? { ok: true, profile } : { ok: false, code: 'invalid_credentials' };
  }

  async recordMatch(input: RecordMatchInput): Promise<RecordMatchResult> {
    const matchId = randomUUID();
    const personalBests: RecordMatchResult['personalBests'] = [];
    const trackRecords: RecordMatchResult['trackRecords'] = [];
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      let cupUuid: string | null = null;
      if (input.cup) {
        cupUuid = isValidUuid(input.cup.id) ? input.cup.id : null;
        if (cupUuid) {
          await client.query(
            `INSERT INTO cups (id, mode, track_ids, config, status, finished_at)
             VALUES ($1, $2, $3::jsonb, $4::jsonb, $5, $6)
             ON CONFLICT (id) DO UPDATE SET
               status = EXCLUDED.status,
               finished_at = EXCLUDED.finished_at`,
            [
              cupUuid,
              input.mode,
              JSON.stringify(input.cup.trackIds),
              JSON.stringify(input.config),
              input.cup.finished ? 'finished' : 'active',
              input.cup.finished ? new Date(input.endedAtMs).toISOString() : null,
            ],
          );
        }
      }

      await client.query(
        `INSERT INTO matches (id, cup_id, track_id, mode, laps, config, awards, started_at, ended_at)
         VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8, $9)`,
        [
          matchId,
          cupUuid,
          input.trackId,
          input.mode,
          input.laps,
          JSON.stringify(input.config),
          JSON.stringify(input.awards),
          new Date(input.startedAtMs).toISOString(),
          new Date(input.endedAtMs).toISOString(),
        ],
      );

      for (const p of input.participants) {
        const validProfileId = !p.isAi && p.profileId && isValidUuid(p.profileId) ? p.profileId : null;
        await client.query(
          `INSERT INTO match_participants (
             match_id, player_id, is_ai, name_snapshot, color, vehicle_id, hat_id,
             rank, finish_time_ms, best_lap_ms, points, stats
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb)`,
          [
            matchId,
            validProfileId,
            p.isAi,
            p.nameSnapshot.slice(0, 24),
            p.color,
            p.vehicleId,
            p.hatId,
            p.rank,
            p.finishTimeMs,
            p.bestLapMs,
            p.points,
            JSON.stringify({
              maxSpeedKmh: p.maxSpeedKmh,
              airTimeSec: p.airTimeSec,
              airTrickCount: p.airTrickCount,
            }),
          ],
        );

        if (!validProfileId) continue;
        const cupWinInc =
          input.cup?.finished &&
          input.cup.standings.find((s) => s.playerId === p.playerId)?.rank === 1
            ? 1
            : 0;
        await client.query(
          `UPDATE players
              SET matches_played = matches_played + 1,
                  wins = wins + $2,
                  cups_won = cups_won + $3,
                  last_seen_at = NOW()
            WHERE id = $1`,
          [validProfileId, p.rank === 1 ? 1 : 0, cupWinInc],
        );

        if (cupUuid && input.cup) {
          const standing = input.cup.standings.find((s) => s.playerId === p.playerId);
          if (standing) {
            await client.query(
              `INSERT INTO cup_standings (cup_id, player_id, total_points, wins, final_rank)
               VALUES ($1, $2, $3, $4, $5)
               ON CONFLICT (cup_id, player_id) DO UPDATE SET
                 total_points = EXCLUDED.total_points,
                 wins = EXCLUDED.wins,
                 final_rank = EXCLUDED.final_rank`,
              [cupUuid, validProfileId, standing.totalPoints, standing.wins, standing.rank],
            );
          }
        }

        const recordOne = async (recordType: RecordType, scopeLaps: number, timeMs: number) => {
          if (!(timeMs > 0) || !Number.isFinite(timeMs)) return;
          const topRes = await client.query(
            `SELECT MIN(time_ms) AS best_ms
               FROM track_records
              WHERE track_id = $1 AND record_type = $2 AND laps = $3`,
            [input.trackId, recordType, scopeLaps],
          );
          const currentBest = topRes.rows[0]?.best_ms ? Number(topRes.rows[0].best_ms) : Infinity;

          const prevRes = await client.query(
            `SELECT time_ms FROM track_records
              WHERE track_id = $1 AND record_type = $2 AND laps = $3 AND player_id = $4`,
            [input.trackId, recordType, scopeLaps, validProfileId],
          );
          const prevBest = prevRes.rows[0]?.time_ms ? Number(prevRes.rows[0].time_ms) : Infinity;

          if (timeMs < prevBest) {
            await client.query(
              `INSERT INTO track_records (
                 track_id, record_type, laps, player_id, player_name, vehicle_id, time_ms, match_id, achieved_at
               ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,NOW())
               ON CONFLICT (track_id, record_type, laps, player_id) DO UPDATE SET
                 player_name = EXCLUDED.player_name,
                 vehicle_id = EXCLUDED.vehicle_id,
                 time_ms = EXCLUDED.time_ms,
                 match_id = EXCLUDED.match_id,
                 achieved_at = NOW()`,
              [
                input.trackId,
                recordType,
                scopeLaps,
                validProfileId,
                p.nameSnapshot.slice(0, 24),
                p.vehicleId,
                Math.round(timeMs),
                matchId,
              ],
            );
            personalBests.push({ profileId: validProfileId, recordType, timeMs: Math.round(timeMs) });
            if (timeMs < currentBest) {
              trackRecords.push({ profileId: validProfileId, recordType, timeMs: Math.round(timeMs) });
            }
          }
        };

        if (p.bestLapMs !== null && p.bestLapMs > 0) {
          await recordOne('best_lap', 0, p.bestLapMs);
        }
        if (p.finishTimeMs !== null && p.finishTimeMs > 0) {
          await recordOne('best_race', input.laps, p.finishTimeMs);
        }
      }

      await client.query('COMMIT');
      return { matchId, personalBests, trackRecords };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async getTrackLeaderboard(options: {
    trackId: string;
    recordType: RecordType;
    laps?: number;
    limit?: number;
  }): Promise<TrackLeaderboardEntry[]> {
    const scopeLaps = options.recordType === 'best_lap' ? 0 : options.laps ?? 2;
    const limit = Math.min(50, Math.max(1, options.limit ?? 20));
    const res = await this.pool.query(
      `SELECT track_id, record_type, laps, player_id, player_name, vehicle_id, time_ms, achieved_at
         FROM track_records
        WHERE track_id = $1 AND record_type = $2 AND laps = $3
        ORDER BY time_ms ASC, achieved_at ASC
        LIMIT $4`,
      [options.trackId, options.recordType, scopeLaps, limit],
    );
    return res.rows.map((row, index) => ({
      rank: index + 1,
      trackId: String(row.track_id),
      recordType: row.record_type as RecordType,
      laps: Number(row.laps),
      profileId: String(row.player_id),
      playerName: String(row.player_name),
      vehicleId: String(row.vehicle_id),
      timeMs: Number(row.time_ms),
      achievedAt: new Date(row.achieved_at).toISOString(),
    }));
  }

  async getRecentMatches(limit = 20): Promise<RecentMatchSummary[]> {
    const capped = Math.min(50, Math.max(1, limit));
    const matchRes = await this.pool.query(
      `SELECT id, track_id, mode, laps, started_at, ended_at
         FROM matches
        ORDER BY ended_at DESC
        LIMIT $1`,
      [capped],
    );
    if (matchRes.rows.length === 0) return [];
    const ids = matchRes.rows.map((r) => String(r.id));
    const partRes = await this.pool.query(
      `SELECT match_id, name_snapshot, color, vehicle_id, rank, finish_time_ms, best_lap_ms, is_ai, points
         FROM match_participants
        WHERE match_id = ANY($1::uuid[])
        ORDER BY rank ASC`,
      [ids],
    );
    const byMatch = new Map<string, RecentMatchSummary['rankings']>();
    for (const row of partRes.rows) {
      const mid = String(row.match_id);
      const list = byMatch.get(mid) ?? [];
      list.push({
        name: String(row.name_snapshot),
        color: String(row.color),
        vehicleId: String(row.vehicle_id),
        rank: Number(row.rank),
        finishTimeMs: row.finish_time_ms !== null ? Number(row.finish_time_ms) : null,
        bestLapMs: row.best_lap_ms !== null ? Number(row.best_lap_ms) : null,
        isAi: Boolean(row.is_ai),
        pointsEarned: Number(row.points ?? 0),
      });
      byMatch.set(mid, list);
    }
    return matchRes.rows.map((row) => {
      const id = String(row.id);
      const rankings = byMatch.get(id) ?? [];
      const winner = rankings.find((p) => p.rank === 1) ?? rankings[0];
      return {
        id,
        trackId: String(row.track_id),
        mode: isGameMode(row.mode) ? row.mode : 'single',
        laps: Number(row.laps),
        startedAt: new Date(row.started_at).toISOString(),
        endedAt: new Date(row.ended_at).toISOString(),
        winnerName: winner?.name ?? '',
        winnerVehicleId: winner?.vehicleId ?? '',
        participantCount: rankings.length,
        rankings,
      };
    });
  }

  async saveGhostReplay(ghost: GhostReplay): Promise<boolean> {
    if (!ghost.trackId || ghost.frames.length < 2 || !Number.isFinite(ghost.lapTimeMs) || ghost.lapTimeMs <= 0) {
      return false;
    }
    const res = await this.pool.query(
      `INSERT INTO ghost_replays (track_id, player_name, vehicle_id, lap_time_ms, sample_hz, storage_backend, frames, created_at)
       VALUES ($1, $2, $3, $4, $5, 'postgres', $6::jsonb, $7)
       ON CONFLICT (track_id) DO UPDATE
          SET player_name = EXCLUDED.player_name,
              vehicle_id = EXCLUDED.vehicle_id,
              lap_time_ms = EXCLUDED.lap_time_ms,
              sample_hz = EXCLUDED.sample_hz,
              frames = EXCLUDED.frames,
              created_at = EXCLUDED.created_at
        WHERE EXCLUDED.lap_time_ms < ghost_replays.lap_time_ms`,
      [
        ghost.trackId,
        ghost.playerName.slice(0, 24),
        ghost.vehicleId.slice(0, 40),
        Math.round(ghost.lapTimeMs),
        ghost.sampleHz,
        JSON.stringify(ghost.frames),
        ghost.createdAt,
      ],
    );
    return (res.rowCount ?? 0) > 0;
  }

  async getBestGhostReplay(trackId: string): Promise<GhostReplay | null> {
    const res = await this.pool.query(
      `SELECT track_id, player_name, vehicle_id, lap_time_ms, sample_hz, frames, created_at
         FROM ghost_replays
        WHERE track_id = $1`,
      [trackId],
    );
    const row = res.rows[0];
    if (!row) return null;
    return {
      trackId: String(row.track_id),
      playerName: String(row.player_name),
      vehicleId: String(row.vehicle_id),
      lapTimeMs: Number(row.lap_time_ms),
      sampleHz: Number(row.sample_hz),
      frames: Array.isArray(row.frames) ? row.frames : [],
      createdAt: new Date(row.created_at).toISOString(),
    };
  }

  async getEventConfig(): Promise<EventConfig | null> {
    const res = await this.pool.query(
      `SELECT title, subtitle, announcement, theme_tokens, unlock_all_cosmetics, updated_at
         FROM event_configs
        WHERE key = 'default'`,
    );
    const row = res.rows[0];
    if (!row) return null;
    const tokens = (row.theme_tokens && typeof row.theme_tokens === 'object' ? row.theme_tokens : {}) as Record<
      string,
      unknown
    >;
    const disabledTracks = Array.isArray(tokens.disabledTracks)
      ? tokens.disabledTracks.filter((x): x is string => typeof x === 'string')
      : [];
    const accentColor =
      typeof tokens.accentColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(tokens.accentColor)
        ? tokens.accentColor
        : '#ff6b4a';
    const defaultMode = isGameMode(tokens.defaultMode) ? tokens.defaultMode : 'single';
    return {
      title: String(row.title ?? 'Cycle Racing'),
      subtitle: String(row.subtitle ?? ''),
      announcement: String(row.announcement ?? ''),
      accentColor,
      disabledTracks,
      defaultMode,
      unlockAllCosmetics: Boolean(row.unlock_all_cosmetics),
      updatedAt: new Date(row.updated_at).toISOString(),
    };
  }

  async saveEventConfig(config: EventConfig): Promise<EventConfig> {
    const tokens = {
      accentColor: config.accentColor,
      disabledTracks: config.disabledTracks,
      defaultMode: config.defaultMode,
    };
    const res = await this.pool.query(
      `INSERT INTO event_configs (key, title, subtitle, announcement, theme_tokens, unlock_all_cosmetics, updated_at)
       VALUES ('default', $1, $2, $3, $4::jsonb, $5, NOW())
       ON CONFLICT (key) DO UPDATE
          SET title = EXCLUDED.title,
              subtitle = EXCLUDED.subtitle,
              announcement = EXCLUDED.announcement,
              theme_tokens = EXCLUDED.theme_tokens,
              unlock_all_cosmetics = EXCLUDED.unlock_all_cosmetics,
              updated_at = NOW()
       RETURNING updated_at`,
      [config.title, config.subtitle, config.announcement, JSON.stringify(tokens), config.unlockAllCosmetics],
    );
    return {
      ...config,
      disabledTracks: [...config.disabledTracks],
      updatedAt: new Date(res.rows[0]?.updated_at ?? Date.now()).toISOString(),
    };
  }

  async clearRecords(): Promise<void> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        'TRUNCATE TABLE track_records, match_participants, matches, cup_standings, cups, ghost_replays RESTART IDENTITY CASCADE',
      );
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }
}
