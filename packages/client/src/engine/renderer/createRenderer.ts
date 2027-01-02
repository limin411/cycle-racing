/**
 * Dual-backend renderer factory for Cycle Racing v2.
 *
 * - Default production backend: Three.js WebGLRenderer (WebGL2) for rock-solid
 *   compatibility across PC, iOS Safari, Android Chrome & WeChat WebViews.
 * - Experimental opt-in backend (`?renderer=webgpu` or user setting): dynamically
 *   loads `WebGPURenderer` from `three/webgpu` and automatically falls back to
 *   WebGL2 if WebGPU is unavailable or fails initialization.
 */
import * as THREE from 'three';

export type RendererBackendKind = 'webgl2' | 'webgpu';

export interface RendererCreationResult {
  renderer: THREE.WebGLRenderer;
  kind: RendererBackendKind;
  fellBack: boolean;
  reason?: string;
}

export function resolvePreferredBackend(): RendererBackendKind {
  if (typeof location !== 'undefined') {
    const param = new URLSearchParams(location.search).get('renderer');
    if (param === 'webgpu') return 'webgpu';
    if (param === 'webgl2') return 'webgl2';
  }
  try {
    const saved = localStorage.getItem('cycle_racing_renderer_v2');
    if (saved === 'webgpu') return 'webgpu';
  } catch {
    /* storage blocked */
  }
  return 'webgl2';
}

export function isWebGpuSupported(): boolean {
  return typeof navigator !== 'undefined' && 'gpu' in navigator && Boolean((navigator as any).gpu);
}

export async function createOptimalRenderer(options: {
  preferred: RendererBackendKind;
  antialias: boolean;
}): Promise<RendererCreationResult> {
  if (options.preferred === 'webgpu') {
    if (!isWebGpuSupported()) {
      const fallback = new THREE.WebGLRenderer({
        antialias: options.antialias,
        powerPreference: 'high-performance',
      });
      return {
        renderer: fallback,
        kind: 'webgl2',
        fellBack: true,
        reason: 'navigator.gpu unavailable',
      };
    }
    try {
      // Dynamic import keeps WebGPU code out of default mobile initial bundle
      const webgpuMod = (await import('three/webgpu')) as any;
      if (webgpuMod?.WebGPURenderer) {
        const gpuRenderer = new webgpuMod.WebGPURenderer({
          antialias: options.antialias,
          powerPreference: 'high-performance',
        });
        await gpuRenderer.init();
        return {
          renderer: gpuRenderer as unknown as THREE.WebGLRenderer,
          kind: 'webgpu',
          fellBack: false,
        };
      }
    } catch (err) {
      console.warn('[Renderer] WebGPU init failed, falling back to WebGL2:', err);
      const fallback = new THREE.WebGLRenderer({
        antialias: options.antialias,
        powerPreference: 'high-performance',
      });
      return {
        renderer: fallback,
        kind: 'webgl2',
        fellBack: true,
        reason: err instanceof Error ? err.message : String(err),
      };
    }
  }

  return {
    renderer: new THREE.WebGLRenderer({
      antialias: options.antialias,
      powerPreference: 'high-performance',
    }),
    kind: 'webgl2',
    fellBack: false,
  };
}
