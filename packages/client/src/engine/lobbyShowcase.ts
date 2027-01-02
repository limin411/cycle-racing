/**
 * Live rotating 3D Lobby Showcase turntable displaying the player's currently
 * selected vehicle, team colour and hat floating over a scenic overlook of the
 * selected track.
 */

import * as THREE from 'three';
import { clone as cloneSkeleton } from 'three/examples/jsm/utils/SkeletonUtils.js';

import { isMechaVehicle } from '@cycle-racing/shared';
import type { AssetManager } from './AssetManager';
import { hideMechaPlaceholderNodes } from './VehicleView';

export interface ShowcaseOptions {
  active: boolean;
  vehicleId: string;
  color: string;
  hatId: string | null;
}

export class LobbyShowcase {
  readonly group: THREE.Group;
  private readonly assetManager: AssetManager;
  private readonly modelAnchor: THREE.Group;
  private readonly ringMesh: THREE.Mesh;
  private readonly ringMat: THREE.MeshStandardMaterial;
  private readonly keyLight: THREE.SpotLight;
  private readonly rimLight: THREE.PointLight;

  private modelRoot: THREE.Object3D | null = null;
  private mixer: THREE.AnimationMixer | null = null;
  private currentVehicleId = '';
  private currentColor = '';
  private currentHatId: string | null = null;
  private hatObj: THREE.Object3D | null = null;
  private loadSeq = 0;
  private spinAngle = 0.6;
  private disposed = false;

