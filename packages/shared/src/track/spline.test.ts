import { describe, expect, it } from 'vitest';

import * as Shared from '../index.js';
import { getCatalog, getTrackMeta } from '../assets/index.js';
import {
  MAX_FORK_ANGLE,
  arcZoneProgress,
  computeRampSurfaceH,
  computeVehicleTransform,
  degToRad,
  isInsideArcZone,
  rotateVecByQuat,
  sampleTrack,
  shortestSignedDeltaS,
  vec3Cross,
  vec3Dot,
  vec3Length,
  vec3Sub,
  wheelSpinDelta,
  wrapArcLength,
} from './spline.js';

describe('assets catalog & track meta loading', () => {
  it('loads catalog.json statically with expected entries', () => {
    const catalog = getCatalog();
    expect(catalog.schemaVersion).toBe(1);
    expect(catalog.vehicles.find((v) => v.id === 'graybox_road')).toMatchObject({
      id: 'graybox_road',
      displayName: '灰盒公路车',
      triangles: 860,
    });
    expect(catalog.vehicles.map((v) => v.id)).toEqual([
      'aero_vintage',
      'bmx_trick',
      'cargo_trike',
      'cruiser_fat',
      'folding_pocket',
      'graybox_road',
      'gundam_ms',
      'mountain_bike',
      'recumbent_bullet',
      'road_bike',
    ]);
    expect(catalog.vehicles.find((v) => v.id === 'road_bike')).toMatchObject({
      displayName: '追风公路车',
    });
    expect(catalog.vehicles.find((v) => v.id === 'mountain_bike')).toMatchObject({
      displayName: '山野山地车',
    });
    expect(catalog.vehicles.find((v) => v.id === 'graybox_road')?.hidden).toBe(true);
    expect(catalog.vehicles.find((v) => v.id === 'road_bike')?.hidden).not.toBe(true);
    expect(catalog.tracks.map((t) => t.id)).toEqual([
      'desert_canyon',
      'forest_trail',
      'graybox_oval',
      'neon_city',
      'shenzhen_bay',
      'sky_park',
      'snow_village',
      'space_colony',
      'sunny_seaside',
      'toy_factory',
      'water_park',
      'west_lake',
    ]);
    expect(catalog.tracks.find((t) => t.id === 'graybox_oval')).toMatchObject({
      defaultLaps: 2,
      skyPreset: 'sunny_day',
      hidden: true,
    });
    expect(catalog.tracks.find((t) => t.id === 'sunny_seaside')).toMatchObject({
      displayName: '阳光海滨环道',
      defaultLaps: 2,
      skyPreset: 'sunny_day',
    });
    expect(catalog.tracks.find((t) => t.id === 'neon_city')).toMatchObject({
      displayName: '霓虹都市立交',
      skyPreset: 'neon_night',
    });
    expect(catalog.tracks.find((t) => t.id === 'sunny_seaside')?.hidden).not.toBe(true);
    expect(catalog.props.items.map((p) => p.id)).toEqual([
      'item_banana',
      'item_box',
      'item_cone',
      'item_decoy_box',
      'item_mud_slick',
      'item_spring_pad',
    ]);
    expect(catalog.props.hats.map((p) => p.id)).toEqual([
      'hat_beanie',
      'hat_bunny',
      'hat_cap',
      'hat_cowboy',
      'hat_crown',
      'hat_frog',
      'hat_helmet',
      'hat_party',
    ]);
    expect(catalog.props.decor.map((p) => p.id)).toEqual([
      'beach_umbrella',
      'billboard',
      'bus_stop',
      'car',
      'cloud',
      'lamp_post',
      'lifeguard_tower',
      'neon_sign',
      'pedestrian',
      'prop_bounce_pad',
      'prop_giant_crown',
      'prop_mecha_bazooka',
      'prop_neon_barrier',
      'prop_pendulum',
      'prop_rolling_log',
      'prop_space_barrier',
      'prop_space_bounce_pad',
      'prop_space_cryo_deck',
      'prop_space_decoy_pod',
      'prop_space_funnel',
      'prop_space_gravity_well',
      'prop_space_item_pod',
      'prop_space_mine',
      'prop_space_pendulum',
      'prop_surface_ice',
      'prop_surface_mud',
      'prop_surface_water',
      'rock',
      'sailboat',
      'spectator_stand',
      'szbay_banyan',
      'szbay_flower_shrub',
      'szbay_grass_tuft',
      'szbay_palm',
      'szbay_palm_twin',
      'szbay_shrub',
      'szbay_urban_tree',
      'tree_palm',
      'tree_pine',
    ]);
  });

  it('loads track meta statically via getTrackMeta', () => {
    const meta = getTrackMeta('graybox_oval');
    expect(meta.id).toBe('graybox_oval');
    expect(meta.hiddenInLobby).toBe(true);
    expect(meta.totalLength).toBeGreaterThan(900);
    expect(meta.samples.length).toBe(meta.sampleCount);
    expect(meta.triggers.filter((t) => t.type === 'JUMP_RAMP')).toHaveLength(1);
    expect(meta.samples[0].pos).toEqual([182, 0, 0]);
    expect(() => getTrackMeta('does_not_exist')).toThrow(/unknown track/i);
    expect(() => getTrackMeta('constructor')).toThrow(/unknown track/i);
    expect(() => getTrackMeta('toString')).toThrow(/unknown track/i);
  });

  it('loads both themed Phase 3 tracks with valid geometry, triggers and decor', () => {
    for (const expected of [
      {
        id: 'sunny_seaside',
        name: '阳光海滨环道',
        sky: 'sunny_day',
        decor: ['beach_umbrella', 'cloud', 'lamp_post', 'lifeguard_tower', 'rock', 'sailboat', 'spectator_stand', 'tree_palm'],
        anim: { sailboat: 'bob', cloud: 'drift' },
      },
      {
        id: 'neon_city',
        name: '霓虹都市立交',
        sky: 'neon_night',
        decor: ['billboard', 'bus_stop', 'car', 'lamp_post', 'neon_sign', 'pedestrian', 'spectator_stand', 'tree_pine'],
        anim: { car: 'drive', pedestrian: 'wave' },
      },
    ]) {
      const meta = getTrackMeta(expected.id);
      expect(meta.id).toBe(expected.id);
      expect(meta.displayName).toBe(expected.name);
      expect(meta.skyPreset).toBe(expected.sky);
      expect(meta.hiddenInLobby).not.toBe(true);
      expect(meta.totalLength).toBeGreaterThanOrEqual(950);
      expect(meta.totalLength).toBeLessThanOrEqual(1050);
      expect(meta.samples).toHaveLength(meta.sampleCount);
      expect(meta.samples[0].s).toBe(0);
      // uniform spacing + unit frames
      for (let i = 0; i < meta.samples.length; i += 17) {
        const sample = meta.samples[i];
        expect(sample.s).toBeCloseTo(i * meta.sampleStep, 3);
        for (const key of ['tangent', 'right', 'up'] as const) {
          expect(Math.hypot(...sample[key])).toBeCloseTo(1, 3);
        }
        expect(sample.roadWidth).toBeGreaterThanOrEqual(9);
        expect(sample.roadWidth).toBeLessThanOrEqual(14);
      }
      const byType = (type: string) => meta.triggers.filter((t) => t.type === type);
      expect(byType('START_FINISH')).toHaveLength(1);
      const checkpoints = byType('CHECKPOINT').sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
      expect(checkpoints.map((c) => c.order)).toEqual([1, 2, 3, 4, 5]);
      const cpPositions = checkpoints.map((c) => c.s);
      expect([...cpPositions].sort((a, b) => a - b)).toEqual(cpPositions);
      // dense trigger layout agreed for the modelling pass
      expect(byType('BOOST_PAD')).toHaveLength(6);
      expect(byType('JUMP_RAMP')).toHaveLength(3);
      expect(byType('CROSSWIND_ZONE')).toHaveLength(3);
      expect(byType('ITEM_BOX')).toHaveLength(12);
      expect(Object.keys(meta.instances).sort()).toEqual(expected.decor);
      for (const instances of Object.values(meta.instances)) {
        for (const inst of instances) {
          expect(inst.scale.every((value) => value > 0)).toBe(true);
        }
      }
      // animated scenery: every instance of an animated prop carries a sane record
      for (const [propId, kind] of Object.entries(expected.anim)) {
        const instances = meta.instances[propId];
        expect(instances.length).toBeGreaterThan(0);
        for (const inst of instances) {
          expect(inst.anim?.kind).toBe(kind);
          for (const value of Object.values(inst.anim ?? {})) {
            if (typeof value === 'number') expect(Number.isFinite(value)).toBe(true);
          }
        }
      }
    }
  });
});

