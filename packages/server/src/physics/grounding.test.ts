import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  getRapierEquilibriumRideHeight,
  getRapierMaxRayDist,
  getRapierVehicleTuning,
  type LayoutVariant,
  type MutatorId,
  RAPIER_FIXED_DT,
  resolveRapierTrackGravity,
} from '@cycle-racing/shared';
import RAPIER from '@dimforge/rapier3d-compat';
import { describe, expect, it } from 'vitest';
import { ensureRapierInitialized, RapierTrackWorld } from './RapierTrackWorld.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ASSETS_DIR = path.resolve(__dirname, '../../../client/public/assets');
const ALL_VEHICLES = [
  'road_bike',
  'mountain_bike',
  'bmx_trick',
  'cruiser_fat',
  'aero_vintage',
  'cargo_trike',
  'recumbent_bullet',
  'folding_pocket',
  'gundam_ms',
];

function makeWorld(opts: {
  trackId: string;
  fairStats?: boolean;
  layoutVariant?: LayoutVariant;
  mutators?: MutatorId[];
}): RapierTrackWorld {
  return new RapierTrackWorld({
    trackId: opts.trackId,
    assetsDir: ASSETS_DIR,
    laps: 2,
    fairStats: opts.fairStats ?? false,
    itemsEnabled: true,
    rubberBandEnabled: false,
    layoutVariant: opts.layoutVariant ?? 'normal',
    mutators: opts.mutators ?? [],
  });
}

function measureRoadGap(
  world: RapierTrackWorld,
  r: ReturnType<RapierTrackWorld['addRacer']>,
  fairStats: boolean,
  trackId: string,
  mutators: MutatorId[],
) {
  const p = r.body.translation();
  const hit = world.world.castRayAndGetNormal(
    new RAPIER.Ray({ x: p.x, y: p.y + 0.5, z: p.z }, { x: 0, y: -1, z: 0 }),
    6,
    true,
    RAPIER.QueryFilterFlags.EXCLUDE_SENSORS,
    undefined,
    r.collider,
  );
  expect(hit, 'road ray below racer').toBeTruthy();
  const roadY = p.y + 0.5 - hit!.timeOfImpact;
  const tuning = getRapierVehicleTuning(r.vehicleId, fairStats);
  const maxRayDist = getRapierMaxRayDist(tuning);
  const gravityY = resolveRapierTrackGravity(trackId, mutators);
  const eqHeight = getRapierEquilibriumRideHeight(tuning, gravityY);
  const compWire = Math.min(255, Math.round(r.compression * 255)) / 255;
  const rideOffset = r.grounded && compWire > 0.001 ? maxRayDist * (1 - compWire) : eqHeight;
  return {
    bodyHeight: p.y - roadY,
    eqHeight,
    visOffset: p.y - rideOffset - roadY,
    roadY,
  };
}

