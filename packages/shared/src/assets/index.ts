/**
 * Asset catalog + track meta loaders (static JSON imports).
 *
 * JSON imports use the import attribute `with { type: "json" }` so both
 * Node 24 ESM (`tsc` output in NodeNext mode) and Vite/Vitest bundles resolve
 * them natively.  Zero DOM / Node runtime dependencies.
 */

import catalogJson from './catalog.json' with { type: 'json' };
import grayboxOvalMetaJson from './tracks/graybox_oval.meta.json' with { type: 'json' };
import sunnySeasideMetaJson from './tracks/sunny_seaside.meta.json' with { type: 'json' };
import neonCityMetaJson from './tracks/neon_city.meta.json' with { type: 'json' };
import forestTrailMetaJson from './tracks/forest_trail.meta.json' with { type: 'json' };
import snowVillageMetaJson from './tracks/snow_village.meta.json' with { type: 'json' };
import desertCanyonMetaJson from './tracks/desert_canyon.meta.json' with { type: 'json' };
import skyParkMetaJson from './tracks/sky_park.meta.json' with { type: 'json' };
import shenzhenBayMetaJson from './tracks/shenzhen_bay.meta.json' with { type: 'json' };
import waterParkMetaJson from './tracks/water_park.meta.json' with { type: 'json' };
import westLakeMetaJson from './tracks/west_lake.meta.json' with { type: 'json' };
import toyFactoryMetaJson from './tracks/toy_factory.meta.json' with { type: 'json' };
import spaceColonyMetaJson from './tracks/space_colony.meta.json' with { type: 'json' };

import type { TrackMeta } from '../track/spline.js';

export interface VehicleCatalogEntry {
  id: string;
  displayName: string;
  modelUrl: string;
  manifestUrl: string;
  triangles: number;
  /** Hidden dev/graybox vehicle (not shown in the lobby selector). */
  hidden?: boolean;
}

export interface TrackCatalogEntry {
  id: string;
  displayName: string;
  modelUrl: string;
  metaUrl: string;
  totalLength: number;
  defaultLaps: number;
  skyPreset: string;
  /** Hidden dev/test track (not shown in the lobby track selector). */
  hidden?: boolean;
}

export interface PropCatalogEntry {
  id: string;
  modelUrl: string;
}

export interface AssetCatalog {
  schemaVersion: number;
  generatedAt: string;
  vehicles: VehicleCatalogEntry[];
  tracks: TrackCatalogEntry[];
  props: {
    items: PropCatalogEntry[];
    hats: PropCatalogEntry[];
    decor: PropCatalogEntry[];
  };
}

const CATALOG = catalogJson as unknown as AssetCatalog;

const TRACK_METAS: Record<string, TrackMeta> = {
  graybox_oval: grayboxOvalMetaJson as unknown as TrackMeta,
  sunny_seaside: sunnySeasideMetaJson as unknown as TrackMeta,
  neon_city: neonCityMetaJson as unknown as TrackMeta,
  forest_trail: forestTrailMetaJson as unknown as TrackMeta,
  snow_village: snowVillageMetaJson as unknown as TrackMeta,
  desert_canyon: desertCanyonMetaJson as unknown as TrackMeta,
  sky_park: skyParkMetaJson as unknown as TrackMeta,
  shenzhen_bay: shenzhenBayMetaJson as unknown as TrackMeta,
  water_park: waterParkMetaJson as unknown as TrackMeta,
  west_lake: westLakeMetaJson as unknown as TrackMeta,
  toy_factory: toyFactoryMetaJson as unknown as TrackMeta,
  space_colony: spaceColonyMetaJson as unknown as TrackMeta,
};

/** List of track ids bundled with static metadata loaders. */
export const STATIC_TRACK_IDS: readonly string[] = Object.keys(TRACK_METAS);

/** Return the parsed asset catalog (schemaVersion 1). */
export function getCatalog(): AssetCatalog {
  return CATALOG;
}

/** Return parsed track metadata by id; throws for unknown tracks. */
export function getTrackMeta(trackId: string): TrackMeta {
  if (!Object.hasOwn(TRACK_METAS, trackId)) {
    throw new Error(
      `Unknown track id "${trackId}" (available: ${Object.keys(TRACK_METAS).join(', ')})`,
    );
  }
  return TRACK_METAS[trackId];
}
