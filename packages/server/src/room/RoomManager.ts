/**
 * Authoritative room state machine and arcade simulation driver (02 §3.2–3.3, §4.3).
 *
 * Phase flow: lobby -> countdown -> racing -> results -> lobby (or results -> countdown
 * on rematch).  The class is transport-agnostic: `receive(client, rawMessage)` accepts
 * raw JSON strings (from WebSocket) or plain objects, `disconnect(client)` handles
 * socket closes, and `tick(nowMs?)` is a deterministic manual simulation driver used
 * by unit tests and by the real interval driver (`start()`).
 */

import { randomBytes, randomUUID } from 'node:crypto';

import {
  AERO_SHIELD_DURATION_SEC,
  BANANA_LIFETIME_SEC,
  BANANA_SPEED_MULT,
  BANANA_SPIN_SEC,
  BAZOOKA_DIRECT_DD,
  BAZOOKA_DIRECT_DS,
  BAZOOKA_MAX_SEC,
  BAZOOKA_SPEED,
  BAZOOKA_SPEED_MULT,
  BAZOOKA_SPIN_SEC,
  BAZOOKA_SPLASH_DD,
  BAZOOKA_SPLASH_DS,
  BAZOOKA_SPLASH_PUSH_VD,
  BAZOOKA_SPLASH_SPEED_MULT,
  BAZOOKA_SPLASH_SPIN_SEC,
  BOOST_START_BURST_SEC,
  BOOST_START_STALL_SEC,
  BOOST_START_WINDOW_MS,
  CHAOS_EVENTS,
  CHAOS_EVENT_INTERVAL_SEC,
  CHAOS_RESPAWN_MS,
  CHEER_COOLDOWN_MS,
  CONE_ROLL_SPEED,
  CONE_SLOW_DURATION_SEC,
  CONE_SPEED_MULT,
  CONE_TRAVEL_DISTANCE,
  CONFETTI_BURST_SEC,
  CONFETTI_ENERGY_BONUS,
  CORNER_CHARGE_ENERGY_PER_SEC,
  CROSSWIND_GUST_DURATION_SEC,
  CROSSWIND_GUST_RANGE_M,
  CROWN_FRENZY_SEC,
  CROWN_IMMUNITY_SEC,
  CROWN_MATCH_SEC,
  CROWN_STEAL_DD,
  CROWN_STEAL_DS,
  CROWN_TARGET_SCORE,
  DECOY_BOX_LIFETIME_SEC,
  DECOY_BOX_SPEED_MULT,
  DECOY_BOX_SPIN_SEC,
  DECOY_POD_LIFETIME_SEC,
  DECOY_POD_SPEED_MULT,
  DECOY_POD_SPIN_SEC,
  DEFAULT_GP_TRACKS,
  DEFAULT_ROOM_CONFIG,
  DEFAULT_TRACK_ID,
  DEFAULT_VEHICLE_ID,
  DISCONNECT_TIMEOUT_SEC,
  DRAFT_ENERGY_PER_SEC,
  EMP_LOCK_SEC,
  EMP_RANGE_DD,
  EMP_RANGE_DS,
  EMP_SLOW_SPEED_MULT,
  EMP_SPIN_SEC,
  EMOTE_COOLDOWN_MS,
  ENERGY_DRINK_SUPER_SPRINT_SEC,
  FILL_TO_RACERS_OPTIONS,
  FINISH_GRACE_SEC,
  FUNNEL_CHARGES,
  FUNNEL_DURATION_SEC,
  FUNNEL_FIRE_INTERVAL_SEC,
  FUNNEL_RANGE_M,
  FUNNEL_SPEED_MULT,
  FUNNEL_SPIN_SEC,
  GHOST_MAX_FRAMES,
  GHOST_SAMPLE_HZ,
  GHOST_SODA_SEC,
  GIANT_HAZARD_SCALE,
  GRAVITY_WELL_LIFETIME_SEC,
  GRAVITY_WELL_PULL_FORCE,
  GRAVITY_WELL_RADIUS_DD,
  GRAVITY_WELL_RADIUS_DS,
  GRAVITY_WELL_SLOW_FACTOR,
  HIGHLIGHT_SAMPLE_HZ,
  HIGHLIGHT_WINDOW_SEC,
  HOP_CLEAR_MIN_H,
  HOP_DODGE_DD,
  HOP_DODGE_DS,
  HOP_DODGE_ENERGY,
  IFIELD_DURATION_SEC,
  ITEM_BOX_PICKUP_DD,
  ITEM_BOX_PICKUP_DS,
  ITEM_BOX_RESPAWN_MS,
  ITEM_ROLL_DURATION_MS,
  LAYOUT_VARIANTS,
  MAGNET_DURATION_SEC,
  MAGNET_RANGE_M,
  MAP_VOTE_DURATION_MS,
  MAX_LAPS,
  MAX_RACERS,
  MEGA_BUMP_SEC,
  MIN_LAPS,
  MUD_SLICK_HIT_DD,
  MUD_SLICK_LIFETIME_SEC,
  MUD_SLICK_SLOW_SEC,
  PELOTON_BELL_MAX_SEC,
  PELOTON_BELL_SPEED,
  PELOTON_BELL_SPEED_MULT,
  PELOTON_BELL_SPIN_SEC,
  SPACE_CHAOS_EVENTS,
  SPACE_MINE_BLAST_DD,
  SPACE_MINE_BLAST_DS,
  SPACE_MINE_LIFETIME_SEC,
  SPACE_MINE_SNAP_SPEED,
  SPACE_MINE_SPEED_MULT,
  SPACE_MINE_SPIN_SEC,
  SPACE_MINE_TRIGGER_DD,
  SPACE_MINE_TRIGGER_DS,
  SPACE_TRACK_ID,
  SPRING_PAD_LAUNCH_VY,
  SPRING_PAD_LIFETIME_SEC,
  SPRING_PAD_SPIN_SEC,
  START_COLLISION_GRACE_MS,
  STATIC_TRACK_IDS,
  STEALTH_MIRAGE_SEC,
  SUGAR_PULSE_PUSH_VD,
  SUGAR_PULSE_RANGE_DD,
  SUGAR_PULSE_RANGE_DS,
  TICK_RATE,
  TEAM_COLORS,
  TRANS_AM_SEC,
  TRIPLE_DRINK_BURST_SEC,
  TRIPLE_DRINK_CHARGES,
  computeDraft,
  computeProgress,
  computeRubberBand,
  computeTeamBattleScores,
  createSeedRng,
  createStartGrid,
  getCatalog,
  getDynamicObstaclePose,
  getLobbyStartReadiness,
  getTrackFeatures,
  getTrackMeta,
  getVehicleStats,
  isAiDifficulty,
  isCornerCharging,
  isEmoteId,
  isGameMode,
  isHatUnlocked,
  isLayoutVariant,
  isMutatorId,
  isTeamId,
  pointsForRank,
  quantizeGhostFrame,
  rankRacers,
  isPlayerSelectableVehicle,
  resolveEffectiveVehicleId,
  resolveRacerCollisions,
  rollChaosItem,
  rollItemForTrack,
  rollMechaChaosItem,
  sampleTrack,
  shortestSignedDeltaS,
  stepRacer,
  transformTrackMetaForVariant,
  type SeedRng,
  type BoxState,
  type C2SMessage,
  type CrownState,
  type CupStandingRow,
  type CupState,
  type GhostFrame,
  type HighlightFrame,
  type HighlightReplay,
  type AnyItemId,
  type ItemId,
  type LayoutVariant,
  type MapVoteCandidate,
  type MapVoteState,
  type MutatorId,
  type PartyAward,
  type PlayerInput,
  type PlayerRole,
  type RaceResultRow,
  type RacerSnapshot,
  type RacerState,
  type RoomConfig,
  type RoomPhase,
  type RoomPlayer,
  type RoomState,
  type S2CMessage,
  type TeamBattleSummary,
  type TrackMeta,
  type WorldHazard,
} from '@cycle-racing/shared';

import { AiDriver } from '../ai/AiDriver.js';
import { isValidUuid, MemoryStore, type PersistenceStore } from '../persistence/index.js';

export interface RoomClient {
  send(message: S2CMessage): void;
  close?(code?: number, reason?: string): void;
}

export interface RoomManagerOptions {
  /** Injectable wall clock (ms since epoch); defaults to Date.now. */
  now?: () => number;
  lanUrl?: string;
  /** Countdown duration before GO! (default 3000 ms; tests may shorten). */
  countdownMs?: number;
  /** Physics tick rate (default TICK_RATE = 30 Hz). */
  tickRate?: number;
  /** Snapshot broadcast interval (default 50 ms = 20 Hz). */
  snapshotIntervalMs?: number;
  /** Automatically start the real setInterval driver (index.ts passes true). */
  autoStart?: boolean;
  /** Optional persistence backend (defaults to zero-DB MemoryStore). */
  persistence?: PersistenceStore;
}

interface PlayerRecord {
  id: string;
  profileId: string;
  token: string;
  joinedAt: number;
  player: RoomPlayer;
  client?: RoomClient;
  lastInput: PlayerInput;
  /** Small FIFO queue so bursts of 2 inputs in one tick window play in exact order. */
  inputQueue: PlayerInput[];
  boostPressAt: number | null;
  disconnectHandled: boolean;
  lastEmoteAt: number;
  lastCheerAt: number;
  /** AI driver for AI seats and temporarily for disconnected humans. */
  ai?: AiDriver;
}

interface ActiveCup {
  id: string;
  trackIds: string[];
  roundIndex: number;
  finished: boolean;
  points: Map<string, number>;
  wins: Map<string, number>;
  lastRoundPoints: Map<string, number>;
  meta: Map<string, { name: string; color: string; vehicleId: string; hatId: string; isAi: boolean }>;
}

const SNAPSHOT_INTERVAL_MS_DEFAULT = 50;
const DEFAULT_HAT_ID = 'hat_crown';
const AI_HAT_POOL: readonly string[] = [
  'hat_crown',
  'hat_cap',
  'hat_helmet',
  'hat_bunny',
  '',
  '',
];

function defaultInput(seq = 0, itemUseSeq = 0): PlayerInput {
  return { seq, steer: 0, throttle: 1, brake: 0, boost: 0, itemUseSeq };
}

function finiteOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function pickDefaultVehicleId(): string {
  const vehicles = getCatalog().vehicles;
  return (
    vehicles.find((vehicle) => vehicle.id === DEFAULT_VEHICLE_ID)?.id ??
    vehicles[0]?.id ??
    DEFAULT_VEHICLE_ID
  );
}

export class RoomManager {
  private readonly nowFn: () => number;
  private readonly lanUrl: string;
  private readonly countdownMs: number;
  private readonly tickRate: number;
  private readonly stepMs: number;
  private readonly snapshotIntervalMs: number;

  private readonly records = new Map<string, PlayerRecord>();
  private readonly clientToPlayer = new Map<RoomClient, string>();
  private readonly persistence: PersistenceStore;

  private phase: RoomPhase = 'lobby';
  private config: RoomConfig = { ...DEFAULT_ROOM_CONFIG, gpTracks: [...DEFAULT_GP_TRACKS] };
  private activeTrackId: string = DEFAULT_ROOM_CONFIG.trackId;
  private activeCup: ActiveCup | undefined;
  private raceStartedAtServerTime: number | undefined;
  private finishDeadlineServerTime: number | undefined;
  private startAtServerTime: number | undefined;

  private racers: RacerState[] = [];
  private itemBoxes: BoxState[] = [];
  private worldItems: WorldHazard[] = [];
  private hazardMeta = new Map<string, { traveled: number }>();
  private careerCache = new Map<string, { matchesPlayed: number; wins: number; cupsWon: number }>();
  private tvClients = new Set<RoomClient>();
  private nextElimLap = 1;
  private chaosTimerSec = 0;
  private ghostAccMs = 0;
  private ghostBuffers = new Map<string, GhostFrame[]>();
  private hazardSeq = 0;
  private aiSeq = 0;
  private mapVote: MapVoteState | undefined;
  private dodgeAwarded = new Map<string, Set<string>>();
  private obstacleHitCooldown = new Map<string, number>();
  private funnelFireCooldown = new Map<string, number>();
  private ifieldReflectCooldown = new Map<string, number>();
  private crownState: CrownState | undefined;
  private highlightAccMs = 0;
  private highlightRing: HighlightFrame[] = [];
  private bestHighlight: { score: number; captionKey: HighlightReplay['captionKey']; focusPlayerId: string; frames: HighlightFrame[] } | null = null;
  private rng: SeedRng = createSeedRng(1);
  private lastResult: { rankings: RaceResultRow[]; awards: PartyAward[]; cup?: CupState; teamBattle?: TeamBattleSummary; highlightReplay?: HighlightReplay } | undefined;
  private prevBoostPad = new Map<string, boolean>();
  private prevLap = new Map<string, number>();
  private prevFinished = new Map<string, boolean>();

  private playerSeq = 0;
  private seedSeq = 0;
  private lastNowMs: number;
  private raceAccMs = 0;
  private raceClockMs = 0;
  private snapshotAccMs = 0;

  private interval: ReturnType<typeof setInterval> | null = null;
  private disposed = false;

  constructor(options: RoomManagerOptions = {}) {
    this.nowFn = options.now ?? (() => Date.now());
    this.lanUrl = options.lanUrl ?? 'http://localhost:3000';
    this.countdownMs = options.countdownMs ?? 3000;
    this.tickRate = options.tickRate ?? TICK_RATE;
    this.stepMs = 1000 / this.tickRate;
    this.snapshotIntervalMs = options.snapshotIntervalMs ?? SNAPSHOT_INTERVAL_MS_DEFAULT;
    this.persistence = options.persistence ?? new MemoryStore();
    this.lastNowMs = this.nowFn();
    if (options.autoStart) this.start();
  }

  // -------------------------------------------------------------------------
  // Public transport surface
  // -------------------------------------------------------------------------

  /** Handle a raw client message (JSON string, Buffer, or already-parsed object). */
  receive(client: RoomClient, raw: unknown): void {
    let message: unknown = raw;
    if (typeof raw === 'string' || Buffer.isBuffer(raw)) {
      const text = typeof raw === 'string' ? raw : raw.toString('utf8');
      try {
        message = JSON.parse(text);
      } catch {
        this.sendError(client, 'invalid_json', 'Malformed JSON message');
        return;
      }
    }
    if (!isRecord(message) || typeof message.type !== 'string') {
      this.sendError(client, 'invalid_message', 'Message must be an object with a string type');
      return;
    }
    const type = message.type;
    const record = this.recordForClient(client);
    switch (type) {
      case 'join':
        this.handleJoin(client, message);
        break;
      case 'reconnect':
        this.handleReconnect(client, message);
        break;
      case 'ping':
        this.send(client, {
          type: 'pong',
          clientTime: finiteOr(message.clientTime, 0),
          serverTime: this.now(),
        });
        break;
      case 'select_vehicle':
        this.handleSelectVehicle(client, record, message);
        break;
      case 'update_profile':
        this.handleUpdateProfile(client, record, message);
        break;
      case 'ready':
        this.handleReady(client, record, message);
        break;
      case 'room_config':
        this.handleRoomConfig(client, record, message);
        break;
      case 'start_race':
        this.handleStartRace(client, record);
        break;
      case 'cancel_countdown':
        this.handleCancelCountdown(client, record);
        break;
      case 'host_kick':
        this.handleHostKick(client, record, message);
        break;
      case 'rematch':
        this.handleRematch(client, record);
        break;
      case 'return_to_lobby':
        this.handleReturnToLobby(client, record);
        break;
      case 'cast_vote':
        this.handleCastVote(client, record, message);
        break;
      case 'start_vote':
        this.handleStartVote(client, record);
        break;
      case 'emote':
        this.handleEmote(client, record, message);
        break;
      case 'cheer':
        this.handleCheer(client, record, message);
        break;
      case 'set_team':
        this.handleSetTeam(client, record, message);
        break;
      case 'tv_watch':
        this.handleTvWatch(client);
        break;
      case 'input':
        this.handleInput(client, record, message);
        break;
      default:
        this.sendError(client, 'invalid_message', `Unknown message type "${type}"`);
    }
  }

  /** Handle a transport disconnect (WebSocket close/error). */
  disconnect(client: RoomClient): void {
    this.handleDisconnect(client);
  }

  /** Start the real interval driver (30 Hz tick accumulation). */
  start(): void {
    if (this.disposed || this.interval) return;
    this.interval = setInterval(() => this.tick(), Math.max(5, Math.round(this.stepMs)));
    this.interval.unref?.();
  }

  /** Stop the real interval driver. */
  stop(): void {
    if (this.interval) {
      clearInterval(this.interval);
      this.interval = null;
    }
  }

  /** Clear all timers and permanently stop the manager. */
  dispose(): void {
    this.stop();
    this.disposed = true;
  }

  // -------------------------------------------------------------------------
  // Introspection (tests / debugging)
  // -------------------------------------------------------------------------

  getRoomState(): RoomState {
    const players = [...this.records.values()]
      .map((record) => ({ ...record.player }))
      .sort((a, b) => {
        const ra = this.records.get(a.id);
        const rb = this.records.get(b.id);
        return (ra?.joinedAt ?? 0) - (rb?.joinedAt ?? 0) || a.id.localeCompare(b.id);
      });
    const state: RoomState = {
      phase: this.phase,
      config: {
        ...this.config,
        gpTracks: [...this.config.gpTracks],
        mutators: [...(this.config.mutators ?? [])],
        layoutVariant: this.config.layoutVariant ?? 'normal',
      },
      players,
      activeTrackId: this.activeTrackId,
    };
    if (this.mapVote) {
      state.mapVote = {
        ...this.mapVote,
        candidates: this.mapVote.candidates.map((c) => ({ ...c })),
        votes: { ...this.mapVote.votes },
      };
    }
    if (this.crownState) {
      state.crown = {
        ...this.crownState,
        scores: { ...this.crownState.scores },
      };
    }
    if (this.raceStartedAtServerTime !== undefined) {
      state.raceStartedAtServerTime = this.raceStartedAtServerTime;
    }
    if (this.finishDeadlineServerTime !== undefined) {
      state.finishDeadlineServerTime = this.finishDeadlineServerTime;
    }
    if (this.activeCup) {
      state.cup = this.buildCupState(this.activeCup);
    }
    return state;
  }

