/**
 * Cascaded Shadow Maps (CSM) controller for large open tracks (`shenzhen_bay`,
 * `sunny_seaside`, `west_lake`, `desert_canyon`, etc.) on desktop high/ultra tiers.
 */
import type * as THREE from 'three';
import { CSM } from 'three/examples/jsm/csm/CSM.js';

export class CsmController {
  private csm: CSM | null = null;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;

  constructor(scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
    this.scene = scene;
    this.camera = camera;
  }

  enable(options: {
    cascades: number;
    maxFar: number;
    shadowMapSize: number;
    lightDirection: THREE.Vector3;
    lightIntensity: number;
  }): void {
    this.dispose();
    try {
      this.csm = new CSM({
        maxFar: options.maxFar,
        cascades: options.cascades,
        mode: 'practical',
        parent: this.scene,
        shadowMapSize: options.shadowMapSize,
        lightDirection: options.lightDirection.clone().normalize(),
        lightIntensity: options.lightIntensity,
        camera: this.camera,
      });
      this.csm.fade = true;
    } catch (err) {
      console.warn('[CsmController] unavailable:', err);
      this.csm = null;
    }
  }

  setupMaterial(material: THREE.Material): void {
    if (this.csm) {
      try {
        this.csm.setupMaterial(material);
      } catch {
        /* ignore unsupported custom shader materials */
      }
    }
  }

  update(): void {
    this.csm?.update();
  }

  updateFrustums(): void {
    this.csm?.updateFrustums();
  }

  dispose(): void {
    if (this.csm) {
      try {
        this.csm.remove();
        this.csm.dispose();
      } catch {
        /* ignore */
      }
      this.csm = null;
    }
  }
}
