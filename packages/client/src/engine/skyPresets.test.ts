import { describe, expect, it } from 'vitest';

import { SKY_PRESETS, resolveSkyPreset } from './skyPresets';

describe('sky/lighting presets', () => {
  it('defaults unknown or missing presets to sunny day', () => {
    expect(resolveSkyPreset(undefined)).toBe(SKY_PRESETS.sunny_day);
    expect(resolveSkyPreset('')).toBe(SKY_PRESETS.sunny_day);
    expect(resolveSkyPreset('forest_noon')).toBe(SKY_PRESETS.sunny_day);
    expect(resolveSkyPreset('sunny_day')).toBe(SKY_PRESETS.sunny_day);
  });

  it('resolves neon_night with dark sky, fog, cooler light and dimmer sun', () => {
    const night = resolveSkyPreset('neon_night');
    const day = SKY_PRESETS.sunny_day;
    expect(night).toBe(SKY_PRESETS.neon_night);
    expect(night.fogColor).not.toBeNull();
    expect(night.fogDensity).toBeGreaterThan(0);
    expect(night.clearColor).not.toBe(day.clearColor);
    expect(night.skyTop).not.toBe(day.skyTop);
    expect(night.skyBottom).not.toBe(day.skyBottom);
    expect(night.dirIntensity).toBeLessThan(day.dirIntensity);
    expect(night.hemiIntensity).not.toBe(day.hemiIntensity);
    expect(night.dirColor).not.toBe(day.dirColor);
    expect(day.fogColor).toBeNull();
    expect(day.fogDensity).toBe(0);
  });

  it('keeps the theme presets aligned with track metadata ids', () => {
    expect(Object.keys(SKY_PRESETS).sort()).toEqual(['neon_night', 'sunny_day']);
    expect(SKY_PRESETS.neon_night.key).toBe('neon_night');
    expect(SKY_PRESETS.sunny_day.key).toBe('sunny_day');
  });
});
