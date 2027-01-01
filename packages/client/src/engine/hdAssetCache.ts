/**
 * Persistent IndexedDB cache for Ultra HD binary assets (`*.glb`, `*.ktx2`).
 *
 * Works on both HTTPS and plain HTTP LAN origins (unlike Cache API / Service
 * Worker which require a secure context). Stores metadata and binary payloads
 * in separate object stores so version inspection and orphan pruning never
 * load hundreds of megabytes of ArrayBuffers into RAM.
 */

export interface HdCacheMeta {
  key: string;
  version: string;
  sizeBytes: number;
  updatedAt: number;
}

export interface HdCacheStats {
  count: number;
  totalBytes: number;
}

export interface HdCachePruneResult {
  deletedCount: number;
  deletedBytes: number;
}

export interface HdAssetCacheStore {
  get(key: string, expectedVersion: string): Promise<ArrayBuffer | null>;
  put(key: string, version: string, data: ArrayBuffer): Promise<void>;
  delete(key: string): Promise<void>;
  listMeta(): Promise<HdCacheMeta[]>;
  getStats(): Promise<HdCacheStats>;
  prune(validVersions: ReadonlyMap<string, string>): Promise<HdCachePruneResult>;
  clear(): Promise<void>;
}

const DB_NAME = 'cycle-racing-hd-cache';
const DB_VERSION = 1;
const STORE_META = 'meta';
const STORE_BLOBS = 'blobs';

interface BlobRecord {
  key: string;
  data: ArrayBuffer;
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
  });
}

function normalizeArrayBuffer(value: unknown): ArrayBuffer | null {
  if (value instanceof ArrayBuffer) return value;
  if (ArrayBuffer.isView(value)) {
    const view = new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
    return view.slice().buffer;
  }
  return null;
}

export class IndexedDbHdAssetCache implements HdAssetCacheStore {
  private readonly factory: IDBFactory | null;
  private readonly dbName: string;
  private dbPromise: Promise<IDBDatabase | null> | null = null;
  private disabled = false;

  constructor(options: { indexedDB?: IDBFactory | null; dbName?: string } = {}) {
    if (options.indexedDB !== undefined) {
      this.factory = options.indexedDB;
    } else if (typeof globalThis !== 'undefined' && 'indexedDB' in globalThis) {
      this.factory = globalThis.indexedDB ?? null;
    } else {
      this.factory = null;
    }
    this.dbName = options.dbName ?? DB_NAME;
    if (!this.factory) this.disabled = true;
  }

