import type { FastifyRequest } from 'fastify';
import { actor } from '../auth.js';
import type { Config } from '../config.js';
import type { Db } from '../db/client.js';
import { scheduleOverrides } from '../db/schema.js';
import type { Conflict } from '../lib/conflicts.js';
import { ScheduleConflictError } from '../lib/errors.js';

export type RouteOptions = { db: Db; config: Config };

/** Placeholder id for an entity that is being created and has no id yet. */
export const NEW_ID = '00000000-0000-0000-0000-000000000000';

const swapNewId = (c: Conflict, realId?: string): Conflict =>
  JSON.parse(JSON.stringify(c, (_k, v) => (v === NEW_ID ? realId : v))) as Conflict;

/** Stop the request with 409 unless the caller sent an override. */
export function guardConflicts(conflicts: Conflict[], override: { reason: string } | undefined) {
  if (conflicts.length > 0 && !override) throw new ScheduleConflictError(conflicts.map((c) => swapNewId(c)));
}

/** Keep an audit row for every "save anyway". */
export async function recordOverride(
  db: Pick<Db, 'insert'>,
  req: FastifyRequest,
  args: {
    conflicts: Conflict[];
    override: { reason: string } | undefined;
    tourId: string;
    entity: 'tour' | 'item' | 'assignment';
    entityId: string;
  },
) {
  if (!args.override || args.conflicts.length === 0) return;
  await db.insert(scheduleOverrides).values({
    tourId: args.tourId,
    entity: args.entity,
    entityId: args.entityId,
    reason: args.override.reason,
    conflicts: args.conflicts.map((c) => swapNewId(c, args.entityId)),
    ...actor(req),
  });
}
