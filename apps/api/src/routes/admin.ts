import { asc, desc, eq, sql } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { generateApiKey, hashPassword, requireAdmin } from '../auth.js';
import { apiKeys, users } from '../db/schema.js';
import { badRequest, notFound } from '../lib/errors.js';
import { idParam } from '../schemas.js';
import type { RouteOptions } from './context.js';

const roleEnum = z.enum(['admin', 'staff']);

const userSchema = z.object({
  id: z.string(),
  email: z.string(),
  name: z.string(),
  role: roleEnum,
  active: z.boolean(),
  createdAt: z.string(),
});

const toUserDto = (u: typeof users.$inferSelect) => ({
  id: u.id,
  email: u.email,
  name: u.name,
  role: u.role,
  active: u.active,
  createdAt: u.createdAt.toISOString(),
});

const apiKeySchema = z.object({
  id: z.string(),
  name: z.string(),
  prefix: z.string(),
  scopes: z.array(z.string()),
  lastUsedAt: z.string().nullable(),
  revokedAt: z.string().nullable(),
  createdAt: z.string(),
});

/** Admin-only: users and API keys. API keys can never manage these. */
export const adminRoutes: FastifyPluginAsyncZod<RouteOptions> = async (app, { db }) => {
  app.addHook('onRequest', async (req) => {
    requireAdmin(req);
  });

  // ---- Users ----

  app.get('/users', { schema: { tags: ['Admin'], summary: 'List users', response: { 200: z.array(userSchema) } } }, async () =>
    (await db.select().from(users).orderBy(asc(users.name))).map(toUserDto),
  );

  app.post(
    '/users',
    {
      schema: {
        tags: ['Admin'],
        summary: 'Create a user',
        body: z.object({
          email: z.email().trim().toLowerCase(),
          name: z.string().trim().min(1).max(200),
          password: z.string().min(8).max(200),
          role: roleEnum.default('staff'),
        }),
        response: { 201: userSchema },
      },
    },
    async (req, reply) => {
      const { password, ...rest } = req.body;
      const [row] = await db
        .insert(users)
        .values({ ...rest, passwordHash: await hashPassword(password) })
        .returning();
      reply.code(201);
      return toUserDto(row!);
    },
  );

  app.patch(
    '/users/:id',
    {
      schema: {
        tags: ['Admin'],
        summary: 'Update a user (name, role, active, password)',
        params: idParam,
        body: z.object({
          name: z.string().trim().min(1).max(200).optional(),
          role: roleEnum.optional(),
          active: z.boolean().optional(),
          password: z.string().min(8).max(200).optional(),
        }),
        response: { 200: userSchema },
      },
    },
    async (req) => {
      const me = requireAdmin(req);
      const { password, ...rest } = req.body;
      if (req.params.id === me.id && (rest.active === false || rest.role === 'staff')) {
        throw badRequest('You cannot deactivate or demote your own account');
      }
      const changes = Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== undefined));
      const [row] = await db
        .update(users)
        .set({ ...changes, ...(password ? { passwordHash: await hashPassword(password) } : {}), updatedAt: sql`now()` })
        .where(eq(users.id, req.params.id))
        .returning();
      if (!row) throw notFound('User');
      return toUserDto(row);
    },
  );

  app.delete('/users/:id', { schema: { tags: ['Admin'], summary: 'Delete a user', params: idParam } }, async (req, reply) => {
    const me = requireAdmin(req);
    if (req.params.id === me.id) throw badRequest('You cannot delete your own account');
    const deleted = await db.delete(users).where(eq(users.id, req.params.id)).returning({ id: users.id });
    if (deleted.length === 0) throw notFound('User');
    reply.code(204).send();
  });

  // ---- API keys ----

  app.get(
    '/api-keys',
    { schema: { tags: ['Admin'], summary: 'List API keys', response: { 200: z.array(apiKeySchema) } } },
    async () => {
      const rows = await db.select().from(apiKeys).orderBy(desc(apiKeys.createdAt));
      return rows.map((k) => ({
        id: k.id,
        name: k.name,
        prefix: k.prefix,
        scopes: k.scopes,
        lastUsedAt: k.lastUsedAt?.toISOString() ?? null,
        revokedAt: k.revokedAt?.toISOString() ?? null,
        createdAt: k.createdAt.toISOString(),
      }));
    },
  );

  app.post(
    '/api-keys',
    {
      schema: {
        tags: ['Admin'],
        summary: 'Create an API key for another app',
        description: 'The full key is returned once only. Send it as `Authorization: Bearer <key>`.',
        body: z.object({
          name: z.string().trim().min(1).max(100),
          scopes: z.array(z.enum(['read', 'write'])).min(1).default(['read']),
        }),
        response: { 201: z.object({ id: z.string(), name: z.string(), key: z.string(), scopes: z.array(z.string()) }) },
      },
    },
    async (req, reply) => {
      const { key, prefix, hash } = generateApiKey();
      const scopes = [...new Set(req.body.scopes)];
      const [row] = await db
        .insert(apiKeys)
        .values({ name: req.body.name, prefix, keyHash: hash, scopes, createdBy: requireAdmin(req).id })
        .returning();
      reply.code(201);
      return { id: row!.id, name: row!.name, key, scopes };
    },
  );

  app.delete(
    '/api-keys/:id',
    { schema: { tags: ['Admin'], summary: 'Revoke an API key', params: idParam } },
    async (req, reply) => {
      const [row] = await db
        .update(apiKeys)
        .set({ revokedAt: sql`now()` })
        .where(eq(apiKeys.id, req.params.id))
        .returning({ id: apiKeys.id });
      if (!row) throw notFound('API key');
      reply.code(204).send();
    },
  );
};
