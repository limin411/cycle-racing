/**
 * Shared Zod v4 validation schemas for Cycle Racing v2.0.
 * Used identically by Colyseus room handlers, HTTP /api/v2/* endpoints,
 * Mod manifests, and telemetry ingestion.
 */
import { z } from 'zod';

export const GameModeSchema = z.enum([
  'single',
  'grand_prix',
  'elimination',
  'team_battle',
  'party_chaos',
  'time_trial',
  'crown_chase',
]);

export const LayoutVariantSchema = z.enum(['normal', 'mirror', 'reverse']);

export const MutatorIdSchema = z.enum([
  'low_gravity',
  'giant_hazards',
  'turbo_boost',
  'mystery_boxes',
  'all_ice',
  'double_items',
]);

export const AiDifficultySchema = z.enum(['easy', 'normal', 'hard']);
export const EmoteIdSchema = z.enum(['laugh', 'cheer', 'fire', 'shock']);
export const TeamIdSchema = z.enum(['red', 'blue']);
export const DeviceKindSchema = z.enum(['pc', 'mobile']);

export const HexColorSchema = z.string().regex(/^#[0-9a-fA-F]{6}$/);

export const DisplayNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(24)
  .transform((v) =>
    [...v].filter((ch) => {
      const code = ch.charCodeAt(0);
      return code >= 0x20 && code !== 0x7f;
    }).join(''),
  );

export const JoinOptionsSchema = z.object({
  role: z.enum(['racer', 'spectator', 'tv']).default('racer'),
  name: DisplayNameSchema.optional(),
  color: HexColorSchema.optional(),
  hatId: z.string().max(40).optional(),
  vehicleId: z.string().max(40).optional(),
  device: DeviceKindSchema.optional(),
  profileId: z.string().uuid().optional(),
  reconnectionToken: z.string().max(128).optional(),
});

export const ProfilePatchSchema = z.object({
  name: DisplayNameSchema.optional(),
  color: HexColorSchema.optional(),
  hatId: z.string().max(40).optional(),
  vehicleId: z.string().max(40).optional(),
});

export const RoomConfigPatchSchema = z.object({
  trackId: z.string().min(1).max(48).optional(),
  laps: z.number().int().min(1).max(9).optional(),
  aiEnabled: z.boolean().optional(),
  aiDifficulty: AiDifficultySchema.optional(),
  fillToRacers: z.number().int().min(2).max(12).optional(),
  itemsEnabled: z.boolean().optional(),
  rubberBandEnabled: z.boolean().optional(),
  fairStats: z.boolean().optional(),
  mode: GameModeSchema.optional(),
  gpTrackIds: z.array(z.string().min(1).max(48)).min(1).max(8).optional(),
  layoutVariant: LayoutVariantSchema.optional(),
  mutators: z.array(MutatorIdSchema).max(6).optional(),
  mapVotingEnabled: z.boolean().optional(),
  crownDurationSec: z.number().int().min(30).max(300).optional(),
  partyPresetId: z.string().max(40).optional(),
});

export const RacerInputMessageSchema = z.object({
  seq: z.number().int().nonnegative().optional(),
  throttle: z.number().min(0).max(1),
  brake: z.number().min(0).max(1),
  steer: z.number().min(-1).max(1),
  boost: z.boolean(),
  hop: z.boolean().optional(),
  useItem: z.boolean().optional(),
  useItemSlot: z.union([z.literal(0), z.literal(1)]).optional(),
});

export const EventConfigPatchSchema = z.object({
  title: z.string().trim().min(1).max(80).optional(),
  subtitle: z.string().trim().max(160).optional(),
  announcement: z.string().trim().max(240).optional(),
  accentColor: HexColorSchema.optional(),
  disabledTracks: z.array(z.string().max(48)).max(32).optional(),
  defaultMode: GameModeSchema.optional(),
  themeTokens: z.record(z.string().max(40), z.string().max(80)).optional(),
  unlockAllCosmetics: z.boolean().optional(),
});

export const TelemetryEventSchema = z.object({
  kind: z.enum(['webgl_context_lost', 'shader_error', 'fps_sample', 'hd_cache_stats', 'client_error']),
  message: z.string().max(300).optional(),
  quality: z.enum(['low', 'medium', 'high', 'ultra']).optional(),
  renderer: z.enum(['webgl2', 'webgpu']).optional(),
  fps: z.number().min(0).max(360).optional(),
  drawCalls: z.number().int().min(0).max(100000).optional(),
  device: DeviceKindSchema.optional(),
  cacheHits: z.number().int().nonnegative().optional(),
  cacheMisses: z.number().int().nonnegative().optional(),
});

export const ModManifestV2Schema = z.object({
  schemaVersion: z.literal(2),
  id: z.string().regex(/^[a-z0-9_]{2,40}$/),
  kind: z.enum(['track', 'vehicle', 'prop']),
  displayName: z.string().trim().min(1).max(60),
  author: z.string().trim().min(1).max(40),
  version: z.string().regex(/^\d+\.\d+\.\d+$/),
  modelFile: z.string().min(1).max(120),
  colliderFile: z.string().min(1).max(120).optional(),
  lods: z
    .object({
      lod1: z.string().max(120).optional(),
      lod2: z.string().max(120).optional(),
    })
    .optional(),
});

export type TelemetryEvent = z.infer<typeof TelemetryEventSchema>;
export type ModManifestV2 = z.infer<typeof ModManifestV2Schema>;
export type JoinOptionsInput = z.infer<typeof JoinOptionsSchema>;
export type RoomConfigPatchInput = z.infer<typeof RoomConfigPatchSchema>;
export type RacerInputMessage = z.infer<typeof RacerInputMessageSchema>;
