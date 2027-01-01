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
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

import type { AssetCatalog, TrackMeta } from '@cycle-racing/shared';

import { createPaletteOrmTexture, enhancePaletteMaterial } from './paletteMaterial';
import {
  IndexedDbHdAssetCache,
  type HdAssetCacheStore,
  type HdCacheStats,
} from './hdAssetCache';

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
  /** Optional persistent cache store for HD binaries (defaults to IndexedDB; pass null to disable). */
  hdCache?: HdAssetCacheStore | null;
}

export interface HdAssetRecord {
  id: string;
  modelUrl: string;
  sizeBytes: number;
  sha256: string;
  version: string;
  displayName?: string;
  manifestUrl?: string;
  metaUrl?: string;
  triangles?: number;
  totalLength?: number;
  defaultLaps?: number;
  skyPreset?: string;
}

export interface HdSharedTextureRecord {
  url: string;
  sizeBytes: number;
  sha256: string;
  version: string;
  mimeType: string;
  colorSpace: 'srgb' | 'linear';
}

export interface HdAssetCatalog {
  schemaVersion: number;
  profile: string;
  generatedAt: string;
  textures?: Record<string, HdSharedTextureRecord>;
  vehicles: HdAssetRecord[];
  tracks: HdAssetRecord[];
  props: {
    items: HdAssetRecord[];
    hats: HdAssetRecord[];
    decor: HdAssetRecord[];
  };
}

interface HdTextureBinding {
  name: string;
  channel?: number;
  offset?: [number, number];
  repeat?: [number, number];
  rotation?: number;
  normalScale?: number;
  wrapS?: number;
  wrapT?: number;
  bindMetalness?: boolean;
}

type HdTextureSlot = 'map' | 'normalMap' | 'roughnessMap';

export interface HdDownloadProgress {
  assetId: string;
  loadedBytes: number;
  totalBytes: number;
}

export interface HdBulkProgress {
  loadedBytes: number;
  totalBytes: number;
  completedCount: number;
  totalCount: number;
  done: boolean;
}

export interface HdPreloadOptions {
  /** Vehicle IDs to download before remaining catalog entries. */
  priorityVehicleIds?: readonly string[];
  /** Track IDs to download before remaining catalog entries. */
  priorityTrackIds?: readonly string[];
  /** Maximum concurrent HD downloads (defaults to 4). */
  concurrency?: number;
  /** Optional cumulative progress listener for this preload call. */
  onProgress?: HdBulkProgressCallback;
}

export interface HdPreloadResult {
  loadedCount: number;
  failedCount: number;
  aborted: boolean;
  totalCount: number;
  totalBytes: number;
}

export interface HdFallbackEvent {
  kind: 'vehicle' | 'track' | 'prop';
  id: string;
  reason: string;
}

export type HdProgressCallback = (progress: HdDownloadProgress) => void;
export type HdBulkProgressCallback = (progress: HdBulkProgress) => void;
export type HdFallbackCallback = (event: HdFallbackEvent) => void;

interface HdManifestItem {
  key: string;
  kind: 'vehicle' | 'track' | 'prop' | 'texture';
  id: string;
  sizeBytes: number;
}

const DEFAULT_HD_PRELOAD_CONCURRENCY = 4;

function createAbortError(message = 'HD asset download aborted'): Error {
  const error = new Error(message);
  error.name = 'AbortError';
  return error;
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}