describe('arc-length helpers', () => {
  it('wrapArcLength normalises into [0, totalLength)', () => {
    expect(wrapArcLength(0, 100)).toBe(0);
    expect(wrapArcLength(100, 100)).toBe(0);
    expect(wrapArcLength(105, 100)).toBeCloseTo(5);
    expect(wrapArcLength(-5, 100)).toBeCloseTo(95);
    expect(wrapArcLength(-205, 100)).toBeCloseTo(95);
    expect(Object.is(wrapArcLength(-100, 100), 0)).toBe(true);
  });

  it('shortestSignedDeltaS returns shortest signed distance across the seam', () => {
    expect(shortestSignedDeltaS(990, 5, 1000)).toBeCloseTo(15);
    expect(shortestSignedDeltaS(5, 990, 1000)).toBeCloseTo(-15);
    expect(shortestSignedDeltaS(0, 10, 1000)).toBeCloseTo(10);
    expect(shortestSignedDeltaS(0, 999, 1000)).toBeCloseTo(-1);
    expect(Math.abs(shortestSignedDeltaS(0, 500, 1000))).toBeCloseTo(500);
  });
});

describe('sampleTrack (uniform-step O(1) interpolation)', () => {
  const meta = getTrackMeta('graybox_oval');

  it('recovers exact sample values at sample stations', () => {
    const meta = getTrackMeta('graybox_oval');
    const s0 = sampleTrack(meta, 0);
    expect(s0.pos).toEqual(meta.samples[0].pos);
    expect(s0.roadWidth).toBeCloseTo(meta.samples[0].roadWidth, 4);
    expect(s0.shoulderWidth).toBeCloseTo(meta.samples[0].shoulderWidth, 4);
    expect(s0.slope).toBeCloseTo(meta.samples[0].slope, 4);
    expect(s0.bank).toBeCloseTo(meta.samples[0].bank, 4);
    expect(s0.curvature).toBeCloseTo(meta.samples[0].curvature, 4);

    const k = 10;
    const sk = meta.samples[k].s;
    const sampled = sampleTrack(meta, sk);
    expect(sampled.pos[0]).toBeCloseTo(meta.samples[k].pos[0], 3);
    expect(sampled.pos[1]).toBeCloseTo(meta.samples[k].pos[1], 3);
    expect(sampled.pos[2]).toBeCloseTo(meta.samples[k].pos[2], 3);
    expect(sampled.roadWidth).toBeCloseTo(meta.samples[k].roadWidth, 3);
  });

  it('wraps seamlessly at s = totalLength and negative s', () => {
    const start = sampleTrack(meta, 0);
    const end = sampleTrack(meta, meta.totalLength);
    for (let i = 0; i < 3; i++) expect(end.pos[i]).toBeCloseTo(start.pos[i], 5);
    const neg = sampleTrack(meta, -0.5);
    const nearEnd = sampleTrack(meta, meta.totalLength - 0.5);
    for (let i = 0; i < 3; i++) expect(neg.pos[i]).toBeCloseTo(nearEnd.pos[i], 4);
    const seamA = sampleTrack(meta, meta.totalLength - 0.001);
    const seamB = sampleTrack(meta, 0.001);
    expect(Math.hypot(seamA.pos[0] - seamB.pos[0], seamA.pos[1] - seamB.pos[1], seamA.pos[2] - seamB.pos[2])).toBeLessThan(0.05);
  });

  it('interpolates linearly between samples and renormalises frame vectors', () => {
    const i = 20;
    const a = meta.samples[i];
    const b = meta.samples[i + 1];
    const midS = (a.s + b.s) / 2;
    const mid = sampleTrack(meta, midS);
    for (let k = 0; k < 3; k++) {
      expect(mid.pos[k]).toBeCloseTo((a.pos[k] + b.pos[k]) / 2, 3);
      expect(mid.tangent[k]).toBeCloseTo(((a.tangent[k] + b.tangent[k]) / 2) / Math.hypot((a.tangent[0] + b.tangent[0]) / 2, (a.tangent[1] + b.tangent[1]) / 2, (a.tangent[2] + b.tangent[2]) / 2), 3);
    }
    expect(mid.roadWidth).toBeCloseTo((a.roadWidth + b.roadWidth) / 2, 3);
    expect(mid.curvature).toBeCloseTo((a.curvature + b.curvature) / 2, 4);
    for (const key of ['tangent', 'right', 'up'] as const) {
      const v = mid[key];
      expect(Math.hypot(v[0], v[1], v[2])).toBeCloseTo(1, 4);
    }
    // sampling across many stations keeps unit frames
    for (let n = 0; n < 40; n++) {
      const sample = sampleTrack(meta, (n / 40) * meta.totalLength);
      expect(Math.hypot(...sample.tangent)).toBeCloseTo(1, 4);
      expect(Math.hypot(...sample.right)).toBeCloseTo(1, 4);
      expect(Math.hypot(...sample.up)).toBeCloseTo(1, 4);
    }
  });
});

