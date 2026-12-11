import { describe, expect, it } from 'vitest';
import {
  assignmentConflicts,
  itemConflicts,
  tourOverlapConflicts,
  type AssignmentLike,
  type ItemLike,
  type TourLike,
} from '../src/lib/conflicts.js';

const tour = (id: string, startDate: string, endDate: string, status = 'confirmed'): TourLike => ({
  id,
  reference: id.toUpperCase(),
  clientName: `Client ${id}`,
  startDate,
  endDate,
  status,
});

const item = (id: string, kind: string, startsAt: string, endsAt: string, tourId = 'a'): ItemLike => ({
  id,
  tourId,
  kind,
  title: id,
  startsAt,
  endsAt,
});

describe('tour overlap', () => {
  const a = tour('a', '2026-12-10', '2026-12-15');

  it('flags tours that share a day', () => {
    const res = tourOverlapConflicts(a, [tour('b', '2026-12-15', '2026-12-20')], 1);
    expect(res).toHaveLength(1);
    expect(res[0]).toMatchObject({ code: 'TOUR_OVERLAP', relatedTourId: 'b' });
  });

  it('allows back-to-back tours', () => {
    expect(tourOverlapConflicts(a, [tour('b', '2026-12-16', '2026-12-20')], 1)).toEqual([]);
  });

  it('ignores cancelled tours on either side', () => {
    expect(tourOverlapConflicts(a, [tour('b', '2026-12-12', '2026-12-13', 'cancelled')], 1)).toEqual([]);
    expect(tourOverlapConflicts(tour('a', '2026-12-10', '2026-12-15', 'cancelled'), [tour('b', '2026-12-12', '2026-12-13')], 1)).toEqual([]);
  });

  it('respects the concurrency limit', () => {
    const others = [tour('b', '2026-12-11', '2026-12-12'), tour('c', '2026-12-14', '2026-12-15')];
    // Never more than two at once.
    expect(tourOverlapConflicts(a, others, 2)).toEqual([]);
    // Three at once on the 12th.
    const res = tourOverlapConflicts(a, [...others, tour('d', '2026-12-12', '2026-12-13')], 2);
    expect(res.map((c) => c.relatedTourId).sort()).toEqual(['b', 'd']);
  });
});

describe('plan items', () => {
  const a = tour('a', '2026-12-10', '2026-12-12');

  it('lets an activity happen during a stay', () => {
    const stay = item('stay1', 'stay', '2026-12-10T14:00', '2026-12-12T11:00');
    const safari = item('safari', 'activity', '2026-12-11T06:00', '2026-12-11T10:00');
    expect(itemConflicts(safari, a, [stay, safari])).toEqual([]);
  });

  it('flags two hotels on the same night', () => {
    const s1 = item('s1', 'stay', '2026-12-10T14:00', '2026-12-11T11:00');
    const s2 = item('s2', 'stay', '2026-12-10T15:00', '2026-12-11T10:00');
    expect(itemConflicts(s2, a, [s1, s2])).toMatchObject([{ code: 'STAY_OVERLAP', relatedItemId: 's1' }]);
  });

  it('allows check-out and next check-in to touch', () => {
    const s1 = item('s1', 'stay', '2026-12-10T14:00', '2026-12-11T11:00');
    const s2 = item('s2', 'stay', '2026-12-11T11:00', '2026-12-12T11:00');
    expect(itemConflicts(s2, a, [s1, s2])).toEqual([]);
  });

  it('flags overlapping timed entries', () => {
    const t = item('t', 'transfer', '2026-12-11T08:00', '2026-12-11T12:00');
    const lunch = item('lunch', 'meal', '2026-12-11T11:30', '2026-12-11T12:30');
    expect(itemConflicts(lunch, a, [t, lunch])).toMatchObject([{ code: 'ITEM_OVERLAP', relatedItemId: 't' }]);
  });

  it('flags entries outside the tour dates, allowing the whole last day', () => {
    expect(itemConflicts(item('x', 'activity', '2026-12-12T20:00', '2026-12-13T00:00'), a, [])).toEqual([]);
    expect(itemConflicts(item('x', 'activity', '2026-12-09T20:00', '2026-12-10T08:00'), a, [])).toMatchObject([
      { code: 'OUTSIDE_TOUR_DATES' },
    ]);
  });
});

describe('resource bookings', () => {
  const a = tour('a', '2026-12-10', '2026-12-15');
  const b = tour('b', '2026-12-14', '2026-12-20');
  const tours = new Map([a, b].map((t) => [t.id, t]));
  const book = (id: string, tourId: string, startDate: string | null = null, endDate: string | null = null): AssignmentLike => ({
    id,
    tourId,
    resourceId: 'driver1',
    resourceName: 'Sunil (driver)',
    startDate,
    endDate,
  });

  it('flags a driver on two tours at the same time', () => {
    const res = assignmentConflicts(book('x', 'a'), a, [book('x', 'a'), book('y', 'b')], tours);
    expect(res).toMatchObject([{ code: 'RESOURCE_DOUBLE_BOOKED', relatedTourId: 'b' }]);
  });

  it('is fine when the bookings themselves do not overlap', () => {
    const res = assignmentConflicts(book('x', 'a', '2026-12-10', '2026-12-13'), a, [book('y', 'b')], tours);
    expect(res).toEqual([]);
  });

  it('flags a booking outside the tour', () => {
    const res = assignmentConflicts(book('x', 'a', '2026-12-09', '2026-12-11'), a, [], tours);
    expect(res).toMatchObject([{ code: 'OUTSIDE_TOUR_DATES' }]);
  });
});
