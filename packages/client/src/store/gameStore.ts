/**
 * Low-frequency SolidJS Signals Store for Cycle Racing v2.
 *
 * Strict isolation rule: 60 Hz Three.js transforms / matrices stay strictly
 * inside the imperative engine module. Only low-frequency UI snapshots (phase,
 * lobby players, throttled HUD telemetry, modals, toasts) cross into Solid.
 */

import type { EventConfig, RoomPhase } from '@cycle-racing/shared';
import { createSignal } from 'solid-js';
import type { BgmTrackMode } from '../audio/BgmPlayer';
import type { RendererBackendKind } from '../engine/renderer/createRenderer';
import type { QualityTier } from '../engine/TrackScene';
import { getLocale, type Locale } from '../i18n';

export interface StorePlayer {
  id: string;
  sessionId: string;
  name: string;
  color: string;
  hatId: string;
  vehicleId: string;
  role: string;
  team: string;
  ready: boolean;
  isHost: boolean;
  isAi: boolean;
  connected: boolean;
  points: number;
  wins: number;
  emote: string;
}

export interface StoreVoteCandidate {
  id: string;
  trackId: string;
  layoutVariant: string;
  votes: number;
}

export interface StoreRoomSnapshot {
  phase: RoomPhase;
  trackId: string;
  layoutVariant: string;
  mode: string;
  laps: number;
  aiEnabled: boolean;
  aiDifficulty: string;
  fillToRacers: number;
  itemsEnabled: boolean;
  rubberBandEnabled: boolean;
  fairStats: boolean;
  mapVotingEnabled: boolean;
  mutators: string[];
  countdownSec: number;
  raceElapsedMs: number;
  physicsHz: number;
  syncHz: number;
  hostSessionId: string;
  crownHolderId: string;
  crownRemainingSec: number;
  teamRedScore: number;
  teamBlueScore: number;
  voteActive: boolean;
  voteCandidates: StoreVoteCandidate[];
  players: StorePlayer[];
}

export interface StoreHudTelemetry {
  rank: number;
  totalRacers: number;
  lap: number;
  totalLaps: number;
  speedKmh: number;
  boostEnergy: number;
  boosting: boolean;
  drafting: boolean;
  wrongWay: boolean;
  surfaceTag: string;
  heldItem: string;
  heldItemCharges: number;
  heldItem2: string;
  heldItem2Charges: number;
  raceTimeMs: number;
  fps: number;
  drawCalls: number;
  rendererBackend: RendererBackendKind;
}

export interface StoreRankingRow {
  playerId: string;
  nameSnapshot: string;
  color: string;
  vehicleId: string;
  rank: number;
  isAi: boolean;
  finishTimeMs: number | null;
  bestLapMs: number | null;
  points: number;
  maxSpeedKmh: number;
}

export interface StoreToast {
  id: number;
  text: string;
  kind: 'info' | 'success' | 'warn';
}

export interface StoreLanInfo {
  lanUrl: string;
  port: number;
  candidates: string[];
  qrDataUrl: string;
  notice: string;
}

export interface StoreSettings {
  quality: QualityTier;
  rendererBackend: RendererBackendKind;
  autoCruise: boolean;
  mobileSteerMode: 'buttons' | 'joystick';
  soundEnabled: boolean;
  masterVolume: number;
  bgmEnabled: boolean;
  bgmVolume: number;
  bgmTrackMode: BgmTrackMode;
}

export interface StoreHdProgress {
  active: boolean;
  label: string;
  loaded: number;
  total: number;
  percent: number;
}

