/**
 * Colyseus v2 RaceRoom — authoritative 60 Hz Rapier 3D room with binary delta
 * state sync (`@colyseus/schema` v5), AI 3D steering/item driver, 30s
 * reconnection, /tv read-only observers, all 7 modes, party presets & metrics.
 */
import path from 'node:path';
import { type Client, Room } from '@colyseus/core';
import {
  DEFAULT_TRACK_ID,
  DEFAULT_VEHICLE_ID,
  HazardStateV2,
  ItemBoxStateV2,
  JoinOptionsSchema,
  type LayoutVariant,
  MapVoteCandidateV2,
  type MutatorId,
  PARTY_PRESETS,
  PlayerStateV2,
  ProfilePatchSchema,
  RACER_FLAG_AI,
  RACER_FLAG_BOOSTING,
  RACER_FLAG_DRAFTING,
  RACER_FLAG_EMP_BLOCK,
  RACER_FLAG_FINISHED,
  RACER_FLAG_GHOST,
  RACER_FLAG_GROUNDED,
  RACER_FLAG_IFIELD,
  RACER_FLAG_SHIELD,
  RACER_FLAG_SPIN,
  RACER_FLAG_STALL,
  RACER_FLAG_STEALTH,
  RACER_FLAG_TRANS_AM,
  RACER_FLAG_UPRIGHT_DOWN,
  RACER_FLAG_WRONG_WAY,
  RAPIER_FIXED_DT,
  RAPIER_MAX_SUBSTEPS,
  RAPIER_SYNC_HZ_LAN,
  RaceRoomStateV2,
  RacerInputMessageSchema,
  RacerStateV2,
  RoomConfigPatchSchema,
  STATIC_TRACK_IDS,
  getCatalog,
  isPlayerSelectableVehicle,
  resolveEffectiveVehicleId,
} from '@cycle-racing/shared';

import type { V2DataStore } from '../db/drizzleStore.js';
import type { GhostFrameV2 } from '../db/schema.js';
import {
  activeRoomsGauge,
  aiRacersGauge,
  connectedPlayersGauge,
  physicsTickDuration,
  tvWatchersGauge,
} from '../metrics.js';
import { ensureRapierInitialized, RapierTrackWorld, type SimRacerBody } from '../physics/RapierTrackWorld.js';

export interface RaceRoomServices {
  assetsDir: string;
  store: V2DataStore;
}

const AI_NAMES = ['Bolt', 'Sunny', 'Nova', 'Aero', 'Zip', 'Kaze', 'Comet', 'Dash', 'Turbo', 'Pixel'];
const AI_COLORS = ['#3b82f6', '#10b981', '#f59e0b', '#ec4899', '#8b5cf6', '#06b6d4', '#f97316', '#84cc16'];
const AI_HATS = ['hat_cap', 'hat_helmet', 'hat_beanie', 'hat_bunny', 'hat_cowboy', 'hat_party'];
const AI_VEHICLES = [
  'road_bike',
  'mountain_bike',
  'bmx_trick',
  'cruiser_fat',
  'aero_vintage',
  'cargo_trike',
  'recumbent_bullet',
  'folding_pocket',
];
const FORMAL_TRACKS = STATIC_TRACK_IDS.filter((id) => id !== 'graybox_oval');

const LIVE_ROOMS = new Set<RaceRoom>();

export function updateGlobalRoomMetrics(): void {
  let players = 0;
  let ai = 0;
  let tv = 0;
  for (const room of LIVE_ROOMS) {
    for (const p of room.state.players.values()) {
      if (p.role === 'tv') tv += 1;
      else if (p.isAi) ai += 1;
      else if (p.connected) players += 1;
    }
  }
  activeRoomsGauge.set(LIVE_ROOMS.size);
  connectedPlayersGauge.set(players);
  aiRacersGauge.set(ai);
  tvWatchersGauge.set(tv);
}

