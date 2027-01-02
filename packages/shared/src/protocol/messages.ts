/**
 * WebSocket protocol types & shared room/item constants (02-technical-architecture.md §3.3).
 * Zero DOM / Node dependencies.
 */

export type RoomPhase = 'lobby' | 'countdown' | 'racing' | 'results';
export type PlayerRole = 'racer' | 'spectator';
export type Posture = 'sit' | 'sprint' | 'tuck' | 'air' | 'spin' | 'celebrate';
export type GameMode =
  | 'single'
  | 'grand_prix'
  | 'elimination'
  | 'team_battle'
  | 'party_chaos'
  | 'time_trial'
  | 'crown_chase';
export type TeamId = 'red' | 'blue';
export type ChaosEventId =
  | 'crosswind_storm'
  | 'tailwind_frenzy'
  | 'banana_rain'
  | 'solar_storm'
  | 'ion_surge'
  | 'space_mine_rain';
export type EmoteId = 'laugh' | 'cheer' | 'fire' | 'shock';

// v1.2: track layout variants, party mutators & lobby map voting
export type MutatorId =
  | 'low_gravity'
  | 'giant_hazards'
  | 'turbo_boost'
  | 'mystery_boxes'
  | 'all_ice'
  | 'double_items';

export const MUTATOR_IDS: readonly MutatorId[] = [
  'low_gravity',
  'giant_hazards',
  'turbo_boost',
  'mystery_boxes',
  'all_ice',
  'double_items',
];

export function isMutatorId(value: unknown): value is MutatorId {
  return (
    value === 'low_gravity' ||
    value === 'giant_hazards' ||
    value === 'turbo_boost' ||
    value === 'mystery_boxes' ||
    value === 'all_ice' ||
    value === 'double_items'
  );
}

export interface MapVoteCandidate {
  id: string;
  trackId: string;
  layoutVariant: 'normal' | 'mirror' | 'reverse';
}

export interface MapVoteState {
  active: boolean;
  endsAtServerTime: number;
  candidates: MapVoteCandidate[];
  /** playerId -> candidateId */
  votes: Record<string, string>;
  winnerId?: string;
}

// v1.3: Crown Chase mode state & 5-second auto highlight replay
export interface CrownState {
  holderId: string | null;
  s: number;
  d: number;
  h: number;
  immunityEndsAtServerTime: number;
  remainingSec: number;
  frenzy: boolean;
  scores: Record<string, number>;
}

export interface HighlightRacerSample {
  id: string;
  s: number;
  d: number;
  h: number;
  steer: number;
  posture: Posture;
  spin: boolean;
}

export interface HighlightFrame {
  tMs: number;
  racers: HighlightRacerSample[];
}

export interface HighlightReplay {
  captionKey: 'pileup' | 'photo_finish' | 'crown_steal' | 'air_chain';
  focusPlayerId: string;
  focusPlayerName: string;
  sampleHz: number;
  frames: HighlightFrame[];
}

export interface TeamBattleSummary {
  red: number;
  blue: number;
  winner: 'red' | 'blue' | 'draw';
}

export interface GhostFrame {
  tMs: number;
  s: number;
  d: number;
  h: number;
  steer: number;
  posture: Posture;
}

export interface GhostReplay {
  trackId: string;
  playerName: string;
  vehicleId: string;
  lapTimeMs: number;
  sampleHz: number;
  frames: GhostFrame[];
  createdAt: string;
}

export interface EventConfig {
  title: string;
  subtitle: string;
  announcement: string;
  accentColor: string;
  disabledTracks: string[];
  defaultMode: GameMode;
  unlockAllCosmetics: boolean;
  updatedAt?: string;
}
export type ItemId =
  | 'energy_drink'
  | 'banana_peel'
  | 'traffic_cone'
  | 'crosswind_gust'
  | 'aero_shield'
  | 'slipstream_magnet'
  | 'peloton_bell'
  | 'decoy_box'
  | 'triple_drink'
  | 'mud_slick'
  | 'mega_bump'
  | 'item_swap'
  | 'spring_pad'
  | 'sugar_pulse'
  | 'magnet_confetti'
  | 'ghost_soda';

