/**
 * Three.js scene, renderer, track mounting, instanced props/item boxes,
 * vehicles, chase camera, quality tiers and debug telemetry for Cycle Racing.
 *
 * Zero external CDN dependencies; all assets are local (see AssetManager).
 */

import * as THREE from 'three';

import {
  clamp,
  computeVehicleTransform,
  lerp,
  sampleTrack,
  shortestSignedDeltaS,
  wrapArcLength,
  type BoxState,
  type PlayerRole,
  type Posture,
  type RoomPhase,
  type TrackInstance,
  type TrackMeta,
  type WorldHazard,
} from '@cycle-racing/shared';

import { AssetManager } from './AssetManager';
import { resolveCameraFov, resolveCameraRig } from './cameraRig';
import {
  WAVE_AXIS,
  decorInstancePose,
  decorWaveAngle,
  isAnimatedInstance,
} from './decorAnimation';
import { resolveSkyPreset } from './skyPresets';
import { VehicleView, type VehicleVisualState } from './VehicleView';

export type QualityTier = 'high' | 'medium' | 'low';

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
  pendingItem?: string | null;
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

/** Auto-select quality tier from UA + CPU core count (PC -> high, phones medium/low). */
export function autoDetectQuality(): QualityTier {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const mobile = isMobileUserAgent(ua);
  const cores =
    typeof navigator !== 'undefined' && typeof navigator.hardwareConcurrency === 'number'
      ? navigator.hardwareConcurrency
      : 4;
  if (!mobile) return 'high';
  return cores >= 6 ? 'medium' : 'low';
}

const SKY_VERTEX_SHADER = /* glsl */ `
varying vec3 vWorldPosition;
void main() {
  vec4 worldPosition = modelMatrix * vec4(position, 1.0);
  vWorldPosition = worldPosition.xyz;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const SKY_FRAGMENT_SHADER = /* glsl */ `