export function getLiveServerSummary() {
  const first = [...LIVE_ROOMS][0];
  let players = 0;
  let tvWatchers = 0;
  for (const room of LIVE_ROOMS) {
    for (const p of room.state.players.values()) {
      if (p.role === 'tv') tvWatchers += 1;
      else if (p.connected) players += 1;
    }
  }
  return {
    rooms: LIVE_ROOMS.size,
    phase: first?.state.phase ?? 'lobby',
    players,
    tvWatchers,
    trackId: first?.state.trackId ?? DEFAULT_TRACK_ID,
  };
}

export class RaceRoom extends Room<{ state: RaceRoomStateV2 }> {
  override maxClients = 24;
  private services!: RaceRoomServices;
  private world: RapierTrackWorld | null = null;
  private physicsAccum = 0;
  private countdownTimer = 0;
  private raceElapsedMs = 0;
  private ghostFrames = new Map<string, GhostFrameV2[]>();
  private ghostSampleTimer = 0;
  private raceStartedAtMs = 0;
  private inputSeqByPlayer = new Map<string, number>();

  static configureServices(services: RaceRoomServices): void {
    RaceRoom.sharedServices = services;
  }
  private static sharedServices: RaceRoomServices = {
    assetsDir: path.resolve(process.cwd(), 'packages/client/public/assets'),
    store: null as unknown as V2DataStore,
  };

  override async onCreate(): Promise<void> {
    this.services = RaceRoom.sharedServices;
    await ensureRapierInitialized();

    const state = new RaceRoomStateV2();
    state.trackId = DEFAULT_TRACK_ID;
    state.mode = 'single';
    state.laps = 2;
    state.physicsHz = 60;
    state.syncHz = RAPIER_SYNC_HZ_LAN;
    state.serverTimeMs = Date.now();
    this.state = state;

    this.patchRate = Math.round(1000 / RAPIER_SYNC_HZ_LAN);
    this.setSimulationInterval((deltaMs) => this.onTick(deltaMs), 1000 / 60);
    this.registerMessages();
    this.ensureAiPlayers();

    LIVE_ROOMS.add(this);
    updateGlobalRoomMetrics();
  }

