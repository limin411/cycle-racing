import '../styles/main.css';
import {
  TEAM_COLORS,
  ALLOWED_LAPS,
  FILL_TO_RACERS_OPTIONS,
  AI_DIFFICULTIES,
  DEFAULT_AI_DIFFICULTY,
  DEFAULT_TRACK_ID,
  DEFAULT_VEHICLE_ID,
  DEFAULT_GAME_MODE,
  DEFAULT_GP_TRACKS,
  EMOTE_IDS,
  EMOTE_ICONS,
  GAME_MODES,
  ALL_ITEM_IDS,
  ITEM_IDS,
  HAT_UNLOCKS,
  LAYOUT_VARIANTS,
  MUTATOR_IDS,
  PARTY_PRESETS,
  getLobbyStartReadiness,
  getVehicleStatBars,
  isHatUnlocked,
  type AiDifficulty,
  type AssetCatalog,
  type CareerProgress,
  type CupState,
  type EmoteId,
  type GameMode,
  type AnyItemId,
  type ItemId,
  type LayoutVariant,
  type MapVoteState,
  type MutatorId,
  type PartyAward,
  type Posture,
  type RaceResultRow,
  type RoomConfig,
  type RoomPhase,
  type RoomState,
  type PlayerRole,
  type TeamBattleSummary,
  type TeamId,
} from '@cycle-racing/shared';
import type { QualityTier } from '../engine/TrackScene';
import {
  BGM_TRACK_MODES,
  isBgmTrackMode,
  type BgmTrackMode,
} from '../audio/BgmPlayer';
import {
  LOCALE_LABELS,
  SUPPORTED_LOCALES,
  getAiDifficultyLabel,
  getAwardDisplay,
  getBgmTrackLabel,
  getFunNames,
  getHatLabel,
  getItemLabel,
  getLocale,
  getTrackName,
  getVehicleName,
  isLocale,
  onLocaleChange,
  setLocale,
  t,
  type MessageKey,
} from '../i18n';
import { isFullscreenActive, isFullscreenSupported, onFullscreenChange, toggleFullscreen } from './fullscreen';
import { CustomSelect, closeAnyOpenCustomSelect } from './CustomSelect';
import { MiniMap, type MiniMapRacer } from './MiniMap';
import {
  computeItemSlotState,
  computeRankDelta,
  formatRaceTimeMs,
  type ItemSlotState,
} from './hudState';
import { RecordsModal } from './RecordsModal';

export interface UiLanInfo {
  lanUrl: string;
  port: number;
  candidates: string[];
  qrDataUrl: string;
  notice: string;
}

export interface UiSettings {
  quality: QualityTier;
  autoCruise: boolean;
  mobileSteerMode: 'buttons' | 'joystick';
  soundEnabled: boolean;
  masterVolume: number;
  bgmEnabled: boolean;
  bgmVolume: number;
  bgmTrackMode: BgmTrackMode;
}

export interface JoinPayload {
  name: string;
  color: string;
  hatId: string;
  device: 'pc' | 'mobile';
}

export interface AppUIHandlers {
  onJoin(payload: JoinPayload): void;
  onSelectVehicle(vehicleId: string): void;
  onUpdateProfile?(patch: { name?: string; color?: string; hatId?: string }): void;
  onReady(ready: boolean): void;
  onConfigChange(config: RoomConfig): void;
  onCastVote?(candidateId: string): void;
  onStartVote?(): void;
  onStartRace(): void;
  onCancelCountdown?(): void;
  onHostKick?(targetPlayerId: string): void;
  onRematch(): void;
  onReturnToLobby(): void;
  onCycleSpectator(): void;
  onUseItemSlot?(slot: 0 | 1): void;
  onSendEmote?(emoteId: EmoteId, bell?: boolean): void;
  onCheer?(): void;
  onSetTeam?(team: TeamId, targetPlayerId?: string): void;
  onProfileRecovered?(profileId: string, displayName: string): void;
  getProfileId?(): string | null;
  onSettingsChange(settings: UiSettings): void;
  onSettingsOpen?(): void;
  onClearHdCache?(): Promise<void> | void;
  onPreviewChange?(preview: { vehicleId: string; color: string; hatId: string | null }): void;
  onOpenTvMode?(): void;
}

export interface AppUIOptions {
  root: HTMLElement;
  catalog: AssetCatalog;
  lanInfo?: UiLanInfo | null;
  device?: 'pc' | 'mobile';
  isMobile?: boolean;
  defaultName?: string;
  defaultColor?: string;
  defaultHatId?: string;
  handlers: AppUIHandlers;
}

export interface HudFrameInfo {
  serverNow: number;
  localSnapshot?: {
    rank: number;
    lap: number;
    totalLaps: number;
    speedKmh: number;
    boostEnergy: number;
    boosting: boolean;
    posture: Posture;
    heldItem: AnyItemId | null;
    heldItemCharges?: number;
    heldItem2?: AnyItemId | null;
    heldItem2Charges?: number;
    pendingItem?: AnyItemId | null;
    pendingItemSlot?: 0 | 1;
    itemRollEndsAtServerTime?: number | null;
    superSprintTimer?: number;
    drafting?: boolean;
    shieldTimer?: number;
    spinTimer?: number;
    crosswindTimer?: number;
    s?: number;
    currentLapMs?: number;
    bestLapMs?: number | null;
  } | null;
  fps: number;
  drawCalls: number;
  trackId?: string;
  racers?: MiniMapRacer[];
}

/* -------------------------------------------------------------------------- */
/* Internal helpers & constants                                               */
/* -------------------------------------------------------------------------- */

type ConnectionState = 'connecting' | 'connected' | 'disconnected' | 'reconnecting';
type SteerMode = 'buttons' | 'joystick';
type Screen = 'join' | 'lobby' | 'race' | 'results';
type CountdownKey = '3' | '2' | '1' | 'go';
type ToastKind = 'info' | 'success' | 'warn';
type RoomPlayer = RoomState['players'][number];
type LocalSnapshot = NonNullable<HudFrameInfo['localSnapshot']>;
type RaceResult = {
  rankings: RaceResultRow[];
  awards: PartyAward[];
  cup?: CupState;
  teamBattle?: TeamBattleSummary;
};

interface PlayerIdentity {
  id: string;
  name: string;
  color: string;
  isHost: boolean;
  role: PlayerRole;
}

interface ClockAnchor {
  serverNow: number;
  perfNow: number;
}

interface ToastItem {
  message: string;
  kind: ToastKind;
}

interface VehicleOption {
  id: string;
  displayName: string;
}

interface TrackOption {
  id: string;
  displayName: string;
  defaultLaps: number | null;
}

interface HatOption {
  id: string;
  label: string;
}

interface HudCache {
  rank: string;
  lap: string;
  speed: string;
  boostPct: number;
  boostReady: boolean;
  boostBoosting: boolean;
  itemId: string;
  itemRolling: boolean;
  itemRollPct: number;
  item2Id: string;
  item2Rolling: boolean;
  item2RollPct: number;
  perf: string;
  rankDelta: string;
  status: string;
  posture: string;
  boosting: boolean | null;
}

const FALLBACK_COLORS: readonly string[] = [
  '#ef4444',
  '#f97316',
  '#facc15',
  '#22c55e',
  '#06b6d4',
  '#3b82f6',
  '#a855f7',
  '#ec4899',
];

const ITEM_ICONS: Record<AnyItemId, string> = {
  energy_drink: '💧',
  banana_peel: '🍌',
  traffic_cone: '🚧',
  crosswind_gust: '🌪️',
  aero_shield: '🛡️',
  slipstream_magnet: '🧲',
  peloton_bell: '🔔',
  decoy_box: '❓',
  triple_drink: '🥤',
  mud_slick: '🟤',
  mega_bump: '🫧',
  item_swap: '🔁',
  spring_pad: '🪩',
  sugar_pulse: '💫',
  magnet_confetti: '🎊',
  ghost_soda: '👻',
  hyper_bazooka: '🚀',
  funnel_barrage: '🛰️',
  ifield_shield: '🔷',
  emp_pulse: '⚡',
  trans_am: '🔥',
  space_mine: '💣',
  gravity_well: '🌀',
  stealth_mirage: '👁️',
};

const KNOWN_ITEM_IDS: readonly string[] = (() => {
  const ids = toArray<unknown>(ALL_ITEM_IDS as unknown).filter((v): v is string => typeof v === 'string');
  return ids.length > 0 ? ids : toArray<unknown>(ITEM_IDS as unknown).filter((v): v is string => typeof v === 'string');
})();

const CONNECTION_KEYS: Record<ConnectionState, MessageKey> = {
  connecting: 'conn.connecting',
  connected: 'conn.connected',
  disconnected: 'conn.disconnected',
  reconnecting: 'conn.reconnecting',
};

function toArray<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

function readRecord(obj: unknown, key: string): Record<string, unknown> | null {
  if (!obj || typeof obj !== 'object') return null;
  const value = (obj as Record<string, unknown>)[key];
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : null;
}

function readStringField(obj: unknown, key: string): string | null {
  if (!obj || typeof obj !== 'object') return null;
  const value = (obj as Record<string, unknown>)[key];
  return typeof value === 'string' ? value : null;
}

function readBooleanField(obj: unknown, key: string): boolean | null {
  if (!obj || typeof obj !== 'object') return null;
  const value = (obj as Record<string, unknown>)[key];
  return typeof value === 'boolean' ? value : null;
}

