/**
 * Real 60 Hz Rapier 3D WASM rigid-body physics simulation for Cycle Racing v2.
 *
 * Features:
 * - Loads per-track `collider.json` trimesh geometry with `surfaceTag` lookup.
 * - Free 3D dynamic rigid bodies per racer with 4-point raycast suspension springs.
 * - Auto-upright PD torque + anti-stuck recovery (real air/tumble/knockback on hits,
 *   yet accessible for 10-second party play on phones & PCs).
 * - Surface-dependent grip/drag/conveyor forces (asphalt/dirt/snow/ice/sand/grass/mud).
 * - 3D OBB checkpoint progression + killY / off-track respawn recovery.
 * - Native Rapier collision groups supporting `ghost_soda` pass-through.
 * - Full item/hazard pool (16 party items + 8 mecha exclusive items).
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  type CheckpointVolume,
  GROUPS_RACER_GHOST,
  GROUPS_RACER_NORMAL,
  GROUPS_WORLD_STATIC,
  getRapierEquilibriumRideHeight,
  getRapierMaxRayDist,
  getRapierVehicleTuning,
  getTrackMeta,
  LANE_AIR_RESPONSE_MULT,
  LANE_EDGE_RETURN_SPEED,
  LANE_EDGE_SOFT_ZONE,
  LANE_HEADING_GAIN,
  LANE_HOLD_GAIN,
  LANE_HOLD_LEAD_SEC,
  LANE_HOLD_MAX_SPEED,
  LANE_HOLD_RESPONSE_MULT,
  LANE_LAT_RESPONSE,
  LANE_MAX_LAT_SPEED,
  LANE_MAX_SLIP_RAD,
  LANE_MAX_YAW_CORRECTION,
  LANE_REVERSE_RESPONSE_BASE,
  LANE_REVERSE_RESPONSE_GAIN,
  LANE_SLIP_REF_SPEED,
  LANE_STEER_DEADZONE,
  LANE_YAW_RESPONSE,
  type LayoutVariant,
  type MutatorId,
  RAMP_LAUNCH_VY,
  RAPIER_FIXED_DT,
  RAPIER_LAUNCH_GRACE_SEC,
  resolveRapierTrackGravity,
  rollItem,
  rollItemForTrack,
  rollMechaItem,
  SPACE_TRACK_ID,
  SURFACE_PHYSICS,
  type SurfaceTag,
  type TrackColliderPack,
  type TrackMeta,
} from '@cycle-racing/shared';
import RAPIER from '@dimforge/rapier3d-compat';

let rapierInitPromise: Promise<void> | null = null;

/** Racer hull: rounded-edge radius and upward offset above the body origin (m). */
const RACER_HULL_BORDER = 0.12;
const RACER_HULL_LIFT = 0.2;

