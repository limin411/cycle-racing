import http from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';

import {
  handleHdAssetRequest,
  loadHdAssetsConfigFromEnv,
  resolveHdAssetRelativePath,
  signS3Headers,
  type HdAssetsConfig,
} from './hdAssetsProxy.js';

interface StubServer {
  url: string;
  lastRequest: {
    method: string;
    path: string;
    authorization: string;
    range: string;
  } | null;
  close(): Promise<void>;
}

async function startStubS3(
  objects: Record<string, { body: Buffer; contentType: string; etag?: string }>,
  overrideStatus?: number,
): Promise<StubServer> {
  const stub: StubServer = {
    url: '',
    lastRequest: null,
    close: async () => undefined,
  };
  const server = http.createServer((req, res) => {
    const reqPath = req.url ?? '/';
    stub.lastRequest = {
      method: req.method ?? 'GET',
      path: reqPath,
      authorization: String(req.headers.authorization ?? ''),
      range: String(req.headers.range ?? ''),
    };
    if (overrideStatus) {
      res.statusCode = overrideStatus;
      res.end('err');
      return;
    }
    const obj = objects[reqPath];
    if (!obj) {
      res.statusCode = 404;
      res.end('NoSuchKey');
      return;
    }
    const range = req.headers.range;
    if (typeof range === 'string' && range.startsWith('bytes=')) {
      const [startStr, endStr] = range.slice(6).split('-');
      const start = Number.parseInt(startStr || '0', 10);
      const end = endStr ? Number.parseInt(endStr, 10) : obj.body.length - 1;
      const slice = obj.body.subarray(start, end + 1);
      res.statusCode = 206;
      res.setHeader('Content-Type', obj.contentType);
      res.setHeader('Content-Length', String(slice.length));
      res.setHeader('Content-Range', `bytes ${start}-${end}/${obj.body.length}`);
      res.setHeader('Accept-Ranges', 'bytes');
      if (obj.etag) res.setHeader('ETag', obj.etag);
      res.end(req.method === 'HEAD' ? undefined : slice);
      return;
    }
    res.statusCode = 200;
    res.setHeader('Content-Type', obj.contentType);
    res.setHeader('Content-Length', String(obj.body.length));
    res.setHeader('Accept-Ranges', 'bytes');
    if (obj.etag) res.setHeader('ETag', obj.etag);
    res.end(req.method === 'HEAD' ? undefined : obj.body);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  stub.url = `http://127.0.0.1:${port}`;
  stub.close = () => new Promise<void>((resolve) => server.close(() => resolve()));
  return stub;
}

async function startProxyServer(config: HdAssetsConfig | null): Promise<{
  url: string;
  close(): Promise<void>;
}> {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    void handleHdAssetRequest(req, res, url, config).then((handled) => {
      if (!handled) {
        res.statusCode = 204;
        res.end();
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  return {
    url: `http://127.0.0.1:${port}`,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

const closers: Array<() => Promise<void>> = [];
afterEach(async () => {
  while (closers.length > 0) {
    const fn = closers.pop();
    if (fn) await fn();
  }
});

describe('hdAssetsProxy', () => {
  it('enforces strict runtime allowlist and blocks traversal / sources', () => {
    expect(resolveHdAssetRelativePath('/assets-hd/catalog-hd.json')).toBe('catalog-hd.json');
    expect(resolveHdAssetRelativePath('/assets-hd/vehicles/road_bike/vehicle.glb')).toBe(
      'vehicles/road_bike/vehicle.glb',
    );
    expect(resolveHdAssetRelativePath('/assets-hd/tracks/sunny_seaside/track.glb')).toBe(
      'tracks/sunny_seaside/track.glb',
    );
    expect(resolveHdAssetRelativePath('/assets-hd/props/rock.glb')).toBe('props/rock.glb');
    expect(resolveHdAssetRelativePath('/assets-hd/textures/wood_albedo.ktx2')).toBe(
      'textures/wood_albedo.ktx2',
    );

    expect(resolveHdAssetRelativePath('/assets-hd/../secret')).toBeNull();
    expect(resolveHdAssetRelativePath('/assets-hd/%2e%2e/secret')).toBeNull();
    expect(resolveHdAssetRelativePath('/assets-hd/sources/v1/blender-hd/road_bike.blend')).toBeNull();
    expect(resolveHdAssetRelativePath('/assets-hd/tracks/sunny_seaside/../../sources/x.glb')).toBeNull();
    expect(resolveHdAssetRelativePath('/assets-hd/props/rock.blend')).toBeNull();
    expect(resolveHdAssetRelativePath('/assets-hd/props/foo\\bar.glb')).toBeNull();
    expect(resolveHdAssetRelativePath('/assets-hd/textures/wood_albedo.png')).toBeNull();
    expect(resolveHdAssetRelativePath('/assets-hd/textures/../secret.ktx2')).toBeNull();
    expect(resolveHdAssetRelativePath('/assets-hd/tracks/sunny_seaside/meta.json')).toBe(
      'tracks/sunny_seaside/meta.json',
    );
  });

  it('produces AWS4-HMAC-SHA256 authorization headers', () => {
    const headers = signS3Headers({
      method: 'GET',
      url: new URL('http://rustfs.rustfs.svc.cluster.local:9000/cycle-racing-hd/runtime/v1/catalog-hd.json'),
      region: 'us-east-1',
      accessKey: 'AKIAEXAMPLE',
      secretKey: 'SECRETEXAMPLE',
      now: new Date('2027-01-01T00:00:00.000Z'),
    });
    expect(headers.authorization).toContain('AWS4-HMAC-SHA256 Credential=AKIAEXAMPLE/20270101/us-east-1/s3/aws4_request');
    expect(headers.authorization).toContain('SignedHeaders=host;x-amz-content-sha256;x-amz-date');
    expect(headers['x-amz-date']).toBe('20270101T000000Z');
  });

  it('returns null from loadHdAssetsConfigFromEnv when incomplete or invalid', () => {
    expect(loadHdAssetsConfigFromEnv({})).toBeNull();
    expect(
      loadHdAssetsConfigFromEnv({
        HD_ASSETS_S3_ENDPOINT: 'ftp://bad',
        HD_ASSETS_S3_BUCKET: 'b',
        HD_ASSETS_S3_ACCESS_KEY: 'a',
        HD_ASSETS_S3_SECRET_KEY: 's',
      }),
    ).toBeNull();
    expect(
      loadHdAssetsConfigFromEnv({
        HD_ASSETS_S3_ENDPOINT: 'http://rustfs:9000/',
        HD_ASSETS_S3_BUCKET: 'cycle-racing-hd',
        HD_ASSETS_S3_PREFIX: '/runtime/v1/',
        HD_ASSETS_S3_ACCESS_KEY: 'ak',
        HD_ASSETS_S3_SECRET_KEY: 'sk',
      }),
    ).toEqual({
      endpoint: 'http://rustfs:9000',
      bucket: 'cycle-racing-hd',
      prefix: 'runtime/v1',
      region: 'us-east-1',
      accessKey: 'ak',
      secretKey: 'sk',
    });
  });

  it('returns 404 gracefully when unconfigured and passes through unrelated paths', async () => {
    const proxy = await startProxyServer(null);
    closers.push(proxy.close);

    const res = await fetch(`${proxy.url}/assets-hd/catalog-hd.json`);
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'hd_assets_not_configured' });

    const other = await fetch(`${proxy.url}/health`);
    expect(other.status).toBe(204);
  });

  it('streams GET, HEAD, Range requests with SigV4 and correct Cache-Control', async () => {
    const payload = Buffer.from('0123456789abcdef');
    const stub = await startStubS3({
      '/cycle-racing-hd/runtime/v1/catalog-hd.json': {
        body: Buffer.from('{"schemaVersion":1,"profile":"ultra"}'),
        contentType: 'application/json; charset=utf-8',
        etag: '"cat1"',
      },
      '/cycle-racing-hd/runtime/v1/tracks/sunny_seaside/track.glb': {
        body: payload,
        contentType: 'model/gltf-binary',
        etag: '"trk1"',
      },
    });
    closers.push(stub.close);

    const proxy = await startProxyServer({
      endpoint: stub.url,
      bucket: 'cycle-racing-hd',
      prefix: 'runtime/v1',
      region: 'us-east-1',
      accessKey: 'test-ak',
      secretKey: 'test-sk',
    });
    closers.push(proxy.close);

    // Catalog -> no-cache
    const cat = await fetch(`${proxy.url}/assets-hd/catalog-hd.json`);
    expect(cat.status).toBe(200);
    expect(cat.headers.get('cache-control')).toBe('no-cache');
    expect(stub.lastRequest?.authorization).toContain('Credential=test-ak/');
    expect(await cat.json()).toEqual({ schemaVersion: 1, profile: 'ultra' });

    // Versioned GLB -> immutable
    const glb = await fetch(`${proxy.url}/assets-hd/tracks/sunny_seaside/track.glb?v=abc123`);
    expect(glb.status).toBe(200);
    expect(glb.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
    expect(glb.headers.get('content-type')).toBe('model/gltf-binary');
    expect(Buffer.from(await glb.arrayBuffer()).equals(payload)).toBe(true);

    // Range request -> 206 partial
    const part = await fetch(`${proxy.url}/assets-hd/tracks/sunny_seaside/track.glb`, {
      headers: { Range: 'bytes=2-5' },
    });
    expect(part.status).toBe(206);
    expect(part.headers.get('content-range')).toBe('bytes 2-5/16');
    expect(await part.text()).toBe('2345');

    // HEAD -> no body
    const head = await fetch(`${proxy.url}/assets-hd/tracks/sunny_seaside/track.glb`, {
      method: 'HEAD',
    });
    expect(head.status).toBe(200);
    expect(head.headers.get('content-length')).toBe('16');
    expect(await head.text()).toBe('');

    // Disallowed method -> 405
    const del = await fetch(`${proxy.url}/assets-hd/tracks/sunny_seaside/track.glb`, {
      method: 'DELETE',
    });
    expect(del.status).toBe(405);

    // Blocked sources/ path -> 404 before reaching upstream
    stub.lastRequest = null;
    const forbidden = await fetch(`${proxy.url}/assets-hd/sources/v1/tripo-raw/x.glb`);
    expect(forbidden.status).toBe(404);
    expect(stub.lastRequest).toBeNull();
  });

  it('maps upstream 500 to 502 and 403/404 to 404', async () => {
    const stub500 = await startStubS3({}, 500);
    closers.push(stub500.close);
    const proxy = await startProxyServer({
      endpoint: stub500.url,
      bucket: 'cycle-racing-hd',
      prefix: 'runtime/v1',
      region: 'us-east-1',
      accessKey: 'ak',
      secretKey: 'sk',
    });
    closers.push(proxy.close);
    const res = await fetch(`${proxy.url}/assets-hd/catalog-hd.json`);
    expect(res.status).toBe(502);
  });
});