  getPersistence(): PersistenceStore {
    return this.persistence;
  }

  getTvWatcherCount(): number {
    return this.tvClients.size;
  }

  getPhase(): RoomPhase {
    return this.phase;
  }

  getRacers(): RacerState[] {
    return this.racers;
  }

  getItemBoxes(): BoxState[] {
    return this.itemBoxes;
  }

  /** Read-only copy of active hazards (for tests/diagnostics). */
  getWorldItems(): WorldHazard[] {
    return this.worldItems.map((item) => ({ ...item }));
  }

  getServerTime(): number {
    return this.now();
  }

  // -------------------------------------------------------------------------
  // Internal helpers
  // -------------------------------------------------------------------------

  private now(): number {
    return this.nowFn();
  }

  private send(client: RoomClient | undefined, message: S2CMessage): void {
    if (!client) return;
    try {
      client.send(message);
    } catch {
      // Client transport errors are isolated so one bad socket cannot crash the room.
    }
  }

  private sendError(client: RoomClient | undefined, code: string, message: string): void {
    this.send(client, { type: 'error', code, message });
  }

  private broadcast(message: S2CMessage): void {
    for (const record of this.records.values()) {
      if (record.client) this.send(record.client, message);
    }
    for (const tv of this.tvClients) {
      this.send(tv, message);
    }
  }

  private broadcastRoomUpdate(): void {
    this.broadcast({ type: 'room_update', room: this.getRoomState() });
  }

  private recordForClient(client: RoomClient): PlayerRecord | undefined {
    const id = this.clientToPlayer.get(client);
    return id ? this.records.get(id) : undefined;
  }

  private recordForPlayer(playerId: string): PlayerRecord | undefined {
    return this.records.get(playerId);
  }

  private racerFor(playerId: string): RacerState | undefined {
    return this.racers.find((racer) => racer.id === playerId);
  }

  private ensureHost(now: number): boolean {
    const connected = [...this.records.values()]
      .filter((record) => record.player.connected && !record.player.isAi)
      .sort((a, b) => a.joinedAt - b.joinedAt || a.id.localeCompare(b.id));
    const currentHost = connected.find((record) => record.player.isHost);
    if (currentHost) return false;
    let changed = false;
    for (const record of this.records.values()) {
      if (record.player.isHost) {
        record.player.isHost = false;
        changed = true;
      }
    }
    if (connected.length > 0) {
      connected[0].player.isHost = true;
      changed = true;
    }
    void now;
    return changed;
  }

  // -------------------------------------------------------------------------
  // C2S handlers: lobby & config
  // -------------------------------------------------------------------------

  private handleJoin(client: RoomClient, message: Record<string, unknown>): void {
    if (this.clientToPlayer.has(client)) {
      this.sendError(client, 'already_joined', 'This connection has already joined the room');
      return;
    }
    const now = this.now();
    if (this.phase === 'lobby') {
      const racerCount = [...this.records.values()].filter(
        (record) => record.player.role === 'racer',
      ).length;
      if (racerCount >= MAX_RACERS) {
        this.sendError(client, 'room_full', `Room is full (max ${MAX_RACERS} racers)`);
        return;
      }
    }
    const rawName = typeof message.name === 'string' ? message.name.trim().slice(0, 24) : '';
    const name = rawName || `Player${this.records.size + 1}`;
    const rawColor = typeof message.color === 'string' ? message.color.trim() : '';
    const color = /^#[0-9a-fA-F]{6}$/.test(rawColor)
      ? rawColor
      : TEAM_COLORS[this.records.size % TEAM_COLORS.length];
    const hatId =
      typeof message.hatId === 'string' ? message.hatId.trim().slice(0, 40) : DEFAULT_HAT_ID;
    const device = message.device === 'mobile' ? 'mobile' : 'pc';

    const id = `p${++this.playerSeq}`;
    const rawProfileId = typeof message.profileId === 'string' ? message.profileId.trim() : '';
    const profileId = isValidUuid(rawProfileId) ? rawProfileId : randomUUID();
    const token = randomBytes(16).toString('hex');
    const role: PlayerRole = this.phase === 'lobby' ? 'racer' : 'spectator';
    const anyOnlineHost = [...this.records.values()].some(
      (record) => record.player.isHost && record.player.connected,
    );
    // A new joiner becomes host when nobody online holds the host role in the
    // lobby (racers) OR on the results screen (spectator-host can rematch/return).
    const canClaimHost =
      !anyOnlineHost && (this.phase === 'lobby' || this.phase === 'results');
    const isHost = canClaimHost;
    if (isHost) {
      for (const other of this.records.values()) other.player.isHost = false;
    }
    const defaultVehicle = pickDefaultVehicleId();

    const player: RoomPlayer = {
      id,
      profileId,
      name,
      color,
      hatId,
      vehicleId: defaultVehicle,
      device,
      role,
      isHost,
      isAi: false,
      ready: false,
      connected: true,
    };
    const record: PlayerRecord = {
      id,
      profileId,
      token,
      joinedAt: now,
      player,
      client,
      lastInput: defaultInput(),
      inputQueue: [],
      boostPressAt: null,
      disconnectHandled: false,
      lastEmoteAt: 0,
      lastCheerAt: 0,
    };
    this.records.set(id, record);
    this.tvClients.delete(client);
    this.clientToPlayer.set(client, id);

    // Non-blocking profile sync off the simulation loop.
    void this.persistence
      .ensureProfile({
        profileId,
        displayName: name,
        preferredColor: color,
        preferredHatId: hatId,
        preferredVehicleId: defaultVehicle,
      })
      .then((profile) => {
        if (!this.disposed) {
          this.careerCache.set(profileId, {
            matchesPlayed: profile.matchesPlayed,
            wins: profile.wins,
            cupsWon: profile.cupsWon,
          });
        }
      })
      .catch((error) => {
        console.warn('[cycle-racing] ensureProfile failed:', error);
      });

    this.send(client, {
      type: 'welcome',
      playerId: id,
      profileId,
      reconnectToken: token,
      isHost,
      role,
      room: this.getRoomState(),
      lanUrl: this.lanUrl,
      serverTime: now,
    });

    // Mid-race joiners become spectators and immediately receive live state.
    if (this.phase === 'countdown' || this.phase === 'racing') {
      this.sendCountdownState(client);
      this.send(client, this.buildSnapshotMessage(now));
    } else if (this.phase === 'results' && this.lastResult) {
      this.send(client, { type: 'race_result', ...this.lastResult });
    }
    this.broadcastRoomUpdate();
  }

  private handleReconnect(client: RoomClient, message: Record<string, unknown>): void {
    if (this.clientToPlayer.has(client)) {
      this.sendError(client, 'already_joined', 'This connection has already joined the room');
      return;
    }
    const playerId = typeof message.playerId === 'string' ? message.playerId : '';
    const token = typeof message.reconnectToken === 'string' ? message.reconnectToken : '';
    const record = this.recordForPlayer(playerId);
    if (!record || !token || record.token !== token) {
      this.sendError(client, 'invalid_reconnect', 'Invalid playerId or reconnectToken');
      return;
    }
    const now = this.now();
    if (record.client && record.client !== client) {
      this.clientToPlayer.delete(record.client);
    }
    record.client = client;
    this.tvClients.delete(client);
    this.clientToPlayer.set(client, record.id);
    record.player.connected = true;
    delete record.player.disconnectedAt;
    record.disconnectHandled = false;
    const racer = this.racerFor(record.id);
    if (racer) racer.connected = true;
    // Reset input sequence baseline so a reloaded client (seq restarting near 0)
    // regains control immediately instead of being ignored as stale input.
    record.lastInput = defaultInput();
    record.inputQueue.length = 0;
    record.boostPressAt = null;
    if (racer) {
      racer.lastProcessedSeq = 0;
      racer.lastItemUseSeq = 0;
      racer.lastConsumedItemSeq = 0;
    }
    record.ai = undefined;
    // If the room lost its online host (e.g. everyone closed tabs at results),
    // promote the earliest connected human so rematch/return_to_lobby stays reachable.
    this.ensureHost(now);

    this.send(client, {
      type: 'welcome',
      playerId: record.id,
      profileId: record.profileId,
      reconnectToken: record.token,
      isHost: record.player.isHost,
      role: record.player.role,
      room: this.getRoomState(),
      lanUrl: this.lanUrl,
      serverTime: now,
    });
    if (this.phase === 'countdown' || this.phase === 'racing') {
      this.sendCountdownState(client);
      this.send(client, this.buildSnapshotMessage(now));
    } else if (this.phase === 'results' && this.lastResult) {
      this.send(client, { type: 'race_result', ...this.lastResult });
    }
    this.broadcastRoomUpdate();
  }

  private sendCountdownState(client: RoomClient): void {
    if (this.phase !== 'countdown' || this.startAtServerTime === undefined) return;
    this.send(client, {
      type: 'race_countdown',
      startAtServerTime: this.startAtServerTime,
      countdownMs: this.countdownMs,
      trackId: this.activeTrackId,
      seed: this.seedSeq,
    });
  }

  private handleSelectVehicle(
    client: RoomClient,
    record: PlayerRecord | undefined,
    message: Record<string, unknown>,
  ): void {
    if (!record) {
      this.sendError(client, 'not_joined', 'Join the room before selecting a vehicle');
      return;
    }
    if (this.phase !== 'lobby' && this.phase !== 'results') {
      this.sendError(client, 'invalid_phase', 'Cannot change vehicle during an active race');
      return;
    }
    const vehicleId = typeof message.vehicleId === 'string' ? message.vehicleId.trim() : '';
    const vehicles = getCatalog().vehicles;
    if (
      !vehicleId ||
      !isPlayerSelectableVehicle(vehicleId) ||
      (vehicles.length > 0 && !vehicles.some((v) => v.id === vehicleId))
    ) {
      this.sendError(client, 'invalid_vehicle', `Unknown vehicle id "${vehicleId}"`);
      return;
    }
    record.player.vehicleId = vehicleId;
    if (record.profileId) {
      void this.persistence
        .updateProfile(record.profileId, { preferredVehicleId: vehicleId })
        .catch(() => undefined);
    }
    this.broadcastRoomUpdate();
  }

  private handleUpdateProfile(
    client: RoomClient,
    record: PlayerRecord | undefined,
    message: Record<string, unknown>,
  ): void {
    if (!record) {
      this.sendError(client, 'not_joined', 'Join the room before updating profile');
      return;
    }
    if (this.phase !== 'lobby' && this.phase !== 'results') {
      this.sendError(client, 'invalid_phase', 'Cannot update profile during an active race');
      return;
    }
    const patch: { displayName?: string; preferredColor?: string; preferredHatId?: string } = {};
    let changed = false;
    if (typeof message.name === 'string') {
      const cleaned = message.name.trim().slice(0, 24);
      if (cleaned && cleaned !== record.player.name) {
        record.player.name = cleaned;
        patch.displayName = cleaned;
        changed = true;
      }
    }
    if (typeof message.color === 'string') {
      const cleaned = message.color.trim();
      if (/^#[0-9a-fA-F]{6}$/.test(cleaned) && cleaned !== record.player.color) {
        record.player.color = cleaned;
        patch.preferredColor = cleaned;
        changed = true;
      }
    }
    if (typeof message.hatId === 'string') {
      const cleaned = message.hatId.trim().slice(0, 40);
      if (cleaned !== record.player.hatId) {
        const progress = record.profileId ? this.careerCache.get(record.profileId) : null;
        if (!isHatUnlocked(cleaned, progress, this.config.unlockAllCosmetics !== false)) {
          this.sendError(client, 'hat_locked', `Hat "${cleaned}" is locked until its milestone is reached`);
          return;
        }
        record.player.hatId = cleaned;
        patch.preferredHatId = cleaned;
        changed = true;
      }
    }
    if (changed) {
      if (record.profileId) {
        void this.persistence.updateProfile(record.profileId, patch).catch(() => undefined);
      }
      this.broadcastRoomUpdate();
    }
  }

  private handleReady(
    client: RoomClient,
    record: PlayerRecord | undefined,
    message: Record<string, unknown>,
  ): void {
    if (!record) {
      this.sendError(client, 'not_joined', 'Join the room before readying up');
      return;
    }
    if (typeof message.ready !== 'boolean') {
      this.sendError(client, 'invalid_message', 'ready must be a boolean');
      return;
    }
    if (this.phase !== 'lobby') {
      this.sendError(client, 'invalid_phase', 'Ready state can only change in the lobby');
      return;
    }
    record.player.ready = message.ready;
    this.broadcastRoomUpdate();
  }

  private handleRoomConfig(
    client: RoomClient,
    record: PlayerRecord | undefined,
    message: Record<string, unknown>,
  ): void {
    if (!record) {
      this.sendError(client, 'not_joined', 'Join the room before changing configuration');
      return;
    }
    if (!record.player.isHost) {
      this.sendError(client, 'not_host', 'Only the host can change room configuration');
      return;
    }
    if (this.phase !== 'lobby') {
      this.sendError(client, 'invalid_phase', 'Room configuration can only change in the lobby');
      return;
    }
    const trackId = message.trackId;
    const laps = message.laps;
    const itemsEnabled = message.itemsEnabled;
    const fillToRacers = message.fillToRacers;
    const rubberBand = message.rubberBand;
    const aiDifficulty =
      message.aiDifficulty === undefined ? this.config.aiDifficulty : message.aiDifficulty;
    const vehicleStatsEnabled =
      message.vehicleStatsEnabled === undefined
        ? this.config.vehicleStatsEnabled
        : message.vehicleStatsEnabled;
    const unlockAllCosmetics =
      message.unlockAllCosmetics === undefined
        ? this.config.unlockAllCosmetics
        : message.unlockAllCosmetics;
    const mode = message.mode === undefined ? this.config.mode : message.mode;
    const rawGpTracks = message.gpTracks === undefined ? this.config.gpTracks : message.gpTracks;
    const rawVariant =
      message.layoutVariant === undefined
        ? (this.config.layoutVariant ?? 'normal')
        : message.layoutVariant;
    const rawMutators =
      message.mutators === undefined ? (this.config.mutators ?? []) : message.mutators;
    const variantValid = isLayoutVariant(rawVariant);
    const mutatorsValid =
      Array.isArray(rawMutators) &&
      rawMutators.every((m) => isMutatorId(m));
    const uniqueMutators: MutatorId[] = mutatorsValid
      ? [...new Set(rawMutators as MutatorId[])]
      : [];
    let trackValid = false;
    if (typeof trackId === 'string' && trackId.length > 0) {
      try {
        getTrackMeta(trackId);
        trackValid = true;
      } catch {
        trackValid = false;
      }
    }
    const maxGpTracks = Math.max(12, STATIC_TRACK_IDS.length);
    let gpTracksValid =
      Array.isArray(rawGpTracks) && rawGpTracks.length >= 1 && rawGpTracks.length <= maxGpTracks;
    const sanitizedGpTracks: string[] = [];
    if (gpTracksValid && Array.isArray(rawGpTracks)) {
      for (const tid of rawGpTracks) {
        if (typeof tid !== 'string' || tid.length === 0) {
          gpTracksValid = false;
          break;
        }
        try {
          getTrackMeta(tid);
          sanitizedGpTracks.push(tid);
        } catch {
          gpTracksValid = false;
          break;
        }
      }
    }
    const lapsValid =
      typeof laps === 'number' && Number.isInteger(laps) && laps >= MIN_LAPS && laps <= MAX_LAPS;
    const fillValid =
      typeof fillToRacers === 'number' &&
      Number.isInteger(fillToRacers) &&
      (FILL_TO_RACERS_OPTIONS as readonly number[]).includes(fillToRacers);
    if (
      !trackValid ||
      !lapsValid ||
      typeof itemsEnabled !== 'boolean' ||
      !fillValid ||
      typeof rubberBand !== 'boolean' ||
      !isAiDifficulty(aiDifficulty) ||
      typeof vehicleStatsEnabled !== 'boolean' ||
      (unlockAllCosmetics !== undefined && typeof unlockAllCosmetics !== 'boolean') ||
      !isGameMode(mode) ||
      !gpTracksValid ||
      !variantValid ||
      !mutatorsValid
    ) {
      this.sendError(client, 'invalid_room_config', 'Invalid room configuration values');
      return;
    }
    this.config = {
      trackId: trackId as string,
      laps: laps as number,
      itemsEnabled: itemsEnabled as boolean,
      fillToRacers: fillToRacers as number,
      rubberBand: rubberBand as boolean,
      aiDifficulty,
      vehicleStatsEnabled,
      mode,
      gpTracks: sanitizedGpTracks,
      ...(unlockAllCosmetics !== undefined ? { unlockAllCosmetics } : {}),
      layoutVariant: rawVariant as LayoutVariant,
      mutators: uniqueMutators,
    };
    this.broadcastRoomUpdate();
  }

  private handleStartVote(client: RoomClient, record: PlayerRecord | undefined): void {
    if (!record) {
      this.sendError(client, 'not_joined', 'Join the room first');
      return;
    }
    if (!record.player.isHost) {
      this.sendError(client, 'not_host', 'Only the host can start a map vote');
      return;
    }
    if (this.phase !== 'lobby') {
      this.sendError(client, 'invalid_phase', 'Map vote is only available in the lobby');
      return;
    }
    this.beginMapVote(this.now());
  }

