/**
 * Client asset loading, caching and shared-material management.
 *
 * - Uses the locally bundled MeshoptDecoder (zero CDN dependencies).
 * - Replaces every `MAT_Palette` material from every loaded GLB with ONE global
 *   singleton MeshStandardMaterial whose palette texture uses NearestFilter
 *   with mipmaps disabled (no colour bleeding between palette cells).
 * - Provides cached per-colour team material clones for `MAT_TeamColor`.
 * - Collects unique `MAT_BoostPad` textures and scrolls their UV offset.
 */

import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

import type { AssetCatalog, TrackMeta } from '@cycle-racing/shared';

import { createPaletteOrmTexture, enhancePaletteMaterial } from './paletteMaterial';

export interface VehicleManifestAnimation {
  duration: number;
  loop: boolean;
  baseSpeedRef?: number;
}

export interface VehicleManifest {
  schemaVersion: number;
  id: string;
  displayName: string;
  modelFile: string;
  stats: { triangles: number; bones: number };
  metrics: {
    wheelRadiusFront: number;
    wheelRadiusRear: number;
    wheelbase: number;
    crankCenter: number[];
    length: number;
    height: number;
  };
  nodes: {
    root: string;
    wheelFront: string;
    wheelRear: string;
    forkHandlebar: string;
    crankset: string;
    mountHat: string;
    mountFxBoost: string;
  };
  teamColorMaterial: string;
  animations: Record<string, VehicleManifestAnimation>;
}

export interface VehicleAsset {
  id: string;
  manifest: VehicleManifest;
  scene: THREE.Group;
  gltf: GLTF;
  teamColorMaterialName: string;
}

export interface TrackAsset {
  id: string;
  meta: TrackMeta;
  scene: THREE.Group;
  gltf: GLTF;
}

export interface PropAsset {
  id: string;
  scene: THREE.Group;
  gltf: GLTF;
}

export interface AssetManagerOptions {
  /** Optional base URL prefix for asset fetches (defaults to same origin). */
  baseUrl?: string;
}

async function fetchJson<T>(url: string): Promise<T> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Failed to fetch ${url}: ${response.status} ${response.statusText}`);
  }
  return (await response.json()) as T;
}

function normalizeHexColor(hexColor: string): string {
  const trimmed = (hexColor || '').trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(trimmed)) return trimmed;
  if (/^[0-9a-f]{6}$/.test(trimmed)) return `#${trimmed}`;
  return '#e63946';
}

function materialNameIncludes(material: THREE.Material | undefined | null, marker: string): boolean {
  return Boolean(material && (material.name ?? '').includes(marker));
}

export class AssetManager {
  private readonly baseUrl: string;
  private readonly loader: GLTFLoader;

  private catalog: AssetCatalog | null = null;
  private paletteMaterial: THREE.MeshStandardMaterial | null = null;
  private paletteOrmTexture: THREE.DataTexture | null = null;
  private teamColorBase: THREE.MeshStandardMaterial | null = null;
  private teamFabricBase: THREE.MeshStandardMaterial | null = null;
  private readonly teamColorClones = new Map<string, THREE.MeshStandardMaterial>();
  private readonly boostPadTextures: THREE.Texture[] = [];
  private readonly paletteTimeUniform = { value: 0 };
  private readonly paletteDetailEnabledUniform = { value: 1 };

  private readonly vehicles = new Map<string, VehicleAsset>();
  private readonly tracks = new Map<string, TrackAsset>();
  private readonly props = new Map<string, PropAsset>();
  private readonly loading = new Map<string, Promise<unknown>>();
  private maxAnisotropy = 1;
  private disposed = false;

  constructor(options: AssetManagerOptions = {}) {
    this.baseUrl = (options.baseUrl ?? '').replace(/\/+$/, '');
    this.loader = new GLTFLoader();
    // Local bundled WASM decoder — never loaded from an external CDN.
    this.loader.setMeshoptDecoder(MeshoptDecoder);
  }

  /** Set renderer max texture anisotropy so PBR road/facade maps stay crisp at grazing angles. */
  setMaxAnisotropy(anisotropy: number): void {
    this.maxAnisotropy = Math.max(1, Math.min(16, Math.floor(anisotropy) || 1));
  }

  private url(assetPath: string): string {
    const path = assetPath.startsWith('/') ? assetPath : `/${assetPath}`;
    return `${this.baseUrl}${path}`;
  }

  // -------------------------------------------------------------------------
  // Catalog
  // -------------------------------------------------------------------------

