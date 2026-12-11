import { createHash, randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { and, eq, isNull, sql } from 'drizzle-orm';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Db } from './db/client.js';
import { apiKeys, users } from './db/schema.js';
import { forbidden, HttpError } from './lib/errors.js';

export type Principal =
  | { kind: 'user'; id: string; role: 'admin' | 'staff'; name: string; email: string }
  | { kind: 'apiKey'; id: string; name: string; scopes: string[] };

declare module 'fastify' {
  interface FastifyRequest {
    principal?: Principal;
  }
}

export const SESSION_COOKIE = 'plan_session';
export const API_KEY_PREFIX = 'blt_';

export const hashPassword = (pw: string) => bcrypt.hash(pw, 12);
export const verifyPassword = (pw: string, hash: string) => bcrypt.compare(pw, hash);

export const hashApiKey = (key: string) => createHash('sha256').update(key).digest('hex');
export function generateApiKey() {
  const key = API_KEY_PREFIX + randomBytes(24).toString('base64url');
  return { key, prefix: key.slice(0, 12), hash: hashApiKey(key) };
}

/** Resolve the caller from a Bearer API key or the session cookie. Throws 401 if neither is valid. */
export async function authenticate(app: FastifyInstance, db: Db, req: FastifyRequest): Promise<Principal> {
  const header = req.headers.authorization;
  if (header?.startsWith(`Bearer ${API_KEY_PREFIX}`)) {
    const key = header.slice('Bearer '.length).trim();
    const [row] = await db
      .select()
      .from(apiKeys)
      .where(and(eq(apiKeys.keyHash, hashApiKey(key)), isNull(apiKeys.revokedAt)));
    if (!row) throw new HttpError(401, 'UNAUTHORIZED', 'Invalid or revoked API key');
    // Best effort; not worth failing the request over.
    void db
      .update(apiKeys)
      .set({ lastUsedAt: sql`now()` })
      .where(eq(apiKeys.id, row.id))
      .catch(() => {});
    return { kind: 'apiKey', id: row.id, name: row.name, scopes: row.scopes };
  }

  const token = req.cookies[SESSION_COOKIE];
  if (!token) throw new HttpError(401, 'UNAUTHORIZED', 'Please sign in');
  let payload: { sub: string };
  try {
    payload = app.jwt.verify<{ sub: string }>(token);
  } catch {
    throw new HttpError(401, 'UNAUTHORIZED', 'Your session has expired, please sign in again');
  }
  // Checked on every request so that deactivating a user takes effect at once.
  const [user] = await db.select().from(users).where(eq(users.id, payload.sub));
  if (!user || !user.active) throw new HttpError(401, 'UNAUTHORIZED', 'Account is disabled');
  return { kind: 'user', id: user.id, role: user.role, name: user.name, email: user.email };
}

/** API keys need the "write" scope for anything other than reads. */
export function assertCanWrite(p: Principal, method: string) {
  if (method === 'GET' || method === 'HEAD') return;
  if (p.kind === 'apiKey' && !p.scopes.includes('write')) throw forbidden('This API key is read-only');
}

export function requireAdmin(req: FastifyRequest) {
  const p = req.principal;
  if (!p || p.kind !== 'user' || p.role !== 'admin') throw forbidden('Only administrators can do this');
  return p;
}

export function actor(req: FastifyRequest) {
  const p = req.principal;
  return {
    userId: p?.kind === 'user' ? p.id : null,
    apiKeyId: p?.kind === 'apiKey' ? p.id : null,
  };
}
