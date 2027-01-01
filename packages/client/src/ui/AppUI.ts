import '../styles/main.css';
import {
  TEAM_COLORS,
  ALLOWED_LAPS,
  FILL_TO_RACERS_OPTIONS,
  AI_DIFFICULTIES,
  AI_DIFFICULTY_LABELS,
  DEFAULT_AI_DIFFICULTY,
  DEFAULT_TRACK_ID,
  DEFAULT_VEHICLE_ID,
  ITEM_IDS,
  type AiDifficulty,
  type AssetCatalog,
  type ItemId,
  type PartyAward,
  type Posture,
  type RaceResultRow,
  type RoomConfig,
  type RoomPhase,
  type RoomState,
  type PlayerRole,
} from '@cycle-racing/shared';
import type { QualityTier } from '../engine/TrackScene';
import {
  BGM_TRACK_LABELS,
  BGM_TRACK_MODES,
  isBgmTrackMode,
  type BgmTrackMode,
} from '../audio/BgmPlayer';
import { isFullscreenActive, isFullscreenSupported, onFullscreenChange, toggleFullscreen } from './fullscreen';
import { CustomSelect, closeAnyOpenCustomSelect } from './CustomSelect';
import { MiniMap, type MiniMapRacer } from './MiniMap';
import { computeItemSlotState, computeRankDelta } from './hudState';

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
  onReady(ready: boolean): void;
  onConfigChange(config: RoomConfig): void;
  onStartRace(): void;
  onRematch(): void;
  onReturnToLobby(): void;
  onCycleSpectator(): void;
  onSettingsChange(settings: UiSettings): void;
  onPreviewChange?(preview: { vehicleId: string; color: string; hatId: string | null }): void;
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
    heldItem: ItemId | null;
    pendingItem?: ItemId | null;
    itemRollEndsAtServerTime?: number | null;
    superSprintTimer?: number;
    drafting?: boolean;
    shieldTimer?: number;
    spinTimer?: number;
    crosswindTimer?: number;
    s?: number;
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
type RaceResult = { rankings: RaceResultRow[]; awards: PartyAward[] };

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
  perf: string;
  rankDelta: string;
  status: string;
  posture: string;
  boosting: boolean | null;
}

const FUN_NAMES: readonly string[] = [
  '追风少年',
  '香蕉骑士',
  '摇车之王',
  '尾流猎人',
  '氮气小王子',
  '弯道超车王',
  '不掉链车神',
  '冲线小旋风',
  '道具大魔王',
  '破风小可爱',
  '极速小蜗牛',
  '终点线杀手',
  '轮胎冒火星',
  '铃铛响叮当',
  '山坡飞人',
  '快乐踩踏者',
  '风火轮少侠',
  '加速度达人',
  '车把指挥官',
  '最后一圈王',
  '彩虹冲刺者',
  '车库小霸王',
];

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

const ITEM_META: Record<ItemId, { label: string; icon: string }> = {
  energy_drink: { label: '功能能量水壶', icon: '💧' },
  banana_peel: { label: '香蕉皮', icon: '🍌' },
  traffic_cone: { label: '路障雪糕筒', icon: '🚧' },
  crosswind_gust: { label: '横风干扰', icon: '🌪️' },
  aero_shield: { label: '破风护盾', icon: '🛡️' },
  slipstream_magnet: { label: '超能吸风钩', icon: '🧲' },
};

const KNOWN_ITEM_IDS: readonly string[] = (() => {
  const ids = toArray<unknown>(ITEM_IDS as unknown).filter((v): v is string => typeof v === 'string');
  return ids.length > 0 ? ids : Object.keys(ITEM_META);
})();

const HAT_LABELS: Record<string, string> = {
  hat_crown: '皇冠 👑',
  hat_cap: '鸭舌帽 🧢',
  hat_helmet: '骑行头盔 ⛑️',
  hat_bunny: '兔耳发箍 🐰',
};

const DEFAULT_LAN_NOTICE =
  '若手机扫码无法访问，请确认手机与电脑连接同一 Wi-Fi，并关闭路由器 AP 隔离 / 允许防火墙放行端口。';

const WECHAT_BANNER_TEXT = '请点击右上角…选择「在浏览器打开」以获得更流畅的全屏游戏体验';

const CONNECTION_LABELS: Record<ConnectionState, string> = {
  connecting: '连接中…',
  connected: '已连接',
  disconnected: '连接已断开',
  reconnecting: '重连中…',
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
    const fallbackLabel = HAT_LABELS[id] ?? (pretty || id);
    list.push({ id, label: displayName ?? fallbackLabel });
  }
  return list;
}

function getItemMeta(id: ItemId | null): { label: string; icon: string } | null {
  if (!id) return null;
  if (!KNOWN_ITEM_IDS.includes(id)) return { label: id, icon: '🎁' };
  const meta = ITEM_META[id] as { label: string; icon: string } | undefined;
  return meta ?? { label: id, icon: '🎁' };
}

function isQualityTier(value: unknown): value is QualityTier {
  return value === 'high' || value === 'medium' || value === 'low';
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
  ].join('|');
}

const KEYBOARD_ICON_SVG = `<svg class="pc-inline-icon" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="5" width="20" height="14" rx="3"/><path d="M6 9h.01M10 9h.01M14 9h.01M18 9h.01M6 13h.01M10 13h.01M14 13h.01M18 13h.01M8 16h8"/></svg>`;
const GAMEPAD_ICON_SVG = `<svg class="pc-inline-icon" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="7" width="20" height="11" rx="5"/><path d="M7 12.5h3M8.5 11v3M15.5 11.5h.01M17.5 13.5h.01"/></svg>`;
const BOLT_ICON_SVG = `<svg class="pc-inline-icon pc-bolt-icon" viewBox="0 0 24 24" width="15" height="15" fill="currentColor" aria-hidden="true"><path d="M13.2 2L4.5 13.4h6.1L9.8 22l9.7-12h-6.3L13.2 2z"/></svg>`;

