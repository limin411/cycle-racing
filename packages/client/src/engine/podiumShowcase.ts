/**
 * Live 3D Victory Podium Showcase for the results screen (09-product-roadmap.md §3.1).
 *
 * Reuses AssetManager, SkeletonUtils and the riders' `Celebrate` clip to place the
 * top 3 finishers on stepped gold/silver/bronze pedestals with soft confetti sprites.
 */

import * as THREE from 'three';
import { clone as cloneSkeleton } from 'three/examples/jsm/utils/SkeletonUtils.js';

import { isMechaVehicle } from '@cycle-racing/shared';
import type { AssetManager } from './AssetManager';
import { hideMechaPlaceholderNodes } from './VehicleView';

export interface PodiumRacerEntry {
  playerId: string;
  name: string;
  vehicleId: string;
  color: string;
  hatId: string | null;
  rank: number;
}

interface PodiumSlot {
  anchor: THREE.Group;
  modelRoot: THREE.Object3D | null;
  mixer: THREE.AnimationMixer | null;
  hatObj: THREE.Object3D | null;
  sig: string;
}

const SLOT_LAYOUT: readonly { rank: number; x: number; height: number; color: number; ring: number }[] = [
  { rank: 1, x: 0, height: 1.05, color: 0xfacc15, ring: 0xfde047 },
  { rank: 2, x: -2.45, height: 0.72, color: 0xcbd5e1, ring: 0xe2e8f0 },
  { rank: 3, x: 2.45, height: 0.46, color: 0xd97706, ring: 0xfdba74 },
];

const CONFETTI_COUNT = 72;

export class PodiumShowcase {
  readonly group: THREE.Group;
  private readonly assetManager: AssetManager;
  private readonly slots = new Map<number, PodiumSlot>();
  private readonly confettiPoints: THREE.Points;
  private readonly confettiPositions: Float32Array;
  private readonly confettiSpeeds: Float32Array;
  private readonly keyLight: THREE.SpotLight;
  private readonly rimLight: THREE.PointLight;
  private loadSeq = 0;
  private phaseAngle = 0;
  private disposed = false;

