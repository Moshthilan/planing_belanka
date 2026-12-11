import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { badRequest } from '../lib/errors.js';
import { addDays } from '../lib/dates.js';
import { assignmentSchema, conflictSchema, dateStr, itemSchema, tourSchema } from '../schemas.js';
import { conflictsInWindow, loadAssignments, loadItems, toTourDto, toursInWindow } from '../services/schedule.js';
import type { RouteOptions } from './context.js';

const MAX_WINDOW_DAYS = 400;

const windowQuery = z.object({
  from: dateStr.describe('First day of the window (inclusive)'),
  to: dateStr.describe('Last day of the window (inclusive)'),
});

function checkWindow(from: string, to: string) {
  if (to < from) throw badRequest('"to" must be on or after "from"');
  if (addDays(from, MAX_WINDOW_DAYS) < to) throw badRequest(`The window can be at most ${MAX_WINDOW_DAYS} days`);
}

export const scheduleRoutes: FastifyPluginAsyncZod<RouteOptions> = async (app, { db, config }) => {
  app.get(
    '/schedule',
    {
      schema: {
        tags: ['Schedule'],
        summary: 'Everything happening in a date window',
        description: 'Tours that touch the window, each with its full plan and bookings. The main read feed for other apps.',
        querystring: windowQuery.extend({ includeCancelled: z.coerce.boolean().default(false) }),
        response: {
          200: z.object({
            from: z.string(),
            to: z.string(),
            tours: z.array(
              tourSchema.extend({ items: z.array(itemSchema), assignments: z.array(assignmentSchema) }),
            ),
          }),
        },
      },
    },
    async (req) => {
      const { from, to, includeCancelled } = req.query;
      checkWindow(from, to);
      const list = await toursInWindow(db, from, to, { activeOnly: !includeCancelled });
      const ids = list.map((t) => t.id);
      const [items, assignments] = await Promise.all([loadItems(db, ids), loadAssignments(db, { tourIds: ids })]);
      return {
        from,
        to,
        tours: list.map((t) => ({
          ...toTourDto(t),
          items: items.filter((i) => i.tourId === t.id),
          assignments: assignments.filter((a) => a.tourId === t.id),
        })),
      };
    },
  );

  app.get(
    '/conflicts',
    {
      schema: {
        tags: ['Schedule'],
        summary: 'All current schedule conflicts in a date window',
        querystring: windowQuery,
        response: { 200: z.object({ conflicts: z.array(conflictSchema) }) },
      },
    },
    async (req) => {
      const { from, to } = req.query;
      checkWindow(from, to);
      return { conflicts: await conflictsInWindow(db, from, to, config.maxConcurrentTours) };
    },
  );
};
