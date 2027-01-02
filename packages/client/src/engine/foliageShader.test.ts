import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import { enhanceShenzhenFoliageMaterial, resolveFoliageTuning } from './foliageShader';
import { enhanceShenzhenGrassMaterial } from './grassShader';

describe('Shenzhen Bay photoreal grass & foliage shaders', () => {
  it('resolves distinct breeze/backlight tuning only for Shenzhen Bay foliage materials', () => {
    expect(resolveFoliageTuning('MAT_Road_SzBay')).toBeNull();
    expect(resolveFoliageTuning('MAT_SzBayPalmBark1')).toBeNull();
    expect(resolveFoliageTuning('MAT_SzBayPalmLeaf1')?.swayAmp).toBeGreaterThan(0.1);
    expect(resolveFoliageTuning('MAT_szbay_banyan_Leaf')?.backlightStrength).toBeGreaterThan(0.2);
    expect(resolveFoliageTuning('MAT_SzBayGrassBlade')?.swayFreq).toBeGreaterThan(1.5);
  });

  it('enhances foliage material idempotently with alphaTest and DoubleSide', () => {
    const mat = new THREE.MeshStandardMaterial({
      name: 'MAT_SzBayPalmLeaf1',
      map: new THREE.DataTexture(new Uint8Array([0, 255, 0, 255]), 1, 1),
    });
    const shared = {
      timeUniform: { value: 0 },
      sunDirection: new THREE.Vector3(0.5, 0.8, 0.3).normalize(),
      sunColor: new THREE.Color(0xfff5de),
    };
    expect(enhanceShenzhenFoliageMaterial(mat, shared)).toBe(true);
    expect(mat.side).toBe(THREE.DoubleSide);
    expect(mat.alphaTest).toBeGreaterThan(0.3);
    expect(mat.userData.szFoliageEnhanced).toBe(true);
    // Idempotent second call
    expect(enhanceShenzhenFoliageMaterial(mat, shared)).toBe(true);
    mat.map?.dispose();
    mat.dispose();
  });

  it('enhances Shenzhen grass material idempotently with world-space anti-tiling', () => {
    const map = new THREE.DataTexture(new Uint8Array([60, 140, 40, 255]), 1, 1);
    const normalMap = new THREE.DataTexture(new Uint8Array([128, 128, 255, 255]), 1, 1);
    const mat = new THREE.MeshStandardMaterial({ name: 'MAT_Grass_SzBay', map, normalMap });
    enhanceShenzhenGrassMaterial(mat, 16);
    expect(mat.userData.szGrassEnhanced).toBe(true);
    expect(map.wrapS).toBe(THREE.RepeatWrapping);
    expect(map.wrapT).toBe(THREE.RepeatWrapping);
    expect(map.anisotropy).toBe(16);
    expect(normalMap.anisotropy).toBe(16);
    expect(mat.normalScale.x).toBeGreaterThan(1.0);
    expect(mat.customProgramCacheKey()).toBe('szbay-grass-v3');
    map.dispose();
    normalMap.dispose();
    mat.dispose();
  });
});
