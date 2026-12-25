import { countOf } from '#lib/format.js';
import { DAY_MS, partsInZone, zonedDateFormat } from '#lib/wall-clock.js';

// Time-zone aware dates. Every Intl call names its zone, so Node in dev and workerd (UTC)
// give the same answer.

/** "July 29, 2026", in the given zone. */
export function formatDate(date: Date, timeZone: string): string {
  return zonedDateFormat(timeZone, { month: 'long', day: 'numeric', year: 'numeric' }).format(date);
}

/** "July 29, 2026 at 14:07 UTC": a date with its time and zone, for operational mail. */
export function formatTimestamp(date: Date, timeZone: string): string {
  return (
    zonedDateFormat(timeZone, {
      month: 'long',
      day: 'numeric',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
      timeZoneName: 'short',
    })
      .format(date)
      // Only the comma before the clock time; the first would give "July 22 at 2026".
      .replace(/,\s(?=\d{1,2}:\d{2})/, ' at ')
  );
}

/** "14 minutes ago", rounded down; under 45 seconds is "just now". */
export function formatAge(seconds: number): string {
  if (seconds < 45) return 'just now';
  const units: [limit: number, size: number, name: string][] = [
    [60, 1, 'second'],
    [3600, 60, 'minute'],
    [86_400, 3600, 'hour'],
  ];
  const [, size, name] = units.find(([limit]) => seconds < limit) ?? [0, 86_400, 'day'];
  return `${countOf(Math.floor(seconds / size), name)} ago`;
}

const pad = (n: number) => String(n).padStart(2, '0');
const isoDate = (p: { year: number; month: number; day: number }) =>
  `${p.year}-${pad(p.month)}-${pad(p.day)}`;

/** Local wall-clock `YYYY-MM-DD HH:MM:SS` with no zone suffix, so a spreadsheet parses it. */
export function dateTimeInZone(date: Date, timeZone: string): string {
  const p = partsInZone(date, timeZone);
  return `${isoDate(p)} ${pad(p.hour)}:${pad(p.minute)}:${pad(p.second)}`;
}

/** The restaurant's day and hour. `date` is ISO `YYYY-MM-DD`, a birthday run's `local_date`. */
export function todayInZone(
  now: Date,
  timeZone: string,
): { date: string; month: number; day: number; hour: number } {
  const p = partsInZone(now, timeZone);
  return { date: isoDate(p), month: p.month, day: p.day, hour: p.hour };
}

// Milliseconds the zone's wall clock is ahead of UTC at `instant`.
function offsetAt(instant: number, timeZone: string): number {
  const p = partsInZone(new Date(instant), timeZone);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - instant;
}

// The UTC instant of a wall-clock minute. The offset is sampled a day either side; when they
// differ, the candidate the zone confirms wins, pre-transition first: a fall-back time that
// occurs twice is its first occurrence, and a spring-forward gap time moves forward by the gap.
function zonedTimeToUtc(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  timeZone: string,
): number {
  const wall = Date.UTC(year, month - 1, day, hour, minute);
  const before = offsetAt(wall - DAY_MS, timeZone);
  const after = offsetAt(wall + DAY_MS, timeZone);
  if (before === after) return wall - before;
  for (const offset of [before, after]) {
    if (offsetAt(wall - offset, timeZone) === offset) return wall - offset;
  }
  return wall - before;
}

// Rejects 2026-02-31 instead of letting Date.UTC roll it into March.
function realDate(year: number, month: number, day: number): boolean {
  const d = new Date(Date.UTC(year, month - 1, day));
  return d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day;
}

/**
 * A `datetime-local` value ("YYYY-MM-DDTHH:mm") read on the restaurant's wall clock, as the
 * UTC instant. Null for blank, malformed or non-calendar values.
 */
export function parseDateTimeLocalInZone(value: string, timeZone: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  if (!m) return null;
  const [year, month, day, hour, minute] = m.slice(1).map(Number);
  if (!realDate(year, month, day) || hour > 23 || minute > 59) return null;
  return new Date(zonedTimeToUtc(year, month, day, hour, minute, timeZone));
}
