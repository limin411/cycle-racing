/**
 * Moire-free stylized tropical ocean shader replacing `MAT_Water_Seaside`.
 *
 * Uses smooth distance-attenuated multi-octave waves, Fresnel sky reflection,
 * turquoise-to-cobalt gradient, animated sun sparkles and subtle fog matching.
 */

import * as THREE from 'three';

const OCEAN_VERTEX = /* glsl */ `
varying vec3 vWorldPos;
varying vec3 vNormalW;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  vNormalW = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const OCEAN_FRAGMENT = /* glsl */ `
uniform float uTime;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uSkyHorizon;
uniform vec3 uSkyTop;
uniform vec3 uShallowColor;
uniform vec3 uDeepColor;
uniform vec3 uFogColor;
uniform float uFogDensity;
uniform float uCoastalMode;
uniform sampler2D uEnvMap;
uniform float uHasEnvMap;

varying vec3 vWorldPos;
varying vec3 vNormalW;

const float PI = 3.14159265359;

vec3 sampleEquirect(vec3 dir) {
  float u = atan(dir.z, dir.x) / (2.0 * PI) + 0.5;
  float v = asin(clamp(dir.y, -1.0, 1.0)) / PI + 0.5;
  vec3 c = texture2D(uEnvMap, vec2(u, v)).rgb;
  // Soft HDR shoulder so bright sun clouds sparkle naturally without blowing out to solid white
  return c / (1.0 + c * 0.28);
}

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

float waveHeight(vec2 p, float t, float fade) {
  float n1 = vnoise(p * 0.055 + vec2(t * 0.14, -t * 0.09));
  float n2 = vnoise(p * 0.13 - vec2(t * 0.18, t * 0.11));
  float n3 = vnoise(p * 0.28 + vec2(-t * 0.22, t * 0.16));
  // Smooth organic noise only (zero periodic sine moire stripes at grazing angles!)
  return (n1 * 0.55 + n2 * 0.30 + n3 * 0.15) * fade;
}

void main() {
  vec3 viewVec = cameraPosition - vWorldPos;
  float dist = length(viewVec);
  vec3 V = viewVec / max(dist, 0.001);

  // Fade high-frequency ripples aggressively with distance to eliminate moire completely.
  float detailFade = 1.0 - smoothstep(45.0, 340.0, dist);
  float eps = 0.60 + dist * 0.008;
  float h0 = waveHeight(vWorldPos.xz, uTime, detailFade);
  float hx = waveHeight(vWorldPos.xz + vec2(eps, 0.0), uTime, detailFade);
  float hz = waveHeight(vWorldPos.xz + vec2(0.0, eps), uTime, detailFade);
  // Subtle micro-chop normal breakup for realistic sunlit Shenzhen Bay surface texture
  float micro = vnoise(vWorldPos.xz * 0.62 + vec2(uTime * 0.35, -uTime * 0.24)) * (1.0 - smoothstep(20.0, 160.0, dist));
  float chopScale = mix(1.65, 2.35, uCoastalMode);
  vec3 N = normalize(vec3((h0 - hx) * chopScale + (micro - 0.5) * 0.04 * uCoastalMode, 1.0, (h0 - hz) * chopScale));

  // Lagoon (mode 0, sunny_seaside) glows turquoise inside the track loop.
  // Bay (mode 1, shenzhen_bay) uses natural Beer-Lambert coastal depth absorption:
  // jade-turquoise seawall shallows -> deep coastal blue-slate out toward Hong Kong.
  float radial = length(vWorldPos.xz);
  float lagoonMask = 1.0 - smoothstep(105.0, 240.0, radial);
  float shoreDist = max(0.0, vWorldPos.x - 125.0) * 0.72 + max(0.0, vWorldPos.z - 220.0) * 0.78;
  float bayShallowMask = 1.0 - smoothstep(20.0, 280.0, shoreDist);
  float shallowMask = mix(lagoonMask, bayShallowMask, uCoastalMode);
  vec3 baseCol = mix(uDeepColor, uShallowColor, clamp(shallowMask * 0.78 + h0 * 0.16, 0.0, 1.0));

  // Soft animated crest foam glints (no harsh banding!)
  float foamMask = smoothstep(0.66, 0.84, h0) * detailFade * mix(0.32, 0.20, uCoastalMode);
  baseCol = mix(baseCol, vec3(0.88, 0.96, 1.0), foamMask);

  // Physically plausible Fresnel sky reflection (uses real HDRI sky+clouds when bound!)
  float fresnel = 0.02 + 0.98 * pow(1.0 - max(dot(N, V), 0.0), mix(3.6, 4.6, uCoastalMode));
  vec3 reflDir = normalize(reflect(-V, N));
  reflDir.y = max(reflDir.y, 0.015);
  vec3 gradRefl = mix(uSkyHorizon, uSkyTop, smoothstep(0.0, 0.65, reflDir.y));
  vec3 skyRefl = uHasEnvMap > 0.5 ? sampleEquirect(reflDir) : gradRefl;
  vec3 color = mix(baseCol, skyRefl, clamp(fresnel * mix(0.62, 0.88, uCoastalMode) + mix(0.06, 0.02, uCoastalMode), 0.0, 0.88));

  // Crisp coastal sun specular glint path
  vec3 L = normalize(uSunDir);
  vec3 H = normalize(L + V);
  float spec = pow(max(dot(N, H), 0.0), mix(180.0, 420.0, uCoastalMode)) * mix(1.6, 2.8, uCoastalMode)
    + pow(max(dot(N, H), 0.0), 32.0) * 0.12;
  color += uSunColor * spec * (0.35 + 0.65 * detailFade);

  // Exponential height-safe fog blending matching scene.fog
  float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * dist * dist);
  color = mix(color, uFogColor, clamp(fogFactor, 0.0, 1.0));

  gl_FragColor = vec4(color, 1.0);
}
`;

export function createOceanMaterial(config: {
  sunDirection: [number, number, number];
  sunColor: number;
  skyHorizon: number;
  skyTop: number;
  fogColor: number | null;
  fogDensity: number;
  coastalMode?: 'lagoon' | 'bay';
}): THREE.ShaderMaterial {
  const isBay = config.coastalMode === 'bay';
  return new THREE.ShaderMaterial({
    name: isBay ? 'MAT_BayOceanShader' : 'MAT_OceanShader',
    uniforms: {
      uTime: { value: 0 },
      uSunDir: { value: new THREE.Vector3(...config.sunDirection).normalize() },
      uSunColor: { value: new THREE.Color(config.sunColor) },
      uSkyHorizon: { value: new THREE.Color(config.skyHorizon) },
      uSkyTop: { value: new THREE.Color(config.skyTop) },
      uShallowColor: { value: new THREE.Color(isBay ? 0x166d7e : 0x14b8c8) },
      uDeepColor: { value: new THREE.Color(isBay ? 0x0a3556 : 0x0b5ca8) },
      uFogColor: { value: new THREE.Color(config.fogColor ?? config.skyHorizon) },
      uFogDensity: { value: config.fogColor !== null ? config.fogDensity : 0 },
      uCoastalMode: { value: isBay ? 1.0 : 0.0 },
      uEnvMap: { value: null },
      uHasEnvMap: { value: 0.0 },
    },
    vertexShader: OCEAN_VERTEX,
    fragmentShader: OCEAN_FRAGMENT,
    side: THREE.FrontSide,
  });
}
