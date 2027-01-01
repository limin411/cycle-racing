#!/usr/bin/env node
/**
 * Sync Cycle Racing Ultra HD runtime pack (and optional source archives) to RustFS / S3.
 *
 * Uses pure Node.js built-ins (crypto + http/https) with AWS Signature V4 (path-style),
 * zero extra dependencies, and never prints secret keys.
 *
 * Environment variables (or CLI flags):
 *   HD_ASSETS_S3_ENDPOINT   e.g. http://192.168.8.190:30910
 *   HD_ASSETS_S3_BUCKET     default: cycle-racing-hd
 *   HD_ASSETS_S3_PREFIX     default: runtime/v1
 *   HD_ASSETS_S3_REGION     default: us-east-1
 *   HD_ASSETS_S3_ACCESS_KEY
 *   HD_ASSETS_S3_SECRET_KEY
 *
 * Usage:
 *   node scripts/sync-assets-hd.mjs [--dry-run] [--verify] [--ensure-bucket] [--sources]
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT, 'build', 'hd-dist');

function parseArgs(argv) {
  const opts = {
    dryRun: false,
    verify: false,
    ensureBucket: false,
    sources: false,
    endpoint: process.env.HD_ASSETS_S3_ENDPOINT ?? '',
    bucket: process.env.HD_ASSETS_S3_BUCKET ?? 'cycle-racing-hd',
    prefix: process.env.HD_ASSETS_S3_PREFIX ?? 'runtime/v1',
    sourcesPrefix: process.env.HD_ASSETS_S3_SOURCES_PREFIX ?? 'sources/v1',
    region: process.env.HD_ASSETS_S3_REGION ?? 'us-east-1',
    accessKey: process.env.HD_ASSETS_S3_ACCESS_KEY ?? '',
    secretKey: process.env.HD_ASSETS_S3_SECRET_KEY ?? '',
    distDir: DIST_DIR,
  };
  for (const arg of argv) {
    if (arg === '--') continue;
    if (arg === '--dry-run') opts.dryRun = true;
    else if (arg === '--verify') opts.verify = true;
    else if (arg === '--ensure-bucket') opts.ensureBucket = true;
    else if (arg === '--sources') opts.sources = true;
    else if (arg.startsWith('--endpoint=')) opts.endpoint = arg.slice('--endpoint='.length);
    else if (arg.startsWith('--bucket=')) opts.bucket = arg.slice('--bucket='.length);
    else if (arg.startsWith('--prefix=')) opts.prefix = arg.slice('--prefix='.length);
    else if (arg.startsWith('--region=')) opts.region = arg.slice('--region='.length);
    else if (arg.startsWith('--dist=')) opts.distDir = path.resolve(arg.slice('--dist='.length));
    else throw new Error(`unknown argument "${arg}"`);
  }
  opts.prefix = opts.prefix.replace(/^\/+|\/+$/g, '');
  opts.sourcesPrefix = opts.sourcesPrefix.replace(/^\/+|\/+$/g, '');
  return opts;
}

function hmac(key, data) {
  return crypto.createHmac('sha256', key).update(data).digest();
}

function sha256Hex(data) {
  return crypto.createHash('sha256').update(data).digest('hex');
}

function sha256File(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
    stream.on('error', reject);
  });
}

function encodeRfc3986(str) {
  return encodeURIComponent(str).replace(/[!'()*]/g, (ch) =>
    `%${ch.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

function canonicalUri(pathname) {
  return pathname
    .split('/')
    .map((segment) => encodeRfc3986(segment))
    .join('/');
}

function signHeaders({ method, url, region, accessKey, secretKey, payloadHash, extraHeaders = {} }) {
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const service = 's3';

  const baseHeaders = {
    host: url.host,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
    ...extraHeaders,
  };
  const sortedNames = Object.keys(baseHeaders)
    .map((k) => k.toLowerCase())
    .sort();
  const lowered = {};
  for (const [k, v] of Object.entries(baseHeaders)) {
    lowered[k.toLowerCase()] = String(v).trim().replace(/\s+/g, ' ');
  }
  const canonicalHeaders = sortedNames.map((k) => `${k}:${lowered[k]}\n`).join('');
  const signedHeaders = sortedNames.join(';');
  const canonicalRequest = [
    method.toUpperCase(),
    canonicalUri(url.pathname),
    '',
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join('\n');

  const scope = `${dateStamp}/${region}/${service}/aws4_request`;
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, scope, sha256Hex(canonicalRequest)].join('\n');
  const kDate = hmac(`AWS4${secretKey}`, dateStamp);
  const kRegion = hmac(kDate, region);
  const kService = hmac(kRegion, service);
  const kSigning = hmac(kService, 'aws4_request');
  const signature = crypto.createHmac('sha256', kSigning).update(stringToSign).digest('hex');

  return {
    ...lowered,
    authorization: `AWS4-HMAC-SHA256 Credential=${accessKey}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
  };
}

function s3Request(opts, { method, objectPath, extraHeaders = {}, payloadHash, bodyStream, bodyLength }) {
  const base = opts.endpoint.replace(/\/+$/, '');
  const fullPath = objectPath ? `/${opts.bucket}/${objectPath.replace(/^\/+/, '')}` : `/${opts.bucket}`;
  const url = new URL(`${base}${fullPath}`);
  const hash = payloadHash ?? 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';
  const headers = signHeaders({
    method,
    url,
    region: opts.region,
    accessKey: opts.accessKey,
    secretKey: opts.secretKey,
    payloadHash: hash,
    extraHeaders: {
      ...extraHeaders,
      ...(bodyLength !== undefined ? { 'content-length': String(bodyLength) } : {}),
    },
  });
  const transport = url.protocol === 'https:' ? https : http;
  return new Promise((resolve, reject) => {
    const req = transport.request(
      {
        protocol: url.protocol,
        hostname: url.hostname,
        port: url.port || (url.protocol === 'https:' ? 443 : 80),
        path: canonicalUri(url.pathname),
        method,
        headers,
        timeout: 120_000,
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          resolve({
            statusCode: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(chunks).toString('utf8'),
          });
        });
      },
    );
    req.on('error', reject);
    req.on('timeout', () => req.destroy(new Error(`S3 request timeout: ${method} ${fullPath}`)));
    if (bodyStream) {
      bodyStream.on('error', (err) => req.destroy(err));
      bodyStream.pipe(req);
    } else {
      req.end();
    }
  });
}

function contentTypeFor(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.glb') return 'model/gltf-binary';
  if (ext === '.ktx2') return 'image/ktx2';
  if (ext === '.json') return 'application/json; charset=utf-8';
  if (ext === '.png') return 'image/png';
  if (ext === '.webp') return 'image/webp';
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
  if (ext === '.blend') return 'application/octet-stream';
  return 'application/octet-stream';
}

function walkFiles(dir, base = dir) {
  if (!fs.existsSync(dir)) return [];
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) results.push(...walkFiles(full, base));
    else if (entry.isFile() && !entry.name.endsWith('.blend1') && entry.name !== '.DS_Store') {
      results.push({ full, rel: path.relative(base, full).split(path.sep).join('/') });
    }
  }
  return results;
}

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

async function syncFileList(opts, files, prefix, { immutableByExt }) {
  let uploaded = 0;
  let skipped = 0;
  for (const item of files) {
    const key = `${prefix}/${item.rel}`;
    const size = fs.statSync(item.full).size;
    const digest = await sha256File(item.full);
    if (opts.dryRun) {
      console.log(`[sync-hd] DRY-RUN PUT ${key} (${formatBytes(size)}, sha256=${digest.slice(0, 12)})`);
      uploaded += 1;
      continue;
    }
    const head = await s3Request(opts, { method: 'HEAD', objectPath: key });
    if (head.statusCode === 200 && head.headers['x-amz-meta-sha256'] === digest) {
      skipped += 1;
      if (opts.verify) console.log(`[sync-hd] VERIFIED ${key} (unchanged)`);
      continue;
    }
    const isCatalog = item.rel === 'catalog-hd.json';
    const cacheControl =
      immutableByExt && !isCatalog && /\.(glb|ktx2|png|webp|jpg|jpeg)$/i.test(item.rel)
        ? 'public, max-age=31536000, immutable'
        : 'no-cache';
    const stream = fs.createReadStream(item.full);
    const res = await s3Request(opts, {
      method: 'PUT',
      objectPath: key,
      payloadHash: digest,
      bodyStream: stream,
      bodyLength: size,
      extraHeaders: {
        'content-type': contentTypeFor(item.full),
        'cache-control': cacheControl,
        'x-amz-meta-sha256': digest,
      },
    });
    if (res.statusCode < 200 || res.statusCode >= 300) {
      throw new Error(`PUT ${key} failed: HTTP ${res.statusCode} ${res.body.slice(0, 240)}`);
    }
    uploaded += 1;
    console.log(`[sync-hd] PUT ${key} (${formatBytes(size)}) -> HTTP ${res.statusCode}`);
    if (opts.verify) {
      const check = await s3Request(opts, { method: 'HEAD', objectPath: key });
      if (check.statusCode !== 200 || check.headers['x-amz-meta-sha256'] !== digest) {
        throw new Error(`VERIFY failed for ${key} (HTTP ${check.statusCode})`);
      }
    }
  }
  return { uploaded, skipped };
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (!opts.dryRun && (!opts.endpoint || !opts.accessKey || !opts.secretKey)) {
    throw new Error(
      'Missing S3 config: set HD_ASSETS_S3_ENDPOINT, HD_ASSETS_S3_ACCESS_KEY, HD_ASSETS_S3_SECRET_KEY (or use --dry-run)',
    );
  }
  if (!opts.dryRun && opts.ensureBucket) {
    const check = await s3Request(opts, { method: 'HEAD', objectPath: '' });
    if (check.statusCode === 200) {
      console.log(`[sync-hd] bucket "${opts.bucket}" already exists`);
    } else if (check.statusCode === 404 || check.statusCode === 403) {
      const create = await s3Request(opts, { method: 'PUT', objectPath: '' });
      if (create.statusCode !== 200 && create.statusCode !== 204 && create.statusCode !== 409) {
        throw new Error(`create bucket "${opts.bucket}" failed: HTTP ${create.statusCode} ${create.body.slice(0, 200)}`);
      }
      console.log(`[sync-hd] bucket "${opts.bucket}" ensured (HTTP ${create.statusCode})`);
    } else {
      throw new Error(`HEAD bucket "${opts.bucket}" failed: HTTP ${check.statusCode}`);
    }
  }

  // Upload runtime HD files first, catalog-hd.json last (atomic visibility).
  const runtimeFiles = walkFiles(opts.distDir).sort((a, b) => {
    const aCat = a.rel === 'catalog-hd.json' ? 1 : 0;
    const bCat = b.rel === 'catalog-hd.json' ? 1 : 0;
    if (aCat !== bCat) return aCat - bCat;
    return a.rel.localeCompare(b.rel);
  });
  if (runtimeFiles.length === 0) {
    console.log(`[sync-hd] no files in ${path.relative(ROOT, opts.distDir)} (run pnpm assets:build-hd first)`);
  } else {
    const res = await syncFileList(opts, runtimeFiles, opts.prefix, { immutableByExt: true });
    console.log(`[sync-hd] runtime synced: uploaded=${res.uploaded} skipped=${res.skipped}`);
  }

  if (opts.sources) {
    const sourceMappings = [
      { dir: path.join(ROOT, 'blender', 'hd'), sub: 'blender-hd' },
      { dir: path.join(ROOT, 'build', 'tripo-raw'), sub: 'tripo-raw' },
      { dir: path.join(ROOT, 'blender', 'textures-4k'), sub: 'textures-4k' },
    ];
    for (const { dir, sub } of sourceMappings) {
      const files = walkFiles(dir);
      if (files.length === 0) continue;
      const res = await syncFileList(opts, files, `${opts.sourcesPrefix}/${sub}`, {
        immutableByExt: false,
      });
      console.log(`[sync-hd] source/${sub} synced: uploaded=${res.uploaded} skipped=${res.skipped}`);
    }
  }
}

main().catch((error) => {
  console.error(`[sync-hd] ERROR: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