describe('arc zones and jump ramp surface height', () => {
  const meta = getTrackMeta('graybox_oval');

  it('isInsideArcZone checks centred intervals incl. seam wrap', () => {
    expect(isInsideArcZone(0, 0, 6, 1000)).toBe(true);
    expect(isInsideArcZone(2.99, 0, 6, 1000)).toBe(true);
    expect(isInsideArcZone(3.01, 0, 6, 1000)).toBe(false);
    expect(isInsideArcZone(-2.9, 0, 6, 1000)).toBe(true);
    expect(isInsideArcZone(997.1, 0, 6, 1000)).toBe(true);
    expect(isInsideArcZone(1.5, 999.5, 6, 1000)).toBe(true);
    expect(isInsideArcZone(3.0, 999.5, 6, 1000)).toBe(false);
    expect(isInsideArcZone(0, 0, 0, 1000)).toBe(false);
    expect(isInsideArcZone(500, 0, 1000, 1000)).toBe(true);
  });

  it('arcZoneProgress maps [start, end] to u in [0, 1] with wrap and clamping', () => {
    expect(arcZoneProgress(0, 0, 6, 1000)).toBeCloseTo(0.5);
    expect(arcZoneProgress(-3, 0, 6, 1000)).toBeCloseTo(0);
    expect(arcZoneProgress(3, 0, 6, 1000)).toBeCloseTo(1);
    expect(arcZoneProgress(-1.5, 0, 6, 1000)).toBeCloseTo(0.25);
    expect(arcZoneProgress(1.5, 0, 6, 1000)).toBeCloseTo(0.75);
    expect(arcZoneProgress(999, 0, 6, 1000)).toBeCloseTo(1 / 3, 4); // wrap: -1 => u=2/6=1/3
    expect(arcZoneProgress(997, 0, 6, 1000)).toBe(0); // exactly at entry
    expect(arcZoneProgress(10, 0, 6, 1000)).toBe(1);
    expect(arcZoneProgress(-10, 0, 6, 1000)).toBe(0);
    expect(arcZoneProgress(0, 0, 0, 1000)).toBe(0);
  });

  it('computeRampSurfaceH lifts the logic surface linearly across the ramp footprint', () => {
    const ramp = meta.triggers.find((t) => t.type === 'JUMP_RAMP')!;
    const len = ramp.length!;
    const height = ramp.height!;
    const half = len / 2;
    expect(computeRampSurfaceH(meta, ramp.s, 0)).toBeCloseTo(0.5 * height, 4);
    expect(computeRampSurfaceH(meta, ramp.s - half, 0)).toBeCloseTo(0, 4);
    expect(computeRampSurfaceH(meta, ramp.s - half * 0.5, 0)).toBeCloseTo(0.25 * height, 4);
    expect(computeRampSurfaceH(meta, ramp.s + half * 0.5, 0)).toBeCloseTo(0.75 * height, 4);
    expect(computeRampSurfaceH(meta, ramp.s + half - 0.001, 0)).toBeCloseTo(height, 2);
    expect(computeRampSurfaceH(meta, ramp.s + half + 0.4, 0)).toBe(0);
    expect(computeRampSurfaceH(meta, ramp.s, 1.4)).toBeCloseTo(0.5 * height, 4);
    expect(computeRampSurfaceH(meta, ramp.s, 1.6)).toBe(0);
    expect(computeRampSurfaceH(meta, ramp.s, -1.6)).toBe(0);
  });

  it('computeRampSurfaceH wraps around the start/finish seam', () => {
    const synthetic = {
      ...meta,
      triggers: [{ type: 'JUMP_RAMP' as const, s: 0, d: 0, length: 4, width: 3, height: 2, launchVy: 7.5 }],
    };
    expect(computeRampSurfaceH(synthetic, meta.totalLength - 1, 0)).toBeCloseTo(0.25 * 2, 4);
    expect(computeRampSurfaceH(synthetic, 1, 0)).toBeCloseTo(0.75 * 2, 4);
    expect(computeRampSurfaceH(synthetic, meta.totalLength - 3, 0)).toBe(0);
  });
});

