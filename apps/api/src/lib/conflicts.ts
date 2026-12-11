import { addDays, dateRangesOverlap, eachDay, maxDate, minDate, timeRangesOverlap } from './dates.js';

export type ConflictCode =
  | 'TOUR_OVERLAP'
  | 'STAY_OVERLAP'
  | 'ITEM_OVERLAP'
  | 'OUTSIDE_TOUR_DATES'
  | 'RESOURCE_DOUBLE_BOOKED';

export type Conflict = {
  code: ConflictCode;
  message: string;
  /** The tour the conflict belongs to. */
  tourId: string;
  /** The item or assignment in that tour that conflicts, if any. */
  itemId?: string;
  assignmentId?: string;
  /** The other side of the conflict. */
  relatedTourId?: string;
  relatedItemId?: string;
  resourceId?: string;
};

export type TourLike = {
  id: string;
  reference: string;
  clientName: string;
  startDate: string;
  endDate: string;
  status: string;
};

export type ItemLike = {
  id: string;
  tourId: string;
  kind: string;
  title: string;
  startsAt: string;
  endsAt: string;
};

export type AssignmentLike = {
  id: string;
  tourId: string;
  resourceId: string;
  resourceName: string;
  startDate: string | null;
  endDate: string | null;
};

export const isActive = (t: { status: string }) => t.status !== 'cancelled';

/** '2026-12-20T14:00' → '2026-12-20 14:00' for messages. */
const when = (dt: string) => dt.replace('T', ' ');

const tourLabel = (t: TourLike) => `${t.reference} (${t.clientName}, ${t.startDate} – ${t.endDate})`;

/**
 * Tours running at the same time. With maxConcurrent = 1, any overlap is a conflict;
 * with N, a conflict is raised only on days where more than N tours run at once.
 */
export function tourOverlapConflicts(tour: TourLike, others: TourLike[], maxConcurrent: number): Conflict[] {
  if (!isActive(tour)) return [];
  const overlapping = others.filter(
    (o) => o.id !== tour.id && isActive(o) && dateRangesOverlap(tour.startDate, tour.endDate, o.startDate, o.endDate),
  );
  if (overlapping.length === 0) return [];

  // Days within this tour where the total running count exceeds the limit.
  const busyDays = new Set(
    eachDay(tour.startDate, tour.endDate).filter(
      (day) => 1 + overlapping.filter((o) => o.startDate <= day && day <= o.endDate).length > maxConcurrent,
    ),
  );
  if (busyDays.size === 0) return [];

  return overlapping
    .filter((o) => eachDay(maxDate(tour.startDate, o.startDate), minDate(tour.endDate, o.endDate)).some((d) => busyDays.has(d)))
    .map((o) => ({
      code: 'TOUR_OVERLAP' as const,
      message:
        maxConcurrent === 1
          ? `Overlaps tour ${tourLabel(o)}`
          : `More than ${maxConcurrent} tours at once, including ${tourLabel(o)}`,
      tourId: tour.id,
      relatedTourId: o.id,
    }));
}

/** Is the item inside the tour's days? Tour end date is inclusive, so the item may end by midnight after it. */
export function outsideTourConflict(item: ItemLike, tour: TourLike): Conflict | null {
  const tourStart = `${tour.startDate}T00:00`;
  const tourEnd = `${addDays(tour.endDate, 1)}T00:00`;
  if (item.startsAt >= tourStart && item.endsAt <= tourEnd) return null;
  return {
    code: 'OUTSIDE_TOUR_DATES',
    message: `"${item.title}" (${when(item.startsAt)} – ${when(item.endsAt)}) is outside the tour dates ${tour.startDate} – ${tour.endDate}`,
    tourId: tour.id,
    itemId: item.id,
  };
}

/**
 * Overlaps within one tour. Stays only clash with stays (two hotels on the same night);
 * timed entries only clash with other timed entries, since activities happen during stays.
 */
export function itemOverlapConflicts(item: ItemLike, siblings: ItemLike[]): Conflict[] {
  const isStay = item.kind === 'stay';
  return siblings
    .filter(
      (s) =>
        s.id !== item.id &&
        s.tourId === item.tourId &&
        (s.kind === 'stay') === isStay &&
        timeRangesOverlap(item.startsAt, item.endsAt, s.startsAt, s.endsAt),
    )
    .map((s) => ({
      code: isStay ? ('STAY_OVERLAP' as const) : ('ITEM_OVERLAP' as const),
      message: `Overlaps ${isStay ? 'stay' : 'plan entry'} "${s.title}" (${when(s.startsAt)} – ${when(s.endsAt)})`,
      tourId: item.tourId,
      itemId: item.id,
      relatedItemId: s.id,
    }));
}