  constructor(assetManager: AssetManager) {
    this.assetManager = assetManager;
    this.group = new THREE.Group();
    this.group.name = 'LobbyShowcase';
    this.group.visible = false;

    // Sleek glossy stepped circular turntable podium
    const baseGeo = new THREE.CylinderGeometry(1.75, 1.98, 0.24, 48);
    const baseMat = new THREE.MeshStandardMaterial({
      color: 0xf4f7fc,
      roughness: 0.22,
      metalness: 0.15,
    });
    const baseMesh = new THREE.Mesh(baseGeo, baseMat);
    baseMesh.position.y = -0.12;
    baseMesh.receiveShadow = true;
    this.group.add(baseMesh);

    const topGeo = new THREE.CylinderGeometry(1.48, 1.54, 0.08, 48);
    const topMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.18,
      metalness: 0.55,
    });
    const topMesh = new THREE.Mesh(topGeo, topMat);
    topMesh.position.y = 0.02;
    topMesh.receiveShadow = true;
    this.group.add(topMesh);

    const ringGeo = new THREE.TorusGeometry(1.62, 0.045, 14, 64);
    this.ringMat = new THREE.MeshStandardMaterial({
      color: 0x38e8ff,
      emissive: 0x22d3ee,
      emissiveIntensity: 2.2,
      roughness: 0.12,
    });
    this.ringMesh = new THREE.Mesh(ringGeo, this.ringMat);
    this.ringMesh.rotation.x = Math.PI * 0.5;
    this.ringMesh.position.y = 0.02;
    this.group.add(this.ringMesh);

    this.modelAnchor = new THREE.Group();
    this.modelAnchor.position.y = 0.06;
    this.group.add(this.modelAnchor);

    this.keyLight = new THREE.SpotLight(0xfff6e5, 18, 18, Math.PI * 0.28, 0.45, 1.2);
    this.keyLight.position.set(2.8, 4.4, 3.6);
    this.keyLight.target = this.modelAnchor;
    this.keyLight.castShadow = true;
    this.keyLight.shadow.mapSize.set(1024, 1024);
    this.group.add(this.keyLight);

    this.rimLight = new THREE.PointLight(0x67e8f9, 8, 10, 1.4);
    this.rimLight.position.set(-2.6, 2.2, -2.4);
    this.group.add(this.rimLight);
  }

  setTheme(preset: string): void {
    if (preset === 'neon_night') {
      this.ringMat.color.setHex(0x38f0ff);
      this.ringMat.emissive.setHex(0x22d3ee);
      this.ringMat.emissiveIntensity = 3.0;
      this.rimLight.color.setHex(0xff5ac8);
      this.rimLight.intensity = 10;
    } else if (preset === 'space_orbit') {
      this.ringMat.color.setHex(0x38e8ff);
      this.ringMat.emissive.setHex(0x0ea5e9);
      this.ringMat.emissiveIntensity = 3.2;
      this.rimLight.color.setHex(0x7dd3fc);
      this.rimLight.intensity = 14;
    } else {
      this.ringMat.color.setHex(0xfde047);
      this.ringMat.emissive.setHex(0xfacc15);
      this.ringMat.emissiveIntensity = 1.2;
      this.rimLight.color.setHex(0x7dd3fc);
      this.rimLight.intensity = 6;
    }
  }

  configure(opts: ShowcaseOptions): void {
    this.group.visible = opts.active;
    if (!opts.active || this.disposed) return;
    const vehicleChanged = opts.vehicleId && opts.vehicleId !== this.currentVehicleId;
    const colorChanged = opts.color !== this.currentColor;
    const hatChanged = opts.hatId !== this.currentHatId;
    this.currentColor = opts.color;
    this.currentHatId = opts.hatId;

    if (vehicleChanged) {
      this.currentVehicleId = opts.vehicleId;
      void this.rebuildModel(opts.vehicleId, opts.color, opts.hatId);
    } else {
      if (colorChanged && this.modelRoot) this.applyColor(this.modelRoot, opts.color, opts.vehicleId);
      if (hatChanged && this.modelRoot) void this.applyHat(this.modelRoot, opts.hatId);
    }
  }

  /** Force the showcase turntable to rebuild from the currently active asset tier. */
  refreshModel(): void {
    if (this.disposed || !this.currentVehicleId) return;
    void this.rebuildModel(this.currentVehicleId, this.currentColor, this.currentHatId);
  }

  private async rebuildModel(vehicleId: string, color: string, hatId: string | null): Promise<void> {
    const seq = ++this.loadSeq;
    try {
      if (!this.assetManager.hasVehicle(vehicleId)) {
        await this.assetManager.loadVehicle(vehicleId);
      }
      if (this.disposed || seq !== this.loadSeq) return;
      const asset = this.assetManager.getVehicleTemplate(vehicleId);
      this.clearModel();
      const clone = cloneSkeleton(asset.scene);
      hideMechaPlaceholderNodes(clone, vehicleId);
      clone.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (mesh.isMesh) {
          mesh.castShadow = true;
          mesh.receiveShadow = true;
        }
      });
      this.applyColor(clone, color, vehicleId);
      this.modelRoot = clone;
      this.modelAnchor.add(clone);

      const mixer = new THREE.AnimationMixer(clone);
      const sit = asset.gltf.animations.find((c) => c.name === 'Pedal_Sit') ?? asset.gltf.animations[0];
      if (sit) {
        const action = mixer.clipAction(sit);
        action.setLoop(THREE.LoopRepeat, Infinity);
        action.play();
      }
      this.mixer = mixer;
      await this.applyHat(clone, hatId);
    } catch (error) {
      console.warn('[LobbyShowcase] failed to load vehicle', error);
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

  private async applyHat(root: THREE.Object3D, hatId: string | null): Promise<void> {
    if (this.hatObj) {
      this.hatObj.removeFromParent();
      this.hatObj = null;
    }
    if (!hatId) return;
    const seq = this.loadSeq;
    try {
      if (!this.assetManager.hasProp(hatId)) await this.assetManager.loadProp(hatId);
      if (this.disposed || seq !== this.loadSeq || this.currentHatId !== hatId) return;
      const mount = root.getObjectByName('Mount_Hat');
      if (!mount) return;
      const hat = this.assetManager.getPropTemplate(hatId).scene.clone(true);
      hat.traverse((obj) => {
        const m = obj as THREE.Mesh;
        if (m.isMesh) {
          m.castShadow = true;
          m.receiveShadow = true;
        }
      });
      mount.add(hat);
      this.hatObj = hat;
    } catch (error) {
      console.warn('[LobbyShowcase] hat load failed', error);
    }
  }

  private clearModel(): void {
    if (this.hatObj) {
      this.hatObj.removeFromParent();
      this.hatObj = null;
    }
    if (this.mixer) {
      this.mixer.stopAllAction();
      this.mixer = null;
    }
    if (this.modelRoot) {
      this.modelRoot.removeFromParent();
      this.modelRoot = null;
    }
  }

  update(dt: number, anchorPos: THREE.Vector3, lookPos: THREE.Vector3): void {
    if (!this.group.visible) return;
    this.group.position.copy(anchorPos);
    this.spinAngle += dt * 0.55;
    this.modelAnchor.rotation.y = this.spinAngle;
    this.mixer?.update(dt * 0.45);
    this.ringMesh.position.y = 0.02 + Math.sin(this.spinAngle * 2.0) * 0.015;
    void lookPos;
  }

  dispose(): void {
    this.disposed = true;
    this.clearModel();
    this.group.traverse((obj) => {
      const m = obj as THREE.Mesh;
      if (m.isMesh) {
        m.geometry?.dispose();
        if (Array.isArray(m.material)) m.material.forEach((mat) => mat.dispose());
        else m.material?.dispose();
      }
    });
  }
}
