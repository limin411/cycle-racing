import type { AiDifficulty, ItemId, PartyAward } from '@cycle-racing/shared';
import type { BgmTrackMode } from '../audio/BgmPlayer';
import { en, type MessageDict, type MessageKey } from './en';
import { zhCN } from './zh-CN';
import { zhTW } from './zh-TW';
import { LOCALE_LABELS, SUPPORTED_LOCALES, type Locale, type MessageParams } from './types';

export { LOCALE_LABELS, SUPPORTED_LOCALES };
export type { Locale, MessageDict, MessageKey, MessageParams };

export const LOCALE_STORAGE_KEY = 'cycle_racing_locale_v1';

export const MESSAGES: Record<Locale, MessageDict> = {
  en,
  'zh-CN': zhCN,
  'zh-TW': zhTW,
};

const FUN_NAMES_BY_LOCALE: Record<Locale, readonly string[]> = {
  en: [
    'WindChaser',
    'BananaKnight',
    'SprintKing',
    'DraftHunter',
    'TurboPrince',
    'ApexHero',
    'ChainKeeper',
    'FinishFlash',
    'ItemWizard',
    'AeroCutie',
    'SpeedSnail',
    'LineBreaker',
    'SparkTire',
    'BellRinger',
    'HillFlyer',
    'HappyPedal',
    'WheelStreak',
    'BoostBuddy',
    'BarCaptain',
    'FinalLapper',
    'RainbowDash',
    'GarageAce',
  ],
  'zh-CN': [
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
  ],
  'zh-TW': [
    '追風少年',
    '香蕉騎士',
    '搖車之王',
    '尾流獵人',
    '氮氣小王子',
    '彎道超車王',
    '不掉鏈車神',
    '衝線小旋風',
    '道具大魔王',
    '破風小可愛',
    '極速小蝸牛',
    '終點線殺手',
    '輪胎冒火星',
    '鈴鐺響叮噹',
    '山坡飛人',
    '快樂踩踏者',
    '風火輪少俠',
    '加速度達人',
    '車把指揮官',
    '最後一圈王',
    '彩虹衝刺者',
    '車庫小霸王',
  ],
};

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

function defaultStorage(): StorageLike | null {
  try {
    if (typeof localStorage !== 'undefined') return localStorage;
  } catch {
    /* ignore blocked storage */
  }
  return null;
}

export function isLocale(value: unknown): value is Locale {
  return typeof value === 'string' && (SUPPORTED_LOCALES as readonly string[]).includes(value);
}

/** Map a BCP-47 language tag (e.g. `zh-HK`, `zh-Hans`, `en-US`) to a supported locale. */
export function matchLocaleTag(tag: string | null | undefined): Locale | null {
  if (!tag || typeof tag !== 'string') return null;
  const normalized = tag.trim().toLowerCase().replace(/_/g, '-');
  if (!normalized) return null;
  if (normalized === 'en' || normalized.startsWith('en-')) return 'en';
  if (
    normalized === 'zh-tw' ||
    normalized === 'zh-hk' ||
    normalized === 'zh-mo' ||
    normalized.startsWith('zh-hant')
  ) {
    return 'zh-TW';
  }
  if (normalized === 'zh' || normalized.startsWith('zh-')) return 'zh-CN';
  return null;
}

export function detectLocale(
  storage: StorageLike | null = defaultStorage(),
  navigatorLanguages?: readonly string[],
): Locale {
  try {
    const saved = storage?.getItem(LOCALE_STORAGE_KEY);
    if (isLocale(saved)) return saved;
  } catch {
    /* ignore storage read errors */
  }

  const langs =
    navigatorLanguages ??
    (typeof navigator !== 'undefined'
      ? [...(navigator.languages ?? []), navigator.language].filter(Boolean)
      : []);
  for (const tag of langs) {
    const matched = matchLocaleTag(tag);
    if (matched) return matched;
  }
  return 'en';
}