describe('computeVehicleTransform (right-handed Y-Up basis)', () => {
  const meta = getTrackMeta('graybox_oval');

  const stateAt = (patch: Partial<{ s: number; d: number; h: number; steer: number; vd: number; v: number }> = {}) => ({
    s: 0,
    d: 0,
    h: 0,
    steer: 0,
    vd: 0,
    v: 0,
    ...patch,
  });

  it('places the vehicle at P(s) + d*R + h*U', () => {
    const s = 0;
    const sample = sampleTrack(meta, s);
    const t = computeVehicleTransform(meta, stateAt({ s, d: 2.5, h: 0.75 }));
    for (let i = 0; i < 3; i++) {
      expect(t.position[i]).toBeCloseTo(sample.pos[i] + 2.5 * sample.right[i] + 0.75 * sample.up[i], 5);
    }
  });

  it('builds makeBasis(-R, U, T) with det = +1 (no mirroring) across stations', () => {
    for (const s of [0, 120, 399, 640, 900]) {
      const sample = sampleTrack(meta, s);
      const t = computeVehicleTransform(meta, stateAt({ s, d: 1, h: 0 }));
      for (let i = 0; i < 3; i++) {
        expect(t.basis.left[i]).toBeCloseTo(-sample.right[i], 5);
        expect(t.basis.up[i]).toBeCloseTo(sample.up[i], 5);
        expect(t.basis.forward[i]).toBeCloseTo(sample.tangent[i], 5);
      }
      const det = vec3Dot(t.basis.left, vec3Cross(t.basis.up, t.basis.forward));
      expect(det).toBeCloseTo(1, 4);
      // right-handed: x × y = z
      const xy = vec3Cross(t.basis.left, t.basis.up);
      expect(vec3Length(vec3Sub(xy, t.basis.forward))).toBeLessThan(1e-3);
      expect(vec3Length(t.quaternion.slice(0, 3) as unknown as [number, number, number])).toBeLessThan(2);
      expect(Math.hypot(...t.quaternion)).toBeCloseTo(1, 5);
    }
  });

  it('quaternion maps local axes to the basis when yaw/lean are zero', () => {
    const t = computeVehicleTransform(meta, stateAt({ s: 10, v: 0, vd: 0, steer: 0 }));
    const lx = rotateVecByQuat(t.quaternion, [1, 0, 0]);
    const ly = rotateVecByQuat(t.quaternion, [0, 1, 0]);
    const lz = rotateVecByQuat(t.quaternion, [0, 0, 1]);
    for (let i = 0; i < 3; i++) {
      expect(lx[i]).toBeCloseTo(t.basis.left[i], 4);
      expect(ly[i]).toBeCloseTo(t.basis.up[i], 4);
      expect(lz[i]).toBeCloseTo(t.basis.forward[i], 4);
    }
  });

  it('rightward lateral velocity yields negative local Y yaw and turns forward toward right', () => {
    const sample = sampleTrack(meta, 50);
    const rightTurn = computeVehicleTransform(meta, stateAt({ s: 50, vd: 3, v: 10 }));
    expect(rightTurn.yawOffset).toBeCloseTo(-Math.atan2(3, 10), 5);
    const fwd = rotateVecByQuat(rightTurn.quaternion, [0, 0, 1]);
    expect(vec3Dot(fwd, sample.right)).toBeGreaterThan(0.2);
    expect(vec3Dot(fwd, sample.tangent)).toBeGreaterThan(0.9);

    const leftTurn = computeVehicleTransform(meta, stateAt({ s: 50, vd: -3, v: 10 }));
    expect(leftTurn.yawOffset).toBeCloseTo(Math.atan2(3, 10), 5);
    const fwdLeft = rotateVecByQuat(leftTurn.quaternion, [0, 0, 1]);
    expect(vec3Dot(fwdLeft, sample.right)).toBeLessThan(-0.2);

    // minimum reference speed clamp max(v, 2)
    const slow = computeVehicleTransform(meta, stateAt({ s: 50, vd: 2, v: 0 }));
    expect(slow.yawOffset).toBeCloseTo(-Math.atan2(2, 2), 5);
  });

  it('right steer leans the roof toward the right (-X local) and clamps at 26 degrees', () => {
    const sample = sampleTrack(meta, 50);
    const lean = computeVehicleTransform(meta, stateAt({ s: 50, steer: 1, v: 16 }));
    expect(lean.leanAngle).toBeCloseTo(degToRad(22), 3);
    const upVec = rotateVecByQuat(lean.quaternion, [0, 1, 0]);
    expect(vec3Dot(upVec, sample.right)).toBeGreaterThan(0.2);
    expect(vec3Dot(upVec, sample.up)).toBeGreaterThan(0.9);

    const opposite = computeVehicleTransform(meta, stateAt({ s: 50, steer: -1, v: 16 }));
    expect(opposite.leanAngle).toBeCloseTo(-degToRad(22), 3);
    const upOpp = rotateVecByQuat(opposite.quaternion, [0, 1, 0]);
    expect(vec3Dot(upOpp, sample.right)).toBeLessThan(-0.2);

    // low speed scales lean down
    expect(computeVehicleTransform(meta, stateAt({ s: 50, steer: 1, v: 8 })).leanAngle).toBeCloseTo(degToRad(11), 3);
    // high speed clamps at 26 degrees
    expect(computeVehicleTransform(meta, stateAt({ s: 50, steer: 1, v: 30 })).leanAngle).toBeCloseTo(degToRad(26), 4);
    // zero speed -> no lean
    expect(computeVehicleTransform(meta, stateAt({ s: 50, steer: 1, v: 0 })).leanAngle).toBeCloseTo(0, 6);
  });

  it('forkYaw = -steer * MAX_FORK_ANGLE and wheelSpinDelta = deltaS / wheelRadius', () => {
    expect(MAX_FORK_ANGLE).toBeGreaterThan(0);
    expect(computeVehicleTransform(meta, stateAt({ steer: 1 })).forkYaw).toBeCloseTo(-MAX_FORK_ANGLE, 6);
    expect(computeVehicleTransform(meta, stateAt({ steer: -1 })).forkYaw).toBeCloseTo(MAX_FORK_ANGLE, 6);
    expect(computeVehicleTransform(meta, stateAt({ steer: 0.5 })).forkYaw).toBeCloseTo(-0.5 * MAX_FORK_ANGLE, 6);
    expect(wheelSpinDelta(1.02, 0.34)).toBeCloseTo(3, 3);
    expect(wheelSpinDelta(0.34, 0.34)).toBeCloseTo(1, 6);
    expect(wheelSpinDelta(1, 0)).toBe(0);
  });
});

