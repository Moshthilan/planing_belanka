import { eq, sql } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { randomUUID } from 'node:crypto';
import { hashPassword, SESSION_COOKIE, verifyPassword } from '../auth.js';
import { users } from '../db/schema.js';
import { HttpError } from '../lib/errors.js';
import type { RouteOptions } from './context.js';

const meSchema = z.object({
  id: z.string(),
  name: z.string(),
  email: z.string(),
  role: z.enum(['admin', 'staff']),
});

/** Public login route. */
export const loginRoutes: FastifyPluginAsyncZod<RouteOptions> = async (app, { db, config }) => {
  // Compared against for unknown emails, so they take as long as wrong passwords.
  const dummyHash = await hashPassword(randomUUID());

  app.post(
    '/auth/login',
    {
      config: { rateLimit: { max: 10, timeWindow: '15 minutes' } },
      schema: {
        tags: ['Auth'],
        summary: 'Sign in to the admin panel (sets a session cookie)',
        body: z.object({ email: z.string().trim().toLowerCase(), password: z.string().min(1) }),
        response: { 200: meSchema },
      },
    },
    async (req, reply) => {
      const [user] = await db.select().from(users).where(eq(sql`lower(${users.email})`, req.body.email));
      const ok = await verifyPassword(req.body.password, user?.passwordHash ?? dummyHash);
      if (!user || !ok || !user.active) throw new HttpError(401, 'INVALID_LOGIN', 'Wrong email or password');

      const token = app.jwt.sign({ sub: user.id }, { expiresIn: `${config.sessionHours}h` });
      reply.setCookie(SESSION_COOKIE, token, {
        httpOnly: true,
        secure: config.cookieSecure,
        sameSite: 'strict',
        path: '/',
        maxAge: config.sessionHours * 3600,
      });
      return { id: user.id, name: user.name, email: user.email, role: user.role };
    },
  );

  app.post('/auth/logout', { schema: { tags: ['Auth'], summary: 'Sign out' } }, async (_req, reply) => {
    reply.clearCookie(SESSION_COOKIE, { path: '/' });
    reply.code(204).send();
  });
};

/** Authenticated: who am I? */
export const meRoutes: FastifyPluginAsyncZod<RouteOptions> = async (app) => {
  app.get(
    '/auth/me',
    {
      schema: {
        tags: ['Auth'],
        summary: 'The signed-in user',
        response: { 200: meSchema },
      },
    },
    async (req) => {
      const p = req.principal;
      if (p?.kind !== 'user') throw new HttpError(400, 'NOT_A_USER', 'API keys have no user profile');
      return { id: p.id, name: p.name, email: p.email, role: p.role };
    },
  );
};