export type MechaItemId =
  | 'hyper_bazooka'
  | 'funnel_barrage'
  | 'ifield_shield'
  | 'emp_pulse'
  | 'trans_am'
  | 'space_mine'
  | 'gravity_well'
  | 'stealth_mirage';

export type AnyItemId = ItemId | MechaItemId;

export type DeviceType = 'pc' | 'mobile';

/** Phase 3: server AI skill level selected in the lobby. */
export type AiDifficulty = 'easy' | 'medium' | 'hard';
export const AI_DIFFICULTIES = ['easy', 'medium', 'hard'] as const;
export const DEFAULT_AI_DIFFICULTY: AiDifficulty = 'medium';
export const AI_DIFFICULTY_LABELS: Record<AiDifficulty, string> = {
  easy: '简单',
  medium: '中等',
  hard: '困难',
};

/** Normalised per-tick player input (01 §4.1). */
export interface PlayerInput {
  /** Monotonic input sequence number for client-prediction reconciliation. */
  seq: number;
  /** -1.0 (far left) .. +1.0 (far right). */
  steer: number;
  /** 1 = pedalling throttle (auto-cruise defaults to 1). */
  throttle: 0 | 1;
  /** 1 = braking. */
  brake: 0 | 1;
  /** 1 = ground sprint / countdown boost start / airborne trick (h > 0.3m). */
  boost: 0 | 1;
  /** v1.2: 1 = bunny-hop dodge (optional for backward compatibility). */
  hop?: 0 | 1;
  /** Monotonic item-use sequence; the server consumes each value idempotently. */
  itemUseSeq: number;
  /** Optional explicit item slot (0 = key 1, 1 = key 2); omitted = first held slot. */
  itemUseSlot?: 0 | 1;
}

export interface RoomConfig {
  trackId: string;
  /** 1 ~ 3 laps. */
  laps: number;
  itemsEnabled: boolean;
  /** 0 (off) or 4 / 6 / 8 (fill to target total racers; Phase 1 humans only, Phase 2 AI). */
  fillToRacers: number;
  rubberBand: boolean;
  /** Phase 3: AI skill profile applied when fillToRacers > 0 or a disconnected racer is taken over. */
  aiDifficulty: AiDifficulty;
  /** v0.2: enable light per-vehicle trait differences (false = pure cosmetic fair mode). */
  vehicleStatsEnabled: boolean;
  /** v0.2: single race or multi-track Grand Prix cup. */
  mode: GameMode;
  /** v0.2: ordered track IDs for Grand Prix mode. */
  gpTracks: string[];
  /** v0.3: unlock all cosmetic hats for instant party access (default true). */
  unlockAllCosmetics?: boolean;
  /** v1.2: track layout variant (normal / mirror / reverse). */
  layoutVariant?: 'normal' | 'mirror' | 'reverse';
  /** v1.2: stackable party rule mutators. */
  mutators?: MutatorId[];
}

export interface CupStandingRow {
  playerId: string;
  name: string;
  color: string;
  vehicleId: string;
  hatId: string;
  isAi: boolean;
  totalPoints: number;
  wins: number;
  lastRoundPoints: number;
  rank: number;
}

export interface CupState {
  id: string;
  roundIndex: number;
  totalRounds: number;
  trackIds: string[];
  finished: boolean;
  standings: CupStandingRow[];
}

export interface RoomPlayer {
  id: string;
  /** v0.2: persistent anonymous profile ID (optional for backwards compatibility). */
  profileId?: string;
  name: string;
  color: string;
  hatId: string;
  vehicleId: string;
  device: DeviceType;
  /** v0.4: optional team assignment for team_battle mode. */
  team?: TeamId;
  /** Mid-race joiners start as 'spectator' and are promoted to 'racer' on lobby/rematch. */
  role: PlayerRole;
  isHost: boolean;
  isAi: boolean;
  ready: boolean;
  connected: boolean;
  disconnectedAt?: number;
}

