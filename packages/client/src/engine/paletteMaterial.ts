/**
 * Runtime helper that turns the single flat-colour `MAT_Palette` material into
 * a richer stylised PBR surface without splitting meshes or adding draw calls:
 *
 * - `roughnessMap` / `metalnessMap` sample a tiny 16×16 data texture built from
 *   `palettePbr.ts` (one entry per palette atlas cell, same UVs as the atlas).
 * - `onBeforeCompile` injects cheap local-space procedural details (asphalt
 *   speckle, sand mottling, grass patches, wood grain, animated water ripples,
 *   roof tile lines, brushed metal, rubber grain, foam) and per-cell emissive
 *   accents (neon trims, water tint) while keeping the standard Three.js
 *   lighting, shadows, fog and tone mapping pipeline intact.
 */

import * as THREE from 'three';

import {
  DETAIL_KIND_MAX,
  PALETTE_EMISSIVE_SCALE,
  PALETTE_GRID_SIZE,
  buildPaletteTextureData,
} from './palettePbr';

export interface PaletteShaderState {
  timeUniform: { value: number };
  detailEnabledUniform: { value: number };
}

export function createPaletteOrmTexture(map: THREE.Texture | null): THREE.DataTexture {
  const data = buildPaletteTextureData();
  // Palette map loaded through GLTFLoader uses flipY=false (glTF UV origin top-left).
  // Mirror rows only if a caller supplies a flipped base map so cells align.
  if (map && map.flipY) {
    const rowBytes = PALETTE_GRID_SIZE * 4;
    const copy = new Uint8Array(data.length);
    for (let row = 0; row < PALETTE_GRID_SIZE; row += 1) {
      const src = row * rowBytes;
      const dst = (PALETTE_GRID_SIZE - 1 - row) * rowBytes;
      copy.set(data.subarray(src, src + rowBytes), dst);
    }
    data.set(copy);
  }
  const texture = new THREE.DataTexture(data, PALETTE_GRID_SIZE, PALETTE_GRID_SIZE, THREE.RGBAFormat);
  texture.name = 'palette_pbr_orm';
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.flipY = false;
  texture.colorSpace = THREE.NoColorSpace;
  texture.needsUpdate = true;
  return texture;
}

const PALETTE_VERTEX_PARS = /* glsl */ `
varying vec3 vPalettePos;
`;

const PALETTE_VERTEX_BEGIN = /* glsl */ `
vec4 paletteWorld = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
  paletteWorld = instanceMatrix * paletteWorld;
#endif
vPalettePos = (modelMatrix * paletteWorld).xyz;
`;

const PALETTE_FRAGMENT_PARS = /* glsl */ `
varying vec3 vPalettePos;
uniform sampler2D uPaletteOrm;
uniform float uPaletteTime;
uniform float uPaletteEmissiveScale;
uniform float uPaletteDetailMax;
uniform float uPaletteDetailEnabled;

float paletteHash(vec3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}

float paletteNoise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = mix(paletteHash(i), paletteHash(i + vec3(1.0, 0.0, 0.0)), f.x);
  float b = mix(paletteHash(i + vec3(0.0, 1.0, 0.0)), paletteHash(i + vec3(1.0, 1.0, 0.0)), f.x);
  float c = mix(paletteHash(i + vec3(0.0, 0.0, 1.0)), paletteHash(i + vec3(1.0, 0.0, 1.0)), f.x);
  float d = mix(paletteHash(i + vec3(0.0, 1.0, 1.0)), paletteHash(i + vec3(1.0, 1.0, 1.0)), f.x);
  return mix(mix(a, b, f.y), mix(c, d, f.y), f.z);
}
`;

