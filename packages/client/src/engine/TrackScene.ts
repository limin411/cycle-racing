/**
 * Three.js scene, renderer, track mounting, instanced props/item boxes,
 * vehicles, chase camera, quality tiers and debug telemetry for Cycle Racing.
 *
 * Zero external CDN dependencies; all assets are local (see AssetManager).
 */

import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';

import {
  GIANT_HAZARD_SCALE,
  clamp,
  computeVehicleTransform,
  getDynamicObstaclePose,
  getTrackFeatures,
  interpolateGhostFrame,
  lerp,
  resolveEffectiveVehicleId,
  sampleTrack,
  shortestSignedDeltaS,
  transformTrackMetaForVariant,
  wrapArcLength,
  type BoxState,
  type CrownState,
  type DynamicObstacle,
  type GhostReplay,
  type LayoutVariant,
  type MutatorId,
  type PlayerRole,
  type Posture,
  type RoomPhase,
  type TrackFeatures,
  type TrackInstance,
  type TrackMeta,
  type WorldHazard,
} from '@cycle-racing/shared';

import { nextPixelRatio } from './adaptiveQuality';
import { AssetManager } from './AssetManager';
import { resolveCameraFov, resolveCameraRig } from './cameraRig';
import {
  WAVE_AXIS,
  decorInstancePose,
  decorWaveAngle,
  isAnimatedInstance,
} from './decorAnimation';
import { LobbyShowcase, type ShowcaseOptions } from './lobbyShowcase';
import { PodiumShowcase, type PodiumRacerEntry } from './podiumShowcase';
import { enhanceShenzhenFoliageMaterial, type FoliageShaderUniforms } from './foliageShader';
import { enhanceShenzhenGrassMaterial } from './grassShader';
import { createOceanMaterial } from './oceanShader';
import { resolveSkyPreset, type SkyPresetConfig } from './skyPresets';
import { VehicleView, type VehicleVisualState } from './VehicleView';
import { WeatherVfx } from './weatherVfx';

export type QualityTier = 'ultra' | 'high' | 'medium' | 'low';

interface AnimatedDecorItem {
  index: number;
  instance: TrackInstance;
}

interface AnimatedDecorEntry {
  instanced: THREE.InstancedMesh;
  localMatrix: THREE.Matrix4;
  /** True for the separately pivoted arm part of a waving prop. */
  isArm: boolean;
  items: AnimatedDecorItem[];
}

export interface RaceDebugState {
  drawCalls: number;
  triangles: number;
  fps: number;
  quality: QualityTier;
  phase: RoomPhase;
  role: PlayerRole;
  racersCount: number;
  trackId: string;
  skyPreset: string;
  cameraTargetId: string | null;
  /** Local racer progress (metres) when available (T1.4 wiring). */
  localS?: number;
  /** Local racer lap when available (T1.4 wiring). */
  localLap?: number;
  /** WebSocket connection state when available (T1.4 wiring). */
  connected?: boolean;
}

declare global {
  interface Window {
    __RACE_DEBUG__?: RaceDebugState;
  }
}

export interface RacerRenderState {
  id: string;
  vehicleId: string;
  color: string;
  hatId?: string | null;
  s: number;
  d: number;
  h: number;
  v: number;
  vd: number;
  steer: number;
  posture?: Posture;
  boosting?: boolean;
  boostPadTimer?: number;
  shieldTimer?: number;
  spinTimer?: number;
  superSprintTimer?: number;
  drafting?: boolean;
  magnetTargetId?: string | null;
  crosswindTimer?: number;
  megaTimer?: number;
  ghostTimer?: number;
  heldItem?: string | null;
  heldItem2?: string | null;
  empLockTimer?: number;
  transAmTimer?: number;
  ifieldTimer?: number;
  funnelTimer?: number;
  funnelCharges?: number;
  stealthTimer?: number;
  pendingItem?: string | null;
  pendingItemSlot?: 0 | 1;
  itemRollEndsAtServerTime?: number | null;
}

export interface TrackSceneOptions {
  container: HTMLElement;
  assetManager: AssetManager;
  quality?: QualityTier;
  isMobile?: boolean;
}

interface BoxDefinition {
  id: string;
  s: number;
  d: number;
}

export function isMobileUserAgent(
  userAgent: string = typeof navigator !== 'undefined' ? navigator.userAgent : '',
): boolean {
  return /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|Mobile|MicroMessenger/i.test(
    userAgent,
  );
}

/** Auto-select quality tier from UA (PC -> high; phones default to full-effects medium). */
export function autoDetectQuality(): QualityTier {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const mobile = isMobileUserAgent(ua);
  // Phones default to the full-effects medium tier; the renderer adapts its
  // pixel ratio automatically if the frame rate drops (low tier stays selectable).
  return mobile ? 'medium' : 'high';
}

const SKY_VERTEX_SHADER = /* glsl */ `
varying vec3 vSkyDirection;
void main() {
  vSkyDirection = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const SKY_FRAGMENT_SHADER = /* glsl */ `
uniform vec3 topColor;
uniform vec3 midColor;
uniform vec3 horizonColor;
uniform vec3 bottomColor;
uniform vec3 sunColor;
uniform vec3 sunDirection;
uniform float sunGlow;
uniform float offset;
uniform float exponent;
uniform float starIntensity;
uniform float uLinearOutput;
varying vec3 vSkyDirection;

float skyHash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}

void main() {
  vec3 dir = normalize(vSkyDirection + vec3(0.0, offset, 0.0));
  float h = dir.y;
  float blend = pow(max(h, 0.0), exponent);
  vec3 sky = mix(horizonColor, midColor, smoothstep(0.0, 0.45, blend));
  sky = mix(sky, topColor, smoothstep(0.42, 1.0, blend));
  sky = mix(bottomColor, sky, smoothstep(-0.1, 0.03, h));
  vec3 toSun = normalize(sunDirection);
  float sunAmt = pow(max(dot(dir, toSun), 0.0), sunGlow);
  sky += sunColor * sunAmt * 0.9;
  if (starIntensity > 0.001 && (h > 0.03 || starIntensity > 0.92)) {
    float spaceBoost = step(0.92, starIntensity);
    // Deep cinematic orbital space sky: subtle Milky Way dust lane + 3-layer spectral pinprick stars
    if (spaceBoost > 0.5) {
      vec3 nd = normalize(vSkyDirection);
      float band = exp(-pow((nd.y * 0.82 + nd.x * 0.36 - nd.z * 0.28) * 3.8, 2.0));
      float w1 = 0.5 + 0.5 * sin(nd.x * 6.5 + sin(nd.z * 4.8) * 1.9) * cos(nd.y * 8.2 - nd.z * 3.7);
      float w2 = 0.5 + 0.5 * sin(nd.z * 11.3 - cos(nd.x * 7.1) * 1.4) * sin(nd.y * 12.6 + nd.x * 4.4);
      vec3 dustCol = mix(vec3(0.03, 0.14, 0.34), vec3(0.24, 0.08, 0.28), w1);
      dustCol = mix(dustCol, vec3(0.06, 0.24, 0.28), w2 * 0.45);
      sky += dustCol * band * (0.58 + 0.42 * w2);
      // Secondary vivid cosmic nebula cloud off the starboard horizon
      float neb = pow(max(0.0, dot(nd, normalize(vec3(-0.62, 0.34, -0.71)))), 4.5);
      sky += mix(vec3(0.18, 0.05, 0.26), vec3(0.04, 0.22, 0.38), w1) * neb * (0.52 + 0.35 * w2);
      // Faint dense background star dust
      vec2 sg0 = vec2(atan(nd.z, nd.x) * 310.0 + 3.1, asin(clamp(nd.y, -1.0, 1.0)) * 310.0 + 9.4);
      vec2 c0 = floor(sg0);
      vec2 l0 = fract(sg0) - 0.5;
      float st0 = skyHash(c0);
      float sp0 = step(0.986, st0) * smoothstep(0.12, 0.0, length(l0));
      sky += mix(vec3(0.68, 0.82, 1.0), vec3(0.96, 0.90, 0.78), fract(st0 * 29.7)) * sp0 * 0.55;
      // Medium crisp stars
      vec2 sg1 = vec2(atan(nd.z, nd.x) * 195.0, asin(clamp(nd.y, -1.0, 1.0)) * 195.0);
      vec2 c1 = floor(sg1);
      vec2 l1 = fract(sg1) - 0.5;
      float st1 = skyHash(c1);
      float sp1 = step(0.992, st1) * smoothstep(0.11, 0.0, length(l1));
      sky += mix(vec3(0.72, 0.88, 1.0), vec3(1.0, 0.90, 0.72), fract(st1 * 37.3)) * sp1 * 1.15;
      // Rare bright blue/gold giant stars
      vec2 sg2 = vec2(atan(nd.z, nd.x) * 108.0 + 13.7, asin(clamp(nd.y, -1.0, 1.0)) * 108.0 + 7.1);
      vec2 c2 = floor(sg2);
      vec2 l2 = fract(sg2) - 0.5;
      float st2 = skyHash(c2);
      float sp2 = step(0.997, st2) * smoothstep(0.095, 0.0, length(l2));
      sky += mix(vec3(0.64, 0.86, 1.0), vec3(1.0, 0.84, 0.60), fract(st2 * 19.1)) * sp2 * 1.75;
    } else {
      vec2 grid = vec2(atan(dir.z, dir.x) * 220.0, asin(clamp(h, -1.0, 1.0)) * 220.0);
      vec2 cell = floor(grid);
      vec2 local = fract(grid) - 0.5;
      float star = skyHash(cell);
      float sparkle = step(0.996, star) * smoothstep(0.16, 0.0, length(local));
      sky += vec3(0.78, 0.88, 1.0) * sparkle * starIntensity * smoothstep(0.04, 0.32, h);
    }
  }
  gl_FragColor = vec4(sky, 1.0);
  if (uLinearOutput < 0.5) {
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
}
`;

/** High-resolution equirectangular sky dome with inverse-ACES lift, animated cirrus wisps & sun corona. */
const EQUIRECT_SKY_FRAGMENT_SHADER = /* glsl */ `
uniform sampler2D uSkyTex;
uniform vec3 uSunDirection;
uniform vec3 uSunColor;
uniform vec3 uFogColor;
uniform float uTime;
uniform float uSkyGain;
varying vec3 vSkyDirection;

const float PI = 3.14159265359;

float cHash(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 41.3);
  return fract(p.x * p.y);
}

float cNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(cHash(i), cHash(i + vec2(1.0, 0.0)), f.x),
    mix(cHash(i + vec2(0.0, 1.0)), cHash(i + vec2(1.0, 1.0)), f.x),
    f.y
  );
}

