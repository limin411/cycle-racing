/**
 * Cycle Racing client boot & game loop wiring (T1.4).
 *
 * Pure Vanilla TypeScript — boots AssetManager, TrackScene, InputManager,
 * NetClient and AppUI, feeds 30 Hz inputs + predicted/interpolated racers,
 * drives the requestAnimationFrame loop and publishes `window.__RACE_DEBUG__`.
 */

import {
  DEFAULT_TRACK_ID,
  DEFAULT_VEHICLE_ID,
  EMOTE_ICONS,
  ITEM_ROLL_DURATION_MS,
  getLobbyStartReadiness,
  isEmoteId,
  resolveEffectiveVehicleId,
} from '@cycle-racing/shared';
import type { EmoteId, EventConfig, GhostReplay, PlayerRole, Posture, RoomConfig, RoomPhase, RoomState, TeamId } from '@cycle-racing/shared';

import { AssetManager } from './engine/AssetManager';
import {
  TrackScene,
  autoDetectQuality,
  isMobileUserAgent,
  type QualityTier,
  type RacerRenderState,
} from './engine/TrackScene';
import { AudioManager, soundForGameEvent } from './audio/AudioManager';
import { BgmPlayer } from './audio/BgmPlayer';
import { InputManager } from './input/InputManager';
import { NetClient } from './net/NetClient';
import {
  AppUI,
  type AppUIHandlers,
  type HudFrameInfo,
  type JoinPayload,
  type UiLanInfo,
  type UiSettings,
} from './ui/AppUI';
import { loadSavedSettings, saveSettings } from './ui/settingsStorage';
import { FINISH_SLOW_MO_DURATION_SEC, formatRaceTimeMs, nextSlowMoTimer } from './ui/hudState';
import { TvOverlay } from './ui/TvOverlay';
import { applyDocumentLocale, t } from './i18n';

interface CycleRacingAppDebug {
  assetManager: AssetManager;
  trackScene: TrackScene;
  net: NetClient;
  input: InputManager;
  ui: AppUI;
  audio: AudioManager;
  bgm: BgmPlayer;
}

declare global {
  interface Window {
    __CYCLE_RACING_APP__?: CycleRacingAppDebug;
  }
}

const INPUT_STEP_SEC = 1 / 30;
const FPS_PROBE_SECONDS = 3;
const LOW_FPS_THRESHOLD = 45;

function detectMobileDevice(): boolean {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  if (isMobileUserAgent(ua)) return true;
  if (typeof window === 'undefined') return false;
  const coarse =
    typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
  const touchPoints = typeof navigator !== 'undefined' ? navigator.maxTouchPoints || 0 : 0;
  return coarse && touchPoints > 0 && window.innerWidth <= 1024;
}

function buildFallbackLanInfo(): UiLanInfo {
  const origin = typeof location !== 'undefined' ? location.origin : 'http://localhost:3000';
  const port =
    typeof location !== 'undefined' && location.port ? Number(location.port) : 3000;
  return {
    lanUrl: origin,
    port: Number.isFinite(port) ? port : 3000,
    candidates: [],
    qrDataUrl: '',
    notice: t('lan.notice', { port: Number.isFinite(port) ? port : 3000 }),
  };
}

async function fetchLanInfo(): Promise<UiLanInfo> {
  try {
    const response = await fetch('/api/lan-info');
    if (!response.ok) return buildFallbackLanInfo();
    const data = (await response.json()) as Partial<UiLanInfo>;
    const fallback = buildFallbackLanInfo();
    return {
      lanUrl: typeof data.lanUrl === 'string' && data.lanUrl ? data.lanUrl : fallback.lanUrl,
      port: typeof data.port === 'number' ? data.port : fallback.port,
      candidates: Array.isArray(data.candidates)
        ? data.candidates.filter((item): item is string => typeof item === 'string')
        : [],
      qrDataUrl: typeof data.qrDataUrl === 'string' ? data.qrDataUrl : '',
      notice: typeof data.notice === 'string' && data.notice ? data.notice : fallback.notice,
    };
  } catch {
    return buildFallbackLanInfo();
  }
}

function requireElement<T extends HTMLElement>(selector: string): T {
  const element = document.querySelector<T>(selector);
  if (!element) throw new Error(`[cycle-racing] missing DOM element ${selector}`);
  return element;
}

function buildTvUrl(href: string): string {
  const url = new URL(href);
  url.pathname = '/tv';
  url.searchParams.delete('tv');
  return `${url.pathname}${url.search}${url.hash}`;
}

function buildPlayerUrl(href: string): string {
  const url = new URL(href);
  if (url.pathname === '/tv') url.pathname = '/';
  url.searchParams.delete('tv');
  url.searchParams.delete('banner');
  return `${url.pathname}${url.search}${url.hash}`;
}

