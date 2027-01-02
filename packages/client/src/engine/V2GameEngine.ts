/**
 * Cycle Racing v2.0 Imperative 3D Game Engine.
 *
 * Strictly decoupled from SolidJS: owns the 60 Hz requestAnimationFrame loop,
 * Three.js renderer (WebGL2 default / experimental WebGPU+TSL), pmndrs/postprocessing
 * + N8AO, CSM cascaded shadows, LOD track loading, KTX2/Meshopt AssetManager,
 * WorkletAudioEngine (AudioWorklet + HRTF 3D spatial cues), BgmPlayer, and
 * Colyseus binary state interpolation.
 */
import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { getCatalog, isMechaVehicle, MECHA_HIDDEN_NODE_NAMES } from '@cycle-racing/shared';
import { AssetManager } from './AssetManager';
import { createOptimalRenderer, resolvePreferredBackend, type RendererBackendKind } from './renderer/createRenderer';
import { PostFxPipeline } from './postfx/PostFxPipeline';
import { CsmController } from './shadows/CsmController';
import { resolveSkyPreset } from './skyPresets';
import { upgradeMaterialForWebGpu } from './shaders/tslMaterials';
import { WorkletAudioEngine } from '../audio/WorkletAudioEngine';
import { BgmPlayer } from '../audio/BgmPlayer';
import { ColyseusClient } from '../net/ColyseusClient';
import {
  hudTelemetry,
  isMobileDevice,
  localPlayerId,
  pushToast,
  roomSnapshot,
  setActiveLocale,
  setConnectionStatus,
  setEventConfig,
  setHdProgress,
  setHudTelemetry,
  setIsHostPlayer,
  setIsMobileDevice,
  setLanInfo,
  setLocalPlayerId,
  setRankings,
  setRoomSnapshot,
  setScreenMode,
  setUiSettings,
  tvCameraMode,
  uiSettings,
  type StoreSettings,
} from '../store/gameStore';
import { applyDocumentLocale, getLocale, t } from '../i18n';
import type { QualityTier } from './TrackScene';

export interface EngineTouchInput {
  steer: number;
  brake: boolean;
  boost: boolean;
  hopQueued: boolean;
}

interface RacerVisual {
  group: THREE.Group;
  body: THREE.Object3D;
  vehicleId: string;
  targetPos: THREE.Vector3;
  targetQuat: THREE.Quaternion;
  mixer?: THREE.AnimationMixer;
  actions?: Map<string, THREE.AnimationAction>;
  activeClip?: string;
  wheelFront?: THREE.Object3D | null;
  wheelRear?: THREE.Object3D | null;
  wheelRadius?: number;
}

function reportTelemetry(payload: Record<string, unknown>): void {
  try {
    void fetch('/api/v2/telemetry', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }).catch(() => undefined);
  } catch {
    /* ignore */
  }
}

function detectMobile(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /Android|iPhone|iPad|iPod|Mobile|MicroMessenger/i.test(navigator.userAgent);
}

export class V2GameEngine {
  private readonly container: HTMLElement;
  private readonly assetManager: AssetManager;
  private readonly audio = new WorkletAudioEngine();
  private readonly bgm = new BgmPlayer({ getContext: () => this.audio.getContext() });
  private readonly net: ColyseusClient;

