import { describe, expect, it } from 'vitest';

import {
  horizontalFov,
  isPortraitAspect,
  resolveCameraFov,
  resolveCameraRig,
} from './cameraRig';

const LANDSCAPE_ASPECT = 16 / 9;
const PHONE_PORTRAIT_ASPECT = 440 / 956;

describe('cameraRig', () => {
  it('keeps the pre-portrait landscape rig unchanged at 16:9', () => {
    const rig = resolveCameraRig(LANDSCAPE_ASPECT);
    expect(isPortraitAspect(LANDSCAPE_ASPECT)).toBe(false);
    expect(rig).toEqual({
      baseFov: 58,
      boostFovKick: 12,
      chaseBack: 4.35,
      chaseUp: 1.85,
      lookAhead: 3.6,
      lookUp: 0.82,
      lookBackAhead: 4.0,
      lookBackUp: 1.85,
      lookBackTargetBack: -2.0,
      lookBackTargetUp: 0.8,
      overviewRadius: 150,
      overviewHeight: 118,
    });
    expect(resolveCameraFov(LANDSCAPE_ASPECT, false)).toBe(58);
    expect(resolveCameraFov(LANDSCAPE_ASPECT, true)).toBe(70);
  });

  it('uses a wider, higher and further-back chase rig on portrait phones', () => {
    const rig = resolveCameraRig(PHONE_PORTRAIT_ASPECT);
    const landscape = resolveCameraRig(LANDSCAPE_ASPECT);
    expect(isPortraitAspect(PHONE_PORTRAIT_ASPECT)).toBe(true);
    expect(rig.baseFov).toBe(78);
    expect(resolveCameraFov(PHONE_PORTRAIT_ASPECT, false)).toBe(78);
    expect(resolveCameraFov(PHONE_PORTRAIT_ASPECT, true)).toBe(90);
    expect(rig.chaseBack).toBeGreaterThan(landscape.chaseBack);
    expect(rig.chaseUp).toBeGreaterThan(landscape.chaseUp);
    expect(rig.lookAhead).toBeGreaterThan(landscape.lookAhead);
    expect(rig.lookUp).toBeLessThan(landscape.lookUp);
    expect(rig.overviewRadius).toBeGreaterThan(landscape.overviewRadius);
    expect(rig.overviewHeight).toBeGreaterThan(landscape.overviewHeight);
  });

  it('keeps a usable horizontal field of view in portrait', () => {
    const base = horizontalFov(PHONE_PORTRAIT_ASPECT, resolveCameraFov(PHONE_PORTRAIT_ASPECT, false));
    const boost = horizontalFov(PHONE_PORTRAIT_ASPECT, resolveCameraFov(PHONE_PORTRAIT_ASPECT, true));
    expect(base).toBeGreaterThanOrEqual(38);
    expect(base).toBeLessThanOrEqual(48);
    expect(boost).toBeGreaterThan(base);
    expect(boost).toBeLessThanOrEqual(58);
  });

  it('switches to the portrait rig below the aspect threshold only', () => {
    expect(isPortraitAspect(0.75)).toBe(true);
    expect(isPortraitAspect(0.85)).toBe(false);
    expect(isPortraitAspect(1)).toBe(false);
    expect(isPortraitAspect(2.16)).toBe(false);
    expect(resolveCameraRig(0.75).chaseBack).toBe(resolveCameraRig(PHONE_PORTRAIT_ASPECT).chaseBack);
    expect(resolveCameraRig(0.85).chaseBack).toBe(resolveCameraRig(LANDSCAPE_ASPECT).chaseBack);
  });

  it('falls back to the landscape rig for invalid aspect ratios', () => {
    for (const bad of [Number.NaN, 0, -1, Number.POSITIVE_INFINITY]) {
      expect(resolveCameraRig(bad)).toEqual(resolveCameraRig(LANDSCAPE_ASPECT));
      expect(isPortraitAspect(bad)).toBe(false);
      expect(resolveCameraFov(bad, false)).toBe(58);
    }
  });

  it('computes horizontal FOV from vertical FOV and aspect ratio', () => {
    // 90° vertical at 16:9 -> 2*atan(tan(45°)*16/9) ≈ 121.3°
    expect(horizontalFov(16 / 9, 90)).toBeCloseTo(121.3, 1);
    // Square viewport: horizontal equals vertical.
    expect(horizontalFov(1, 62)).toBeCloseTo(62, 5);
  });
});
