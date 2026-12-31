/**
 * Theme sky/lighting presets driven by TrackMeta.skyPreset (Phase 3).
 * Pure config module so palette values can be unit-tested without WebGL.
 */

export type SkyPresetKey = 'sunny_day' | 'neon_night';

export interface SkyPresetConfig {
  key: SkyPresetKey;
  skyTop: number;
  skyBottom: number;
  skyOffset: number;
  skyExponent: number;
  clearColor: number;
  fogColor: number | null;
  fogDensity: number;
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  dirColor: number;
  dirIntensity: number;
}

export const SKY_PRESETS: Record<SkyPresetKey, SkyPresetConfig> = {
  sunny_day: {
    key: 'sunny_day',
    skyTop: 0x3f8fe0,
    skyBottom: 0xdaf0ff,
    skyOffset: 30,
    skyExponent: 0.65,
    clearColor: 0x8fc7f0,
    fogColor: null,
    fogDensity: 0,
    hemiSky: 0xdff3ff,
    hemiGround: 0x4d6b3c,
    hemiIntensity: 1.05,
    dirColor: 0xfff3d6,
    dirIntensity: 2.4,
  },
  neon_night: {
    key: 'neon_night',
    skyTop: 0x101a55,
    skyBottom: 0x8a45c4,
    skyOffset: 20,
    skyExponent: 0.75,
    clearColor: 0x1d1446,
    fogColor: 0x281b5a,
    fogDensity: 0.0012,
    hemiSky: 0xc4d2ff,
    hemiGround: 0x40306a,
    hemiIntensity: 1.55,
    dirColor: 0xd6e0ff,
    dirIntensity: 2.25,
  },
};

/** Resolve an unknown/missing track sky preset to the sunny daytime default. */
export function resolveSkyPreset(preset: string | undefined | null): SkyPresetConfig {
  return preset === 'neon_night' ? SKY_PRESETS.neon_night : SKY_PRESETS.sunny_day;
}