  private registerMessages(): void {
    this.onMessage('input', (client, raw) => {
      const player = this.state.players.get(client.sessionId);
      if (!player || player.role !== 'racer') return;
      const parsed = RacerInputMessageSchema.safeParse(raw);
      if (!parsed.success) return;
      const data = parsed.data;
      if (data.seq !== undefined) {
        this.inputSeqByPlayer.set(player.id, data.seq);
      }
      if (this.world) {
        this.world.setInput(player.id, {
          seq: data.seq ?? 0,
          throttle: data.throttle,
          brake: data.brake,
          steer: data.steer,
          boost: data.boost,
          hop: data.hop === true,
          useItemSlot:
            data.useItemSlot === 0 || data.useItemSlot === 1 ? data.useItemSlot : data.useItem ? 0 : null,
        });
      }
    });

    this.onMessage('ready', (client, raw: unknown) => {
      const player = this.state.players.get(client.sessionId);
      if (!player || player.role !== 'racer') return;
      player.ready = raw === true || (typeof raw === 'object' && raw !== null && (raw as any).ready === true);
    });

    this.onMessage('profile_patch', (client, raw) => {
      const player = this.state.players.get(client.sessionId);
      if (!player) return;
      const parsed = ProfilePatchSchema.safeParse(raw);
      if (!parsed.success) return;
      const p = parsed.data;
      if (p.name) player.name = p.name;
      if (p.color) player.color = p.color;
      if (p.hatId) player.hatId = p.hatId;
      // Space-exclusive suits / unknown ids are never a persistent bike choice.
      if (p.vehicleId && this.isValidVehicleChoice(p.vehicleId)) player.vehicleId = p.vehicleId;
    });

    this.onMessage('config_patch', (client, raw) => {
      if (!this.isHost(client)) return;
      if (this.state.phase !== 'lobby') return;
      const parsed = RoomConfigPatchSchema.safeParse(raw);
      if (!parsed.success) return;
      const cfg = parsed.data;
      if (cfg.partyPresetId) {
        const preset = PARTY_PRESETS.find((pr) => pr.id === cfg.partyPresetId);
        if (preset) {
          this.state.mode = preset.mode;
          this.state.trackId = preset.trackId;
          this.state.laps = preset.laps;
          this.state.layoutVariant = preset.layoutVariant;
          this.state.mutatorsCsv = preset.mutators.join(',');
          this.state.fairStats = !preset.vehicleStatsEnabled;
          this.state.itemsEnabled = preset.itemsEnabled;
        }
      }
      if (cfg.trackId && FORMAL_TRACKS.includes(cfg.trackId)) this.state.trackId = cfg.trackId;
      if (cfg.laps !== undefined) this.state.laps = cfg.laps;
      if (cfg.aiEnabled !== undefined) this.state.aiEnabled = cfg.aiEnabled;
      if (cfg.aiDifficulty) this.state.aiDifficulty = cfg.aiDifficulty;
      if (cfg.fillToRacers !== undefined) this.state.fillToRacers = cfg.fillToRacers;
      if (cfg.itemsEnabled !== undefined) this.state.itemsEnabled = cfg.itemsEnabled;
      if (cfg.rubberBandEnabled !== undefined) this.state.rubberBandEnabled = cfg.rubberBandEnabled;
      if (cfg.fairStats !== undefined) this.state.fairStats = cfg.fairStats;
      if (cfg.mode) this.state.mode = cfg.mode;
      if (cfg.layoutVariant) this.state.layoutVariant = cfg.layoutVariant;
      if (cfg.mutators) this.state.mutatorsCsv = cfg.mutators.join(',');
      if (cfg.gpTrackIds) this.state.gpTrackIdsCsv = cfg.gpTrackIds.join(',');
      if (cfg.mapVotingEnabled !== undefined) this.state.mapVotingEnabled = cfg.mapVotingEnabled;
      if (cfg.crownDurationSec !== undefined) this.state.crownDurationSec = cfg.crownDurationSec;
      this.ensureAiPlayers();
    });

    this.onMessage('start_race', (client) => {
      if (!this.isHost(client)) return;
      if (this.state.phase !== 'lobby') return;
      this.beginRace();
    });

    this.onMessage('cancel_countdown', (client) => {
      if (!this.isHost(client)) return;
      if (this.state.phase === 'countdown') {
        this.state.phase = 'lobby';
        this.state.countdownSec = 0;
        this.disposeWorld();
      }
    });

    this.onMessage('rematch', (client) => {
      if (!this.isHost(client)) return;
      this.beginRace();
    });

    this.onMessage('return_lobby', (client) => {
      if (!this.isHost(client)) return;
      this.state.phase = 'lobby';
      this.state.countdownSec = 0;
      this.disposeWorld();
    });

    this.onMessage('emote', (client, raw: unknown) => {
      const player = this.state.players.get(client.sessionId);
      if (!player) return;
      const emote = typeof raw === 'string' ? raw : (raw as any)?.emote;
      if (['laugh', 'cheer', 'fire', 'shock'].includes(emote)) {
        player.emote = emote;
        player.emoteSeq = (player.emoteSeq + 1) & 0xffff;
        this.broadcast('event', { kind: 'emote', playerId: player.id, emote });
      }
    });

    this.onMessage('bell', (client) => {
      const player = this.state.players.get(client.sessionId);
      if (player) this.broadcast('event', { kind: 'bell', playerId: player.id });
    });

    this.onMessage('start_vote', (client) => {
      if (!this.isHost(client) || this.state.phase !== 'lobby') return;
      this.state.voteCandidates.clear();
      const picks = [...FORMAL_TRACKS].sort(() => Math.random() - 0.5).slice(0, 3);
      picks.forEach((tid, idx) => {
        const c = new MapVoteCandidateV2();
        c.id = `cand_${idx}`;
        c.trackId = tid;
        c.layoutVariant = idx === 2 ? 'mirror' : 'normal';
        c.votes = 0;
        this.state.voteCandidates.push(c);
      });
      this.state.voteActive = true;
      this.state.voteWinnerId = '';
      this.state.voteEndsAtMs = Date.now() + 10_000;
    });

    this.onMessage('cast_vote', (client, raw: unknown) => {
      if (!this.state.voteActive) return;
      const candidateId = typeof raw === 'string' ? raw : (raw as any)?.candidateId;
      const cand = this.state.voteCandidates.find((c) => c.id === candidateId);
      if (cand) cand.votes += 1;
    });

    this.onMessage('kick', (client, raw: unknown) => {
      if (!this.isHost(client)) return;
      const targetId = typeof raw === 'string' ? raw : (raw as any)?.targetPlayerId;
      for (const [sid, p] of this.state.players) {
        if (p.id === targetId && !p.isHost && !p.isAi) {
          this.state.players.delete(sid);
          const targetClient = this.clients.find((c) => c.sessionId === sid);
          if (targetClient) targetClient.leave(4000, 'Kicked by host');
          break;
        }
      }
      this.ensureAiPlayers();
    });
  }

