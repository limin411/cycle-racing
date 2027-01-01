/**
 * Cosmetic hat milestone unlock definitions (09-product-roadmap.md §3.2, 11-v0.3 §1.4).
 * When `RoomConfig.unlockAllCosmetics !== false`, every hat is freely usable in LAN parties.
 */

export interface HatUnlockRequirement {
  hatId: string;
  matchesPlayed?: number;
  wins?: number;
  cupsWon?: number;
}

export interface CareerProgress {
  matchesPlayed: number;
  wins: number;
  cupsWon: number;
}

export const HAT_UNLOCKS: Record<string, HatUnlockRequirement> = {
  hat_frog: { hatId: 'hat_frog', matchesPlayed: 1 },
  hat_beanie: { hatId: 'hat_beanie', matchesPlayed: 3 },
  hat_cowboy: { hatId: 'hat_cowboy', wins: 1 },
  hat_party: { hatId: 'hat_party', cupsWon: 1 },
};

export function isHatUnlocked(
  hatId: string,
  progress: CareerProgress | null | undefined,
  unlockAllCosmetics = true,
): boolean {
  if (unlockAllCosmetics || !hatId) return true;
  const req = HAT_UNLOCKS[hatId];
  if (!req) return true;
  const stats = progress ?? { matchesPlayed: 0, wins: 0, cupsWon: 0 };
  if (req.matchesPlayed !== undefined && stats.matchesPlayed < req.matchesPlayed) return false;
  if (req.wins !== undefined && stats.wins < req.wins) return false;
  if (req.cupsWon !== undefined && stats.cupsWon < req.cupsWon) return false;
  return true;
}