  constructor(assetManager: AssetManager) {
    this.assetManager = assetManager;
    this.group = new THREE.Group();
    this.group.name = 'PodiumShowcase';
    this.group.visible = false;

    // Shared stage floor
    const floorGeo = new THREE.CylinderGeometry(4.8, 5.2, 0.25, 48);
    const floorMat = new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      roughness: 0.25,
      metalness: 0.45,
    });
    const floorMesh = new THREE.Mesh(floorGeo, floorMat);
    floorMesh.position.y = -0.125;
    floorMesh.receiveShadow = true;
    this.group.add(floorMesh);

    const floorRingGeo = new THREE.TorusGeometry(4.45, 0.06, 12, 72);
    const floorRingMat = new THREE.MeshStandardMaterial({
      color: 0x38e8ff,
      emissive: 0x22d3ee,
      emissiveIntensity: 1.8,
      roughness: 0.2,
    });
    const floorRing = new THREE.Mesh(floorRingGeo, floorRingMat);
    floorRing.rotation.x = Math.PI * 0.5;
    floorRing.position.y = 0.02;
    this.group.add(floorRing);

    for (const def of SLOT_LAYOUT) {
      const colGeo = new THREE.CylinderGeometry(1.08, 1.18, def.height, 36);
      const colMat = new THREE.MeshStandardMaterial({
        color: def.color,
        roughness: 0.24,
        metalness: 0.55,
      });
      const colMesh = new THREE.Mesh(colGeo, colMat);
      colMesh.position.set(def.x, def.height * 0.5, 0);
      colMesh.receiveShadow = true;
      colMesh.castShadow = true;
      this.group.add(colMesh);

      const capGeo = new THREE.TorusGeometry(1.06, 0.04, 10, 48);
      const capMat = new THREE.MeshStandardMaterial({
        color: def.ring,
        emissive: def.ring,
        emissiveIntensity: 1.1,
        roughness: 0.2,
      });
      const capMesh = new THREE.Mesh(capGeo, capMat);
      capMesh.rotation.x = Math.PI * 0.5;
      capMesh.position.set(def.x, def.height + 0.02, 0);
      this.group.add(capMesh);

      const anchor = new THREE.Group();
      anchor.position.set(def.x, def.height + 0.02, 0);
      anchor.rotation.y = def.rank === 1 ? 0 : def.x < 0 ? 0.28 : -0.28;
      this.group.add(anchor);
      this.slots.set(def.rank, {
        anchor,
        modelRoot: null,
        mixer: null,
        hatObj: null,
        sig: '',
      });
    }

    // Celebratory floating confetti points
    this.confettiPositions = new Float32Array(CONFETTI_COUNT * 3);
    this.confettiSpeeds = new Float32Array(CONFETTI_COUNT);
    const colors = new Float32Array(CONFETTI_COUNT * 3);
    const palette = [0xfacc15, 0x38e8ff, 0xff5ac8, 0x40d6a0, 0xfb923c, 0xffffff];
    const tmpColor = new THREE.Color();
    for (let i = 0; i < CONFETTI_COUNT; i++) {
      this.confettiPositions[i * 3] = (Math.random() - 0.5) * 8.5;
      this.confettiPositions[i * 3 + 1] = 0.6 + Math.random() * 5.2;
      this.confettiPositions[i * 3 + 2] = (Math.random() - 0.5) * 5.2;
      this.confettiSpeeds[i] = 0.55 + Math.random() * 0.85;
      tmpColor.setHex(palette[i % palette.length]!);
      colors[i * 3] = tmpColor.r;
      colors[i * 3 + 1] = tmpColor.g;
      colors[i * 3 + 2] = tmpColor.b;
    }
    const confettiGeo = new THREE.BufferGeometry();
    confettiGeo.setAttribute('position', new THREE.BufferAttribute(this.confettiPositions, 3));
    confettiGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const confettiMat = new THREE.PointsMaterial({
      size: 0.16,
      vertexColors: true,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
    });
    this.confettiPoints = new THREE.Points(confettiGeo, confettiMat);
    this.group.add(this.confettiPoints);

    this.keyLight = new THREE.SpotLight(0xfff6dc, 34, 24, Math.PI * 0.36, 0.5, 1.1);
    this.keyLight.position.set(2.4, 7.2, 6.4);
    this.keyLight.target.position.set(0, 1.4, 0);
    this.keyLight.castShadow = true;
    this.keyLight.shadow.mapSize.set(1024, 1024);
    this.group.add(this.keyLight);
    this.group.add(this.keyLight.target);

    this.rimLight = new THREE.PointLight(0x67e8f9, 12, 16, 1.2);
    this.rimLight.position.set(-4.0, 3.6, -3.5);
    this.group.add(this.rimLight);
  }

  setTheme(preset: string): void {
    if (preset === 'neon_night') {
      this.rimLight.color.setHex(0xff5ac8);
      this.rimLight.intensity = 16;
    } else if (preset === 'space_orbit') {
      this.rimLight.color.setHex(0x38bdf8);
      this.rimLight.intensity = 18;
    } else {
      this.rimLight.color.setHex(0x7dd3fc);
      this.rimLight.intensity = 10;
    }
  }

  configure(active: boolean, entries: readonly PodiumRacerEntry[]): void {
    this.group.visible = active;
    if (!active || this.disposed) return;
    const seq = ++this.loadSeq;
    const top3 = entries.filter((entry) => entry.rank >= 1 && entry.rank <= 3);
    const byRank = new Map<number, PodiumRacerEntry>();
    for (const e of top3) byRank.set(e.rank, e);
    for (const def of SLOT_LAYOUT) {
      const slot = this.slots.get(def.rank)!;
      const entry = byRank.get(def.rank);
      if (!entry) {
        this.clearSlot(slot);
        continue;
      }
      const sig = `${entry.playerId}|${entry.vehicleId}|${entry.color}|${entry.hatId ?? ''}`;
      if (slot.sig === sig && slot.modelRoot) continue;
      slot.sig = sig;
      void this.buildSlotModel(slot, entry, seq);
    }
  }

  private async buildSlotModel(slot: PodiumSlot, entry: PodiumRacerEntry, seq: number): Promise<void> {
    try {
      if (!this.assetManager.hasVehicle(entry.vehicleId)) {
        await this.assetManager.loadVehicle(entry.vehicleId);
      }
      if (this.disposed || seq !== this.loadSeq) return;
      const asset = this.assetManager.getVehicleTemplate(entry.vehicleId);
      this.clearSlotModel(slot);
      const clone = cloneSkeleton(asset.scene);
      hideMechaPlaceholderNodes(clone, entry.vehicleId);
      clone.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (mesh.isMesh) {
          mesh.castShadow = true;
          mesh.receiveShadow = true;
        }
      });
      this.applyColor(clone, entry.color, entry.vehicleId);
      slot.modelRoot = clone;
      slot.anchor.add(clone);

      const mixer = new THREE.AnimationMixer(clone);
      const clip =
        asset.gltf.animations.find((c) => c.name === 'Celebrate') ??
        asset.gltf.animations.find((c) => c.name === 'Pedal_Sit') ??
        asset.gltf.animations[0];
      if (clip) {
        const action = mixer.clipAction(clip);
        action.setLoop(THREE.LoopRepeat, Infinity);
        action.play();
      }
      slot.mixer = mixer;

      if (entry.hatId) {
        if (!this.assetManager.hasProp(entry.hatId)) {
          await this.assetManager.loadProp(entry.hatId);
        }
        if (this.disposed || seq !== this.loadSeq || slot.modelRoot !== clone) return;
        const mount = clone.getObjectByName('Mount_Hat');
        if (mount) {
          const hat = this.assetManager.getPropTemplate(entry.hatId).scene.clone(true);
          hat.traverse((obj) => {
            const m = obj as THREE.Mesh;
            if (m.isMesh) {
              m.castShadow = true;
              m.receiveShadow = true;
            }
          });
          mount.add(hat);
          slot.hatObj = hat;
        }
      }
    } catch (error) {
      console.warn('[PodiumShowcase] failed to load rider model', error);
    }
  }

  private applyColor(root: THREE.Object3D, hex: string, vehicleId: string): void {
    const isMecha = isMechaVehicle(vehicleId);
    const frameMat = this.assetManager.cloneTeamMaterial(hex, 'frame');
    const riderMat = this.assetManager.cloneTeamMaterial(hex, 'rider');
    root.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;
      const looksRider = !isMecha && /rider/i.test(mesh.name ?? '');
      const swap = (m: THREE.Material): THREE.Material => {
        const n = m.name ?? '';
        if (n.includes('TeamFabric')) return riderMat;
        if (n.includes('TeamColor')) return looksRider ? riderMat : frameMat;
        return m;
      };
      mesh.material = Array.isArray(mesh.material) ? mesh.material.map(swap) : swap(mesh.material);
    });
  }

  private clearSlotModel(slot: PodiumSlot): void {
    if (slot.hatObj) {
      slot.hatObj.removeFromParent();
      slot.hatObj = null;
    }
    if (slot.mixer) {
      slot.mixer.stopAllAction();
      slot.mixer = null;
    }
    if (slot.modelRoot) {
      slot.modelRoot.removeFromParent();
      slot.modelRoot = null;
    }
  }

  private clearSlot(slot: PodiumSlot): void {
    this.clearSlotModel(slot);
    slot.sig = '';
  }

  update(dt: number, anchorPos: THREE.Vector3): void {
    if (!this.group.visible) return;
    this.group.position.copy(anchorPos);
    this.phaseAngle += dt * 0.5;
    for (const [rank, slot] of this.slots.entries()) {
      slot.mixer?.update(dt * 0.85);
      const baseYaw = rank === 1 ? 0 : rank === 2 ? 0.28 : -0.28;
      slot.anchor.rotation.y = baseYaw + Math.sin(this.phaseAngle + rank) * 0.14;
    }
    const posAttr = this.confettiPoints.geometry.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < CONFETTI_COUNT; i++) {
      let y = this.confettiPositions[i * 3 + 1] - this.confettiSpeeds[i] * dt;
      let x = this.confettiPositions[i * 3] + Math.sin(this.phaseAngle * 2.2 + i) * dt * 0.35;
      if (y < 0.2) {
        y = 5.4 + Math.random() * 1.1;
        x = (Math.random() - 0.5) * 8.5;
      }
      this.confettiPositions[i * 3] = x;
      this.confettiPositions[i * 3 + 1] = y;
    }
    posAttr.needsUpdate = true;
  }

  dispose(): void {
    this.disposed = true;
    for (const slot of this.slots.values()) this.clearSlot(slot);
    this.group.traverse((obj) => {
      const m = obj as THREE.Mesh;
      if (m.isMesh || (obj as THREE.Points).isPoints) {
        m.geometry?.dispose();
        if (Array.isArray(m.material)) m.material.forEach((mat) => mat.dispose());
        else m.material?.dispose();
      }
    });
  }
}
