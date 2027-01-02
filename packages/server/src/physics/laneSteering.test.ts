import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { type LayoutVariant, RAPIER_FIXED_DT, STATIC_TRACK_IDS } from '@cycle-racing/shared';
import { describe, expect, it } from 'vitest';
import { ensureRapierInitialized, RapierTrackWorld, type SimRacerBody } from './RapierTrackWorld.js';

/**
 * Kid-friendly v1-style lane steering on the Rapier bodies:
 *  - hands-off riding follows every corner automatically without respawns,
 *  - steering right/left changes lane in the expected direction,
 *  - releasing steering holds the lane and re-aligns the heading with the track.
 */

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ASSETS_DIR = path.resolve(__dirname, '../../../client/public/assets');
const FORMAL_TRACKS = STATIC_TRACK_IDS.filter((id) => id !== 'graybox_oval');
const DT = RAPIER_FIXED_DT;

function makeWorld(trackId: string, layoutVariant: LayoutVariant = 'normal'): RapierTrackWorld {
  return new RapierTrackWorld({
    trackId,
    assetsDir: ASSETS_DIR,
    laps: 3,
    fairStats: false,
    itemsEnabled: false,
    rubberBandEnabled: false,
    layoutVariant,
    mutators: [],
  });
}

function countRespawns(world: RapierTrackWorld): { count: number } {
  const counter = { count: 0 };
  const w = world as unknown as { respawnRacer: (r: SimRacerBody) => void };
  const original = w.respawnRacer.bind(world);
  w.respawnRacer = (r: SimRacerBody) => {
    counter.count += 1;
    original(r);
  };
  return counter;
}

function yawOf(r: SimRacerBody): number {
  const q = r.body.rotation();
  return Math.atan2(2 * (q.x * q.z + q.w * q.y), 1 - 2 * (q.x * q.x + q.y * q.y));
}

