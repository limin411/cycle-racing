import { describe, expect, it } from 'vitest';

import {
  ALL_ITEM_IDS,
  GUNDAM_VEHICLE_ID,
  ITEM_IDS,
  MECHA_ITEM_IDS,
  MECHA_ITEM_WEIGHTS,
  SPACE_CHAOS_EVENTS,
  SPACE_TRACK_ID,
  getCatalog,
  getTrackFeatures,
  getTrackMeta,
  getVehicleStats,
  isMechaItemId,
  isMechaVehicle,
  isPlayerSelectableVehicle,
  isSpaceExclusiveVehicle,
  resolveEffectiveVehicleId,
  rollItemForTrack,
  rollMechaChaosItem,
} from './index.js';

describe('space_colony orbital track & gundam_ms mobile suit', () => {
  it('registers space_colony and gundam_ms in the catalog with valid metadata', () => {
    const catalog = getCatalog();
    const track = catalog.tracks.find((t) => t.id === SPACE_TRACK_ID);
    const vehicle = catalog.vehicles.find((v) => v.id === GUNDAM_VEHICLE_ID);
    expect(track).toMatchObject({
      id: 'space_colony',
      skyPreset: 'space_orbit',
    });
    expect(track?.hidden).not.toBe(true);
    expect(vehicle).toMatchObject({
      id: 'gundam_ms',
    });
    expect(vehicle?.hidden).not.toBe(true);
    expect(getVehicleStats(GUNDAM_VEHICLE_ID, true).topSpeedMult).toBeGreaterThan(1.03);
  });

  it('deploys every racer as gundam_ms on space_colony while keeping bikes on other tracks', () => {
    expect(isMechaVehicle(GUNDAM_VEHICLE_ID)).toBe(true);
    expect(isMechaVehicle('road_bike')).toBe(false);
    expect(resolveEffectiveVehicleId(SPACE_TRACK_ID, 'road_bike')).toBe(GUNDAM_VEHICLE_ID);
    expect(resolveEffectiveVehicleId(SPACE_TRACK_ID, 'mountain_bike')).toBe(GUNDAM_VEHICLE_ID);
    expect(resolveEffectiveVehicleId('sunny_seaside', 'road_bike')).toBe('road_bike');
    // Gundam is space-exclusive: a stale/forged Gundam preference never deploys on terrestrial tracks.
    expect(resolveEffectiveVehicleId('sunny_seaside', GUNDAM_VEHICLE_ID)).toBe('road_bike');
    expect(resolveEffectiveVehicleId(undefined, GUNDAM_VEHICLE_ID)).toBe('road_bike');
    expect(isSpaceExclusiveVehicle(GUNDAM_VEHICLE_ID)).toBe(true);
    expect(isPlayerSelectableVehicle(GUNDAM_VEHICLE_ID)).toBe(false);
    expect(isPlayerSelectableVehicle('road_bike')).toBe(true);
  });

  it('gives space_colony magnetic accelerators, cryo deck, barriers, pendulum & bounce pads', () => {
    const meta = getTrackMeta(SPACE_TRACK_ID);
    const features = getTrackFeatures(SPACE_TRACK_ID, meta);
    expect(features.surfaces.some((s) => s.kind === 'conveyor_fwd')).toBe(true);
    expect(features.surfaces.some((s) => s.kind === 'ice')).toBe(true);
    expect(features.obstacles.some((o) => o.kind === 'barrier')).toBe(true);
    expect(features.obstacles.some((o) => o.kind === 'pendulum')).toBe(true);
    expect(features.bouncePads.length).toBeGreaterThanOrEqual(3);
  });

  it('isolates the 8 exclusive mecha items strictly to space_colony', () => {
    expect(MECHA_ITEM_IDS).toHaveLength(8);
    expect(ALL_ITEM_IDS).toHaveLength(ITEM_IDS.length + MECHA_ITEM_IDS.length);
    for (const id of MECHA_ITEM_IDS) expect(isMechaItemId(id)).toBe(true);
    expect(isMechaItemId('banana_peel')).toBe(false);
    // hyper_bazooka is rollable in EVERY rank tier (front, mid, back).
    expect(MECHA_ITEM_WEIGHTS.front.hyper_bazooka).toBeGreaterThan(0);
    expect(MECHA_ITEM_WEIGHTS.mid.hyper_bazooka).toBeGreaterThan(0);
    expect(MECHA_ITEM_WEIGHTS.back.hyper_bazooka).toBeGreaterThan(0);

    for (let i = 0; i < 40; i++) {
      const r = i / 40;
      const spaceDrop = rollItemForTrack(SPACE_TRACK_ID, (i % 8) + 1, 8, () => r);
      const landDrop = rollItemForTrack('sunny_seaside', (i % 8) + 1, 8, () => r);
      expect(MECHA_ITEM_IDS).toContain(spaceDrop);
      expect(ITEM_IDS).toContain(landDrop);
    }
    expect(SPACE_CHAOS_EVENTS).toEqual(['solar_storm', 'ion_surge', 'space_mine_rain']);
    expect(MECHA_ITEM_IDS).toContain(rollMechaChaosItem(() => 0.5));
  });
});
