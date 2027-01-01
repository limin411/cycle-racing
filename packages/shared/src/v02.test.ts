import { describe, expect, it } from 'vitest';

import {
  GRAND_PRIX_POINTS,
  NEUTRAL_VEHICLE_STATS,
  TICK_RATE,
  applyDraftBonus,
  createStartGrid,
  getTrackMeta,
  getVehicleStatBars,
  getVehicleStats,
  isEmoteId,
  isGameMode,
  pointsForRank,
  resolveRacerCollisions,
  stepRacer,
  type PlayerInput,
} from './index.js';

const baseInput: PlayerInput = {
  seq: 1,
  steer: 0,
  throttle: 1,
  brake: 0,
  boost: 0,
  itemUseSeq: 0,
};

describe('v0.2 vehicle stats, GP points & protocol helpers', () => {
  it('returns neutral stats when fair mode disables vehicle traits', () => {
    expect(getVehicleStats('road_bike', false)).toEqual(NEUTRAL_VEHICLE_STATS);
    expect(getVehicleStats('mountain_bike', false)).toEqual(NEUTRAL_VEHICLE_STATS);
    expect(getVehicleStatBars('road_bike', false)).toEqual(getVehicleStatBars('mountain_bike', false));
  });

  it('differentiates road_bike top speed/draft vs mountain_bike offroad/stability', () => {
    const road = getVehicleStats('road_bike', true);
    const mtb = getVehicleStats('mountain_bike', true);
    expect(road.topSpeedMult).toBeGreaterThan(mtb.topSpeedMult);
    expect(mtb.offroadResist).toBeGreaterThan(road.offroadResist);
    expect(mtb.landingEnergyMult).toBeGreaterThan(road.landingEnergyMult);
    expect(mtb.collisionPushMult).toBeLessThan(road.collisionPushMult);
    expect(applyDraftBonus(1.15, road)).toBeGreaterThan(applyDraftBonus(1.15, mtb));
  });

  it('gives road_bike higher straight-line speed and mountain_bike higher off-road speed', () => {
    const meta = getTrackMeta('graybox_oval');
    const dt = 1 / TICK_RATE;

    const [roadOn, mtbOn] = createStartGrid(meta, ['r', 'm'], 2);
    for (let i = 0; i < 150; i++) {
      stepRacer(roadOn, { ...baseInput, seq: i + 1 }, meta, dt, 2, {
        vehicleStats: getVehicleStats('road_bike', true),
      });
      stepRacer(mtbOn, { ...baseInput, seq: i + 1 }, meta, dt, 2, {
        vehicleStats: getVehicleStats('mountain_bike', true),
      });
    }
    expect(roadOn.v).toBeGreaterThan(mtbOn.v);

    const [roadOff, mtbOff] = createStartGrid(meta, ['r', 'm'], 2);
    roadOff.d = 10;
    mtbOff.d = 10;
    for (let i = 0; i < 150; i++) {
      stepRacer(roadOff, { ...baseInput, seq: i + 1 }, meta, dt, 2, {
        vehicleStats: getVehicleStats('road_bike', true),
      });
      stepRacer(mtbOff, { ...baseInput, seq: i + 1 }, meta, dt, 2, {
        vehicleStats: getVehicleStats('mountain_bike', true),
      });
    }
    expect(mtbOff.v).toBeGreaterThan(roadOff.v);
  });

  it('scales lateral collision push by vehicle stability', () => {
    const meta = getTrackMeta('graybox_oval');
    const [a, b] = createStartGrid(meta, ['road', 'mtb'], 2);
    a.s = 100;
    b.s = 100;
    a.d = 0;
    b.d = 0.2;
    resolveRacerCollisions([a, b], meta, (id) =>
      getVehicleStats(id === 'mtb' ? 'mountain_bike' : 'road_bike', true),
    );
    expect(Math.abs(b.vd)).toBeLessThan(Math.abs(a.vd));
  });

  it('awards Grand Prix points and validates modes/emotes', () => {
    expect(GRAND_PRIX_POINTS).toEqual([15, 12, 10, 8, 6, 4, 2, 1]);
    expect(pointsForRank(1)).toBe(15);
    expect(pointsForRank(8)).toBe(1);
    expect(pointsForRank(9)).toBe(0);
    expect(isGameMode('grand_prix')).toBe(true);
    expect(isGameMode('invalid')).toBe(false);
    expect(isEmoteId('fire')).toBe(true);
    expect(isEmoteId('nope')).toBe(false);
  });

  it('tracks best/last lap durations and air tricks', () => {
    const meta = getTrackMeta('graybox_oval');
    const [racer] = createStartGrid(meta, ['p1'], 2);
    const dt = 1 / TICK_RATE;
    const ramp = meta.triggers.find((t) => t.type === 'JUMP_RAMP');
    let sawTrick = false;
    let sawPerfectLanding = false;
    if (ramp) {
      racer.s = ramp.s - 2;
      racer.d = ramp.d;
      racer.v = 16;
      for (let i = 0; i < 90; i++) {
        stepRacer(
          racer,
          { ...baseInput, seq: i + 1, boost: racer.airborne && racer.h > 0.35 ? 1 : 0 },
          meta,
          dt,
          2,
          { elapsedMs: i * 33 },
        );
        if (racer.stepTriggeredAirTrick) sawTrick = true;
        if (racer.stepLanded?.perfect) sawPerfectLanding = true;
      }
      expect(sawTrick).toBe(true);
      expect(sawPerfectLanding).toBe(true);
      expect(racer.airTrickCount).toBeGreaterThanOrEqual(1);
    }

    // Lap timing test: advance straight past start line, checkpoints and finish seam
    const [lapper] = createStartGrid(meta, ['p2'], 2);
    let maxCp = 0;
    for (const trig of meta.triggers) {
      if (trig.type === 'CHECKPOINT') maxCp = Math.max(maxCp, trig.order ?? 0);
    }
    lapper.s = meta.totalLength - 0.1;
    lapper.v = 16;
    stepRacer(lapper, baseInput, meta, dt, 2, { elapsedMs: 500 });
    expect(lapper.lap).toBe(1);
    expect(lapper.currentLapStartMs).toBe(500);
    lapper.nextCheckpointOrder = maxCp + 1;
    lapper.s = meta.totalLength - 0.1;
    stepRacer(lapper, baseInput, meta, dt, 2, { elapsedMs: 62500 });
    expect(lapper.lap).toBe(2);
    expect(lapper.lastLapMs).toBe(62000);
    expect(lapper.bestLapMs).toBe(62000);
  });
});