export function itemConflicts(item: ItemLike, tour: TourLike, siblings: ItemLike[]): Conflict[] {
  const out = itemOverlapConflicts(item, siblings);
  const outside = outsideTourConflict(item, tour);
  if (outside) out.unshift(outside);
  return out;
}

/** The days an assignment covers: its own range, or the whole tour when not set. */
export function effectiveRange(a: AssignmentLike, tour: TourLike): [string, string] {
  return [a.startDate ?? tour.startDate, a.endDate ?? tour.endDate];
}

/** A guide, driver or vehicle booked on two active tours on overlapping days. */
export function assignmentConflicts(
  assignment: AssignmentLike,
  tour: TourLike,
  others: AssignmentLike[],
  toursById: Map<string, TourLike>,
): Conflict[] {
  if (!isActive(tour)) return [];
  const [start, end] = effectiveRange(assignment, tour);
  const out: Conflict[] = [];

  if (start < tour.startDate || end > tour.endDate) {
    out.push({
      code: 'OUTSIDE_TOUR_DATES',
      message: `${assignment.resourceName} is booked ${start} – ${end}, outside the tour dates ${tour.startDate} – ${tour.endDate}`,
      tourId: tour.id,
      assignmentId: assignment.id,
      resourceId: assignment.resourceId,
    });
  }

  for (const o of others) {
    if (o.id === assignment.id || o.resourceId !== assignment.resourceId) continue;
    const otherTour = toursById.get(o.tourId);
    if (!otherTour || !isActive(otherTour)) continue;
    const [oStart, oEnd] = effectiveRange(o, otherTour);
    if (!dateRangesOverlap(start, end, oStart, oEnd)) continue;
    out.push({
      code: 'RESOURCE_DOUBLE_BOOKED',
      message:
        otherTour.id === tour.id
          ? `${assignment.resourceName} is already booked on this tour ${oStart} – ${oEnd}`
          : `${assignment.resourceName} is already booked ${oStart} – ${oEnd} on tour ${tourLabel(otherTour)}`,
      tourId: tour.id,
      assignmentId: assignment.id,
      relatedTourId: otherTour.id,
      resourceId: assignment.resourceId,
    });
  }
  return out;
}

/** Every conflict for one tour, given its plan and the rest of the schedule. */
export function tourConflicts(input: {
  tour: TourLike;
  items: ItemLike[];
  assignments: AssignmentLike[];
  otherTours: TourLike[];
  otherAssignments: AssignmentLike[];
  maxConcurrentTours: number;
}): Conflict[] {
  const { tour, items, assignments, otherTours, otherAssignments, maxConcurrentTours } = input;
  if (!isActive(tour)) return [];
  const toursById = new Map([tour, ...otherTours].map((t) => [t.id, t]));
  const out = tourOverlapConflicts(tour, otherTours, maxConcurrentTours);
  for (const item of items) out.push(...itemConflicts(item, tour, items));
  const allAssignments = [...assignments, ...otherAssignments];
  for (const a of assignments) out.push(...assignmentConflicts(a, tour, allAssignments, toursById));
  return out;
}

/**
 * Item overlaps are found from both sides (A overlaps B, B overlaps A). Keep one of each
 * pair, preferring the side of `focusId` (the entry being saved) when given.
 */
export function dedupeMirrors(conflicts: Conflict[], focusId?: string): Conflict[] {
  const pairKey = (c: Conflict) => (c.itemId && c.relatedItemId ? [c.code, ...[c.itemId, c.relatedItemId].sort()].join('|') : null);
  const ordered = focusId ? [...conflicts].sort((a, b) => Number(b.itemId === focusId) - Number(a.itemId === focusId)) : conflicts;
  const seen = new Set<string>();
  const keep = new Set<Conflict>();
  for (const c of ordered) {
    const key = pairKey(c);
    if (key && seen.has(key)) continue;
    if (key) seen.add(key);
    keep.add(c);
  }
  return conflicts.filter((c) => keep.has(c));
}