export interface RoomState {
  phase: RoomPhase;
  config: RoomConfig;
  players: RoomPlayer[];
  /** Track id currently being raced / showing results for. */
  activeTrackId: string;
  /** Server timestamp of the current race's GO! moment. */
  raceStartedAtServerTime?: number;
  /** Deadline after the first finisher's 15s finish grace window. */
  finishDeadlineServerTime?: number;
  /** v0.2: active or completed Grand Prix cup snapshot. */
  cup?: CupState;
  /** v1.2: active lobby map vote. */
  mapVote?: MapVoteState;
  /** v1.3: active Crown Chase state. */
  crown?: CrownState;
}

export interface RacerSnapshot {
  id: string;
  s: number;
  d: number;
  h: number;
  v: number;
  vy: number;
  vd: number;
  steer: number;
  lap: number;
  rank: number;
  nextCheckpointOrder: number;
  boostEnergy: number;
  posture: Posture;
  boosting: boolean;
  boostPadTimer: number;
  shieldTimer: number;
  spinTimer: number;
  stallTimer: number;
  startBurstTimer: number;
  heldItem: AnyItemId | null;
  /** v0.3: remaining charges on multi-use items (e.g. triple_drink = 3). */
  heldItemCharges?: number;
  /** Second held item slot (key 2; players can hold up to 2 items). */
  heldItem2?: AnyItemId | null;
  /** Remaining charges on the second held item slot. */
  heldItem2Charges?: number;
  /** Phase 2: item sealed during the 1.2s roulette roll (not yet usable). */
  pendingItem?: AnyItemId | null;
  /** Target slot (0 or 1) receiving the currently rolling item. */
  pendingItemSlot?: 0 | 1;
  /** Phase 2: server timestamp when the roulette roll completes. */
  itemRollEndsAtServerTime?: number | null;
  /** Phase 2: remaining seconds of energy-drink super sprint. */
  superSprintTimer?: number;
  /** Phase 2: true while drafting behind another racer (or shielded). */
  drafting?: boolean;
  /** Phase 2: racer id locked by slipstream_magnet, if any. */
  magnetTargetId?: string | null;
  /** Phase 2: remaining seconds of the active slipstream_magnet lock. */
  magnetTimer?: number;
  /** Phase 2: remaining seconds of incoming crosswind gust. */
  crosswindTimer?: number;
  /** Phase 2: remaining seconds of traffic-cone slow. */
  coneSlowTimer?: number;
  /** v0.3: remaining seconds of mud_slick slowdown. */
  mudSlowTimer?: number;
  lastProcessedSeq: number;
  lastItemUseSeq: number;
  finished: boolean;
  eliminated?: boolean;
  finishTimeMs?: number;
  connected: boolean;
  isAi: boolean;
  maxSpeedSeen: number;
  airTimeTotal: number;
  offroadTimeTotal: number;
  /** v0.2: lap timing and air-trick telemetry. */
  currentLapMs?: number;
  lastLapMs?: number | null;
  bestLapMs?: number | null;
  airTrickCount?: number;
  /** v1.2: bunny-hop dodge state & telemetry. */
  hopCooldownTimer?: number;
  hopCount?: number;
  perfectDodgeCount?: number;
  /** v1.3: mega bump & crown chase telemetry. */
  megaTimer?: number;
  crownScore?: number;
  /** v1.4: ghost_soda phase-through timer. */
  ghostTimer?: number;
  /** Space mecha status timers & active orbital weapon telemetry. */
  empLockTimer?: number;
  transAmTimer?: number;
  ifieldTimer?: number;
  funnelTimer?: number;
  funnelCharges?: number;
  stealthTimer?: number;
}

export interface WorldHazard {
  id: string;
  kind:
    | 'banana_peel'
    | 'traffic_cone'
    | 'decoy_box'
    | 'mud_slick'
    | 'peloton_bell'
    | 'spring_pad'
    | 'bazooka_rocket'
    | 'space_mine'
    | 'gravity_well'
    | 'decoy_pod';
  ownerId: string;
  targetId?: string;
  s: number;
  d: number;
  h: number;
  v: number;
  expiresAtServerTime: number;
}

