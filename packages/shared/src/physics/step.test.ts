import { describe, expect, it } from 'vitest';

import {
  AI_DIFFICULTIES,
  AI_DIFFICULTY_LABELS,
  DEFAULT_AI_DIFFICULTY,
  DEFAULT_ROOM_CONFIG,
  ITEM_IDS,
  TEAM_COLORS,
  isAiDifficulty,
  type PlayerInput,
  type RoomConfig,
} from '../protocol/messages.js';
import { getTrackMeta } from '../assets/index.js';
import { computeRampSurfaceH, sampleTrack, wrapArcLength, type TrackMeta, type TrackSample } from '../track/spline.js';
import * as C from './constants.js';
import {
  computeProgress,
  createStartGrid,
  rankRacers,
  resolveRacerCollisions,
  stepRacer,
  type RacerState,
} from './step.js';

const meta = getTrackMeta('graybox_oval');
const DT = 1 / 30;

const input = (patch: Partial<PlayerInput> = {}): PlayerInput => ({
  seq: 1,
  steer: 0,
  throttle: 1,
  brake: 0,
  boost: 0,
  itemUseSeq: 0,
  ...patch,
});

/** Synthetic flat straight track for isolated kinematics tests. */
function makeFlatMeta(overrides: Partial<TrackSample> = {}, triggers: TrackMeta['triggers'] = []): TrackMeta {
  const base: TrackSample = {
    s: 0,
    pos: [0, 0, 0],
    tangent: [0, 0, 1],
    right: [-1, 0, 0],
    up: [0, 1, 0],
    roadWidth: 12,
    shoulderWidth: 2.5,
    slope: 0,
    bank: 0,
    curvature: 0,
    ...overrides,
  };
  const samples: TrackSample[] = [0, 100, 200, 300].map((s) => ({
    ...base,
    s,
    pos: [base.pos[0], base.pos[1], base.pos[2] + s] as [number, number, number],
  }));
  return {
    ...meta,
    id: 'flat_test',
    totalLength: 400,
    sampleCount: 4,
    sampleStep: 100,
    defaultLaps: 2,
    samples,
    triggers,
    instances: {},
  };
}