function wrap(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

function drive(world: RapierTrackWorld, steer: number, steps: number, onStep?: () => void): void {
  world.setInput('p1', { seq: 1, throttle: 1, brake: 0, steer, boost: false, hop: false });
  for (let i = 0; i < steps; i += 1) {
    world.step(DT, true);
    onStep?.();
  }
}

function settle(world: RapierTrackWorld): void {
  for (let i = 0; i < 30; i += 1) world.step(DT, false);
}

describe('Rapier lane steering (v1 feel)', () => {
  it('hands-off riding follows every track (normal/mirror/reverse) without respawning', async () => {
    await ensureRapierInitialized();
    const failures: string[] = [];
    for (const trackId of FORMAL_TRACKS) {
      for (const variant of ['normal', 'mirror', 'reverse'] as LayoutVariant[]) {
        const world = makeWorld(trackId, variant);
        const r = world.addRacer('p1', 'road_bike', 0, false);
        const respawns = countRespawns(world);
        settle(world);
        const total = world.meta.totalLength;
        let travelled = 0;
        let lastS = r.progressS;
        let worstOffEdge = 0;
        let tiltedSteps = 0;
        let groundedSteps = 0;
        drive(world, 0, 60 * 65, () => {
          let ds = r.progressS - lastS;
          if (ds > total / 2) ds -= total;
          if (ds < -total / 2) ds += total;
          travelled += ds;
          lastS = r.progressS;
          const tf = world.trackFrameNear(r, r.body.translation());
          if (tf) worstOffEdge = Math.max(worstOffEdge, Math.abs(r.laneOffset) - tf.halfWall);
          if (r.grounded) {
            groundedSteps += 1;
            const q = r.body.rotation();
            if (1 - 2 * (q.x * q.x + q.z * q.z) < 0.8) tiltedSteps += 1;
          }
        });
        const minTravel = total * 0.95;
        const tiltedPct = (100 * tiltedSteps) / Math.max(1, groundedSteps);
        const line = `${trackId}/${variant}: travelled=${travelled.toFixed(0)}m/${total.toFixed(0)}m respawns=${respawns.count} worstOffEdge=${worstOffEdge.toFixed(2)}m tilted=${tiltedPct.toFixed(1)}%`;
        if (respawns.count > 0 || travelled < minTravel || worstOffEdge > 1.5 || tiltedPct > 2)
          failures.push(line);
        world.dispose();
      }
    }
    expect(failures, failures.join('\n')).toEqual([]);
  }, 300_000);

  it('steering right/left changes lane, releasing holds the lane and re-aligns heading', async () => {
    await ensureRapierInitialized();
    for (const trackId of ['sunny_seaside', 'shenzhen_bay', 'space_colony']) {
      for (const vehicle of ['road_bike', 'cargo_trike', 'gundam_ms']) {
        const world = makeWorld(trackId);
        const r = world.addRacer('p1', vehicle, 0, false);
        settle(world);
        drive(world, 0, 90);
        const d0 = r.laneOffset;

        // Full right for 0.5 s -> moves clearly right (positive offset).
        drive(world, 1, 30);
        const dRight = r.laneOffset;
        expect(dRight - d0, `${trackId}/${vehicle} right lane change`).toBeGreaterThan(1.8);

        // Release for 1.5 s -> lane held, heading realigned with the track.
        drive(world, 0, 90);
        const dHold = r.laneOffset;
        expect(Math.abs(dHold - dRight), `${trackId}/${vehicle} lane hold`).toBeLessThan(1.2);
        const tf = world.trackFrameNear(r, r.body.translation())!;
        const headingErrDeg = (Math.abs(wrap(yawOf(r) - tf.yaw)) * 180) / Math.PI;
        expect(headingErrDeg, `${trackId}/${vehicle} heading realign`).toBeLessThan(8);

        // Full left for 0.8 s -> moves clearly left.
        drive(world, -1, 48);
        expect(r.laneOffset - dHold, `${trackId}/${vehicle} left lane change`).toBeLessThan(-2.5);
        world.dispose();
      }
    }
  }, 120_000);

  it('holding full steer never pushes the rider far past the road edge', async () => {
    await ensureRapierInitialized();
    for (const steer of [1, -1]) {
      const world = makeWorld('sunny_seaside');
      const r = world.addRacer('p1', 'road_bike', 0, false);
      const respawns = countRespawns(world);
      settle(world);
      let worst = 0;
      drive(world, steer, 60 * 8, () => {
        const tf = world.trackFrameNear(r, r.body.translation());
        if (tf) worst = Math.max(worst, Math.abs(r.laneOffset) - tf.halfWall);
      });
      expect(respawns.count).toBe(0);
      expect(worst).toBeLessThan(1.0);
      world.dispose();
    }
  }, 60_000);

  it('a knockback spin recovers to the track direction once the spin ends', async () => {
    await ensureRapierInitialized();
    const world = makeWorld('sunny_seaside');
    const r = world.addRacer('p1', 'road_bike', 0, false);
    settle(world);
    drive(world, 0, 60);
    r.spinTimer = 0.6;
    r.body.setAngvel({ x: 0, y: 9, z: 0 }, true);
    drive(world, 0, 150);
    const tf = world.trackFrameNear(r, r.body.translation())!;
    const headingErrDeg = (Math.abs(wrap(yawOf(r) - tf.yaw)) * 180) / Math.PI;
    expect(headingErrDeg).toBeLessThan(10);
    world.dispose();
  }, 30_000);

  it('riding over every jump ramp launches into the air and lands upright', async () => {
    await ensureRapierInitialized();
    const failures: string[] = [];
    let rampsTested = 0;
    for (const trackId of FORMAL_TRACKS) {
      const world = makeWorld(trackId);
      const meta = world.meta;
      const ramps = meta.triggers.filter((t) => t.type === 'JUMP_RAMP');
      for (const ramp of ramps) {
        const id = `ramp${rampsTested}`;
        const r = world.addRacer(id, 'road_bike', 0, false);
        const respawns = countRespawns(world);
        const n = meta.samples.length;
        const startS = (ramp.s - 25 + meta.totalLength) % meta.totalLength;
        const idx = Math.floor((startS / meta.totalLength) * n) % n;
        const smp = meta.samples[idx];
        const yaw = Math.atan2(smp.tangent[0], smp.tangent[2]);
        // Start 25 m before the ramp, in the ramp's lane (meta d is along spline `right`).
        const d = ramp.d ?? 0;
        r.body.setTranslation(
          { x: smp.pos[0] + smp.right[0] * d, y: smp.pos[1] + 1.3, z: smp.pos[2] + smp.right[2] * d },
          true,
        );
        const h = yaw / 2;
        r.body.setRotation({ x: 0, y: Math.sin(h), z: 0, w: Math.cos(h) }, true);
        r.body.setLinvel({ x: Math.sin(yaw) * 18, y: 0, z: Math.cos(yaw) * 18 }, true);
        r.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
        r.trackIdx = -1;
        r.laneD = Number.NaN;
        const air0 = r.airTimeSec;
        world.setInput(id, { seq: 1, throttle: 1, brake: 0, steer: 0, boost: false, hop: false });
        let rampSeen = false;
        for (let i = 0; i < 60 * 4; i += 1) {
          world.step(DT, true);
          if (r.onRamp) rampSeen = true;
        }
        const air = r.airTimeSec - air0;
        const q = r.body.rotation();
        const upY = 1 - 2 * (q.x * q.x + q.z * q.z);
        rampsTested += 1;
        if (!rampSeen || air < 0.35 || respawns.count > 0 || upY < 0.8) {
          failures.push(
            `${trackId} ramp@${ramp.s.toFixed(0)} d=${d} rampSeen=${rampSeen} air=${air.toFixed(2)}s respawns=${respawns.count} upY=${upY.toFixed(2)}`,
          );
        }
        world.removeRacer(id);
      }
      world.dispose();
    }
    expect(rampsTested).toBeGreaterThan(5);
    expect(failures, failures.join('\n')).toEqual([]);
  }, 120_000);

  it('light 100ms tap turns in crisply and settles without rubbery spring-back', async () => {
    await ensureRapierInitialized();
    const world = makeWorld('sunny_seaside');
    const r = world.addRacer('p1', 'road_bike', 0, false);
    settle(world);
    drive(world, 0, 160);
    const d0 = r.laneOffset;
    let peakDelta = 0;
    let peakVd = 0;
    for (let i = 0; i < 36; i += 1) {
      world.setInput('p1', { seq: i, throttle: 1, brake: 0, steer: i < 6 ? 1 : 0, boost: false, hop: false });
      world.step(DT, true);
      const tf = world.trackFrameNear(r, r.body.translation())!;
      const lv = r.body.linvel();
      const vd = lv.x * tf.right.x + lv.z * tf.right.z;
      peakVd = Math.max(peakVd, vd);
      peakDelta = Math.max(peakDelta, r.laneOffset - d0);
    }
    const finalDelta = r.laneOffset - d0;
    expect(peakVd).toBeGreaterThan(5.0);
    expect(finalDelta).toBeGreaterThan(0.5);
    // Settled lane must not yank noticeably backwards from its peak.
    expect(peakDelta - finalDelta).toBeLessThan(0.08);
    world.dispose();
  }, 30_000);

  it('allows gentle lane steering while airborne after a hop', async () => {
    await ensureRapierInitialized();
    const world = makeWorld('sunny_seaside');
    const r = world.addRacer('p1', 'road_bike', 0, false);
    settle(world);
    drive(world, 0, 120);
    const d0 = r.laneOffset;
    world.setInput('p1', { seq: 1, throttle: 1, brake: 0, steer: 1, boost: false, hop: true });
    world.step(DT, true);
    let airFrames = 0;
    for (let i = 0; i < 30; i += 1) {
      world.setInput('p1', { seq: i + 2, throttle: 1, brake: 0, steer: 1, boost: false, hop: false });
      world.step(DT, true);
      if (!r.grounded) airFrames += 1;
    }
    expect(airFrames).toBeGreaterThan(5);
    expect(r.laneOffset - d0).toBeGreaterThan(1.0);
    world.dispose();
  }, 30_000);

  it('applies launch collision grace for the first 2.5s then restores normal collisions', async () => {
    await ensureRapierInitialized();
    const world = makeWorld('sunny_seaside');
    const r = world.addRacer('p1', 'road_bike', 0, false);
    const initialGroups = r.collider.collisionGroups();
    settle(world);
    expect(r.launchGraceTimer).toBeGreaterThan(2.4);
    expect(r.collider.collisionGroups()).toBe(initialGroups);
    drive(world, 0, 60 * 3);
    expect(r.launchGraceTimer).toBe(0);
    expect(r.collider.collisionGroups()).not.toBe(initialGroups);
    world.dispose();
  }, 30_000);

  it('a pack of 6 AI riders using lane choice completes a lap on every track', async () => {
    await ensureRapierInitialized();
    const failures: string[] = [];
    for (const trackId of FORMAL_TRACKS) {
      const world = makeWorld(trackId);
      const racers = Array.from({ length: 6 }, (_, i) => world.addRacer(`ai_${i}`, 'road_bike', i, true));
      const respawns = countRespawns(world);
      settle(world);
      const total = world.meta.totalLength;
      const travelled = new Map(racers.map((r) => [r.id, 0]));
      const lastS = new Map(racers.map((r) => [r.id, r.progressS]));
      for (let i = 0; i < 60 * 65; i += 1) {
        if (i % 2 === 0) {
          for (const r of racers) {
            const steer = world.aiLaneSteer(r) ?? 0;
            world.setInput(r.id, { seq: i, throttle: 0.92, brake: 0, steer, boost: false, hop: false });
          }
        }
        world.step(DT, true);
        for (const r of racers) {
          let ds = r.progressS - lastS.get(r.id)!;
          if (ds > total / 2) ds -= total;
          if (ds < -total / 2) ds += total;
          travelled.set(r.id, travelled.get(r.id)! + ds);
          lastS.set(r.id, r.progressS);
        }
      }
      const minTravel = Math.min(...travelled.values());
      const lanes = racers.map((r) => r.laneOffset.toFixed(1)).join(',');
      // A rare pack pile-up may tip one rider over; the standard 1.8 s auto-respawn
      // recovers it, so allow at most one per 6-rider lap.
      if (respawns.count > 1 || minTravel < total * 0.9) {
        failures.push(
          `${trackId}: minTravel=${minTravel.toFixed(0)}/${total.toFixed(0)} respawns=${respawns.count} lanes=[${lanes}]`,
        );
      }
      world.dispose();
    }
    expect(failures, failures.join('\n')).toEqual([]);
  }, 300_000);
});