export interface BoxState {
  id: string;
  active: boolean;
  respawnAtServerTime?: number;
}

export interface RaceResultRow {
  playerId: string;
  profileId?: string;
  name: string;
  color: string;
  vehicleId: string;
  hatId: string;
  rank: number;
  finishTimeMs: number | null;
  finished: boolean;
  disconnected: boolean;
  eliminated?: boolean;
  team?: TeamId;
  isAi: boolean;
  maxSpeedKmh: number;
  airTimeSec: number;
  /** v0.2: optional lap & Grand Prix summary fields. */
  bestLapMs?: number | null;
  airTrickCount?: number;
  pointsEarned?: number;
  totalPoints?: number;
  isNewPersonalBest?: boolean;
  isNewTrackRecord?: boolean;
}

export interface PartyAward {
  id: string;
  title: string;
  description: string;
  playerId: string;
  playerName: string;
  valueLabel: string;
}

// Client -> Server
export type C2SMessage =
  | {
      type: 'join';
      name: string;
      color: string;
      hatId: string;
      device: DeviceType;
      profileId?: string;
    }
  | { type: 'reconnect'; playerId: string; reconnectToken: string }
  | { type: 'ping'; clientTime: number }
  | { type: 'select_vehicle'; vehicleId: string }
  | { type: 'update_profile'; name?: string; color?: string; hatId?: string }
  | { type: 'ready'; ready: boolean }
  | {
      type: 'room_config';
      trackId: string;
      laps: number;
      itemsEnabled: boolean;
      fillToRacers: number;
      rubberBand: boolean;
      /** Optional for backward compatibility; omitted keeps the current/default difficulty. */
      aiDifficulty?: AiDifficulty;
      vehicleStatsEnabled?: boolean;
      mode?: GameMode;
      gpTracks?: string[];
      unlockAllCosmetics?: boolean;
      layoutVariant?: 'normal' | 'mirror' | 'reverse';
      mutators?: MutatorId[];
    }
  | { type: 'start_race' }
  | { type: 'cancel_countdown' }
  | { type: 'host_kick'; targetPlayerId: string }
  | { type: 'rematch' }
  | { type: 'return_to_lobby' }
  | { type: 'cast_vote'; candidateId: string }
  | { type: 'start_vote' }
  | { type: 'emote'; emoteId: EmoteId; bell?: boolean }
  | { type: 'cheer'; targetPlayerId: string }
  | { type: 'set_team'; targetPlayerId?: string; team: TeamId }
  | { type: 'tv_watch' }
  | { type: 'input'; data: PlayerInput };

// Server -> Client
export type S2CMessage =
  | {
      type: 'welcome';
      playerId: string;
      profileId?: string;
      reconnectToken: string;
      isHost: boolean;
      role: PlayerRole;
      room: RoomState;
      lanUrl: string;
      serverTime: number;
    }
  | { type: 'error'; code: string; message: string }
  | { type: 'pong'; clientTime: number; serverTime: number }
  | { type: 'room_update'; room: RoomState }
  | {
      type: 'race_countdown';
      startAtServerTime: number;
      countdownMs: number;
      trackId: string;
      seed: number;
    }
  | {
      type: 'snapshot';
      tick: number;
      serverTime: number;
      racers: RacerSnapshot[];
      worldItems: WorldHazard[];
      itemBoxes: BoxState[];
    }
  | {
      type: 'event';
      kind:
        | 'item_pickup'
        | 'item_hit'
        | 'boost_pad'
        | 'lap_complete'
        | 'finish'
        | 'boost_start'
        | 'boost_stall'
        | 'item_roll_start'
        | 'item_roll_ready'
        | 'item_use'
        | 'shield_break'
        | 'item_expire'
        | 'emote'
        | 'cheer'
        | 'air_trick'
        | 'perfect_landing'
        | 'new_record'
        | 'cup_complete'
        | 'countdown_cancelled'
        | 'player_kicked'
        | 'leader_warning'
        | 'player_eliminated'
        | 'chaos_event'
        | 'hop_dodge'
        | 'bounce_pad'
        | 'crown_steal'
        | 'sugar_pulse'
        | 'bazooka_lock'
        | 'explosion'
        | 'emp_pulse'
        | 'funnel_shot'
        | 'ifield_reflect'
        | 'stealth_break_lock'
        | 'emp_blocked';
      payload: Record<string, unknown>;
    }
  | {
      type: 'race_result';
      rankings: RaceResultRow[];
      awards: PartyAward[];
      cup?: CupState;
      teamBattle?: TeamBattleSummary;
      highlightReplay?: HighlightReplay;
    };

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

