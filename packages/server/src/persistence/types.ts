/**
 * Persistence interfaces for optional PostgreSQL / zero-DB memory fallback
 * (09-product-roadmap.md §4, 10-v0.2 §1).
 */
import type { CupState, EventConfig, GameMode, GhostReplay, PartyAward, RaceResultRow, RoomConfig } from '@cycle-racing/shared';

export type RecordType = 'best_lap' | 'best_race';

export interface PlayerProfileSummary {
  profileId: string;
  displayName: string;
  preferredColor: string;
  preferredHatId: string;
  preferredVehicleId: string;
  claimHandle: string | null;
  matchesPlayed: number;
  wins: number;
  cupsWon: number;
  bestLaps: Record<string, number>;
  createdAt: string;
  lastSeenAt: string;
}

export interface UpsertProfileInput {
  profileId?: string;
  displayName: string;
  preferredColor: string;
  preferredHatId: string;
  preferredVehicleId: string;
}

export interface ClaimCredentialInput {
  profileId: string;
  handle: string;
  secret: string;
}

export interface ClaimResult {
  ok: boolean;
  code?: 'invalid_handle' | 'invalid_secret' | 'handle_taken' | 'profile_not_found' | 'invalid_credentials';
  profile?: PlayerProfileSummary;
}

export interface TrackLeaderboardEntry {
  rank: number;
  trackId: string;
  recordType: RecordType;
  laps: number;
  profileId: string;
  playerName: string;
  vehicleId: string;
  timeMs: number;
  achievedAt: string;
}

export interface MatchParticipantRecord {
  playerId: string;
  profileId?: string;
  isAi: boolean;
  nameSnapshot: string;
  color: string;
  vehicleId: string;
  hatId: string;
  rank: number;
  finishTimeMs: number | null;
  bestLapMs: number | null;
  points: number;
  maxSpeedKmh: number;
  airTimeSec: number;
  airTrickCount: number;
}

export interface RecordMatchInput {
  trackId: string;
  mode: GameMode;
  laps: number;
  config: RoomConfig;
  startedAtMs: number;
  endedAtMs: number;
  participants: MatchParticipantRecord[];
  awards: PartyAward[];
  cup?: CupState;
}

export interface RecordMatchResult {
  matchId: string;
  /** Profile IDs that broke their own personal best (best_lap or best_race). */
  personalBests: Array<{
    profileId: string;
    recordType: RecordType;
    timeMs: number;
  }>;
  /** Profile IDs that broke the all-time/session track record. */
  trackRecords: Array<{
    profileId: string;
    recordType: RecordType;
    timeMs: number;
  }>;
}

export interface RecentMatchSummary {
  id: string;
  trackId: string;
  mode: GameMode;
  laps: number;
  startedAt: string;
  endedAt: string;
  winnerName: string;
  winnerVehicleId: string;
  participantCount: number;
  rankings: Pick<
    RaceResultRow,
    'name' | 'color' | 'vehicleId' | 'rank' | 'finishTimeMs' | 'bestLapMs' | 'isAi' | 'pointsEarned'
  >[];
}

export interface PersistenceStore {
  readonly backend: 'memory' | 'postgres';
  init(): Promise<void>;
  close(): Promise<void>;
  ensureProfile(input: UpsertProfileInput): Promise<PlayerProfileSummary>;
  updateProfile(profileId: string, patch: Partial<Omit<UpsertProfileInput, 'profileId'>>): Promise<PlayerProfileSummary | null>;
  getProfile(profileId: string): Promise<PlayerProfileSummary | null>;
  setClaimCredential(input: ClaimCredentialInput): Promise<ClaimResult>;
  loginWithClaim(handle: string, secret: string): Promise<ClaimResult>;
  recordMatch(input: RecordMatchInput): Promise<RecordMatchResult>;
  getTrackLeaderboard(options: {
    trackId: string;
    recordType: RecordType;
    laps?: number;
    limit?: number;
  }): Promise<TrackLeaderboardEntry[]>;
  getRecentMatches(limit?: number): Promise<RecentMatchSummary[]>;
  saveGhostReplay(ghost: GhostReplay): Promise<boolean>;
  getBestGhostReplay(trackId: string): Promise<GhostReplay | null>;
  getEventConfig(): Promise<EventConfig | null>;
  saveEventConfig(config: EventConfig): Promise<EventConfig>;
  clearRecords(): Promise<void>;
}