export function ensureRapierInitialized(): Promise<void> {
  if (!rapierInitPromise) {
    rapierInitPromise = RAPIER.init();
  }
  return rapierInitPromise!;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface Quat {
  x: number;
  y: number;
  z: number;
  w: number;
}

export interface RacerInputState {
  seq: number;
  throttle: number;
  brake: number;
  steer: number;
  boost: boolean;
  hop: boolean;
  useItemSlot?: 0 | 1 | null;
}

export interface SimRacerBody {
  id: string;
  isAi: boolean;
  vehicleId: string;
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
  lastInput: RacerInputState;
  progressS: number;
  lap: number;
  nextCheckpoint: number;
  rank: number;
  grounded: boolean;
  surfaceTag: SurfaceTag;
  compression: number;
  boostEnergy: number;
  boosting: boolean;
  boostPadTimer: number;
  shieldTimer: number;
  ifieldTimer: number;
  spinTimer: number;
  stallTimer: number;
  ghostTimer: number;
  stealthTimer: number;
  transAmTimer: number;
  empBlockTimer: number;
  uprightDownTimer: number;
  hopCooldown: number;
  stuckTimer: number;
  drafting: boolean;
  wrongWay: boolean;
  heldItem: string;
  heldItemCharges: number;
  heldItem2: string;
  heldItem2Charges: number;
  posture: string;
  finished: boolean;
  finishTimeMs: number;
  lapStartMs: number;
  bestLapMs: number;
  maxSpeedKmh: number;
  airTimeSec: number;
  lastSafePos: Vec3;
  lastSafeYaw: number;
  /** Cached nearest track sample index (-1 = unknown, forces a full scan). */
  trackIdx: number;
  /** Lateral lane offset held while steering is released (NaN = recapture). */
  laneD: number;
  /** Whether the racer was actively steering on the previous step (for release lead). */
  wasLaneSteering: boolean;
  /** Remaining launch ghosting time (s) so packed riders can steer off the grid cleanly. */
  launchGraceTimer: number;
  /** Latest signed lateral offset from the track centerline (m, + = right). */
  laneOffset: number;
  /** Whether any suspension ray was riding a jump ramp last step. */
  onRamp: boolean;
}

/** Track-relative frame nearest to a racer (flat XZ, travel-direction aware). */
export interface TrackFrameNear {
  idx: number;
  pos: Vec3;
  /** Unit travel direction along the track (XZ). */
  fwd: Vec3;
  /** Unit screen-right direction (fwd x up = (-fz, 0, fx)). */
  right: Vec3;
  /** Heading of `fwd` as atan2(x, z). */
  yaw: number;
  /** Track heading change per metre travelled (rad/m). */
  yawPerM: number;
  /** Distance from centerline to the outer shoulder edge (m). */
  halfWall: number;
}

function wrapAngle(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

function clampNum(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

export interface SimHazard {
  id: string;
  kind: string;
  ownerId: string;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  radius: number;
  ttl: number;
}

export interface SimItemBox {
  id: string;
  x: number;
  y: number;
  z: number;
  active: boolean;
  respawnTimer: number;
}

export interface PhysicsEvent {
  kind: string;
  playerId?: string;
  victimId?: string;
  itemId?: string;
  x?: number;
  y?: number;
  z?: number;
  lap?: number;
  timeMs?: number;
}

function quatRotateVec(q: Quat, v: Vec3): Vec3 {
  const tx = 2 * (q.y * v.z - q.z * v.y);
  const ty = 2 * (q.z * v.x - q.x * v.z);
  const tz = 2 * (q.x * v.y - q.y * v.x);
  return {
    x: v.x + q.w * tx + (q.y * tz - q.z * ty),
    y: v.y + q.w * ty + (q.z * tx - q.x * tz),
    z: v.z + q.w * tz + (q.x * ty - q.y * tx),
  };
}

function quatFromYaw(yaw: number): Quat {
  const h = yaw * 0.5;
  return { x: 0, y: Math.sin(h), z: 0, w: Math.cos(h) };
}

function vecCross(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

function vecDot(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function vecLen(v: Vec3): number {
  return Math.hypot(v.x, v.y, v.z);
}

const COLLIDER_CACHE = new Map<string, TrackColliderPack>();

export function loadTrackColliderPack(trackId: string, assetsDir: string): TrackColliderPack | null {
  const key = `${assetsDir}::${trackId}`;
  const cached = COLLIDER_CACHE.get(key);
  if (cached) return cached;
  const candidate = path.join(assetsDir, 'tracks', trackId, 'collider.json');
  if (!fs.existsSync(candidate)) return null;
  const parsed = JSON.parse(fs.readFileSync(candidate, 'utf8')) as TrackColliderPack;
  COLLIDER_CACHE.set(key, parsed);
  return parsed;
}

export interface RapierTrackWorldOptions {
  trackId: string;
  assetsDir: string;
  laps: number;
  fairStats: boolean;
  itemsEnabled: boolean;
  rubberBandEnabled: boolean;
  layoutVariant: LayoutVariant;
  mutators: MutatorId[];
}

export class RapierTrackWorld {
  readonly trackId: string;
  readonly meta: TrackMeta;
  readonly colliderPack: TrackColliderPack | null;
  readonly world: RAPIER.World;
  readonly racers = new Map<string, SimRacerBody>();
  readonly hazards = new Map<string, SimHazard>();
  readonly itemBoxes = new Map<string, SimItemBox>();
  readonly events: PhysicsEvent[] = [];

  private readonly colliderSurfaceMap = new Map<number, SurfaceTag>();
  private readonly rampColliderHandles = new Set<number>();
  private readonly checkpoints: CheckpointVolume[];
  private readonly laps: number;
  private readonly fairStats: boolean;
  private readonly itemsEnabled: boolean;
  private readonly rubberBandEnabled: boolean;
  private readonly layoutVariant: LayoutVariant;
  private readonly mutators: Set<MutatorId>;
  private readonly gravityY: number;
  private readonly killY: number;
  private nextHazardSeq = 1;
  private elapsedMs = 0;

  constructor(options: RapierTrackWorldOptions) {
    this.trackId = options.trackId;
    this.meta = getTrackMeta(options.trackId);
    this.colliderPack = loadTrackColliderPack(options.trackId, options.assetsDir);
    this.laps = Math.max(1, options.laps);
    this.fairStats = options.fairStats;
    this.itemsEnabled = options.itemsEnabled;
    this.rubberBandEnabled = options.rubberBandEnabled;
    this.layoutVariant = options.layoutVariant;
    this.mutators = new Set(options.mutators);
    this.killY = this.colliderPack?.killY ?? -30;
    this.checkpoints = this.colliderPack?.checkpoints ?? [];

    this.gravityY = resolveRapierTrackGravity(this.trackId, options.mutators);
    this.world = new RAPIER.World({ x: 0, y: this.gravityY, z: 0 });
    this.world.timestep = RAPIER_FIXED_DT;

    this.buildStaticWorld();
    this.spawnItemBoxes();
  }

  private buildStaticWorld(): void {
    const mirrorSign = this.layoutVariant === 'mirror' ? -1 : 1;
    let builtTris = 0;

    if (this.colliderPack && this.colliderPack.meshes.length > 0) {
      for (const m of this.colliderPack.meshes) {
        if (m.vertices.length < 9 || m.indices.length < 3) continue;
        const verts = new Float32Array(m.vertices.length);
        for (let i = 0; i < m.vertices.length; i += 3) {
          verts[i] = m.vertices[i] * mirrorSign;
          verts[i + 1] = m.vertices[i + 1];
          verts[i + 2] = m.vertices[i + 2];
        }
        const indices = new Uint32Array(m.indices.length);
        for (let i = 0; i < m.indices.length; i += 3) {
          if (mirrorSign < 0) {
            indices[i] = m.indices[i];
            indices[i + 1] = m.indices[i + 2];
            indices[i + 2] = m.indices[i + 1];
          } else {
            indices[i] = m.indices[i];
            indices[i + 1] = m.indices[i + 1];
            indices[i + 2] = m.indices[i + 2];
          }
        }
        try {
          // Boost pads and jump ramps are thin single-sided decal/slope meshes: if the
          // racer box physically collides with their edges it gets flipped (pads) or
          // walled (ramp back/side edges). Make them sensors so only the suspension
          // rays see them (boost detection + ramp ride/launch handled in stepRacer).
          const passThrough = m.surfaceTag === 'boost_pad' || m.surfaceTag === 'ramp';
          const desc = RAPIER.ColliderDesc.trimesh(verts, indices, RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES)
            .setFriction(SURFACE_PHYSICS[m.surfaceTag]?.grip ?? 0.9)
            .setRestitution(SURFACE_PHYSICS[m.surfaceTag]?.bounciness ?? 0.02)
            .setSensor(passThrough)
            .setCollisionGroups(GROUPS_WORLD_STATIC);
          const col = this.world.createCollider(desc);
          this.colliderSurfaceMap.set(col.handle, m.surfaceTag);
          if (m.surfaceTag === 'ramp') this.rampColliderHandles.add(col.handle);
          builtTris += indices.length / 3;
        } catch {
          // Ignore degenerate triangles in exported mesh
        }
      }
    }

    // Fallback ribbon road floor if collider pack was missing/empty (e.g. unit tests / graybox)
    if (builtTris === 0) {
      const floor = this.world.createCollider(
        RAPIER.ColliderDesc.cuboid(1200, 0.5, 1200)
          .setTranslation(0, -0.5, 0)
          .setFriction(1.0)
          .setCollisionGroups(GROUPS_WORLD_STATIC),
      );
      this.colliderSurfaceMap.set(floor.handle, 'asphalt');
    }
  }

  private sampleAtS(s: number): { pos: Vec3; fwd: Vec3; right: Vec3; yaw: number; width: number } {
    const samples = this.meta.samples;
    if (!samples || samples.length === 0) {
      return {
        pos: { x: 0, y: 0, z: 0 },
        fwd: { x: 0, y: 0, z: 1 },
        right: { x: 1, y: 0, z: 0 },
        yaw: 0,
        width: 12,
      };
    }
    const total = this.meta.totalLength || 1;
    let wrappedS = ((s % total) + total) % total;
    if (this.layoutVariant === 'reverse') wrappedS = (total - wrappedS) % total;
    const fIdx = (wrappedS / total) * samples.length;
    const idx = Math.floor(fIdx) % samples.length;
    const smp = samples[idx] as unknown as Record<string, any>;
    const rawPos = (smp.pos ?? smp.position ?? [0, 0, 0]) as [number, number, number];
    const rawFwd = (smp.tangent ?? smp.forward ?? [0, 0, 1]) as [number, number, number];
    const mirror = this.layoutVariant === 'mirror' ? -1 : 1;
    const rev = this.layoutVariant === 'reverse' ? -1 : 1;
    const fwd: Vec3 = { x: rawFwd[0] * mirror * rev, y: rawFwd[1] * rev, z: rawFwd[2] * rev };
    const fwdHorizLen = Math.hypot(fwd.x, fwd.z) || 1;
    // Derive screen-right directly from mirrored/reversed travel tangent (fwd x up = (-fz, 0, fx))
    // so mirror tracks keep item boxes and grid slots properly aligned with the road.
    const right: Vec3 = { x: -fwd.z / fwdHorizLen, y: 0, z: fwd.x / fwdHorizLen };
    return {
      pos: { x: rawPos[0] * mirror, y: rawPos[1], z: rawPos[2] },
      fwd,
      right,
      yaw: Math.atan2(fwd.x, fwd.z),
      width: Number(smp.width) || 12,
    };
  }

  private spawnItemBoxes(): void {
    const triggers = this.meta.triggers ?? [];
    let idx = 0;
    for (const tg of triggers) {
      if ((tg.type as string) !== 'ITEM_BOX' && (tg.type as string) !== 'ITEM_ROW') continue;
      const frame = this.sampleAtS(tg.s);
      const count = (tg.type as string) === 'ITEM_ROW' ? 3 : 1;
      for (let i = 0; i < count; i += 1) {
        const lat = count === 1 ? tg.d : (i - 1) * 3.0;
        const id = `box_${idx++}`;
        this.itemBoxes.set(id, {
          id,
          x: frame.pos.x + frame.right.x * lat,
          y: frame.pos.y + 1.15,
          z: frame.pos.z + frame.right.z * lat,
          active: true,
          respawnTimer: 0,
        });
      }
    }
    // Guarantee item boxes on tracks without explicit ITEM_BOX triggers
    if (this.itemBoxes.size === 0 && this.itemsEnabled) {
      const total = this.meta.totalLength || 800;
      for (let g = 1; g <= 4; g += 1) {
        const frame = this.sampleAtS((total * g) / 5);
        for (const lat of [-3.2, 0, 3.2]) {
          const id = `box_${idx++}`;
          this.itemBoxes.set(id, {
            id,
            x: frame.pos.x + frame.right.x * lat,
            y: frame.pos.y + 1.15,
            z: frame.pos.z + frame.right.z * lat,
            active: true,
            respawnTimer: 0,
          });
        }
      }
    }
  }

  addRacer(id: string, vehicleId: string, gridSlot: number, isAi: boolean): SimRacerBody {
    const tuning = getRapierVehicleTuning(vehicleId, this.fairStats);
    const row = Math.floor(gridSlot / 4);
    const col = gridSlot % 4;
    const lat = (col - 1.5) * 2.1;
    const startS = Math.max(0, this.meta.totalLength - 4 - row * 3.0);
    const frame = this.sampleAtS(startS);
    const eqHeight = getRapierEquilibriumRideHeight(tuning, this.gravityY);
    const spawnPos: Vec3 = {
      x: frame.pos.x + frame.right.x * lat,
      y: frame.pos.y + eqHeight + 0.06,
      z: frame.pos.z + frame.right.z * lat,
    };

    const bodyDesc = RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(spawnPos.x, spawnPos.y, spawnPos.z)
      .setRotation(quatFromYaw(frame.yaw))
      .setLinearDamping(0.28)
      .setAngularDamping(2.6)
      .setGravityScale(tuning.gravityScale)
      .setCcdEnabled(true);
    const body = this.world.createRigidBody(bodyDesc);
    // Rounded hull raised a little above the body origin: the box bottom used to
    // ride only ~0.14 m above the road, so crests/kerbs caught its sharp edges and
    // flipped riders. Mass properties stay centred on the body origin so the
    // suspension/self-righting balance is unchanged.
    const [hx, hy, hz] = tuning.halfExtents;
    const border = Math.min(RACER_HULL_BORDER, hx * 0.5, hy * 0.5);
    const m = tuning.massKg;
    const colDesc = RAPIER.ColliderDesc.roundCuboid(hx - border, hy - border, hz - border, border)
      .setTranslation(0, RACER_HULL_LIFT, 0)
      .setMassProperties(
        m,
        { x: 0, y: -RACER_HULL_LIFT, z: 0 },
        {
          x: (m / 3) * (hy * hy + hz * hz),
          y: (m / 3) * (hx * hx + hz * hz),
          z: (m / 3) * (hx * hx + hy * hy),
        },
        { x: 0, y: 0, z: 0, w: 1 },
      )
      .setFriction(0.18)
      .setRestitution(0.12)
      .setCollisionGroups(GROUPS_RACER_GHOST);
    const collider = this.world.createCollider(colDesc, body);

    const racer: SimRacerBody = {
      id,
      isAi,
      vehicleId,
      body,
      collider,
      lastInput: { seq: 0, throttle: 0, brake: 0, steer: 0, boost: false, hop: false },
      progressS: 0,
      lap: 1,
      nextCheckpoint: 1,
      rank: gridSlot + 1,
      grounded: true,
      surfaceTag: 'asphalt',
      compression: 0,
      boostEnergy: 45,
      boosting: false,
      boostPadTimer: 0,
      shieldTimer: 0,
      ifieldTimer: 0,
      spinTimer: 0,
      stallTimer: 0,
      ghostTimer: 0,
      stealthTimer: 0,
      transAmTimer: 0,
      empBlockTimer: 0,
      uprightDownTimer: 0,
      hopCooldown: 0,
      stuckTimer: 0,
      drafting: false,
      wrongWay: false,
      heldItem: '',
      heldItemCharges: 0,
      heldItem2: '',
      heldItem2Charges: 0,
      posture: 'sit',
      finished: false,
      finishTimeMs: 0,
      lapStartMs: 0,
      bestLapMs: 0,
      maxSpeedKmh: 0,
      airTimeSec: 0,
      lastSafePos: { ...spawnPos },
      lastSafeYaw: frame.yaw,
      trackIdx: -1,
      laneD: Number.NaN,
      wasLaneSteering: false,
      launchGraceTimer: RAPIER_LAUNCH_GRACE_SEC,
      laneOffset: 0,
      onRamp: false,
    };
    this.racers.set(id, racer);
    return racer;
  }

  removeRacer(id: string): void {
    const r = this.racers.get(id);
    if (!r) return;
    this.world.removeRigidBody(r.body);
    this.racers.delete(id);
  }

  setInput(id: string, input: RacerInputState): void {
    const r = this.racers.get(id);
    if (!r) return;
    r.lastInput = input;
    if (input.useItemSlot === 0 || input.useItemSlot === 1) {
      this.activateItemSlot(r, input.useItemSlot);
      r.lastInput.useItemSlot = null;
    }
  }

  grantItem(r: SimRacerBody, itemId: string, charges = 1): void {
    if (!r.heldItem) {
      r.heldItem = itemId;
      r.heldItemCharges = charges;
    } else if (!r.heldItem2) {
      r.heldItem2 = itemId;
      r.heldItem2Charges = charges;
    }
    this.events.push({ kind: 'item_pickup', playerId: r.id, itemId });
  }

  private activateItemSlot(r: SimRacerBody, slot: 0 | 1): void {
    const itemId = slot === 0 ? r.heldItem : r.heldItem2;
    if (!itemId) return;
    if (slot === 0) {
      r.heldItemCharges = Math.max(0, r.heldItemCharges - 1);
      if (r.heldItemCharges === 0) r.heldItem = '';
    } else {
      r.heldItem2Charges = Math.max(0, r.heldItem2Charges - 1);
      if (r.heldItem2Charges === 0) r.heldItem2 = '';
    }

    const p = r.body.translation();
    const q = r.body.rotation();
    const fwd = quatRotateVec(q, { x: 0, y: 0, z: 1 });
    this.events.push({ kind: 'item_use', playerId: r.id, itemId, x: p.x, y: p.y, z: p.z });

    switch (itemId) {
      case 'energy_drink':
      case 'triple_drink':
      case 'magnet_confetti':
      case 'sugar_pulse':
        r.boostEnergy = Math.min(100, r.boostEnergy + 48);
        r.boostPadTimer = Math.max(r.boostPadTimer, 1.35);
        break;
      case 'aero_shield':
        r.shieldTimer = 4.5;
        break;
      case 'ifield_shield':
        r.ifieldTimer = 5.5;
        break;
      case 'ghost_soda':
        r.ghostTimer = 3.5;
        r.collider.setCollisionGroups(GROUPS_RACER_GHOST);
        break;
      case 'stealth_mirage':
        r.stealthTimer = 4.0;
        break;
      case 'trans_am':
        r.transAmTimer = 5.0;
        r.boostEnergy = 100;
        break;
      case 'spring_pad':
        r.body.applyImpulse({ x: 0, y: r.body.mass() * 9.5, z: 0 }, true);
        break;
      case 'banana_peel':
      case 'mud_slick':
      case 'decoy_box':
      case 'space_mine':
      case 'gravity_well': {
        const hx = p.x - fwd.x * 2.6;
        const hz = p.z - fwd.z * 2.6;
        const hy = this.groundYAt(hx, p.y, hz, r.collider);
        this.spawnHazard(itemId, r.id, hx, hy, hz, 0, 0, 0, 18);
        break;
      }
      case 'traffic_cone':
      case 'hyper_bazooka':
      case 'funnel_barrage': {
        const hx = p.x + fwd.x * 2.8;
        const hz = p.z + fwd.z * 2.8;
        const groundY = this.groundYAt(hx, p.y, hz, r.collider);
        const hy = itemId === 'traffic_cone' ? groundY : groundY + 0.85;
        this.spawnHazard(
          itemId,
          r.id,
          hx,
          hy,
          hz,
          fwd.x * (itemId === 'hyper_bazooka' ? 42 : 28),
          itemId === 'hyper_bazooka' ? 1.5 : 0,
          fwd.z * (itemId === 'hyper_bazooka' ? 42 : 28),
          itemId === 'hyper_bazooka' ? 4.5 : 6.0,
        );
        break;
      }
      case 'mega_bump':
      case 'crosswind_gust':
      case 'peloton_bell':
      case 'emp_pulse':
        for (const other of this.racers.values()) {
          if (other.id === r.id) continue;
          const op = other.body.translation();
          const dist = Math.hypot(op.x - p.x, op.z - p.z);
          if (dist < (itemId === 'emp_pulse' ? 28 : 16)) {
            if (other.shieldTimer > 0 || other.ifieldTimer > 0) {
              other.shieldTimer = 0;
              this.events.push({ kind: 'shield_break', playerId: other.id });
            } else if (itemId === 'emp_pulse') {
              other.empBlockTimer = 3.0;
              other.stallTimer = 1.2;
            } else if (itemId === 'mega_bump') {
              const nx = (op.x - p.x) / Math.max(0.1, dist);
              const nz = (op.z - p.z) / Math.max(0.1, dist);
              other.uprightDownTimer = 0.6;
              other.body.applyImpulse(
                {
                  x: nx * other.body.mass() * 14,
                  y: other.body.mass() * 6.5,
                  z: nz * other.body.mass() * 14,
                },
                true,
              );
              other.body.applyTorqueImpulse({ x: 8, y: 12, z: -6 }, true);
            } else {
              other.body.applyImpulse({ x: other.body.mass() * 8, y: 0, z: 0 }, true);
            }
          }
        }
        break;
      default:
        break;
    }
  }

  private groundYAt(x: number, refY: number, z: number, excludeCollider?: RAPIER.Collider): number {
    const hit = this.world.castRayAndGetNormal(
      new RAPIER.Ray({ x, y: refY + 1.5, z }, { x: 0, y: -1, z: 0 }),
      8,
      true,
      RAPIER.QueryFilterFlags.EXCLUDE_SENSORS,
      GROUPS_RACER_NORMAL,
      excludeCollider,
    );
    return hit ? refY + 1.5 - hit.timeOfImpact : refY;
  }

  private spawnHazard(
    kind: string,
    ownerId: string,
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    ttl: number,
  ): void {
    const id = `hz_${this.nextHazardSeq++}`;
    this.hazards.set(id, {
      id,
      kind,
      ownerId,
      x,
      y,
      z,
      vx,
      vy,
      vz,
      radius: this.mutators.has('giant_hazards') ? 1.8 : kind === 'mud_slick' ? 2.2 : 1.0,
      ttl,
    });
  }

  /** Step one fixed 60 Hz simulation tick. */
  step(dt: number = RAPIER_FIXED_DT, racing: boolean = true): void {
    this.events.length = 0;
    if (racing) this.elapsedMs += dt * 1000;

    // Update item boxes respawn
    for (const box of this.itemBoxes.values()) {
      if (!box.active) {
        box.respawnTimer -= dt;
        if (box.respawnTimer <= 0) box.active = true;
      }
    }

    // Update moving hazards & projectiles
    for (const [id, hz] of this.hazards) {
      hz.ttl -= dt;
      hz.x += hz.vx * dt;
      hz.y += hz.vy * dt;
      hz.z += hz.vz * dt;
      if (hz.ttl <= 0) this.hazards.delete(id);
    }

    const totalRacers = Math.max(1, this.racers.size);
    for (const r of this.racers.values()) {
      this.stepRacer(r, dt, racing, totalRacers);
    }

    this.world.step();

    if (racing) {
      this.updateProgressAndRanks();
      this.checkPickupsAndHazards();
    }
  }

  private stepRacer(r: SimRacerBody, dt: number, racing: boolean, totalRacers: number): void {
    const tuning = getRapierVehicleTuning(r.vehicleId, this.fairStats);
    const mass = r.body.mass();
    const pos = r.body.translation();
    const rot = r.body.rotation();
    const linVel = r.body.linvel();
    const angVel = r.body.angvel();

    // Timers
    r.boostPadTimer = Math.max(0, r.boostPadTimer - dt);
    r.shieldTimer = Math.max(0, r.shieldTimer - dt);
    r.ifieldTimer = Math.max(0, r.ifieldTimer - dt);
    r.spinTimer = Math.max(0, r.spinTimer - dt);
    r.stallTimer = Math.max(0, r.stallTimer - dt);
    r.uprightDownTimer = Math.max(0, r.uprightDownTimer - dt);
    r.hopCooldown = Math.max(0, r.hopCooldown - dt);
    r.stealthTimer = Math.max(0, r.stealthTimer - dt);
    r.transAmTimer = Math.max(0, r.transAmTimer - dt);
    r.empBlockTimer = Math.max(0, r.empBlockTimer - dt);
    if (r.ghostTimer > 0) {
      r.ghostTimer = Math.max(0, r.ghostTimer - dt);
    }
    if (racing && r.launchGraceTimer > 0) {
      r.launchGraceTimer = Math.max(0, r.launchGraceTimer - dt);
    }
    if (r.ghostTimer === 0 && r.launchGraceTimer === 0) {
      r.collider.setCollisionGroups(GROUPS_RACER_NORMAL);
    }

    // Local frame basis
    const right = quatRotateVec(rot, { x: 1, y: 0, z: 0 });
    const up = quatRotateVec(rot, { x: 0, y: 1, z: 0 });
    const fwd = quatRotateVec(rot, { x: 0, y: 0, z: 1 });

    // 4-point raycast suspension
    const offsets = [
      { x: -tuning.halfExtents[0] * 0.75, z: tuning.halfExtents[2] * 0.78 },
      { x: tuning.halfExtents[0] * 0.75, z: tuning.halfExtents[2] * 0.78 },
      { x: -tuning.halfExtents[0] * 0.75, z: -tuning.halfExtents[2] * 0.78 },
      { x: tuning.halfExtents[0] * 0.75, z: -tuning.halfExtents[2] * 0.78 },
    ];
    const maxRayDist = getRapierMaxRayDist(tuning);
    let hits = 0;
    let sumComp = 0;
    let groundNormal: Vec3 = { x: 0, y: 1, z: 0 };
    let detectedSurface: SurfaceTag = 'asphalt';
    let rampHits = 0;
    let rampNormal: Vec3 | null = null;

    // Decide ramp riding from the body centre: clipping a ramp's side edge with one
    // wheel pair must not lever the bike into a roll, and a ramp approached from
    // its tall back side (reverse layout / wrong way) is ignored entirely.
    let centerOnRamp = false;
    if (this.rampColliderHandles.size > 0) {
      const cHit = this.world.castRayAndGetNormal(
        new RAPIER.Ray(pos, { x: -up.x, y: -up.y, z: -up.z }),
        maxRayDist,
        true,
        undefined,
        GROUPS_RACER_NORMAL,
        r.collider,
        undefined,
        (c) => this.rampColliderHandles.has(c.handle),
      );
      if (cHit) {
        const moving = Math.abs(linVel.x) + Math.abs(linVel.z) > 1;
        const travelX = moving ? linVel.x : fwd.x;
        const travelZ = moving ? linVel.z : fwd.z;
        const tLen = Math.hypot(travelX, travelZ) || 1;
        const descending = (cHit.normal.x * travelX + cHit.normal.z * travelZ) / tLen > 0.02;
        centerOnRamp = !descending || r.onRamp;
      }
    }

    for (const off of offsets) {
      const origin = {
        x: pos.x + right.x * off.x + fwd.x * off.z,
        y: pos.y + right.y * off.x + fwd.y * off.z,
        z: pos.z + right.z * off.x + fwd.z * off.z,
      };
      const ray = new RAPIER.Ray(origin, { x: -up.x, y: -up.y, z: -up.z });
      let hit = this.world.castRayAndGetNormal(
        ray,
        maxRayDist,
        true,
        undefined,
        GROUPS_RACER_NORMAL,
        r.collider,
      );
      if (hit && this.rampColliderHandles.has(hit.collider.handle)) {
        if (centerOnRamp) {
          rampHits += 1;
          rampNormal = hit.normal;
        } else {
          hit = this.world.castRayAndGetNormal(
            ray,
            maxRayDist,
            true,
            undefined,
            GROUPS_RACER_NORMAL,
            r.collider,
            undefined,
            (c) => !this.rampColliderHandles.has(c.handle),
          );
        }
      }
      if (hit) {
        hits += 1;
        const dist = hit.timeOfImpact;
        const comp = Math.max(0, maxRayDist - dist) / maxRayDist;
        sumComp += comp;
        const vAlongUp = vecDot(linVel, up);
        const springForce =
          (comp * tuning.suspensionStiffness - vAlongUp * tuning.suspensionDamping) * (mass / 4);
        if (springForce > 0) {
          r.body.applyImpulseAtPoint(
            { x: up.x * springForce * dt, y: up.y * springForce * dt, z: up.z * springForce * dt },
            origin,
            true,
          );
        }
        groundNormal = hit.normal;
        const surf = this.colliderSurfaceMap.get(hit.collider.handle);
        if (surf) detectedSurface = surf;
      }
    }

    r.grounded = hits > 0;
    r.compression = hits > 0 ? sumComp / hits : 0;
    // Ramp launch (v1 parity): leaving the ramp lip while riding forwards pops the
    // rider into a consistent arc instead of relying on suspension spring chaos.
    const onRampNow = rampHits > 0;
    // Ride the (pass-through) ramp slope like a solid surface: suspension springs
    // alone cannot climb a 1 m ramp at racing speed, so enforce the slope's climb rate.
    if (onRampNow && rampNormal && rampNormal.y > 0.3) {
      const horiz = Math.hypot(linVel.x, linVel.z);
      if (horiz > 1) {
        const rise = -(rampNormal.x * linVel.x + rampNormal.z * linVel.z) / rampNormal.y;
        const lv = r.body.linvel();
        if (rise > lv.y) r.body.setLinvel({ x: lv.x, y: rise, z: lv.z }, true);
      }
    }
    if (r.onRamp && !onRampNow) {
      const fwdFlat = linVel.x * fwd.x + linVel.z * fwd.z;
      const lv = r.body.linvel();
      if (fwdFlat > 4 && lv.y < RAMP_LAUNCH_VY) {
        r.body.setLinvel({ x: lv.x, y: RAMP_LAUNCH_VY, z: lv.z }, true);
      }
    }
    r.onRamp = onRampNow;
    if (r.grounded) {
      r.surfaceTag = this.mutators.has('all_ice') ? 'ice' : detectedSurface;
      if (up.y > 0.72) {
        r.lastSafePos = { x: pos.x, y: pos.y + 0.6, z: pos.z };
        r.lastSafeYaw = Math.atan2(fwd.x, fwd.z);
      }
    } else {
      r.airTimeSec += dt;
    }

    // Auto-upright PD restoring torque (keeps party riding effortless unless knocked flying)
    if (r.uprightDownTimer <= 0) {
      const targetUp: Vec3 = {
        x: r.grounded ? groundNormal.x * 0.35 : 0,
        y: 1,
        z: r.grounded ? groundNormal.z * 0.35 : 0,
      };
      const tLen = vecLen(targetUp) || 1;
      const nTarget = { x: targetUp.x / tLen, y: targetUp.y / tLen, z: targetUp.z / tLen };
      const axisErr = vecCross(up, nTarget);
      const tx = axisErr.x * tuning.uprightKp - angVel.x * tuning.uprightKd;
      const tz = axisErr.z * tuning.uprightKp - angVel.z * tuning.uprightKd;
      // Stronger self-righting while airborne (ramp jumps / hops) and an anti-tip
      // assist once leaning past ~45° (pack pile-ups), unless knocked flying.
      const tipAssist = up.y < 0.7 ? 6 : r.grounded ? 1 : 4;
      const uprightScale = mass * 0.04 * tipAssist * dt;
      r.body.applyTorqueImpulse({ x: tx * uprightScale, y: 0, z: tz * uprightScale }, true);
    }

    // Respawn if fell off edge / below killY / dropped far below last safe elevation / stuck
    const speedHoriz = Math.hypot(linVel.x, linVel.z);
    if (pos.y < this.killY || pos.y < r.lastSafePos.y - 7.5) {
      this.respawnRacer(r);
      return;
    }
    if (racing && !r.finished && (up.y < 0.25 || (r.lastInput.throttle > 0.5 && speedHoriz < 0.4))) {
      r.stuckTimer += dt;
      if (r.stuckTimer > 1.8) {
        this.respawnRacer(r);
        return;
      }
    } else {
      r.stuckTimer = 0;
    }

    if (!racing) {
      // Hold racers cleanly on the start grid during lobby/countdown while preserving
      // the live vertical velocity produced by this step's suspension impulses.
      const liveVel = r.body.linvel();
      r.body.setLinvel({ x: 0, y: liveVel.y, z: 0 }, true);
      r.posture = 'sit';
      return;
    }

    const inp = r.lastInput;
    const surfSpec = SURFACE_PHYSICS[r.surfaceTag] ?? SURFACE_PHYSICS.asphalt;
    const wantsBoost = (inp.boost || r.boostPadTimer > 0 || r.transAmTimer > 0) && r.empBlockTimer <= 0;
    if (wantsBoost && (r.boostEnergy > 1 || r.boostPadTimer > 0 || r.transAmTimer > 0)) {
      r.boosting = true;
      if (r.boostPadTimer <= 0 && r.transAmTimer <= 0) {
        r.boostEnergy = Math.max(0, r.boostEnergy - dt * 28);
      }
    } else {
      r.boosting = false;
      r.boostEnergy = Math.min(100, r.boostEnergy + dt * (this.mutators.has('turbo_boost') ? 22 : 9));
    }

    if (r.surfaceTag === 'boost_pad') {
      r.boostPadTimer = Math.max(r.boostPadTimer, 0.9);
      this.events.push({ kind: 'boost_pad', playerId: r.id });
    }

    // Hop (free bunny-hop dodge on short cooldown)
    if (inp.hop && r.grounded && r.hopCooldown <= 0) {
      r.body.applyImpulse({ x: 0, y: mass * tuning.hopImpulse, z: 0 }, true);
      r.hopCooldown = 1.05;
      r.grounded = false;
    }

    // Gentle rubber-banding for close party races
    const rubberMult =
      this.rubberBandEnabled && totalRacers > 1 ? 0.96 + ((r.rank - 1) / (totalRacers - 1)) * 0.14 : 1.0;

    const topSpeed =
      tuning.baseTopSpeed *
      surfSpec.maxSpeedMult *
      (r.boosting ? tuning.boostMult : 1.0) *
      (r.transAmTimer > 0 ? 1.15 : 1.0) *
      (r.stallTimer > 0 ? 0.45 : 1.0) *
      rubberMult;

    // Drive force projected onto flat XZ heading (right = fwd x up = (-fz, 0, fx))
    const fwdLen = Math.hypot(fwd.x, fwd.z) || 1;
    const fx = fwd.x / fwdLen;
    const fz = fwd.z / fwdLen;
    const rx = -fz;
    const rz = fx;

    const fwdSpeed = linVel.x * fx + linVel.z * fz;
    const latSpeed = linVel.x * rx + linVel.z * rz;

    if (r.spinTimer <= 0) {
      if (r.grounded) {
        let driveAccel = 0;
        if (inp.throttle > 0 && fwdSpeed < topSpeed) {
          driveAccel += inp.throttle * tuning.accel * (r.boosting ? 1.65 : 1.0);
        } else if (inp.throttle === 0 && r.boosting && fwdSpeed < topSpeed) {
          driveAccel += tuning.accel * 1.4;
        }
        if (inp.brake > 0) {
          driveAccel -= inp.brake * (fwdSpeed > 0.5 ? tuning.brakeDecel : tuning.accel * 0.65);
        }
        const conveyor = surfSpec.conveyorSpeed ?? 0;
        if (conveyor !== 0) {
          driveAccel += (conveyor - fwdSpeed) * 2.4;
        }
        r.body.applyImpulse({ x: fx * driveAccel * mass * dt, y: 0, z: fz * driveAccel * mass * dt }, true);
      }

      // Let track-relative lane steering own lateral velocity exclusively so body-right
      // `latKill` never fights initial turn-in or stacks violently on counter-steer.
      const laneSteered = this.applyLaneSteering(
        r,
        pos,
        fx,
        fz,
        fwdSpeed,
        dt,
        tuning.steerRateRad,
        surfSpec.grip,
        r.grounded,
      );
      if (!laneSteered && r.grounded) {
        const latKill = -latSpeed * tuning.lateralGrip * surfSpec.grip * dt;
        r.body.applyImpulse({ x: rx * latKill * mass, y: 0, z: rz * latKill * mass }, true);
      }
    }

    r.maxSpeedKmh = Math.max(r.maxSpeedKmh, Math.hypot(linVel.x, linVel.z) * 3.6);
    r.posture = r.finished
      ? 'celebrate'
      : r.spinTimer > 0
        ? 'spin'
        : !r.grounded
          ? 'air'
          : r.boosting
            ? 'sprint'
            : Math.abs(inp.steer) > 0.55
              ? 'tuck'
              : 'sit';
  }

  /**
   * Nearest track sample to `p`, using the racer's cached index for an O(window)
   * local search and falling back to a full scan when lost (spawn/respawn/shortcut).
   */
  trackFrameNear(r: SimRacerBody, p: Vec3): TrackFrameNear | null {
    const samples = this.meta.samples;
    const n = samples?.length ?? 0;
    if (n < 8) return null;
    const mirror = this.layoutVariant === 'mirror' ? -1 : 1;
    const dir = this.layoutVariant === 'reverse' ? -1 : 1;
    const posOf = (i: number): [number, number, number] =>
      ((samples[i] as any).pos ?? (samples[i] as any).position ?? [0, 0, 0]) as [number, number, number];
    const distSq = (i: number): number => {
      const sp = posOf(i);
      const dx = p.x - sp[0] * mirror;
      const dz = p.z - sp[2];
      return dx * dx + dz * dz;
    };

    let best = -1;
    let bestD = Number.POSITIVE_INFINITY;
    if (r.trackIdx >= 0 && r.trackIdx < n) {
      const window = Math.min(48, Math.floor(n / 2));
      for (let k = -window; k <= window; k += 1) {
        const i = (((r.trackIdx + k) % n) + n) % n;
        const d2 = distSq(i);
        if (d2 < bestD) {
          bestD = d2;
          best = i;
        }
      }
    }
    if (best < 0 || bestD > 18 * 18) {
      for (let i = 0; i < n; i += 1) {
        const d2 = distSq(i);
        if (d2 < bestD) {
          bestD = d2;
          best = i;
        }
      }
    }
    r.trackIdx = best;

    const yawAt = (i: number): number => {
      const smp = samples[((i % n) + n) % n] as any;
      const t = (smp.tangent ?? smp.forward ?? [0, 0, 1]) as [number, number, number];
      return Math.atan2(t[0] * mirror * dir, t[2] * dir);
    };
    // Smooth tangent across neighbouring samples so crossing a 2 m station never jitters desiredYaw.
    let sx = 0;
    let sz = 0;
    for (let k = -1; k <= 2; k += 1) {
      const smp = samples[(((best + dir * k) % n) + n) % n] as any;
      const t = (smp.tangent ?? smp.forward ?? [0, 0, 1]) as [number, number, number];
      sx += t[0] * mirror * dir;
      sz += t[2] * dir;
    }
    const yaw = Math.atan2(sx, sz);
    const span = 3;
    const step = (this.meta.totalLength || n) / n;
    const yawPerM = wrapAngle(yawAt(best + dir * span) - yawAt(best - dir * span)) / (2 * span * step);
    const fwd: Vec3 = { x: Math.sin(yaw), y: 0, z: Math.cos(yaw) };
    const smp = samples[best] as any;
    const roadWidth = Number(smp.roadWidth ?? smp.width) || 12;
    const shoulder = Number(smp.shoulderWidth ?? this.meta.defaultShoulderWidth) || 0;
    const sp = posOf(best);
    return {
      idx: best,
      pos: { x: sp[0] * mirror, y: sp[1], z: sp[2] },
      fwd,
      right: { x: -fwd.z, y: 0, z: fwd.x },
      yaw,
      yawPerM,
      halfWall: Math.max(1.5, roadWidth / 2 + shoulder - 0.45),
    };
  }

  /**
   * AI lane choice for lane steering: each AI keeps a deterministic preferred
   * lane (spread across the road so the pack does not stack on the centerline)
   * and steers towards it, releasing input once close so lane hold takes over.
   * Returns null when no track spline is available.
   */
  aiLaneSteer(r: SimRacerBody): number | null {
    const tf = this.trackFrameNear(r, r.body.translation());
    if (!tf) return null;
    let hash = 0;
    for (let i = 0; i < r.id.length; i += 1) hash = (hash * 31 + r.id.charCodeAt(i)) | 0;
    const lanes = [-0.5, 0.25, -0.15, 0.5, 0, -0.35, 0.35];
    const preferred = lanes[Math.abs(hash) % lanes.length] * Math.max(0, tf.halfWall - 1.5);
    const err = preferred - r.laneOffset;
    if (Math.abs(err) < 0.35) return 0;
    return clampNum(err * 0.6, -1, 1);
  }

  /**
   * v1-style track-relative lane steering: heading follows the track tangent
   * (corners are automatic); steering angles the bike sideways for a lane change
   * and releasing holds the lane. Returns true when spline-based lane steering
   * owned lateral velocity, false when falling back to raw yaw-rate steering.
   */
  private applyLaneSteering(
    r: SimRacerBody,
    pos: Vec3,
    fx: number,
    fz: number,
    fwdSpeed: number,
    dt: number,
    fallbackSteerRate: number,
    surfaceGrip: number,
    grounded: boolean,
  ): boolean {
    const steerIn = clampNum(Number.isFinite(r.lastInput.steer) ? r.lastInput.steer : 0, -1, 1);
    const tf = this.trackFrameNear(r, pos);
    if (!tf) {
      if (!grounded) return false;
      const targetYawRate = -steerIn * fallbackSteerRate * Math.min(1, 0.45 + Math.abs(fwdSpeed) / 10);
      const blend = 1 - Math.exp(-LANE_YAW_RESPONSE * dt);
      const av = r.body.angvel();
      r.body.setAngvel({ x: av.x, y: av.y + (targetYawRate - av.y) * blend, z: av.z }, true);
      return false;
    }

    const dLat = (pos.x - tf.pos.x) * tf.right.x + (pos.z - tf.pos.z) * tf.right.z;
    r.laneOffset = dLat;
    const liveVel = r.body.linvel();
    const vdNow = liveVel.x * tf.right.x + liveVel.z * tf.right.z;
    const steering = Math.abs(steerIn) > LANE_STEER_DEADZONE;
    if (steering) {
      r.laneD = dLat;
    } else if (r.wasLaneSteering || !Number.isFinite(r.laneD)) {
      // Project slightly along current sideways velocity so short taps settle naturally instead of springing back.
      r.laneD = dLat + vdNow * LANE_HOLD_LEAD_SEC;
    }
    r.wasLaneSteering = steering;
    r.laneD = clampNum(r.laneD, -tf.halfWall, tf.halfWall);

    let vdTarget = steering
      ? steerIn * LANE_MAX_LAT_SPEED
      : clampNum((r.laneD - dLat) * LANE_HOLD_GAIN, -LANE_HOLD_MAX_SPEED, LANE_HOLD_MAX_SPEED);

    // Soft road-edge guard: outward steering fades out near the shoulder edge,
    // and riders who slide past it get nudged gently back inside.
    const edge = tf.halfWall;
    if (vdTarget > 0 && dLat > edge - LANE_EDGE_SOFT_ZONE) {
      vdTarget *= clampNum((edge - dLat) / LANE_EDGE_SOFT_ZONE, 0, 1);
    } else if (vdTarget < 0 && dLat < -edge + LANE_EDGE_SOFT_ZONE) {
      vdTarget *= clampNum((edge + dLat) / LANE_EDGE_SOFT_ZONE, 0, 1);
    }
    if (dLat > edge) vdTarget = Math.min(vdTarget, -LANE_EDGE_RETURN_SPEED);
    else if (dLat < -edge) vdTarget = Math.max(vdTarget, LANE_EDGE_RETURN_SPEED);

    const vRef = Math.max(LANE_SLIP_REF_SPEED, Math.abs(fwdSpeed));
    const slip = clampNum(Math.atan2(vdTarget, vRef), -LANE_MAX_SLIP_RAD, LANE_MAX_SLIP_RAD);
    // Turning towards screen-right decreases yaw = atan2(fx, fz).
    const desiredYaw = tf.yaw - slip;
    const curYaw = Math.atan2(fx, fz);
    const err = wrapAngle(desiredYaw - curYaw);
    const desiredRate =
      tf.yawPerM * Math.max(0, fwdSpeed) +
      clampNum(err * LANE_HEADING_GAIN, -LANE_MAX_YAW_CORRECTION, LANE_MAX_YAW_CORRECTION);
    const yawRateScale = grounded ? 1 : LANE_AIR_RESPONSE_MULT;
    const blend = 1 - Math.exp(-LANE_YAW_RESPONSE * yawRateScale * dt);
    // Use the live angular velocity so upright/suspension impulses applied earlier
    // this step (roll/pitch recovery) are preserved; only the yaw axis is steered.
    const av = r.body.angvel();
    r.body.setAngvel({ x: av.x, y: av.y + (desiredRate - av.y) * blend, z: av.z }, true);

    // Direct track-relative sideways speed control (v1 parity: crisp turn-in,
    // proportional counter-steer, and clean release damping; no conflicting latKill).
    const reversing = steering && Math.abs(vdNow) > 0.05 && Math.sign(vdTarget) !== Math.sign(vdNow);
    const baseLatRate = reversing
      ? LANE_LAT_RESPONSE * (LANE_REVERSE_RESPONSE_BASE + LANE_REVERSE_RESPONSE_GAIN * Math.abs(steerIn))
      : !steering
        ? LANE_LAT_RESPONSE * LANE_HOLD_RESPONSE_MULT
        : LANE_LAT_RESPONSE;
    const latRate = baseLatRate * clampNum(surfaceGrip, 0.2, 1.1) * (grounded ? 1 : LANE_AIR_RESPONSE_MULT);
    const latBlend = Math.min(1, latRate * dt);
    const dv = (vdTarget - vdNow) * latBlend;
    const mass = r.body.mass();
    r.body.applyImpulse({ x: tf.right.x * dv * mass, y: 0, z: tf.right.z * dv * mass }, true);
    return true;
  }

  private respawnRacer(r: SimRacerBody): void {
    const safe = r.lastSafePos;
    r.body.setTranslation({ x: safe.x, y: safe.y + 1.0, z: safe.z }, true);
    r.body.setRotation(quatFromYaw(r.lastSafeYaw), true);
    r.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    r.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    r.uprightDownTimer = 0;
    r.stuckTimer = 0;
    r.spinTimer = 0;
    r.trackIdx = -1;
    r.laneD = Number.NaN;
    r.wasLaneSteering = false;
  }

  private updateProgressAndRanks(): void {
    const samples = this.meta.samples;
    const total = this.meta.totalLength || 1;
    const cpCount = this.checkpoints.length || 4;

    for (const r of this.racers.values()) {
      const p = r.body.translation();
      // Approximate nearest centerline sample (stride scan for speed)
      if (samples && samples.length > 0) {
        let bestDistSq = Infinity;
        let bestIdx = 0;
        const step = Math.max(1, Math.floor(samples.length / 80));
        for (let i = 0; i < samples.length; i += step) {
          const sp = ((samples[i] as any).pos ?? (samples[i] as any).position ?? [0, 0, 0]) as [
            number,
            number,
            number,
          ];
          const dx = p.x - sp[0] * (this.layoutVariant === 'mirror' ? -1 : 1);
          const dz = p.z - sp[2];
          const d2 = dx * dx + dz * dz;
          if (d2 < bestDistSq) {
            bestDistSq = d2;
            bestIdx = i;
          }
        }
        const sEst = ((samples[bestIdx] as any).s ?? (bestIdx / samples.length) * total) as number;
        r.progressS = this.layoutVariant === 'reverse' ? (total - sEst) % total : sEst;
        const frame = this.sampleAtS(r.progressS);
        const latDist = Math.hypot(p.x - frame.pos.x, p.z - frame.pos.z);
        // Allow off-track shortcuts onto shoulders/grass/sand, but rescue riders who leave the corridor completely
        if (latDist > frame.width * 0.5 + 14) {
          r.lastSafePos = { x: frame.pos.x, y: frame.pos.y + 1.0, z: frame.pos.z };
          r.lastSafeYaw = frame.yaw;
          this.respawnRacer(r);
          continue;
        }
        const fwd = quatRotateVec(r.body.rotation(), { x: 0, y: 0, z: 1 });
        r.wrongWay = vecDot(fwd, frame.fwd) < -0.45 && vecLen(r.body.linvel()) > 2.5;
      }

      // 3D OBB checkpoint advancement
      if (this.checkpoints.length > 0) {
        const nextCp = this.checkpoints[r.nextCheckpoint % this.checkpoints.length];
        const dx = p.x - nextCp.center[0] * (this.layoutVariant === 'mirror' ? -1 : 1);
        const dy = p.y - nextCp.center[1];
        const dz = p.z - nextCp.center[2];
        const dist = Math.hypot(dx, dy, dz);
        if (dist <= Math.max(nextCp.halfExtents[0], nextCp.halfExtents[2]) + 4) {
          if (r.nextCheckpoint === 0) {
            const lapMs = Math.max(1, Math.round(this.elapsedMs - r.lapStartMs));
            r.lapStartMs = this.elapsedMs;
            if (r.bestLapMs === 0 || lapMs < r.bestLapMs) r.bestLapMs = lapMs;
            r.lap += 1;
            this.events.push({ kind: 'lap_complete', playerId: r.id, lap: r.lap, timeMs: lapMs });
            if (r.lap > this.laps && !r.finished) {
              r.finished = true;
              r.finishTimeMs = Math.round(this.elapsedMs);
              this.events.push({ kind: 'finish', playerId: r.id, timeMs: r.finishTimeMs });
            }
          }
          r.nextCheckpoint = (r.nextCheckpoint + 1) % cpCount;
        }
      }
    }

    const sorted = [...this.racers.values()].sort((a, b) => {
      if (a.finished && b.finished) return a.finishTimeMs - b.finishTimeMs;
      if (a.finished) return -1;
      if (b.finished) return 1;
      const sa = a.lap * total + a.progressS;
      const sb = b.lap * total + b.progressS;
      return sb - sa;
    });
    sorted.forEach((r, i) => {
      r.rank = i + 1;
    });
  }

  private checkPickupsAndHazards(): void {
    if (!this.itemsEnabled) return;
    const total = this.racers.size;
    for (const r of this.racers.values()) {
      const p = r.body.translation();
      // Item box pickups
      if (!r.heldItem || !r.heldItem2) {
        for (const box of this.itemBoxes.values()) {
          if (!box.active) continue;
          if (Math.hypot(p.x - box.x, p.z - box.z) < 2.2 && Math.abs(p.y - box.y) < 3.0) {
            box.active = false;
            box.respawnTimer = 6.0;
            // Exclusive mecha arsenal drops ONLY on the orbital space track.
            const useMecha = this.trackId === SPACE_TRACK_ID;
            const rolled = useMecha
              ? rollMechaItem(r.rank, total, Math.random)
              : rollItem(r.rank, total, Math.random);
            this.grantItem(r, rolled, rolled === 'triple_drink' ? 3 : 1);
            if (this.mutators.has('double_items') && !r.heldItem2) {
              this.grantItem(r, rollItemForTrack(this.trackId, r.rank, total, Math.random), 1);
            }
            break;
          }
        }
      }

      // Hazard hits (ghost passes straight through!)
      if (r.ghostTimer > 0) continue;
      for (const [hid, hz] of this.hazards) {
        if (hz.ownerId === r.id && hz.ttl > 16.5) continue;
        if (Math.hypot(p.x - hz.x, p.z - hz.z) < hz.radius + 0.8 && Math.abs(p.y - hz.y) < 2.5) {
          this.hazards.delete(hid);
          if (r.shieldTimer > 0 || r.ifieldTimer > 0) {
            r.shieldTimer = 0;
            this.events.push({ kind: 'shield_break', playerId: r.id });
          } else {
            r.spinTimer = 1.0;
            r.uprightDownTimer = 0.5;
            r.body.applyImpulse({ x: 0, y: r.body.mass() * 4.5, z: 0 }, true);
            r.body.applyTorqueImpulse({ x: 4, y: 18, z: 0 }, true);
            this.events.push({ kind: 'item_hit', victimId: r.id, itemId: hz.kind });
          }
        }
      }
    }
  }

  dispose(): void {
    this.world.free();
  }
}