  private isValidVehicleChoice(vehicleId: string): boolean {
    if (!isPlayerSelectableVehicle(vehicleId)) return false;
    const vehicles = getCatalog().vehicles;
    return vehicles.length === 0 || vehicles.some((v) => v.id === vehicleId && !v.hidden);
  }

  private sanitizeVehicleId(vehicleId: string | undefined, fallback: string): string {
    return vehicleId && this.isValidVehicleChoice(vehicleId) ? vehicleId : fallback;
  }

  private isHost(client: Client): boolean {
    return this.state.hostSessionId === client.sessionId;
  }

  override onJoin(client: Client, options: unknown): void {
    const parsed = JoinOptionsSchema.safeParse(options ?? {});
    const opts = parsed.success ? parsed.data : { role: 'racer' as const };
    const isTv = opts.role === 'tv';

    const p = new PlayerStateV2();
    p.id = client.sessionId;
    p.sessionId = client.sessionId;
    p.profileId = opts.profileId ?? '';
    p.role = isTv ? 'tv' : opts.role === 'spectator' || this.state.phase === 'racing' ? 'spectator' : 'racer';
    p.name = opts.name ?? (isTv ? 'TV Broadcast' : `Racer ${this.state.players.size + 1}`);
    p.color = opts.color ?? AI_COLORS[this.state.players.size % AI_COLORS.length];
    p.hatId = opts.hatId ?? 'hat_crown';
    p.vehicleId = this.sanitizeVehicleId(opts.vehicleId, DEFAULT_VEHICLE_ID);
    p.device = opts.device ?? 'pc';
    p.ready = true;
    p.connected = true;

    if (!isTv && !this.state.hostSessionId) {
      this.state.hostSessionId = client.sessionId;
      p.isHost = true;
    }

    this.state.players.set(client.sessionId, p);
    this.ensureAiPlayers();
    updateGlobalRoomMetrics();

    client.send('welcome', {
      playerId: p.id,
      sessionId: client.sessionId,
      role: p.role,
      isHost: p.isHost,
    });
  }

  override async onLeave(client: Client, code: number): Promise<void> {
    const player = this.state.players.get(client.sessionId);
    if (!player) return;
    player.connected = false;
    updateGlobalRoomMetrics();

    // Allow 30 seconds reconnection on unexpected disconnects (not explicit leave / kick)
    const consented = code === 1000 || code === 4000;
    if (!consented && player.role !== 'tv') {
      try {
        await this.allowReconnection(client, 30);
        player.connected = true;
        updateGlobalRoomMetrics();
        return;
      } catch {
        // Reconnection window expired
      }
    }

    const wasHost = player.isHost;
    this.state.players.delete(client.sessionId);
    this.world?.removeRacer(player.id);
    this.state.racers.delete(player.id);

    if (wasHost) {
      this.state.hostSessionId = '';
      for (const [sid, next] of this.state.players) {
        if (!next.isAi && next.role !== 'tv' && next.connected) {
          this.state.hostSessionId = sid;
          next.isHost = true;
          break;
        }
      }
    }
    this.ensureAiPlayers();
    updateGlobalRoomMetrics();
  }

  override onDispose(): void {
    this.disposeWorld();
    LIVE_ROOMS.delete(this);
    updateGlobalRoomMetrics();
  }