describe('protocol messages & constants', () => {
  it('exports DEFAULT_ROOM_CONFIG with fillToRacers 8', () => {
    const cfg: RoomConfig = DEFAULT_ROOM_CONFIG;
    expect(cfg).toEqual({
      trackId: 'sunny_seaside',
      laps: 2,
      itemsEnabled: true,
      fillToRacers: 8,
      rubberBand: true,
      aiDifficulty: 'medium',
      vehicleStatsEnabled: true,
      mode: 'single',
      gpTracks: ['sunny_seaside', 'neon_city', 'forest_trail', 'snow_village'],
      layoutVariant: 'normal',
      mutators: [],
    });
  });

  it('exposes three AI difficulty levels with labels and a medium default', () => {
    expect(AI_DIFFICULTIES).toEqual(['easy', 'medium', 'hard']);
    expect(AI_DIFFICULTY_LABELS).toEqual({ easy: '简单', medium: '中等', hard: '困难' });
    expect(DEFAULT_AI_DIFFICULTY).toBe('medium');
    expect(DEFAULT_ROOM_CONFIG.aiDifficulty).toBe('medium');
    expect(isAiDifficulty('easy')).toBe(true);
    expect(isAiDifficulty('hard')).toBe(true);
    expect(isAiDifficulty('nightmare')).toBe(false);
    expect(isAiDifficulty(undefined)).toBe(false);
  });

  it('exports a TEAM_COLORS palette and the 10 ITEM_IDS', () => {
    expect(TEAM_COLORS.length).toBeGreaterThanOrEqual(8);
    expect(new Set(TEAM_COLORS).size).toBe(TEAM_COLORS.length);
    for (const color of TEAM_COLORS) {
      expect(color).toMatch(/^#[0-9A-Fa-f]{6}$/);
    }
    expect(ITEM_IDS).toEqual([
      'energy_drink',
      'banana_peel',
      'traffic_cone',
      'crosswind_gust',
      'aero_shield',
      'slipstream_magnet',
      'peloton_bell',
      'decoy_box',
      'triple_drink',
      'mud_slick',
      'mega_bump',
      'item_swap',
      'spring_pad',
      'sugar_pulse',
      'magnet_confetti',
      'ghost_soda',
    ]);
  });
});

describe('physics constants (02 §2.4)', () => {
  it('keeps the 25 documented Phase 1 constants verbatim', () => {
    const phase2 = [
      'AERO_SHIELD_DURATION_SEC',
      'BANANA_LIFETIME_SEC',
      'BANANA_SPEED_MULT',
      'BANANA_SPIN_SEC',
      'CONE_ROLL_SPEED',
      'CONE_SLOW_DURATION_SEC',
      'CONE_SPEED_MULT',
      'CONE_TRAVEL_DISTANCE',
      'CORNER_CHARGE_ENERGY_PER_SEC',
      'CORNER_CHARGE_INNER_MIN',
      'CORNER_CHARGE_MIN_CURVATURE',
      'CORNER_CHARGE_MIN_SPEED_FRAC',
      'CROSSWIND_GUST_DURATION_SEC',
      'CROSSWIND_GUST_FORCE',
      'CROSSWIND_GUST_RANGE_M',
      'DRAFT_ENERGY_PER_SEC',
      'DRAFT_MAX_DISTANCE',
      'DRAFT_MAX_LATERAL',
      'DRAFT_MIN_DISTANCE',
      'DRAFT_SPEED_MULT',
      'ENERGY_DRINK_SUPER_SPRINT_SEC',
      'ITEM_BOX_PICKUP_DD',
      'ITEM_BOX_PICKUP_DS',
      'ITEM_BOX_RESPAWN_MS',
      'ITEM_ROLL_DURATION_MS',
      'LANDING_ENERGY',
      'MAGNET_DURATION_SEC',
      'MAGNET_RANGE_M',
      'MAGNET_SPEED_MULT',
      'PERFECT_LANDING_ENERGY',
      'RUBBER_BAND_LEAD_MAX',
      'RUBBER_BAND_LEAD_START_M',
      'RUBBER_BAND_TRAIL_MAX',
      'RUBBER_BAND_TRAIL_START_M',
    ];
    const phase1 = [
        'ACCEL_RATE',
        'BASE_MAX_SPEED',
        'BOOST_DRAIN_PER_SEC',
        'BOOST_MIN_ENERGY',
        'BOOST_PAD_DURATION',
        'BOOST_SPEED_MULT',
        'BOOST_START_BURST_SEC',
        'BOOST_START_STALL_SEC',
        'BOOST_START_WINDOW_MS',
        'BRAKE_DECEL',
        'COAST_DECEL',
        'COLLISION_DD',
        'COLLISION_DH',
        'COLLISION_DS',
        'COLLISION_PUSH_VD',
        'DISCONNECT_TIMEOUT_SEC',
        'FINISH_GRACE_SEC',
        'GRAVITY',
        'OFFROAD_DECEL',
        'OFFROAD_SPEED_MULT',
        'SLOPE_ACCEL_FACTOR',
        'SLOPE_MAX_SPEED_DELTA',
        'STEER_MAX_LAT_SPEED',
        'STEER_RESPONSE',
        'TICK_RATE',
      ].sort();
    for (const key of [...phase1, ...phase2]) {
      expect(Object.keys(C)).toContain(key);
    }
    expect(C.TICK_RATE).toBe(30);
    expect(C.BASE_MAX_SPEED).toBe(16.0);
    expect(C.ACCEL_RATE).toBe(8.5);
    expect(C.COAST_DECEL).toBe(3.2);
    expect(C.BRAKE_DECEL).toBe(14.0);
    expect(C.OFFROAD_SPEED_MULT).toBe(0.68);
    expect(C.OFFROAD_DECEL).toBe(10.0);
    expect(C.SLOPE_ACCEL_FACTOR).toBe(9.0);
    expect(C.SLOPE_MAX_SPEED_DELTA).toBe(0.25);
    expect(C.STEER_MAX_LAT_SPEED).toBe(6.5);
    expect(C.STEER_RESPONSE).toBe(10.0);
    expect(C.GRAVITY).toBe(22.0);
    expect(C.BOOST_SPEED_MULT).toBe(1.38);
    expect(C.BOOST_MIN_ENERGY).toBe(30);
    expect(C.BOOST_DRAIN_PER_SEC).toBe(28);
    expect(C.BOOST_PAD_DURATION).toBe(1.2);
    expect(C.BOOST_START_WINDOW_MS).toBe(1000);
    expect(C.BOOST_START_BURST_SEC).toBe(1.5);
    expect(C.BOOST_START_STALL_SEC).toBe(0.5);
    expect(C.COLLISION_DS).toBe(1.9);
    expect(C.COLLISION_DD).toBe(0.75);
    expect(C.COLLISION_DH).toBe(1.2);
    expect(C.COLLISION_PUSH_VD).toBe(4.5);
    expect(C.FINISH_GRACE_SEC).toBe(15.0);
    expect(C.DISCONNECT_TIMEOUT_SEC).toBe(10.0);

    // Phase 2 constants are locked to the documented values.
    expect(C.DRAFT_MIN_DISTANCE).toBe(2);
    expect(C.DRAFT_MAX_DISTANCE).toBe(14);
    expect(C.DRAFT_MAX_LATERAL).toBe(1.4);
    expect(C.DRAFT_SPEED_MULT).toBe(1.15);
    expect(C.DRAFT_ENERGY_PER_SEC).toBe(18);
    expect(C.CORNER_CHARGE_MIN_CURVATURE).toBe(0.004);
    expect(C.CORNER_CHARGE_MIN_SPEED_FRAC).toBe(0.75);
    expect(C.CORNER_CHARGE_INNER_MIN).toBe(1.5);
    expect(C.CORNER_CHARGE_ENERGY_PER_SEC).toBe(10);
    expect(C.LANDING_ENERGY).toBe(25);
    expect(C.PERFECT_LANDING_ENERGY).toBe(15);
    expect(C.RUBBER_BAND_TRAIL_START_M).toBe(80);
    expect(C.RUBBER_BAND_TRAIL_MAX).toBe(1.06);
    expect(C.RUBBER_BAND_LEAD_START_M).toBe(100);
    expect(C.RUBBER_BAND_LEAD_MAX).toBe(0.97);
    expect(C.ITEM_ROLL_DURATION_MS).toBe(1200);
    expect(C.ITEM_BOX_RESPAWN_MS).toBe(4000);
    expect(C.ITEM_BOX_PICKUP_DS).toBe(1.2);
    expect(C.ITEM_BOX_PICKUP_DD).toBe(1.6);
    expect(C.ENERGY_DRINK_SUPER_SPRINT_SEC).toBe(2.5);
    expect(C.BANANA_LIFETIME_SEC).toBe(25);
    expect(C.BANANA_SPIN_SEC).toBe(1.2);
    expect(C.BANANA_SPEED_MULT).toBe(0.4);
    expect(C.CONE_TRAVEL_DISTANCE).toBe(18);
    expect(C.CONE_ROLL_SPEED).toBe(18);
    expect(C.CONE_SLOW_DURATION_SEC).toBe(1.0);
    expect(C.CONE_SPEED_MULT).toBe(0.5);
    expect(C.CROSSWIND_GUST_RANGE_M).toBe(20);
    expect(C.CROSSWIND_GUST_DURATION_SEC).toBe(2.0);
    expect(C.CROSSWIND_GUST_FORCE).toBe(18.0);
    expect(C.AERO_SHIELD_DURATION_SEC).toBe(6.0);
    expect(C.MAGNET_DURATION_SEC).toBe(3.5);
    expect(C.MAGNET_RANGE_M).toBe(120);
    expect(C.MAGNET_SPEED_MULT).toBe(1.18);
  });
});

describe('createStartGrid', () => {
  it('lays out a 4x2 staggered grid behind s = 0 with lap = 0', () => {
    const ids = ['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7', 'p8'];
    const racers = createStartGrid(meta, ids, 2);
    expect(racers.map((r) => r.id)).toEqual(ids);
    const offsets = [2.5, 2.5, 5.5, 5.5, 8.5, 8.5, 11.5, 11.5];
    racers.forEach((r, i) => {
      expect(r.lap).toBe(0);
      expect(r.nextCheckpointOrder).toBe(1);
      expect(r.finished).toBe(false);
      expect(r.v).toBe(0);
      expect(r.h).toBe(0);
      expect(r.heldItem).toBeNull();
      expect(r.s).toBeCloseTo(meta.totalLength - offsets[i], 2);
      expect(r.s).toBeCloseTo(wrapArcLength(r.s, meta.totalLength), 6);
      const half = sampleTrack(meta, r.s).roadWidth / 2;
      const expectedD = (i % 2 === 0 ? -1 : 1) * 0.55 * half;
      expect(r.d).toBeCloseTo(expectedD, 4);
    });
    // two columns opposite, rows 3 m apart
    expect(racers[0].d).toBeCloseTo(-racers[1].d, 5);
    expect(racers[0].s - racers[2].s).toBeCloseTo(3.0, 2);
    expect(racers[0].d).toBeLessThan(0);
    expect(racers[1].d).toBeGreaterThan(0);
  });
});

describe('stepRacer core kinematics', () => {
  it('accelerates at ACCEL_RATE with throttle and caps at BASE_MAX_SPEED on flat ground', () => {
    const flat = makeFlatMeta();
    const racer = createStartGrid(flat, ['r1'], 2)[0];
    racer.s = 50;
    racer.v = 0;
    stepRacer(racer, input({ throttle: 1 }), flat, DT, 2);
    expect(racer.v).toBeCloseTo(C.ACCEL_RATE * DT, 6);
    expect(racer.s).toBeCloseTo(50 + racer.v * DT, 6);
    for (let i = 0; i < 400; i++) stepRacer(racer, input({ throttle: 1 }), flat, DT, 2);
    expect(racer.v).toBeCloseTo(C.BASE_MAX_SPEED, 3);
    expect(racer.maxSpeedSeen).toBeGreaterThanOrEqual(C.BASE_MAX_SPEED - 0.01);
  });

  it('brakes at BRAKE_DECEL and clamps at zero', () => {
    const flat = makeFlatMeta();
    const racer = createStartGrid(flat, ['r1'], 2)[0];
    racer.s = 50;
    racer.v = 16;
    stepRacer(racer, input({ throttle: 0, brake: 1 }), flat, DT, 2);
    expect(racer.v).toBeCloseTo(16 - C.BRAKE_DECEL * DT, 5);
    racer.v = 0.1;
    stepRacer(racer, input({ throttle: 0, brake: 1 }), flat, DT, 2);
    expect(racer.v).toBe(0);
  });

  it('coasts down at COAST_DECEL when above target speed', () => {
    const flat = makeFlatMeta();
    const racer = createStartGrid(flat, ['r1'], 2)[0];
    racer.s = 50;
    racer.v = 25; // above the max target speed
    stepRacer(racer, input({ throttle: 0, brake: 0 }), flat, DT, 2);
    expect(racer.v).toBeCloseTo(25 - C.COAST_DECEL * DT, 5);
  });

  it('applies off-road speed penalty beyond roadWidth/2 and accumulates offroadTimeTotal', () => {
    const flat = makeFlatMeta();
    const racer = createStartGrid(flat, ['r1'], 2)[0];
    racer.s = 50;
    racer.d = 7; // roadWidth/2 = 6
    racer.v = 0;
    for (let i = 0; i < 400; i++) stepRacer(racer, input({ throttle: 1 }), flat, DT, 2);
    expect(racer.v).toBeCloseTo(C.BASE_MAX_SPEED * C.OFFROAD_SPEED_MULT, 2);
    expect(racer.offroadTimeTotal).toBeGreaterThan(10);
  });

  it('boost requires BOOST_MIN_ENERGY, drains energy and bypasses off-road penalty', () => {
    const flat = makeFlatMeta();
    const low = createStartGrid(flat, ['low'], 2)[0];
    low.s = 50;
    low.boostEnergy = C.BOOST_MIN_ENERGY - 1;
    stepRacer(low, input({ boost: 1 }), flat, DT, 2);
    expect(low.boosting).toBe(false);

    const racer = createStartGrid(flat, ['r1'], 2)[0];
    racer.s = 50;
    racer.d = 7;
    racer.boostEnergy = 100;
    racer.v = 0;
    for (let i = 0; i < 90; i++) stepRacer(racer, input({ throttle: 1, boost: 1 }), flat, DT, 2);
    expect(racer.boosting).toBe(true);
    expect(racer.v).toBeCloseTo(C.BASE_MAX_SPEED * C.BOOST_SPEED_MULT, 2);
    expect(racer.boostEnergy).toBeCloseTo(100 - C.BOOST_DRAIN_PER_SEC * DT * 90, 1);
    expect(racer.posture).toBe('sprint');
  });

  it('curvature inner-line advantage: ds = (v*dt) / clamp(1 - kappa*d, 0.75, 1.25)', () => {
    const flat = makeFlatMeta({ curvature: 0.02 });
    const make = (d: number) => {
      const r = createStartGrid(flat, ['r'], 2)[0];
      r.s = 200;
      r.d = d;
      r.v = 16;
      return r;
    };
    const go = (d: number) => {
      const r = make(d);
      stepRacer(r, input({ throttle: 1 }), flat, DT, 2);
      return r.s - 200;
    };
    const inner = go(2); // right turn kappa>0, d>0 -> shorter path factor
    const center = go(0);
    const outer = go(-2);
    expect(inner).toBeCloseTo(16 * DT / (1 - 0.02 * 2), 5);
    expect(center).toBeCloseTo(16 * DT, 5);
    expect(outer).toBeCloseTo(16 * DT / (1 + 0.02 * 2), 5);
    expect(inner).toBeGreaterThan(center);
    expect(center).toBeGreaterThan(outer);

    // clamp at [0.75, 1.25]
    const tight = makeFlatMeta({ curvature: 1 });
    const rInner = createStartGrid(tight, ['r'], 2)[0];
    rInner.s = 100;
    rInner.d = 2;
    rInner.v = 16;
    stepRacer(rInner, input({ throttle: 1 }), tight, DT, 2);
    expect(rInner.s - 100).toBeCloseTo(16 * DT / 0.75, 5);

    const rOuter = createStartGrid(tight, ['r'], 2)[0];
    rOuter.s = 100;
    rOuter.d = -2;
    rOuter.v = 16;
    stepRacer(rOuter, input({ throttle: 1 }), tight, DT, 2);
    expect(rOuter.s - 100).toBeCloseTo(16 * DT / 1.25, 5);
  });

  it('steers lateral velocity toward STEER_MAX_LAT_SPEED and clamps at the hard wall', () => {
    const flat = makeFlatMeta();
    const racer = createStartGrid(flat, ['r1'], 2)[0];
    racer.s = 50;
    racer.d = 0;
    racer.v = 16;
    stepRacer(racer, input({ steer: 1 }), flat, DT, 2);
    expect(racer.steer).toBe(1);
    expect(racer.vd).toBeCloseTo(C.STEER_MAX_LAT_SPEED * Math.min(1, C.STEER_RESPONSE * DT), 5);
    expect(racer.d).toBeGreaterThan(0);
    expect(racer.d).toBeCloseTo(racer.vd * DT, 6);

    // wide track: lateral velocity converges to STEER_MAX_LAT_SPEED
    const wide = makeFlatMeta({ roadWidth: 400, shoulderWidth: 50 });
    const free = createStartGrid(wide, ['r2'], 2)[0];
    free.s = 50;
    free.d = 0;
    free.v = 16;
    for (let i = 0; i < 30; i++) stepRacer(free, input({ steer: 1 }), wide, DT, 2);
    expect(free.vd).toBeCloseTo(C.STEER_MAX_LAT_SPEED, 2);

    // normal track: pinned at the hard wall +/- (roadWidth/2 + shoulderWidth)
    for (let i = 0; i < 120; i++) stepRacer(racer, input({ steer: 1 }), flat, DT, 2);
    expect(racer.d).toBeCloseTo(6 + 2.5, 5);
    expect(racer.vd).toBeCloseTo(0, 6);
  });

  it('snaps lateral velocity faster on counter-steer and release than turn-in', () => {
    const wide = makeFlatMeta({ roadWidth: 400, shoulderWidth: 50 });
    const turnIn = createStartGrid(wide, ['t1'], 2)[0];
    turnIn.s = 50;
    turnIn.v = 16;
    turnIn.vd = 0;
    stepRacer(turnIn, input({ steer: 1 }), wide, DT, 2);

    const release = createStartGrid(wide, ['t2'], 2)[0];
    release.s = 50;
    release.v = 16;
    release.vd = C.STEER_MAX_LAT_SPEED;
    stepRacer(release, input({ steer: 0 }), wide, DT, 2);
    expect(C.STEER_MAX_LAT_SPEED - release.vd).toBeGreaterThan(turnIn.vd);

    const counter = createStartGrid(wide, ['t3'], 2)[0];
    counter.s = 50;
    counter.v = 16;
    counter.vd = C.STEER_MAX_LAT_SPEED;
    stepRacer(counter, input({ steer: -1 }), wide, DT, 2);
    expect(C.STEER_MAX_LAT_SPEED - counter.vd).toBeGreaterThan(2 * turnIn.vd);
  });
});

describe('stepRacer timers, special surfaces & zones', () => {
  it('decrements active timers each step and clamps at zero', () => {
    const flat = makeFlatMeta();
    const r = createStartGrid(flat, ['r'], 2)[0];
    r.s = 50;
    r.v = 16;
    r.shieldTimer = 0.5;
    r.boostPadTimer = 0.4;
    r.startBurstTimer = 0.3;
    r.stallTimer = 0.2;
    r.spinTimer = 0.1;
    stepRacer(r, input({ throttle: 2 as never }), flat, DT, 2);
    expect(r.shieldTimer).toBeCloseTo(0.5 - DT, 6);
    expect(r.boostPadTimer).toBeCloseTo(0.4 - DT, 6);
    expect(r.startBurstTimer).toBeCloseTo(0.3 - DT, 6);
    expect(r.stallTimer).toBeCloseTo(0.2 - DT, 6);
    expect(r.spinTimer).toBeCloseTo(0.1 - DT, 6);
    // tiny timers clamp at 0 after enough steps
    const tiny = createStartGrid(flat, ['t'], 2)[0];
    tiny.s = 50;
    tiny.shieldTimer = 0.01;
    for (let i = 0; i < 3; i++) stepRacer(tiny, input(), flat, DT, 2);
    expect(tiny.shieldTimer).toBe(0);
  });

  it('stallTimer locks throttle at zero speed until it expires', () => {
    const flat = makeFlatMeta();
    const r = createStartGrid(flat, ['r'], 2)[0];
    r.s = 50;
    r.d = 0;
    r.v = 0;
    r.stallTimer = 0.5;
    for (let i = 0; i < 6; i++) {
      stepRacer(r, input({ throttle: 1 }), flat, DT, 2);
      expect(r.v).toBe(0);
      expect(r.s).toBe(50);
    }
    for (let i = 0; i < 20; i++) stepRacer(r, input({ throttle: 1 }), flat, DT, 2);
    expect(r.v).toBeGreaterThan(1);
  });

  it('spinTimer locks steering, applies strong drag and sets posture spin', () => {
    const flat = makeFlatMeta();
    const r = createStartGrid(flat, ['r'], 2)[0];
    r.s = 50;
    r.d = 0;
    r.v = 16;
    r.spinTimer = 1.0;
    stepRacer(r, input({ steer: 1, throttle: 1 }), flat, DT, 2);
    expect(r.posture).toBe('spin');
    expect(r.vd).toBeCloseTo(0, 6);
    expect(r.d).toBeCloseTo(0, 6);
    expect(r.v).toBeCloseTo(16 - C.BRAKE_DECEL * DT, 5);
  });

  it('startBurstTimer bypasses off-road penalty and raises target speed', () => {
    const flat = makeFlatMeta();
    const make = () => {
      const r = createStartGrid(flat, ['r'], 2)[0];
      r.s = 50;
      r.d = 7; // off-road
      r.v = 16;
      r.boostEnergy = 0;
      return r;
    };
    const normal = make();
    stepRacer(normal, input({ throttle: 0 }), flat, DT, 2);
    expect(normal.v).toBeCloseTo(16 - (C.COAST_DECEL + C.OFFROAD_DECEL) * DT, 5);

    const burst = make();
    burst.startBurstTimer = 1;
    stepRacer(burst, input({ throttle: 0 }), flat, DT, 2);
    expect(burst.v).toBeCloseTo(16 - C.COAST_DECEL * DT, 5);
    expect(burst.v).toBeGreaterThan(normal.v);
  });

  it('boostPadTimer bypasses off-road penalty', () => {
    const flat = makeFlatMeta();
    const r = createStartGrid(flat, ['r'], 2)[0];
    r.s = 50;
    r.d = 7;
    r.v = 16;
    r.boostPadTimer = 1;
    stepRacer(r, input({ throttle: 0 }), flat, DT, 2);
    expect(r.v).toBeCloseTo(16 - C.COAST_DECEL * DT, 5);
  });

  it('CROSSWIND_ZONE applies lateral force, respects width, and is blocked by shield', () => {
    const realMeta = getTrackMeta('graybox_oval');
    const zone = realMeta.triggers.find((t) => t.type === 'CROSSWIND_ZONE')!;
    const r = createStartGrid(realMeta, ['r'], 2)[0];
    r.s = zone.s;
    r.d = 0;
    r.v = 16;
    r.vd = 0;
    r.boostEnergy = 0;
    stepRacer(r, input({ steer: 0, throttle: 1 }), realMeta, DT, 2);
    expect(r.vd).toBeCloseTo(zone.force! * DT, 4);
    expect(r.d).toBeGreaterThan(0);

    const shielded = createStartGrid(realMeta, ['s'], 2)[0];
    shielded.s = zone.s;
    shielded.d = 0;
    shielded.v = 16;
    shielded.vd = 0;
    shielded.shieldTimer = 1;
    stepRacer(shielded, input({ steer: 0, throttle: 1 }), realMeta, DT, 2);
    expect(shielded.vd).toBeCloseTo(0, 6);
    expect(shielded.d).toBeCloseTo(0, 6);
    expect(shielded.shieldTimer).toBeCloseTo(1 - DT, 6);

    const flat = makeFlatMeta({}, [
      { type: 'CROSSWIND_ZONE', s: 200, d: 0, length: 20, force: 3, width: 4 },
    ]);
    const outside = createStartGrid(flat, ['o'], 2)[0];
    outside.s = 200;
    outside.d = 3; // width/2 = 2 -> outside
    outside.v = 16;
    stepRacer(outside, input({ steer: 0, throttle: 1 }), flat, DT, 2);
    expect(outside.vd).toBeCloseTo(0, 6);

    const left = makeFlatMeta({}, [
      { type: 'CROSSWIND_ZONE', s: 200, d: 0, length: 20, force: -3, width: 10 },
    ]);
    const pushedLeft = createStartGrid(left, ['l'], 2)[0];
    pushedLeft.s = 200;
    pushedLeft.d = 0;
    pushedLeft.v = 16;
    stepRacer(pushedLeft, input({ steer: 0, throttle: 1 }), left, DT, 2);
    expect(pushedLeft.vd).toBeCloseTo(-3 * DT, 4);
  });

  it('optional rubberBand multiplier scales target speed', () => {
    const flat = makeFlatMeta();
    const fast = createStartGrid(flat, ['fast'], 2)[0];
    fast.s = 50;
    fast.d = 0;
    fast.v = 0;
    for (let i = 0; i < 300; i++) stepRacer(fast, input({ throttle: 1 }), flat, DT, 2, { rubberBand: 1.06 });
    expect(fast.v).toBeCloseTo(C.BASE_MAX_SPEED * 1.06, 2);

    const slow = createStartGrid(flat, ['slow'], 2)[0];
    slow.s = 50;
    slow.d = 0;
    slow.v = 0;
    for (let i = 0; i < 300; i++) stepRacer(slow, input({ throttle: 1 }), flat, DT, 2, { rubberBand: 0.97 });
    expect(slow.v).toBeCloseTo(C.BASE_MAX_SPEED * 0.97, 2);
  });

  it('tracks monotonic lastProcessedSeq and lastItemUseSeq', () => {
    const flat = makeFlatMeta();
    const r = createStartGrid(flat, ['r'], 2)[0];
    r.s = 50;
    r.v = 16;
    stepRacer(r, input({ seq: 7, itemUseSeq: 3 }), flat, DT, 2);
    expect(r.lastProcessedSeq).toBe(7);
    expect(r.lastItemUseSeq).toBe(3);
    stepRacer(r, input({ seq: 5, itemUseSeq: 2 }), flat, DT, 2);
    expect(r.lastProcessedSeq).toBe(7);
    expect(r.lastItemUseSeq).toBe(3);
    stepRacer(r, input({ seq: 9, itemUseSeq: 4 }), flat, DT, 2);
    expect(r.lastProcessedSeq).toBe(9);
    expect(r.lastItemUseSeq).toBe(4);
  });

  it('tuck posture on centred downhill riding, sit otherwise', () => {
    const downhill = makeFlatMeta({ slope: -0.04 });
    const tuck = createStartGrid(downhill, ['t'], 2)[0];
    tuck.s = 50;
    tuck.d = 0;
    tuck.v = 12;
    stepRacer(tuck, input({ throttle: 1, steer: 0 }), downhill, DT, 2);
    expect(tuck.posture).toBe('tuck');

    const steering = createStartGrid(downhill, ['s'], 2)[0];
    steering.s = 50;
    steering.d = 0;
    steering.v = 12;
    stepRacer(steering, input({ throttle: 1, steer: 0.5 }), downhill, DT, 2);
    expect(steering.posture).toBe('sit');

    const flat = makeFlatMeta();
    const level = createStartGrid(flat, ['l'], 2)[0];
    level.s = 50;
    level.v = 12;
    stepRacer(level, input({ throttle: 1, steer: 0 }), flat, DT, 2);
    expect(level.posture).toBe('sit');
  });

  it('BOOST_PAD kicks speed once on entering, starts the boost window and checks lateral width', () => {
    const realMeta = getTrackMeta('graybox_oval');
    const pad = realMeta.triggers.find((t) => t.type === 'BOOST_PAD')!;
    // enter from just before the pad zone
    const r = createStartGrid(realMeta, ['r'], 2)[0];
    r.s = pad.s - (pad.length ?? 6) / 2 - 0.4;
    r.d = pad.d;
    r.v = 5;
    r.boostEnergy = 0;
    let kicked = false;
    for (let i = 0; i < 12; i++) {
      stepRacer(r, input({ throttle: 1 }), realMeta, DT, 2);
      if (r.boostPadTimer > 0) {
        kicked = true;
        expect(r.v).toBeGreaterThanOrEqual(C.BASE_MAX_SPEED * (pad.power ?? 1.4) - 0.01);
        break;
      }
    }
    expect(kicked).toBe(true);

    // wrong lateral lane -> no kick
    const miss = createStartGrid(realMeta, ['m'], 2)[0];
    miss.s = pad.s - (pad.length ?? 6) / 2 - 0.4;
    miss.d = pad.d + (pad.width ?? 2.5) / 2 + 2.0;
    miss.v = 5;
    miss.boostEnergy = 0;
    for (let i = 0; i < 12; i++) stepRacer(miss, input({ throttle: 1 }), realMeta, DT, 2);
    expect(miss.boostPadTimer).toBe(0);
    expect(miss.v).toBeLessThan(C.BASE_MAX_SPEED * (pad.power ?? 1.4) - 1);
  });
});

describe('stepRacer jump ramp & airborne physics', () => {
  const ramp = meta.triggers.find((t) => t.type === 'JUMP_RAMP')!;

  const startBeforeRamp = (m: TrackMeta = meta) => {
    const r = createStartGrid(m, ['jumper'], 2)[0];
    const rampTrigger = m.triggers.find((t) => t.type === 'JUMP_RAMP')!;
    r.s = rampTrigger.s - (rampTrigger.length ?? 5) / 2 - 0.2;
    r.d = rampTrigger.d;
    r.v = 16;
    r.boostEnergy = 0;
    return r;
  };

  it('rides the ramp surface without clipping, launches with launchVy and lands (+25 energy)', () => {
    const r = startBeforeRamp();
    let enteredRamp = false;
    let sawElevated = false;
    let launched = false;
    let recordedLaunchVy = false;
    let maxH = 0;
    let landed = false;
    for (let i = 0; i < 80; i++) {
      stepRacer(r, input({ throttle: 1 }), meta, DT, 2);
      if (r.onRamp && !r.airborne) {
        enteredRamp = true;
        const expected = computeRampSurfaceH(meta, r.s, r.d);
        expect(r.h).toBeCloseTo(expected, 5);
        if (expected > 0.05) {
          sawElevated = true;
          expect(r.h).toBeGreaterThan(0);
        }
      }
      if (r.airborne) {
        launched = true;
        expect(r.posture).toBe('air');
        if (!recordedLaunchVy) {
          recordedLaunchVy = true;
          expect(r.vy).toBeCloseTo(ramp.launchVy ?? 7.5, 4);
        }
        maxH = Math.max(maxH, r.h);
      } else if (launched) {
        landed = true;
        break;
      }
    }
    expect(enteredRamp).toBe(true);
    expect(sawElevated).toBe(true);
    expect(launched).toBe(true);
    expect(landed).toBe(true);
    expect(maxH).toBeGreaterThanOrEqual((ramp.height ?? 1) - 0.05);
    expect(r.h).toBe(0);
    expect(r.airborne).toBe(false);
    expect(r.airTimeTotal).toBeGreaterThan(0.2);
    expect(r.boostEnergy).toBe(25);
  });

  it('follows parabolic gravity while airborne (vy decreases by GRAVITY*dt)', () => {
    const r = startBeforeRamp();
    let prevVy: number | null = null;
    let compared = false;
    for (let i = 0; i < 80; i++) {
      stepRacer(r, input({ throttle: 1 }), meta, DT, 2);
      if (r.airborne) {
        if (prevVy !== null && !compared) {
          expect(r.vy).toBeCloseTo(prevVy - C.GRAVITY * DT, 5);
          compared = true;
        }
        prevVy = r.vy;
      } else if (compared) {
        break;
      }
    }
    expect(compared).toBe(true);
  });

  it('awards perfect-landing bonus (+15) once when boost is held in air, plus landing (+25)', () => {
    const r = startBeforeRamp();
    let sawAir = false;
    let maxEnergyInAir = 0;
    let landed = false;
    for (let i = 0; i < 100; i++) {
      stepRacer(r, input({ throttle: 1, boost: 1 }), meta, DT, 2);
      if (r.airborne) {
        sawAir = true;
        if (r.h > 0.3) maxEnergyInAir = Math.max(maxEnergyInAir, r.boostEnergy);
      } else if (sawAir) {
        landed = true;
        break;
      }
    }
    expect(sawAir).toBe(true);
    expect(landed).toBe(true);
    expect(maxEnergyInAir).toBe(0);
    expect(r.boostEnergy).toBe(40);
  });

  it('does not grant the air trick bonus when air height never exceeds 0.3m', () => {
    const lowRamp = makeFlatMeta({}, [
      { type: 'JUMP_RAMP', s: 200, d: 0, length: 5, width: 3, height: 0.2, launchVy: 1.0 },
    ]);
    const r = startBeforeRamp(lowRamp);
    let sawAir = false;
    for (let i = 0; i < 120; i++) {
      stepRacer(r, input({ throttle: 1, boost: 1 }), lowRamp, DT, 2);
      if (r.airborne) {
        sawAir = true;
        expect(r.h).toBeLessThan(0.3);
      } else if (sawAir) {
        break;
      }
    }
    expect(sawAir).toBe(true);
    expect(r.boostEnergy).toBe(25);
  });
});

describe('stepRacer checkpoints, laps, anti-cheat & finish', () => {
  const makeCpMeta = () =>
    makeFlatMeta({}, [
      { type: 'CHECKPOINT', s: 100, d: 0, order: 1, width: 12 },
      { type: 'CHECKPOINT', s: 200, d: 0, order: 2, width: 12 },
      { type: 'CHECKPOINT', s: 300, d: 0, order: 3, width: 12 },
    ]);

  /** Place the racer just before arc position `targetS` and drive across it. */
  const cross = (r: ReturnType<typeof createStartGrid>[number], m: TrackMeta, targetS: number, totalLaps = 2, opts = {}) => {
    r.s = wrapArcLength(targetS - 0.3, m.totalLength);
    r.v = 16;
    stepRacer(r, input({ throttle: 1 }), m, DT, totalLaps, opts);
  };

  it('first forward crossing from the start grid (lap 0 -> 1) needs no checkpoints', () => {
    const m = makeCpMeta();
    const r = createStartGrid(m, ['r'], 2)[0];
    r.v = 16;
    expect(r.lap).toBe(0);
    for (let i = 0; i < 10 && r.lap === 0; i++) stepRacer(r, input({ throttle: 1 }), m, DT, 2);
    expect(r.lap).toBe(1);
    expect(r.nextCheckpointOrder).toBe(1);
    expect(r.finished).toBe(false);
    expect(r.finishTimeMs).toBeUndefined();
  });

  it('advances nextCheckpointOrder only on ordered checkpoint crossings', () => {
    const m = makeCpMeta();
    const r = createStartGrid(m, ['r'], 2)[0];
    r.lap = 1;
    r.nextCheckpointOrder = 1;
    cross(r, m, 100);
    expect(r.nextCheckpointOrder).toBe(2);
    cross(r, m, 200);
    expect(r.nextCheckpointOrder).toBe(3);
    cross(r, m, 300);
    expect(r.nextCheckpointOrder).toBe(4);
    expect(r.lap).toBe(1);

    // out-of-order checkpoint (crossing #2 while expecting #1) is ignored
    const wrong = createStartGrid(m, ['w'], 2)[0];
    wrong.lap = 1;
    wrong.nextCheckpointOrder = 1;
    cross(wrong, m, 200);
    expect(wrong.nextCheckpointOrder).toBe(1);
  });

  it('anti-cheat: crossing the start line without all checkpoints does not increment lap', () => {
    const m = makeCpMeta();
    const r = createStartGrid(m, ['r'], 2)[0];
    r.lap = 1;
    r.nextCheckpointOrder = 2;
    cross(r, m, 400); // s=0 seam
    expect(r.lap).toBe(1);
    expect(r.nextCheckpointOrder).toBe(2);
    expect(r.finished).toBe(false);
  });

  it('completes laps in order and marks finished at lap >= totalLaps + 1 with finishTimeMs', () => {
    const m = makeCpMeta();
    const r = createStartGrid(m, ['r'], 2)[0];
    r.lap = 1;
    r.nextCheckpointOrder = 1;

    for (const cp of [100, 200, 300]) cross(r, m, cp);
    expect(r.nextCheckpointOrder).toBe(4);
    cross(r, m, 400, 2, { elapsedMs: 12345 });
    expect(r.lap).toBe(2);
    expect(r.nextCheckpointOrder).toBe(1);
    expect(r.finished).toBe(false);

    for (const cp of [100, 200, 300]) cross(r, m, cp);
    cross(r, m, 400, 2, { elapsedMs: 23456 });
    expect(r.lap).toBe(3);
    expect(r.finished).toBe(true);
    expect(r.finishTimeMs).toBe(23456);
    expect(r.posture).toBe('celebrate');

    // finishing is latched: later crossings do not overwrite the finish time
    cross(r, m, 400, 2, { elapsedMs: 99999 });
    expect(r.finishTimeMs).toBe(23456);
    expect(r.lap).toBe(3);
  });

  it('supports totalLaps = 1 (finish at lap 2)', () => {
    const m = makeCpMeta();
    const r = createStartGrid(m, ['r'], 1)[0];
    r.v = 16;
    for (let i = 0; i < 10 && r.lap === 0; i++) stepRacer(r, input({ throttle: 1 }), m, DT, 1);
    expect(r.lap).toBe(1);
    for (const cp of [100, 200, 300]) cross(r, m, cp, 1);
    cross(r, m, 400, 1, { elapsedMs: 5000 });
    expect(r.lap).toBe(2);
    expect(r.finished).toBe(true);
    expect(r.finishTimeMs).toBe(5000);
  });

  it('finished racers keep posture celebrate', () => {
    const flat = makeFlatMeta();
    const r = createStartGrid(flat, ['r'], 2)[0];
    r.s = 50;
    r.v = 10;
    r.finished = true;
    r.finishTimeMs = 100;
    stepRacer(r, input({ throttle: 1 }), flat, DT, 2);
    expect(r.posture).toBe('celebrate');
  });
});

describe('resolveRacerCollisions', () => {
  it('pushes overlapping racers apart with gentle opposite lateral velocities', () => {
    const flat = makeFlatMeta();
    const a = createStartGrid(flat, ['a'], 2)[0];
    const b = createStartGrid(flat, ['b'], 2)[0];
    a.s = 100; a.d = 0; a.vd = 0; a.h = 0;
    b.s = 100.5; b.d = 0; b.vd = 0; b.h = 0;
    resolveRacerCollisions([a, b], flat);
    expect(a.vd).toBeCloseTo(-C.COLLISION_PUSH_VD, 5);
    expect(b.vd).toBeCloseTo(C.COLLISION_PUSH_VD, 5);

    const c = createStartGrid(flat, ['c'], 2)[0];
    const d = createStartGrid(flat, ['d'], 2)[0];
    c.s = 100; c.d = 0; c.vd = 0;
    d.s = 100.2; d.d = 0.5; d.vd = 0;
    resolveRacerCollisions([c, d], flat);
    expect(c.vd).toBeLessThan(0);
    expect(d.vd).toBeGreaterThan(0);
    expect(Math.abs(c.vd)).toBeLessThan(C.COLLISION_PUSH_VD);
    expect(Math.abs(d.vd)).toBeLessThan(C.COLLISION_PUSH_VD);
  });

  it('does not push when outside collision thresholds (ds/dd/dh)', () => {
    const flat = makeFlatMeta();
    const farS = createStartGrid(flat, ['a', 'b'], 2);
    farS[0].s = 100; farS[0].d = 0; farS[0].vd = 0;
    farS[1].s = 100 + C.COLLISION_DS + 0.1; farS[1].d = 0; farS[1].vd = 0;
    resolveRacerCollisions(farS, flat);
    expect(farS[0].vd).toBe(0);
    expect(farS[1].vd).toBe(0);

    const farD = createStartGrid(flat, ['a', 'b'], 2);
    farD[0].s = 100; farD[0].d = 0; farD[0].vd = 0;
    farD[1].s = 100.2; farD[1].d = C.COLLISION_DD + 0.05; farD[1].vd = 0;
    resolveRacerCollisions(farD, flat);
    expect(farD[0].vd).toBe(0);
    expect(farD[1].vd).toBe(0);

    const farH = createStartGrid(flat, ['a', 'b'], 2);
    farH[0].s = 100; farH[0].d = 0; farH[0].h = 0; farH[0].vd = 0;
    farH[1].s = 100.2; farH[1].d = 0; farH[1].h = C.COLLISION_DH + 0.1; farH[1].vd = 0;
    resolveRacerCollisions(farH, flat);
    expect(farH[0].vd).toBe(0);
    expect(farH[1].vd).toBe(0);
  });

  it('separates side-by-side racers over subsequent steps', () => {
    const flat = makeFlatMeta();
    const [a, b] = createStartGrid(flat, ['a', 'b'], 2);
    a.s = 100; a.d = -0.1; a.v = 16; a.vd = 0; a.steer = 0;
    b.s = 100; b.d = 0.1; b.v = 16; b.vd = 0; b.steer = 0;
    resolveRacerCollisions([a, b], flat);
    for (let i = 0; i < 10; i++) {
      stepRacer(a, input({ throttle: 1 }), flat, DT, 2);
      stepRacer(b, input({ throttle: 1 }), flat, DT, 2);
    }
    expect(b.d - a.d).toBeGreaterThan(0.2);
  });
});

describe('computeProgress & rankRacers', () => {
  const flat = makeFlatMeta();
  const make = (id: string, patch: Partial<RacerState> = {}): RacerState => ({
    ...createStartGrid(flat, [id], 2)[0],
    ...patch,
  });

  it('computeProgress maps lap 0 behind the start line to negative offsets', () => {
    expect(computeProgress(make('a', { lap: 0, s: 997.5 }), 1000)).toBeCloseTo(-2.5);
    expect(computeProgress(make('b', { lap: 1, s: 0 }), 1000)).toBeCloseTo(1000);
    expect(computeProgress(make('c', { lap: 1, s: 120 }), 1000)).toBeCloseTo(1120);
    expect(computeProgress(make('d', { lap: 2, s: 50 }), 1000)).toBeCloseTo(2050);
  });

  it('rankRacers orders finished by finishTimeMs first then by progress', () => {
    const racers = [
      make('unfinishedC', { lap: 2, s: 100 }), // 2100
      make('finishedSlow', { lap: 3, s: 10, finished: true, finishTimeMs: 60_000 }),
      make('unfinishedE', { lap: 0, s: 998 }), // -2
      make('finishedFast', { lap: 3, s: 20, finished: true, finishTimeMs: 55_000 }),
      make('unfinishedD', { lap: 1, s: 900 }), // 1900
      make('unfinishedF', { lap: 0, s: 995 }), // -5
    ];
    const original = racers.map((r) => r.id);
    const ranked = rankRacers(racers, 1000);
    expect(ranked.map((r) => r.id)).toEqual([
      'finishedFast',
      'finishedSlow',
      'unfinishedC',
      'unfinishedD',
      'unfinishedE',
      'unfinishedF',
    ]);
    expect(racers.map((r) => r.id)).toEqual(original); // pure: input not mutated
  });

  it('rankRacers tie-breaks deterministically by id', () => {
    const racers = [
      make('zeta', { lap: 1, s: 100 }),
      make('alpha', { lap: 1, s: 100 }),
      make('mid', { lap: 1, s: 50 }),
    ];
    const ranked = rankRacers(racers, 1000);
    expect(ranked.map((r) => r.id)).toEqual(['alpha', 'zeta', 'mid']);
  });
});

describe('determinism', () => {
  it('produces identical state trajectories for identical inputs across real track features', () => {
    const run = () => {
      const racers = createStartGrid(meta, ['r1', 'r2', 'r3', 'r4'], 2);
      for (const r of racers) r.boostEnergy = 100;
      const snaps: string[] = [];
      for (let step = 0; step < 600; step++) {
        for (let i = 0; i < racers.length; i++) {
          const steer = Math.round(Math.sin(step * 0.07 + i) * 100) / 100;
          const boost = step % 90 < 30 ? 1 : 0;
          const throttle = step % 60 === 0 && step > 0 ? 0 : 1;
          stepRacer(
            racers[i],
            input({ seq: step + 1, steer, throttle: throttle as 0 | 1, boost: boost as 0 | 1 }),
            meta,
            DT,
            2,
            { rubberBand: 1 + (i - 1.5) * 0.02, elapsedMs: step * (1000 / 30) },
          );
        }
        resolveRacerCollisions(racers, meta);
        if (step % 100 === 99) snaps.push(JSON.stringify(racers));
      }
      snaps.push(JSON.stringify(racers));
      return snaps;
    };
    const a = run();
    const b = run();
    expect(a.length).toBe(b.length);
    for (let i = 0; i < a.length; i++) expect(a[i]).toBe(b[i]);
    const finalRacers = JSON.parse(a[a.length - 1]) as RacerState[];
    for (const r of finalRacers) {
      expect(Number.isFinite(r.s)).toBe(true);
      expect(r.s).toBeGreaterThanOrEqual(0);
      expect(r.s).toBeLessThan(meta.totalLength);
      expect(r.maxSpeedSeen).toBeGreaterThan(5);
      expect(r.boostEnergy).toBeGreaterThanOrEqual(0);
      expect(r.boostEnergy).toBeLessThanOrEqual(100);
      expect(Number.isFinite(r.shieldTimer)).toBe(true);
      expect(Number.isFinite(r.spinTimer)).toBe(true);
      expect(Number.isFinite(r.crosswindTimer)).toBe(true);
      expect(Number.isFinite(r.coneSlowTimer)).toBe(true);
    }
  });
});
