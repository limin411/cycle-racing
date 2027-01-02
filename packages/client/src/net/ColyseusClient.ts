/**
 * Colyseus v2 Client wrapper (`@colyseus/sdk` 0.18).
 * Handles joining `race_room`, 30s auto-reconnection, binary @colyseus/schema
 * state decoding, 60-90ms buffered pose interpolation (quaternion slerp), and
 * room command helpers.
 */
import { Client, type Room } from '@colyseus/sdk';
import {
  RACER_FLAG_BOOSTING,
  RACER_FLAG_DRAFTING,
  RACER_FLAG_FINISHED,
  RACER_FLAG_GHOST,
  RACER_FLAG_GROUNDED,
  RACER_FLAG_SHIELD,
  RACER_FLAG_SPIN,
  RACER_FLAG_TRANS_AM,
  RACER_FLAG_WRONG_WAY,
} from '@cycle-racing/shared';
import * as THREE from 'three';

import type { StorePlayer, StoreRankingRow, StoreRoomSnapshot } from '../store/gameStore';

export interface InterpolatedRacerPose {
  id: string;
  vehicleId: string;
  x: number;
  y: number;
  z: number;
  qx: number;
  qy: number;
  qz: number;
  qw: number;
  vx: number;
  vy: number;
  vz: number;
  speed: number;
  steer: number;
  progressS: number;
  lap: number;
  rank: number;
  boostEnergy: number;
  posture: string;
  surfaceTag: string;
  heldItem: string;
  heldItemCharges: number;
  heldItem2: string;
  heldItem2Charges: number;
  suspensionComp: number;
  boosting: boolean;
  grounded: boolean;
  drafting: boolean;
  shielded: boolean;
  spinning: boolean;
  ghost: boolean;
  transAm: boolean;
  finished: boolean;
  wrongWay: boolean;
}

interface PoseSample extends InterpolatedRacerPose {
  tMs: number;
}

const RECONNECT_KEY = 'cycle_racing_v2_reconnect_token';
/** Local racer stays ultra-responsive with bounded velocity extrapolation; remote racers stay smooth. */
const LOCAL_INTERP_DELAY_MS = 16;
const LOCAL_MAX_EXTRAP_MS = 45;
const REMOTE_INTERP_DELAY_MS = 75;

export interface ColyseusClientCallbacks {
  onWelcome(info: { playerId: string; sessionId: string; role: string; isHost: boolean }): void;
  onRoomSnapshot(snap: StoreRoomSnapshot): void;
  onGameEvent(event: Record<string, unknown>): void;
  onRaceResult(rankings: StoreRankingRow[]): void;
  onConnectionChange(status: 'connecting' | 'connected' | 'reconnecting' | 'error'): void;
}

export class ColyseusClient {
  private readonly sdk: Client;
  private room: Room | null = null;
  private readonly callbacks: ColyseusClientCallbacks;
  private readonly poseBuffers = new Map<string, PoseSample[]>();
  private readonly tmpQ0 = new THREE.Quaternion();
  private readonly tmpQ1 = new THREE.Quaternion();
  private readonly tmpQOut = new THREE.Quaternion();
  private lastUiPushMs = 0;
  private inputSeq = 0;
  private localPlayerId: string | null = null;

  constructor(callbacks: ColyseusClientCallbacks, endpoint?: string) {
    const resolved =
      endpoint ?? (typeof location !== 'undefined' ? location.origin : 'http://127.0.0.1:3000');
    this.sdk = new Client(resolved);
    this.callbacks = callbacks;
  }

  get sessionId(): string | null {
    return this.room?.sessionId ?? null;
  }