  private handleCastVote(
    client: RoomClient,
    record: PlayerRecord | undefined,
    message: Record<string, unknown>,
  ): void {
    if (!record) {
      this.sendError(client, 'not_joined', 'Join the room before voting');
      return;
    }
    if (this.phase !== 'lobby' || !this.mapVote || !this.mapVote.active) {
      this.sendError(client, 'no_active_vote', 'No map vote is currently active');
      return;
    }
    const candidateId = message.candidateId;
    if (
      typeof candidateId !== 'string' ||
      !this.mapVote.candidates.some((c) => c.id === candidateId)
    ) {
      this.sendError(client, 'invalid_vote', 'Invalid vote candidate');
      return;
    }
    this.mapVote.votes[record.id] = candidateId;
    this.broadcastRoomUpdate();
  }

  private beginMapVote(now: number): void {
    const publicTracks = getCatalog()
      .tracks.filter((t) => t.hidden !== true)
      .map((t) => t.id);
    if (publicTracks.length === 0) return;
    const pool = [...publicTracks];
    const candidates: MapVoteCandidate[] = [];
    const pickCount = Math.min(3, pool.length);
    for (let i = 0; i < pickCount; i++) {
      const idx = Math.floor(Math.random() * pool.length);
      const trackId = pool.splice(idx, 1)[0]!;
      const layoutVariant: LayoutVariant =
        LAYOUT_VARIANTS[Math.floor(Math.random() * LAYOUT_VARIANTS.length)] ?? 'normal';
      candidates.push({
        id: `vote_${i + 1}`,
        trackId,
        layoutVariant,
      });
    }
    this.mapVote = {
      active: true,
      endsAtServerTime: now + MAP_VOTE_DURATION_MS,
      candidates,
      votes: {},
    };
    this.broadcastRoomUpdate();
  }

  private checkMapVoteExpiry(now: number): void {
    if (!this.mapVote || !this.mapVote.active) return;
    if (now < this.mapVote.endsAtServerTime) return;
    const counts = new Map<string, number>();
    for (const c of this.mapVote.candidates) counts.set(c.id, 0);
    for (const cid of Object.values(this.mapVote.votes)) {
      if (counts.has(cid)) counts.set(cid, (counts.get(cid) ?? 0) + 1);
    }
    let best: MapVoteCandidate = this.mapVote.candidates[0]!;
    let bestVotes = -1;
    for (const c of this.mapVote.candidates) {
      const v = counts.get(c.id) ?? 0;
      if (v > bestVotes) {
        bestVotes = v;
        best = c;
      }
    }
    this.mapVote.active = false;
    this.mapVote.winnerId = best.id;
    this.config = {
      ...this.config,
      trackId: best.trackId,
      layoutVariant: best.layoutVariant,
    };
    this.activeTrackId = best.trackId;
    this.broadcastRoomUpdate();
  }

  private handleStartRace(client: RoomClient, record: PlayerRecord | undefined): void {
    if (!record) {
      this.sendError(client, 'not_joined', 'Join the room before starting a race');
      return;
    }
    if (!record.player.isHost) {
      this.sendError(client, 'not_host', 'Only the host can start the race');
      return;
    }
    if (this.phase !== 'lobby') {
      this.sendError(client, 'invalid_phase', 'Race can only start from the lobby');
      return;
    }
    const participants = [...this.records.values()]
      .filter((entry) => entry.player.role === 'racer' && entry.player.connected && !entry.player.isAi)
      .slice(0, MAX_RACERS);
    if (participants.length === 0) {
      this.sendError(client, 'not_enough_racers', 'At least one connected racer is required');
      return;
    }
    const readiness = getLobbyStartReadiness(participants.map((entry) => entry.player));
    if (readiness.unreadyCount > 0) {
      this.sendError(
        client,
        'players_not_ready',
        `Waiting for ${readiness.unreadyCount} player(s) to get ready`,
      );
      return;
    }
    if (this.config.mode === 'grand_prix') {
      const tracks =
        this.config.gpTracks.length > 0 ? [...this.config.gpTracks] : [...DEFAULT_GP_TRACKS];
      this.activeCup = {
        id: randomUUID(),
        trackIds: tracks,
        roundIndex: 0,
        finished: false,
        points: new Map(),
        wins: new Map(),
        lastRoundPoints: new Map(),
        meta: new Map(),
      };
    } else {
      this.activeCup = undefined;
    }
    this.beginCountdown(participants, this.now());
  }

  private handleCancelCountdown(client: RoomClient, record: PlayerRecord | undefined): void {
    if (!record) {
      this.sendError(client, 'not_joined', 'Join the room first');
      return;
    }
    if (!record.player.isHost) {
      this.sendError(client, 'not_host', 'Only the host can cancel countdown');
      return;
    }
    if (this.phase !== 'countdown') {
      this.sendError(client, 'invalid_phase', 'Countdown is not active');
      return;
    }
    for (const [id, entry] of [...this.records.entries()]) {
      if (entry.player.isAi) this.records.delete(id);
    }
    this.phase = 'lobby';
    this.racers = [];
    this.itemBoxes = [];
    this.worldItems = [];
    this.startAtServerTime = undefined;
    this.raceStartedAtServerTime = undefined;
    this.finishDeadlineServerTime = undefined;
    this.activeCup = undefined;
    this.activeTrackId = this.config.trackId;
    this.broadcast({
      type: 'event',
      kind: 'countdown_cancelled',
      payload: { byPlayerId: record.id },
    });
    this.broadcastRoomUpdate();
  }

  private handleHostKick(
    client: RoomClient,
    record: PlayerRecord | undefined,
    message: Record<string, unknown>,
  ): void {
    if (!record) {
      this.sendError(client, 'not_joined', 'Join the room first');
      return;
    }
    if (!record.player.isHost) {
      this.sendError(client, 'not_host', 'Only the host can kick players');
      return;
    }
    if (this.phase !== 'lobby' && this.phase !== 'results') {
      this.sendError(client, 'invalid_phase', 'Cannot kick players during an active race');
      return;
    }
    const targetId = typeof message.targetPlayerId === 'string' ? message.targetPlayerId : '';
    if (!targetId || targetId === record.id) {
      this.sendError(client, 'invalid_target', 'Invalid target player to kick');
      return;
    }
    const target = this.records.get(targetId);
    if (!target || target.player.isAi) {
      this.sendError(client, 'invalid_target', 'Target player not found');
      return;
    }
    const targetClient = target.client;
    if (targetClient) {
      this.send(targetClient, {
        type: 'event',
        kind: 'player_kicked',
        payload: { playerId: targetId, reason: 'host_kick' },
      });
      this.sendError(targetClient, 'kicked', 'Removed from room by host');
      this.clientToPlayer.delete(targetClient);
      try {
        targetClient.close?.(4001, 'kicked');
      } catch {
        /* ignore close errors */
      }
    }
    this.records.delete(targetId);
    this.broadcastRoomUpdate();
  }

  private handleEmote(
    client: RoomClient,
    record: PlayerRecord | undefined,
    message: Record<string, unknown>,
  ): void {
    if (!record) {
      this.sendError(client, 'not_joined', 'Join the room first');
      return;
    }
    const emoteId = message.emoteId;
    if (!isEmoteId(emoteId)) {
      this.sendError(client, 'invalid_message', 'Invalid emoteId');
      return;
    }
    const now = this.now();
    if (record.lastEmoteAt > 0 && now - record.lastEmoteAt < EMOTE_COOLDOWN_MS) {
      return;
    }
    record.lastEmoteAt = now;
    const bell = message.bell === true;
    this.broadcast({
      type: 'event',
      kind: 'emote',
      payload: {
        playerId: record.id,
        name: record.player.name,
        emoteId,
        bell,
      },
    });
  }

  private handleCheer(
    client: RoomClient,
    record: PlayerRecord | undefined,
    message: Record<string, unknown>,
  ): void {
    if (!record) {
      this.sendError(client, 'not_joined', 'Join the room first');
      return;
    }
    const targetPlayerId =
      typeof message.targetPlayerId === 'string' ? message.targetPlayerId : '';
    if (!targetPlayerId || !this.records.has(targetPlayerId)) {
      return;
    }
    const now = this.now();
    if (record.lastCheerAt > 0 && now - record.lastCheerAt < CHEER_COOLDOWN_MS) {
      return;
    }
    record.lastCheerAt = now;
    this.broadcast({
      type: 'event',
      kind: 'cheer',
      payload: {
        fromPlayerId: record.id,
        fromName: record.player.name,
        targetPlayerId,
      },
    });
  }

  private handleSetTeam(
    client: RoomClient,
    record: PlayerRecord | undefined,
    message: Record<string, unknown>,
  ): void {
    if (!record) {
      this.sendError(client, 'not_joined', 'Join the room first');
      return;
    }
    if (this.phase !== 'lobby') {
      this.sendError(client, 'invalid_phase', 'Teams can only change in the lobby');
      return;
    }
    const team = message.team;
    if (!isTeamId(team)) {
      this.sendError(client, 'invalid_message', 'Invalid team id');
      return;
    }
    const targetId =
      typeof message.targetPlayerId === 'string' && message.targetPlayerId.trim()
        ? message.targetPlayerId.trim()
        : record.id;
    if (targetId !== record.id && !record.player.isHost) {
      this.sendError(client, 'not_host', 'Only the host can reassign other players');
      return;
    }
    const target = this.recordForPlayer(targetId);
    if (!target) {
      this.sendError(client, 'player_not_found', 'Target player not found');
      return;
    }
    target.player.team = team;
    this.broadcastRoomUpdate();
  }

  private handleTvWatch(client: RoomClient): void {
    if (this.clientToPlayer.has(client)) {
      this.sendError(
        client,
        'already_joined',
        'Active player connections cannot switch to TV watch mode on the same socket',
      );
      return;
    }
    this.tvClients.add(client);
    const now = this.now();
    this.send(client, { type: 'room_update', room: this.getRoomState() });
    if (this.phase === 'countdown' || this.phase === 'racing') {
      this.sendCountdownState(client);
      this.send(client, this.buildSnapshotMessage(now));
    } else if (this.phase === 'results' && this.lastResult) {
      this.send(client, { type: 'race_result', ...this.lastResult });
    }
  }

  private handleRematch(client: RoomClient, record: PlayerRecord | undefined): void {
    if (!record) {
      this.sendError(client, 'not_joined', 'Join the room first');
      return;
    }
    if (!record.player.isHost) {
      this.sendError(client, 'not_host', 'Only the host can start a rematch');
      return;
    }
    if (this.phase !== 'results') {
      this.sendError(client, 'invalid_phase', 'Rematch is only available from the results screen');
      return;
    }
    const now = this.now();
    const continuingCup = this.activeCup && !this.activeCup.finished;
    if (continuingCup && this.activeCup) {
      this.activeCup.roundIndex += 1;
      // Preserve existing AI roster IDs during a cup so cumulative points stay attached.
      for (const [id, entry] of [...this.records.entries()]) {
        if (!entry.player.connected && !entry.player.isAi) {
          this.records.delete(id);
          if (entry.client) this.clientToPlayer.delete(entry.client);
        }
      }
      let racerCount = 0;
      for (const entry of this.records.values()) {
        if (entry.player.role === 'racer') racerCount += 1;
      }
      for (const entry of this.records.values()) {
        if (entry.player.role === 'spectator' && racerCount < MAX_RACERS) {
          entry.player.role = 'racer';
          racerCount += 1;
        }
        entry.player.ready = entry.player.isAi;
      }
      this.ensureHost(now);
    } else {
      this.promoteSpectatorsAndDropDisconnected(now);
      if (this.config.mode === 'grand_prix') {
        const tracks =
          this.config.gpTracks.length > 0 ? [...this.config.gpTracks] : [...DEFAULT_GP_TRACKS];
        this.activeCup = {
          id: randomUUID(),
          trackIds: tracks,
          roundIndex: 0,
          finished: false,
          points: new Map(),
          wins: new Map(),
          lastRoundPoints: new Map(),
          meta: new Map(),
        };
      } else {
        this.activeCup = undefined;
      }
    }
    const participants = [...this.records.values()]
      .filter((entry) => entry.player.role === 'racer' && entry.player.connected && !entry.player.isAi)
      .slice(0, MAX_RACERS);
    if (participants.length === 0) {
      this.sendError(client, 'not_enough_racers', 'At least one connected racer is required');
      return;
    }
    this.beginCountdown(participants, now, Boolean(continuingCup));
  }

  private handleReturnToLobby(client: RoomClient, record: PlayerRecord | undefined): void {
    if (!record) {
      this.sendError(client, 'not_joined', 'Join the room first');
      return;
    }
    if (!record.player.isHost) {
      this.sendError(client, 'not_host', 'Only the host can return to the lobby');
      return;
    }
    if (this.phase !== 'results') {
      this.sendError(client, 'invalid_phase', 'Return to lobby is only available from the results screen');
      return;
    }
    const now = this.now();
    this.promoteSpectatorsAndDropDisconnected(now);
    this.phase = 'lobby';
    this.racers = [];
    this.itemBoxes = [];
    this.worldItems = [];
    this.lastResult = undefined;
    this.activeCup = undefined;
    this.crownState = undefined;
    this.finishDeadlineServerTime = undefined;
    this.raceStartedAtServerTime = undefined;
    this.startAtServerTime = undefined;
    this.activeTrackId = this.config.trackId;
    this.beginMapVote(now);
  }

  private handleInput(
    client: RoomClient,
    record: PlayerRecord | undefined,
    message: Record<string, unknown>,
  ): void {
    if (!record) {
      this.sendError(client, 'not_joined', 'Join the room before sending input');
      return;
    }
    const data = message.data;
    if (!isRecord(data)) {
      this.sendError(client, 'invalid_input', 'input.data must be an object');
      return;
    }
    const seq = data.seq;
    const steer = data.steer;
    const throttle = data.throttle;
    const brake = data.brake;
    const boost = data.boost;
    const hop = data.hop;
    const itemUseSeq = data.itemUseSeq;
    const itemUseSlot = data.itemUseSlot;
    const isBit = (v: unknown) => v === 0 || v === 1;
    if (
      typeof seq !== 'number' ||
      !Number.isFinite(seq) ||
      typeof steer !== 'number' ||
      !Number.isFinite(steer) ||
      !isBit(throttle) ||
      !isBit(brake) ||
      !isBit(boost) ||
      (hop !== undefined && !isBit(hop)) ||
      typeof itemUseSeq !== 'number' ||
      !Number.isFinite(itemUseSeq) ||
      itemUseSeq < 0 ||
      (itemUseSlot !== undefined && itemUseSlot !== 0 && itemUseSlot !== 1)
    ) {
      this.sendError(client, 'invalid_input', 'Invalid player input payload');
      return;
    }
    const normalized: PlayerInput = {
      seq,
      steer: clamp(steer, -1, 1),
      throttle: throttle as 0 | 1,
      brake: brake as 0 | 1,
      boost: boost as 0 | 1,
      ...(hop !== undefined ? { hop: hop as 0 | 1 } : {}),
      itemUseSeq,
      ...(itemUseSlot !== undefined ? { itemUseSlot: itemUseSlot as 0 | 1 } : {}),
    };
    // Countdown boost-start window: latch the first boost press timestamp.
    if (this.phase === 'countdown' && normalized.boost === 1 && record.boostPressAt === null) {
      record.boostPressAt = this.now();
    }
    // Stale or duplicate input sequence: keep the newest state, but never lose a newer itemUseSeq.
    if (record.lastInput.seq > 0 && normalized.seq <= record.lastInput.seq) {
      if (normalized.itemUseSeq > record.lastInput.itemUseSeq) {
        record.lastInput = {
          ...record.lastInput,
          itemUseSeq: normalized.itemUseSeq,
          itemUseSlot: normalized.itemUseSlot,
        };
      }
      return;
    }
    record.lastInput = normalized;
    if (this.phase === 'racing' && !record.player.isAi) {
      record.inputQueue.push(normalized);
      if (record.inputQueue.length > 4) {
        record.inputQueue.splice(0, record.inputQueue.length - 4);
      }
    }
  }

  private handleDisconnect(client: RoomClient): void {
    this.tvClients.delete(client);
    const record = this.recordForClient(client);
    if (!record) return;
    const now = this.now();
    this.clientToPlayer.delete(client);
    record.client = undefined;
    record.player.connected = false;
    record.player.disconnectedAt = now;
    const racer = this.racerFor(record.id);
    if (racer) racer.connected = false;

    if (this.phase === 'lobby') {
      // Lobby: remove immediately and transfer host right away if needed.
      this.records.delete(record.id);
      if (record.player.isHost) this.ensureHost(now);
      this.broadcastRoomUpdate();
      return;
    }
    if (this.phase === 'results') {
      // Results: keep row for the leaderboard, transfer host immediately if host left.
      if (record.player.isHost) this.ensureHost(now);
      this.broadcastRoomUpdate();
      return;
    }
    // Countdown / racing: hold seat on AI auto-cruise for DISCONNECT_TIMEOUT_SEC;
    // host migration happens in checkDisconnectTimeouts once the timeout expires.
    this.broadcastRoomUpdate();
  }

  private checkDisconnectTimeouts(serverNow: number): void {
    let changed = false;
    for (const record of this.records.values()) {
      if (record.player.connected || record.disconnectHandled) continue;
      const disconnectedAt = record.player.disconnectedAt;
      if (disconnectedAt === undefined) continue;
      if (serverNow - disconnectedAt < DISCONNECT_TIMEOUT_SEC * 1000) continue;
      record.disconnectHandled = true;
      if (record.player.isHost) {
        if (this.ensureHost(serverNow)) changed = true;
      }
    }
    if (changed) this.broadcastRoomUpdate();
  }

