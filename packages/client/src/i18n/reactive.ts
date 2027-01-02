/**
 * Reactive SolidJS bindings over the pure i18n module (`./index.ts`).
 *
 * Every helper reads `activeLocale()` so SolidJS tracks locale switches and
 * immediately re-renders all labels, dropdown options, badges, and buttons.
 */
import type { AiDifficulty, ItemId } from '@cycle-racing/shared';
import type { BgmTrackMode } from '../audio/BgmPlayer';
import type { RendererBackendKind } from '../engine/renderer/createRenderer';
import type { QualityTier } from '../engine/TrackScene';
import { activeLocale, setActiveLocale } from '../store/gameStore';
import {
  getAiDifficultyLabel,
  getBgmTrackLabel,
  getHatLabel,
  getItemLabel,
  getTrackName,
  getVehicleName,
  MESSAGES,
  setLocale,
  t,
  type Locale,
  type MessageKey,
  type MessageParams,
} from './index';

const MODE_KEY_MAP: Record<string, MessageKey> = {
  single: 'lobby.modeSingle',
  grand_prix: 'lobby.modeGrandPrix',
  elimination: 'lobby.modeElimination',
  team_battle: 'lobby.modeTeamBattle',
  party_chaos: 'lobby.modePartyChaos',
  time_trial: 'lobby.modeTimeTrial',
  crown_chase: 'mode.crown_chase',
};

const QUALITY_KEY_MAP: Record<QualityTier, MessageKey> = {
  low: 'settings.qualityLow',
  medium: 'settings.qualityMedium',
  high: 'settings.qualityHigh',
  ultra: 'settings.qualityUltra',
};

const TV_CAM_KEY_MAP: Record<string, MessageKey> = {
  auto: 'tv.camAuto',
  chase: 'tv.camChase',
  duel: 'tv.camDuel',
  aerial: 'tv.camAerial',
  hero: 'tv.camHero',
};

export function changeLocale(next: Locale): void {
  setLocale(next);
  setActiveLocale(next);
}

export function tr(key: MessageKey, params?: MessageParams): string {
  return t(key, params, activeLocale());
}

export function trTrack(id: string, fallback?: string): string {
  return getTrackName(id, fallback, activeLocale());
}

export function trVehicle(id: string, fallback?: string): string {
  return getVehicleName(id, fallback, activeLocale());
}

export function trHat(id: string, fallback?: string): string {
  return getHatLabel(id, fallback, activeLocale());
}

export function trItem(id: ItemId | string, fallback?: string): string {
  return getItemLabel(id, fallback, activeLocale());
}

export function trAi(difficulty: AiDifficulty | string): string {
  return getAiDifficultyLabel(difficulty, activeLocale());
}

export function trBgm(mode: BgmTrackMode | string): string {
  return getBgmTrackLabel(mode, activeLocale());
}

export function trMode(mode: string): string {
  const loc = activeLocale();
  const key = MODE_KEY_MAP[mode];
  if (key) return t(key, undefined, loc);
  return mode.replaceAll('_', ' ');
}

export function trVariant(variant: string): string {
  const loc = activeLocale();
  const key = `variant.${variant}` as MessageKey;
  if (key in MESSAGES[loc]) return t(key, undefined, loc);
  return variant;
}

export function trMutator(id: string): string {
  const loc = activeLocale();
  const key = `mutator.${id}` as MessageKey;
  if (key in MESSAGES[loc]) return t(key, undefined, loc);
  return id.replaceAll('_', ' ');
}

export function trPreset(id: string): string {
  const loc = activeLocale();
  const key = `preset.${id}` as MessageKey;
  if (key in MESSAGES[loc]) return t(key, undefined, loc);
  return id.replaceAll('_', ' ');
}

export function trSurface(tag: string): string {
  const loc = activeLocale();
  const key = `surface.${tag}` as MessageKey;
  if (key in MESSAGES[loc]) return t(key, undefined, loc);
  return tag;
}

export function trQuality(tier: QualityTier): string {
  return t(QUALITY_KEY_MAP[tier], undefined, activeLocale());
}

export function trTvCam(cam: string): string {
  const loc = activeLocale();
  const key = TV_CAM_KEY_MAP[cam];
  if (key) return t(key, undefined, loc);
  return cam;
}

export function trRendererBackend(kind: RendererBackendKind): string {
  return t(
    kind === 'webgpu' ? 'settings.backendWebgpu' : 'settings.backendWebgl2',
    undefined,
    activeLocale(),
  );
}

/**
 * Use localized title/subtitle when the server still serves the built-in default
 * strings; preserve custom titles/subtitles configured by an event organizer.
 */
export function resolveLocalizedEventText(
  rawTitle: string,
  rawSubtitle: string,
): { title: string; subtitle: string } {
  const loc = activeLocale();
  const isDefaultTitle = !rawTitle.trim() || rawTitle === 'Cycle Racing v2';
  const isDefaultSubtitle = !rawSubtitle.trim() || rawSubtitle === 'Rapier 3D • Colyseus Party Edition';
  return {
    title: isDefaultTitle ? t('join.title', undefined, loc) : rawTitle,
    subtitle: isDefaultSubtitle ? t('join.subtitle', undefined, loc) : rawSubtitle,
  };
}