function appendVersion(url: string, version: string | undefined): string {
  if (!version) return url;
  return `${url}${url.includes('?') ? '&' : '?'}v=${encodeURIComponent(version)}`;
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
  private readonly hdVehicles = new Map<string, VehicleAsset>();
  private readonly hdTracks = new Map<string, TrackAsset>();
  private readonly hdProps = new Map<string, PropAsset>();
  private readonly hdSharedTextures = new Map<string, THREE.Texture>();
  private readonly hdSharedTexturePromises = new Map<string, Promise<THREE.Texture>>();
  private hdGeneration = 0;
  private hdAbortController: AbortController | null = null;
  private readonly hdProgressBytes = new Map<string, { loaded: number; total: number }>();
  private readonly hdCompletedKeys = new Set<string>();
  private readonly hdBulkProgressListeners = new Set<HdBulkProgressCallback>();
  private hdPreloadPromise: Promise<HdPreloadResult> | null = null;
  private hdPreloadGen = -1;
  private readonly hdCache: HdAssetCacheStore | null;
  private hdPrunePromise: Promise<void> | null = null;
  private hdPrunedCatalogRef: HdAssetCatalog | null = null;
  private ktx2Loader: KTX2Loader | null = null;
  private readonly loading = new Map<string, Promise<unknown>>();
  private hdCatalog: HdAssetCatalog | null = null;
  private hdCatalogChecked = false;
  private hdEnabled = false;
  private onHdProgress: HdProgressCallback | null = null;
  private onHdBulkProgress: HdBulkProgressCallback | null = null;
  private onHdFallback: HdFallbackCallback | null = null;
  private maxAnisotropy = 1;
  private disposed = false;

  constructor(options: AssetManagerOptions = {}) {
    this.baseUrl = (options.baseUrl ?? '').replace(/\/+$/, '');
    this.hdCache =
      options.hdCache === undefined ? new IndexedDbHdAssetCache() : options.hdCache;
    this.loader = new GLTFLoader();
    // Local bundled WASM decoder — never loaded from an external CDN.
    this.loader.setMeshoptDecoder(MeshoptDecoder);
  }

  /**
   * Configure the locally bundled Basis/KTX2 transcoder (`/basis/`, zero CDN)
   * and detect GPU compressed-texture support (BC7 / ASTC / ETC2 / S3TC).
   */
  configureKtx2(renderer: THREE.WebGLRenderer): void {
    if (this.ktx2Loader || this.disposed) return;
    if (typeof renderer?.capabilities !== 'object' || typeof renderer?.getContext !== 'function') {
      return;
    }
    const ktx2 = new KTX2Loader();
    ktx2.setTranscoderPath(this.url('/basis/'));
    ktx2.detectSupport(renderer);
    this.ktx2Loader = ktx2;
    this.loader.setKTX2Loader(ktx2);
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
  // Ultra HD optional catalog & controls
  // -------------------------------------------------------------------------

  setHdCallbacks(callbacks: {
    onProgress?: HdProgressCallback | null;
    onBulkProgress?: HdBulkProgressCallback | null;
    onFallback?: HdFallbackCallback | null;
  }): void {
    this.onHdProgress = callbacks.onProgress ?? null;
    this.onHdBulkProgress = callbacks.onBulkProgress ?? null;
    this.onHdFallback = callbacks.onFallback ?? null;
  }

  setHdEnabled(enabled: boolean): void {
    if (this.hdEnabled === enabled) {
      if (enabled && (!this.hdAbortController || this.hdAbortController.signal.aborted)) {
        this.hdAbortController = new AbortController();
        this.seedHdProgress();
      }
      return;
    }
    this.hdEnabled = enabled;
    if (enabled) {
      this.hdAbortController = new AbortController();
      this.seedHdProgress();
    } else {
      this.hdGeneration += 1;
      this.hdAbortController?.abort();
      this.hdAbortController = null;
      this.hdPreloadPromise = null;
      this.hdPreloadGen = -1;
    }
  }

  private isHdGenerationCurrent(gen: number): boolean {
    return !this.disposed && this.hdEnabled && gen === this.hdGeneration;
  }

  private getHdAbortSignal(): AbortSignal {
    if (!this.hdAbortController || this.hdAbortController.signal.aborted) {
      this.hdAbortController = new AbortController();
    }
    return this.hdAbortController.signal;
  }

  private listHdManifestItems(): HdManifestItem[] {
    if (!this.hdCatalog) return [];
    const items: HdManifestItem[] = [];
    const seen = new Set<string>();
    const add = (kind: HdManifestItem['kind'], id: string, sizeBytes: number): void => {
      const key = `${kind}:${id}`;
      if (seen.has(key)) return;
      seen.add(key);
      items.push({ key, kind, id, sizeBytes: Math.max(0, Number(sizeBytes) || 0) });
    };
    for (const vehicle of this.hdCatalog.vehicles) {
      if (this.catalog && !this.catalog.vehicles.some((entry) => entry.id === vehicle.id)) continue;
      add('vehicle', vehicle.id, vehicle.sizeBytes);
    }
    for (const track of this.hdCatalog.tracks) {
      if (this.catalog && !this.catalog.tracks.some((entry) => entry.id === track.id)) continue;
      add('track', track.id, track.sizeBytes);
    }
    for (const prop of [
      ...this.hdCatalog.props.items,
      ...this.hdCatalog.props.hats,
      ...this.hdCatalog.props.decor,
    ]) {
      add('prop', prop.id, prop.sizeBytes);
    }
    for (const [name, entry] of Object.entries(this.hdCatalog.textures ?? {})) {
      add('texture', name, entry.sizeBytes);
    }
    return items;
  }

  private isHdItemCached(item: HdManifestItem): boolean {
    if (item.kind === 'vehicle') return this.hdVehicles.has(item.id);
    if (item.kind === 'track') return this.hdTracks.has(item.id);
    if (item.kind === 'prop') return this.hdProps.has(item.id);
    return this.hdSharedTextures.has(item.id);
  }

  private seedHdProgress(): void {
    const items = this.listHdManifestItems();
    const validKeys = new Set<string>();
    for (const item of items) {
      validKeys.add(item.key);
      const cached = this.isHdItemCached(item);
      if (cached) {
        this.hdProgressBytes.set(item.key, { loaded: item.sizeBytes, total: item.sizeBytes });
        this.hdCompletedKeys.add(item.key);
        continue;
      }
      const existing = this.hdProgressBytes.get(item.key);
      const loaded = existing
        ? item.sizeBytes > 0
          ? Math.min(existing.loaded, item.sizeBytes)
          : existing.loaded
        : 0;
      this.hdProgressBytes.set(item.key, { loaded, total: item.sizeBytes });
    }
    for (const key of this.hdProgressBytes.keys()) {
      if (!validKeys.has(key)) this.hdProgressBytes.delete(key);
    }
    for (const key of this.hdCompletedKeys) {
      if (!validKeys.has(key)) this.hdCompletedKeys.delete(key);
    }
  }

  private updateHdItemProgress(
    progressKey: string | undefined,
    loadedBytes: number,
    totalBytes: number,
  ): void {
    if (!progressKey || !this.hdEnabled || !this.hdCatalog) return;
    const existing = this.hdProgressBytes.get(progressKey);
    const total = existing && existing.total > 0 ? existing.total : Math.max(0, totalBytes);
    const clamped = total > 0 ? Math.min(loadedBytes, total) : Math.max(0, loadedBytes);
    const loaded = existing ? Math.max(existing.loaded, clamped) : clamped;
    this.hdProgressBytes.set(progressKey, { loaded, total });
    this.emitHdBulkProgress(false);
  }

  private markHdItemComplete(progressKey: string | undefined): void {
    if (!progressKey || !this.hdEnabled || !this.hdCatalog) return;
    const existing = this.hdProgressBytes.get(progressKey);
    if (existing) {
      this.hdProgressBytes.set(progressKey, {
        loaded: Math.max(existing.loaded, existing.total),
        total: existing.total,
      });
    }
    this.hdCompletedKeys.add(progressKey);
    this.emitHdBulkProgress(false);
  }

  private emitHdBulkProgress(done: boolean): void {
    if (!this.onHdBulkProgress && this.hdBulkProgressListeners.size === 0) return;
    const snapshot = this.getHdBulkProgress(done);
    this.onHdBulkProgress?.(snapshot);
    for (const listener of this.hdBulkProgressListeners) {
      listener(snapshot);
    }
  }

  getHdBulkProgress(doneOverride?: boolean): HdBulkProgress {
    const items = this.listHdManifestItems();
    let loadedBytes = 0;
    let totalBytes = 0;
    let completedCount = 0;
    for (const item of items) {
      const entry = this.hdProgressBytes.get(item.key);
      const cached = this.isHdItemCached(item);
      const total = entry && entry.total > 0 ? entry.total : item.sizeBytes;
      const loaded = cached ? total : entry ? Math.min(entry.loaded, total || entry.loaded) : 0;
      totalBytes += total;
      loadedBytes += loaded;
      if (cached || this.hdCompletedKeys.has(item.key)) completedCount += 1;
    }
    const totalCount = items.length;
    const done = doneOverride ?? (totalCount > 0 && completedCount >= totalCount);
    return {
      loadedBytes: Math.min(loadedBytes, totalBytes || loadedBytes),
      totalBytes,
      completedCount,
      totalCount,
      done,
    };
  }

  getHdTotalBytes(): number {
    return this.getHdBulkProgress().totalBytes;
  }

  /**
   * Download and parse every asset listed in `catalog-hd.json` (vehicles, tracks,
   * items, hats, decor props and any standalone shared KTX2 textures) using a
   * bounded concurrency pool. Aborts cleanly if HD mode is disabled or released.
   */
  async preloadAllHdAssets(options: HdPreloadOptions = {}): Promise<HdPreloadResult> {
    if (options.onProgress) {
      this.hdBulkProgressListeners.add(options.onProgress);
    }
    const detachListener = (): void => {
      if (options.onProgress) this.hdBulkProgressListeners.delete(options.onProgress);
    };

    if (this.disposed || !this.hdEnabled || !this.hdCatalog || !this.isHdAvailable()) {
      detachListener();
      return { loadedCount: 0, failedCount: 0, aborted: false, totalCount: 0, totalBytes: 0 };
    }

    const gen = this.hdGeneration;
    if (this.hdPreloadPromise && this.hdPreloadGen === gen) {
      const current = this.getHdBulkProgress(false);
      options.onProgress?.(current);
      try {
        return await this.hdPreloadPromise;
      } finally {
        detachListener();
      }
    }

    const promise = (async (): Promise<HdPreloadResult> => {
      await this.pruneHdCacheIfNeeded();
      if (!this.isHdGenerationCurrent(gen)) {
        return {
          loadedCount: 0,
          failedCount: 0,
          aborted: true,
          totalCount: 0,
          totalBytes: 0,
        };
      }
      this.seedHdProgress();
      const allItems = this.listHdManifestItems();
      const totalCount = allItems.length;
      const totalBytes = allItems.reduce((sum, item) => sum + item.sizeBytes, 0);

      const priorityVehicleSet = new Set(options.priorityVehicleIds ?? []);
      const priorityTrackSet = new Set(options.priorityTrackIds ?? []);
      const vehicles = allItems.filter((item) => item.kind === 'vehicle');
      const tracks = allItems.filter((item) => item.kind === 'track');
      const itemProps = new Set(this.hdCatalog?.props.items.map((p) => p.id) ?? []);
      const hatProps = new Set(this.hdCatalog?.props.hats.map((p) => p.id) ?? []);
      const props = allItems.filter((item) => item.kind === 'prop');
      const textures = allItems.filter((item) => item.kind === 'texture');

      const queue: HdManifestItem[] = [
        ...vehicles.filter((item) => priorityVehicleSet.has(item.id)),
        ...tracks.filter((item) => priorityTrackSet.has(item.id)),
        ...vehicles.filter((item) => !priorityVehicleSet.has(item.id)),
        ...props.filter((item) => itemProps.has(item.id)),
        ...props.filter((item) => hatProps.has(item.id) && !itemProps.has(item.id)),
        ...props.filter((item) => !itemProps.has(item.id) && !hatProps.has(item.id)),
        ...tracks.filter((item) => !priorityTrackSet.has(item.id)),
        ...textures,
      ];

      this.emitHdBulkProgress(false);

      let loadedCount = 0;
      let failedCount = 0;
      let nextIdx = 0;
      const concurrency = Math.max(
        1,
        Math.min(8, Math.floor(options.concurrency ?? DEFAULT_HD_PRELOAD_CONCURRENCY)),
      );

      const runTask = async (item: HdManifestItem): Promise<void> => {
        if (!this.isHdGenerationCurrent(gen)) return;
        if (this.isHdItemCached(item)) {
          loadedCount += 1;
          this.markHdItemComplete(item.key);
          return;
        }
        try {
          if (item.kind === 'vehicle') {
            await this.loadVehicle(item.id);
          } else if (item.kind === 'track') {
            await this.loadTrack(item.id);
          } else if (item.kind === 'prop') {
            await this.loadProp(item.id);
          } else {
            await this.loadHdSharedTexture(item.id, gen, this.getHdAbortSignal());
          }
          if (!this.isHdGenerationCurrent(gen)) return;
          if (this.isHdItemCached(item)) {
            loadedCount += 1;
          } else {
            failedCount += 1;
          }
          this.markHdItemComplete(item.key);
        } catch (error) {
          if (isAbortError(error) || !this.isHdGenerationCurrent(gen)) return;
          failedCount += 1;
          this.markHdItemComplete(item.key);
        }
      };

      const workerCount = Math.min(concurrency, queue.length);
      await Promise.all(
        Array.from({ length: workerCount }, async () => {
          while (this.isHdGenerationCurrent(gen)) {
            const idx = nextIdx++;
            if (idx >= queue.length) break;
            await runTask(queue[idx]);
          }
        }),
      );

      const aborted = !this.isHdGenerationCurrent(gen);
      if (!aborted) {
        this.emitHdBulkProgress(true);
      }
      return { loadedCount, failedCount, aborted, totalCount, totalBytes };
    })().finally(() => {
      if (this.hdPreloadPromise === promise) {
        this.hdPreloadPromise = null;
        this.hdPreloadGen = -1;
      }
    });

    this.hdPreloadPromise = promise;
    this.hdPreloadGen = gen;
    try {
      return await promise;
    } finally {
      detachListener();
    }
  }

  private collectHdCatalogVersions(): Map<string, string> {
    const valid = new Map<string, string>();
    if (!this.hdCatalog) return valid;
    for (const v of this.hdCatalog.vehicles) {
      if (v.version) valid.set(`vehicle:${v.id}`, v.version);
    }
    for (const t of this.hdCatalog.tracks) {
      if (t.version) valid.set(`track:${t.id}`, t.version);
    }
    for (const p of [
      ...this.hdCatalog.props.items,
      ...this.hdCatalog.props.hats,
      ...this.hdCatalog.props.decor,
    ]) {
      if (p.version) valid.set(`prop:${p.id}`, p.version);
    }
    for (const [name, entry] of Object.entries(this.hdCatalog.textures ?? {})) {
      if (entry.version) valid.set(`texture:${name}`, entry.version);
    }
    return valid;
  }

  private async pruneHdCacheIfNeeded(): Promise<void> {
    if (!this.hdCache || !this.hdCatalog || !this.hdEnabled) return;
    if (this.hdPrunedCatalogRef === this.hdCatalog) {
      if (this.hdPrunePromise) await this.hdPrunePromise;
      return;
    }
    const catalogRef = this.hdCatalog;
    const validVersions = this.collectHdCatalogVersions();
    const promise = this.hdCache
      .prune(validVersions)
      .then(() => {
        if (this.hdCatalog === catalogRef) this.hdPrunedCatalogRef = catalogRef;
      })
      .catch(() => undefined)
      .finally(() => {
        if (this.hdPrunePromise === promise) this.hdPrunePromise = null;
      });
    this.hdPrunePromise = promise;
    await promise;
  }

  /** Return count and byte size of persisted Ultra HD entries in IndexedDB. */
  async getHdCacheStats(): Promise<HdCacheStats> {
    if (!this.hdCache) return { count: 0, totalBytes: 0 };
    return await this.hdCache.getStats();
  }

  /** Clear persisted Ultra HD entries from IndexedDB and return freed stats. */
  async clearHdCache(): Promise<HdCacheStats> {
    if (!this.hdCache) return { count: 0, totalBytes: 0 };
    const before = await this.hdCache.getStats();
    await this.hdCache.clear();
    this.hdPrunedCatalogRef = null;
    return before;
  }

  isHdEnabled(): boolean {
    return this.hdEnabled;
  }

  isHdAvailable(): boolean {
    if (!this.hdCatalog) return false;
    return (
      this.hdCatalog.vehicles.length > 0 ||
      this.hdCatalog.tracks.length > 0 ||
      this.hdCatalog.props.items.length > 0 ||
      this.hdCatalog.props.hats.length > 0 ||
      this.hdCatalog.props.decor.length > 0
    );
  }

  getHdCatalog(): HdAssetCatalog | null {
    return this.hdCatalog;
  }

  /** Probe `/assets-hd/catalog-hd.json`; returns null cleanly when unconfigured or offline. */
  async loadHdCatalog(force = false): Promise<HdAssetCatalog | null> {
    if (this.hdCatalogChecked && !force) return this.hdCatalog;
    const pending = this.loading.get('hd-catalog') as Promise<HdAssetCatalog | null> | undefined;
    if (pending) return pending;
    const promise = (async (): Promise<HdAssetCatalog | null> => {
      try {
        const response = await fetch(this.url('/assets-hd/catalog-hd.json'), {
          cache: 'no-cache',
        });
        if (!response.ok) {
          this.hdCatalog = null;
          this.hdCatalogChecked = true;
          return null;
        }
        const parsed = (await response.json()) as HdAssetCatalog;
        if (!parsed || parsed.schemaVersion !== 1 || !parsed.props) {
          this.hdCatalog = null;
        } else {
          this.hdCatalog = parsed;
        }
      } catch {
        this.hdCatalog = null;
      }
      this.hdCatalogChecked = true;
      this.hdPrunedCatalogRef = null;
      if (this.hdEnabled) {
        this.seedHdProgress();
        void this.pruneHdCacheIfNeeded();
      }
      return this.hdCatalog;
    })().finally(() => {
      this.loading.delete('hd-catalog');
    });
    this.loading.set('hd-catalog', promise);
    return promise;
  }

  private findHdEntry(kind: 'vehicle' | 'track' | 'prop', id: string): HdAssetRecord | null {
    if (!this.hdCatalog) return null;
    if (kind === 'vehicle') return this.hdCatalog.vehicles.find((e) => e.id === id) ?? null;
    if (kind === 'track') return this.hdCatalog.tracks.find((e) => e.id === id) ?? null;
    const all = [
      ...this.hdCatalog.props.items,
      ...this.hdCatalog.props.hats,
      ...this.hdCatalog.props.decor,
    ];
    return all.find((e) => e.id === id) ?? null;
  }

  private async fetchBinaryWithProgress(
    url: string,
    totalHint: number,
    assetId: string,
    progressKey?: string,
    signal?: AbortSignal,
  ): Promise<ArrayBuffer> {
    const response = await fetch(url, signal ? { signal } : undefined);
    if (!response.ok) {
      throw new Error(`Failed to fetch ${url}: ${response.status} ${response.statusText}`);
    }
    const headerLen = Number(response.headers.get('content-length') ?? 0);
    const totalBytes = Number.isFinite(headerLen) && headerLen > 0 ? headerLen : Math.max(0, totalHint);
    const reader = response.body?.getReader?.();
    if (!reader) {
      const buf = await response.arrayBuffer();
      const effectiveTotal = totalBytes || buf.byteLength;
      this.updateHdItemProgress(progressKey, buf.byteLength, effectiveTotal);
      this.onHdProgress?.({ assetId, loadedBytes: buf.byteLength, totalBytes: effectiveTotal });
      return buf;
    }
    const chunks: Uint8Array[] = [];
    let loadedBytes = 0;
    while (true) {
      if (signal?.aborted) {
        await reader.cancel().catch(() => undefined);
        throw createAbortError();
      }
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        chunks.push(value);
        loadedBytes += value.byteLength;
        const effectiveTotal = totalBytes || loadedBytes;
        this.updateHdItemProgress(progressKey, loadedBytes, effectiveTotal);
        this.onHdProgress?.({ assetId, loadedBytes, totalBytes: effectiveTotal });
      }
    }
    const out = new Uint8Array(loadedBytes);
    let offset = 0;
    for (const chunk of chunks) {
      out.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return out.buffer;
  }

  private async fetchBinaryWithVersionedCache(
    url: string,
    totalHint: number,
    assetId: string,
    progressKey: string | undefined,
    version: string | undefined,
    gen: number,
    signal?: AbortSignal,
  ): Promise<{ buffer: ArrayBuffer; fromCache: boolean }> {
    if (this.hdCache && progressKey && version) {
      const cached = await this.hdCache.get(progressKey, version);
      if (signal?.aborted || !this.isHdGenerationCurrent(gen)) throw createAbortError();
      if (cached) {
        const effectiveTotal = totalHint > 0 ? totalHint : cached.byteLength;
        this.updateHdItemProgress(progressKey, effectiveTotal, effectiveTotal);
        this.onHdProgress?.({
          assetId,
          loadedBytes: cached.byteLength,
          totalBytes: effectiveTotal,
        });
        return { buffer: cached, fromCache: true };
      }
    }
    const buffer = await this.fetchBinaryWithProgress(url, totalHint, assetId, progressKey, signal);
    if (signal?.aborted || !this.isHdGenerationCurrent(gen)) throw createAbortError();
    if (this.hdCache && progressKey && version) {
      // Slice before passing to GLTF/KTX2 loaders so worker transfers cannot detach the stored buffer.
      await this.hdCache.put(progressKey, version, buffer.slice(0));
    }
    return { buffer, fromCache: false };
  }

  private async loadGltfWithProgress(
    url: string,
    totalHint: number,
    assetId: string,
    progressKey: string | undefined,
    version: string | undefined,
    gen: number,
    signal?: AbortSignal,
  ): Promise<GLTF> {
    const { buffer, fromCache } = await this.fetchBinaryWithVersionedCache(
      url,
      totalHint,
      assetId,
      progressKey,
      version,
      gen,
      signal,
    );
    if (signal?.aborted || !this.isHdGenerationCurrent(gen)) throw createAbortError();
    if (typeof this.loader.parseAsync === 'function') {
      try {
        return await this.loader.parseAsync(buffer, '');
      } catch (error) {
        if (
          !fromCache ||
          isAbortError(error) ||
          !this.isHdGenerationCurrent(gen) ||
          !this.hdCache ||
          !progressKey ||
          !version
        ) {
          throw error;
        }
        // Self-heal corrupted persisted cache entries by deleting and refetching once.
        await this.hdCache.delete(progressKey);
        const fresh = await this.fetchBinaryWithProgress(url, totalHint, assetId, progressKey, signal);
        if (signal?.aborted || !this.isHdGenerationCurrent(gen)) throw createAbortError();
        await this.hdCache.put(progressKey, version, fresh.slice(0));
        return await this.loader.parseAsync(fresh, '');
      }
    }
    return await this.loader.loadAsync(url);
  }

  private async loadHdSharedTexture(
    name: string,
    expectedGen?: number,
    signal?: AbortSignal,
  ): Promise<THREE.Texture> {
    const cached = this.hdSharedTextures.get(name);
    if (cached) return cached;
    const pending = this.hdSharedTexturePromises.get(name);
    if (pending) return pending;

    const entry = this.hdCatalog?.textures?.[name];
    if (!entry) {
      throw new Error(`AssetManager: missing HD shared texture entry "${name}"`);
    }
    if (!this.ktx2Loader) {
      throw new Error(`AssetManager: KTX2Loader is not configured for shared texture "${name}"`);
    }

    const gen = expectedGen ?? this.hdGeneration;
    const activeSignal = signal ?? this.getHdAbortSignal();
    const url = this.url(appendVersion(entry.url, entry.version));
    const loader = this.ktx2Loader;
    const progressKey = `texture:${name}`;
    const parseTexture = (buf: ArrayBuffer): Promise<THREE.Texture> =>
      new Promise<THREE.Texture>((resolve, reject) => {
        loader.parse(buf, resolve, reject);
      });
    const promise = (async (): Promise<THREE.Texture> => {
      const { buffer, fromCache } = await this.fetchBinaryWithVersionedCache(
        url,
        entry.sizeBytes,
        name,
        progressKey,
        entry.version,
        gen,
        activeSignal,
      );
      if (!this.isHdGenerationCurrent(gen)) {
        throw createAbortError(`AssetManager: shared texture "${name}" cancelled before parse`);
      }
      let texture: THREE.Texture;
      try {
        texture = await parseTexture(buffer);
      } catch (error) {
        if (
          !fromCache ||
          isAbortError(error) ||
          !this.isHdGenerationCurrent(gen) ||
          !this.hdCache ||
          !entry.version
        ) {
          throw error;
        }
        await this.hdCache.delete(progressKey);
        const fresh = await this.fetchBinaryWithProgress(
          url,
          entry.sizeBytes,
          name,
          progressKey,
          activeSignal,
        );
        if (!this.isHdGenerationCurrent(gen)) {
          throw createAbortError(`AssetManager: shared texture "${name}" cancelled before retry`);
        }
        await this.hdCache.put(progressKey, entry.version, fresh.slice(0));
        texture = await parseTexture(fresh);
      }
      if (!this.isHdGenerationCurrent(gen)) {
        texture.dispose();
        throw createAbortError(`AssetManager: shared texture "${name}" released before ready`);
      }
      texture.name = name;
      texture.wrapS = THREE.RepeatWrapping;
      texture.wrapT = THREE.RepeatWrapping;
      texture.anisotropy = this.maxAnisotropy;
      texture.colorSpace =
        entry.colorSpace === 'srgb' ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      texture.flipY = false;
      texture.userData = { ...texture.userData, isSharedHdTexture: true };
      texture.needsUpdate = true;
      this.hdSharedTextures.set(name, texture);
      this.markHdItemComplete(progressKey);
      return texture;
    })().finally(() => {
      if (this.hdSharedTexturePromises.get(name) === promise) {
        this.hdSharedTexturePromises.delete(name);
      }
    });
    this.hdSharedTexturePromises.set(name, promise);
    return promise;
  }

  private async resolveHdSharedTextures(
    gltf: GLTF,
    expectedGen?: number,
    signal?: AbortSignal,
  ): Promise<void> {
    const tasks: Array<{
      material: THREE.MeshStandardMaterial;
      slot: HdTextureSlot;
      binding: HdTextureBinding;
    }> = [];
    const seenMaterials = new Set<THREE.Material>();
    gltf.scene.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh) return;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const mat of mats) {
        if (!mat || seenMaterials.has(mat)) continue;
        seenMaterials.add(mat);
        const std = mat as THREE.MeshStandardMaterial;
        const bindings = std.userData?.hdTextures as
          | Partial<Record<HdTextureSlot, HdTextureBinding>>
          | undefined;
        if (!bindings || !std.isMeshStandardMaterial) continue;
        for (const slot of ['map', 'normalMap', 'roughnessMap'] as const) {
          const binding = bindings[slot];
          if (binding?.name) tasks.push({ material: std, slot, binding });
        }
      }
    });
    if (tasks.length === 0) return;

    const uniqueNames = [...new Set(tasks.map((t) => t.binding.name))];
    const resolved = new Map<string, THREE.Texture>();
    await Promise.all(
      uniqueNames.map(async (name) => {
        const tex = await this.loadHdSharedTexture(name, expectedGen, signal);
        resolved.set(name, tex);
      }),
    );

    for (const { material, slot, binding } of tasks) {
      const baseTex = resolved.get(binding.name);
      if (!baseTex) continue;
      const hasOffset = Boolean(
        binding.offset &&
          (Math.abs(binding.offset[0]) > 1e-6 || Math.abs(binding.offset[1]) > 1e-6),
      );
      const hasRepeat = Boolean(
        binding.repeat &&
          (Math.abs(binding.repeat[0] - 1) > 1e-6 || Math.abs(binding.repeat[1] - 1) > 1e-6),
      );
      const hasRotation = Boolean(binding.rotation && Math.abs(binding.rotation) > 1e-6);
      const hasChannel = typeof binding.channel === 'number' && binding.channel !== 0;
      const wrapS = binding.wrapS ?? THREE.RepeatWrapping;
      const wrapT = binding.wrapT ?? THREE.RepeatWrapping;
      const hasWrap = wrapS !== THREE.RepeatWrapping || wrapT !== THREE.RepeatWrapping;
      const needsClone = hasOffset || hasRepeat || hasRotation || hasChannel || hasWrap;

      const tex = needsClone ? baseTex.clone() : baseTex;
      if (needsClone) {
        if (binding.offset) tex.offset.set(binding.offset[0], binding.offset[1]);
        if (binding.repeat) tex.repeat.set(binding.repeat[0], binding.repeat[1]);
        if (binding.rotation) tex.rotation = binding.rotation;
        if (hasChannel && binding.channel !== undefined) tex.channel = binding.channel;
        tex.wrapS = wrapS as THREE.Wrapping;
        tex.wrapT = wrapT as THREE.Wrapping;
        tex.anisotropy = this.maxAnisotropy;
        tex.userData = { ...tex.userData, isSharedHdTextureView: true };
        tex.needsUpdate = true;
      }

      if (slot === 'map') {
        material.map = tex;
      } else if (slot === 'normalMap') {
        material.normalMap = tex;
        if (typeof binding.normalScale === 'number') {
          material.normalScale.set(binding.normalScale, binding.normalScale);
        }
      } else {
        material.roughnessMap = tex;
        if (binding.bindMetalness) material.metalnessMap = tex;
      }
      material.needsUpdate = true;
    }
  }

  private collectSharedMaterials(): Set<THREE.Material> {
    const sharedMaterials = new Set<THREE.Material>([
      ...this.teamColorClones.values(),
      ...(this.paletteMaterial ? [this.paletteMaterial] : []),
    ]);
    const standardScenes = [
      ...[...this.vehicles.values()].map((a) => a.scene),
      ...[...this.tracks.values()].map((a) => a.scene),
      ...[...this.props.values()].map((a) => a.scene),
    ];
    for (const scene of standardScenes) {
      scene.traverse((object) => {
        const mesh = object as THREE.Mesh;
        if (!mesh.isMesh) return;
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const m of mats) if (m) sharedMaterials.add(m);
      });
    }
    return sharedMaterials;
  }

  private disposeHdScenes(scenes: THREE.Object3D[]): void {
    const sharedMaterials = this.collectSharedMaterials();
    const disposedMats = new Set<THREE.Material>();
    for (const scene of scenes) {
      scene.traverse((object) => {
        const mesh = object as THREE.Mesh;
        if (!mesh.isMesh) return;
        mesh.geometry?.dispose();
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const m of mats) {
          if (!m || sharedMaterials.has(m) || disposedMats.has(m)) continue;
          disposedMats.add(m);
          const std = m as THREE.MeshStandardMaterial;
          const seenTex = new Set<THREE.Texture>();
          for (const tex of [std.map, std.normalMap, std.roughnessMap, std.metalnessMap, std.emissiveMap]) {
            if (
              tex &&
              !seenTex.has(tex) &&
              !tex.userData?.isSharedHdTexture &&
              !tex.userData?.isSharedHdTextureView
            ) {
              seenTex.add(tex);
              tex.dispose();
            }
          }
          m.dispose();
        }
      });
    }
  }

  /**
   * Release cached HD geometries and non-shared textures when stepping down
   * from Ultra HD. Preserves the global `MAT_Palette` singleton and shared
   * team materials used by standard assets.
   */
  releaseHdAssets(): void {
    this.hdGeneration += 1;
    this.hdAbortController?.abort();
    this.hdAbortController = null;
    this.hdPreloadPromise = null;
    this.hdPreloadGen = -1;
    this.hdProgressBytes.clear();
    this.hdCompletedKeys.clear();
    const hdScenes = [
      ...[...this.hdVehicles.values()].map((a) => a.scene),
      ...[...this.hdTracks.values()].map((a) => a.scene),
      ...[...this.hdProps.values()].map((a) => a.scene),
    ];
    this.disposeHdScenes(hdScenes);
    for (const tex of this.hdSharedTextures.values()) {
      tex.dispose();
    }
    this.hdSharedTextures.clear();
    this.hdSharedTexturePromises.clear();
    this.hdVehicles.clear();
    this.hdTracks.clear();
    this.hdProps.clear();
  }

  // -------------------------------------------------------------------------
  // Vehicles / tracks / props
  // -------------------------------------------------------------------------

  async loadVehicle(id: string): Promise<VehicleAsset> {
    if (this.hdEnabled) {
      const hdEntry = this.findHdEntry('vehicle', id);
      if (hdEntry) {
        const cachedHd = this.hdVehicles.get(id);
        if (cachedHd) return cachedHd;
        const hdKey = `hd:vehicle:${id}`;
        const progressKey = `vehicle:${id}`;
        const pendingHd = this.loading.get(hdKey) as Promise<VehicleAsset> | undefined;
        if (pendingHd) return pendingHd;
        const gen = this.hdGeneration;
        const signal = this.getHdAbortSignal();
        const hdPromise = (async (): Promise<VehicleAsset> => {
          const catalog = await this.loadCatalog();
          const entry = catalog.vehicles.find((vehicle) => vehicle.id === id);
          if (!entry) throw new Error(`AssetManager: unknown vehicle id "${id}"`);
          // Always reuse standard manifest metrics so physics stay 100% identical across tiers.
          const [manifest, gltf] = await Promise.all([
            fetchJson<VehicleManifest>(this.url(entry.manifestUrl)),
            this.loadGltfWithProgress(
              this.url(appendVersion(hdEntry.modelUrl, hdEntry.version)),
              hdEntry.sizeBytes,
              id,
              progressKey,
              hdEntry.version,
              gen,
              signal,
            ),
          ]);
          if (!this.isHdGenerationCurrent(gen)) {
            this.disposeHdScenes([gltf.scene]);
            throw createAbortError();
          }
          await this.resolveHdSharedTextures(gltf, gen, signal);
          if (!this.isHdGenerationCurrent(gen)) {
            this.disposeHdScenes([gltf.scene]);
            throw createAbortError();
          }
          this.processGltf(gltf);
          this.captureTeamColorBase(gltf);
          const asset: VehicleAsset = {
            id,
            manifest,
            scene: gltf.scene,
            gltf,
            teamColorMaterialName: manifest.teamColorMaterial || 'MAT_TeamColor',
          };
          this.hdVehicles.set(id, asset);
          this.markHdItemComplete(progressKey);
          return asset;
        })().finally(() => {
          if (this.loading.get(hdKey) === hdPromise) this.loading.delete(hdKey);
        });
        this.loading.set(hdKey, hdPromise);
        try {
          return await hdPromise;
        } catch (error) {
          if (isAbortError(error) || !this.isHdGenerationCurrent(gen)) {
            throw error;
          }
          this.onHdFallback?.({
            kind: 'vehicle',
            id,
            reason: error instanceof Error ? error.message : String(error),
          });
        }
      }
    }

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
    if (this.hdEnabled) {
      const hdEntry = this.findHdEntry('track', id);
      if (hdEntry) {
        const cachedHd = this.hdTracks.get(id);
        if (cachedHd) return cachedHd;
        const hdKey = `hd:track:${id}`;
        const progressKey = `track:${id}`;
        const pendingHd = this.loading.get(hdKey) as Promise<TrackAsset> | undefined;
        if (pendingHd) return pendingHd;
        const gen = this.hdGeneration;
        const signal = this.getHdAbortSignal();
        const hdPromise = (async (): Promise<TrackAsset> => {
          const catalog = await this.loadCatalog();
          const entry = catalog.tracks.find((track) => track.id === id);
          if (!entry) throw new Error(`AssetManager: unknown track id "${id}"`);
          // Always reuse standard track meta so splines/triggers match authoritative server physics.
          const [meta, gltf] = await Promise.all([
            fetchJson<TrackMeta>(this.url(entry.metaUrl)),
            this.loadGltfWithProgress(
              this.url(appendVersion(hdEntry.modelUrl, hdEntry.version)),
              hdEntry.sizeBytes,
              id,
              progressKey,
              hdEntry.version,
              gen,
              signal,
            ),
          ]);
          if (!this.isHdGenerationCurrent(gen)) {
            this.disposeHdScenes([gltf.scene]);
            throw createAbortError();
          }
          await this.resolveHdSharedTextures(gltf, gen, signal);
          if (!this.isHdGenerationCurrent(gen)) {
            this.disposeHdScenes([gltf.scene]);
            throw createAbortError();
          }
          this.processGltf(gltf);
          const asset: TrackAsset = { id, meta, scene: gltf.scene, gltf };
          this.hdTracks.set(id, asset);
          this.markHdItemComplete(progressKey);
          return asset;
        })().finally(() => {
          if (this.loading.get(hdKey) === hdPromise) this.loading.delete(hdKey);
        });
        this.loading.set(hdKey, hdPromise);
        try {
          return await hdPromise;
        } catch (error) {
          if (isAbortError(error) || !this.isHdGenerationCurrent(gen)) {
            throw error;
          }
          this.onHdFallback?.({
            kind: 'track',
            id,
            reason: error instanceof Error ? error.message : String(error),
          });
        }
      }
    }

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
    if (this.hdEnabled) {
      const hdEntry = this.findHdEntry('prop', id);
      if (hdEntry) {
        const cachedHd = this.hdProps.get(id);
        if (cachedHd) return cachedHd;
        const hdKey = `hd:prop:${id}`;
        const progressKey = `prop:${id}`;
        const pendingHd = this.loading.get(hdKey) as Promise<PropAsset> | undefined;
        if (pendingHd) return pendingHd;
        const gen = this.hdGeneration;
        const signal = this.getHdAbortSignal();
        const hdPromise = (async (): Promise<PropAsset> => {
          const gltf = await this.loadGltfWithProgress(
            this.url(appendVersion(hdEntry.modelUrl, hdEntry.version)),
            hdEntry.sizeBytes,
            id,
            progressKey,
            hdEntry.version,
            gen,
            signal,
          );
          if (!this.isHdGenerationCurrent(gen)) {
            this.disposeHdScenes([gltf.scene]);
            throw createAbortError();
          }
          await this.resolveHdSharedTextures(gltf, gen, signal);
          if (!this.isHdGenerationCurrent(gen)) {
            this.disposeHdScenes([gltf.scene]);
            throw createAbortError();
          }
          this.processGltf(gltf);
          const asset: PropAsset = { id, scene: gltf.scene, gltf };
          this.hdProps.set(id, asset);
          this.markHdItemComplete(progressKey);
          return asset;
        })().finally(() => {
          if (this.loading.get(hdKey) === hdPromise) this.loading.delete(hdKey);
        });
        this.loading.set(hdKey, hdPromise);
        try {
          return await hdPromise;
        } catch (error) {
          if (isAbortError(error) || !this.isHdGenerationCurrent(gen)) {
            throw error;
          }
          this.onHdFallback?.({
            kind: 'prop',
            id,
            reason: error instanceof Error ? error.message : String(error),
          });
        }
      }
    }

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
    return (this.hdEnabled && this.hdVehicles.has(id)) || this.vehicles.has(id);
  }

  hasTrack(id: string): boolean {
    return (this.hdEnabled && this.hdTracks.has(id)) || this.tracks.has(id);
  }

  hasProp(id: string): boolean {
    return (this.hdEnabled && this.hdProps.has(id)) || this.props.has(id);
  }

  getVehicleTemplate(id: string): VehicleAsset {
    const asset = (this.hdEnabled ? this.hdVehicles.get(id) : undefined) ?? this.vehicles.get(id);
    if (!asset) throw new Error(`AssetManager: vehicle "${id}" is not loaded yet`);
    return asset;
  }

  getTrackAsset(id: string): TrackAsset {
    const asset = (this.hdEnabled ? this.hdTracks.get(id) : undefined) ?? this.tracks.get(id);
    if (!asset) throw new Error(`AssetManager: track "${id}" is not loaded yet`);
    return asset;
  }

  getPropTemplate(id: string): PropAsset {
    const asset = (this.hdEnabled ? this.hdProps.get(id) : undefined) ?? this.props.get(id);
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
    this.releaseHdAssets();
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
        if (
          tex &&
          !seenTex.has(tex) &&
          !tex.userData?.isSharedHdTexture &&
          !tex.userData?.isSharedHdTextureView
        ) {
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
    this.ktx2Loader?.dispose();
    this.ktx2Loader = null;
    this.paletteMaterial = null;
    this.teamColorBase = null;
    this.teamFabricBase = null;
  }
}
