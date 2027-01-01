/**
 * Streaming AWS SigV4 (path-style) proxy for optional Ultra HD assets stored in
 * a private RustFS / S3 bucket (`docs/specs/14-ultra-hd-blender-tripo-plan.md`).
 *
 * - Strictly allows GET / HEAD on an explicit runtime asset allowlist only
 *   (never exposes `sources/` or arbitrary bucket keys).
 * - Streams response bodies directly with `pipe()` so serving 120 MB tracks
 *   never buffers into Node.js memory or stalls the 30 Hz simulation loop.
 * - Destroys upstream sockets immediately on client disconnect / timeout.
 * - Returns 404 cleanly when `HD_ASSETS_S3_*` is not configured.
 */

import crypto from 'node:crypto';
import http from 'node:http';
import https from 'node:https';

export const HD_ASSETS_ROUTE_PREFIX = '/assets-hd/';
const EMPTY_PAYLOAD_SHA256 = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';
const DEFAULT_PREFIX = 'runtime/v1';
const DEFAULT_REGION = 'us-east-1';
const DEFAULT_TIMEOUT_MS = 60_000;

const ALLOWLIST_PATTERNS = [
  /^catalog-hd\.json$/,
  /^vehicles\/[A-Za-z0-9_-]{1,64}\/(vehicle\.glb|manifest\.json)$/,
  /^tracks\/[A-Za-z0-9_-]{1,64}\/(track\.glb|meta\.json)$/,
  /^props\/[A-Za-z0-9_-]{1,64}\.glb$/,
  /^textures\/[A-Za-z0-9_-]{1,64}\.ktx2$/,
];

const MIME_BY_EXT: ReadonlyArray<[string, string]> = [
  ['.glb', 'model/gltf-binary'],
  ['.ktx2', 'image/ktx2'],
  ['.json', 'application/json; charset=utf-8'],
];

const FORWARDED_RESPONSE_HEADERS = [
  'content-type',
  'content-length',
  'content-range',
  'accept-ranges',
  'etag',
  'last-modified',
] as const;

export interface HdAssetsConfig {
  endpoint: string;
  bucket: string;
  prefix: string;
  region: string;
  accessKey: string;
  secretKey: string;
  timeoutMs?: number;
}

