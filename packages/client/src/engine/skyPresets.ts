/**
 * Theme sky/lighting presets driven by TrackMeta.skyPreset (Phase 3+).
 * Pure config module so palette values can be unit-tested without WebGL.
 */

export type SkyPresetKey = 'sunny_day' | 'neon_night';

export interface SkyPresetConfig {
  key: SkyPresetKey;
  /** Gradient stops: zenith -> mid sky -> horizon -> below horizon. */
  skyTop: number;
  skyMid: number;
  skyHorizon: number;
  skyBottom: number;
  skyOffset: number;
  skyExponent: number;
  /** Sun/city glow colour and angular tightness (higher = tighter). */
  sunColor: number;
  sunGlow: number;
  /** Unit-ish direction towards the sun/glow (Three.js Y-up space). */
  sunDirection: [number, number, number];
  starIntensity: number;
  clearColor: number;
  fogColor: number | null;
  fogDensity: number;
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  /** Warm key light (casts shadows). */
  dirColor: number;
  dirIntensity: number;
  /** Cool/magenta fill light that lifts shadow sides. */
  fillColor: number;
  fillIntensity: number;
  /** Tone mapping exposure. */
  exposure: number;
  /** Environment-map contribution for reflections + ambient IBL. */
  envIntensity: number;
}

export const SKY_PRESETS: Record<SkyPresetKey, SkyPresetConfig> = {
  sunny_day: {
    key: 'sunny_day',
    skyTop: 0x0f6fdf,
    skyMid: 0x2e95f2,
    skyHorizon: 0x98d9ff,
    skyBottom: 0xc9ecff,
    skyOffset: 30,
    skyExponent: 0.72,
    sunColor: 0xfff0d5,
    sunGlow: 10,
    sunDirection: [-0.55, 0.68, 0.48],
    starIntensity: 0,
    clearColor: 0x8fc7f0,
    fogColor: 0xcfe9ff,
    fogDensity: 0.00035,
    hemiSky: 0xfff8ea,
    hemiGround: 0x8b8a70,
    hemiIntensity: 0.44,
    dirColor: 0xffeccb,
    dirIntensity: 3.3,
    fillColor: 0xcfe0ff,
    fillIntensity: 0.28,
    exposure: 0.98,
    envIntensity: 0.5,
  },
  neon_night: {
    key: 'neon_night',
    skyTop: 0x070e38,
    skyMid: 0x1c1560,
    skyHorizon: 0x3a267e,
    skyBottom: 0x1c1146,
    skyOffset: 20,
    skyExponent: 0.8,
    sunColor: 0x6a52c8,
    sunGlow: 50,
    sunDirection: [-0.94, 0.2, 0.28],
    starIntensity: 0.5,
    clearColor: 0x160f3d,
    fogColor: 0x281b5a,
    fogDensity: 0.0012,
    hemiSky: 0xbfd0ff,
    hemiGround: 0x3b2b66,
    hemiIntensity: 0.85,
    dirColor: 0xd8dcff,
    dirIntensity: 1.85,
    fillColor: 0xff7ad9,
    fillIntensity: 0.55,
    exposure: 1.12,
    envIntensity: 0.85,
  },
};

export function isSkyPresetKey(value: string | undefined | null): value is SkyPresetKey {
  return value === 'sunny_day' || value === 'neon_night';
}

/** Resolve an unknown/missing track sky preset to the sunny daytime default. */
export function resolveSkyPreset(preset: string | undefined | null): SkyPresetConfig {
  return preset === 'neon_night' ? SKY_PRESETS.neon_night : SKY_PRESETS.sunny_day;
}
