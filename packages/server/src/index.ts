/**
 * Cycle Racing v2.0 LAN / Self-Hosted Server Entrypoint.
 *
 * - Hosts Colyseus authoritative 60 Hz Rapier 3D RaceRoom (binary @colyseus/schema v5).
 * - Exposes GET /health, GET /metrics (Prometheus), /api/v2/* (plus compatible
 *   /api/lan-info, /api/event-config, /api/leaderboards/*, /api/matches,
 *   /api/profile/*, /api/ghosts/:trackId, /api/admin/*).
 * - Streams optional Ultra HD KTX2 packs via /assets-hd/* (AWS SigV4 RustFS proxy).
 * - Persists via Drizzle ORM PostgreSQL (auto-falls back to MemoryV2Store when no DB).
 * - Serves the built SolidJS + Three.js client from packages/client/dist.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Server as ColyseusServer } from '@colyseus/core';
import { WebSocketTransport } from '@colyseus/ws-transport';
import {
  EventConfigPatchSchema,
  TelemetryEventSchema,
} from '@cycle-racing/shared';

import { RaceRoom, getLiveServerSummary } from './colyseus/RaceRoom.js';
import { createV2DataStore, type V2DataStore } from './db/drizzleStore.js';
import {
  handleHdAssetRequest,
  loadHdAssetsConfigFromEnv,
  type HdAssetsConfig,
} from './http/hdAssetsProxy.js';
import { getLanInfo, parseLanConfig, type LanInfo } from './http/lan.js';
import {
  clientFpsHistogram,
  clientTelemetryCounter,
  httpRequestsCounter,
  renderMetrics,
} from './metrics.js';
import { ensureRapierInitialized } from './physics/RapierTrackWorld.js';
import { isValidUuid, SlidingWindowRateLimiter } from './persistence/index.js';
import type { RecordType } from './persistence/types.js';

export const SERVER_PACKAGE_NAME = '@cycle-racing/server';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_STATIC_DIR = path.resolve(__dirname, '..', '..', 'client', 'dist');

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.ktx2': 'image/ktx2',
  '.hdr': 'application/octet-stream',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.ico': 'image/x-icon',
  '.wasm': 'application/wasm',
  '.txt': 'text/plain; charset=utf-8',
};

function sendJson(res: http.ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

async function readJsonBody(req: http.IncomingMessage, maxBytes = 64 * 1024): Promise<unknown> {
  if ((req as any).body && typeof (req as any).body === 'object') return (req as any).body;
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > maxBytes) throw new Error('Body too large');
    chunks.push(buf);
  }
  const text = Buffer.concat(chunks).toString('utf8').trim();
  return text ? JSON.parse(text) : {};
}

function checkAdminAuth(req: http.IncomingMessage, adminToken: string): { ok: boolean; status: number } {
  if (!adminToken) return { ok: false, status: 503 };
  const auth = req.headers.authorization ?? '';
  const xToken = typeof req.headers['x-admin-token'] === 'string' ? req.headers['x-admin-token'] : '';
  const candidate = auth || (xToken ? `Bearer ${xToken}` : '');
  const expected = `Bearer ${adminToken}`;
  const a = Buffer.from(candidate);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { ok: false, status: 401 };
  }
  return { ok: true, status: 200 };
}

function serveStatic(req: http.IncomingMessage, res: http.ServerResponse, staticDir: string, pathname: string): void {
  const decoded = decodeURIComponent(pathname === '/' || pathname === '/tv' ? '/index.html' : pathname);
  const safePath = path.normalize(decoded).replace(/^(\.\.[/\\])+/, '');
  let target = path.join(staticDir, safePath);
  if (!target.startsWith(staticDir)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }
  if (!fs.existsSync(target) || fs.statSync(target).isDirectory()) {
    if (!path.extname(decoded)) {
      target = path.join(staticDir, 'index.html');
    } else {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
  }
  const ext = path.extname(target).toLowerCase();
  const mime = MIME_TYPES[ext] ?? 'application/octet-stream';
  res.writeHead(200, {
    'Content-Type': mime,
    'Cache-Control': ext === '.html' || ext === '.json' ? 'no-cache' : 'public, max-age=3600',
  });
  fs.createReadStream(target).pipe(res);
}

export interface CreateServerV2Options {
  port?: number;
  host?: string;
  publicUrl?: string;
  staticDir?: string;
  store?: V2DataStore;
  adminToken?: string;
  hdAssetsConfig?: HdAssetsConfig | null;
}

export interface RunningServerV2 {
  httpServer: http.Server;
  colyseus: ColyseusServer;
  port: number;
  url: string;
  lanInfo: LanInfo;
  store: V2DataStore;
  close(): Promise<void>;
}

export async function createServerV2(options: CreateServerV2Options = {}): Promise<RunningServerV2> {
  await ensureRapierInitialized();

  const lanCfg = parseLanConfig(process.argv.slice(2), process.env);
  const port = options.port ?? lanCfg.port ?? 3000;
  const host = options.host ?? lanCfg.host ?? '0.0.0.0';
  const staticDir = options.staticDir ?? DEFAULT_STATIC_DIR;
  const assetsDir = fs.existsSync(path.join(staticDir, 'assets'))
    ? path.join(staticDir, 'assets')
    : path.resolve(__dirname, '..', '..', 'client', 'public', 'assets');
  const adminToken = (options.adminToken ?? process.env.ADMIN_TOKEN ?? '').trim();
  const hdConfig = options.hdAssetsConfig === undefined ? loadHdAssetsConfigFromEnv() : options.hdAssetsConfig;
  const store = options.store ?? (await createV2DataStore());
  const telemetryLimiter = new SlidingWindowRateLimiter(120, 60_000);

  let lanInfo = await getLanInfo({
    ...lanCfg,
    port,
    host,
    publicUrl: options.publicUrl ?? lanCfg.publicUrl,
  });

  RaceRoom.configureServices({ assetsDir, store });

  const appHandler = async (req: http.IncomingMessage, res: http.ServerResponse): Promise<void> => {
    const method = req.method ?? 'GET';
    const urlObj = new URL(req.url ?? '/', `http://${req.headers.host ?? '127.0.0.1'}`);
    const pathname = urlObj.pathname;

    try {
      // Optional Ultra HD streaming proxy
      if (pathname.startsWith('/assets-hd/')) {
        await handleHdAssetRequest(req, res, urlObj, hdConfig);
        httpRequestsCounter.inc({ method, route: '/assets-hd', status: String(res.statusCode || 200) });
        return;
      }

      if (pathname === '/health' && method === 'GET') {
        const sum = getLiveServerSummary();
        sendJson(res, 200, {
          ok: true,
          version: '2.0.0',
          engine: 'rapier3d+colyseus',
          phase: sum.phase,
          rooms: sum.rooms,
          players: sum.players,
          tvWatchers: sum.tvWatchers,
          db: store.backend,
          hdAssets: Boolean(hdConfig),
        });
        httpRequestsCounter.inc({ method, route: '/health', status: '200' });
        return;
      }

      if (pathname === '/metrics' && method === 'GET') {
        const body = await renderMetrics();
        res.writeHead(200, { 'Content-Type': 'text/plain; version=0.0.4; charset=utf-8' });
        res.end(body);
        return;
      }

      if ((pathname === '/api/lan-info' || pathname === '/api/v2/lan-info') && method === 'GET') {
        sendJson(res, 200, lanInfo);
        httpRequestsCounter.inc({ method, route: '/api/lan-info', status: '200' });
        return;
      }

      if ((pathname === '/api/event-config' || pathname === '/api/v2/event-config') && method === 'GET') {
        sendJson(res, 200, await store.getEventConfig());
        return;
      }

      if ((pathname === '/api/admin/event-config' || pathname === '/api/v2/admin/event-config') && method === 'POST') {
        const auth = checkAdminAuth(req, adminToken);
        if (!auth.ok) {
          sendJson(res, auth.status, { error: auth.status === 503 ? 'admin_disabled' : 'unauthorized' });
          httpRequestsCounter.inc({ method, route: '/api/admin/event-config', status: String(auth.status) });
          return;
        }
        const raw = await readJsonBody(req);
        const parsed = EventConfigPatchSchema.safeParse(raw);
        if (!parsed.success) {
          sendJson(res, 400, { error: 'invalid_payload', issues: parsed.error.issues });
          return;
        }
        sendJson(res, 200, await store.saveEventConfig(parsed.data));
        return;
      }

      if (
        (pathname.startsWith('/api/admin/records/clear') ||
          pathname.startsWith('/api/v2/admin/records/clear') ||
          pathname === '/api/admin/reset-records' ||
          pathname === '/api/v2/admin/reset-records') &&
        method === 'POST'
      ) {
        const auth = checkAdminAuth(req, adminToken);
        if (!auth.ok) {
          sendJson(res, auth.status, { error: auth.status === 503 ? 'admin_disabled' : 'unauthorized' });
          return;
        }
        const trackId = urlObj.searchParams.get('trackId') || undefined;
        const deleted = await store.clearTrackRecords(trackId);
        sendJson(res, 200, { ok: true, deleted });
        return;
      }

      if ((pathname === '/api/admin/export-results.csv' || pathname === '/api/v2/admin/export-results.csv') && method === 'GET') {
        const auth = checkAdminAuth(req, adminToken);
        if (!auth.ok) {
          sendJson(res, auth.status, { error: auth.status === 503 ? 'admin_disabled' : 'unauthorized' });
          return;
        }
        const matches = await store.getRecentMatches(100);
        const esc = (v: unknown) => {
          let s = String(v ?? '');
          if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
          return `"${s.replaceAll('"', '""')}"`;
        };
        const rows = ['matchId,trackId,mode,laps,winnerName,participantCount,endedAt'];
        for (const m of matches) {
          rows.push([m.id, m.trackId, m.mode, m.laps, m.winnerName, m.participantCount, m.endedAt].map(esc).join(','));
        }
        res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8' });
        res.end(`${rows.join('\n')}\n`);
        return;
      }

      if ((pathname === '/api/profile/claim' || pathname === '/api/v2/profile/claim') && method === 'POST') {
        const b = (await readJsonBody(req)) as Record<string, any>;
        const out = await store.setClaimCredential(String(b.profileId ?? ''), String(b.handle ?? ''), String(b.secret ?? ''));
        sendJson(res, out.ok ? 200 : 400, out);
        return;
      }

      if ((pathname === '/api/profile/login' || pathname === '/api/v2/profile/login') && method === 'POST') {
        const b = (await readJsonBody(req)) as Record<string, any>;
        const out = await store.claimProfile(String(b.handle ?? ''), String(b.secret ?? ''));
        sendJson(res, out.ok ? 200 : 401, out);
        return;
      }

      if ((pathname.startsWith('/api/leaderboards/') || pathname.startsWith('/api/v2/leaderboards/')) && method === 'GET') {
        const trackId = pathname.split('/').pop() ?? '';
        const typeParam = (urlObj.searchParams.get('type') === 'best_race' ? 'best_race' : 'best_lap') as RecordType;
        const laps = Math.max(1, Math.min(9, Number(urlObj.searchParams.get('laps')) || 2));
        const entries = await store.getLeaderboard(trackId, typeParam, laps, 20);
        sendJson(res, 200, { backend: store.backend, trackId, type: typeParam, laps, entries });
        return;
      }

      if ((pathname === '/api/matches' || pathname === '/api/v2/matches') && method === 'GET') {
        const matches = await store.getRecentMatches(25);
        sendJson(res, 200, { backend: store.backend, matches });
        return;
      }

      if ((pathname.startsWith('/api/ghosts/') || pathname.startsWith('/api/v2/ghosts/')) && method === 'GET') {
        const trackId = pathname.split('/').pop() ?? '';
        const ghost = await store.getGhostV2(trackId);
        if (!ghost) {
          sendJson(res, 404, { error: 'ghost_not_found' });
          return;
        }
        sendJson(res, 200, ghost);
        return;
      }

      if ((pathname === '/api/profile' || pathname === '/api/v2/profile') && method === 'POST') {
        const body = (await readJsonBody(req)) as Record<string, any>;
        const prof = await store.upsertProfile({
          profileId: typeof body.profileId === 'string' ? body.profileId : undefined,
          displayName: String(body.displayName ?? body.name ?? 'Racer').slice(0, 24),
          preferredColor: typeof body.preferredColor === 'string' ? body.preferredColor : '#E63946',
          preferredHatId: typeof body.preferredHatId === 'string' ? body.preferredHatId : 'hat_crown',
          preferredVehicleId: typeof body.preferredVehicleId === 'string' ? body.preferredVehicleId : 'road_bike',
        });
        sendJson(res, 200, prof);
        return;
      }

      if ((pathname.startsWith('/api/profile/') || pathname.startsWith('/api/v2/profile/')) && method === 'GET') {
        const id = pathname.split('/').pop() ?? '';
        if (!isValidUuid(id)) {
          sendJson(res, 400, { error: 'invalid_profile_id' });
          return;
        }
        const prof = await store.getProfile(id);
        if (!prof) {
          sendJson(res, 404, { error: 'not_found' });
          return;
        }
        sendJson(res, 200, prof);
        return;
      }

      if (pathname === '/api/v2/telemetry' && method === 'POST') {
        const ip = req.socket.remoteAddress ?? 'local';
        if (!telemetryLimiter.allow(ip)) {
          sendJson(res, 429, { error: 'rate_limited' });
          return;
        }
        const raw = await readJsonBody(req, 8 * 1024);
        const parsed = TelemetryEventSchema.safeParse(raw);
        if (!parsed.success) {
          sendJson(res, 400, { error: 'invalid_telemetry' });
          return;
        }
        const ev = parsed.data;
        const quality = ev.quality ?? 'unknown';
        const renderer = ev.renderer ?? 'webgl2';
        clientTelemetryCounter.inc({ kind: ev.kind, quality, renderer });
        if (ev.kind === 'fps_sample' && ev.fps !== undefined) {
          clientFpsHistogram.observe({ quality, renderer }, ev.fps);
        }
        sendJson(res, 202, { ok: true });
        return;
      }

      if (pathname.startsWith('/api/')) {
        sendJson(res, 404, { error: 'not_found' });
        httpRequestsCounter.inc({ method, route: '/api/unknown', status: '404' });
        return;
      }

      serveStatic(req, res, staticDir, pathname);
      httpRequestsCounter.inc({ method, route: 'static', status: String(res.statusCode || 200) });
    } catch (err) {
      console.error('[server v2] request error:', err);
      if (!res.headersSent) sendJson(res, 500, { error: 'internal_error' });
    }
  };

  const httpServer = http.createServer();
  const transport = new WebSocketTransport({ server: httpServer });
  const colyseus = new ColyseusServer({ transport, greet: false });
  colyseus.define('race_room', RaceRoom);
  await colyseus.listen(port, host);

  // Route ONLY /matchmake/* to Colyseus's better-call handler; all other routes go to appHandler
  // (avoids dual listeners writing conflicting headers on the same response).
  const colyseusListeners = httpServer.listeners('request') as Array<
    (req: http.IncomingMessage, res: http.ServerResponse) => void
  >;
  httpServer.removeAllListeners('request');
  httpServer.on('request', (req, res) => {
    const pathOnly = (req.url ?? '/').split('?')[0];
    if (pathOnly.startsWith('/matchmake') || pathOnly === '/__healthcheck') {
      if (colyseusListeners[0]) {
        colyseusListeners[0](req, res);
        return;
      }
    }
    void appHandler(req, res);
  });

  const addr = httpServer.address();
  const actualPort = typeof addr === 'object' && addr ? addr.port : port;
  lanInfo = await getLanInfo({
    ...lanCfg,
    port: actualPort,
    host,
    publicUrl: options.publicUrl ?? lanCfg.publicUrl,
  });

  return {
    httpServer,
    colyseus,
    port: actualPort,
    url: `http://${host === '0.0.0.0' ? '127.0.0.1' : host}:${actualPort}`,
    lanInfo,
    store,
    async close() {
      await colyseus.gracefullyShutdown(false);
      await store.close();
      await new Promise<void>((resolve) => {
        if (!httpServer.listening) {
          resolve();
          return;
        }
        httpServer.close(() => resolve());
      });
    },
  };
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  createServerV2()
    .then((srv) => {
      console.log(`\nCycle Racing v2.0 (Rapier 3D + Colyseus + Drizzle + Prometheus)`);
      console.log(`  URL    : ${srv.lanInfo.lanUrl}`);
      console.log(`  TV URL : ${srv.lanInfo.lanUrl}/tv`);
      console.log(`  Metrics: ${srv.lanInfo.lanUrl}/metrics`);
      console.log(`  DB     : ${srv.store.backend}\n`);
      const shutdown = () => {
        void srv.close().finally(() => process.exit(0));
      };
      process.once('SIGINT', shutdown);
      process.once('SIGTERM', shutdown);
    })
    .catch((err) => {
      console.error('[server v2] fatal startup error:', err);
      process.exit(1);
    });
}
