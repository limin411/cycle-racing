import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { AssetManager, type HdAssetCatalog } from './AssetManager';
import { createMemoryHdAssetCache } from './hdAssetCache';

const SAMPLE_CATALOG = {
  schemaVersion: 1,
  generatedAt: '2027-01-01T00:00:00.000Z',
  vehicles: [
    {
      id: 'road_bike',
      displayName: '追风公路车',
      modelUrl: '/assets/vehicles/road_bike/vehicle.glb',
      manifestUrl: '/assets/vehicles/road_bike/manifest.json',
      triangles: 14968,
    },
  ],
  tracks: [
    {
      id: 'sunny_seaside',
      displayName: '阳光海滨环道',
      modelUrl: '/assets/tracks/sunny_seaside/track.glb',
      metaUrl: '/assets/tracks/sunny_seaside/meta.json',
      totalLength: 1000,
      defaultLaps: 2,
      skyPreset: 'sunny_day',
    },
  ],
  props: {
    items: [],
    hats: [],
    decor: [{ id: 'rock', modelUrl: '/assets/props/rock.glb' }],
  },
};

const SAMPLE_HD_CATALOG: HdAssetCatalog = {
  schemaVersion: 1,
  profile: 'ultra',
  generatedAt: '2027-01-01T00:00:00.000Z',
  vehicles: [
    {
      id: 'road_bike',
      modelUrl: '/assets-hd/vehicles/road_bike/vehicle.glb',
      sizeBytes: 12,
      sha256: 'abcdef1234567890',
      version: 'abcdef123456',
    },
  ],
  tracks: [],
  props: {
    items: [],
    hats: [],
    decor: [
      {
        id: 'rock',
        modelUrl: '/assets-hd/props/rock.glb',
        sizeBytes: 8,
        sha256: '1122334455667788',
        version: '112233445566',
      },
    ],
  },
};

const SAMPLE_MANIFEST = {
  schemaVersion: 1,
  id: 'road_bike',
  displayName: '追风公路车',
  modelFile: 'vehicle.glb',
  stats: { triangles: 14968, bones: 19 },
  metrics: {
    wheelRadiusFront: 0.34,
    wheelRadiusRear: 0.34,
    wheelbase: 1.06,
    crankCenter: [0, 0.31, -0.07],
    length: 1.8,
    height: 1.5,
  },
  nodes: {
    root: 'Bike_Root',
    wheelFront: 'Wheel_Front',
    wheelRear: 'Wheel_Rear',
    forkHandlebar: 'Fork_Handlebar',
    crankset: 'Crankset',
    mountHat: 'Mount_Hat',
    mountFxBoost: 'Mount_FX_Boost',
  },
  teamColorMaterial: 'MAT_TeamColor',
  animations: {},
};