  private ensureAiPlayers(): void {
    // Remove AI players first if disabled or overflowing
    for (const [key, p] of [...this.state.players]) {
      if (p.isAi) this.state.players.delete(key);
    }
    if (!this.state.aiEnabled || this.state.mode === 'time_trial') return;
    const humanRacers = [...this.state.players.values()].filter((p) => !p.isAi && p.role === 'racer');
    const target = Math.min(12, Math.max(humanRacers.length, this.state.fillToRacers));
    const need = Math.max(0, target - humanRacers.length);
    for (let i = 0; i < need; i += 1) {
      const id = `ai_${i + 1}`;
      const p = new PlayerStateV2();
      p.id = id;
      p.sessionId = id;
      p.name = `AI ${AI_NAMES[i % AI_NAMES.length]}`;
      p.color = AI_COLORS[i % AI_COLORS.length];
      p.hatId = AI_HATS[i % AI_HATS.length];
      p.vehicleId = resolveEffectiveVehicleId(this.state.trackId, AI_VEHICLES[i % AI_VEHICLES.length]);
      p.role = 'racer';
      p.ready = true;
      p.isAi = true;
      p.connected = true;
      p.team = i % 2 === 0 ? 'red' : 'blue';
      this.state.players.set(id, p);
    }
  }

  private disposeWorld(): void {
    this.world?.dispose();
    this.world = null;
    this.state.racers.clear();
    this.state.hazards.clear();
    this.state.itemBoxes.clear();
    this.ghostFrames.clear();
  }

  private beginRace(): void {
    this.disposeWorld();
    this.ensureAiPlayers();

    const mutators = this.state.mutatorsCsv
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean) as MutatorId[];

    this.world = new RapierTrackWorld({
      trackId: this.state.trackId,
      assetsDir: this.services.assetsDir,
      laps: this.state.laps,
      fairStats: this.state.fairStats,
      itemsEnabled: this.state.itemsEnabled,
      rubberBandEnabled: this.state.rubberBandEnabled,
      layoutVariant: this.state.layoutVariant as LayoutVariant,
      mutators,
    });

    let slot = 0;
    for (const p of this.state.players.values()) {
      if (p.role !== 'racer') continue;
      p.team = slot % 2 === 0 ? 'red' : 'blue';
      // Track-aware deployment: Gundam on the orbital track only, bikes everywhere else.
      const effectiveVehicleId = resolveEffectiveVehicleId(this.state.trackId, p.vehicleId);
      const body = this.world.addRacer(p.id, effectiveVehicleId, slot++, p.isAi);
      const rs = new RacerStateV2();
      rs.id = p.id;
      rs.vehicleId = effectiveVehicleId;
      this.copyBodyToSchema(body, rs);
      this.state.racers.set(p.id, rs);
      this.ghostFrames.set(p.id, []);
    }

    for (const box of this.world.itemBoxes.values()) {
      const bs = new ItemBoxStateV2();
      bs.id = box.id;
      bs.x = box.x;
      bs.y = box.y;
      bs.z = box.z;
      bs.active = box.active;
      this.state.itemBoxes.set(box.id, bs);
    }

