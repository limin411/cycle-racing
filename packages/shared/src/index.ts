/**
 * @cycle-racing/shared — shared protocol, track spline math, arcade physics and
 * static asset metadata. Pure TypeScript with zero DOM / Node runtime dependencies.
 */

export * from './protocol/messages.js';
export * from './track/spline.js';
export * from './track/variant.js';
export * from './track/features.js';
export * from './physics/constants.js';
export * from './physics/rapierConstants.js';
export * from './physics/step.js';
export * from './physics/drafting.js';
export * from './physics/rubberBand.js';
export * from './items/spec.js';
export * from './items/roll.js';
export * from './vehicles/stats.js';
export * from './cosmetics/unlocks.js';
export * from './modes/ghost.js';
export * from './assets/index.js';
export * from './assets/v2.js';
export * from './validation/index.js';
export * from './schema/RaceRoomState.js';

export const SHARED_PACKAGE_NAME = '@cycle-racing/shared';