const DEFAULT_ROOM: StoreRoomSnapshot = {
  phase: 'lobby',
  trackId: 'sunny_seaside',
  layoutVariant: 'normal',
  mode: 'single',
  laps: 2,
  aiEnabled: true,
  aiDifficulty: 'medium',
  fillToRacers: 8,
  itemsEnabled: true,
  rubberBandEnabled: true,
  fairStats: true,
  mapVotingEnabled: false,
  mutators: [],
  countdownSec: 0,
  raceElapsedMs: 0,
  physicsHz: 60,
  syncHz: 30,
  hostSessionId: '',
  crownHolderId: '',
  crownRemainingSec: 90,
  teamRedScore: 0,
  teamBlueScore: 0,
  voteActive: false,
  voteCandidates: [],
  players: [],
};

const DEFAULT_HUD: StoreHudTelemetry = {
  rank: 1,
  totalRacers: 1,
  lap: 1,
  totalLaps: 2,
  speedKmh: 0,
  boostEnergy: 45,
  boosting: false,
  drafting: false,
  wrongWay: false,
  surfaceTag: 'asphalt',
  heldItem: '',
  heldItemCharges: 0,
  heldItem2: '',
  heldItem2Charges: 0,
  raceTimeMs: 0,
  fps: 60,
  drawCalls: 0,
  rendererBackend: 'webgl2',
};

const DEFAULT_LAN: StoreLanInfo = {
  lanUrl: typeof location !== 'undefined' ? location.origin : 'http://127.0.0.1:3000',
  port: 3000,
  candidates: [],
  qrDataUrl: '',
  notice: '',
};

export const [screenMode, setScreenMode] = createSignal<'join' | 'connected' | 'tv'>('join');
export const [isMobileDevice, setIsMobileDevice] = createSignal(false);
export const [localPlayerId, setLocalPlayerId] = createSignal<string | null>(null);
export const [isHostPlayer, setIsHostPlayer] = createSignal(false);
export const [connectionStatus, setConnectionStatus] = createSignal<
  'idle' | 'connecting' | 'connected' | 'reconnecting' | 'error'
>('idle');
export const [roomSnapshot, setRoomSnapshot] = createSignal<StoreRoomSnapshot>(DEFAULT_ROOM);
export const [hudTelemetry, setHudTelemetry] = createSignal<StoreHudTelemetry>(DEFAULT_HUD);
export const [rankings, setRankings] = createSignal<StoreRankingRow[]>([]);
export const [lanInfo, setLanInfo] = createSignal<StoreLanInfo>(DEFAULT_LAN);
export const [eventConfig, setEventConfig] = createSignal<EventConfig>({
  title: 'Cycle Racing v2',
  subtitle: 'Rapier 3D • Colyseus Party Edition',
  announcement: '',
  accentColor: '#ff6b4a',
  disabledTracks: [],
  defaultMode: 'single',
  unlockAllCosmetics: true,
});
export const [settingsOpen, setSettingsOpen] = createSignal(false);
export const [recordsOpen, setRecordsOpen] = createSignal(false);
export const [tvCameraMode, setTvCameraMode] = createSignal<'auto' | 'chase' | 'duel' | 'aerial' | 'hero'>(
  'auto',
);
export const [hdProgress, setHdProgress] = createSignal<StoreHdProgress>({
  active: false,
  label: '',
  loaded: 0,
  total: 0,
  percent: 0,
});
export const [toasts, setToasts] = createSignal<StoreToast[]>([]);
export const [uiSettings, setUiSettings] = createSignal<StoreSettings>({
  quality: 'high',
  rendererBackend: 'webgl2',
  autoCruise: true,
  mobileSteerMode: 'buttons',
  soundEnabled: true,
  masterVolume: 0.7,
  bgmEnabled: true,
  bgmVolume: 0.42,
  bgmTrackMode: 'auto',
});
export const [activeLocale, setActiveLocale] = createSignal<Locale>(getLocale());

let nextToastId = 1;
export function pushToast(text: string, kind: StoreToast['kind'] = 'info', durationMs = 2800): void {
  const id = nextToastId++;
  setToasts((prev) => [...prev.slice(-3), { id, text, kind }]);
  setTimeout(() => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, durationMs);
}
