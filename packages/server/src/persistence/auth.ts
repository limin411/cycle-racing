/**
 * Credential hashing (salted scrypt), validation and sliding-window rate limiter
 * for optional cross-device profile claiming (10-v0.2 §1).
 */
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

const SCRYPT_KEYLEN = 64;
const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;

export const HANDLE_RE = /^[a-zA-Z0-9_\u4e00-\u9fa5-]{3,24}$/;
export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function normalizeHandle(raw: string): string {
  return raw.trim();
}

export function isValidHandle(raw: unknown): raw is string {
  return typeof raw === 'string' && HANDLE_RE.test(raw.trim());
}

export function isValidSecret(raw: unknown): raw is string {
  return typeof raw === 'string' && raw.length >= 6 && raw.length <= 128;
}

export function isValidUuid(raw: unknown): raw is string {
  return typeof raw === 'string' && UUID_RE.test(raw);
}

/** Format: `scrypt:<saltHex>:<derivedHex>` */
export function hashSecret(secret: string): string {
  const salt = randomBytes(16);
  const derived = scryptSync(secret, salt, SCRYPT_KEYLEN, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
  });
  return `scrypt:${salt.toString('hex')}:${derived.toString('hex')}`;
}

export function verifySecret(secret: string, stored: string): boolean {
  const parts = stored.split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, saltHex, hashHex] = parts;
  if (!saltHex || !hashHex) return false;
  try {
    const salt = Buffer.from(saltHex, 'hex');
    const expected = Buffer.from(hashHex, 'hex');
    if (expected.length !== SCRYPT_KEYLEN) return false;
    const derived = scryptSync(secret, salt, SCRYPT_KEYLEN, {
      N: SCRYPT_N,
      r: SCRYPT_R,
      p: SCRYPT_P,
    });
    return timingSafeEqual(expected, derived);
  } catch {
    return false;
  }
}

export class SlidingWindowRateLimiter {
  private readonly hits = new Map<string, number[]>();
  private readonly maxRequests: number;
  private readonly windowMs: number;

  constructor(maxRequests = 15, windowMs = 60_000) {
    this.maxRequests = maxRequests;
    this.windowMs = windowMs;
  }

  allow(key: string, nowMs = Date.now()): boolean {
    const cutoff = nowMs - this.windowMs;
    const existing = this.hits.get(key) ?? [];
    const recent = existing.filter((ts) => ts > cutoff);
    if (recent.length >= this.maxRequests) {
      this.hits.set(key, recent);
      return false;
    }
    recent.push(nowMs);
    this.hits.set(key, recent);
    // Periodic cleanup so long-running processes never accumulate stale keys.
    if (this.hits.size > 2000) {
      for (const [k, arr] of this.hits.entries()) {
        if (arr.every((ts) => ts <= cutoff)) this.hits.delete(k);
      }
    }
    return true;
  }
}
