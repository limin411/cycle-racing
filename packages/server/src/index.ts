/**
 * Cycle Racing LAN server entrypoint (02 §3.1–3.3, §4.3).
 *
 * - Serves the built client (packages/client/dist) with SPA fallback, MIME map
 *   and path-traversal guard.
 * - Exposes GET /health and GET /api/lan-info.
 * - Hosts the authoritative RoomManager over WebSocket at /ws.
 * - Prints LAN URL, candidate IPs, AP isolation/firewall notice and ASCII QR.
 * - Handles SIGINT/SIGTERM graceful shutdown.
 */

import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { SHARED_PACKAGE_NAME } from '@cycle-racing/shared';
import { WebSocket, WebSocketServer } from 'ws';

import { getLanInfo, parseLanConfig, type LanInfo } from './http/lan.js';
import {
  createPersistenceStore,
  isValidUuid,
  SlidingWindowRateLimiter,
  type PersistenceStore,
  type RecordType,
} from './persistence/index.js';
import { RoomManager, type RoomClient, type RoomManagerOptions } from './room/RoomManager.js';

export const SERVER_PACKAGE_NAME = '@cycle-racing/server';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_STATIC_DIR = path.resolve(__dirname, '..', '..', 'client', 'dist');

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.wasm': 'application/wasm',
  '.txt': 'text/plain; charset=utf-8',
};

export interface CreateServerOptions {
  /** Port to listen on; 0 picks an ephemeral port (defaults to CLI/env or 3000). */
  port?: number;
  /** Host/interface to bind (defaults to CLI/env or all interfaces). */
  host?: string;
  /** Public URL override for QR codes behind Traefik / reverse proxies. */
  publicUrl?: string;
  /** Optional persistence backend (defaults to env DATABASE_URL or MemoryStore). */
  persistence?: PersistenceStore;
  /** Static client build directory (defaults to packages/client/dist). */
  staticDir?: string;
  /** RoomManager overrides (clock injection, countdown/snapshot tuning...). */
  roomOptions?: Partial<RoomManagerOptions>;
}

export interface CycleRacingServer {
  server: http.Server;
  wss: WebSocketServer;
  room: RoomManager;
  persistence: PersistenceStore;
  port: number;
  host: string;
  lanUrl: string;
  lanInfo: LanInfo;
  url: string;
  close(): Promise<void>;
}

function contentTypeFor(filePath: string): string {
  return MIME_TYPES[path.extname(filePath).toLowerCase()] ?? 'application/octet-stream';
}

function safeStat(filePath: string): fs.Stats | null {
  try {
    return fs.statSync(filePath);
  } catch {
    return null;
  }
}

function sendJson(
  res: http.ServerResponse,
  status: number,
  payload: unknown,
  method: string,
): void {
  const body = Buffer.from(JSON.stringify(payload), 'utf8');
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Length', String(body.length));
  res.end(method === 'HEAD' ? undefined : body);
}

interface HttpContext {
  room: () => RoomManager | undefined;
  lanInfo: () => LanInfo | undefined;
  persistence: () => PersistenceStore | undefined;
  authLimiter: SlidingWindowRateLimiter;
  staticRoot: string;
}

const MAX_JSON_BODY_BYTES = 16 * 1024;

function readJsonBody(req: http.IncomingMessage): Promise<Record<string, unknown> | null> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let total = 0;
    req.on('data', (chunk: Buffer) => {
      total += chunk.length;
      if (total > MAX_JSON_BODY_BYTES) {
        req.destroy();
        resolve(null);
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const text = Buffer.concat(chunks).toString('utf8');
        const parsed = JSON.parse(text);
        resolve(parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null);
      } catch {
        resolve(null);
      }
    });
    req.on('error', () => resolve(null));
  });
}

function clientIpKey(req: http.IncomingMessage): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) {
    return fwd.split(',')[0]!.trim();
  }
  return req.socket.remoteAddress ?? 'unknown';
}

