/**
 * Default arcade physics constants (02-technical-architecture.md §2.4, 25 entries verbatim).
 *
 * All values are in SI units unless noted; the fixed simulation tick is 30 Hz.
 */

export const TICK_RATE = 30; // Hz (fixed dt = 1 / 30)
export const BASE_MAX_SPEED = 16.0; // m/s (~57.6 km/h base top speed)
export const ACCEL_RATE = 8.5; // m/s^2 (normal pedalling acceleration)
export const COAST_DECEL = 3.2; // m/s^2 (coasting deceleration)
export const BRAKE_DECEL = 14.0; // m/s^2 (braking deceleration)
export const OFFROAD_SPEED_MULT = 0.68; // shoulder/grass top-speed multiplier (ignored while boosting)
export const OFFROAD_DECEL = 10.0; // m/s^2 (extra shoulder drag)
export const SLOPE_ACCEL_FACTOR = 9.0; // m/s^2 (slope gravity factor, multiplied by -slope)
export const SLOPE_MAX_SPEED_DELTA = 0.25; // max slope top-speed delta (+/-25%)
export const STEER_MAX_LAT_SPEED = 6.5; // m/s (full-steer lateral lane-change speed)
export const STEER_RESPONSE = 10.0; // 1/s (lateral velocity response towards target)
export const GRAVITY = 22.0; // m/s^2 (arcade air gravity)
export const BOOST_SPEED_MULT = 1.38; // sprint boost top-speed multiplier
export const BOOST_MIN_ENERGY = 30; // minimum boost energy required to sprint (0~100)
export const BOOST_DRAIN_PER_SEC = 28; // boost energy drained per second while sprinting
export const BOOST_PAD_DURATION = 1.2; // seconds (boost pad high-speed window)
export const BOOST_START_WINDOW_MS = 1000; // ms (valid boost-start window before GO!)
export const BOOST_START_BURST_SEC = 1.5; // seconds (perfect start burst duration)
export const BOOST_START_STALL_SEC = 0.5; // seconds (too-early start stall duration)
export const COLLISION_DS = 1.9; // m (longitudinal collision threshold)
export const COLLISION_DD = 0.75; // m (lateral collision threshold)
export const COLLISION_DH = 1.2; // m (vertical collision threshold)
export const COLLISION_PUSH_VD = 4.5; // m/s (gentle lateral collision push velocity)
export const START_COLLISION_GRACE_MS = 2500; // ms (launch ghosting so racers can steer full lock from the grid)
export const FINISH_GRACE_SEC = 15.0; // seconds (round end countdown after first finisher)
export const DISCONNECT_TIMEOUT_SEC = 10.0; // seconds (disconnect AI takeover / host migration timeout)

// ---------------------------------------------------------------------------
// Phase 2 — drafting, corner charge, rubber band & party items (06-phase2 §5)
// ---------------------------------------------------------------------------

export const DRAFT_MIN_DISTANCE = 2; // m ahead of follower
export const DRAFT_MAX_DISTANCE = 14; // m ahead of follower
export const DRAFT_MAX_LATERAL = 1.4; // m lateral separation
export const DRAFT_SPEED_MULT = 1.15; // +15% top speed
export const DRAFT_ENERGY_PER_SEC = 18; // boost energy per second

export const CORNER_CHARGE_MIN_CURVATURE = 0.004; // 1/m
export const CORNER_CHARGE_MIN_SPEED_FRAC = 0.75;
export const CORNER_CHARGE_INNER_MIN = 1.5; // minimum inner-line |d| in metres
export const CORNER_CHARGE_ENERGY_PER_SEC = 10;

export const LANDING_ENERGY = 25;
export const PERFECT_LANDING_ENERGY = 15;

export const RUBBER_BAND_TRAIL_START_M = 80;
export const RUBBER_BAND_TRAIL_MAX = 1.06;
export const RUBBER_BAND_LEAD_START_M = 100;
export const RUBBER_BAND_LEAD_MAX = 0.97;

