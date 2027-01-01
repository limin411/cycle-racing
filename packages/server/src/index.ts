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
  /** Static client build directory (defaults to packages/client/dist). */
  staticDir?: string;
  /** RoomManager overrides (clock injection, countdown/snapshot tuning...). */
  roomOptions?: Partial<RoomManagerOptions>;
}

export interface CycleRacingServer {
  server: http.Server;
  wss: WebSocketServer;
  room: RoomManager;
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
  staticRoot: string;
}

async function handleHttpRequest(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  ctx: HttpContext,
): Promise<void> {
  const method = (req.method ?? 'GET').toUpperCase();
  if (method !== 'GET' && method !== 'HEAD') {
    res.statusCode = 405;
    res.setHeader('Allow', 'GET, HEAD');
    res.end('Method Not Allowed');
    return;
  }

  let url: URL;
  try {
    url = new URL(req.url ?? '/', 'http://localhost');
  } catch {
    res.statusCode = 400;
    res.end('Bad Request');
    return;
  }

  if (url.pathname === '/health') {
    const room = ctx.room();
    const state = room?.getRoomState();
    sendJson(
      res,
      200,
      { ok: true, phase: state?.phase ?? 'lobby', players: state?.players.length ?? 0 },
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
  const staticRoot = path.resolve(options.staticDir ?? DEFAULT_STATIC_DIR);

  let room: RoomManager | undefined;
  let lanInfo: LanInfo | undefined;

  const server = http.createServer((req, res) => {
    handleHttpRequest(req, res, {
      room: () => room,
      lanInfo: () => lanInfo,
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
  lanInfo = await getLanInfo({ port: actualPort, host: requestedHost });
  const activeLanInfo = lanInfo;

  room = new RoomManager({
    ...options.roomOptions,
    lanUrl: activeLanInfo.lanUrl,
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
  };

  return {
    server,
    wss,
    room: activeRoom,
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
  const instance = await createServer({ port: config.port, host: config.host });
  console.log(formatStartupBanner(instance.lanInfo, [`  Port    : ${instance.port}`]));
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