describe('Rapier vehicle & hazard grounding (no floating or sinking)', () => {
  it('keeps all 9 vehicles resting cleanly on suspension during countdown', async () => {
    await ensureRapierInitialized();
    for (const vehicleId of ALL_VEHICLES) {
      const world = makeWorld({ trackId: 'sunny_seaside', fairStats: false });
      const r = world.addRacer('p1', vehicleId, 0, false);
      for (let i = 0; i < 120; i += 1) world.step(RAPIER_FIXED_DT, false);
      const gap = measureRoadGap(world, r, false, 'sunny_seaside', []);
      expect(r.grounded, `${vehicleId} countdown grounded`).toBe(true);
      expect(r.compression, `${vehicleId} countdown comp`).toBeGreaterThan(0.15);
      expect(Math.abs(gap.bodyHeight - gap.eqHeight), `${vehicleId} eq height`).toBeLessThan(0.08);
      expect(Math.abs(gap.visOffset), `${vehicleId} countdown visOffset`).toBeLessThan(0.03);
      world.dispose();
    }
  }, 60_000);

  it('aligns visual tire contact with road across all vehicles, fairStats, space_colony, and low_gravity', async () => {
    await ensureRapierInitialized();
    const cases: Array<{ trackId: string; fairStats: boolean; mutators: MutatorId[] }> = [
      { trackId: 'sunny_seaside', fairStats: false, mutators: [] },
      { trackId: 'sunny_seaside', fairStats: true, mutators: [] },
      { trackId: 'space_colony', fairStats: false, mutators: [] },
      { trackId: 'sunny_seaside', fairStats: false, mutators: ['low_gravity'] },
    ];
    for (const c of cases) {
      for (const vehicleId of ALL_VEHICLES) {
        const world = makeWorld(c);
        const r = world.addRacer('p1', vehicleId, 0, false);
        for (let i = 0; i < 30; i += 1) world.step(RAPIER_FIXED_DT, false);
        world.setInput('p1', { seq: 1, throttle: 1, brake: 0, steer: 0, boost: false, hop: false });
        for (let i = 0; i < 120; i += 1) world.step(RAPIER_FIXED_DT, true);
        const gap = measureRoadGap(world, r, c.fairStats, c.trackId, c.mutators);
        expect(
          Math.abs(gap.visOffset),
          `${c.trackId}/fair=${c.fairStats}/${c.mutators.join(',')}/${vehicleId} visOffset=${gap.visOffset.toFixed(3)}`,
        ).toBeLessThan(0.04);
        world.dispose();
      }
    }
  }, 120_000);

  it('spawns ground hazards flush on road and projectiles at chest height', async () => {
    await ensureRapierInitialized();
    const world = makeWorld({ trackId: 'sunny_seaside' });
    const r = world.addRacer('p1', 'road_bike', 0, false);
    for (let i = 0; i < 40; i += 1) world.step(RAPIER_FIXED_DT, false);

    for (const itemId of ['banana_peel', 'mud_slick', 'traffic_cone', 'hyper_bazooka']) {
      world.hazards.clear();
      r.heldItem = itemId;
      r.heldItemCharges = 1;
      world.setInput('p1', {
        seq: 1,
        throttle: 0,
        brake: 0,
        steer: 0,
        boost: false,
        hop: false,
        useItemSlot: 0,
      });
      const hz = [...world.hazards.values()][0];
      expect(hz, `spawned ${itemId}`).toBeTruthy();
      const hit = world.world.castRayAndGetNormal(
        new RAPIER.Ray({ x: hz.x, y: hz.y + 2, z: hz.z }, { x: 0, y: -1, z: 0 }),
        8,
        true,
        RAPIER.QueryFilterFlags.EXCLUDE_SENSORS,
        undefined,
        r.collider,
      );
      expect(hit, `road under ${itemId}`).toBeTruthy();
      const roadY = hz.y + 2 - hit!.timeOfImpact;
      if (itemId === 'hyper_bazooka') {
        expect(hz.y - roadY).toBeGreaterThan(0.7);
        expect(hz.y - roadY).toBeLessThan(1.0);
      } else {
        expect(Math.abs(hz.y - roadY), `${itemId} road gap`).toBeLessThan(0.05);
      }
    }
    world.dispose();
  });

  it('keeps sampleAtS right vector orthonormal to forward on normal, mirror, and reverse', async () => {
    await ensureRapierInitialized();
    for (const layoutVariant of ['normal', 'mirror', 'reverse'] as LayoutVariant[]) {
      const world = makeWorld({ trackId: 'sunny_seaside', layoutVariant });
      const sampleAtS = (
        world as unknown as {
          sampleAtS(s: number): {
            fwd: { x: number; y: number; z: number };
            right: { x: number; y: number; z: number };
          };
        }
      ).sampleAtS.bind(world);
      for (const s of [0, 120, 400, 750]) {
        const f = sampleAtS(s);
        const fl = Math.hypot(f.fwd.x, f.fwd.z) || 1;
        const expectedRx = -f.fwd.z / fl;
        const expectedRz = f.fwd.x / fl;
        expect(Math.abs(f.right.x - expectedRx), `${layoutVariant}@${s} rx`).toBeLessThan(1e-5);
        expect(Math.abs(f.right.z - expectedRz), `${layoutVariant}@${s} rz`).toBeLessThan(1e-5);
      }
      world.dispose();
    }
  });

  it('keeps sunny_seaside spectator stands free of intersecting palm trees', () => {
    const meta = JSON.parse(fs.readFileSync(path.join(ASSETS_DIR, 'tracks/sunny_seaside/meta.json'), 'utf8'));
    const stands = meta.instances.spectator_stand ?? [];
    const palms = meta.instances.tree_palm ?? [];
    const invRot = (v: number[], q: number[]) => {
      const [qx, qy, qz, qw] = [-q[0], -q[1], -q[2], q[3]];
      const [vx, vy, vz] = v;
      const tx = 2 * (qy * vz - qz * vy);
      const ty = 2 * (qz * vx - qx * vz);
      const tz = 2 * (qx * vy - qy * vx);
      return [
        vx + qw * tx + (qy * tz - qz * ty),
        vy + qw * ty + (qz * tx - qx * tz),
        vz + qw * tz + (qx * ty - qy * tx),
      ];
    };
    for (const s of stands) {
      for (const t of palms) {
        const rel = invRot([t.pos[0] - s.pos[0], t.pos[1] - s.pos[1], t.pos[2] - s.pos[2]], s.quat);
        const halfX = 4.57 * (s.scale?.[0] ?? 1);
        const halfZ = 2.05 * (s.scale?.[2] ?? 1);
        expect(Math.abs(rel[0]) < halfX + 0.8 && Math.abs(rel[2]) < halfZ + 0.8).toBe(false);
      }
    }
  });
});
