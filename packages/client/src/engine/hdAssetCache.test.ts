import { describe, expect, it } from 'vitest';

import { IndexedDbHdAssetCache, createMemoryHdAssetCache } from './hdAssetCache';

function makeBytes(values: number[]): ArrayBuffer {
  return new Uint8Array(values).buffer;
}

function createFakeIdbFactory() {
  const stores = new Map<string, Map<string, unknown>>();
  const objectStoreNames = {
    contains: (name: string) => stores.has(name),
  };

  const schedule = (fn: () => void) => {
    queueMicrotask(fn);
  };

  const makeRequest = <T>(executor: () => T): IDBRequest<T> => {
    const req = {
      result: undefined as unknown as T,
      error: null as DOMException | null,
      onsuccess: null as ((ev: Event) => unknown) | null,
      onerror: null as ((ev: Event) => unknown) | null,
    };
    schedule(() => {
      try {
        req.result = executor();
        req.onsuccess?.(new Event('success'));
      } catch (err) {
        req.error = err as DOMException;
        req.onerror?.(new Event('error'));
      }
    });
    return req as unknown as IDBRequest<T>;
  };

  const db = {
    objectStoreNames,
    onversionchange: null as (() => void) | null,
    close: () => undefined,
    createObjectStore: (name: string) => {
      stores.set(name, new Map());
    },
    transaction: (_names: string[]) => {
      let pending = 0;
      let txScheduled = false;
      const tx = {
        error: null as DOMException | null,
        oncomplete: null as (() => void) | null,
        onerror: null as (() => void) | null,
        onabort: null as (() => void) | null,
        objectStore: (name: string) => {
          const map = stores.get(name)!;
          const wrap = <T>(fn: () => T) => {
            pending += 1;
            const req = {
              result: undefined as unknown as T,
              error: null as DOMException | null,
              onsuccess: null as ((ev: Event) => unknown) | null,
              onerror: null as ((ev: Event) => unknown) | null,
            };
            schedule(() => {
              req.result = fn();
              req.onsuccess?.(new Event('success'));
              pending -= 1;
              if (pending === 0 && !txScheduled) {
                txScheduled = true;
                schedule(() => {
                  if (pending === 0) tx.oncomplete?.();
                });
              }
            });
            return req as unknown as IDBRequest<T>;
          };
          return {
            get: (key: string) => wrap(() => map.get(key)),
            getAll: () => wrap(() => [...map.values()]),
            getAllKeys: () => wrap(() => [...map.keys()]),
            put: (value: { key: string }) => wrap(() => map.set(value.key, value)),
            delete: (key: string) => wrap(() => map.delete(key)),
            clear: () => wrap(() => map.clear()),
          };
        },
      };
      return tx as unknown as IDBTransaction;
    },
  };

  const factory = {
    open: () => {
      const req = {
        result: db,
        error: null,
        onupgradeneeded: null as (() => void) | null,
        onsuccess: null as (() => void) | null,
        onerror: null as (() => void) | null,
        onblocked: null as (() => void) | null,
      };
      schedule(() => {
        if (stores.size === 0) req.onupgradeneeded?.();
        req.onsuccess?.();
      });
      return req as unknown as IDBOpenDBRequest;
    },
  };

  return { factory: factory as unknown as IDBFactory, stores, makeRequest };
}

describe('hdAssetCache', () => {
  it('fails gracefully when indexedDB is unavailable', async () => {
    const cache = new IndexedDbHdAssetCache({ indexedDB: null });
    expect(await cache.get('track:sunny_seaside', 'v1')).toBeNull();
    await cache.put('track:sunny_seaside', 'v1', makeBytes([1, 2, 3]));
    expect(await cache.getStats()).toEqual({ count: 0, totalBytes: 0 });
    expect(await cache.prune(new Map())).toEqual({ deletedCount: 0, deletedBytes: 0 });
    await cache.clear();
  });

  it('stores, checks versions, prunes stale/orphan entries, and clears via IndexedDB', async () => {
    const { factory, stores } = createFakeIdbFactory();
    const cache = new IndexedDbHdAssetCache({ indexedDB: factory });

    await cache.put('track:sunny_seaside', 'v1', makeBytes([1, 2, 3, 4]));
    await cache.put('track:neon_city', 'v1', makeBytes([5, 6, 7]));
    await cache.put('prop:old_prop', 'v0', makeBytes([9, 9]));
    // Insert an orphan blob directly without metadata
    stores.get('blobs')?.set('prop:orphan_blob', { key: 'prop:orphan_blob', data: makeBytes([8]) });

    const hit = await cache.get('track:sunny_seaside', 'v1');
    expect(hit ? Array.from(new Uint8Array(hit)) : null).toEqual([1, 2, 3, 4]);
    expect(await cache.get('track:sunny_seaside', 'v2')).toBeNull();
    expect(await cache.getStats()).toEqual({ count: 3, totalBytes: 9 });

    const pruned = await cache.prune(
      new Map([
        ['track:sunny_seaside', 'v1'],
        ['track:neon_city', 'v2'],
      ]),
    );
    expect(pruned).toEqual({ deletedCount: 2, deletedBytes: 5 });
    expect(await cache.get('track:sunny_seaside', 'v1')).not.toBeNull();
    expect(await cache.get('track:neon_city', 'v1')).toBeNull();
    expect(stores.get('blobs')?.has('prop:orphan_blob')).toBe(false);

    await cache.clear();
    expect(await cache.getStats()).toEqual({ count: 0, totalBytes: 0 });
  });

  it('isolates stored buffers in createMemoryHdAssetCache', async () => {
    const cache = createMemoryHdAssetCache();
    const src = makeBytes([10, 20, 30]);
    await cache.put('vehicle:road_bike', 'abc', src);
    new Uint8Array(src)[0] = 99;
    const loaded = await cache.get('vehicle:road_bike', 'abc');
    expect(loaded ? Array.from(new Uint8Array(loaded)) : null).toEqual([10, 20, 30]);
  });
});