function makeScene(name: string, sharedMat?: THREE.Material): THREE.Group {
  const group = new THREE.Group();
  group.name = name;
  const geo = new THREE.BoxGeometry(1, 1, 1);
  const mat = sharedMat ?? new THREE.MeshStandardMaterial({ name: `MAT_${name}` });
  group.add(new THREE.Mesh(geo, mat));
  return group;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('AssetManager Ultra HD mode', () => {
  it('handles missing /assets-hd/catalog-hd.json cleanly without throwing', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url === '/assets-hd/catalog-hd.json') return new Response('', { status: 404 });
        return new Response('{}', { status: 404 });
      }),
    );
    const manager = new AssetManager();
    const hd = await manager.loadHdCatalog();
    expect(hd).toBeNull();
    expect(manager.isHdAvailable()).toBe(false);
    manager.dispose();
  });

  it('loads HD vehicle with version query, falls back on HD failure, and preserves shared materials on release', async () => {
    const requestedUrls: string[] = [];
    let failRockHd = true;
    const progressEvents: number[] = [];
    const fallbackEvents: string[] = [];

    const stdMat = new THREE.MeshStandardMaterial({ name: 'MAT_TeamColor' });
    const stdDisposeSpy = vi.spyOn(stdMat, 'dispose');
    const hdOnlyMat = new THREE.MeshStandardMaterial({ name: 'MAT_HD_ONLY' });
    const hdDisposeSpy = vi.spyOn(hdOnlyMat, 'dispose');

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string) => {
        requestedUrls.push(input);
        if (input === '/assets/catalog.json') {
          return new Response(JSON.stringify(SAMPLE_CATALOG), { status: 200 });
        }
        if (input === '/assets-hd/catalog-hd.json') {
          return new Response(JSON.stringify(SAMPLE_HD_CATALOG), { status: 200 });
        }
        if (input === '/assets/vehicles/road_bike/manifest.json') {
          return new Response(JSON.stringify(SAMPLE_MANIFEST), { status: 200 });
        }
        if (input.startsWith('/assets-hd/vehicles/road_bike/vehicle.glb?v=')) {
          return new Response(new Uint8Array([1, 2, 3, 4]), {
            status: 200,
            headers: { 'content-length': '4' },
          });
        }
        if (input.startsWith('/assets-hd/props/rock.glb?v=') && failRockHd) {
          return new Response('', { status: 502 });
        }
        return new Response('', { status: 404 });
      }),
    );

    const manager = new AssetManager();
    manager.setHdCallbacks({
      onProgress: (p) => progressEvents.push(p.loadedBytes),
      onFallback: (e) => fallbackEvents.push(`${e.kind}:${e.id}`),
    });
    const loader = (manager as unknown as {
      loader: {
        loadAsync: (url: string) => Promise<{ scene: THREE.Group; animations: THREE.AnimationClip[] }>;
        parseAsync: (buf: ArrayBuffer, path: string) => Promise<{ scene: THREE.Group; animations: THREE.AnimationClip[] }>;
      };
    }).loader;

    loader.loadAsync = vi.fn(async (url: string) => ({
      scene: makeScene(url.includes('rock') ? 'std_rock' : 'std_bike', stdMat),
      animations: [],
    }));
    loader.parseAsync = vi.fn(async () => ({
      scene: makeScene('hd_bike', hdOnlyMat),
      animations: [],
    }));

    await manager.loadCatalog();
    await manager.loadHdCatalog();
    expect(manager.isHdAvailable()).toBe(true);

    // Load standard bike first so stdMat is referenced by a standard scene
    await manager.loadVehicle('road_bike');
    expect(manager.getVehicleTemplate('road_bike').scene.name).toBe('std_bike');

    // Switch to Ultra HD
    manager.setHdEnabled(true);
    await manager.loadVehicle('road_bike');
    expect(manager.getVehicleTemplate('road_bike').scene.name).toBe('hd_bike');
    expect(requestedUrls.some((u) => u.includes('?v=abcdef123456'))).toBe(true);
    expect(progressEvents.length).toBeGreaterThan(0);

    // HD prop failure falls back cleanly to standard rock
    await manager.loadProp('rock');
    expect(manager.getPropTemplate('rock').scene.name).toBe('std_rock');
    expect(fallbackEvents).toEqual(['prop:rock']);

    // Release HD assets disposes HD-only material, never standard shared material
    manager.releaseHdAssets();
    expect(hdDisposeSpy).toHaveBeenCalledTimes(1);
    expect(stdDisposeSpy).not.toHaveBeenCalled();

    // After disabling HD, standard bike is still cached and intact
    manager.setHdEnabled(false);
    expect(manager.getVehicleTemplate('road_bike').scene.name).toBe('std_bike');
    manager.dispose();
    failRockHd = false;
    expect(failRockHd).toBe(false);
  });

  it('deduplicates shared HD KTX2 textures across props, preserves UV transforms, and disposes once', async () => {
    const ktxCatalog: HdAssetCatalog = {
      schemaVersion: 1,
      profile: 'ultra',
      generatedAt: '2027-01-01T00:00:00.000Z',
      textures: {
        wood_albedo: {
          url: '/assets-hd/textures/wood_albedo.ktx2',
          sizeBytes: 16,
          sha256: 'aaaa111122223333',
          version: 'aaaa11112222',
          mimeType: 'image/ktx2',
          colorSpace: 'srgb',
        },
        wood_normal: {
          url: '/assets-hd/textures/wood_normal.ktx2',
          sizeBytes: 16,
          sha256: 'bbbb111122223333',
          version: 'bbbb11112222',
          mimeType: 'image/ktx2',
          colorSpace: 'linear',
        },
      },
      vehicles: [],
      tracks: [],
      props: {
        items: [],
        hats: [],
        decor: [
          { id: 'rock', modelUrl: '/assets-hd/props/rock.glb', sizeBytes: 4, sha256: '1111', version: '1111' },
          { id: 'bus_stop', modelUrl: '/assets-hd/props/bus_stop.glb', sizeBytes: 4, sha256: '2222', version: '2222' },
        ],
      },
    };

    const fetchedTexUrls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string) => {
        if (input === '/assets-hd/catalog-hd.json') {
          return new Response(JSON.stringify(ktxCatalog), { status: 200 });
        }
        if (input.startsWith('/assets-hd/textures/')) {
          fetchedTexUrls.push(input);
          return new Response(new Uint8Array([1, 2, 3, 4]), {
            status: 200,
            headers: { 'content-length': '4' },
          });
        }
        return new Response(new Uint8Array([5, 6, 7, 8]), {
          status: 200,
          headers: { 'content-length': '4' },
        });
      }),
    );

    const parsedTextures: THREE.Texture[] = [];
    const manager = new AssetManager();
    const internals = manager as unknown as {
      loader: {
        parseAsync: (buf: ArrayBuffer, path: string) => Promise<{ scene: THREE.Group; animations: THREE.AnimationClip[] }>;
      };
      ktx2Loader: {
        parse: (buf: ArrayBuffer, onLoad: (t: THREE.Texture) => void, onError: (e: unknown) => void) => void;
        dispose: () => void;
      };
    };
    internals.ktx2Loader = {
      parse: (_buf, onLoad) => {
        const tex = new THREE.Texture();
        parsedTextures.push(tex);
        onLoad(tex);
      },
      dispose: vi.fn(),
    };

    let callIdx = 0;
    internals.loader.parseAsync = vi.fn(async () => {
      callIdx += 1;
      const mat = new THREE.MeshStandardMaterial({ name: `MAT_Wood_${callIdx}` });
      mat.userData.hdTextures =
        callIdx === 1
          ? {
              map: { name: 'wood_albedo' },
              normalMap: { name: 'wood_normal', normalScale: 0.75 },
            }
          : {
              map: { name: 'wood_albedo', repeat: [2, 3], offset: [0.5, 0.25] },
              normalMap: { name: 'wood_normal', normalScale: 0.5 },
            };
      const group = new THREE.Group();
      group.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), mat));
      return { scene: group, animations: [] };
    });

    await manager.loadHdCatalog();
    manager.setHdEnabled(true);
    const [rock, busStop] = await Promise.all([manager.loadProp('rock'), manager.loadProp('bus_stop')]);

    // Shared KTX2 textures fetched & parsed exactly once even under concurrent loads.
    expect(fetchedTexUrls.sort()).toEqual([
      '/assets-hd/textures/wood_albedo.ktx2?v=aaaa11112222',
      '/assets-hd/textures/wood_normal.ktx2?v=bbbb11112222',
    ]);
    expect(parsedTextures).toHaveLength(2);

    const rockMat = (rock.scene.children[0] as THREE.Mesh).material as THREE.MeshStandardMaterial;
    const busMat = (busStop.scene.children[0] as THREE.Mesh).material as THREE.MeshStandardMaterial;
    expect(rockMat.map).toBe(parsedTextures[0]);
    expect(rockMat.map?.colorSpace).toBe(THREE.SRGBColorSpace);
    expect(rockMat.normalMap?.colorSpace).toBe(THREE.NoColorSpace);
    expect(rockMat.normalScale.x).toBeCloseTo(0.75);
    // Transformed view clones CPU transform while sharing the exact same GPU source.
    expect(busMat.map).not.toBe(rockMat.map);
    expect(busMat.map?.source).toBe(rockMat.map?.source);
    expect(busMat.map?.repeat.toArray()).toEqual([2, 3]);
    expect(busMat.map?.offset.toArray()).toEqual([0.5, 0.25]);
    expect(busMat.normalScale.x).toBeCloseTo(0.5);

    const disposeSpies = parsedTextures.map((t) => vi.spyOn(t, 'dispose'));
    manager.releaseHdAssets();
    expect(disposeSpies[0]).toHaveBeenCalledTimes(1);
    expect(disposeSpies[1]).toHaveBeenCalledTimes(1);
    manager.dispose();
  });

  it('preloads all HD catalog resources (vehicles, tracks, items, hats, decor, standalone textures) with monotonic cumulative progress', async () => {
    const fullCatalog = {
      ...SAMPLE_CATALOG,
      tracks: [
        ...SAMPLE_CATALOG.tracks,
        {
          id: 'neon_city',
          displayName: '霓虹都市立交',
          modelUrl: '/assets/tracks/neon_city/track.glb',
          metaUrl: '/assets/tracks/neon_city/meta.json',
          totalLength: 1000,
          defaultLaps: 2,
          skyPreset: 'neon_night',
        },
      ],
      props: {
        items: [{ id: 'item_box', modelUrl: '/assets/props/item_box.glb' }],
        hats: [{ id: 'hat_crown', modelUrl: '/assets/props/hat_crown.glb' }],
        decor: [{ id: 'rock', modelUrl: '/assets/props/rock.glb' }],
      },
    };
    const fullHdCatalog: HdAssetCatalog = {
      schemaVersion: 1,
      profile: 'ultra',
      generatedAt: '2027-01-01T00:00:00.000Z',
      textures: {
        solo_albedo: {
          url: '/assets-hd/textures/solo_albedo.ktx2',
          sizeBytes: 100,
          sha256: 'aaaa1111',
          version: 'aaaa1111',
          mimeType: 'image/ktx2',
          colorSpace: 'srgb',
        },
      },
      vehicles: [
        {
          id: 'road_bike',
          modelUrl: '/assets-hd/vehicles/road_bike/vehicle.glb',
          sizeBytes: 10,
          sha256: 'v1',
          version: 'v1',
        },
      ],
      tracks: [
        {
          id: 'sunny_seaside',
          modelUrl: '/assets-hd/tracks/sunny_seaside/track.glb',
          sizeBytes: 40,
          sha256: 't1',
          version: 't1',
        },
        {
          id: 'neon_city',
          modelUrl: '/assets-hd/tracks/neon_city/track.glb',
          sizeBytes: 50,
          sha256: 't2',
          version: 't2',
        },
      ],
      props: {
        items: [
          {
            id: 'item_box',
            modelUrl: '/assets-hd/props/item_box.glb',
            sizeBytes: 15,
            sha256: 'i1',
            version: 'i1',
          },
        ],
        hats: [
          {
            id: 'hat_crown',
            modelUrl: '/assets-hd/props/hat_crown.glb',
            sizeBytes: 12,
            sha256: 'h1',
            version: 'h1',
          },
        ],
        decor: [
          {
            id: 'rock',
            modelUrl: '/assets-hd/props/rock.glb',
            sizeBytes: 23,
            sha256: 'd1',
            version: 'd1',
          },
        ],
      },
    };

    const fetchedHd: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string) => {
        if (input === '/assets/catalog.json') {
          return new Response(JSON.stringify(fullCatalog), { status: 200 });
        }
        if (input === '/assets-hd/catalog-hd.json') {
          return new Response(JSON.stringify(fullHdCatalog), { status: 200 });
        }
        if (input === '/assets/vehicles/road_bike/manifest.json') {
          return new Response(JSON.stringify(SAMPLE_MANIFEST), { status: 200 });
        }
        if (input.endsWith('/meta.json')) {
          return new Response(
            JSON.stringify({ schemaVersion: 1, id: 'track', totalLength: 1000, triggers: [] }),
            { status: 200 },
          );
        }
        if (input.startsWith('/assets-hd/')) {
          fetchedHd.push(input);
          return new Response(new Uint8Array([1, 2, 3, 4]), {
            status: 200,
            headers: { 'content-length': '4' },
          });
        }
        return new Response('', { status: 404 });
      }),
    );

    const manager = new AssetManager();
    const internals = manager as unknown as {
      loader: {
        parseAsync: (buf: ArrayBuffer, path: string) => Promise<{ scene: THREE.Group; animations: THREE.AnimationClip[] }>;
      };
      ktx2Loader: {
        parse: (buf: ArrayBuffer, onLoad: (t: THREE.Texture) => void, onError: (e: unknown) => void) => void;
        dispose: () => void;
      };
    };
    internals.ktx2Loader = {
      parse: (_buf, onLoad) => onLoad(new THREE.Texture()),
      dispose: vi.fn(),
    };
    internals.loader.parseAsync = vi.fn(async () => ({
      scene: makeScene('hd_asset'),
      animations: [],
    }));

    const snapshots: Array<{ loadedBytes: number; totalBytes: number; completedCount: number; done: boolean }> = [];
    await manager.loadCatalog();
    await manager.loadHdCatalog();
    manager.setHdEnabled(true);

    const result = await manager.preloadAllHdAssets({
      priorityVehicleIds: ['road_bike'],
      priorityTrackIds: ['sunny_seaside'],
      concurrency: 2,
      onProgress: (p) =>
        snapshots.push({
          loadedBytes: p.loadedBytes,
          totalBytes: p.totalBytes,
          completedCount: p.completedCount,
          done: p.done,
        }),
    });

    expect(result).toEqual({
      loadedCount: 7,
      failedCount: 0,
      aborted: false,
      totalCount: 7,
      totalBytes: 250,
    });
    expect(fetchedHd).toHaveLength(7);
    expect(fetchedHd.slice(0, 2)).toEqual([
      '/assets-hd/vehicles/road_bike/vehicle.glb?v=v1',
      '/assets-hd/tracks/sunny_seaside/track.glb?v=t1',
    ]);
    expect(manager.hasVehicle('road_bike')).toBe(true);
    expect(manager.hasTrack('sunny_seaside')).toBe(true);
    expect(manager.hasTrack('neon_city')).toBe(true);
    expect(manager.hasProp('item_box')).toBe(true);
    expect(manager.hasProp('hat_crown')).toBe(true);
    expect(manager.hasProp('rock')).toBe(true);

    for (let i = 1; i < snapshots.length; i += 1) {
      expect(snapshots[i].loadedBytes).toBeGreaterThanOrEqual(snapshots[i - 1].loadedBytes);
      expect(snapshots[i].totalBytes).toBe(250);
    }
    expect(snapshots[snapshots.length - 1]).toMatchObject({
      loadedBytes: 250,
      totalBytes: 250,
      completedCount: 7,
      done: true,
    });
    manager.dispose();
  });

  it('aborts in-flight HD preload cleanly when HD is disabled without firing fallback callbacks', async () => {
    const abortCatalog: HdAssetCatalog = {
      schemaVersion: 1,
      profile: 'ultra',
      generatedAt: '2027-01-01T00:00:00.000Z',
      vehicles: [],
      tracks: [
        {
          id: 'sunny_seaside',
          modelUrl: '/assets-hd/tracks/sunny_seaside/track.glb',
          sizeBytes: 100,
          sha256: 't1',
          version: 't1',
        },
        {
          id: 'neon_city',
          modelUrl: '/assets-hd/tracks/neon_city/track.glb',
          sizeBytes: 100,
          sha256: 't2',
          version: 't2',
        },
      ],
      props: { items: [], hats: [], decor: [] },
    };
    const fallbackSpy = vi.fn();
    let abortedSignals = 0;
    const fetchedUrls: string[] = [];

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string, init?: RequestInit) => {
        if (input === '/assets/catalog.json') {
          return new Response(
            JSON.stringify({
              ...SAMPLE_CATALOG,
              tracks: [
                ...SAMPLE_CATALOG.tracks,
                {
                  id: 'neon_city',
                  displayName: '霓虹都市立交',
                  modelUrl: '/assets/tracks/neon_city/track.glb',
                  metaUrl: '/assets/tracks/neon_city/meta.json',
                  totalLength: 1000,
                  defaultLaps: 2,
                  skyPreset: 'neon_night',
                },
              ],
            }),
            { status: 200 },
          );
        }
        if (input === '/assets-hd/catalog-hd.json') {
          return new Response(JSON.stringify(abortCatalog), { status: 200 });
        }
        if (input.endsWith('/meta.json')) {
          return new Response(
            JSON.stringify({ schemaVersion: 1, id: 'track', totalLength: 1000, triggers: [] }),
            { status: 200 },
          );
        }
        if (input.startsWith('/assets-hd/tracks/')) {
          fetchedUrls.push(input);
          return await new Promise<Response>((_resolve, reject) => {
            const onAbort = () => {
              abortedSignals += 1;
              const err = new Error('aborted');
              err.name = 'AbortError';
              reject(err);
            };
            if (init?.signal?.aborted) onAbort();
            else init?.signal?.addEventListener('abort', onAbort, { once: true });
          });
        }
        return new Response('', { status: 404 });
      }),
    );

    const manager = new AssetManager();
    manager.setHdCallbacks({ onFallback: fallbackSpy });
    await manager.loadCatalog();
    await manager.loadHdCatalog();
    manager.setHdEnabled(true);

    const preloadPromise = manager.preloadAllHdAssets({ concurrency: 1 });
    await new Promise((r) => setTimeout(r, 10));
    manager.setHdEnabled(false);
    const result = await preloadPromise;

    expect(result.aborted).toBe(true);
    expect(abortedSignals).toBe(1);
    expect(fetchedUrls).toHaveLength(1);
    expect(fallbackSpy).not.toHaveBeenCalled();
    manager.dispose();
  });

  it('reuses cached HD binaries across sessions and only re-downloads entries whose version changed', async () => {
    const hdCache = createMemoryHdAssetCache();
    let trackNeonVersion = 'neon-v1';
    const fetchedHdUrls: string[] = [];

    const makeCatalog = (): HdAssetCatalog => ({
      schemaVersion: 1,
      profile: 'ultra',
      generatedAt: '2027-01-01T00:00:00.000Z',
      vehicles: [],
      tracks: [
        {
          id: 'sunny_seaside',
          modelUrl: '/assets-hd/tracks/sunny_seaside/track.glb',
          sizeBytes: 4,
          sha256: 'sea-v1',
          version: 'sea-v1',
        },
        {
          id: 'neon_city',
          modelUrl: '/assets-hd/tracks/neon_city/track.glb',
          sizeBytes: 4,
          sha256: trackNeonVersion,
          version: trackNeonVersion,
        },
      ],
      props: { items: [], hats: [], decor: [] },
    });

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string) => {
        if (input === '/assets/catalog.json') {
          return new Response(
            JSON.stringify({
              ...SAMPLE_CATALOG,
              tracks: [
                ...SAMPLE_CATALOG.tracks,
                {
                  id: 'neon_city',
                  displayName: '霓虹都市立交',
                  modelUrl: '/assets/tracks/neon_city/track.glb',
                  metaUrl: '/assets/tracks/neon_city/meta.json',
                  totalLength: 1000,
                  defaultLaps: 2,
                  skyPreset: 'neon_night',
                },
              ],
            }),
            { status: 200 },
          );
        }
        if (input === '/assets-hd/catalog-hd.json') {
          return new Response(JSON.stringify(makeCatalog()), { status: 200 });
        }
        if (input.endsWith('/meta.json')) {
          return new Response(
            JSON.stringify({ schemaVersion: 1, id: 'track', totalLength: 1000, triggers: [] }),
            { status: 200 },
          );
        }
        if (input.startsWith('/assets-hd/tracks/')) {
          fetchedHdUrls.push(input);
          return new Response(new Uint8Array([1, 2, 3, 4]), {
            status: 200,
            headers: { 'content-length': '4' },
          });
        }
        return new Response('', { status: 404 });
      }),
    );

    const setupManager = () => {
      const m = new AssetManager({ hdCache });
      (m as unknown as {
        loader: {
          parseAsync: (buf: ArrayBuffer, path: string) => Promise<{ scene: THREE.Group; animations: THREE.AnimationClip[] }>;
        };
      }).loader.parseAsync = vi.fn(async () => ({ scene: makeScene('hd_track'), animations: [] }));
      return m;
    };

    // Session 1: cold cache downloads both tracks and persists them.
    const m1 = setupManager();
    await m1.loadCatalog();
    await m1.loadHdCatalog();
    m1.setHdEnabled(true);
    await m1.preloadAllHdAssets();
    expect(fetchedHdUrls).toEqual([
      '/assets-hd/tracks/sunny_seaside/track.glb?v=sea-v1',
      '/assets-hd/tracks/neon_city/track.glb?v=neon-v1',
    ]);
    expect(await m1.getHdCacheStats()).toEqual({ count: 2, totalBytes: 8 });
    m1.dispose();

    // Session 2: unchanged versions hit persistent cache (0 network fetches).
    fetchedHdUrls.length = 0;
    const m2 = setupManager();
    await m2.loadCatalog();
    await m2.loadHdCatalog();
    m2.setHdEnabled(true);
    await m2.preloadAllHdAssets();
    expect(fetchedHdUrls).toEqual([]);
    expect(m2.hasTrack('sunny_seaside')).toBe(true);
    expect(m2.hasTrack('neon_city')).toBe(true);
    m2.dispose();

    // Session 3: only neon_city updated -> prunes old neon-v1 and downloads only neon-v2.
    fetchedHdUrls.length = 0;
    trackNeonVersion = 'neon-v2';
    const m3 = setupManager();
    await m3.loadCatalog();
    await m3.loadHdCatalog();
    m3.setHdEnabled(true);
    await m3.preloadAllHdAssets();
    expect(fetchedHdUrls).toEqual(['/assets-hd/tracks/neon_city/track.glb?v=neon-v2']);
    expect(await hdCache.get('track:neon_city', 'neon-v1')).toBeNull();
    expect(await hdCache.get('track:neon_city', 'neon-v2')).not.toBeNull();

    const cleared = await m3.clearHdCache();
    expect(cleared).toEqual({ count: 2, totalBytes: 8 });
    expect(await m3.getHdCacheStats()).toEqual({ count: 0, totalBytes: 0 });
    m3.dispose();
  });

  it('self-heals corrupted cached HD entries by deleting and refetching once', async () => {
    const hdCache = createMemoryHdAssetCache();
    await hdCache.put('prop:rock', 'rock-v1', new Uint8Array([0, 0, 0]).buffer);
    let fetchCount = 0;
    let parseCount = 0;
    const fallbackSpy = vi.fn();

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string) => {
        if (input === '/assets-hd/catalog-hd.json') {
          return new Response(
            JSON.stringify({
              schemaVersion: 1,
              profile: 'ultra',
              generatedAt: '2027-01-01T00:00:00.000Z',
              vehicles: [],
              tracks: [],
              props: {
                items: [],
                hats: [],
                decor: [
                  {
                    id: 'rock',
                    modelUrl: '/assets-hd/props/rock.glb',
                    sizeBytes: 4,
                    sha256: 'rock-v1',
                    version: 'rock-v1',
                  },
                ],
              },
            }),
            { status: 200 },
          );
        }
        if (input.startsWith('/assets-hd/props/rock.glb?v=rock-v1')) {
          fetchCount += 1;
          return new Response(new Uint8Array([9, 8, 7, 6]), {
            status: 200,
            headers: { 'content-length': '4' },
          });
        }
        return new Response('', { status: 404 });
      }),
    );

    const manager = new AssetManager({ hdCache });
    manager.setHdCallbacks({ onFallback: fallbackSpy });
    (manager as unknown as {
      loader: {
        parseAsync: (buf: ArrayBuffer, path: string) => Promise<{ scene: THREE.Group; animations: THREE.AnimationClip[] }>;
      };
    }).loader.parseAsync = vi.fn(async () => {
      parseCount += 1;
      if (parseCount === 1) throw new Error('corrupt glb');
      return { scene: makeScene('healed_rock'), animations: [] };
    });

    await manager.loadHdCatalog();
    manager.setHdEnabled(true);
    const asset = await manager.loadProp('rock');
    expect(asset.scene.name).toBe('healed_rock');
    expect(fetchCount).toBe(1);
    expect(parseCount).toBe(2);
    expect(fallbackSpy).not.toHaveBeenCalled();
    const repaired = await hdCache.get('prop:rock', 'rock-v1');
    expect(repaired ? Array.from(new Uint8Array(repaired)) : null).toEqual([9, 8, 7, 6]);
    manager.dispose();
  });
});
