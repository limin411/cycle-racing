/**
 * Next-gen merged post-processing pipeline using `pmndrs/postprocessing` + `n8ao`.
 *
 * Replaces Three.js's multi-pass EffectComposer with fused uber-passes:
 *   - low:    direct render (zero post-fx overhead)
 *   - medium: BloomEffect + FXAAEffect + ToneMappingEffect (mobile 60 FPS)
 *   - high:   BloomEffect + SMAAEffect + ToneMappingEffect
 *   - ultra:  N8AOPostPass (half-res) + BloomEffect + SMAAEffect + ToneMappingEffect
 */

import { N8AOPostPass } from 'n8ao';
import {
  BlendFunction,
  BloomEffect,
  EffectComposer,
  EffectPass,
  FXAAEffect,
  RenderPass,
  SMAAEffect,
  SMAAPreset,
  ToneMappingEffect,
  ToneMappingMode,
} from 'postprocessing';
import * as THREE from 'three';

export type PostFxQuality = 'low' | 'medium' | 'high' | 'ultra';

export class PostFxPipeline {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private composer: EffectComposer | null = null;
  private n8aoPass: N8AOPostPass | null = null;
  private quality: PostFxQuality = 'low';
  private enabled = false;

  constructor(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
  }

  configure(quality: PostFxQuality, isMobile: boolean): void {
    this.dispose();
    this.quality = quality;
    if (quality === 'low') {
      this.enabled = false;
      return;
    }

    try {
      const composer = new EffectComposer(this.renderer, {
        frameBufferType: THREE.HalfFloatType,
        multisampling: 0,
      });
      composer.addPass(new RenderPass(this.scene, this.camera));

      // Desktop ultra enables N8AO contact shadows for deep architectural grounding
      if (quality === 'ultra' && !isMobile) {
        const ao = new N8AOPostPass(this.scene, this.camera, window.innerWidth, window.innerHeight);
        ao.configuration.aoRadius = 2.6;
        ao.configuration.intensity = 1.4;
        ao.configuration.distanceFalloff = 0.85;
        ao.configuration.halfRes = true;
        composer.addPass(ao);
        this.n8aoPass = ao;
      }

      const bloom = new BloomEffect({
        blendFunction: BlendFunction.ADD,
        mipmapBlur: true,
        luminanceThreshold: quality === 'ultra' ? 0.92 : 1.0,
        intensity: quality === 'medium' ? 0.25 : 0.36,
      });

      const aaEffect =
        isMobile || quality === 'medium'
          ? new FXAAEffect()
          : new SMAAEffect({ preset: quality === 'ultra' ? SMAAPreset.HIGH : SMAAPreset.MEDIUM });

      const tone = new ToneMappingEffect({ mode: ToneMappingMode.NEUTRAL });

      composer.addPass(new EffectPass(this.camera, bloom, aaEffect, tone));
      this.composer = composer;
      this.enabled = true;
    } catch (err) {
      console.warn('[PostFxPipeline] unavailable, falling back to direct render:', err);
      this.dispose();
    }
  }

  setSize(width: number, height: number): void {
    if (!this.composer) return;
    this.composer.setSize(width, height);
    if (this.n8aoPass) {
      this.n8aoPass.setSize(width, height);
    }
  }

  render(deltaSec: number): boolean {
    if (!this.enabled || !this.composer) return false;
    this.composer.render(deltaSec);
    return true;
  }

  getQuality(): PostFxQuality {
    return this.quality;
  }

  dispose(): void {
    if (this.n8aoPass) {
      this.n8aoPass.dispose?.();
      this.n8aoPass = null;
    }
    if (this.composer) {
      this.composer.dispose();
      this.composer = null;
    }
    this.enabled = false;
  }
}
