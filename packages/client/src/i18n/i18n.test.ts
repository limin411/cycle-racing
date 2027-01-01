import { describe, expect, it } from 'vitest';

import {
  LOCALE_STORAGE_KEY,
  MESSAGES,
  SUPPORTED_LOCALES,
  detectLocale,
  getAiDifficultyLabel,
  getAwardDisplay,
  getBgmTrackLabel,
  getFunNames,
  getHatLabel,
  getItemLabel,
  getTrackName,
  getVehicleName,
  matchLocaleTag,
  t,
} from './index';

function extractPlaceholders(str: string): string[] {
  return [...str.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
}

function fakeStorage(initial: Record<string, string> = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
  };
}

describe('i18n dictionaries and helpers', () => {
  it('keeps 100% key and placeholder parity across en, zh-CN, and zh-TW', () => {
    const enKeys = Object.keys(MESSAGES.en).sort();
    for (const locale of SUPPORTED_LOCALES) {
      expect(Object.keys(MESSAGES[locale]).sort()).toEqual(enKeys);
      for (const key of enKeys) {
        const ref = MESSAGES.en[key as keyof typeof MESSAGES.en];
        const val = MESSAGES[locale][key as keyof typeof MESSAGES.en];
        expect(val.trim().length, `${locale}:${key} empty`).toBeGreaterThan(0);
        expect(extractPlaceholders(val), `${locale}:${key} placeholders`).toEqual(
          extractPlaceholders(ref),
        );
      }
    }
  });

  it('matches BCP-47 tags and falls back to saved locale or English', () => {
    expect(matchLocaleTag('en-US')).toBe('en');
    expect(matchLocaleTag('zh-CN')).toBe('zh-CN');
    expect(matchLocaleTag('zh-Hans-SG')).toBe('zh-CN');
    expect(matchLocaleTag('zh-TW')).toBe('zh-TW');
    expect(matchLocaleTag('zh-HK')).toBe('zh-TW');
    expect(matchLocaleTag('zh-Hant')).toBe('zh-TW');
    expect(matchLocaleTag('fr-FR')).toBeNull();

    expect(detectLocale(fakeStorage({ [LOCALE_STORAGE_KEY]: 'zh-TW' }), ['en-US'])).toBe('zh-TW');
    expect(detectLocale(fakeStorage(), ['fr-FR', 'zh-HK'])).toBe('zh-TW');
    expect(detectLocale(fakeStorage(), ['zh-CN'])).toBe('zh-CN');
    expect(detectLocale(fakeStorage(), ['ja-JP'])).toBe('en');
  });

  it('interpolates parameters and resolves domain labels across locales', () => {
    expect(t('toast.lap', { lap: 2 }, 'en')).toBe('Lap 2!');
    expect(t('toast.lap', { lap: 2 }, 'zh-CN')).toBe('第 2 圈!');
    expect(t('toast.lap', { lap: 2 }, 'zh-TW')).toBe('第 2 圈!');

    expect(getTrackName('sunny_seaside', 'fallback', 'en')).toBe('Sunny Seaside Loop');
    expect(getVehicleName('road_bike', 'fallback', 'zh-TW')).toBe('追風公路車');
    expect(getHatLabel('hat_crown', 'fallback', 'en')).toContain('Crown');
    expect(getItemLabel('banana_peel', 'fallback', 'en')).toBe('Banana Peel');
    expect(getAiDifficultyLabel('hard', 'zh-TW')).toBe('困難');
    expect(getBgmTrackLabel('neon_night', 'en')).toBe('Neon Rain Sprint');
    expect(getFunNames('en').length).toBeGreaterThan(10);
    expect(getFunNames('zh-CN').length).toBe(getFunNames('en').length);
    expect(getFunNames('zh-TW').length).toBe(getFunNames('en').length);

    expect(
      getAwardDisplay(
        {
          id: 'item_master',
          title: '道具大师',
          description: '本局释放道具次数最多',
          playerId: 'p1',
          playerName: 'Alex',
          valueLabel: '5 次',
        },
        'en',
      ),
    ).toEqual({
      title: 'Item Master',
      description: 'Most items deployed this race',
      valueLabel: '5x',
    });

    expect(
      getAwardDisplay(
        {
          id: 'line_master',
          title: '弯道稳健王',
          description: '最稳走线，最少驶入路肩',
          playerId: 'p1',
          playerName: 'Alex',
          valueLabel: '1.2 s 路肩',
        },
        'zh-TW',
      ),
    ).toEqual({
      title: '彎道穩健王',
      description: '最穩走線，最少駛入路肩',
      valueLabel: '1.2 s 路肩',
    });
  });
});