export function loadHdAssetsConfigFromEnv(
  env: NodeJS.ProcessEnv = process.env,
): HdAssetsConfig | null {
  const endpoint = (env.HD_ASSETS_S3_ENDPOINT ?? '').trim().replace(/\/+$/, '');
  const bucket = (env.HD_ASSETS_S3_BUCKET ?? '').trim();
  const accessKey = (env.HD_ASSETS_S3_ACCESS_KEY ?? '').trim();
  const secretKey = (env.HD_ASSETS_S3_SECRET_KEY ?? '').trim();
  if (!endpoint || !bucket || !accessKey || !secretKey) return null;
  let parsed: URL;
  try {
    parsed = new URL(endpoint);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
  const prefix = (env.HD_ASSETS_S3_PREFIX ?? DEFAULT_PREFIX).trim().replace(/^\/+|\/+$/g, '');
  const region = (env.HD_ASSETS_S3_REGION ?? DEFAULT_REGION).trim() || DEFAULT_REGION;
  return {
    endpoint,
    bucket,
    prefix: prefix || DEFAULT_PREFIX,
    region,
    accessKey,
    secretKey,
  };
}

function hmac(key: Buffer | string, data: string): Buffer {
  return crypto.createHmac('sha256', key).update(data).digest();
}

function sha256Hex(data: string): string {
  return crypto.createHash('sha256').update(data).digest('hex');
}

function encodeRfc3986(value: string): string {
  return encodeURIComponent(value).replace(
    /[!'()*]/g,
    (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

function canonicalUri(pathname: string): string {
  return pathname
    .split('/')
    .map((segment) => encodeRfc3986(segment))
    .join('/');
}

export function signS3Headers(params: {
  method: string;
  url: URL;
  region: string;
  accessKey: string;
  secretKey: string;
  payloadHash?: string;
  extraHeaders?: Record<string, string>;
  now?: Date;
}): Record<string, string> {
  const payloadHash = params.payloadHash ?? EMPTY_PAYLOAD_SHA256;
  const now = params.now ?? new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const service = 's3';

  const lowered: Record<string, string> = {
    host: params.url.host,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
  };
  for (const [key, value] of Object.entries(params.extraHeaders ?? {})) {
    const trimmed = value.trim();
    if (trimmed) lowered[key.toLowerCase()] = trimmed.replace(/\s+/g, ' ');
  }

  const sortedNames = Object.keys(lowered).sort();
  const canonicalHeaders = sortedNames.map((name) => `${name}:${lowered[name]}\n`).join('');
  const signedHeaders = sortedNames.join(';');
  const canonicalRequest = [
    params.method.toUpperCase(),
    canonicalUri(params.url.pathname),
    '',
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join('\n');

  const scope = `${dateStamp}/${params.region}/${service}/aws4_request`;
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    scope,
    sha256Hex(canonicalRequest),
  ].join('\n');
  const kDate = hmac(`AWS4${params.secretKey}`, dateStamp);
  const kRegion = hmac(kDate, params.region);
  const kService = hmac(kRegion, service);
  const kSigning = hmac(kService, 'aws4_request');
  const signature = crypto.createHmac('sha256', kSigning).update(stringToSign).digest('hex');

  return {
    ...lowered,
    authorization:
      `AWS4-HMAC-SHA256 Credential=${params.accessKey}/${scope}, ` +
      `SignedHeaders=${signedHeaders}, Signature=${signature}`,
  };
}

/** Validate and normalize a `/assets-hd/*` path against the strict runtime allowlist. */
export function resolveHdAssetRelativePath(rawPathname: string): string | null {
  if (!rawPathname.startsWith(HD_ASSETS_ROUTE_PREFIX)) return null;
  const rawSuffix = rawPathname.slice(HD_ASSETS_ROUTE_PREFIX.length);
  if (!rawSuffix || rawSuffix.includes('\0') || rawSuffix.includes('\\')) return null;
  let decoded: string;
  try {
    decoded = decodeURIComponent(rawSuffix);
  } catch {
    return null;
  }
  if (
    decoded.includes('\0') ||
    decoded.includes('\\') ||
    decoded.includes('..') ||
    decoded.includes('//') ||
    decoded.startsWith('/')
  ) {
    return null;
  }
  for (const pattern of ALLOWLIST_PATTERNS) {
    if (pattern.test(decoded)) return decoded;
  }
  return null;
}

function defaultContentType(relPath: string): string {
  for (const [ext, mime] of MIME_BY_EXT) {
    if (relPath.endsWith(ext)) return mime;
  }
  return 'application/octet-stream';
}

function sendJsonError(
  res: http.ServerResponse,
  status: number,
  error: string,
  method: string,
): void {
  const body = Buffer.from(JSON.stringify({ error }), 'utf8');
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Length', String(body.length));
  res.setHeader('Cache-Control', 'no-store');
  res.end(method === 'HEAD' ? undefined : body);
}

/**
 * Handle an incoming `/assets-hd/*` HTTP request by streaming from RustFS / S3.
 * Returns `true` if the request was handled (including error responses).
 */
export async function handleHdAssetRequest(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  url: URL,
  config: HdAssetsConfig | null,
): Promise<boolean> {
  if (url.pathname !== '/assets-hd' && !url.pathname.startsWith(HD_ASSETS_ROUTE_PREFIX)) {
    return false;
  }
  const method = (req.method ?? 'GET').toUpperCase();
  if (method !== 'GET' && method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD');
    sendJsonError(res, 405, 'method_not_allowed', method);
    return true;
  }
  const relPath = resolveHdAssetRelativePath(url.pathname);
  if (!relPath) {
    sendJsonError(res, 404, 'hd_asset_not_found', method);
    return true;
  }
  if (!config) {
    sendJsonError(res, 404, 'hd_assets_not_configured', method);
    return true;
  }

  const objectPath = `/${config.bucket}/${config.prefix}/${relPath}`;
  const upstreamUrl = new URL(`${config.endpoint}${objectPath}`);
  const extraHeaders: Record<string, string> = {};
  for (const hdr of ['range', 'if-none-match', 'if-modified-since'] as const) {
    const val = req.headers[hdr];
    if (typeof val === 'string' && val.trim()) extraHeaders[hdr] = val;
  }

  const signedHeaders = signS3Headers({
    method,
    url: upstreamUrl,
    region: config.region,
    accessKey: config.accessKey,
    secretKey: config.secretKey,
    extraHeaders,
  });

  const transport = upstreamUrl.protocol === 'https:' ? https : http;
  const timeoutMs = config.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const isCatalog = relPath === 'catalog-hd.json';
  const hasVersion = Boolean(url.searchParams.get('v'));

  await new Promise<void>((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      resolve();
    };

    const upstreamReq = transport.request(
      {
        protocol: upstreamUrl.protocol,
        hostname: upstreamUrl.hostname,
        port: upstreamUrl.port || (upstreamUrl.protocol === 'https:' ? 443 : 80),
        path: canonicalUri(upstreamUrl.pathname),
        method,
        headers: signedHeaders,
        timeout: timeoutMs,
      },
      (upstreamRes) => {
        const status = upstreamRes.statusCode ?? 502;
        if (status === 404 || status === 403) {
          upstreamRes.resume();
          if (!res.headersSent) sendJsonError(res, 404, 'hd_asset_not_found', method);
          finish();
          return;
        }
        if (status >= 500 || (status !== 200 && status !== 206 && status !== 304)) {
          upstreamRes.resume();
          if (!res.headersSent) sendJsonError(res, 502, 'hd_upstream_error', method);
          finish();
          return;
        }

        res.statusCode = status;
        for (const name of FORWARDED_RESPONSE_HEADERS) {
          const val = upstreamRes.headers[name];
          if (val !== undefined) res.setHeader(name, val);
        }
        if (!upstreamRes.headers['content-type'] && status !== 304) {
          res.setHeader('Content-Type', defaultContentType(relPath));
        }
        res.setHeader(
          'Cache-Control',
          isCatalog
            ? 'no-cache'
            : hasVersion
              ? 'public, max-age=31536000, immutable'
              : 'public, max-age=3600',
        );
        res.setHeader('X-Content-Type-Options', 'nosniff');

        if (method === 'HEAD' || status === 304) {
          upstreamRes.resume();
          res.end();
          finish();
          return;
        }

        const onClientClose = () => {
          if (!res.writableEnded) upstreamRes.destroy();
          finish();
        };
        res.once('close', onClientClose);
        upstreamRes.on('error', () => {
          if (!res.headersSent) sendJsonError(res, 502, 'hd_upstream_stream_error', method);
          else res.destroy();
          finish();
        });
        upstreamRes.on('end', () => {
          res.removeListener('close', onClientClose);
          finish();
        });
        upstreamRes.pipe(res);
      },
    );

    const onClientAbort = () => {
      if (!res.writableEnded) upstreamReq.destroy();
      finish();
    };
    res.once('close', onClientAbort);
    upstreamReq.on('timeout', () => {
      upstreamReq.destroy(new Error('upstream timeout'));
    });
    upstreamReq.on('error', () => {
      res.removeListener('close', onClientAbort);
      if (!res.headersSent) sendJsonError(res, 502, 'hd_upstream_unreachable', method);
      finish();
    });
    upstreamReq.on('response', () => {
      res.removeListener('close', onClientAbort);
    });
    upstreamReq.end();
  });

  return true;
}