  private promoteSpectatorsAndDropDisconnected(now: number): void {
    for (const [id, record] of [...this.records.entries()]) {
      if (!record.player.connected || record.player.isAi) {
        this.records.delete(id);
        if (record.client) this.clientToPlayer.delete(record.client);
      }
    }
    let racerCount = 0;
    for (const record of this.records.values()) {
      if (record.player.role === 'racer') racerCount += 1;
    }
    for (const record of this.records.values()) {
      if (record.player.role === 'spectator' && racerCount < MAX_RACERS) {
        record.player.role = 'racer';
        racerCount += 1;
      }
      record.player.ready = false;
    }
    this.ensureHost(now);
  }

  // -------------------------------------------------------------------------
  // Simulation & round lifecycle
  // -------------------------------------------------------------------------

  /** Manual simulation driver: advance fixed steps & emit snapshots up to `nowOverride`. */
  tick(nowOverride?: number): void {
    const now = nowOverride ?? this.now();
    if (now <= this.lastNowMs) return;
    let cursor = this.lastNowMs;
    const target = now;
    this.lastNowMs = now;

    if (this.phase === 'lobby') {
      this.checkMapVoteExpiry(target);
      return;
    }

    if (this.phase === 'countdown' && this.startAtServerTime !== undefined) {
      const goTime = this.startAtServerTime;
      this.checkDisconnectTimeouts(target);
      if (target >= goTime) {
        this.emitTimedSnapshots(cursor, goTime, goTime);
        this.beginRacing(goTime);
        cursor = goTime;
      } else {
        this.emitTimedSnapshots(cursor, target, target);
        return;
      }
    }

    if (this.phase === 'racing') {
      this.raceAccMs += Math.max(0, target - cursor);
      const baseTime = this.startAtServerTime ?? this.raceStartedAtServerTime ?? cursor;
      while (this.phase === 'racing' && this.raceAccMs >= this.stepMs - 1e-6) {
        this.raceAccMs -= this.stepMs;
        this.raceClockMs += this.stepMs;
        const stepServerTime = baseTime + this.raceClockMs;
        this.stepRacing(stepServerTime);
        if (this.phase !== 'racing') break;
        this.snapshotAccMs += this.stepMs;
        if (this.snapshotAccMs >= this.snapshotIntervalMs - 1e-6) {
          this.snapshotAccMs -= this.snapshotIntervalMs;
          this.broadcast(this.buildSnapshotMessage(stepServerTime));
        }
      }
      cursor = target;
    }

    if (this.phase === 'results') {
      this.emitTimedSnapshots(cursor, target, target);
    }
  }

  private emitTimedSnapshots(fromMs: number, toMs: number, serverTime: number): void {
    if (toMs <= fromMs) return;
    this.snapshotAccMs += toMs - fromMs;
    while (this.snapshotAccMs >= this.snapshotIntervalMs - 1e-6) {
      this.snapshotAccMs -= this.snapshotIntervalMs;
      this.broadcast(this.buildSnapshotMessage(serverTime));
    }
  }

  private beginRacing(goTime: number): void {
    this.phase = 'racing';
    this.raceStartedAtServerTime = goTime;
    this.raceClockMs = 0;
    this.raceAccMs = 0;
    this.snapshotAccMs = 0;

    for (const racer of this.racers) {
      const record = this.recordForPlayer(racer.id);
      if (!record) continue;
      record.inputQueue.length = 0;
      const pressedAt = record.boostPressAt;
      if (pressedAt === null) continue;
      if (pressedAt >= goTime - BOOST_START_WINDOW_MS) {
        // Inside the window (including presses just after GO before this tick).
        racer.startBurstTimer = BOOST_START_BURST_SEC;
        this.broadcast({
          type: 'event',
          kind: 'boost_start',
          payload: { playerId: racer.id },
        });
      } else {
        racer.stallTimer = BOOST_START_STALL_SEC;
        this.broadcast({
          type: 'event',
          kind: 'boost_stall',
          payload: { playerId: racer.id },
        });
      }
      record.boostPressAt = null;
    }
    this.broadcastRoomUpdate();
  }

  private updateItemBoxes(serverNow: number): void {
    for (const box of this.itemBoxes) {
      if (!box.active && box.respawnAtServerTime !== undefined && serverNow >= box.respawnAtServerTime) {
        box.active = true;
        delete box.respawnAtServerTime;
      }
    }
  }

  private stepRacing(stepServerTime: number): void {
    this.checkDisconnectTimeouts(stepServerTime);
    this.updateItemBoxes(stepServerTime);

    const meta = this.metaForActiveTrack();
    const dt = 1 / this.tickRate;
    const laps = this.config.laps;
    const totalLength = meta.totalLength;
    const ranked = rankRacers(this.racers, totalLength);
    const rankById = new Map<string, number>();
    ranked.forEach((racer, idx) => rankById.set(racer.id, idx + 1));
    let leaderProgress = Number.NEGATIVE_INFINITY;
    for (const racer of this.racers) {
      leaderProgress = Math.max(leaderProgress, computeProgress(racer, totalLength));
    }
    if (!Number.isFinite(leaderProgress)) leaderProgress = 0;

    // Complete pending roulette rolls before processing movement/items.
    for (const racer of this.racers) {
      if (
        racer.pendingItem !== null &&
        racer.itemRollEndsAt !== undefined &&
        stepServerTime >= racer.itemRollEndsAt
      ) {
        const preferredSlot: 0 | 1 = racer.pendingItemSlot ?? 0;
        const targetSlot: 0 | 1 =
          preferredSlot === 1
            ? racer.heldItem2 === null
              ? 1
              : 0
            : racer.heldItem === null
              ? 0
              : 1;
        const rolledItem = racer.pendingItem;
        const rolledCharges = rolledItem === 'triple_drink' ? TRIPLE_DRINK_CHARGES : 1;
        if (targetSlot === 1) {
          racer.heldItem2 = rolledItem;
          racer.heldItem2Charges = rolledCharges;
        } else {
          racer.heldItem = rolledItem;
          racer.heldItemCharges = rolledCharges;
        }
        racer.pendingItem = null;
        racer.pendingItemSlot = 0;
        racer.itemRollEndsAt = undefined;
        this.broadcast({
          type: 'event',
          kind: 'item_roll_ready',
          payload: {
            playerId: racer.id,
            itemId: rolledItem,
            charges: rolledCharges,
            slot: targetSlot,
          },
        });
      }
    }

    for (const racer of this.racers) {
      const record = this.recordForPlayer(racer.id);
      const disconnected = record ? !record.player.connected : false;
      const prevLap = racer.lap;
      const prevFinished = racer.finished;
      const prevOnPad = this.prevBoostPad.get(racer.id) === true;

      let input: PlayerInput;
      const aiControlled = !record || record.player.isAi || disconnected;
      if (aiControlled) {
        if (!record) {
          input = defaultInput();
        } else {
          if (!record.ai) {
            record.ai = new AiDriver(
              racer.id,
              this.seedSeq * 0x9e3779b1,
              this.config.aiDifficulty,
            );
          }
          input = record.ai.plan(
            racer,
            {
              meta,
              racers: this.racers,
              worldItems: this.worldItems,
              itemBoxes: this.itemBoxes,
              config: this.config,
            },
            dt,
          );
        }
      } else if (record && record.inputQueue.length > 0) {
        const queued = record.inputQueue.shift()!;
        // Keep exact FIFO order for steering/throttle while letting edge-triggered
        // item presses fire immediately instead of waiting behind an older frame.
        input =
          record.lastInput.itemUseSeq > queued.itemUseSeq
            ? {
                ...queued,
                itemUseSeq: record.lastInput.itemUseSeq,
                itemUseSlot: record.lastInput.itemUseSlot,
              }
            : queued;
      } else {
        input = record?.lastInput ?? defaultInput();
      }

      // Idempotent item use: consume each new itemUseSeq at most once.
      // Buffer presses during the final 250 ms of the item roulette so eager
      // players fire right when the roll completes instead of getting dropped.
      if (input.itemUseSeq > racer.lastConsumedItemSeq) {
        const reqSlot = input.itemUseSlot;
        const targetSlot: 0 | 1 | null =
          reqSlot === 0
            ? racer.heldItem
              ? 0
              : null
            : reqSlot === 1
              ? racer.heldItem2
                ? 1
                : null
              : racer.heldItem
                ? 0
                : racer.heldItem2
                  ? 1
                  : null;
        if (targetSlot !== null && !racer.finished) {
          if ((racer.empLockTimer ?? 0) > 0 && (racer.transAmTimer ?? 0) <= 0) {
            racer.lastConsumedItemSeq = input.itemUseSeq;
            this.broadcast({
              type: 'event',
              kind: 'emp_blocked',
              payload: { playerId: racer.id },
            });
          } else {
            racer.lastConsumedItemSeq = input.itemUseSeq;
            this.useHeldItem(racer, stepServerTime, meta, targetSlot);
          }
        } else if (
          racer.pendingItem &&
          racer.itemRollEndsAt !== undefined &&
          racer.itemRollEndsAt - stepServerTime <= 250 &&
          (reqSlot === undefined || reqSlot === (racer.pendingItemSlot ?? 0)) &&
          !racer.finished
        ) {
          // Hold itemUseSeq unconsumed until the roll completes.
        } else {
          racer.lastConsumedItemSeq = input.itemUseSeq;
        }
      }

      const draft = computeDraft(racer, this.racers, totalLength);
      racer.drafting = draft.active;
      const rubberBand = computeRubberBand(
        computeProgress(racer, totalLength),
        leaderProgress,
        this.config.rubberBand && !racer.finished,
      );
      const magnetTarget =
        racer.magnetTargetId !== null
          ? this.racers.find((r) => r.id === racer.magnetTargetId && !r.finished)
          : undefined;

      const vehicleStats = getVehicleStats(
        resolveEffectiveVehicleId(this.activeTrackId, record?.player.vehicleId ?? DEFAULT_VEHICLE_ID),
        this.config.vehicleStatsEnabled,
      );
      const trackFeatures = this.featuresForActiveTrack();
      const mutators = this.config.mutators ?? [];
      stepRacer(racer, input, meta, dt, laps, {
        elapsedMs: Math.round(this.raceClockMs),
        rubberBand,
        draft: draft.speedMult,
        magnetTargetD: magnetTarget ? magnetTarget.d : null,
        vehicleStats,
        trackFeatures,
        mutators,
      });

      if (racer.stepTriggeredBouncePad) {
        this.broadcast({
          type: 'event',
          kind: 'bounce_pad',
          payload: { playerId: racer.id, s: Number(racer.s.toFixed(2)) },
        });
      }
      if (racer.stepTriggeredAirTrick) {
        this.broadcast({
          type: 'event',
          kind: 'air_trick',
          payload: { playerId: racer.id, airTrickCount: racer.airTrickCount },
        });
      }
      if (racer.stepLanded?.perfect) {
        this.broadcast({
          type: 'event',
          kind: 'perfect_landing',
          payload: { playerId: racer.id, energy: racer.stepLanded.energy },
        });
      }

      // Drafting and precise cornering energy (Phase 2, 01 §1.2).
      if (!racer.finished) {
        let gain = 0;
        if (draft.active) gain += DRAFT_ENERGY_PER_SEC * dt;
        const sample = sampleTrack(meta, racer.s);
        if (isCornerCharging(racer, sample)) gain += CORNER_CHARGE_ENERGY_PER_SEC * dt;
        if (gain > 0) racer.boostEnergy = Math.min(100, racer.boostEnergy + gain);
      }
      if (record) racer.connected = record.player.connected;

      // Item box pickup (disabled in time_trial; halved respawn & chaos weights in party_chaos).
      const itemsActive = this.config.itemsEnabled && this.config.mode !== 'time_trial';
      const hasEmptySlot = racer.heldItem === null || racer.heldItem2 === null;
      if (itemsActive && !racer.finished && racer.pendingItem === null && hasEmptySlot) {
        for (const box of this.itemBoxes) {
          if (!box.active) continue;
          const trig = meta.triggers.find((t) => t.type === 'ITEM_BOX' && t.id === box.id);
          if (!trig) continue;
          const ds = Math.abs(shortestSignedDeltaS(racer.s, trig.s, totalLength));
          const dd = Math.abs(racer.d - trig.d);
          if (ds > ITEM_BOX_PICKUP_DS || dd > ITEM_BOX_PICKUP_DD) continue;
          box.active = false;
          const baseRespawnMs =
            this.config.mode === 'party_chaos' ? CHAOS_RESPAWN_MS : ITEM_BOX_RESPAWN_MS;
          const respawnMs = (this.config.mutators ?? []).includes('double_items')
            ? Math.max(1200, Math.round(baseRespawnMs * 0.5))
            : baseRespawnMs;
          box.respawnAtServerTime = stepServerTime + respawnMs;
          if ((this.config.mutators ?? []).includes('double_items')) {
            racer.boostEnergy = Math.min(100, racer.boostEnergy + 10);
          }
          const item =
            this.config.mode === 'party_chaos'
              ? this.activeTrackId === SPACE_TRACK_ID
                ? rollMechaChaosItem(this.rng)
                : rollChaosItem(this.rng)
              : rollItemForTrack(
                  this.activeTrackId,
                  rankById.get(racer.id) ?? 1,
                  this.racers.length,
                  this.rng,
                );
          const targetSlot: 0 | 1 = racer.heldItem === null ? 0 : 1;
          racer.pendingItem = item;
          racer.pendingItemSlot = targetSlot;
          racer.itemRollEndsAt = stepServerTime + ITEM_ROLL_DURATION_MS;
          this.broadcast({
            type: 'event',
            kind: 'item_pickup',
            payload: { playerId: racer.id, boxId: box.id, slot: targetSlot },
          });
          this.broadcast({
            type: 'event',
            kind: 'item_roll_start',
            payload: {
              playerId: racer.id,
              boxId: box.id,
              itemId: item,
              slot: targetSlot,
              endsAtServerTime: racer.itemRollEndsAt,
            },
          });
          break;
        }
      }

      if (racer.lap > prevLap && racer.lap <= laps) {
        this.broadcast({
          type: 'event',
          kind: 'lap_complete',
          payload: { playerId: racer.id, lap: racer.lap, s: Number(racer.s.toFixed(2)) },
        });
      }
      if (racer.onBoostPad && !prevOnPad) {
        this.broadcast({
          type: 'event',
          kind: 'boost_pad',
          payload: { playerId: racer.id, s: Number(racer.s.toFixed(2)) },
        });
      }
      if (racer.finished && !prevFinished) {
        this.broadcast({
          type: 'event',
          kind: 'finish',
          payload: { playerId: racer.id, finishTimeMs: Math.round(racer.finishTimeMs ?? 0) },
        });
        if (this.finishDeadlineServerTime === undefined) {
          this.finishDeadlineServerTime = stepServerTime + FINISH_GRACE_SEC * 1000;
          this.broadcastRoomUpdate();
        }
      }

      this.prevBoostPad.set(racer.id, racer.onBoostPad);
      this.prevLap.set(racer.id, racer.lap);
      this.prevFinished.set(racer.id, racer.finished);
    }

    const launchGrace = this.raceClockMs < START_COLLISION_GRACE_MS;
    resolveRacerCollisions(
      this.racers,
      meta,
      (racerId) => {
        const rec = this.recordForPlayer(racerId);
        return getVehicleStats(
          resolveEffectiveVehicleId(this.activeTrackId, rec?.player.vehicleId ?? DEFAULT_VEHICLE_ID),
          this.config.vehicleStatsEnabled,
        );
      },
      (a, b) => {
        if (launchGrace) return true;
        if (this.config.mode === 'time_trial') return true;
        if (this.config.mode === 'team_battle') {
          const ta = this.recordForPlayer(a.id)?.player.team;
          const tb = this.recordForPlayer(b.id)?.player.team;
          return Boolean(ta && tb && ta === tb);
        }
        return false;
      },
      (defender, attacker) => {
        const key = `${defender.id}:${attacker.id}`;
        const last = this.ifieldReflectCooldown.get(key) ?? -Infinity;
        if (stepServerTime - last < 700) return;
        this.ifieldReflectCooldown.set(key, stepServerTime);
        this.broadcast({
          type: 'event',
          kind: 'ifield_reflect',
          payload: {
            playerId: defender.id,
            victimId: attacker.id,
            attackerId: defender.id,
            itemId: 'ifield_shield',
          },
        });
      },
    );
    this.updateWorldHazards(stepServerTime, dt, meta);
    this.updateFunnels(stepServerTime, dt, meta);
    this.updateDynamicObstacles(stepServerTime, meta);
    this.updateMagnets();
    this.recordHighlightFrame(dt);
    if (this.config.mode === 'crown_chase') {
      this.updateCrownChase(stepServerTime, dt, meta);
    }

    // v0.4: Party Chaos periodic global event (space-themed on space_colony!).
    if (this.config.mode === 'party_chaos') {
      this.chaosTimerSec += dt;
      if (this.chaosTimerSec >= CHAOS_EVENT_INTERVAL_SEC) {
        this.chaosTimerSec = 0;
        const pool = this.activeTrackId === SPACE_TRACK_ID ? SPACE_CHAOS_EVENTS : CHAOS_EVENTS;
        const eventId = pool[Math.floor(this.rng() * pool.length)] ?? pool[0]!;
        if (eventId === 'crosswind_storm' || eventId === 'solar_storm') {
          for (const r of this.racers) {
            if (!r.finished && r.shieldTimer <= 0 && (r.ifieldTimer ?? 0) <= 0) {
              r.crosswindTimer = Math.max(r.crosswindTimer, 4.0);
              if (eventId === 'solar_storm') r.empLockTimer = Math.max(r.empLockTimer ?? 0, 1.5);
            }
          }
        } else if (eventId === 'tailwind_frenzy' || eventId === 'ion_surge') {
          for (const r of this.racers) {
            if (!r.finished) {
              r.superSprintTimer = Math.max(r.superSprintTimer, 3.5);
              if (eventId === 'ion_surge') r.transAmTimer = Math.max(r.transAmTimer ?? 0, 2.0);
              r.boostEnergy = Math.min(100, r.boostEnergy + 35);
            }
          }
        } else if (eventId === 'banana_rain' || eventId === 'space_mine_rain') {
          const leader = rankRacers(this.racers, totalLength)[0];
          const baseS = leader ? leader.s : 0;
          const isMine = eventId === 'space_mine_rain';
          for (let i = 0; i < 6; i++) {
            const hazard: WorldHazard = {
              id: `hazard_${++this.hazardSeq}`,
              kind: isMine ? 'space_mine' : 'banana_peel',
              ownerId: '__chaos__',
              s: (baseS + 14 + i * 11) % totalLength,
              d: (this.rng() * 2 - 1) * 3.2,
              h: isMine ? 0.55 : 0,
              v: 0,
              expiresAtServerTime:
                stepServerTime + (isMine ? SPACE_MINE_LIFETIME_SEC : BANANA_LIFETIME_SEC) * 1000,
            };
            this.hazardMeta.set(hazard.id, { traveled: 0 });
            this.worldItems.push(hazard);
          }
        }
        this.broadcast({
          type: 'event',
          kind: 'chaos_event',
          payload: { eventId },
        });
      }
    }

    // v0.4: Elimination mode eliminates the last active racer on each lap completion.
    if (this.config.mode === 'elimination') {
      const active = this.racers.filter((r) => !r.eliminated);
      if (active.length >= 2) {
        const pastLap = active.filter((r) => r.lap > this.nextElimLap || r.finished);
        if (pastLap.length >= active.length - 1) {
          const victim = [...active].sort(
            (a, b) => computeProgress(a, totalLength) - computeProgress(b, totalLength),
          )[0];
          if (victim) {
            victim.eliminated = true;
            victim.finished = true;
            victim.finishTimeMs = this.raceClockMs;
            const rec = this.recordForPlayer(victim.id);
            this.broadcast({
              type: 'event',
              kind: 'player_eliminated',
              payload: {
                playerId: victim.id,
                name: rec?.player.name ?? victim.id,
                lap: this.nextElimLap,
                rank: active.length,
              },
            });
            this.nextElimLap += 1;
            const remaining = this.racers.filter((r) => !r.eliminated);
            if (remaining.length === 1 && !remaining[0]!.finished) {
              const winner = remaining[0]!;
              winner.finished = true;
              winner.finishTimeMs = this.raceClockMs;
              this.broadcast({
                type: 'event',
                kind: 'finish',
                payload: { playerId: winner.id, finishTimeMs: Math.round(winner.finishTimeMs) },
              });
            }
          }
        }
      }
    }

    // v0.4: Time Trial 10 Hz quantized ghost sampling.
    if (this.config.mode === 'time_trial') {
      const sampleIntervalMs = 1000 / GHOST_SAMPLE_HZ;
      this.ghostAccMs += dt * 1000;
      if (this.ghostAccMs >= sampleIntervalMs - 1e-6) {
        this.ghostAccMs -= sampleIntervalMs;
        for (const r of this.racers) {
          if (r.isAi || r.finished) continue;
          let buf = this.ghostBuffers.get(r.id);
          if (!buf) {
            buf = [];
            this.ghostBuffers.set(r.id, buf);
          }
          if (buf.length < GHOST_MAX_FRAMES) {
            buf.push(
              quantizeGhostFrame({
                tMs: this.raceClockMs,
                s: r.s,
                d: r.d,
                h: r.h,
                steer: r.steer,
                posture: r.posture,
              }),
            );
          }
        }
      }
    }

    const connectedRacers = this.racers.filter((racer) => {
      const record = this.recordForPlayer(racer.id);
      return record ? record.player.connected : racer.connected;
    });
    // Safety: if every racer is disconnected and nobody has finished, start the
    // 15 s grace deadline so the race can never hang forever.
    if (
      connectedRacers.length === 0 &&
      this.racers.length > 0 &&
      this.finishDeadlineServerTime === undefined
    ) {
      this.finishDeadlineServerTime = stepServerTime + FINISH_GRACE_SEC * 1000;
      this.broadcastRoomUpdate();
    }
    const allConnectedFinished =
      connectedRacers.length > 0 && connectedRacers.every((racer) => racer.finished);
    const deadlineReached =
      this.finishDeadlineServerTime !== undefined && stepServerTime >= this.finishDeadlineServerTime;
    if (allConnectedFinished || deadlineReached) {
      this.enterResults(stepServerTime);
    }
  }

