import { count } from 'drizzle-orm';
import { hashPassword } from './auth.js';
import type { Config } from './config.js';
import type { Db } from './db/client.js';
import { users } from './db/schema.js';

/** Create the first admin from ADMIN_EMAIL / ADMIN_PASSWORD if there are no users yet. */
export async function seedAdmin(db: Db, config: Config, log: (msg: string) => void = console.log) {
  const [row] = await db.select({ n: count() }).from(users);
  if (Number(row?.n ?? 0) > 0) return false;
  if (!config.admin) {
    log('No users exist yet. Set ADMIN_EMAIL and ADMIN_PASSWORD to create the first admin.');
    return false;
  }
  await db.insert(users).values({
    email: config.admin.email.toLowerCase(),
    name: config.admin.name,
    passwordHash: await hashPassword(config.admin.password),
    role: 'admin',
  });
  log(`Created first admin user ${config.admin.email}`);
  return true;
}
