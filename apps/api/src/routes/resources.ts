import { asc, eq, sql } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { resources } from '../db/schema.js';
import { notFound } from '../lib/errors.js';
import { idParam, optText, resourceTypeEnum } from '../schemas.js';
import type { RouteOptions } from './context.js';

const resourceSchema = z.object({
  id: z.string(),
  name: z.string(),
  type: resourceTypeEnum,
  phone: z.string().nullable(),
  notes: z.string().nullable(),
  active: z.boolean(),
});

const body = z.object({
  name: z.string().trim().min(1).max(200),
  type: resourceTypeEnum,
  phone: optText(50),
  notes: optText(2000),
  active: z.boolean().optional(),
});

const tags = ['Resources'];

export const resourceRoutes: FastifyPluginAsyncZod<RouteOptions> = async (app, { db }) => {
  app.get(
    '/resources',
    {
      schema: {
        tags,
        summary: 'List guides, drivers and vehicles',
        querystring: z.object({ includeInactive: z.coerce.boolean().default(false) }),
        response: { 200: z.array(resourceSchema) },
      },
    },
    async (req) => {
      const rows = await db
        .select()
        .from(resources)
        .where(req.query.includeInactive ? undefined : eq(resources.active, true))
        .orderBy(asc(resources.type), asc(resources.name));
      return rows;
    },
  );

  app.post(
    '/resources',
    { schema: { tags, summary: 'Add a resource', body, response: { 201: resourceSchema } } },
    async (req, reply) => {
      const [row] = await db
        .insert(resources)
        .values({ ...req.body, phone: req.body.phone ?? null, notes: req.body.notes ?? null })
        .returning();
      reply.code(201);
      return row!;
    },
  );

  app.patch(
    '/resources/:id',
    { schema: { tags, summary: 'Update a resource', params: idParam, body: body.partial(), response: { 200: resourceSchema } } },
    async (req) => {
      const changes = Object.fromEntries(Object.entries(req.body).filter(([, v]) => v !== undefined));
      const [row] = await db
        .update(resources)
        .set({ ...changes, updatedAt: sql`now()` })
        .where(eq(resources.id, req.params.id))
        .returning();
      if (!row) throw notFound('Resource');
      return row;
    },
  );

  app.delete(
    '/resources/:id',
    {
      schema: {
        tags,
        summary: 'Delete a resource',
        description: 'Also removes its bookings. To keep history, set active=false instead.',
        params: idParam,
      },
    },
    async (req, reply) => {
      const deleted = await db.delete(resources).where(eq(resources.id, req.params.id)).returning({ id: resources.id });
      if (deleted.length === 0) throw notFound('Resource');
      reply.code(204).send();
    },
  );
};
