/**
 * Colyseus @colyseus/schema v5 binary delta state for Cycle Racing v2.0.
 * Zero decorators — works cleanly with TypeScript 7, Vite 8, and Node 24 ESM.
 */
import { type SchemaType, schema, t } from '@colyseus/schema';

/** Bitmask flags packed into RacerStateV2.flags (uint16) to save wire bytes. */
export const RACER_FLAG_BOOSTING = 1 << 0;
export const RACER_FLAG_GROUNDED = 1 << 1;
export const RACER_FLAG_DRAFTING = 1 << 2;
export const RACER_FLAG_SHIELD = 1 << 3;
export const RACER_FLAG_SPIN = 1 << 4;
export const RACER_FLAG_STALL = 1 << 5;
export const RACER_FLAG_GHOST = 1 << 6;
export const RACER_FLAG_STEALTH = 1 << 7;
export const RACER_FLAG_TRANS_AM = 1 << 8;
export const RACER_FLAG_FINISHED = 1 << 9;
export const RACER_FLAG_AI = 1 << 10;
export const RACER_FLAG_WRONG_WAY = 1 << 11;
export const RACER_FLAG_IFIELD = 1 << 12;
export const RACER_FLAG_EMP_BLOCK = 1 << 13;
export const RACER_FLAG_UPRIGHT_DOWN = 1 << 14;

export const PlayerStateV2 = schema(
  {
    id: t.string().default(''),
    sessionId: t.string().default(''),
    profileId: t.string().default(''),
    name: t.string().default('Racer'),
    color: t.string().default('#E63946'),
    hatId: t.string().default('hat_crown'),
    vehicleId: t.string().default('road_bike'),
    role: t.string().default('racer'),
    team: t.string().default(''),
    ready: t.boolean().default(false),
    isHost: t.boolean().default(false),
    isAi: t.boolean().default(false),
    connected: t.boolean().default(true),
    device: t.string().default('pc'),
    points: t.uint16().default(0),
    wins: t.uint16().default(0),
    emote: t.string().default(''),
    emoteSeq: t.uint16().default(0),
  },
  'PlayerStateV2',
);
export type PlayerStateV2 = SchemaType<typeof PlayerStateV2>;

export const RacerStateV2 = schema(
  {
    id: t.string().default(''),
    vehicleId: t.string().default('road_bike'),
    // World-space 3D rigid-body pose (Three.js Y-Up meters)
    x: t.float32().default(0),
    y: t.float32().default(0),
    z: t.float32().default(0),
    qx: t.float32().default(0),
    qy: t.float32().default(0),
    qz: t.float32().default(0),
    qw: t.float32().default(1),
    // Linear velocity (m/s)
    vx: t.float32().default(0),
    vy: t.float32().default(0),
    vz: t.float32().default(0),
    // Track projection & race telemetry
    speed: t.float32().default(0),
    steer: t.float32().default(0),
    progressS: t.float32().default(0),
    lap: t.uint8().default(1),
    nextCheckpoint: t.uint8().default(1),
    rank: t.uint8().default(1),
    boostEnergy: t.uint8().default(40),
    flags: t.uint16().default(RACER_FLAG_GROUNDED),
    posture: t.string().default('sit'),
    surfaceTag: t.string().default('asphalt'),
    heldItem: t.string().default(''),
    heldItemCharges: t.uint8().default(0),
    heldItem2: t.string().default(''),
    heldItem2Charges: t.uint8().default(0),
    finishTimeMs: t.uint32().default(0),
    bestLapMs: t.uint32().default(0),
    lastAckSeq: t.uint32().default(0),
    suspensionComp: t.uint8().default(0),
  },
  'RacerStateV2',
);
export type RacerStateV2 = SchemaType<typeof RacerStateV2>;

export const HazardStateV2 = schema(
  {
    id: t.string().default(''),
    kind: t.string().default('banana_peel'),
    ownerId: t.string().default(''),
    x: t.float32().default(0),
    y: t.float32().default(0),
    z: t.float32().default(0),
    qx: t.float32().default(0),
    qy: t.float32().default(0),
    qz: t.float32().default(0),
    qw: t.float32().default(1),
    radius: t.float32().default(0.9),
  },
  'HazardStateV2',
);
export type HazardStateV2 = SchemaType<typeof HazardStateV2>;

export const ItemBoxStateV2 = schema(
  {
    id: t.string().default(''),
    x: t.float32().default(0),
    y: t.float32().default(0),
    z: t.float32().default(0),
    active: t.boolean().default(true),
  },
  'ItemBoxStateV2',
);
export type ItemBoxStateV2 = SchemaType<typeof ItemBoxStateV2>;

export const MapVoteCandidateV2 = schema(
  {
    id: t.string().default(''),
    trackId: t.string().default('sunny_seaside'),
    layoutVariant: t.string().default('normal'),
    votes: t.uint8().default(0),
  },
  'MapVoteCandidateV2',
);
export type MapVoteCandidateV2 = SchemaType<typeof MapVoteCandidateV2>;

export const RaceRoomStateV2 = schema(
  {
    schemaVersion: t.uint8().default(2),
    phase: t.string().default('lobby'),
    trackId: t.string().default('sunny_seaside'),
    layoutVariant: t.string().default('normal'),
    mode: t.string().default('single'),
    laps: t.uint8().default(2),
    aiEnabled: t.boolean().default(true),
    aiDifficulty: t.string().default('normal'),
    fillToRacers: t.uint8().default(8),
    itemsEnabled: t.boolean().default(true),
    rubberBandEnabled: t.boolean().default(true),
    fairStats: t.boolean().default(true),
    mapVotingEnabled: t.boolean().default(false),
    mutatorsCsv: t.string().default(''),
    gpTrackIdsCsv: t.string().default('sunny_seaside,neon_city,shenzhen_bay'),
    gpRound: t.uint8().default(1),
    gpTotal: t.uint8().default(3),
    crownDurationSec: t.uint16().default(90),
    countdownSec: t.uint8().default(0),
    raceElapsedMs: t.uint32().default(0),
    serverTimeMs: t.float64().default(0),
    physicsHz: t.uint8().default(60),
    syncHz: t.uint8().default(20),
    hostSessionId: t.string().default(''),
    chaosEvent: t.string().default(''),
    crownHolderId: t.string().default(''),
    crownRemainingSec: t.float32().default(0),
    crownX: t.float32().default(0),
    crownY: t.float32().default(0),
    crownZ: t.float32().default(0),
    teamRedScore: t.uint16().default(0),
    teamBlueScore: t.uint16().default(0),
    voteActive: t.boolean().default(false),
    voteEndsAtMs: t.float64().default(0),
    voteWinnerId: t.string().default(''),
    players: t.map(PlayerStateV2),
    racers: t.map(RacerStateV2),
    hazards: t.map(HazardStateV2),
    itemBoxes: t.map(ItemBoxStateV2),
    voteCandidates: t.array(MapVoteCandidateV2),
  },
  'RaceRoomStateV2',
);
export type RaceRoomStateV2 = SchemaType<typeof RaceRoomStateV2>;