  async join(options: {
    role: 'racer' | 'spectator' | 'tv';
    name?: string;
    color?: string;
    hatId?: string;
    vehicleId?: string;
    device?: 'pc' | 'mobile';
    profileId?: string;
  }): Promise<void> {
    this.callbacks.onConnectionChange('connecting');
    try {
      const room = await this.sdk.joinOrCreate('race_room', options);
      this.attachRoom(room);
      this.callbacks.onConnectionChange('connected');
    } catch (err) {
      console.error('[ColyseusClient] join failed:', err);
      this.callbacks.onConnectionChange('error');
      throw err;
    }
  }

  private attachRoom(room: Room): void {
    this.room = room;
    try {
      sessionStorage.setItem(RECONNECT_KEY, room.reconnectionToken);
    } catch {
      /* ignore */
    }

    room.onMessage('welcome', (msg: any) => {
      const playerId = String(msg.playerId ?? room.sessionId);
      this.localPlayerId = playerId;
      this.callbacks.onWelcome({
        playerId,
        sessionId: String(msg.sessionId ?? room.sessionId),
        role: String(msg.role ?? 'racer'),
        isHost: msg.isHost === true,
      });
    });

    room.onMessage('event', (evt: Record<string, unknown>) => {
      this.callbacks.onGameEvent(evt);
    });

    room.onMessage('race_result', (msg: any) => {
      const rows: StoreRankingRow[] = Array.isArray(msg?.rankings) ? msg.rankings : [];
      this.callbacks.onRaceResult(rows);
    });

    room.onStateChange((state: any) => {
      const now = performance.now();
      this.ingestPoseBuffers(state, now);
      if (now - this.lastUiPushMs >= 80 || state.phase !== 'racing') {
        this.lastUiPushMs = now;
        this.callbacks.onRoomSnapshot(this.extractRoomSnapshot(state));
      }
    });

    room.onLeave((code: number) => {
      if (code !== 1000 && code !== 4000) {
        this.callbacks.onConnectionChange('reconnecting');
        void this.tryReconnect();
      }
    });
  }

  private async tryReconnect(): Promise<void> {
    try {
      const token = sessionStorage.getItem(RECONNECT_KEY);
      if (!token) {
        this.callbacks.onConnectionChange('error');
        return;
      }
      const room = await this.sdk.reconnect(token);
      this.attachRoom(room);
      this.callbacks.onConnectionChange('connected');
    } catch {
      this.callbacks.onConnectionChange('error');
    }
  }

  private ingestPoseBuffers(state: any, nowMs: number): void {
    if (!state?.racers) return;
    const seen = new Set<string>();
    state.racers.forEach((r: any, id: string) => {
      seen.add(id);
      const flags = Number(r.flags) || 0;
      const sample: PoseSample = {
        tMs: nowMs,
        id,
        vehicleId: String(r.vehicleId ?? 'road_bike'),
        x: Number(r.x) || 0,
        y: Number(r.y) || 0,
        z: Number(r.z) || 0,
        qx: Number(r.qx) || 0,
        qy: Number(r.qy) || 0,
        qz: Number(r.qz) || 0,
        qw: Number(r.qw) ?? 1,
        vx: Number(r.vx) || 0,
        vy: Number(r.vy) || 0,
        vz: Number(r.vz) || 0,
        speed: Number(r.speed) || 0,
        steer: Number(r.steer) || 0,
        progressS: Number(r.progressS) || 0,
        lap: Number(r.lap) || 1,
        rank: Number(r.rank) || 1,
        boostEnergy: Number(r.boostEnergy) || 0,
        posture: String(r.posture ?? 'sit'),
        surfaceTag: String(r.surfaceTag ?? 'asphalt'),
        heldItem: String(r.heldItem ?? ''),
        heldItemCharges: Number(r.heldItemCharges) || 0,
        heldItem2: String(r.heldItem2 ?? ''),
        heldItem2Charges: Number(r.heldItem2Charges) || 0,
        suspensionComp: (Number(r.suspensionComp) || 0) / 255,
        boosting: (flags & RACER_FLAG_BOOSTING) !== 0,
        grounded: (flags & RACER_FLAG_GROUNDED) !== 0,
        drafting: (flags & RACER_FLAG_DRAFTING) !== 0,
        shielded: (flags & RACER_FLAG_SHIELD) !== 0,
        spinning: (flags & RACER_FLAG_SPIN) !== 0,
        ghost: (flags & RACER_FLAG_GHOST) !== 0,
        transAm: (flags & RACER_FLAG_TRANS_AM) !== 0,
        finished: (flags & RACER_FLAG_FINISHED) !== 0,
        wrongWay: (flags & RACER_FLAG_WRONG_WAY) !== 0,
      };
      let buf = this.poseBuffers.get(id);
      if (!buf) {
        buf = [];
        this.poseBuffers.set(id, buf);
      }
      buf.push(sample);
      if (buf.length > 24) buf.shift();
    });
    for (const id of [...this.poseBuffers.keys()]) {
      if (!seen.has(id)) this.poseBuffers.delete(id);
    }
  }