  private useHeldItem(
    racer: RacerState,
    stepServerTime: number,
    meta: TrackMeta,
    slot: 0 | 1 = 0,
  ): void {
    const item = slot === 1 ? racer.heldItem2 : racer.heldItem;
    if (!item) return;
    const currentCharges = slot === 1 ? racer.heldItem2Charges : racer.heldItemCharges;
    if (item === 'triple_drink') {
      const remaining = Math.max(1, currentCharges || 1) - 1;
      if (slot === 1) {
        if (remaining > 0) {
          racer.heldItem2Charges = remaining;
        } else {
          racer.heldItem2 = null;
          racer.heldItem2Charges = 0;
        }
      } else if (remaining > 0) {
        racer.heldItemCharges = remaining;
      } else {
        racer.heldItem = null;
        racer.heldItemCharges = 0;
      }
    } else if (slot === 1) {
      racer.heldItem2 = null;
      racer.heldItem2Charges = 0;
    } else {
      racer.heldItem = null;
      racer.heldItemCharges = 0;
    }
    racer.itemsUsed += 1;
    this.broadcast({
      type: 'event',
      kind: 'item_use',
      payload: {
        playerId: racer.id,
        itemId: item,
        slot,
        s: Number(racer.s.toFixed(2)),
        d: Number(racer.d.toFixed(2)),
      },
    });
    const total = meta.totalLength;
    switch (item) {
      case 'energy_drink': {
        racer.boostEnergy = 100;
        racer.superSprintTimer = ENERGY_DRINK_SUPER_SPRINT_SEC;
        break;
      }
      case 'banana_peel': {
        const hazard: WorldHazard = {
          id: `hazard_${++this.hazardSeq}`,
          kind: 'banana_peel',
          ownerId: racer.id,
          s: racer.s,
          d: racer.d,
          h: 0,
          v: 0,
          expiresAtServerTime: stepServerTime + BANANA_LIFETIME_SEC * 1000,
        };
        this.hazardMeta.set(hazard.id, { traveled: 0 });
        this.worldItems.push(hazard);
        break;
      }
      case 'traffic_cone': {
        const spawnS = (racer.s + 1.5) % total;
        const hazard: WorldHazard = {
          id: `hazard_${++this.hazardSeq}`,
          kind: 'traffic_cone',
          ownerId: racer.id,
          s: spawnS,
          d: racer.d,
          h: 0,
          v: CONE_ROLL_SPEED,
          expiresAtServerTime:
            stepServerTime + (CONE_TRAVEL_DISTANCE / CONE_ROLL_SPEED + 1) * 1000,
        };
        this.hazardMeta.set(hazard.id, { traveled: 0 });
        this.worldItems.push(hazard);
        break;
      }
      case 'crosswind_gust': {
        for (const other of this.racers) {
          if (other.id === racer.id || other.finished) continue;
          const ahead = shortestSignedDeltaS(racer.s, other.s, total);
          if (ahead <= 0 || ahead > CROSSWIND_GUST_RANGE_M) continue;
          if (other.shieldTimer > 0) {
            other.shieldTimer = 0;
            other.shieldBlocks += 1;
            this.broadcast({
              type: 'event',
              kind: 'shield_break',
              payload: { playerId: other.id, victimId: other.id, attackerId: racer.id, itemId: item },
            });
            this.broadcast({
              type: 'event',
              kind: 'item_hit',
              payload: {
                victimId: other.id,
                attackerId: racer.id,
                itemId: item,
                blocked: true,
              },
            });
          } else {
            other.crosswindTimer = Math.max(other.crosswindTimer, CROSSWIND_GUST_DURATION_SEC);
            this.broadcast({
              type: 'event',
              kind: 'item_hit',
              payload: {
                victimId: other.id,
                attackerId: racer.id,
                itemId: item,
                blocked: false,
              },
            });
          }
        }
        break;
      }
      case 'aero_shield': {
        racer.shieldTimer = AERO_SHIELD_DURATION_SEC;
        break;
      }
      case 'slipstream_magnet': {
        let target: RacerState | undefined;
        let bestDs = Number.POSITIVE_INFINITY;
        for (const other of this.racers) {
          if (other.id === racer.id || other.finished) continue;
          const ahead = shortestSignedDeltaS(racer.s, other.s, total);
          if (ahead <= 0 || ahead > MAGNET_RANGE_M) continue;
          if (ahead < bestDs) {
            bestDs = ahead;
            target = other;
          }
        }
        if (target) {
          racer.magnetTargetId = target.id;
          racer.magnetTimer = MAGNET_DURATION_SEC;
        }
        break;
      }
      case 'triple_drink': {
        racer.boostEnergy = Math.min(100, racer.boostEnergy + 45);
        racer.superSprintTimer = Math.max(racer.superSprintTimer, TRIPLE_DRINK_BURST_SEC);
        break;
      }
      case 'decoy_box': {
        const hazard: WorldHazard = {
          id: `hazard_${++this.hazardSeq}`,
          kind: 'decoy_box',
          ownerId: racer.id,
          s: racer.s,
          d: racer.d,
          h: 0.4,
          v: 0,
          expiresAtServerTime: stepServerTime + DECOY_BOX_LIFETIME_SEC * 1000,
        };
        this.hazardMeta.set(hazard.id, { traveled: 0 });
        this.worldItems.push(hazard);
        break;
      }
      case 'mud_slick': {
        const hazard: WorldHazard = {
          id: `hazard_${++this.hazardSeq}`,
          kind: 'mud_slick',
          ownerId: racer.id,
          s: racer.s,
          d: racer.d,
          h: 0,
          v: 0,
          expiresAtServerTime: stepServerTime + MUD_SLICK_LIFETIME_SEC * 1000,
        };
        this.hazardMeta.set(hazard.id, { traveled: 0 });
        this.worldItems.push(hazard);
        break;
      }
      case 'peloton_bell': {
        const ranked = rankRacers(
          this.racers.filter((entry) => !entry.finished),
          total,
        );
        const leader = ranked.find((entry) => entry.id !== racer.id);
        if (!leader) break;
        const hazard: WorldHazard = {
          id: `hazard_${++this.hazardSeq}`,
          kind: 'peloton_bell',
          ownerId: racer.id,
          targetId: leader.id,
          s: (racer.s + 2.0) % total,
          d: racer.d,
          h: 0.9,
          v: PELOTON_BELL_SPEED,
          expiresAtServerTime: stepServerTime + PELOTON_BELL_MAX_SEC * 1000,
        };
        this.hazardMeta.set(hazard.id, { traveled: 0 });
        this.worldItems.push(hazard);
        this.broadcast({
          type: 'event',
          kind: 'leader_warning',
          payload: { targetId: leader.id, attackerId: racer.id, itemId: 'peloton_bell' },
        });
        break;
      }
      case 'mega_bump': {
        racer.megaTimer = Math.max(racer.megaTimer, MEGA_BUMP_SEC);
        racer.boostEnergy = Math.min(100, racer.boostEnergy + 20);
        this.scoreHighlightMoment('air_chain', racer.id, 18);
        break;
      }
      case 'item_swap': {
        const candidates = this.racers.filter(
          (cand) =>
            cand.id !== racer.id &&
            !cand.finished &&
            (cand.heldItem !== null || cand.heldItem2 !== null),
        );
        if (candidates.length === 0) {
          racer.superSprintTimer = Math.max(racer.superSprintTimer, 1.4);
          break;
        }
        const target = candidates[Math.floor(this.rng() * candidates.length)]!;
        const victimSlot: 0 | 1 = target.heldItem !== null ? 0 : 1;
        const theirItem = victimSlot === 1 ? target.heldItem2 : target.heldItem;
        const theirCharges = victimSlot === 1 ? target.heldItem2Charges : target.heldItemCharges;
        if (victimSlot === 1) {
          target.heldItem2 = 'banana_peel';
          target.heldItem2Charges = 1;
        } else {
          target.heldItem = 'banana_peel';
          target.heldItemCharges = 1;
        }
        if (slot === 1) {
          racer.heldItem2 = theirItem;
          racer.heldItem2Charges = Math.max(1, theirCharges || 1);
        } else {
          racer.heldItem = theirItem;
          racer.heldItemCharges = Math.max(1, theirCharges || 1);
        }
        this.broadcast({
          type: 'event',
          kind: 'item_roll_ready',
          payload: { playerId: racer.id, itemId: theirItem, slot },
        });
        break;
      }
      case 'spring_pad': {
        const hazard: WorldHazard = {
          id: `hazard_${++this.hazardSeq}`,
          kind: 'spring_pad',
          ownerId: racer.id,
          s: (racer.s - 2.0 + total) % total,
          d: racer.d,
          h: 0,
          v: 0,
          expiresAtServerTime: stepServerTime + SPRING_PAD_LIFETIME_SEC * 1000,
        };
        this.hazardMeta.set(hazard.id, { traveled: 0 });
        this.worldItems.push(hazard);
        break;
      }
      case 'sugar_pulse': {
        for (const rival of this.racers) {
          if (rival.id === racer.id || rival.finished || rival.eliminated) continue;
          const ds = Math.abs(shortestSignedDeltaS(racer.s, rival.s, total));
          const dd = rival.d - racer.d;
          if (ds > SUGAR_PULSE_RANGE_DS || Math.abs(dd) > SUGAR_PULSE_RANGE_DD) continue;
          if (rival.shieldTimer > 0) {
            rival.shieldTimer = 0;
            rival.shieldBlocks += 1;
            continue;
          }
          const pushSign = dd >= 0 ? 1 : -1;
          rival.vd += pushSign * SUGAR_PULSE_PUSH_VD;
          rival.v = Math.max(0, rival.v * 0.86);
          if (this.crownState?.holderId === rival.id && stepServerTime >= this.crownState.immunityEndsAtServerTime) {
            this.transferCrown(racer.id, stepServerTime);
          }
        }
        this.broadcast({
          type: 'event',
          kind: 'sugar_pulse',
          payload: { playerId: racer.id, s: Number(racer.s.toFixed(2)), d: Number(racer.d.toFixed(2)) },
        });
        this.scoreHighlightMoment('pileup', racer.id, 24);
        break;
      }
      case 'magnet_confetti': {
        racer.boostEnergy = Math.min(100, racer.boostEnergy + CONFETTI_ENERGY_BONUS);
        racer.startBurstTimer = Math.max(racer.startBurstTimer, CONFETTI_BURST_SEC);
        break;
      }
      case 'ghost_soda': {
        racer.ghostTimer = Math.max(racer.ghostTimer, GHOST_SODA_SEC);
        break;
      }
      case 'hyper_bazooka': {
        // Pick a random rival ahead; if nobody is ahead (e.g. #1), lock a random rival behind and fire backwards!
        const aheadCandidates = this.racers.filter(
          (other) =>
            other.id !== racer.id &&
            !other.finished &&
            !other.eliminated &&
            (other.stealthTimer ?? 0) <= 0 &&
            shortestSignedDeltaS(racer.s, other.s, total) > 0,
        );
        const behindCandidates =
          aheadCandidates.length === 0
            ? this.racers.filter(
                (other) =>
                  other.id !== racer.id &&
                  !other.finished &&
                  !other.eliminated &&
                  (other.stealthTimer ?? 0) <= 0 &&
                  shortestSignedDeltaS(racer.s, other.s, total) < 0,
              )
            : [];
        const pool = aheadCandidates.length > 0 ? aheadCandidates : behindCandidates;
        const target = pool.length > 0 ? pool[Math.floor(this.rng() * pool.length)] : undefined;
        const firingBackward = target !== undefined && aheadCandidates.length === 0;
        const dir = firingBackward ? -1 : 1;
        const spawnS = (racer.s + dir * 2.2 + total) % total;
        const hazard: WorldHazard = {
          id: `hazard_${++this.hazardSeq}`,
          kind: 'bazooka_rocket',
          ownerId: racer.id,
          ...(target ? { targetId: target.id } : {}),
          s: spawnS,
          d: racer.d,
          h: Math.max(0.85, racer.h + 1.15),
          v: dir * BAZOOKA_SPEED,
          expiresAtServerTime: stepServerTime + (target ? BAZOOKA_MAX_SEC : 2.2) * 1000,
        };
        this.hazardMeta.set(hazard.id, { traveled: 0 });
        this.worldItems.push(hazard);
        if (target) {
          this.broadcast({
            type: 'event',
            kind: 'bazooka_lock',
            payload: {
              targetId: target.id,
              attackerId: racer.id,
              hazardId: hazard.id,
              backward: firingBackward,
              itemId: 'hyper_bazooka',
            },
          });
        }
        break;
      }
      case 'funnel_barrage': {
        racer.funnelTimer = FUNNEL_DURATION_SEC;
        racer.funnelCharges = FUNNEL_CHARGES;
        this.funnelFireCooldown.set(racer.id, stepServerTime + 550);
        break;
      }
      case 'ifield_shield': {
        racer.ifieldTimer = IFIELD_DURATION_SEC;
        racer.shieldTimer = Math.max(racer.shieldTimer, IFIELD_DURATION_SEC);
        break;
      }
      case 'emp_pulse': {
        for (const rival of this.racers) {
          if (rival.id === racer.id || rival.finished || rival.eliminated) continue;
          const ds = Math.abs(shortestSignedDeltaS(racer.s, rival.s, total));
          const dd = Math.abs(rival.d - racer.d);
          if (ds > EMP_RANGE_DS || dd > EMP_RANGE_DD) continue;
          if ((rival.stealthTimer ?? 0) > 0) continue;
          if (rival.shieldTimer > 0 || (rival.ifieldTimer ?? 0) > 0) {
            rival.shieldTimer = 0;
            rival.ifieldTimer = 0;
            rival.shieldBlocks += 1;
            this.broadcast({
              type: 'event',
              kind: 'shield_break',
              payload: {
                playerId: rival.id,
                victimId: rival.id,
                attackerId: racer.id,
                itemId: 'emp_pulse',
              },
            });
            continue;
          }
          rival.empLockTimer = Math.max(rival.empLockTimer ?? 0, EMP_LOCK_SEC);
          rival.v = Math.max(0, rival.v * EMP_SLOW_SPEED_MULT);
          rival.spinTimer = Math.max(rival.spinTimer, EMP_SPIN_SEC);
          racer.itemHits += 1;
          this.broadcast({
            type: 'event',
            kind: 'item_hit',
            payload: {
              victimId: rival.id,
              attackerId: racer.id,
              itemId: 'emp_pulse',
              blocked: false,
            },
          });
        }
        this.broadcast({
          type: 'event',
          kind: 'emp_pulse',
          payload: {
            playerId: racer.id,
            s: Number(racer.s.toFixed(2)),
            d: Number(racer.d.toFixed(2)),
            h: Number(racer.h.toFixed(2)),
            radius: EMP_RANGE_DD,
          },
        });
        break;
      }
      case 'trans_am': {
        racer.transAmTimer = TRANS_AM_SEC;
        racer.superSprintTimer = Math.max(racer.superSprintTimer, TRANS_AM_SEC);
        racer.boostEnergy = 100;
        racer.empLockTimer = 0;
        break;
      }
      case 'space_mine': {
        const hazard: WorldHazard = {
          id: `hazard_${++this.hazardSeq}`,
          kind: 'space_mine',
          ownerId: racer.id,
          s: (racer.s - 2.0 + total) % total,
          d: racer.d,
          h: 0.55,
          v: 0,
          expiresAtServerTime: stepServerTime + SPACE_MINE_LIFETIME_SEC * 1000,
        };
        this.hazardMeta.set(hazard.id, { traveled: 0 });
        this.worldItems.push(hazard);
        break;
      }
      case 'gravity_well': {
        const hazard: WorldHazard = {
          id: `hazard_${++this.hazardSeq}`,
          kind: 'gravity_well',
          ownerId: racer.id,
          s: (racer.s - 2.4 + total) % total,
          d: racer.d,
          h: 0.35,
          v: 0,
          expiresAtServerTime: stepServerTime + GRAVITY_WELL_LIFETIME_SEC * 1000,
        };
        this.hazardMeta.set(hazard.id, { traveled: 0 });
        this.worldItems.push(hazard);
        break;
      }
      case 'stealth_mirage': {
        racer.stealthTimer = STEALTH_MIRAGE_SEC;
        // Break any inbound bazooka locks immediately!
        for (const haz of this.worldItems) {
          if (haz.kind === 'bazooka_rocket' && haz.targetId === racer.id) {
            haz.targetId = undefined;
            this.broadcast({
              type: 'event',
              kind: 'stealth_break_lock',
              payload: { playerId: racer.id, hazardId: haz.id },
            });
          }
        }
        const decoy: WorldHazard = {
          id: `hazard_${++this.hazardSeq}`,
          kind: 'decoy_pod',
          ownerId: racer.id,
          s: (racer.s - 2.2 + total) % total,
          d: racer.d,
          h: 0.72,
          v: 0,
          expiresAtServerTime: stepServerTime + DECOY_POD_LIFETIME_SEC * 1000,
        };
        this.hazardMeta.set(decoy.id, { traveled: 0 });
        this.worldItems.push(decoy);
        break;
      }
      default:
        break;
    }
  }