    this.state.phase = 'countdown';
    this.state.countdownSec = 3;
    this.countdownTimer = 3.2;
    this.raceElapsedMs = 0;
    this.raceStartedAtMs = Date.now();
    this.ghostSampleTimer = 0;
    this.state.crownRemainingSec = this.state.crownDurationSec;
    this.physicsAccum = 0;
    this.broadcast('event', { kind: 'countdown_start', seconds: 3 });
  }

  private onTick(deltaMs: number): void {
    this.state.serverTimeMs = Date.now();

    // Resolve map voting timer
    if (this.state.voteActive && Date.now() >= this.state.voteEndsAtMs) {
      let winner = this.state.voteCandidates[0];
      for (const c of this.state.voteCandidates) {
        if (winner && c.votes > winner.votes) winner = c;
      }
      if (winner) {
        this.state.trackId = winner.trackId;
        this.state.layoutVariant = winner.layoutVariant;
        this.state.voteWinnerId = winner.id;
      }
      this.state.voteActive = false;
    }

    if (!this.world) return;

    const dtSec = Math.min(0.05, Math.max(0.001, deltaMs / 1000));
    this.physicsAccum += dtSec;

    if (this.state.phase === 'countdown') {
      this.countdownTimer -= dtSec;
      const sec = Math.max(0, Math.ceil(this.countdownTimer));
      if (sec !== this.state.countdownSec) {
        this.state.countdownSec = sec;
        if (sec > 0) this.broadcast('event', { kind: `countdown_${sec}` });
      }
      if (this.countdownTimer <= 0) {
        this.state.phase = 'racing';
        this.broadcast('event', { kind: 'countdown_go' });
      }
    }

    const racing = this.state.phase === 'racing';
    const startPerf = performance.now();
    let substeps = 0;
    while (this.physicsAccum >= RAPIER_FIXED_DT && substeps < RAPIER_MAX_SUBSTEPS) {
      if (racing) this.driveAiRacers();
      this.world.step(RAPIER_FIXED_DT, racing);
      this.physicsAccum -= RAPIER_FIXED_DT;
      substeps += 1;
      if (racing) this.raceElapsedMs += RAPIER_FIXED_DT * 1000;
    }
    if (substeps > 0) {
      physicsTickDuration.observe((performance.now() - startPerf) / 1000 / substeps);
    }

    // Emit gameplay events
    for (const evt of this.world.events) {
      this.broadcast('event', evt);
    }

    // Sync world bodies into binary Colyseus Schema state
    this.state.raceElapsedMs = Math.round(this.raceElapsedMs);
    for (const body of this.world.racers.values()) {
      const rs = this.state.racers.get(body.id);
      if (rs) this.copyBodyToSchema(body, rs);
    }

    // Sync hazards map
    const seenHz = new Set<string>();
    for (const hz of this.world.hazards.values()) {
      seenHz.add(hz.id);
      let s = this.state.hazards.get(hz.id);
      if (!s) {
        s = new HazardStateV2();
        s.id = hz.id;
        s.kind = hz.kind;
        s.ownerId = hz.ownerId;
        s.radius = hz.radius;
        this.state.hazards.set(hz.id, s);
      }
      s.x = hz.x;
      s.y = hz.y;
      s.z = hz.z;
    }
    for (const id of [...this.state.hazards.keys()]) {
      if (!seenHz.has(id)) this.state.hazards.delete(id);
    }

    for (const box of this.world.itemBoxes.values()) {
      const bs = this.state.itemBoxes.get(box.id);
      if (bs) bs.active = box.active;
    }

    // Sample 20Hz ghost v2 frames during racing
    if (racing) {
      this.ghostSampleTimer += dtSec;
      if (this.ghostSampleTimer >= 0.05) {
        this.ghostSampleTimer = 0;
        for (const body of this.world.racers.values()) {
          if (body.isAi) continue;
          const frames = this.ghostFrames.get(body.id);
          if (frames && frames.length < 2400) {
            const p = body.body.translation();
            const q = body.body.rotation();
            frames.push({
              tMs: Math.round(this.raceElapsedMs),
              x: Math.round(p.x * 100) / 100,
              y: Math.round(p.y * 100) / 100,
              z: Math.round(p.z * 100) / 100,
              qx: Math.round(q.x * 1000) / 1000,
              qy: Math.round(q.y * 1000) / 1000,
              qz: Math.round(q.z * 1000) / 1000,
              qw: Math.round(q.w * 1000) / 1000,
              posture: body.posture,
            });
          }
        }
      }

      // Check race end conditions
      const allHumanFinished = [...this.world.racers.values()]
        .filter((r) => !r.isAi)
        .every((r) => r.finished);
      const allFinished = [...this.world.racers.values()].every((r) => r.finished);
      if (this.state.mode === 'crown_chase') {
        this.state.crownRemainingSec = Math.max(0, this.state.crownRemainingSec - dtSec);
      }
      const crownTimeUp =
        this.state.mode === 'crown_chase' && this.state.crownRemainingSec <= 0;
      if (
        allFinished ||
        (allHumanFinished && this.world.racers.size > 0 && this.raceElapsedMs > 10_000) ||
        crownTimeUp ||
        this.raceElapsedMs > 300_000
      ) {
        void this.finishRace();
      }
    }
  }

  private driveAiRacers(): void {
    if (!this.world) return;
    const samples = this.world.meta.samples;
    const total = this.world.meta.totalLength || 1;
    if (!samples || samples.length === 0) return;

    const diffMult =
      this.state.aiDifficulty === 'hard' ? 1.0 : this.state.aiDifficulty === 'easy' ? 0.8 : 0.92;
    const mirror = this.state.layoutVariant === 'mirror' ? -1 : 1;

    for (const r of this.world.racers.values()) {
      const player = this.state.players.get(r.id);
      const controlledByAi = r.isAi || (player && !player.connected);
      if (!controlledByAi || r.finished) continue;

      const lookAheadS = (r.progressS + 20) % total;
      const idx =
        Math.floor(
          ((this.state.layoutVariant === 'reverse' ? total - lookAheadS : lookAheadS) / total) *
            samples.length,
        ) % samples.length;
      const sp = ((samples[idx] as any).pos ?? (samples[idx] as any).position ?? [0, 0, 0]) as [
        number,
        number,
        number,
      ];
      const p = r.body.translation();
      const q = r.body.rotation();

      // Exact right-handed basis from quaternion: fwd = q * (0,0,1), right = fwd x up = (-fz, 0, fx)
      const fx = 2 * (q.x * q.z + q.w * q.y);
      const fz = 1 - 2 * (q.x * q.x + q.y * q.y);
      const flen = Math.hypot(fx, fz) || 1;
      const nfx = fx / flen;
      const nfz = fz / flen;
      const rx = -nfz;
      const rz = nfx;

      const dx = sp[0] * mirror - p.x;
      const dz = sp[2] - p.z;
      const len = Math.hypot(dx, dz) || 1;
      const sideDot = (dx / len) * rx + (dz / len) * rz;
      const fwdDot = (dx / len) * nfx + (dz / len) * nfz;
      // Lane steering (v1 feel): heading follows the track automatically, so AI
      // only picks a lane; fall back to the pursuit heuristic without a spline.
      const laneSteer = this.world.aiLaneSteer(r);
      const steer =
        laneSteer ?? Math.max(-1, Math.min(1, sideDot * 2.4 + (fwdDot < 0 ? 0.8 : 0)));

      this.world.setInput(r.id, {
        seq: 0,
        throttle: diffMult,
        brake: 0,
        steer,
        boost: r.boostEnergy > 60 && Math.abs(steer) < 0.35,
        hop: false,
        useItemSlot: r.heldItem && Math.random() < 0.01 ? 0 : null,
      });
    }
  }

  private copyBodyToSchema(b: SimRacerBody, rs: RacerStateV2): void {
    const p = b.body.translation();
    const q = b.body.rotation();
    const v = b.body.linvel();
    rs.x = p.x;
    rs.y = p.y;
    rs.z = p.z;
    rs.qx = q.x;
    rs.qy = q.y;
    rs.qz = q.z;
    rs.qw = q.w;
    rs.vx = v.x;
    rs.vy = v.y;
    rs.vz = v.z;
    rs.speed = Math.hypot(v.x, v.z);
    rs.steer = b.lastInput.steer;
    rs.progressS = b.progressS;
    rs.lap = b.lap;
    rs.nextCheckpoint = b.nextCheckpoint;
    rs.rank = b.rank;
    rs.boostEnergy = Math.round(b.boostEnergy);
    rs.posture = b.posture;
    rs.surfaceTag = b.surfaceTag;
    rs.heldItem = b.heldItem;
    rs.heldItemCharges = b.heldItemCharges;
    rs.heldItem2 = b.heldItem2;
    rs.heldItem2Charges = b.heldItem2Charges;
    rs.finishTimeMs = b.finishTimeMs;
    rs.bestLapMs = b.bestLapMs;
    rs.lastAckSeq = this.inputSeqByPlayer.get(b.id) ?? 0;
    rs.suspensionComp = Math.min(255, Math.round(b.compression * 255));

    let flags = 0;
    if (b.boosting) flags |= RACER_FLAG_BOOSTING;
    if (b.grounded) flags |= RACER_FLAG_GROUNDED;
    if (b.drafting) flags |= RACER_FLAG_DRAFTING;
    if (b.shieldTimer > 0) flags |= RACER_FLAG_SHIELD;
    if (b.spinTimer > 0) flags |= RACER_FLAG_SPIN;
    if (b.stallTimer > 0) flags |= RACER_FLAG_STALL;
    if (b.ghostTimer > 0) flags |= RACER_FLAG_GHOST;
    if (b.stealthTimer > 0) flags |= RACER_FLAG_STEALTH;
    if (b.transAmTimer > 0) flags |= RACER_FLAG_TRANS_AM;
    if (b.finished) flags |= RACER_FLAG_FINISHED;
    if (b.isAi) flags |= RACER_FLAG_AI;
    if (b.wrongWay) flags |= RACER_FLAG_WRONG_WAY;
    if (b.ifieldTimer > 0) flags |= RACER_FLAG_IFIELD;
    if (b.empBlockTimer > 0) flags |= RACER_FLAG_EMP_BLOCK;
    if (b.uprightDownTimer > 0) flags |= RACER_FLAG_UPRIGHT_DOWN;
    rs.flags = flags;
  }

  private async finishRace(): Promise<void> {
    if (this.state.phase === 'results' || !this.world) return;
    this.state.phase = 'results';

    const rankings = [...this.world.racers.values()]
      .sort((a, b) => a.rank - b.rank)
      .map((r) => {
        const p = this.state.players.get(r.id);
        return {
          playerId: r.id,
          profileId: p?.profileId || undefined,
          isAi: r.isAi,
          nameSnapshot: p?.name ?? r.id,
          color: p?.color ?? '#3b82f6',
          vehicleId: r.vehicleId,
          hatId: p?.hatId ?? '',
          rank: r.rank,
          finishTimeMs: r.finishTimeMs > 0 ? r.finishTimeMs : null,
          bestLapMs: r.bestLapMs > 0 ? r.bestLapMs : null,
          points: Math.max(0, 12 - r.rank),
          maxSpeedKmh: Math.round(r.maxSpeedKmh),
          airTimeSec: Math.round(r.airTimeSec * 10) / 10,
          airTrickCount: 0,
        };
      });

    this.broadcast('race_result', {
      trackId: this.state.trackId,
      mode: this.state.mode,
      rankings,
    });

    try {
      await this.services.store.recordMatch({
        trackId: this.state.trackId,
        mode: this.state.mode as any,
        laps: this.state.laps,
        config: {
          trackId: this.state.trackId,
          laps: this.state.laps,
          itemsEnabled: this.state.itemsEnabled,
          fillToRacers: this.state.fillToRacers,
          rubberBand: this.state.rubberBandEnabled,
          aiDifficulty: this.state.aiDifficulty as any,
          vehicleStatsEnabled: !this.state.fairStats,
          mode: this.state.mode as any,
          gpTracks: this.state.gpTrackIdsCsv.split(',').filter(Boolean),
          layoutVariant: this.state.layoutVariant as any,
          mutators: this.state.mutatorsCsv.split(',').filter(Boolean) as any,
        },
        startedAtMs: this.raceStartedAtMs,
        endedAtMs: Date.now(),
        participants: rankings,
        awards: [],
      });

      const bestHuman = rankings.find((rk) => !rk.isAi && rk.bestLapMs && rk.bestLapMs > 0);
      if (bestHuman && bestHuman.bestLapMs) {
        const frames = this.ghostFrames.get(bestHuman.playerId);
        if (frames && frames.length > 10) {
          await this.services.store.saveGhostV2IfFaster({
            trackId: this.state.trackId,
            playerName: bestHuman.nameSnapshot,
            vehicleId: bestHuman.vehicleId,
            lapTimeMs: bestHuman.bestLapMs,
            sampleHz: 20,
            frames,
            achievedAt: new Date().toISOString(),
          });
        }
      }
    } catch (err) {
      console.warn('[RaceRoom] failed to persist race result:', err);
    }
  }
}
