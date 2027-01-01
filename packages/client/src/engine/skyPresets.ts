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
  /** Selective bloom post-processing settings. */
  bloomStrength: number;
  bloomRadius: number;
  bloomThreshold: number;
}

export const SKY_PRESETS: Record<SkyPresetKey, SkyPresetConfig> = {
  sunny_day: {
    key: 'sunny_day',
    skyTop: 0x1680f0,
    skyMid: 0x45a8ff,
    skyHorizon: 0xaee4ff,
    skyBottom: 0xdff5ff,
    skyOffset: 30,
    skyExponent: 0.68,
    sunColor: 0xfff3d6,
    sunGlow: 14,
    sunDirection: [-0.52, 0.66, 0.54],
    starIntensity: 0,
    clearColor: 0x8fd2ff,
    fogColor: 0xd4efff,
    fogDensity: 0.00052,
    hemiSky: 0xfffaf0,
    hemiGround: 0x7c9c6b,
    hemiIntensity: 0.62,
    dirColor: 0xfff1d2,
    dirIntensity: 3.1,
    fillColor: 0xc2e2ff,
    fillIntensity: 0.42,
    exposure: 1.0,
    envIntensity: 0.65,
    bloomStrength: 0.16,
    bloomRadius: 0.35,
    bloomThreshold: 1.25,
  },
  neon_night: {
    key: 'neon_night',
    skyTop: 0x050820,
    skyMid: 0x110e3b,
    skyHorizon: 0x2c144e,
    skyBottom: 0x110926,
    skyOffset: 22,
    skyExponent: 0.78,
    sunColor: 0xff4ec4,
    sunGlow: 34,
    sunDirection: [-0.88, 0.18, 0.44],
    starIntensity: 0.85,
    clearColor: 0x0d0924,
    fogColor: 0x160f38,
    fogDensity: 0.00095,
    hemiSky: 0x7b9ce8,
    hemiGround: 0x281848,
    hemiIntensity: 0.56,
    dirColor: 0xc8d4ff,
    dirIntensity: 1.25,
    fillColor: 0xff5ac8,
    fillIntensity: 0.52,
    exposure: 0.90,
    envIntensity: 0.62,
    bloomStrength: 0.22,
    bloomRadius: 0.30,
    bloomThreshold: 1.08,
  },
};

export function isSkyPresetKey(value: string | undefined | null): value is SkyPresetKey {
  return value === 'sunny_day' || value === 'neon_night';
}

/** Resolve an unknown/missing track sky preset to the sunny daytime default. */
export function resolveSkyPreset(preset: string | undefined | null): SkyPresetConfig {
  return preset === 'neon_night' ? SKY_PRESETS.neon_night : SKY_PRESETS.sunny_day;
}