const PALETTE_MAP_FRAGMENT = /* glsl */ `
vec4 paletteMeta = texture2D(uPaletteOrm, vMapUv);
float paletteDetail = floor(paletteMeta.a * uPaletteDetailMax + 0.5);
float paletteAux = 0.0;
if (uPaletteDetailEnabled > 0.5 && paletteDetail > 0.5) {
  if (paletteDetail < 1.5) {
    // asphalt: broad patches + fine aggregate speckle
    float broad = paletteNoise(vPalettePos * 0.55);
    float fine = paletteNoise(vPalettePos * 7.0);
    float speck = paletteNoise(vPalettePos * 23.0);
    diffuseColor.rgb *= 0.92 + 0.10 * broad + 0.07 * (fine - 0.5) + 0.05 * (speck - 0.5);
  } else if (paletteDetail < 2.5) {
    // sand: warm mottling and soft ripples
    float mott = paletteNoise(vPalettePos * 0.35);
    float ripple = paletteNoise(vec3(vPalettePos.x * 0.9, vPalettePos.y * 0.9, vPalettePos.z * 2.2));
    diffuseColor.rgb *= 0.94 + 0.11 * mott + 0.04 * sin(vPalettePos.x * 1.3 + mott * 5.0);
    diffuseColor.rgb *= 0.98 + 0.05 * ripple;
  } else if (paletteDetail < 3.5) {
    // grass: patches + blade tone variation
    float patches = paletteNoise(vPalettePos * 0.45);
    float blades = paletteNoise(vPalettePos * 6.0);
    diffuseColor.rgb *= 0.86 + 0.22 * patches + 0.06 * (blades - 0.5);
  } else if (paletteDetail < 4.5) {
    // wood: plank grain streaks
    float grain = paletteNoise(vec3(vPalettePos.x * 1.4, vPalettePos.y * 4.0, vPalettePos.z * 0.8));
    float streaks = sin((vPalettePos.x + vPalettePos.y * 0.35) * 11.0 + grain * 3.5);
    diffuseColor.rgb *= 0.90 + 0.11 * grain + 0.05 * streaks;
  } else if (paletteDetail < 5.5) {
    // water: gentle animated ripples faded with distance to avoid horizon moire
    float distFade = 1.0 - smoothstep(45.0, 210.0, length(vPalettePos - cameraPosition));
    float waveA = sin(vPalettePos.x * 1.15 + uPaletteTime * 0.9 + paletteNoise(vPalettePos * 0.35) * 3.0);
    float waveB = sin(vPalettePos.z * 1.55 - uPaletteTime * 0.7 + vPalettePos.x * 0.45);
    float ripple = waveA * waveB * distFade;
    float fine = (paletteNoise(vPalettePos * 1.4 + vec3(uPaletteTime * 0.12, 0.0, -uPaletteTime * 0.09)) - 0.5) * distFade;
    paletteAux = ripple;
    vec3 deepWater = vec3(0.005, 0.085, 0.28);
    vec3 shallowWater = vec3(0.025, 0.30, 0.50);
    float toneMix = clamp(0.42 + 0.42 * paletteNoise(vPalettePos * 0.18) + 0.18 * ripple, 0.0, 1.0);
    diffuseColor.rgb = mix(diffuseColor.rgb, mix(deepWater, shallowWater, toneMix), 0.9);
    diffuseColor.rgb *= 0.90 + 0.20 * ripple + 0.09 * fine;
  } else if (paletteDetail < 6.5) {
    // roof tiles: horizontal/vertical tile rhythm
    float tiles = sin((vPalettePos.x + vPalettePos.z) * 6.0) * 0.5 + 0.5;
    float rows = sin(vPalettePos.y * 12.0) * 0.5 + 0.5;
    diffuseColor.rgb *= 0.88 + 0.12 * tiles + 0.05 * rows;
  } else if (paletteDetail < 7.5) {
    // metal: brushed streaks (also modulates roughness below)
    float brushed = paletteNoise(vec3(vPalettePos.x * 0.35, vPalettePos.y * 11.0, vPalettePos.z * 0.35));
    paletteAux = brushed;
    diffuseColor.rgb *= 0.94 + 0.10 * brushed;
  } else if (paletteDetail < 8.5) {
    // rubber: fine matte grain
    diffuseColor.rgb *= 0.93 + 0.10 * paletteNoise(vPalettePos * 32.0);
  } else if (paletteDetail < 9.5) {
    // foam: soft bright breakup
    diffuseColor.rgb *= 0.92 + 0.14 * paletteNoise(vPalettePos * 2.4);
  }
}
`;

const PALETTE_ROUGHNESS_FRAGMENT = /* glsl */ `
if (uPaletteDetailEnabled > 0.5) {
  if (paletteDetail > 4.5 && paletteDetail < 5.5) {
    roughnessFactor *= clamp(0.78 + 0.20 * paletteAux, 0.55, 1.0);
  } else if (paletteDetail > 6.5 && paletteDetail < 7.5) {
    roughnessFactor *= clamp(0.78 + 0.34 * paletteAux, 0.6, 1.25);
  }
}
`;

const PALETTE_EMISSIVE_FRAGMENT = /* glsl */ `
totalEmissiveRadiance += diffuseColor.rgb * paletteMeta.r * uPaletteEmissiveScale;
`;

export function enhancePaletteMaterial(
  material: THREE.MeshStandardMaterial,
  ormTexture: THREE.DataTexture,
  state: PaletteShaderState,
): void {
  material.name = 'MAT_Palette';
  material.roughness = 1;
  material.metalness = 1;
  material.roughnessMap = ormTexture;
  material.metalnessMap = ormTexture;
  material.emissive = new THREE.Color(0x000000);
  material.emissiveIntensity = 1;
  material.needsUpdate = true;

  material.onBeforeCompile = (shader) => {
    shader.uniforms.uPaletteOrm = { value: ormTexture };
    shader.uniforms.uPaletteTime = state.timeUniform;
    shader.uniforms.uPaletteEmissiveScale = { value: PALETTE_EMISSIVE_SCALE };
    shader.uniforms.uPaletteDetailMax = { value: DETAIL_KIND_MAX };
    shader.uniforms.uPaletteDetailEnabled = state.detailEnabledUniform;

    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${PALETTE_VERTEX_PARS}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${PALETTE_VERTEX_BEGIN}`);

    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${PALETTE_FRAGMENT_PARS}`)
      .replace('#include <map_fragment>', `#include <map_fragment>\n${PALETTE_MAP_FRAGMENT}`)
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>\n${PALETTE_ROUGHNESS_FRAGMENT}`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>\n${PALETTE_EMISSIVE_FRAGMENT}`,
      );
  };
  material.customProgramCacheKey = () => 'palette-pbr-detail-v1';
}