export const ITEM_ROLL_DURATION_MS = 1200;
export const ITEM_BOX_RESPAWN_MS = 4000;
export const ITEM_BOX_PICKUP_DS = 1.2;
export const ITEM_BOX_PICKUP_DD = 1.6;

export const ENERGY_DRINK_SUPER_SPRINT_SEC = 2.5;
export const BANANA_LIFETIME_SEC = 25;
export const BANANA_SPIN_SEC = 1.2;
export const BANANA_SPEED_MULT = 0.4;
export const CONE_TRAVEL_DISTANCE = 18;
export const CONE_ROLL_SPEED = 18;
export const CONE_SLOW_DURATION_SEC = 1.0;
export const CONE_SPEED_MULT = 0.5;
export const CROSSWIND_GUST_RANGE_M = 20;
export const CROSSWIND_GUST_DURATION_SEC = 2.0;
export const CROSSWIND_GUST_FORCE = 18.0;
export const AERO_SHIELD_DURATION_SEC = 6.0;
export const MAGNET_DURATION_SEC = 3.5;
export const MAGNET_RANGE_M = 120;
export const MAGNET_SPEED_MULT = 1.18;

// ---------------------------------------------------------------------------
// v0.3 — expanded party items (10 total)
// ---------------------------------------------------------------------------
export const DECOY_BOX_LIFETIME_SEC = 28;
export const DECOY_BOX_SPIN_SEC = 1.25;
export const DECOY_BOX_SPEED_MULT = 0.35;
export const MUD_SLICK_LIFETIME_SEC = 18;
export const MUD_SLICK_SLOW_SEC = 1.6;
export const MUD_SLICK_SPEED_MULT = 0.62;
export const MUD_SLICK_HIT_DD = 2.0;
export const TRIPLE_DRINK_CHARGES = 3;
export const TRIPLE_DRINK_BURST_SEC = 1.35;
export const PELOTON_BELL_SPEED = 29;
export const PELOTON_BELL_SPIN_SEC = 0.95;
export const PELOTON_BELL_SPEED_MULT = 0.55;
export const PELOTON_BELL_MAX_SEC = 14;

// ---------------------------------------------------------------------------
// v1.2 — bunny-hop dodge, bounce pads & party mutators
// ---------------------------------------------------------------------------
export const HOP_COOLDOWN_SEC = 1.0;
export const HOP_LAUNCH_VY = 5.4; // ~0.66m peak height, ~0.49s airtime under normal gravity
export const HOP_BUFFER_SEC = 0.14;
export const HOP_CLEAR_MIN_H = 0.28; // height threshold clearing ground hazards (banana/cone/mud)
export const HOP_DODGE_ENERGY = 12;
export const HOP_DODGE_DS = 2.0;
export const HOP_DODGE_DD = 1.65;

export const LOW_GRAVITY_MULT = 0.58;
export const TURBO_MUTATOR_SPEED_MULT = 1.24;
export const TURBO_MUTATOR_ENERGY_MULT = 1.6;
export const GIANT_HAZARD_SCALE = 1.85;
export const ALL_ICE_GRIP_MULT = 0.34;
export const MAP_VOTE_DURATION_MS = 10_000;

// ---------------------------------------------------------------------------
// v1.3 — crown_chase mode, highlight replay & 4 light-mischief party items
// ---------------------------------------------------------------------------
export const CROWN_MATCH_SEC = 90;
export const CROWN_FRENZY_SEC = 20;
export const CROWN_IMMUNITY_SEC = 1.5;
export const CROWN_STEAL_DS = 2.1;
export const CROWN_STEAL_DD = 1.6;
export const CROWN_TARGET_SCORE = 100;

