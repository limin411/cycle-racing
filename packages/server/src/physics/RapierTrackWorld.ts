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
  getRapierVehicleTuning,
  getTrackMeta,
  type LayoutVariant,
  type MutatorId,
  RAPIER_DEFAULT_GRAVITY,
  RAPIER_FIXED_DT,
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
  private readonly checkpoints: CheckpointVolume[];
  private readonly laps: number;
  private readonly fairStats: boolean;
  private readonly itemsEnabled: boolean;
  private readonly rubberBandEnabled: boolean;
  private readonly layoutVariant: LayoutVariant;
  private readonly mutators: Set<MutatorId>;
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

    const gravityY = this.mutators.has('low_gravity')
      ? RAPIER_DEFAULT_GRAVITY * 0.55
      : this.trackId === 'space_colony'
        ? RAPIER_DEFAULT_GRAVITY * 0.85
        : RAPIER_DEFAULT_GRAVITY;
    this.world = new RAPIER.World({ x: 0, y: gravityY, z: 0 });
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
          const desc = RAPIER.ColliderDesc.trimesh(verts, indices)
            .setFriction(SURFACE_PHYSICS[m.surfaceTag]?.grip ?? 0.9)
            .setRestitution(SURFACE_PHYSICS[m.surfaceTag]?.bounciness ?? 0.02)
            .setCollisionGroups(GROUPS_WORLD_STATIC);
          const col = this.world.createCollider(desc);
          this.colliderSurfaceMap.set(col.handle, m.surfaceTag);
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
    const rawRight = (smp.right ?? [1, 0, 0]) as [number, number, number];
    const mirror = this.layoutVariant === 'mirror' ? -1 : 1;
    const rev = this.layoutVariant === 'reverse' ? -1 : 1;
    const fwd: Vec3 = { x: rawFwd[0] * mirror * rev, y: rawFwd[1] * rev, z: rawFwd[2] * rev };
    const right: Vec3 = { x: rawRight[0] * mirror * rev, y: rawRight[1], z: rawRight[2] * rev };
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
    const spawnPos: Vec3 = {
      x: frame.pos.x + frame.right.x * lat,
      y: frame.pos.y + tuning.suspensionRestLen + tuning.halfExtents[1] + 0.35,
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
    const colDesc = RAPIER.ColliderDesc.cuboid(
      tuning.halfExtents[0],
      tuning.halfExtents[1],
      tuning.halfExtents[2],
    )
      .setMass(tuning.massKg)
      .setFriction(0.18)
      .setRestitution(0.12)
      .setCollisionGroups(GROUPS_RACER_NORMAL);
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
      case 'gravity_well':
        this.spawnHazard(itemId, r.id, p.x - fwd.x * 2.6, p.y - 0.1, p.z - fwd.z * 2.6, 0, 0, 0, 18);
        break;
      case 'traffic_cone':
      case 'hyper_bazooka':
      case 'funnel_barrage':
        this.spawnHazard(
          itemId,
          r.id,
          p.x + fwd.x * 2.8,
          p.y + 0.5,
          p.z + fwd.z * 2.8,
          fwd.x * (itemId === 'hyper_bazooka' ? 42 : 28),
          itemId === 'hyper_bazooka' ? 1.5 : 0,
          fwd.z * (itemId === 'hyper_bazooka' ? 42 : 28),
          itemId === 'hyper_bazooka' ? 4.5 : 6.0,
        );
        break;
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
      if (r.ghostTimer === 0) r.collider.setCollisionGroups(GROUPS_RACER_NORMAL);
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
    const maxRayDist = tuning.suspensionRestLen + tuning.halfExtents[1] + 0.18;
    let hits = 0;
    let sumComp = 0;
    let groundNormal: Vec3 = { x: 0, y: 1, z: 0 };
    let detectedSurface: SurfaceTag = 'asphalt';

    for (const off of offsets) {
      const origin = {
        x: pos.x + right.x * off.x + fwd.x * off.z,
        y: pos.y + right.y * off.x + fwd.y * off.z,
        z: pos.z + right.z * off.x + fwd.z * off.z,
      };
      const ray = new RAPIER.Ray(origin, { x: -up.x, y: -up.y, z: -up.z });
      const hit = this.world.castRayAndGetNormal(
        ray,
        maxRayDist,
        true,
        undefined,
        GROUPS_RACER_NORMAL,
        r.collider,
      );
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
      r.body.applyTorqueImpulse({ x: tx * mass * 0.04 * dt, y: 0, z: tz * mass * 0.04 * dt }, true);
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
      // Hold racers cleanly on the start grid during lobby/countdown
      r.body.setLinvel({ x: 0, y: linVel.y, z: 0 }, true);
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

    if (r.grounded && r.spinTimer <= 0) {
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

      // Lateral grip removes side-slip (ice drifts, asphalt grips!)
      const latKill = -latSpeed * tuning.lateralGrip * surfSpec.grip * dt;
      r.body.applyImpulse({ x: rx * latKill * mass, y: 0, z: rz * latKill * mass }, true);

      // Yaw steering torque proportional to forward motion
      const steerDir = fwdSpeed < -0.5 ? -inp.steer : inp.steer;
      const steerGain = Math.min(1, 0.45 + Math.abs(fwdSpeed) / 10);
      const targetYawRate = -steerDir * tuning.steerRateRad * steerGain;
      const yawErr = targetYawRate - angVel.y;
      r.body.applyTorqueImpulse({ x: 0, y: yawErr * mass * 1.2 * dt, z: 0 }, true);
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

  private respawnRacer(r: SimRacerBody): void {
    const safe = r.lastSafePos;
    r.body.setTranslation({ x: safe.x, y: safe.y + 1.0, z: safe.z }, true);
    r.body.setRotation(quatFromYaw(r.lastSafeYaw), true);
    r.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    r.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    r.uprightDownTimer = 0;
    r.stuckTimer = 0;
    r.spinTimer = 0;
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
