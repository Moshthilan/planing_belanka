import { and, asc, count, desc, eq, gte, ilike, inArray, lte, or, sql, type SQL } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { actor } from '../auth.js';
import {
  planItems,
  resourceAssignments,
  resources,
  scheduleOverrides,
  tours,
  users,
} from '../db/schema.js';
import { dedupeMirrors } from '../lib/conflicts.js';
import { badRequest, notFound } from '../lib/errors.js';
import {
  assignmentSchema,
  conflictSchema,
  dateStr,
  dateTimeStr,
  idParam,
  itemSchema,
  optText,
  overrideSchema,
  planItemKindEnum,
  tourSchema,
  tourStatusEnum,
} from '../schemas.js';
import {
  conflictsForState,
  loadAssignments,
  loadTourState,
  newConflicts,
  toItemDto,
  toTourDto,
  type TourState,
} from '../services/schedule.js';
import { guardConflicts, NEW_ID, recordOverride, type RouteOptions } from './context.js';

const tourBody = z.object({
  clientName: z.string().trim().min(1).max(200),
  pax: z.number().int().min(1).max(1000),
  startDate: dateStr,
  endDate: dateStr,
  status: tourStatusEnum.optional(),
  contactPhone: optText(50),
  contactEmail: optText(200),
  notes: optText(5000),
  override: overrideSchema,
});

const itemBody = z.object({
  kind: planItemKindEnum,
  title: z.string().trim().min(1).max(200),
  location: optText(200),
  startsAt: dateTimeStr,
  endsAt: dateTimeStr,
  confirmationRef: optText(100),
  notes: optText(5000),
  override: overrideSchema,
});

const assignmentBody = z.object({
  resourceId: z.uuid(),
  startDate: dateStr.nullish().describe('Leave empty to book the resource for the whole tour'),
  endDate: dateStr.nullish(),
  notes: optText(1000),
  override: overrideSchema,
});

const itemParams = z.object({ id: z.uuid(), itemId: z.uuid() });
const assignmentParams = z.object({ id: z.uuid(), assignmentId: z.uuid() });

const tourDetail = z.object({
  tour: tourSchema,
  items: z.array(itemSchema),
  assignments: z.array(assignmentSchema),
  conflicts: z.array(conflictSchema),
  overrides: z.array(
    z.object({
      id: z.string(),
      entity: z.string(),
      reason: z.string(),
      conflicts: z.array(conflictSchema),
      userName: z.string().nullable(),
      createdAt: z.string(),
    }),
  ),
});

const tag = ['Tours'];

