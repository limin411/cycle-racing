/**
 * Photorealistic anti-tiling coastal park lawn shader upgrade for `MAT_Grass_SzBay`.
 *
 * Uses `onBeforeCompile` on the exported PBR `MeshStandardMaterial` so Three.js's
 * full directional shadows (tree/palm dappled shadows!), HDRI PMREM IBL, normal map,
 * roughness map, exponential fog and Neutral tone mapping remain 100% intact.
 *
 * Eliminates repeating texture tiles at all distances (chase cam + aerial TV drone)
 * via dual-scale rotated world-space sampling + organic sunlit meadow tonal patches +
 * subtle manicured Talent Park lawn sheen.
 */

import * as THREE from 'three';

const GRASS_VERTEX_PARS = /* glsl */ `
varying vec3 vSzGrassWorldPos;
`;

const GRASS_VERTEX_BEGIN = /* glsl */ `
vec4 szGrassWp = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
  szGrassWp = instanceMatrix * szGrassWp;
#endif
vSzGrassWorldPos = (modelMatrix * szGrassWp).xyz;
`;

const GRASS_FRAGMENT_PARS = /* glsl */ `
varying vec3 vSzGrassWorldPos;

const mat2 SZ_GRASS_ROT1 = mat2(0.7986, 0.6018, -0.6018, 0.7986);     // +37 deg
const mat2 SZ_GRASS_ROT1_INV = mat2(0.7986, -0.6018, 0.6018, 0.7986); // -37 deg
const mat2 SZ_GRASS_ROT2 = mat2(-0.5446, 0.8387, -0.8387, -0.5446);   // 123 deg

float szGrassHash(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 41.3);
  return fract(p.x * p.y);
}

float szGrassNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(szGrassHash(i), szGrassHash(i + vec2(1.0, 0.0)), f.x),
    mix(szGrassHash(i + vec2(0.0, 1.0)), szGrassHash(i + vec2(1.0, 1.0)), f.x),
    f.y
  );
}

float szGrassFbm(vec2 p) {
  float v = 0.0;
  v += 0.55 * szGrassNoise(p);
  v += 0.30 * szGrassNoise(SZ_GRASS_ROT1 * p * 2.13 + vec2(17.1, 9.4));
  v += 0.15 * szGrassNoise(SZ_GRASS_ROT2 * p * 4.37 + vec2(5.2, 23.8));
  return v;
}

// Contrast-preserving linear mix (restores photographic blade variance lost by naive averaging)
vec3 szVarianceMix(vec3 a, vec3 b, float w, vec3 meanCol) {
  vec3 m = mix(a, b, w);
  float invStd = inversesqrt(max(0.32, w * w + (1.0 - w) * (1.0 - w)));
  return clamp(meanCol + (m - meanCol) * mix(1.0, invStd, 0.72), 0.0, 1.5);
}
`;

const GRASS_MAP_FRAGMENT = /* glsl */ `
#ifdef USE_MAP
  vec2 gPos = vSzGrassWorldPos.xz;
  float gDist = length(cameraPosition - vSzGrassWorldPos);

  // Crisp photographic grass blades at close/mid chase-cam range blended with rotated
  // macro tile via variance preservation -> ZERO blur & ZERO repeating grid!
  vec2 uvFine = gPos * 0.36;
  vec2 uvMid  = (SZ_GRASS_ROT1 * gPos) * 0.13 + vec2(13.7, 29.3);
  vec2 uvFar  = (SZ_GRASS_ROT2 * gPos) * 0.042 + vec2(47.1, 11.9);

  float blendNoise = szGrassNoise(gPos * 0.095);
  float farBlend = smoothstep(42.0, 175.0, gDist);

  vec4 cFine = texture2D(map, uvFine);
  vec4 cMid  = texture2D(map, uvMid);
  vec4 cFar  = texture2D(map, uvFar);

  #ifdef DECODE_VIDEO_TEXTURE
    cFine = sRGBTransferEOTF(cFine);
    cMid  = sRGBTransferEOTF(cMid);
    cFar  = sRGBTransferEOTF(cFar);
  #endif

  vec3 meanGrass = (cFine.rgb + cMid.rgb) * 0.5;
  vec3 col = szVarianceMix(cFine.rgb, cMid.rgb, 0.16 + 0.34 * blendNoise, meanGrass);
  col = szVarianceMix(col, cFar.rgb, farBlend * 0.42, meanGrass);

  // Unsharp photographic blade micro-contrast so blades stay rich at grazing riding angles
  col = clamp(meanGrass + (col - meanGrass) * 1.55, 0.0, 1.5);

  // Multi-scale Shenzhen Talent Park turf structure visible from 3m to 100m:
  // macro sunlit/shaded meadow drift + 0.8m-2.5m tufted turf clumps + fine blade grain!
  float macroA = szGrassFbm(gPos * 0.036);
  float macroB = szGrassFbm(SZ_GRASS_ROT1 * gPos * 0.095 + vec2(7.3, 19.1));
  float tuft   = szGrassFbm(SZ_GRASS_ROT2 * gPos * 0.46 + vec2(3.1, 11.7));
  float micro  = szGrassNoise(gPos * 2.15) * 0.55 + szGrassNoise(SZ_GRASS_ROT1 * gPos * 4.8) * 0.45;
  float midVis = 1.0 - smoothstep(32.0, 145.0, gDist);
  float nearVis = 1.0 - smoothstep(14.0, 75.0, gDist);

  // Ridged soil/root-shadow pockets between grass clumps (kills flat painted-green look!)
  float pocket = smoothstep(0.28, 0.72, tuft);
  float dryTip = smoothstep(0.62, 0.90, macroA * 0.55 + tuft * 0.45);

  vec3 warmSunlit = vec3(1.26, 1.15, 0.68);
  vec3 deepClover = vec3(0.64, 0.92, 0.72);
  vec3 strawHint  = vec3(1.30, 1.18, 0.78);
  vec3 lawnTint = mix(deepClover, warmSunlit, smoothstep(0.20, 0.80, macroA * 0.56 + macroB * 0.44));
  lawnTint = mix(lawnTint, strawHint, dryTip * 0.28);

  // Subtle manicured Shenzhen Talent Park mowing lanes with directional blade sheen
  float mowStripe = sin((gPos.x * 0.82 + gPos.y * 0.57) * 0.78) * 0.5 + 0.5;
  float mowFade = (1.0 - smoothstep(30.0, 155.0, gDist)) * 0.075;

  // Grazing warm sunlight sheen on sunlit grass tips
  vec3 viewDirW = normalize(cameraPosition - vSzGrassWorldPos);
  float grazing = pow(1.0 - max(viewDirW.y, 0.0), 2.8) * (1.0 - smoothstep(18.0, 120.0, gDist));

  float shadeVar = (0.70 + 0.36 * macroB + (pocket - 0.5) * 0.34 * midVis
    + (micro - 0.5) * 0.34 * nearVis)
    * (1.0 + (mowStripe - 0.5) * mowFade * 2.0);

  // Tiny subtle sunlit park clover flecks at close/mid range
  float clover = smoothstep(0.955, 0.992, szGrassNoise(gPos * 3.8 + vec2(19.4, 6.2))) * nearVis * 0.14;

  col = col * lawnTint * shadeVar
    + vec3(0.032, 0.044, 0.014) * grazing * (0.5 + 0.9 * pocket)
    + vec3(0.28, 0.30, 0.22) * clover;
  diffuseColor *= vec4(col, 1.0);
#endif
`;

