/** Dates are 'YYYY-MM-DD' strings, handled in UTC so they never shift with the browser time zone. */

export function today(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function addMonths(date: string, months: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  return d.toISOString().slice(0, 10);
}

export const startOfMonth = (date: string) => `${date.slice(0, 7)}-01`;
export const endOfMonth = (date: string) => addDays(addMonths(startOfMonth(date), 1), -1);

export function eachDay(start: string, end: string): string[] {
  const out: string[] = [];
  for (let d = start; d <= end; d = addDays(d, 1)) out.push(d);
  return out;
}

export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
}

const fmt = (opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-GB', { ...opts, timeZone: 'UTC' });
const dayFmt = fmt({ weekday: 'short', day: 'numeric', month: 'short' });
const shortFmt = fmt({ day: 'numeric', month: 'short', year: 'numeric' });
const monthFmt = fmt({ month: 'long', year: 'numeric' });

export const formatDay = (date: string) => dayFmt.format(new Date(`${date}T00:00:00Z`));
export const formatDate = (date: string) => shortFmt.format(new Date(`${date}T00:00:00Z`));
export const formatMonth = (date: string) => monthFmt.format(new Date(`${date}T00:00:00Z`));
export const weekday = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();

/** '2026-12-20T14:00' → '14:00' */
export const timeOf = (dt: string) => dt.slice(11, 16);
export const dateOf = (dt: string) => dt.slice(0, 10);

export function nights(start: string, end: string) {
  return daysBetween(start, end);
}