  private recordHighlightFrame(dt: number): void {
    const intervalMs = 1000 / HIGHLIGHT_SAMPLE_HZ;
    this.highlightAccMs += dt * 1000;
    if (this.highlightAccMs < intervalMs - 1e-6) return;
    this.highlightAccMs -= intervalMs;
    const frame: HighlightFrame = {
      tMs: Math.round(this.raceClockMs),
      racers: this.racers.map((r) => ({
        id: r.id,
        s: Math.round(r.s * 100) / 100,
        d: Math.round(r.d * 100) / 100,
        h: Math.round(Math.max(0, r.h) * 100) / 100,
        steer: Math.round(r.steer * 100) / 100,
        posture: r.posture,
        spin: r.spinTimer > 0,
      })),
    };
    this.highlightRing.push(frame);
    const maxFrames = HIGHLIGHT_WINDOW_SEC * HIGHLIGHT_SAMPLE_HZ;
    if (this.highlightRing.length > maxFrames) {
      this.highlightRing.splice(0, this.highlightRing.length - maxFrames);
    }
  }

  private scoreHighlightMoment(
    captionKey: HighlightReplay['captionKey'],
    focusPlayerId: string,
    score: number,
  ): void {
    if (this.highlightRing.length < 10) return;
    if (!this.bestHighlight || score >= this.bestHighlight.score) {
      this.bestHighlight = {
        score,
        captionKey,
        focusPlayerId,
        frames: this.highlightRing.slice(-HIGHLIGHT_WINDOW_SEC * HIGHLIGHT_SAMPLE_HZ),
      };
    }
  }

  private transferCrown(newHolderId: string, serverTime: number): void {
    if (!this.crownState) return;
    const prevHolder = this.crownState.holderId;
    this.crownState.holderId = newHolderId;
    this.crownState.immunityEndsAtServerTime = serverTime + CROWN_IMMUNITY_SEC * 1000;
    const holder = this.racerFor(newHolderId);
    if (holder) {
      this.crownState.s = holder.s;
      this.crownState.d = holder.d;
      this.crownState.h = holder.h;
    }
    this.broadcast({
      type: 'event',
      kind: 'crown_steal',
      payload: {
        holderId: newHolderId,
        prevHolderId: prevHolder,
        frenzy: this.crownState.frenzy,
      },
    });
    this.scoreHighlightMoment('crown_steal', newHolderId, this.crownState.frenzy ? 48 : 28);
  }

  private updateCrownChase(stepServerTime: number, dt: number, meta: TrackMeta): void {
    if (!this.crownState) return;
    const remainingSec = Math.max(0, CROWN_MATCH_SEC - this.raceClockMs / 1000);
    this.crownState.remainingSec = Number(remainingSec.toFixed(1));
    this.crownState.frenzy = remainingSec <= CROWN_FRENZY_SEC;
    const total = meta.totalLength;
    const immune = stepServerTime < this.crownState.immunityEndsAtServerTime;

    if (!this.crownState.holderId) {
      for (const r of this.racers) {
        const ds = Math.abs(shortestSignedDeltaS(r.s, this.crownState.s, total));
        const dd = Math.abs(r.d - this.crownState.d);
        if (ds <= CROWN_STEAL_DS && dd <= CROWN_STEAL_DD) {
          this.transferCrown(r.id, stepServerTime);
          break;
        }
      }
    } else {
      const holder = this.racerFor(this.crownState.holderId);
      if (!holder) {
        this.crownState.holderId = null;
      } else {
        this.crownState.s = holder.s;
        this.crownState.d = holder.d;
        this.crownState.h = holder.h;
        const rate = this.crownState.frenzy ? 2 : 1;
        holder.crownScore += rate * dt;
        this.crownState.scores[holder.id] = Math.round(holder.crownScore);
        if (!immune) {
          for (const rival of this.racers) {
            if (rival.id === holder.id) continue;
            const ds = Math.abs(shortestSignedDeltaS(rival.s, holder.s, total));
            const dd = Math.abs(rival.d - holder.d);
            if (ds <= CROWN_STEAL_DS && dd <= CROWN_STEAL_DD) {
              this.transferCrown(rival.id, stepServerTime);
              break;
            }
          }
        }
      }
    }

    const topScore = this.racers.reduce((max, r) => Math.max(max, r.crownScore), 0);
    if (remainingSec <= 0 || topScore >= CROWN_TARGET_SCORE) {
      this.enterResults(stepServerTime);
    }
  }

  private removeWorldHazard(hazard: WorldHazard, broadcastExpire: boolean): void {
    const index = this.worldItems.findIndex((h) => h.id === hazard.id);
    if (index >= 0) this.worldItems.splice(index, 1);
    this.hazardMeta.delete(hazard.id);
    if (broadcastExpire) {
      this.broadcast({
        type: 'event',
        kind: 'item_expire',
        payload: { hazardId: hazard.id, itemId: hazard.kind, ownerId: hazard.ownerId },
      });
    }
  }

  private awardHopDodge(racer: RacerState, sourceKey: string): void {
    let seen = this.dodgeAwarded.get(racer.id);
    if (!seen) {
      seen = new Set();
      this.dodgeAwarded.set(racer.id, seen);
    }
    if (seen.has(sourceKey)) return;
    seen.add(sourceKey);
    racer.perfectDodgeCount += 1;
    racer.boostEnergy = Math.min(100, racer.boostEnergy + HOP_DODGE_ENERGY);
    this.broadcast({
      type: 'event',
      kind: 'hop_dodge',
      payload: {
        playerId: racer.id,
        energy: HOP_DODGE_ENERGY,
        dodgeCount: racer.perfectDodgeCount,
      },
    });
  }

  private updateDynamicObstacles(stepServerTime: number, meta: TrackMeta): void {
    const features = this.featuresForActiveTrack();
    if (!features.obstacles.length) return;
    const total = meta.totalLength;
    const timeSec = this.raceClockMs / 1000;
    const giant = (this.config.mutators ?? []).includes('giant_hazards');
    const scale = giant ? GIANT_HAZARD_SCALE : 1;
    for (const obs of features.obstacles) {
      const pose = getDynamicObstaclePose(obs, timeSec);
      if (!pose.active) continue;
      const hitDs = obs.kind === 'pendulum' ? 1.1 : 1.0;
      const hitDd = (obs.width * 0.5 + 0.35) * (obs.kind === 'log' ? scale : 1);
      for (const victim of this.racers) {
        if (victim.finished || victim.eliminated) continue;
        const ds = Math.abs(shortestSignedDeltaS(victim.s, obs.s, total));
        const dd = Math.abs(victim.d - pose.d);
        if (ds > hitDs && !(obs.hoppable && ds <= HOP_DODGE_DS && dd <= hitDd)) continue;
        if (dd > hitDd) continue;
        if (obs.hoppable && victim.h >= Math.max(HOP_CLEAR_MIN_H, pose.topH * 0.55)) {
          this.awardHopDodge(victim, `obs:${obs.id}`);
          continue;
        }
        if (ds > hitDs) continue;
        if (victim.h > pose.topH || victim.h + 1.1 < pose.bottomH) continue;
        const cdKey = `${victim.id}:${obs.id}`;
        const lastHit = this.obstacleHitCooldown.get(cdKey) ?? -Infinity;
        if (stepServerTime - lastHit < 1400) continue;
        this.obstacleHitCooldown.set(cdKey, stepServerTime);
        if (victim.shieldTimer > 0) {
          victim.shieldTimer = 0;
          victim.shieldBlocks += 1;
          this.broadcast({
            type: 'event',
            kind: 'shield_break',
            payload: { playerId: victim.id, victimId: victim.id, itemId: obs.kind },
          });
          continue;
        }
        if (victim.superSprintTimer > 0 || victim.ghostTimer > 0) continue;
        victim.spinTimer = 0.85;
        victim.v = Math.max(0, victim.v * 0.52);
        this.broadcast({
          type: 'event',
          kind: 'item_hit',
          payload: { victimId: victim.id, attackerId: null, itemId: obs.kind, blocked: false },
        });
      }
    }
  }

  private updateWorldHazards(stepServerTime: number, dt: number, meta: TrackMeta): void {
    const total = meta.totalLength;
    const giant = (this.config.mutators ?? []).includes('giant_hazards');
    const hScale = giant ? GIANT_HAZARD_SCALE : 1;
    const hazardHitDs = 1.2 * (giant ? 1.45 : 1);
    const hazardHitDd = 1.2 * hScale;
    for (const hazard of [...this.worldItems]) {
      if (stepServerTime >= hazard.expiresAtServerTime) {
        this.removeWorldHazard(hazard, true);
        continue;
      }
      if (hazard.kind === 'bazooka_rocket') {
        const target = hazard.targetId ? this.racerFor(hazard.targetId) : undefined;
        if (target && (target.finished || target.eliminated)) {
          hazard.targetId = undefined;
        } else if (target && (target.stealthTimer ?? 0) > 0) {
          hazard.targetId = undefined;
          this.broadcast({
            type: 'event',
            kind: 'stealth_break_lock',
            payload: { playerId: target.id, hazardId: hazard.id },
          });
        }
        hazard.s = (hazard.s + hazard.v * dt + total) % total;
        if (hazard.targetId) {
          const liveTarget = this.racerFor(hazard.targetId);
          if (liveTarget) {
            hazard.d += (liveTarget.d - hazard.d) * Math.min(1, 6.2 * dt);
            hazard.h += (Math.max(0.85, liveTarget.h + 1.0) - hazard.h) * Math.min(1, 5.0 * dt);
          }
        }
        const directHit = this.racers.find((cand) => {
          if (cand.finished || cand.eliminated || cand.id === hazard.ownerId) return false;
          if ((cand.stealthTimer ?? 0) > 0) return false;
          const ds = Math.abs(shortestSignedDeltaS(cand.s, hazard.s, total));
          const dd = Math.abs(cand.d - hazard.d);
          return ds <= BAZOOKA_DIRECT_DS && dd <= BAZOOKA_DIRECT_DD;
        });
        if (directHit) {
          this.detonateBlast(
            stepServerTime,
            meta,
            hazard,
            'hyper_bazooka',
            BAZOOKA_SPLASH_DS,
            BAZOOKA_SPLASH_DD,
            directHit.id,
          );
          this.removeWorldHazard(hazard, false);
        }
        continue;
      }
      if (hazard.kind === 'space_mine') {
        // Magnetic proximity snap + detonation!
        const nearby = this.racers.find((cand) => {
          if (cand.finished || cand.eliminated || cand.id === hazard.ownerId) return false;
          if ((cand.stealthTimer ?? 0) > 0 || cand.ghostTimer > 0) return false;
          const ds = Math.abs(shortestSignedDeltaS(cand.s, hazard.s, total));
          const dd = Math.abs(cand.d - hazard.d);
          return ds <= SPACE_MINE_TRIGGER_DS && dd <= SPACE_MINE_TRIGGER_DD;
        });
        if (nearby) {
          const dsSigned = shortestSignedDeltaS(hazard.s, nearby.s, total);
          const moveS = Math.sign(dsSigned) * Math.min(Math.abs(dsSigned), SPACE_MINE_SNAP_SPEED * dt);
          hazard.s = (hazard.s + moveS + total) % total;
          hazard.d += (nearby.d - hazard.d) * Math.min(1, 8.5 * dt);
          if (
            Math.abs(shortestSignedDeltaS(nearby.s, hazard.s, total)) <= 1.7 &&
            Math.abs(nearby.d - hazard.d) <= 1.6
          ) {
            this.detonateBlast(
              stepServerTime,
              meta,
              hazard,
              'space_mine',
              SPACE_MINE_BLAST_DS,
              SPACE_MINE_BLAST_DD,
              nearby.id,
            );
            this.removeWorldHazard(hazard, false);
          }
        }
        continue;
      }
      if (hazard.kind === 'gravity_well') {
        for (const victim of this.racers) {
          if (victim.finished || victim.eliminated || victim.id === hazard.ownerId) continue;
          if ((victim.stealthTimer ?? 0) > 0 || victim.ghostTimer > 0) continue;
          if ((victim.transAmTimer ?? 0) > 0 || victim.shieldTimer > 0 || (victim.ifieldTimer ?? 0) > 0) continue;
          const ds = Math.abs(shortestSignedDeltaS(victim.s, hazard.s, total));
          const dd = hazard.d - victim.d;
          if (ds <= GRAVITY_WELL_RADIUS_DS && Math.abs(dd) <= GRAVITY_WELL_RADIUS_DD) {
            const pullStrength = 1 - Math.abs(dd) / (GRAVITY_WELL_RADIUS_DD + 0.5);
            victim.vd += Math.sign(dd) * GRAVITY_WELL_PULL_FORCE * Math.max(0.35, pullStrength) * dt;
            victim.v = Math.max(4.5, victim.v * (1 - (1 - GRAVITY_WELL_SLOW_FACTOR) * dt * 2.2));
          }
        }
        continue;
      }
      if (hazard.kind === 'traffic_cone') {
        const travel = this.hazardMeta.get(hazard.id) ?? { traveled: 0 };
        const move = hazard.v * dt;
        hazard.s = (hazard.s + move) % total;
        travel.traveled += move;
        this.hazardMeta.set(hazard.id, travel);
        if (travel.traveled >= CONE_TRAVEL_DISTANCE) {
          this.removeWorldHazard(hazard, true);
          continue;
        }
      } else if (hazard.kind === 'peloton_bell') {
        const target = hazard.targetId ? this.racerFor(hazard.targetId) : undefined;
        if (!target || target.finished) {
          this.removeWorldHazard(hazard, true);
          continue;
        }
        hazard.s = (hazard.s + hazard.v * dt) % total;
        hazard.d += (target.d - hazard.d) * Math.min(1, 5.5 * dt);
      }
      let consumed = false;
      const effHitDd = hazard.kind === 'mud_slick' ? MUD_SLICK_HIT_DD * hScale : hazardHitDd;
      for (const victim of this.racers) {
        if (victim.finished) continue;
        if (victim.id === hazard.ownerId) continue;
        if (hazard.kind === 'peloton_bell' && victim.id !== hazard.targetId) continue;
        const ds = Math.abs(shortestSignedDeltaS(victim.s, hazard.s, total));
        const dd = Math.abs(victim.d - hazard.d);
        const isGroundHazard =
          hazard.kind === 'banana_peel' ||
          hazard.kind === 'traffic_cone' ||
          hazard.kind === 'decoy_box' ||
          hazard.kind === 'mud_slick' ||
          hazard.kind === 'spring_pad';
        if (
          isGroundHazard &&
          victim.h >= HOP_CLEAR_MIN_H &&
          ds <= Math.max(hazardHitDs, HOP_DODGE_DS) &&
          dd <= Math.max(effHitDd, HOP_DODGE_DD)
        ) {
          this.awardHopDodge(victim, `haz:${hazard.id}`);
          continue;
        }
        if (ds > hazardHitDs || dd > effHitDd) continue;
        if (victim.ghostTimer > 0 || (victim.stealthTimer ?? 0) > 0) continue;
        if (victim.megaTimer > 0) {
          consumed = true;
          break;
        }
        const itemId: AnyItemId = hazard.kind === 'decoy_pod' ? 'stealth_mirage' : hazard.kind;
        if (victim.shieldTimer > 0 || (victim.ifieldTimer ?? 0) > 0) {
          victim.shieldTimer = 0;
          victim.ifieldTimer = 0;
          victim.shieldBlocks += 1;
          this.broadcast({
            type: 'event',
            kind: 'shield_break',
            payload: {
              playerId: victim.id,
              victimId: victim.id,
              attackerId: hazard.ownerId,
              itemId,
            },
          });
          this.broadcast({
            type: 'event',
            kind: 'item_hit',
            payload: {
              victimId: victim.id,
              attackerId: hazard.ownerId,
              itemId,
              hazardId: hazard.id,
              blocked: true,
            },
          });
          consumed = true;
          break;
        }
        if (hazard.kind === 'mud_slick') {
          if (victim.mudSlowTimer <= 0.15) {
            victim.mudSlowTimer = MUD_SLICK_SLOW_SEC;
            const attackerRacer = this.racerFor(hazard.ownerId);
            if (attackerRacer) attackerRacer.itemHits += 1;
            this.broadcast({
              type: 'event',
              kind: 'item_hit',
              payload: {
                victimId: victim.id,
                attackerId: hazard.ownerId,
                itemId,
                hazardId: hazard.id,
                blocked: false,
              },
            });
          }
          // Mud slick stays active on the road for its full lifetime!
          continue;
        }
        if (hazard.kind === 'banana_peel') {
          victim.spinTimer = BANANA_SPIN_SEC;
          victim.v = Math.max(0, victim.v * BANANA_SPEED_MULT);
          victim.bananaHits += 1;
        } else if (hazard.kind === 'decoy_box' || hazard.kind === 'decoy_pod') {
          victim.spinTimer = hazard.kind === 'decoy_pod' ? DECOY_POD_SPIN_SEC : DECOY_BOX_SPIN_SEC;
          victim.v = Math.max(
            0,
            victim.v * (hazard.kind === 'decoy_pod' ? DECOY_POD_SPEED_MULT : DECOY_BOX_SPEED_MULT),
          );
          if (hazard.kind === 'decoy_pod') {
            this.broadcast({
              type: 'event',
              kind: 'explosion',
              payload: {
                s: Number(hazard.s.toFixed(2)),
                d: Number(hazard.d.toFixed(2)),
                h: Number(hazard.h.toFixed(2)),
                radius: 3.4,
                itemId: 'stealth_mirage',
                attackerId: hazard.ownerId,
                victimIds: [victim.id],
              },
            });
          }
        } else if (hazard.kind === 'peloton_bell') {
          victim.spinTimer = PELOTON_BELL_SPIN_SEC;
          victim.v = Math.max(0, victim.v * PELOTON_BELL_SPEED_MULT);
        } else if (hazard.kind === 'spring_pad') {
          victim.airborne = true;
          victim.vy = SPRING_PAD_LAUNCH_VY;
          victim.h = Math.max(victim.h, 0.2);
          victim.spinTimer = SPRING_PAD_SPIN_SEC;
          this.scoreHighlightMoment('pileup', victim.id, 30);
        } else {
          victim.coneSlowTimer = CONE_SLOW_DURATION_SEC;
          victim.v = Math.max(0, victim.v * CONE_SPEED_MULT);
        }
        if (this.crownState?.holderId === victim.id && stepServerTime >= this.crownState.immunityEndsAtServerTime) {
          this.transferCrown(hazard.ownerId, stepServerTime);
        }
        this.scoreHighlightMoment('pileup', victim.id, 22);
        const attackerRacer = this.racerFor(hazard.ownerId);
        if (attackerRacer) attackerRacer.itemHits += 1;
        this.broadcast({
          type: 'event',
          kind: 'item_hit',
          payload: {
            victimId: victim.id,
            attackerId: hazard.ownerId,
            itemId,
            hazardId: hazard.id,
            blocked: false,
          },
        });
        consumed = true;
        break;
      }
      if (consumed) this.removeWorldHazard(hazard, false);
    }
  }