  private renderer: THREE.WebGLRenderer | null = null;
  private backendKind: RendererBackendKind = 'webgl2';
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.25, 1800);
  private postFx: PostFxPipeline | null = null;
  private csm: CsmController | null = null;
  private sunLight = new THREE.DirectionalLight(0xfff4d6, 2.2);
  private hemiLight = new THREE.HemisphereLight(0xaad8ff, 0x3b4d3e, 0.9);
  private trackGroup: THREE.Group | null = null;
  private currentTrackId = '';
  private estimatedDrawCalls = 0;
  private itemBoxMeshes = new Map<string, THREE.Mesh>();
  private hazardMeshes = new Map<string, THREE.Mesh>();
  private racerVisuals = new Map<string, RacerVisual>();
  private fallbackBoxGeo = new THREE.BoxGeometry(0.88, 1.0, 1.75);
  private itemBoxGeo = new THREE.BoxGeometry(1.15, 1.15, 1.15);
  private itemBoxMat = new THREE.MeshStandardMaterial({
    color: 0xffc83b,
    emissive: 0xff9b1a,
    emissiveIntensity: 0.65,
    metalness: 0.35,
    roughness: 0.22,
  });
  private hazardGeo = new THREE.ConeGeometry(0.55, 1.15, 10);
  private hazardMat = new THREE.MeshStandardMaterial({
    color: 0xff4b4b,
    emissive: 0xaa1111,
    emissiveIntensity: 0.35,
    roughness: 0.4,
  });

  private keys = new Set<string>();
  private touch: EngineTouchInput = { steer: 0, brake: false, boost: false, hopQueued: false };
  private inputAccum = 0;
  private hudAccum = 0;
  private fpsFrames = 0;
  private fpsAccum = 0;
  private currentFps = 60;
  private lastFrameMs = 0;
  private rafId = 0;
  private disposed = false;
  private pendingItemSlot: 0 | 1 | undefined;
  private orbitAngle = 0;
  private resizeObserver: ResizeObserver | null = null;

  private currentSkyKey = 'sunny_day';

  constructor(container: HTMLElement) {
    this.container = container;
    this.assetManager = new AssetManager();

    this.net = new ColyseusClient({
      onWelcome: (info) => {
        setLocalPlayerId(info.playerId);
        setIsHostPlayer(info.isHost);
        if (info.role === 'tv') setScreenMode('tv');
        else setScreenMode('connected');
      },
      onRoomSnapshot: (snap) => {
        setRoomSnapshot(snap);
        const myId = localPlayerId();
        const me = snap.players.find((p) => p.id === myId);
        if (me) setIsHostPlayer(me.isHost);
        if (snap.trackId && snap.trackId !== this.currentTrackId) {
          void this.loadTrack(snap.trackId);
        }
        const sky = resolveSkyPreset(
          getCatalog().tracks.find((tr) => tr.id === snap.trackId)?.skyPreset ?? 'sunny_day',
        );
        this.currentSkyKey = sky.key;
        this.bgm.setContextTrack(snap.phase, sky.key, false);
      },
      onGameEvent: (evt) => this.handleGameEvent(evt),
      onRaceResult: (rows) => {
        setRankings(rows);
        this.audio.playTone(523, 784, 0.32, 0.25, 'triangle');
      },
      onConnectionChange: (status) => setConnectionStatus(status),
    });
  }

  async init(): Promise<void> {
    const mobile = detectMobile();
    setIsMobileDevice(mobile);

    const savedQuality = this.loadSavedQuality(mobile);
    const preferredBackend = resolvePreferredBackend();
    setUiSettings((s) => ({
      ...s,
      quality: savedQuality,
      rendererBackend: preferredBackend,
      autoCruise: mobile,
    }));

    const result = await createOptimalRenderer({
      preferred: preferredBackend,
      antialias: savedQuality !== 'low',
    });
    this.renderer = result.renderer;
    this.backendKind = result.kind;
    if (result.fellBack) {
      pushToast(t('toast.webgpuFallback', { reason: result.reason ?? 'fallback' }), 'warn', 4000);
    }

    const r = this.renderer;
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.NeutralToneMapping;
    r.toneMappingExposure = 1.05;
    r.shadowMap.enabled = savedQuality !== 'low';
    r.shadowMap.type = THREE.PCFShadowMap;
    const cap = savedQuality === 'low' ? 1 : savedQuality === 'medium' ? 1.25 : savedQuality === 'ultra' ? 2 : 1.5;
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, cap));

    const canvas = r.domElement;
    canvas.style.display = 'block';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      reportTelemetry({ kind: 'webgl_context_lost', quality: uiSettings().quality, renderer: this.backendKind });
    });
    this.container.appendChild(canvas);

    this.assetManager.configureKtx2(r);
    this.assetManager.setMaxAnisotropy(
      typeof r.capabilities?.getMaxAnisotropy === 'function' ? r.capabilities.getMaxAnisotropy() : 1,
    );
    this.assetManager.setHdEnabled(savedQuality === 'ultra');

    this.scene.add(this.hemiLight);
    this.sunLight.position.set(120, 180, 90);
    this.sunLight.castShadow = savedQuality === 'medium';
    this.scene.add(this.sunLight);

    this.postFx = new PostFxPipeline(r, this.scene, this.camera);
    this.csm = new CsmController(this.scene, this.camera);
    this.applyQualityPipeline(savedQuality);

    this.resize();
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(this.container);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);

    // Fetch LAN info & event config concurrently
    void this.fetchServerMeta();

    // Preload default scenic track & formal vehicles so all 8 riders appear immediately on start grid
    void this.loadTrack('sunny_seaside');
    for (const v of ['road_bike', 'mountain_bike', 'bmx_trick', 'cruiser_fat', 'aero_vintage', 'cargo_trike', 'recumbent_bullet', 'folding_pocket']) {
      void this.assetManager.loadVehicle(v).catch(() => undefined);
    }

    // Auto-enter /tv mode when visiting /tv
    if (typeof location !== 'undefined' && location.pathname === '/tv') {
      void this.joinRoom({ role: 'tv' });
    }

    const boot = document.getElementById('boot-placeholder');
    if (boot) boot.classList.add('hidden');

    this.lastFrameMs = performance.now();
    this.loop(this.lastFrameMs);
  }

  private loadSavedQuality(mobile: boolean): QualityTier {
    try {
      const q = localStorage.getItem('cycle_racing_quality_v2');
      if (q === 'low' || q === 'medium' || q === 'high' || q === 'ultra') return q;
    } catch {
      /* ignore */
    }
    return mobile ? 'medium' : 'high';
  }

  private applyQualityPipeline(tier: QualityTier): void {
    const mobile = isMobileDevice();
    if (!this.renderer) return;
    const cap = tier === 'low' ? 1 : tier === 'medium' ? 1.25 : tier === 'ultra' ? 2 : 1.5;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, cap));
    this.renderer.shadowMap.enabled = tier !== 'low';
    this.assetManager.setHdEnabled(tier === 'ultra');

    if (this.backendKind === 'webgl2') {
      this.postFx?.configure(tier, mobile);
    }

    if ((tier === 'high' || tier === 'ultra') && !mobile) {
      this.sunLight.castShadow = false;
      this.csm?.enable({
        cascades: tier === 'ultra' ? 3 : 2,
        maxFar: tier === 'ultra' ? 260 : 180,
        shadowMapSize: tier === 'ultra' ? 2048 : 1024,
        lightDirection: new THREE.Vector3(-0.6, -1.0, -0.45),
        lightIntensity: 1.9,
      });
    } else {
      this.csm?.dispose();
      this.sunLight.castShadow = tier === 'medium';
    }
    this.resize();
  }

  private async fetchServerMeta(): Promise<void> {
    try {
      const [lanRes, evtRes] = await Promise.all([
        fetch('/api/v2/lan-info'),
        fetch('/api/v2/event-config'),
      ]);
      if (lanRes.ok) {
        const lan = await lanRes.json();
        setLanInfo(lan);
      }
      if (evtRes.ok) {
        const cfg = await evtRes.json();
        setEventConfig(cfg);
      }
    } catch {
      /* ignore */
    }
  }

  private skyDome: THREE.Mesh | null = null;
  private pmremGen: THREE.PMREMGenerator | null = null;
  private envTarget: THREE.WebGLRenderTarget | null = null;

  private updateSkyAndIbl(preset: ReturnType<typeof resolveSkyPreset>): void {
    // Rich 4-stop vertical gradient sky dome
    if (this.skyDome) {
      this.scene.remove(this.skyDome);
      (this.skyDome.geometry as THREE.BufferGeometry).dispose();
      (this.skyDome.material as THREE.Material).dispose();
      this.skyDome = null;
    }
    const skyGeo = new THREE.SphereGeometry(950, 32, 20);
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uTop: { value: new THREE.Color(preset.skyTop) },
        uMid: { value: new THREE.Color(preset.skyMid) },
        uHorizon: { value: new THREE.Color(preset.skyHorizon) },
        uBottom: { value: new THREE.Color(preset.skyBottom) },
        uSunColor: { value: new THREE.Color(preset.sunColor) },
        uSunDir: { value: new THREE.Vector3(...preset.sunDirection).normalize() },
      },
      vertexShader: /* glsl */ `
        varying vec3 vWorldDir;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldDir = normalize(position);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uTop;
        uniform vec3 uMid;
        uniform vec3 uHorizon;
        uniform vec3 uBottom;
        uniform vec3 uSunColor;
        uniform vec3 uSunDir;
        varying vec3 vWorldDir;
        void main() {
          vec3 d = normalize(vWorldDir);
          float h = d.y;
          vec3 col = h >= 0.0
            ? mix(mix(uHorizon, uMid, smoothstep(0.0, 0.25, h)), uTop, smoothstep(0.2, 0.85, h))
            : mix(uHorizon, uBottom, smoothstep(0.0, -0.35, h));
          float sunAmt = max(0.0, dot(d, uSunDir));
          col += uSunColor * pow(sunAmt, 36.0) * 0.65;
          col += uSunColor * pow(sunAmt, 240.0) * 1.4;
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    this.skyDome = new THREE.Mesh(skyGeo, skyMat);
    this.scene.add(this.skyDome);

    if (this.renderer && this.backendKind === 'webgl2') {
      try {
        if (!this.pmremGen) this.pmremGen = new THREE.PMREMGenerator(this.renderer);
        const envScene = new THREE.Scene();
        envScene.add(new THREE.Mesh(skyGeo.clone(), skyMat.clone()));
        const nextEnv = this.pmremGen.fromScene(envScene, 0.04);
        if (this.envTarget) this.envTarget.dispose();
        this.envTarget = nextEnv;
        this.scene.environment = nextEnv.texture;
        this.scene.environmentIntensity = preset.envIntensity ?? 0.7;
      } catch {
        /* ignore env bake failure on constrained drivers */
      }
    }
  }

  async loadTrack(trackId: string): Promise<void> {
    if (this.currentTrackId === trackId) return;
    this.currentTrackId = trackId;
    if (this.trackGroup) {
      this.scene.remove(this.trackGroup);
      this.trackGroup = null;
    }

    try {
      const entry = getCatalog().tracks.find((tr) => tr.id === trackId);
      const preset = resolveSkyPreset(entry?.skyPreset ?? 'sunny_day');
      this.currentSkyKey = preset.key;
      this.scene.background = new THREE.Color(preset.skyHorizon);
      this.scene.fog = new THREE.FogExp2(preset.fogColor ?? preset.skyHorizon, preset.fogDensity);
      this.sunLight.color.setHex(preset.dirColor);
      this.sunLight.intensity = preset.dirIntensity;
      this.hemiLight.color.setHex(preset.hemiSky);
      this.hemiLight.groundColor.setHex(preset.hemiGround);
      this.hemiLight.intensity = preset.hemiIntensity;
      if (this.renderer) this.renderer.toneMappingExposure = preset.exposure;
      this.updateSkyAndIbl(preset);

      const trackAsset = await this.assetManager.loadTrack(trackId);
      const root = new THREE.Group();
      const trackMesh = trackAsset.scene.clone(true);
      const isWebGpu = this.backendKind === 'webgpu';
      const pendingUpgrades: Promise<void>[] = [];
      trackMesh.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const mesh = obj as THREE.Mesh;
          mesh.receiveShadow = true;
          const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          mats.forEach((m, idx) => {
            if (isWebGpu) {
              pendingUpgrades.push(
                upgradeMaterialForWebGpu(m).then((nm) => {
                  if (Array.isArray(mesh.material)) mesh.material[idx] = nm;
                  else mesh.material = nm;
                }),
              );
            } else {
              this.csm?.setupMaterial(m);
            }
          });
        }
      });
      if (pendingUpgrades.length > 0) await Promise.all(pendingUpgrades);
      root.add(trackMesh);

      this.trackGroup = root;
      this.scene.add(root);
      this.estimatedDrawCalls = 0;
      root.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) this.estimatedDrawCalls += 1;
      });

      // Load instanced roadside props from track metadata (`Record<propId, InstanceEntry[]>`)
      const instances = (trackAsset.meta as any).instances ?? {};
      const entries: Array<[string, any[]]> = Array.isArray(instances)
        ? instances.map((g: any) => [String(g.propId ?? ''), Array.isArray(g.items) ? g.items : []])
        : Object.entries(instances).map(([k, v]) => [k, Array.isArray(v) ? v : []]);
      for (const [propId, items] of entries) {
        if (!propId || items.length === 0) continue;
        void this.assetManager
          .loadProp(propId)
          .then((propAsset) => {
            if (this.trackGroup !== root) return;
            const dummy = new THREE.Object3D();
            propAsset.scene.traverse((child) => {
              if (!(child as THREE.Mesh).isMesh) return;
              const srcMesh = child as THREE.Mesh;
              const inst = new THREE.InstancedMesh(srcMesh.geometry, srcMesh.material, items.length);
              inst.castShadow = !isMobileDevice() && uiSettings().quality !== 'low';
              inst.receiveShadow = true;
              items.forEach((it: any, i: number) => {
                const p = it.pos ?? it.position ?? [0, 0, 0];
                const q = it.rot ?? it.quat ?? it.quaternion ?? [0, 0, 0, 1];
                const s = it.scale ?? [1, 1, 1];
                dummy.position.set(p[0], p[1], p[2]);
                dummy.quaternion.set(q[0], q[1], q[2], q[3]);
                dummy.scale.set(
                  Array.isArray(s) ? s[0] : s,
                  Array.isArray(s) ? s[1] : s,
                  Array.isArray(s) ? s[2] : s,
                );
                dummy.updateMatrix();
                inst.setMatrixAt(i, dummy.matrix);
              });
              inst.instanceMatrix.needsUpdate = true;
              root.add(inst);
            });
          })
          .catch(() => undefined);
      }
    } catch (err) {
      this.currentTrackId = '';
      console.warn('[V2GameEngine] failed to load track', trackId, err);
    }
  }

  private async ensureRacerVisual(id: string, vehicleId: string, colorHex: string): Promise<RacerVisual> {
    const existing = this.racerVisuals.get(id);
    if (existing && existing.vehicleId === vehicleId) return existing;
    if (existing) {
      this.scene.remove(existing.group);
      this.racerVisuals.delete(id);
    }

    const group = new THREE.Group();
    const fallback = new THREE.Mesh(
      this.fallbackBoxGeo,
      new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.4, metalness: 0.2 }),
    );
    fallback.castShadow = true;
    group.add(fallback);

    const visual: RacerVisual = {
      group,
      body: fallback,
      vehicleId,
      targetPos: new THREE.Vector3(),
      targetQuat: new THREE.Quaternion(),
    };
    this.racerVisuals.set(id, visual);
    this.scene.add(group);

    // Load actual Blender GLB vehicle + rigged rider via SkeletonUtils so SkinnedMesh stays intact
    try {
      const vAsset = await this.assetManager.loadVehicle(vehicleId);
      const clone = cloneSkinned(vAsset.scene) as THREE.Group;
      clone.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) {
          const m = o as THREE.Mesh;
          m.castShadow = true;
          const mats = Array.isArray(m.material) ? m.material : [m.material];
          const replaced = mats.map((mat) => {
            if (mat.name.includes('MAT_TeamColor') || mat.name.includes('MAT_TeamFabric')) {
              const tinted = mat.clone() as THREE.MeshStandardMaterial;
              tinted.color.set(colorHex);
              return tinted;
            }
            return mat;
          });
          m.material = Array.isArray(m.material) ? replaced : replaced[0];
          this.csm?.setupMaterial(Array.isArray(m.material) ? m.material[0] : m.material);
        }
      });
      // Humanoid mecha rigs carry hidden bike placeholder nodes; never render or spin them.
      if (isMechaVehicle(vehicleId)) {
        const hidden = new Set(MECHA_HIDDEN_NODE_NAMES);
        clone.traverse((o) => {
          if (hidden.has(o.name)) o.visible = false;
        });
      }
      group.remove(fallback);
      group.add(clone);
      visual.body = clone;
      const mecha = isMechaVehicle(vehicleId);
      visual.wheelFront = mecha ? null : (clone.getObjectByName('Wheel_Front') ?? null);
      visual.wheelRear = mecha ? null : (clone.getObjectByName('Wheel_Rear') ?? null);
      visual.wheelRadius = vAsset.manifest?.metrics?.wheelRadiusRear ?? 0.34;

      if (vAsset.gltf?.animations && vAsset.gltf.animations.length > 0) {
        const mixer = new THREE.AnimationMixer(clone);
        const actions = new Map<string, THREE.AnimationAction>();
        for (const clip of vAsset.gltf.animations) {
          const action = mixer.clipAction(clip);
          actions.set(clip.name, action);
        }
        const idle = actions.get('Pedal_Sit') ?? actions.values().next().value;
        if (idle) {
          idle.play();
          visual.activeClip = idle.getClip().name;
        }
        visual.mixer = mixer;
        visual.actions = actions;
      }
    } catch {
      /* keep color-coded fallback box if model load fails */
    }
    return visual;
  }

  private handleGameEvent(evt: Record<string, unknown>): void {
    const kind = String(evt.kind ?? '');
    if (kind === 'countdown_3' || kind === 'countdown_2' || kind === 'countdown_1') {
      this.audio.playTone(520, 480, 0.14, 0.22, 'sine');
    } else if (kind === 'countdown_go') {
      this.audio.playTone(880, 1174, 0.28, 0.26, 'triangle');
    } else if (kind === 'item_pickup') {
      this.audio.playTone(620, 960, 0.12, 0.18, 'triangle');
    } else if (kind === 'item_use') {
      const x = Number(evt.x);
      const y = Number(evt.y);
      const z = Number(evt.z);
      if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) {
        this.audio.playSpatialCue({ x, y, z, freq: 380, endFreq: 760, durationSec: 0.22, gain: 0.22 });
      } else {
        this.audio.playTone(420, 740, 0.16, 0.2, 'sawtooth');
      }
    } else if (kind === 'item_hit' || kind === 'shield_break') {
      this.audio.playTone(220, 90, 0.22, 0.28, 'sawtooth');
    } else if (kind === 'lap_complete') {
      this.audio.playTone(659, 987, 0.26, 0.22, 'triangle');
      if (Number(evt.lap) >= roomSnapshot().laps) {
        this.bgm.setContextTrack('racing', this.currentSkyKey, true);
      }
    }
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    const code = e.code;
    this.keys.add(code);
    if (code === 'Space' && roomSnapshot().phase === 'racing') {
      this.touch.hopQueued = true;
    } else if (code === 'Digit1' || code === 'KeyE') {
      this.pendingItemSlot = 0;
    } else if (code === 'Digit2' || code === 'KeyQ') {
      this.pendingItemSlot = 1;
    } else if (code === 'KeyM') {
      this.updateSettings({ bgmEnabled: !uiSettings().bgmEnabled });
    }
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private readCombinedInput() {
    const auto = uiSettings().autoCruise;
    const accelKey = this.keys.has('KeyW') || this.keys.has('ArrowUp');
    const brakeKey = this.keys.has('KeyS') || this.keys.has('ArrowDown');
    const leftKey = this.keys.has('KeyA') || this.keys.has('ArrowLeft');
    const rightKey = this.keys.has('KeyD') || this.keys.has('ArrowRight');
    const boostKey = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.keys.has('KeyJ') || this.keys.has('KeyK');

    const throttle = auto && !brakeKey ? 1 : accelKey ? 1 : 0;
    const brake = brakeKey || this.touch.brake ? 1 : 0;
    const steer = leftKey ? -1 : rightKey ? 1 : this.touch.steer;
    const boost = boostKey || this.touch.boost;
    const hop = this.touch.hopQueued;
    this.touch.hopQueued = false;
    const useItemSlot = this.pendingItemSlot;
    this.pendingItemSlot = undefined;
    return { throttle, brake, steer, boost, hop, useItemSlot };
  }

  private loop = (nowMs: number): void => {
    if (this.disposed) return;
    this.rafId = requestAnimationFrame(this.loop);

    const dt = Math.min(0.05, Math.max(0.001, (nowMs - this.lastFrameMs) / 1000));
    this.lastFrameMs = nowMs;

    this.fpsFrames += 1;
    this.fpsAccum += dt;
    if (this.fpsAccum >= 1.0) {
      this.currentFps = Math.round(this.fpsFrames / this.fpsAccum);
      this.fpsFrames = 0;
      this.fpsAccum = 0;
      if (Math.random() < 0.25) {
        reportTelemetry({
          kind: 'fps_sample',
          fps: this.currentFps,
          quality: uiSettings().quality,
          renderer: this.backendKind,
          device: isMobileDevice() ? 'mobile' : 'pc',
        });
      }
    }

    const snap = roomSnapshot();
    if (snap.phase === 'racing') {
      this.inputAccum += dt;
      if (this.inputAccum >= 1 / 30) {
        this.inputAccum = 0;
        const inp = this.readCombinedInput();
        this.net.sendInput(inp);
      }
    }

    // Sync interpolated 3D rigid-body racer poses
    const poses = this.net.getInterpolatedPoses(nowMs);
    const activeIds = new Set<string>();
    const myId = localPlayerId();
    let focusPose = poses.find((p) => p.id === myId) ?? poses[0] ?? null;
    if (tvCameraMode() === 'hero' || tvCameraMode() === 'duel') {
      focusPose = [...poses].sort((a, b) => a.rank - b.rank)[0] ?? focusPose;
    }

    for (const pose of poses) {
      activeIds.add(pose.id);
      const player = snap.players.find((p) => p.id === pose.id);
      const existing = this.racerVisuals.get(pose.id);
      if (!existing || existing.vehicleId !== pose.vehicleId) {
        void this.ensureRacerVisual(pose.id, pose.vehicleId, player?.color ?? '#ff6b4a');
      }
      const vis = this.racerVisuals.get(pose.id);
      if (vis) {
        // Offset visually so tires sit cleanly flush atop asphalt with zero Z-clipping
        vis.group.position.set(pose.x, pose.y - 0.48 - pose.suspensionComp * 0.1, pose.z);
        vis.group.quaternion.set(pose.qx, pose.qy, pose.qz, pose.qw);
        vis.group.visible = true;

        // Spin wheels and drive rider animation clip
        const rRad = Math.max(0.15, vis.wheelRadius ?? 0.34);
        const spinDelta = (pose.speed * dt) / rRad;
        if (vis.wheelFront) vis.wheelFront.rotation.x += spinDelta;
        if (vis.wheelRear) vis.wheelRear.rotation.x += spinDelta;
        if (vis.mixer && vis.actions) {
          const desiredClip =
            pose.posture === 'sprint'
              ? 'Pedal_Sprint'
              : pose.posture === 'tuck'
                ? 'Aero_Tuck'
                : pose.posture === 'air'
                  ? 'Jump_Air'
                  : pose.posture === 'spin'
                    ? 'Hit_Spin'
                    : pose.posture === 'celebrate'
                      ? 'Celebrate'
                      : 'Pedal_Sit';
          if (desiredClip !== vis.activeClip) {
            const prev = vis.activeClip ? vis.actions.get(vis.activeClip) : undefined;
            const next = vis.actions.get(desiredClip) ?? vis.actions.get('Pedal_Sit');
            if (next) {
              prev?.fadeOut(0.18);
              next.reset().fadeIn(0.18).play();
              vis.activeClip = next.getClip().name;
            }
          }
          vis.mixer.update(dt * Math.max(0.6, Math.min(2.0, pose.speed / 12)));
        }

        // Ghost translucency feedback
        vis.body.traverse((o) => {
          if ((o as THREE.Mesh).isMesh) {
            const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial;
            if (m && 'opacity' in m) {
              m.transparent = pose.ghost;
              m.opacity = pose.ghost ? 0.45 : 1;
            }
          }
        });
      }
    }
    for (const [id, vis] of this.racerVisuals) {
      if (!activeIds.has(id)) vis.group.visible = false;
    }

    this.syncDynamicPickups(nowMs);

    // Camera rig
    if (focusPose && (snap.phase === 'racing' || snap.phase === 'countdown')) {
      const q = new THREE.Quaternion(focusPose.qx, focusPose.qy, focusPose.qz, focusPose.qw);
      const fwdRaw = new THREE.Vector3(0, 0, 1).applyQuaternion(q);
      fwdRaw.y = 0;
      const fwd = fwdRaw.lengthSq() > 1e-4 ? fwdRaw.normalize() : new THREE.Vector3(0, 0, 1);
      const portrait = this.camera.aspect < 0.9;
      const dist = portrait ? 9.5 : 6.4;
      const height = portrait ? 4.2 : 2.35;
      const rear = this.keys.has('KeyC') || this.keys.has('KeyB') ? -1 : 1;
      const desired = new THREE.Vector3(
        focusPose.x - fwd.x * dist * rear,
        focusPose.y + height,
        focusPose.z - fwd.z * dist * rear,
      );
      this.camera.position.lerp(desired, Math.min(1, dt * 8));
      this.camera.lookAt(focusPose.x + fwd.x * 5 * rear, focusPose.y + 0.85, focusPose.z + fwd.z * 5 * rear);

      this.audio.updateListener(
        { x: this.camera.position.x, y: this.camera.position.y, z: this.camera.position.z },
        { x: fwd.x, y: fwd.y, z: fwd.z },
      );
      this.audio.updateEngine(focusPose.speed / 24, focusPose.boosting, focusPose.drafting);
    } else {
      // Gentle scenic orbit camera for join / lobby / podium
      this.orbitAngle += dt * 0.14;
      this.camera.position.set(Math.cos(this.orbitAngle) * 140, 48, Math.sin(this.orbitAngle) * 140);
      this.camera.lookAt(0, 4, 0);
      this.audio.updateEngine(0, false, false);
    }

    // Throttled low-frequency SolidJS HUD snapshot push (~12 Hz)
    this.hudAccum += dt;
    if (focusPose && this.hudAccum >= 0.08) {
      this.hudAccum = 0;
      setHudTelemetry({
        rank: focusPose.rank,
        totalRacers: Math.max(1, poses.length),
        lap: Math.min(snap.laps, focusPose.lap),
        totalLaps: snap.laps,
        speedKmh: focusPose.speed * 3.6,
        boostEnergy: focusPose.boostEnergy,
        boosting: focusPose.boosting,
        drafting: focusPose.drafting,
        wrongWay: focusPose.wrongWay,
        surfaceTag: focusPose.surfaceTag,
        heldItem: focusPose.heldItem,
        heldItemCharges: focusPose.heldItemCharges,
        heldItem2: focusPose.heldItem2,
        heldItem2Charges: focusPose.heldItem2Charges,
        raceTimeMs: snap.raceElapsedMs,
        fps: this.currentFps,
        drawCalls: this.estimatedDrawCalls + this.racerVisuals.size * 4 + this.itemBoxMeshes.size,
        rendererBackend: this.backendKind,
      });
    }

    this.csm?.update();

    if (this.renderer) {
      const rendered = this.backendKind === 'webgl2' && this.postFx?.render(dt);
      if (!rendered) this.renderer.render(this.scene, this.camera);
    }
  };

  private syncDynamicPickups(nowMs: number): void {
    const boxes = this.net.getRawItemBoxes();
    const seenBoxes = new Set<string>();
    for (const b of boxes) {
      seenBoxes.add(b.id);
      let mesh = this.itemBoxMeshes.get(b.id);
      if (!mesh) {
        mesh = new THREE.Mesh(this.itemBoxGeo, this.itemBoxMat);
        this.itemBoxMeshes.set(b.id, mesh);
        this.scene.add(mesh);
      }
      mesh.visible = b.active;
      mesh.position.set(b.x, b.y + Math.sin(nowMs * 0.004 + b.x) * 0.22, b.z);
      mesh.rotation.y = nowMs * 0.0018;
      mesh.rotation.x = Math.sin(nowMs * 0.0012) * 0.25;
    }
    for (const [id, mesh] of this.itemBoxMeshes) {
      if (!seenBoxes.has(id)) {
        this.scene.remove(mesh);
        this.itemBoxMeshes.delete(id);
      }
    }

    const hazards = this.net.getRawHazards();
    const seenHz = new Set<string>();
    for (const h of hazards) {
      seenHz.add(h.id);
      let mesh = this.hazardMeshes.get(h.id);
      if (!mesh) {
        mesh = new THREE.Mesh(this.hazardGeo, this.hazardMat);
        this.hazardMeshes.set(h.id, mesh);
        this.scene.add(mesh);
      }
      mesh.position.set(h.x, h.y + 0.5, h.z);
      mesh.scale.setScalar(Math.max(0.7, h.radius));
    }
    for (const [id, mesh] of this.hazardMeshes) {
      if (!seenHz.has(id)) {
        this.scene.remove(mesh);
        this.hazardMeshes.delete(id);
      }
    }
  }

  private resize(): void {
    const w = Math.max(1, this.container.clientWidth || window.innerWidth);
    const h = Math.max(1, this.container.clientHeight || window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer?.setSize(w, h, false);
    this.postFx?.setSize(w, h);
    this.csm?.updateFrustums();
  }

  async joinRoom(options: {
    role: 'racer' | 'tv';
    name?: string;
    color?: string;
    hatId?: string;
    device?: 'pc' | 'mobile';
  }): Promise<void> {
    await this.audio.init();
    this.audio.resume();
    this.bgm.setContextTrack('lobby', this.currentSkyKey, false);
    this.bgm.setEnabled(uiSettings().bgmEnabled);
    this.bgm.setVolume(uiSettings().bgmVolume);
    this.bgm.setMasterEnabled(uiSettings().soundEnabled);
    this.bgm.setMasterVolume(uiSettings().masterVolume);
    this.bgm.setMode(uiSettings().bgmTrackMode);
    await this.net.join({
      role: options.role,
      name: options.name,
      color: options.color,
      hatId: options.hatId,
      device: options.device,
    });
  }

  updateSettings(patch: Partial<StoreSettings>): void {
    const next = { ...uiSettings(), ...patch };
    setUiSettings(next);
    if (patch.quality) {
      try {
        localStorage.setItem('cycle_racing_quality_v2', patch.quality);
      } catch {
        /* ignore */
      }
      this.applyQualityPipeline(patch.quality);
    }
    this.audio.setVolume(next.masterVolume, next.soundEnabled);
    this.bgm.setEnabled(next.bgmEnabled);
    this.bgm.setVolume(next.bgmVolume);
    this.bgm.setMasterEnabled(next.soundEnabled);
    this.bgm.setMasterVolume(next.masterVolume);
    this.bgm.setMode(next.bgmTrackMode);
  }

  async clearHdCache(): Promise<void> {
    await this.assetManager.clearHdCache();
    setHdProgress({ active: false, label: '', loaded: 0, total: 0, percent: 0 });
    pushToast(t('toast.hdCacheClearedSimple'), 'success');
  }

  setTouchSteer(v: number): void {
    this.touch.steer = v;
  }
  setTouchBrake(v: boolean): void {
    this.touch.brake = v;
  }
  setTouchBoost(v: boolean): void {
    this.touch.boost = v;
  }
  triggerTouchHop(): void {
    this.touch.hopQueued = true;
  }

  getActions() {
    return {
      onJoin: (payload: { name: string; color: string; hatId: string; device: 'pc' | 'mobile' }) => {
        void this.joinRoom({ role: 'racer', ...payload });
      },
      onEnterTv: () => {
        void this.joinRoom({ role: 'tv' });
      },
      onExitTv: () => {
        this.net.leave();
        setScreenMode('join');
      },
      onConfigPatch: (patch: Record<string, unknown>) => this.net.sendConfigPatch(patch),
      onSelectVehicle: (vehicleId: string) => this.net.sendProfilePatch({ vehicleId }),
      onReady: (ready: boolean) => this.net.sendReady(ready),
      onStartRace: () => this.net.startRace(),
      onCancelCountdown: () => this.net.cancelCountdown(),
      onStartVote: () => this.net.startVote(),
      onCastVote: (candidateId: string) => this.net.castVote(candidateId),
      onKick: (playerId: string) => this.net.kick(playerId),
      onRematch: () => this.net.rematch(),
      onReturnLobby: () => this.net.returnLobby(),
      onUseItemSlot: (slot: 0 | 1) => {
        this.pendingItemSlot = slot;
      },
      onEmote: (emote: 'laugh' | 'cheer' | 'fire' | 'shock') => this.net.sendEmote(emote),
      onBell: () => this.net.sendBell(),
      onUpdateSettings: (patch: Partial<StoreSettings>) => this.updateSettings(patch),
      onClearHdCache: () => {
        void this.clearHdCache();
      },
      onTouchSteer: (v: number) => this.setTouchSteer(v),
      onTouchBrake: (v: boolean) => this.setTouchBrake(v),
      onTouchBoost: (v: boolean) => this.setTouchBoost(v),
      onTouchHop: () => this.triggerTouchHop(),
    };
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.rafId);
    this.resizeObserver?.disconnect();
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    this.net.leave();
    this.csm?.dispose();
    this.postFx?.dispose();
    this.audio.dispose();
    this.renderer?.dispose();
  }
}

export function initInitialLocale(): void {
  const detected = getLocale();
  setActiveLocale(detected);
  applyDocumentLocale(detected);
}
