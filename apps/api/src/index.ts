import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import { createPostgresDb } from './db/client.js';
import { seedAdmin } from './seed.js';

const config = loadConfig();
const database = config.databaseUrl.startsWith('pglite:')
  ? (await import('./db/pglite.js')).createPgliteDb(config.databaseUrl) // local dev only
  : createPostgresDb(config.databaseUrl);

// Migrations run on every start, so a deploy needs no manual database step.
await database.migrate();
const app = await buildApp({ db: database.db, config });
await seedAdmin(database.db, config, (m) => app.log.info(m));

const shutdown = async (signal: string) => {
  app.log.info(`${signal} received, shutting down`);
  await app.close();
  await database.close();
  process.exit(0);
};
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));

await app.listen({ port: config.port, host: config.host });
