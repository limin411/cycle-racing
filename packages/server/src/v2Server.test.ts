import { describe, expect, it } from 'vitest';
import { createServerV2 } from './index.js';

describe('Cycle Racing v2.0 Server (Colyseus + Drizzle + Prometheus + Admin)', () => {
  it('serves /health v2, /metrics, /api/v2/*, claim/login, admin fail-closed & clean close', async () => {
    const srvNoToken = await createServerV2({ port: 0, host: '127.0.0.1', adminToken: '' });
    try {
      const health = (await fetch(`${srvNoToken.url}/health`).then((r) => r.json())) as any;
      expect(health.ok).toBe(true);
      expect(health.version).toBe('2.0.0');
      expect(health.engine).toBe('rapier3d+colyseus');
      expect(health.db).toBe('memory');

      const metrics = await fetch(`${srvNoToken.url}/metrics`).then((r) => r.text());
      expect(metrics).toContain('cycle_racing_active_rooms');
      expect(metrics).toContain('cycle_racing_physics_tick_duration_seconds');

      expect(
        (await fetch(`${srvNoToken.url}/api/v2/admin/event-config`, { method: 'POST' })).status,
      ).toBe(503);
      expect(
        (await fetch(`${srvNoToken.url}/api/v2/admin/reset-records`, { method: 'POST' })).status,
      ).toBe(503);
      expect((await fetch(`${srvNoToken.url}/api/v2/admin/export-results.csv`)).status).toBe(503);

      const profile = await srvNoToken.store.upsertProfile({
        displayName: 'SpeedyV2',
        preferredColor: '#ff6b4a',
        preferredHatId: 'hat_crown',
        preferredVehicleId: 'road_bike',
      });
      const claimRes = await fetch(`${srvNoToken.url}/api/v2/profile/claim`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ profileId: profile.profileId, handle: 'speedyv2', secret: 'strong-pass-2' }),
      });
      expect(claimRes.status).toBe(200);
      const loginRes = await fetch(`${srvNoToken.url}/api/v2/profile/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ handle: 'speedyv2', secret: 'strong-pass-2' }),
      });
      expect(loginRes.status).toBe(200);

      const telRes = await fetch(`${srvNoToken.url}/api/v2/telemetry`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind: 'fps_sample', fps: 60, quality: 'ultra', renderer: 'webgl2' }),
      });
      expect(telRes.status).toBe(202);
    } finally {
      await srvNoToken.close();
    }
    await expect(fetch(`${srvNoToken.url}/health`)).rejects.toThrow();
  });

  it('validates admin bearer token and saves v2 ghost replays', async () => {
    const srv = await createServerV2({ port: 0, host: '127.0.0.1', adminToken: 'secret-v2' });
    try {
      expect(
        (
          await fetch(`${srv.url}/api/v2/admin/event-config`, {
            method: 'POST',
            headers: { Authorization: 'Bearer wrong' },
            body: '{}',
          })
        ).status,
      ).toBe(401);

      const okRes = await fetch(`${srv.url}/api/v2/admin/event-config`, {
        method: 'POST',
        headers: { Authorization: 'Bearer secret-v2', 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: 'V2 Grand Cup', unlockAllCosmetics: true }),
      });
      expect(okRes.status).toBe(200);
      const evt = (await fetch(`${srv.url}/api/v2/event-config`).then((r) => r.json())) as any;
      expect(evt.title).toBe('V2 Grand Cup');

      await srv.store.saveGhostV2IfFaster({
        trackId: 'sunny_seaside',
        playerName: 'Alice',
        vehicleId: 'road_bike',
        lapTimeMs: 31200,
        sampleHz: 20,
        frames: [{ tMs: 0, x: 0, y: 1, z: 0, qx: 0, qy: 0, qz: 0, qw: 1, posture: 'sit' }],
        achievedAt: new Date().toISOString(),
      });
      const gRes = await fetch(`${srv.url}/api/v2/ghosts/sunny_seaside`);
      expect(gRes.status).toBe(200);
      const g = (await gRes.json()) as any;
      expect(g.lapTimeMs).toBe(31200);
    } finally {
      await srv.close();
    }
  });
});