export const tourRoutes: FastifyPluginAsyncZod<RouteOptions> = async (app, { db, config }) => {
  const max = config.maxConcurrentTours;

  async function mustLoad(id: string): Promise<TourState> {
    const state = await loadTourState(db, id);
    if (!state) throw notFound('Tour');
    return state;
  }

  app.get(
    '/tours',
    {
      schema: {
        tags: tag,
        summary: 'List tours',
        querystring: z.object({
          from: dateStr.optional().describe('Only tours ending on or after this date'),
          to: dateStr.optional().describe('Only tours starting on or before this date'),
          status: z.union([tourStatusEnum, z.array(tourStatusEnum)]).optional(),
          q: z.string().trim().max(100).optional().describe('Search client name, reference, phone or email'),
          limit: z.coerce.number().int().min(1).max(500).default(100),
          offset: z.coerce.number().int().min(0).default(0),
        }),
        response: {
          200: z.object({
            data: z.array(tourSchema.extend({ itemCount: z.number().int() })),
            total: z.number().int(),
          }),
        },
      },
    },
    async (req) => {
      const { from, to, status, q, limit, offset } = req.query;
      const conds: SQL[] = [];
      if (from) conds.push(gte(tours.endDate, from));
      if (to) conds.push(lte(tours.startDate, to));
      if (status) conds.push(inArray(tours.status, Array.isArray(status) ? status : [status]));
      if (q) {
        const like = `%${q.replace(/[%_\\]/g, '\\$&')}%`;
        conds.push(
          or(
            ilike(tours.clientName, like),
            ilike(tours.reference, like),
            ilike(tours.contactPhone, like),
            ilike(tours.contactEmail, like),
          )!,
        );
      }
      const where = conds.length ? and(...conds) : undefined;
      // Written out in full: Drizzle leaves column names unqualified inside a raw subquery.
      const itemCount = sql<number>`(select count(*)::int from plan_items pi where pi.tour_id = "tours"."id")`;
      const [rows, [totalRow]] = await Promise.all([
        db
          .select({ tour: tours, itemCount })
          .from(tours)
          .where(where)
          .orderBy(asc(tours.startDate), asc(tours.reference))
          .limit(limit)
          .offset(offset),
        db.select({ n: count() }).from(tours).where(where),
      ]);
      return {
        data: rows.map((r) => ({ ...toTourDto(r.tour), itemCount: Number(r.itemCount) })),
        total: Number(totalRow?.n ?? 0),
      };
    },
  );

  app.post(
    '/tours',
    {
      schema: {
        tags: tag,
        summary: 'Create a tour (minimal record)',
        description: 'Only client name, pax and dates are required. The plan can be filled in later.',
        body: tourBody,
        response: { 201: tourSchema },
      },
    },
    async (req, reply) => {
      const { override, ...b } = req.body;
      if (b.endDate < b.startDate) throw badRequest('End date must be on or after the start date');

      const candidate = {
        id: NEW_ID,
        reference: 'NEW',
        clientName: b.clientName,
        startDate: b.startDate,
        endDate: b.endDate,
        status: b.status ?? 'draft',
      };
      const conflicts = await newConflicts(db, null, { tour: candidate, items: [], assignments: [] }, max);
      guardConflicts(conflicts, override);

      const { userId } = actor(req);
      const tour = await db.transaction(async (tx) => {
        const seqResult = await tx.execute<{ n: string }>(sql`select nextval('tour_ref_seq')::text as n`);
        const n = (seqResult as unknown as { rows: { n: string }[] }).rows[0]!.n;
        const reference = `BLT-${b.startDate.slice(0, 4)}-${n.padStart(4, '0')}`;
        const [row] = await tx
          .insert(tours)
          .values({
            ...b,
            contactPhone: b.contactPhone ?? null,
            contactEmail: b.contactEmail ?? null,
            notes: b.notes ?? null,
            reference,
            createdBy: userId,
            updatedBy: userId,
          })
          .returning();
        await recordOverride(tx, req, { conflicts, override, tourId: row!.id, entity: 'tour', entityId: row!.id });
        return row!;
      });
      reply.code(201);
      return toTourDto(tour);
    },
  );

  app.get(
    '/tours/:id',
    {
      schema: {
        tags: tag,
        summary: 'Tour with its plan, bookings, current conflicts and override history',
        params: idParam,
        response: { 200: tourDetail },
      },
    },
    async (req) => {
      const state = await mustLoad(req.params.id);
      const [conflicts, overrides] = await Promise.all([
        conflictsForState(db, state, max).then((c) => dedupeMirrors(c)),
        db
          .select({
            id: scheduleOverrides.id,
            entity: scheduleOverrides.entity,
            reason: scheduleOverrides.reason,
            conflicts: scheduleOverrides.conflicts,
            userName: users.name,
            createdAt: scheduleOverrides.createdAt,
          })
          .from(scheduleOverrides)
          .leftJoin(users, eq(users.id, scheduleOverrides.userId))
          .where(eq(scheduleOverrides.tourId, state.tour.id))
          .orderBy(desc(scheduleOverrides.createdAt)),
      ]);
      return {
        tour: toTourDto(state.tour as typeof tours.$inferSelect),
        items: state.items as z.infer<typeof itemSchema>[],
        assignments: state.assignments as z.infer<typeof assignmentSchema>[],
        conflicts,
        overrides: overrides.map((o) => ({
          ...o,
          conflicts: o.conflicts as z.infer<typeof conflictSchema>[],
          createdAt: o.createdAt.toISOString(),
        })),
      };
    },
  );

  app.patch(
    '/tours/:id',
    {
      schema: { tags: tag, summary: 'Update a tour', params: idParam, body: tourBody.partial(), response: { 200: tourSchema } },
    },
    async (req) => {
      const before = await mustLoad(req.params.id);
      const { override, ...changes } = req.body;
      const merged = { ...before.tour, ...stripUndefined(changes) };
      if (merged.endDate < merged.startDate) throw badRequest('End date must be on or after the start date');

      const conflicts = await newConflicts(db, before, { ...before, tour: merged }, max);
      guardConflicts(conflicts, override);

      const tour = await db.transaction(async (tx) => {
        const [row] = await tx
          .update(tours)
          .set({ ...stripUndefined(changes), updatedBy: actor(req).userId, updatedAt: sql`now()` })
          .where(eq(tours.id, req.params.id))
          .returning();
        await recordOverride(tx, req, { conflicts, override, tourId: row!.id, entity: 'tour', entityId: row!.id });
        return row!;
      });
      return toTourDto(tour);
    },
  );

  app.delete(
    '/tours/:id',
    { schema: { tags: tag, summary: 'Delete a tour and its whole plan', params: idParam } },
    async (req, reply) => {
      const deleted = await db.delete(tours).where(eq(tours.id, req.params.id)).returning({ id: tours.id });
      if (deleted.length === 0) throw notFound('Tour');
      reply.code(204).send();
    },
  );

  // ---- Plan items ----

  app.post(
    '/tours/:id/items',
    {
      schema: {
        tags: ['Plan'],
        summary: 'Add a plan entry (stay, activity, transfer, meal…)',
        params: idParam,
        body: itemBody,
        response: { 201: itemSchema },
      },
    },
    async (req, reply) => {
      const before = await mustLoad(req.params.id);
      const { override, ...b } = req.body;
      if (b.endsAt <= b.startsAt) throw badRequest('End time must be after the start time');

      const candidate = { id: NEW_ID, tourId: before.tour.id, kind: b.kind, title: b.title, startsAt: b.startsAt, endsAt: b.endsAt };
      const conflicts = await newConflicts(db, before, { ...before, items: [...before.items, candidate] }, max, NEW_ID);
      guardConflicts(conflicts, override);

      const item = await db.transaction(async (tx) => {
        const [row] = await tx
          .insert(planItems)
          .values({
            ...b,
            location: b.location ?? null,
            confirmationRef: b.confirmationRef ?? null,
            notes: b.notes ?? null,
            tourId: before.tour.id,
          })
          .returning();
        await touchTour(tx, before.tour.id, actor(req).userId);
        await recordOverride(tx, req, { conflicts, override, tourId: before.tour.id, entity: 'item', entityId: row!.id });
        return row!;
      });
      reply.code(201);
      return toItemDto(item);
    },
  );

  app.patch(
    '/tours/:id/items/:itemId',
    {
      schema: { tags: ['Plan'], summary: 'Update a plan entry', params: itemParams, body: itemBody.partial(), response: { 200: itemSchema } },
    },
    async (req) => {
      const before = await mustLoad(req.params.id);
      const existing = before.items.find((i) => i.id === req.params.itemId);
      if (!existing) throw notFound('Plan entry');
      const { override, ...changes } = req.body;
      const merged = { ...existing, ...stripUndefined(changes) };
      if (merged.endsAt <= merged.startsAt) throw badRequest('End time must be after the start time');

      const after = { ...before, items: before.items.map((i) => (i.id === existing.id ? merged : i)) };
      const conflicts = await newConflicts(db, before, after, max, existing.id);
      guardConflicts(conflicts, override);

      const item = await db.transaction(async (tx) => {
        const [row] = await tx
          .update(planItems)
          .set({ ...stripUndefined(changes), updatedAt: sql`now()` })
          .where(eq(planItems.id, existing.id))
          .returning();
        await touchTour(tx, before.tour.id, actor(req).userId);
        await recordOverride(tx, req, { conflicts, override, tourId: before.tour.id, entity: 'item', entityId: existing.id });
        return row!;
      });
      return toItemDto(item);
    },
  );

  app.delete(
    '/tours/:id/items/:itemId',
    { schema: { tags: ['Plan'], summary: 'Delete a plan entry', params: itemParams } },
    async (req, reply) => {
      const deleted = await db
        .delete(planItems)
        .where(and(eq(planItems.id, req.params.itemId), eq(planItems.tourId, req.params.id)))
        .returning({ id: planItems.id });
      if (deleted.length === 0) throw notFound('Plan entry');
      await touchTour(db, req.params.id, actor(req).userId);
      reply.code(204).send();
    },
  );

  // ---- Resource assignments ----

  app.post(
    '/tours/:id/assignments',
    {
      schema: {
        tags: ['Plan'],
        summary: 'Book a guide, driver or vehicle on the tour',
        params: idParam,
        body: assignmentBody,
        response: { 201: assignmentSchema },
      },
    },
    async (req, reply) => {
      const before = await mustLoad(req.params.id);
      const { override, ...b } = req.body;
      const [resource] = await db.select().from(resources).where(eq(resources.id, b.resourceId));
      if (!resource) throw notFound('Resource');
      if (!resource.active) throw badRequest(`${resource.name} is inactive`);
      if ((b.startDate ?? null) !== null && (b.endDate ?? null) !== null && b.endDate! < b.startDate!) {
        throw badRequest('End date must be on or after the start date');
      }

      const candidate = {
        id: NEW_ID,
        tourId: before.tour.id,
        resourceId: resource.id,
        resourceName: resource.name,
        startDate: b.startDate ?? null,
        endDate: b.endDate ?? null,
      };
      const conflicts = await newConflicts(db, before, { ...before, assignments: [...before.assignments, candidate] }, max);
      guardConflicts(conflicts, override);

      const id = await db.transaction(async (tx) => {
        const [row] = await tx
          .insert(resourceAssignments)
          .values({
            tourId: before.tour.id,
            resourceId: resource.id,
            startDate: b.startDate ?? null,
            endDate: b.endDate ?? null,
            notes: b.notes ?? null,
          })
          .returning({ id: resourceAssignments.id });
        await touchTour(tx, before.tour.id, actor(req).userId);
        await recordOverride(tx, req, { conflicts, override, tourId: before.tour.id, entity: 'assignment', entityId: row!.id });
        return row!.id;
      });
      const [saved] = (await loadAssignments(db, { tourIds: [before.tour.id] })).filter((a) => a.id === id);
      reply.code(201);
      return saved!;
    },
  );

  app.delete(
    '/tours/:id/assignments/:assignmentId',
    { schema: { tags: ['Plan'], summary: 'Remove a resource booking', params: assignmentParams } },
    async (req, reply) => {
      const deleted = await db
        .delete(resourceAssignments)
        .where(and(eq(resourceAssignments.id, req.params.assignmentId), eq(resourceAssignments.tourId, req.params.id)))
        .returning({ id: resourceAssignments.id });
      if (deleted.length === 0) throw notFound('Booking');
      await touchTour(db, req.params.id, actor(req).userId);
      reply.code(204).send();
    },
  );
};

function stripUndefined<T extends Record<string, unknown>>(o: T): { [K in keyof T]: Exclude<T[K], undefined> } {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as never;
}

async function touchTour(db: Pick<RouteOptions['db'], 'update'>, tourId: string, userId: string | null) {
  await db.update(tours).set({ updatedAt: sql`now()`, updatedBy: userId }).where(eq(tours.id, tourId));
}