let currentLocale: Locale = detectLocale();
const listeners = new Set<(locale: Locale) => void>();

export function getLocale(): Locale {
  return currentLocale;
}

export function applyDocumentLocale(locale: Locale = currentLocale): void {
  if (typeof document === 'undefined') return;
  document.documentElement.lang = locale;
  document.title = t('meta.title', undefined, locale);
}

export function setLocale(
  next: Locale,
  options: { persist?: boolean; storage?: StorageLike | null } = {},
): void {
  if (!isLocale(next)) return;
  const changed = next !== currentLocale;
  currentLocale = next;
  if (options.persist !== false) {
    const storage = options.storage ?? defaultStorage();
    try {
      storage?.setItem(LOCALE_STORAGE_KEY, next);
    } catch {
      /* ignore storage write errors */
    }
  }
  applyDocumentLocale(next);
  if (changed) {
    for (const listener of [...listeners]) listener(next);
  }
}

export function onLocaleChange(listener: (locale: Locale) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function t(key: MessageKey, params?: MessageParams, locale: Locale = currentLocale): string {
  const dict = MESSAGES[locale] ?? MESSAGES.en;
  const template = dict[key] ?? MESSAGES.en[key] ?? key;
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (_match, name: string) => {
    const val = params[name];
    return val === undefined ? `{${name}}` : String(val);
  });
}

export function getFunNames(locale: Locale = currentLocale): readonly string[] {
  return FUN_NAMES_BY_LOCALE[locale] ?? FUN_NAMES_BY_LOCALE.en;
}

export function getTrackName(id: string, fallback?: string, locale: Locale = currentLocale): string {
  const key = `track.${id}` as MessageKey;
  if (key in MESSAGES[locale]) return t(key, undefined, locale);
  return fallback || id;
}

export function getVehicleName(id: string, fallback?: string, locale: Locale = currentLocale): string {
  const key = `vehicle.${id}` as MessageKey;
  if (key in MESSAGES[locale]) return t(key, undefined, locale);
  return fallback || id;
}

export function getHatLabel(id: string, fallback?: string, locale: Locale = currentLocale): string {
  const key = `hat.${id}` as MessageKey;
  if (key in MESSAGES[locale]) return t(key, undefined, locale);
  return fallback || id;
}

export function getItemLabel(id: ItemId | string, fallback?: string, locale: Locale = currentLocale): string {
  const key = `item.${id}` as MessageKey;
  if (key in MESSAGES[locale]) return t(key, undefined, locale);
  return fallback || id;
}

export function getAiDifficultyLabel(difficulty: AiDifficulty | string, locale: Locale = currentLocale): string {
  const key = `ai.${difficulty}` as MessageKey;
  if (key in MESSAGES[locale]) return t(key, undefined, locale);
  return String(difficulty);
}

export function getBgmTrackLabel(mode: BgmTrackMode | string, locale: Locale = currentLocale): string {
  const key = `bgm.${mode}` as MessageKey;
  if (key in MESSAGES[locale]) return t(key, undefined, locale);
  return String(mode);
}

export function getAwardDisplay(
  award: PartyAward,
  locale: Locale = currentLocale,
): { title: string; description: string; valueLabel: string } {
  const titleKey = `award.${award.id}.title` as MessageKey;
  const descKey = `award.${award.id}.desc` as MessageKey;
  const valueKey = `award.${award.id}.value` as MessageKey;

  const title = titleKey in MESSAGES[locale] ? t(titleKey, undefined, locale) : award.title || t('results.awardFallback', undefined, locale);
  const description = descKey in MESSAGES[locale] ? t(descKey, undefined, locale) : award.description || '';

  let valueLabel = award.valueLabel || '';
  if (valueKey in MESSAGES[locale] && valueLabel) {
    const numMatch = /([\d.]+)/.exec(valueLabel);
    if (numMatch) {
      valueLabel = t(valueKey, { val: numMatch[1] }, locale);
    }
  }
  return { title, description, valueLabel };
}