  private detonateBlast(
    stepServerTime: number,
    meta: TrackMeta,
    hazard: WorldHazard,
    itemId: AnyItemId,
    splashDs: number,
    splashDd: number,
    directVictimId: string,
  ): void {
    const total = meta.totalLength;
    const isBazooka = itemId === 'hyper_bazooka';
    const victimIds: string[] = [];
    for (const victim of this.racers) {
      if (victim.finished || victim.eliminated || victim.id === hazard.ownerId) continue;
      if ((victim.stealthTimer ?? 0) > 0 || victim.ghostTimer > 0) continue;
      const ds = Math.abs(shortestSignedDeltaS(victim.s, hazard.s, total));
      const dd = victim.d - hazard.d;
      if (ds > splashDs || Math.abs(dd) > splashDd) continue;
      const isDirect = victim.id === directVictimId;
      if (victim.shieldTimer > 0 || (victim.ifieldTimer ?? 0) > 0) {
        victim.shieldTimer = 0;
        victim.ifieldTimer = 0;
        victim.shieldBlocks += 1;
        this.broadcast({
          type: 'event',
          kind: 'shield_break',
          payload: {
            playerId: victim.id,
            victimId: victim.id,
            attackerId: hazard.ownerId,
            itemId,
          },
        });
        this.broadcast({
          type: 'event',
          kind: 'item_hit',
          payload: {
            victimId: victim.id,
            attackerId: hazard.ownerId,
            itemId,
            hazardId: hazard.id,
            blocked: true,
          },
        });
        continue;
      }
      if ((victim.transAmTimer ?? 0) > 0 && !isDirect) continue;
      const spinSec = isBazooka
        ? isDirect
          ? BAZOOKA_SPIN_SEC
          : BAZOOKA_SPLASH_SPIN_SEC
        : SPACE_MINE_SPIN_SEC;
      const speedMult = isBazooka
        ? isDirect
          ? BAZOOKA_SPEED_MULT
          : BAZOOKA_SPLASH_SPEED_MULT
        : SPACE_MINE_SPEED_MULT;
      victim.spinTimer = Math.max(victim.spinTimer, spinSec);
      victim.v = Math.max(0, victim.v * speedMult);
      victim.vd += (dd >= 0 ? 1 : -1) * BAZOOKA_SPLASH_PUSH_VD * (isDirect ? 0.65 : 1.0);
      victim.vy = Math.max(victim.vy, isDirect ? 5.2 : 3.2);
      victim.airborne = true;
      victim.h = Math.max(victim.h, 0.2);
      victimIds.push(victim.id);
      if (this.crownState?.holderId === victim.id && stepServerTime >= this.crownState.immunityEndsAtServerTime) {
        this.transferCrown(hazard.ownerId, stepServerTime);
      }
      const attacker = this.racerFor(hazard.ownerId);
      if (attacker) attacker.itemHits += 1;
      this.broadcast({
        type: 'event',
        kind: 'item_hit',
        payload: {
          victimId: victim.id,
          attackerId: hazard.ownerId,
          itemId,
          hazardId: hazard.id,
          blocked: false,
          splash: !isDirect,
        },
      });
    }
    this.scoreHighlightMoment('pileup', directVictimId, 38);
    this.broadcast({
      type: 'event',
      kind: 'explosion',
      payload: {
        s: Number(hazard.s.toFixed(2)),
        d: Number(hazard.d.toFixed(2)),
        h: Number(hazard.h.toFixed(2)),
        radius: Math.max(splashDd, 4.2),
        itemId,
        attackerId: hazard.ownerId,
        victimIds,
      },
    });
  }

  private updateFunnels(stepServerTime: number, _dt: number, meta: TrackMeta): void {
    const total = meta.totalLength;
    for (const owner of this.racers) {
      if ((owner.funnelTimer ?? 0) <= 0 || (owner.funnelCharges ?? 0) <= 0 || owner.finished) continue;
      const nextFireAt = this.funnelFireCooldown.get(owner.id) ?? 0;
      if (stepServerTime < nextFireAt) continue;
      const target = this.racers.find((cand) => {
        if (cand.id === owner.id || cand.finished || cand.eliminated) return false;
        if ((cand.stealthTimer ?? 0) > 0 || cand.ghostTimer > 0) return false;
        const ds = Math.abs(shortestSignedDeltaS(owner.s, cand.s, total));
        return ds <= FUNNEL_RANGE_M;
      });
      if (!target) continue;
      owner.funnelCharges = Math.max(0, (owner.funnelCharges ?? 0) - 1);
      if (owner.funnelCharges <= 0) owner.funnelTimer = 0;
      this.funnelFireCooldown.set(owner.id, stepServerTime + FUNNEL_FIRE_INTERVAL_SEC * 1000);
      this.broadcast({
        type: 'event',
        kind: 'funnel_shot',
        payload: {
          attackerId: owner.id,
          targetId: target.id,
          fromS: Number(owner.s.toFixed(2)),
          fromD: Number(owner.d.toFixed(2)),
          fromH: Number((owner.h + 1.45).toFixed(2)),
          toS: Number(target.s.toFixed(2)),
          toD: Number(target.d.toFixed(2)),
          toH: Number((target.h + 1.05).toFixed(2)),
        },
      });
      if (target.shieldTimer > 0 || (target.ifieldTimer ?? 0) > 0) {
        target.shieldTimer = 0;
        target.ifieldTimer = 0;
        target.shieldBlocks += 1;
        this.broadcast({
          type: 'event',
          kind: 'shield_break',
          payload: {
            playerId: target.id,
            victimId: target.id,
            attackerId: owner.id,
            itemId: 'funnel_barrage',
          },
        });
      } else {
        target.spinTimer = Math.max(target.spinTimer, FUNNEL_SPIN_SEC);
        target.v = Math.max(0, target.v * FUNNEL_SPEED_MULT);
        owner.itemHits += 1;
        this.broadcast({
          type: 'event',
          kind: 'item_hit',
          payload: {
            victimId: target.id,
            attackerId: owner.id,
            itemId: 'funnel_barrage',
            blocked: false,
          },
        });
      }
    }
  }

  private updateMagnets(): void {
    for (const racer of this.racers) {
      if (racer.magnetTargetId === null) continue;
      const target = this.racerFor(racer.magnetTargetId);
      if (racer.magnetTimer <= 0 || !target || target.finished) {
        const oldTarget = racer.magnetTargetId;
        racer.magnetTargetId = null;
        racer.magnetTimer = 0;
        this.broadcast({
          type: 'event',
          kind: 'item_expire',
          payload: {
            playerId: racer.id,
            itemId: 'slipstream_magnet',
            targetId: oldTarget,
          },
        });
      }
    }
  }

  private buildCupState(cup: ActiveCup): CupState {
    const rows: CupStandingRow[] = [];
    for (const [playerId, meta] of cup.meta.entries()) {
      rows.push({
        playerId,
        name: meta.name,
        color: meta.color,
        vehicleId: meta.vehicleId,
        hatId: meta.hatId,
        isAi: meta.isAi,
        totalPoints: cup.points.get(playerId) ?? 0,
        wins: cup.wins.get(playerId) ?? 0,
        lastRoundPoints: cup.lastRoundPoints.get(playerId) ?? 0,
        rank: 0,
      });
    }
    rows.sort(
      (a, b) =>
        b.totalPoints - a.totalPoints ||
        b.wins - a.wins ||
        a.playerId.localeCompare(b.playerId),
    );
    rows.forEach((row, index) => {
      row.rank = index + 1;
    });
    return {
      id: cup.id,
      roundIndex: cup.roundIndex,
      totalRounds: cup.trackIds.length,
      trackIds: [...cup.trackIds],
      finished: cup.finished,
      standings: rows,
    };
  }

  private enterResults(serverNow: number): void {
    this.phase = 'results';
    // Transfer host if the previous host is offline (e.g. disconnected just before finish).
    this.ensureHost(serverNow);
    const meta = this.metaForActiveTrack();
    const ranked =
      this.config.mode === 'crown_chase'
        ? [...this.racers].sort((a, b) => b.crownScore - a.crownScore || a.id.localeCompare(b.id))
        : rankRacers(this.racers, meta.totalLength);
    let cupState: CupState | undefined;
    if (this.activeCup) {
      this.activeCup.lastRoundPoints.clear();
      ranked.forEach((racer, index) => {
        const record = this.recordForPlayer(racer.id);
        const rank = index + 1;
        const pts = pointsForRank(rank);
        this.activeCup!.points.set(racer.id, (this.activeCup!.points.get(racer.id) ?? 0) + pts);
        if (rank === 1) {
          this.activeCup!.wins.set(racer.id, (this.activeCup!.wins.get(racer.id) ?? 0) + 1);
        }
        this.activeCup!.lastRoundPoints.set(racer.id, pts);
        this.activeCup!.meta.set(racer.id, {
          name: record?.player.name ?? racer.id,
          color: record?.player.color ?? TEAM_COLORS[0],
          vehicleId: record?.player.vehicleId ?? DEFAULT_VEHICLE_ID,
          hatId: record?.player.hatId ?? '',
          isAi: racer.isAi,
        });
      });
      if (this.activeCup.roundIndex >= this.activeCup.trackIds.length - 1) {
        this.activeCup.finished = true;
      }
      cupState = this.buildCupState(this.activeCup);
    }

    const rankings: RaceResultRow[] = ranked.map((racer, index) => {
      const record = this.recordForPlayer(racer.id);
      const rank = index + 1;
      const pointsEarned = cupState ? pointsForRank(rank) : undefined;
      const totalPoints = cupState ? (this.activeCup?.points.get(racer.id) ?? 0) : undefined;
      return {
        playerId: racer.id,
        profileId: record?.profileId,
        name: record?.player.name ?? racer.id,
        color: record?.player.color ?? TEAM_COLORS[0],
        vehicleId: resolveEffectiveVehicleId(
          this.activeTrackId,
          record?.player.vehicleId ?? DEFAULT_VEHICLE_ID,
        ),
        hatId: record?.player.hatId ?? DEFAULT_HAT_ID,
        rank,
        finishTimeMs: racer.finished ? Math.round(racer.finishTimeMs ?? 0) : null,
        finished: racer.finished,
        disconnected: record ? !record.player.connected : !racer.connected,
        ...(racer.eliminated ? { eliminated: true } : {}),
        ...(record?.player.team ? { team: record.player.team } : {}),
        isAi: racer.isAi,
        maxSpeedKmh: Math.round(racer.maxSpeedSeen * 3.6 * 10) / 10,
        airTimeSec: Math.round(racer.airTimeTotal * 100) / 100,
        bestLapMs: racer.bestLapMs,
        airTrickCount: racer.airTrickCount,
        ...(pointsEarned !== undefined ? { pointsEarned } : {}),
        ...(totalPoints !== undefined ? { totalPoints } : {}),
      };
    });
    const teamBattle =
      this.config.mode === 'team_battle' ? computeTeamBattleScores(rankings) : undefined;
    const awards = computePartyAwards(ranked, (id) => this.recordForPlayer(id)?.player.name ?? id);
    const hlSource = this.bestHighlight ?? (this.highlightRing.length >= 6
      ? {
          score: 1,
          captionKey: 'photo_finish' as const,
          focusPlayerId: ranked[0]?.id ?? this.racers[0]?.id ?? '',
          frames: this.highlightRing.slice(-HIGHLIGHT_WINDOW_SEC * HIGHLIGHT_SAMPLE_HZ),
        }
      : null);
    const highlightReplay: HighlightReplay | undefined = hlSource
      ? {
          captionKey: hlSource.captionKey,
          focusPlayerId: hlSource.focusPlayerId,
          focusPlayerName: this.recordForPlayer(hlSource.focusPlayerId)?.player.name ?? '',
          sampleHz: HIGHLIGHT_SAMPLE_HZ,
          frames: hlSource.frames,
        }
      : undefined;
    this.lastResult = {
      rankings,
      awards,
      ...(cupState ? { cup: cupState } : {}),
      ...(teamBattle ? { teamBattle } : {}),
      ...(highlightReplay ? { highlightReplay } : {}),
    };
    this.snapshotAccMs = 0;
    this.broadcastRoomUpdate();
    this.broadcast({
      type: 'race_result',
      rankings,
      awards,
      ...(cupState ? { cup: cupState } : {}),
      ...(teamBattle ? { teamBattle } : {}),
      ...(highlightReplay ? { highlightReplay } : {}),
    });
    if (this.config.mode === 'time_trial') {
      const bestHuman = rankings.find((row) => !row.isAi && row.finished && row.finishTimeMs !== null);
      if (bestHuman && bestHuman.finishTimeMs !== null) {
        const frames = this.ghostBuffers.get(bestHuman.playerId) ?? [];
        if (frames.length >= 2) {
          void this.persistence
            .saveGhostReplay({
              trackId: this.activeTrackId,
              playerName: bestHuman.name,
              vehicleId: bestHuman.vehicleId,
              lapTimeMs: bestHuman.finishTimeMs,
              sampleHz: GHOST_SAMPLE_HZ,
              frames,
              createdAt: new Date(serverNow).toISOString(),
            })
            .catch(() => undefined);
        }
      }
    }
    if (cupState?.finished) {
      this.broadcast({
        type: 'event',
        kind: 'cup_complete',
        payload: { cupId: cupState.id, standings: cupState.standings },
      });
    }

    // Async persistence off the simulation tick; emits new_record events on PB/WR.
    const startedAtMs = this.raceStartedAtServerTime ?? serverNow;
    void this.persistence
      .recordMatch({
        trackId: this.activeTrackId,
        mode: this.config.mode,
        laps: this.config.laps,
        config: { ...this.config, gpTracks: [...this.config.gpTracks] },
        startedAtMs,
        endedAtMs: serverNow,
        participants: rankings.map((row) => ({
          playerId: row.playerId,
          profileId: row.profileId,
          isAi: row.isAi,
          nameSnapshot: row.name,
          color: row.color,
          vehicleId: row.vehicleId,
          hatId: row.hatId,
          rank: row.rank,
          finishTimeMs: row.finishTimeMs,
          bestLapMs: row.bestLapMs ?? null,
          points: row.pointsEarned ?? 0,
          maxSpeedKmh: row.maxSpeedKmh,
          airTimeSec: row.airTimeSec,
          airTrickCount: row.airTrickCount ?? 0,
        })),
        awards,
        cup: cupState,
      })
      .then((res) => {
        if (this.disposed) return;
        for (const row of rankings) {
          if (!row.profileId || row.isAi) continue;
          const cur = this.careerCache.get(row.profileId) ?? { matchesPlayed: 0, wins: 0, cupsWon: 0 };
          cur.matchesPlayed += 1;
          if (row.rank === 1) cur.wins += 1;
          if (cupState?.finished && cupState.standings[0]?.playerId === row.playerId) {
            cur.cupsWon += 1;
          }
          this.careerCache.set(row.profileId, cur);
        }
        const nameByProfile = new Map<string, { playerId: string; name: string }>();
        for (const row of rankings) {
          if (row.profileId) nameByProfile.set(row.profileId, { playerId: row.playerId, name: row.name });
        }
        for (const tr of res.trackRecords) {
          const info = nameByProfile.get(tr.profileId);
          if (!info) continue;
          this.broadcast({
            type: 'event',
            kind: 'new_record',
            payload: {
              playerId: info.playerId,
              playerName: info.name,
              recordType: tr.recordType,
              timeMs: tr.timeMs,
              isTrackRecord: true,
            },
          });
        }
      })
      .catch((error) => {
        console.warn('[cycle-racing] recordMatch failed:', error);
      });
  }