async function handleHttpRequest(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  ctx: HttpContext,
): Promise<void> {
  const method = (req.method ?? 'GET').toUpperCase();
  let url: URL;
  try {
    url = new URL(req.url ?? '/', 'http://localhost');
  } catch {
    res.statusCode = 400;
    res.end('Bad Request');
    return;
  }

  // v0.2 POST endpoints: optional profile claim / cross-device recovery.
  if (method === 'POST' && (url.pathname === '/api/profile/claim' || url.pathname === '/api/profile/login')) {
    const store = ctx.persistence();
    if (!store) {
      sendJson(res, 503, { error: 'not_ready' }, method);
      return;
    }
    if (!ctx.authLimiter.allow(clientIpKey(req))) {
      sendJson(res, 429, { error: 'rate_limited' }, method);
      return;
    }
    const body = await readJsonBody(req);
    if (!body) {
      sendJson(res, 400, { error: 'invalid_json' }, method);
      return;
    }
    const handle = typeof body.handle === 'string' ? body.handle : '';
    const secret = typeof body.secret === 'string' ? body.secret : '';
    if (url.pathname === '/api/profile/claim') {
      const profileId = typeof body.profileId === 'string' ? body.profileId : '';
      const result = await store.setClaimCredential({ profileId, handle, secret });
      if (!result.ok) {
        const status = result.code === 'handle_taken' ? 409 : result.code === 'profile_not_found' ? 404 : 400;
        sendJson(res, status, { error: result.code ?? 'claim_failed' }, method);
        return;
      }
      sendJson(res, 200, { profile: result.profile }, method);
      return;
    }
    const result = await store.loginWithClaim(handle, secret);
    if (!result.ok) {
      sendJson(res, 401, { error: result.code ?? 'invalid_credentials' }, method);
      return;
    }
    sendJson(res, 200, { profile: result.profile }, method);
    return;
  }

  if (method !== 'GET' && method !== 'HEAD') {
    res.statusCode = 405;
    res.setHeader('Allow', 'GET, HEAD, POST');
    res.end('Method Not Allowed');
    return;
  }

  if (url.pathname === '/health') {
    const room = ctx.room();
    const state = room?.getRoomState();
    const store = ctx.persistence();
    sendJson(
      res,
      200,
      {
        ok: true,
        phase: state?.phase ?? 'lobby',
        players: state?.players.length ?? 0,
        tvWatchers: room?.getTvWatcherCount() ?? 0,
        db: store?.backend ?? 'memory',
      },
      method,
    );
    return;
  }

  if (url.pathname === '/api/lan-info') {
    const info = ctx.lanInfo();
    if (!info) {
      sendJson(res, 503, { error: 'not_ready' }, method);
      return;
    }
    sendJson(
      res,
      200,
      {
        lanUrl: info.lanUrl,
        port: info.port,
        candidates: info.candidates.map((candidate) => candidate.address),
        qrDataUrl: info.qrDataUrl,
        notice: info.notice,
      },
      method,
    );
    return;
  }

  // v0.4 GET /api/ghosts/:trackId
  if (url.pathname.startsWith('/api/ghosts/')) {
    const store = ctx.persistence();
    if (!store) {
      sendJson(res, 503, { error: 'not_ready' }, method);
      return;
    }
    const trackId = decodeURIComponent(url.pathname.slice('/api/ghosts/'.length)).trim();
    if (!trackId || !/^[a-zA-Z0-9_-]{1,48}$/.test(trackId)) {
      sendJson(res, 400, { error: 'invalid_track_id' }, method);
      return;
    }
    const ghost = await store.getBestGhostReplay(trackId);
    sendJson(res, 200, { trackId, ghost }, method);
    return;
  }

  // v0.2 GET /api/leaderboards/:trackId
  if (url.pathname.startsWith('/api/leaderboards/')) {
    const store = ctx.persistence();
    if (!store) {
      sendJson(res, 503, { error: 'not_ready' }, method);
      return;
    }
    const trackId = decodeURIComponent(url.pathname.slice('/api/leaderboards/'.length)).trim();
    if (!trackId || !/^[a-zA-Z0-9_-]{1,48}$/.test(trackId)) {
      sendJson(res, 400, { error: 'invalid_track_id' }, method);
      return;
    }
    const typeParam = url.searchParams.get('type');
    const recordType: RecordType = typeParam === 'best_race' ? 'best_race' : 'best_lap';
    const lapsParam = Number(url.searchParams.get('laps') ?? '2');
    const laps = Number.isInteger(lapsParam) && lapsParam >= 1 && lapsParam <= 3 ? lapsParam : 2;
    const limitParam = Number(url.searchParams.get('limit') ?? '20');
    const limit = Number.isFinite(limitParam) ? Math.min(50, Math.max(1, Math.round(limitParam))) : 20;
    const entries = await store.getTrackLeaderboard({ trackId, recordType, laps, limit });
    sendJson(res, 200, { trackId, recordType, laps, backend: store.backend, entries }, method);
    return;
  }

  // v0.2 GET /api/matches
  if (url.pathname === '/api/matches') {
    const store = ctx.persistence();
    if (!store) {
      sendJson(res, 503, { error: 'not_ready' }, method);
      return;
    }
    const limitParam = Number(url.searchParams.get('limit') ?? '20');
    const limit = Number.isFinite(limitParam) ? Math.min(50, Math.max(1, Math.round(limitParam))) : 20;
    const matches = await store.getRecentMatches(limit);
    sendJson(res, 200, { backend: store.backend, matches }, method);
    return;
  }

  // v0.2 GET /api/profile/:profileId
  if (url.pathname.startsWith('/api/profile/')) {
    const store = ctx.persistence();
    if (!store) {
      sendJson(res, 503, { error: 'not_ready' }, method);
      return;
    }
    const profileId = url.pathname.slice('/api/profile/'.length).trim();
    if (!isValidUuid(profileId)) {
      sendJson(res, 400, { error: 'invalid_profile_id' }, method);
      return;
    }
    const profile = await store.getProfile(profileId);
    if (!profile) {
      sendJson(res, 404, { error: 'profile_not_found' }, method);
      return;
    }
    sendJson(res, 200, { backend: store.backend, profile }, method);
    return;
  }

  if (url.pathname.startsWith('/api/')) {
    sendJson(res, 404, { error: 'not_found' }, method);
    return;
  }

  // Static files + SPA fallback with path-traversal guard.
  let decoded: string;
  try {
    decoded = decodeURIComponent(url.pathname);
  } catch {
    res.statusCode = 400;
    res.end('Bad Request');
    return;
  }
  if (decoded.includes('\0')) {
    res.statusCode = 400;
    res.end('Bad Request');
    return;
  }
  const normalized = decoded.replace(/\\/g, '/');
  if (normalized.split('/').some((segment) => segment === '..')) {
    res.statusCode = 403;
    res.end('Forbidden');
    return;
  }

  const staticRoot = ctx.staticRoot;
  let relative = normalized.replace(/^\/+/, '');
  if (relative === '') relative = 'index.html';
  let filePath = path.resolve(staticRoot, relative);
  if (filePath !== staticRoot && !filePath.startsWith(staticRoot + path.sep)) {
    res.statusCode = 403;
    res.end('Forbidden');
    return;
  }
  let stats = safeStat(filePath);
  if (stats?.isDirectory()) {
    filePath = path.join(filePath, 'index.html');
    stats = safeStat(filePath);
  }
  if (!stats?.isFile()) {
    const ext = path.extname(normalized).toLowerCase();
    const isAssetPath = normalized === '/assets' || normalized.startsWith('/assets/');
    if (ext === '' && !isAssetPath) {
      const fallback = path.join(staticRoot, 'index.html');
      const fallbackStat = safeStat(fallback);
      if (fallbackStat?.isFile()) {
        filePath = fallback;
        stats = fallbackStat;
      }
    }
  }
  if (!stats?.isFile()) {
    res.statusCode = 404;
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.end('Not Found');
    return;
  }

  const body = fs.readFileSync(filePath);
  res.statusCode = 200;
  res.setHeader('Content-Type', contentTypeFor(filePath));
  res.setHeader('Content-Length', String(body.length));
  res.end(method === 'HEAD' ? undefined : body);
}

