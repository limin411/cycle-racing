import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { RAPIER_FIXED_DT, STATIC_TRACK_IDS } from '@cycle-racing/shared';
import { describe, expect, it } from 'vitest';
import { ensureRapierInitialized, RapierTrackWorld } from './RapierTrackWorld.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ASSETS_DIR = path.resolve(__dirname, '../../../client/public/assets');
const FORMAL_TRACKS = STATIC_TRACK_IDS.filter((id) => id !== 'graybox_oval');

describe('RapierTrackWorld (60 Hz 3D rigid-body physics)', () => {
  it('loads all 11 formal track collider packs cleanly', async () => {
    await ensureRapierInitialized();
    for (const trackId of FORMAL_TRACKS) {
      const world = new RapierTrackWorld({
        trackId,
        assetsDir: ASSETS_DIR,
        laps: 2,
        fairStats: true,
        itemsEnabled: true,
        rubberBandEnabled: true,
        layoutVariant: 'normal',
        mutators: [],
      });
      expect(world.colliderPack, `${trackId} colliderPack`).not.toBeNull();
      expect(world.colliderPack!.meshes.length, `${trackId} meshes`).toBeGreaterThan(0);
      expect(world.colliderPack!.checkpoints.length, `${trackId} checkpoints`).toBeGreaterThanOrEqual(4);
      const r = world.addRacer('p1', 'road_bike', 0, false);
      expect(Number.isFinite(r.body.translation().y)).toBe(true);
      for (let i = 0; i < 60; i += 1) world.step(RAPIER_FIXED_DT, false);
      expect(Number.isFinite(r.body.translation().y)).toBe(true);
      world.dispose();
    }
  });

  it('accelerates forward, hops into the air, and stays upright', async () => {
    await ensureRapierInitialized();
    const world = new RapierTrackWorld({
      trackId: 'sunny_seaside',
      assetsDir: ASSETS_DIR,
      laps: 2,
      fairStats: false,
      itemsEnabled: true,
      rubberBandEnabled: false,
      layoutVariant: 'normal',
      mutators: [],
    });
    const r = world.addRacer('p1', 'road_bike', 0, false);
    const startPos = { ...r.body.translation() };

    // Settle on suspension
    for (let i = 0; i < 30; i += 1) world.step(RAPIER_FIXED_DT, false);
    world.setInput('p1', { seq: 1, throttle: 1, brake: 0, steer: 0, boost: true, hop: false });
    for (let i = 0; i < 90; i += 1) world.step(RAPIER_FIXED_DT, true);

    const movedPos = r.body.translation();
    const dist = Math.hypot(movedPos.x - startPos.x, movedPos.z - startPos.z);
    expect(dist).toBeGreaterThan(8);

    // Check bunny-hop lifts off
    world.setInput('p1', { seq: 2, throttle: 1, brake: 0, steer: 0, boost: false, hop: true });
    world.step(RAPIER_FIXED_DT, true);
    expect(r.body.linvel().y).toBeGreaterThan(2);

    // Verify upright recovery after knockback
    r.uprightDownTimer = 0.2;
    r.body.applyTorqueImpulse({ x: 25, y: 0, z: 25 }, true);
    for (let i = 0; i < 120; i += 1) world.step(RAPIER_FIXED_DT, true);
    const q = r.body.rotation();
    const upY = 1 - 2 * (q.x * q.x + q.z * q.z);
    expect(upY).toBeGreaterThan(0.6);

    world.dispose();
  });
});
