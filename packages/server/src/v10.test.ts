import { describe, expect, it } from 'vitest';
import { DEFAULT_ROOM_CONFIG } from '@cycle-racing/shared';
import { createServerV2 } from './index.js';

describe('v2.0 event config, admin API & CSV export (migrated from v1.0)', () => {
  it('fails closed on admin endpoints when ADMIN_TOKEN is unset', async () => {
    const srv = await createServerV2({ port: 0, host: '127.0.0.1', adminToken: '' });
    try {
      const pub = (await fetch(`${srv.url}/api/v2/event-config`).then((r) => r.json())) as {
        title: string;
        defaultMode: string;
      };
      expect(pub.title).toContain('Cycle Racing');
      expect(pub.defaultMode).toBe('single');

      expect((await fetch(`${srv.url}/api/v2/admin/event-config`, { method: 'POST' })).status).toBe(503);
      expect((await fetch(`${srv.url}/api/v2/admin/reset-records`, { method: 'POST' })).status).toBe(503);
      expect((await fetch(`${srv.url}/api/v2/admin/export-results.csv`)).status).toBe(503);
    } finally {
      await srv.close();
    }
  });

  it('protects admin routes, persists event config, neutralizes CSV formulas and clears records', async () => {
    const token = 'test-secret-admin-token-123';
    const srv = await createServerV2({ port: 0, host: '127.0.0.1', adminToken: token });
    try {
      expect(
        (
          await fetch(`${srv.url}/api/v2/admin/event-config`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: 'Bearer wrong-token' },
            body: JSON.stringify({ title: 'Hack' }),
          })
        ).status,
      ).toBe(401);

      const updateRes = await fetch(`${srv.url}/api/v2/admin/event-config`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Admin-Token': token },
        body: JSON.stringify({
          title: '2027 Annual Bike Party',
          subtitle: 'LAN Cup Finals',
          announcement: 'Welcome riders — top 3 win prizes!',
          accentColor: '#10b981',
          defaultMode: 'party_chaos',
          unlockAllCosmetics: false,
          disabledTracks: ['graybox_oval'],
        }),
      });
      expect(updateRes.status).toBe(200);
      const pub = (await fetch(`${srv.url}/api/v2/event-config`).then((r) => r.json())) as any;
      expect(pub.title).toBe('2027 Annual Bike Party');
      expect(pub.accentColor).toBe('#10b981');
      expect(pub.defaultMode).toBe('party_chaos');
      expect(pub.unlockAllCosmetics).toBe(false);

      const invalidHex = await fetch(`${srv.url}/api/v2/admin/event-config`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ accentColor: 'red;bad' }),
      });
      expect(invalidHex.status).toBe(400);

      await srv.store.recordMatch({
        trackId: 'sunny_seaside',
        mode: 'single',
        laps: 2,
        config: DEFAULT_ROOM_CONFIG,
        startedAtMs: Date.now() - 60000,
        endedAtMs: Date.now(),
        participants: [
          {
            playerId: 'p1',
            isAi: false,
            nameSnapshot: '=CMD("evil")',
            color: '#E63946',
            vehicleId: 'road_bike',
            hatId: 'hat_crown',
            rank: 1,
            finishTimeMs: 42000,
            bestLapMs: 20000,
            points: 15,
            maxSpeedKmh: 68,
            airTimeSec: 2,
            airTrickCount: 1,
          },
        ],
        awards: [],
      });

      const csvRes = await fetch(`${srv.url}/api/v2/admin/export-results.csv`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      expect(csvRes.status).toBe(200);
      expect(csvRes.headers.get('content-type')).toContain('text/csv');
      expect(await csvRes.text()).toContain(`"'=CMD(""evil"")"`);

      const resetRes = await fetch(`${srv.url}/api/v2/admin/reset-records`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      expect(resetRes.status).toBe(200);
    } finally {
      await srv.close();
    }
  });
});