describe('shared package barrel exports', () => {
  it('re-exports protocol, spline, physics and asset APIs from index.ts', () => {
    for (const name of [
      'DEFAULT_ROOM_CONFIG',
      'TEAM_COLORS',
      'ITEM_IDS',
      'getCatalog',
      'getTrackMeta',
      'wrapArcLength',
      'shortestSignedDeltaS',
      'sampleTrack',
      'isInsideArcZone',
      'arcZoneProgress',
      'computeRampSurfaceH',
      'computeVehicleTransform',
      'wheelSpinDelta',
      'BASE_MAX_SPEED',
      'TICK_RATE',
      'createStartGrid',
      'stepRacer',
      'resolveRacerCollisions',
      'computeProgress',
      'rankRacers',
      'computeDraft',
      'isDrafting',
      'isCornerCharging',
      'computeRubberBand',
      'ITEM_WEIGHTS',
      'rankGroup',
      'ITEM_SPECS',
      'rollItem',
      'createSeedRng',
      'DRAFT_MAX_LATERAL',
      'MAGNET_SPEED_MULT',
    ]) {
      expect(Shared, `missing export ${name}`).toHaveProperty(name);
    }
    expect(Shared.getTrackMeta('graybox_oval').totalLength).toBeCloseTo(994.6072, 3);
  });
});
