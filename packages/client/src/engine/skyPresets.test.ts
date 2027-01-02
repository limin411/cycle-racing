import { describe, expect, it } from 'vitest';

import { SKY_PRESETS, isSkyPresetKey, resolveSkyPreset } from './skyPresets';

describe('sky/lighting presets', () => {
  it('defaults unknown or missing presets to sunny day', () => {
    expect(resolveSkyPreset(undefined)).toBe(SKY_PRESETS.sunny_day);
    expect(resolveSkyPreset('')).toBe(SKY_PRESETS.sunny_day);
    expect(resolveSkyPreset('forest_noon')).toBe(SKY_PRESETS.sunny_day);
    expect(resolveSkyPreset('sunny_day')).toBe(SKY_PRESETS.sunny_day);
    expect(isSkyPresetKey('neon_night')).toBe(true);
    expect(isSkyPresetKey('forest_noon')).toBe(false);
  });

  it('resolves neon_night with darker sky, stars, fog and softer/cooler light', () => {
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
    expect(night.starIntensity).toBeGreaterThan(0);
    expect(day.starIntensity).toBe(0);
  });

  it('gives sunny day a layered sky gradient, warm key, cool fill and subtle haze', () => {
    const day = SKY_PRESETS.sunny_day;
    expect(day.skyTop).not.toBe(day.skyMid);
    expect(day.skyMid).not.toBe(day.skyHorizon);
    expect(day.skyHorizon).not.toBe(day.skyBottom);
    expect(day.sunGlow).toBeGreaterThan(1);
    expect(day.fillIntensity).toBeGreaterThan(0);
    expect(day.fillColor).not.toBe(day.dirColor);
    expect(day.fogColor).not.toBeNull();
    expect(day.fogDensity).toBeGreaterThan(0);
    expect(day.fogDensity).toBeLessThan(0.002);
    expect(day.exposure).toBeGreaterThan(0.8);
    expect(day.envIntensity).toBeGreaterThan(0.3);
  });

  it('contains valid numeric values for every preset and field', () => {
    for (const preset of Object.values(SKY_PRESETS)) {
      expect(Number.isFinite(preset.skyTop)).toBe(true);
      expect(Number.isFinite(preset.skyMid)).toBe(true);
      expect(Number.isFinite(preset.skyHorizon)).toBe(true);
      expect(Number.isFinite(preset.skyBottom)).toBe(true);
      expect(Number.isFinite(preset.sunColor)).toBe(true);
      expect(preset.sunGlow).toBeGreaterThan(0);
      expect(preset.sunDirection).toHaveLength(3);
      const length = Math.hypot(...preset.sunDirection);
      expect(length).toBeGreaterThan(0.9);
      expect(length).toBeLessThan(1.1);
      expect(preset.starIntensity).toBeGreaterThanOrEqual(0);
      expect(preset.fillIntensity).toBeGreaterThan(0);
      expect(preset.exposure).toBeGreaterThan(0);
      expect(preset.envIntensity).toBeGreaterThan(0);
    }
  });

  it('keeps the theme presets aligned with track metadata ids', () => {
    expect(Object.keys(SKY_PRESETS).sort()).toEqual([
      'desert_noon',
      'forest_morning',
      'neon_night',
      'shenzhen_day',
      'sky_candy',
      'snow_dusk',
      'space_orbit',
      'sunny_day',
      'toy_workshop',
      'water_sunny',
      'west_lake_day',
    ]);
    expect(SKY_PRESETS.neon_night.key).toBe('neon_night');
    expect(SKY_PRESETS.sunny_day.key).toBe('sunny_day');
    expect(SKY_PRESETS.shenzhen_day.key).toBe('shenzhen_day');
    expect(SKY_PRESETS.forest_morning.key).toBe('forest_morning');
    expect(SKY_PRESETS.snow_dusk.key).toBe('snow_dusk');
    expect(SKY_PRESETS.desert_noon.key).toBe('desert_noon');
    expect(SKY_PRESETS.sky_candy.key).toBe('sky_candy');
  });
});
