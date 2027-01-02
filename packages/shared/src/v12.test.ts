import { describe, expect, it } from 'vitest';
import {
  ALL_ICE_GRIP_MULT,
  GRAVITY,
  HOP_COOLDOWN_SEC,
  LOW_GRAVITY_MULT,
  createStartGrid,
  findBouncePad,
  findSurfaceZone,
  getDynamicObstaclePose,
  getTrackFeatures,
  getTrackMeta,
  stepRacer,
  transformTrackMetaForVariant,
  type PlayerInput,
} from './index.js';

const baseInput: PlayerInput = {
  seq: 1,
  steer: 0,
  throttle: 1,
  brake: 0,
  boost: 0,
  hop: 0,
  itemUseSeq: 0,
};

describe('v1.2 track variants & features', () => {
  it('mirrors samples, triggers, and curvature symmetrically', () => {
    const raw = getTrackMeta('sunny_seaside');
    const mirrored = transformTrackMetaForVariant(raw, 'mirror');
    expect(mirrored.samples.length).toBe(raw.samples.length);
    expect(mirrored.samples[0]!.pos[0]).toBeCloseTo(-raw.samples[0]!.pos[0], 5);
    expect(mirrored.samples[0]!.pos[1]).toBeCloseTo(raw.samples[0]!.pos[1], 5);
    expect(mirrored.samples[0]!.curvature).toBeCloseTo(-raw.samples[0]!.curvature, 5);
    const boostIdx = raw.triggers.findIndex((t) => t.type === 'BOOST_PAD');
    expect(mirrored.triggers[boostIdx]!.d).toBeCloseTo(-raw.triggers[boostIdx]!.d, 5);
  });

  it('reverses samples with uniform arc steps and flips checkpoint order', () => {
    const raw = getTrackMeta('desert_canyon');
    const rev = transformTrackMetaForVariant(raw, 'reverse');
    expect(rev.samples.length).toBe(raw.samples.length);
    expect(rev.samples[0]!.s).toBe(0);
    expect(rev.samples[1]!.s).toBeCloseTo(raw.sampleStep, 5);
    expect(rev.samples[0]!.tangent[0]).toBeCloseTo(-raw.samples[0]!.tangent[0], 5);
    const rawCps = raw.triggers.filter((t) => t.type === 'CHECKPOINT').sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    const revCps = rev.triggers.filter((t) => t.type === 'CHECKPOINT').sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    expect(revCps.length).toBe(rawCps.length);
    expect(revCps[0]!.s).toBeCloseTo(raw.totalLength - rawCps[rawCps.length - 1]!.s, 3);
  });

  it('provides distinct surface, obstacle, and bounce features across all 7 formal tracks', () => {
    const ids = [
      'sunny_seaside',
      'neon_city',
      'forest_trail',
      'snow_village',
      'desert_canyon',
      'sky_park',
      'shenzhen_bay',
    ];
    for (const id of ids) {
      const meta = getTrackMeta(id);
      const features = getTrackFeatures(id, meta, 'normal');
      const total = features.surfaces.length + features.obstacles.length + features.bouncePads.length;
      expect(total, `track ${id} should have v1.2 features`).toBeGreaterThan(0);
    }
    const snow = getTrackFeatures('snow_village', getTrackMeta('snow_village'));
    expect(snow.surfaces.some((s) => s.kind === 'ice' && s.gripMult < 0.5)).toBe(true);
    const sky = getTrackFeatures('sky_park', getTrackMeta('sky_park'));
    expect(sky.obstacles.some((o) => o.kind === 'pendulum')).toBe(true);
    const pose0 = getDynamicObstaclePose(sky.obstacles[0]!, 0);
    const poseQ = getDynamicObstaclePose(sky.obstacles[0]!, sky.obstacles[0]!.periodSec / 4);
    expect(poseQ.d).not.toBeCloseTo(pose0.d, 2);
  });

  it('finds ice/bounce zones after mirror transform', () => {
    const meta = getTrackMeta('snow_village');
    const features = getTrackFeatures('snow_village', meta, 'mirror');
    const ice = features.surfaces[0]!;
    expect(findSurfaceZone(features, ice.s, ice.d, meta.totalLength)?.id).toBe(ice.id);
    const pad = features.bouncePads[0]!;
    expect(findBouncePad(features, pad.s, pad.d, meta.totalLength)?.id).toBe(pad.id);
  });
});

describe('v1.2 bunny-hop & mutators physics', () => {
  it('performs a free cooldown-gated bunny-hop that clears ground hazards', () => {
    const meta = getTrackMeta('sunny_seaside');
    const [racer] = createStartGrid(meta, ['p1'], 2);
    racer.boostEnergy = 0;

    stepRacer(racer, { ...baseInput, seq: 1, hop: 1 }, meta, 1 / 30, 2);
    expect(racer.airborne).toBe(true);
    expect(racer.hopCount).toBe(1);
    expect(racer.hopCooldownTimer).toBeCloseTo(HOP_COOLDOWN_SEC, 5);
    expect(racer.boostEnergy).toBe(0);

    // Track peak height over ~0.5s
    let peak = racer.h;
    for (let i = 2; i <= 20; i++) {
      stepRacer(racer, { ...baseInput, seq: i, hop: 1 }, meta, 1 / 30, 2);
      peak = Math.max(peak, racer.h);
    }
    expect(peak).toBeGreaterThan(0.5);
    // Cooldown prevents instant double-hop
    expect(racer.hopCount).toBe(1);
  });

  it('low_gravity mutator increases hop peak height and all_ice reduces grip', () => {
    const meta = getTrackMeta('sunny_seaside');
    const [normalR] = createStartGrid(meta, ['n'], 2);
    const [lowGR] = createStartGrid(meta, ['g'], 2);
    let maxNormal = 0;
    let maxLowG = 0;
    for (let i = 1; i <= 24; i++) {
      const inp = { ...baseInput, seq: i, hop: (i === 1 ? 1 : 0) as 0 | 1 };
      stepRacer(normalR, inp, meta, 1 / 30, 2);
      stepRacer(lowGR, inp, meta, 1 / 30, 2, { mutators: ['low_gravity'] });
      maxNormal = Math.max(maxNormal, normalR.h);
      maxLowG = Math.max(maxLowG, lowGR.h);
    }
    expect(maxLowG).toBeGreaterThan(maxNormal * 1.25);
    expect(GRAVITY * LOW_GRAVITY_MULT).toBeLessThan(GRAVITY);

    const [dryR] = createStartGrid(meta, ['d'], 2);
    const [iceR] = createStartGrid(meta, ['i'], 2);
    for (let i = 1; i <= 8; i++) {
      const inp = { ...baseInput, seq: i, steer: 1 };
      stepRacer(dryR, inp, meta, 1 / 30, 2);
      stepRacer(iceR, inp, meta, 1 / 30, 2, { mutators: ['all_ice'] });
    }
    expect(Math.abs(iceR.vd)).toBeLessThan(Math.abs(dryR.vd));
    expect(ALL_ICE_GRIP_MULT).toBeLessThan(0.5);
  });
});
