/**
 * Per-racer Three.js view: cloned skinned vehicle model, team-colour tinting,
 * NLA animation blending, wheel/fork/crankset linkage, hat mounting and a fake
 * blob shadow (Medium/Low tiers; High tier uses real directional shadows).
 */

import * as THREE from 'three';
import { clone as cloneSkeleton } from 'three/examples/jsm/utils/SkeletonUtils.js';

import {
  MECHA_HIDDEN_NODE_NAMES,
  clamp,
  computeVehicleTransform,
  isMechaVehicle,
  lerp,
  shortestSignedDeltaS,
  wheelSpinDelta,
  type Posture,
  type TrackMeta,
  type VehicleTransform,
  type VehicleTransformInput,
} from '@cycle-racing/shared';

/** Hide the hidden interior hover-core dummy nodes inside humanoid mecha rigs. */
export function hideMechaPlaceholderNodes(root: THREE.Object3D, vehicleId: string): void {
  if (!isMechaVehicle(vehicleId)) return;
  const hidden = new Set(MECHA_HIDDEN_NODE_NAMES);
  root.traverse((obj) => {
    if (hidden.has(obj.name)) {
      obj.visible = false;
    }
  });
}

import type { AssetManager, VehicleAsset } from './AssetManager';
import type { QualityTier } from './TrackScene';
import { clipTimeForCrankAngle, crankAngleForClipTime, settleCrankAngle } from './crankSync';

export interface VehicleVisualState extends VehicleTransformInput {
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
}

export interface VehicleViewOptions {
  assetManager: AssetManager;
  vehicleId: string;
  teamColor: string;
  meta: TrackMeta;
  quality?: QualityTier;
  /** Parent object for the vehicle root AND the ground blob shadow. */
  parent?: THREE.Object3D;
  hatId?: string | null;
}

/** Posture -> exported NLA animation clip name. */
export const POSTURE_CLIP: Record<Posture, string> = {
  sit: 'Pedal_Sit',
  sprint: 'Pedal_Sprint',
  tuck: 'Aero_Tuck',
  air: 'Jump_Air',
  spin: 'Hit_Spin',
  celebrate: 'Celebrate',
};

const PEDALING_CLIPS = new Set(['Pedal_Sit', 'Pedal_Sprint', 'Aero_Tuck']);
const CRANK_SETTLE_RATE = 12;
const CROSS_FADE_SEC = 0.18;
const DEFAULT_WHEEL_RADIUS = 0.34;

export class VehicleView {
  readonly root: THREE.Group;
  readonly shadow: THREE.Mesh;
  readonly model: THREE.Object3D;

  private readonly assetManager: AssetManager;
  private readonly asset: VehicleAsset;
  private readonly meta: TrackMeta;
  private readonly parent: THREE.Object3D | null;
  private readonly teamColorName: string;
  private quality: QualityTier;

  private mixer!: THREE.AnimationMixer;
  private readonly actions = new Map<string, THREE.AnimationAction>();
  private readonly clipDurations = new Map<string, number>();
  private currentAction: THREE.AnimationAction | null = null;
  private currentPosture: Posture = 'sit';

  private readonly wheelFront: THREE.Object3D | null;
  private readonly wheelRear: THREE.Object3D | null;
  private readonly forkHandlebar: THREE.Object3D | null;
  private readonly crankset: THREE.Object3D | null;
  private readonly mountHat: THREE.Object3D | null;
  private readonly mountFxBoost: THREE.Object3D | null;
  private readonly riderRoot: THREE.Object3D | null;

  private readonly wheelRadiusFront: number;
  private readonly wheelRadiusRear: number;

  private readonly blobTexture: THREE.CanvasTexture | THREE.DataTexture;
  private readonly blobMaterial: THREE.MeshBasicMaterial;
  private readonly blobGeometry: THREE.CircleGeometry;
  private readonly shieldMesh: THREE.Mesh;
  private readonly shieldGeometry: THREE.SphereGeometry;
  private readonly shieldMaterial: THREE.MeshBasicMaterial;
  private readonly boostCone: THREE.Mesh;
  private readonly boostConeGeometry: THREE.ConeGeometry;
  private readonly boostConeMaterial: THREE.MeshBasicMaterial;
  private readonly mechaPlumes: THREE.Mesh[] = [];
  private readonly isMecha: boolean;
  private shieldPhase = 0;
  private boostPhase = 0;
  private prevH = 0;
  private landingSquash = 0;
  private landingSquashVel = 0;

