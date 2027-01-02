/**
 * WebSocket client for the LAN party protocol (02 §3.2–3.3, §4.3).
 *
 * Responsibilities:
 *  - JSON C2S / S2C messaging over `/ws` with typed event emitter
 *  - sessionStorage identity persistence (`playerId` + `reconnectToken`) and
 *    auto-reconnect on unexpected close
 *  - ping / pong clock sync (`rttMs`, `clockOffsetMs`, `serverNow()`)
 *  - client-side prediction & reconciliation for the local racer using the
 *    exact same `stepRacer` from `@cycle-racing/shared`
 *  - remote racer snapshot buffering + interpolation at `serverNow() - 80ms`
 *
 * Pure Vanilla TypeScript: only `WebSocket` / `sessionStorage` are touched at
 * runtime, each guarded so the module stays safe under SSR / unit tests.
 */

import {
  computeDraft,
  computeProgress,
  computeRampSurfaceH,
  computeRubberBand,
  DEFAULT_VEHICLE_ID as SHARED_DEFAULT_VEHICLE_ID,
  getTrackFeatures,
  getTrackMeta,
  getVehicleStats,
  resolveEffectiveVehicleId,
  shortestSignedDeltaS,
  stepRacer,
  transformTrackMetaForVariant,
  wrapArcLength,
} from '@cycle-racing/shared';
import type {
  C2SMessage,
  CupState,
  EmoteId,
  HighlightReplay,
  LayoutVariant,
  MutatorId,
  PartyAward,
  PlayerInput,
  Posture,
  RaceResultRow,
  RacerSnapshot,
  RacerState,
  RoomConfig,
  RoomState,
  S2CMessage,
  TeamBattleSummary,
  TeamId,
  TrackFeatures,
  TrackMeta,
} from '@cycle-racing/shared';

// ---------------------------------------------------------------------------
// Exported types
// ---------------------------------------------------------------------------

export type ConnectionState = 'disconnected' | 'connecting' | 'connected' | 'reconnecting';

export interface NetClientEvents {
  welcome: Extract<S2CMessage, { type: 'welcome' }>;
  roomUpdate: RoomState;
  countdown: Extract<S2CMessage, { type: 'race_countdown' }>;
  snapshot: Extract<S2CMessage, { type: 'snapshot' }>;
  event: Extract<S2CMessage, { type: 'event' }>;
  raceResult: {
    rankings: RaceResultRow[];
    awards: PartyAward[];
    cup?: CupState;
    teamBattle?: TeamBattleSummary;
    highlightReplay?: HighlightReplay;
  };
  error: Extract<S2CMessage, { type: 'error' }>;
  connectionState: { state: ConnectionState; detail?: string };
}

/** Render-ready racer state, structurally compatible with TrackScene's `RacerRenderState`. */
export interface NetRenderRacer {
  id: string;
  vehicleId: string;
  color: string;
  hatId: string | null;
  s: number;
  d: number;
  h: number;
  v: number;
  vd: number;
  steer: number;
  posture: Posture;
  boosting: boolean;
  boostPadTimer: number;
  shieldTimer?: number;
  spinTimer?: number;
  superSprintTimer?: number;
  drafting?: boolean;
  pendingItem?: string | null;
  itemRollEndsAtServerTime?: number | null;
  magnetTargetId?: string | null;
  crosswindTimer?: number;
  coneSlowTimer?: number;
  megaTimer?: number;
  crownScore?: number;
  ghostTimer?: number;
  heldItem?: string | null;
  heldItem2?: string | null;
  pendingItemSlot?: 0 | 1;
  empLockTimer?: number;
  transAmTimer?: number;
  ifieldTimer?: number;
  funnelTimer?: number;
  funnelCharges?: number;
  stealthTimer?: number;
}

export interface NetClientOptions {
  url?: string;
  autoReconnect?: boolean;
  restoreSession?: boolean;
  pingIntervalMs?: number;
  interpolationDelayMs?: number;
  storage?: Storage | null;
  now?: () => number;
}

// ---------------------------------------------------------------------------
// Internal types / constants
// ---------------------------------------------------------------------------

type SnapshotMessage = Extract<S2CMessage, { type: 'snapshot' }>;
type WelcomeMessage = Extract<S2CMessage, { type: 'welcome' }>;
type CountdownMessage = Extract<S2CMessage, { type: 'race_countdown' }>;
type ErrorMessage = Extract<S2CMessage, { type: 'error' }>;
type PongMessage = Extract<S2CMessage, { type: 'pong' }>;

interface BufferedSnapshot {
  serverTime: number;
  racers: Map<string, RacerSnapshot>;
}

interface StoredSession {
  playerId: string;
  reconnectToken: string;
}

const SESSION_STORAGE_KEY = 'cycle_racing_session_v1';
const PROFILE_ID_STORAGE_KEY = 'cycle_racing_profile_id_v1';
const DEFAULT_PING_INTERVAL_MS = 2000;
const DEFAULT_INTERPOLATION_DELAY_MS = 100;
const RECONNECT_DELAY_MS = 1000;
/** Shared physics fixed step (30 Hz, 02 §3.2). */
const FIXED_STEP_SEC = 1 / 30;
const MAX_PENDING_INPUTS = 120;
const SNAPSHOT_BUFFER_WINDOW_MS = 1500;
const MAX_SNAPSHOT_BUFFER_ENTRIES = 120;

/** Reconciliation thresholds (metres, 02 §3.2). */
const POSITION_ERROR_IGNORE_M = 0.08;
const POSITION_ERROR_SNAP_M = 3.5;
const VISUAL_ERROR_DECAY_HZ = 14;
const VISUAL_ERROR_SNAP_M = 4.0;
const CORRECTION_BLEND = 0.25;
const LATERAL_ERROR_VD_BLEND_M = 0.22;

const DEFAULT_TRACK_ID = 'graybox_oval';
const DEFAULT_VEHICLE_ID = 'graybox_road';
const DEFAULT_COLOR = '#E63946';

const WS_OPEN = 1;
const WS_CONNECTING = 0;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function finiteNumber(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function isPostureLike(value: unknown): value is Posture {
  return (
    value === 'sit' ||
    value === 'sprint' ||
    value === 'tuck' ||
    value === 'air' ||
    value === 'spin' ||
    value === 'celebrate'
  );
}

/** Minimal structural check for inbound room state (malformed messages are ignored). */
function isRoomStateLike(value: unknown): value is RoomState {
  return (
    isRecord(value) &&
    typeof value.phase === 'string' &&
    isRecord(value.config) &&
    Array.isArray(value.players)
  );
}

/** Minimal structural check for inbound racer snapshots. */
function isRacerSnapshotLike(value: unknown): value is RacerSnapshot {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.s === 'number' &&
    Number.isFinite(value.s) &&
    typeof value.d === 'number' &&
    Number.isFinite(value.d) &&
    typeof value.h === 'number' &&
    Number.isFinite(value.h) &&
    typeof value.v === 'number' &&
    Number.isFinite(value.v)
  );
}

