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
export const FINISH_GRACE_SEC = 15.0; // seconds (round end countdown after first finisher)
export const DISCONNECT_TIMEOUT_SEC = 10.0; // seconds (disconnect AI takeover / host migration timeout)