  private async openDb(): Promise<IDBDatabase | null> {
    if (this.disabled || !this.factory) return null;
    if (this.dbPromise) return this.dbPromise;
    const factory = this.factory;
    const promise = new Promise<IDBDatabase | null>((resolve) => {
      let settled = false;
      const finish = (db: IDBDatabase | null): void => {
        if (settled) return;
        settled = true;
        resolve(db);
      };
      try {
        const req = factory.open(this.dbName, DB_VERSION);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(STORE_META)) {
            db.createObjectStore(STORE_META, { keyPath: 'key' });
          }
          if (!db.objectStoreNames.contains(STORE_BLOBS)) {
            db.createObjectStore(STORE_BLOBS, { keyPath: 'key' });
          }
        };
        req.onsuccess = () => {
          const db = req.result;
          db.onversionchange = () => {
            db.close();
            this.dbPromise = null;
          };
          finish(db);
        };
        req.onerror = () => {
          this.disabled = true;
          finish(null);
        };
        req.onblocked = () => {
          finish(null);
        };
      } catch {
        this.disabled = true;
        finish(null);
      }
    });
    this.dbPromise = promise;
    return promise;
  }

  async get(key: string, expectedVersion: string): Promise<ArrayBuffer | null> {
    if (!key || !expectedVersion) return null;
    const db = await this.openDb();
    if (!db) return null;
    try {
      return await new Promise<ArrayBuffer | null>((resolve) => {
        const tx = db.transaction([STORE_META, STORE_BLOBS], 'readonly');
        let result: ArrayBuffer | null = null;
        tx.oncomplete = () => resolve(result);
        tx.onerror = () => resolve(null);
        tx.onabort = () => resolve(null);
        const metaReq = tx.objectStore(STORE_META).get(key);
        metaReq.onsuccess = () => {
          const meta = metaReq.result as HdCacheMeta | undefined;
          if (!meta || meta.version !== expectedVersion) return;
          const blobReq = tx.objectStore(STORE_BLOBS).get(key);
          blobReq.onsuccess = () => {
            const blobRecord = blobReq.result as BlobRecord | undefined;
            const buffer = normalizeArrayBuffer(blobRecord?.data);
            if (buffer && buffer.byteLength > 0) result = buffer;
          };
        };
      });
    } catch {
      return null;
    }
  }

  async put(key: string, version: string, data: ArrayBuffer): Promise<void> {
    if (!key || !version || !(data instanceof ArrayBuffer) || data.byteLength === 0) return;
    const db = await this.openDb();
    if (!db) return;
    try {
      const tx = db.transaction([STORE_META, STORE_BLOBS], 'readwrite');
      const meta: HdCacheMeta = {
        key,
        version,
        sizeBytes: data.byteLength,
        updatedAt: Date.now(),
      };
      const blob: BlobRecord = { key, data };
      tx.objectStore(STORE_META).put(meta);
      tx.objectStore(STORE_BLOBS).put(blob);
      await txDone(tx);
    } catch {
      // Ignore quota / private-mode write errors; network fallback remains active.
    }
  }

  async delete(key: string): Promise<void> {
    if (!key) return;
    const db = await this.openDb();
    if (!db) return;
    try {
      const tx = db.transaction([STORE_META, STORE_BLOBS], 'readwrite');
      tx.objectStore(STORE_META).delete(key);
      tx.objectStore(STORE_BLOBS).delete(key);
      await txDone(tx);
    } catch {
      // Ignore cleanup failures.
    }
  }

  async listMeta(): Promise<HdCacheMeta[]> {
    const db = await this.openDb();
    if (!db) return [];
    try {
      return await new Promise<HdCacheMeta[]>((resolve) => {
        const tx = db.transaction([STORE_META], 'readonly');
        let result: HdCacheMeta[] = [];
        tx.oncomplete = () => resolve(result);
        tx.onerror = () => resolve([]);
        tx.onabort = () => resolve([]);
        const req = tx.objectStore(STORE_META).getAll();
        req.onsuccess = () => {
          result = Array.isArray(req.result) ? (req.result as HdCacheMeta[]) : [];
        };
      });
    } catch {
      return [];
    }
  }

  async getStats(): Promise<HdCacheStats> {
    const items = await this.listMeta();
    let totalBytes = 0;
    for (const item of items) {
      totalBytes += Math.max(0, Number(item.sizeBytes) || 0);
    }
    return { count: items.length, totalBytes };
  }

  async prune(validVersions: ReadonlyMap<string, string>): Promise<HdCachePruneResult> {
    const db = await this.openDb();
    if (!db) return { deletedCount: 0, deletedBytes: 0 };
    try {
      return await new Promise<HdCachePruneResult>((resolve) => {
        const tx = db.transaction([STORE_META, STORE_BLOBS], 'readwrite');
        const metaStore = tx.objectStore(STORE_META);
        const blobStore = tx.objectStore(STORE_BLOBS);
        let deletedCount = 0;
        let deletedBytes = 0;
        let metas: HdCacheMeta[] = [];
        let blobKeys: IDBValidKey[] = [];
        let doneCount = 0;

        const runDeletions = (): void => {
          const validMetaKeys = new Set<string>();
          for (const meta of metas) {
            const expected = validVersions.get(meta.key);
            if (!expected || expected !== meta.version) {
              metaStore.delete(meta.key);
              blobStore.delete(meta.key);
              deletedCount += 1;
              deletedBytes += Math.max(0, Number(meta.sizeBytes) || 0);
            } else {
              validMetaKeys.add(meta.key);
            }
          }
          for (const rawKey of blobKeys) {
            const key = String(rawKey);
            if (!validMetaKeys.has(key)) {
              blobStore.delete(key);
            }
          }
        };

        const metaReq = metaStore.getAll();
        metaReq.onsuccess = () => {
          metas = Array.isArray(metaReq.result) ? (metaReq.result as HdCacheMeta[]) : [];
          doneCount += 1;
          if (doneCount === 2) runDeletions();
        };
        const blobKeysReq = blobStore.getAllKeys();
        blobKeysReq.onsuccess = () => {
          blobKeys = Array.isArray(blobKeysReq.result) ? blobKeysReq.result : [];
          doneCount += 1;
          if (doneCount === 2) runDeletions();
        };

        tx.oncomplete = () => resolve({ deletedCount, deletedBytes });
        tx.onerror = () => resolve({ deletedCount: 0, deletedBytes: 0 });
        tx.onabort = () => resolve({ deletedCount: 0, deletedBytes: 0 });
      });
    } catch {
      return { deletedCount: 0, deletedBytes: 0 };
    }
  }

  async clear(): Promise<void> {
    const db = await this.openDb();
    if (!db) return;
    try {
      const tx = db.transaction([STORE_META, STORE_BLOBS], 'readwrite');
      tx.objectStore(STORE_META).clear();
      tx.objectStore(STORE_BLOBS).clear();
      await txDone(tx);
    } catch {
      // Ignore clear failures.
    }
  }
}

export function createMemoryHdAssetCache(): HdAssetCacheStore {
  const metas = new Map<string, HdCacheMeta>();
  const blobs = new Map<string, ArrayBuffer>();
  return {
    async get(key, expectedVersion) {
      const meta = metas.get(key);
      if (!meta || meta.version !== expectedVersion) return null;
      const data = blobs.get(key);
      return data ? data.slice(0) : null;
    },
    async put(key, version, data) {
      if (!key || !version || !(data instanceof ArrayBuffer) || data.byteLength === 0) return;
      const copy = data.slice(0);
      blobs.set(key, copy);
      metas.set(key, {
        key,
        version,
        sizeBytes: copy.byteLength,
        updatedAt: Date.now(),
      });
    },
    async delete(key) {
      metas.delete(key);
      blobs.delete(key);
    },
    async listMeta() {
      return [...metas.values()].map((entry) => ({ ...entry }));
    },
    async getStats() {
      let totalBytes = 0;
      for (const entry of metas.values()) totalBytes += entry.sizeBytes;
      return { count: metas.size, totalBytes };
    },
    async prune(validVersions) {
      let deletedCount = 0;
      let deletedBytes = 0;
      for (const [key, meta] of [...metas.entries()]) {
        if (validVersions.get(key) !== meta.version) {
          metas.delete(key);
          blobs.delete(key);
          deletedCount += 1;
          deletedBytes += meta.sizeBytes;
        }
      }
      for (const key of [...blobs.keys()]) {
        if (!metas.has(key)) blobs.delete(key);
      }
      return { deletedCount, deletedBytes };
    },
    async clear() {
      metas.clear();
      blobs.clear();
    },
  };
}
