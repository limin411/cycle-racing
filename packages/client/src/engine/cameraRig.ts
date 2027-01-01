/**
 * Aspect-aware chase camera tuning for Cycle Racing.
 *
 * Landscape phones and desktop use a closer, lower chase rig (58° FOV) so the
 * hero bike, rider and material details stay prominent. Portrait phones (narrow
 * horizontal FOV at the same vertical FOV) get a wider, higher and further-back
 * chase rig so the road ahead and nearby racers stay readable.
 */

export interface CameraRig {
  /** Vertical FOV in degrees for the normal (non-boost) chase camera. */
  baseFov: number;
  /** Extra vertical FOV added while boosting / on boost pads. */
  boostFovKick: number;
  /** Chase camera offset behind the racer along forward (metres). */
  chaseBack: number;
  /** Chase camera offset upward from the racer (metres). */
  chaseUp: number;
  /** Look-at target offset ahead of the racer (metres). */
  lookAhead: number;
  /** Look-at target offset upward from the racer (metres). */
  lookUp: number;
  /** Rear-view camera offset in front of the racer (metres). */
  lookBackAhead: number;
  /** Rear-view camera offset upward (metres). */
  lookBackUp: number;
  /** Rear-view look target offset behind the racer (metres). */
  lookBackTargetBack: number;
  /** Rear-view look target height above the racer (metres). */
  lookBackTargetUp: number;
  /** Lobby/overview orbit radius (metres). */
  overviewRadius: number;
  /** Lobby/overview orbit height (metres). */
  overviewHeight: number;
}

/** Aspect ratios narrower than 4:5 count as portrait. */
export const PORTRAIT_ASPECT_THRESHOLD = 0.85;

const LANDSCAPE_RIG: CameraRig = {
  baseFov: 58,
  boostFovKick: 12,
  chaseBack: 4.35,
  chaseUp: 1.85,
  lookAhead: 3.6,
  lookUp: 0.82,
  lookBackAhead: 4.0,
  lookBackUp: 1.85,
  lookBackTargetBack: -2.0,
  lookBackTargetUp: 0.80,
  overviewRadius: 150,
  overviewHeight: 118,
};

const PORTRAIT_RIG: CameraRig = {
  baseFov: 78,
  boostFovKick: 12,
  chaseBack: 7.2,
  chaseUp: 2.55,
  lookAhead: 5.0,
  lookUp: 0.78,
  lookBackAhead: 6.2,
  lookBackUp: 2.3,
  lookBackTargetBack: -2.8,
  lookBackTargetUp: 0.75,
  overviewRadius: 190,
  overviewHeight: 160,
};

export function isPortraitAspect(aspect: number): boolean {
  return Number.isFinite(aspect) && aspect > 0 && aspect < PORTRAIT_ASPECT_THRESHOLD;
}

export function resolveCameraRig(aspect: number): CameraRig {
  return isPortraitAspect(aspect) ? PORTRAIT_RIG : LANDSCAPE_RIG;
}

export function resolveCameraFov(aspect: number, boosting: boolean): number {
  const rig = resolveCameraRig(aspect);
  return rig.baseFov + (boosting ? rig.boostFovKick : 0);
}

/** Horizontal FOV (degrees) for a given vertical FOV and viewport aspect ratio. */
export function horizontalFov(aspect: number, verticalFovDeg: number): number {
  if (!Number.isFinite(aspect) || aspect <= 0 || !Number.isFinite(verticalFovDeg)) return 0;
  const halfVertical = (verticalFovDeg * Math.PI) / 360;
  return (2 * Math.atan(Math.tan(halfVertical) * aspect) * 180) / Math.PI;
}