async function main(): Promise<void> {
  applyDocumentLocale();
  const sceneRoot = requireElement<HTMLElement>('#scene-root');
  const uiRoot = requireElement<HTMLElement>('#ui-root');
  const bootPlaceholder = document.querySelector<HTMLElement>('#boot-placeholder');
  if (bootPlaceholder) bootPlaceholder.textContent = t('meta.bootLoading');

  const isMobile = detectMobileDevice();
  const device: 'pc' | 'mobile' = isMobile ? 'mobile' : 'pc';
  const loadedSettings = loadSavedSettings(undefined, autoDetectQuality());
  const savedSettings = loadedSettings.settings;

  // ---- Assets + LAN info --------------------------------------------------
  const assetManager = new AssetManager();
  const [catalog, hdCatalog] = await Promise.all([
    assetManager.loadCatalog(),
    isMobile ? Promise.resolve(null) : assetManager.loadHdCatalog(),
  ]);
  const hdAvailable = !isMobile && Boolean(hdCatalog && assetManager.isHdAvailable());
  if (savedSettings.quality === 'ultra' && !hdAvailable) {
    savedSettings.quality = isMobile ? 'medium' : 'high';
  }
  assetManager.setHdEnabled(savedSettings.quality === 'ultra');
  const lanInfo = await fetchLanInfo();

  // ---- 3D scene + preloaded track / vehicles / hats -----------------------
  const trackScene = new TrackScene({
    container: sceneRoot,
    assetManager,
    quality: savedSettings.quality,
    isMobile,
  });
  const visibleTracks = catalog.tracks.filter((track) => track.hidden !== true);
  const defaultTrackId =
    visibleTracks.find((track) => track.id === DEFAULT_TRACK_ID)?.id ??
    visibleTracks[0]?.id ??
    DEFAULT_TRACK_ID;
  const visibleVehicles = catalog.vehicles.filter((vehicle) => vehicle.hidden !== true);
  const defaultVehicleId =
    visibleVehicles.find((vehicle) => vehicle.id === DEFAULT_VEHICLE_ID)?.id ??
    visibleVehicles[0]?.id ??
    DEFAULT_VEHICLE_ID;
  try {
    await trackScene.loadTrack(defaultTrackId);
  } catch (error) {
    console.warn('[cycle-racing] default track preload failed', error);
  }
  await Promise.allSettled([
    assetManager.loadVehicle(defaultVehicleId),
    ...catalog.props.hats.map((hat) => assetManager.loadProp(hat.id)),
  ]);
  trackScene.setPhase('lobby');
  trackScene.setRole('racer');

  // ---- Input & network ----------------------------------------------------
  const input = new InputManager();
  input.setAutoCruise(savedSettings.autoCruise);
  input.setMobileSteerMode(savedSettings.mobileSteerMode);
  const audio = new AudioManager(() => input.getAudioContext());
  audio.setEnabled(savedSettings.soundEnabled);
  audio.setVolume(savedSettings.masterVolume);
  const bgm = new BgmPlayer({ getContext: () => input.getAudioContext() });
  bgm.setMasterEnabled(savedSettings.soundEnabled);
  bgm.setMasterVolume(savedSettings.masterVolume);
  bgm.setEnabled(savedSettings.bgmEnabled);
  bgm.setVolume(savedSettings.bgmVolume);
  bgm.setMode(savedSettings.bgmTrackMode);
  const unlockAllAudio = (): void => {
    input.unlockAudio();
    audio.unlock();
    bgm.start();
  };
  const onFirstGesture = (): void => {
    if (disposed) return;
    unlockAllAudio();
    window.removeEventListener('pointerdown', onFirstGesture, true);
    window.removeEventListener('keydown', onFirstGesture, true);
    window.removeEventListener('keydown', onBellKey);
  };
  window.addEventListener('pointerdown', onFirstGesture, true);
  window.addEventListener('keydown', onFirstGesture, true);
  const isTvMode =
    typeof location !== 'undefined' &&
    (location.pathname === '/tv' || new URLSearchParams(location.search).get('tv') === '1');
  const tvBanner =
    typeof location !== 'undefined' ? new URLSearchParams(location.search).get('banner') ?? '' : '';
  const net = new NetClient({ autoReconnect: true, restoreSession: !isTvMode });

  let phase: RoomPhase = 'lobby';
  let role: PlayerRole = 'racer';
  let tvOverlay: TvOverlay | null = null;
  let lastAutoCruise = savedSettings.autoCruise;
  let userChangedQuality = loadedSettings.explicit;
  let autoQualityChecked = loadedSettings.explicit;
  let pendingJoinPayload: JoinPayload | null = null;
  let showcaseState = {
    vehicleId: defaultVehicleId,
    color: '#e63946',
    hatId: (catalog.props.hats.find((hat) => hat.id === 'hat_crown')?.id ?? catalog.props.hats[0]?.id ?? null) as string | null,
  };
  const syncShowcase = (): void => {
    const activeTrack =
      phase === 'lobby'
        ? net.room?.config.trackId || trackScene.getTrackId()
        : net.room?.activeTrackId || trackScene.getTrackId();
    trackScene.setLobbyShowcase({
      active: !isTvMode && phase === 'lobby',
      vehicleId: resolveEffectiveVehicleId(activeTrack, showcaseState.vehicleId),
      color: showcaseState.color,
      hatId: showcaseState.hatId,
    });
  };
  let activeQuality: QualityTier = savedSettings.quality;
  let reloadSeq = 0;
  let ui: AppUI;
  let wakeLock: WakeLockSentinel | null = null;
  let disposed = false;

  const requestWakeLock = (): void => {
    try {
      if (!window.isSecureContext || !('wakeLock' in navigator)) return;
      const api = navigator.wakeLock;
      if (!api) return;
      void api
        .request('screen')
        .then((sentinel) => {
          wakeLock = sentinel;
        })
        .catch(() => undefined);
    } catch {
      // optional progressive enhancement only
    }
  };

  assetManager.setHdCallbacks({
    onBulkProgress: (progress) => {
      if (disposed || !ui || activeQuality !== 'ultra') return;
      if (progress.done) {
        ui.hideHdDownloadProgress();
      } else {
        ui.setHdDownloadProgress(progress);
      }
    },
    onFallback: ({ kind, id, reason }) => {
      console.warn(`[cycle-racing] HD fallback for ${kind} "${id}": ${reason}`);
      ui?.showToast(t('toast.hdFallback'), 'warn');
    },
  });

  const refreshHdCacheStats = (): void => {
    if (isMobile) return;
    void assetManager
      .getHdCacheStats()
      .then((stats) => {
        if (!disposed) ui?.setHdCacheBytes(stats.totalBytes);
      })
      .catch(() => undefined);
  };

  const runFullHdPreload = async (
    seq: number,
    priorityVehicleIds: string[],
    activeTrackId: string | null,
    notifyOnComplete: boolean,
  ): Promise<void> => {
    const snapshot = assetManager.getHdBulkProgress(false);
    if (snapshot.totalCount === 0) {
      ui.hideHdDownloadProgress();
      return;
    }
    if (snapshot.completedCount < snapshot.totalCount) {
      ui.setHdDownloadProgress(snapshot);
    }
    const result = await assetManager.preloadAllHdAssets({
      priorityVehicleIds,
      priorityTrackIds: activeTrackId ? [activeTrackId] : [],
    });
    refreshHdCacheStats();
    if (seq !== reloadSeq || disposed || result.aborted) return;
    ui.hideHdDownloadProgress();
    if (notifyOnComplete && result.totalBytes > 0 && result.failedCount === 0) {
      const totalMb = Math.max(0.1, result.totalBytes / (1024 * 1024)).toFixed(1);
      ui.showToast(t('toast.hdAllLoaded', { total: totalMb }), 'success');
    }
  };

  const reloadActiveAssetsForQuality = async (nextQuality: QualityTier): Promise<void> => {
    const seq = ++reloadSeq;
    const enteringUltra = nextQuality === 'ultra';
    if (enteringUltra) {
      await assetManager.loadHdCatalog();
      if (seq !== reloadSeq || disposed) return;
      if (isMobile || !assetManager.isHdAvailable()) {
        ui.hideHdDownloadProgress();
        ui.setHdAssetsAvailable(false);
        const fallbackTier: QualityTier = isMobile ? 'medium' : 'high';
        ui.setSettings({ quality: fallbackTier });
        trackScene.setQuality(fallbackTier);
        activeQuality = fallbackTier;
        saveSettings(ui.getSettings());
        ui.showToast(t('toast.hdUnavailable'), 'warn');
        return;
      }
      ui.setHdAssetsAvailable(true);
    } else {
      ui.hideHdDownloadProgress();
    }
    assetManager.setHdEnabled(enteringUltra);
    if (enteringUltra) {
      const initial = assetManager.getHdBulkProgress(false);
      if (initial.totalCount > 0 && initial.completedCount < initial.totalCount) {
        ui.setHdDownloadProgress(initial);
      }
    }
    const activeTrackId = trackScene.getTrackId();
    const activeVehicleIds = new Set<string>([
      resolveEffectiveVehicleId(activeTrackId, showcaseState.vehicleId),
    ]);
    if (net.room) {
      for (const p of net.room.players) {
        if (p.role === 'racer' && p.vehicleId) {
          activeVehicleIds.add(resolveEffectiveVehicleId(activeTrackId, p.vehicleId));
        }
      }
    }
    await Promise.allSettled([...activeVehicleIds].map((id) => assetManager.loadVehicle(id)));
    if (seq !== reloadSeq || disposed) return;
    if (activeTrackId) {
      try {
        await trackScene.loadTrack(activeTrackId);
      } catch (error) {
        if (seq !== reloadSeq || disposed) return;
        console.warn(`[cycle-racing] failed to reload track "${activeTrackId}"`, error);
      }
      if (seq !== reloadSeq || disposed) return;
      trackScene.setPhase(phase);
      trackScene.setRole(role);
    }
    syncShowcase();
    trackScene.refreshLobbyShowcase();
    if (enteringUltra) {
      ui.showToast(t('toast.hdEnabled'), 'info');
      await runFullHdPreload(seq, [...activeVehicleIds], activeTrackId, true);
    } else {
      assetManager.releaseHdAssets();
    }
  };

  const applySettings = (settings: UiSettings, persist: boolean): void => {
    let nextQuality = settings.quality;
    if (nextQuality === 'ultra' && (isMobile || !assetManager.isHdAvailable())) {
      nextQuality = isMobile ? 'medium' : 'high';
    }
    const tierChanged = nextQuality !== activeQuality;
    trackScene.setQuality(nextQuality);
    input.setAutoCruise(settings.autoCruise);
    input.setMobileSteerMode(settings.mobileSteerMode);
    audio.setEnabled(settings.soundEnabled);
    audio.setVolume(settings.masterVolume);
    bgm.setMasterEnabled(settings.soundEnabled);
    bgm.setMasterVolume(settings.masterVolume);
    bgm.setEnabled(settings.bgmEnabled);
    bgm.setVolume(settings.bgmVolume);
    bgm.setMode(settings.bgmTrackMode);
    lastAutoCruise = settings.autoCruise;
    const enteringOrLeavingUltra =
      tierChanged && (nextQuality === 'ultra' || activeQuality === 'ultra');
    activeQuality = nextQuality;
    if (enteringOrLeavingUltra) {
      void reloadActiveAssetsForQuality(nextQuality);
    }
    if (persist) saveSettings({ ...settings, quality: nextQuality });
  };

  const attemptJoin = (payload: JoinPayload): void => {
    if (net.playerId) return; // already joined / reconnecting session active
    if (net.connectionState === 'connected') {
      pendingJoinPayload = null;
      net.join(payload);
      return;
    }
    // Socket still connecting/reconnecting: queue the join and send once open.
    pendingJoinPayload = payload;
    ui?.showToast(t('join.connectingToast'), 'info');
  };

  const handlers: AppUIHandlers = {
    onJoin: (payload: JoinPayload) => {
      unlockAllAudio();
      audio.play('ui_click');
      input.vibrate(20);
      requestWakeLock();
      attemptJoin(payload);
    },
    onSelectVehicle: (vehicleId: string) => net.selectVehicle(vehicleId),
    onUpdateProfile: (patch) => net.updateProfile(patch),
    onReady: (ready: boolean) => {
      unlockAllAudio();
      audio.play('ui_ready');
      net.setReady(ready);
    },
    onConfigChange: (config: RoomConfig) => net.updateRoomConfig(config),
    onCastVote: (candidateId: string) => net.castVote(candidateId),
    onStartVote: () => net.startVote(),
    onStartRace: () => {
      unlockAllAudio();
      audio.play('ui_start');
      net.startRace();
    },
    onCancelCountdown: () => net.cancelCountdown(),
    onHostKick: (targetPlayerId: string) => net.hostKick(targetPlayerId),
    onRematch: () => net.rematch(),
    onReturnToLobby: () => net.returnToLobby(),
    onCycleSpectator: () => {
      const targetId = trackScene.cycleSpectatorTarget();
      const player = targetId ? net.room?.players.find((entry) => entry.id === targetId) : null;
      ui?.showToast(
        player ? t('spectator.switchedTo', { name: player.name }) : t('spectator.switched'),
        'info',
      );
    },
    onSendEmote: (emoteId: EmoteId, bell = false) => {
      unlockAllAudio();
      net.sendEmote(emoteId, bell);
    },
    onCheer: () => {
      unlockAllAudio();
      const targetId = trackScene.getFocusRacerId() ?? net.room?.players.find((p) => p.role === 'racer')?.id;
      if (targetId) net.sendCheer(targetId);
    },
    onSetTeam: (team: TeamId, targetPlayerId?: string) => net.setTeam(team, targetPlayerId),
    onProfileRecovered: (profileId: string) => {
      net.setProfileId(profileId);
    },
    getProfileId: () => net.getProfileId(),
    onSettingsChange: (settings: UiSettings) => {
      if (settings.quality !== ui.getSettings().quality) userChangedQuality = true;
      if (settings.soundEnabled || settings.bgmEnabled) {
        unlockAllAudio();
      }
      applySettings(settings, true);
    },
    onSettingsOpen: () => {
      refreshHdCacheStats();
    },
    onClearHdCache: async () => {
      const freed = await assetManager.clearHdCache();
      if (disposed) return;
      ui.setHdCacheBytes(0);
      if (freed.totalBytes > 0) {
        const sizeMb = Math.max(0.1, freed.totalBytes / (1024 * 1024)).toFixed(1);
        ui.showToast(t('toast.hdCacheCleared', { size: sizeMb }), 'success');
      } else {
        ui.showToast(t('toast.hdCacheEmpty'), 'info');
      }
    },
    onPreviewChange: (preview) => {
      showcaseState = {
        vehicleId: preview.vehicleId || showcaseState.vehicleId,
        color: preview.color || showcaseState.color,
        hatId: preview.hatId,
      };
      syncShowcase();
    },
    onUseItemSlot: (slot) => {
      if (phase !== 'racing' || role !== 'racer') return;
      unlockAllAudio();
      input.triggerItemUse(slot);
    },
    onOpenTvMode: () => {
      // Leaving from the lobby drops the server-side seat immediately; clear the
      // local token so returning from /tv shows Join without an invalid_reconnect toast.
      if (phase === 'lobby') net.clearSession();
      net.dispose();
      window.location.assign(buildTvUrl(location.href));
    },
  };

  ui = new AppUI({
    root: uiRoot,
    catalog,
    lanInfo,
    device,
    isMobile,
    defaultHatId:
      catalog.props.hats.find((hat) => hat.id === 'hat_crown')?.id ??
      catalog.props.hats[0]?.id ??
      '',
    handlers,
  });
  ui.setHdAssetsAvailable(hdAvailable);
  refreshHdCacheStats();
  ui.setSettings(savedSettings);
  applySettings(savedSettings, false);
  input.bindTouchControls(ui.getTouchControlsContainer());
  if (isTvMode) {
    uiRoot.style.display = 'none';
    trackScene.setTvMode(true);
    tvOverlay = new TvOverlay({
      root: document.body,
      lanInfo,
      bannerText: tvBanner,
      onCameraModeChange: (mode) => trackScene.setTvCameraMode(mode),
      onExitToPlayer: () => {
        net.dispose();
        window.location.assign(buildPlayerUrl(location.href));
      },
    });
  }
  syncShowcase();
  if (!isMobile && activeQuality === 'ultra' && hdAvailable) {
    void runFullHdPreload(reloadSeq, [showcaseState.vehicleId], trackScene.getTrackId(), false);
  }

  const preloadVehicles = (room: RoomState | null): void => {
    if (!room) return;
    const trackId =
      room.phase === 'lobby' || room.phase === 'countdown'
        ? room.config.trackId
        : room.activeTrackId || room.config.trackId;
    for (const player of room.players) {
      if (player.role !== 'racer') continue;
      const effectiveId = resolveEffectiveVehicleId(trackId, player.vehicleId);
      if (assetManager.hasVehicle(effectiveId)) continue;
      void assetManager.loadVehicle(effectiveId).catch(() => undefined);
    }
  };

  // Latest-wins track loading (TrackScene also guards stale loads by generation).
  let trackRequestSeq = 0;
  const ensureTrack = (trackId: string | null | undefined): void => {
    if (!trackId) return;
    const requestId = ++trackRequestSeq;
    if (trackScene.getTrackId() === trackId && assetManager.hasTrack(trackId)) return;
    void trackScene
      .loadTrack(trackId)
      .then(() => {
        if (requestId !== trackRequestSeq || disposed) return;
        trackScene.setPhase(phase);
        trackScene.setRole(role);
        if (phase === 'lobby') trackScene.syncRacers([]);
      })
      .catch((error) => {
        if (requestId !== trackRequestSeq || disposed) return;
        console.warn(`[cycle-racing] failed to load track ${trackId}`, error);
        ui.showToast(t('toast.trackLoadFailed', { track: trackId }), 'warn');
      });
  };

  const syncRoomState = (room: RoomState, localPlayerId: string | null): void => {
    const local = localPlayerId ? room.players.find((p) => p.id === localPlayerId) : null;
    phase = room.phase;
    role = local?.role ?? 'spectator';
    if (local) {
      ui.setIdentity({
        id: local.id,
        name: local.name,
        color: local.color,
        isHost: local.isHost,
        role: local.role,
      });
    }
    ui.setRoom(room, localPlayerId);
    ui.setPhase(phase);
    ui.setRole(role, localPlayerId);
    trackScene.setPhase(phase);
    trackScene.setRole(role);
    tvOverlay?.setRoom(room);
    if (local) {
      showcaseState = {
        vehicleId: local.vehicleId || showcaseState.vehicleId,
        color: local.color || showcaseState.color,
        hatId: local.hatId || null,
      };
    }
    syncShowcase();
    preloadVehicles(room);
    if (phase === 'lobby' || phase === 'countdown') {
      ui.setResults(null);
      trackScene.setPodiumShowcase(false);
      if (phase === 'lobby') ui.setCountdown(null);
    }
    const trackId =
      phase === 'lobby' || phase === 'countdown'
        ? room.config.trackId
        : room.activeTrackId || room.config.trackId;
    trackScene.setRoomVariant(room.config.layoutVariant ?? 'normal', room.config.mutators ?? []);
    trackScene.setCrownState(room.crown ?? null);
    ui.setCrownHud(room.crown ?? null, localPlayerId);
    ensureTrack(trackId);
  };

  // ---- NetClient event wiring --------------------------------------------
  net.onWelcome((welcome) => {
    pendingJoinPayload = null;
    const room = welcome.room;
    phase = room.phase;
    role = welcome.role;
    const local = room.players.find((p) => p.id === welcome.playerId);
    if (local) {
      ui.setIdentity({
        id: local.id,
        name: local.name,
        color: local.color,
        isHost: local.isHost,
        role: welcome.role,
      });
    }
    ui.setRoom(room, welcome.playerId);
    ui.setPhase(phase);
    ui.setRole(role, welcome.playerId);
    ui.setConnectionState('connected');
    trackScene.setLocalPlayerId(welcome.playerId);
    trackScene.setRole(role);
    trackScene.setPhase(phase);
    if (local) {
      showcaseState = {
        vehicleId: local.vehicleId || showcaseState.vehicleId,
        color: local.color || showcaseState.color,
        hatId: local.hatId || null,
      };
    }
    syncShowcase();
    preloadVehicles(room);
    if (phase !== 'results') ui.setResults(null);
    ensureTrack(room.activeTrackId || room.config.trackId);
  });

  net.onRoomUpdate((room) => {
    syncRoomState(room, net.playerId);
  });

  let finishSlowMoRemaining = 0;
  let wasDrafting = false;
  let wasAirborne = false;
  let countdownAudioTimers: ReturnType<typeof setTimeout>[] = [];
  const clearCountdownAudio = (): void => {
    for (const timer of countdownAudioTimers) clearTimeout(timer);
    countdownAudioTimers = [];
  };
  const scheduleCountdownAudio = (startAtServerTime: number, countdownMs: number): void => {
    clearCountdownAudio();
    const now = net.serverNow();
    for (let digit = 3; digit >= 1; digit--) {
      const at = startAtServerTime - digit * 1000;
      const delay = at - now;
      if (delay >= 0) {
        countdownAudioTimers.push(
          setTimeout(() => {
            if (disposed) return;
            audio.unlock();
            audio.play(`countdown_${digit}` as 'countdown_3' | 'countdown_2' | 'countdown_1');
          }, delay),
        );
      }
    }
    const goDelay = startAtServerTime - now;
    if (goDelay >= -200) {
      countdownAudioTimers.push(
        setTimeout(() => {
          if (disposed) return;
          audio.play('countdown_go');
        }, Math.max(0, goDelay)),
      );
    }
  };

  net.onCountdown((countdown) => {
    phase = 'countdown';
    finishSlowMoRemaining = 0;
    wasDrafting = false;
    audio.stopRoulette();
    scheduleCountdownAudio(countdown.startAtServerTime, countdown.countdownMs);
    role = role === 'spectator' ? 'spectator' : 'racer';
    ui.setResults(null);
    ui.setPhase('countdown');
    ui.setRole(role, net.playerId);
    ui.setCountdown({
      startAtServerTime: countdown.startAtServerTime,
      countdownMs: countdown.countdownMs,
    });
    trackScene.setPhase('countdown');
    trackScene.setRole(role);
    trackScene.setPodiumShowcase(false);
    syncShowcase();
    preloadVehicles(net.room);
    ensureTrack(countdown.trackId);
    if (net.room?.config.mode === 'time_trial') {
      void fetch(`/api/ghosts/${encodeURIComponent(countdown.trackId)}`)
        .then((res) => (res.ok ? res.json() : null))
        .then((data: { ghost?: GhostReplay | null } | null) => {
          if (!disposed) trackScene.setGhostReplay(data?.ghost ?? null);
        })
        .catch(() => trackScene.setGhostReplay(null));
    } else {
      trackScene.setGhostReplay(null);
    }
    tvOverlay?.setPhase('countdown');
  });

  net.onSnapshot((snapshot) => {
    trackScene.updateBoxes(snapshot.itemBoxes);
    trackScene.updateWorldItems(snapshot.worldItems, snapshot.serverTime);
  });

  net.onEvent((event) => {
    const payload = event.payload ?? {};
    const playerId = typeof payload.playerId === 'string' ? payload.playerId : null;
    const victimId = typeof payload.victimId === 'string' ? payload.victimId : null;
    const localId = net.playerId;
    const relevant = playerId === null || playerId === localId || victimId === localId;
    const cue = soundForGameEvent(event.kind, payload, localId);
    if (cue) audio.play(cue);
    if (event.kind === 'boost_start') {
      if (relevant) {
        ui.showToast(t('toast.perfectStart'), 'success');
        input.vibrate(30);
        trackScene.addCameraShake(0.18);
      }
    } else if (event.kind === 'boost_stall') {
      if (relevant) {
        ui.showToast(t('toast.chainStall'), 'warn');
        input.vibrate(30);
        trackScene.addCameraShake(0.22);
      }
    } else if (event.kind === 'boost_pad') {
      if (relevant) {
        ui.showToast(t('toast.boostPad'), 'success');
        input.vibrate(25);
        trackScene.addCameraShake(0.14);
      }
    } else if (event.kind === 'lap_complete') {
      if (relevant) {
        const lap = typeof payload.lap === 'number' ? payload.lap : 0;
        const totalLaps = net.room?.config.laps ?? 0;
        if (!totalLaps || lap <= totalLaps) ui.showToast(t('toast.lap', { lap }), 'info');
      }
    } else if (event.kind === 'finish') {
      if (relevant) {
        ui.showToast(t('toast.finish'), 'success');
        input.vibrate(40);
        ui.flashEffect('finish');
        finishSlowMoRemaining = FINISH_SLOW_MO_DURATION_SEC;
      }
    } else if (event.kind === 'item_pickup') {
      if (relevant) {
        ui.showToast(t('toast.itemPickup'), 'success');
        input.vibrate(30);
      }
    } else if (event.kind === 'item_hit') {
      if (relevant) {
        const blocked = payload.blocked === true;
        const isVictim = victimId !== null && victimId === localId;
        ui.showToast(
          blocked
            ? t('toast.itemBlocked')
            : isVictim
              ? t('toast.itemHitVictim')
              : t('toast.itemHitOther'),
          blocked ? 'success' : 'warn',
        );
        input.vibrate(35);
        ui.flashEffect(blocked ? 'shield' : 'hit');
        trackScene.addCameraShake(blocked ? 0.14 : 0.34);
      }
    } else if (event.kind === 'shield_break') {
      if (relevant) {
        ui.showToast(t('toast.shieldBreak'), 'warn');
        ui.flashEffect('shield');
      }
    } else if (event.kind === 'item_roll_start') {
      if (relevant) {
        ui.showToast(t('toast.itemRolling'), 'info');
        audio.startRoulette(ITEM_ROLL_DURATION_MS);
      }
    } else if (event.kind === 'item_roll_ready') {
      if (relevant) {
        audio.stopRoulette();
        ui.showToast(t('toast.itemReady'), 'success');
        input.vibrate(25);
      }
    } else if (event.kind === 'item_use') {
      if (playerId && payload.itemId === 'hyper_bazooka') {
        trackScene.triggerBazookaFire(playerId);
      }
      if (relevant) input.vibrate(payload.itemId === 'hyper_bazooka' ? 45 : 25);
    } else if (event.kind === 'bazooka_lock') {
      if (payload.targetId === localId) {
        ui.showToast(
          t(payload.backward === true ? 'toast.bazookaLockRear' : 'toast.bazookaLock'),
          'warn',
        );
        ui.flashEffect('hit');
        input.vibrate(45);
      }
    } else if (event.kind === 'explosion') {
      const es = typeof payload.s === 'number' ? payload.s : 0;
      const ed = typeof payload.d === 'number' ? payload.d : 0;
      const eh = typeof payload.h === 'number' ? payload.h : 0.6;
      const er = typeof payload.radius === 'number' ? payload.radius : 4.8;
      const isMine = payload.itemId === 'space_mine';
      trackScene.spawnExplosion(es, ed, eh, er, isMine ? 0xff2a54 : 0xff6b00);
      if (Array.isArray(payload.victimIds) && localId && payload.victimIds.includes(localId)) {
        ui.flashEffect('hit');
        input.vibrate(55);
      }
    } else if (event.kind === 'emp_pulse') {
      const es = typeof payload.s === 'number' ? payload.s : 0;
      const ed = typeof payload.d === 'number' ? payload.d : 0;
      const eh = typeof payload.h === 'number' ? payload.h : 0.6;
      const er = typeof payload.radius === 'number' ? payload.radius : 9.0;
      trackScene.spawnEmpPulse(es, ed, eh, er);
    } else if (event.kind === 'funnel_shot') {
      const fs = typeof payload.fromS === 'number' ? payload.fromS : 0;
      const fd = typeof payload.fromD === 'number' ? payload.fromD : 0;
      const fh = typeof payload.fromH === 'number' ? payload.fromH : 1.4;
      const ts = typeof payload.toS === 'number' ? payload.toS : 0;
      const td = typeof payload.toD === 'number' ? payload.toD : 0;
      const th = typeof payload.toH === 'number' ? payload.toH : 1.0;
      trackScene.spawnFunnelBeam(fs, fd, fh, ts, td, th);
    } else if (event.kind === 'ifield_reflect') {
      if (relevant) {
        ui.showToast(t('toast.ifieldReflect'), 'success');
        ui.flashEffect('shield');
        input.vibrate(30);
      }
    } else if (event.kind === 'stealth_break_lock') {
      if (relevant) {
        ui.showToast(t('toast.stealthBreakLock'), 'success');
        input.vibrate(25);
      }
    } else if (event.kind === 'emp_blocked') {
      if (relevant) {
        ui.showToast(t('toast.empBlocked'), 'warn');
        input.vibrate(25);
      }
    } else if (event.kind === 'emote') {
      const emoteId = typeof payload.emoteId === 'string' && isEmoteId(payload.emoteId) ? payload.emoteId : 'cheer';
      const icon = payload.bell === true ? '🔔' : EMOTE_ICONS[emoteId];
      if (playerId) trackScene.showEmoteBubble(playerId, icon, false);
    } else if (event.kind === 'cheer') {
      const targetId = typeof payload.targetPlayerId === 'string' ? payload.targetPlayerId : null;
      const fromName = typeof payload.fromName === 'string' ? payload.fromName : '';
      if (targetId) trackScene.showEmoteBubble(targetId, '🎉', true);
      if (fromName) ui.showToast(t('toast.cheered', { name: fromName }), 'success');
    } else if (event.kind === 'air_trick') {
      if (relevant) {
        ui.showToast(t('toast.airTrick'), 'success');
        input.vibrate(25);
      }
    } else if (event.kind === 'perfect_landing') {
      if (relevant) {
        const energy = typeof payload.energy === 'number' ? Math.round(payload.energy) : 40;
        ui.showToast(t('toast.perfectLanding', { energy }), 'success');
        input.vibrate(35);
      }
    } else if (event.kind === 'new_record') {
      const name = typeof payload.playerName === 'string' ? payload.playerName : '';
      const timeMs = typeof payload.timeMs === 'number' ? payload.timeMs : 0;
      if (name && timeMs > 0) {
        ui.showToast(t('toast.newRecord', { name, time: formatRaceTimeMs(timeMs) }), 'success');
      }
    } else if (event.kind === 'countdown_cancelled') {
      clearCountdownAudio();
      ui.setCountdown(null);
      ui.showToast(t('toast.countdownCancelled'), 'info');
    } else if (event.kind === 'player_kicked' && playerId === localId) {
      ui.showToast(t('toast.kicked'), 'warn');
    } else if (event.kind === 'cup_complete') {
      ui.showToast(t('toast.cupComplete'), 'success');
    } else if (event.kind === 'leader_warning') {
      if (payload.targetId === localId) {
        ui.showToast(t('toast.leaderWarning'), 'warn');
        ui.flashEffect('hit');
        input.vibrate(40);
      }
    } else if (event.kind === 'player_eliminated') {
      const name = typeof payload.name === 'string' ? payload.name : '';
      const lap = typeof payload.lap === 'number' ? payload.lap : 1;
      ui.showToast(t('toast.eliminated', { name, lap }), 'warn');
      if (playerId && playerId === localId && role !== 'spectator') {
        role = 'spectator';
        ui.setRole(role, localId);
        trackScene.setRole(role);
      }
    } else if (event.kind === 'chaos_event') {
      const eventId = typeof payload.eventId === 'string' ? payload.eventId : '';
      if (
        eventId === 'crosswind_storm' ||
        eventId === 'tailwind_frenzy' ||
        eventId === 'banana_rain' ||
        eventId === 'solar_storm' ||
        eventId === 'ion_surge' ||
        eventId === 'space_mine_rain'
      ) {
        ui.showToast(t(`toast.chaos.${eventId}` as Parameters<typeof t>[0]), 'info');
      }
    } else if (event.kind === 'hop_dodge') {
      if (relevant) {
        const energy = typeof payload.energy === 'number' ? Math.round(payload.energy) : 12;
        ui.showToast(t('toast.hopDodge', { energy }), 'success');
        audio.play('boost_pad');
        input.vibrate(25);
      }
    } else if (event.kind === 'bounce_pad') {
      if (relevant) {
        ui.showToast(t('toast.bouncePad'), 'info');
        audio.play('boost_pad');
        input.vibrate(20);
      }
    } else if (event.kind === 'crown_steal') {
      const holderId = typeof payload.holderId === 'string' ? payload.holderId : '';
      const holderName = net.room?.players.find((p) => p.id === holderId)?.name ?? '';
      if (holderName) ui.showToast(t('toast.crownSteal', { name: holderName }), 'warn');
      audio.play('lap_complete');
      input.vibrate(30);
    } else if (event.kind === 'sugar_pulse') {
      ui.showToast(t('toast.sugarPulse'), 'info');
      audio.play('shield_break');
    }
  });

  net.onRaceResult((result) => {
    clearCountdownAudio();
    audio.stopRoulette();
    finishSlowMoRemaining = 0;
    wasDrafting = false;
    phase = 'results';
    ui.setCountdown(null);
    ui.setResults(result);
    ui.setPhase('results');
    ui.setRole(role, net.playerId);
    trackScene.setPhase('results');
    trackScene.setRole(role);
    const podiumEntries = result.rankings
      .filter((row) => row.rank >= 1 && row.rank <= 3)
      .map((row) => ({
        playerId: row.playerId,
        name: row.name,
        vehicleId: resolveEffectiveVehicleId(
          net.room?.activeTrackId || net.room?.config.trackId || trackScene.getTrackId(),
          row.vehicleId || defaultVehicleId,
        ),
        color: row.color || '#E63946',
        hatId: row.hatId || null,
        rank: row.rank,
      }));
    trackScene.setPodiumShowcase(true, podiumEntries);
    tvOverlay?.setResults(result.rankings, result.awards, result.teamBattle);
    if (result.highlightReplay && result.highlightReplay.frames.length >= 2) {
      ui.showHighlightBanner(
        result.highlightReplay.captionKey,
        result.highlightReplay.focusPlayerName,
        () => {
          trackScene.setFocusRacer(null);
        },
      );
      trackScene.setFocusRacer(result.highlightReplay.focusPlayerId);
    }
  });

  net.onError((error) => {
    if (error.code === 'already_joined') {
      // Duplicate join attempts are harmless; keep the current session/UI.
      return;
    }
    if (error.code === 'players_not_ready') {
      const count = net.room ? getLobbyStartReadiness(net.room.players).unreadyCount : 0;
      ui.showToast(
        count > 0 ? t('toast.playersNotReady', { count }) : error.message || t('toast.connectionError'),
        'warn',
      );
      return;
    }
    ui.showToast(error.message || error.code || t('toast.connectionError'), 'warn');
    if (error.code === 'invalid_reconnect') {
      // Stored session rejected: fall back cleanly to the join view on the same socket.
      phase = 'lobby';
      role = 'racer';
      ui.setIdentity(null);
      ui.setPhase('lobby');
      ui.setRole('racer');
      ui.setResults(null);
      ui.setCountdown(null);
      trackScene.setLocalPlayerId(null);
      trackScene.setRole('racer');
      trackScene.setPhase('lobby');
      trackScene.syncRacers([]);
    }
  });

  net.onConnectionState(({ state, detail }) => {
    ui.setConnectionState(state, detail);
    if (state === 'connected') {
      if (isTvMode) {
        net.watchTv();
      } else if (pendingJoinPayload && !net.playerId) {
        const payload = pendingJoinPayload;
        pendingJoinPayload = null;
        net.join(payload);
      }
    }
  });

  net.connect();

  // ---- Main render loop ---------------------------------------------------
  const buildLocalSnapshot = (): HudFrameInfo['localSnapshot'] => {
    const room = net.room;
    const localId = net.playerId;
    if (!room || !localId) return null;
    const totalLaps = room.config.laps;
    const snapshot = net.getLatestSnapshot();
    const predicted = net.getLocalRacerState();
    const localSnap = snapshot?.racers.find((racer) => racer.id === localId) ?? null;
    if (role === 'racer') {
      if (predicted) {
        return {
          rank: localSnap?.rank ?? 1,
          lap: Math.max(1, predicted.lap),
          totalLaps,
          speedKmh: predicted.v * 3.6,
          boostEnergy: predicted.boostEnergy,
          boosting: predicted.boosting,
          posture: predicted.posture as Posture,
          heldItem: predicted.heldItem,
          heldItemCharges: predicted.heldItemCharges,
          heldItem2: predicted.heldItem2,
          heldItem2Charges: predicted.heldItem2Charges,
          pendingItem: predicted.pendingItem,
          pendingItemSlot: predicted.pendingItemSlot,
          itemRollEndsAtServerTime: predicted.itemRollEndsAt ?? null,
          superSprintTimer: predicted.superSprintTimer,
          drafting: predicted.drafting,
          shieldTimer: predicted.shieldTimer,
          spinTimer: predicted.spinTimer,
          crosswindTimer: predicted.crosswindTimer,
          s: predicted.s,
        };
      }
      if (localSnap) {
        return {
          rank: localSnap.rank,
          lap: Math.max(1, localSnap.lap),
          totalLaps,
          speedKmh: localSnap.v * 3.6,
          boostEnergy: localSnap.boostEnergy,
          boosting: localSnap.boosting,
          posture: localSnap.posture,
          heldItem: localSnap.heldItem,
          heldItemCharges: localSnap.heldItemCharges ?? 0,
          heldItem2: localSnap.heldItem2 ?? null,
          heldItem2Charges: localSnap.heldItem2Charges ?? 0,
          pendingItem: localSnap.pendingItem ?? null,
          pendingItemSlot: localSnap.pendingItemSlot === 1 ? 1 : 0,
          itemRollEndsAtServerTime: localSnap.itemRollEndsAtServerTime ?? null,
          superSprintTimer: localSnap.superSprintTimer ?? 0,
          drafting: localSnap.drafting === true,
          shieldTimer: localSnap.shieldTimer,
          spinTimer: localSnap.spinTimer,
          crosswindTimer: localSnap.crosswindTimer ?? 0,
          s: localSnap.s,
        };
      }
      return null;
    }
    // Spectator: HUD follows the current spectator camera target.
    const focusId = trackScene.getFocusRacerId() ?? trackScene.cycleSpectatorTarget(0);
    const target = focusId ? snapshot?.racers.find((racer) => racer.id === focusId) : null;
    if (!target) return null;
    return {
      rank: target.rank,
      lap: Math.max(1, target.lap),
      totalLaps,
      speedKmh: target.v * 3.6,
      boostEnergy: target.boostEnergy,
      boosting: target.boosting,
      posture: target.posture,
      heldItem: target.heldItem,
      heldItemCharges: target.heldItemCharges ?? 0,
      heldItem2: target.heldItem2 ?? null,
      heldItem2Charges: target.heldItem2Charges ?? 0,
      pendingItem: target.pendingItem ?? null,
      pendingItemSlot: target.pendingItemSlot === 1 ? 1 : 0,
      itemRollEndsAtServerTime: target.itemRollEndsAtServerTime ?? null,
      superSprintTimer: target.superSprintTimer ?? 0,
      drafting: target.drafting === true,
      shieldTimer: target.shieldTimer,
      spinTimer: target.spinTimer,
      crosswindTimer: target.crosswindTimer ?? 0,
      s: target.s,
    };
  };

  let lastFrameMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
  let inputAccumulator = 0;
  let fpsSmooth = 60;
  let sessionElapsed = 0;
  let fpsProbeSum = 0;
  let fpsProbeCount = 0;

  const frame = (nowMs: number): void => {
    if (disposed) return;
    const dtRaw = (nowMs - lastFrameMs) / 1000;
    lastFrameMs = nowMs;
    const dt = Math.min(Math.max(dtRaw, 0.0001), 0.05);
    // Keep input clock tied to real wall time (up to 0.15 s catch-up) so transient
    // render stalls never starve the 30 Hz server and trigger forward snaps.
    const inputDt = Math.min(Math.max(dtRaw, 0), 0.15);
    const instantFps = 1 / dt;
    fpsSmooth = fpsSmooth <= 0 ? instantFps : fpsSmooth * 0.9 + instantFps * 0.1;
    sessionElapsed += dt;
    if (!autoQualityChecked && sessionElapsed <= FPS_PROBE_SECONDS) {
      fpsProbeSum += instantFps;
      fpsProbeCount += 1;
    }

    // Desktop auto quality tiering from first-3s FPS (phones keep full-effects
    // medium and use adaptive resolution instead of permanently downgrading).
    if (!isMobile && !autoQualityChecked && sessionElapsed >= FPS_PROBE_SECONDS && fpsProbeCount > 0) {
      autoQualityChecked = true;
      const avgFps = fpsProbeSum / fpsProbeCount;
      if (!userChangedQuality && avgFps < LOW_FPS_THRESHOLD) {
        const current = ui.getSettings().quality;
        const nextQuality = current === 'high' ? 'medium' : current === 'medium' ? 'low' : null;
        if (nextQuality) {
          ui.setSettings({ quality: nextQuality });
          applySettings(ui.getSettings(), false);
          ui.showToast(t('toast.lowFpsQuality'), 'info');
        }
      }
    }

    // Feed PlayerInput to the authoritative server at ~30 Hz.
    inputAccumulator += inputDt;
    let steps = 0;
    while (inputAccumulator >= INPUT_STEP_SEC && steps < 5) {
      inputAccumulator -= INPUT_STEP_SEC;
      steps += 1;
      const playerInput = input.nextInput();
      if (net.connectionState === 'connected' && net.playerId) {
        net.sendInput(playerInput);
      }
    }
    if (inputAccumulator > INPUT_STEP_SEC * 5) inputAccumulator = 0;
    net.stepVisualError(dt);

    // Keep UI auto-cruise toggle in sync when the player presses T.
    const autoCruiseNow = input.isAutoCruise();
    if (autoCruiseNow !== lastAutoCruise) {
      lastAutoCruise = autoCruiseNow;
      ui.setSettings({ autoCruise: autoCruiseNow });
      saveSettings(ui.getSettings());
    }

    trackScene.setLookBack(input.isLookBack());

    // Sync racer views: sub-tick extrapolated local prediction + interpolated remotes.
    let renderRacers: RacerRenderState[] = [];
    if (phase === 'lobby') {
      trackScene.syncRacers([]);
    } else {
      renderRacers = net.getRenderRacers(undefined, phase === 'racing' ? inputAccumulator : 0) as RacerRenderState[];
      if (renderRacers.length > 0) trackScene.syncRacers(renderRacers);
    }

    const slowMo = nextSlowMoTimer(finishSlowMoRemaining, dt);
    finishSlowMoRemaining = slowMo.remaining;
    trackScene.setGhostElapsedMs(phase === 'racing' ? net.getRaceElapsedMs() : 0);
    trackScene.setFeatureClock(phase === 'racing' ? net.getRaceElapsedMs() / 1000 : null);
    trackScene.renderFrame(dt * slowMo.scale, true);
    if (tvOverlay && (phase === 'racing' || phase === 'countdown')) {
      const snapNow = net.getLatestSnapshot();
      if (snapNow) {
        tvOverlay.updateLiveStandings(
          snapNow.racers.map((sr) => {
            const p = net.room?.players.find((pl) => pl.id === sr.id);
            return {
              name: p?.name ?? sr.id,
              color: p?.color ?? '#E63946',
              lap: Math.max(1, sr.lap),
              rank: sr.rank,
              eliminated: sr.eliminated,
            };
          }),
        );
      }
    }

    const localForAudio =
      phase === 'racing' && role === 'racer'
        ? net.getLocalRacerState()
        : phase === 'racing'
          ? null
          : null;
    const draftingNow = localForAudio?.drafting === true && phase === 'racing' && role === 'racer';
    if (draftingNow && !wasDrafting) ui.flashEffect('draft');
    wasDrafting = draftingNow;
    const airborneNow =
      phase === 'racing' && role === 'racer' && (localForAudio?.h ?? 0) > 0.12;
    if (wasAirborne && !airborneNow && phase === 'racing' && role === 'racer') {
      audio.play('landing');
      input.vibrate(18);
    }
    wasAirborne = airborneNow;
    audio.updateEngine(
      {
        speed: localForAudio?.v ?? 0,
        boosting: localForAudio?.boosting === true || (localForAudio?.superSprintTimer ?? 0) > 0,
        drafting: localForAudio?.drafting === true,
        spinning: (localForAudio?.spinTimer ?? 0) > 0,
        active: phase === 'racing' && role === 'racer',
      },
      dt,
    );

    const baseDebug = window.__RACE_DEBUG__;
    const predicted = net.getLocalRacerState();
    const snapshot = net.getLatestSnapshot();
    const localSnap =
      snapshot && net.playerId ? snapshot.racers.find((racer) => racer.id === net.playerId) : null;
    const drawCalls = baseDebug?.drawCalls ?? 0;
    const triangles = baseDebug?.triangles ?? 0;
    window.__RACE_DEBUG__ = {
      drawCalls,
      triangles,
      fps: Math.round(fpsSmooth * 10) / 10,
      quality: ui.getSettings().quality,
      phase,
      role,
      racersCount: renderRacers.length,
      trackId: trackScene.getTrackId() ?? '',
      skyPreset: trackScene.getSkyPreset(),
      cameraTargetId: trackScene.getFocusRacerId(),
      localS: predicted?.s ?? localSnap?.s ?? 0,
      localLap: predicted?.lap ?? localSnap?.lap ?? 0,
      connected: net.connectionState === 'connected',
    };

    const minimapRacers = renderRacers.map((r) => {
      const player = net.room?.players.find((p) => p.id === r.id);
      const snap = snapshot?.racers.find((sr) => sr.id === r.id);
      return {
        id: r.id,
        s: r.s,
        d: r.d,
        color: r.color,
        isLocal: r.id === net.playerId,
        isAi: player?.isAi === true || snap?.isAi === true,
        finished: snap?.finished === true,
      };
    });
    const localSnapshotForFrame = buildLocalSnapshot();
    const isFinalLap =
      phase === 'racing' &&
      Boolean(
        localSnapshotForFrame &&
          localSnapshotForFrame.totalLaps > 1 &&
          localSnapshotForFrame.lap >= localSnapshotForFrame.totalLaps,
      );
    bgm.setContextTrack(phase, trackScene.getSkyPreset(), isFinalLap);
    ui.updateHud({
      serverNow: net.serverNow(),
      localSnapshot: localSnapshotForFrame,
      fps: Math.round(fpsSmooth * 10) / 10,
      drawCalls,
      trackId: trackScene.getTrackId() ?? undefined,
      racers: minimapRacers,
    });
  };

  let rafId: number | null = null;
  const rafLoop = (nowMs: number): void => {
    if (disposed) {
      rafId = null;
      return;
    }
    rafId = requestAnimationFrame(rafLoop);
    frame(nowMs);
  };
  const startLoop = (): void => {
    if (disposed || rafId !== null) return;
    lastFrameMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    rafId = requestAnimationFrame(rafLoop);
  };
  const stopLoop = (): void => {
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
  };

  const cleanup = (): void => {
    if (disposed) return;
    disposed = true;
    stopLoop();
    try {
      wakeLock?.release?.().catch(() => undefined);
    } catch {
      // ignore
    }
    window.removeEventListener('pointerdown', onFirstGesture, true);
    window.removeEventListener('keydown', onFirstGesture, true);
    window.removeEventListener('keydown', onBellKey);
    clearCountdownAudio();
    bgm.dispose();
    audio.dispose();
    trackScene.dispose();
    net.dispose();
    input.dispose();
    ui.dispose();
    tvOverlay?.dispose();
    assetManager.dispose();
  };

  // PC bell shortcut (Q / H) — ignored while typing in inputs.
  const onBellKey = (event: KeyboardEvent): void => {
    if (disposed || event.repeat || phase !== 'racing') return;
    const target = event.target as HTMLElement | null;
    const tag = target?.tagName?.toUpperCase() ?? '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || target?.isContentEditable) return;
    if (event.code === 'KeyQ' || event.code === 'KeyH') {
      unlockAllAudio();
      net.sendEmote(event.code === 'KeyQ' ? 'fire' : 'laugh', true);
    }
  };
  window.addEventListener('keydown', onBellKey);

  // Re-request wake lock when returning to a visible tab (auto-released on hide).
  document.addEventListener('visibilitychange', () => {
    audio.setSuspended(document.hidden);
    bgm.setSuspended(document.hidden);
    if (!document.hidden && !disposed && net.playerId) requestWakeLock();
  });
  // iOS Safari / Chromium bfcache: always close the WebSocket on pagehide so
  // cached pages never hold ghost player seats or tvWatchers on the server.
  window.addEventListener('pagehide', (event) => {
    stopLoop();
    if ((event as PageTransitionEvent).persisted) {
      net.disconnect();
      return;
    }
    cleanup();
  });
  window.addEventListener('pageshow', (event) => {
    if (disposed) return;
    startLoop();
    if ((event as PageTransitionEvent).persisted) net.connect();
  });

  startLoop();

  // v1.0: Fetch optional event customization (title / banner / accent color).
  void fetch('/api/event-config')
    .then((res) => (res.ok ? res.json() : null))
    .then((cfg: EventConfig | null) => {
      if (!cfg || disposed) return;
      if (cfg.accentColor && /^#[0-9a-fA-F]{6}$/.test(cfg.accentColor)) {
        document.documentElement.style.setProperty('--event-accent', cfg.accentColor);
      }
      if (cfg.title) {
        document.title = cfg.subtitle ? `${cfg.title} — ${cfg.subtitle}` : cfg.title;
      }
      tvOverlay?.setEventTheme({ title: cfg.title, announcement: cfg.announcement });
    })
    .catch(() => undefined);

  // v1.0: Register PWA Service Worker strictly on HTTPS or localhost.
  if (
    typeof navigator !== 'undefined' &&
    'serviceWorker' in navigator &&
    typeof location !== 'undefined' &&
    (location.protocol === 'https:' ||
      location.hostname === 'localhost' ||
      location.hostname === '127.0.0.1')
  ) {
    void navigator.serviceWorker.register('/sw.js').catch(() => undefined);
  }

  if (bootPlaceholder) bootPlaceholder.remove();
  const app = document.querySelector<HTMLDivElement>('#app');
  if (app) app.dataset.engine = 'ready';
  window.__CYCLE_RACING_APP__ = { assetManager, trackScene, net, input, ui, audio, bgm };
}

main().catch((error) => {
  console.error('[cycle-racing] boot failed', error);
  const placeholder = document.querySelector<HTMLElement>('#boot-placeholder');
  if (placeholder) {
    placeholder.textContent = t('meta.bootFailed', {
      error: error instanceof Error ? error.message : String(error),
    });
  }
});