  async loadCatalog(): Promise<AssetCatalog> {
    if (this.catalog) return this.catalog;
    const pending = this.loading.get('catalog') as Promise<AssetCatalog> | undefined;
    if (pending) return pending;
    const promise = fetchJson<AssetCatalog>(this.url('/assets/catalog.json'))
      .then((catalog) => {
        this.catalog = catalog;
        return catalog;
      })
      .finally(() => {
        this.loading.delete('catalog');
      });
    this.loading.set('catalog', promise);
    return promise;
  }

  getCatalog(): AssetCatalog {
    if (!this.catalog) {
      throw new Error('AssetManager: catalog is not loaded yet; await loadCatalog() first');
    }
    return this.catalog;
  }

  hasCatalog(): boolean {
    return this.catalog !== null;
  }

  // -------------------------------------------------------------------------
  // Vehicles / tracks / props
  // -------------------------------------------------------------------------

  async loadVehicle(id: string): Promise<VehicleAsset> {
    const existing = this.vehicles.get(id);
    if (existing) return existing;
    const key = `vehicle:${id}`;
    const pending = this.loading.get(key) as Promise<VehicleAsset> | undefined;
    if (pending) return pending;

    const promise = (async (): Promise<VehicleAsset> => {
      const catalog = await this.loadCatalog();
      const entry = catalog.vehicles.find((vehicle) => vehicle.id === id);
      if (!entry) throw new Error(`AssetManager: unknown vehicle id "${id}"`);
      const [manifest, gltf] = await Promise.all([
        fetchJson<VehicleManifest>(this.url(entry.manifestUrl)),
        this.loader.loadAsync(this.url(entry.modelUrl)),
      ]);
      this.processGltf(gltf);
      this.captureTeamColorBase(gltf);
      const asset: VehicleAsset = {
        id,
        manifest,
        scene: gltf.scene,
        gltf,
        teamColorMaterialName: manifest.teamColorMaterial || 'MAT_TeamColor',
      };
      this.vehicles.set(id, asset);
      return asset;
    })().finally(() => {
      this.loading.delete(key);
    });
    this.loading.set(key, promise);
    return promise;
  }

  async loadTrack(id: string): Promise<TrackAsset> {
    const existing = this.tracks.get(id);
    if (existing) return existing;
    const key = `track:${id}`;
    const pending = this.loading.get(key) as Promise<TrackAsset> | undefined;
    if (pending) return pending;

    const promise = (async (): Promise<TrackAsset> => {
      const catalog = await this.loadCatalog();
      const entry = catalog.tracks.find((track) => track.id === id);
      if (!entry) throw new Error(`AssetManager: unknown track id "${id}"`);
      const [meta, gltf] = await Promise.all([
        fetchJson<TrackMeta>(this.url(entry.metaUrl)),
        this.loader.loadAsync(this.url(entry.modelUrl)),
      ]);
      this.processGltf(gltf);
      const asset: TrackAsset = { id, meta, scene: gltf.scene, gltf };
      this.tracks.set(id, asset);
      return asset;
    })().finally(() => {
      this.loading.delete(key);
    });
    this.loading.set(key, promise);
    return promise;
  }

  async loadProp(id: string): Promise<PropAsset> {
    const existing = this.props.get(id);
    if (existing) return existing;
    const key = `prop:${id}`;
    const pending = this.loading.get(key) as Promise<PropAsset> | undefined;
    if (pending) return pending;

    const promise = (async (): Promise<PropAsset> => {
      const catalog = await this.loadCatalog();
      const entries = [
        ...catalog.props.items,
        ...catalog.props.hats,
        ...catalog.props.decor,
      ];
      const entry = entries.find((prop) => prop.id === id);
      if (!entry) throw new Error(`AssetManager: unknown prop id "${id}"`);
      const gltf = await this.loader.loadAsync(this.url(entry.modelUrl));
      this.processGltf(gltf);
      const asset: PropAsset = { id, scene: gltf.scene, gltf };
      this.props.set(id, asset);
      return asset;
    })().finally(() => {
      this.loading.delete(key);
    });
    this.loading.set(key, promise);
    return promise;
  }

  hasVehicle(id: string): boolean {
    return this.vehicles.has(id);
  }

  hasTrack(id: string): boolean {
    return this.tracks.has(id);
  }

  hasProp(id: string): boolean {
    return this.props.has(id);
  }

  getVehicleTemplate(id: string): VehicleAsset {
    const asset = this.vehicles.get(id);
    if (!asset) throw new Error(`AssetManager: vehicle "${id}" is not loaded yet`);
    return asset;
  }

