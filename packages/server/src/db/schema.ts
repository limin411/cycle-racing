/**
 * Drizzle ORM v2 PostgreSQL schema for Cycle Racing v2.0.
 * Coexists cleanly with legacy v1 tables on existing deployments while
 * resetting ghosts to `ghost_replays_v2` (3D position + quaternion format).
 */
import {
  bigserial,
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';

export const playersV2 = pgTable('players', {
  id: uuid('id').primaryKey(),
  displayName: varchar('display_name', { length: 24 }).notNull(),
  preferredColor: varchar('preferred_color', { length: 7 }).notNull().default('#E63946'),
  preferredHatId: varchar('preferred_hat_id', { length: 40 }).notNull().default('hat_crown'),
  preferredVehicleId: varchar('preferred_vehicle_id', { length: 40 }).notNull().default('road_bike'),
  matchesPlayed: integer('matches_played').notNull().default(0),
  wins: integer('wins').notNull().default(0),
  cupsWon: integer('cups_won').notNull().default(0),
  unlockedHats: jsonb('unlocked_hats').$type<string[]>().notNull().default([]),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).notNull().defaultNow(),
});

export const playerCredentialsV2 = pgTable('player_credentials', {
  playerId: uuid('player_id')
    .primaryKey()
    .references(() => playersV2.id, { onDelete: 'cascade' }),
  claimHandle: varchar('claim_handle', { length: 24 }).notNull(),
  claimHandleLower: varchar('claim_handle_lower', { length: 24 }).notNull().unique(),
  secretHash: text('secret_hash').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const cupsV2 = pgTable('cups', {
  id: uuid('id').primaryKey(),
  mode: varchar('mode', { length: 24 }).notNull(),
  trackIds: jsonb('track_ids').$type<string[]>().notNull(),
  config: jsonb('config').$type<Record<string, unknown>>().notNull(),
  status: varchar('status', { length: 16 }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  finishedAt: timestamp('finished_at', { withTimezone: true }),
});

export const cupStandingsV2 = pgTable(
  'cup_standings',
  {
    cupId: uuid('cup_id')
      .notNull()
      .references(() => cupsV2.id, { onDelete: 'cascade' }),
    playerId: uuid('player_id')
      .notNull()
      .references(() => playersV2.id, { onDelete: 'cascade' }),
    totalPoints: integer('total_points').notNull(),
    wins: integer('wins').notNull().default(0),
    finalRank: integer('final_rank').notNull(),
  },
  (t) => [primaryKey({ columns: [t.cupId, t.playerId] })],
);

export const matchesV2 = pgTable(
  'matches',
  {
    id: uuid('id').primaryKey(),
    cupId: uuid('cup_id').references(() => cupsV2.id, { onDelete: 'set null' }),
    trackId: varchar('track_id', { length: 48 }).notNull(),
    mode: varchar('mode', { length: 24 }).notNull(),
    laps: integer('laps').notNull(),
    config: jsonb('config').$type<Record<string, unknown>>().notNull(),
    awards: jsonb('awards').$type<unknown[]>().notNull().default([]),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull(),
    endedAt: timestamp('ended_at', { withTimezone: true }).notNull(),
  },
  (t) => [index('idx_matches_ended_at').on(t.endedAt)],
);

export const matchParticipantsV2 = pgTable(
  'match_participants',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    matchId: uuid('match_id')
      .notNull()
      .references(() => matchesV2.id, { onDelete: 'cascade' }),
    playerId: uuid('player_id').references(() => playersV2.id, { onDelete: 'set null' }),
    isAi: boolean('is_ai').notNull().default(false),
    team: varchar('team', { length: 16 }),
    nameSnapshot: varchar('name_snapshot', { length: 24 }).notNull(),
    color: varchar('color', { length: 7 }).notNull(),
    vehicleId: varchar('vehicle_id', { length: 40 }).notNull(),
    hatId: varchar('hat_id', { length: 40 }).notNull().default(''),
    rank: integer('rank').notNull(),
    finishTimeMs: integer('finish_time_ms'),
    bestLapMs: integer('best_lap_ms'),
    points: integer('points').notNull().default(0),
    stats: jsonb('stats').$type<Record<string, unknown>>().notNull().default({}),
  },
  (t) => [index('idx_match_participants_match_id').on(t.matchId)],
);

export const trackRecordsV2 = pgTable(
  'track_records',
  {
    trackId: varchar('track_id', { length: 48 }).notNull(),
    recordType: varchar('record_type', { length: 16 }).notNull(),
    laps: integer('laps').notNull(),
    playerId: uuid('player_id')
      .notNull()
      .references(() => playersV2.id, { onDelete: 'cascade' }),
    playerName: varchar('player_name', { length: 24 }).notNull(),
    vehicleId: varchar('vehicle_id', { length: 40 }).notNull(),
    timeMs: integer('time_ms').notNull(),
    matchId: uuid('match_id').references(() => matchesV2.id, { onDelete: 'set null' }),
    achievedAt: timestamp('achieved_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.trackId, t.recordType, t.laps, t.playerId] }),
    index('idx_track_records_rank').on(t.trackId, t.recordType, t.laps, t.timeMs),
  ],
);

export const eventConfigsV2 = pgTable('event_configs', {
  key: varchar('key', { length: 48 }).primaryKey(),
  title: varchar('title', { length: 80 }).notNull(),
  subtitle: varchar('subtitle', { length: 160 }).notNull().default(''),
  announcement: varchar('announcement', { length: 240 }).notNull().default(''),
  themeTokens: jsonb('theme_tokens').$type<Record<string, string>>().notNull().default({}),
  unlockAllCosmetics: boolean('unlock_all_cosmetics').notNull().default(false),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const ghostReplaysV2 = pgTable('ghost_replays_v2', {
  trackId: varchar('track_id', { length: 48 }).primaryKey(),
  playerName: varchar('player_name', { length: 24 }).notNull(),
  vehicleId: varchar('vehicle_id', { length: 40 }).notNull(),
  lapTimeMs: integer('lap_time_ms').notNull(),
  sampleHz: integer('sample_hz').notNull().default(20),
  framesJson: jsonb('frames_json').$type<GhostFrameV2[]>().notNull(),
  achievedAt: timestamp('achieved_at', { withTimezone: true }).notNull().defaultNow(),
});

export interface GhostFrameV2 {
  tMs: number;
  x: number;
  y: number;
  z: number;
  qx: number;
  qy: number;
  qz: number;
  qw: number;
  posture: string;
}

export interface GhostReplayV2 {
  trackId: string;
  playerName: string;
  vehicleId: string;
  lapTimeMs: number;
  sampleHz: number;
  frames: GhostFrameV2[];
  achievedAt: string;
}
