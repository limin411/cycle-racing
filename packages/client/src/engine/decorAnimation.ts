/**
 * Procedural animation for track-side decoration instances (pure, unit-tested).
 *
 * Track metadata may attach an `anim` record to an instance (see
 * `TrackInstanceAnim`); the exporter fills it from the `anim_*` custom
 * properties of the instance empties in the track `.blend`:
 *
 * - `bob`   – vertical bobbing with a slight roll (boats)
 * - `drift` – slow horizontal drift (clouds)
 * - `drive` – drives along the track centreline at a lateral offset (cars)
 * - `wave`  – swings the prop's separately pivoted `Arm` part (pedestrians)
 *
 * Everything is a pure function of time so the scene can re-evaluate it every
 * frame without state.
 */

import {
  computeVehicleTransform,
  quatFromAxisAngle,
  quatMultiply,
  wrapArcLength,
  type TrackInstance,
  type TrackInstanceAnim,
  type TrackMeta,
  type Vec3,
  type Vec4,
} from '@cycle-racing/shared';

export interface DecorPose {
  pos: Vec3;
  quat: Vec4;
}

const TWO_PI = Math.PI * 2;

const DEFAULTS = {
  bob: { speed: 0.25, amp: 0.25 },
  drift: { speed: 0.02, amp: 6 },
  wave: { speed: 0.6, amp: 0.6 },
  drive: { speed: 12, offset: 0, dir: 1 },
} as const;

/** Axis the waving arm swings about in the arm node's local frame (side to side). */
export const WAVE_AXIS: Vec3 = [0, 0, 1];

function finite(value: number | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function oscillation(
  anim: TrackInstanceAnim,
  time: number,
  defaultSpeed: number,
  defaultAmp: number,
): { angle: number; amp: number } {
  const speed = Math.abs(finite(anim.speed, defaultSpeed));
  const phase = finite(anim.phase, 0);
  const t = Number.isFinite(time) ? time : 0;
  return {
    angle: TWO_PI * speed * t + phase,
    amp: Math.abs(finite(anim.amp, defaultAmp)),
  };
}

/** Vertical offset and roll (radians) of a bobbing instance. */
export function decorBobOffset(anim: TrackInstanceAnim, time: number): { dy: number; roll: number } {
  const { angle, amp } = oscillation(anim, time, DEFAULTS.bob.speed, DEFAULTS.bob.amp);
  return { dy: amp * Math.sin(angle), roll: amp * 0.35 * Math.sin(angle + Math.PI * 0.5) };
}

/** Horizontal offset of a drifting instance (height is untouched). */
export function decorDriftOffset(anim: TrackInstanceAnim, time: number): { dx: number; dz: number } {
  const { angle, amp } = oscillation(anim, time, DEFAULTS.drift.speed, DEFAULTS.drift.amp);
  return { dx: amp * Math.sin(angle), dz: amp * 0.6 * Math.cos(angle) };
}

/** Swing angle (radians) of the waving arm part. */
export function decorWaveAngle(anim: TrackInstanceAnim, time: number): number {
  const { angle, amp } = oscillation(anim, time, DEFAULTS.wave.speed, DEFAULTS.wave.amp);
  return amp * Math.sin(angle);
}

/** World pose of a driving instance; falls back to its static placement without track metadata. */
export function decorDrivePose(
  anim: TrackInstanceAnim,
  time: number,
  meta: TrackMeta | null,
  basePos: Vec3,
  baseQuat: Vec4,
): DecorPose {
  if (!meta || !(meta.totalLength > 0)) return { pos: basePos, quat: baseQuat };
  const speed = finite(anim.speed, DEFAULTS.drive.speed);
  const dir = finite(anim.dir, DEFAULTS.drive.dir) < 0 ? -1 : 1;
  const phase = finite(anim.phase, 0);
  const offset = finite(anim.offset, DEFAULTS.drive.offset);
  const t = Number.isFinite(time) ? time : 0;
  const s = wrapArcLength(phase + dir * speed * t, meta.totalLength);
  const transform = computeVehicleTransform(meta, {
    s,
    d: offset,
    h: 0,
    steer: 0,
    vd: 0,
    v: Math.abs(speed),
  });
  const quat =
    dir < 0 ? quatMultiply(transform.quaternion, quatFromAxisAngle([0, 1, 0], Math.PI)) : transform.quaternion;
  return { pos: transform.position, quat };
}

/** True when an instance carries a known animation kind. */
export function isAnimatedInstance(instance: TrackInstance): boolean {
  const kind = instance.anim?.kind;
  return kind === 'bob' || kind === 'drift' || kind === 'drive' || kind === 'wave';
}

/** World pose of an instance at `time` (static instances are returned unchanged). */
export function decorInstancePose(
  instance: TrackInstance,
  time: number,
  meta: TrackMeta | null,
): DecorPose {
  const anim = instance.anim;
  if (!anim) return { pos: instance.pos, quat: instance.quat };
  switch (anim.kind) {
    case 'bob': {
      const { dy, roll } = decorBobOffset(anim, time);
      return {
        pos: [instance.pos[0], instance.pos[1] + dy, instance.pos[2]],
        quat: quatMultiply(instance.quat, quatFromAxisAngle([0, 0, 1], roll)),
      };
    }
    case 'drift': {
      const { dx, dz } = decorDriftOffset(anim, time);
      return {
        pos: [instance.pos[0] + dx, instance.pos[1], instance.pos[2] + dz],
        quat: instance.quat,
      };
    }
    case 'drive':
      return decorDrivePose(anim, time, meta, instance.pos, instance.quat);
    default:
      return { pos: instance.pos, quat: instance.quat };
  }
}