function clamp01(value: number): number {
  if (value < 0) return 0;
  if (value > 1) return 1;
  return value;
}

function lerpNumber(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function defaultWebSocketUrl(): string {
  const isHttps = typeof location !== 'undefined' && location.protocol === 'https:';
  const host =
    typeof location !== 'undefined' && typeof location.host === 'string' && location.host.length > 0
      ? location.host
      : 'localhost:3000';
  return `${isHttps ? 'wss' : 'ws'}://${host}/ws`;
}

function resolveStorage(provided: Storage | null | undefined): Storage | null {
  if (provided !== undefined) return provided;
  try {
    if (typeof sessionStorage !== 'undefined') return sessionStorage;
  } catch {
    /* sessionStorage access can throw in sandboxed contexts */
  }
  return null;
}

function cloneRacerState(state: RacerState): RacerState {
  return { ...state };
}

/** Convert authoritative snapshot to the mutable simulation state. */
export function racerStateFromSnapshot(snapshot: RacerSnapshot, meta: TrackMeta | null = null): RacerState {
  const state: RacerState = {
    id: snapshot.id,
    s: finiteNumber(snapshot.s),
    d: finiteNumber(snapshot.d),
    h: finiteNumber(snapshot.h),
    v: finiteNumber(snapshot.v),
    vy: finiteNumber(snapshot.vy),
    vd: finiteNumber(snapshot.vd),
    steer: finiteNumber(snapshot.steer),
    lap: finiteNumber(snapshot.lap),
    nextCheckpointOrder: finiteNumber(snapshot.nextCheckpointOrder, 1),
    boostEnergy: finiteNumber(snapshot.boostEnergy),
    posture: isPostureLike(snapshot.posture) ? snapshot.posture : 'sit',
    boosting: snapshot.boosting === true,
    boostPadTimer: finiteNumber(snapshot.boostPadTimer),
    shieldTimer: finiteNumber(snapshot.shieldTimer),
    spinTimer: finiteNumber(snapshot.spinTimer),
    stallTimer: finiteNumber(snapshot.stallTimer),
    startBurstTimer: finiteNumber(snapshot.startBurstTimer),
    heldItem: snapshot.heldItem ?? null,
    heldItemCharges: snapshot.heldItemCharges ?? 0,
    heldItem2: snapshot.heldItem2 ?? null,
    heldItem2Charges: snapshot.heldItem2Charges ?? 0,
    pendingItem: snapshot.pendingItem ?? null,
    pendingItemSlot: snapshot.pendingItemSlot === 1 ? 1 : 0,
    superSprintTimer: finiteNumber(snapshot.superSprintTimer),
    magnetTargetId: snapshot.magnetTargetId ?? null,
    magnetTimer: finiteNumber(snapshot.magnetTimer),
    crosswindTimer: finiteNumber(snapshot.crosswindTimer),
    coneSlowTimer: finiteNumber(snapshot.coneSlowTimer),
    mudSlowTimer: finiteNumber(snapshot.mudSlowTimer),
    megaTimer: finiteNumber(snapshot.megaTimer),
    crownScore: finiteNumber(snapshot.crownScore),
    ghostTimer: finiteNumber(snapshot.ghostTimer),
    empLockTimer: finiteNumber(snapshot.empLockTimer),
    transAmTimer: finiteNumber(snapshot.transAmTimer),
    ifieldTimer: finiteNumber(snapshot.ifieldTimer),
    funnelTimer: finiteNumber(snapshot.funnelTimer),
    funnelCharges: finiteNumber(snapshot.funnelCharges),
    stealthTimer: finiteNumber(snapshot.stealthTimer),
    drafting: snapshot.drafting === true,
    lastConsumedItemSeq: finiteNumber(snapshot.lastItemUseSeq),
    itemsUsed: 0,
    itemHits: 0,
    shieldBlocks: 0,
    bananaHits: 0,
    lastProcessedSeq: finiteNumber(snapshot.lastProcessedSeq),
    lastItemUseSeq: finiteNumber(snapshot.lastItemUseSeq),
    finished: snapshot.finished === true,
    connected: snapshot.connected !== false,
    isAi: snapshot.isAi === true,
    maxSpeedSeen: finiteNumber(snapshot.maxSpeedSeen),
    airTimeTotal: finiteNumber(snapshot.airTimeTotal),
    offroadTimeTotal: finiteNumber(snapshot.offroadTimeTotal),
    airborne: false,
    onRamp: false,
    airTrickUsed: finiteNumber(snapshot.h) > 0.3,
    onBoostPad: finiteNumber(snapshot.boostPadTimer) > 0,
    currentLapStartMs: 0,
    lastLapMs: snapshot.lastLapMs ?? null,
    bestLapMs: snapshot.bestLapMs ?? null,
    airTrickCount: finiteNumber(snapshot.airTrickCount),
    hopCooldownTimer: finiteNumber(snapshot.hopCooldownTimer),
    hopBufferTimer: 0,
    hopActive: false,
    hopCount: finiteNumber(snapshot.hopCount),
    perfectDodgeCount: finiteNumber(snapshot.perfectDodgeCount),
    onBouncePad: false,
  };
  // Reconstruct internal jump/ramp/pad latches from the authoritative snapshot so
  // replaying pending inputs mid-air never collapses the predicted hop to h = 0.
  const height = finiteNumber(snapshot.h);
  if (meta) {
    const rampSurfaceH = computeRampSurfaceH(meta, snapshot.s, snapshot.d);
    if (rampSurfaceH > 0.01 && height <= rampSurfaceH + 0.05) {
      state.onRamp = true;
      state.airborne = false;
    } else if (height > 0.01) {
      state.airborne = true;
    }
  } else if (height > 0.01) {
    state.airborne = true;
  }
  if (typeof snapshot.finishTimeMs === 'number' && Number.isFinite(snapshot.finishTimeMs)) {
    state.finishTimeMs = snapshot.finishTimeMs;
  }
  if (typeof snapshot.itemRollEndsAtServerTime === 'number' && Number.isFinite(snapshot.itemRollEndsAtServerTime)) {
    state.itemRollEndsAt = snapshot.itemRollEndsAtServerTime;
  }
  return state;
}

/**
 * Copy server-authoritative, non-positional fields (lap / energy / timers /
 * items / flags / stats) onto a predicted state. Internal jump latches stay
 * from the prediction because they are not part of `RacerSnapshot`.
 */
export function mergeAuthoritativeNonPositional(target: RacerState, source: RacerState): void {
  target.lap = source.lap;
  target.nextCheckpointOrder = source.nextCheckpointOrder;
  target.boostEnergy = source.boostEnergy;
  target.posture = source.posture;
  target.boosting = source.boosting;
  target.boostPadTimer = source.boostPadTimer;
  target.shieldTimer = source.shieldTimer;
  target.spinTimer = source.spinTimer;
  target.stallTimer = source.stallTimer;
  target.startBurstTimer = source.startBurstTimer;
  target.heldItem = source.heldItem;
  target.heldItemCharges = source.heldItemCharges;
  target.heldItem2 = source.heldItem2;
  target.heldItem2Charges = source.heldItem2Charges;
  target.pendingItem = source.pendingItem;
  target.pendingItemSlot = source.pendingItemSlot;
  target.itemRollEndsAt = source.itemRollEndsAt;
  target.superSprintTimer = source.superSprintTimer;
  target.magnetTargetId = source.magnetTargetId;
  target.magnetTimer = source.magnetTimer;
  target.crosswindTimer = source.crosswindTimer;
  target.coneSlowTimer = source.coneSlowTimer;
  target.mudSlowTimer = source.mudSlowTimer;
  target.drafting = source.drafting;
  target.lastProcessedSeq = Math.max(target.lastProcessedSeq, source.lastProcessedSeq);
  target.lastItemUseSeq = Math.max(target.lastItemUseSeq, source.lastItemUseSeq);
  target.lastConsumedItemSeq = Math.max(
    target.lastConsumedItemSeq,
    source.lastItemUseSeq,
  );
  target.finished = source.finished;
  if (source.finishTimeMs !== undefined) target.finishTimeMs = source.finishTimeMs;
  else delete target.finishTimeMs;
  target.connected = source.connected;
  target.isAi = source.isAi;
  target.maxSpeedSeen = source.maxSpeedSeen;
  target.airTimeTotal = source.airTimeTotal;
  target.offroadTimeTotal = source.offroadTimeTotal;
  target.lastLapMs = source.lastLapMs;
  target.bestLapMs = source.bestLapMs;
  target.airTrickCount = source.airTrickCount;
}

interface PredictionFieldRacer {
  id: string;
  s: number;
  d: number;
  finished?: boolean;
  lap?: number;
}

/** Pure prediction option builder shared by NetClient and tests. */
export function buildPredictionStepOptions(
  predicted: RacerState,
  latest: readonly PredictionFieldRacer[],
  meta: TrackMeta,
  rubberBandEnabled: boolean,
  elapsedMs: number,
  vehicleId = DEFAULT_VEHICLE_ID,
  vehicleStatsEnabled = false,
  trackFeatures: TrackFeatures | null = null,
  mutators: readonly MutatorId[] = [],
) {
  const field = latest.map((r) => ({ id: r.id, s: r.s, d: r.d, finished: r.finished }));
  const selfIdx = field.findIndex((r) => r.id === predicted.id);
  const self = { id: predicted.id, s: predicted.s, d: predicted.d, finished: predicted.finished };
  if (selfIdx >= 0) field[selfIdx] = self;
  else field.push(self);
  const draft = computeDraft(
    { ...self, shieldTimer: predicted.shieldTimer },
    field,
    meta.totalLength,
  );
  let leaderProgress = computeProgress(predicted, meta.totalLength);
  for (const r of latest) {
    leaderProgress = Math.max(
      leaderProgress,
      computeProgress({ lap: r.lap ?? 0, s: r.s }, meta.totalLength),
    );
  }
  const rubberBand = computeRubberBand(
    computeProgress(predicted, meta.totalLength),
    leaderProgress,
    rubberBandEnabled && !predicted.finished,
  );
  const magnetTarget = predicted.magnetTargetId
    ? latest.find((r) => r.id === predicted.magnetTargetId)
    : undefined;
  return {
    elapsedMs,
    draft: draft.speedMult,
    rubberBand,
    magnetTargetD: magnetTarget ? magnetTarget.d : null,
    vehicleStats: getVehicleStats(vehicleId, vehicleStatsEnabled),
    trackFeatures,
    mutators,
  };
}

export class NetClient {
  /** Smoothed round-trip time in milliseconds (0 until first pong). */
  public rttMs = 0;
  /** `serverTime - localTime` estimate in milliseconds (0 until synced). */
  public clockOffsetMs = 0;

  private readonly url: string;
  private readonly autoReconnect: boolean;
  private readonly pingIntervalMs: number;
  private readonly interpolationDelayMs: number;
  private readonly storage: Storage | null;
  private readonly now: () => number;

  private readonly listenerMap = new Map<keyof NetClientEvents, Set<(payload: unknown) => void>>();

  private ws: WebSocket | null = null;
  private disposed = false;
  private manualClose = false;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;

  private _connectionState: ConnectionState = 'disconnected';
  private _room: RoomState | null = null;
  private _playerId: string | null = null;
  private _reconnectToken: string | null = null;

  private readonly snapshotBuffer: BufferedSnapshot[] = [];
  private latestSnapshot: SnapshotMessage | null = null;
  private raceStartAtServerTime: number | null = null;

  private prevPredictedState: RacerState | null = null;
  private predictedState: RacerState | null = null;
  private pendingInputs: PlayerInput[] = [];
  private confirmedSeq = -1;
  /** Render-only reconciliation offset decayed smoothly so snaps never visibly pop. */
  private visualErrorS = 0;
  private visualErrorD = 0;
  private visualErrorH = 0;

  constructor(options?: NetClientOptions) {
    this.url = options?.url && options.url.length > 0 ? options.url : defaultWebSocketUrl();
    this.autoReconnect = options?.autoReconnect ?? true;

    const pingMs = options?.pingIntervalMs;
    this.pingIntervalMs =
      typeof pingMs === 'number' && Number.isFinite(pingMs) && pingMs > 0
        ? pingMs
        : DEFAULT_PING_INTERVAL_MS;

    const delayMs = options?.interpolationDelayMs;
    this.interpolationDelayMs =
      typeof delayMs === 'number' && Number.isFinite(delayMs) && delayMs >= 0
        ? delayMs
        : DEFAULT_INTERPOLATION_DELAY_MS;

    this.storage = resolveStorage(options?.storage);
    this.now = options?.now ?? (() => Date.now());

    if (options?.restoreSession !== false) {
      const saved = this.readStoredSession();
      if (saved) {
        this._playerId = saved.playerId;
        this._reconnectToken = saved.reconnectToken;
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Read-only state
  // ---------------------------------------------------------------------------

  get playerId(): string | null {
    return this._playerId;
  }

  get reconnectToken(): string | null {
    return this._reconnectToken;
  }

  get room(): RoomState | null {
    return this._room;
  }

  get connectionState(): ConnectionState {
    return this._connectionState;
  }

  serverNow(): number {
    return this.now() + this.clockOffsetMs;
  }

  // ---------------------------------------------------------------------------
  // Typed event emitter
  // ---------------------------------------------------------------------------

  on<K extends keyof NetClientEvents>(
    event: K,
    handler: (payload: NetClientEvents[K]) => void,
  ): () => void {
    let handlers = this.listenerMap.get(event);
    if (!handlers) {
      handlers = new Set<(payload: unknown) => void>();
      this.listenerMap.set(event, handlers);
    }
    const stored = handler as unknown as (payload: unknown) => void;
    handlers.add(stored);
    return () => {
      const current = this.listenerMap.get(event);
      if (!current) return;
      current.delete(stored);
      if (current.size === 0) this.listenerMap.delete(event);
    };
  }

  onWelcome(handler: (payload: NetClientEvents['welcome']) => void): () => void {
    return this.on('welcome', handler);
  }

  onRoomUpdate(handler: (payload: RoomState) => void): () => void {
    return this.on('roomUpdate', handler);
  }

  onCountdown(handler: (payload: NetClientEvents['countdown']) => void): () => void {
    return this.on('countdown', handler);
  }

  onSnapshot(handler: (payload: NetClientEvents['snapshot']) => void): () => void {
    return this.on('snapshot', handler);
  }

  onEvent(handler: (payload: NetClientEvents['event']) => void): () => void {
    return this.on('event', handler);
  }

  onRaceResult(handler: (payload: NetClientEvents['raceResult']) => void): () => void {
    return this.on('raceResult', handler);
  }

  onError(handler: (payload: NetClientEvents['error']) => void): () => void {
    return this.on('error', handler);
  }

  onConnectionState(handler: (payload: NetClientEvents['connectionState']) => void): () => void {
    return this.on('connectionState', handler);
  }

  private emit<K extends keyof NetClientEvents>(event: K, payload: NetClientEvents[K]): void {
    const handlers = this.listenerMap.get(event);
    if (!handlers || handlers.size === 0) return;
    for (const handler of [...handlers]) {
      try {
        (handler as (value: NetClientEvents[K]) => void)(payload);
      } catch (error) {
        if (typeof console !== 'undefined' && typeof console.error === 'function') {
          console.error('[NetClient] listener error:', error);
        }
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Connection lifecycle
  // ---------------------------------------------------------------------------

  connect(): void {
    if (this.disposed) return;
    if (this.ws && (this.ws.readyState === WS_CONNECTING || this.ws.readyState === WS_OPEN)) {
      return;
    }
    this.clearReconnectTimer();
    this.manualClose = false;

    if (typeof WebSocket === 'undefined') {
      this.setState('disconnected', 'websocket_unavailable');
      return;
    }

    let socket: WebSocket;
    try {
      socket = new WebSocket(this.url);
    } catch (error) {
      const detail = error instanceof Error ? error.message : 'websocket_failed';
      this.setState('disconnected', detail);
      return;
    }

    this.ws = socket;
    this.setState('connecting');

    socket.onopen = () => this.handleSocketOpen(socket);
    socket.onmessage = (event: MessageEvent) => this.handleSocketMessage(socket, event.data);
    socket.onclose = () => this.handleSocketClose(socket);
    socket.onerror = () => {
      /* Browsers always follow an error event with close; handled there. */
    };
  }

  disconnect(): void {
    if (this.disposed) return;
    this.manualClose = true;
    this.clearReconnectTimer();
    this.stopPingTimer();
    const socket = this.ws;
    this.ws = null;
    if (socket) this.closeSocket(socket, 1000, 'client_disconnect');
    this.setState('disconnected');
  }

  /** Forget the persisted identity, prediction and snapshot buffers. */
  clearSession(): void {
    this.removeStoredSession();
    this._playerId = null;
    this._reconnectToken = null;
    this.resetPrediction();
    this.resetInterpolation();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.manualClose = true;
    this.clearReconnectTimer();
    this.stopPingTimer();
    const socket = this.ws;
    this.ws = null;
    if (socket) this.closeSocket(socket, 1000, 'client_dispose');
    this.listenerMap.clear();
    this.resetPrediction();
    this.resetInterpolation();
    this._connectionState = 'disconnected';
  }

  private closeSocket(socket: WebSocket, code: number, reason: string): void {
    try {
      socket.onopen = null;
      socket.onmessage = null;
      socket.onerror = null;
      socket.onclose = null;
      if (socket.readyState === WS_CONNECTING || socket.readyState === WS_OPEN) {
        socket.close(code, reason);
      }
    } catch {
      /* ignore close failures */
    }
  }

  private handleSocketOpen(socket: WebSocket): void {
    if (this.ws !== socket || this.disposed) return;
    this.setState('connected');

    // Auto-resume an existing session; otherwise wait for an explicit `join`.
    if (this._playerId && this._reconnectToken) {
      this.sendRaw({
        type: 'reconnect',
        playerId: this._playerId,
        reconnectToken: this._reconnectToken,
      });
    }
    this.startPingTimer();
  }

  private handleSocketClose(socket: WebSocket): void {
    if (this.ws !== socket) return;
    this.ws = null;
    this.stopPingTimer();

    if (this.disposed || this.manualClose || !this.autoReconnect) {
      this.setState('disconnected');
      return;
    }
    this.setState('reconnecting');
    this.scheduleReconnect();
  }

  private scheduleReconnect(): void {
    if (this.disposed || this.manualClose || !this.autoReconnect) return;
    if (this.reconnectTimer !== null) return;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (this.disposed || this.manualClose) return;
      this.connect();
    }, RECONNECT_DELAY_MS);
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private setState(state: ConnectionState, detail?: string): void {
    const changed = this._connectionState !== state;
    this._connectionState = state;
    if (!changed && detail === undefined) return;
    if (detail !== undefined) this.emit('connectionState', { state, detail });
    else this.emit('connectionState', { state });
  }

  // ---------------------------------------------------------------------------
  // Ping / clock sync
  // ---------------------------------------------------------------------------

  private startPingTimer(): void {
    this.stopPingTimer();
    this.pingTimer = setInterval(() => {
      this.sendRaw({ type: 'ping', clientTime: this.now() });
    }, this.pingIntervalMs);
  }

  private stopPingTimer(): void {
    if (this.pingTimer !== null) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  private handlePong(message: PongMessage): void {
    const now = this.now();
    const clientTime = message.clientTime;
    const serverTime = message.serverTime;
    if (
      typeof clientTime !== 'number' ||
      !Number.isFinite(clientTime) ||
      typeof serverTime !== 'number' ||
      !Number.isFinite(serverTime)
    ) {
      return;
    }
    const rtt = now - clientTime;
    this.rttMs = this.rttMs > 0 ? this.rttMs * 0.8 + rtt * 0.2 : rtt;
    this.clockOffsetMs = serverTime + rtt / 2 - now;
  }

  // ---------------------------------------------------------------------------
  // C2S send helpers (no-op unless the socket is OPEN)
  // ---------------------------------------------------------------------------

  private sendRaw(message: C2SMessage): boolean {
    const socket = this.ws;
    if (!socket || socket.readyState !== WS_OPEN) return false;
    try {
      socket.send(JSON.stringify(message));
      return true;
    } catch {
      return false;
    }
  }

  getProfileId(): string | null {
    try {
      if (typeof localStorage !== 'undefined') {
        const stored = localStorage.getItem(PROFILE_ID_STORAGE_KEY);
        if (stored && stored.length > 0) return stored;
      }
    } catch {
      /* ignore */
    }
    return null;
  }

  setProfileId(profileId: string): void {
    try {
      if (typeof localStorage !== 'undefined' && profileId) {
        localStorage.setItem(PROFILE_ID_STORAGE_KEY, profileId);
      }
    } catch {
      /* ignore */
    }
  }

  join(payload: { name: string; color: string; hatId: string; device: 'pc' | 'mobile'; profileId?: string }): void {
    const profileId = payload.profileId ?? this.getProfileId() ?? undefined;
    this.sendRaw({
      type: 'join',
      name: payload.name,
      color: payload.color,
      hatId: payload.hatId,
      device: payload.device,
      ...(profileId ? { profileId } : {}),
    });
  }

  reconnectSession(): void {
    if (!this._playerId || !this._reconnectToken) return;
    this.sendRaw({
      type: 'reconnect',
      playerId: this._playerId,
      reconnectToken: this._reconnectToken,
    });
  }

  selectVehicle(vehicleId: string): void {
    this.sendRaw({ type: 'select_vehicle', vehicleId });
  }

  updateProfile(patch: { name?: string; color?: string; hatId?: string }): void {
    this.sendRaw({ type: 'update_profile', ...patch });
  }

  setReady(ready: boolean): void {
    this.sendRaw({ type: 'ready', ready });
  }

  updateRoomConfig(config: RoomConfig): void {
    this.sendRaw({
      type: 'room_config',
      trackId: config.trackId,
      laps: config.laps,
      itemsEnabled: config.itemsEnabled,
      fillToRacers: config.fillToRacers,
      rubberBand: config.rubberBand,
      aiDifficulty: config.aiDifficulty,
      vehicleStatsEnabled: config.vehicleStatsEnabled,
      unlockAllCosmetics: config.unlockAllCosmetics,
      mode: config.mode,
      gpTracks: config.gpTracks,
      layoutVariant: config.layoutVariant ?? 'normal',
      mutators: config.mutators ?? [],
    });
  }

  startRace(): void {
    this.sendRaw({ type: 'start_race' });
  }

  cancelCountdown(): void {
    this.sendRaw({ type: 'cancel_countdown' });
  }

  hostKick(targetPlayerId: string): void {
    this.sendRaw({ type: 'host_kick', targetPlayerId });
  }

  sendEmote(emoteId: EmoteId, bell = false): void {
    this.sendRaw({ type: 'emote', emoteId, bell });
  }

  sendCheer(targetPlayerId: string): void {
    this.sendRaw({ type: 'cheer', targetPlayerId });
  }

  setTeam(team: TeamId, targetPlayerId?: string): void {
    this.sendRaw({ type: 'set_team', team, ...(targetPlayerId ? { targetPlayerId } : {}) });
  }

  watchTv(): void {
    this.sendRaw({ type: 'tv_watch' });
  }

  rematch(): void {
    this.sendRaw({ type: 'rematch' });
  }

  returnToLobby(): void {
    this.sendRaw({ type: 'return_to_lobby' });
  }

  castVote(candidateId: string): void {
    this.sendRaw({ type: 'cast_vote', candidateId });
  }

  startVote(): void {
    this.sendRaw({ type: 'start_vote' });
  }

  sendInput(input: PlayerInput): void {
    this.sendRaw({ type: 'input', data: input });

    // Prediction only runs while the race is live (never during the countdown
    // grid, lobby or results screen). Inputs sent during the countdown still
    // reach the server for boost-start detection.
    if (this._room?.phase !== 'racing') return;

    const queued: PlayerInput = { ...input };
    this.pendingInputs.push(queued);
    if (this.pendingInputs.length > MAX_PENDING_INPUTS) {
      this.pendingInputs.splice(0, this.pendingInputs.length - MAX_PENDING_INPUTS);
    }

    if (!this.predictedState) return;
    const meta = this.getActiveTrackMeta();
    if (!meta) return;
    // Save previous fixed-step state so render frames can smoothly interpolate
    // (Fix-Your-Timestep) without 30 Hz Euler substep zigzags.
    this.prevPredictedState = cloneRacerState(this.predictedState);
    this.predictedState = stepRacer(
      this.predictedState,
      queued,
      meta,
      FIXED_STEP_SEC,
      this.getLaps(),
      this.predictionStepOptions(this.predictedState, meta),
    );
  }

  // ---------------------------------------------------------------------------
  // S2C message handling
  // ---------------------------------------------------------------------------

  private handleSocketMessage(socket: WebSocket, raw: unknown): void {
    if (this.ws !== socket || this.disposed) return;
    let parsed: unknown;
    if (typeof raw === 'string') {
      try {
        parsed = JSON.parse(raw);
      } catch {
        return; // malformed frame: ignore safely
      }
    } else if (isRecord(raw)) {
      parsed = raw;
    } else {
      return;
    }
    if (!isRecord(parsed) || typeof parsed.type !== 'string') return;
    this.handleServerMessage(parsed as unknown as S2CMessage);
  }

  private handleServerMessage(message: S2CMessage): void {
    switch (message.type) {
      case 'welcome':
        this.handleWelcome(message);
        break;
      case 'room_update':
        if (isRoomStateLike(message.room)) {
          this.applyRoom(message.room);
          this.emit('roomUpdate', message.room);
        }
        break;
      case 'race_countdown':
        this.handleCountdown(message);
        break;
      case 'snapshot':
        this.handleSnapshot(message);
        break;
      case 'event':
        this.emit('event', message);
        break;
      case 'race_result':
        this.emit('raceResult', {
          rankings: Array.isArray(message.rankings) ? message.rankings : [],
          awards: Array.isArray(message.awards) ? message.awards : [],
          ...(message.cup ? { cup: message.cup } : {}),
          ...(message.teamBattle ? { teamBattle: message.teamBattle } : {}),
        });
        break;
      case 'error':
        this.handleServerError(message);
        break;
      case 'pong':
        this.handlePong(message);
        break;
      default:
        break;
    }
  }

  private handleWelcome(message: WelcomeMessage): void {
    if (
      typeof message.playerId !== 'string' ||
      typeof message.reconnectToken !== 'string' ||
      !isRoomStateLike(message.room)
    ) {
      return;
    }
    this._playerId = message.playerId;
    this._reconnectToken = message.reconnectToken;
    if (typeof message.profileId === 'string' && message.profileId.length > 0) {
      this.setProfileId(message.profileId);
    }
    this.writeStoredSession({ playerId: message.playerId, reconnectToken: message.reconnectToken });
    this.applyRoom(message.room);
    // Coarse initial clock sync from the server timestamp; refined by pongs.
    if (typeof message.serverTime === 'number' && Number.isFinite(message.serverTime)) {
      this.clockOffsetMs = message.serverTime - this.now();
    }
    this.resetPrediction();
    this.resetInterpolation();
    this.emit('welcome', message);
  }

  private handleCountdown(message: CountdownMessage): void {
    if (typeof message.startAtServerTime === 'number' && Number.isFinite(message.startAtServerTime)) {
      this.raceStartAtServerTime = message.startAtServerTime;
    }
    this.resetPrediction();
    this.resetInterpolation();
    this.emit('countdown', message);
  }

  private handleServerError(message: ErrorMessage): void {
    if (message.code === 'invalid_reconnect') {
      this.clearSession();
      this.emit('error', message);
      this.emit('connectionState', { state: this._connectionState, detail: message.code });
      return;
    }
    // `already_joined` (e.g. double-tap join) must NOT wipe a valid session.
    this.emit('error', message);
  }

  private applyRoom(room: RoomState): void {
    this._room = room;
    if (typeof room.raceStartedAtServerTime === 'number' && Number.isFinite(room.raceStartedAtServerTime)) {
      this.raceStartAtServerTime = room.raceStartedAtServerTime;
    } else if (room.phase === 'lobby') {
      this.raceStartAtServerTime = null;
    }
  }

  // ---------------------------------------------------------------------------
  // Snapshots: buffering + local prediction reconciliation
  // ---------------------------------------------------------------------------

  private handleSnapshot(message: SnapshotMessage): void {
    if (!Array.isArray(message.racers)) return; // malformed snapshot: ignore safely
    const racersList: RacerSnapshot[] = [];
    for (const racer of message.racers) {
      if (isRacerSnapshotLike(racer)) racersList.push(racer);
    }
    this.latestSnapshot = message;
    this.bufferSnapshot(message, racersList);
    this.reconcileLocalPrediction(racersList);
    this.emit('snapshot', message);
  }

  private bufferSnapshot(message: SnapshotMessage, racersList: readonly RacerSnapshot[]): void {
    const racers = new Map<string, RacerSnapshot>();
    for (const racer of racersList) racers.set(racer.id, racer);
    const serverTime =
      typeof message.serverTime === 'number' && Number.isFinite(message.serverTime)
        ? message.serverTime
        : this.serverNow();
    const entry: BufferedSnapshot = { serverTime, racers };

    const buffer = this.snapshotBuffer;
    // Keep the buffer ordered by serverTime (stable for equal timestamps).
    let index = buffer.length;
    while (index > 0 && buffer[index - 1].serverTime > serverTime) index -= 1;
    buffer.splice(index, 0, entry);

    const latestTime = buffer[buffer.length - 1].serverTime;
    const cutoff = latestTime - SNAPSHOT_BUFFER_WINDOW_MS;
    while (buffer.length > 2 && buffer[0].serverTime < cutoff) buffer.shift();
    while (buffer.length > MAX_SNAPSHOT_BUFFER_ENTRIES) buffer.shift();
  }

  private reconcileLocalPrediction(racersList: readonly RacerSnapshot[]): void {
    const playerId = this._playerId;
    if (!playerId) return;
    const player = this._room?.players.find((entry) => entry && entry.id === playerId);
    if (!player || player.role !== 'racer') return;
    const snapshotRacer = racersList.find((racer) => racer.id === playerId);
    if (!snapshotRacer) return;

    const lastProcessedSeq =
      typeof snapshotRacer.lastProcessedSeq === 'number' && Number.isFinite(snapshotRacer.lastProcessedSeq)
        ? snapshotRacer.lastProcessedSeq
        : 0;

    // Ignore out-of-order snapshots older than what was already reconciled.
    if (lastProcessedSeq < this.confirmedSeq) return;

    const meta = this.getActiveTrackMeta();
    const auth = racerStateFromSnapshot(snapshotRacer, meta);
    const phase = this._room?.phase;
    const canStep = phase === 'racing' && meta !== null;
    const laps = this.getLaps();
    const elapsedMs = this.getRaceElapsedMs();

    // Drop acknowledged inputs; keep unacknowledged ones for replay.
    const remaining: PlayerInput[] = [];
    for (const input of this.pendingInputs) {
      if (input.seq > lastProcessedSeq) remaining.push(input);
    }
    this.pendingInputs = phase === 'racing' ? remaining : [];

    // Authoritative-based predicted target at "now": authoritative snapshot +
    // replay of all still-unacknowledged inputs.
    const reconciled = cloneRacerState(auth);
    if (canStep && meta) {
      for (const input of this.pendingInputs) {
        stepRacer(
          reconciled,
          input,
          meta,
          FIXED_STEP_SEC,
          laps,
          this.predictionStepOptions(reconciled, meta),
        );
      }
    }
    reconciled.lastProcessedSeq = Math.max(reconciled.lastProcessedSeq, lastProcessedSeq);

    this.confirmedSeq = lastProcessedSeq;

    if (!this.predictedState) {
      this.prevPredictedState = cloneRacerState(reconciled);
      this.predictedState = reconciled;
      return;
    }

    const predicted = this.predictedState;
    const totalLength = meta ? meta.totalLength : 0;
    const ds =
      totalLength > 0
        ? shortestSignedDeltaS(predicted.s, reconciled.s, totalLength)
        : reconciled.s - predicted.s;
    const dd = reconciled.d - predicted.d;
    const dh = reconciled.h - predicted.h;
    const err = Math.hypot(ds, dd, dh);

    let next: RacerState;
    if (err > POSITION_ERROR_SNAP_M) {
      // Large divergence (item hit / network hiccup): snap authoritative state.
      next = reconciled;
      if (err <= VISUAL_ERROR_SNAP_M) {
        this.visualErrorS -= ds;
        this.visualErrorD -= dd;
        this.visualErrorH -= dh;
      } else {
        this.visualErrorS = 0;
        this.visualErrorD = 0;
        this.visualErrorH = 0;
      }
      this.prevPredictedState = cloneRacerState(reconciled);
    } else if (err < POSITION_ERROR_IGNORE_M) {
      // Tiny error: keep predicted position/velocity untouched.
      next = cloneRacerState(predicted);
      mergeAuthoritativeNonPositional(next, reconciled);
    } else {
      // Pull authoritative simulation smoothly AND cancel the delta in render-only
      // visualError so the bike on screen glides with zero snapshot teleportation.
      const shiftS = ds * CORRECTION_BLEND;
      const shiftD = dd * CORRECTION_BLEND;
      const shiftH = dh * CORRECTION_BLEND;
      next = cloneRacerState(predicted);
      if (totalLength > 0) {
        next.s = wrapArcLength(predicted.s + shiftS, totalLength);
      } else {
        next.s = predicted.s + shiftS;
      }
      next.d = predicted.d + shiftD;
      next.h = predicted.h + shiftH;
      next.v = lerpNumber(predicted.v, reconciled.v, CORRECTION_BLEND);
      next.vy = lerpNumber(predicted.vy, reconciled.vy, CORRECTION_BLEND);
      if (Math.abs(dd) > LATERAL_ERROR_VD_BLEND_M) {
        next.vd = lerpNumber(predicted.vd, reconciled.vd, CORRECTION_BLEND);
      }
      this.visualErrorS -= shiftS;
      this.visualErrorD -= shiftD;
      this.visualErrorH -= shiftH;
      if (this.prevPredictedState) {
        this.prevPredictedState.s =
          totalLength > 0
            ? wrapArcLength(this.prevPredictedState.s + shiftS, totalLength)
            : this.prevPredictedState.s + shiftS;
        this.prevPredictedState.d += shiftD;
        this.prevPredictedState.h += shiftH;
      }
      // Clamp residual error offset so sustained packet loss never lags behind endlessly.
      this.visualErrorS = Math.max(-VISUAL_ERROR_SNAP_M, Math.min(VISUAL_ERROR_SNAP_M, this.visualErrorS));
      this.visualErrorD = Math.max(-2.0, Math.min(2.0, this.visualErrorD));
      this.visualErrorH = Math.max(-1.5, Math.min(1.5, this.visualErrorH));
      mergeAuthoritativeNonPositional(next, reconciled);
    }
    next.lastProcessedSeq = Math.max(next.lastProcessedSeq, lastProcessedSeq);
    this.predictedState = next;
  }

  /** Decay render-only reconciliation offsets once per animation frame. */
  stepVisualError(dt: number): void {
    if (!Number.isFinite(dt) || dt <= 0) return;
    const decay = Math.exp(-VISUAL_ERROR_DECAY_HZ * dt);
    this.visualErrorS *= decay;
    this.visualErrorD *= decay;
    this.visualErrorH *= decay;
    if (Math.abs(this.visualErrorS) < 0.001) this.visualErrorS = 0;
    if (Math.abs(this.visualErrorD) < 0.001) this.visualErrorD = 0;
    if (Math.abs(this.visualErrorH) < 0.001) this.visualErrorH = 0;
  }

  /** Shared options matching the authoritative server's Phase 2, v0.2 & v1.2 modifiers. */
  private predictionStepOptions(predicted: RacerState, meta: TrackMeta) {
    const localPlayer = this._room?.players.find((p) => p.id === this._playerId);
    const trackId = this._room?.activeTrackId || this._room?.config?.trackId || DEFAULT_TRACK_ID;
    const variant: LayoutVariant = this._room?.config?.layoutVariant ?? 'normal';
    let features: TrackFeatures | null = null;
    try {
      features = getTrackFeatures(trackId, getTrackMeta(trackId), variant);
    } catch {
      features = null;
    }
    return buildPredictionStepOptions(
      predicted,
      this.latestSnapshot?.racers ?? [],
      meta,
      this._room?.config.rubberBand === true,
      this.getRaceElapsedMs(),
      resolveEffectiveVehicleId(
        trackId,
        localPlayer?.vehicleId ?? SHARED_DEFAULT_VEHICLE_ID,
      ),
      this._room?.config.vehicleStatsEnabled === true,
      features,
      this._room?.config.mutators ?? [],
    );
  }

  private resetPrediction(): void {
    this.prevPredictedState = null;
    this.predictedState = null;
    this.pendingInputs = [];
    this.confirmedSeq = -1;
    this.visualErrorS = 0;
    this.visualErrorD = 0;
    this.visualErrorH = 0;
  }

  private resetInterpolation(): void {
    this.snapshotBuffer.length = 0;
    this.latestSnapshot = null;
  }

  private getActiveTrackMeta(): TrackMeta | null {
    const room = this._room;
    const trackId = room?.activeTrackId || room?.config?.trackId || DEFAULT_TRACK_ID;
    const variant: LayoutVariant = room?.config?.layoutVariant ?? 'normal';
    try {
      return transformTrackMetaForVariant(getTrackMeta(trackId), variant);
    } catch {
      try {
        return transformTrackMetaForVariant(getTrackMeta(DEFAULT_TRACK_ID), variant);
      } catch {
        return null;
      }
    }
  }

  private getLaps(): number {
    const laps = this._room?.config?.laps;
    return typeof laps === 'number' && Number.isFinite(laps) && laps > 0 ? laps : 2;
  }

  getRaceElapsedMs(): number {
    const start = this.raceStartAtServerTime ?? this._room?.raceStartedAtServerTime ?? null;
    if (start === null || !Number.isFinite(start)) return 0;
    const elapsed = this.serverNow() - start;
    return elapsed > 0 ? elapsed : 0;
  }

  // ---------------------------------------------------------------------------
  // Public render / prediction accessors
  // ---------------------------------------------------------------------------

  /** Current predicted state of the local racer (or null before first snapshot). */
  getLocalRacerState(): RacerState | null {
    return this.predictedState ? cloneRacerState(this.predictedState) : null;
  }

  /** Last raw snapshot message received (item boxes, world hazards, ...). */
  getLatestSnapshot(): SnapshotMessage | null {
    return this.latestSnapshot;
  }

  /**
   * Build render-ready racer states for the current frame.
   * Remote racers (and spectators' local player) are interpolated at
   * `serverNow() - interpolationDelayMs`; the local racer who is actively
   * racing uses the predicted state instead.
   */
  getRenderRacers(nowMs?: number, subStepSec = 0): NetRenderRacer[] {
    const buffer = this.snapshotBuffer;
    if (buffer.length === 0) return [];

    const latestEntry = buffer[buffer.length - 1];
    const baseNow =
      typeof nowMs === 'number' && Number.isFinite(nowMs) ? nowMs : this.serverNow();
    const renderTime = baseNow - this.interpolationDelayMs;

    const meta = this.getActiveTrackMeta();
    const totalLength = meta ? meta.totalLength : 0;

    let older = buffer[0];
    let newer = latestEntry;
    let alpha = 1;

    if (renderTime <= buffer[0].serverTime) {
      older = buffer[0];
      newer = buffer[0];
      alpha = 0;
    } else if (renderTime >= latestEntry.serverTime) {
      older = latestEntry;
      newer = latestEntry;
      alpha = 1;
    } else {
      for (let i = buffer.length - 1; i > 0; i -= 1) {
        const a = buffer[i - 1];
        const b = buffer[i];
        if (renderTime >= a.serverTime && renderTime <= b.serverTime) {
          older = a;
          newer = b;
          const span = b.serverTime - a.serverTime;
          alpha = span > 0 ? clamp01((renderTime - a.serverTime) / span) : 1;
          break;
        }
      }
    }

    const t = clamp01(alpha);
    const localPlayerId = this._playerId;
    const predicted = this.predictedState;
    const result: NetRenderRacer[] = [];

    for (const id of latestEntry.racers.keys()) {
      const latestRacer = latestEntry.racers.get(id);
      if (!latestRacer) continue;

      const a = older.racers.get(id) ?? newer.racers.get(id) ?? latestRacer;
      const b = newer.racers.get(id) ?? older.racers.get(id) ?? latestRacer;

      const player = this._room?.players.find((entry) => entry && entry.id === id);
      const vehicleId = resolveEffectiveVehicleId(
        this._room?.activeTrackId || this._room?.config.trackId,
        player?.vehicleId || DEFAULT_VEHICLE_ID,
      );
      const color = player?.color || DEFAULT_COLOR;
      const hatId = player?.hatId ?? null;

      const usePredicted =
        id === localPlayerId &&
        player?.role === 'racer' &&
        predicted !== null &&
        predicted.id === id;

      if (usePredicted && predicted) {
        const prev = this.prevPredictedState ?? predicted;
        const alpha =
          Number.isFinite(subStepSec) && subStepSec >= 0 && this._room?.phase === 'racing'
            ? clamp01(subStepSec / FIXED_STEP_SEC)
            : 1;
        const interpS =
          totalLength > 0
            ? wrapArcLength(
                prev.s + shortestSignedDeltaS(prev.s, predicted.s, totalLength) * alpha,
                totalLength,
              )
            : lerpNumber(prev.s, predicted.s, alpha);
        const renderS =
          totalLength > 0
            ? wrapArcLength(interpS + this.visualErrorS, totalLength)
            : interpS + this.visualErrorS;
        result.push({
          id,
          vehicleId,
          color,
          hatId,
          s: renderS,
          d: lerpNumber(prev.d, predicted.d, alpha) + this.visualErrorD,
          h: Math.max(0, lerpNumber(prev.h, predicted.h, alpha) + this.visualErrorH),
          v: lerpNumber(prev.v, predicted.v, alpha),
          vd: lerpNumber(prev.vd, predicted.vd, alpha),
          steer: lerpNumber(prev.steer, predicted.steer, alpha),
          posture: predicted.posture,
          boosting: predicted.boosting,
          boostPadTimer: predicted.boostPadTimer,
          shieldTimer: predicted.shieldTimer,
          spinTimer: predicted.spinTimer,
          superSprintTimer: predicted.superSprintTimer,
          drafting: predicted.drafting,
          pendingItem: predicted.pendingItem,
          pendingItemSlot: predicted.pendingItemSlot,
          itemRollEndsAtServerTime: predicted.itemRollEndsAt ?? null,
          magnetTargetId: predicted.magnetTargetId,
          crosswindTimer: predicted.crosswindTimer,
          coneSlowTimer: predicted.coneSlowTimer,
          megaTimer: predicted.megaTimer,
          crownScore: predicted.crownScore,
          ghostTimer: predicted.ghostTimer,
          heldItem: predicted.heldItem,
          heldItem2: predicted.heldItem2,
          empLockTimer: predicted.empLockTimer,
          transAmTimer: predicted.transAmTimer,
          ifieldTimer: predicted.ifieldTimer,
          funnelTimer: predicted.funnelTimer,
          funnelCharges: predicted.funnelCharges,
          stealthTimer: predicted.stealthTimer,
        });
        continue;
      }

      const s =
        totalLength > 0
          ? wrapArcLength(a.s + shortestSignedDeltaS(a.s, b.s, totalLength) * t, totalLength)
          : lerpNumber(a.s, b.s, t);
      const nearest = t < 0.5 ? a : b;

      result.push({
        id,
        vehicleId,
        color,
        hatId,
        s,
        d: lerpNumber(a.d, b.d, t),
        h: lerpNumber(a.h, b.h, t),
        v: lerpNumber(a.v, b.v, t),
        vd: lerpNumber(a.vd, b.vd, t),
        steer: lerpNumber(a.steer, b.steer, t),
        posture: nearest.posture,
        boosting: nearest.boosting,
        boostPadTimer: nearest.boostPadTimer,
        shieldTimer: nearest.shieldTimer,
        spinTimer: nearest.spinTimer,
        superSprintTimer: nearest.superSprintTimer ?? 0,
        drafting: nearest.drafting === true,
        pendingItem: nearest.pendingItem ?? null,
        pendingItemSlot: nearest.pendingItemSlot === 1 ? 1 : 0,
        itemRollEndsAtServerTime: nearest.itemRollEndsAtServerTime ?? null,
        magnetTargetId: nearest.magnetTargetId ?? null,
        crosswindTimer: nearest.crosswindTimer ?? 0,
        coneSlowTimer: nearest.coneSlowTimer ?? 0,
        megaTimer: nearest.megaTimer ?? 0,
        crownScore: nearest.crownScore ?? 0,
        ghostTimer: nearest.ghostTimer ?? 0,
        heldItem: nearest.heldItem ?? null,
        heldItem2: nearest.heldItem2 ?? null,
        empLockTimer: nearest.empLockTimer ?? 0,
        transAmTimer: nearest.transAmTimer ?? 0,
        ifieldTimer: nearest.ifieldTimer ?? 0,
        funnelTimer: nearest.funnelTimer ?? 0,
        funnelCharges: nearest.funnelCharges ?? 0,
        stealthTimer: nearest.stealthTimer ?? 0,
      });
    }

    return result;
  }

  // ---------------------------------------------------------------------------
  // sessionStorage persistence
  // ---------------------------------------------------------------------------

  private readStoredSession(): StoredSession | null {
    const storage = this.storage;
    if (!storage) return null;
    try {
      const raw = storage.getItem(SESSION_STORAGE_KEY);
      if (typeof raw !== 'string' || raw.length === 0) return null;
      const parsed: unknown = JSON.parse(raw);
      if (!isRecord(parsed)) return null;
      const playerId = parsed.playerId;
      const reconnectToken = parsed.reconnectToken;
      if (
        typeof playerId === 'string' &&
        playerId.length > 0 &&
        typeof reconnectToken === 'string' &&
        reconnectToken.length > 0
      ) {
        return { playerId, reconnectToken };
      }
    } catch {
      /* ignore corrupt / unavailable storage */
    }
    return null;
  }

  private writeStoredSession(session: StoredSession): void {
    const storage = this.storage;
    if (!storage) return;
    try {
      storage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session));
    } catch {
      /* ignore quota / privacy errors */
    }
  }

  private removeStoredSession(): void {
    const storage = this.storage;
    if (!storage) return;
    try {
      storage.removeItem(SESSION_STORAGE_KEY);
    } catch {
      /* ignore */
    }
  }
}
