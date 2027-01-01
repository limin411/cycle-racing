/**
 * Factory creating either PostgresStore (when DATABASE_URL is configured) or
 * MemoryStore fallback (zero-DB open-source LAN default).
 */
import { MemoryStore } from './memoryStore.js';
import { PostgresStore } from './postgresStore.js';
import type { PersistenceStore } from './types.js';

export * from './types.js';
export * from './auth.js';
export * from './memoryStore.js';
export * from './postgresStore.js';

export interface CreatePersistenceOptions {
  databaseUrl?: string;
  dbRequired?: boolean;
}

export async function createPersistenceStore(
  options: CreatePersistenceOptions = {},
): Promise<PersistenceStore> {
  const databaseUrl = (options.databaseUrl ?? process.env.DATABASE_URL ?? '').trim();
  const dbRequired =
    options.dbRequired ?? /^(1|true|yes)$/i.test((process.env.DB_REQUIRED ?? '').trim());

  if (!databaseUrl) {
    const memory = new MemoryStore();
    await memory.init();
    return memory;
  }

  const pg = new PostgresStore({ connectionString: databaseUrl });
  try {
    await pg.init();
    console.log('[cycle-racing] persistence ready: PostgreSQL');
    return pg;
  } catch (error) {
    await pg.close().catch(() => undefined);
    if (dbRequired) {
      throw error;
    }
    console.warn(
      '[cycle-racing] PostgreSQL unavailable, falling back to in-memory store (set DB_REQUIRED=true to fail fast):',
      error instanceof Error ? error.message : String(error),
    );
    const memory = new MemoryStore();
    await memory.init();
    return memory;
  }
}