  private beginCountdown(participants: PlayerRecord[], now: number, preserveCupAi = false): void {
    const cupTrackId = this.activeCup?.trackIds[this.activeCup.roundIndex];
    const chosenTrackId = cupTrackId ?? this.config.trackId;
    this.activeTrackId = chosenTrackId;
    this.mapVote = undefined;
    this.dodgeAwarded.clear();
    this.obstacleHitCooldown.clear();
    this.funnelFireCooldown.clear();
    this.ifieldReflectCooldown.clear();
    this.highlightAccMs = 0;
    this.highlightRing = [];
    this.bestHighlight = null;
    this.crownState =
      this.config.mode === 'crown_chase'
        ? {
            holderId: null,
            s: 45,
            d: 0,
            h: 0.4,
            immunityEndsAtServerTime: 0,
            remainingSec: CROWN_MATCH_SEC,
            frenzy: false,
            scores: {},
          }
        : undefined;
    const meta = this.metaForActiveTrack();
    this.nextElimLap = 1;
    this.chaosTimerSec = 0;
    this.ghostAccMs = 0;
    this.ghostBuffers.clear();
    this.seedSeq += 1;
    this.rng = createSeedRng((this.seedSeq * 0x9e3779b1) >>> 0);

    const existingAi: PlayerRecord[] = [];
    for (const [id, record] of [...this.records.entries()]) {
      if (record.player.isAi) {
        if (preserveCupAi) existingAi.push(record);
        else this.records.delete(id);
      }
    }

    const targetTotal = this.config.fillToRacers;
    const desiredTotal =
      targetTotal > 0
        ? Math.min(MAX_RACERS, Math.max(targetTotal, participants.length))
        : participants.length;
    const allParticipants = [...participants];
    if (preserveCupAi) {
      for (const aiRec of existingAi) {
        if (allParticipants.length >= desiredTotal) {
          this.records.delete(aiRec.id);
        } else {
          aiRec.ai = new AiDriver(aiRec.id, (this.seedSeq * 0x9e3779b1) >>> 0, this.config.aiDifficulty);
          allParticipants.push(aiRec);
        }
      }
    }
    const aiCount = Math.max(0, desiredTotal - allParticipants.length);
    const defaultVehicle = pickDefaultVehicleId();
    const availableVehicles = getCatalog()
      .vehicles.filter((v) => v.hidden !== true)
      .map((v) => v.id);
    const vehiclePool = availableVehicles.length > 0 ? availableVehicles : [defaultVehicle];
    for (let i = 0; i < aiCount; i++) {
      const id = `ai_${++this.aiSeq}`;
      const color =
        TEAM_COLORS[(allParticipants.length + i) % TEAM_COLORS.length] ?? TEAM_COLORS[0];
      const aiHat = AI_HAT_POOL[Math.floor(this.rng() * AI_HAT_POOL.length)] ?? '';
      const aiVehicle = vehiclePool[(i + allParticipants.length) % vehiclePool.length] ?? defaultVehicle;
      const player: RoomPlayer = {
        id,
        name: `AI ${this.aiSeq}`,
        color,
        hatId: aiHat,
        vehicleId: aiVehicle,
        device: 'pc',
        role: 'racer',
        isHost: false,
        isAi: true,
        ready: true,
        connected: true,
      };
      const record: PlayerRecord = {
        id,
        profileId: '',
        token: '',
        joinedAt: now + i + 1,
        player,
        lastInput: defaultInput(),
        inputQueue: [],
        boostPressAt: null,
        disconnectHandled: false,
        lastEmoteAt: 0,
        lastCheerAt: 0,
        ai: new AiDriver(id, (this.seedSeq * 0x9e3779b1) >>> 0, this.config.aiDifficulty),
      };
      this.records.set(id, record);
      allParticipants.push(record);
    }

    if (this.config.mode === 'team_battle') {
      allParticipants.forEach((rec, idx) => {
        if (!rec.player.team) {
          rec.player.team = idx % 2 === 0 ? 'red' : 'blue';
        }
      });
    }

    this.racers = createStartGrid(
      meta,
      allParticipants.map((record) => record.id),
      this.config.laps,
    );
    for (const racer of this.racers) {
      const record = this.recordForPlayer(racer.id);
      if (record) {
        racer.isAi = record.player.isAi;
        racer.connected = record.player.connected;
        record.lastInput = defaultInput();
    record.inputQueue.length = 0;
        record.boostPressAt = null;
        record.disconnectHandled = false;
      }
    }
    this.itemBoxes = this.config.itemsEnabled ? this.buildItemBoxes(meta) : [];
    this.worldItems = [];
    this.hazardMeta.clear();
    this.lastResult = undefined;
    this.finishDeadlineServerTime = undefined;
    this.raceStartedAtServerTime = undefined;
    this.raceAccMs = 0;
    this.raceClockMs = 0;
    this.snapshotAccMs = 0;
    this.prevBoostPad.clear();
    this.prevLap.clear();
    this.prevFinished.clear();
    this.phase = 'countdown';
    this.startAtServerTime = now + this.countdownMs;
    this.broadcastRoomUpdate();
    this.broadcast({
      type: 'race_countdown',
      startAtServerTime: this.startAtServerTime,
      countdownMs: this.countdownMs,
      trackId: this.activeTrackId,
      seed: this.seedSeq,
    });
  }

  private buildItemBoxes(meta: TrackMeta): BoxState[] {
    let index = 0;
    const boxes: BoxState[] = [];
    for (const trigger of meta.triggers) {
      if (trigger.type !== 'ITEM_BOX') continue;
      index += 1;
      boxes.push({
        id: trigger.id ?? `box_${String(index).padStart(2, '0')}`,
        active: true,
      });
    }
    return boxes;
  }

  private buildRacerSnapshots(now: number): RacerSnapshot[] {
    const meta = this.metaForActiveTrack();
    const ranked =
      this.config.mode === 'crown_chase'
        ? [...this.racers].sort((a, b) => b.crownScore - a.crownScore || a.id.localeCompare(b.id))
        : rankRacers(this.racers, meta.totalLength);
    const rankById = new Map<string, number>();
    ranked.forEach((racer, idx) => rankById.set(racer.id, idx + 1));
    return this.racers.map((racer) => {
      const record = this.recordForPlayer(racer.id);
      const snapshot: RacerSnapshot = {
        id: racer.id,
        s: Number(racer.s.toFixed(4)),
        d: Number(racer.d.toFixed(4)),
        h: Number(racer.h.toFixed(4)),
        v: Number(racer.v.toFixed(4)),
        vy: Number(racer.vy.toFixed(4)),
        vd: Number(racer.vd.toFixed(4)),
        steer: Number(racer.steer.toFixed(4)),
        lap: racer.lap,
        rank: rankById.get(racer.id) ?? 1,
        nextCheckpointOrder: racer.nextCheckpointOrder,
        boostEnergy: Number(racer.boostEnergy.toFixed(2)),
        posture: racer.posture,
        boosting: racer.boosting,
        boostPadTimer: Number(racer.boostPadTimer.toFixed(3)),
        shieldTimer: Number(racer.shieldTimer.toFixed(3)),
        spinTimer: Number(racer.spinTimer.toFixed(3)),
        stallTimer: Number(racer.stallTimer.toFixed(3)),
        startBurstTimer: Number(racer.startBurstTimer.toFixed(3)),
        heldItem: racer.heldItem,
        heldItemCharges: racer.heldItemCharges,
        heldItem2: racer.heldItem2,
        heldItem2Charges: racer.heldItem2Charges,
        pendingItem: racer.pendingItem,
        pendingItemSlot: racer.pendingItemSlot,
        itemRollEndsAtServerTime: racer.itemRollEndsAt ?? null,
        superSprintTimer: Number(racer.superSprintTimer.toFixed(3)),
        drafting: racer.drafting,
        magnetTargetId: racer.magnetTargetId,
        magnetTimer: Number(racer.magnetTimer.toFixed(3)),
        crosswindTimer: Number(racer.crosswindTimer.toFixed(3)),
        coneSlowTimer: Number(racer.coneSlowTimer.toFixed(3)),
        mudSlowTimer: Number(racer.mudSlowTimer.toFixed(3)),
        lastProcessedSeq: racer.lastProcessedSeq,
        lastItemUseSeq: racer.lastItemUseSeq,
        finished: racer.finished,
        ...(racer.eliminated ? { eliminated: true } : {}),
        connected: record ? record.player.connected : racer.connected,
        isAi: racer.isAi,
        maxSpeedSeen: Number(racer.maxSpeedSeen.toFixed(4)),
        airTimeTotal: Number(racer.airTimeTotal.toFixed(3)),
        offroadTimeTotal: Number(racer.offroadTimeTotal.toFixed(3)),
        currentLapMs:
          racer.lap >= 1 && !racer.finished
            ? Math.max(0, Math.round(this.raceClockMs - racer.currentLapStartMs))
            : 0,
        lastLapMs: racer.lastLapMs,
        bestLapMs: racer.bestLapMs,
        airTrickCount: racer.airTrickCount,
        hopCooldownTimer: Number(racer.hopCooldownTimer.toFixed(3)),
        hopCount: racer.hopCount,
        perfectDodgeCount: racer.perfectDodgeCount,
        megaTimer: Number(racer.megaTimer.toFixed(3)),
        crownScore: Math.round(racer.crownScore),
        ghostTimer: Number(racer.ghostTimer.toFixed(3)),
        empLockTimer: Number((racer.empLockTimer ?? 0).toFixed(3)),
        transAmTimer: Number((racer.transAmTimer ?? 0).toFixed(3)),
        ifieldTimer: Number((racer.ifieldTimer ?? 0).toFixed(3)),
        funnelTimer: Number((racer.funnelTimer ?? 0).toFixed(3)),
        funnelCharges: racer.funnelCharges ?? 0,
        stealthTimer: Number((racer.stealthTimer ?? 0).toFixed(3)),
      };
      if (racer.finished && racer.finishTimeMs !== undefined) {
        snapshot.finishTimeMs = Math.round(racer.finishTimeMs);
      }
      return snapshot;
    });
  }

  private buildSnapshotMessage(now: number): Extract<S2CMessage, { type: 'snapshot' }> {
    return {
      type: 'snapshot',
      tick: Math.round(this.raceClockMs / this.stepMs),
      serverTime: now,
      racers: this.buildRacerSnapshots(now),
      worldItems: this.worldItems.map((item) => ({ ...item })),
      itemBoxes: this.itemBoxes.map((box) => ({ ...box })),
    };
  }

  private metaForActiveTrack(): TrackMeta {
    let raw: TrackMeta;
    try {
      raw = getTrackMeta(this.activeTrackId || this.config.trackId || DEFAULT_TRACK_ID);
    } catch {
      raw = getTrackMeta(DEFAULT_TRACK_ID);
    }
    return transformTrackMetaForVariant(raw, this.config.layoutVariant ?? 'normal');
  }

  private featuresForActiveTrack(): ReturnType<typeof getTrackFeatures> {
    const id = this.activeTrackId || this.config.trackId || DEFAULT_TRACK_ID;
    let raw: TrackMeta;
    try {
      raw = getTrackMeta(id);
    } catch {
      raw = getTrackMeta(DEFAULT_TRACK_ID);
    }
    return getTrackFeatures(id, raw, this.config.layoutVariant ?? 'normal');
  }
}

/**
 * Build Phase 1 party awards (极速先锋 / 飞跃达人 / 弯道稳健王 / 完赛铁人) from
 * final racer states. Deterministic tie-breaking by racer id.
 */
export function computePartyAwards(
  racers: readonly RacerState[],
  nameOf: (id: string) => string,
): PartyAward[] {
  if (racers.length === 0) return [];
  const sorted = [...racers].sort((a, b) => a.id.localeCompare(b.id));
  const awards: PartyAward[] = [];

  const fastest = [...sorted].sort(
    (a, b) => b.maxSpeedSeen - a.maxSpeedSeen || a.id.localeCompare(b.id),
  )[0];
  awards.push({
    id: 'speed_demon',
    title: '极速先锋',
    description: '全场最高冲刺速度',
    playerId: fastest.id,
    playerName: nameOf(fastest.id),
    valueLabel: `${Math.round(fastest.maxSpeedSeen * 3.6)} km/h`,
  });

  const flyer = [...sorted].sort(
    (a, b) => b.airTimeTotal - a.airTimeTotal || a.id.localeCompare(b.id),
  )[0];
  if (flyer.airTimeTotal > 0) {
    awards.push({
      id: 'air_master',
      title: '飞跃达人',
      description: '腾空时间最长',
      playerId: flyer.id,
      playerName: nameOf(flyer.id),
      valueLabel: `${flyer.airTimeTotal.toFixed(1)} s`,
    });
  }

  const steadiest = [...sorted].sort(
    (a, b) => a.offroadTimeTotal - b.offroadTimeTotal || a.id.localeCompare(b.id),
  )[0];
  awards.push({
    id: 'line_master',
    title: '弯道稳健王',
    description: '最稳走线，最少驶入路肩',
    playerId: steadiest.id,
    playerName: nameOf(steadiest.id),
    valueLabel: `${steadiest.offroadTimeTotal.toFixed(1)} s 路肩`,
  });

  const finishers = sorted
    .filter((racer) => racer.finished && racer.finishTimeMs !== undefined)
    .sort(
      (a, b) =>
        (b.finishTimeMs ?? 0) - (a.finishTimeMs ?? 0) || a.id.localeCompare(b.id),
    );
  if (finishers.length > 0) {
    const iron = finishers[0];
    awards.push({
      id: 'iron_finisher',
      title: '完赛铁人',
      description: '坚持完赛的耐力车手',
      playerId: iron.id,
      playerName: nameOf(iron.id),
      valueLabel: `${((iron.finishTimeMs ?? 0) / 1000).toFixed(1)} s`,
    });
  }

  const itemMaster = [...sorted].sort(
    (a, b) =>
      b.itemsUsed - a.itemsUsed ||
      b.itemHits - a.itemHits ||
      a.id.localeCompare(b.id),
  )[0];
  if (itemMaster && itemMaster.itemsUsed > 0) {
    awards.push({
      id: 'item_master',
      title: '道具大师',
      description: '本局释放道具次数最多',
      playerId: itemMaster.id,
      playerName: nameOf(itemMaster.id),
      valueLabel: `${itemMaster.itemsUsed} 次`,
    });
  }

  const bananaCollector = [...sorted].sort(
    (a, b) => b.bananaHits - a.bananaHits || a.id.localeCompare(b.id),
  )[0];
  if (bananaCollector && bananaCollector.bananaHits > 0) {
    awards.push({
      id: 'banana_collector',
      title: '香蕉皮收藏家',
      description: '本局踩中香蕉皮次数最多（笑）',
      playerId: bananaCollector.id,
      playerName: nameOf(bananaCollector.id),
      valueLabel: `${bananaCollector.bananaHits} 次`,
    });
  }

  return awards;
}