/**
 * Create and start a detached Cycle Racing server (HTTP static/API + WS /ws).
 * Binds an ephemeral port when `port: 0` is passed; exported for integration tests.
 */
export async function createServer(options: CreateServerOptions = {}): Promise<CycleRacingServer> {
  const cliConfig = parseLanConfig();
  const requestedPort = options.port ?? cliConfig.port;
  const requestedHost = options.host ?? cliConfig.host;
  const requestedPublicUrl = options.publicUrl ?? cliConfig.publicUrl;
  const staticRoot = path.resolve(options.staticDir ?? DEFAULT_STATIC_DIR);
  const ownedPersistence = !options.persistence;
  const persistence = options.persistence ?? (await createPersistenceStore());
  const authLimiter = new SlidingWindowRateLimiter(20, 60_000);

  let room: RoomManager | undefined;
  let lanInfo: LanInfo | undefined;

  const server = http.createServer((req, res) => {
    handleHttpRequest(req, res, {
      room: () => room,
      lanInfo: () => lanInfo,
      persistence: () => persistence,
      authLimiter,
      staticRoot,
    }).catch(() => {
      if (!res.headersSent) {
        res.statusCode = 500;
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      }
      res.end('Internal Server Error');
    });
  });

  await new Promise<void>((resolve, reject) => {
    const onError = (error: Error) => {
      server.removeListener('listening', onListening);
      reject(error);
    };
    const onListening = () => {
      server.removeListener('error', onError);
      resolve();
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(requestedPort, requestedHost);
  });

  const address = server.address();
  const actualPort = typeof address === 'object' && address ? address.port : requestedPort;
  lanInfo = await getLanInfo({
    port: actualPort,
    host: requestedHost,
    publicUrl: requestedPublicUrl,
  });
  const activeLanInfo = lanInfo;

  room = new RoomManager({
    ...options.roomOptions,
    lanUrl: activeLanInfo.lanUrl,
    persistence,
    autoStart: options.roomOptions?.autoStart ?? true,
  });
  const activeRoom = room;

  const wss = new WebSocketServer({
    server,
    path: '/ws',
    maxPayload: 64 * 1024,
  });
  const WS_RATE_WINDOW_MS = 1000;
  const WS_MAX_MESSAGES_PER_WINDOW = 120;
  wss.on('connection', (ws) => {
    const client: RoomClient = {
      send: (message) => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify(message));
        }
      },
      close: (code, reason) => {
        try {
          ws.close(code, reason);
        } catch {
          /* ignore */
        }
      },
    };
    let windowStart = Date.now();
    let messageCount = 0;
    ws.on('message', (data) => {
      const now = Date.now();
      if (now - windowStart >= WS_RATE_WINDOW_MS) {
        windowStart = now;
        messageCount = 0;
      }
      messageCount += 1;
      if (messageCount > WS_MAX_MESSAGES_PER_WINDOW) {
        ws.close(1008, 'rate_limit_exceeded');
        return;
      }
      try {
        activeRoom.receive(client, data.toString());
      } catch (error) {
        console.error('[cycle-racing] WebSocket message handler error:', error);
      }
    });
    ws.on('close', () => {
      activeRoom.disconnect(client);
    });
    ws.on('error', () => {
      activeRoom.disconnect(client);
    });
  });

  const hostForUrl =
    requestedHost && requestedHost !== '0.0.0.0' && requestedHost !== '::'
      ? requestedHost
      : '127.0.0.1';
  const url = `http://${hostForUrl}:${actualPort}`;

  const close = async (): Promise<void> => {
    activeRoom.dispose();
    for (const client of wss.clients) {
      try {
        client.terminate();
      } catch {
        // ignore socket teardown errors
      }
    }
    await new Promise<void>((resolve) => {
      let pending = 2;
      const done = () => {
        pending -= 1;
        if (pending <= 0) resolve();
      };
      wss.close(() => done());
      server.close(() => done());
      server.closeAllConnections?.();
    });
    if (ownedPersistence) {
      await persistence.close().catch(() => undefined);
    }
  };

  return {
    server,
    wss,
    room: activeRoom,
    persistence,
    port: actualPort,
    host: requestedHost ?? '0.0.0.0',
    lanUrl: activeLanInfo.lanUrl,
    lanInfo: activeLanInfo,
    url,
    close,
  };
}