void main() {
  vec3 dir = normalize(vSkyDirection);
  float u = atan(dir.z, dir.x) / (2.0 * PI) + 0.5;
  float v = asin(clamp(dir.y, -1.0, 1.0)) / PI + 0.5;
  // Decode sRGB texture (already linearly converted by WebGL SRGBColorSpace) & apply gentle
  // inverse-ACES lift so OutputPass renders crisp white cumulus clouds & sapphire blue zenith!
  vec3 lin = max(texture2D(uSkyTex, vec2(u, v)).rgb, vec3(0.0));
  vec3 inv = lin / max(vec3(0.16), vec3(1.0) - lin * 0.70);
  float lum = dot(inv, vec3(0.2126, 0.7152, 0.0722));
  inv = mix(vec3(lum), inv, 1.18) * uSkyGain;

  // Delicate animated high-altitude cirrus wisps gliding smoothly across upper blue sky
  if (dir.y > 0.06) {
    vec2 cloudUv = dir.xz / (dir.y + 0.24) * 1.45;
    float w1 = cNoise(cloudUv * 1.3 + vec2(uTime * 0.0085, -uTime * 0.003));
    float w2 = cNoise(cloudUv * 3.1 - vec2(uTime * 0.012, uTime * 0.005));
    float cirrus = smoothstep(0.62, 0.90, w1 * 0.65 + w2 * 0.35) * smoothstep(0.06, 0.26, dir.y) * 0.14;
    inv = mix(inv, vec3(1.35, 1.40, 1.48), cirrus);
  }

  // Soft Mie horizon scattering blending seamlessly into far Shenzhen Bay ocean haze
  float hBand = pow(1.0 - max(dir.y, 0.0), 7.0);
  vec3 toSun = normalize(uSunDirection);
  float sunCos = max(dot(dir, toSun), 0.0);
  inv = mix(inv, uFogColor * 1.16, hBand * 0.42);
  // Subtle crisp sun corona (kept gentle to stay below bloom blowout)
  inv += uSunColor * (pow(sunCos, 64.0) * 0.18 + pow(sunCos, 1024.0) * 0.95);

  gl_FragColor = vec4(inv, 1.0);
}
`;

/** Linear-HDR sky variant baked into the PMREM environment map (no tone mapping). */
const ENV_SKY_FRAGMENT_SHADER = /* glsl */ `
uniform vec3 topColor;
uniform vec3 midColor;
uniform vec3 horizonColor;
uniform vec3 bottomColor;
uniform vec3 sunColor;
uniform vec3 sunDirection;
uniform float sunGlow;
uniform float offset;
uniform float exponent;
varying vec3 vSkyDirection;
void main() {
  vec3 dir = normalize(vSkyDirection + vec3(0.0, offset, 0.0));
  float h = dir.y;
  float blend = pow(max(h, 0.0), exponent);
  vec3 sky = mix(horizonColor, midColor, smoothstep(0.0, 0.45, blend));
  sky = mix(sky, topColor, smoothstep(0.42, 1.0, blend));
  sky = mix(bottomColor, sky, smoothstep(-0.1, 0.03, h));
  vec3 toSun = normalize(sunDirection);
  float sunAmt = pow(max(dot(dir, toSun), 0.0), sunGlow);
  sky += sunColor * sunAmt * 4.0;
  gl_FragColor = vec4(sky, 1.0);
}
`;

export class TrackScene {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly assetManager: AssetManager;
  readonly container: HTMLElement;

  private readonly isMobile: boolean;
  private quality: QualityTier;
  private phase: RoomPhase = 'lobby';
  private role: PlayerRole = 'racer';
  private localPlayerId: string | null = null;
  private explicitFocusId: string | null = null;
  private spectatorTargetId: string | null = null;
  private lookBack = false;
  private cameraTargetId: string | null = null;
  private lastCameraTargetId: string | null = null;

  private trackId: string | null = null;
  private skyPreset = 'sunny_day';
  private loadGeneration = 0;
  private meta: TrackMeta | null = null;
  private trackRoot: THREE.Object3D | null = null;
  private readonly instancedMeshes: THREE.InstancedMesh[] = [];
  /** Unlit material for clouds so their undersides stay bright in portrait sky views. */
  private cloudMaterial: THREE.MeshBasicMaterial | null = null;
  /** Instanced decoration meshes that need per-frame matrix updates (animated instances). */
  private readonly animatedDecor: AnimatedDecorEntry[] = [];
  private readonly decorPosition = new THREE.Vector3();
  private readonly decorQuaternion = new THREE.Quaternion();
  private readonly decorScale = new THREE.Vector3();
  private readonly decorMatrix = new THREE.Matrix4();
  private readonly decorRotation = new THREE.Matrix4();
  private readonly waveAxis = new THREE.Vector3(WAVE_AXIS[0], WAVE_AXIS[1], WAVE_AXIS[2]);
  private boxDefs: BoxDefinition[] = [];
  private boxStates = new Map<string, boolean>();
  private readonly boxInstancedList: THREE.InstancedMesh[] = [];
  private boxInstanced: THREE.InstancedMesh | null = null;
  private boxGeometry: THREE.BufferGeometry | null = null;
  private boxMaterial: THREE.Material | THREE.Material[] | null = null;
  private oceanMaterials: THREE.ShaderMaterial[] = [];
  private readonly foliageUniforms: FoliageShaderUniforms = {
    timeUniform: { value: 0 },
    sunDirection: new THREE.Vector3(0.465, 0.818, 0.338).normalize(),
    sunColor: new THREE.Color(0xfff5de),
  };
  private composer: EffectComposer | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private lastSceneCalls = 0;
  private lastSceneTriangles = 0;
  private readonly weatherVfx: WeatherVfx;
  private readonly lobbyShowcase: LobbyShowcase;
  private readonly podiumShowcase: PodiumShowcase;
  private showcaseActive = false;
  private podiumActive = false;
  private podiumAngle = 0;
  private tvMode = false;
  private tvCameraMode: 'auto' | 'chase' | 'duel' | 'aerial' | 'hero' = 'auto';
  private tvDirectorTimer = 0;
  private tvDirectorIndex = 0;
  private layoutVariant: LayoutVariant = 'normal';
  private mutators: MutatorId[] = [];
  private rawMeta: TrackMeta | null = null;
  private activeFeatures: TrackFeatures | null = null;
  private featureClockSec: number | null = null;
  private readonly featureGroup = new THREE.Group();
  private readonly featureClonedGeos: THREE.BufferGeometry[] = [];
  private readonly featureOwnedMats: THREE.Material[] = [];
  private readonly mirrorClonedGeos: THREE.BufferGeometry[] = [];
  private readonly dynamicObstacleNodes: Array<{
    obs: DynamicObstacle;
    root: THREE.Group;
    animNode: THREE.Object3D | null;
    basePos: THREE.Vector3;
    right: THREE.Vector3;
    up: THREE.Vector3;
    tangent: THREE.Vector3;
  }> = [];
  private readonly mysteryBoxColor = new THREE.Color(0x9333ea);
  private ghostReplay: GhostReplay | null = null;
  private ghostMesh: THREE.Group | null = null;
  private ghostElapsedMs = 0;
  private readonly _tvSide = new THREE.Vector3();
  private readonly _showcaseAnchor = new THREE.Vector3(0, 14, 0);
  private readonly _showcaseCamPos = new THREE.Vector3(0, 15.2, 5.2);
  private readonly _showcaseLook = new THREE.Vector3(0.8, 14.9, 0);
  private readonly _podiumAnchor = new THREE.Vector3(0, 14, 0);
  private readonly _podiumCamPos = new THREE.Vector3(0, 16.5, 9.2);
  private readonly _podiumLook = new THREE.Vector3(0, 15.4, 0);
  private readonly emoteBubbles = new Map<
    string,
    { sprite: THREE.Sprite; material: THREE.SpriteMaterial; texture: THREE.CanvasTexture; ttl: number; maxTtl: number }
  >();

  private latestWorldItems: WorldHazard[] = [];
  private readonly hazardViews = new Map<string, THREE.Object3D>();
  private readonly hazardPools: Record<WorldHazard['kind'], THREE.Object3D[]> = {
    banana_peel: [],
    traffic_cone: [],
    decoy_box: [],
    mud_slick: [],
    peloton_bell: [],
    spring_pad: [],
    bazooka_rocket: [],
    space_mine: [],
    gravity_well: [],
    decoy_pod: [],
  };
  private readonly combatFxGroup = new THREE.Group();
  private readonly combatFxItems: Array<{
    mesh: THREE.Object3D;
    ttl: number;
    maxTtl: number;
    kind: 'explosion' | 'ring' | 'beam' | 'emp';
    targetRadius: number;
  }> = [];
  private readonly battleAmbienceGroup = new THREE.Group();
  private readonly battleBeams: Array<{ mesh: THREE.Mesh; ttl: number; maxTtl: number }> = [];
  private readonly patrolShips: Array<{ mesh: THREE.Group; radius: number; angle: number; speed: number; height: number }> = [];
  private battleSpawnTimer = 0.6;
  private crownMesh: THREE.Group | null = null;
  private crownBeacon: THREE.Mesh | null = null;
  private crownState: CrownState | null = null;
  private crownLoading = false;
  private readonly hazardTemplates: Partial<Record<WorldHazard['kind'], THREE.Object3D>> = {};
  private readonly hazardLoading = new Set<WorldHazard['kind']>();
  private magnetLine: THREE.Line | null = null;
  private magnetLineGeometry: THREE.BufferGeometry | null = null;
  private magnetLineMaterial: THREE.LineBasicMaterial | null = null;

  private readonly sky: THREE.Mesh;
  private readonly skyGeometry: THREE.SphereGeometry;
  private readonly skyMaterial: THREE.ShaderMaterial;
  private readonly equirectSky: THREE.Mesh;
  private readonly equirectSkyMaterial: THREE.ShaderMaterial;
  private readonly hemiLight: THREE.HemisphereLight;
  private readonly dirLight: THREE.DirectionalLight;
  private readonly fillLight: THREE.DirectionalLight;
  private readonly sunOffset = new THREE.Vector3(-44, 54, 38);
  private envTarget: THREE.WebGLRenderTarget | null = null;
  private envPreset: string | null = null;
  private envHdrUrlActive: string | null = null;
  private readonly hdrCache = new Map<string, THREE.DataTexture>();
  private readonly skyTexCache = new Map<string, THREE.Texture>();
  private hdrLoadGen = 0;
  private skyTexLoadGen = 0;
  private pmremGenerator: THREE.PMREMGenerator | null = null;
  private pixelRatioCap = 1.5;
  private adaptiveTimer = 0;
  private adaptiveEnabled = false;

  private readonly views = new Map<string, VehicleView>();
  private readonly visualStates = new Map<string, VehicleVisualState>();
  private readonly racerTargets = new Map<string, RacerRenderState>();
  private readonly viewVehicleIds = new Map<string, string>();
  private readonly viewColors = new Map<string, string>();
  private readonly attachedHats = new Map<string, string | null>();
  private readonly pendingViews = new Set<string>();

  private readonly _pos = new THREE.Vector3();
  private readonly _fwd = new THREE.Vector3();
  private readonly _up = new THREE.Vector3();
  private readonly _desired = new THREE.Vector3();
  private readonly _lookTarget = new THREE.Vector3();
  private readonly _overviewPos = new THREE.Vector3(0, 118, 150);
  private readonly _cameraSmooth = new THREE.Vector3(0, 118, 150);
  private overviewAngle = Math.PI / 2;
  private readonly _lookSmooth = new THREE.Vector3(0, 0, 0);
  private readonly _camFwdSmooth = new THREE.Vector3(0, 0, 1);
  private readonly _camRight = new THREE.Vector3(1, 0, 0);
  private readonly _camUpSmooth = new THREE.Vector3(0, 1, 0);
  private camLateral = 0;
  private camHeight = 0;
  private camBoostOffset = 0;
  private camRoll = 0;
  private camLookBias = 0;
  private camLandingDip = 0;
  private camLandingVel = 0;
  private camShake = 0;
  private prevFocusAirborne = false;
  private prevFocusBoost = false;
  private prevFocusSpinning = false;
  private readonly _boxMatrix = new THREE.Matrix4();
  private readonly _boxPos = new THREE.Vector3();
  private readonly _boxQuat = new THREE.Quaternion();
  private readonly _boxScale = new THREE.Vector3();
  private readonly _spinAxis = new THREE.Vector3(0, 1, 0);

  private readonly onResizeBound = (): void => this.resize();
  private readonly onOrientationBound = (): void => {
    this.resize();
    // iOS WebKit updates innerWidth/innerHeight after orientationchange settles.
    if (typeof setTimeout === 'function') setTimeout(() => this.resize(), 250);
  };
  private resizeObserver: ResizeObserver | null = null;
  private visualViewport: VisualViewport | null = null;

  private rafId: number | null = null;
  private lastFrameTime = 0;
  private elapsed = 0;
  private fpsSmooth = 0;
  private disposed = false;

  constructor(options: TrackSceneOptions) {
    this.container = options.container;
    this.assetManager = options.assetManager;
    this.isMobile = options.isMobile ?? isMobileUserAgent();
    this.quality = options.quality ?? autoDetectQuality();

    this.renderer = new THREE.WebGLRenderer({
      antialias: this.quality !== 'low',
      powerPreference: 'high-performance',
    });
    this.renderer.shadowMap.enabled = this.quality !== 'low';
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.setClearColor(0x8fc7f0, 1);
    this.assetManager.setMaxAnisotropy(
      typeof this.renderer.capabilities?.getMaxAnisotropy === 'function'
        ? this.renderer.capabilities.getMaxAnisotropy()
        : 1,
    );
    this.assetManager.configureKtx2(this.renderer);
    this.adaptiveEnabled = this.isMobile;
    const canvas = this.renderer.domElement;
    canvas.style.display = 'block';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.touchAction = 'none';
    canvas.setAttribute('aria-label', 'Cycle Racing 3D scene');
    this.container.appendChild(canvas);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(resolveCameraFov(16 / 9, false), 16 / 9, 0.1, 2600);
    this.camera.position.copy(this._overviewPos);
    this.camera.lookAt(0, 0, 0);

    // Sky gradient dome (4-stop sky + sun glow + optional stars).
    this.skyGeometry = new THREE.SphereGeometry(900, 24, 12);
    this.skyMaterial = new THREE.ShaderMaterial({
      uniforms: {
        topColor: { value: new THREE.Color(0x1e80ec) },
        midColor: { value: new THREE.Color(0x57b6ff) },
        horizonColor: { value: new THREE.Color(0xbfe8ff) },
        bottomColor: { value: new THREE.Color(0xe4f4ff) },
        sunColor: { value: new THREE.Color(0xfff0d5) },
        sunDirection: { value: new THREE.Vector3(-0.55, 0.68, 0.48) },
        sunGlow: { value: 10 },
        offset: { value: 30 },
        exponent: { value: 0.72 },
        starIntensity: { value: 0 },
        uLinearOutput: { value: 0 },
      },
      vertexShader: SKY_VERTEX_SHADER,
      fragmentShader: SKY_FRAGMENT_SHADER,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    this.sky = new THREE.Mesh(this.skyGeometry, this.skyMaterial);
    this.sky.name = 'SkyDome';
    this.sky.frustumCulled = false;
    this.scene.add(this.sky);

    this.equirectSkyMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uSkyTex: { value: null },
        uSunDirection: { value: new THREE.Vector3(0.465, 0.818, 0.338) },
        uSunColor: { value: new THREE.Color(0xfff5e0) },
        uFogColor: { value: new THREE.Color(0xcbe3f8) },
        uTime: { value: 0 },
        uSkyGain: { value: 1.05 },
      },
      vertexShader: SKY_VERTEX_SHADER,
      fragmentShader: EQUIRECT_SKY_FRAGMENT_SHADER,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    this.equirectSky = new THREE.Mesh(this.skyGeometry, this.equirectSkyMaterial);
    this.equirectSky.name = 'EquirectSkyDome';
    this.equirectSky.frustumCulled = false;
    this.equirectSky.visible = false;
    this.scene.add(this.equirectSky);

    this.hemiLight = new THREE.HemisphereLight(0xe6f5ff, 0x5c7a4c, 0.55);
    this.scene.add(this.hemiLight);

    this.dirLight = new THREE.DirectionalLight(0xfff0d4, 2.7);
    this.dirLight.position.set(-44, 54, 38);
    this.dirLight.castShadow = this.quality !== 'low';
    const shadowSize = this.quality === 'ultra' ? 4096 : this.quality === 'high' ? 2048 : 1024;
    this.dirLight.shadow.mapSize.set(shadowSize, shadowSize);
    this.dirLight.shadow.camera.left = -28;
    this.dirLight.shadow.camera.right = 28;
    this.dirLight.shadow.camera.top = 28;
    this.dirLight.shadow.camera.bottom = -28;
    this.dirLight.shadow.camera.near = 10;
    this.dirLight.shadow.camera.far = 180;
    this.dirLight.shadow.camera.updateProjectionMatrix();
    this.dirLight.shadow.bias = -0.0003;
    this.dirLight.shadow.normalBias = 0.05;
    this.scene.add(this.dirLight);
    this.scene.add(this.dirLight.target);

    this.fillLight = new THREE.DirectionalLight(0xa9d4ff, 0.45);
    this.fillLight.position.set(40, 30, -50);
    this.fillLight.castShadow = false;
    this.scene.add(this.fillLight);
    this.scene.add(this.fillLight.target);

    this.weatherVfx = new WeatherVfx();
    this.scene.add(this.weatherVfx.group);
    this.lobbyShowcase = new LobbyShowcase(this.assetManager);
    this.scene.add(this.lobbyShowcase.group);
    this.podiumShowcase = new PodiumShowcase(this.assetManager);
    this.scene.add(this.podiumShowcase.group);
    this.setupComposer();

    if (typeof window !== 'undefined') {
      window.addEventListener('resize', this.onResizeBound);
      window.addEventListener('orientationchange', this.onOrientationBound);
      // In-app browsers (WeChat, etc.) resize the webview without always firing
      // window resize (toolbars, rotation); observe the actual container and the
      // visual viewport so the canvas never keeps a stale size.
      if (typeof window.visualViewport !== 'undefined' && window.visualViewport) {
        this.visualViewport = window.visualViewport;
        this.visualViewport.addEventListener('resize', this.onResizeBound);
      }
    }
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.resize());
      this.resizeObserver.observe(this.container);
    }
    this.resize();
    this.setQuality(this.quality);
  }

  // -------------------------------------------------------------------------
  // Track loading
  // -------------------------------------------------------------------------

  async preloadVehicle(vehicleId: string): Promise<void> {
    await this.assetManager.loadVehicle(vehicleId);
  }

  getTrackId(): string | null {
    return this.trackId;
  }

  getSkyPreset(): string {
    return this.skyPreset;
  }

  /** Apply the theme sky/lighting preset (sunny day vs neon night). */
  private applySkyPreset(preset: string | undefined): void {
    const config = resolveSkyPreset(preset);
    this.skyPreset = config.key;
    const fogChanged = Boolean(this.scene.fog) !== (config.fogColor !== null);
    const u = this.skyMaterial.uniforms;
    u.topColor.value.setHex(config.skyTop);
    u.midColor.value.setHex(config.skyMid);
    u.horizonColor.value.setHex(config.skyHorizon);
    u.bottomColor.value.setHex(config.skyBottom);
    u.sunColor.value.setHex(config.sunColor);
    u.sunDirection.value
      .set(config.sunDirection[0], config.sunDirection[1], config.sunDirection[2])
      .normalize();
    u.sunGlow.value = config.sunGlow;
    u.offset.value = config.skyOffset;
    u.exponent.value = config.skyExponent;
    u.starIntensity.value = config.starIntensity;
    this.renderer.setClearColor(config.clearColor, 1);
    this.renderer.toneMappingExposure = config.exposure;
    if (this.bloomPass) {
      this.bloomPass.strength = config.bloomStrength;
      this.bloomPass.radius = config.bloomRadius;
      this.bloomPass.threshold = config.bloomThreshold;
    }
    this.weatherVfx.setPreset(config.key, this.quality !== 'low');
    this.lobbyShowcase.setTheme(config.key);
    this.podiumShowcase.setTheme(config.key);
    if (config.fogColor !== null) {
      this.scene.fog = new THREE.FogExp2(config.fogColor, config.fogDensity);
    } else {
      this.scene.fog = null;
    }
    this.hemiLight.color.setHex(config.hemiSky);
    this.hemiLight.groundColor.setHex(config.hemiGround);
    this.hemiLight.intensity = config.hemiIntensity;
    this.dirLight.color.setHex(config.dirColor);
    this.dirLight.intensity = config.dirIntensity;
    this.fillLight.color.setHex(config.fillColor);
    this.fillLight.intensity = config.fillIntensity;
    this.sunOffset
      .set(config.sunDirection[0], config.sunDirection[1], config.sunDirection[2])
      .normalize()
      .multiplyScalar(80);
    this.foliageUniforms.sunDirection
      .set(config.sunDirection[0], config.sunDirection[1], config.sunDirection[2])
      .normalize();
    this.foliageUniforms.sunColor.setHex(config.sunColor);
    // Widen shadow frustum slightly on Shenzhen Bay so roadside palms & banyans cast rich shadows ahead!
    const shadowHalf = config.key === 'shenzhen_day' ? 40 : 28;
    if (this.dirLight.shadow.camera.right !== shadowHalf) {
      this.dirLight.shadow.camera.left = -shadowHalf;
      this.dirLight.shadow.camera.right = shadowHalf;
      this.dirLight.shadow.camera.top = shadowHalf;
      this.dirLight.shadow.camera.bottom = -shadowHalf;
      this.dirLight.shadow.camera.updateProjectionMatrix();
    }
    this.dirLight.position.copy(this.sunOffset);
    this.dirLight.target.position.set(0, 0, 0);
    this.dirLight.target.updateMatrixWorld();
    this.fillLight.position.set(40, 30, -50);
    this.fillLight.target.position.set(0, 0, 0);
    this.fillLight.target.updateMatrixWorld();
    this.rebuildEnvironment(config);
    if (fogChanged) {
      this.scene.traverse((object) => {
        const mesh = object as THREE.Mesh;
        if (!mesh.isMesh) return;
        const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const material of materials) if (material) material.needsUpdate = true;
      });
    }
  }

  private bindOceanEnvironment(envTex: THREE.Texture | null): void {
    for (const oceanMat of this.oceanMaterials) {
      if (oceanMat.uniforms?.uEnvMap && oceanMat.uniforms?.uHasEnvMap) {
        oceanMat.uniforms.uEnvMap.value = envTex;
        oceanMat.uniforms.uHasEnvMap.value = envTex ? 1.0 : 0.0;
      }
    }
  }

  private bindOceanSkyMap(skyTex: THREE.Texture | null, skyGain: number): void {
    for (const oceanMat of this.oceanMaterials) {
      if (oceanMat.uniforms?.uSkyMap && oceanMat.uniforms?.uHasSkyMap) {
        oceanMat.uniforms.uSkyMap.value = skyTex;
        oceanMat.uniforms.uHasSkyMap.value = skyTex ? 1.0 : 0.0;
        if (oceanMat.uniforms.uSkyGain) oceanMat.uniforms.uSkyGain.value = skyGain;
      }
    }
  }

  private applyEquirectSky(config: SkyPresetConfig, skyTex: THREE.Texture): void {
    skyTex.mapping = THREE.EquirectangularReflectionMapping;
    skyTex.colorSpace = THREE.SRGBColorSpace;
    skyTex.wrapS = THREE.RepeatWrapping;
    skyTex.wrapT = THREE.ClampToEdgeWrapping;
    skyTex.minFilter = THREE.LinearMipmapLinearFilter;
    skyTex.magFilter = THREE.LinearFilter;
    skyTex.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    skyTex.needsUpdate = true;

    const u = this.equirectSkyMaterial.uniforms;
    u.uSkyTex.value = skyTex;
    u.uSunDirection.value
      .set(config.sunDirection[0], config.sunDirection[1], config.sunDirection[2])
      .normalize();
    u.uSunColor.value.setHex(config.sunColor);
    u.uFogColor.value.setHex(config.fogColor ?? config.skyHorizon);
    const gain = config.backgroundIntensity ?? 1.05;
    u.uSkyGain.value = gain;

    this.scene.background = null;
    this.sky.visible = false;
    this.equirectSky.visible = true;
    this.bindOceanSkyMap(skyTex, gain);
  }

  private applyHdrEnvironment(config: SkyPresetConfig, hdrTex: THREE.DataTexture): void {
    hdrTex.mapping = THREE.EquirectangularReflectionMapping;
    hdrTex.colorSpace = THREE.LinearSRGBColorSpace;
    // Use crisp 4K equirectangular sky dome when configured; only fall back to HDR background otherwise.
    if (!config.bgEquirectUrl) {
      this.scene.background = hdrTex;
      this.scene.backgroundIntensity = config.backgroundIntensity ?? 1.0;
      this.sky.visible = false;
      this.equirectSky.visible = false;
    }
    try {
      if (!this.pmremGenerator) {
        this.pmremGenerator = new THREE.PMREMGenerator(this.renderer);
        this.pmremGenerator.compileEquirectangularShader();
      }
      const target = this.pmremGenerator.fromEquirectangular(hdrTex);
      this.envTarget?.dispose();
      this.envTarget = target;
      this.envPreset = config.key;
      this.envHdrUrlActive = config.envHdrUrl ?? null;
      this.scene.environment = target.texture;
      this.scene.environmentIntensity = config.envIntensity;
    } catch (error) {
      console.warn('[TrackScene] HDRI PMREM bake unavailable', error);
    }
    this.bindOceanEnvironment(hdrTex);
  }

  /** Bake the current sky gradient (or local equirectangular HDRI) into PMREM reflections/IBL. */
  private rebuildEnvironment(config: SkyPresetConfig): void {
    this.scene.environmentIntensity = config.envIntensity;
    const desiredSkyBg = config.bgEquirectUrl ?? null;
    if (desiredSkyBg) {
      const cachedSky = this.skyTexCache.get(desiredSkyBg);
      if (cachedSky) {
        this.applyEquirectSky(config, cachedSky);
      } else {
        const sGen = ++this.skyTexLoadGen;
        new THREE.TextureLoader()
          .loadAsync(desiredSkyBg)
          .then((skyTex) => {
            if (this.disposed) {
              skyTex.dispose();
              return;
            }
            this.skyTexCache.set(desiredSkyBg, skyTex);
            if (sGen === this.skyTexLoadGen && this.skyPreset === config.key) {
              this.applyEquirectSky(config, skyTex);
            }
          })
          .catch((error) => {
            console.warn(`[TrackScene] sky texture "${desiredSkyBg}" unavailable`, error);
          });
      }
    } else {
      this.skyTexLoadGen += 1;
      this.equirectSky.visible = false;
      this.bindOceanSkyMap(null, 1.0);
    }

    const desiredHdr = config.envHdrUrl ?? null;
    if (desiredHdr) {
      const cached = this.hdrCache.get(desiredHdr);
      if (cached) {
        this.applyHdrEnvironment(config, cached);
        return;
      }
      // Show procedural sky immediately while local HDRI streams in (zero black frames).
      const gen = ++this.hdrLoadGen;
      new HDRLoader()
        .loadAsync(desiredHdr)
        .then((hdrTex) => {
          if (this.disposed) {
            hdrTex.dispose();
            return;
          }
          this.hdrCache.set(desiredHdr, hdrTex);
          if (gen === this.hdrLoadGen && this.skyPreset === config.key) {
            this.applyHdrEnvironment(config, hdrTex);
          }
        })
        .catch((error) => {
          console.warn(`[TrackScene] HDRI "${desiredHdr}" unavailable, keeping sky dome`, error);
        });
    } else {
      this.hdrLoadGen += 1;
      this.scene.background = null;
      this.sky.visible = !desiredSkyBg;
      this.envHdrUrlActive = null;
      this.bindOceanEnvironment(null);
    }
    if (this.envPreset === config.key && !this.envHdrUrlActive && this.envTarget) return;
    try {
      if (!this.pmremGenerator) {
        this.pmremGenerator = new THREE.PMREMGenerator(this.renderer);
      }
      const envScene = new THREE.Scene();
      const geometry = new THREE.SphereGeometry(10, 24, 12);
      const material = new THREE.ShaderMaterial({
        uniforms: {
          topColor: { value: new THREE.Color(config.skyTop) },
          midColor: { value: new THREE.Color(config.skyMid) },
          horizonColor: { value: new THREE.Color(config.skyHorizon) },
          bottomColor: { value: new THREE.Color(config.skyBottom) },
          sunColor: { value: new THREE.Color(config.sunColor) },
          sunDirection: {
            value: new THREE.Vector3(
              config.sunDirection[0],
              config.sunDirection[1],
              config.sunDirection[2],
            ).normalize(),
          },
          sunGlow: { value: config.sunGlow },
          offset: { value: config.skyOffset },
          exponent: { value: config.skyExponent },
        },
        vertexShader: SKY_VERTEX_SHADER,
        fragmentShader: ENV_SKY_FRAGMENT_SHADER,
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
      });
      envScene.add(new THREE.Mesh(geometry, material));
      const target = this.pmremGenerator.fromScene(envScene, 0.04);
      geometry.dispose();
      material.dispose();
      this.envTarget?.dispose();
      this.envTarget = target;
      this.envPreset = config.key;
      this.scene.environment = target.texture;
    } catch (error) {
      console.warn('[TrackScene] environment map unavailable', error);
    }
  }

  getMeta(): TrackMeta | null {
    return this.meta;
  }

  async loadTrack(trackId: string, layoutVariant?: LayoutVariant): Promise<void> {
    if (this.disposed) return;
    if (layoutVariant) this.layoutVariant = layoutVariant;
    const activeVariant = this.layoutVariant;
    const generation = ++this.loadGeneration;
    const asset = await this.assetManager.loadTrack(trackId);
    if (this.disposed || generation !== this.loadGeneration) return;
    this.clearTrack();
    // Views capture track meta at construction: recreate them for the new spline.
    for (const view of this.views.values()) view.dispose();
    this.views.clear();
    this.visualStates.clear();
    this.viewVehicleIds.clear();
    this.viewColors.clear();
    this.attachedHats.clear();
    this.pendingViews.clear();
    this.trackId = trackId;
    this.rawMeta = asset.meta;
    const variantMeta = transformTrackMetaForVariant(asset.meta, activeVariant);
    this.meta = variantMeta;
    this.activeFeatures = getTrackFeatures(trackId, asset.meta, activeVariant);
    this.applySkyPreset(asset.meta.skyPreset);
    this.lastCameraTargetId = null;

    // Mount static track visual scene (materials/geometries owned by AssetManager).
    const presetConfig = resolveSkyPreset(asset.meta.skyPreset);
    const root = asset.scene.clone(true);
    root.name = `Track_${trackId}`;
    this.oceanMaterials = [];
    root.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh) return;
      if (activeVariant === 'mirror' && mesh.geometry) {
        const cloned = mesh.geometry.clone();
        const pos = cloned.getAttribute('position');
        if (pos) {
          for (let i = 0; i < pos.count; i++) pos.setX(i, -pos.getX(i));
          pos.needsUpdate = true;
        }
        const norm = cloned.getAttribute('normal');
        if (norm) {
          for (let i = 0; i < norm.count; i++) norm.setX(i, -norm.getX(i));
          norm.needsUpdate = true;
        }
        const idx = cloned.getIndex();
        if (idx) {
          for (let i = 0; i + 2 < idx.count; i += 3) {
            const b = idx.getX(i + 1);
            const c = idx.getX(i + 2);
            idx.setX(i + 1, c);
            idx.setX(i + 2, b);
          }
          idx.needsUpdate = true;
        }
        cloned.computeBoundingBox();
        cloned.computeBoundingSphere();
        mesh.geometry = cloned;
        this.mirrorClonedGeos.push(cloned);
      }
      mesh.receiveShadow = true;
      mesh.castShadow = false;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      const nextMats = mats.map((m) => {
        if (!m) return m;
        const mname = m.name ?? '';
        if (mname.includes('MAT_Water_Seaside')) {
          const ocean = createOceanMaterial(presetConfig);
          this.oceanMaterials.push(ocean);
          return ocean;
        }
        if (mname.includes('MAT_Water_ShenzhenBay') || mname.includes('MAT_Water_TalentLake')) {
          const isLake = mname.includes('MAT_Water_TalentLake');
          const ocean = createOceanMaterial({ ...presetConfig, coastalMode: isLake ? 'lake' : 'bay' });
          const cachedHdr = presetConfig.envHdrUrl ? this.hdrCache.get(presetConfig.envHdrUrl) : null;
          if (cachedHdr) {
            ocean.uniforms.uEnvMap.value = cachedHdr;
            ocean.uniforms.uHasEnvMap.value = 1.0;
          }
          const cachedSky = presetConfig.bgEquirectUrl ? this.skyTexCache.get(presetConfig.bgEquirectUrl) : null;
          if (cachedSky) {
            ocean.uniforms.uSkyMap.value = cachedSky;
            ocean.uniforms.uHasSkyMap.value = 1.0;
            ocean.uniforms.uSkyGain.value = presetConfig.backgroundIntensity ?? 1.05;
          }
          this.oceanMaterials.push(ocean);
          return ocean;
        }
        const std = m as THREE.MeshStandardMaterial;
        if (std.isMeshStandardMaterial) {
          if (mname.includes('MAT_Grass_SzBay')) {
            const maxAniso = Math.min(16, this.renderer.capabilities.getMaxAnisotropy());
            enhanceShenzhenGrassMaterial(std, maxAniso);
          } else if (mname.includes('MAT_Skyscraper_')) std.emissiveIntensity = 0.55;
          else if (mname.includes('MAT_CityGround')) std.emissiveIntensity = 0.85;
          else if (
            mname.includes('MAT_TowerNeonSign') ||
            mname.includes('MAT_TowerBbCyber') ||
            mname.includes('MAT_StartBanner_Neon')
          ) {
            std.emissiveIntensity = 0.95;
          } else if (mname.includes('MAT_Neon')) {
            std.emissiveIntensity = 1.15;
          }
        }
        return m;
      });
      mesh.material = Array.isArray(mesh.material) ? nextMats : nextMats[0];
    });
    this.trackRoot = root;
    this.scene.add(root);

    // Instanced decoration props: ONE InstancedMesh per (prop_id, mesh).
    const instancesByProp = variantMeta.instances ?? {};
    for (const propId of Object.keys(instancesByProp)) {
      const instances = instancesByProp[propId];
      if (!instances || instances.length === 0) continue;
      try {
        await this.assetManager.loadProp(propId);
      } catch (error) {
        console.warn(`[TrackScene] prop "${propId}" unavailable`, error);
        continue;
      }
      if (this.disposed || generation !== this.loadGeneration) return;
      const propAsset = this.assetManager.getPropTemplate(propId);
      propAsset.scene.updateMatrixWorld(true);
      const meshes: THREE.Mesh[] = [];
      propAsset.scene.traverse((object) => {
        const mesh = object as THREE.Mesh;
        if (mesh.isMesh) meshes.push(mesh);
      });
      meshes.forEach((mesh, meshIndex) => {
        const material = mesh.material;
        const propMats = Array.isArray(material) ? material : [material];
        for (const pm of propMats) {
          const std = pm as THREE.MeshStandardMaterial;
          if (std && std.isMeshStandardMaterial) {
            enhanceShenzhenFoliageMaterial(std, this.foliageUniforms);
          }
        }
        const instanced = new THREE.InstancedMesh(mesh.geometry, material, instances.length);
        instanced.name = `Instanced_${propId}_${mesh.name || meshIndex}`;
        instanced.frustumCulled = false;
        const skipShadow =
          propId === 'cloud' ||
          propId === 'szbay_grass_tuft' ||
          propId === 'szbay_shrub' ||
          propId === 'szbay_flower_shrub';
        instanced.userData.skipShadow = skipShadow;
        instanced.castShadow = (this.quality === 'high' || this.quality === 'ultra') && !skipShadow;
        instanced.receiveShadow = true;
        const localMatrix = mesh.matrixWorld.clone();
        const position = new THREE.Vector3();
        const quaternion = new THREE.Quaternion();
        const scale = new THREE.Vector3();
        const matrix = new THREE.Matrix4();
        instances.forEach((instance, index) => {
          position.set(instance.pos[0], instance.pos[1], instance.pos[2]);
          quaternion.set(instance.quat[0], instance.quat[1], instance.quat[2], instance.quat[3]);
          scale.set(instance.scale[0], instance.scale[1], instance.scale[2]);
          matrix.compose(position, quaternion, scale).multiply(localMatrix);
          instanced.setMatrixAt(index, matrix);
        });
        instanced.instanceMatrix.needsUpdate = true;
        this.scene.add(instanced);
        this.instancedMeshes.push(instanced);

        const animatedItems = instances
          .map((instance, index) => ({ index, instance }))
          .filter((item) => isAnimatedInstance(item.instance));
        if (animatedItems.length > 0) {
          this.animatedDecor.push({
            instanced,
            localMatrix,
            isArm: /arm/i.test(mesh.name || ''),
            items: animatedItems,
          });
        }
      });
    }

    // Item box definitions + one InstancedMesh pool synced with BoxState[].
    this.boxDefs = [];
    let boxIndex = 0;
    for (const trigger of variantMeta.triggers) {
      if (trigger.type !== 'ITEM_BOX') continue;
      boxIndex += 1;
      this.boxDefs.push({
        id: trigger.id ?? `box_${String(boxIndex).padStart(2, '0')}`,
        s: trigger.s,
        d: trigger.d,
      });
    }
    if (this.boxDefs.length > 0) {
      try {
        const boxPropId = this.trackId === 'space_colony' ? 'prop_space_item_pod' : 'item_box';
        await this.assetManager.loadProp(boxPropId);
        if (this.disposed || generation !== this.loadGeneration) return;
        const boxAsset = this.assetManager.getPropTemplate(boxPropId);
        boxAsset.scene.updateMatrixWorld(true);
        const boxMeshes: THREE.Mesh[] = [];
        boxAsset.scene.traverse((object) => {
          const mesh = object as THREE.Mesh;
          if (mesh.isMesh) boxMeshes.push(mesh);
        });
        if (boxMeshes.length > 0) {
          boxMeshes.forEach((boxMesh, idx) => {
            const instanced = new THREE.InstancedMesh(
              boxMesh.geometry,
              boxMesh.material,
              this.boxDefs.length,
            );
            instanced.name = `ItemBoxes_${idx}`;
            instanced.frustumCulled = false;
            instanced.castShadow = this.quality !== 'low';
            instanced.receiveShadow = true;
            this.boxInstancedList.push(instanced);
            this.scene.add(instanced);
          });
          this.boxInstanced = this.boxInstancedList[0] ?? null;
          this.boxGeometry = boxMeshes[0]?.geometry ?? null;
          this.boxMaterial = boxMeshes[0]?.material ?? null;
          this.updateBoxMatrices(this.elapsed);
        }
      } catch (error) {
        console.warn('[TrackScene] item_box prop unavailable', error);
      }
    }

    if (this.disposed || generation !== this.loadGeneration) return;
    await this.mountTrackFeatures(variantMeta, generation);
    if (this.disposed || generation !== this.loadGeneration) return;
    this.resize();
  }

  setRoomVariant(layoutVariant: LayoutVariant, mutators: readonly MutatorId[] = []): void {
    const nextVariant: LayoutVariant = layoutVariant || 'normal';
    const variantChanged = nextVariant !== this.layoutVariant;
    this.layoutVariant = nextVariant;
    this.mutators = [...mutators];
    if (variantChanged && this.trackId && !this.disposed) {
      void this.loadTrack(this.trackId, nextVariant);
    }
  }

  setFeatureClock(seconds: number | null): void {
    this.featureClockSec = seconds !== null && Number.isFinite(seconds) ? seconds : null;
  }

  private async mountTrackFeatures(meta: TrackMeta, generation: number): Promise<void> {
    this.clearTrackFeatures();
    const features = this.activeFeatures;
    if (!features) return;
    this.featureGroup.name = 'TrackFeatures_v12';
    this.scene.add(this.featureGroup);

    const basisMat = new THREE.Matrix4();
    const orientToSample = (obj: THREE.Object3D, sample: ReturnType<typeof sampleTrack>, d: number, yLift = 0): void => {
      obj.position.set(
        sample.pos[0] + sample.right[0] * d + sample.up[0] * yLift,
        sample.pos[1] + sample.right[1] * d + sample.up[1] * yLift,
        sample.pos[2] + sample.right[2] * d + sample.up[2] * yLift,
      );
      const r = new THREE.Vector3(sample.right[0], sample.right[1], sample.right[2]).normalize();
      const u = new THREE.Vector3(sample.up[0], sample.up[1], sample.up[2]).normalize();
      const f = new THREE.Vector3(sample.tangent[0], sample.tangent[1], sample.tangent[2]).normalize();
      basisMat.makeBasis(r, u, f);
      obj.quaternion.setFromRotationMatrix(basisMat);
    };

    const loadPropSafe = async (id: string): Promise<THREE.Object3D | null> => {
      try {
        const asset = await this.assetManager.loadProp(id);
        return asset.scene;
      } catch (error) {
        console.warn(`[TrackScene] feature prop "${id}" unavailable`, error);
        return null;
      }
    };

    // 1. Surfaces (ice / mud / water using Blender props; conveyor shortcut strips using shader deck).
    for (const zone of features.surfaces) {
      const sample = sampleTrack(meta, zone.s);
      if (zone.kind === 'conveyor_fwd' || zone.kind === 'conveyor_rev') {
        const geo = new THREE.PlaneGeometry(zone.width, zone.length);
        geo.rotateX(-Math.PI / 2);
        const isSpace = this.trackId === 'space_colony';
        const mat = new THREE.MeshStandardMaterial({
          color:
            zone.kind === 'conveyor_fwd'
              ? isSpace
                ? 0x0ea5e9
                : 0x10b981
              : 0xf97316,
          emissive:
            zone.kind === 'conveyor_fwd'
              ? isSpace
                ? 0x0284c7
                : 0x059669
              : 0xea580c,
          emissiveIntensity: isSpace ? 1.1 : 0.72,
          roughness: 0.24,
          transparent: true,
          opacity: 0.82,
        });
        const mesh = new THREE.Mesh(geo, mat);
        orientToSample(mesh, sample, zone.d, 0.05);
        this.featureGroup.add(mesh);
        this.featureClonedGeos.push(geo);
        this.featureOwnedMats.push(mat);
        continue;
      }
      const isSpace = this.trackId === 'space_colony';
      const propId =
        zone.kind === 'ice'
          ? isSpace
            ? 'prop_space_cryo_deck'
            : 'prop_surface_ice'
          : zone.kind === 'mud'
            ? 'prop_surface_mud'
            : 'prop_surface_water';
      const tpl = await loadPropSafe(propId);
      if (this.disposed || generation !== this.loadGeneration) return;
      if (!tpl) continue;
      const node = tpl.clone(true);
      orientToSample(node, sample, zone.d, 0.018);
      node.scale.set(zone.width, 1, zone.length);
      this.featureGroup.add(node);
    }

    // 2. Bounce pads (maglev catapult pad on space_colony!).
    if (features.bouncePads.length > 0) {
      const bouncePropId = this.trackId === 'space_colony' ? 'prop_space_bounce_pad' : 'prop_bounce_pad';
      const tpl = await loadPropSafe(bouncePropId);
      if (this.disposed || generation !== this.loadGeneration) return;
      if (tpl) {
        for (const pad of features.bouncePads) {
          const sample = sampleTrack(meta, pad.s);
          const node = tpl.clone(true);
          orientToSample(node, sample, pad.d, 0.01);
          const sx = Math.max(0.8, pad.width / 2.6);
          const sz = Math.max(0.8, pad.length / 2.6);
          node.scale.set(sx, 1, sz);
          this.featureGroup.add(node);
        }
      }
    }

    // 3. Dynamic obstacles (space-themed on space_colony!).
    for (const obs of features.obstacles) {
      const isSpace = this.trackId === 'space_colony';
      const propId =
        obs.kind === 'pendulum'
          ? isSpace
            ? 'prop_space_pendulum'
            : 'prop_pendulum'
          : obs.kind === 'barrier'
            ? isSpace
              ? 'prop_space_barrier'
              : 'prop_neon_barrier'
            : 'prop_rolling_log';
      const tpl = await loadPropSafe(propId);
      if (this.disposed || generation !== this.loadGeneration) return;
      if (!tpl) continue;
      const sample = sampleTrack(meta, obs.s);
      const root = new THREE.Group();
      orientToSample(root, sample, obs.d, 0);
      const clone = tpl.clone(true);
      let animNode: THREE.Object3D | null = null;
      if (obs.kind === 'pendulum') {
        const arm = clone.getObjectByName('Pendulum_Arm');
        if (arm) {
          const pivot = new THREE.Group();
          pivot.position.set(0, 5.4, 0);
          arm.parent?.remove(arm);
          arm.position.y -= 5.4;
          pivot.add(arm);
          clone.add(pivot);
          animNode = pivot;
        }
      } else if (obs.kind === 'barrier') {
        animNode = clone.getObjectByName('Barrier_Bar') ?? null;
      } else if (obs.kind === 'log') {
        animNode = clone;
      }
      root.add(clone);
      this.featureGroup.add(root);
      this.dynamicObstacleNodes.push({
        obs,
        root,
        animNode,
        basePos: new THREE.Vector3(sample.pos[0], sample.pos[1], sample.pos[2]),
        right: new THREE.Vector3(sample.right[0], sample.right[1], sample.right[2]).normalize(),
        up: new THREE.Vector3(sample.up[0], sample.up[1], sample.up[2]).normalize(),
        tangent: new THREE.Vector3(sample.tangent[0], sample.tangent[1], sample.tangent[2]).normalize(),
      });
    }

    // 4. Reverse-mode visual ramp direction cue (glowing spring pad at new ramp entry).
    if (this.layoutVariant === 'reverse') {
      const padTpl = await loadPropSafe('prop_bounce_pad');
      if (this.disposed || generation !== this.loadGeneration) return;
      if (padTpl) {
        for (const trig of meta.triggers) {
          if (trig.type !== 'JUMP_RAMP') continue;
          const entryS = wrapArcLength(trig.s - (trig.length ?? 5) * 0.5, meta.totalLength);
          const sample = sampleTrack(meta, entryS);
          const marker = padTpl.clone(true);
          orientToSample(marker, sample, trig.d, 0.02);
          marker.scale.set(0.95, 0.65, 0.95);
          this.featureGroup.add(marker);
        }
      }
    }
  }

  private clearTrackFeatures(): void {
    this.dynamicObstacleNodes.length = 0;
    while (this.featureGroup.children.length > 0) {
      this.featureGroup.remove(this.featureGroup.children[0]!);
    }
    this.featureGroup.removeFromParent();
    for (const g of this.featureClonedGeos) g.dispose();
    this.featureClonedGeos.length = 0;
    for (const m of this.featureOwnedMats) m.dispose();
    this.featureOwnedMats.length = 0;
  }

  setCrownState(crown: CrownState | null): void {
    this.crownState = crown;
    if (!crown) {
      if (this.crownMesh) this.crownMesh.visible = false;
      if (this.crownBeacon) this.crownBeacon.visible = false;
      return;
    }
    if (!this.crownMesh && !this.crownLoading) {
      this.crownLoading = true;
      void this.assetManager
        .loadProp('prop_giant_crown')
        .then((prop) => {
          this.crownLoading = false;
          if (this.disposed) return;
          const wrap = new THREE.Group();
          const model = prop.scene.clone(true);
          model.scale.setScalar(0.85);
          wrap.add(model);
          const beam = new THREE.Mesh(
            new THREE.CylinderGeometry(0.95, 1.45, 16, 16, 1, true),
            new THREE.MeshBasicMaterial({
              color: 0xfacc15,
              transparent: true,
              opacity: 0.22,
              side: THREE.DoubleSide,
              depthWrite: false,
              blending: THREE.AdditiveBlending,
            }),
          );
          beam.position.y = 8;
          this.crownBeacon = beam;
          wrap.add(beam);
          this.crownMesh = wrap;
          this.scene.add(wrap);
        })
        .catch(() => {
          this.crownLoading = false;
        });
    }
  }

  private updateCrownVisual(): void {
    if (!this.crownMesh || !this.crownState || !this.meta || this.phase !== 'racing') {
      if (this.crownMesh) this.crownMesh.visible = false;
      return;
    }
    this.crownMesh.visible = true;
    const bob = Math.sin(this.elapsed * 4.5) * 0.22;
    if (this.crownState.holderId) {
      const view = this.views.get(this.crownState.holderId);
      if (view) {
        this.crownMesh.position.set(view.root.position.x, view.root.position.y + 2.55 + bob, view.root.position.z);
        this.crownMesh.rotation.y += 0.04;
        if (this.crownBeacon) this.crownBeacon.visible = false;
        return;
      }
    }
    const sample = sampleTrack(this.meta, this.crownState.s);
    this.crownMesh.position.set(
      sample.pos[0] + sample.right[0] * this.crownState.d + sample.up[0] * (1.2 + bob),
      sample.pos[1] + sample.right[1] * this.crownState.d + sample.up[1] * (1.2 + bob),
      sample.pos[2] + sample.right[2] * this.crownState.d + sample.up[2] * (1.2 + bob),
    );
    this.crownMesh.rotation.y += 0.03;
    if (this.crownBeacon) this.crownBeacon.visible = true;
  }

  private updateDynamicObstacleVisuals(): void {
    if (this.dynamicObstacleNodes.length === 0) return;
    const t = this.featureClockSec ?? this.elapsed;
    const giant = this.mutators.includes('giant_hazards');
    for (const entry of this.dynamicObstacleNodes) {
      const pose = getDynamicObstaclePose(entry.obs, t);
      if (entry.obs.kind === 'pendulum' && entry.animNode) {
        entry.animNode.rotation.z = pose.angle;
      } else if (entry.obs.kind === 'barrier' && entry.animNode) {
        entry.animNode.position.y = pose.topH - entry.obs.height;
      } else if (entry.obs.kind === 'log') {
        entry.root.position.set(
          entry.basePos.x + entry.right.x * pose.d,
          entry.basePos.y + entry.right.y * pose.d,
          entry.basePos.z + entry.right.z * pose.d,
        );
        const s = giant ? GIANT_HAZARD_SCALE : 1;
        entry.root.scale.set(s, s, s);
        if (entry.animNode) entry.animNode.rotation.x = pose.roll;
      }
    }
  }

  private clearTrack(): void {
    if (this.trackRoot) {
      this.trackRoot.removeFromParent();
      this.trackRoot = null;
    }
    for (const g of this.mirrorClonedGeos) g.dispose();
    this.mirrorClonedGeos.length = 0;
    this.clearTrackFeatures();
    this.rawMeta = null;
    this.activeFeatures = null;
    for (const instanced of this.instancedMeshes) {
      instanced.removeFromParent();
      instanced.dispose();
    }
    this.instancedMeshes.length = 0;
    this.animatedDecor.length = 0;
    for (const boxInst of this.boxInstancedList) {
      boxInst.removeFromParent();
      boxInst.dispose();
    }
    this.boxInstancedList.length = 0;
    this.boxInstanced = null;
    for (const oceanMat of this.oceanMaterials) oceanMat.dispose();
    this.oceanMaterials = [];
    this.boxGeometry = null;
    this.boxMaterial = null;
    this.boxDefs = [];
    this.boxStates.clear();
    for (const view of this.hazardViews.values()) view.removeFromParent();
    this.hazardViews.clear();
    this.clearBattleAmbience();
    if (this.trackId === 'space_colony') {
      this.setupBattleAmbience();
    }
    this.combatFxGroup.name = 'MechaCombatVfx';
    this.scene.add(this.combatFxGroup);
    for (const kind of [
      'banana_peel',
      'traffic_cone',
      'decoy_box',
      'mud_slick',
      'peloton_bell',
      'spring_pad',
      'bazooka_rocket',
      'space_mine',
      'gravity_well',
      'decoy_pod',
    ] as const) {
      for (const view of this.hazardPools[kind]) {
        view.removeFromParent();
      }
      this.hazardPools[kind] = [];
    }
    this.latestWorldItems = [];
    this.trackId = null;
    this.meta = null;
    this.lastCameraTargetId = null;
  }

  // -------------------------------------------------------------------------
  // Racers & item boxes sync
  // -------------------------------------------------------------------------

  syncRacers(racers: RacerRenderState[]): void {
    if (this.disposed) return;
    const seen = new Set<string>();
    for (const racer of racers) {
      const effectiveVehicleId = resolveEffectiveVehicleId(this.trackId, racer.vehicleId);
      const effectiveRacer =
        effectiveVehicleId === racer.vehicleId
          ? racer
          : { ...racer, vehicleId: effectiveVehicleId };
      seen.add(effectiveRacer.id);
      this.racerTargets.set(effectiveRacer.id, effectiveRacer);
      const existing = this.views.get(effectiveRacer.id);
      if (existing) {
        if (this.viewVehicleIds.get(effectiveRacer.id) !== effectiveRacer.vehicleId) {
          existing.dispose();
          this.views.delete(effectiveRacer.id);
          this.visualStates.delete(effectiveRacer.id);
          this.viewVehicleIds.delete(effectiveRacer.id);
          this.attachedHats.delete(effectiveRacer.id);
        } else if (this.viewColors.get(effectiveRacer.id) !== effectiveRacer.color) {
          existing.setTeamColor(effectiveRacer.color);
          this.viewColors.set(effectiveRacer.id, effectiveRacer.color);
        }
      }
      this.ensureVehicleView(effectiveRacer);
      this.ensureHat(effectiveRacer.id, effectiveRacer.hatId ?? null);
    }
    for (const id of [...this.racerTargets.keys()]) {
      if (seen.has(id)) continue;
      this.removeRacer(id);
    }
  }

  private removeRacer(id: string): void {
    this.racerTargets.delete(id);
    this.visualStates.delete(id);
    this.viewVehicleIds.delete(id);
    this.viewColors.delete(id);
    this.attachedHats.delete(id);
    this.pendingViews.delete(id);
    const view = this.views.get(id);
    if (view) {
      view.dispose();
      this.views.delete(id);
    }
  }

  private ensureVehicleView(racer: RacerRenderState): void {
    if (this.views.has(racer.id) || this.pendingViews.has(racer.id)) return;
    if (!this.meta) return;
    if (!this.assetManager.hasVehicle(racer.vehicleId)) {
      this.pendingViews.add(racer.id);
      void this.assetManager
        .loadVehicle(racer.vehicleId)
        .then(() => {
          this.pendingViews.delete(racer.id);
          const target = this.racerTargets.get(racer.id);
          if (target && !this.disposed) this.createVehicleView(target);
        })
        .catch((error) => {
          this.pendingViews.delete(racer.id);
          console.warn(`[TrackScene] failed to load vehicle "${racer.vehicleId}"`, error);
        });
      return;
    }
    this.createVehicleView(racer);
  }

  private createVehicleView(racer: RacerRenderState): void {
    if (!this.meta || this.disposed || this.views.has(racer.id)) return;
    let view: VehicleView;
    try {
      view = new VehicleView({
        assetManager: this.assetManager,
        vehicleId: racer.vehicleId,
        teamColor: racer.color,
        meta: this.meta,
        quality: this.quality,
        parent: this.scene,
      });
    } catch (error) {
      console.warn(`[TrackScene] failed to create view for vehicle "${racer.vehicleId}"`, error);
      return;
    }
    this.views.set(racer.id, view);
    this.viewVehicleIds.set(racer.id, racer.vehicleId);
    this.viewColors.set(racer.id, racer.color);
    this.visualStates.set(racer.id, {
      s: racer.s,
      d: racer.d,
      h: racer.h,
      v: racer.v,
      vd: racer.vd,
      steer: racer.steer,
      posture: racer.posture,
      boosting: racer.boosting,
      boostPadTimer: racer.boostPadTimer,
      shieldTimer: racer.shieldTimer ?? 0,
      spinTimer: racer.spinTimer ?? 0,
      superSprintTimer: racer.superSprintTimer ?? 0,
      drafting: racer.drafting === true,
      magnetTargetId: racer.magnetTargetId ?? null,
      crosswindTimer: racer.crosswindTimer ?? 0,
      megaTimer: racer.megaTimer ?? 0,
      ghostTimer: racer.ghostTimer ?? 0,
      heldItem: (racer.heldItem ?? null) as VehicleVisualState['heldItem'],
      heldItem2: (racer.heldItem2 ?? null) as VehicleVisualState['heldItem2'],
      empLockTimer: racer.empLockTimer ?? 0,
      transAmTimer: racer.transAmTimer ?? 0,
      ifieldTimer: racer.ifieldTimer ?? 0,
      funnelTimer: racer.funnelTimer ?? 0,
      funnelCharges: racer.funnelCharges ?? 0,
      stealthTimer: racer.stealthTimer ?? 0,
    });
  }

  private ensureHat(racerId: string, hatId: string | null): void {
    const view = this.views.get(racerId);
    if (!view) return;
    if (this.attachedHats.get(racerId) === hatId) return;
    this.attachedHats.set(racerId, hatId);
    if (!hatId) {
      view.attachHat(null);
      return;
    }
    if (this.assetManager.hasProp(hatId)) {
      view.attachHat(this.assetManager.getPropTemplate(hatId).scene);
      return;
    }
    void this.assetManager
      .loadProp(hatId)
      .then((prop) => {
        if (this.disposed) return;
        if (this.attachedHats.get(racerId) !== hatId) return;
        const current = this.views.get(racerId);
        if (current) current.attachHat(prop.scene);
      })
      .catch((error) => {
        console.warn(`[TrackScene] failed to load hat "${hatId}"`, error);
      });
  }

  updateBoxes(boxes: BoxState[]): void {
    this.boxStates.clear();
    for (const box of boxes) this.boxStates.set(box.id, box.active);
  }

  /** Sync authoritative hazards (banana peels / traffic cones) into pooled views. */
  updateWorldItems(items: WorldHazard[], _serverNow?: number): void {
    this.latestWorldItems = items.map((item) => ({ ...item }));
    if (!this.meta) return;
    const seen = new Set<string>();
    for (const item of items) {
      seen.add(item.id);
      const kind = item.kind;
      let view: THREE.Object3D | undefined = this.hazardViews.get(item.id);
      if (!view) {
        const acquired = this.acquireHazardView(kind);
        if (!acquired) continue;
        view = acquired;
        this.hazardViews.set(item.id, view);
      }
      const sample = sampleTrack(this.meta, item.s);
      const lift =
        kind === 'banana_peel'
          ? 0.08
          : kind === 'peloton_bell'
            ? 0.95
            : kind === 'bazooka_rocket' || kind === 'space_mine' || kind === 'gravity_well' || kind === 'decoy_pod'
              ? 0.0
              : 0.01;
      const giantScale =
        this.mutators.includes('giant_hazards') &&
        kind !== 'peloton_bell' &&
        kind !== 'bazooka_rocket'
          ? GIANT_HAZARD_SCALE
          : 1;
      view.scale.set(giantScale, giantScale, giantScale);
      view.position.set(
        sample.pos[0] + sample.right[0] * item.d + sample.up[0] * (item.h + lift),
        sample.pos[1] + sample.right[1] * item.d + sample.up[1] * (item.h + lift),
        sample.pos[2] + sample.right[2] * item.d + sample.up[2] * (item.h + lift),
      );
      if (kind === 'traffic_cone') {
        const yaw = Math.atan2(sample.tangent[0], sample.tangent[2]);
        view.rotation.set(0, yaw, 0);
      } else if (kind === 'bazooka_rocket') {
        const dirSign = item.v < 0 ? -1 : 1;
        const yaw = Math.atan2(sample.tangent[0] * dirSign, sample.tangent[2] * dirSign);
        view.rotation.set(0, yaw, 0);
      } else if (kind === 'peloton_bell' || kind === 'space_mine' || kind === 'gravity_well') {
        view.rotation.y = this.elapsed * (kind === 'gravity_well' ? 3.2 : 2.1);
      } else if (kind === 'decoy_box' || kind === 'decoy_pod') {
        view.rotation.y = this.elapsed * 1.4;
        view.rotation.z = Math.sin(this.elapsed * 9) * 0.08;
      }
    }
    for (const [id, view] of [...this.hazardViews.entries()]) {
      if (seen.has(id)) continue;
      view.removeFromParent();
      this.hazardViews.delete(id);
      const kind = this.latestWorldItemKind.get(id);
      if (kind && view) this.hazardPools[kind].push(view);
      this.latestWorldItemKind.delete(id);
    }
    for (const item of items) {
      const view = this.hazardViews.get(item.id);
      if (view) this.latestWorldItemKind.set(item.id, item.kind);
    }
  }

  private readonly latestWorldItemKind = new Map<string, WorldHazard['kind']>();

  private acquireHazardView(kind: WorldHazard['kind']): THREE.Object3D | null {
    const pooled = this.hazardPools[kind].pop();
    if (pooled) {
      this.scene.add(pooled);
      return pooled;
    }
    const template = this.hazardTemplates[kind];
    if (!template) {
      if (kind === 'peloton_bell') {
        const bell = new THREE.Mesh(
          new THREE.ConeGeometry(0.45, 0.72, 16),
          new THREE.MeshStandardMaterial({
            color: 0xfacc15,
            emissive: 0xf59e0b,
            emissiveIntensity: 1.6,
            metalness: 0.7,
            roughness: 0.2,
          }),
        );
        bell.name = 'Hazard_peloton_bell';
        this.hazardTemplates.peloton_bell = bell;
        const clone = bell.clone(true);
        this.scene.add(clone);
        return clone;
      }
      if (kind === 'bazooka_rocket') {
        const rocket = new THREE.Group();
        rocket.name = 'Hazard_bazooka_rocket';
        const body = new THREE.Mesh(
          new THREE.CylinderGeometry(0.14, 0.17, 1.35, 10),
          new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.65, roughness: 0.25 }),
        );
        body.rotation.x = Math.PI / 2;
        const tip = new THREE.Mesh(
          new THREE.ConeGeometry(0.14, 0.42, 10),
          new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0xdc2626, emissiveIntensity: 0.8 }),
        );
        tip.rotation.x = Math.PI / 2;
        tip.position.z = 0.88;
        const flame = new THREE.Mesh(
          new THREE.ConeGeometry(0.24, 1.6, 10, 1, true),
          new THREE.MeshBasicMaterial({
            color: 0xff8c00,
            transparent: true,
            opacity: 0.88,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
            side: THREE.DoubleSide,
          }),
        );
        flame.rotation.x = -Math.PI / 2;
        flame.position.z = -1.42;
        rocket.add(body, tip, flame);
        this.hazardTemplates.bazooka_rocket = rocket;
        const clone = rocket.clone(true);
        this.scene.add(clone);
        return clone;
      }
      this.ensureHazardTemplate(kind);
      return null;
    }
    const clone = template.clone(true);
    clone.name = `Hazard_${kind}`;
    this.scene.add(clone);
    return clone;
  }

  private ensureHazardTemplate(kind: WorldHazard['kind']): void {
    if (kind === 'peloton_bell' || kind === 'bazooka_rocket') return;
    if (this.hazardTemplates[kind] || this.hazardLoading.has(kind)) return;
    const propId =
      kind === 'banana_peel'
        ? 'item_banana'
        : kind === 'decoy_box'
          ? 'item_decoy_box'
          : kind === 'mud_slick'
            ? 'item_mud_slick'
            : kind === 'spring_pad'
              ? 'item_spring_pad'
              : kind === 'space_mine'
                ? 'prop_space_mine'
                : kind === 'gravity_well'
                  ? 'prop_space_gravity_well'
                  : kind === 'decoy_pod'
                    ? 'prop_space_decoy_pod'
                    : 'item_cone';
    this.hazardLoading.add(kind);
    void this.assetManager
      .loadProp(propId)
      .then((prop) => {
        this.hazardLoading.delete(kind);
        if (this.disposed) return;
        if (!this.hazardTemplates[kind]) {
          this.hazardTemplates[kind] = prop.scene.clone(true);
        }
        // Re-sync any hazards waiting for this template.
        const pending = this.latestWorldItems;
        for (const view of this.hazardViews.values()) view.removeFromParent();
        this.hazardViews.clear();
        this.latestWorldItemKind.clear();
        this.updateWorldItems(pending);
      })
      .catch((error) => {
        this.hazardLoading.delete(kind);
        console.warn(`[TrackScene] hazard prop "${propId}" unavailable`, error);
      });
  }

  private getCloudMaterial(source: THREE.Material): THREE.Material {
    if (this.cloudMaterial) return this.cloudMaterial;
    const standard = source as THREE.MeshStandardMaterial;
    const material = new THREE.MeshBasicMaterial({
      map: standard.map ?? null,
      color: 0xffffff,
      fog: true,
    });
    material.name = 'MAT_CloudUnlit';
    material.needsUpdate = true;
    this.cloudMaterial = material;
    return material;
  }

  /** Re-evaluate every animated decoration instance (bob / drift / drive / wave). */
  private updateDecorAnimation(): void {
    if (this.animatedDecor.length === 0) return;
    const time = this.elapsed;
    for (const entry of this.animatedDecor) {
      for (const item of entry.items) {
        const pose = decorInstancePose(item.instance, time, this.meta);
        this.decorPosition.set(pose.pos[0], pose.pos[1], pose.pos[2]);
        this.decorQuaternion.set(pose.quat[0], pose.quat[1], pose.quat[2], pose.quat[3]);
        this.decorScale.set(item.instance.scale[0], item.instance.scale[1], item.instance.scale[2]);
        this.decorMatrix
          .compose(this.decorPosition, this.decorQuaternion, this.decorScale)
          .multiply(entry.localMatrix);
        const anim = item.instance.anim;
        if (entry.isArm && anim && anim.kind === 'wave') {
          this.decorMatrix.multiply(
            this.decorRotation.makeRotationAxis(this.waveAxis, decorWaveAngle(anim, time)),
          );
        }
        entry.instanced.setMatrixAt(item.index, this.decorMatrix);
      }
      entry.instanced.instanceMatrix.needsUpdate = true;
    }
  }

  private updateMagnetLine(): void {
    if (!this.meta) return;
    let source: RacerRenderState | undefined;
    let target: RacerRenderState | undefined;
    for (const [id, racer] of this.racerTargets) {
      if (racer.magnetTargetId) {
        const t = this.racerTargets.get(racer.magnetTargetId);
        if (t) {
          source = racer;
          target = t;
          void id;
          break;
        }
      }
    }
    if (!source || !target) {
      if (this.magnetLine) this.magnetLine.visible = false;
      return;
    }
    if (!this.magnetLine) {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute(
        'position',
        new THREE.BufferAttribute(new Float32Array(6), 3),
      );
      const material = new THREE.LineBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.85,
      });
      this.magnetLineGeometry = geometry;
      this.magnetLineMaterial = material;
      this.magnetLine = new THREE.Line(geometry, material);
      this.magnetLine.frustumCulled = false;
      this.scene.add(this.magnetLine);
    }
    const a = computeVehicleTransform(this.meta, source);
    const b = computeVehicleTransform(this.meta, target);
    const attr = this.magnetLineGeometry!.getAttribute('position') as THREE.BufferAttribute;
    attr.setXYZ(0, a.position[0], a.position[1] + 1.0, a.position[2]);
    attr.setXYZ(1, b.position[0], b.position[1] + 1.0, b.position[2]);
    attr.needsUpdate = true;
    this.magnetLine.visible = true;
  }

  private updateBoxMatrices(time: number): void {
    if (this.boxInstancedList.length === 0 || !this.meta) return;
    const mystery = this.mutators.includes('mystery_boxes');
    for (const instanced of this.boxInstancedList) {
      const mats = Array.isArray(instanced.material) ? instanced.material : [instanced.material];
      for (const m of mats) {
        const std = m as THREE.MeshStandardMaterial;
        if (std && std.isMeshStandardMaterial && std.emissive) {
          if (!std.userData._origEmissive) {
            std.userData._origEmissive = std.emissive.clone();
          }
          if (mystery) std.emissive.copy(this.mysteryBoxColor);
          else std.emissive.copy(std.userData._origEmissive as THREE.Color);
        }
      }
    }
    for (let index = 0; index < this.boxDefs.length; index++) {
      const def = this.boxDefs[index];
      const active = this.boxStates.get(def.id) ?? true;
      if (!active) {
        this._boxMatrix.makeScale(0.0001, 0.0001, 0.0001);
        for (const instanced of this.boxInstancedList) {
          instanced.setMatrixAt(index, this._boxMatrix);
        }
        continue;
      }
      const sample = sampleTrack(this.meta, def.s);
      const hover = 1.08 + Math.sin(time * 2.2 + index * 1.3) * 0.16;
      this._boxPos.set(
        sample.pos[0] + sample.right[0] * def.d + sample.up[0] * hover,
        sample.pos[1] + sample.right[1] * def.d + sample.up[1] * hover,
        sample.pos[2] + sample.right[2] * def.d + sample.up[2] * hover,
      );
      this._boxQuat.setFromAxisAngle(this._spinAxis, time * 1.8 + index * 0.9);
      const scale = 1.02;
      this._boxScale.set(scale, scale, scale);
      this._boxMatrix.compose(this._boxPos, this._boxQuat, this._boxScale);
      for (const instanced of this.boxInstancedList) {
        instanced.setMatrixAt(index, this._boxMatrix);
      }
    }
    for (const instanced of this.boxInstancedList) {
      instanced.instanceMatrix.needsUpdate = true;
    }
  }

  // -------------------------------------------------------------------------
  // Camera & scene inputs from UI / controls
  // -------------------------------------------------------------------------

  setLocalPlayerId(id: string | null): void {
    this.localPlayerId = id;
  }

  setRole(role: PlayerRole): void {
    this.role = role;
    if (role === 'spectator' && !this.spectatorTargetId) {
      this.cycleSpectatorTarget(0);
    }
  }

  setPhase(phase: RoomPhase): void {
    this.phase = phase;
  }

  /** Toggle and live-update the rotating 3D Lobby Showcase turntable. */
  setLobbyShowcase(opts: ShowcaseOptions): void {
    this.showcaseActive = opts.active;
    this.lobbyShowcase.configure(opts);
  }

  /** Rebuild the Lobby Showcase model after toggling Standard vs Ultra HD assets. */
  refreshLobbyShowcase(): void {
    this.lobbyShowcase.refreshModel();
  }

  setTvMode(enabled: boolean): void {
    this.tvMode = enabled;
    if (enabled) this.showcaseActive = false;
  }

  setTvCameraMode(mode: 'auto' | 'chase' | 'duel' | 'aerial' | 'hero'): void {
    this.tvCameraMode = mode;
    this.tvDirectorTimer = 0;
  }

  setGhostReplay(ghost: GhostReplay | null): void {
    this.ghostReplay = ghost;
    if (!ghost) {
      if (this.ghostMesh) this.ghostMesh.visible = false;
      return;
    }
    if (!this.ghostMesh) {
      const group = new THREE.Group();
      group.name = 'TimeTrialGhost';
      const mat = new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        emissive: 0x0ea5e9,
        emissiveIntensity: 0.9,
        transparent: true,
        opacity: 0.44,
        depthWrite: false,
      });
      const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.28, 0.75, 6, 12), mat);
      body.position.set(0, 1.05, 0);
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 10), mat);
      head.position.set(0, 1.72, 0.08);
      const wheelGeo = new THREE.TorusGeometry(0.32, 0.055, 8, 18);
      const fw = new THREE.Mesh(wheelGeo, mat);
      fw.rotation.y = Math.PI / 2;
      fw.position.set(0, 0.34, 0.56);
      const rw = new THREE.Mesh(wheelGeo, mat);
      rw.rotation.y = Math.PI / 2;
      rw.position.set(0, 0.34, -0.56);
      group.add(body, head, fw, rw);
      group.visible = false;
      this.scene.add(group);
      this.ghostMesh = group;
    }
  }

  setGhostElapsedMs(ms: number): void {
    this.ghostElapsedMs = ms;
  }

  /** Toggle and populate the 3D victory podium on the results screen. */
  setPodiumShowcase(active: boolean, entries: readonly PodiumRacerEntry[] = []): void {
    this.podiumActive = active;
    this.podiumShowcase.configure(active, entries);
  }

  /** Spawn a lightweight floating 3D emoji bubble above a racer's head. */
  showEmoteBubble(playerId: string, icon: string, isCheer = false): void {
    if (this.disposed || typeof document === 'undefined') return;
    const prev = this.emoteBubbles.get(playerId);
    if (prev) {
      prev.sprite.removeFromParent();
      prev.material.dispose();
      prev.texture.dispose();
      this.emoteBubbles.delete(playerId);
    }
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, 128, 128);
    ctx.beginPath();
    ctx.arc(64, 58, 48, 0, Math.PI * 2);
    ctx.fillStyle = isCheer ? 'rgba(250, 204, 21, 0.94)' : 'rgba(255, 255, 255, 0.94)';
    ctx.fill();
    ctx.lineWidth = 6;
    ctx.strokeStyle = isCheer ? '#f97316' : '#38bdf8';
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(52, 102);
    ctx.lineTo(64, 122);
    ctx.lineTo(76, 102);
    ctx.closePath();
    ctx.fillStyle = isCheer ? '#f97316' : '#38bdf8';
    ctx.fill();
    ctx.font = '60px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(icon, 64, 60);

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const material = new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false });
    const sprite = new THREE.Sprite(material);
    sprite.scale.set(1.15, 1.15, 1);
    sprite.renderOrder = 20;
    this.scene.add(sprite);
    this.emoteBubbles.set(playerId, { sprite, material, texture, ttl: 2.3, maxTtl: 2.3 });
  }

  private updateEmoteBubbles(dt: number): void {
    if (this.emoteBubbles.size === 0) return;
    for (const [playerId, bubble] of [...this.emoteBubbles.entries()]) {
      bubble.ttl -= dt;
      if (bubble.ttl <= 0) {
        bubble.sprite.removeFromParent();
        bubble.material.dispose();
        bubble.texture.dispose();
        this.emoteBubbles.delete(playerId);
        continue;
      }
      const view = this.views.get(playerId);
      if (view) {
        const floatY = (1 - bubble.ttl / bubble.maxTtl) * 0.65;
        bubble.sprite.position.set(
          view.root.position.x,
          view.root.position.y + 2.45 + floatY,
          view.root.position.z,
        );
      } else {
        bubble.sprite.visible = false;
      }
      bubble.material.opacity = Math.min(1, bubble.ttl / 0.55);
    }
  }

  private setupComposer(): void {
    try {
      const size = new THREE.Vector2();
      this.renderer.getSize(size);
      const w = Math.max(1, size.x || 1280);
      const h = Math.max(1, size.y || 720);
      const rt = new THREE.WebGLRenderTarget(w, h, {
        type: THREE.HalfFloatType,
        samples: this.isMobile ? 0 : 2,
      });
      const composer = new EffectComposer(this.renderer, rt);
      const renderPass = new RenderPass(this.scene, this.camera);
      const renderScenePass = renderPass.render.bind(renderPass);
      renderPass.render = (renderer, writeBuffer, readBuffer, deltaTime, maskActive) => {
        renderScenePass(renderer, writeBuffer, readBuffer, deltaTime, maskActive);
        this.lastSceneCalls = renderer.info.render.calls;
        this.lastSceneTriangles = renderer.info.render.triangles;
      };
      composer.addPass(renderPass);
      const cfg = resolveSkyPreset(this.skyPreset);
      const bloom = new UnrealBloomPass(
        new THREE.Vector2(w, h),
        cfg.bloomStrength,
        cfg.bloomRadius,
        cfg.bloomThreshold,
      );
      composer.addPass(bloom);
      composer.addPass(new OutputPass());
      this.composer = composer;
      this.bloomPass = bloom;
      this.skyMaterial.uniforms.uLinearOutput.value = 1;
    } catch (error) {
      console.warn('[TrackScene] post-processing composer unavailable, falling back', error);
      this.composer = null;
      this.bloomPass = null;
      this.skyMaterial.uniforms.uLinearOutput.value = 0;
    }
  }

  setFocusRacer(id: string | null): void {
    this.explicitFocusId = id;
    if (id && this.racerTargets.has(id)) this.spectatorTargetId = id;
  }

  getFocusRacerId(): string | null {
    return this.cameraTargetId;
  }

  setLookBack(lookBack: boolean): void {
    this.lookBack = lookBack;
  }

  /** Trigger Hyper Bazooka shoulder recoil + muzzle flash on a specific Gundam. */
  triggerBazookaFire(playerId: string): void {
    const view = this.views.get(playerId);
    view?.triggerBazookaFire();
  }

  private trackToWorld(s: number, d: number, h: number): THREE.Vector3 {
    if (!this.meta) return new THREE.Vector3();
    const samp = sampleTrack(this.meta, s);
    return new THREE.Vector3(
      samp.pos[0] + samp.right[0] * d + samp.up[0] * h,
      samp.pos[1] + samp.right[1] * d + samp.up[1] * h,
      samp.pos[2] + samp.right[2] * d + samp.up[2] * h,
    );
  }

  /** Dramatic incandescent explosion fireball + shockwave ring for Bazooka / Mines / Decoy Pods. */
  spawnExplosion(s: number, d: number, h: number, radius = 4.6, color = 0xff6b00): void {
    if (!this.meta || this.disposed) return;
    const pos = this.trackToWorld(s, d, h + 0.6);
    const core = new THREE.Mesh(
      new THREE.SphereGeometry(0.9, 14, 10),
      new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.96,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    core.position.copy(pos);
    this.combatFxGroup.add(core);
    this.combatFxItems.push({ mesh: core, ttl: 0.58, maxTtl: 0.58, kind: 'explosion', targetRadius: radius * 0.72 });

    const ringGeo = new THREE.TorusGeometry(0.85, 0.14, 8, 24);
    ringGeo.rotateX(Math.PI / 2);
    const ring = new THREE.Mesh(
      ringGeo,
      new THREE.MeshBasicMaterial({
        color: 0xffe066,
        transparent: true,
        opacity: 0.92,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    ring.position.copy(pos);
    this.combatFxGroup.add(ring);
    this.combatFxItems.push({ mesh: ring, ttl: 0.65, maxTtl: 0.65, kind: 'ring', targetRadius: radius * 1.45 });

    // Subtle distance-attenuated camera rumble when explosions rock the track!
    const dist = this.camera.position.distanceTo(pos);
    if (dist < 42) {
      this.addCameraShake(Math.max(0.12, (1 - dist / 42) * 0.44));
    }
  }

  /** Expanding cyan EMP electromagnetic shockwave ring. */
  spawnEmpPulse(s: number, d: number, h: number, radius = 9.0): void {
    if (!this.meta || this.disposed) return;
    const pos = this.trackToWorld(s, d, h + 0.9);
    const ringGeo = new THREE.TorusGeometry(1.0, 0.12, 8, 28);
    ringGeo.rotateX(Math.PI / 2);
    const ring = new THREE.Mesh(
      ringGeo,
      new THREE.MeshBasicMaterial({
        color: 0x22d3ee,
        transparent: true,
        opacity: 0.95,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    ring.position.copy(pos);
    this.combatFxGroup.add(ring);
    this.combatFxItems.push({ mesh: ring, ttl: 0.55, maxTtl: 0.55, kind: 'emp', targetRadius: radius * 1.35 });
  }

  /** Crisp pink/cyan beam bolt joining a funnel drone to its hit target. */
  spawnFunnelBeam(fromS: number, fromD: number, fromH: number, toS: number, toD: number, toH: number): void {
    if (!this.meta || this.disposed) return;
    const p0 = this.trackToWorld(fromS, fromD, fromH);
    const p1 = this.trackToWorld(toS, toD, toH);
    const dir = new THREE.Vector3().subVectors(p1, p0);
    const len = Math.max(0.5, dir.length());
    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.08, 0.12, len, 6),
      new THREE.MeshBasicMaterial({
        color: 0xff4ec4,
        transparent: true,
        opacity: 0.95,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    beam.position.copy(p0).add(p1).multiplyScalar(0.5);
    beam.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    this.combatFxGroup.add(beam);
    this.combatFxItems.push({ mesh: beam, ttl: 0.28, maxTtl: 0.28, kind: 'beam', targetRadius: 1 });
  }

  private clearBattleAmbience(): void {
    for (const item of this.battleBeams) {
      item.mesh.removeFromParent();
      item.mesh.geometry.dispose();
      (item.mesh.material as THREE.Material).dispose();
    }
    this.battleBeams.length = 0;
    for (const s of this.patrolShips) s.mesh.removeFromParent();
    this.patrolShips.length = 0;
    this.battleAmbienceGroup.clear();
    this.battleAmbienceGroup.removeFromParent();
    for (const fx of this.combatFxItems) {
      fx.mesh.removeFromParent();
      const m = fx.mesh as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
      if (m.material && !Array.isArray(m.material)) m.material.dispose();
    }
    this.combatFxItems.length = 0;
  }

  private setupBattleAmbience(): void {
    this.battleAmbienceGroup.name = 'SpaceBattleAmbience';
    this.scene.add(this.battleAmbienceGroup);
    // 4 sleek orbiting patrol shuttles / warships circling the orbital colony ring!
    const hullMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.55, roughness: 0.35 });
    const glowMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
    for (let i = 0; i < 4; i++) {
      const ship = new THREE.Group();
      const body = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.4, 8.5), hullMat);
      const wing = new THREE.Mesh(new THREE.BoxGeometry(7.2, 0.35, 3.2), hullMat);
      const eng = new THREE.Mesh(new THREE.SphereGeometry(0.95, 8, 6), glowMat);
      eng.position.z = -4.6;
      ship.add(body, wing, eng);
      this.battleAmbienceGroup.add(ship);
      this.patrolShips.push({
        mesh: ship,
        radius: 175 + i * 32,
        angle: (i * Math.PI) / 2,
        speed: (i % 2 === 0 ? 1 : -1) * (0.06 + i * 0.014),
        height: 48 + i * 11,
      });
    }
  }

  private updateSpaceCombatFx(dt: number): void {
    for (let i = this.combatFxItems.length - 1; i >= 0; i--) {
      const fx = this.combatFxItems[i]!;
      fx.ttl -= dt;
      if (fx.ttl <= 0) {
        fx.mesh.removeFromParent();
        const m = fx.mesh as THREE.Mesh;
        if (m.geometry) m.geometry.dispose();
        if (m.material && !Array.isArray(m.material)) m.material.dispose();
        this.combatFxItems.splice(i, 1);
        continue;
      }
      const p = 1 - fx.ttl / fx.maxTtl;
      const m = fx.mesh as THREE.Mesh;
      const mat = m.material as THREE.MeshBasicMaterial;
      if (fx.kind === 'explosion') {
        m.scale.setScalar(0.6 + p * fx.targetRadius);
        mat.opacity = (1 - p) * 0.95;
      } else if (fx.kind === 'ring' || fx.kind === 'emp') {
        m.scale.setScalar(0.45 + p * fx.targetRadius);
        mat.opacity = (1 - p) * 0.9;
      } else {
        mat.opacity = 1 - p;
      }
    }

    if (this.trackId !== 'space_colony') return;
    for (const s of this.patrolShips) {
      s.angle += s.speed * dt;
      const x = Math.cos(s.angle) * s.radius;
      const z = Math.sin(s.angle) * s.radius;
      s.mesh.position.set(x, s.height + Math.sin(this.elapsed * 0.8 + s.angle) * 3.5, z);
      const dir = s.speed >= 0 ? 1 : -1;
      s.mesh.rotation.y = -s.angle + (dir > 0 ? 0 : Math.PI);
    }

    // Periodic distant pink & emerald Gundam beam-rifle crossfire lighting up deep space!
    this.battleSpawnTimer -= dt;
    if (this.battleSpawnTimer <= 0) {
      this.battleSpawnTimer = 0.75 + Math.random() * 1.35;
      const ang = Math.random() * Math.PI * 2;
      const rad = 185 + Math.random() * 135;
      const y0 = 38 + Math.random() * 68;
      const p0 = new THREE.Vector3(Math.cos(ang) * rad, y0, Math.sin(ang) * rad);
      const p1 = p0.clone().add(
        new THREE.Vector3(
          (Math.random() - 0.5) * 95,
          (Math.random() - 0.5) * 42,
          (Math.random() - 0.5) * 95,
        ),
      );
      const dir = new THREE.Vector3().subVectors(p1, p0);
      const beam = new THREE.Mesh(
        new THREE.CylinderGeometry(0.18, 0.24, Math.max(8, dir.length()), 6),
        new THREE.MeshBasicMaterial({
          color: Math.random() < 0.55 ? 0xff4ec4 : 0x38ff8c,
          transparent: true,
          opacity: 0.9,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      beam.position.copy(p0).add(p1).multiplyScalar(0.5);
      beam.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
      this.battleAmbienceGroup.add(beam);
      this.battleBeams.push({ mesh: beam, ttl: 0.34, maxTtl: 0.34 });
    }
    for (let i = this.battleBeams.length - 1; i >= 0; i--) {
      const b = this.battleBeams[i]!;
      b.ttl -= dt;
      if (b.ttl <= 0) {
        b.mesh.removeFromParent();
        b.mesh.geometry.dispose();
        (b.mesh.material as THREE.Material).dispose();
        this.battleBeams.splice(i, 1);
      } else {
        (b.mesh.material as THREE.MeshBasicMaterial).opacity = (b.ttl / b.maxTtl) * 0.9;
      }
    }
  }

  /** Trigger a short damped camera impulse (impact, boost kick, landing). */
  addCameraShake(intensity: number): void {
    if (!Number.isFinite(intensity) || intensity <= 0) return;
    this.camShake = Math.min(0.45, Math.max(this.camShake, intensity));
  }

  toggleLookBack(): void {
    this.lookBack = !this.lookBack;
  }

  isLookBack(): boolean {
    return this.lookBack;
  }

  /** Cycle the spectator camera target through the active racers; returns the new id. */
  cycleSpectatorTarget(step = 1): string | null {
    const ids = [...this.racerTargets.keys()];
    if (ids.length === 0) {
      this.spectatorTargetId = null;
      return null;
    }
    // Base the step on the currently displayed camera target when no explicit
    // spectator target has been stored yet (fallback camera shows ids[0]), so the
    // very first click always advances to the next racer instead of re-selecting ids[0].
    const currentId =
      this.spectatorTargetId && ids.includes(this.spectatorTargetId)
        ? this.spectatorTargetId
        : this.cameraTargetId && ids.includes(this.cameraTargetId)
          ? this.cameraTargetId
          : null;
    const currentIndex = currentId ? ids.indexOf(currentId) : -1;
    const nextIndex = (((currentIndex + step) % ids.length) + ids.length) % ids.length;
    this.spectatorTargetId = ids[nextIndex];
    return this.spectatorTargetId;
  }

  // -------------------------------------------------------------------------
  // Quality / resize / loop
  // -------------------------------------------------------------------------

  getQuality(): QualityTier {
    return this.quality;
  }

  setQuality(tier: QualityTier): void {
    this.quality = tier;
    // Cap Retina desktop DPR at 1.5 (High) or 2.0 (Ultra) to keep frame pacing
    // rock-solid with HalfFloat HDR Bloom and shadows.
    const cap = tier === 'low' ? 1.0 : tier === 'medium' ? 1.25 : tier === 'ultra' ? 2.0 : 1.5;
    this.pixelRatioCap = cap;
    this.adaptiveTimer = 0;
    const deviceDpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    this.renderer.setPixelRatio(Math.min(deviceDpr, cap));
    this.assetManager.setHdEnabled(tier === 'ultra');

    // Medium (default on phones), High and Ultra render real directional shadows
    // and full palette details; only Low disables shadows/detail noise.
    const shadowEnabled = tier !== 'low';
    const shadowChanged = this.renderer.shadowMap.enabled !== shadowEnabled;
    this.renderer.shadowMap.enabled = shadowEnabled;
    this.dirLight.castShadow = shadowEnabled;
    const shadowSize = tier === 'ultra' ? 4096 : tier === 'high' ? 2048 : 1024;
    if (this.dirLight.shadow.mapSize.x !== shadowSize) {
      this.dirLight.shadow.mapSize.set(shadowSize, shadowSize);
      this.dirLight.shadow.map?.dispose();
      this.dirLight.shadow.map = null;
    }
    this.assetManager.setPaletteDetailEnabled(tier !== 'low');

    for (const instanced of this.instancedMeshes) {
      instanced.castShadow =
        (tier === 'high' || tier === 'ultra') && !instanced.userData.skipShadow;
    }
    for (const boxInst of this.boxInstancedList) boxInst.castShadow = shadowEnabled;
    this.weatherVfx.setPreset(resolveSkyPreset(this.skyPreset).key, tier !== 'low');
    for (const view of this.views.values()) view.setQuality(tier);

    if (shadowChanged) {
      this.scene.traverse((object) => {
        const mesh = object as THREE.Mesh;
        if (!mesh.isMesh) return;
        const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const material of materials) if (material) material.needsUpdate = true;
      });
    }
    this.resize();
  }

  resize(): void {
    if (this.disposed) return;
    const fallbackWidth = typeof window !== 'undefined' ? window.innerWidth : 1280;
    const fallbackHeight = typeof window !== 'undefined' ? window.innerHeight : 720;
    const width = Math.max(1, this.container.clientWidth || fallbackWidth);
    const height = Math.max(1, this.container.clientHeight || fallbackHeight);
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    if (this.composer) {
      this.composer.setPixelRatio(this.renderer.getPixelRatio());
      this.composer.setSize(width, height);
    }
    if (this.bloomPass) {
      this.bloomPass.resolution.set(width, height);
    }
  }

  start(): void {
    if (this.disposed || this.rafId !== null) return;
    if (typeof requestAnimationFrame === 'undefined') return;
    this.lastFrameTime = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const loop = (): void => {
      if (this.disposed) {
        this.rafId = null;
        return;
      }
      this.renderFrame();
      this.rafId = requestAnimationFrame(loop);
    };
    this.rafId = requestAnimationFrame(loop);
  }

  stop(): void {
    if (this.rafId !== null) {
      if (typeof cancelAnimationFrame !== 'undefined') cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private getFocusState(id: string): VehicleVisualState | null {
    const visual = this.visualStates.get(id);
    if (visual) return visual;
    const target = this.racerTargets.get(id);
    if (!target) return null;
    return {
      s: target.s,
      d: target.d,
      h: target.h,
      v: target.v,
      vd: target.vd,
      steer: target.steer,
      posture: target.posture,
      boosting: target.boosting,
      boostPadTimer: target.boostPadTimer,
      shieldTimer: target.shieldTimer ?? 0,
      spinTimer: target.spinTimer ?? 0,
      superSprintTimer: target.superSprintTimer ?? 0,
      drafting: target.drafting === true,
      magnetTargetId: target.magnetTargetId ?? null,
      crosswindTimer: target.crosswindTimer ?? 0,
    };
  }

  private resolveCameraTargetId(): string | null {
    const ids = [...this.racerTargets.keys()];
    if (ids.length === 0) return null;
    if (this.explicitFocusId && ids.includes(this.explicitFocusId)) return this.explicitFocusId;
    if (this.role === 'spectator') {
      if (this.spectatorTargetId && ids.includes(this.spectatorTargetId)) {
        return this.spectatorTargetId;
      }
      this.spectatorTargetId = ids[0];
      return this.spectatorTargetId;
    }
    if (this.localPlayerId && ids.includes(this.localPlayerId)) return this.localPlayerId;
    return ids[0];
  }

  private updateVehicles(dt: number): void {
    const meta = this.meta;
    if (!meta) return;
    const remoteSmoothing = 1 - Math.exp(-24 * dt);
    const localSteerSmoothing = 1 - Math.exp(-26 * dt);
    for (const [id, view] of this.views) {
      const target = this.racerTargets.get(id);
      if (!target) continue;
      const isLocalRacing =
        id === this.localPlayerId && this.role === 'racer' && this.phase === 'racing';
      let visual = this.visualStates.get(id);
      if (!visual) {
        visual = {
          s: target.s,
          d: target.d,
          h: target.h,
          v: target.v,
          vd: target.vd,
          steer: target.steer,
          posture: target.posture,
          boosting: target.boosting,
          boostPadTimer: target.boostPadTimer,
        };
        this.visualStates.set(id, visual);
      } else if (isLocalRacing) {
        // Local pose already includes continuous sub-tick extrapolation and smooth
        // reconciliation error decay in NetClient — copy directly so there is zero
        // beat-frequency sawtooth, while interpolating steer at 60/120 Hz for silky lean/fork.
        visual.s = target.s;
        visual.d = target.d;
        visual.h = target.h;
        visual.v = target.v;
        visual.vd = target.vd;
        visual.steer = lerp(visual.steer, target.steer, localSteerSmoothing);
        visual.posture = target.posture;
        visual.boosting = target.boosting;
        visual.boostPadTimer = target.boostPadTimer;
        visual.shieldTimer = target.shieldTimer ?? 0;
        visual.spinTimer = target.spinTimer ?? 0;
        visual.superSprintTimer = target.superSprintTimer ?? 0;
        visual.drafting = target.drafting === true;
        visual.magnetTargetId = target.magnetTargetId ?? null;
        visual.crosswindTimer = target.crosswindTimer ?? 0;
        visual.megaTimer = target.megaTimer ?? 0;
        visual.ghostTimer = target.ghostTimer ?? 0;
        visual.heldItem = (target.heldItem ?? null) as VehicleVisualState['heldItem'];
        visual.heldItem2 = (target.heldItem2 ?? null) as VehicleVisualState['heldItem2'];
        visual.empLockTimer = target.empLockTimer ?? 0;
        visual.transAmTimer = target.transAmTimer ?? 0;
        visual.ifieldTimer = target.ifieldTimer ?? 0;
        visual.funnelTimer = target.funnelTimer ?? 0;
        visual.funnelCharges = target.funnelCharges ?? 0;
        visual.stealthTimer = target.stealthTimer ?? 0;
      } else {
        const deltaS = shortestSignedDeltaS(visual.s, target.s, meta.totalLength);
        visual.s = wrapArcLength(visual.s + deltaS * remoteSmoothing, meta.totalLength);
        visual.d = lerp(visual.d, target.d, remoteSmoothing);
        visual.h = lerp(visual.h, target.h, remoteSmoothing);
        visual.v = lerp(visual.v, target.v, remoteSmoothing);
        visual.vd = lerp(visual.vd, target.vd, remoteSmoothing);
        visual.steer = lerp(visual.steer, target.steer, remoteSmoothing);
        visual.posture = target.posture;
        visual.boosting = target.boosting;
        visual.boostPadTimer = target.boostPadTimer;
        visual.shieldTimer = target.shieldTimer ?? 0;
        visual.spinTimer = target.spinTimer ?? 0;
        visual.superSprintTimer = target.superSprintTimer ?? 0;
        visual.drafting = target.drafting === true;
        visual.magnetTargetId = target.magnetTargetId ?? null;
        visual.crosswindTimer = target.crosswindTimer ?? 0;
        visual.megaTimer = target.megaTimer ?? 0;
        visual.ghostTimer = target.ghostTimer ?? 0;
        visual.heldItem = (target.heldItem ?? null) as VehicleVisualState['heldItem'];
        visual.heldItem2 = (target.heldItem2 ?? null) as VehicleVisualState['heldItem2'];
        visual.empLockTimer = target.empLockTimer ?? 0;
        visual.transAmTimer = target.transAmTimer ?? 0;
        visual.ifieldTimer = target.ifieldTimer ?? 0;
        visual.funnelTimer = target.funnelTimer ?? 0;
        visual.funnelCharges = target.funnelCharges ?? 0;
        visual.stealthTimer = target.stealthTimer ?? 0;
      }
      view.update(visual, dt);
    }
  }

  private getShowcaseAnchor(baseH: number): { x: number; y: number; z: number } {
    switch (this.skyPreset) {
      case 'space_orbit':
        // Clear open orbital vista well away from Tunnel 1 and Space Station spire ring.
        return { x: 22, y: baseH + 24.0, z: 110 };
      case 'snow_dusk':
        // Clear alpine vista well away from the chalet roof.
        return { x: 36, y: baseH + 18.0, z: 36 };
      case 'sky_candy':
      case 'toy_workshop':
        // Clear sky vista outside the giant frosting donut canopy & support pillars.
        return { x: 36, y: baseH + 18.0, z: 24 };
      case 'water_sunny':
        // Clear splash vista outside the pink slide tube & canopy pillars.
        return { x: 36, y: baseH + 18.0, z: 36 };
      case 'neon_night':
        return { x: 0, y: baseH + 14.5, z: 20 };
      default:
        return { x: -12, y: baseH + 13.5, z: 12 };
    }
  }

  private updateCamera(dt: number): void {
    const previousTarget = this.lastCameraTargetId;
    const targetId = this.resolveCameraTargetId();
    this.cameraTargetId = targetId;

    const focus = targetId ? this.getFocusState(targetId) : null;
    const meta = this.meta;
    const rig = resolveCameraRig(this.camera.aspect);

    // Boost FOV kick (+12 deg); portrait phones start from a wider base rig.
    const boostActive = Boolean(
      focus &&
        (focus.boosting ||
          (focus.boostPadTimer ?? 0) > 0 ||
          (focus.superSprintTimer ?? 0) > 0),
    );
    const targetFov = resolveCameraFov(this.camera.aspect, boostActive);
    const nextFov = lerp(this.camera.fov, targetFov, 1 - Math.exp(-5 * dt));
    if (Math.abs(nextFov - this.camera.fov) > 0.01) {
      this.camera.fov = nextFov;
      this.camera.updateProjectionMatrix();
    }

    if (this.podiumActive && this.phase === 'results' && this.meta) {
      const st = this.meta.samples[0];
      const baseH = st ? st.pos[1] : 6;
      const { x: px, y: py, z: pz } = this.getShowcaseAnchor(baseH);
      const portrait = this.camera.aspect < 0.85;
      this._podiumAnchor.set(px, py, pz);
      this.podiumAngle += dt * 0.25;
      const sway = Math.sin(this.podiumAngle) * 1.15;
      if (portrait) {
        this._podiumCamPos.set(px + sway * 0.6, py + 2.4, pz + 11.4);
        this._podiumLook.set(px, py + 0.1, pz);
      } else {
        this._podiumCamPos.set(px + sway, py + 2.5, pz + 8.8);
        this._podiumLook.set(px, py - 0.15, pz);
      }
      this.camera.position.lerp(this._podiumCamPos, 1 - Math.exp(-5.5 * dt));
      this.camera.up.set(0, 1, 0);
      this.camera.lookAt(this._podiumLook);
      this.dirLight.position.copy(this._podiumAnchor).add(this.sunOffset);
      this.dirLight.target.position.copy(this._podiumAnchor);
      this.dirLight.target.updateMatrixWorld();
      this.lastCameraTargetId = null;
    } else if (focus && meta) {
      const transform = computeVehicleTransform(meta, focus);
      this._pos.set(transform.position[0], transform.position[1], transform.position[2]);
      this._fwd.set(
        transform.basis.forward[0],
        transform.basis.forward[1],
        transform.basis.forward[2],
      );
      this._up.set(transform.basis.up[0], transform.basis.up[1], transform.basis.up[2]);

      if (this.tvMode && this.phase === 'racing') {
        if (this.tvCameraMode === 'auto') {
          this.tvDirectorTimer += dt;
          if (this.tvDirectorTimer >= 7) {
            this.tvDirectorTimer = 0;
            this.tvDirectorIndex = (this.tvDirectorIndex + 1) % 4;
          }
        }
        const modes = ['chase', 'duel', 'aerial', 'hero'] as const;
        const activeCam = this.tvCameraMode === 'auto' ? modes[this.tvDirectorIndex]! : this.tvCameraMode;
        this._tvSide.crossVectors(this._up, this._fwd).normalize();
        if (activeCam === 'duel') {
          this._desired
            .copy(this._pos)
            .addScaledVector(this._fwd, -2.5)
            .addScaledVector(this._tvSide, 5.2)
            .addScaledVector(this._up, 2.2);
          this._lookTarget.copy(this._pos).addScaledVector(this._up, 1.1);
        } else if (activeCam === 'aerial') {
          this._desired
            .copy(this._pos)
            .addScaledVector(this._fwd, -10.5)
            .addScaledVector(this._up, 12.5);
          this._lookTarget
            .copy(this._pos)
            .addScaledVector(this._fwd, 4.0)
            .addScaledVector(this._up, 0.5);
        } else if (activeCam === 'hero') {
          this._desired
            .copy(this._pos)
            .addScaledVector(this._fwd, 6.2)
            .addScaledVector(this._tvSide, 2.2)
            .addScaledVector(this._up, 1.9);
          this._lookTarget.copy(this._pos).addScaledVector(this._up, 1.15);
        } else {
          this._desired
            .copy(this._pos)
            .addScaledVector(this._fwd, -rig.chaseBack)
            .addScaledVector(this._up, rig.chaseUp);
          this._lookTarget
            .copy(this._pos)
            .addScaledVector(this._fwd, rig.lookAhead)
            .addScaledVector(this._up, rig.lookUp);
        }
      } else if (this.lookBack) {
        this._desired
          .copy(this._pos)
          .addScaledVector(this._fwd, rig.lookBackAhead)
          .addScaledVector(this._up, rig.lookBackUp);
        this._lookTarget
          .copy(this._pos)
          .addScaledVector(this._fwd, rig.lookBackTargetBack)
          .addScaledVector(this._up, rig.lookBackTargetUp);
        if (previousTarget !== targetId) {
          this._cameraSmooth.copy(this._desired);
          this._lookSmooth.copy(this._lookTarget);
        } else {
          const follow = 1 - Math.exp(-16 * dt);
          this._cameraSmooth.lerp(this._desired, follow);
          this._lookSmooth.lerp(this._lookTarget, follow);
        }
        this.camera.position.copy(this._cameraSmooth);
        this.camera.up.set(0, 1, 0).lerp(this._up, 0.35).normalize();
        this.camera.lookAt(this._lookSmooth);
      } else {
        // Track-relative arcade chase rig:
        //  - zero longitudinal rubber-band lag (boost expresses via crisp controlled pullback + FOV)
        //  - lateral offset lags lightly so the bike darts visibly across the lane on turn-in
        //  - forward direction smooths around tight hairpins with subtle steer look-ahead & roll
        const sample = sampleTrack(meta, focus.s);
        this._camRight.set(sample.right[0], sample.right[1], sample.right[2]);
        const isAirborne = focus.h > 0.12;
        const isSpinning = (focus.spinTimer ?? 0) > 0;
        if (previousTarget !== targetId) {
          this._camFwdSmooth.copy(this._fwd);
          this._camUpSmooth.set(0, 1, 0).lerp(this._up, 0.35).normalize();
          this.camLateral = focus.d;
          this.camHeight = focus.h;
          this.camBoostOffset = boostActive ? 0.52 : 0;
          this.camRoll = 0;
          this.camLookBias = 0;
          this.camLandingDip = 0;
          this.camLandingVel = 0;
          this.camShake = 0;
          this.prevFocusAirborne = isAirborne;
          this.prevFocusBoost = boostActive;
          this.prevFocusSpinning = isSpinning;
        } else {
          if (this.prevFocusAirborne && !isAirborne) {
            this.camLandingVel = -1.65;
            this.addCameraShake(0.08);
          }
          if (!this.prevFocusBoost && boostActive) {
            this.addCameraShake(0.09);
          }
          if (!this.prevFocusSpinning && isSpinning) {
            this.addCameraShake(0.28);
          }
          this.prevFocusAirborne = isAirborne;
          this.prevFocusBoost = boostActive;
          this.prevFocusSpinning = isSpinning;

          this._camFwdSmooth.lerp(this._fwd, 1 - Math.exp(-10 * dt)).normalize();
          this.camLateral = lerp(this.camLateral, focus.d, 1 - Math.exp(-9 * dt));
          this.camHeight = lerp(this.camHeight, focus.h, 1 - Math.exp(-10 * dt));
          this.camBoostOffset = lerp(
            this.camBoostOffset,
            boostActive ? 0.52 : 0,
            1 - Math.exp(-6 * dt),
          );
          const speedFactor = clamp(focus.v / 16, 0, 1.15);
          const targetRoll = focus.steer * speedFactor * 0.032;
          this.camRoll = lerp(this.camRoll, targetRoll, 1 - Math.exp(-7 * dt));
          this.camLookBias = lerp(
            this.camLookBias,
            focus.steer * 0.36,
            1 - Math.exp(-6.5 * dt),
          );
          // Critically-damped vertical spring for jump landing compression.
          const springForce = -110 * this.camLandingDip - 16 * this.camLandingVel;
          this.camLandingVel += springForce * dt;
          this.camLandingDip += this.camLandingVel * dt;
          this.camShake = Math.max(0, this.camShake - dt * 1.2);
          this._camUpSmooth
            .set(0, 1, 0)
            .lerp(this._up, 0.35)
            .addScaledVector(this._camRight, this.camRoll)
            .normalize();
        }

        const anchorX = sample.pos[0] + sample.right[0] * this.camLateral + sample.up[0] * this.camHeight;
        const anchorY = sample.pos[1] + sample.right[1] * this.camLateral + sample.up[1] * this.camHeight;
        const anchorZ = sample.pos[2] + sample.right[2] * this.camLateral + sample.up[2] * this.camHeight;
        const backDist = rig.chaseBack + this.camBoostOffset;
        const upDist = rig.chaseUp + this.camLandingDip;

        const boostHum = boostActive ? Math.sin(this.elapsed * 32) * 0.005 : 0;
        const shakeAmt = this.camShake * 0.4;
        const shakeX = shakeAmt > 0.001 ? Math.sin(this.elapsed * 67.3) * shakeAmt : 0;
        const shakeY =
          (shakeAmt > 0.001 ? Math.cos(this.elapsed * 83.7) * shakeAmt * 0.65 : 0) + boostHum;

        this._desired.set(
          anchorX - this._camFwdSmooth.x * backDist + this._up.x * upDist + this._camRight.x * shakeX,
          anchorY - this._camFwdSmooth.y * backDist + this._up.y * upDist + shakeY,
          anchorZ - this._camFwdSmooth.z * backDist + this._up.z * upDist + this._camRight.z * shakeX,
        );
        // Anchor lookTarget to the smoothed track-relative anchor (not raw focus.d)
        // so lateral snaps never whip-pan the camera head.
        this._lookTarget.set(
          anchorX + this._camFwdSmooth.x * rig.lookAhead + this._camRight.x * this.camLookBias + this._up.x * rig.lookUp,
          anchorY + this._camFwdSmooth.y * rig.lookAhead + this._camRight.y * this.camLookBias + this._up.y * rig.lookUp,
          anchorZ + this._camFwdSmooth.z * rig.lookAhead + this._camRight.z * this.camLookBias + this._up.z * rig.lookUp,
        );
        this._cameraSmooth.copy(this._desired);
        this._lookSmooth.copy(this._lookTarget);
        this.camera.position.copy(this._cameraSmooth);
        this.camera.up.copy(this._camUpSmooth);
        this.camera.lookAt(this._lookSmooth);
      }

      if (this.tvMode && this.phase === 'racing') {
        if (previousTarget !== targetId) {
          this._cameraSmooth.copy(this._desired);
          this._lookSmooth.copy(this._lookTarget);
        } else {
          const follow = 1 - Math.exp(-8 * dt);
          this._cameraSmooth.lerp(this._desired, follow);
          this._lookSmooth.lerp(this._lookTarget, follow);
        }
        this.camera.position.copy(this._cameraSmooth);
        this.camera.up.set(0, 1, 0).lerp(this._up, 0.35).normalize();
        this.camera.lookAt(this._lookSmooth);
      }
      this.lastCameraTargetId = targetId;

      if (this.quality !== 'low') {
        // Keep the soft shadow frustum centred around the focus racer.
        this.dirLight.position
          .copy(this._pos)
          .add(this.sunOffset);
        this.dirLight.target.position.copy(this._pos);
        this.dirLight.target.updateMatrixWorld();
        this.fillLight.position.set(this._pos.x + 40, this._pos.y + 30, this._pos.z - 50);
        this.fillLight.target.position.copy(this._pos);
        this.fillLight.target.updateMatrixWorld();
      }
    } else if (this.showcaseActive && this.phase === 'lobby' && this.meta) {
      // Hero 3D rotating showcase turntable floating cleanly above scenic track vista!
      const st = this.meta.samples[0];
      const baseH = st ? st.pos[1] : 6;
      const portrait = this.camera.aspect < 0.85;
      const { x: sx, y: sy, z: sz } = this.getShowcaseAnchor(baseH);
      this._showcaseAnchor.set(sx, sy, sz);
      if (this.skyPreset === 'space_orbit') {
        if (portrait) {
          this._showcaseCamPos.set(sx + 2.8, sy + 1.35, sz + 5.1);
          this._showcaseLook.set(sx, sy + 0.85, sz);
        } else {
          // Shift look target to camera-right so Gundam sits heroically in open left viewport
          this._showcaseCamPos.set(sx + 3.4, sy + 1.28, sz + 4.35);
          this._showcaseLook.set(sx + 0.52, sy + 0.94, sz - 0.62);
        }
      } else if (portrait) {
        this._showcaseCamPos.set(sx, sy + 1.05, sz + 4.4);
        this._showcaseLook.set(sx, sy + 0.45, sz);
      } else {
        // Frame rider sharply in the open left viewport clear of the right-hand card!
        this._showcaseCamPos.set(sx + 0.85, sy + 0.95, sz + 3.55);
        this._showcaseLook.set(sx + 0.82, sy + 0.68, sz);
      }
      this.camera.position.lerp(this._showcaseCamPos, 1 - Math.exp(-6 * dt));
      this.camera.up.set(0, 1, 0);
      this.camera.lookAt(this._showcaseLook);
      this.dirLight.position.copy(this._showcaseAnchor).add(this.sunOffset);
      this.dirLight.target.position.copy(this._showcaseAnchor);
      this.dirLight.target.updateMatrixWorld();
      this.lastCameraTargetId = null;
    } else {
      // Sunny lobby/overview: gentle orbit around the centre of the track.
      this.dirLight.position.copy(this.sunOffset);
      this.dirLight.target.position.set(0, 0, 0);
      this.dirLight.target.updateMatrixWorld();
      this.fillLight.position.set(40, 30, -50);
      this.fillLight.target.position.set(0, 0, 0);
      this.fillLight.target.updateMatrixWorld();
      this.overviewAngle += dt * 0.16;
      this._overviewPos.set(
        Math.cos(this.overviewAngle) * rig.overviewRadius,
        rig.overviewHeight,
        Math.sin(this.overviewAngle) * rig.overviewRadius,
      );
      this._cameraSmooth.lerp(this._overviewPos, 1 - Math.exp(-2.5 * dt));
      this.camera.position.copy(this._cameraSmooth);
      this.camera.up.set(0, 1, 0);
      this.camera.lookAt(0, 0, 0);
      this.lastCameraTargetId = null;
    }

    // Keep the sky domes centred on the camera so clouds & gradient never parallax.
    this.sky.position.copy(this.camera.position);
    this.equirectSky.position.copy(this.camera.position);
    this.equirectSkyMaterial.uniforms.uTime.value = this.elapsed;
  }

  /** Advance one frame: animation, camera, render and debug telemetry. */
  renderFrame(dtOverride?: number, allowAdaptive = false): void {
    if (this.disposed) return;
    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    let dt: number;
    if (typeof dtOverride === 'number' && Number.isFinite(dtOverride) && dtOverride > 0) {
      dt = Math.min(Math.max(dtOverride, 0.0001), 0.1);
      this.lastFrameTime = nowMs;
    } else {
      const elapsedSeconds = this.lastFrameTime > 0 ? (nowMs - this.lastFrameTime) / 1000 : 1 / 60;
      this.lastFrameTime = nowMs;
      dt = Math.min(Math.max(elapsedSeconds, 0.0001), 0.05);
    }
    const instantFps = 1 / dt;
    this.fpsSmooth =
      this.fpsSmooth <= 0 ? instantFps : lerp(this.fpsSmooth, instantFps, 0.1);
    this.elapsed += dt;

    this.assetManager.scrollBoostPads(dt, 1.25);
    this.assetManager.setPaletteTime(this.elapsed);
    this.foliageUniforms.timeUniform.value = this.elapsed;
    for (const oceanMat of this.oceanMaterials) {
      oceanMat.uniforms.uTime.value = this.elapsed;
    }
    this.updateVehicles(dt);
    this.updateMagnetLine();
    this.updateBoxMatrices(this.elapsed);
    this.updateDynamicObstacleVisuals();
    this.updateCrownVisual();
    this.updateDecorAnimation();
    this.updateCamera(dt);
    if (this.showcaseActive && this.phase === 'lobby') {
      this.lobbyShowcase.update(dt, this._showcaseAnchor, this._showcaseLook);
    } else {
      this.lobbyShowcase.group.visible = false;
    }
    if (this.podiumActive && this.phase === 'results') {
      this.podiumShowcase.update(dt, this._podiumAnchor);
    } else {
      this.podiumShowcase.group.visible = false;
    }
    if (this.ghostMesh) {
      if (this.ghostReplay && this.meta && this.phase === 'racing') {
        const gf = interpolateGhostFrame(this.ghostReplay.frames, this.ghostElapsedMs, this.meta.totalLength);
        if (gf) {
          const gt = computeVehicleTransform(this.meta, {
            s: gf.s,
            d: gf.d,
            h: gf.h,
            v: 12,
            vd: 0,
            steer: gf.steer,
          });
          this.ghostMesh.position.set(gt.position[0], gt.position[1], gt.position[2]);
          this.ghostMesh.quaternion.set(
            gt.quaternion[0],
            gt.quaternion[1],
            gt.quaternion[2],
            gt.quaternion[3],
          );
          this.ghostMesh.visible = true;
        }
      } else {
        this.ghostMesh.visible = false;
      }
    }
    this.updateEmoteBubbles(dt);
    this.updateSpaceCombatFx(dt);
    this.weatherVfx.update(dt, this.camera.position);

    // Phones keep full effects and adapt render resolution instead of dropping
    // shadow/material quality when the frame rate dips.
    if (this.adaptiveEnabled && (allowAdaptive || typeof dtOverride !== 'number')) {
      this.adaptiveTimer += dt;
      if (this.adaptiveTimer >= 2) {
        this.adaptiveTimer = 0;
        const current = this.renderer.getPixelRatio();
        const next = nextPixelRatio({ current, fps: this.fpsSmooth, cap: this.pixelRatioCap });
        if (Math.abs(next - current) > 0.01) {
          this.renderer.setPixelRatio(next);
          this.resize();
        }
      }
    }

    const useComposer = Boolean(this.composer) && this.quality !== 'low';
    this.skyMaterial.uniforms.uLinearOutput.value = useComposer ? 1 : 0;
    if (useComposer && this.composer) {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
      this.lastSceneCalls = this.renderer.info.render.calls;
      this.lastSceneTriangles = this.renderer.info.render.triangles;
    }

    if (typeof window !== 'undefined') {
      window.__RACE_DEBUG__ = {
        drawCalls: this.lastSceneCalls,
        triangles: this.lastSceneTriangles,
        fps: Math.round(this.fpsSmooth * 10) / 10,
        quality: this.quality,
        phase: this.phase,
        role: this.role,
        racersCount: this.views.size,
        trackId: this.trackId ?? '',
        skyPreset: this.skyPreset,
        cameraTargetId: this.cameraTargetId,
      };
    }
  }

  // -------------------------------------------------------------------------
  // Disposal
  // -------------------------------------------------------------------------

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.loadGeneration += 1;
    this.stop();
    if (typeof window !== 'undefined') {
      window.removeEventListener('resize', this.onResizeBound);
      window.removeEventListener('orientationchange', this.onOrientationBound);
      delete window.__RACE_DEBUG__;
    }
    this.visualViewport?.removeEventListener('resize', this.onResizeBound);
    this.visualViewport = null;
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    this.cloudMaterial?.dispose();
    this.cloudMaterial = null;
    for (const view of this.views.values()) view.dispose();
    this.views.clear();
    this.visualStates.clear();
    this.racerTargets.clear();
    this.viewVehicleIds.clear();
    this.viewColors.clear();
    this.attachedHats.clear();
    this.pendingViews.clear();
    if (this.magnetLine) this.magnetLine.removeFromParent();
    this.magnetLineGeometry?.dispose();
    this.magnetLineMaterial?.dispose();
    this.magnetLine = null;
    this.magnetLineGeometry = null;
    this.magnetLineMaterial = null;
    this.clearTrack();
    this.sky.removeFromParent();
    this.equirectSky.removeFromParent();
    this.skyGeometry.dispose();
    this.skyMaterial.dispose();
    this.equirectSkyMaterial.dispose();
    this.hemiLight.removeFromParent();
    this.dirLight.removeFromParent();
    this.dirLight.target.removeFromParent();
    this.fillLight.removeFromParent();
    this.fillLight.target.removeFromParent();
    this.weatherVfx.dispose();
    this.lobbyShowcase.dispose();
    this.podiumShowcase.dispose();
    for (const bubble of this.emoteBubbles.values()) {
      bubble.sprite.removeFromParent();
      bubble.material.dispose();
      bubble.texture.dispose();
    }
    this.emoteBubbles.clear();
    this.composer?.dispose();
    this.composer = null;
    this.bloomPass = null;
    this.hdrLoadGen += 1;
    this.skyTexLoadGen += 1;
    this.scene.background = null;
    this.scene.environment = null;
    this.envTarget?.dispose();
    this.envTarget = null;
    for (const tex of this.hdrCache.values()) tex.dispose();
    this.hdrCache.clear();
    for (const tex of this.skyTexCache.values()) tex.dispose();
    this.skyTexCache.clear();
    this.pmremGenerator?.dispose();
    this.pmremGenerator = null;
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