  getTrackAsset(id: string): TrackAsset {
    const asset = this.tracks.get(id);
    if (!asset) throw new Error(`AssetManager: track "${id}" is not loaded yet`);
    return asset;
  }

  getPropTemplate(id: string): PropAsset {
    const asset = this.props.get(id);
    if (!asset) throw new Error(`AssetManager: prop "${id}" is not loaded yet`);
    return asset;
  }

  // -------------------------------------------------------------------------
  // Material processing
  // -------------------------------------------------------------------------

  private processGltf(gltf: GLTF): void {
    gltf.scene.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh) return;
      const source = mesh.material;
      if (Array.isArray(source)) {
        mesh.material = source.map((material) => this.processMaterial(material));
      } else if (source) {
        const next = this.processMaterial(source);
        if (next !== source) mesh.material = next;
      }
    });
  }

  private processMaterial(material: THREE.Material): THREE.Material {
    const std = material as THREE.MeshStandardMaterial;
    if (std.isMeshStandardMaterial && !materialNameIncludes(material, 'MAT_Palette')) {
      for (const tex of [std.map, std.normalMap, std.roughnessMap, std.metalnessMap, std.emissiveMap]) {
        if (tex) {
          tex.anisotropy = this.maxAnisotropy;
          tex.needsUpdate = true;
        }
      }
    }
    if (materialNameIncludes(material, 'MAT_Palette')) {
      const singleton = this.ensurePaletteMaterial(material);
      if (material !== singleton) material.dispose();
      return singleton;
    }
    if (materialNameIncludes(material, 'MAT_BoostPad')) {
      const standard = material as THREE.MeshStandardMaterial;
      const texture = standard.emissiveMap ?? standard.map ?? null;
      if (texture) {
        texture.wrapS = THREE.RepeatWrapping;
        texture.wrapT = THREE.RepeatWrapping;
        texture.needsUpdate = true;
        if (!this.boostPadTextures.some((existing) => existing.uuid === texture.uuid)) {
          this.boostPadTextures.push(texture);
        }
      }
      return material;
    }
    if (materialNameIncludes(material, 'MAT_TeamFabric')) {
      if (!this.teamFabricBase && (material as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
        this.teamFabricBase = material as THREE.MeshStandardMaterial;
      }
      return material;
    }
    if (materialNameIncludes(material, 'MAT_TeamColor')) {
      if (!this.teamColorBase && (material as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
        this.teamColorBase = material as THREE.MeshStandardMaterial;
      }
      return material;
    }
    return material;
  }

  private ensurePaletteMaterial(source: THREE.Material): THREE.MeshStandardMaterial {
    if (this.paletteMaterial) return this.paletteMaterial;
    const sr = source as THREE.MeshStandardMaterial;
    const material = (
      sr.isMeshStandardMaterial ? sr.clone() : new THREE.MeshStandardMaterial()
    ) as THREE.MeshStandardMaterial;
    material.name = 'MAT_Palette';
    if (!sr.isMeshStandardMaterial) {
      material.roughness = 0.85;
      material.metalness = 0;
    }
    const map = material.map;
    if (map) {
      map.magFilter = THREE.NearestFilter;
      map.minFilter = THREE.NearestFilter;
      map.generateMipmaps = false;
      map.colorSpace = THREE.SRGBColorSpace;
      map.needsUpdate = true;
    }
    const orm = createPaletteOrmTexture(map ?? null);
    this.paletteOrmTexture?.dispose();
    this.paletteOrmTexture = orm;
    enhancePaletteMaterial(material, orm, {
      timeUniform: this.paletteTimeUniform,
      detailEnabledUniform: this.paletteDetailEnabledUniform,
    });
    material.needsUpdate = true;
    material.userData.isGlobalPalette = true;
    this.paletteMaterial = material;
    return material;
  }

  private captureTeamColorBase(gltf: GLTF): void {
    if (this.teamColorBase && this.teamFabricBase) return;
    gltf.scene.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh) return;
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const material of materials) {
        if (!material || !(material as THREE.MeshStandardMaterial).isMeshStandardMaterial) continue;
        if (!this.teamColorBase && materialNameIncludes(material, 'MAT_TeamColor')) {
          this.teamColorBase = material as THREE.MeshStandardMaterial;
        } else if (!this.teamFabricBase && materialNameIncludes(material, 'MAT_TeamFabric')) {
          this.teamFabricBase = material as THREE.MeshStandardMaterial;
        }
      }
    });
  }

  /** Global singleton palette material shared by every loaded GLB. */
  getPaletteMaterial(): THREE.MeshStandardMaterial {
    if (!this.paletteMaterial) {
      throw new Error('AssetManager: palette material has not been initialised (load an asset first)');
    }
    return this.paletteMaterial;
  }

  getPaletteMap(): THREE.Texture | null {
    return this.paletteMaterial?.map ?? null;
  }

  /**
   * Cached per-colour team material.  `frame` is a glossy paint (with clearcoat
   * when present in the source GLB); `rider` is a matte fabric jersey/helmet.
   */
  cloneTeamMaterial(hexColor: string, role: 'frame' | 'rider' = 'frame'): THREE.MeshStandardMaterial {
    const normalized = normalizeHexColor(hexColor);
    const key = `${role}:${normalized}`;
    const cached = this.teamColorClones.get(key);
    if (cached) return cached;
    const base = role === 'rider' ? (this.teamFabricBase ?? this.teamColorBase) : this.teamColorBase;
    const clone = base
      ? (base.clone() as THREE.MeshStandardMaterial)
      : new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.45, metalness: 0 });
    clone.name = role === 'rider' ? 'MAT_TeamFabric' : 'MAT_TeamColor';
    try {
      clone.color.set(normalized);
    } catch {
      clone.color.set('#e63946');
    }
    if (role === 'rider') {
      clone.roughness = 0.62;
      clone.metalness = 0;
      clone.envMapIntensity = 0.55;
      const physical = clone as THREE.MeshPhysicalMaterial;
      if (typeof physical.clearcoat === 'number') physical.clearcoat = 0;
    } else {
      clone.roughness = 0.24;
      clone.metalness = 0.18;
      clone.envMapIntensity = 1.3;
    }
    clone.needsUpdate = true;
    this.teamColorClones.set(key, clone);
    return clone;
  }

  /** Advance animated palette details (water ripples) in seconds. */
  setPaletteTime(seconds: number): void {
    this.paletteTimeUniform.value = Number.isFinite(seconds) ? seconds : 0;
  }

  /** Toggle procedural palette detail injection (disabled on the low tier). */
  setPaletteDetailEnabled(enabled: boolean): void {
    this.paletteDetailEnabledUniform.value = enabled ? 1 : 0;
  }

  getBoostPadTextures(): readonly THREE.Texture[] {
    return this.boostPadTextures;
  }

  /** Scroll every boost-pad texture along V (keep RepeatWrapping set). */
  scrollBoostPads(dt: number, speed = 1): void {
    if (!(dt > 0) || this.boostPadTextures.length === 0) return;
    for (const texture of this.boostPadTextures) {
      texture.wrapS = THREE.RepeatWrapping;
      texture.wrapT = THREE.RepeatWrapping;
      let next = texture.offset.y + dt * speed;
      next %= 1;
      if (next < 0) next += 1;
      texture.offset.y = next;
    }
  }

  // -------------------------------------------------------------------------
  // Disposal
  // -------------------------------------------------------------------------

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    const disposedMaterials = new Set<THREE.Material>();
    const disposeMaterial = (material: THREE.Material): void => {
      if (disposedMaterials.has(material)) return;
      disposedMaterials.add(material);
      const standard = material as THREE.MeshStandardMaterial;
      const seenTex = new Set<THREE.Texture>();
      for (const tex of [
        standard.map,
        standard.normalMap,
        standard.roughnessMap,
        standard.metalnessMap,
        standard.emissiveMap,
      ]) {
        if (tex && !seenTex.has(tex)) {
          seenTex.add(tex);
          tex.dispose();
        }
      }
      material.dispose();
    };
    const scenes: THREE.Group[] = [
      ...[...this.vehicles.values()].map((asset) => asset.scene),
      ...[...this.tracks.values()].map((asset) => asset.scene),
      ...[...this.props.values()].map((asset) => asset.scene),
    ];
    for (const scene of scenes) {
      scene.traverse((object) => {
        const mesh = object as THREE.Mesh;
        if (!mesh.isMesh) return;
        mesh.geometry?.dispose();
        const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const material of materials) if (material) disposeMaterial(material);
      });
    }
    for (const clone of this.teamColorClones.values()) disposeMaterial(clone);
    if (this.paletteMaterial) disposeMaterial(this.paletteMaterial);
    this.paletteOrmTexture?.dispose();
    this.paletteOrmTexture = null;
    for (const texture of this.boostPadTextures) texture.dispose();
    this.teamColorClones.clear();
    this.boostPadTextures.length = 0;
    this.vehicles.clear();
    this.tracks.clear();
    this.props.clear();
    this.paletteMaterial = null;
    this.teamColorBase = null;
    this.teamFabricBase = null;
  }
}
