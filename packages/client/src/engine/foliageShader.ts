/**
 * Photorealistic subtropical foliage enhancement for Shenzhen Bay CC0 vegetation props.
 *
 * Injects two lightweight AAA environment effects via `onBeforeCompile` on
 * `InstancedMesh` leaf/grass materials while keeping standard PBR shadows,
 * alpha-cutout depth masking, HDRI IBL, fog and tone mapping intact:
 *   1. Gentle coastal Shenzhen Bay sea-breeze vertex sway anchored strictly at y=0
 *      with per-instance world-position phase variation.
 *   2. Warm backlit sunlight subsurface translucency + soft canopy ambient lift so
 *      leaves & palm fronds look luminous and natural in bright daylight.
 */

import * as THREE from 'three';

export interface FoliageShaderUniforms {
  timeUniform: { value: number };
  sunDirection: THREE.Vector3;
  sunColor: THREE.Color;
}

export interface FoliageTuning {
  swayAmp: number;
  swayFreq: number;
  heightScale: number;
  backlightStrength: number;
}

export function resolveFoliageTuning(materialName: string): FoliageTuning | null {
  const n = materialName || '';
  if (!n.includes('MAT_SzBay') && !n.includes('MAT_szbay_')) return null;
  if (n.includes('GrassBlade')) {
    return { swayAmp: 0.055, swayFreq: 1.85, heightScale: 0.28, backlightStrength: 0.26 };
  }
  if (n.includes('Palm') && n.includes('Leaf')) {
    return { swayAmp: 0.14, swayFreq: 0.95, heightScale: 8.5, backlightStrength: 0.30 };
  }
  if (n.includes('Leaf')) {
    return { swayAmp: 0.08, swayFreq: 1.15, heightScale: 5.5, backlightStrength: 0.28 };
  }
  return null;
}

const FOLIAGE_VERTEX_PARS = /* glsl */ `
uniform float uFoliageTime;
uniform float uFoliageSwayAmp;
uniform float uFoliageSwayFreq;
uniform float uFoliageHeightScale;
varying vec3 vFoliageWorldPos;
varying float vFoliageHeightFrac;
`;

const FOLIAGE_VERTEX_BEGIN = /* glsl */ `
float szLocalH = max(0.0, position.y);
float szHFrac = clamp(szLocalH / max(uFoliageHeightScale, 0.1), 0.0, 1.35);
vFoliageHeightFrac = szHFrac;

vec3 szInstOrigin = vec3(0.0);
#ifdef USE_INSTANCING
  szInstOrigin = instanceMatrix[3].xyz;
#endif
float szPhase = szInstOrigin.x * 0.17 + szInstOrigin.z * 0.23 + position.x * 0.65 + position.z * 0.55;
float szGust = sin(uFoliageTime * uFoliageSwayFreq + szPhase)
  + 0.42 * sin(uFoliageTime * (uFoliageSwayFreq * 1.73) + szPhase * 1.9);
float szSway = szGust * uFoliageSwayAmp * (szHFrac * szHFrac);
transformed.x += szSway;
transformed.z += szSway * 0.62;

vec4 szFolWp = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
  szFolWp = instanceMatrix * szFolWp;
#endif
vFoliageWorldPos = (modelMatrix * szFolWp).xyz;
`;

const FOLIAGE_FRAGMENT_PARS = /* glsl */ `
uniform vec3 uFoliageSunDir;
uniform vec3 uFoliageSunColor;
uniform float uFoliageBacklight;
varying vec3 vFoliageWorldPos;
varying float vFoliageHeightFrac;
`;

const FOLIAGE_BACKLIGHT_END = /* glsl */ `
vec3 szViewDir = normalize(cameraPosition - vFoliageWorldPos);
float szBack = pow(clamp(dot(szViewDir, -uFoliageSunDir), 0.0, 1.0), 2.6);
float szWrap = clamp(dot(normal, uFoliageSunDir) * 0.5 + 0.5, 0.0, 1.0);
float szSunExposure = mix(0.45, 1.15, clamp(vFoliageHeightFrac, 0.0, 1.0));
vec3 szTransTint = diffuseColor.rgb * vec3(1.18, 1.24, 0.72);
reflectedLight.directDiffuse += szTransTint * uFoliageSunColor * (szBack * 0.85 + szWrap * 0.28) * uFoliageBacklight * szSunExposure;
`;

export function enhanceShenzhenFoliageMaterial(
  material: THREE.MeshStandardMaterial,
  shared: FoliageShaderUniforms,
): boolean {
  const tuning = resolveFoliageTuning(material.name ?? '');
  if (!tuning) return false;
  if (material.userData.szFoliageEnhanced) return true;
  material.userData.szFoliageEnhanced = true;

  // Ensure crisp alpha-cutout shadows & no backface disappearance on double-sided leaves
  if (material.alphaTest <= 0 && material.map) {
    material.alphaTest = 0.36;
  }
  material.side = THREE.DoubleSide;

  const cacheTag = `szbay-foliage-v1-${tuning.swayAmp.toFixed(3)}-${tuning.backlightStrength.toFixed(2)}`;
  material.customProgramCacheKey = () => cacheTag;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uFoliageTime = shared.timeUniform;
    shader.uniforms.uFoliageSwayAmp = { value: tuning.swayAmp };
    shader.uniforms.uFoliageSwayFreq = { value: tuning.swayFreq };
    shader.uniforms.uFoliageHeightScale = { value: tuning.heightScale };
    shader.uniforms.uFoliageSunDir = { value: shared.sunDirection };
    shader.uniforms.uFoliageSunColor = { value: shared.sunColor };
    shader.uniforms.uFoliageBacklight = { value: tuning.backlightStrength };

    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${FOLIAGE_VERTEX_PARS}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${FOLIAGE_VERTEX_BEGIN}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FOLIAGE_FRAGMENT_PARS}`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\n${FOLIAGE_BACKLIGHT_END}`);
  };
  material.needsUpdate = true;
  return true;
}