  getInterpolatedPoses(nowMs: number = performance.now()): InterpolatedRacerPose[] {
    const out: InterpolatedRacerPose[] = [];
    for (const [id, buf] of this.poseBuffers) {
      if (buf.length === 0) continue;
      const isLocal = this.localPlayerId !== null && id === this.localPlayerId;
      const renderTime = nowMs - (isLocal ? LOCAL_INTERP_DELAY_MS : REMOTE_INTERP_DELAY_MS);
      const last = buf[buf.length - 1];
      if (buf.length === 1 || renderTime >= last.tMs) {
        if (isLocal && renderTime > last.tMs) {
          const extrapSec = Math.min(LOCAL_MAX_EXTRAP_MS, renderTime - last.tMs) / 1000;
          out.push({
            ...last,
            x: last.x + last.vx * extrapSec,
            y: last.y + last.vy * extrapSec,
            z: last.z + last.vz * extrapSec,
          });
        } else {
          out.push(last);
        }
        continue;
      }
      let a = buf[0];
      let b = last;
      for (let i = 0; i < buf.length - 1; i += 1) {
        if (buf[i].tMs <= renderTime && buf[i + 1].tMs >= renderTime) {
          a = buf[i];
          b = buf[i + 1];
          break;
        }
      }
      const span = Math.max(1, b.tMs - a.tMs);
      const t = Math.max(0, Math.min(1, (renderTime - a.tMs) / span));
      this.tmpQ0.set(a.qx, a.qy, a.qz, a.qw);
      this.tmpQ1.set(b.qx, b.qy, b.qz, b.qw);
      this.tmpQOut.slerpQuaternions(this.tmpQ0, this.tmpQ1, t);

      out.push({
        ...b,
        x: a.x + (b.x - a.x) * t,
        y: a.y + (b.y - a.y) * t,
        z: a.z + (b.z - a.z) * t,
        qx: this.tmpQOut.x,
        qy: this.tmpQOut.y,
        qz: this.tmpQOut.z,
        qw: this.tmpQOut.w,
        vx: a.vx + (b.vx - a.vx) * t,
        vy: a.vy + (b.vy - a.vy) * t,
        vz: a.vz + (b.vz - a.vz) * t,
        speed: a.speed + (b.speed - a.speed) * t,
        steer: a.steer + (b.steer - a.steer) * t,
        suspensionComp: a.suspensionComp + (b.suspensionComp - a.suspensionComp) * t,
      });
    }
    return out;
  }

  getRawItemBoxes(): Array<{ id: string; x: number; y: number; z: number; active: boolean }> {
    const out: Array<{ id: string; x: number; y: number; z: number; active: boolean }> = [];
    const st = this.room?.state as any;
    if (!st?.itemBoxes) return out;
    st.itemBoxes.forEach((b: any, id: string) => {
      out.push({ id, x: b.x, y: b.y, z: b.z, active: b.active });
    });
    return out;
  }

