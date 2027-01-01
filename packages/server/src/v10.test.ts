import { describe, expect, it } from 'vitest';

import { createServer } from './index.js';

describe('v1.0 event config, admin API & CSV export', () => {
  it('fails closed on admin endpoints when ADMIN_TOKEN is unset', async () => {
    const srv = await createServer({ port: 0, host: '127.0.0.1', adminToken: '' });
    try {
      const pub = (await fetch(`${srv.url}/api/event-config`).then((r) => r.json())) as {
        title: string;
        defaultMode: string;
      };
      expect(pub.title).toBe('Cycle Racing');
      expect(pub.defaultMode).toBe('single');

      const postRes = await fetch(`${srv.url}/api/admin/event-config`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: 'Should Fail' }),
      });
      expect(postRes.status).toBe(503);

      const resetRes = await fetch(`${srv.url}/api/admin/reset-records`, { method: 'POST' });
      expect(resetRes.status).toBe(503);

      const csvRes = await fetch(`${srv.url}/api/admin/export-results.csv`);
      expect(csvRes.status).toBe(503);
    } finally {
      await srv.close();
    }
  });

  it('protects admin routes, persists event config, neutralizes CSV formulas and clears records', async () => {
    const token = 'test-secret-admin-token-123';
    const srv = await createServer({ port: 0, host: '127.0.0.1', adminToken: token });
    try {
      const badRes = await fetch(`${srv.url}/api/admin/event-config`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer wrong-token',
        },
        body: JSON.stringify({ title: 'Hack' }),
      });
      expect(badRes.status).toBe(401);

      const updateRes = await fetch(`${srv.url}/api/admin/event-config`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Admin-Token': token,
        },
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
      const pub = (await fetch(`${srv.url}/api/event-config`).then((r) => r.json())) as {
        title: string;
        announcement: string;
        accentColor: string;
        defaultMode: string;
        unlockAllCosmetics: boolean;
      };
      expect(pub.title).toBe('2027 Annual Bike Party');
      expect(pub.announcement).toContain('top 3 win prizes');
      expect(pub.accentColor).toBe('#10b981');
      expect(pub.defaultMode).toBe('party_chaos');
      expect(pub.unlockAllCosmetics).toBe(false);

      // Invalid accent hex rejected
      const invalidHex = await fetch(`${srv.url}/api/admin/event-config`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ accentColor: 'red;bad' }),
      });
      expect(invalidHex.status).toBe(400);

      // Insert a match with a formula-injection player name and export CSV.
      await srv.persistence.recordMatch({
        trackId: 'sunny_seaside',
        mode: 'single',
        laps: 2,
        config: srv.room.getRoomState().config,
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

      const csvRes = await fetch(`${srv.url}/api/admin/export-results.csv`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      expect(csvRes.status).toBe(200);
      expect(csvRes.headers.get('content-type')).toContain('text/csv');
      const csvText = await csvRes.text();
      expect(csvText).toContain(`"'=CMD(""evil"")"`);

      // Reset records and confirm matches are cleared.
      const resetRes = await fetch(`${srv.url}/api/admin/reset-records`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      expect(resetRes.status).toBe(200);
      const matchesAfter = (await fetch(`${srv.url}/api/matches`).then((r) => r.json())) as {
        matches: unknown[];
      };
      expect(matchesAfter.matches).toHaveLength(0);
    } finally {
      await srv.close();
    }
  });
});
