import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { migrationsFolder, type Db } from './client.js';
import * as schema from './schema.js';

/**
 * Embedded Postgres for local development and tests, no Docker needed.
 * DATABASE_URL=pglite://memory, or pglite://./.data/dev to keep data on disk.
 */
export function createPgliteDb(url: string) {
  const location = url.replace(/^pglite:\/\//, '');
  const client = location === 'memory' ? new PGlite() : new PGlite(location);
  const db = drizzle(client, { schema });
  return {
    db: db as unknown as Db,
    migrate: () => migrate(db, { migrationsFolder }),
    close: () => client.close(),
  };
}