export const MAX_RACERS = 8;
export const MIN_LAPS = 1;
export const MAX_LAPS = 3;
export const ALLOWED_LAPS = [1, 2, 3] as const;
export const FILL_TO_RACERS_OPTIONS = [0, 4, 6, 8] as const;
export const DEFAULT_TRACK_ID = 'sunny_seaside';
export const DEFAULT_VEHICLE_ID = 'road_bike';
export const DEFAULT_GAME_MODE: GameMode = 'single';
export const GAME_MODES: readonly GameMode[] = [
  'single',
  'grand_prix',
  'elimination',
  'team_battle',
  'party_chaos',
  'time_trial',
  'crown_chase',
];
export const DEFAULT_GP_TRACKS: readonly string[] = [
  'sunny_seaside',
  'neon_city',
  'forest_trail',
  'snow_village',
];
export const GRAND_PRIX_POINTS: readonly number[] = [15, 12, 10, 8, 6, 4, 2, 1];
export const EMOTE_IDS: readonly EmoteId[] = ['laugh', 'cheer', 'fire', 'shock'];
export const EMOTE_ICONS: Record<EmoteId, string> = {
  laugh: '😂',
  cheer: '🎉',
  fire: '🔥',
  shock: '😱',
};
export const EMOTE_COOLDOWN_MS = 1500;
export const CHEER_COOLDOWN_MS = 1000;

export const DEFAULT_ROOM_CONFIG: RoomConfig = {
  trackId: DEFAULT_TRACK_ID,
  laps: 2,
  itemsEnabled: true,
  fillToRacers: 8,
  rubberBand: true,
  aiDifficulty: DEFAULT_AI_DIFFICULTY,
  vehicleStatsEnabled: true,
  mode: DEFAULT_GAME_MODE,
  gpTracks: [...DEFAULT_GP_TRACKS],
  layoutVariant: 'normal',
  mutators: [],
};

export function isAiDifficulty(value: unknown): value is AiDifficulty {
  return value === 'easy' || value === 'medium' || value === 'hard';
}

export function isGameMode(value: unknown): value is GameMode {
  return (
    value === 'single' ||
    value === 'grand_prix' ||
    value === 'elimination' ||
    value === 'team_battle' ||
    value === 'party_chaos' ||
    value === 'time_trial' ||
    value === 'crown_chase'
  );
}

export function isTeamId(value: unknown): value is TeamId {
  return value === 'red' || value === 'blue';
}

export function isEmoteId(value: unknown): value is EmoteId {
  return value === 'laugh' || value === 'cheer' || value === 'fire' || value === 'shock';
}

export interface LobbyStartReadiness {
  totalRacers: number;
  guestsTotal: number;
  guestsReady: number;
  unreadyCount: number;
  canStart: boolean;
}

/**
 * Check whether the host can start a race from the lobby.
 * When alone, the host may start immediately; when multiple human racers join,
 * every non-host connected human racer must be ready first.
 */
export function getLobbyStartReadiness(players: readonly RoomPlayer[]): LobbyStartReadiness {
  const racers = players
    .filter((player) => player.role === 'racer' && player.connected && !player.isAi)
    .slice(0, MAX_RACERS);
  const guests = racers.filter((player) => !player.isHost);
  const guestsReady = guests.filter((player) => player.ready).length;
  const unreadyCount = guests.length - guestsReady;
  return {
    totalRacers: racers.length,
    guestsTotal: guests.length,
    guestsReady,
    unreadyCount,
    canStart: racers.length >= 1 && unreadyCount === 0,
  };
}

