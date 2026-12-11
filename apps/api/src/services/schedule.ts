import { and, asc, eq, gte, inArray, lte, ne } from 'drizzle-orm';
import type { Db } from '../db/client.js';
import { planItems, resourceAssignments, resources, tours, type PlanItem, type Tour } from '../db/schema.js';
import {
  dedupeMirrors,
  tourConflicts,
  type AssignmentLike,
  type Conflict,
  type ItemLike,
  type TourLike,
} from '../lib/conflicts.js';
import { toLocalDateTime } from '../lib/dates.js';

export type TourState = {
  tour: TourLike;
  items: ItemLike[];
  assignments: AssignmentLike[];
};

export type ItemDto = Omit<PlanItem, 'startsAt' | 'endsAt' | 'createdAt' | 'updatedAt'> & {
  startsAt: string;
  endsAt: string;
  createdAt: string;
  updatedAt: string;
};

export function toItemDto(i: PlanItem): ItemDto {
  return {
    ...i,
    startsAt: toLocalDateTime(i.startsAt),
    endsAt: toLocalDateTime(i.endsAt),
    createdAt: i.createdAt.toISOString(),
    updatedAt: i.updatedAt.toISOString(),
  };
}

export function toTourDto(t: Tour) {
  return { ...t, createdAt: t.createdAt.toISOString(), updatedAt: t.updatedAt.toISOString() };
}

export async function loadItems(db: Db, tourIds: string[]): Promise<ItemDto[]> {
  if (tourIds.length === 0) return [];
  const rows = await db
    .select()
    .from(planItems)
    .where(inArray(planItems.tourId, tourIds))
    .orderBy(asc(planItems.startsAt), asc(planItems.createdAt));
  return rows.map(toItemDto);
}

export async function loadAssignments(db: Db, where: { tourIds?: string[]; resourceIds?: string[] }) {
  const cond = where.tourIds
    ? inArray(resourceAssignments.tourId, where.tourIds)
    : inArray(resourceAssignments.resourceId, where.resourceIds ?? []);
  if ((where.tourIds ?? where.resourceIds ?? []).length === 0) return [];
  return db
    .select({
      id: resourceAssignments.id,
      tourId: resourceAssignments.tourId,
      resourceId: resourceAssignments.resourceId,
      resourceName: resources.name,
      resourceType: resources.type,
      startDate: resourceAssignments.startDate,
      endDate: resourceAssignments.endDate,
      notes: resourceAssignments.notes,
    })
    .from(resourceAssignments)
    .innerJoin(resources, eq(resources.id, resourceAssignments.resourceId))
    .where(cond)
    .orderBy(asc(resources.name));
}

export async function loadTourState(db: Db, tourId: string): Promise<TourState | null> {
  const [tour] = await db.select().from(tours).where(eq(tours.id, tourId));
  if (!tour) return null;
  const [items, assignments] = await Promise.all([loadItems(db, [tourId]), loadAssignments(db, { tourIds: [tourId] })]);
  return { tour, items, assignments };
}

/** Tours whose dates overlap the window, optionally only active ones. */
export async function toursInWindow(db: Db, from: string, to: string, opts: { activeOnly?: boolean } = {}) {
  const conds = [lte(tours.startDate, to), gte(tours.endDate, from)];
  if (opts.activeOnly) conds.push(ne(tours.status, 'cancelled'));
  return db
    .select()
    .from(tours)
    .where(and(...conds))
    .orderBy(asc(tours.startDate), asc(tours.reference));
}

/** All conflicts for one tour in a given (possibly not yet saved) state. Item pairs appear from both sides. */
export async function conflictsForState(db: Db, state: TourState, maxConcurrentTours: number): Promise<Conflict[]> {
  if (state.tour.status === 'cancelled') return [];
  const otherTours = (await toursInWindow(db, state.tour.startDate, state.tour.endDate, { activeOnly: true })).filter(
    (t) => t.id !== state.tour.id,
  );

  const resourceIds = [...new Set(state.assignments.map((a) => a.resourceId))];
  const otherAssignments = (await loadAssignments(db, { resourceIds })).filter((a) => a.tourId !== state.tour.id);
  // Tours that hold those other assignments may lie outside the window: load them too.
  const missingTourIds = [...new Set(otherAssignments.map((a) => a.tourId))].filter(
    (id) => !otherTours.some((t) => t.id === id),
  );
  const extraTours = missingTourIds.length ? await db.select().from(tours).where(inArray(tours.id, missingTourIds)) : [];

  const all = tourConflicts({
    tour: state.tour,
    items: state.items,
    assignments: state.assignments,
    otherTours: [...otherTours, ...extraTours],
    otherAssignments,
    maxConcurrentTours,
  });
  // Extra tours only feed the resource check, never the tour overlap check.
  return all.filter((c) => c.code !== 'TOUR_OVERLAP' || otherTours.some((t) => t.id === c.relatedTourId));
}

const conflictKey = (c: Conflict) =>
  [c.code, c.tourId, c.itemId, c.assignmentId, c.relatedTourId, c.relatedItemId, c.resourceId].join('|');

/**
 * Conflicts the change would introduce. Conflicts that already existed (and so were
 * overridden earlier) are not raised again on every later edit.
 */
export async function newConflicts(
  db: Db,
  before: TourState | null,
  after: TourState,
  maxConcurrentTours: number,
  focusId?: string,
): Promise<Conflict[]> {
  const [prev, next] = await Promise.all([
    before ? conflictsForState(db, before, maxConcurrentTours) : Promise.resolve([]),
    conflictsForState(db, after, maxConcurrentTours),
  ]);
  const seen = new Set(prev.map(conflictKey));
  return dedupeMirrors(next.filter((c) => !seen.has(conflictKey(c))), focusId);
}

/** Every current conflict across the tours that touch a window, for dashboards. */
export async function conflictsInWindow(db: Db, from: string, to: string, maxConcurrentTours: number) {
  const windowTours = await toursInWindow(db, from, to, { activeOnly: true });
  if (windowTours.length === 0) return [];
  const ids = windowTours.map((t) => t.id);
  const [items, assignments] = await Promise.all([loadItems(db, ids), loadAssignments(db, { tourIds: ids })]);
  const results = await Promise.all(
    windowTours.map((tour) =>
      conflictsForState(
        db,
        {
          tour,
          items: items.filter((i) => i.tourId === tour.id),
          assignments: assignments.filter((a) => a.tourId === tour.id),
        },
        maxConcurrentTours,
      ),
    ),
  );
  return results.map((r) => dedupeMirrors(r)).flat();
}
