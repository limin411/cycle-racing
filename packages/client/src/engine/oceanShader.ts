/**
 * High-precision coastal ocean, calm park lake, and tropical lagoon shader.
 *
 * Uses irrational-angle rotated multi-octave waves with trochoid crests,
 * traveling cat's-paw wind slicks, crisp Fresnel 4K sky-dome reflections,
 * subsurface crest scattering, dual-lobe sparkling sun glints, curved
 * coastal shallow depth absorption, and subtle animated shoreline lace foam.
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
// 0.0 = tropical lagoon (sunny_seaside), 1.0 = coastal bay (shenzhen_bay), 2.0 = calm urban lake
uniform float uWaterMode;
uniform sampler2D uEnvMap;
uniform float uHasEnvMap;
uniform sampler2D uSkyMap;
uniform float uHasSkyMap;
uniform float uSkyGain;

varying vec3 vWorldPos;
varying vec3 vNormalW;

const float PI = 3.14159265359;
const mat2 ROT1 = mat2(0.80, 0.60, -0.60, 0.80);
const mat2 ROT2 = mat2(0.36, -0.93, 0.93, 0.36);

// Inverse-ACES lift matching EquirectSkyDome so reflected clouds match sky pixel-for-pixel!
vec3 liftTonemappedSky(vec3 lin) {
  vec3 c = max(lin, vec3(0.0));
  vec3 inv = c / max(vec3(0.16), vec3(1.0) - c * 0.70);
  float lum = dot(inv, vec3(0.2126, 0.7152, 0.0722));
  inv = mix(vec3(lum), inv, 1.18);
  return inv * uSkyGain;
}

vec3 sampleEquirect(vec3 dir, float isLake) {
  float u = atan(dir.z, dir.x) / (2.0 * PI) + 0.5;
  float v = asin(clamp(dir.y, -1.0, 1.0)) / PI + 0.5;
  if (uHasSkyMap > 0.5) {
    // Soft low-horizon blend keeps distant clouds crisp without showing underwater reflection half
    vec3 skyCol = liftTonemappedSky(texture2D(uSkyMap, vec2(u, max(v, 0.502))).rgb);
    float horizonFade = smoothstep(0.0, 0.09, dir.y);
    return mix(uSkyHorizon * (isLake > 0.5 ? 1.05 : 1.02), skyCol, 0.28 + 0.72 * horizonFade);
  }
  vec3 c = texture2D(uEnvMap, vec2(u, max(v, 0.502))).rgb;
  return c / (1.0 + c * 0.24);
}

float hash21(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 34.53);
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

// Sharp-crested directional wind wavelet (blend of rounded trough & crisp ridge)
float wavelet(vec2 p) {
  float n = vnoise(p);
  float ridged = 1.0 - abs(n * 2.0 - 1.0);
  return mix(n, ridged * ridged, 0.42);
}

float waveHeight(vec2 p, float t, float dist, float isBay, float isLake, out float windGust) {
  // Traveling cat's-paw wind-gust slicks (silky glassy patches vs crisp rippled bands!)
  windGust = mix(
    0.55,
    0.40 + 0.60 * smoothstep(0.22, 0.78, vnoise(p * 0.0085 + vec2(t * 0.04, -t * 0.025))),
    step(0.5, isBay + isLake)
  );

  // Per-octave Nyquist fade eliminates distant moire while preserving razor-crisp close ripples!
  float f1 = 1.0 - smoothstep(140.0, 900.0, dist);
  float f2 = 1.0 - smoothstep(70.0, 440.0, dist);
  float f3 = 1.0 - smoothstep(32.0, 220.0, dist);
  float f4 = 1.0 - smoothstep(14.0, 110.0, dist);
  float f5 = 1.0 - smoothstep(6.0, 56.0, dist);

  vec2 q = p;
  if (isLake > 0.5) {
    // Serene Shenzhen Talent Park inner lake: gentle broad breeze swells + fine glassy ripples
    float l1 = vnoise(q * 0.085 + vec2(t * 0.09, -t * 0.05)) * f1;
    q = ROT1 * q;
    float l2 = vnoise(q * 0.22 + vec2(-t * 0.14, t * 0.10)) * f2;
    q = ROT2 * q;
    float l3 = vnoise(q * 0.55 + vec2(t * 0.22, t * 0.15)) * f3;
    float l4 = vnoise(q * 1.25 - vec2(t * 0.30, -t * 0.21)) * f4;
    return (l1 * 0.42 + l2 * 0.28 + l3 * 0.18 + l4 * 0.12) * windGust * 0.26;
  }

  // Dominant Pearl River Delta coastal swell + domain-warped cross-chop + capillary ripples
  float speed = isBay > 0.5 ? 1.0 : 0.85;
  float w1 = wavelet(q * 0.048 + vec2(t * 0.18 * speed, -t * 0.11 * speed)) * f1;
  vec2 q2 = ROT1 * (q + vec2(w1 * 1.6, -w1 * 1.1));
  float w2 = wavelet(q2 * 0.115 + vec2(-t * 0.24 * speed, t * 0.16 * speed)) * f2;
  vec2 q3 = ROT2 * (q + vec2(-w2 * 0.7, w2 * 0.9));
  float w3 = wavelet(q3 * 0.26 + vec2(t * 0.36 * speed, t * 0.22 * speed)) * f3;
  vec2 q4 = ROT1 * q3;
  float w4 = vnoise(q4 * 0.58 + vec2(-t * 0.48 * speed, -t * 0.31 * speed)) * f4;
  float w5 = vnoise(ROT2 * q4 * 1.28 + vec2(t * 0.62 * speed, -t * 0.44 * speed)) * f5;

  float swell = w1 * 0.42 + w2 * 0.27;
  float chop = (w3 * 0.17 + w4 * 0.095 + w5 * 0.045) * (0.45 + 0.55 * windGust);
  return swell + chop;
}

void main() {
  vec3 viewVec = cameraPosition - vWorldPos;
  float dist = length(viewVec);
  vec3 V = viewVec / max(dist, 0.001);

  float isBay = step(0.5, uWaterMode) * step(uWaterMode, 1.5);
  float isLake = step(1.5, uWaterMode);

  // Tight adaptive finite difference (8x sharper than coarse blob ripples!)
  float eps = mix(0.14, 0.09, isLake) + dist * 0.0022;
  float windGust = 1.0;
  float gUnused = 1.0;
  float h0 = waveHeight(vWorldPos.xz, uTime, dist, isBay, isLake, windGust);
  float hx = waveHeight(vWorldPos.xz + vec2(eps, 0.0), uTime, dist, isBay, isLake, gUnused);
  float hz = waveHeight(vWorldPos.xz + vec2(0.0, eps), uTime, dist, isBay, isLake, gUnused);

  float normalStrength = isLake > 0.5 ? 0.62 : (isBay > 0.5 ? 2.45 : 1.75);
  vec3 N = normalize(vec3((h0 - hx) * (normalStrength / eps) * 0.28, 1.0, (h0 - hz) * (normalStrength / eps) * 0.28));

  // Depth absorption tinting:
  // - lagoon (sunny_seaside): glowing turquoise inside track loop
  // - bay (shenzhen_bay): curved coastal shallow jade shelf wrapping Nanshan peninsula -> deep sapphire bay
  // - lake (Talent Park): rich calm emerald-teal urban reflection pool
  float radial = length(vWorldPos.xz);
  float lagoonShallow = 1.0 - smoothstep(105.0, 240.0, radial);
  // Elliptical SDF approximating Shenzhen Bay curved shoreline (keeps jade water right along seawall!)
  vec2 relBay = (vWorldPos.xz - vec2(12.0, -8.0)) / vec2(165.0, 275.0);
  float shoreDist = (length(relBay) - 1.0) * 195.0;
  float bayShallow = 1.0 - smoothstep(0.0, 145.0, max(shoreDist, 0.0));
  float shallowMask = isLake > 0.5 ? (0.35 + 0.25 * h0) : mix(lagoonShallow, bayShallow, isBay);
  vec3 baseCol = mix(uDeepColor, uShallowColor, clamp(shallowMask * 0.85 + (h0 - 0.3) * 0.14, 0.0, 1.0));

  // Subsurface turquoise-jade scattering when sunlight backlights lifted wave crests!
  vec3 L = normalize(uSunDir);
  float sssView = pow(clamp(dot(V, -L + N * 0.45), 0.0, 1.0), 3.0);
  float sssCrest = smoothstep(0.32, 0.82, h0) * (1.0 - isLake * 0.8);
  vec3 sssTint = isBay > 0.5 ? vec3(0.07, 0.44, 0.46) : vec3(0.10, 0.62, 0.68);
  baseCol += sssTint * sssCrest * (0.20 + 0.80 * sssView) * (0.45 + 0.55 * windGust);

  // Subtle animated coastal lace foam hugging seawall & crest wisps (ZERO harsh bands!)
  if (isBay > 0.5) {
    float laceNoise = vnoise(ROT1 * vWorldPos.xz * 0.38 + vec2(uTime * 0.25, -uTime * 0.18))
      * vnoise(ROT2 * vWorldPos.xz * 0.85 - vec2(uTime * 0.19, uTime * 0.14));
    float shoreBand = (1.0 - smoothstep(-2.0, 22.0, shoreDist)) * step(-6.0, shoreDist);
    float shoreWave = smoothstep(0.18, 0.52, laceNoise + 0.18 * sin(shoreDist * 0.55 - uTime * 1.4));
    float shoreFoam = shoreBand * shoreWave * 0.46;
    float whitecap = smoothstep(0.76, 0.92, h0 + laceNoise * 0.18) * windGust * (1.0 - smoothstep(45.0, 260.0, dist)) * 0.26;
    baseCol = mix(baseCol, vec3(0.88, 0.95, 0.99), clamp(shoreFoam + whitecap, 0.0, 0.55));
  } else if (isLake < 0.5) {
    float foamMask = smoothstep(0.68, 0.88, h0) * (1.0 - smoothstep(45.0, 280.0, dist)) * 0.28;
    baseCol = mix(baseCol, vec3(0.88, 0.96, 1.0), foamMask);
  }

  // Physically based Schlick Fresnel sky & 4K cloud reflection
  float ndotv = max(dot(N, V), 0.0);
  float fExp = isLake > 0.5 ? 4.2 : 4.2;
  float fresnel = 0.025 + 0.975 * pow(1.0 - ndotv, fExp);
  vec3 reflDir = normalize(reflect(-V, N));
  reflDir.y = max(reflDir.y, 0.012);
  vec3 gradRefl = mix(uSkyHorizon, uSkyTop, smoothstep(0.0, 0.65, reflDir.y));
  vec3 skyRefl = (uHasSkyMap > 0.5 || uHasEnvMap > 0.5) ? sampleEquirect(reflDir, isLake) : gradRefl;

  // Keep rich deep marine-blue & jade-teal ocean body visible even at grazing bay angles!
  float reflWeight = isLake > 0.5
    ? clamp(fresnel * 0.88 + 0.12, 0.0, 0.92)
    : (isBay > 0.5 ? clamp(fresnel * 0.72 + 0.06, 0.0, 0.78) : clamp(fresnel * 0.62 + 0.06, 0.0, 0.82));
  // Sunlit vs shadowed wave-face contrast gives unmistakable crisp 3D ocean texture!
  vec3 sunFace = vec3(0.5 + 0.5 * clamp(dot(N, L), -1.0, 1.0));
  baseCol *= mix(1.0, (0.72 + 0.46 * sunFace.x) * (0.86 + 0.22 * windGust), isBay * 0.85 + isLake * 0.35);
  vec3 color = mix(baseCol, skyRefl, reflWeight);

  // Dual-lobe sparkling sun path (broad warm sheen + twinkling diamond capillary glints!)
  vec3 H = normalize(L + V);
  float ndoth = max(dot(N, H), 0.0);
  float sparkleN = vnoise(ROT1 * vWorldPos.xz * 1.9 + vec2(uTime * 1.15, -uTime * 0.75))
    * vnoise(ROT2 * vWorldPos.xz * 3.1 - vec2(uTime * 0.85, uTime * 1.30));
  float twinkle = smoothstep(0.14, 0.52, sparkleN);
  float sheen = pow(ndoth, isLake > 0.5 ? 110.0 : 36.0) * (isLake > 0.5 ? 0.22 : 0.26);
  float glint = pow(ndoth, isLake > 0.5 ? 640.0 : 380.0) * (1.4 + 3.2 * twinkle) * (0.45 + 0.55 * windGust);
  color += uSunColor * (sheen + glint) * (isLake > 0.5 ? 0.85 : 1.15);

  // Exponential distance haze matching scene.fog seamlessly into the far bay & mountains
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
  coastalMode?: 'lagoon' | 'bay' | 'lake';
}): THREE.ShaderMaterial {
  const mode = config.coastalMode ?? 'lagoon';
  const modeNum = mode === 'lake' ? 2.0 : mode === 'bay' ? 1.0 : 0.0;
  const shallow = mode === 'lake' ? 0x0c5460 : mode === 'bay' ? 0x107c92 : 0x14b8c8;
  const deep = mode === 'lake' ? 0x062d40 : mode === 'bay' ? 0x063058 : 0x0b5ca8;
  return new THREE.ShaderMaterial({
    name: mode === 'lake' ? 'MAT_TalentLakeShader' : mode === 'bay' ? 'MAT_BayOceanShader' : 'MAT_OceanShader',
    uniforms: {
      uTime: { value: 0 },
      uSunDir: { value: new THREE.Vector3(...config.sunDirection).normalize() },
      uSunColor: { value: new THREE.Color(config.sunColor) },
      uSkyHorizon: { value: new THREE.Color(config.skyHorizon) },
      uSkyTop: { value: new THREE.Color(config.skyTop) },
      uShallowColor: { value: new THREE.Color(shallow) },
      uDeepColor: { value: new THREE.Color(deep) },
      uFogColor: { value: new THREE.Color(config.fogColor ?? config.skyHorizon) },
      uFogDensity: { value: config.fogColor !== null ? config.fogDensity : 0 },
      uWaterMode: { value: modeNum },
      uEnvMap: { value: null },
      uHasEnvMap: { value: 0.0 },
      uSkyMap: { value: null },
      uHasSkyMap: { value: 0.0 },
      uSkyGain: { value: 1.05 },
    },
    vertexShader: OCEAN_VERTEX,
    fragmentShader: OCEAN_FRAGMENT,
    side: THREE.FrontSide,
  });
}
