import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { AssetManager, type HdAssetCatalog } from './AssetManager';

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
});