function readNumberField(obj: unknown, key: string): number | null {
  if (!obj || typeof obj !== 'object') return null;
  const value = (obj as Record<string, unknown>)[key];
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function supportsCssColor(value: string): boolean {
  if (typeof CSS === 'undefined' || typeof CSS.supports !== 'function') return true;
  try {
    return CSS.supports('color', value);
  } catch {
    return true;
  }
}

function safeCssColor(value: unknown, fallback = '#38bdf8'): string {
  if (typeof value !== 'string') return fallback;
  const color = value.trim();
  if (!color || color.length > 64) return fallback;
  if (/[;{}<>"'\\]|url\s*\(|expression\s*\(|@import/i.test(color)) return fallback;
  if (!supportsCssColor(color)) return fallback;
  return color;
}

function normalizeTeamColors(value: unknown): string[] {
  const raw: string[] = [];
  if (Array.isArray(value)) {
    for (const entry of value) {
      if (typeof entry === 'string' && entry.trim()) {
        raw.push(entry.trim());
      } else if (entry && typeof entry === 'object') {
        const rec = entry as Record<string, unknown>;
        const candidate = rec['hex'] ?? rec['color'] ?? rec['value'] ?? rec['css'];
        if (typeof candidate === 'string' && candidate.trim()) raw.push(candidate.trim());
      }
    }
  } else if (value && typeof value === 'object') {
    for (const entry of Object.values(value as Record<string, unknown>)) {
      if (typeof entry === 'string' && entry.trim()) raw.push(entry.trim());
    }
  }
  const unique = Array.from(new Set(raw));
  const colors = unique.map((color, index) => {
    if (supportsCssColor(color)) return color;
    return FALLBACK_COLORS[index % FALLBACK_COLORS.length] ?? '#38bdf8';
  });
  return colors.length > 0 ? colors : [...FALLBACK_COLORS];
}

function normalizeNumberOptions(value: unknown, fallback: readonly number[]): number[] {
  const numbers: number[] = [];
  for (const entry of toArray<unknown>(value)) {
    let num = Number.NaN;
    if (typeof entry === 'number') num = entry;
    else if (typeof entry === 'string') num = Number(entry);
    if (Number.isFinite(num)) numbers.push(num);
  }
  if (numbers.length === 0) return [...fallback];
  return Array.from(new Set(numbers)).sort((a, b) => a - b);
}

function readVehicleOptions(catalog: AssetCatalog): VehicleOption[] {
  const list: VehicleOption[] = [];
  const rawList = toArray<unknown>((catalog as unknown as { vehicles?: unknown } | null | undefined)?.vehicles);
  for (const raw of rawList) {
    const id = readStringField(raw, 'id');
    if (!id) continue;
    if (readBooleanField(raw, 'hidden') === true) continue;
    const displayName = readStringField(raw, 'displayName') ?? id;
    list.push({ id, displayName });
  }
  const preferred = list.findIndex((vehicle) => vehicle.id === DEFAULT_VEHICLE_ID);
  if (preferred > 0) list.unshift(...list.splice(preferred, 1));
  return list;
}

function readTrackOptions(catalog: AssetCatalog): TrackOption[] {
  const list: TrackOption[] = [];
  const rawList = toArray<unknown>((catalog as unknown as { tracks?: unknown } | null | undefined)?.tracks);
  for (const raw of rawList) {
    const id = readStringField(raw, 'id');
    if (!id) continue;
    if (readBooleanField(raw, 'hidden') === true) continue;
    const displayName = readStringField(raw, 'displayName') ?? id;
    const defaultLaps = readNumberField(raw, 'defaultLaps');
    list.push({ id, displayName, defaultLaps });
  }
  const preferred = list.findIndex((track) => track.id === DEFAULT_TRACK_ID);
  if (preferred > 0) list.unshift(...list.splice(preferred, 1));
  return list;
}

function readHatOptions(catalog: AssetCatalog): HatOption[] {
  const list: HatOption[] = [];
  const props = readRecord(catalog, 'props');
  const rawList = toArray<unknown>(props ? props['hats'] : undefined);
  for (const raw of rawList) {
    const id = readStringField(raw, 'id');
    if (!id) continue;
    const displayName = readStringField(raw, 'displayName');
    const pretty = id.replace(/^hat[_-]?/i, '').replace(/[_-]+/g, ' ').trim();
    list.push({ id, label: displayName ?? (pretty || id) });
  }
  return list;
}

function getItemMeta(id: AnyItemId | null): { label: string; icon: string } | null {
  if (!id) return null;
  if (!KNOWN_ITEM_IDS.includes(id)) return { label: getItemLabel(id, id), icon: '🎁' };
  const icon = ITEM_ICONS[id] ?? '🎁';
  return { label: getItemLabel(id, id), icon };
}

function isQualityTier(value: unknown): value is QualityTier {
  return value === 'ultra' || value === 'high' || value === 'medium' || value === 'low';
}

function isSteerMode(value: unknown): value is SteerMode {
  return value === 'buttons' || value === 'joystick';
}

function requireEl<T extends Element>(parent: ParentNode, selector: string): T {
  const el = parent.querySelector<T>(selector);
  if (!el) throw new Error(`[AppUI] missing required element: ${selector}`);
  return el;
}

function makeBadge(className: string, text: string, title?: string): HTMLSpanElement {
  const badge = document.createElement('span');
  badge.className = `badge ${className}`;
  badge.textContent = text;
  if (title) badge.title = title;
  return badge;
}

function configKey(config: RoomConfig): string {
  return [
    config.trackId,
    String(config.laps),
    config.itemsEnabled ? '1' : '0',
    String(config.fillToRacers),
    config.rubberBand ? '1' : '0',
    config.aiDifficulty,
    config.vehicleStatsEnabled ? '1' : '0',
    config.unlockAllCosmetics !== false ? '1' : '0',
    config.mode,
    (config.gpTracks ?? []).join(','),
    config.layoutVariant ?? 'normal',
    [...(config.mutators ?? [])].sort().join(','),
  ].join('|');
}

const KEYBOARD_ICON_SVG = `<svg class="pc-inline-icon" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="5" width="20" height="14" rx="3"/><path d="M6 9h.01M10 9h.01M14 9h.01M18 9h.01M6 13h.01M10 13h.01M14 13h.01M18 13h.01M8 16h8"/></svg>`;
const GAMEPAD_ICON_SVG = `<svg class="pc-inline-icon" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="7" width="20" height="11" rx="5"/><path d="M7 12.5h3M8.5 11v3M15.5 11.5h.01M17.5 13.5h.01"/></svg>`;
const BOLT_ICON_SVG = `<svg class="pc-inline-icon pc-bolt-icon" viewBox="0 0 24 24" width="15" height="15" fill="currentColor" aria-hidden="true"><path d="M13.2 2L4.5 13.4h6.1L9.8 22l9.7-12h-6.3L13.2 2z"/></svg>`;

const SHELL_HTML = `
<div id="connection-status" class="connection-status" data-state="connecting" role="status" aria-live="polite">
  <span class="conn-dot" aria-hidden="true"></span>
  <span id="connection-status-text"></span>
</div>

<div id="global-actions" class="global-actions">
  <button id="global-records-btn" class="global-settings-btn global-action-btn" type="button" data-i18n-aria="global.records" data-i18n-title="global.records">🏆</button>
  <button id="global-bgm-btn" class="global-settings-btn global-action-btn" type="button" data-i18n-aria="global.bgm" aria-pressed="true" data-i18n-title="global.bgmTitle">🎵</button>
  <button id="global-fullscreen-btn" class="global-settings-btn global-action-btn" type="button" data-i18n-aria="global.fullscreen" aria-pressed="false" data-i18n-title="global.fullscreenTitle">⛶</button>
  <button id="global-settings-btn" class="global-settings-btn global-action-btn" type="button" data-i18n-aria="global.settings" aria-expanded="false" data-i18n-title="global.settings">⚙️</button>
</div>

<section id="join-panel" class="panel join-panel" data-i18n-aria="join.aria">
  <div class="join-card glass-card">
    <div class="join-lang-row">
      <button id="join-tv-btn" type="button" class="btn btn-small btn-ghost nav-tv-btn" data-testid="join-tv-btn" data-i18n-title="nav.tvModeTitle">📺 <span data-i18n="nav.tvMode"></span></button>
      <button id="join-language-select" type="button" class="select-input" data-i18n-aria="common.language"></button>
    </div>
    <div class="brand">
      <div class="brand-badge" aria-hidden="true">🚴</div>
      <h1 class="brand-title" data-i18n="join.title"></h1>
      <p class="brand-subtitle" data-i18n="join.subtitle"></p>
    </div>

    <div class="field">
      <label class="field-label" for="nickname-input" data-i18n="join.nickname"></label>
      <div class="nickname-row">
        <input id="nickname-input" class="text-input" type="text" maxlength="24" autocomplete="off" autocapitalize="off" spellcheck="false" data-i18n-placeholder="join.nicknamePlaceholder" />
        <button id="random-name-btn" type="button" class="btn btn-ghost random-name-btn" data-i18n="join.random"></button>
      </div>
    </div>

    <div class="field">
      <span class="field-label" data-i18n="join.teamColor"></span>
      <div id="color-swatches" class="color-swatches" role="group" data-i18n-aria="join.teamColor"></div>
    </div>

    <div class="field">
      <label class="field-label" for="hat-select" data-i18n="join.hat"></label>
      <button id="hat-select" type="button" class="select-input"></button>
    </div>

    <div class="join-meta">
      <span id="device-badge" class="device-badge"></span>
      <span id="join-connection" class="conn-indicator" data-state="connecting">
        <span class="conn-dot" aria-hidden="true"></span>
        <span id="join-connection-text"></span>
      </span>
    </div>

    <button type="button" class="btn btn-primary btn-join" data-testid="join-btn" data-i18n="join.submit"></button>
    <p class="join-tip" data-i18n="join.tip"></p>
  </div>
</section>

<section id="lobby-panel" class="panel lobby-panel" data-i18n-aria="lobby.aria">
  <div class="lobby-layout">
    <aside class="lobby-side">
      <div id="lan-card" class="glass-card lan-card" hidden>
        <div class="lan-card-head">
          <h2 class="card-title" data-i18n="lan.title"></h2>
          <button id="lobby-tv-btn" type="button" class="btn btn-small btn-ghost nav-tv-btn lobby-tv-btn" data-testid="lobby-tv-btn" data-i18n-title="nav.tvModeTitle">📺 <span data-i18n="nav.tvMode"></span></button>
        </div>
        <div id="lan-qr-wrap" class="lan-qr-wrap">
          <img id="lan-qr" class="lan-qr" data-i18n-alt="lan.qrAlt" />
        </div>
        <div id="lan-url-row" class="lan-url-row">
          <code id="lan-url" class="lan-url"></code>
          <button id="copy-lan-btn" type="button" class="btn btn-small btn-ghost copy-lan-btn" data-i18n="lan.copy"></button>
        </div>
        <p id="lan-notice" class="lan-notice"></p>
        <p id="lan-candidates" class="lan-candidates" hidden></p>
      </div>

      <div class="glass-card lobby-identity-card">
        <div class="lobby-identity">
          <span id="lobby-identity-dot" class="color-dot" aria-hidden="true"></span>
          <span id="lobby-identity-name" class="lobby-identity-name"></span>
          <span id="lobby-host-badge" class="badge host-badge" hidden>👑 <span data-i18n="common.host"></span></span>
          <button id="lobby-garage-toggle" type="button" class="btn btn-small btn-ghost lobby-garage-toggle" data-i18n="lobby.garageEdit"></button>
        </div>
        <div id="lobby-garage" class="lobby-garage" hidden>
          <input id="garage-name-input" class="text-input garage-name-input" type="text" maxlength="24" autocomplete="off" />
          <div id="garage-color-swatches" class="color-swatches garage-swatches" role="group"></div>
          <div class="garage-hat-row">
            <button id="garage-hat-select" type="button" class="select-input"></button>
            <button id="garage-save-btn" type="button" class="btn btn-small btn-primary" data-i18n="lobby.garageSave"></button>
          </div>
        </div>
        <div id="lobby-connection" class="conn-indicator" data-state="connecting">
          <span class="conn-dot" aria-hidden="true"></span>
          <span id="lobby-connection-text"></span>
        </div>
      </div>
    </aside>

    <main class="lobby-main">
      <header class="lobby-header">
        <h2 class="lobby-title" data-i18n="lobby.title"></h2>
        <span id="players-count" class="players-count"></span>
      </header>

      <div class="glass-card players-card">
        <div class="card-head">
          <h3 class="card-title" data-i18n="lobby.playersListTitle"></h3>
          <span class="card-hint" data-i18n="lobby.playersListHint"></span>
        </div>
        <div id="players-list" class="players-list"></div>
      </div>

      <div class="glass-card vehicle-card">
        <div class="vehicle-row">
          <label class="field-label" for="vehicle-select" data-i18n="lobby.vehicleLabel"></label>
          <button id="vehicle-select" type="button" class="select-input"></button>
        </div>
        <div id="vehicle-stat-bars" class="vehicle-stat-bars" aria-live="polite"></div>
        <p id="vehicle-hint" class="hint-text" hidden></p>
      </div>

      <div id="host-config" class="glass-card host-config" hidden>
        <h3 class="card-title" data-i18n="lobby.hostConfigTitle"></h3>
        <div class="presets-bar">
          <span class="config-label" data-i18n="lobby.presetsTitle"></span>
          <div id="party-presets-grid" class="mutators-grid">
            ${PARTY_PRESETS.map((p) => `<button type="button" class="preset-chip" data-preset-id="${p.id}" data-i18n="preset.${p.id}"></button>`).join('')}
          </div>
        </div>
        <div class="config-grid">
          <label class="config-field" for="mode-select">
            <span class="config-label" data-i18n="lobby.mode"></span>
            <button id="mode-select" type="button" class="select-input"></button>
          </label>
          <label class="config-field" for="track-select">
            <span class="config-label" data-i18n="lobby.track"></span>
            <button id="track-select" type="button" class="select-input"></button>
          </label>
          <label class="config-field" for="variant-select">
            <span class="config-label" data-i18n="lobby.layoutVariant"></span>
            <button id="variant-select" type="button" class="select-input"></button>
          </label>
          <label class="config-field" for="laps-select">
            <span class="config-label" data-i18n="lobby.laps"></span>
            <button id="laps-select" type="button" class="select-input"></button>
          </label>
          <label class="config-field" for="fill-select">
            <span class="config-label" data-i18n="lobby.fillTarget"></span>
            <button id="fill-select" type="button" class="select-input"></button>
          </label>
          <label class="config-field" for="ai-difficulty-select">
            <span class="config-label" data-i18n="lobby.aiDifficulty"></span>
            <button id="ai-difficulty-select" type="button" class="select-input"></button>
          </label>
          <label class="config-toggle" for="items-toggle">
            <input id="items-toggle" type="checkbox" />
            <span data-i18n="lobby.itemsToggle"></span>
          </label>
          <label class="config-toggle" for="rubberband-toggle">
            <input id="rubberband-toggle" type="checkbox" />
            <span data-i18n="lobby.rubberBandToggle"></span>
          </label>
          <label class="config-toggle" for="vehicle-stats-toggle">
            <input id="vehicle-stats-toggle" type="checkbox" checked />
            <span data-i18n="lobby.vehicleStatsToggle"></span>
          </label>
          <label class="config-toggle" for="unlock-all-cosmetics-toggle">
            <input id="unlock-all-cosmetics-toggle" type="checkbox" checked />
            <span data-i18n="lobby.unlockAllCosmeticsToggle"></span>
          </label>
          <div class="mutators-field">
            <span class="config-label" data-i18n="lobby.mutatorsTitle"></span>
            <div id="mutators-grid" class="mutators-grid">
              ${MUTATOR_IDS.map((m) => `<button type="button" class="mutator-chip" data-mutator-id="${m}" data-i18n="mutator.${m}"></button>`).join('')}
            </div>
          </div>
        </div>
      </div>

      <div id="map-vote-card" class="glass-card map-vote-card" hidden>
        <div class="map-vote-head">
          <h3 class="card-title" data-i18n="vote.title"></h3>
          <span id="map-vote-timer" class="card-hint"></span>
          <button id="map-vote-start-btn" type="button" class="btn btn-small btn-ghost" data-i18n="vote.start" hidden></button>
        </div>
        <div id="map-vote-grid" class="map-vote-grid"></div>
      </div>

      <div id="config-summary" class="glass-card config-summary">
        <h3 class="card-title" data-i18n="lobby.configTitle"></h3>
        <ul id="config-summary-list" class="config-summary-list"></ul>
      </div>

      <div class="lobby-actions">
        <button id="ready-btn" type="button" class="btn btn-ready" data-testid="ready-btn"></button>
        <button id="start-race-btn" type="button" class="btn btn-primary btn-start" data-testid="start-race-btn" data-i18n="lobby.startRace"></button>
        <p id="guest-hint" class="guest-hint" data-i18n="lobby.guestHint"></p>
      </div>

      <div class="lobby-controls-hint" data-i18n-aria="hint.lobbyAria">
        <span class="lobby-hint-title">${KEYBOARD_ICON_SVG}<span data-i18n="hint.keyboardTitle"></span></span>
        <span class="pc-hint-item"><span class="kbd-pair"><kbd>A</kbd><kbd>D</kbd></span><span data-i18n="hint.steer"></span></span>
        <span class="pc-hint-sep" aria-hidden="true"></span>
        <span class="pc-hint-item"><span class="kbd-pair"><kbd>W</kbd><kbd>S</kbd></span><span data-i18n="hint.gasBrake"></span></span>
        <span class="pc-hint-sep" aria-hidden="true"></span>
        <span class="pc-hint-item is-accent-boost"><kbd>Shift</kbd><span data-i18n="hint.boostStart"></span></span>
        <span class="pc-hint-sep" aria-hidden="true"></span>
        <span class="pc-hint-item"><kbd>Space</kbd><span data-i18n="hint.hop"></span></span>
        <span class="pc-hint-sep" aria-hidden="true"></span>
        <span class="pc-hint-item is-accent-item"><span class="kbd-pair"><kbd>1</kbd><kbd>2</kbd></span><span data-i18n="hint.item"></span></span>
        <span class="pc-hint-sep" aria-hidden="true"></span>
        <span class="pc-hint-item"><kbd>C</kbd><span data-i18n="hint.rear"></span></span>
        <span class="pc-hint-sep" aria-hidden="true"></span>
        <span class="pc-hint-item"><kbd>T</kbd><span data-i18n="hint.cruise"></span></span>
        <span class="pc-hint-sep" aria-hidden="true"></span>
        <span class="pc-hint-item"><kbd>F</kbd><span data-i18n="hint.fullscreen"></span></span>
        <span class="pc-hint-sep" aria-hidden="true"></span>
        <span class="pc-hint-item"><kbd>M</kbd><span data-i18n="hint.music"></span></span>
      </div>
    </main>
  </div>
</section>

<section id="race-hud" class="race-hud" data-i18n-aria="hud.aria">
  <div class="hud-top">
    <div class="hud-top-left">
      <div class="hud-chip hud-rank-chip">
        <span class="hud-label" data-i18n="hud.rank"></span>
        <strong id="hud-rank" class="hud-value">– / –</strong>
      </div>
      <div class="hud-chip hud-lap-chip">
        <span class="hud-label" data-i18n="hud.lap"></span>
        <strong id="hud-lap" class="hud-value">1 / 1</strong>
      </div>
      <div class="hud-chip hud-speed-chip">
        <span class="hud-label" data-i18n="hud.speed"></span>
        <strong id="hud-speed" class="hud-value">0 km/h</strong>
      </div>
    </div>

    <div class="hud-top-center">
      <div id="hud-boost" class="hud-boost" role="progressbar" data-i18n-aria="hud.boostAria" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0">
        <div id="hud-boost-fill" class="hud-boost-fill"></div>
        <span class="hud-boost-icon" aria-hidden="true">⚡</span>
        <kbd class="hud-kbd hud-kbd-boost" aria-hidden="true">Shift</kbd>
        <span id="hud-boost-text" class="hud-boost-text">0</span>
      </div>
      <div id="hud-status" class="hud-status" hidden></div>
      <div id="hud-crown" class="hud-crown-badge" hidden></div>
    </div>

    <div class="hud-top-right">
      <div class="hud-items-group">
        <div id="hud-item" class="hud-chip hud-item-chip is-empty" data-item-id="" data-item-slot="0">
          <span id="hud-item-icon" class="hud-item-icon" aria-hidden="true">🎁</span>
          <span id="hud-item-label" class="hud-item-label"></span>
          <kbd class="hud-kbd hud-kbd-item" aria-hidden="true">1</kbd>
        </div>
        <div id="hud-item-2" class="hud-chip hud-item-chip is-empty" data-item-id="" data-item-slot="1">
          <span id="hud-item-2-icon" class="hud-item-icon" aria-hidden="true">🎁</span>
          <span id="hud-item-2-label" class="hud-item-label"></span>
          <kbd class="hud-kbd hud-kbd-item" aria-hidden="true">2</kbd>
        </div>
      </div>
      <div id="hud-timer" class="hud-timer" data-i18n-aria="hud.timerAria">00:00.00</div>
      <div id="hud-perf" class="hud-perf">0 FPS · 0 DC</div>
      <div class="hud-emote-wrap">
        <button id="hud-emote-btn" type="button" class="hud-icon-btn hud-emote-btn" data-i18n-aria="hud.emoteAria" data-i18n-title="hud.emoteAria">🔔</button>
        <div id="hud-emote-popover" class="hud-emote-popover" hidden>
          ${EMOTE_IDS.map((id) => `<button type="button" class="hud-emote-pick" data-emote-id="${id}" aria-label="${id}">${EMOTE_ICONS[id]}</button>`).join('')}
        </div>
      </div>
      <button id="bgm-btn" type="button" class="hud-icon-btn" data-i18n-aria="global.bgm" aria-pressed="true" data-i18n-title="global.bgmTitle">🎵</button>
      <button id="fullscreen-btn" type="button" class="hud-icon-btn" data-i18n-aria="global.fullscreen" aria-pressed="false" data-i18n-title="global.fullscreenTitle">⛶</button>
      <button id="settings-btn" type="button" class="hud-icon-btn" data-i18n-aria="global.settings" data-i18n-title="global.settings" aria-expanded="false">⚙️</button>
    </div>
  </div>
  <canvas id="hud-minimap" class="hud-minimap" width="240" height="240" data-i18n-aria="hud.minimapAria"></canvas>
  <div id="hud-rank-delta" class="hud-rank-delta" aria-live="polite"></div>
  <div id="pc-controls-hint" class="pc-controls-hint" data-i18n-aria="hint.hudAria">
    <div class="pc-hud-left">
      <span class="pc-hint-item"><span class="kbd-pair"><kbd>A</kbd><kbd>D</kbd></span><span class="pc-hint-or">/</span><span class="kbd-pair"><kbd>←</kbd><kbd>→</kbd></span><span data-i18n="hint.steer"></span></span>
      <span class="pc-hint-sep" aria-hidden="true"></span>
      <span class="pc-hint-item"><span class="kbd-pair"><kbd>W</kbd><kbd>S</kbd></span><span data-i18n="hint.gasBrake"></span></span>
      <span class="pc-hint-sep" aria-hidden="true"></span>
      <span class="pc-hint-item"><kbd>Space</kbd><span data-i18n="hint.hop"></span></span>
      <span class="pc-hint-sep" aria-hidden="true"></span>
      <span class="pc-hint-item"><kbd>C</kbd><span data-i18n="hint.rear"></span></span>
      <span class="pc-hint-sep" aria-hidden="true"></span>
      <span id="pc-hint-cruise" class="pc-hint-item pc-hint-cruise"><kbd>T</kbd><span id="pc-hint-cruise-label"></span></span>
    </div>
    <div class="pc-hud-right">
      <div id="pc-hint-item" class="pc-action-card pc-action-use">
        <span id="pc-hint-item-icon" class="pc-action-icon" aria-hidden="true">🎁</span>
        <span class="pc-action-text" data-i18n="hint.item"></span>
        <kbd>1</kbd>
      </div>
      <div id="pc-hint-item-2" class="pc-action-card pc-action-use">
        <span id="pc-hint-item-2-icon" class="pc-action-icon" aria-hidden="true">🎁</span>
        <span class="pc-action-text" data-i18n="hint.item"></span>
        <kbd>2</kbd>
      </div>
      <div id="pc-hint-boost" class="pc-action-card pc-action-boost">
        <span class="pc-action-icon" aria-hidden="true">${BOLT_ICON_SVG}</span>
        <span id="pc-hint-boost-label" class="pc-action-text"></span>
        <kbd>Shift</kbd>
      </div>
    </div>
  </div>
</section>

<div id="countdown-overlay" class="countdown-overlay" aria-live="assertive" hidden>
  <div id="countdown-number" class="countdown-number"></div>
  <button id="cancel-countdown-btn" type="button" class="btn btn-small btn-ghost cancel-countdown-btn" data-i18n="countdown.cancel" hidden></button>
</div>

<div id="toast-banner" class="toast-banner" role="status" aria-live="polite"></div>
<div id="hd-progress-banner" class="hd-progress-banner" role="status" aria-live="polite" hidden>
  <div class="hd-progress-text"></div>
  <div class="hd-progress-track" aria-hidden="true">
    <div class="hd-progress-fill"></div>
  </div>
</div>

<div id="spectator-banner" class="spectator-banner">
  <span class="spectator-text" data-i18n="spectator.banner"></span>
  <button type="button" id="spectator-cheer-btn" class="btn btn-small btn-ghost spectator-btn" data-i18n="spectator.cheer"></button>
  <button type="button" class="btn btn-small btn-primary spectator-btn" data-testid="cycle-spectator-btn" data-i18n="spectator.switch"></button>
</div>

<div id="highlight-banner" class="highlight-banner" hidden>
  <span class="highlight-pill">🎬 <span data-i18n="highlight.title"></span></span>
  <span id="highlight-caption" class="highlight-caption"></span>
  <button id="highlight-skip-btn" type="button" class="btn btn-small btn-ghost" data-i18n="highlight.skip"></button>
</div>

<section id="results-panel" class="panel results-panel" data-i18n-aria="results.aria">
  <div class="results-card glass-card">
    <header class="results-header">
      <h2 class="results-title" data-i18n="results.title"></h2>
      <span id="results-subtitle" class="results-subtitle"></span>
    </header>

    <div id="results-cup-section" class="results-cup-section" hidden>
      <h3 class="card-title" data-i18n="results.cupTitle"></h3>
      <ol id="cup-standings-list" class="cup-standings-list"></ol>
    </div>

    <div class="results-body">
      <div class="results-rankings">
        <h3 class="card-title" data-i18n="results.rankingsTitle"></h3>
        <ol id="rankings-list" class="rankings-list"></ol>
      </div>
      <div class="results-awards">
        <h3 class="card-title" data-i18n="results.awardsTitle"></h3>
        <div id="awards-list" class="awards-list"></div>
      </div>
    </div>

    <footer class="results-actions">
      <button id="rematch-btn" type="button" class="btn btn-primary" data-testid="rematch-btn" data-i18n="results.rematch"></button>
      <button id="return-lobby-btn" type="button" class="btn btn-ghost" data-testid="return-lobby-btn" data-i18n="results.returnLobby"></button>
      <p id="results-guest-hint" class="guest-hint" data-i18n="results.guestHint"></p>
      <p id="results-spectator-hint" class="guest-hint spectator-hint" data-i18n="results.spectatorHint"></p>
    </footer>
  </div>
</section>

<div id="settings-backdrop" class="settings-backdrop" hidden></div>
<aside id="settings-drawer" class="settings-drawer" data-i18n-aria="settings.aria" hidden>
  <div class="settings-header">
    <h3 class="settings-title" data-i18n="settings.title"></h3>
    <button id="settings-close-btn" type="button" class="icon-btn" data-i18n-aria="common.close" data-i18n-title="common.close">×</button>
  </div>
  <div class="settings-body">
    <label class="setting-row" for="settings-language-select">
      <span class="setting-label" data-i18n="common.language"></span>
      <button id="settings-language-select" type="button" class="select-input"></button>
    </label>
    <label class="setting-row" for="quality-select">
      <span class="setting-label" data-i18n="settings.quality"></span>
      <button id="quality-select" type="button" class="select-input"></button>
    </label>
    <div id="hd-cache-row" class="setting-row" hidden>
      <span id="hd-cache-label" class="setting-label"></span>
      <button id="hd-cache-clear-btn" type="button" class="btn btn-small btn-ghost settings-fs-btn"></button>
    </div>
    <label class="setting-row" for="autocruise-toggle">
      <span class="setting-label" data-i18n="settings.autoCruise"></span>
      <input id="autocruise-toggle" type="checkbox" class="toggle-input" />
    </label>
    <label class="setting-row" for="steer-mode-select">
      <span class="setting-label" data-i18n="settings.steerMode"></span>
      <button id="steer-mode-select" type="button" class="select-input"></button>
    </label>
    <label class="setting-row" for="sound-toggle">
      <span class="setting-label" data-i18n="settings.sound"></span>
      <input id="sound-toggle" type="checkbox" class="toggle-input" checked />
    </label>
    <label class="setting-row" for="volume-slider">
      <span class="setting-label" data-i18n="settings.masterVolume"></span>
      <input id="volume-slider" type="range" class="range-input" min="0" max="100" step="5" value="70" />
    </label>
    <label class="setting-row" for="bgm-toggle">
      <span class="setting-label" data-i18n="settings.bgm"></span>
      <input id="bgm-toggle" type="checkbox" class="toggle-input" checked />
    </label>
    <label class="setting-row" for="bgm-volume-slider">
      <span class="setting-label" data-i18n="settings.bgmVolume"></span>
      <input id="bgm-volume-slider" type="range" class="range-input" min="0" max="100" step="5" value="42" />
    </label>
    <label class="setting-row" for="bgm-mode-select">
      <span class="setting-label" data-i18n="settings.bgmTrack"></span>
      <button id="bgm-mode-select" type="button" class="select-input"></button>
    </label>
    <div class="setting-row">
      <span class="setting-label" data-i18n="settings.fullscreen"></span>
      <button id="settings-fullscreen-btn" type="button" class="btn btn-small btn-ghost settings-fs-btn"></button>
    </div>
    <div class="pc-keymap-section" data-i18n-aria="settings.keymapAria">
      <div class="pc-keymap-title">${KEYBOARD_ICON_SVG}<span data-i18n="settings.keymapTitle"></span></div>
      <dl class="pc-keymap-grid">
        <dt data-i18n="settings.keySteer"></dt><dd><span class="kbd-pair"><kbd>A</kbd><kbd>D</kbd></span><span class="pc-hint-or" data-i18n="hint.or"></span><span class="kbd-pair"><kbd>←</kbd><kbd>→</kbd></span></dd>
        <dt data-i18n="settings.keyGasBrake"></dt><dd><span class="kbd-pair"><kbd>W</kbd><kbd>S</kbd></span><span class="pc-hint-or" data-i18n="hint.or"></span><span class="kbd-pair"><kbd>↑</kbd><kbd>↓</kbd></span></dd>
        <dt data-i18n="settings.keyBoost"></dt><dd class="is-accent-boost"><kbd>Shift</kbd><kbd>J</kbd><kbd>K</kbd></dd>
        <dt data-i18n="settings.keyHop"></dt><dd><kbd>Space</kbd><kbd>X</kbd><kbd>Z</kbd></dd>
        <dt data-i18n="settings.keyItem"></dt><dd class="is-accent-item"><kbd>1</kbd><kbd>2</kbd><kbd>E</kbd></dd>
        <dt data-i18n="settings.keyRear"></dt><dd><kbd>C</kbd><kbd>B</kbd></dd>
        <dt data-i18n="settings.keyCruise"></dt><dd><kbd>T</kbd></dd>
        <dt data-i18n="settings.keyFullBgm"></dt><dd><kbd>F</kbd><kbd>M</kbd></dd>
      </dl>
      <p class="pc-keymap-note"><span data-i18n="settings.keymapNotePrefix"></span> <kbd>Shift</kbd> <span data-i18n="settings.keymapNoteMid"></span></p>
      <div class="pc-gamepad-strip">
        <span class="pc-gamepad-label">${GAMEPAD_ICON_SVG}<span data-i18n="settings.gamepadLabel"></span></span>
        <span class="pc-gp-pill" data-i18n="settings.gpSteer"></span>
        <span class="pc-gp-pill" data-i18n="settings.gpBoost"></span>
        <span class="pc-gp-pill" data-i18n="settings.gpItem"></span>
        <span class="pc-gp-pill" data-i18n="settings.gpBrake"></span>
      </div>
    </div>
    <p class="settings-tip" data-i18n="settings.tip"></p>
  </div>
</aside>

<div id="mobile-controls" class="mobile-controls" data-steer-mode="buttons" data-i18n-aria="touch.aria">
  <div class="touch-cluster touch-cluster-left">
    <div class="touch-steer-buttons">
      <button type="button" class="touch-btn steer-btn" data-touch-action="steer-left" data-i18n-aria="touch.left">◀</button>
      <button type="button" class="touch-btn steer-btn" data-touch-action="steer-right" data-i18n-aria="touch.right">▶</button>
    </div>
    <div class="touch-joystick" data-touch-joystick="true" data-i18n-aria="touch.joystick">
      <div id="touch-stick-knob" class="touch-stick-knob"></div>
    </div>
  </div>
  <div class="touch-cluster touch-cluster-right">
    <button type="button" class="touch-btn brake-btn" data-touch-action="brake" data-i18n="touch.brake"></button>
    <button type="button" class="touch-btn hop-btn" data-touch-action="hop" data-i18n="touch.hop"></button>
    <button type="button" class="touch-btn item-btn" data-touch-action="item" data-i18n="touch.item"></button>
    <button type="button" class="touch-btn boost-btn" data-touch-action="boost" data-i18n="touch.boost"></button>
  </div>
</div>
`;

/* -------------------------------------------------------------------------- */
/* AppUI                                                                      */
/* -------------------------------------------------------------------------- */

export class AppUI {
  private readonly root: HTMLElement;
  private readonly handlers: AppUIHandlers;
  private readonly device: 'pc' | 'mobile';
  private readonly isMobile: boolean;

  private readonly vehicles: VehicleOption[];
  private readonly tracks: TrackOption[];
  private readonly hats: HatOption[];
  private readonly colors: string[];
  private readonly lapsOptions: number[];
  private readonly fillOptions: number[];

  private identity: PlayerIdentity | null = null;
  private room: RoomState | null = null;
  private localPlayerId: string | null = null;
  private role: PlayerRole = 'racer';
  private phase: RoomPhase = 'lobby';
  private lanInfo: UiLanInfo | null = null;
  private connectionState: ConnectionState = 'connecting';

  private settings: UiSettings;
  private selectedColor: string;
  private selectedHatId = '';

  private resultsData: RaceResult | null = null;
  private resultsShown = false;

  private countdownInfo: { startAtServerTime: number; countdownMs: number } | null = null;
  private countdownTimer: number | null = null;
  private countdownVisible = false;
  private lastCountdownKey: CountdownKey | null = null;

  private clockAnchor: ClockAnchor | null = null;
  private lastSnapshot: LocalSnapshot | null = null;
  private hudCache: HudCache = {
    rank: '',
    lap: '',
    speed: '',
    boostPct: -1,
    boostReady: false,
    boostBoosting: false,
    itemId: '__unset__',
    itemRolling: false,
    itemRollPct: -1,
    item2Id: '__unset__',
    item2Rolling: false,
    item2RollPct: -1,
    perf: '',
    rankDelta: '',
    status: '',
    posture: '',
    boosting: null,
  };

  private lastRank: number | null = null;
  private rankDeltaTimer: number | null = null;
  private effectTimer: number | null = null;

  private toastQueue: ToastItem[] = [];
  private toastActive: ToastItem | null = null;
  private toastHideTimer: number | null = null;
  private toastNextTimer: number | null = null;
  private copyFeedbackTimer: number | null = null;
  private hdProgressVisible = false;
  private lastHdProgressAt = 0;
  private lastHdCompletedCount = -1;

  private settingsOpen = false;
  private pendingReady: boolean | null = null;
  private pendingConfig: RoomConfig | null = null;
  private isTouch = false;
  private disposed = false;

  private wechatBanner: HTMLElement | null = null;
  private wechatCreated = false;
  private wechatInRoot = false;
  private wechatOriginalHtml: string | null = null;
  private wechatOriginalClass: string | null = null;
  private wechatOriginalHidden: boolean | 'until-found' | null = null;
  private wechatOriginalDisplay: string | null = null;

  // DOM refs (built in buildDom)
  private connectionStatusEl!: HTMLElement;
  private connectionStatusText!: HTMLElement;

  private joinTvBtn!: HTMLButtonElement;
  private joinLanguageSelect!: CustomSelect;
  private joinPanel!: HTMLElement;
  private nicknameInput!: HTMLInputElement;
  private randomNameBtn!: HTMLButtonElement;
  private colorSwatchesEl!: HTMLElement;
  private hatSelect!: CustomSelect;
  private deviceBadge!: HTMLElement;
  private joinConnEl!: HTMLElement;
  private joinConnText!: HTMLElement;
  private joinBtn!: HTMLButtonElement;

  private lobbyPanel!: HTMLElement;
  private lanCard!: HTMLElement;
  private lanQrWrap!: HTMLElement;
  private lanQr!: HTMLImageElement;
  private lanUrlRow!: HTMLElement;
  private lanUrl!: HTMLElement;
  private copyLanBtn!: HTMLButtonElement;
  private lanNotice!: HTMLElement;
  private lanCandidates!: HTMLElement;
  private lobbyIdentityDot!: HTMLElement;
  private lobbyIdentityName!: HTMLElement;
  private lobbyHostBadge!: HTMLElement;
  private lobbyGarageToggle!: HTMLButtonElement;
  private lobbyGarage!: HTMLElement;
  private garageNameInput!: HTMLInputElement;
  private garageColorSwatches!: HTMLElement;
  private garageHatSelect!: CustomSelect;
  private garageSaveBtn!: HTMLButtonElement;
  private garageColor = '#E63946';
  private lobbyConnEl!: HTMLElement;
  private lobbyConnText!: HTMLElement;
  private playersCountEl!: HTMLElement;
  private lobbyTvBtn!: HTMLButtonElement;
  private playersList!: HTMLElement;
  private vehicleSelect!: CustomSelect;
  private vehicleStatBars!: HTMLElement;
  private vehicleHint!: HTMLElement;
  private hostConfigEl!: HTMLElement;
  private modeSelect!: CustomSelect;
  private trackSelect!: CustomSelect;
  private variantSelect!: CustomSelect;
  private mutatorsGrid!: HTMLElement;
  private mapVoteCard!: HTMLElement;
  private mapVoteGrid!: HTMLElement;
  private mapVoteTimerEl!: HTMLElement;
  private mapVoteStartBtn!: HTMLButtonElement;
  private mapVoteTickId: ReturnType<typeof setInterval> | null = null;
  private crownHudBadge: HTMLElement | null = null;
  private highlightBanner: HTMLElement | null = null;
  private highlightTimer: ReturnType<typeof setTimeout> | null = null;
  private selectedMutators = new Set<MutatorId>();
  private lapsSelect!: CustomSelect;
  private fillSelect!: CustomSelect;
  private aiDifficultySelect!: CustomSelect;
  private itemsToggle!: HTMLInputElement;
  private rubberbandToggle!: HTMLInputElement;
  private vehicleStatsToggle!: HTMLInputElement;
  private unlockAllCosmeticsToggle!: HTMLInputElement;
  private careerProgress: CareerProgress = { matchesPlayed: 0, wins: 0, cupsWon: 0 };
  private careerProgressLoadedFor: string | null = null;
  private lastUnlockAllFlag = true;
  private configSummaryEl!: HTMLElement;
  private configSummaryList!: HTMLElement;
  private readyBtn!: HTMLButtonElement;
  private startRaceBtn!: HTMLButtonElement;
  private guestHint!: HTMLElement;

  private raceHud!: HTMLElement;
  private hudRank!: HTMLElement;
  private hudLap!: HTMLElement;
  private hudSpeed!: HTMLElement;
  private hudTimer!: HTMLElement;
  private hudEmoteBtn!: HTMLButtonElement;
  private hudEmotePopover!: HTMLElement;
  private hudBoost!: HTMLElement;
  private hudBoostFill!: HTMLElement;
  private hudBoostText!: HTMLElement;
  private hudItem!: HTMLElement;
  private hudItemIcon!: HTMLElement;
  private hudItemLabel!: HTMLElement;
  private hudItem2!: HTMLElement;
  private hudItem2Icon!: HTMLElement;
  private hudItem2Label!: HTMLElement;
  private hudPerf!: HTMLElement;
  private hudStatus!: HTMLElement;
  private hudRankDelta!: HTMLElement;
  private hudMinimap!: HTMLCanvasElement;
  private miniMap!: MiniMap;
  private pcHintBoost!: HTMLElement;
  private pcHintBoostLabel!: HTMLElement;
  private pcHintItem!: HTMLElement;
  private pcHintItemIcon!: HTMLElement;
  private pcHintItem2!: HTMLElement;
  private pcHintItem2Icon!: HTMLElement;
  private pcHintCruise!: HTMLElement;
  private pcHintCruiseLabel!: HTMLElement;
  private settingsBtn!: HTMLButtonElement;
  private globalSettingsBtn!: HTMLButtonElement;
  private globalRecordsBtn!: HTMLButtonElement;
  private bgmBtn!: HTMLButtonElement;
  private globalBgmBtn!: HTMLButtonElement;
  private fullscreenBtn!: HTMLButtonElement;
  private globalFullscreenBtn!: HTMLButtonElement;
  private settingsFullscreenBtn!: HTMLButtonElement;
  private settingsLanguageSelect!: CustomSelect;
  private recordsModal!: RecordsModal;
  private cancelCountdownBtn!: HTMLButtonElement;
  private spectatorCheerBtn!: HTMLButtonElement;
  private resultsCupSection!: HTMLElement;
  private cupStandingsList!: HTMLElement;
  private removeFullscreenListener: (() => void) | null = null;
  private removeLocaleListener: (() => void) | null = null;
  private joinPending = false;
  private joinPendingTimer: number | null = null;

  private countdownOverlay!: HTMLElement;
  private countdownNumber!: HTMLElement;
  private toastBanner!: HTMLElement;
  private hdProgressBanner!: HTMLElement;
  private hdProgressText!: HTMLElement;
  private hdProgressFill!: HTMLElement;
  private spectatorBanner!: HTMLElement;
  private cycleSpectatorBtn!: HTMLButtonElement;

  private settingsBackdrop!: HTMLElement;
  private settingsDrawer!: HTMLElement;
  private settingsCloseBtn!: HTMLButtonElement;
  private qualitySelect!: CustomSelect;
  private hdAssetsAvailable = false;
  private hdCacheRow!: HTMLElement;
  private hdCacheLabel!: HTMLElement;
  private hdCacheClearBtn!: HTMLButtonElement;
  private hdCacheBytes = 0;
  private hdCacheClearing = false;
  private autocruiseToggle!: HTMLInputElement;
  private steerModeSelect!: CustomSelect;
  private soundToggle!: HTMLInputElement;
  private volumeSlider!: HTMLInputElement;
  private bgmToggle!: HTMLInputElement;
  private bgmVolumeSlider!: HTMLInputElement;
  private bgmModeSelect!: CustomSelect;
  private readonly customSelects: CustomSelect[] = [];

  private resultsPanel!: HTMLElement;
  private resultsSubtitle!: HTMLElement;
  private rankingsList!: HTMLElement;
  private awardsList!: HTMLElement;
  private rematchBtn!: HTMLButtonElement;
  private returnLobbyBtn!: HTMLButtonElement;
  private resultsGuestHint!: HTMLElement;
  private resultsSpectatorHint!: HTMLElement;

  private mobileControls!: HTMLElement;
  private touchStickKnob!: HTMLElement;
  private touchBoostBtn!: HTMLElement;
  private touchItemBtn!: HTMLElement;

  constructor(options: AppUIOptions) {
    this.root = options.root;
    this.handlers = options.handlers;
    this.device = options.device ?? (options.isMobile ? 'mobile' : 'pc');
    this.isMobile = options.isMobile ?? this.device === 'mobile';

    this.vehicles = readVehicleOptions(options.catalog);
    this.tracks = readTrackOptions(options.catalog);
    this.hats = readHatOptions(options.catalog);
    this.colors = normalizeTeamColors(TEAM_COLORS as unknown);
    this.lapsOptions = normalizeNumberOptions(ALLOWED_LAPS as unknown, [1, 2, 3]);
    this.fillOptions = normalizeNumberOptions(FILL_TO_RACERS_OPTIONS as unknown, [0, 4, 6, 8]);
    if (!this.fillOptions.includes(0)) {
      this.fillOptions.unshift(0);
      this.fillOptions.sort((a, b) => a - b);
    }

    const defaultQuality: QualityTier = this.isMobile ? 'medium' : 'high';
    this.settings = {
      quality: defaultQuality,
      autoCruise: true,
      mobileSteerMode: 'buttons',
      soundEnabled: true,
      masterVolume: 0.7,
      bgmEnabled: true,
      bgmVolume: 0.42,
      bgmTrackMode: 'auto',
    };

    const wantedColor = (options.defaultColor ?? '').trim();
    const matchedColor = this.colors.find((c) => c.toLowerCase() === wantedColor.toLowerCase());
    this.selectedColor = matchedColor ?? this.colors[0] ?? '#38bdf8';

    const wantedHat = (options.defaultHatId ?? '').trim();
    this.selectedHatId = wantedHat && this.hats.some((hat) => hat.id === wantedHat) ? wantedHat : '';

    if (options.lanInfo) this.lanInfo = options.lanInfo;

    this.buildDom();
    this.applyTranslations();
    this.populateStaticOptions();
    this.nicknameInput.maxLength = 24;
    this.nicknameInput.value = (options.defaultName ?? '').slice(0, 24);
    this.hatSelect.value = this.selectedHatId;
    this.renderColorSwatches();
    this.renderGarageColorSwatches();
    this.syncDeviceBadge();

    this.initListeners();
    this.refreshTouchMode();
    this.syncSettingsUi();
    this.setConnectionState('connecting');
    this.updateRootState();
    this.renderLobby();
    this.renderResults();
    this.clearHud();

    window.addEventListener('resize', this.onWindowResize, { passive: true });
    window.addEventListener('orientationchange', this.onWindowOrientationChange, { passive: true });
    document.addEventListener('keydown', this.onDocumentKeyDown);
    this.removeFullscreenListener = onFullscreenChange(() => this.syncFullscreenUi());
    this.removeLocaleListener = onLocaleChange(() => this.handleLocaleChanged());
    this.syncFullscreenUi();
  }

  /* ---------------------------------------------------------------------- */
  /* Public API                                                             */
  /* ---------------------------------------------------------------------- */

  setLanInfo(info: UiLanInfo): void {
    if (this.disposed) return;
    this.lanInfo = info;
    this.renderLanInfo();
  }

  setConnectionState(state: 'connecting' | 'connected' | 'disconnected' | 'reconnecting', detail?: string): void {
    if (this.disposed) return;
    this.connectionState = state;
    const base = t(CONNECTION_KEYS[state] ?? 'conn.connecting');
    const trimmed = (detail ?? '').trim();
    const text = trimmed ? `${base} · ${trimmed}` : base;
    this.root.dataset.connection = state;
    this.connectionStatusEl.dataset.state = state;
    this.connectionStatusText.textContent = text;
    this.joinConnEl.dataset.state = state;
    this.joinConnText.textContent = text;
    this.lobbyConnEl.dataset.state = state;
    this.lobbyConnText.textContent = text;
  }

  setIdentity(
    player: { id: string; name: string; color: string; isHost: boolean; role: PlayerRole } | null,
  ): void {
    if (this.disposed) return;
    this.clearJoinPending();
    if (player) {
      this.identity = { ...player };
      this.localPlayerId = player.id;
      this.role = player.role;
    } else {
      this.identity = null;
      this.localPlayerId = null;
      this.role = 'racer';
      this.pendingReady = null;
      this.resultsShown = false;
      this.resultsData = null;
      this.setSettingsOpen(false);
    }
    this.updateRootState();
    this.renderLobby();
    this.renderResults();
  }

  setRoom(room: RoomState, localPlayerId: string | null): void {
    if (this.disposed) return;
    const previousConfigKey = this.room ? configKey(this.room.config) : '';
    this.room = room;
    this.localPlayerId = localPlayerId;

    const incomingConfigKey = configKey(room.config);
    if (this.pendingConfig) {
      const pendingKey = configKey(this.pendingConfig);
      if (incomingConfigKey === pendingKey || incomingConfigKey !== previousConfigKey) {
        this.pendingConfig = null;
      }
    }

    const localPlayer = this.getLocalPlayer();
    if (localPlayer) {
      this.role = localPlayer.role;
      if (this.identity) {
        if (
          this.identity.name !== localPlayer.name ||
          this.identity.color !== localPlayer.color ||
          this.identity.isHost !== localPlayer.isHost ||
          this.identity.role !== localPlayer.role
        ) {
          this.identity = {
            ...this.identity,
            name: localPlayer.name,
            color: localPlayer.color,
            isHost: localPlayer.isHost,
            role: localPlayer.role,
          };
        }
      }
    }

    if (this.shouldAdoptRoomPhase(this.phase, room.phase)) {
      this.applyPhase(room.phase);
    }
    this.pendingReady = null;

    this.updateRootState();
    this.renderLobby();
    this.renderResults();
    if (this.lastSnapshot && this.phase !== 'lobby') {
      this.updateSnapshotHud(this.lastSnapshot, this.clockAnchor?.serverNow ?? 0);
    } else {
      this.updateLapPlaceholder();
    }
  }

  setPhase(phase: RoomPhase): void {
    if (this.disposed) return;
    this.applyPhase(phase);
    this.updateRootState();
    this.renderLobby();
    this.renderResults();
    if (this.phase === 'lobby') this.updateLapPlaceholder();
  }

  setRole(role: PlayerRole, localPlayerId?: string | null): void {
    if (this.disposed) return;
    this.role = role;
    if (localPlayerId !== undefined) this.localPlayerId = localPlayerId;
    if (this.identity && this.identity.role !== role) {
      this.identity = { ...this.identity, role };
    }
    this.updateRootState();
    this.renderLobby();
    this.renderResults();
  }

  setCountdown(info: { startAtServerTime: number; countdownMs: number } | null): void {
    if (this.disposed) return;
    if (!info) {
      if (this.countdownInfo && this.clockAnchor) {
        const remaining = this.countdownInfo.startAtServerTime - this.estimateServerNow();
        if (remaining >= -700 && remaining <= 0) {
          // Let "GO!" finish its short window even if the caller clears countdown right at race start.
          this.updateCountdown(this.estimateServerNow());
          return;
        }
      }
      this.countdownInfo = null;
      this.stopCountdownTicker();
      this.hideCountdown();
      return;
    }
    this.countdownInfo = {
      startAtServerTime: info.startAtServerTime,
      countdownMs: info.countdownMs,
    };
    this.lastCountdownKey = null;
    this.startCountdownTicker();
    if (this.clockAnchor) {
      this.updateCountdown(this.estimateServerNow());
    } else {
      const totalMs = Number.isFinite(info.countdownMs) && info.countdownMs > 0 ? info.countdownMs : 3000;
      const digit = Math.min(3, Math.max(1, Math.ceil(totalMs / 1000)));
      this.showCountdownKey(String(digit) as CountdownKey);
    }
  }

  setResults(result: { rankings: RaceResultRow[]; awards: PartyAward[]; cup?: CupState } | null): void {
    if (this.disposed) return;
    this.resultsData = result
      ? {
          rankings: [...result.rankings],
          awards: [...result.awards],
          ...(result.cup ? { cup: result.cup } : {}),
        }
      : null;
    this.resultsShown = result !== null;
    this.updateRootState();
    this.renderResults();
  }

  showToast(message: string, kind: 'info' | 'success' | 'warn' = 'info'): void {
    if (this.disposed) return;
    const text = String(message ?? '').trim();
    if (!text) return;
    const toastKind: ToastKind = kind === 'success' || kind === 'warn' ? kind : 'info';
    if (this.toastQueue.length >= 4) this.toastQueue.shift();
    this.toastQueue.push({ message: text, kind: toastKind });
    if (this.toastActive === null) this.displayNextToast();
  }

  updateHud(info: HudFrameInfo): void {
    if (this.disposed) return;
    this.clockAnchor = { serverNow: info.serverNow, perfNow: performance.now() };

    const fpsRaw = Number.isFinite(info.fps) ? info.fps : 0;
    const dcRaw = Number.isFinite(info.drawCalls) ? info.drawCalls : 0;
    const perfText = `${Math.round(fpsRaw)} FPS · ${Math.round(dcRaw)} DC`;
    if (perfText !== this.hudCache.perf) {
      this.hudCache.perf = perfText;
      this.hudPerf.textContent = perfText;
    }

    const snapshot = info.localSnapshot ?? null;
    this.lastSnapshot = snapshot;
    if (snapshot) this.updateSnapshotHud(snapshot, info.serverNow);

    if (info.trackId) this.miniMap.setTrack(info.trackId);
    if (info.racers) this.miniMap.setRacers(info.racers);
    this.miniMap.render();

    this.updateCountdown(info.serverNow);
  }

  /** Trigger a brief full-screen CSS feedback pulse (hit / shield / draft / finish). */
  flashEffect(kind: 'hit' | 'shield' | 'draft' | 'finish'): void {
    if (this.disposed) return;
    const root = this.root;
    root.classList.remove('fx-hit', 'fx-shield', 'fx-draft', 'fx-finish');
    // Force reflow so repeated triggers restart the animation.
    void root.offsetWidth;
    root.classList.add(`fx-${kind}`);
    if (this.effectTimer !== null) window.clearTimeout(this.effectTimer);
    this.effectTimer = window.setTimeout(() => {
      this.effectTimer = null;
      if (this.disposed) return;
      root.classList.remove('fx-hit', 'fx-shield', 'fx-draft', 'fx-finish');
    }, 420);
  }

  clearHud(): void {
    if (this.disposed) return;
    this.lastSnapshot = null;
    this.clockAnchor = null;

    this.hudCache.rank = '';
    this.hudRank.textContent = '– / –';

    const laps = Math.max(1, Math.round(this.room?.config.laps ?? 1));
    const lapDefault = `1 / ${laps}`;
    this.hudCache.lap = lapDefault;
    this.hudLap.textContent = lapDefault;

    this.hudCache.speed = '0 km/h';
    this.hudSpeed.textContent = '0 km/h';

    this.hudCache.boostPct = 0;
    this.hudCache.boostReady = false;
    this.hudCache.boostBoosting = false;
    this.hudBoostFill.style.width = '0%';
    this.hudBoost.style.setProperty('--boost-pct', '0%');
    this.hudBoost.setAttribute('aria-valuenow', '0');
    this.hudBoost.dataset.value = '0';
    this.hudBoost.classList.remove('is-ready', 'is-boosting');
    this.pcHintBoost.classList.remove('is-ready', 'is-active');
    this.touchBoostBtn.classList.remove('is-ready', 'is-active');
    this.touchItemBtn.classList.remove('has-item', 'is-rolling');
    this.hudBoostText.textContent = '0';

    this.hudCache.itemId = 'empty';
    this.hudCache.itemRolling = false;
    this.hudCache.itemRollPct = -1;
    this.hudCache.item2Id = 'empty';
    this.hudCache.item2Rolling = false;
    this.hudCache.item2RollPct = -1;
    this.resetItemSlotUi(this.hudItem, this.hudItemIcon, this.hudItemLabel, this.pcHintItem, this.pcHintItemIcon);
    this.resetItemSlotUi(this.hudItem2, this.hudItem2Icon, this.hudItem2Label, this.pcHintItem2, this.pcHintItem2Icon);

    const perfDefault = '0 FPS · 0 DC';
    this.hudCache.perf = perfDefault;
    this.hudPerf.textContent = perfDefault;
    this.hudTimer.textContent = '00:00.00';
    this.hudEmotePopover.hidden = true;

    this.hudCache.posture = '';
    this.hudCache.boosting = false;
    this.hudCache.status = '';
    this.hudStatus.hidden = true;
    this.hudStatus.textContent = '';
    this.hudStatus.className = 'hud-status';
    this.root.dataset.boosting = 'false';
    delete this.root.dataset.posture;
    delete this.root.dataset.drafting;
    delete this.root.dataset.shield;
    delete this.root.dataset.spin;
    delete this.root.dataset.crosswind;
    this.lastRank = null;
    if (this.rankDeltaTimer !== null) {
      window.clearTimeout(this.rankDeltaTimer);
      this.rankDeltaTimer = null;
    }
    this.hudRankDelta.textContent = '';
    this.hudRankDelta.className = 'hud-rank-delta';

    this.countdownInfo = null;
    this.stopCountdownTicker();
    this.hideCountdown();
  }

  getSettings(): UiSettings {
    return { ...this.settings };
  }

  setSettings(settings: Partial<UiSettings>): void {
    if (this.disposed) return;
    const next: UiSettings = { ...this.settings };
    if (isQualityTier(settings.quality)) next.quality = settings.quality;
    if (typeof settings.autoCruise === 'boolean') next.autoCruise = settings.autoCruise;
    if (isSteerMode(settings.mobileSteerMode)) next.mobileSteerMode = settings.mobileSteerMode;
    if (typeof settings.soundEnabled === 'boolean') next.soundEnabled = settings.soundEnabled;
    if (typeof settings.masterVolume === 'number' && Number.isFinite(settings.masterVolume)) {
      next.masterVolume = Math.min(1, Math.max(0, settings.masterVolume));
    }
    if (typeof settings.bgmEnabled === 'boolean') next.bgmEnabled = settings.bgmEnabled;
    if (typeof settings.bgmVolume === 'number' && Number.isFinite(settings.bgmVolume)) {
      next.bgmVolume = Math.min(1, Math.max(0, settings.bgmVolume));
    }
    if (isBgmTrackMode(settings.bgmTrackMode)) next.bgmTrackMode = settings.bgmTrackMode;
    this.settings = next;
    this.syncSettingsUi();
  }

  getTouchControlsContainer(): HTMLElement {
    return this.mobileControls;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    window.removeEventListener('resize', this.onWindowResize);
    window.removeEventListener('orientationchange', this.onWindowOrientationChange);
    document.removeEventListener('keydown', this.onDocumentKeyDown);
    this.removeFullscreenListener?.();
    this.removeFullscreenListener = null;
    this.removeLocaleListener?.();
    this.removeLocaleListener = null;
    for (const select of this.customSelects) select.dispose();
    this.customSelects.length = 0;
    this.recordsModal?.dispose();

    this.stopCountdownTicker();
    this.clearToastTimers();
    this.clearJoinPending();
    if (this.rankDeltaTimer !== null) window.clearTimeout(this.rankDeltaTimer);
    if (this.effectTimer !== null) window.clearTimeout(this.effectTimer);
    this.miniMap?.dispose();
    if (this.mapVoteTickId !== null) {
      clearInterval(this.mapVoteTickId);
      this.mapVoteTickId = null;
    }
    if (this.copyFeedbackTimer !== null) {
      window.clearTimeout(this.copyFeedbackTimer);
      this.copyFeedbackTimer = null;
    }
    this.toastQueue = [];
    this.toastActive = null;
    this.hideHdDownloadProgress();
    this.pendingConfig = null;
    this.pendingReady = null;

    document.body.classList.remove('is-touch', 'has-wechat-banner');

    let retainedWechat: HTMLElement | null = null;
    if (this.wechatBanner) {
      if (this.wechatCreated) {
        this.wechatBanner.classList.remove('is-visible');
        this.wechatBanner.remove();
      } else {
        if (!this.wechatInRoot) retainedWechat = null;
        else retainedWechat = this.wechatBanner;
        if (this.wechatOriginalClass !== null) this.wechatBanner.className = this.wechatOriginalClass;
        else this.wechatBanner.classList.remove('is-visible');
        if (this.wechatOriginalHtml !== null) this.wechatBanner.innerHTML = this.wechatOriginalHtml;
        if (this.wechatOriginalHidden !== null) this.wechatBanner.hidden = this.wechatOriginalHidden;
        if (this.wechatOriginalDisplay !== null) this.wechatBanner.style.display = this.wechatOriginalDisplay;
      }
    }

    this.root.classList.remove('app-ui-root');
    const dataKeys = [
      'phase',
      'role',
      'joined',
      'screen',
      'mobile',
      'touch',
      'connection',
      'settingsOpen',
      'steerMode',
      'boosting',
      'posture',
    ] as const;
    for (const key of dataKeys) delete this.root.dataset[key];
    this.root.innerHTML = '';
    if (retainedWechat) this.root.appendChild(retainedWechat);
    this.wechatBanner = null;
  }

  /* ---------------------------------------------------------------------- */
  /* DOM construction                                                       */
  /* ---------------------------------------------------------------------- */

  private buildDom(): void {
    this.root.classList.add('app-ui-root');

    const existingWechat = document.getElementById('wechat-banner');
    this.wechatInRoot = existingWechat ? this.root.contains(existingWechat) : false;

    this.root.innerHTML = '';

    if (existingWechat) {
      this.wechatBanner = existingWechat;
      this.wechatCreated = false;
      this.wechatOriginalHtml = existingWechat.innerHTML;
      this.wechatOriginalClass = existingWechat.className;
      this.wechatOriginalHidden = existingWechat.hidden;
      this.wechatOriginalDisplay = existingWechat.style.display;
      if (this.wechatInRoot) this.root.appendChild(existingWechat);
    } else {
      const el = document.createElement('div');
      el.id = 'wechat-banner';
      el.className = 'wechat-banner';
      el.setAttribute('role', 'note');
      el.hidden = true;
      this.root.appendChild(el);
      this.wechatBanner = el;
      this.wechatCreated = true;
    }

    const userAgent = typeof navigator !== 'undefined' ? navigator.userAgent : '';
    if (/MicroMessenger/i.test(userAgent) && this.wechatBanner) {
      this.wechatBanner.textContent = t('wechat.banner');
      this.wechatBanner.hidden = false;
      this.wechatBanner.style.removeProperty('display');
      this.wechatBanner.classList.add('is-visible');
      document.body.classList.add('has-wechat-banner');
    } else if (this.wechatBanner) {
      this.wechatBanner.classList.remove('is-visible');
      this.wechatBanner.textContent = '';
      if (this.wechatCreated) this.wechatBanner.hidden = true;
      else if (this.wechatOriginalHidden !== null) this.wechatBanner.hidden = this.wechatOriginalHidden;
    }

    this.root.insertAdjacentHTML('beforeend', SHELL_HTML);

    this.connectionStatusEl = requireEl<HTMLElement>(this.root, '#connection-status');
    this.connectionStatusText = requireEl<HTMLElement>(this.root, '#connection-status-text');

    this.joinTvBtn = requireEl<HTMLButtonElement>(this.root, '#join-tv-btn');
    this.joinLanguageSelect = this.createCustomSelect('#join-language-select');
    this.joinPanel = requireEl<HTMLElement>(this.root, '#join-panel');
    this.nicknameInput = requireEl<HTMLInputElement>(this.root, '#nickname-input');
    this.randomNameBtn = requireEl<HTMLButtonElement>(this.root, '#random-name-btn');
    this.colorSwatchesEl = requireEl<HTMLElement>(this.root, '#color-swatches');
    this.hatSelect = this.createCustomSelect('#hat-select');
    this.deviceBadge = requireEl<HTMLElement>(this.root, '#device-badge');
    this.joinConnEl = requireEl<HTMLElement>(this.root, '#join-connection');
    this.joinConnText = requireEl<HTMLElement>(this.root, '#join-connection-text');
    this.joinBtn = requireEl<HTMLButtonElement>(this.root, '[data-testid="join-btn"]');

    this.lobbyPanel = requireEl<HTMLElement>(this.root, '#lobby-panel');
    this.lanCard = requireEl<HTMLElement>(this.root, '#lan-card');
    this.lanQrWrap = requireEl<HTMLElement>(this.root, '#lan-qr-wrap');
    this.lanQr = requireEl<HTMLImageElement>(this.root, '#lan-qr');
    this.lanUrlRow = requireEl<HTMLElement>(this.root, '#lan-url-row');
    this.lanUrl = requireEl<HTMLElement>(this.root, '#lan-url');
    this.copyLanBtn = requireEl<HTMLButtonElement>(this.root, '#copy-lan-btn');
    this.lanNotice = requireEl<HTMLElement>(this.root, '#lan-notice');
    this.lanCandidates = requireEl<HTMLElement>(this.root, '#lan-candidates');
    this.lobbyIdentityDot = requireEl<HTMLElement>(this.root, '#lobby-identity-dot');
    this.lobbyIdentityName = requireEl<HTMLElement>(this.root, '#lobby-identity-name');
    this.lobbyHostBadge = requireEl<HTMLElement>(this.root, '#lobby-host-badge');
    this.lobbyGarageToggle = requireEl<HTMLButtonElement>(this.root, '#lobby-garage-toggle');
    this.lobbyGarage = requireEl<HTMLElement>(this.root, '#lobby-garage');
    this.garageNameInput = requireEl<HTMLInputElement>(this.root, '#garage-name-input');
    this.garageColorSwatches = requireEl<HTMLElement>(this.root, '#garage-color-swatches');
    this.garageHatSelect = this.createCustomSelect('#garage-hat-select');
    this.garageSaveBtn = requireEl<HTMLButtonElement>(this.root, '#garage-save-btn');
    this.lobbyConnEl = requireEl<HTMLElement>(this.root, '#lobby-connection');
    this.lobbyConnText = requireEl<HTMLElement>(this.root, '#lobby-connection-text');
    this.playersCountEl = requireEl<HTMLElement>(this.root, '#players-count');
    this.lobbyTvBtn = requireEl<HTMLButtonElement>(this.root, '#lobby-tv-btn');
    this.playersList = requireEl<HTMLElement>(this.root, '#players-list');
    this.vehicleSelect = this.createCustomSelect('#vehicle-select');
    this.vehicleStatBars = requireEl<HTMLElement>(this.root, '#vehicle-stat-bars');
    this.vehicleHint = requireEl<HTMLElement>(this.root, '#vehicle-hint');
    this.hostConfigEl = requireEl<HTMLElement>(this.root, '#host-config');
    this.modeSelect = this.createCustomSelect('#mode-select');
    this.trackSelect = this.createCustomSelect('#track-select');
    this.variantSelect = this.createCustomSelect('#variant-select');
    this.mutatorsGrid = requireEl<HTMLElement>(this.root, '#mutators-grid');
    this.mapVoteCard = requireEl<HTMLElement>(this.root, '#map-vote-card');
    this.mapVoteGrid = requireEl<HTMLElement>(this.root, '#map-vote-grid');
    this.mapVoteTimerEl = requireEl<HTMLElement>(this.root, '#map-vote-timer');
    this.mapVoteStartBtn = requireEl<HTMLButtonElement>(this.root, '#map-vote-start-btn');
    this.lapsSelect = this.createCustomSelect('#laps-select');
    this.fillSelect = this.createCustomSelect('#fill-select');
    this.aiDifficultySelect = this.createCustomSelect('#ai-difficulty-select');
    this.itemsToggle = requireEl<HTMLInputElement>(this.root, '#items-toggle');
    this.rubberbandToggle = requireEl<HTMLInputElement>(this.root, '#rubberband-toggle');
    this.vehicleStatsToggle = requireEl<HTMLInputElement>(this.root, '#vehicle-stats-toggle');
    this.unlockAllCosmeticsToggle = requireEl<HTMLInputElement>(this.root, '#unlock-all-cosmetics-toggle');
    this.configSummaryEl = requireEl<HTMLElement>(this.root, '#config-summary');
    this.configSummaryList = requireEl<HTMLElement>(this.root, '#config-summary-list');
    this.readyBtn = requireEl<HTMLButtonElement>(this.root, '[data-testid="ready-btn"]');
    this.startRaceBtn = requireEl<HTMLButtonElement>(this.root, '[data-testid="start-race-btn"]');
    this.guestHint = requireEl<HTMLElement>(this.root, '#guest-hint');

    this.raceHud = requireEl<HTMLElement>(this.root, '#race-hud');
    this.hudRank = requireEl<HTMLElement>(this.root, '#hud-rank');
    this.hudLap = requireEl<HTMLElement>(this.root, '#hud-lap');
    this.hudSpeed = requireEl<HTMLElement>(this.root, '#hud-speed');
    this.hudTimer = requireEl<HTMLElement>(this.root, '#hud-timer');
    this.hudEmoteBtn = requireEl<HTMLButtonElement>(this.root, '#hud-emote-btn');
    this.hudEmotePopover = requireEl<HTMLElement>(this.root, '#hud-emote-popover');
    this.hudBoost = requireEl<HTMLElement>(this.root, '#hud-boost');
    this.hudBoostFill = requireEl<HTMLElement>(this.root, '#hud-boost-fill');
    this.hudBoostText = requireEl<HTMLElement>(this.root, '#hud-boost-text');
    this.hudItem = requireEl<HTMLElement>(this.root, '#hud-item');
    this.hudItemIcon = requireEl<HTMLElement>(this.root, '#hud-item-icon');
    this.hudItemLabel = requireEl<HTMLElement>(this.root, '#hud-item-label');
    this.hudItem2 = requireEl<HTMLElement>(this.root, '#hud-item-2');
    this.hudItem2Icon = requireEl<HTMLElement>(this.root, '#hud-item-2-icon');
    this.hudItem2Label = requireEl<HTMLElement>(this.root, '#hud-item-2-label');
    this.hudPerf = requireEl<HTMLElement>(this.root, '#hud-perf');
    this.hudStatus = requireEl<HTMLElement>(this.root, '#hud-status');
    this.hudRankDelta = requireEl<HTMLElement>(this.root, '#hud-rank-delta');
    this.hudMinimap = requireEl<HTMLCanvasElement>(this.root, '#hud-minimap');
    this.miniMap = new MiniMap(this.hudMinimap);
    this.pcHintBoost = requireEl<HTMLElement>(this.root, '#pc-hint-boost');
    this.pcHintBoostLabel = requireEl<HTMLElement>(this.root, '#pc-hint-boost-label');
    this.pcHintItem = requireEl<HTMLElement>(this.root, '#pc-hint-item');
    this.pcHintItemIcon = requireEl<HTMLElement>(this.root, '#pc-hint-item-icon');
    this.pcHintItem2 = requireEl<HTMLElement>(this.root, '#pc-hint-item-2');
    this.pcHintItem2Icon = requireEl<HTMLElement>(this.root, '#pc-hint-item-2-icon');
    this.pcHintCruise = requireEl<HTMLElement>(this.root, '#pc-hint-cruise');
    this.pcHintCruiseLabel = requireEl<HTMLElement>(this.root, '#pc-hint-cruise-label');
    this.settingsBtn = requireEl<HTMLButtonElement>(this.root, '#settings-btn');
    this.globalSettingsBtn = requireEl<HTMLButtonElement>(this.root, '#global-settings-btn');
    this.globalRecordsBtn = requireEl<HTMLButtonElement>(this.root, '#global-records-btn');
    this.bgmBtn = requireEl<HTMLButtonElement>(this.root, '#bgm-btn');
    this.globalBgmBtn = requireEl<HTMLButtonElement>(this.root, '#global-bgm-btn');
    this.fullscreenBtn = requireEl<HTMLButtonElement>(this.root, '#fullscreen-btn');
    this.globalFullscreenBtn = requireEl<HTMLButtonElement>(this.root, '#global-fullscreen-btn');
    this.settingsFullscreenBtn = requireEl<HTMLButtonElement>(this.root, '#settings-fullscreen-btn');

    this.countdownOverlay = requireEl<HTMLElement>(this.root, '#countdown-overlay');
    this.countdownNumber = requireEl<HTMLElement>(this.root, '#countdown-number');
    this.cancelCountdownBtn = requireEl<HTMLButtonElement>(this.root, '#cancel-countdown-btn');
    this.toastBanner = requireEl<HTMLElement>(this.root, '#toast-banner');
    this.hdProgressBanner = requireEl<HTMLElement>(this.root, '#hd-progress-banner');
    this.hdProgressText = requireEl<HTMLElement>(this.hdProgressBanner, '.hd-progress-text');
    this.hdProgressFill = requireEl<HTMLElement>(this.hdProgressBanner, '.hd-progress-fill');
    this.spectatorBanner = requireEl<HTMLElement>(this.root, '#spectator-banner');
    this.spectatorCheerBtn = requireEl<HTMLButtonElement>(this.root, '#spectator-cheer-btn');
    this.cycleSpectatorBtn = requireEl<HTMLButtonElement>(this.root, '[data-testid="cycle-spectator-btn"]');

    this.settingsBackdrop = requireEl<HTMLElement>(this.root, '#settings-backdrop');
    this.settingsDrawer = requireEl<HTMLElement>(this.root, '#settings-drawer');
    this.settingsCloseBtn = requireEl<HTMLButtonElement>(this.root, '#settings-close-btn');
    this.settingsLanguageSelect = this.createCustomSelect('#settings-language-select');
    this.qualitySelect = this.createCustomSelect('#quality-select');
    this.hdCacheRow = requireEl<HTMLElement>(this.root, '#hd-cache-row');
    this.hdCacheLabel = requireEl<HTMLElement>(this.root, '#hd-cache-label');
    this.hdCacheClearBtn = requireEl<HTMLButtonElement>(this.root, '#hd-cache-clear-btn');
    this.autocruiseToggle = requireEl<HTMLInputElement>(this.root, '#autocruise-toggle');
    this.steerModeSelect = this.createCustomSelect('#steer-mode-select');
    this.soundToggle = requireEl<HTMLInputElement>(this.root, '#sound-toggle');
    this.volumeSlider = requireEl<HTMLInputElement>(this.root, '#volume-slider');
    this.bgmToggle = requireEl<HTMLInputElement>(this.root, '#bgm-toggle');
    this.bgmVolumeSlider = requireEl<HTMLInputElement>(this.root, '#bgm-volume-slider');
    this.bgmModeSelect = this.createCustomSelect('#bgm-mode-select');

    this.resultsPanel = requireEl<HTMLElement>(this.root, '#results-panel');
    this.resultsCupSection = requireEl<HTMLElement>(this.root, '#results-cup-section');
    this.cupStandingsList = requireEl<HTMLElement>(this.root, '#cup-standings-list');
    this.resultsSubtitle = requireEl<HTMLElement>(this.root, '#results-subtitle');
    this.rankingsList = requireEl<HTMLElement>(this.root, '#rankings-list');
    this.awardsList = requireEl<HTMLElement>(this.root, '#awards-list');
    this.rematchBtn = requireEl<HTMLButtonElement>(this.root, '[data-testid="rematch-btn"]');
    this.returnLobbyBtn = requireEl<HTMLButtonElement>(this.root, '[data-testid="return-lobby-btn"]');
    this.resultsGuestHint = requireEl<HTMLElement>(this.root, '#results-guest-hint');
    this.resultsSpectatorHint = requireEl<HTMLElement>(this.root, '#results-spectator-hint');

    this.recordsModal = new RecordsModal({
      root: this.root,
      tracks: this.tracks.map((tr) => ({ id: tr.id, displayName: tr.displayName })),
      getProfileId: () => this.handlers.getProfileId?.() ?? null,
      onProfileRecovered: (profileId, displayName) => {
        this.handlers.onProfileRecovered?.(profileId, displayName);
        if (!this.nicknameInput.value.trim()) this.nicknameInput.value = displayName;
      },
      onToast: (message, kind) => this.showToast(message, kind),
    });

    this.mobileControls = requireEl<HTMLElement>(this.root, '#mobile-controls');
    this.touchStickKnob = requireEl<HTMLElement>(this.root, '#touch-stick-knob');
    this.touchBoostBtn = requireEl<HTMLElement>(this.root, '[data-touch-action="boost"]');
    this.touchItemBtn = requireEl<HTMLElement>(this.root, '[data-touch-action="item"]');

    // Avoid unused-var complaints for refs kept for future/debug usage.
    void this.joinPanel;
    void this.lobbyPanel;
    void this.raceHud;
    void this.spectatorBanner;
    void this.settingsDrawer;
    void this.resultsPanel;
  }

  private createCustomSelect(selector: string): CustomSelect {
    const trigger = requireEl<HTMLButtonElement>(this.root, selector);
    const select = new CustomSelect(trigger);
    this.customSelects.push(select);
    return select;
  }

  private applyTranslations(): void {
    for (const el of this.root.querySelectorAll<HTMLElement>('[data-i18n]')) {
      const key = el.dataset.i18n as MessageKey | undefined;
      if (key) el.textContent = t(key);
    }
    for (const el of this.root.querySelectorAll<HTMLElement>('[data-i18n-aria]')) {
      const key = el.dataset.i18nAria as MessageKey | undefined;
      if (key) el.setAttribute('aria-label', t(key));
    }
    for (const el of this.root.querySelectorAll<HTMLElement>('[data-i18n-title]')) {
      const key = el.dataset.i18nTitle as MessageKey | undefined;
      if (key) el.setAttribute('title', t(key));
    }
    for (const el of this.root.querySelectorAll<HTMLInputElement>('[data-i18n-placeholder]')) {
      const key = el.dataset.i18nPlaceholder as MessageKey | undefined;
      if (key) el.placeholder = t(key);
    }
    for (const el of this.root.querySelectorAll<HTMLImageElement>('[data-i18n-alt]')) {
      const key = el.dataset.i18nAlt as MessageKey | undefined;
      if (key) el.alt = t(key);
    }
    if (this.wechatBanner?.classList.contains('is-visible')) {
      this.wechatBanner.textContent = t('wechat.banner');
    }
  }

  private syncDeviceBadge(): void {
    this.deviceBadge.textContent =
      this.device === 'mobile' ? t('common.deviceMobileLong') : t('common.devicePcLong');
  }

  private handleLocaleChanged(): void {
    if (this.disposed) return;
    this.applyTranslations();
    this.populateStaticOptions();
    this.syncDeviceBadge();
    this.renderColorSwatches();
    this.setConnectionState(this.connectionState);
    this.syncFullscreenUi();
    this.syncSettingsUi();
    this.updateRootState();
    this.renderLobby();
    this.renderResults();
    this.recordsModal?.refreshLocale();
    this.hudCache.itemId = '__unset__';
    this.hudCache.item2Id = '__unset__';
    this.hudCache.status = '__unset__';
    if (this.lastSnapshot) {
      this.updateSnapshotHud(this.lastSnapshot, this.clockAnchor?.serverNow ?? 0);
    } else {
      this.hudItemLabel.textContent = t('hud.noItem');
      this.hudItem.setAttribute('aria-label', t('hud.noItemAria'));
      this.hudItem2Label.textContent = t('hud.noItem');
      this.hudItem2.setAttribute('aria-label', t('hud.noItemAria'));
    }
  }

  private buildHatOptions(): Array<{ value: string; label: string; disabled?: boolean }> {
    const unlockAll = (this.room?.config.unlockAllCosmetics ?? true) !== false;
    return [
      { value: '', label: t('join.noHat') },
      ...this.hats.map((hat) => {
        const unlocked = isHatUnlocked(hat.id, this.careerProgress, unlockAll);
        const base = getHatLabel(hat.id, hat.label);
        if (unlocked) return { value: hat.id, label: base };
        const req = HAT_UNLOCKS[hat.id];
        const hint = req?.cupsWon
          ? t('hat.unlockCups', { count: req.cupsWon })
          : req?.wins
            ? t('hat.unlockWins', { count: req.wins })
            : req?.matchesPlayed
              ? t('hat.unlockMatches', { count: req.matchesPlayed })
              : '';
        return {
          value: hat.id,
          label: hint ? `🔒 ${base} (${hint})` : `🔒 ${base}`,
          disabled: true,
        };
      }),
    ];
  }

  private refreshHatDropdowns(): void {
    const options = this.buildHatOptions();
    const prevJoin = this.hatSelect.value;
    this.hatSelect.setOptions(options);
    if (prevJoin) this.hatSelect.setValue(prevJoin);
    const prevGarage = this.garageHatSelect.value;
    this.garageHatSelect.setOptions(options);
    if (prevGarage) this.garageHatSelect.setValue(prevGarage);
  }

  private maybeLoadCareerProgress(): void {
    const profileId = this.handlers.getProfileId?.();
    if (!profileId || profileId === this.careerProgressLoadedFor) return;
    this.careerProgressLoadedFor = profileId;
    void fetch(`/api/profile/${encodeURIComponent(profileId)}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!data || this.disposed) return;
        this.careerProgress = {
          matchesPlayed: Number(data.matchesPlayed) || 0,
          wins: Number(data.wins) || 0,
          cupsWon: Number(data.cupsWon) || 0,
        };
        if (this.room?.config.unlockAllCosmetics === false) {
          this.refreshHatDropdowns();
        }
      })
      .catch(() => undefined);
  }

  private getModeLabel(mode: GameMode): string {
    switch (mode) {
      case 'grand_prix': return t('lobby.modeGrandPrix');
      case 'elimination': return t('lobby.modeElimination');
      case 'team_battle': return t('lobby.modeTeamBattle');
      case 'party_chaos': return t('lobby.modePartyChaos');
      case 'time_trial': return t('lobby.modeTimeTrial');
      default: return t('lobby.modeSingle');
    }
  }

  private populateStaticOptions(): void {
    const locale = getLocale();
    const localeOptions = SUPPORTED_LOCALES.map((code) => ({
      value: code,
      label: LOCALE_LABELS[code],
    }));
    const setWithPreserve = (
      select: CustomSelect,
      options: Array<{ value: string; label: string; disabled?: boolean }>,
      fallback?: string,
    ): void => {
      const prev = select.value || fallback || '';
      select.setOptions(options);
      if (prev) select.setValue(prev);
    };

    setWithPreserve(this.joinLanguageSelect, localeOptions, locale);
    this.joinLanguageSelect.value = locale;
    setWithPreserve(this.settingsLanguageSelect, localeOptions, locale);
    this.settingsLanguageSelect.value = locale;

    setWithPreserve(this.hatSelect, this.buildHatOptions(), this.selectedHatId);
    setWithPreserve(this.garageHatSelect, this.buildHatOptions(), this.selectedHatId);

    setWithPreserve(
      this.modeSelect,
      GAME_MODES.map((mode) => ({
        value: mode,
        label: this.getModeLabel(mode),
      })),
      DEFAULT_GAME_MODE,
    );

    setWithPreserve(
      this.vehicleSelect,
      this.vehicles.length === 0
        ? [{ value: '', label: t('lobby.vehicleDefault'), disabled: true }]
        : this.vehicles.map((vehicle) => ({
            value: vehicle.id,
            label: getVehicleName(vehicle.id, vehicle.displayName),
          })),
    );

    setWithPreserve(
      this.trackSelect,
      this.tracks.length === 0
        ? [{ value: '', label: t('lobby.defaultTrack') }]
        : this.tracks.map((track) => ({
            value: track.id,
            label: getTrackName(track.id, track.displayName),
          })),
    );

    setWithPreserve(
      this.variantSelect,
      LAYOUT_VARIANTS.map((v) => ({
        value: v,
        label: t(`variant.${v}` as MessageKey),
      })),
      'normal',
    );

    setWithPreserve(
      this.lapsSelect,
      this.lapsOptions.map((lap) => ({
        value: String(lap),
        label: lap === 1 ? t('lobby.lapsValueOne') : t('lobby.lapsValue', { count: lap }),
      })),
    );

    setWithPreserve(
      this.fillSelect,
      this.fillOptions.map((fill) => ({
        value: String(fill),
        label: fill === 0 ? t('lobby.fillOff') : t('lobby.fillCount', { count: fill }),
      })),
    );

    setWithPreserve(
      this.aiDifficultySelect,
      AI_DIFFICULTIES.map((difficulty) => ({
        value: difficulty,
        label: getAiDifficultyLabel(difficulty),
      })),
    );

    setWithPreserve(this.qualitySelect, this.buildQualityOptions(), this.settings.quality);

    setWithPreserve(
      this.steerModeSelect,
      [
        { value: 'buttons', label: t('settings.steerButtons') },
        { value: 'joystick', label: t('settings.steerJoystick') },
      ],
      this.settings.mobileSteerMode,
    );

    setWithPreserve(
      this.bgmModeSelect,
      BGM_TRACK_MODES.map((mode) => ({ value: mode, label: getBgmTrackLabel(mode) })),
      this.settings.bgmTrackMode,
    );
  }

  private renderColorSwatches(): void {
    this.colorSwatchesEl.innerHTML = '';
    this.colors.forEach((color, index) => {
      const swatch = document.createElement('button');
      swatch.type = 'button';
      swatch.className = 'color-swatch';
      swatch.dataset.color = color;
      swatch.style.setProperty('--swatch', color);
      swatch.setAttribute('aria-label', t('join.teamColorAria', { index: index + 1 }));
      swatch.setAttribute('aria-pressed', color === this.selectedColor ? 'true' : 'false');
      swatch.classList.toggle('selected', color === this.selectedColor);
      this.colorSwatchesEl.appendChild(swatch);
    });
  }

  private buildQualityOptions(): Array<{ value: string; label: string; disabled?: boolean }> {
    const options: Array<{ value: string; label: string; disabled?: boolean }> = [];
    if (!this.isMobile) {
      options.push({
        value: 'ultra',
        label: this.hdAssetsAvailable
          ? t('settings.qualityUltra')
          : t('settings.qualityUltraUnavailable'),
        disabled: !this.hdAssetsAvailable,
      });
    }
    options.push(
      { value: 'high', label: t('settings.qualityHigh') },
      { value: 'medium', label: t('settings.qualityMedium') },
      { value: 'low', label: t('settings.qualityLow') },
    );
    return options;
  }

  /** Show or update the live Ultra HD bulk download progress bar. */
  setHdDownloadProgress(progress: {
    loadedBytes: number;
    totalBytes: number;
    completedCount: number;
    totalCount: number;
    done?: boolean;
  }): void {
    if (this.disposed) return;
    if (progress.done || (progress.totalBytes <= 0 && progress.totalCount <= 0)) {
      this.hideHdDownloadProgress();
      return;
    }
    const clampedTotal = Math.max(0, progress.totalBytes);
    const clampedLoaded = Math.min(
      Math.max(0, progress.loadedBytes),
      clampedTotal || Math.max(0, progress.loadedBytes),
    );
    const ratio =
      clampedTotal > 0
        ? clampedLoaded / clampedTotal
        : progress.totalCount > 0
          ? progress.completedCount / progress.totalCount
          : 0;
    const percent = Math.max(0, Math.min(100, Math.round(ratio * 100)));
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const shouldUpdate =
      !this.hdProgressVisible ||
      progress.completedCount !== this.lastHdCompletedCount ||
      percent === 0 ||
      percent === 100 ||
      now - this.lastHdProgressAt >= 80;
    if (!shouldUpdate) return;
    this.lastHdProgressAt = now;
    this.lastHdCompletedCount = progress.completedCount;
    this.hdProgressVisible = true;
    const loadedMb = (clampedLoaded / (1024 * 1024)).toFixed(1);
    const totalMb = Math.max(0.1, clampedTotal / (1024 * 1024)).toFixed(1);
    this.hdProgressText.textContent = t('hd.downloadingAll', {
      loaded: loadedMb,
      total: totalMb,
      percent,
    });
    this.hdProgressFill.style.width = `${percent}%`;
    this.hdProgressBanner.hidden = false;
  }

  /** Hide the live Ultra HD bulk download progress bar. */
  hideHdDownloadProgress(): void {
    this.hdProgressVisible = false;
    this.lastHdProgressAt = 0;
    this.lastHdCompletedCount = -1;
    if (!this.hdProgressBanner) return;
    this.hdProgressBanner.hidden = true;
    this.hdProgressText.textContent = '';
    this.hdProgressFill.style.width = '0%';
  }

  /** Enable or disable the desktop-only Ultra HD quality option after probing RustFS catalog. */
  setHdAssetsAvailable(available: boolean): void {
    this.hdAssetsAvailable = available;
    this.renderHdCacheRow();
    if (!this.qualitySelect) return;
    this.qualitySelect.setOptions(this.buildQualityOptions());
    this.qualitySelect.value = this.settings.quality;
  }

  /** Update the persisted IndexedDB HD cache size displayed in Settings. */
  setHdCacheBytes(bytes: number): void {
    this.hdCacheBytes = Math.max(0, Number(bytes) || 0);
    this.renderHdCacheRow();
  }

  private renderHdCacheRow(): void {
    if (!this.hdCacheRow || !this.hdCacheLabel || !this.hdCacheClearBtn) return;
    const show = !this.isMobile && (this.hdAssetsAvailable || this.hdCacheBytes > 0);
    this.hdCacheRow.hidden = !show;
    if (!show) return;
    const size =
      this.hdCacheBytes <= 0
        ? '0'
        : Math.max(0.1, this.hdCacheBytes / (1024 * 1024)).toFixed(1);
    this.hdCacheLabel.textContent = t('settings.hdCache', { size });
    this.hdCacheClearBtn.textContent = t('settings.hdCacheClear');
    this.hdCacheClearBtn.disabled = this.hdCacheBytes <= 0 || this.hdCacheClearing;
  }

  private selectColor(color: string): void {
    if (!this.colors.includes(color)) return;
    this.selectedColor = color;
    const swatches = Array.from(this.colorSwatchesEl.querySelectorAll<HTMLButtonElement>('.color-swatch'));
    for (const swatch of swatches) {
      const active = swatch.dataset.color === color;
      swatch.classList.toggle('selected', active);
      swatch.setAttribute('aria-pressed', active ? 'true' : 'false');
    }
    this.emitPreviewChange();
  }

  private emitPreviewChange(): void {
    if (!this.handlers.onPreviewChange) return;
    const vehicleId = this.vehicleSelect?.value || this.vehicles[0]?.id || 'road_bike';
    const hatId = this.selectedHatId || null;
    this.handlers.onPreviewChange({
      vehicleId,
      color: this.selectedColor || '#e63946',
      hatId,
    });
  }

  /* ---------------------------------------------------------------------- */
  /* Listeners                                                              */
  /* ---------------------------------------------------------------------- */

  private readonly onWindowResize = (): void => {
    if (this.disposed) return;
    this.refreshTouchMode();
  };

  private readonly onWindowOrientationChange = (): void => {
    if (this.disposed) return;
    this.refreshTouchMode();
  };

  private readonly onDocumentKeyDown = (event: KeyboardEvent): void => {
    if (this.disposed) return;
    if (event.key === 'Escape') {
      if (closeAnyOpenCustomSelect()) return;
      if (this.recordsModal?.isOpen()) {
        this.recordsModal.setOpen(false);
        return;
      }
      if (this.settingsOpen) this.setSettingsOpen(false);
      return;
    }
    const target = event.target as HTMLElement | null;
    const tag = target?.tagName?.toUpperCase() ?? '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) return;
    if (event.ctrlKey || event.altKey || event.metaKey || event.repeat) return;
    if (event.code === 'KeyF') {
      event.preventDefault();
      void this.handleToggleFullscreen();
    } else if (event.code === 'KeyM') {
      event.preventDefault();
      this.toggleBgmQuick();
    }
  };

  private async handleToggleFullscreen(): Promise<void> {
    const res = await toggleFullscreen();
    this.syncFullscreenUi();
    if (res === 'unsupported') {
      this.showToast(t('global.fullscreenUnsupportedToast'), 'warn');
    } else if (res === 'failed') {
      this.showToast(t('global.fullscreenFailedToast'), 'warn');
    }
  }

  private toggleBgmQuick(): void {
    const next = !this.settings.bgmEnabled;
    this.applyUserSettings({ bgmEnabled: next });
    this.showToast(
      next
        ? t('toast.bgmOn', { track: getBgmTrackLabel(this.settings.bgmTrackMode) })
        : t('toast.bgmOff'),
      'info',
    );
  }

  private syncFullscreenUi(): void {
    const supported = isFullscreenSupported();
    const active = isFullscreenActive();
    const icon = active ? '⤡' : '⛶';
    const label = active ? t('global.exitFullscreenTitle') : t('global.fullscreenTitle');
    for (const btn of [this.fullscreenBtn, this.globalFullscreenBtn]) {
      btn.textContent = icon;
      btn.title = supported ? label : t('global.fullscreenUnsupported');
      btn.setAttribute('aria-label', label);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
      btn.classList.toggle('is-active', active);
    }
    this.settingsFullscreenBtn.textContent = active
      ? t('settings.exitFullscreen')
      : t('settings.enterFullscreen');
    this.settingsFullscreenBtn.disabled = !supported;
  }

  private initListeners(): void {
    this.joinTvBtn.addEventListener('click', () => {
      this.handlers.onOpenTvMode?.();
    });
    this.lobbyTvBtn.addEventListener('click', () => {
      this.handlers.onOpenTvMode?.();
    });
    this.joinLanguageSelect.onChange((value) => {
      if (isLocale(value)) setLocale(value);
    });
    this.settingsLanguageSelect.onChange((value) => {
      if (isLocale(value)) setLocale(value);
    });

    this.randomNameBtn.addEventListener('click', () => {
      const current = this.nicknameInput.value.trim();
      const name = this.pickRandomName(current);
      this.nicknameInput.value = name;
      this.nicknameInput.classList.remove('flash');
      void this.nicknameInput.offsetWidth;
      this.nicknameInput.classList.add('flash');
    });

    this.nicknameInput.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        this.handleJoinRequest();
      }
    });

    this.colorSwatchesEl.addEventListener('click', (event) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      const swatch = target.closest<HTMLButtonElement>('.color-swatch');
      if (!swatch) return;
      const color = swatch.dataset.color;
      if (typeof color === 'string') this.selectColor(color);
    });

    this.hatSelect.onChange((value) => {
      this.selectedHatId = value;
      this.emitPreviewChange();
    });

    this.joinBtn.addEventListener('click', () => {
      this.handleJoinRequest();
    });

    this.vehicleSelect.onChange((vehicleId) => {
      if (vehicleId) this.handlers.onSelectVehicle(vehicleId);
      this.emitPreviewChange();
    });

    const onConfigControlChange = (): void => this.emitConfigChange();
    this.modeSelect.onChange(onConfigControlChange);
    this.trackSelect.onChange(onConfigControlChange);
    this.variantSelect.onChange(onConfigControlChange);
    this.lapsSelect.onChange(onConfigControlChange);
    this.fillSelect.onChange(onConfigControlChange);
    this.aiDifficultySelect.onChange(onConfigControlChange);
    this.itemsToggle.addEventListener('change', onConfigControlChange);
    this.rubberbandToggle.addEventListener('change', onConfigControlChange);
    this.vehicleStatsToggle.addEventListener('change', onConfigControlChange);
    this.unlockAllCosmeticsToggle.addEventListener('change', onConfigControlChange);
    this.mutatorsGrid.addEventListener('click', (event) => {
      const btn = (event.target instanceof Element ? event.target : null)?.closest<HTMLButtonElement>('[data-mutator-id]');
      if (!btn) return;
      const id = btn.dataset.mutatorId as MutatorId | undefined;
      if (!id || !MUTATOR_IDS.includes(id)) return;
      if (this.selectedMutators.has(id)) this.selectedMutators.delete(id);
      else this.selectedMutators.add(id);
      this.syncMutatorButtons();
      this.emitConfigChange();
    });
    const presetsGrid = this.root.querySelector<HTMLElement>('#party-presets-grid');
    presetsGrid?.addEventListener('click', (event) => {
      if (!this.isLocalHost()) return;
      const btn = (event.target instanceof Element ? event.target : null)?.closest<HTMLButtonElement>('[data-preset-id]');
      const pid = btn?.dataset.presetId;
      const preset = PARTY_PRESETS.find((p) => p.id === pid);
      if (!preset) return;
      const base = this.readConfigFromControls();
      const next: RoomConfig = {
        ...base,
        mode: preset.mode,
        trackId: this.tracks.some((tr) => tr.id === preset.trackId) ? preset.trackId : base.trackId,
        laps: preset.laps,
        layoutVariant: preset.layoutVariant,
        mutators: [...preset.mutators],
        vehicleStatsEnabled: preset.vehicleStatsEnabled,
        itemsEnabled: preset.itemsEnabled,
      };
      this.pendingConfig = { ...next };
      this.handlers.onConfigChange({ ...next });
    });
    this.mapVoteStartBtn.addEventListener('click', () => {
      this.handlers.onStartVote?.();
    });
    this.mapVoteGrid.addEventListener('click', (event) => {
      const btn = (event.target instanceof Element ? event.target : null)?.closest<HTMLButtonElement>('[data-candidate-id]');
      if (!btn) return;
      const cid = btn.dataset.candidateId;
      if (cid) this.handlers.onCastVote?.(cid);
    });

    this.lobbyGarageToggle.addEventListener('click', () => {
      const open = this.lobbyGarage.hidden;
      this.lobbyGarage.hidden = !open;
      if (open) {
        const local = this.getLocalPlayer();
        this.garageNameInput.value = local?.name ?? this.identity?.name ?? '';
        this.garageColor = local?.color ?? this.selectedColor;
        this.garageHatSelect.setValue(local?.hatId ?? this.selectedHatId);
        this.renderGarageColorSwatches();
      }
    });
    this.garageColorSwatches.addEventListener('click', (event) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      const btn = target.closest<HTMLButtonElement>('.color-swatch');
      if (!btn?.dataset.color) return;
      this.garageColor = btn.dataset.color;
      this.renderGarageColorSwatches();
      this.selectedColor = this.garageColor;
      this.emitPreviewChange();
    });
    this.garageHatSelect.onChange((value) => {
      this.selectedHatId = value;
      this.emitPreviewChange();
    });
    this.garageSaveBtn.addEventListener('click', () => {
      const name = this.garageNameInput.value.trim().slice(0, 24);
      const hatId = this.garageHatSelect.value;
      this.handlers.onUpdateProfile?.({
        ...(name ? { name } : {}),
        color: this.garageColor,
        hatId,
      });
      this.lobbyGarage.hidden = true;
    });

    this.globalRecordsBtn.addEventListener('click', () => {
      this.recordsModal.setOpen(!this.recordsModal.isOpen());
    });
    this.cancelCountdownBtn.addEventListener('click', () => {
      this.handlers.onCancelCountdown?.();
    });
    this.hudItem.addEventListener('click', () => {
      this.handlers.onUseItemSlot?.(0);
    });
    this.hudItem2.addEventListener('click', () => {
      this.handlers.onUseItemSlot?.(1);
    });
    this.hudEmoteBtn.addEventListener('click', () => {
      this.hudEmotePopover.hidden = !this.hudEmotePopover.hidden;
    });
    this.hudEmotePopover.addEventListener('click', (event) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      const btn = target.closest<HTMLButtonElement>('[data-emote-id]');
      const emoteId = btn?.dataset.emoteId as EmoteId | undefined;
      if (emoteId && EMOTE_IDS.includes(emoteId)) {
        this.handlers.onSendEmote?.(emoteId, emoteId === 'cheer');
        this.hudEmotePopover.hidden = true;
      }
    });
    this.spectatorCheerBtn.addEventListener('click', () => {
      this.handlers.onCheer?.();
    });

    this.readyBtn.addEventListener('click', () => {
      const localPlayer = this.getLocalPlayer();
      if (this.isLocalHost() || this.role === 'spectator' || localPlayer?.role === 'spectator') return;
      const current = this.pendingReady ?? localPlayer?.ready ?? false;
      const next = !current;
      this.pendingReady = next;
      this.updateReadyButton();
      this.handlers.onReady(next);
    });

    this.startRaceBtn.addEventListener('click', () => {
      if (!this.isLocalHost() || this.startRaceBtn.disabled) return;
      this.handlers.onStartRace();
    });

    this.copyLanBtn.addEventListener('click', () => {
      void this.handleCopyLan();
    });

    this.settingsBtn.addEventListener('click', () => {
      this.setSettingsOpen(!this.settingsOpen);
    });
    this.globalSettingsBtn.addEventListener('click', () => {
      this.setSettingsOpen(!this.settingsOpen);
    });
    this.bgmBtn.addEventListener('click', () => this.toggleBgmQuick());
    this.globalBgmBtn.addEventListener('click', () => this.toggleBgmQuick());
    this.fullscreenBtn.addEventListener('click', () => void this.handleToggleFullscreen());
    this.globalFullscreenBtn.addEventListener('click', () => void this.handleToggleFullscreen());
    this.settingsFullscreenBtn.addEventListener('click', () => void this.handleToggleFullscreen());
    this.settingsCloseBtn.addEventListener('click', () => {
      this.setSettingsOpen(false);
    });
    this.settingsBackdrop.addEventListener('click', () => {
      this.setSettingsOpen(false);
    });

    this.qualitySelect.onChange((value) => {
      if (isQualityTier(value)) this.applyUserSettings({ quality: value });
    });
    this.hdCacheClearBtn.addEventListener('click', () => {
      if (this.hdCacheClearing || !this.handlers.onClearHdCache) return;
      this.hdCacheClearing = true;
      this.renderHdCacheRow();
      void Promise.resolve(this.handlers.onClearHdCache()).finally(() => {
        this.hdCacheClearing = false;
        if (!this.disposed) this.renderHdCacheRow();
      });
    });
    this.autocruiseToggle.addEventListener('change', () => {
      this.applyUserSettings({ autoCruise: this.autocruiseToggle.checked });
    });
    this.steerModeSelect.onChange((value) => {
      if (isSteerMode(value)) this.applyUserSettings({ mobileSteerMode: value });
    });
    this.soundToggle.addEventListener('change', () => {
      this.applyUserSettings({ soundEnabled: this.soundToggle.checked });
    });
    this.volumeSlider.addEventListener('input', () => {
      const value = Number(this.volumeSlider.value) / 100;
      if (Number.isFinite(value)) this.applyUserSettings({ masterVolume: value });
    });
    this.bgmToggle.addEventListener('change', () => {
      this.applyUserSettings({ bgmEnabled: this.bgmToggle.checked });
    });
    this.bgmVolumeSlider.addEventListener('input', () => {
      const value = Number(this.bgmVolumeSlider.value) / 100;
      if (Number.isFinite(value)) this.applyUserSettings({ bgmVolume: value });
    });
    this.bgmModeSelect.onChange((value) => {
      if (isBgmTrackMode(value)) {
        this.applyUserSettings({ bgmTrackMode: value });
        this.showToast(t('toast.bgmSwitched', { track: getBgmTrackLabel(value) }), 'info');
      }
    });

    this.cycleSpectatorBtn.addEventListener('click', () => {
      this.handlers.onCycleSpectator();
    });

    this.rematchBtn.addEventListener('click', () => {
      if (!this.isLocalHost()) return;
      this.handlers.onRematch();
    });
    this.returnLobbyBtn.addEventListener('click', () => {
      if (!this.isLocalHost()) return;
      this.handlers.onReturnToLobby();
    });
  }

  /* ---------------------------------------------------------------------- */
  /* Join flow                                                              */
  /* ---------------------------------------------------------------------- */

  private pickRandomName(exclude?: string): string {
    const names = getFunNames();
    const pool = exclude ? names.filter((name) => name !== exclude) : names;
    const source = pool.length > 0 ? pool : names;
    const index = Math.floor(Math.random() * source.length);
    return source[index] ?? names[0] ?? 'Rider';
  }

  private clearJoinPending(): void {
    if (this.joinPendingTimer !== null) {
      window.clearTimeout(this.joinPendingTimer);
      this.joinPendingTimer = null;
    }
    this.joinPending = false;
    this.joinBtn.disabled = false;
    this.joinBtn.classList.remove('is-pending');
  }

  private handleJoinRequest(): void {
    if (this.joinPending) return;
    let name = this.nicknameInput.value.trim().slice(0, 24);
    if (!name) {
      name = this.pickRandomName();
      this.nicknameInput.value = name;
    }
    const color = this.colors.includes(this.selectedColor) ? this.selectedColor : (this.colors[0] ?? '#38bdf8');
    const hatId = this.hats.some((hat) => hat.id === this.selectedHatId) ? this.selectedHatId : '';
    this.joinPending = true;
    this.joinBtn.disabled = true;
    this.joinBtn.classList.add('is-pending');
    this.joinPendingTimer = window.setTimeout(() => {
      this.joinPendingTimer = null;
      this.joinPending = false;
      this.joinBtn.disabled = false;
      this.joinBtn.classList.remove('is-pending');
    }, 1500);
    this.handlers.onJoin({ name, color, hatId, device: this.device });
  }

  /* ---------------------------------------------------------------------- */
  /* Lobby rendering                                                        */
  /* ---------------------------------------------------------------------- */

  private getLocalPlayerId(): string | null {
    return this.localPlayerId ?? this.identity?.id ?? null;
  }

  private getLocalPlayer(): RoomPlayer | null {
    const room = this.room;
    if (!room) return null;
    const id = this.getLocalPlayerId();
    if (!id) return null;
    return room.players.find((player) => player.id === id) ?? null;
  }

  private isLocalHost(): boolean {
    const localPlayer = this.getLocalPlayer();
    if (localPlayer) return localPlayer.isHost;
    return this.identity?.isHost ?? false;
  }

  private getDefaultConfig(): RoomConfig {
    const track = this.tracks[0];
    const defaultLapsCandidate = track?.defaultLaps ?? 2;
    const laps = this.lapsOptions.includes(defaultLapsCandidate)
      ? defaultLapsCandidate
      : this.lapsOptions.includes(2)
        ? 2
        : (this.lapsOptions[0] ?? 1);
    const fillTarget = this.fillOptions.includes(8)
      ? 8
      : (this.fillOptions[this.fillOptions.length - 1] ?? 8);
    return {
      trackId: track?.id ?? '',
      laps,
      itemsEnabled: true,
      fillToRacers: fillTarget,
      rubberBand: true,
      aiDifficulty: DEFAULT_AI_DIFFICULTY,
      vehicleStatsEnabled: true,
      mode: DEFAULT_GAME_MODE,
      gpTracks: this.tracks.length > 0 ? this.tracks.map((tr) => tr.id) : [...DEFAULT_GP_TRACKS],
    };
  }

  private renderGarageColorSwatches(): void {
    this.garageColorSwatches.innerHTML = '';
    this.colors.forEach((color, index) => {
      const swatch = document.createElement('button');
      swatch.type = 'button';
      swatch.className = 'color-swatch';
      swatch.dataset.color = color;
      swatch.style.setProperty('--swatch', color);
      swatch.setAttribute('aria-label', t('join.teamColorAria', { index: index + 1 }));
      const active = color.toLowerCase() === this.garageColor.toLowerCase();
      swatch.setAttribute('aria-pressed', active ? 'true' : 'false');
      swatch.classList.toggle('selected', active);
      this.garageColorSwatches.appendChild(swatch);
    });
  }

  private renderVehicleStatBars(vehicleId: string): void {
    const enabled = this.getActiveConfig().vehicleStatsEnabled !== false;
    const bars = getVehicleStatBars(vehicleId || DEFAULT_VEHICLE_ID, enabled);
    const items: Array<[string, number]> = [
      [t('lobby.statSpeed'), bars.speed],
      [t('lobby.statOffroad'), bars.offroad],
      [t('lobby.statAir'), bars.air],
      [t('lobby.statStability'), bars.stability],
    ];
    this.vehicleStatBars.innerHTML = '';
    for (const [label, value] of items) {
      const row = document.createElement('div');
      row.className = 'stat-bar-row';
      const lbl = document.createElement('span');
      lbl.className = 'stat-bar-label';
      lbl.textContent = label;
      const track = document.createElement('div');
      track.className = 'stat-bar-track';
      const fill = document.createElement('div');
      fill.className = 'stat-bar-fill';
      fill.style.width = `${Math.max(10, Math.min(100, value))}%`;
      track.appendChild(fill);
      row.append(lbl, track);
      this.vehicleStatBars.appendChild(row);
    }
  }

  public setCrownHud(crown: import('@cycle-racing/shared').CrownState | null, localId: string | null): void {
    if (!this.crownHudBadge) this.crownHudBadge = this.root.querySelector('#hud-crown');
    if (!this.crownHudBadge) return;
    if (!crown || this.phase !== 'racing') {
      this.crownHudBadge.hidden = true;
      return;
    }
    this.crownHudBadge.hidden = false;
    const myScore = localId ? (crown.scores[localId] ?? 0) : 0;
    const frenzyTxt = crown.frenzy ? ` · ${t('crown.frenzy')}` : '';
    this.crownHudBadge.textContent = `👑 ${Math.ceil(crown.remainingSec)}s · ${myScore} pt${frenzyTxt}`;
    this.crownHudBadge.classList.toggle('is-frenzy', crown.frenzy);
  }

  public showHighlightBanner(captionKey: 'pileup' | 'photo_finish' | 'crown_steal' | 'air_chain', focusName: string, onDone: () => void): void {
    if (!this.highlightBanner) this.highlightBanner = this.root.querySelector('#highlight-banner');
    const cap = this.root.querySelector<HTMLElement>('#highlight-caption');
    const skip = this.root.querySelector<HTMLButtonElement>('#highlight-skip-btn');
    if (!this.highlightBanner || !cap || !skip) {
      onDone();
      return;
    }
    if (this.highlightTimer) clearTimeout(this.highlightTimer);
    this.highlightBanner.hidden = false;
    const title = t(`highlight.caption.${captionKey}` as MessageKey);
    cap.textContent = focusName ? `${title} · ${focusName}` : title;
    const finish = (): void => {
      if (this.highlightTimer) {
        clearTimeout(this.highlightTimer);
        this.highlightTimer = null;
      }
      if (this.highlightBanner) this.highlightBanner.hidden = true;
      onDone();
    };
    skip.onclick = finish;
    this.highlightTimer = setTimeout(finish, 4800);
  }

  private renderLobby(): void {
    const localPlayer = this.getLocalPlayer();
    const isHost = this.isLocalHost();
    const displayName = localPlayer?.name ?? this.identity?.name ?? '';
    const displayColor = localPlayer?.color ?? this.identity?.color ?? this.selectedColor;

    this.lobbyIdentityName.textContent = displayName || t('common.unnamed');
    this.lobbyIdentityDot.style.background = safeCssColor(displayColor);
    this.lobbyHostBadge.hidden = !isHost;

    this.renderPlayersList();
    this.renderLanInfo();
    this.syncVehicleSelect(localPlayer);
    this.syncConfigControls();
    this.renderMapVote(this.room?.mapVote ?? null, isHost);

    this.hostConfigEl.hidden = !isHost;
    this.configSummaryEl.hidden = isHost;

    this.startRaceBtn.hidden = !isHost;
    const readiness = getLobbyStartReadiness(this.room?.players ?? []);
    this.startRaceBtn.disabled = !isHost || !readiness.canStart;
    if (readiness.totalRacers < 1) {
      this.startRaceBtn.textContent = t('lobby.startRace');
      this.startRaceBtn.title = t('lobby.startNeedRacer');
    } else if (readiness.unreadyCount > 0) {
      this.startRaceBtn.textContent = t('lobby.waitingReady', {
        ready: readiness.guestsReady,
        total: readiness.guestsTotal,
      });
      this.startRaceBtn.title = t('lobby.startNeedAllReady', { count: readiness.unreadyCount });
    } else {
      this.startRaceBtn.textContent = t('lobby.startRace');
      this.startRaceBtn.title = t('lobby.startNow');
    }

    if (isHost) {
      this.guestHint.hidden = readiness.unreadyCount === 0;
      if (readiness.unreadyCount > 0) {
        this.guestHint.textContent = t('lobby.startNeedAllReady', { count: readiness.unreadyCount });
      }
    } else {
      const spectator = this.role === 'spectator' || localPlayer?.role === 'spectator';
      const localReady = this.pendingReady ?? localPlayer?.ready ?? false;
      this.guestHint.hidden = false;
      this.guestHint.textContent =
        !spectator && !localReady ? t('lobby.guestReadyHint') : t('lobby.guestHint');
    }

    this.updateReadyButton();
  }

  private updateReadyButton(): void {
    const localPlayer = this.getLocalPlayer();
    const isHost = this.isLocalHost();
    const spectator = this.role === 'spectator' || localPlayer?.role === 'spectator';
    const ready = this.pendingReady ?? localPlayer?.ready ?? false;
    this.readyBtn.hidden = isHost && !spectator;
    this.readyBtn.disabled = spectator;
    this.readyBtn.textContent = spectator
      ? t('lobby.spectating')
      : ready
        ? t('lobby.unready')
        : t('lobby.ready');
    this.readyBtn.classList.toggle('is-ready', !spectator && ready);
    this.readyBtn.setAttribute('aria-pressed', ready ? 'true' : 'false');
  }

  private renderPlayersList(): void {
    this.playersList.innerHTML = '';
    const players = this.room?.players ?? [];
    const racerCount = players.filter((player) => player.role === 'racer').length;
    const spectatorCount = players.length - racerCount;
    if (players.length === 0) {
      this.playersCountEl.textContent = t('lobby.waitingPlayers');
      const empty = document.createElement('div');
      empty.className = 'players-empty';
      empty.textContent = t('lobby.playersEmpty');
      this.playersList.appendChild(empty);
      return;
    }
    this.playersCountEl.textContent =
      spectatorCount > 0
        ? t('lobby.playersCountWithSpec', { racers: racerCount, spectators: spectatorCount })
        : racerCount === 1
          ? t('lobby.playersCountOne')
          : t('lobby.playersCount', { racers: racerCount });

    const localId = this.getLocalPlayerId();
    for (const player of players) {
      const card = document.createElement('div');
      card.className = 'player-card';
      card.dataset.playerId = player.id;
      const isLocal = localId !== null && player.id === localId;
      const color = safeCssColor(player.color);
      const isSpectator = player.role === 'spectator';
      const isHostReady = player.isHost && !isSpectator;
      const showReady = player.ready || isHostReady;
      if (isLocal) card.classList.add('is-local');
      if (player.isHost) card.classList.add('is-host');
      if (showReady) card.classList.add('is-ready');
      if (!player.connected) card.classList.add('is-disconnected');
      if (player.isAi) card.classList.add('is-ai');
      if (isSpectator) card.classList.add('is-spectator');
      card.style.setProperty('--player-color', color);

      const dot = document.createElement('span');
      dot.className = 'player-color-dot';
      dot.style.background = color;
      dot.setAttribute('aria-hidden', 'true');

      const main = document.createElement('div');
      main.className = 'player-main';

      const nameRow = document.createElement('div');
      nameRow.className = 'player-name-row';

      const nameEl = document.createElement('span');
      nameEl.className = 'player-name';
      nameEl.textContent = player.name || t('common.unnamed');
      nameRow.appendChild(nameEl);

      if (isLocal) nameRow.appendChild(makeBadge('local-badge', t('common.you')));
      if (player.isHost) {
        const crown = makeBadge('host-crown', '👑', t('common.host'));
        crown.setAttribute('aria-label', t('common.host'));
        nameRow.appendChild(crown);
      }
      if (player.isAi) nameRow.appendChild(makeBadge('ai-badge', `🤖 ${t('common.ai')}`));
      nameRow.appendChild(
        makeBadge(
          isSpectator ? 'role-badge role-spectator' : 'role-badge role-racer',
          isSpectator ? t('common.spectator') : t('common.racer'),
        ),
      );
      if (!player.connected) nameRow.appendChild(makeBadge('disconnected-badge', t('common.disconnected')));

      const tagRow = document.createElement('div');
      tagRow.className = 'player-tags';

      const deviceTag = document.createElement('span');
      deviceTag.className = 'tag device-tag';
      deviceTag.textContent = player.device === 'mobile' ? t('common.deviceMobile') : t('common.devicePc');
      tagRow.appendChild(deviceTag);

      const readyTag = document.createElement('span');
      readyTag.className = `tag ready-tag ${showReady ? 'is-ready' : 'is-not-ready'}`;
      readyTag.textContent = isHostReady
        ? t('lobby.hostReadyTag')
        : player.ready
          ? t('lobby.readyTag')
          : t('lobby.notReadyTag');
      tagRow.appendChild(readyTag);

      main.appendChild(nameRow);
      main.appendChild(tagRow);
      card.appendChild(dot);
      card.appendChild(main);

      const readyLight = document.createElement('span');
      readyLight.className = `player-ready-light ${showReady ? 'is-ready' : ''}`;
      readyLight.setAttribute('aria-hidden', 'true');
      card.appendChild(readyLight);

      if (this.room?.config.mode === 'team_battle' && !isSpectator) {
        const currentTeam: TeamId = player.team === 'blue' ? 'blue' : 'red';
        const teamBtn = document.createElement('button');
        teamBtn.type = 'button';
        teamBtn.className = `btn btn-small btn-ghost player-team-btn is-${currentTeam}`;
        teamBtn.textContent = currentTeam === 'red' ? t('team.red') : t('team.blue');
        const canToggle = isLocal || this.isLocalHost();
        teamBtn.disabled = !canToggle;
        teamBtn.addEventListener('click', () => {
          const nextTeam: TeamId = currentTeam === 'red' ? 'blue' : 'red';
          this.handlers.onSetTeam?.(nextTeam, player.id);
        });
        card.appendChild(teamBtn);
      }

      if (this.isLocalHost() && !isLocal && !player.isAi) {
        const kickBtn = document.createElement('button');
        kickBtn.type = 'button';
        kickBtn.className = 'btn btn-small btn-ghost player-kick-btn';
        kickBtn.textContent = t('lobby.kick');
        kickBtn.addEventListener('click', () => {
          this.handlers.onHostKick?.(player.id);
        });
        card.appendChild(kickBtn);
      }

      this.playersList.appendChild(card);
    }
  }

  private syncVehicleSelect(localPlayer: RoomPlayer | null): void {
    const spectator = this.role === 'spectator' || localPlayer?.role === 'spectator';
    if (this.vehicles.length === 0) {
      this.vehicleSelect.disabled = true;
    } else {
      this.vehicleSelect.disabled = spectator;
    }
    const target = localPlayer?.vehicleId || this.vehicles[0]?.id || '';
    if (target) this.syncSelectValue(this.vehicleSelect, target, target);
    this.renderVehicleStatBars(target);
    this.vehicleHint.hidden = !spectator;
    this.vehicleHint.textContent = spectator ? t('lobby.vehicleSpectatorHint') : '';
  }

  private syncSelectValue(select: CustomSelect, value: string, fallbackLabel?: string): void {
    select.setValue(value, fallbackLabel);
  }

  private getActiveConfig(): RoomConfig {
    return this.pendingConfig ?? this.room?.config ?? this.getDefaultConfig();
  }

  private syncConfigControls(): void {
    const config = this.getActiveConfig();
    this.syncSelectValue(
      this.modeSelect,
      config.mode ?? DEFAULT_GAME_MODE,
      this.getModeLabel(config.mode ?? DEFAULT_GAME_MODE),
    );
    this.syncSelectValue(this.trackSelect, config.trackId, config.trackId || t('lobby.defaultTrack'));
    const variant: LayoutVariant = config.layoutVariant ?? 'normal';
    this.syncSelectValue(this.variantSelect, variant, t(`variant.${variant}` as MessageKey));
    this.selectedMutators = new Set<MutatorId>(config.mutators ?? []);
    this.syncMutatorButtons();
    this.syncSelectValue(
      this.lapsSelect,
      String(config.laps),
      config.laps === 1 ? t('lobby.lapsValueOne') : t('lobby.lapsValue', { count: config.laps }),
    );
    this.syncSelectValue(
      this.fillSelect,
      String(config.fillToRacers),
      config.fillToRacers === 0
        ? t('lobby.fillOff')
        : t('lobby.fillCount', { count: config.fillToRacers }),
    );
    this.syncSelectValue(
      this.aiDifficultySelect,
      config.aiDifficulty,
      getAiDifficultyLabel(config.aiDifficulty),
    );
    if (this.itemsToggle.checked !== config.itemsEnabled) this.itemsToggle.checked = config.itemsEnabled;
    if (this.rubberbandToggle.checked !== config.rubberBand) this.rubberbandToggle.checked = config.rubberBand;
    const vsEnabled = config.vehicleStatsEnabled !== false;
    if (this.vehicleStatsToggle.checked !== vsEnabled) this.vehicleStatsToggle.checked = vsEnabled;
    const unlockAll = config.unlockAllCosmetics !== false;
    if (this.unlockAllCosmeticsToggle.checked !== unlockAll) {
      this.unlockAllCosmeticsToggle.checked = unlockAll;
    }
    if (unlockAll !== this.lastUnlockAllFlag) {
      this.lastUnlockAllFlag = unlockAll;
      this.refreshHatDropdowns();
    }
    this.maybeLoadCareerProgress();
    this.renderConfigSummary(config);
  }

  private renderConfigSummary(config: RoomConfig): void {
    this.configSummaryList.innerHTML = '';
    const track = this.tracks.find((item) => item.id === config.trackId);
    const entries: Array<[string, string]> = [
      [t('lobby.mode'), this.getModeLabel(config.mode)],
      [t('lobby.track'), getTrackName(config.trackId, track?.displayName ?? t('lobby.defaultTrack'))],
      [t('lobby.laps'), config.laps === 1 ? t('lobby.lapsValueOne') : t('lobby.lapsValue', { count: config.laps })],
      [t('lobby.itemsLabel'), config.itemsEnabled ? t('lobby.itemsOn') : t('lobby.itemsOff')],
      [
        t('lobby.vehicleStatsLabel'),
        config.vehicleStatsEnabled !== false ? t('lobby.vehicleStatsOn') : t('lobby.vehicleStatsOff'),
      ],
      [
        t('lobby.unlockAllCosmeticsLabel'),
        config.unlockAllCosmetics !== false
          ? t('lobby.unlockAllCosmeticsOn')
          : t('lobby.unlockAllCosmeticsOff'),
      ],
      [
        t('lobby.fillTargetShort'),
        config.fillToRacers === 0
          ? t('lobby.fillOff')
          : t('lobby.fillCountSummary', { count: config.fillToRacers }),
      ],
      [
        t('lobby.aiDifficulty'),
        config.fillToRacers === 0
          ? t('lobby.aiDifficultyOff')
          : getAiDifficultyLabel(config.aiDifficulty),
      ],
      [
        t('lobby.rubberBandLabel'),
        config.rubberBand ? t('lobby.rubberBandOn') : t('lobby.rubberBandOff'),
      ],
    ];
    for (const [label, value] of entries) {
      const li = document.createElement('li');
      li.className = 'config-summary-item';
      const labelEl = document.createElement('span');
      labelEl.className = 'summary-label';
      labelEl.textContent = label;
      const valueEl = document.createElement('span');
      valueEl.className = 'summary-value';
      valueEl.textContent = value;
      li.appendChild(labelEl);
      li.appendChild(valueEl);
      this.configSummaryList.appendChild(li);
    }
  }

  private readConfigFromControls(): RoomConfig {
    const base = this.room?.config ?? this.getDefaultConfig();
    const trackId = this.trackSelect.value || base.trackId || this.tracks[0]?.id || '';
    const lapsParsed = Number.parseInt(this.lapsSelect.value, 10);
    const laps = Number.isFinite(lapsParsed) ? lapsParsed : base.laps;
    const fillParsed = Number.parseInt(this.fillSelect.value, 10);
    const fillToRacers = Number.isFinite(fillParsed) ? fillParsed : base.fillToRacers;
    const difficultyValue = this.aiDifficultySelect.value;
    const aiDifficulty: AiDifficulty =
      difficultyValue === 'easy' || difficultyValue === 'medium' || difficultyValue === 'hard'
        ? difficultyValue
        : (base.aiDifficulty ?? DEFAULT_AI_DIFFICULTY);
    const modeValue = this.modeSelect.value;
    const mode: GameMode = GAME_MODES.includes(modeValue as GameMode) ? (modeValue as GameMode) : 'single';
    const rawVariant = this.variantSelect.value;
    const layoutVariant: LayoutVariant = LAYOUT_VARIANTS.includes(rawVariant as LayoutVariant)
      ? (rawVariant as LayoutVariant)
      : 'normal';
    return {
      trackId,
      laps,
      itemsEnabled: this.itemsToggle.checked,
      fillToRacers,
      rubberBand: this.rubberbandToggle.checked,
      aiDifficulty,
      vehicleStatsEnabled: this.vehicleStatsToggle.checked,
      unlockAllCosmetics: this.unlockAllCosmeticsToggle.checked,
      mode,
      gpTracks: this.tracks.length > 0 ? this.tracks.map((tr) => tr.id) : [...DEFAULT_GP_TRACKS],
      layoutVariant,
      mutators: [...this.selectedMutators],
    };
  }

  private syncMutatorButtons(): void {
    const chips = this.mutatorsGrid.querySelectorAll<HTMLButtonElement>('[data-mutator-id]');
    for (const chip of chips) {
      const id = chip.dataset.mutatorId as MutatorId | undefined;
      const active = id ? this.selectedMutators.has(id) : false;
      chip.classList.toggle('is-active', active);
      chip.setAttribute('aria-pressed', active ? 'true' : 'false');
    }
  }

  private renderMapVote(vote: MapVoteState | null, isHost: boolean): void {
    const showCard = Boolean(vote) || isHost;
    this.mapVoteCard.hidden = !showCard;
    this.mapVoteStartBtn.hidden = !isHost;
    if (this.mapVoteTickId !== null) {
      clearInterval(this.mapVoteTickId);
      this.mapVoteTickId = null;
    }
    this.mapVoteGrid.innerHTML = '';
    if (!vote) {
      this.mapVoteTimerEl.textContent = '';
      return;
    }
    const counts = new Map<string, number>();
    for (const cid of Object.values(vote.votes)) {
      counts.set(cid, (counts.get(cid) ?? 0) + 1);
    }
    const myVote = this.localPlayerId ? vote.votes[this.localPlayerId] : undefined;
    for (const c of vote.candidates) {
      const track = this.tracks.find((tr) => tr.id === c.trackId);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'vote-option-btn';
      if (myVote === c.id) btn.classList.add('is-selected');
      if (!vote.active && vote.winnerId === c.id) btn.classList.add('is-winner');
      btn.disabled = !vote.active;
      btn.dataset.candidateId = c.id;

      const title = document.createElement('span');
      title.textContent = getTrackName(c.trackId, track?.displayName ?? c.trackId);
      const badge = document.createElement('span');
      badge.className = 'vote-option-variant';
      badge.textContent = t(`variant.${c.layoutVariant}` as MessageKey);
      const count = document.createElement('span');
      count.className = 'vote-option-count';
      count.textContent = t('vote.votes', { count: counts.get(c.id) ?? 0 });
      btn.append(title, badge, count);
      this.mapVoteGrid.appendChild(btn);
    }
    const updateTimer = (): void => {
      if (!vote.active) {
        const winner = vote.candidates.find((c) => c.id === vote.winnerId);
        const wTrack = winner ? this.tracks.find((tr) => tr.id === winner.trackId) : undefined;
        this.mapVoteTimerEl.textContent = winner
          ? t('vote.winner', { track: getTrackName(winner.trackId, wTrack?.displayName ?? winner.trackId) })
          : '';
        return;
      }
      const left = Math.max(0, Math.ceil((vote.endsAtServerTime - Date.now()) / 1000));
      this.mapVoteTimerEl.textContent = t('vote.countdown', { sec: left });
    };
    updateTimer();
    if (vote.active) {
      this.mapVoteTickId = setInterval(updateTimer, 500);
    }
  }

  private emitConfigChange(): void {
    if (!this.isLocalHost()) return;
    const config = this.readConfigFromControls();
    this.pendingConfig = { ...config };
    this.handlers.onConfigChange({ ...config });
  }

  /* ---------------------------------------------------------------------- */
  /* LAN / QR                                                               */
  /* ---------------------------------------------------------------------- */

  private renderLanInfo(): void {
    const info = this.lanInfo;
    if (!info) {
      this.lanCard.hidden = true;
      return;
    }
    const url = (info.lanUrl ?? '').trim();
    const qr = (info.qrDataUrl ?? '').trim();
    const notice = (info.notice ?? '').trim();
    if (!url && !qr && !notice) {
      this.lanCard.hidden = true;
      return;
    }
    this.lanCard.hidden = false;

    if (qr) {
      if (this.lanQr.getAttribute('src') !== qr) this.lanQr.src = qr;
      this.lanQr.hidden = false;
      this.lanQrWrap.hidden = false;
    } else {
      this.lanQr.removeAttribute('src');
      this.lanQr.hidden = true;
      this.lanQrWrap.hidden = true;
    }

    this.lanUrlRow.hidden = false;
    this.lanUrl.textContent = url || t('lan.urlFallback');
    this.copyLanBtn.disabled = !url;

    let displayPort: number | string = info.port || 3000;
    if (url) {
      try {
        const parsed = new URL(url);
        displayPort = parsed.port || (parsed.protocol === 'https:' ? 443 : 80);
      } catch {
        // Keep backend port fallback when URL is malformed.
      }
    }
    this.lanNotice.textContent = t('lan.notice', { port: displayPort });

    const candidates = toArray<unknown>(info.candidates as unknown).filter(
      (value): value is string => typeof value === 'string' && value.trim().length > 0,
    );
    const candidatesText =
      candidates.length > 1 ? t('lan.candidates', { list: candidates.join(' · ') }) : '';
    this.lanCandidates.textContent = candidatesText;
    this.lanCandidates.hidden = !candidatesText;
  }

  private async handleCopyLan(): Promise<void> {
    if (this.disposed) return;
    const url = (this.lanInfo?.lanUrl ?? '').trim();
    if (!url) {
      this.showToast(t('lan.copyEmpty'), 'warn');
      return;
    }
    const ok = await this.copyTextToClipboard(url);
    if (this.disposed) return;
    if (ok) {
      this.setCopyButtonFeedback(t('lan.copied'));
    } else {
      this.showToast(t('lan.copyFailed'), 'warn');
    }
  }

  private async copyTextToClipboard(text: string): Promise<boolean> {
    try {
      const clipboard = typeof navigator !== 'undefined' ? navigator.clipboard : undefined;
      if (clipboard && typeof clipboard.writeText === 'function') {
        await clipboard.writeText(text);
        return true;
      }
    } catch {
      // fall through to legacy path
    }
    try {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.setAttribute('readonly', '');
      textarea.style.position = 'fixed';
      textarea.style.top = '-1000px';
      textarea.style.left = '-1000px';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.focus();
      textarea.select();
      textarea.setSelectionRange(0, text.length);
      const executed = typeof document.execCommand === 'function' ? document.execCommand('copy') : false;
      textarea.remove();
      return executed;
    } catch {
      return false;
    }
  }

  private setCopyButtonFeedback(label: string): void {
    if (this.copyFeedbackTimer !== null) {
      window.clearTimeout(this.copyFeedbackTimer);
      this.copyFeedbackTimer = null;
    }
    this.copyLanBtn.textContent = label;
    this.copyFeedbackTimer = window.setTimeout(() => {
      this.copyFeedbackTimer = null;
      if (!this.disposed) this.copyLanBtn.textContent = t('lan.copy');
    }, 1500);
  }

  /* ---------------------------------------------------------------------- */
  /* Phase / visibility                                                     */
  /* ---------------------------------------------------------------------- */

  private shouldAdoptRoomPhase(current: RoomPhase, incoming: RoomPhase): boolean {
    if (incoming === current) return false;
    if (incoming === 'results') return true;
    if (incoming === 'lobby') return current === 'results' || current === 'lobby';
    if (incoming === 'countdown') return current === 'lobby' || current === 'results';
    if (incoming === 'racing') return current === 'lobby' || current === 'countdown';
    return false;
  }

  private applyPhase(phase: RoomPhase): void {
    this.phase = phase;
    if (phase !== 'lobby') this.pendingReady = null;
    if (phase !== 'results') {
      this.resultsShown = false;
      this.resultsData = null;
    }
    if (phase === 'lobby' || phase === 'results') {
      this.countdownInfo = null;
      this.stopCountdownTicker();
      this.hideCountdown();
    }
    if (phase === 'lobby') {
      this.clearToast();
    }
    if (phase !== 'racing') {
      this.setSettingsOpen(false);
    }
    this.root.dataset.phase = phase;
  }

  private updateRootState(): void {
    const joined = this.identity !== null;
    this.root.dataset.phase = this.phase;
    this.root.dataset.role = this.role;
    this.root.dataset.joined = joined ? 'true' : 'false';
    this.root.dataset.screen = this.computeScreen();
    this.root.dataset.mobile = this.isMobile ? 'true' : 'false';
    this.root.dataset.touch = this.isTouch ? 'true' : 'false';
    this.root.dataset.connection = this.connectionState;
    this.root.dataset.settingsOpen = this.settingsOpen ? 'true' : 'false';
    this.root.dataset.steerMode = this.settings.mobileSteerMode;
    this.pcHintBoostLabel.textContent = this.phase === 'countdown' ? t('hint.launch') : t('hint.boost');
    if (this.hudCache.boosting === null) this.root.dataset.boosting = 'false';
  }

  private computeScreen(): Screen {
    if (this.identity === null) return 'join';
    if (this.phase === 'results' || this.resultsShown) return 'results';
    if (this.phase === 'lobby') return 'lobby';
    return 'race';
  }

  /* ---------------------------------------------------------------------- */
  /* HUD                                                                    */
  /* ---------------------------------------------------------------------- */

  private getTotalRacers(fallbackRank = 1): number {
    const room = this.room;
    const racerCount = room ? room.players.filter((player) => player.role === 'racer').length : 0;
    if (racerCount > 0) return Math.max(racerCount, Math.round(fallbackRank));
    // No room data yet: assume a full 8-rider grid so the HUD never reads "1 / 1" at boot.
    return Math.max(8, Math.round(fallbackRank));
  }

  private updateLapPlaceholder(): void {
    const laps = Math.max(1, Math.round(this.room?.config.laps ?? 1));
    const lapText = `1 / ${laps}`;
    if (this.hudCache.lap !== lapText) {
      this.hudCache.lap = lapText;
      this.hudLap.textContent = lapText;
    }
  }

  private resetItemSlotUi(
    chip: HTMLElement,
    icon: HTMLElement,
    label: HTMLElement,
    hint: HTMLElement,
    hintIcon: HTMLElement,
  ): void {
    chip.classList.add('is-empty');
    chip.classList.remove('has-item', 'is-rolling');
    hint.classList.remove('is-ready', 'is-rolling');
    hintIcon.textContent = '🎁';
    chip.style.removeProperty('--roll-progress');
    chip.dataset.itemId = '';
    icon.textContent = '🎁';
    label.textContent = t('hud.noItem');
    chip.setAttribute('aria-label', t('hud.noItemAria'));
  }

  private applyItemSlotUi(
    itemSlot: ItemSlotState,
    rollPct: number,
    isMystery: boolean,
    chip: HTMLElement,
    icon: HTMLElement,
    label: HTMLElement,
    hint: HTMLElement,
    hintIcon: HTMLElement,
  ): void {
    const activeItem = itemSlot.itemId;
    const meta = getItemMeta(activeItem);
    const hideDuringRoll = isMystery && itemSlot.mode === 'rolling';
    if (itemSlot.mode === 'ready' && meta && activeItem) {
      const displayLabel = itemSlot.charges > 1 ? `${meta.label} ×${itemSlot.charges}` : meta.label;
      chip.classList.remove('is-empty', 'is-rolling');
      chip.classList.add('has-item');
      hint.classList.add('is-ready');
      hint.classList.remove('is-rolling');
      hintIcon.textContent = meta.icon;
      chip.dataset.itemId = activeItem;
      icon.textContent = meta.icon;
      label.textContent = displayLabel;
      chip.setAttribute('aria-label', t('hud.heldItemAria', { item: displayLabel }));
      chip.style.removeProperty('--roll-progress');
    } else if (itemSlot.mode === 'rolling' && meta && activeItem) {
      chip.classList.remove('is-empty', 'has-item');
      chip.classList.add('is-rolling');
      hint.classList.remove('is-ready');
      hint.classList.add('is-rolling');
      hintIcon.textContent = hideDuringRoll ? '❓' : meta.icon;
      chip.dataset.itemId = hideDuringRoll ? '' : activeItem;
      icon.textContent = hideDuringRoll ? '❓' : meta.icon;
      label.textContent = hideDuringRoll ? t('hud.mysteryRolling') : t('hud.rolling');
      chip.setAttribute(
        'aria-label',
        hideDuringRoll ? t('hud.mysteryRolling') : t('hud.rollingAria', { item: meta.label }),
      );
      chip.style.setProperty('--roll-progress', `${rollPct}%`);
    } else {
      this.resetItemSlotUi(chip, icon, label, hint, hintIcon);
    }
  }

  private updateSnapshotHud(snapshot: LocalSnapshot, serverNow = 0): void {
    const totalRacers = this.getTotalRacers(snapshot.rank);
    const rankNum = Math.max(1, Math.min(totalRacers, Math.round(snapshot.rank || 1)));
    const rankText = `${rankNum} / ${totalRacers}`;
    if (rankText !== this.hudCache.rank) {
      this.hudCache.rank = rankText;
      this.hudRank.textContent = rankText;
    }
    const rankDelta = computeRankDelta(this.lastRank, rankNum, this.phase);
    if (rankDelta !== null) this.showRankDelta(rankDelta);
    this.lastRank = rankNum;

    const totalLapsRaw = snapshot.totalLaps > 0 ? snapshot.totalLaps : (this.room?.config.laps ?? 1);
    const totalLaps = Math.max(1, Math.round(totalLapsRaw));
    const lapNum = Math.min(totalLaps, Math.max(1, Math.round(snapshot.lap || 1)));
    const lapText = `${lapNum} / ${totalLaps}`;
    if (lapText !== this.hudCache.lap) {
      this.hudCache.lap = lapText;
      this.hudLap.textContent = lapText;
    }

    const raceStart = this.room?.raceStartedAtServerTime;
    if (this.phase === 'racing' && typeof raceStart === 'number' && Number.isFinite(raceStart)) {
      const elapsed = Math.max(0, serverNow - raceStart);
      this.hudTimer.textContent = formatRaceTimeMs(elapsed);
    } else if (typeof snapshot.currentLapMs === 'number' && snapshot.currentLapMs > 0) {
      this.hudTimer.textContent = formatRaceTimeMs(snapshot.currentLapMs);
    }

    const speedKmh = Number.isFinite(snapshot.speedKmh) ? snapshot.speedKmh : 0;
    const speedText = `${Math.max(0, Math.round(speedKmh))} km/h`;
    if (speedText !== this.hudCache.speed) {
      this.hudCache.speed = speedText;
      this.hudSpeed.textContent = speedText;
    }

    const energyRaw = Number.isFinite(snapshot.boostEnergy) ? snapshot.boostEnergy : 0;
    const energy = Math.min(100, Math.max(0, energyRaw));
    const pct = Math.round(energy);
    const ready = energy >= 30;
    const superSprintNow = (snapshot.superSprintTimer ?? 0) > 0;
    const boosting = snapshot.boosting === true || superSprintNow;
    if (
      pct !== this.hudCache.boostPct ||
      ready !== this.hudCache.boostReady ||
      boosting !== this.hudCache.boostBoosting
    ) {
      this.hudCache.boostPct = pct;
      this.hudCache.boostReady = ready;
      this.hudCache.boostBoosting = boosting;
      this.hudBoostFill.style.width = `${pct}%`;
      this.hudBoost.style.setProperty('--boost-pct', `${pct}%`);
      this.hudBoost.setAttribute('aria-valuenow', String(pct));
      this.hudBoost.dataset.value = String(pct);
      this.hudBoostText.textContent = String(pct);
      this.hudBoost.classList.toggle('is-ready', ready);
      this.hudBoost.classList.toggle('is-boosting', boosting);
      this.pcHintBoost.classList.toggle('is-ready', ready);
      this.pcHintBoost.classList.toggle('is-active', boosting);
      this.touchBoostBtn.classList.toggle('is-ready', ready);
      this.touchBoostBtn.classList.toggle('is-active', boosting);
    }

    const heldItem = snapshot.heldItem ?? null;
    const heldItem2 = snapshot.heldItem2 ?? null;
    const pendingItem = snapshot.pendingItem ?? null;
    const pendingSlot: 0 | 1 = snapshot.pendingItemSlot === 1 ? 1 : 0;
    const isMystery = (this.room?.config.mutators ?? []).includes('mystery_boxes');
    const itemSlot1 = computeItemSlotState(
      heldItem,
      pendingSlot === 0 ? pendingItem : null,
      snapshot.itemRollEndsAtServerTime ?? null,
      serverNow,
      snapshot.heldItemCharges ?? 1,
    );
    const itemSlot2 = computeItemSlotState(
      heldItem2,
      pendingSlot === 1 ? pendingItem : null,
      snapshot.itemRollEndsAtServerTime ?? null,
      serverNow,
      snapshot.heldItem2Charges ?? 1,
    );
    const rollPct1 = itemSlot1.rolling ? Math.round(itemSlot1.progress * 100) : 0;
    if (
      itemSlot1.key !== this.hudCache.itemId ||
      itemSlot1.rolling !== this.hudCache.itemRolling ||
      (itemSlot1.rolling && rollPct1 !== this.hudCache.itemRollPct)
    ) {
      this.hudCache.itemId = itemSlot1.key;
      this.hudCache.itemRolling = itemSlot1.rolling;
      this.hudCache.itemRollPct = rollPct1;
      this.applyItemSlotUi(
        itemSlot1,
        rollPct1,
        isMystery,
        this.hudItem,
        this.hudItemIcon,
        this.hudItemLabel,
        this.pcHintItem,
        this.pcHintItemIcon,
      );
    }
    const rollPct2 = itemSlot2.rolling ? Math.round(itemSlot2.progress * 100) : 0;
    if (
      itemSlot2.key !== this.hudCache.item2Id ||
      itemSlot2.rolling !== this.hudCache.item2Rolling ||
      (itemSlot2.rolling && rollPct2 !== this.hudCache.item2RollPct)
    ) {
      this.hudCache.item2Id = itemSlot2.key;
      this.hudCache.item2Rolling = itemSlot2.rolling;
      this.hudCache.item2RollPct = rollPct2;
      this.applyItemSlotUi(
        itemSlot2,
        rollPct2,
        isMystery,
        this.hudItem2,
        this.hudItem2Icon,
        this.hudItem2Label,
        this.pcHintItem2,
        this.pcHintItem2Icon,
      );
    }
    const anyReady = itemSlot1.mode === 'ready' || itemSlot2.mode === 'ready';
    const anyRolling = !anyReady && (itemSlot1.mode === 'rolling' || itemSlot2.mode === 'rolling');
    this.touchItemBtn.classList.toggle('has-item', anyReady);
    this.touchItemBtn.classList.toggle('is-rolling', anyRolling);

    const posture = typeof snapshot.posture === 'string' ? snapshot.posture : '';
    if (posture !== this.hudCache.posture) {
      this.hudCache.posture = posture;
      if (posture) this.root.dataset.posture = posture;
      else delete this.root.dataset.posture;
    }

    if (boosting !== this.hudCache.boosting) {
      this.hudCache.boosting = boosting;
      this.root.dataset.boosting = boosting ? 'true' : 'false';
    }

    // Phase 2 status chips & screen-edge effects (drafting / shield / spin / crosswind).
    const drafting = snapshot.drafting === true;
    const shielded = (snapshot.shieldTimer ?? 0) > 0;
    const spinning = (snapshot.spinTimer ?? 0) > 0;
    const crosswind = (snapshot.crosswindTimer ?? 0) > 0;
    const superSprint = (snapshot.superSprintTimer ?? 0) > 0;
    this.root.dataset.drafting = drafting ? 'true' : 'false';
    this.root.dataset.shield = shielded ? 'true' : 'false';
    this.root.dataset.spin = spinning ? 'true' : 'false';
    this.root.dataset.crosswind = crosswind ? 'true' : 'false';
    let status = '';
    let statusClass = '';
    if (spinning) {
      status = t('hud.statusSpin');
      statusClass = 'is-danger';
    } else if (crosswind) {
      status = t('hud.statusCrosswind');
      statusClass = 'is-danger';
    } else if (shielded) {
      status = t('hud.statusShield');
      statusClass = 'is-shield';
    } else if (superSprint) {
      status = t('hud.statusSuperSprint');
      statusClass = 'is-sprint';
    } else if (drafting) {
      status = t('hud.statusDraft');
      statusClass = 'is-draft';
    }
    if (status !== this.hudCache.status) {
      this.hudCache.status = status;
      this.hudStatus.hidden = status.length === 0;
      this.hudStatus.textContent = status;
      this.hudStatus.className = `hud-status ${statusClass}`;
    }
  }

  private showRankDelta(delta: number): void {
    if (delta === 0) return;
    const up = delta > 0;
    this.hudRankDelta.textContent = up ? `▲ ${delta}` : `▼ ${Math.abs(delta)}`;
    this.hudRankDelta.className = `hud-rank-delta is-visible ${up ? 'is-up' : 'is-down'}`;
    if (this.rankDeltaTimer !== null) window.clearTimeout(this.rankDeltaTimer);
    this.rankDeltaTimer = window.setTimeout(() => {
      this.rankDeltaTimer = null;
      if (this.disposed) return;
      this.hudRankDelta.className = 'hud-rank-delta';
    }, 1200);
  }

  /* ---------------------------------------------------------------------- */
  /* Countdown                                                              */
  /* ---------------------------------------------------------------------- */

  private estimateServerNow(): number {
    const anchor = this.clockAnchor;
    if (!anchor) return 0;
    return anchor.serverNow + (performance.now() - anchor.perfNow);
  }

  private startCountdownTicker(): void {
    if (this.countdownTimer !== null) return;
    this.countdownTimer = window.setInterval(() => {
      if (this.disposed || !this.countdownInfo) {
        this.stopCountdownTicker();
        return;
      }
      if (!this.clockAnchor) return;
      this.updateCountdown(this.estimateServerNow());
    }, 100);
  }

  private stopCountdownTicker(): void {
    if (this.countdownTimer !== null) {
      window.clearInterval(this.countdownTimer);
      this.countdownTimer = null;
    }
  }

  private showCountdownKey(key: CountdownKey): void {
    if (this.countdownVisible && this.lastCountdownKey === key) return;
    this.countdownVisible = true;
    this.lastCountdownKey = key;
    this.countdownOverlay.hidden = false;
    this.countdownOverlay.dataset.state = key;
    this.countdownOverlay.className = `countdown-overlay countdown-${key} is-visible`;
    this.cancelCountdownBtn.hidden = !this.isLocalHost() || key === 'go';
    this.countdownNumber.className = 'countdown-number';
    this.countdownNumber.textContent = key === 'go' ? 'GO!' : key;
    void this.countdownNumber.offsetWidth;
    this.countdownNumber.classList.add(`countdown-${key}`);
  }

  private hideCountdown(): void {
    if (!this.countdownVisible && this.countdownOverlay.hidden) return;
    this.countdownVisible = false;
    this.lastCountdownKey = null;
    this.countdownOverlay.hidden = true;
    this.countdownOverlay.className = 'countdown-overlay';
    this.countdownOverlay.dataset.state = 'hidden';
    this.countdownNumber.className = 'countdown-number';
    this.countdownNumber.textContent = '';
  }

  private updateCountdown(serverNow: number): void {
    const info = this.countdownInfo;
    if (!info) {
      this.hideCountdown();
      return;
    }
    if (!this.clockAnchor) return;
    const remaining = info.startAtServerTime - serverNow;
    if (remaining > 0) {
      const digit = Math.min(3, Math.max(1, Math.ceil(remaining / 1000)));
      this.showCountdownKey(String(digit) as CountdownKey);
    } else if (remaining >= -700) {
      this.showCountdownKey('go');
    } else {
      this.stopCountdownTicker();
      this.hideCountdown();
      this.countdownInfo = null;
    }
  }

  /* ---------------------------------------------------------------------- */
  /* Toast                                                                  */
  /* ---------------------------------------------------------------------- */

  private clearToastTimers(): void {
    if (this.toastHideTimer !== null) {
      window.clearTimeout(this.toastHideTimer);
      this.toastHideTimer = null;
    }
    if (this.toastNextTimer !== null) {
      window.clearTimeout(this.toastNextTimer);
      this.toastNextTimer = null;
    }
  }

  private clearToast(): void {
    this.clearToastTimers();
    this.toastQueue = [];
    this.toastActive = null;
    this.toastBanner.classList.remove('is-visible');
    this.toastBanner.textContent = '';
    this.toastBanner.className = 'toast-banner';
  }

  private displayNextToast(): void {
    this.clearToastTimers();
    const next = this.toastQueue.shift() ?? null;
    if (!next) {
      this.toastActive = null;
      return;
    }
    this.toastActive = next;
    this.toastBanner.className = `toast-banner toast-${next.kind}`;
    this.toastBanner.textContent = next.message;
    void this.toastBanner.offsetWidth;
    this.toastBanner.classList.add('is-visible');
    this.toastHideTimer = window.setTimeout(() => {
      this.toastHideTimer = null;
      if (this.disposed) return;
      this.toastBanner.classList.remove('is-visible');
      this.toastNextTimer = window.setTimeout(() => {
        this.toastNextTimer = null;
        if (this.disposed) return;
        this.toastActive = null;
        if (this.toastQueue.length > 0) {
          this.displayNextToast();
        } else {
          this.toastBanner.textContent = '';
          this.toastBanner.className = 'toast-banner';
        }
      }, 240);
    }, 1800);
  }

  /* ---------------------------------------------------------------------- */
  /* Settings                                                               */
  /* ---------------------------------------------------------------------- */

  private applyUserSettings(patch: Partial<UiSettings>): void {
    const next: UiSettings = { ...this.settings };
    let changed = false;
    if (isQualityTier(patch.quality) && patch.quality !== next.quality) {
      next.quality = patch.quality;
      changed = true;
    }
    if (typeof patch.autoCruise === 'boolean' && patch.autoCruise !== next.autoCruise) {
      next.autoCruise = patch.autoCruise;
      changed = true;
    }
    if (isSteerMode(patch.mobileSteerMode) && patch.mobileSteerMode !== next.mobileSteerMode) {
      next.mobileSteerMode = patch.mobileSteerMode;
      changed = true;
    }
    if (typeof patch.soundEnabled === 'boolean' && patch.soundEnabled !== next.soundEnabled) {
      next.soundEnabled = patch.soundEnabled;
      changed = true;
    }
    if (
      typeof patch.masterVolume === 'number' &&
      Number.isFinite(patch.masterVolume) &&
      patch.masterVolume !== next.masterVolume
    ) {
      next.masterVolume = Math.min(1, Math.max(0, patch.masterVolume));
      changed = true;
    }
    if (typeof patch.bgmEnabled === 'boolean' && patch.bgmEnabled !== next.bgmEnabled) {
      next.bgmEnabled = patch.bgmEnabled;
      changed = true;
    }
    if (
      typeof patch.bgmVolume === 'number' &&
      Number.isFinite(patch.bgmVolume) &&
      patch.bgmVolume !== next.bgmVolume
    ) {
      next.bgmVolume = Math.min(1, Math.max(0, patch.bgmVolume));
      changed = true;
    }
    if (isBgmTrackMode(patch.bgmTrackMode) && patch.bgmTrackMode !== next.bgmTrackMode) {
      next.bgmTrackMode = patch.bgmTrackMode;
      changed = true;
    }
    this.settings = next;
    this.syncSettingsUi();
    if (changed) {
      this.handlers.onSettingsChange(this.getSettings());
    }
  }

  private syncSettingsUi(): void {
    const quality = this.settings.quality;
    if (this.qualitySelect.value !== quality) this.qualitySelect.value = quality;
    if (this.autocruiseToggle.checked !== this.settings.autoCruise) {
      this.autocruiseToggle.checked = this.settings.autoCruise;
    }
    const mode = this.settings.mobileSteerMode;
    if (this.steerModeSelect.value !== mode) this.steerModeSelect.value = mode;
    if (this.soundToggle.checked !== this.settings.soundEnabled) {
      this.soundToggle.checked = this.settings.soundEnabled;
    }
    const volumePct = String(Math.round(this.settings.masterVolume * 100));
    if (this.volumeSlider.value !== volumePct) this.volumeSlider.value = volumePct;
    if (this.bgmToggle.checked !== this.settings.bgmEnabled) {
      this.bgmToggle.checked = this.settings.bgmEnabled;
    }
    const bgmVolPct = String(Math.round(this.settings.bgmVolume * 100));
    if (this.bgmVolumeSlider.value !== bgmVolPct) this.bgmVolumeSlider.value = bgmVolPct;
    if (this.bgmModeSelect.value !== this.settings.bgmTrackMode) {
      this.bgmModeSelect.value = this.settings.bgmTrackMode;
    }
    const bgmActive = this.settings.soundEnabled && this.settings.bgmEnabled;
    for (const btn of [this.bgmBtn, this.globalBgmBtn]) {
      btn.textContent = bgmActive ? '🎵' : '🔇';
      btn.setAttribute('aria-pressed', bgmActive ? 'true' : 'false');
      btn.classList.toggle('is-muted', !bgmActive);
    }

    this.pcHintCruiseLabel.textContent = this.settings.autoCruise
      ? t('hint.cruiseOn')
      : t('hint.cruiseOff');
    this.pcHintCruise.classList.toggle('is-active', this.settings.autoCruise);
    this.renderHdCacheRow();

    const previousMode = this.mobileControls.dataset.steerMode;
    this.mobileControls.dataset.steerMode = mode;
    this.root.dataset.steerMode = mode;
    if (previousMode !== mode) this.resetJoystickKnob();
  }

  private resetJoystickKnob(): void {
    this.touchStickKnob.style.transform = '';
    this.touchStickKnob.classList.remove('is-active');
    const joystick = this.mobileControls.querySelector<HTMLElement>('[data-touch-joystick="true"]');
    if (joystick) joystick.classList.remove('is-active');
  }

  private setSettingsOpen(open: boolean): void {
    if (!open && !this.settingsOpen) return;
    if (!open) closeAnyOpenCustomSelect();
    this.settingsOpen = open;
    this.settingsDrawer.hidden = !open;
    this.settingsBackdrop.hidden = !open;
    this.settingsDrawer.classList.toggle('is-open', open);
    this.settingsBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    this.globalSettingsBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    this.root.dataset.settingsOpen = open ? 'true' : 'false';
    if (open) {
      this.syncSettingsUi();
      this.handlers.onSettingsOpen?.();
    }
  }

  /* ---------------------------------------------------------------------- */
  /* Results                                                                */
  /* ---------------------------------------------------------------------- */

  private renderResults(): void {
    this.renderResultsSubtitle();
    this.renderRankings();
    this.renderAwards();
    this.syncResultsActions();
  }

  private renderResultsSubtitle(): void {
    const room = this.room;
    if (!room) {
      this.resultsSubtitle.textContent = '';
      return;
    }
    const trackId = room.activeTrackId || room.config.trackId;
    const track = this.tracks.find((item) => item.id === trackId);
    const trackLabel = getTrackName(trackId, track?.displayName ?? trackId ?? '');
    const parts: string[] = [];
    if (trackLabel) parts.push(t('results.trackPrefix', { track: trackLabel }));
    parts.push(room.config.laps === 1 ? t('lobby.lapsValueOne') : t('lobby.lapsValue', { count: room.config.laps }));
    const cup = this.resultsData?.cup ?? room.cup;
    if (cup) {
      parts.push(
        cup.finished
          ? t('results.cupFinal')
          : t('results.cupRound', { round: cup.roundIndex + 1, total: cup.totalRounds }),
      );
    }
    const tb = this.resultsData?.teamBattle;
    if (tb) {
      const key = tb.winner === 'red' ? 'team.redWin' : tb.winner === 'blue' ? 'team.blueWin' : 'team.draw';
      parts.push(`${t(key)} (${tb.red}:${tb.blue})`);
    }
    this.resultsSubtitle.textContent = parts.join(' · ');

    this.cupStandingsList.innerHTML = '';
    if (cup && cup.standings.length > 0) {
      this.resultsCupSection.hidden = false;
      for (const st of cup.standings) {
        const li = document.createElement('li');
        li.className = 'cup-standing-row';
        const rank = document.createElement('span');
        rank.className = 'cup-rank';
        rank.textContent = st.rank <= 3 ? ['🥇', '🥈', '🥉'][st.rank - 1]! : `#${st.rank}`;
        const name = document.createElement('span');
        name.className = 'cup-name';
        name.textContent = st.name;
        const delta = document.createElement('span');
        delta.className = 'cup-delta';
        delta.textContent = t('results.pointsDelta', { pts: st.lastRoundPoints });
        const pts = document.createElement('strong');
        pts.className = 'cup-points';
        pts.textContent = `${st.totalPoints}`;
        li.append(rank, name, delta, pts);
        this.cupStandingsList.appendChild(li);
      }
    } else {
      this.resultsCupSection.hidden = true;
    }
  }

  private renderRankings(): void {
    this.rankingsList.innerHTML = '';
    const rows = this.resultsData?.rankings ?? [];
    if (rows.length === 0) {
      const empty = document.createElement('li');
      empty.className = 'ranking-empty';
      empty.textContent = this.resultsData ? t('results.empty') : t('results.loading');
      this.rankingsList.appendChild(empty);
      return;
    }
    const medals: Record<number, string> = { 1: '🥇', 2: '🥈', 3: '🥉' };
    const localId = this.getLocalPlayerId();
    const sorted = [...rows].sort((a, b) => {
      const rankA = Number.isFinite(a.rank) && a.rank > 0 ? a.rank : 999;
      const rankB = Number.isFinite(b.rank) && b.rank > 0 ? b.rank : 999;
      return rankA - rankB;
    });

    sorted.forEach((row, index) => {
      const rank = Number.isFinite(row.rank) && row.rank > 0 ? Math.round(row.rank) : index + 1;
      const li = document.createElement('li');
      li.className = 'ranking-row';
      li.dataset.rank = String(rank);
      li.dataset.playerId = row.playerId;
      if (rank <= 3) li.classList.add(`rank-${rank}`, 'is-podium');
      if (localId !== null && row.playerId === localId) li.classList.add('is-local');
      if (row.disconnected) li.classList.add('is-disconnected');

      const rankEl = document.createElement('span');
      rankEl.className = 'ranking-rank';
      rankEl.textContent = medals[rank] ?? `#${rank}`;

      const dot = document.createElement('span');
      dot.className = 'ranking-color-dot';
      dot.style.background = safeCssColor(row.color);
      dot.setAttribute('aria-hidden', 'true');

      const nameWrap = document.createElement('span');
      nameWrap.className = 'ranking-name-wrap';

      const nameEl = document.createElement('span');
      nameEl.className = 'ranking-name';
      nameEl.textContent = row.name || t('common.unnamed');
      nameWrap.appendChild(nameEl);

      if (row.isAi) nameWrap.appendChild(makeBadge('ai-badge', `🤖 ${t('common.ai')}`));
      if (localId !== null && row.playerId === localId) nameWrap.appendChild(makeBadge('local-badge', t('common.you')));
      if (row.disconnected) nameWrap.appendChild(makeBadge('disconnected-badge', t('common.disconnected')));

      const timeEl = document.createElement('span');
      timeEl.className = 'ranking-time';
      if (row.finishTimeMs != null && Number.isFinite(row.finishTimeMs)) {
        timeEl.textContent = `${(row.finishTimeMs / 1000).toFixed(1)} s`;
      } else {
        timeEl.textContent = t('results.dnf');
        timeEl.classList.add('is-dnf');
      }

      const speedEl = document.createElement('span');
      speedEl.className = 'ranking-speed';
      const maxSpeed = Number.isFinite(row.maxSpeedKmh) ? Math.round(row.maxSpeedKmh) : 0;
      const metaParts = [t('results.topSpeed', { speed: maxSpeed })];
      if (typeof row.bestLapMs === 'number' && row.bestLapMs > 0) {
        metaParts.push(t('results.bestLap', { time: formatRaceTimeMs(row.bestLapMs) }));
      }
      if (typeof row.pointsEarned === 'number' && row.pointsEarned > 0) {
        metaParts.push(t('results.pointsDelta', { pts: row.pointsEarned }));
      }
      speedEl.textContent = metaParts.join(' · ');

      li.appendChild(rankEl);
      li.appendChild(dot);
      li.appendChild(nameWrap);
      li.appendChild(timeEl);
      li.appendChild(speedEl);
      this.rankingsList.appendChild(li);
    });
  }

  private renderAwards(): void {
    this.awardsList.innerHTML = '';
    const awards = this.resultsData?.awards ?? [];
    if (awards.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'award-empty';
      empty.textContent = this.resultsData ? t('results.awardsEmpty') : t('results.awardsLoading');
      this.awardsList.appendChild(empty);
      return;
    }
    for (const award of awards) {
      const card = document.createElement('article');
      card.className = 'award-card';
      card.dataset.awardId = award.id;
      const localized = getAwardDisplay(award);

      const title = document.createElement('h4');
      title.className = 'award-title';
      title.textContent = localized.title;

      const player = document.createElement('span');
      player.className = 'award-player';
      player.textContent = award.playerName || '';

      const desc = document.createElement('p');
      desc.className = 'award-desc';
      desc.textContent = localized.description;

      const value = document.createElement('span');
      value.className = 'award-value';
      value.textContent = localized.valueLabel;

      card.appendChild(title);
      card.appendChild(player);
      card.appendChild(desc);
      card.appendChild(value);
      this.awardsList.appendChild(card);
    }
  }

  private syncResultsActions(): void {
    const isHost = this.isLocalHost();
    const spectator = this.role === 'spectator';
    const cup = this.resultsData?.cup ?? this.room?.cup;
    const nextRound = Boolean(cup && !cup.finished);
    this.rematchBtn.textContent = nextRound ? t('results.nextRound') : t('results.rematch');
    this.rematchBtn.hidden = !isHost;
    this.returnLobbyBtn.hidden = !isHost;
    this.resultsGuestHint.hidden = isHost || spectator;
    this.resultsSpectatorHint.hidden = !spectator;
  }

  /* ---------------------------------------------------------------------- */
  /* Orientation / touch                                                    */
  /* ---------------------------------------------------------------------- */

  private refreshTouchMode(): void {
    const coarse =
      typeof window.matchMedia === 'function' ? window.matchMedia('(pointer: coarse)').matches : false;
    const hasTouchPoints = typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0;
    const narrowTouch = hasTouchPoints && window.innerWidth <= 1024;
    const touch = this.isMobile || this.device === 'mobile' || coarse || narrowTouch;
    this.isTouch = touch;
    if (document.body) document.body.classList.toggle('is-touch', touch);
    this.root.dataset.touch = touch ? 'true' : 'false';
  }
}