  private prevS: number | null = null;
  private crankAngle = 0;
  private lastTransform: VehicleTransform | null = null;
  private hatObject: THREE.Object3D | null = null;
  private disposed = false;

  constructor(options: VehicleViewOptions) {
    this.assetManager = options.assetManager;
    this.asset = options.assetManager.getVehicleTemplate(options.vehicleId);
    this.meta = options.meta;
    this.parent = options.parent ?? null;
    this.quality = options.quality ?? 'high';
    this.teamColorName = this.asset.teamColorMaterialName || 'MAT_TeamColor';

    const metrics = this.asset.manifest.metrics;
    this.wheelRadiusFront =
      metrics && metrics.wheelRadiusFront > 0 ? metrics.wheelRadiusFront : DEFAULT_WHEEL_RADIUS;
    this.wheelRadiusRear =
      metrics && metrics.wheelRadiusRear > 0 ? metrics.wheelRadiusRear : DEFAULT_WHEEL_RADIUS;

    this.root = new THREE.Group();
    this.root.name = `Vehicle_${this.asset.id}`;
    this.model = cloneSkeleton(this.asset.scene);
    this.model.name = `VehicleModel_${this.asset.id}`;
    this.isMecha = isMechaVehicle(this.asset.id);
    hideMechaPlaceholderNodes(this.model, this.asset.id);
    this.root.add(this.model);

    const names = this.asset.manifest.nodes;
    this.riderRoot = this.findNode(names.root || 'Bike_Root');
    this.wheelFront = this.findNode(names.wheelFront || 'Wheel_Front');
    this.wheelRear = this.findNode(names.wheelRear || 'Wheel_Rear');
    this.forkHandlebar = this.findNode(names.forkHandlebar || 'Fork_Handlebar');
    this.crankset = this.findNode(names.crankset || 'Crankset');
    this.mountHat = this.findNode(names.mountHat || 'Mount_Hat');
    this.mountFxBoost = this.findNode(names.mountFxBoost || 'Mount_FX_Boost');

    this.applyTeamColorMaterial(options.teamColor);
    this.setupAnimations();

    const shadowParts = this.createBlobShadow();
    this.blobGeometry = shadowParts.geometry;
    this.blobTexture = shadowParts.texture;
    this.blobMaterial = shadowParts.material;
    this.shadow = shadowParts.mesh;

    this.shieldGeometry = new THREE.SphereGeometry(1, 16, 12);
    this.shieldMaterial = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.shieldMesh = new THREE.Mesh(this.shieldGeometry, this.shieldMaterial);
    this.shieldMesh.position.set(0, this.isMecha ? 1.05 : 0.85, 0);
    this.shieldMesh.scale.set(0.95, this.isMecha ? 1.38 : 1.25, this.isMecha ? 1.08 : 1.45);
    this.shieldMesh.visible = false;
    this.shieldMesh.renderOrder = 4;
    this.root.add(this.shieldMesh);

    this.boostConeGeometry = new THREE.ConeGeometry(
      this.isMecha ? 0.11 : 0.18,
      this.isMecha ? 0.82 : 0.95,
      10,
      1,
      true,
    );
    this.boostConeGeometry.rotateX(-Math.PI / 2);
    this.boostConeMaterial = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.58,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.boostCone = new THREE.Mesh(this.boostConeGeometry, this.boostConeMaterial);
    this.boostCone.name = 'BoostExhaustGlow';
    this.boostCone.position.set(0, 0.42, -0.95);
    this.boostCone.visible = false;
    this.boostCone.renderOrder = 3;
    if (this.isMecha) {
      // Twin plasma vernier exhaust plumes aligned dead-center with the flared Gundam backpack bells!
      for (const sx of [-0.108, 0.108]) {
        const plume = new THREE.Mesh(this.boostConeGeometry, this.boostConeMaterial);
        plume.name = sx < 0 ? 'GundamThruster_R' : 'GundamThruster_L';
        plume.position.set(sx, 1.32, -0.58);
        plume.rotation.x = -0.38;
        plume.renderOrder = 3;
        plume.visible = true;
        this.root.add(plume);
        this.mechaPlumes.push(plume);
      }
    } else if (this.mountFxBoost) {
      this.boostCone.position.set(0, 0, -0.45);
      this.mountFxBoost.add(this.boostCone);
    } else {
      this.root.add(this.boostCone);
    }

    if (this.parent) {
      this.parent.add(this.root);
      this.parent.add(this.shadow);
    }
    this.setQuality(this.quality);
  }