const SHELL_HTML = `
<div id="connection-status" class="connection-status" data-state="connecting" role="status" aria-live="polite">
  <span class="conn-dot" aria-hidden="true"></span>
  <span id="connection-status-text">连接中…</span>
</div>

<div id="global-actions" class="global-actions">
  <button id="global-bgm-btn" class="global-settings-btn global-action-btn" type="button" aria-label="背景音乐" aria-pressed="true" title="背景音乐 (M)">🎵</button>
  <button id="global-fullscreen-btn" class="global-settings-btn global-action-btn" type="button" aria-label="全屏模式" aria-pressed="false" title="全屏模式 (F)">⛶</button>
  <button id="global-settings-btn" class="global-settings-btn global-action-btn" type="button" aria-label="设置" aria-expanded="false" title="设置">⚙️</button>
</div>

<section id="join-panel" class="panel join-panel" aria-label="加入房间">
  <div class="join-card glass-card">
    <div class="brand">
      <div class="brand-badge" aria-hidden="true">🚴</div>
      <h1 class="brand-title">Cycle Racing 局域网派对</h1>
      <p class="brand-subtitle">同一 Wi-Fi 扫码即玩 · 吸尾流、摇车冲刺、道具互坑，和朋友们来一场街机自行车派对！</p>
    </div>

    <div class="field">
      <label class="field-label" for="nickname-input">昵称</label>
      <div class="nickname-row">
        <input id="nickname-input" class="text-input" type="text" maxlength="24" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="输入昵称（留空随机）" />
        <button id="random-name-btn" type="button" class="btn btn-ghost random-name-btn">🎲 随机</button>
      </div>
    </div>

    <div class="field">
      <span class="field-label">车队配色</span>
      <div id="color-swatches" class="color-swatches" role="group" aria-label="车队配色"></div>
    </div>

    <div class="field">
      <label class="field-label" for="hat-select">车手头饰</label>
      <button id="hat-select" type="button" class="select-input"></button>
    </div>

    <div class="join-meta">
      <span id="device-badge" class="device-badge">🖥 PC 端</span>
      <span id="join-connection" class="conn-indicator" data-state="connecting">
        <span class="conn-dot" aria-hidden="true"></span>
        <span id="join-connection-text">连接中…</span>
      </span>
    </div>

    <button type="button" class="btn btn-primary btn-join" data-testid="join-btn">加入房间</button>
    <p class="join-tip">局域网联机 · 最多 8 人同场 · 手机横竖屏均可游玩</p>
  </div>
</section>

<section id="lobby-panel" class="panel lobby-panel" aria-label="房间大厅">
  <div class="lobby-layout">
    <aside class="lobby-side">
      <div id="lan-card" class="glass-card lan-card" hidden>
        <h2 class="card-title">📡 扫码加入</h2>
        <div id="lan-qr-wrap" class="lan-qr-wrap">
          <img id="lan-qr" class="lan-qr" alt="局域网二维码" />
        </div>
        <div id="lan-url-row" class="lan-url-row">
          <code id="lan-url" class="lan-url"></code>
          <button id="copy-lan-btn" type="button" class="btn btn-small btn-ghost copy-lan-btn">复制链接</button>
        </div>
        <p id="lan-notice" class="lan-notice"></p>
        <p id="lan-candidates" class="lan-candidates" hidden></p>
      </div>

      <div class="glass-card lobby-identity-card">
        <div class="lobby-identity">
          <span id="lobby-identity-dot" class="color-dot" aria-hidden="true"></span>
          <span id="lobby-identity-name" class="lobby-identity-name">未命名车手</span>
          <span id="lobby-host-badge" class="badge host-badge" hidden>👑 房主</span>
        </div>
        <div id="lobby-connection" class="conn-indicator" data-state="connecting">
          <span class="conn-dot" aria-hidden="true"></span>
          <span id="lobby-connection-text">连接中…</span>
        </div>
      </div>
    </aside>

    <main class="lobby-main">
      <header class="lobby-header">
        <h2 class="lobby-title">房间大厅</h2>
        <span id="players-count" class="players-count">等待玩家加入…</span>
      </header>

      <div class="glass-card players-card">
        <div class="card-head">
          <h3 class="card-title">玩家列表</h3>
          <span class="card-hint">房主可随时发车</span>
        </div>
        <div id="players-list" class="players-list"></div>
      </div>

      <div class="glass-card vehicle-card">
        <div class="vehicle-row">
          <label class="field-label" for="vehicle-select">选择爱车</label>
          <button id="vehicle-select" type="button" class="select-input"></button>
        </div>
        <p id="vehicle-hint" class="hint-text" hidden></p>
      </div>

      <div id="host-config" class="glass-card host-config" hidden>
        <h3 class="card-title">房间配置（房主）</h3>
        <div class="config-grid">
          <label class="config-field" for="track-select">
            <span class="config-label">赛道</span>
            <button id="track-select" type="button" class="select-input"></button>
          </label>
          <label class="config-field" for="laps-select">
            <span class="config-label">圈数</span>
            <button id="laps-select" type="button" class="select-input"></button>
          </label>
          <label class="config-field" for="fill-select">
            <span class="config-label">AI补位目标人数</span>
            <button id="fill-select" type="button" class="select-input"></button>
          </label>
          <label class="config-field" for="ai-difficulty-select">
            <span class="config-label">AI 难度</span>
            <button id="ai-difficulty-select" type="button" class="select-input"></button>
          </label>
          <label class="config-toggle" for="items-toggle">
            <input id="items-toggle" type="checkbox" />
            <span>开启聚会道具</span>
          </label>
          <label class="config-toggle" for="rubberband-toggle">
            <input id="rubberband-toggle" type="checkbox" />
            <span>聚会平衡（温和橡皮筋）</span>
          </label>
        </div>
      </div>

      <div id="config-summary" class="glass-card config-summary">
        <h3 class="card-title">房间配置</h3>
        <ul id="config-summary-list" class="config-summary-list"></ul>
      </div>

      <div class="lobby-actions">
        <button id="ready-btn" type="button" class="btn btn-ready" data-testid="ready-btn">准备</button>
        <button id="start-race-btn" type="button" class="btn btn-primary btn-start" data-testid="start-race-btn">开始比赛</button>
        <p id="guest-hint" class="guest-hint">等待房主开始比赛…</p>
      </div>

      <div class="lobby-controls-hint" aria-label="PC 键位提示">
        <span class="lobby-hint-title">${KEYBOARD_ICON_SVG}<span>键盘操作</span></span>
        <span class="pc-hint-item"><span class="kbd-pair"><kbd>A</kbd><kbd>D</kbd></span>转向</span>
        <span class="pc-hint-sep" aria-hidden="true"></span>
        <span class="pc-hint-item"><span class="kbd-pair"><kbd>W</kbd><kbd>S</kbd></span>加/刹</span>
        <span class="pc-hint-sep" aria-hidden="true"></span>
        <span class="pc-hint-item is-accent-boost"><kbd>Shift</kbd>冲刺 / 起步</span>
        <span class="pc-hint-sep" aria-hidden="true"></span>
        <span class="pc-hint-item is-accent-item"><kbd>Space</kbd>道具</span>
        <span class="pc-hint-sep" aria-hidden="true"></span>
        <span class="pc-hint-item"><kbd>C</kbd>后视</span>
        <span class="pc-hint-sep" aria-hidden="true"></span>
        <span class="pc-hint-item"><kbd>T</kbd>巡航</span>
        <span class="pc-hint-sep" aria-hidden="true"></span>
        <span class="pc-hint-item"><kbd>F</kbd>全屏</span>
        <span class="pc-hint-sep" aria-hidden="true"></span>
        <span class="pc-hint-item"><kbd>M</kbd>音乐</span>
      </div>
    </main>
  </div>
</section>

<section id="race-hud" class="race-hud" aria-label="比赛信息">
  <div class="hud-top">
    <div class="hud-top-left">
      <div class="hud-chip hud-rank-chip">
        <span class="hud-label">名次</span>
        <strong id="hud-rank" class="hud-value">– / –</strong>
      </div>
      <div class="hud-chip hud-lap-chip">
        <span class="hud-label">圈数</span>
        <strong id="hud-lap" class="hud-value">1 / 1</strong>
      </div>
      <div class="hud-chip hud-speed-chip">
        <span class="hud-label">速度</span>
        <strong id="hud-speed" class="hud-value">0 km/h</strong>
      </div>
    </div>

    <div class="hud-top-center">
      <div id="hud-boost" class="hud-boost" role="progressbar" aria-label="氮气能量" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0">
        <div id="hud-boost-fill" class="hud-boost-fill"></div>
        <span class="hud-boost-icon" aria-hidden="true">⚡</span>
        <kbd class="hud-kbd hud-kbd-boost" aria-hidden="true">Shift</kbd>
        <span id="hud-boost-text" class="hud-boost-text">0</span>
      </div>
      <div id="hud-status" class="hud-status" hidden></div>
    </div>

    <div class="hud-top-right">
      <div id="hud-item" class="hud-chip hud-item-chip is-empty" data-item-id="" aria-label="当前无道具">
        <span id="hud-item-icon" class="hud-item-icon" aria-hidden="true">🎁</span>
        <span id="hud-item-label" class="hud-item-label">无道具</span>
        <kbd class="hud-kbd hud-kbd-item" aria-hidden="true">Space</kbd>
      </div>
      <div id="hud-perf" class="hud-perf">0 FPS · 0 DC</div>
      <button id="bgm-btn" type="button" class="hud-icon-btn" aria-label="背景音乐" aria-pressed="true" title="背景音乐 (M)">🎵</button>
      <button id="fullscreen-btn" type="button" class="hud-icon-btn" aria-label="全屏模式" aria-pressed="false" title="全屏模式 (F)">⛶</button>
      <button id="settings-btn" type="button" class="hud-icon-btn" aria-label="设置" title="设置" aria-expanded="false">⚙️</button>
    </div>
  </div>
  <canvas id="hud-minimap" class="hud-minimap" width="240" height="240" aria-label="赛道小地图"></canvas>
  <div id="hud-rank-delta" class="hud-rank-delta" aria-live="polite"></div>
  <div id="pc-controls-hint" class="pc-controls-hint" aria-label="键盘按键提示">
    <div class="pc-hud-left">
      <span class="pc-hint-item"><span class="kbd-pair"><kbd>A</kbd><kbd>D</kbd></span><span class="pc-hint-or">/</span><span class="kbd-pair"><kbd>←</kbd><kbd>→</kbd></span>转向</span>
      <span class="pc-hint-sep" aria-hidden="true"></span>
      <span class="pc-hint-item"><span class="kbd-pair"><kbd>W</kbd><kbd>S</kbd></span>加/刹</span>
      <span class="pc-hint-sep" aria-hidden="true"></span>
      <span class="pc-hint-item"><kbd>C</kbd>后视</span>
      <span class="pc-hint-sep" aria-hidden="true"></span>
      <span id="pc-hint-cruise" class="pc-hint-item pc-hint-cruise"><kbd>T</kbd><span id="pc-hint-cruise-label">巡航开</span></span>
    </div>
    <div class="pc-hud-right">
      <div id="pc-hint-item" class="pc-action-card pc-action-use">
        <span id="pc-hint-item-icon" class="pc-action-icon" aria-hidden="true">🎁</span>
        <span class="pc-action-text">道具</span>
        <kbd>Space</kbd>
      </div>
      <div id="pc-hint-boost" class="pc-action-card pc-action-boost">
        <span class="pc-action-icon" aria-hidden="true">${BOLT_ICON_SVG}</span>
        <span id="pc-hint-boost-label" class="pc-action-text">冲刺</span>
        <kbd>Shift</kbd>
      </div>
    </div>
  </div>
</section>

<div id="countdown-overlay" class="countdown-overlay" aria-live="assertive" hidden>
  <div id="countdown-number" class="countdown-number"></div>
</div>

<div id="toast-banner" class="toast-banner" role="status" aria-live="polite"></div>

<div id="spectator-banner" class="spectator-banner">
  <span class="spectator-text">观战模式 · 本局结束后自动入座</span>
  <button type="button" class="btn btn-small btn-primary spectator-btn" data-testid="cycle-spectator-btn">切换观战视角</button>
</div>

<section id="results-panel" class="panel results-panel" aria-label="本局结算">
  <div class="results-card glass-card">
    <header class="results-header">
      <h2 class="results-title">本局结算</h2>
      <span id="results-subtitle" class="results-subtitle"></span>
    </header>

    <div class="results-body">
      <div class="results-rankings">
        <h3 class="card-title">🏆 最终排名</h3>
        <ol id="rankings-list" class="rankings-list"></ol>
      </div>
      <div class="results-awards">
        <h3 class="card-title">🎉 趣味称号</h3>
        <div id="awards-list" class="awards-list"></div>
      </div>
    </div>

    <footer class="results-actions">
      <button id="rematch-btn" type="button" class="btn btn-primary" data-testid="rematch-btn">再来一局</button>
      <button id="return-lobby-btn" type="button" class="btn btn-ghost" data-testid="return-lobby-btn">返回大厅</button>
      <p id="results-guest-hint" class="guest-hint">等待房主开始下一局…</p>
      <p id="results-spectator-hint" class="guest-hint spectator-hint">你正在观战 · 本局结束后将自动入座，下一局即可参赛！</p>
    </footer>
  </div>
</section>

<div id="settings-backdrop" class="settings-backdrop" hidden></div>
<aside id="settings-drawer" class="settings-drawer" aria-label="游戏设置" hidden>
  <div class="settings-header">
    <h3 class="settings-title">⚙️ 游戏设置</h3>
    <button id="settings-close-btn" type="button" class="icon-btn" aria-label="关闭设置" title="关闭">×</button>
  </div>
  <div class="settings-body">
    <label class="setting-row" for="quality-select">
      <span class="setting-label">画质</span>
      <button id="quality-select" type="button" class="select-input"></button>
    </label>
    <label class="setting-row" for="autocruise-toggle">
      <span class="setting-label">自动巡航</span>
      <input id="autocruise-toggle" type="checkbox" class="toggle-input" />
    </label>
    <label class="setting-row" for="steer-mode-select">
      <span class="setting-label">手机转向模式</span>
      <button id="steer-mode-select" type="button" class="select-input"></button>
    </label>
    <label class="setting-row" for="sound-toggle">
      <span class="setting-label">游戏音效</span>
      <input id="sound-toggle" type="checkbox" class="toggle-input" checked />
    </label>
    <label class="setting-row" for="volume-slider">
      <span class="setting-label">总音量</span>
      <input id="volume-slider" type="range" class="range-input" min="0" max="100" step="5" value="70" />
    </label>
    <label class="setting-row" for="bgm-toggle">
      <span class="setting-label">背景音乐 (BGM)</span>
      <input id="bgm-toggle" type="checkbox" class="toggle-input" checked />
    </label>
    <label class="setting-row" for="bgm-volume-slider">
      <span class="setting-label">BGM 音量</span>
      <input id="bgm-volume-slider" type="range" class="range-input" min="0" max="100" step="5" value="42" />
    </label>
    <label class="setting-row" for="bgm-mode-select">
      <span class="setting-label">BGM 曲目</span>
      <button id="bgm-mode-select" type="button" class="select-input"></button>
    </label>
    <div class="setting-row">
      <span class="setting-label">全屏模式</span>
      <button id="settings-fullscreen-btn" type="button" class="btn btn-small btn-ghost settings-fs-btn">⛶ 进入全屏</button>
    </div>
    <div class="pc-keymap-section" aria-label="键盘与手柄操控说明">
      <div class="pc-keymap-title">${KEYBOARD_ICON_SVG}<span>键位说明</span></div>
      <dl class="pc-keymap-grid">
        <dt>转向</dt><dd><span class="kbd-pair"><kbd>A</kbd><kbd>D</kbd></span><span class="pc-hint-or">或</span><span class="kbd-pair"><kbd>←</kbd><kbd>→</kbd></span></dd>
        <dt>加速 / 刹车</dt><dd><span class="kbd-pair"><kbd>W</kbd><kbd>S</kbd></span><span class="pc-hint-or">或</span><span class="kbd-pair"><kbd>↑</kbd><kbd>↓</kbd></span></dd>
        <dt>冲刺 / 起步</dt><dd class="is-accent-boost"><kbd>Shift</kbd><kbd>J</kbd><kbd>K</kbd></dd>
        <dt>使用道具</dt><dd class="is-accent-item"><kbd>Space</kbd><kbd>E</kbd><kbd>Enter</kbd></dd>
        <dt>后视镜</dt><dd><kbd>C</kbd><kbd>B</kbd></dd>
        <dt>自动巡航</dt><dd><kbd>T</kbd></dd>
        <dt>全屏 / 音乐</dt><dd><kbd>F</kbd><kbd>M</kbd></dd>
      </dl>
      <p class="pc-keymap-note">倒计时 1→GO 按 <kbd>Shift</kbd> 完美起步，腾空按 <kbd>Shift</kbd> 摆姿特技</p>
      <div class="pc-gamepad-strip">
        <span class="pc-gamepad-label">${GAMEPAD_ICON_SVG}<span>手柄</span></span>
        <span class="pc-gp-pill">左摇杆 转向</span>
        <span class="pc-gp-pill">A / RT 冲刺</span>
        <span class="pc-gp-pill">X / LB 道具</span>
        <span class="pc-gp-pill">B / LT 刹车</span>
      </div>
    </div>
    <p class="settings-tip">画质、音效与自动巡航实时生效；手机转向模式仅触屏操控时生效。</p>
  </div>
</aside>

<div id="mobile-controls" class="mobile-controls" data-steer-mode="buttons" aria-label="触屏操控">
  <div class="touch-cluster touch-cluster-left">
    <div class="touch-steer-buttons">
      <button type="button" class="touch-btn steer-btn" data-touch-action="steer-left" aria-label="左转">◀</button>
      <button type="button" class="touch-btn steer-btn" data-touch-action="steer-right" aria-label="右转">▶</button>
    </div>
    <div class="touch-joystick" data-touch-joystick="true" aria-label="滑动摇杆">
      <div id="touch-stick-knob" class="touch-stick-knob"></div>
    </div>
  </div>
  <div class="touch-cluster touch-cluster-right">
    <button type="button" class="touch-btn brake-btn" data-touch-action="brake">刹车</button>
    <button type="button" class="touch-btn item-btn" data-touch-action="item">道具</button>
    <button type="button" class="touch-btn boost-btn" data-touch-action="boost">冲刺⚡</button>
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
  private lobbyConnEl!: HTMLElement;
  private lobbyConnText!: HTMLElement;
  private playersCountEl!: HTMLElement;
  private playersList!: HTMLElement;
  private vehicleSelect!: CustomSelect;
  private vehicleHint!: HTMLElement;
  private hostConfigEl!: HTMLElement;
  private trackSelect!: CustomSelect;
  private lapsSelect!: CustomSelect;
  private fillSelect!: CustomSelect;
  private aiDifficultySelect!: CustomSelect;
  private itemsToggle!: HTMLInputElement;
  private rubberbandToggle!: HTMLInputElement;
  private configSummaryEl!: HTMLElement;
  private configSummaryList!: HTMLElement;
  private readyBtn!: HTMLButtonElement;
  private startRaceBtn!: HTMLButtonElement;
  private guestHint!: HTMLElement;

  private raceHud!: HTMLElement;
  private hudRank!: HTMLElement;
  private hudLap!: HTMLElement;
  private hudSpeed!: HTMLElement;
  private hudBoost!: HTMLElement;
  private hudBoostFill!: HTMLElement;
  private hudBoostText!: HTMLElement;
  private hudItem!: HTMLElement;
  private hudItemIcon!: HTMLElement;
  private hudItemLabel!: HTMLElement;
  private hudPerf!: HTMLElement;
  private hudStatus!: HTMLElement;
  private hudRankDelta!: HTMLElement;
  private hudMinimap!: HTMLCanvasElement;
  private miniMap!: MiniMap;
  private pcHintBoost!: HTMLElement;
  private pcHintBoostLabel!: HTMLElement;
  private pcHintItem!: HTMLElement;
  private pcHintItemIcon!: HTMLElement;
  private pcHintCruise!: HTMLElement;
  private pcHintCruiseLabel!: HTMLElement;
  private settingsBtn!: HTMLButtonElement;
  private globalSettingsBtn!: HTMLButtonElement;
  private bgmBtn!: HTMLButtonElement;
  private globalBgmBtn!: HTMLButtonElement;
  private fullscreenBtn!: HTMLButtonElement;
  private globalFullscreenBtn!: HTMLButtonElement;
  private settingsFullscreenBtn!: HTMLButtonElement;
  private removeFullscreenListener: (() => void) | null = null;
  private joinPending = false;
  private joinPendingTimer: number | null = null;

  private countdownOverlay!: HTMLElement;
  private countdownNumber!: HTMLElement;
  private toastBanner!: HTMLElement;
  private spectatorBanner!: HTMLElement;
  private cycleSpectatorBtn!: HTMLButtonElement;

  private settingsBackdrop!: HTMLElement;
  private settingsDrawer!: HTMLElement;
  private settingsCloseBtn!: HTMLButtonElement;
  private qualitySelect!: CustomSelect;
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
    this.populateStaticOptions();
    this.nicknameInput.maxLength = 24;
    this.nicknameInput.value = (options.defaultName ?? '').slice(0, 24);
    this.hatSelect.value = this.selectedHatId;
    this.renderColorSwatches();
    this.deviceBadge.textContent = this.device === 'mobile' ? '📱 手机端' : '🖥 PC 端';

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
    const base = CONNECTION_LABELS[state] ?? state;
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

  setResults(result: { rankings: RaceResultRow[]; awards: PartyAward[] } | null): void {
    if (this.disposed) return;
    this.resultsData = result ? { rankings: [...result.rankings], awards: [...result.awards] } : null;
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
    this.hudBoostText.textContent = '0';

    this.hudCache.itemId = 'empty';
    this.hudCache.itemRolling = false;
    this.hudCache.itemRollPct = -1;
    this.hudItem.classList.add('is-empty');
    this.hudItem.classList.remove('has-item', 'is-rolling');
    this.pcHintItem.classList.remove('is-ready', 'is-rolling');
    this.pcHintItemIcon.textContent = '🎁';
    this.hudItem.style.removeProperty('--roll-progress');
    this.hudItem.dataset.itemId = '';
    this.hudItemIcon.textContent = '🎁';
    this.hudItemLabel.textContent = '无道具';
    this.hudItem.setAttribute('aria-label', '当前无道具');

    const perfDefault = '0 FPS · 0 DC';
    this.hudCache.perf = perfDefault;
    this.hudPerf.textContent = perfDefault;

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
    for (const select of this.customSelects) select.dispose();
    this.customSelects.length = 0;

    this.stopCountdownTicker();
    this.clearToastTimers();
    this.clearJoinPending();
    if (this.rankDeltaTimer !== null) window.clearTimeout(this.rankDeltaTimer);
    if (this.effectTimer !== null) window.clearTimeout(this.effectTimer);
    this.miniMap?.dispose();
    if (this.copyFeedbackTimer !== null) {
      window.clearTimeout(this.copyFeedbackTimer);
      this.copyFeedbackTimer = null;
    }
    this.toastQueue = [];
    this.toastActive = null;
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
      this.wechatBanner.textContent = WECHAT_BANNER_TEXT;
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
    this.lobbyConnEl = requireEl<HTMLElement>(this.root, '#lobby-connection');
    this.lobbyConnText = requireEl<HTMLElement>(this.root, '#lobby-connection-text');
    this.playersCountEl = requireEl<HTMLElement>(this.root, '#players-count');
    this.playersList = requireEl<HTMLElement>(this.root, '#players-list');
    this.vehicleSelect = this.createCustomSelect('#vehicle-select');
    this.vehicleHint = requireEl<HTMLElement>(this.root, '#vehicle-hint');
    this.hostConfigEl = requireEl<HTMLElement>(this.root, '#host-config');
    this.trackSelect = this.createCustomSelect('#track-select');
    this.lapsSelect = this.createCustomSelect('#laps-select');
    this.fillSelect = this.createCustomSelect('#fill-select');
    this.aiDifficultySelect = this.createCustomSelect('#ai-difficulty-select');
    this.itemsToggle = requireEl<HTMLInputElement>(this.root, '#items-toggle');
    this.rubberbandToggle = requireEl<HTMLInputElement>(this.root, '#rubberband-toggle');
    this.configSummaryEl = requireEl<HTMLElement>(this.root, '#config-summary');
    this.configSummaryList = requireEl<HTMLElement>(this.root, '#config-summary-list');
    this.readyBtn = requireEl<HTMLButtonElement>(this.root, '[data-testid="ready-btn"]');
    this.startRaceBtn = requireEl<HTMLButtonElement>(this.root, '[data-testid="start-race-btn"]');
    this.guestHint = requireEl<HTMLElement>(this.root, '#guest-hint');

    this.raceHud = requireEl<HTMLElement>(this.root, '#race-hud');
    this.hudRank = requireEl<HTMLElement>(this.root, '#hud-rank');
    this.hudLap = requireEl<HTMLElement>(this.root, '#hud-lap');
    this.hudSpeed = requireEl<HTMLElement>(this.root, '#hud-speed');
    this.hudBoost = requireEl<HTMLElement>(this.root, '#hud-boost');
    this.hudBoostFill = requireEl<HTMLElement>(this.root, '#hud-boost-fill');
    this.hudBoostText = requireEl<HTMLElement>(this.root, '#hud-boost-text');
    this.hudItem = requireEl<HTMLElement>(this.root, '#hud-item');
    this.hudItemIcon = requireEl<HTMLElement>(this.root, '#hud-item-icon');
    this.hudItemLabel = requireEl<HTMLElement>(this.root, '#hud-item-label');
    this.hudPerf = requireEl<HTMLElement>(this.root, '#hud-perf');
    this.hudStatus = requireEl<HTMLElement>(this.root, '#hud-status');
    this.hudRankDelta = requireEl<HTMLElement>(this.root, '#hud-rank-delta');
    this.hudMinimap = requireEl<HTMLCanvasElement>(this.root, '#hud-minimap');
    this.miniMap = new MiniMap(this.hudMinimap);
    this.pcHintBoost = requireEl<HTMLElement>(this.root, '#pc-hint-boost');
    this.pcHintBoostLabel = requireEl<HTMLElement>(this.root, '#pc-hint-boost-label');
    this.pcHintItem = requireEl<HTMLElement>(this.root, '#pc-hint-item');
    this.pcHintItemIcon = requireEl<HTMLElement>(this.root, '#pc-hint-item-icon');
    this.pcHintCruise = requireEl<HTMLElement>(this.root, '#pc-hint-cruise');
    this.pcHintCruiseLabel = requireEl<HTMLElement>(this.root, '#pc-hint-cruise-label');
    this.settingsBtn = requireEl<HTMLButtonElement>(this.root, '#settings-btn');
    this.globalSettingsBtn = requireEl<HTMLButtonElement>(this.root, '#global-settings-btn');
    this.bgmBtn = requireEl<HTMLButtonElement>(this.root, '#bgm-btn');
    this.globalBgmBtn = requireEl<HTMLButtonElement>(this.root, '#global-bgm-btn');
    this.fullscreenBtn = requireEl<HTMLButtonElement>(this.root, '#fullscreen-btn');
    this.globalFullscreenBtn = requireEl<HTMLButtonElement>(this.root, '#global-fullscreen-btn');
    this.settingsFullscreenBtn = requireEl<HTMLButtonElement>(this.root, '#settings-fullscreen-btn');

    this.countdownOverlay = requireEl<HTMLElement>(this.root, '#countdown-overlay');
    this.countdownNumber = requireEl<HTMLElement>(this.root, '#countdown-number');
    this.toastBanner = requireEl<HTMLElement>(this.root, '#toast-banner');
    this.spectatorBanner = requireEl<HTMLElement>(this.root, '#spectator-banner');
    this.cycleSpectatorBtn = requireEl<HTMLButtonElement>(this.root, '[data-testid="cycle-spectator-btn"]');

    this.settingsBackdrop = requireEl<HTMLElement>(this.root, '#settings-backdrop');
    this.settingsDrawer = requireEl<HTMLElement>(this.root, '#settings-drawer');
    this.settingsCloseBtn = requireEl<HTMLButtonElement>(this.root, '#settings-close-btn');
    this.qualitySelect = this.createCustomSelect('#quality-select');
    this.autocruiseToggle = requireEl<HTMLInputElement>(this.root, '#autocruise-toggle');
    this.steerModeSelect = this.createCustomSelect('#steer-mode-select');
    this.soundToggle = requireEl<HTMLInputElement>(this.root, '#sound-toggle');
    this.volumeSlider = requireEl<HTMLInputElement>(this.root, '#volume-slider');
    this.bgmToggle = requireEl<HTMLInputElement>(this.root, '#bgm-toggle');
    this.bgmVolumeSlider = requireEl<HTMLInputElement>(this.root, '#bgm-volume-slider');
    this.bgmModeSelect = this.createCustomSelect('#bgm-mode-select');

    this.resultsPanel = requireEl<HTMLElement>(this.root, '#results-panel');
    this.resultsSubtitle = requireEl<HTMLElement>(this.root, '#results-subtitle');
    this.rankingsList = requireEl<HTMLElement>(this.root, '#rankings-list');
    this.awardsList = requireEl<HTMLElement>(this.root, '#awards-list');
    this.rematchBtn = requireEl<HTMLButtonElement>(this.root, '[data-testid="rematch-btn"]');
    this.returnLobbyBtn = requireEl<HTMLButtonElement>(this.root, '[data-testid="return-lobby-btn"]');
    this.resultsGuestHint = requireEl<HTMLElement>(this.root, '#results-guest-hint');
    this.resultsSpectatorHint = requireEl<HTMLElement>(this.root, '#results-spectator-hint');

    this.mobileControls = requireEl<HTMLElement>(this.root, '#mobile-controls');
    this.touchStickKnob = requireEl<HTMLElement>(this.root, '#touch-stick-knob');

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

  private populateStaticOptions(): void {
    this.hatSelect.setOptions([
      { value: '', label: '无头饰' },
      ...this.hats.map((hat) => ({ value: hat.id, label: hat.label })),
    ]);

    this.vehicleSelect.setOptions(
      this.vehicles.length === 0
        ? [{ value: '', label: '默认车辆', disabled: true }]
        : this.vehicles.map((vehicle) => ({ value: vehicle.id, label: vehicle.displayName })),
    );

    this.trackSelect.setOptions(
      this.tracks.length === 0
        ? [{ value: '', label: '默认赛道' }]
        : this.tracks.map((track) => ({ value: track.id, label: track.displayName })),
    );

    this.lapsSelect.setOptions(
      this.lapsOptions.map((lap) => ({ value: String(lap), label: `${lap} 圈` })),
    );

    this.fillSelect.setOptions(
      this.fillOptions.map((fill) => ({
        value: String(fill),
        label: fill === 0 ? '关闭（仅真人）' : `补满至 ${fill} 人`,
      })),
    );

    this.aiDifficultySelect.setOptions(
      AI_DIFFICULTIES.map((difficulty) => ({
        value: difficulty,
        label: AI_DIFFICULTY_LABELS[difficulty],
      })),
    );

    this.qualitySelect.setOptions([
      { value: 'high', label: '高' },
      { value: 'medium', label: '中' },
      { value: 'low', label: '低' },
    ]);

    this.steerModeSelect.setOptions([
      { value: 'buttons', label: '双按键' },
      { value: 'joystick', label: '滑动摇杆' },
    ]);

    this.bgmModeSelect.setOptions(
      BGM_TRACK_MODES.map((mode) => ({ value: mode, label: BGM_TRACK_LABELS[mode] })),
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
      swatch.setAttribute('aria-label', `车队配色 ${index + 1}`);
      swatch.setAttribute('aria-pressed', color === this.selectedColor ? 'true' : 'false');
      swatch.classList.toggle('selected', color === this.selectedColor);
      this.colorSwatchesEl.appendChild(swatch);
    });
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
      this.showToast('当前浏览器不支持网页全屏，可「添加到主屏幕」体验全屏', 'warn');
    } else if (res === 'failed') {
      this.showToast('无法切换全屏模式，请稍后重试', 'warn');
    }
  }

  private toggleBgmQuick(): void {
    const next = !this.settings.bgmEnabled;
    this.applyUserSettings({ bgmEnabled: next });
    this.showToast(next ? `🎵 BGM 已开启 · ${BGM_TRACK_LABELS[this.settings.bgmTrackMode]}` : '🔇 BGM 已静音', 'info');
  }

  private syncFullscreenUi(): void {
    const supported = isFullscreenSupported();
    const active = isFullscreenActive();
    const icon = active ? '⤡' : '⛶';
    const label = active ? '退出全屏 (F)' : '全屏模式 (F)';
    for (const btn of [this.fullscreenBtn, this.globalFullscreenBtn]) {
      btn.textContent = icon;
      btn.title = supported ? label : '当前浏览器不支持网页全屏';
      btn.setAttribute('aria-label', label);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
      btn.classList.toggle('is-active', active);
    }
    this.settingsFullscreenBtn.textContent = active ? '⤡ 退出全屏' : '⛶ 进入全屏';
    this.settingsFullscreenBtn.disabled = !supported;
  }

  private initListeners(): void {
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
    this.trackSelect.onChange(onConfigControlChange);
    this.lapsSelect.onChange(onConfigControlChange);
    this.fillSelect.onChange(onConfigControlChange);
    this.aiDifficultySelect.onChange(onConfigControlChange);
    this.itemsToggle.addEventListener('change', onConfigControlChange);
    this.rubberbandToggle.addEventListener('change', onConfigControlChange);

    this.readyBtn.addEventListener('click', () => {
      const localPlayer = this.getLocalPlayer();
      if (this.role === 'spectator' || localPlayer?.role === 'spectator') return;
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
        this.showToast(`🎵 BGM 切换为：${BGM_TRACK_LABELS[value]}`, 'info');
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
    const pool = exclude ? FUN_NAMES.filter((name) => name !== exclude) : FUN_NAMES;
    const source = pool.length > 0 ? pool : FUN_NAMES;
    const index = Math.floor(Math.random() * source.length);
    return source[index] ?? '追风少年';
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

  private countConnectedRacers(): number {
    const room = this.room;
    if (!room) return 0;
    return room.players.filter((player) => player.role === 'racer' && player.connected).length;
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
    };
  }

  private renderLobby(): void {
    const localPlayer = this.getLocalPlayer();
    const isHost = this.isLocalHost();
    const displayName = localPlayer?.name ?? this.identity?.name ?? '';
    const displayColor = localPlayer?.color ?? this.identity?.color ?? this.selectedColor;

    this.lobbyIdentityName.textContent = displayName || '未命名车手';
    this.lobbyIdentityDot.style.background = safeCssColor(displayColor);
    this.lobbyHostBadge.hidden = !isHost;

    this.renderPlayersList();
    this.renderLanInfo();
    this.syncVehicleSelect(localPlayer);
    this.syncConfigControls();

    this.hostConfigEl.hidden = !isHost;
    this.configSummaryEl.hidden = isHost;

    this.startRaceBtn.hidden = !isHost;
    const connectedRacers = this.countConnectedRacers();
    this.startRaceBtn.disabled = !isHost || connectedRacers < 1;
    this.startRaceBtn.title = this.startRaceBtn.disabled ? '至少需要 1 名在线参赛者' : '立即发车';
    this.guestHint.hidden = isHost;

    this.updateReadyButton();
  }

  private updateReadyButton(): void {
    const localPlayer = this.getLocalPlayer();
    const spectator = this.role === 'spectator' || localPlayer?.role === 'spectator';
    const ready = this.pendingReady ?? localPlayer?.ready ?? false;
    this.readyBtn.disabled = spectator;
    this.readyBtn.textContent = spectator ? '观战中' : ready ? '取消准备' : '准备';
    this.readyBtn.classList.toggle('is-ready', !spectator && ready);
    this.readyBtn.setAttribute('aria-pressed', ready ? 'true' : 'false');
  }

  private renderPlayersList(): void {
    this.playersList.innerHTML = '';
    const players = this.room?.players ?? [];
    const racerCount = players.filter((player) => player.role === 'racer').length;
    const spectatorCount = players.length - racerCount;
    if (players.length === 0) {
      this.playersCountEl.textContent = '等待玩家加入…';
      const empty = document.createElement('div');
      empty.className = 'players-empty';
      empty.textContent = '还没有玩家，快把链接或二维码分享给朋友吧！';
      this.playersList.appendChild(empty);
      return;
    }
    this.playersCountEl.textContent =
      spectatorCount > 0 ? `${racerCount} 名参赛者 · ${spectatorCount} 名观战` : `${racerCount} 名参赛者`;

    const localId = this.getLocalPlayerId();
    for (const player of players) {
      const card = document.createElement('div');
      card.className = 'player-card';
      card.dataset.playerId = player.id;
      const isLocal = localId !== null && player.id === localId;
      const color = safeCssColor(player.color);
      const isSpectator = player.role === 'spectator';
      if (isLocal) card.classList.add('is-local');
      if (player.isHost) card.classList.add('is-host');
      if (player.ready) card.classList.add('is-ready');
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
      nameEl.textContent = player.name || '未命名车手';
      nameRow.appendChild(nameEl);

      if (isLocal) nameRow.appendChild(makeBadge('local-badge', '你'));
      if (player.isHost) {
        const crown = makeBadge('host-crown', '👑', '房主');
        crown.setAttribute('aria-label', '房主');
        nameRow.appendChild(crown);
      }
      if (player.isAi) nameRow.appendChild(makeBadge('ai-badge', '🤖 AI'));
      nameRow.appendChild(
        makeBadge(isSpectator ? 'role-badge role-spectator' : 'role-badge role-racer', isSpectator ? '观战' : '参赛者'),
      );
      if (!player.connected) nameRow.appendChild(makeBadge('disconnected-badge', '已断线'));

      const tagRow = document.createElement('div');
      tagRow.className = 'player-tags';

      const deviceTag = document.createElement('span');
      deviceTag.className = 'tag device-tag';
      deviceTag.textContent = player.device === 'mobile' ? '📱 手机' : '🖥 PC';
      tagRow.appendChild(deviceTag);

      const readyTag = document.createElement('span');
      readyTag.className = `tag ready-tag ${player.ready ? 'is-ready' : 'is-not-ready'}`;
      readyTag.textContent = player.ready ? '已准备' : '未准备';
      tagRow.appendChild(readyTag);

      main.appendChild(nameRow);
      main.appendChild(tagRow);
      card.appendChild(dot);
      card.appendChild(main);

      const readyLight = document.createElement('span');
      readyLight.className = `player-ready-light ${player.ready ? 'is-ready' : ''}`;
      readyLight.setAttribute('aria-hidden', 'true');
      card.appendChild(readyLight);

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
    this.vehicleHint.hidden = !spectator;
    this.vehicleHint.textContent = spectator ? '观战中，本局结束后自动入座即可选择爱车' : '';
  }

  private syncSelectValue(select: CustomSelect, value: string, fallbackLabel?: string): void {
    select.setValue(value, fallbackLabel);
  }

  private getActiveConfig(): RoomConfig {
    return this.pendingConfig ?? this.room?.config ?? this.getDefaultConfig();
  }

  private syncConfigControls(): void {
    const config = this.getActiveConfig();
    this.syncSelectValue(this.trackSelect, config.trackId, config.trackId || '默认赛道');
    this.syncSelectValue(this.lapsSelect, String(config.laps), `${config.laps} 圈`);
    this.syncSelectValue(
      this.fillSelect,
      String(config.fillToRacers),
      config.fillToRacers === 0 ? '关闭（仅真人）' : `补满至 ${config.fillToRacers} 人`,
    );
    this.syncSelectValue(
      this.aiDifficultySelect,
      config.aiDifficulty,
      AI_DIFFICULTY_LABELS[config.aiDifficulty] ?? config.aiDifficulty,
    );
    if (this.itemsToggle.checked !== config.itemsEnabled) this.itemsToggle.checked = config.itemsEnabled;
    if (this.rubberbandToggle.checked !== config.rubberBand) this.rubberbandToggle.checked = config.rubberBand;
    this.renderConfigSummary(config);
  }

  private renderConfigSummary(config: RoomConfig): void {
    this.configSummaryList.innerHTML = '';
    const track = this.tracks.find((item) => item.id === config.trackId);
    const entries: Array<[string, string]> = [
      ['赛道', track?.displayName ?? config.trackId ?? '默认赛道'],
      ['圈数', `${config.laps} 圈`],
      ['道具', config.itemsEnabled ? '开启 · 聚会互坑' : '关闭'],
      [
        'AI 补位目标',
        config.fillToRacers === 0 ? '关闭（仅真人）' : `补满至 ${config.fillToRacers} 人（自动补入 AI）`,
      ],
      [
        'AI 难度',
        config.fillToRacers === 0
          ? '未启用（仅真人）'
          : (AI_DIFFICULTY_LABELS[config.aiDifficulty] ?? config.aiDifficulty),
      ],
      ['聚会平衡', config.rubberBand ? '开启 · 温和橡皮筋' : '关闭 · 纯竞技'],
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
    return {
      trackId,
      laps,
      itemsEnabled: this.itemsToggle.checked,
      fillToRacers,
      rubberBand: this.rubberbandToggle.checked,
      aiDifficulty,
    };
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
    this.lanUrl.textContent = url || '请查看房主终端显示的局域网地址';
    this.copyLanBtn.disabled = !url;

    this.lanNotice.textContent = notice || DEFAULT_LAN_NOTICE;

    const candidates = toArray<unknown>(info.candidates as unknown).filter(
      (value): value is string => typeof value === 'string' && value.trim().length > 0,
    );
    const candidatesText = candidates.length > 1 ? `备选地址：${candidates.join(' · ')}` : '';
    this.lanCandidates.textContent = candidatesText;
    this.lanCandidates.hidden = !candidatesText;
  }

  private async handleCopyLan(): Promise<void> {
    if (this.disposed) return;
    const url = (this.lanInfo?.lanUrl ?? '').trim();
    if (!url) {
      this.showToast('暂无可复制的局域网链接', 'warn');
      return;
    }
    const ok = await this.copyTextToClipboard(url);
    if (this.disposed) return;
    if (ok) {
      this.setCopyButtonFeedback('已复制 ✓');
    } else {
      this.showToast('复制失败，请手动选中链接复制', 'warn');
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
      if (!this.disposed) this.copyLanBtn.textContent = '复制链接';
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
    this.pcHintBoostLabel.textContent = this.phase === 'countdown' ? '起步' : '冲刺';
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
    const boosting = snapshot.boosting === true;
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
    }

    const heldItem = snapshot.heldItem ?? null;
    const pendingItem = snapshot.pendingItem ?? null;
    const itemSlot = computeItemSlotState(
      heldItem,
      pendingItem,
      snapshot.itemRollEndsAtServerTime ?? null,
      serverNow,
    );
    const rollPct = itemSlot.rolling ? Math.round(itemSlot.progress * 100) : 0;
    const itemKey = itemSlot.key;
    if (
      itemKey !== this.hudCache.itemId ||
      itemSlot.rolling !== this.hudCache.itemRolling ||
      (itemSlot.rolling && rollPct !== this.hudCache.itemRollPct)
    ) {
      this.hudCache.itemId = itemKey;
      this.hudCache.itemRolling = itemSlot.rolling;
      this.hudCache.itemRollPct = rollPct;
      const activeItem = itemSlot.itemId;
      const meta = getItemMeta(activeItem);
      if (itemSlot.mode === 'ready' && meta && activeItem) {
        this.hudItem.classList.remove('is-empty', 'is-rolling');
        this.hudItem.classList.add('has-item');
        this.pcHintItem.classList.add('is-ready');
        this.pcHintItem.classList.remove('is-rolling');
        this.pcHintItemIcon.textContent = meta.icon;
        this.hudItem.dataset.itemId = activeItem;
        this.hudItemIcon.textContent = meta.icon;
        this.hudItemLabel.textContent = meta.label;
        this.hudItem.setAttribute('aria-label', `持有道具：${meta.label}`);
        this.hudItem.style.removeProperty('--roll-progress');
      } else if (itemSlot.mode === 'rolling' && meta && activeItem) {
        this.hudItem.classList.remove('is-empty', 'has-item');
        this.hudItem.classList.add('is-rolling');
        this.pcHintItem.classList.remove('is-ready');
        this.pcHintItem.classList.add('is-rolling');
        this.pcHintItemIcon.textContent = meta.icon;
        this.hudItem.dataset.itemId = activeItem;
        this.hudItemIcon.textContent = meta.icon;
        this.hudItemLabel.textContent = '抽取中…';
        this.hudItem.setAttribute('aria-label', `道具抽取中：${meta.label}`);
        this.hudItem.style.setProperty('--roll-progress', `${rollPct}%`);
      } else {
        this.hudItem.classList.add('is-empty');
        this.hudItem.classList.remove('has-item', 'is-rolling');
        this.pcHintItem.classList.remove('is-ready', 'is-rolling');
        this.pcHintItemIcon.textContent = '🎁';
        this.hudItem.dataset.itemId = '';
        this.hudItemIcon.textContent = '🎁';
        this.hudItemLabel.textContent = '无道具';
        this.hudItem.setAttribute('aria-label', '当前无道具');
        this.hudItem.style.removeProperty('--roll-progress');
      }
    }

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
      status = '🌀 打滑!';
      statusClass = 'is-danger';
    } else if (crosswind) {
      status = '💨 横风!';
      statusClass = 'is-danger';
    } else if (shielded) {
      status = '🛡️ 护盾';
      statusClass = 'is-shield';
    } else if (superSprint) {
      status = '🚀 超级冲刺';
      statusClass = 'is-sprint';
    } else if (drafting) {
      status = '🔥 吸尾流';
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

    this.pcHintCruiseLabel.textContent = this.settings.autoCruise ? '巡航开' : '巡航关';
    this.pcHintCruise.classList.toggle('is-active', this.settings.autoCruise);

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
    if (open) this.syncSettingsUi();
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
    const trackLabel = track?.displayName ?? trackId ?? '';
    const parts: string[] = [];
    if (trackLabel) parts.push(`赛道：${trackLabel}`);
    parts.push(`${room.config.laps} 圈`);
    this.resultsSubtitle.textContent = parts.join(' · ');
  }

  private renderRankings(): void {
    this.rankingsList.innerHTML = '';
    const rows = this.resultsData?.rankings ?? [];
    if (rows.length === 0) {
      const empty = document.createElement('li');
      empty.className = 'ranking-empty';
      empty.textContent = this.resultsData ? '本局没有完赛数据' : '结算统计中…';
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
      nameEl.textContent = row.name || '未命名车手';
      nameWrap.appendChild(nameEl);

      if (row.isAi) nameWrap.appendChild(makeBadge('ai-badge', '🤖 AI'));
      if (localId !== null && row.playerId === localId) nameWrap.appendChild(makeBadge('local-badge', '你'));
      if (row.disconnected) nameWrap.appendChild(makeBadge('disconnected-badge', '已断线'));

      const timeEl = document.createElement('span');
      timeEl.className = 'ranking-time';
      if (row.finishTimeMs != null && Number.isFinite(row.finishTimeMs)) {
        timeEl.textContent = `${(row.finishTimeMs / 1000).toFixed(1)} s`;
      } else {
        timeEl.textContent = '未完赛';
        timeEl.classList.add('is-dnf');
      }

      const speedEl = document.createElement('span');
      speedEl.className = 'ranking-speed';
      const maxSpeed = Number.isFinite(row.maxSpeedKmh) ? Math.round(row.maxSpeedKmh) : 0;
      speedEl.textContent = `极速 ${maxSpeed} km/h`;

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
      empty.textContent = this.resultsData ? '本局暂无趣味称号，下一局再来争夺！' : '等待称号颁发…';
      this.awardsList.appendChild(empty);
      return;
    }
    for (const award of awards) {
      const card = document.createElement('article');
      card.className = 'award-card';
      card.dataset.awardId = award.id;

      const title = document.createElement('h4');
      title.className = 'award-title';
      title.textContent = award.title || '趣味称号';

      const player = document.createElement('span');
      player.className = 'award-player';
      player.textContent = award.playerName || '';

      const desc = document.createElement('p');
      desc.className = 'award-desc';
      desc.textContent = award.description || '';

      const value = document.createElement('span');
      value.className = 'award-value';
      value.textContent = award.valueLabel || '';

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
