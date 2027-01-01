/**
 * Local settings persistence for the client (Phase 2 T2.5).
 *
 * Pure and injectable so legacy compatibility, clamping and corrupt-JSON
 * behavior can be tested without a browser environment.
 */
import type { UiSettings } from './AppUI';
import { isBgmTrackMode } from '../audio/BgmPlayer';

export const SETTINGS_STORAGE_KEY = 'cycle_racing_settings_v1';
export const MOBILE_STEER_STORAGE_KEY = 'cycle_racing_mobile_steer_mode_v1';

export interface LoadedSettings {
  settings: UiSettings;
  /** True when the user already customised settings in a previous session. */
  explicit: boolean;
}

type SettingsStorage = Pick<Storage, 'getItem' | 'setItem'>;

function defaultStorage(): SettingsStorage | null {
  try {
    if (typeof localStorage !== 'undefined') return localStorage;
  } catch {
    /* storage may be blocked (private mode / sandboxed iframe) */
  }
  return null;
}

function isQualityTier(value: unknown): value is UiSettings['quality'] {
  return value === 'ultra' || value === 'high' || value === 'medium' || value === 'low';
}

function isSteerMode(value: unknown): value is UiSettings['mobileSteerMode'] {
  return value === 'buttons' || value === 'joystick';
}

export function defaultSettings(fallbackQuality: UiSettings['quality'] = 'high'): UiSettings {
  return {
    quality: fallbackQuality,
    autoCruise: true,
    mobileSteerMode: 'buttons',
    soundEnabled: true,
    masterVolume: 0.7,
    bgmEnabled: true,
    bgmVolume: 0.42,
    bgmTrackMode: 'auto',
  };
}

export function loadSavedSettings(
  storage: SettingsStorage | null = defaultStorage(),
  fallbackQuality: UiSettings['quality'] = 'high',
): LoadedSettings {
  const fallback = defaultSettings(fallbackQuality);
  try {
    if (!storage) return { settings: fallback, explicit: false };
    const raw = storage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return { settings: fallback, explicit: false };
    const parsed = JSON.parse(raw) as Partial<UiSettings> | null;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { settings: fallback, explicit: false };
    }
    const merged: UiSettings = { ...fallback };
    let explicit = false;
    if (isQualityTier(parsed.quality)) {
      merged.quality = parsed.quality;
      explicit = true;
    }
    if (typeof parsed.autoCruise === 'boolean') merged.autoCruise = parsed.autoCruise;
    if (isSteerMode(parsed.mobileSteerMode)) {
      merged.mobileSteerMode = parsed.mobileSteerMode;
    } else {
      // Migrate the Phase 1 standalone mobile steer-mode key when the merged
      // settings object has no valid value yet.
      try {
        const legacySteer = storage.getItem(MOBILE_STEER_STORAGE_KEY);
        if (isSteerMode(legacySteer)) merged.mobileSteerMode = legacySteer;
      } catch {
        /* ignore legacy read failures */
      }
    }
    if (typeof parsed.soundEnabled === 'boolean') merged.soundEnabled = parsed.soundEnabled;
    if (typeof parsed.masterVolume === 'number' && Number.isFinite(parsed.masterVolume)) {
      merged.masterVolume = Math.min(1, Math.max(0, parsed.masterVolume));
    }
    if (typeof parsed.bgmEnabled === 'boolean') merged.bgmEnabled = parsed.bgmEnabled;
    if (typeof parsed.bgmVolume === 'number' && Number.isFinite(parsed.bgmVolume)) {
      merged.bgmVolume = Math.min(1, Math.max(0, parsed.bgmVolume));
    }
    if (isBgmTrackMode(parsed.bgmTrackMode)) merged.bgmTrackMode = parsed.bgmTrackMode;
    return { settings: merged, explicit };
  } catch {
    return { settings: fallback, explicit: false };
  }
}

export function saveSettings(
  settings: UiSettings,
  storage: SettingsStorage | null = defaultStorage(),
): void {
  if (!storage) return;
  try {
    storage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // ignore storage quota / private-mode failures
  }
  try {
    storage.setItem(MOBILE_STEER_STORAGE_KEY, settings.mobileSteerMode);
  } catch {
    // ignore legacy second-write failures
  }
}
