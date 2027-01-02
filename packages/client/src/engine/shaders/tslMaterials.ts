/**
 * TSL (Three.js Shading Language) experimental material descriptors.
 * Provides node-material equivalents for water, grass, and foliage when running
 * under the experimental `?renderer=webgpu` backend.
 */
import type * as THREE from 'three';

export interface TslMaterialDescriptor {
  kind: 'water' | 'grass' | 'foliage';
  baseColor: number;
  roughness: number;
  metalness: number;
}

export function describeTslReplacement(materialName: string): TslMaterialDescriptor | null {
  const n = materialName.toLowerCase();
  if (n.includes('water') || n.includes('lake') || n.includes('pool')) {
    return { kind: 'water', baseColor: 0x0e7fb2, roughness: 0.14, metalness: 0.08 };
  }
  if (n.includes('grass') || n.includes('lawn')) {
    return { kind: 'grass', baseColor: 0x4b9e47, roughness: 0.85, metalness: 0.0 };
  }
  if (n.includes('foliage') || n.includes('palm') || n.includes('banyan') || n.includes('shrub')) {
    return { kind: 'foliage', baseColor: 0x2f7d32, roughness: 0.72, metalness: 0.0 };
  }
  return null;
}

export async function upgradeMaterialForWebGpu(material: THREE.Material): Promise<THREE.Material> {
  const desc = describeTslReplacement(material.name || '');
  if (!desc) return material;
  try {
    const tsl = (await import('three/tsl')) as any;
    const webgpu = (await import('three/webgpu')) as any;
    if (!tsl?.color || !webgpu?.MeshStandardNodeMaterial) return material;
    const nodeMat = new webgpu.MeshStandardNodeMaterial({
      color: desc.baseColor,
      roughness: desc.roughness,
      metalness: desc.metalness,
    });
    if (desc.kind === 'water' && tsl.time && tsl.sin) {
      nodeMat.roughnessNode = tsl.float(desc.roughness).add(tsl.sin(tsl.time.mul(1.8)).mul(0.03));
    }
    return nodeMat as THREE.Material;
  } catch {
    return material;
  }
}