uniform vec3 topColor;
uniform vec3 bottomColor;
uniform float offset;
uniform float exponent;
varying vec3 vWorldPosition;
void main() {
  float h = normalize(vWorldPosition + vec3(0.0, offset, 0.0)).y;
  float blend = pow(max(h, 0.0), exponent);
  gl_FragColor = vec4(mix(bottomColor, topColor, blend), 1.0);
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
  private boxInstanced: THREE.InstancedMesh | null = null;
  private boxGeometry: THREE.BufferGeometry | null = null;
  private boxMaterial: THREE.Material | THREE.Material[] | null = null;

  private latestWorldItems: WorldHazard[] = [];
  private readonly hazardViews = new Map<string, THREE.Object3D>();
  private readonly hazardPools: Record<'banana_peel' | 'traffic_cone', THREE.Object3D[]> = {
    banana_peel: [],
    traffic_cone: [],
  };
  private readonly hazardTemplates: Partial<Record<'banana_peel' | 'traffic_cone', THREE.Object3D>> = {};
  private readonly hazardLoading = new Set<'banana_peel' | 'traffic_cone'>();
  private magnetLine: THREE.Line | null = null;
  private magnetLineGeometry: THREE.BufferGeometry | null = null;
  private magnetLineMaterial: THREE.LineBasicMaterial | null = null;

  private readonly sky: THREE.Mesh;
  private readonly skyGeometry: THREE.SphereGeometry;
  private readonly skyMaterial: THREE.ShaderMaterial;
  private readonly hemiLight: THREE.HemisphereLight;
  private readonly dirLight: THREE.DirectionalLight;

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
    this.renderer.shadowMap.enabled = this.quality === 'high';
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.setClearColor(0x8fc7f0, 1);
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

    // Sky gradient dome (sunny day palette, BackSide ShaderMaterial).
    this.skyGeometry = new THREE.SphereGeometry(900, 24, 12);
    this.skyMaterial = new THREE.ShaderMaterial({
      uniforms: {
        topColor: { value: new THREE.Color(0x3f8fe0) },
        bottomColor: { value: new THREE.Color(0xdaf0ff) },
        offset: { value: 30 },
        exponent: { value: 0.65 },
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

    this.hemiLight = new THREE.HemisphereLight(0xdff3ff, 0x4d6b3c, 1.05);
    this.scene.add(this.hemiLight);

    this.dirLight = new THREE.DirectionalLight(0xfff3d6, 2.4);
    this.dirLight.position.set(40, 90, 30);
    this.dirLight.castShadow = this.quality === 'high';
    this.dirLight.shadow.mapSize.set(1024, 1024);
    this.dirLight.shadow.camera.left = -28;
    this.dirLight.shadow.camera.right = 28;
    this.dirLight.shadow.camera.top = 28;
    this.dirLight.shadow.camera.bottom = -28;
    this.dirLight.shadow.camera.near = 1;
    this.dirLight.shadow.camera.far = 240;
    this.dirLight.shadow.camera.updateProjectionMatrix();
    this.dirLight.shadow.bias = -0.0006;
    this.dirLight.shadow.normalBias = 0.02;
    this.scene.add(this.dirLight);
    this.scene.add(this.dirLight.target);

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
    const night = config.key === 'neon_night';
    this.skyPreset = config.key;
    const fogChanged = night ? !this.scene.fog : Boolean(this.scene.fog);
    this.skyMaterial.uniforms.topColor.value.setHex(config.skyTop);
    this.skyMaterial.uniforms.bottomColor.value.setHex(config.skyBottom);
    this.skyMaterial.uniforms.offset.value = config.skyOffset;
    this.skyMaterial.uniforms.exponent.value = config.skyExponent;
    this.renderer.setClearColor(config.clearColor, 1);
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
    if (fogChanged) {
      this.scene.traverse((object) => {
        const mesh = object as THREE.Mesh;
        if (!mesh.isMesh) return;
        const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const material of materials) if (material) material.needsUpdate = true;
      });
    }
  }

  getMeta(): TrackMeta | null {
    return this.meta;
  }

  async loadTrack(trackId: string): Promise<void> {
    if (this.disposed) return;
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
    this.meta = asset.meta;
    this.applySkyPreset(asset.meta.skyPreset);
    this.lastCameraTargetId = null;

    // Mount static track visual scene (materials/geometries owned by AssetManager).
    const root = asset.scene.clone(true);
    root.name = `Track_${trackId}`;
    root.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.receiveShadow = true;
      mesh.castShadow = false;
    });
    this.trackRoot = root;
    this.scene.add(root);

    // Instanced decoration props: ONE InstancedMesh per (prop_id, mesh).
    const instancesByProp = asset.meta.instances ?? {};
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
        const material =
          propId === 'cloud' && !Array.isArray(mesh.material)
            ? this.getCloudMaterial(mesh.material)
            : mesh.material;
        const instanced = new THREE.InstancedMesh(mesh.geometry, material, instances.length);
        instanced.name = `Instanced_${propId}_${mesh.name || meshIndex}`;
        instanced.frustumCulled = false;
        instanced.castShadow = this.quality === 'high';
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
    for (const trigger of asset.meta.triggers) {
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
        await this.assetManager.loadProp('item_box');
        if (this.disposed || generation !== this.loadGeneration) return;
        const boxAsset = this.assetManager.getPropTemplate('item_box');
        boxAsset.scene.updateMatrixWorld(true);
        const boxMeshes: THREE.Mesh[] = [];
        boxAsset.scene.traverse((object) => {
          const mesh = object as THREE.Mesh;
          if (mesh.isMesh) boxMeshes.push(mesh);
        });
        const boxMesh: THREE.Mesh | null = boxMeshes[0] ?? null;
        if (boxMesh) {
          const instanced = new THREE.InstancedMesh(
            boxMesh.geometry,
            boxMesh.material,
            this.boxDefs.length,
          );
          instanced.name = 'ItemBoxes';
          instanced.frustumCulled = false;
          instanced.castShadow = this.quality === 'high';
          instanced.receiveShadow = true;
          this.boxInstanced = instanced;
          this.boxGeometry = boxMesh.geometry;
          this.boxMaterial = boxMesh.material;
          this.scene.add(instanced);
          this.updateBoxMatrices(this.elapsed);
        }
      } catch (error) {
        console.warn('[TrackScene] item_box prop unavailable', error);
      }
    }

    if (this.disposed || generation !== this.loadGeneration) return;
    this.resize();
  }

  private clearTrack(): void {
    if (this.trackRoot) {
      this.trackRoot.removeFromParent();
      this.trackRoot = null;
    }
    for (const instanced of this.instancedMeshes) {
      instanced.removeFromParent();
      instanced.dispose();
    }
    this.instancedMeshes.length = 0;
    this.animatedDecor.length = 0;
    if (this.boxInstanced) {
      this.boxInstanced.removeFromParent();
      this.boxInstanced.dispose();
      this.boxInstanced = null;
    }
    this.boxGeometry = null;
    this.boxMaterial = null;
    this.boxDefs = [];
    this.boxStates.clear();
    for (const view of this.hazardViews.values()) view.removeFromParent();
    this.hazardViews.clear();
    for (const kind of ['banana_peel', 'traffic_cone'] as const) {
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
      seen.add(racer.id);
      this.racerTargets.set(racer.id, racer);
      const existing = this.views.get(racer.id);
      if (existing) {
        if (this.viewVehicleIds.get(racer.id) !== racer.vehicleId) {
          existing.dispose();
          this.views.delete(racer.id);
          this.visualStates.delete(racer.id);
          this.viewVehicleIds.delete(racer.id);
          this.attachedHats.delete(racer.id);
        } else if (this.viewColors.get(racer.id) !== racer.color) {
          existing.setTeamColor(racer.color);
          this.viewColors.set(racer.id, racer.color);
        }
      }
      this.ensureVehicleView(racer);
      this.ensureHat(racer.id, racer.hatId ?? null);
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
      const lift = kind === 'banana_peel' ? 0.08 : 0.01;
      view.position.set(
        sample.pos[0] + sample.right[0] * item.d + sample.up[0] * (item.h + lift),
        sample.pos[1] + sample.right[1] * item.d + sample.up[1] * (item.h + lift),
        sample.pos[2] + sample.right[2] * item.d + sample.up[2] * (item.h + lift),
      );
      if (kind === 'traffic_cone') {
        const yaw = Math.atan2(sample.tangent[0], sample.tangent[2]);
        view.rotation.set(0, yaw, 0);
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

  private readonly latestWorldItemKind = new Map<string, 'banana_peel' | 'traffic_cone'>();

  private acquireHazardView(kind: 'banana_peel' | 'traffic_cone'): THREE.Object3D | null {
    const pooled = this.hazardPools[kind].pop();
    if (pooled) {
      this.scene.add(pooled);
      return pooled;
    }
    const template = this.hazardTemplates[kind];
    if (!template) {
      this.ensureHazardTemplate(kind);
      return null;
    }
    const clone = template.clone(true);
    clone.name = `Hazard_${kind}`;
    this.scene.add(clone);
    return clone;
  }

  private ensureHazardTemplate(kind: 'banana_peel' | 'traffic_cone'): void {
    if (this.hazardTemplates[kind] || this.hazardLoading.has(kind)) return;
    const propId = kind === 'banana_peel' ? 'item_banana' : 'item_cone';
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
    if (!this.boxInstanced || !this.meta) return;
    const instanced = this.boxInstanced;
    for (let index = 0; index < this.boxDefs.length; index++) {
      const def = this.boxDefs[index];
      const active = this.boxStates.get(def.id) ?? true;
      if (!active) {
        this._boxMatrix.makeScale(0.0001, 0.0001, 0.0001);
        instanced.setMatrixAt(index, this._boxMatrix);
        continue;
      }
      const sample = sampleTrack(this.meta, def.s);
      const hover = 1.05 + Math.sin(time * 2.2 + index * 1.3) * 0.14;
      this._boxPos.set(
        sample.pos[0] + sample.right[0] * def.d + sample.up[0] * hover,
        sample.pos[1] + sample.right[1] * def.d + sample.up[1] * hover,
        sample.pos[2] + sample.right[2] * def.d + sample.up[2] * hover,
      );
      this._boxQuat.setFromAxisAngle(this._spinAxis, time * 1.8 + index * 0.9);
      const scale = 0.9;
      this._boxScale.set(scale, scale, scale);
      this._boxMatrix.compose(this._boxPos, this._boxQuat, this._boxScale);
      instanced.setMatrixAt(index, this._boxMatrix);
    }
    instanced.instanceMatrix.needsUpdate = true;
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
    const mobileCap = this.isMobile ? 1.5 : 2.0;
    const cap = tier === 'low' ? 1.0 : tier === 'medium' ? 1.5 : mobileCap;
    const deviceDpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    this.renderer.setPixelRatio(Math.min(deviceDpr, cap));

    const shadowEnabled = tier === 'high';
    const shadowChanged = this.renderer.shadowMap.enabled !== shadowEnabled;
    this.renderer.shadowMap.enabled = shadowEnabled;
    this.dirLight.castShadow = shadowEnabled;

    for (const instanced of this.instancedMeshes) instanced.castShadow = shadowEnabled;
    if (this.boxInstanced) this.boxInstanced.castShadow = shadowEnabled;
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
    const smoothing = 1 - Math.exp(-22 * dt);
    for (const [id, view] of this.views) {
      const target = this.racerTargets.get(id);
      if (!target) continue;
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
      } else {
        const deltaS = shortestSignedDeltaS(visual.s, target.s, meta.totalLength);
        visual.s = wrapArcLength(visual.s + deltaS * smoothing, meta.totalLength);
        visual.d = lerp(visual.d, target.d, smoothing);
        visual.h = lerp(visual.h, target.h, smoothing);
        visual.v = lerp(visual.v, target.v, smoothing);
        visual.vd = lerp(visual.vd, target.vd, smoothing);
        visual.steer = lerp(visual.steer, target.steer, smoothing);
        visual.posture = target.posture;
        visual.boosting = target.boosting;
        visual.boostPadTimer = target.boostPadTimer;
        visual.shieldTimer = target.shieldTimer ?? 0;
        visual.spinTimer = target.spinTimer ?? 0;
        visual.superSprintTimer = target.superSprintTimer ?? 0;
        visual.drafting = target.drafting === true;
        visual.magnetTargetId = target.magnetTargetId ?? null;
        visual.crosswindTimer = target.crosswindTimer ?? 0;
      }
      view.update(visual, dt);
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

    if (focus && meta) {
      const transform = computeVehicleTransform(meta, focus);
      this._pos.set(transform.position[0], transform.position[1], transform.position[2]);
      this._fwd.set(
        transform.basis.forward[0],
        transform.basis.forward[1],
        transform.basis.forward[2],
      );
      this._up.set(transform.basis.up[0], transform.basis.up[1], transform.basis.up[2]);

      if (this.lookBack) {
        this._desired
          .copy(this._pos)
          .addScaledVector(this._fwd, rig.lookBackAhead)
          .addScaledVector(this._up, rig.lookBackUp);
        this._lookTarget
          .copy(this._pos)
          .addScaledVector(this._fwd, rig.lookBackTargetBack)
          .addScaledVector(this._up, rig.lookBackTargetUp);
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
      this.lastCameraTargetId = targetId;

      if (this.quality === 'high') {
        // Keep the 1024x1024 shadow frustum centred around the focus racer.
        this.dirLight.position.set(this._pos.x + 35, this._pos.y + 65, this._pos.z + 25);
        this.dirLight.target.position.copy(this._pos);
        this.dirLight.target.updateMatrixWorld();
      }
    } else {
      // Sunny lobby/overview: gentle orbit around the centre of the track.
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

    // Keep the sky dome centred on the camera so the gradient never parallaxes.
    this.sky.position.copy(this.camera.position);
  }

  /** Advance one frame: animation, camera, render and debug telemetry. */
  renderFrame(dtOverride?: number): void {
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
    this.updateVehicles(dt);
    this.updateMagnetLine();
    this.updateBoxMatrices(this.elapsed);
    this.updateDecorAnimation();
    this.updateCamera(dt);
    this.renderer.render(this.scene, this.camera);

    if (typeof window !== 'undefined') {
      const info = this.renderer.info.render;
      window.__RACE_DEBUG__ = {
        drawCalls: info.calls,
        triangles: info.triangles,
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
    this.skyGeometry.dispose();
    this.skyMaterial.dispose();
    this.hemiLight.removeFromParent();
    this.dirLight.removeFromParent();
    this.dirLight.target.removeFromParent();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
