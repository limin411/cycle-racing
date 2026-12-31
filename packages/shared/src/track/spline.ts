/**
 * Track spline math (track metadata types + arc-length queries + vehicle transforms).
 *
 * Pure TypeScript math with ZERO runtime dependencies (no DOM, no Node, no three.js).
 * Coordinate convention: right-handed Y-Up, vehicle forward = +Z, +X = rider's left,
 * +Y = up. Track frame right vector R = T × U.
 */

import { BASE_MAX_SPEED } from '../physics/constants.js';

export type Vec3 = [number, number, number];
export type Vec4 = [number, number, number, number];

export interface TrackSample {
  s: number;
  pos: Vec3;
  tangent: Vec3;
  right: Vec3;
  up: Vec3;
  roadWidth: number;
  shoulderWidth: number;
  slope: number;
  bank: number;
  curvature: number;
}

export type TriggerType =
  | 'START_FINISH'
  | 'CHECKPOINT'
  | 'BOOST_PAD'
  | 'JUMP_RAMP'
  | 'ITEM_BOX'
  | 'CROSSWIND_ZONE';

export interface TrackTrigger {
  type: TriggerType;
  s: number;
  d: number;
  width?: number;
  order?: number;
  length?: number;
  height?: number;
  power?: number;
  force?: number;
  launchVy?: number;
  id?: string;
  groupId?: string;
}

/** Procedural animation kinds for track-side decoration instances. */
export type TrackInstanceAnimKind = 'bob' | 'drift' | 'drive' | 'wave';

export interface TrackInstanceAnim {
  kind: TrackInstanceAnimKind;
  /** bob/drift/wave: cycles per second; drive: metres per second along the track. */
  speed?: number;
  /** bob/drift/wave: phase in radians; drive: start arc-length in metres. */
  phase?: number;
  /** bob/drift: metres; wave: radians (arm swing). */
  amp?: number;
  /** drive only: lateral offset d (metres) from the centreline. */
  offset?: number;
  /** drive only: +1 travels with the racers, -1 against them. */
  dir?: number;
}

export interface TrackInstance {
  pos: Vec3;
  quat: Vec4;
  scale: Vec3;
  anim?: TrackInstanceAnim;
}

export interface TrackMeta {
  schemaVersion: number;
  id: string;
  displayName: string;
  modelFile: string;
  totalLength: number;
  sampleCount: number;
  sampleStep: number;
  defaultShoulderWidth: number;
  defaultLaps: number;
  skyPreset: string;
  /** Dev-only tracks (e.g. graybox_oval) stay loadable by tests but hidden in the lobby. */
  hiddenInLobby?: boolean;
  samples: TrackSample[];
  triggers: TrackTrigger[];
  instances: Record<string, TrackInstance[]>;
}

// ---------------------------------------------------------------------------
// Scalar arc-length helpers
// ---------------------------------------------------------------------------

/** Wrap an arc-length coordinate into `[0, totalLength)`. */
export function wrapArcLength(s: number, totalLength: number): number {
  if (!Number.isFinite(s) || !(totalLength > 0)) return 0;
  let wrapped = s % totalLength;
  if (wrapped < 0) wrapped += totalLength;
  if (wrapped === totalLength || wrapped === 0) return 0;
  return wrapped;
}

/**
 * Shortest signed arc-length delta from `fromS` to `toS` in `(-T/2, T/2]`
 * (positive = forward along the racing direction).
 */
export function shortestSignedDeltaS(fromS: number, toS: number, totalLength: number): number {
  if (!(totalLength > 0)) return 0;
  let delta = wrapArcLength(toS - fromS, totalLength);
  if (delta > totalLength / 2) delta -= totalLength;
  return delta;
}

// ---------------------------------------------------------------------------
// Scalar / vector math helpers
// ---------------------------------------------------------------------------

export function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

