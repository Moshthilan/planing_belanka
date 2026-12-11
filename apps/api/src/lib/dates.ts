/**
 * Date helpers. Tour dates are 'YYYY-MM-DD'; plan times are local wall-clock
 * 'YYYY-MM-DDTHH:mm'. Both forms sort correctly as strings, which the overlap
 * checks rely on.
 */

export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
export const DATETIME_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

export function isValidDate(s: string): boolean {
  if (!DATE_RE.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

export function isValidDateTime(s: string): boolean {
  if (!DATETIME_RE.test(s)) return false;
  const [d, t] = s.split('T') as [string, string];
  const [hh, mm] = t.split(':').map(Number) as [number, number];
  return isValidDate(d) && hh < 24 && mm < 60;
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Every date from start to end, inclusive. */
export function eachDay(start: string, end: string): string[] {
  const out: string[] = [];
  for (let d = start; d <= end; d = addDays(d, 1)) out.push(d);
  return out;
}

/** Normalise a DB timestamp ('2026-12-20 14:00:00') to 'YYYY-MM-DDTHH:mm'. */
export function toLocalDateTime(value: string | Date): string {
  if (value instanceof Date) return value.toISOString().slice(0, 16);
  return value.replace(' ', 'T').slice(0, 16);
}

/** Inclusive date ranges (tours, assignments). */
export function dateRangesOverlap(aStart: string, aEnd: string, bStart: string, bEnd: string): boolean {
  return aStart <= bEnd && bStart <= aEnd;
}

/** Half-open time ranges (plan items): touching ends do not overlap. */
export function timeRangesOverlap(aStart: string, aEnd: string, bStart: string, bEnd: string): boolean {
  return aStart < bEnd && bStart < aEnd;
}

export function maxDate(a: string, b: string): string {
  return a > b ? a : b;
}

export function minDate(a: string, b: string): string {
  return a < b ? a : b;
}