export function pointsForRank(rank: number): number {
  if (!Number.isInteger(rank) || rank < 1) return 0;
  return GRAND_PRIX_POINTS[rank - 1] ?? 0;
}

/** 8-colour team palette matching the shared palette atlas (`palette_main.png` row 1). */
export const TEAM_COLORS: readonly string[] = [
  '#E63946', // racing red
  '#2476D6', // ocean blue
  '#FACC3C', // sun yellow
  '#40D6A0', // mint green
  '#FA8430', // vivid orange
  '#A246E8', // neon purple
  '#F660A8', // pink
  '#2CC6DE', // cyan
];

export const ITEM_IDS: readonly ItemId[] = [
  'energy_drink',
  'banana_peel',
  'traffic_cone',
  'crosswind_gust',
  'aero_shield',
  'slipstream_magnet',
  'peloton_bell',
  'decoy_box',
  'triple_drink',
  'mud_slick',
  'mega_bump',
  'item_swap',
  'spring_pad',
  'sugar_pulse',
  'magnet_confetti',
  'ghost_soda',
];

export const MECHA_ITEM_IDS: readonly MechaItemId[] = [
  'hyper_bazooka',
  'funnel_barrage',
  'ifield_shield',
  'emp_pulse',
  'trans_am',
  'space_mine',
  'gravity_well',
  'stealth_mirage',
];

export const ALL_ITEM_IDS: readonly AnyItemId[] = [...ITEM_IDS, ...MECHA_ITEM_IDS];

export function isMechaItemId(value: unknown): value is MechaItemId {
  return (
    value === 'hyper_bazooka' ||
    value === 'funnel_barrage' ||
    value === 'ifield_shield' ||
    value === 'emp_pulse' ||
    value === 'trans_am' ||
    value === 'space_mine' ||
    value === 'gravity_well' ||
    value === 'stealth_mirage'
  );
}

// v1.4: one-click lobby party presets
export interface PartyPreset {
  id: 'icebreaker' | 'chaos_night' | 'pro_cup' | 'tv_crown';
  mode: GameMode;
  trackId: string;
  laps: number;
  layoutVariant: 'normal' | 'mirror' | 'reverse';
  mutators: MutatorId[];
  vehicleStatsEnabled: boolean;
  itemsEnabled: boolean;
}

export const PARTY_PRESETS: readonly PartyPreset[] = [
  {
    id: 'icebreaker',
    mode: 'single',
    trackId: 'sunny_seaside',
    laps: 2,
    layoutVariant: 'normal',
    mutators: ['low_gravity'],
    vehicleStatsEnabled: false,
    itemsEnabled: true,
  },
  {
    id: 'chaos_night',
    mode: 'party_chaos',
    trackId: 'toy_factory',
    laps: 2,
    layoutVariant: 'normal',
    mutators: ['giant_hazards', 'double_items'],
    vehicleStatsEnabled: true,
    itemsEnabled: true,
  },
  {
    id: 'pro_cup',
    mode: 'grand_prix',
    trackId: 'west_lake',
    laps: 2,
    layoutVariant: 'mirror',
    mutators: ['turbo_boost'],
    vehicleStatsEnabled: true,
    itemsEnabled: true,
  },
  {
    id: 'tv_crown',
    mode: 'crown_chase',
    trackId: 'water_park',
    laps: 2,
    layoutVariant: 'normal',
    mutators: ['low_gravity', 'mystery_boxes'],
    vehicleStatsEnabled: false,
    itemsEnabled: true,
  },
];

export const POSTURES: readonly Posture[] = ['sit', 'sprint', 'tuck', 'air', 'spin', 'celebrate'];
export const ROOM_PHASES: readonly RoomPhase[] = ['lobby', 'countdown', 'racing', 'results'];
