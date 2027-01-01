import { describe, expect, it } from 'vitest';

import {
  MOBILE_STEER_STORAGE_KEY,
  SETTINGS_STORAGE_KEY,
  loadSavedSettings,
  saveSettings,
} from './settingsStorage';

function fakeStorage(initial: Record<string, string> = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
    dump: () => Object.fromEntries(map),
  };
}

describe('client settings storage', () => {
  it('returns defaults with explicit=false when storage is missing, empty or unreadable', () => {
    for (const storage of [null, fakeStorage()]) {
      const loaded = loadSavedSettings(storage, 'medium');
      expect(loaded.explicit).toBe(false);
      expect(loaded.settings).toEqual({
        quality: 'medium',
        autoCruise: true,
        mobileSteerMode: 'buttons',
        soundEnabled: true,
        masterVolume: 0.7,
        bgmEnabled: true,
        bgmVolume: 0.42,
        bgmTrackMode: 'auto',
      });
    }
    const throwing = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    };
    expect(loadSavedSettings(throwing, 'low')).toMatchObject({
      explicit: false,
      settings: { quality: 'low', soundEnabled: true, masterVolume: 0.7 },
    });
    expect(() => saveSettings(loadSavedSettings(null).settings, throwing)).not.toThrow();
    expect(() =>
      loadSavedSettings(fakeStorage({ [SETTINGS_STORAGE_KEY]: '{bad json' }), 'high'),
    ).not.toThrow();
    expect(
      loadSavedSettings(fakeStorage({ [SETTINGS_STORAGE_KEY]: '{bad json' }), 'high').explicit,
    ).toBe(false);
    expect(
      loadSavedSettings(fakeStorage({ [SETTINGS_STORAGE_KEY]: 'null' }), 'high').settings.quality,
    ).toBe('high');
  });

  it('merges legacy v1 settings and fills new audio defaults without losing fields', () => {
    const storage = fakeStorage({
      [SETTINGS_STORAGE_KEY]: JSON.stringify({
        quality: 'medium',
        autoCruise: false,
        mobileSteerMode: 'joystick',
      }),
    });
    const loaded = loadSavedSettings(storage, 'high');
    expect(loaded).toEqual({
      explicit: true,
      settings: {
        quality: 'medium',
        autoCruise: false,
        mobileSteerMode: 'joystick',
        soundEnabled: true,
        masterVolume: 0.7,
        bgmEnabled: true,
        bgmVolume: 0.42,
        bgmTrackMode: 'auto',
      },
    });
  });

  it('clamps volume, rejects invalid fields and migrates the legacy steer-mode key', () => {
    const loaded = loadSavedSettings(
      fakeStorage({
        [SETTINGS_STORAGE_KEY]: JSON.stringify({
          quality: 'invalid',
          autoCruise: 'yes',
          soundEnabled: false,
          masterVolume: 5,
          bgmEnabled: false,
          bgmVolume: 2.5,
          bgmTrackMode: 'invalid',
          mobileSteerMode: 'invalid',
        }),
        [MOBILE_STEER_STORAGE_KEY]: 'joystick',
      }),
      'low',
    );
    expect(loaded).toEqual({
      explicit: false,
      settings: {
        quality: 'low',
        autoCruise: true,
        mobileSteerMode: 'joystick',
        soundEnabled: false,
        masterVolume: 1,
        bgmEnabled: false,
        bgmVolume: 1,
        bgmTrackMode: 'auto',
      },
    });
    expect(
      loadSavedSettings(fakeStorage({ [SETTINGS_STORAGE_KEY]: JSON.stringify({ quality: 'ultra' }) }), 'high'),
    ).toMatchObject({ explicit: true, settings: { quality: 'ultra' } });
    const negative = loadSavedSettings(
      fakeStorage({
        [SETTINGS_STORAGE_KEY]: JSON.stringify({ quality: 'high', masterVolume: -3 }),
      }),
      'low',
    );
    expect(negative.settings.masterVolume).toBe(0);
    const nan = loadSavedSettings(
      fakeStorage({
        [SETTINGS_STORAGE_KEY]: JSON.stringify({ quality: 'high', masterVolume: '0.5' }),
      }),
      'low',
    );
    expect(nan.settings.masterVolume).toBe(0.7);
  });

  it('persists both the full settings object and legacy mobile steer mode key', () => {
    const storage = fakeStorage();
    saveSettings(
      {
        quality: 'high',
        autoCruise: false,
        mobileSteerMode: 'joystick',
        soundEnabled: false,
        masterVolume: 0.35,
        bgmEnabled: true,
        bgmVolume: 0.55,
        bgmTrackMode: 'neon_night',
      },
      storage,
    );
    const map = storage.dump();
    expect(map[MOBILE_STEER_STORAGE_KEY]).toBe('joystick');
    expect(JSON.parse(map[SETTINGS_STORAGE_KEY])).toEqual({
      quality: 'high',
      autoCruise: false,
      mobileSteerMode: 'joystick',
      soundEnabled: false,
      masterVolume: 0.35,
      bgmEnabled: true,
      bgmVolume: 0.55,
      bgmTrackMode: 'neon_night',
    });
  });
});
