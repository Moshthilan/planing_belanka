import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { migrationsFolder, type Db } from '../src/db/client.js';
import * as schema from '../src/db/schema.js';
import { seedAdmin } from '../src/seed.js';

export const ADMIN = { email: 'admin@test.local', password: 'Secret123!' };

/** A full app on an in-memory Postgres (PGlite), with the first admin seeded. */
export async function createTestApp(env: Record<string, string> = {}) {
  const client = new PGlite();
  const pdb = drizzle(client, { schema });
  await migrate(pdb, { migrationsFolder });
  const db = pdb as unknown as Db;
  const config = loadConfig({
    DATABASE_URL: 'pglite://memory',
    JWT_SECRET: 'test-secret-test-secret-test-secret-123',
    ADMIN_EMAIL: ADMIN.email,
    ADMIN_PASSWORD: ADMIN.password,
    ...env,
  });
  await seedAdmin(db, config, () => {});
  const app = await buildApp({ db, config, logger: false });

  const login = await app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: ADMIN });
  const cookie = login.headers['set-cookie'] as string;
  const session = cookie.split(';')[0]!;

  /** Call the API as the seeded admin. */
  const call = (method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, payload?: unknown, headers: Record<string, string> = {}) =>
    app.inject({ method, url: `/api/v1${url}`, payload: payload as object, headers: { cookie: session, ...headers } });

  return {
    app,
    db,
    call,
    close: async () => {
      await app.close();
      await client.close();
    },
  };
}