/** Format the startup banner (LAN URL, candidates, notice, ASCII QR). */
export function formatStartupBanner(info: LanInfo, extraLines: string[] = []): string {
  const lines = [
    '[cycle-racing] server ready',
    ...extraLines,
    `  LAN URL : ${info.lanUrl}`,
    ...(info.candidates.length > 0
      ? [
          '  Candidates:',
          ...info.candidates.map(
            (candidate) =>
              `    - ${candidate.name}: http://${candidate.address}:${info.port}`,
          ),
        ]
      : ['  Candidates: (none discovered; using localhost fallback)']),
    `  Notice  : ${info.notice}`,
    '',
    info.qrAscii,
  ];
  return lines.join('\n');
}

async function main(): Promise<void> {
  const config = parseLanConfig();
  const instance = await createServer({
    port: config.port,
    host: config.host,
    publicUrl: config.publicUrl,
  });
  console.log(
    formatStartupBanner(instance.lanInfo, [
      `  Port    : ${instance.port}`,
      `  Storage : ${instance.persistence.backend}`,
    ]),
  );
  console.log(`[cycle-racing] open ${instance.lanUrl} on your phone (shared: ${SHARED_PACKAGE_NAME})`);

  const shutdown = (signal: string) => {
    console.log(`[cycle-racing] received ${signal}, shutting down...`);
    instance
      .close()
      .then(() => process.exit(0))
      .catch(() => process.exit(1));
  };
  process.once('SIGINT', () => shutdown('SIGINT'));
  process.once('SIGTERM', () => shutdown('SIGTERM'));
}

const isMain = process.argv[1]
  ? pathToFileURL(process.argv[1]).href === import.meta.url
  : false;
if (isMain) {
  main().catch((error) => {
    console.error('[cycle-racing] fatal:', error);
    process.exit(1);
  });
}
