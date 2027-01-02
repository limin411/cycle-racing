/**
 * Cycle Racing v2.0 asset metadata & collider manifest types.
 * Zero DOM / Node runtime dependencies.
 */

export type SurfaceTag =
  | 'asphalt'
  | 'concrete'
  | 'sand'
  | 'grass'
  | 'snow'
  | 'ice'
  | 'water_shallow'
  | 'boost_pad'
  | 'ramp'
  | 'conveyor_fwd'
  | 'conveyor_rev'
  | 'mud'
  | 'metal'
  | 'wood'
  | 'dirt'
  | 'offtrack';

export interface ColliderMeshRecord {
  name: string;
  surfaceTag: SurfaceTag;
  /** 'world' = static ground/track/wall, 'sensor' = trigger volume, 'hazard' = slowing/bouncy surface. */
  kind: 'world' | 'sensor' | 'hazard';
  vertices: Float32Array;
  indices: Uint32Array;
}

export interface ColliderJsonMesh {
  name: string;
  surfaceTag: SurfaceTag;
  kind: 'world' | 'sensor' | 'hazard';
  /** Flat [x0, y0, z0, x1, y1, z1, ...] positions in Three.js Y-Up meters. */
  vertices: number[];
  /** Triangle indices [i0, i1, i2, ...]. */
  indices: number[];
}

export interface CheckpointVolume {
  order: number;
  center: [number, number, number];
  /** Local forward tangent (unit vector) at checkpoint center. */
  forward: [number, number, number];
  /** Local right vector (unit vector). */
  right: [number, number, number];
  /** Half extents along [right, up, forward] in meters. */
  halfExtents: [number, number, number];
  s: number;
}

export interface TrackColliderPack {
  schemaVersion: 2;
  trackId: string;
  generatedAt: string;
  totalLength: number;
  killY: number;
  meshes: ColliderJsonMesh[];
  checkpoints: CheckpointVolume[];
}

export interface LodTierUrls {
  lod0: string;
  lod1?: string;
  lod2?: string;
}

export interface TrackCatalogEntryV2 {
  id: string;
  displayName: string;
  modelUrl: string;
  metaUrl: string;
  colliderUrl: string;
  lods?: LodTierUrls;
  totalLength: number;
  defaultLaps: number;
  skyPreset: string;
  hdAvailable?: boolean;
  hidden?: boolean;
}

export interface VehicleCatalogEntryV2 {
  id: string;
  displayName: string;
  modelUrl: string;
  manifestUrl: string;
  lods?: LodTierUrls;
  triangles: number;
  hidden?: boolean;
}

export interface AssetCatalogV2 {
  schemaVersion: 2;
  generatedAt: string;
  vehicles: VehicleCatalogEntryV2[];
  tracks: TrackCatalogEntryV2[];
  props: {
    items: Array<{ id: string; modelUrl: string }>;
    hats: Array<{ id: string; modelUrl: string }>;
    decor: Array<{ id: string; modelUrl: string }>;
  };
}

export interface SurfacePhysicsSpec {
  grip: number;
  rollingDrag: number;
  maxSpeedMult: number;
  bounciness: number;
  conveyorSpeed?: number;
}

export const SURFACE_PHYSICS: Record<SurfaceTag, SurfacePhysicsSpec> = {
  asphalt: { grip: 1.0, rollingDrag: 0.14, maxSpeedMult: 1.0, bounciness: 0.0 },
  concrete: { grip: 0.98, rollingDrag: 0.15, maxSpeedMult: 1.0, bounciness: 0.0 },
  metal: { grip: 0.94, rollingDrag: 0.12, maxSpeedMult: 1.03, bounciness: 0.04 },
  wood: { grip: 0.92, rollingDrag: 0.16, maxSpeedMult: 0.98, bounciness: 0.02 },
  dirt: { grip: 0.84, rollingDrag: 0.24, maxSpeedMult: 0.93, bounciness: 0.02 },
  grass: { grip: 0.78, rollingDrag: 0.36, maxSpeedMult: 0.82, bounciness: 0.0 },
  sand: { grip: 0.72, rollingDrag: 0.42, maxSpeedMult: 0.78, bounciness: 0.0 },
  snow: { grip: 0.68, rollingDrag: 0.28, maxSpeedMult: 0.9, bounciness: 0.0 },
  ice: { grip: 0.28, rollingDrag: 0.06, maxSpeedMult: 1.04, bounciness: 0.0 },
  water_shallow: { grip: 0.64, rollingDrag: 0.5, maxSpeedMult: 0.72, bounciness: 0.0 },
  mud: { grip: 0.5, rollingDrag: 0.68, maxSpeedMult: 0.62, bounciness: 0.0 },
  offtrack: { grip: 0.65, rollingDrag: 0.48, maxSpeedMult: 0.7, bounciness: 0.0 },
  boost_pad: { grip: 1.05, rollingDrag: 0.05, maxSpeedMult: 1.38, bounciness: 0.0 },
  ramp: { grip: 1.02, rollingDrag: 0.08, maxSpeedMult: 1.08, bounciness: 0.0 },
  conveyor_fwd: { grip: 1.0, rollingDrag: 0.08, maxSpeedMult: 1.24, bounciness: 0.0, conveyorSpeed: 8.5 },
  conveyor_rev: { grip: 1.0, rollingDrag: 0.14, maxSpeedMult: 0.95, bounciness: 0.0, conveyorSpeed: -6.5 },
};

export function inferSurfaceTag(materialOrMeshName: string, trackId?: string): SurfaceTag {
  const n = materialOrMeshName.toLowerCase();
  if (n.includes('boostpad') || n.includes('boost_pad')) return 'boost_pad';
  if (n.includes('ramp')) return 'ramp';
  if (n.includes('conveyor_rev') || n.includes('belt_rev')) return 'conveyor_rev';
  if (n.includes('conveyor') || n.includes('belt')) return 'conveyor_fwd';
  if (n.includes('mud')) return 'mud';
  if (n.includes('ice')) return 'ice';
  if (n.includes('snow')) return 'snow';
  if (n.includes('sand') || n.includes('desert')) return 'sand';
  if (n.includes('water') || n.includes('shallow') || n.includes('puddle')) return 'water_shallow';
  if (n.includes('grass') || n.includes('lawn') || n.includes('turf')) return 'grass';
  if (n.includes('wood') || n.includes('plank') || n.includes('deck')) return 'wood';
  if (n.includes('metal') || n.includes('steel') || n.includes('hangar')) return 'metal';
  if (n.includes('concrete') || n.includes('paver') || n.includes('granite')) return 'concrete';
  if (n.includes('dirt') || n.includes('trail') || n.includes('soil')) return 'dirt';
  if (n.includes('road') || n.includes('asphalt') || n.includes('track')) {
    if (trackId === 'forest_trail') return 'dirt';
    if (trackId === 'snow_village') return 'snow';
    if (trackId === 'space_colony') return 'metal';
    return 'asphalt';
  }
  return 'concrete';
}
