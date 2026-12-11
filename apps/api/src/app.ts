import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cookie from '@fastify/cookie';
import helmet from '@fastify/helmet';
import jwt from '@fastify/jwt';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import { sql } from 'drizzle-orm';
import Fastify, { type FastifyError, type FastifyInstance } from 'fastify';
import {
  hasZodFastifySchemaValidationErrors,
  jsonSchemaTransform,
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from 'fastify-type-provider-zod';
import { assertCanWrite, authenticate } from './auth.js';
import type { Config } from './config.js';
import type { Db } from './db/client.js';
import { HttpError, ScheduleConflictError } from './lib/errors.js';
import { adminRoutes } from './routes/admin.js';
import { loginRoutes, meRoutes } from './routes/auth.js';
import { resourceRoutes } from './routes/resources.js';
import { scheduleRoutes } from './routes/schedule.js';
import { tourRoutes } from './routes/tours.js';

export const API_PREFIX = '/api/v1';

export async function buildApp(opts: { db: Db; config: Config; logger?: boolean }) {
  const { db, config } = opts;
  const app = Fastify({
    logger: opts.logger === false ? false : { level: config.logLevel },
    trustProxy: true,
  }).withTypeProvider<ZodTypeProvider>();

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  app.setErrorHandler((err: FastifyError, req, reply) => {
    if (hasZodFastifySchemaValidationErrors(err)) {
      return reply.code(400).send({
        error: 'VALIDATION_ERROR',
        message: err.validation.map((v) => `${v.instancePath.replace(/^\//, '') || err.validationContext}: ${v.message}`).join('; '),
        details: err.validation,
      });
    }
    if (err instanceof ScheduleConflictError) {
      return reply.code(409).send({ error: err.code, message: err.message, conflicts: err.conflicts });
    }
    if (err instanceof HttpError) {
      return reply.code(err.statusCode).send({ error: err.code, message: err.message });
    }
    // Postgres unique violation, e.g. duplicate user email.
    if ((err as { code?: string }).code === '23505' || (err as { cause?: { code?: string } }).cause?.code === '23505') {
      return reply.code(409).send({ error: 'DUPLICATE', message: 'A record with these details already exists' });
    }
    if (err.statusCode && err.statusCode < 500) {
      return reply.code(err.statusCode).send({ error: err.code ?? 'ERROR', message: err.message });
    }
    req.log.error(err);
    return reply.code(500).send({ error: 'INTERNAL_ERROR', message: 'Something went wrong' });
  });

  await app.register(helmet, { contentSecurityPolicy: false });
  await app.register(cookie);
  await app.register(jwt, { secret: config.jwtSecret });
  await app.register(rateLimit, { global: false });

  if (config.corsOrigins.length) {
    // Only needed when another app calls the API from a browser on a different origin.
    app.addHook('onRequest', async (req, reply) => {
      const origin = req.headers.origin;
      if (origin && config.corsOrigins.includes(origin)) {
        reply.header('Access-Control-Allow-Origin', origin);
        reply.header('Vary', 'Origin');
        reply.header('Access-Control-Allow-Headers', 'Authorization, Content-Type');
        reply.header('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
        if (req.method === 'OPTIONS') return reply.code(204).send();
      }
    });
  }

  await app.register(swagger, {
    openapi: {
      info: {
        title: 'Belanka Plan API',
        version: '1.0.0',
        description:
          'Tour scheduling service for Belanka Travels. Authenticate with the admin session cookie or `Authorization: Bearer blt_…` API keys. ' +
          'Writes that overlap the schedule return **409 SCHEDULE_CONFLICT** with the conflicts; repeat the request with `override: { reason }` to save anyway.',
      },
      components: {
        securitySchemes: {
          apiKey: { type: 'http', scheme: 'bearer', description: 'API key created by an admin (blt_…)' },
          session: { type: 'apiKey', in: 'cookie', name: 'plan_session' },
        },
      },
      security: [{ apiKey: [] }, { session: [] }],
    },
    transform: jsonSchemaTransform,
  });
  await app.register(swaggerUi, { routePrefix: '/api/docs' });

  app.get('/api/health', { schema: { hide: true } }, async (_req, reply) => {
    try {
      await db.execute(sql`select 1`);
      return { status: 'ok', version: config.version };
    } catch {
      return reply.code(503).send({ status: 'db_unavailable', version: config.version });
    }
  });

  await app.register(
    async (api) => {
      await api.register(loginRoutes, { db, config });

      // Everything else needs a signed-in user or an API key.
      await api.register(async (secured) => {
        secured.addHook('onRequest', async (req) => {
          req.principal = await authenticate(app, db, req);
          assertCanWrite(req.principal, req.method);
        });
        await secured.register(meRoutes, { db, config });
        await secured.register(tourRoutes, { db, config });
        await secured.register(resourceRoutes, { db, config });
        await secured.register(scheduleRoutes, { db, config });
        await secured.register(adminRoutes, { db, config });
      });
    },
    { prefix: API_PREFIX },
  );

  await serveAdminPanel(app as unknown as FastifyInstance, config);
  return app;
}

/** Default location of the built admin panel: apps/web/dist next to apps/api. */
const defaultWebDist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../web/dist');

/**
 * Serve the React admin panel from the same server, so production is one container.
 * Unknown paths outside /api get index.html (the panel's own routes).
 */
async function serveAdminPanel(app: FastifyInstance, config: Config) {
  const root = config.webDist ?? defaultWebDist;
  const hasPanel = existsSync(path.join(root, 'index.html'));
  const pageHeaders = (reply: { header: (k: string, v: string) => unknown }) => {
    reply.header('Cache-Control', 'no-cache');
    reply.header(
      'Content-Security-Policy',
      "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
    );
    reply.header('X-Robots-Tag', 'noindex, nofollow');
  };

  if (hasPanel) {
    await app.register(fastifyStatic, {
      root,
      index: false,
      wildcard: false,
      setHeaders: (res, filePath) => {
        // Built files have content hashes in their names, so they never change.
        if (filePath.includes(`${path.sep}assets${path.sep}`)) res.header('Cache-Control', 'public, max-age=31536000, immutable');
      },
    });
  }

  app.setNotFoundHandler((req, reply) => {
    if (req.url.startsWith('/api') || !hasPanel || req.method !== 'GET') {
      return reply.code(404).send({ error: 'NOT_FOUND', message: `Route ${req.method} ${req.url} not found` });
    }
    pageHeaders(reply);
    return reply.sendFile('index.html', { cacheControl: false });
  });
}
