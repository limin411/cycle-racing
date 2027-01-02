/**
 * Theme sky/lighting presets driven by TrackMeta.skyPreset (Phase 3+).
 * Pure config module so palette values can be unit-tested without WebGL.
 */

export type SkyPresetKey =
  | 'sunny_day'
  | 'shenzhen_day'
  | 'neon_night'
  | 'forest_morning'
  | 'snow_dusk'
  | 'desert_noon'
  | 'sky_candy'
  | 'water_sunny'
  | 'west_lake_day'
  | 'toy_workshop'
  | 'space_orbit';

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
  /** Optional local equirectangular HDRI sky/IBL texture URL (offline asset). */
  envHdrUrl?: string;
  /** Optional crisp 4K sRGB equirectangular sky background URL (pairs w/ envHdrUrl for IBL). */
  bgEquirectUrl?: string;
  /** Optional background brightness multiplier when envHdrUrl is active. */
  backgroundIntensity?: number;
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
  shenzhen_day: {
    key: 'shenzhen_day',
    skyTop: 0x0c5cc9,
    skyMid: 0x3b91eb,
    skyHorizon: 0xbfdcf7,
    skyBottom: 0xd0e4f2,
    skyOffset: 28,
    skyExponent: 0.64,
    sunColor: 0xfff5de,
    sunGlow: 18,
    // Aligned to the real sun pixel in kloofendal_48d_partly_cloudy_puresky (u=0.600, v=0.805).
    sunDirection: [0.465, 0.818, 0.338],
    starIntensity: 0,
    clearColor: 0x7cb8f2,
    fogColor: 0xcbe3f8,
    fogDensity: 0.00042,
    hemiSky: 0xdff0ff,
    hemiGround: 0x54634e,
    hemiIntensity: 0.40,
    dirColor: 0xfff5e0,
    dirIntensity: 3.15,
    fillColor: 0xa6d2fb,
    fillIntensity: 0.38,
    exposure: 0.98,
    envIntensity: 1.05,
    envHdrUrl: '/assets/env/shenzhen_day_1k.hdr',
    bgEquirectUrl: '/assets/env/shenzhen_sky_4k.webp',
    backgroundIntensity: 1.05,
    bloomStrength: 0.04,
    bloomRadius: 0.16,
    bloomThreshold: 1.9,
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
    dirIntensity: 1.05,
    fillColor: 0xff5ac8,
    fillIntensity: 0.52,
    exposure: 0.90,
    envIntensity: 0.62,
    bloomStrength: 0.18,
    bloomRadius: 0.28,
    bloomThreshold: 1.22,
  },
  forest_morning: {
    key: 'forest_morning',
    skyTop: 0x2b7cb3,
    skyMid: 0x6ec6ca,
    skyHorizon: 0xffe4b5,
    skyBottom: 0xdcecd0,
    skyOffset: 28,
    skyExponent: 0.65,
    sunColor: 0xffe9a8,
    sunGlow: 16,
    sunDirection: [0.48, 0.45, 0.72],
    starIntensity: 0,
    clearColor: 0xbde6d4,
    fogColor: 0xdff0dc,
    fogDensity: 0.00085,
    hemiSky: 0xfff3d4,
    hemiGround: 0x456b3a,
    hemiIntensity: 0.68,
    dirColor: 0xffe6b3,
    dirIntensity: 2.85,
    fillColor: 0xa7d9b8,
    fillIntensity: 0.42,
    exposure: 0.98,
    envIntensity: 0.62,
    bloomStrength: 0.15,
    bloomRadius: 0.34,
    bloomThreshold: 1.24,
  },
  snow_dusk: {
    key: 'snow_dusk',
    skyTop: 0x1d2b64,
    skyMid: 0x6274b5,
    skyHorizon: 0xf8cdda,
    skyBottom: 0xdbeafe,
    skyOffset: 26,
    skyExponent: 0.7,
    sunColor: 0xffb3c6,
    sunGlow: 18,
    sunDirection: [-0.62, 0.28, 0.72],
    starIntensity: 0.35,
    clearColor: 0xb6c8ec,
    fogColor: 0xdce4f8,
    fogDensity: 0.00078,
    hemiSky: 0xe9d5ff,
    hemiGround: 0x94a3b8,
    hemiIntensity: 0.72,
    dirColor: 0xffd7c2,
    dirIntensity: 2.15,
    fillColor: 0x93c5fd,
    fillIntensity: 0.56,
    exposure: 0.96,
    envIntensity: 0.68,
    bloomStrength: 0.16,
    bloomRadius: 0.32,
    bloomThreshold: 1.20,
  },
  desert_noon: {
    key: 'desert_noon',
    skyTop: 0x1a75bc,
    skyMid: 0x56a8dc,
    skyHorizon: 0xffd89b,
    skyBottom: 0xfce1b8,
    skyOffset: 30,
    skyExponent: 0.72,
    sunColor: 0xfff0c2,
    sunGlow: 12,
    sunDirection: [0.32, 0.82, 0.48],
    starIntensity: 0,
    clearColor: 0xf5d6a4,
    fogColor: 0xf8dfba,
    fogDensity: 0.00062,
    hemiSky: 0xfff4de,
    hemiGround: 0xb56d3d,
    hemiIntensity: 0.66,
    dirColor: 0xffe4ad,
    dirIntensity: 3.35,
    fillColor: 0xffc68f,
    fillIntensity: 0.44,
    exposure: 0.98,
    envIntensity: 0.62,
    bloomStrength: 0.14,
    bloomRadius: 0.32,
    bloomThreshold: 1.28,
  },
  sky_candy: {
    key: 'sky_candy',
    skyTop: 0x4ca6ff,
    skyMid: 0x99ccff,
    skyHorizon: 0xffcce6,
    skyBottom: 0xfff0f7,
    skyOffset: 28,
    skyExponent: 0.62,
    sunColor: 0xfff7e6,
    sunGlow: 15,
    sunDirection: [-0.4, 0.74, 0.55],
    starIntensity: 0.12,
    clearColor: 0xffd8eb,
    fogColor: 0xffe8f4,
    fogDensity: 0.00046,
    hemiSky: 0xfff7fc,
    hemiGround: 0xf4b6d4,
    hemiIntensity: 0.78,
    dirColor: 0xfff5e4,
    dirIntensity: 2.95,
    fillColor: 0xf9a8d4,
    fillIntensity: 0.48,
    exposure: 1.02,
    envIntensity: 0.72,
    bloomStrength: 0.17,
    bloomRadius: 0.36,
    bloomThreshold: 1.24,
  },
  water_sunny: {
    key: 'water_sunny',
    skyTop: 0x0ea5e9,
    skyMid: 0x38bdf8,
    skyHorizon: 0xbae6fd,
    skyBottom: 0xe0f2fe,
    skyOffset: 28,
    skyExponent: 0.65,
    sunColor: 0xfff8dc,
    sunGlow: 16,
    sunDirection: [0.42, 0.72, 0.55],
    starIntensity: 0,
    clearColor: 0x7dd3fc,
    fogColor: 0xcffafe,
    fogDensity: 0.00044,
    hemiSky: 0xecfeff,
    hemiGround: 0x22d3ee,
    hemiIntensity: 0.74,
    dirColor: 0xfff7e0,
    dirIntensity: 3.15,
    fillColor: 0x67e8f9,
    fillIntensity: 0.45,
    exposure: 1.0,
    envIntensity: 0.76,
    bloomStrength: 0.14,
    bloomRadius: 0.30,
    bloomThreshold: 1.28,
  },
  west_lake_day: {
    key: 'west_lake_day',
    skyTop: 0x3b82a6,
    skyMid: 0x7cb9c9,
    skyHorizon: 0xdff5ec,
    skyBottom: 0xe8f5ef,
    skyOffset: 28,
    skyExponent: 0.66,
    sunColor: 0xfff5dc,
    sunGlow: 14,
    sunDirection: [0.46, 0.56, 0.68],
    starIntensity: 0,
    clearColor: 0xc2e5dc,
    fogColor: 0xddf2eb,
    fogDensity: 0.00072,
    hemiSky: 0xf0fdf4,
    hemiGround: 0x4d7c6a,
    hemiIntensity: 0.72,
    dirColor: 0xfff0cc,
    dirIntensity: 2.75,
    fillColor: 0xa7f3d0,
    fillIntensity: 0.44,
    exposure: 0.98,
    envIntensity: 0.66,
    bloomStrength: 0.12,
    bloomRadius: 0.30,
    bloomThreshold: 1.32,
  },
  toy_workshop: {
    key: 'toy_workshop',
    skyTop: 0x3b82f6,
    skyMid: 0x818cf8,
    skyHorizon: 0xfde68a,
    skyBottom: 0xfef3c7,
    skyOffset: 28,
    skyExponent: 0.62,
    sunColor: 0xfff4c2,
    sunGlow: 16,
    sunDirection: [-0.38, 0.70, 0.60],
    starIntensity: 0.08,
    clearColor: 0xfde68a,
    fogColor: 0xfef3c7,
    fogDensity: 0.00048,
    hemiSky: 0xfffbeb,
    hemiGround: 0xf59e0b,
    hemiIntensity: 0.78,
    dirColor: 0xfff5d6,
    dirIntensity: 3.05,
    fillColor: 0xf472b6,
    fillIntensity: 0.46,
    exposure: 1.0,
    envIntensity: 0.72,
    bloomStrength: 0.16,
    bloomRadius: 0.34,
    bloomThreshold: 1.24,
  },
  space_orbit: {
    key: 'space_orbit',
    skyTop: 0x000105,
    skyMid: 0x020614,
    skyHorizon: 0x081532,
    skyBottom: 0x01030a,
    skyOffset: 8,
    skyExponent: 0.90,
    sunColor: 0xfff6e5,
    sunGlow: 120,
    sunDirection: [0.42, 0.56, 0.71],
    starIntensity: 1.0,
    clearColor: 0x01030a,
    fogColor: 0x040b1d,
    fogDensity: 0.00016,
    hemiSky: 0x7dd3fc,
    hemiGround: 0x10203a,
    hemiIntensity: 0.60,
    dirColor: 0xfffdf8,
    dirIntensity: 2.72,
    fillColor: 0x5cc8ff,
    fillIntensity: 0.74,
    exposure: 0.96,
    envIntensity: 0.64,
    bloomStrength: 0.11,
    bloomRadius: 0.24,
    bloomThreshold: 1.56,
  },
};

export function isSkyPresetKey(value: string | undefined | null): value is SkyPresetKey {
  return typeof value === 'string' && Object.hasOwn(SKY_PRESETS, value);
}

/** Resolve an unknown/missing track sky preset to the sunny daytime default. */
export function resolveSkyPreset(preset: string | undefined | null): SkyPresetConfig {
  if (isSkyPresetKey(preset)) return SKY_PRESETS[preset];
  return SKY_PRESETS.sunny_day;
}