export const MEGA_BUMP_SEC = 5.5;
export const MEGA_BUMP_SCALE = 1.5;
export const MEGA_BUMP_SPEED_MULT = 1.1;
export const SPRING_PAD_LIFETIME_SEC = 22;
export const SPRING_PAD_LAUNCH_VY = 11.2;
export const SPRING_PAD_SPIN_SEC = 0.65;
export const SUGAR_PULSE_RANGE_DS = 9.0;
export const SUGAR_PULSE_RANGE_DD = 5.5;
export const SUGAR_PULSE_PUSH_VD = 11.0;

export const HIGHLIGHT_WINDOW_SEC = 5;
export const HIGHLIGHT_SAMPLE_HZ = 10;

// ---------------------------------------------------------------------------
// v1.4 — ghost_soda & magnet_confetti items
// ---------------------------------------------------------------------------
export const GHOST_SODA_SEC = 3.5;
export const CONFETTI_ENERGY_BONUS = 45;
export const CONFETTI_BURST_SEC = 1.3;

// ---------------------------------------------------------------------------
// Space Colony Mecha Arsenal (8 exclusive Gundam weapons/gadgets)
// ---------------------------------------------------------------------------
export const BAZOOKA_SPEED = 36; // m/s (or negative when firing rear-lock from #1)
export const BAZOOKA_MAX_SEC = 7.5;
export const BAZOOKA_DIRECT_DS = 2.2;
export const BAZOOKA_DIRECT_DD = 1.9;
export const BAZOOKA_SPLASH_DS = 6.8;
export const BAZOOKA_SPLASH_DD = 4.8;
export const BAZOOKA_SPIN_SEC = 1.45;
export const BAZOOKA_SPEED_MULT = 0.34;
export const BAZOOKA_SPLASH_SPIN_SEC = 1.05;
export const BAZOOKA_SPLASH_SPEED_MULT = 0.52;
export const BAZOOKA_SPLASH_PUSH_VD = 8.5;

export const FUNNEL_DURATION_SEC = 8.5;
export const FUNNEL_CHARGES = 3;
export const FUNNEL_RANGE_M = 28.0;
export const FUNNEL_FIRE_INTERVAL_SEC = 1.9;
export const FUNNEL_SPIN_SEC = 0.65;
export const FUNNEL_SPEED_MULT = 0.62;

export const IFIELD_DURATION_SEC = 6.5;
export const IFIELD_REFLECT_VD = 10.5;

export const EMP_RANGE_DS = 16.0;
export const EMP_RANGE_DD = 9.0;
export const EMP_LOCK_SEC = 3.0;
export const EMP_SLOW_SPEED_MULT = 0.58;
export const EMP_SPIN_SEC = 0.45;

export const TRANS_AM_SEC = 3.2;
export const TRANS_AM_SPEED_MULT = 1.46;

export const SPACE_MINE_LIFETIME_SEC = 26;
export const SPACE_MINE_TRIGGER_DS = 5.0;
export const SPACE_MINE_TRIGGER_DD = 3.6;
export const SPACE_MINE_SNAP_SPEED = 14.0;
export const SPACE_MINE_BLAST_DS = 4.8;
export const SPACE_MINE_BLAST_DD = 3.6;
export const SPACE_MINE_SPIN_SEC = 1.25;
export const SPACE_MINE_SPEED_MULT = 0.38;

export const GRAVITY_WELL_LIFETIME_SEC = 14;
export const GRAVITY_WELL_RADIUS_DS = 8.5;
export const GRAVITY_WELL_RADIUS_DD = 6.2;
export const GRAVITY_WELL_PULL_FORCE = 22.0;
export const GRAVITY_WELL_SLOW_FACTOR = 0.68;

export const STEALTH_MIRAGE_SEC = 4.0;
export const DECOY_POD_LIFETIME_SEC = 26;
export const DECOY_POD_SPIN_SEC = 1.2;
export const DECOY_POD_SPEED_MULT = 0.36;