  getRawHazards(): Array<{ id: string; kind: string; x: number; y: number; z: number; radius: number }> {
    const out: Array<{ id: string; kind: string; x: number; y: number; z: number; radius: number }> = [];
    const st = this.room?.state as any;
    if (!st?.hazards) return out;
    st.hazards.forEach((h: any, id: string) => {
      out.push({ id, kind: h.kind, x: h.x, y: h.y, z: h.z, radius: h.radius });
    });
    return out;
  }

  private extractRoomSnapshot(s: any): StoreRoomSnapshot {
    const players: StorePlayer[] = [];
    if (s.players) {
      s.players.forEach((p: any) => {
        players.push({
          id: p.id,
          sessionId: p.sessionId,
          name: p.name,
          color: p.color,
          hatId: p.hatId,
          vehicleId: p.vehicleId,
          role: p.role,
          team: p.team,
          ready: p.ready,
          isHost: p.isHost,
          isAi: p.isAi,
          connected: p.connected,
          points: p.points,
          wins: p.wins,
          emote: p.emote,
        });
      });
    }
    const voteCandidates = Array.isArray(s.voteCandidates)
      ? s.voteCandidates.map((c: any) => ({
          id: c.id,
          trackId: c.trackId,
          layoutVariant: c.layoutVariant,
          votes: c.votes,
        }))
      : [];
    return {
      phase: s.phase,
      trackId: s.trackId,
      layoutVariant: s.layoutVariant,
      mode: s.mode,
      laps: s.laps,
      aiEnabled: s.aiEnabled,
      aiDifficulty: s.aiDifficulty,
      fillToRacers: s.fillToRacers,
      itemsEnabled: s.itemsEnabled,
      rubberBandEnabled: s.rubberBandEnabled,
      fairStats: s.fairStats,
      mapVotingEnabled: s.mapVotingEnabled,
      mutators: String(s.mutatorsCsv ?? '')
        .split(',')
        .filter(Boolean),
      countdownSec: s.countdownSec,
      raceElapsedMs: s.raceElapsedMs,
      physicsHz: s.physicsHz,
      syncHz: s.syncHz,
      hostSessionId: s.hostSessionId,
      crownHolderId: s.crownHolderId,
      crownRemainingSec: s.crownRemainingSec,
      teamRedScore: s.teamRedScore,
      teamBlueScore: s.teamBlueScore,
      voteActive: s.voteActive,
      voteCandidates,
      players,
    };
  }

  sendInput(input: {
    throttle: number;
    brake: number;
    steer: number;
    boost: boolean;
    hop?: boolean;
    useItemSlot?: 0 | 1;
  }): void {
    this.room?.send('input', { seq: ++this.inputSeq, ...input });
  }

  sendReady(ready: boolean): void {
    this.room?.send('ready', ready);
  }

  sendProfilePatch(patch: { name?: string; color?: string; hatId?: string; vehicleId?: string }): void {
    this.room?.send('profile_patch', patch);
  }

  sendConfigPatch(patch: Record<string, unknown>): void {
    this.room?.send('config_patch', patch);
  }

  startRace(): void {
    this.room?.send('start_race');
  }

  cancelCountdown(): void {
    this.room?.send('cancel_countdown');
  }

  rematch(): void {
    this.room?.send('rematch');
  }

  returnLobby(): void {
    this.room?.send('return_lobby');
  }

  startVote(): void {
    this.room?.send('start_vote');
  }

  castVote(candidateId: string): void {
    this.room?.send('cast_vote', { candidateId });
  }

  kick(targetPlayerId: string): void {
    this.room?.send('kick', { targetPlayerId });
  }

  sendEmote(emote: 'laugh' | 'cheer' | 'fire' | 'shock'): void {
    this.room?.send('emote', { emote });
  }

  sendBell(): void {
    this.room?.send('bell');
  }

  leave(): void {
    void this.room?.leave(true);
    this.room = null;
    this.localPlayerId = null;
  }
}