const GRASS_NORMAL_FRAGMENT = /* glsl */ `
#ifdef USE_NORMALMAP_TANGENTSPACE
  vec2 gPosN = vSzGrassWorldPos.xz;
  float gDistN = length(cameraPosition - vSzGrassWorldPos);
  vec3 nFine = texture2D(normalMap, gPosN * 0.36).xyz * 2.0 - 1.0;
  vec3 nMid  = texture2D(normalMap, (SZ_GRASS_ROT1 * gPosN) * 0.13 + vec2(13.7, 29.3)).xyz * 2.0 - 1.0;
  nMid.xy = SZ_GRASS_ROT1_INV * nMid.xy;
  vec3 mapN = normalize(mix(nFine, nMid, 0.36));

  // Multi-scale procedural turf clump micro-relief so sunlight sculpts lawn texture at mid range!
  float bumpFade = 1.0 - smoothstep(28.0, 130.0, gDistN);
  float eN = 0.22;
  float h0 = szGrassNoise(gPosN * 1.15) * 0.55 + szGrassNoise(SZ_GRASS_ROT1 * gPosN * 0.42) * 0.45;
  float hx = szGrassNoise((gPosN + vec2(eN, 0.0)) * 1.15) * 0.55 + szGrassNoise(SZ_GRASS_ROT1 * (gPosN + vec2(eN, 0.0)) * 0.42) * 0.45;
  float hz = szGrassNoise((gPosN + vec2(0.0, eN)) * 1.15) * 0.55 + szGrassNoise(SZ_GRASS_ROT1 * (gPosN + vec2(0.0, eN)) * 0.42) * 0.45;
  mapN.xy += vec2(h0 - hx, h0 - hz) * (1.45 * bumpFade);
  mapN.xy *= normalScale;
  normal = normalize(tbn * normalize(mapN));
#endif
`;

const GRASS_ROUGHNESS_FRAGMENT = /* glsl */ `
float szRoughMod = 0.84 + 0.24 * szGrassFbm(vSzGrassWorldPos.xz * 0.18);
roughnessFactor = clamp(roughnessFactor * szRoughMod, 0.48, 0.96);
`;

export function enhanceShenzhenGrassMaterial(
  material: THREE.MeshStandardMaterial,
  maxAnisotropy = 8,
): void {
  if (material.userData.szGrassEnhanced) return;
  material.userData.szGrassEnhanced = true;
  const aniso = Math.max(1, Math.min(16, Math.floor(maxAnisotropy)));
  if (material.map) {
    material.map.wrapS = THREE.RepeatWrapping;
    material.map.wrapT = THREE.RepeatWrapping;
    material.map.anisotropy = aniso;
    material.map.needsUpdate = true;
  }
  if (material.normalMap) {
    material.normalMap.wrapS = THREE.RepeatWrapping;
    material.normalMap.wrapT = THREE.RepeatWrapping;
    material.normalMap.anisotropy = aniso;
    material.normalMap.needsUpdate = true;
    material.normalScale.set(1.35, 1.35);
  }
  if (material.roughnessMap) {
    material.roughnessMap.wrapS = THREE.RepeatWrapping;
    material.roughnessMap.wrapT = THREE.RepeatWrapping;
    material.roughnessMap.anisotropy = aniso;
    material.roughnessMap.needsUpdate = true;
  }
  material.customProgramCacheKey = () => 'szbay-grass-v3';
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${GRASS_VERTEX_PARS}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${GRASS_VERTEX_BEGIN}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${GRASS_FRAGMENT_PARS}`)
      .replace('#include <map_fragment>', GRASS_MAP_FRAGMENT)
      .replace('#include <normal_fragment_maps>', GRASS_NORMAL_FRAGMENT)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${GRASS_ROUGHNESS_FRAGMENT}`);
  };
  material.needsUpdate = true;
}