  // -------------------------------------------------------------------------
  // Setup helpers
  // -------------------------------------------------------------------------

  private findNode(name: string): THREE.Object3D | null {
    if (!name) return null;
    const exact = this.model.getObjectByName(name);
    if (exact) return exact;
    const all: THREE.Object3D[] = [];
    this.model.traverse((object) => all.push(object));
    const lower = name.toLowerCase();
    const caseInsensitive = all.find((object) => object.name.toLowerCase() === lower);
    if (caseInsensitive) return caseInsensitive;
    const normalized = lower.replace(/[_\s-]/g, '');
    return (
      all.find((object) => object.name.toLowerCase().replace(/[_\s-]/g, '') === normalized) ?? null
    );
  }

  private applyTeamColorMaterial(hexColor: string): void {
    const frameMaterial = this.assetManager.cloneTeamMaterial(hexColor, 'frame');
    const riderMaterial = this.assetManager.cloneTeamMaterial(hexColor, 'rider');
    this.model.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh) return;
      const meshLooksLikeRider = !this.isMecha && /rider/i.test(mesh.name ?? '');
      const pick = (entry: THREE.Material): THREE.Material => {
        if (!this.isTeamMaterial(entry)) return entry;
        const entryName = entry.name ?? '';
        if (entryName.includes('TeamFabric')) return riderMaterial;
        if (entryName.includes('TeamColor') && this.teamColorName !== 'MAT_TeamColor') {
          return meshLooksLikeRider ? riderMaterial : frameMaterial;
        }
        return meshLooksLikeRider ? riderMaterial : frameMaterial;
      };
      const material = mesh.material;
      if (Array.isArray(material)) {
        mesh.material = material.map(pick);
      } else if (material) {
        mesh.material = pick(material);
      }
    });
  }

  private isTeamMaterial(material: THREE.Material): boolean {
    const name = material.name ?? '';
    return (
      name === this.teamColorName ||
      name.includes('MAT_TeamColor') ||
      name.includes('MAT_TeamFabric')
    );
  }

  /** Change the racer's team colour (e.g. lobby recolour) and update all meshes. */
  setTeamColor(hexColor: string): void {
    if (this.disposed) return;
    this.applyTeamColorMaterial(hexColor);
  }

  private setupAnimations(): void {
    this.mixer = new THREE.AnimationMixer(this.model);
    for (const clip of this.asset.gltf.animations) {
      const action = this.mixer.clipAction(clip);
      const manifestAnimation = this.asset.manifest.animations?.[clip.name];
      const loop = manifestAnimation?.loop ?? (clip.name !== 'Jump_Air' && clip.name !== 'Hit_Spin');
      action.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, loop ? Infinity : 1);
      action.clampWhenFinished = !loop;
      this.actions.set(clip.name, action);
      const duration =
        clip.duration > 0 ? clip.duration : (manifestAnimation?.duration ?? 1);
      this.clipDurations.set(clip.name, duration);
    }
    this.setPosture('sit', true);
  }

  private createBlobShadow(): {
    geometry: THREE.CircleGeometry;
    texture: THREE.CanvasTexture | THREE.DataTexture;
    material: THREE.MeshBasicMaterial;
    mesh: THREE.Mesh;
  } {
    const size = 128;
    let texture: THREE.CanvasTexture | THREE.DataTexture;
    if (typeof document !== 'undefined') {
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        const gradient = ctx.createRadialGradient(
          size / 2,
          size / 2,
          size * 0.06,
          size / 2,
          size / 2,
          size * 0.5,
        );
        gradient.addColorStop(0, 'rgba(0,0,0,0.85)');
        gradient.addColorStop(0.55, 'rgba(0,0,0,0.45)');
        gradient.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.clearRect(0, 0, size, size);
        ctx.fillStyle = gradient;
        ctx.fillRect(0, 0, size, size);
      }
      texture = new THREE.CanvasTexture(canvas);
    } else {
      const data = new Uint8Array([0, 0, 0, 0]);
      texture = new THREE.DataTexture(data, 1, 1);
      texture.needsUpdate = true;
    }
    const geometry = new THREE.CircleGeometry(0.62, 20);
    const material = new THREE.MeshBasicMaterial({
      map: texture,
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = 'FakeBlobShadow';
    mesh.rotation.x = -Math.PI / 2;
    mesh.renderOrder = 1;
    mesh.frustumCulled = false;
    return { geometry, texture, material, mesh };
  }

  // -------------------------------------------------------------------------
  // Public controls
  // -------------------------------------------------------------------------

  setQuality(quality: QualityTier): void {
    this.quality = quality;
    // Medium and High both use real directional shadows; only Low falls back to
    // the cheap blob shadow.
    const realShadows = quality !== 'low';
    this.shadow.visible = !realShadows;
    this.model.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh) return;
      // Keep real shadows on main structural meshes while skipping tiny detail
      // sub-primitives so 8 racers don't double the shadow-pass draw calls.
      let radius = 1;
      if (mesh.geometry) {
        if (!mesh.geometry.boundingSphere) mesh.geometry.computeBoundingSphere();
        radius = mesh.geometry.boundingSphere?.radius ?? 1;
      }
      mesh.castShadow = realShadows && radius >= (quality === 'ultra' ? 0.14 : 0.22);
      mesh.receiveShadow = realShadows;
    });
  }

  getQuality(): QualityTier {
    return this.quality;
  }

  getRoot(): THREE.Group {
    return this.root;
  }

  getShadow(): THREE.Mesh {
    return this.shadow;
  }

  getModel(): THREE.Object3D {
    return this.model;
  }

  getHatMount(): THREE.Object3D | null {
    return this.mountHat;
  }

  getFxMount(): THREE.Object3D | null {
    return this.mountFxBoost;
  }

  getNodeNames(): string {
    return this.riderRoot?.name ?? 'Bike_Root';
  }

  getLastTransform(): VehicleTransform | null {
    return this.lastTransform;
  }

  /** Mount (or clear) a hat prop GLB scene on the Mount_Hat bone-attached empty. */
  attachHat(hatScene: THREE.Object3D | null): void {
    if (this.disposed) return;
    if (this.hatObject) {
      this.hatObject.removeFromParent();
      this.hatObject = null;
    }
    if (!hatScene) return;
    const clone = cloneSkeleton(hatScene) as THREE.Group;
    clone.name = 'MountedHat';
    clone.position.set(0, 0, 0);
    clone.rotation.set(0, 0, 0);
    clone.scale.set(1, 1, 1);
    clone.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh) return;
      const realShadows = this.quality !== 'low';
      mesh.castShadow = realShadows;
      mesh.receiveShadow = realShadows;
    });
    if (this.mountHat) {
      this.mountHat.add(clone);
    } else {
      this.model.add(clone);
    }
    this.hatObject = clone;
  }

  /** Switch posture with a smooth crossFadeTo. */
  setPosture(posture: Posture, immediate = false): void {
    if (this.disposed) return;
    if (posture === this.currentPosture && this.currentAction) return;
    const clipName = POSTURE_CLIP[posture] ?? 'Pedal_Sit';
    const next = this.actions.get(clipName) ?? this.actions.get('Pedal_Sit') ?? null;
    const previous = this.currentAction;
    this.currentPosture = posture;
    if (!next) return;
    if (previous === next) {
      next.paused = false;
      next.enabled = true;
      return;
    }
    next.enabled = true;
    next.setEffectiveTimeScale(1);
    next.setEffectiveWeight(1);
    next.reset();
    if (PEDALING_CLIPS.has(clipName)) {
      // Start the clip at the phase that matches the current crank angle so the
      // pedals stay under the rider's feet across posture changes.
      next.time = clipTimeForCrankAngle(this.crankAngle, this.clipDurations.get(clipName) ?? 1);
    }
    next.play();
    if (previous && !immediate) {
      previous.crossFadeTo(next, CROSS_FADE_SEC, false);
    } else if (previous) {
      previous.stop();
    }
    this.currentAction = next;
  }

  getPosture(): Posture {
    return this.currentPosture;
  }

  getMixer(): THREE.AnimationMixer {
    return this.mixer;
  }

  // -------------------------------------------------------------------------
  // Per-frame update
  // -------------------------------------------------------------------------

  update(state: VehicleVisualState, dt: number): void {
    if (this.disposed) return;
    const safeDt = Number.isFinite(dt) && dt > 0 ? dt : 0;

    const transform = computeVehicleTransform(this.meta, state);
    this.lastTransform = transform;
    this.root.position.set(transform.position[0], transform.position[1], transform.position[2]);
    this.root.quaternion.set(
      transform.quaternion[0],
      transform.quaternion[1],
      transform.quaternion[2],
      transform.quaternion[3],
    );

    // Fork steering & wheel roll (skipped on humanoid Gundam mecha rigs).
    if (!this.isMecha && this.forkHandlebar) {
      this.forkHandlebar.rotation.y = transform.forkYaw;
    }

    if (this.prevS === null) this.prevS = state.s;
    const deltaS = shortestSignedDeltaS(this.prevS, state.s, this.meta.totalLength);
    this.prevS = state.s;
    if (!this.isMecha) {
      if (this.wheelFront) {
        this.wheelFront.rotation.x += wheelSpinDelta(deltaS, this.wheelRadiusFront);
      }
      if (this.wheelRear) {
        this.wheelRear.rotation.x += wheelSpinDelta(deltaS, this.wheelRadiusRear);
      }
    }

    // Posture handling (explicit posture wins; otherwise derive a sensible default).
    if (state.posture) {
      this.setPosture(state.posture);
    } else if ((state.h ?? 0) > 0.35) {
      this.setPosture('air');
    } else if (state.boosting) {
      this.setPosture('sprint');
    } else if (this.currentPosture !== 'sit' && this.currentPosture !== 'celebrate') {
      this.setPosture('sit');
    }

    // Playback speed & crankset cadence synced to pedalling animations.
    const clipName = POSTURE_CLIP[this.currentPosture] ?? 'Pedal_Sit';
    const action = this.actions.get(clipName) ?? null;
    if (action) {
      if (PEDALING_CLIPS.has(clipName)) {
        const manifestRef = this.asset.manifest.animations?.[clipName]?.baseSpeedRef;
        const referenceSpeed =
          typeof manifestRef === 'number' && manifestRef > 0
            ? manifestRef
            : clipName === 'Pedal_Sprint'
              ? 20
              : 14;
        action.timeScale = clamp(state.v / referenceSpeed, 0.35, 2.2);
      } else {
        action.timeScale = 1;
      }
    }

    // Aero shield bubble visual (T2.6): translucent pulsing sphere around rider.
    const shieldActive = (state.shieldTimer ?? 0) > 0;
    this.shieldMesh.visible = shieldActive;
    if (shieldActive) {
      this.shieldPhase += safeDt;
      const pulse = 1 + Math.sin(this.shieldPhase * 8) * 0.04;
      const sy = this.isMecha ? 1.38 : 1.25;
      const sz = this.isMecha ? 1.08 : 1.45;
      this.shieldMesh.scale.set(0.95 * pulse, sy * pulse, sz * pulse);
      this.shieldMaterial.opacity = 0.18 + Math.sin(this.shieldPhase * 6) * 0.05;
    }

    // v1.3: mega_bump giant 1.5× scale transition.
    const megaScale = (state.megaTimer ?? 0) > 0 ? 1.5 : 1.0;
    const nextScale = lerp(this.root.scale.x, megaScale, Math.min(1, safeDt * 10));
    this.root.scale.setScalar(nextScale);

    // v1.4: ghost_soda translucent phase-through shimmer.
    const ghostActive = (state.ghostTimer ?? 0) > 0;
    this.model.visible = ghostActive ? Math.floor(this.boostPhase * 18) % 2 === 0 || true : true;
    this.root.traverse((obj) => {
      const m = obj as THREE.Mesh;
      if (!m.isMesh || m === this.shadow || m === this.shieldMesh || m === this.boostCone) return;
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      for (const mat of mats) {
        if (!mat) continue;
        if (ghostActive) {
          if (mat.userData._origOpacity === undefined) {
            mat.userData._origOpacity = mat.opacity;
            mat.userData._origTransparent = mat.transparent;
          }
          mat.transparent = true;
          mat.opacity = 0.42;
        } else if (mat.userData._origOpacity !== undefined) {
          mat.opacity = mat.userData._origOpacity as number;
          mat.transparent = Boolean(mat.userData._origTransparent);
          delete mat.userData._origOpacity;
          delete mat.userData._origTransparent;
        }
      }
    });

    // Boost exhaust/slipstream glow cone (dual always-on vernier jets for Gundam!).
    const boostActive =
      state.boosting === true ||
      (state.boostPadTimer ?? 0) > 0 ||
      (state.superSprintTimer ?? 0) > 0;
    if (this.isMecha) {
      this.boostPhase += safeDt;
      const flicker = 0.88 + Math.sin(this.boostPhase * 48) * 0.16;
      const lenScale = boostActive ? flicker * 1.48 : 0.42 * flicker;
      const radScale = boostActive ? 1.15 : 0.68;
      this.boostConeMaterial.color.setHex(
        (state.superSprintTimer ?? 0) > 0 ? 0xfacc15 : boostActive ? 0x38e8ff : 0x38bdf8,
      );
      this.boostConeMaterial.opacity = boostActive
        ? 0.62 + Math.sin(this.boostPhase * 34) * 0.14
        : 0.34 + Math.sin(this.boostPhase * 28) * 0.06;
      for (const plume of this.mechaPlumes) {
        plume.visible = true;
        plume.scale.set(radScale, radScale, lenScale);
      }
      this.boostCone.visible = false;
    } else {
      this.boostCone.visible = boostActive;
      if (boostActive) {
        this.boostPhase += safeDt;
        const flicker = 0.85 + Math.sin(this.boostPhase * 46) * 0.18;
        this.boostCone.scale.set(0.95 + (flicker - 1) * 0.5, 0.95 + (flicker - 1) * 0.5, flicker * 1.2);
        this.boostConeMaterial.color.setHex((state.superSprintTimer ?? 0) > 0 ? 0xfacc15 : 0x38bdf8);
        this.boostConeMaterial.opacity = 0.46 + Math.sin(this.boostPhase * 34) * 0.12;
      }
    }

    // Subtle jump-landing squash & stretch spring on the vehicle model.
    const hNow = state.h ?? 0;
    if (this.prevH > 0.15 && hNow <= 0.02) {
      this.landingSquashVel = -2.4;
    }
    this.prevH = hNow;
    if (Math.abs(this.landingSquash) > 0.001 || Math.abs(this.landingSquashVel) > 0.001) {
      const spring = -180 * this.landingSquash - 18 * this.landingSquashVel;
      this.landingSquashVel += spring * safeDt;
      this.landingSquash = clamp(this.landingSquash + this.landingSquashVel * safeDt, -0.14, 0.08);
      const sy = 1 + this.landingSquash;
      const sxz = 1 - this.landingSquash * 0.55;
      this.model.scale.set(sxz, sy, sxz);
    } else if (this.model.scale.y !== 1) {
      this.model.scale.set(1, 1, 1);
    }

    this.mixer.update(safeDt);

    // Crankset follows the pedalling clip (skipped on humanoid Gundam mecha rigs).
    if (!this.isMecha && this.crankset) {
      if (PEDALING_CLIPS.has(clipName)) {
        const clipDuration = this.clipDurations.get(clipName) ?? 1;
        this.crankAngle = crankAngleForClipTime(this.currentAction?.time ?? 0, clipDuration);
      } else {
        this.crankAngle = settleCrankAngle(this.crankAngle, safeDt, CRANK_SETTLE_RATE);
      }
      this.crankset.rotation.x = this.crankAngle;
    }

    this.updateShadow(state);
  }

  private updateShadow(state: VehicleVisualState): void {
    if (!this.shadow.visible) return;
    const ground = computeVehicleTransform(this.meta, { ...state, h: 0 });
    this.shadow.position.set(ground.position[0], ground.position[1] + 0.035, ground.position[2]);
    const airborne = Math.max(0, state.h ?? 0);
    this.blobMaterial.opacity = clamp(0.5 - airborne * 0.18, 0.16, 0.5);
    const shadowScale = clamp(1 - airborne * 0.12, 0.6, 1);
    this.shadow.scale.set(shadowScale, shadowScale, shadowScale);
  }

  // -------------------------------------------------------------------------
  // Disposal
  // -------------------------------------------------------------------------

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.model);
    this.actions.clear();
    this.hatObject?.removeFromParent();
    this.hatObject = null;
    this.root.removeFromParent();
    this.shadow.removeFromParent();
    this.blobGeometry.dispose();
    this.blobMaterial.dispose();
    this.blobTexture.dispose();
    this.shieldGeometry.dispose();
    this.shieldMaterial.dispose();
    for (const plume of this.mechaPlumes) plume.removeFromParent();
    this.mechaPlumes.length = 0;
    this.boostCone.removeFromParent();
    this.boostConeGeometry.dispose();
    this.boostConeMaterial.dispose();
  }
}