export function degToRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function vec3Add(a: Vec3, b: Vec3): Vec3 {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

export function vec3Sub(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

export function vec3Scale(a: Vec3, s: number): Vec3 {
  return [a[0] * s, a[1] * s, a[2] * s];
}

export function vec3Dot(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

export function vec3Cross(a: Vec3, b: Vec3): Vec3 {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

export function vec3Length(a: Vec3): number {
  return Math.hypot(a[0], a[1], a[2]);
}

export function vec3Normalize(a: Vec3, fallback: Vec3 = [0, 0, 1]): Vec3 {
  const len = vec3Length(a);
  if (len < 1e-9) return [fallback[0], fallback[1], fallback[2]];
  return [a[0] / len, a[1] / len, a[2] / len];
}

function lerpVec3(a: Vec3, b: Vec3, t: number): Vec3 {
  return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
}

// ---------------------------------------------------------------------------
// O(1) uniform-step track sampling
// ---------------------------------------------------------------------------

/**
 * Sample the closed track centerline in O(1) using the uniform `sampleStep`
 * grid.  Between adjacent stations all scalars are linearly interpolated;
 * frame vectors (tangent/right/up) are renormalised so they stay unit length.
 */
export function sampleTrack(meta: TrackMeta, s: number): TrackSample {
  const count = meta.samples.length;
  if (count === 0) throw new Error(`Track "${meta.id}" has no samples`);
  const total = meta.totalLength;
  const wrapped = wrapArcLength(s, total);
  const step = meta.sampleStep > 0 ? meta.sampleStep : total / count;

  let idx = Math.floor(wrapped / step);
  if (idx < 0) idx = 0;
  if (idx >= count) idx = count - 1;

  const a = meta.samples[idx];
  const b = meta.samples[(idx + 1) % count];
  const t = clamp((wrapped - a.s) / step, 0, 1);

  const tangentRaw = lerpVec3(a.tangent, b.tangent, t);
  const rightRaw = lerpVec3(a.right, b.right, t);
  const upRaw = lerpVec3(a.up, b.up, t);

  return {
    s: wrapped,
    pos: lerpVec3(a.pos, b.pos, t),
    tangent: vec3Normalize(tangentRaw, a.tangent),
    right: vec3Normalize(rightRaw, a.right),
    up: vec3Normalize(upRaw, a.up),
    roadWidth: lerp(a.roadWidth, b.roadWidth, t),
    shoulderWidth: lerp(a.shoulderWidth, b.shoulderWidth, t),
    slope: lerp(a.slope, b.slope, t),
    bank: lerp(a.bank, b.bank, t),
    curvature: lerp(a.curvature, b.curvature, t),
  };
}

/** True when `s` lies inside the centred arc zone `[centerS - length/2, centerS + length/2]`. */
export function isInsideArcZone(
  s: number,
  centerS: number,
  length: number,
  totalLength: number,
): boolean {
  if (!(length > 0)) return false;
  if (length >= totalLength) return true;
  return Math.abs(shortestSignedDeltaS(centerS, s, totalLength)) <= length / 2;
}

/**
 * Progress `u` in `[0, 1]` through a centred arc zone: 0 at entry
 * (`centerS - length/2`), 1 at exit (`centerS + length/2`). Clamped outside.
 */
export function arcZoneProgress(
  s: number,
  centerS: number,
  length: number,
  totalLength: number,
): number {
  if (!(length > 0)) return 0;
  const delta = shortestSignedDeltaS(centerS, s, totalLength);
  return clamp((delta + length / 2) / length, 0, 1);
}

/**
 * Elevation (metres) of the logic road surface inside a JUMP_RAMP footprint:
 * `u * height`, linear across the ramp length, 0 outside the footprint.
 */
export function computeRampSurfaceH(meta: TrackMeta, s: number, d: number): number {
  for (const trig of meta.triggers) {
    if (trig.type !== 'JUMP_RAMP') continue;
    const length = trig.length ?? 5.0;
    if (!isInsideArcZone(s, trig.s, length, meta.totalLength)) continue;
    const width = trig.width ?? 3.0;
    if (Math.abs(d - trig.d) > width / 2) continue;
    const u = arcZoneProgress(s, trig.s, length, meta.totalLength);
    return u * (trig.height ?? 1.0);
  }
  return 0;
}

// ---------------------------------------------------------------------------
// Quaternion math (x, y, z, w order)
// ---------------------------------------------------------------------------

export function quatFromAxisAngle(axis: Vec3, angle: number): Vec4 {
  const n = vec3Normalize(axis);
  const half = angle / 2;
  const s = Math.sin(half);
  return [n[0] * s, n[1] * s, n[2] * s, Math.cos(half)];
}

export function quatMultiply(a: Vec4, b: Vec4): Vec4 {
  const [ax, ay, az, aw] = a;
  const [bx, by, bz, bw] = b;
  return [
    aw * bx + ax * bw + ay * bz - az * by,
    aw * by - ax * bz + ay * bw + az * bx,
    aw * bz + ax * by - ay * bx + az * bw,
    aw * bw - ax * bx - ay * by - az * bz,
  ];
}

export function quatNormalize(q: Vec4): Vec4 {
  const len = Math.hypot(q[0], q[1], q[2], q[3]);
  if (len < 1e-12) return [0, 0, 0, 1];
  return [q[0] / len, q[1] / len, q[2] / len, q[3] / len];
}

/** Rotate vector `v` by unit quaternion `q` (x, y, z, w). */
export function rotateVecByQuat(q: Vec4, v: Vec3): Vec3 {
  const [qx, qy, qz, qw] = q;
  const [vx, vy, vz] = v;
  const tx = 2 * (qy * vz - qz * vy);
  const ty = 2 * (qz * vx - qx * vz);
  const tz = 2 * (qx * vy - qy * vx);
  return [
    vx + qw * tx + (qy * tz - qz * ty),
    vy + qw * ty + (qz * tx - qx * tz),
    vz + qw * tz + (qx * ty - qy * tx),
  ];
}

/** Build a unit quaternion from orthonormal basis columns (xAxis, yAxis, zAxis). */
function quatFromBasis(x: Vec3, y: Vec3, z: Vec3): Vec4 {
  const m00 = x[0], m01 = y[0], m02 = z[0];
  const m10 = x[1], m11 = y[1], m12 = z[1];
  const m20 = x[2], m21 = y[2], m22 = z[2];
  const trace = m00 + m11 + m22;
  let qx: number;
  let qy: number;
  let qz: number;
  let qw: number;
  if (trace > 0) {
    const s = Math.sqrt(trace + 1.0) * 2;
    qw = 0.25 * s;
    qx = (m21 - m12) / s;
    qy = (m02 - m20) / s;
    qz = (m10 - m01) / s;
  } else if (m00 > m11 && m00 > m22) {
    const s = Math.sqrt(1.0 + m00 - m11 - m22) * 2;
    qw = (m21 - m12) / s;
    qx = 0.25 * s;
    qy = (m01 + m10) / s;
    qz = (m02 + m20) / s;
  } else if (m11 > m22) {
    const s = Math.sqrt(1.0 + m11 - m00 - m22) * 2;
    qw = (m02 - m20) / s;
    qx = (m01 + m10) / s;
    qy = 0.25 * s;
    qz = (m12 + m21) / s;
  } else {
    const s = Math.sqrt(1.0 + m22 - m00 - m11) * 2;
    qw = (m10 - m01) / s;
    qx = (m02 + m20) / s;
    qy = (m12 + m21) / s;
    qz = 0.25 * s;
  }
  return quatNormalize([qx, qy, qz, qw]);
}

// ---------------------------------------------------------------------------
// Vehicle world transform (02 §2.2)
// ---------------------------------------------------------------------------

/** Arcade visual fork steering limit (radians, ~24 deg) for `fork.rotation.y = -steer * MAX_FORK_ANGLE`. */
export const MAX_FORK_ANGLE = degToRad(24);

const LEAN_BASE_DEG = 22;
const LEAN_MAX_DEG = 26;
const LEAN_MAX_SPEED_FACTOR = 1.2;
const YAW_MIN_SPEED = 2;

export interface VehicleTransformInput {
  s: number;
  d: number;
  h: number;
  steer: number;
  vd: number;
  v: number;
}

export interface VehicleBasis {
  /** Local +X axis (world vector) = rider's left = -R. */
  left: Vec3;
  /** Local +Y axis (world vector) = track up = U. */
  up: Vec3;
  /** Local +Z axis (world vector) = track tangent = T. */
  forward: Vec3;
}

export interface VehicleTransform {
  position: Vec3;
  /** Quaternion [x, y, z, w] in right-handed Y-Up world space. */
  quaternion: Vec4;
  basis: VehicleBasis;
  /** Steering yaw around local +Y: `-atan2(vd, max(v, 2))`. */
  yawOffset: number;
  /** Arcade lean around local +Z: `clamp(steer * speedFactor * 22deg, -26deg, 26deg)`. */
  leanAngle: number;
  /** Fork steering: `-steer * MAX_FORK_ANGLE`. */
  forkYaw: number;
}

/**
 * Convert logical track coordinates `(s, d, h)` into a Three.js world transform.
 *
 * Base orientation is the right-handed orthonormal basis `(-R, U, T)` (det = +1,
 * local +X = rider's left, +Y = up, +Z = forward), composed with local yaw around
 * +Y (lane-change look) and local lean around +Z (arcade banking).
 */
export function computeVehicleTransform(
  meta: TrackMeta,
  state: VehicleTransformInput,
): VehicleTransform {
  const sample = sampleTrack(meta, state.s);
  const position = vec3Add(
    sample.pos,
    vec3Add(vec3Scale(sample.right, state.d), vec3Scale(sample.up, state.h)),
  );
  const left: Vec3 = [-sample.right[0], -sample.right[1], -sample.right[2]];
  const up: Vec3 = [sample.up[0], sample.up[1], sample.up[2]];
  const forward: Vec3 = [sample.tangent[0], sample.tangent[1], sample.tangent[2]];
  const basis: VehicleBasis = { left, up, forward };

  const steer = clamp(Number.isFinite(state.steer) ? state.steer : 0, -1, 1);
  const vd = Number.isFinite(state.vd) ? state.vd : 0;
  const v = Number.isFinite(state.v) ? state.v : 0;

  const yawOffset = -Math.atan2(vd, Math.max(v, YAW_MIN_SPEED));
  const speedFactor = clamp(v / BASE_MAX_SPEED, 0, LEAN_MAX_SPEED_FACTOR);
  const leanAngle = clamp(
    steer * speedFactor * degToRad(LEAN_BASE_DEG),
    -degToRad(LEAN_MAX_DEG),
    degToRad(LEAN_MAX_DEG),
  );

  const qBase = quatFromBasis(left, up, forward);
  const qYaw = quatFromAxisAngle([0, 1, 0], yawOffset);
  const qLean = quatFromAxisAngle([0, 0, 1], leanAngle);
  const quaternion = quatNormalize(quatMultiply(quatMultiply(qBase, qYaw), qLean));
  const forkYaw = -steer * MAX_FORK_ANGLE;

  return { position, quaternion, basis, yawOffset, leanAngle, forkYaw };
}

/**
 * Wheel spin delta (radians) for `wheel.rotation.x += delta / wheelRadius`.
 * Returns 0 for invalid/non-positive radius.
 */
export function wheelSpinDelta(deltaS: number, wheelRadius: number): number {
  if (!(wheelRadius > 0) || !Number.isFinite(deltaS)) return 0;
  return deltaS / wheelRadius;
}

/** Alias kept for discoverability. */
export const computeWheelSpinDelta = wheelSpinDelta;
