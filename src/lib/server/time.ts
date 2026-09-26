// Timezone-aware date helpers. Every Intl call passes an explicit timeZone, so
// results are identical on the Node dev server and on workerd (default zone UTC).

import { partsInZone, zonedDateFormat } from '$lib/wall-clock';

/** "July 29, 2026", rendered in the given timezone. */
export function formatOfferDate(date: Date, timeZone: string): string {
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
      timeZoneName: 'short'
    })
      .format(date)
      // Only the comma before the clock time; the first would give "July 22 at 2026".
      .replace(/,\s(?=\d{1,2}:\d{2})/, ' at ')
  );
}

/**
 * A duration as prose ("14 minutes", "3 hours", "2 days") with no tense of its
 * own. Rounds down, so an outage is never understated.
 */
export function formatDuration(seconds: number): string {
  const units: [limit: number, size: number, name: string][] = [
    [60, 1, 'second'],
    [3600, 60, 'minute'],
    [86_400, 3600, 'hour'],
    [Infinity, 86_400, 'day']
  ];
  for (const [limit, size, name] of units) {
    if (seconds >= limit) continue;
    const n = Math.floor(seconds / size);
    return `${n} ${name}${n === 1 ? '' : 's'}`;
  }
  return '0 seconds'; // unreachable: the last limit is Infinity
}

/** A duration as prose, in the past — "just now", "14 minutes ago". */
export function formatAge(seconds: number): string {
  return seconds < 45 ? 'just now' : `${formatDuration(seconds)} ago`;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** Calendar parts as ISO `YYYY-MM-DD`. */
const isoDate = (p: { year: number; month: number; day: number }) =>
  `${p.year}-${pad(p.month)}-${pad(p.day)}`;

/** The calendar date an instant falls on in a timezone, as ISO `YYYY-MM-DD`. */
export function dateInZone(date: Date, timeZone: string): string {
  return isoDate(partsInZone(date, timeZone));
}

/**
 * An instant as local wall-clock `YYYY-MM-DD HH:MM:SS`, no zone suffix, so a
 * spreadsheet parses it. Within a DST fall-back hour two instants render
 * identically; accepted.
 */
export function dateTimeInZone(date: Date, timeZone: string): string {
  const p = partsInZone(date, timeZone);
  return `${isoDate(p)} ${pad(p.hour)}:${pad(p.minute)}:${pad(p.second)}`;
}

/**
 * What day it is, and what hour, where the restaurant is. `date` is ISO
 * `YYYY-MM-DD` because it is stored as the birthday run's key.
 */
export function todayInZone(
  now: Date,
  timeZone: string
): { date: string; month: number; day: number; hour: number } {
  const p = partsInZone(now, timeZone);
  return {
    date: isoDate(p),
    month: p.month,
    day: p.day,
    hour: p.hour
  };
}

// Milliseconds the zone's wall clock is ahead of UTC at `instant`.
function offsetAt(instant: number, timeZone: string): number {
  const p = partsInZone(new Date(instant), timeZone);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - instant;
}

const DAY_MS = 86_400_000;

// UTC instant of a wall-clock minute in a timezone. The offset is sampled a day
// either side; when they disagree the candidate the zone confirms wins, with
// the pre-transition offset tried first, so a fall-back time that occurs twice
// resolves to its first occurrence and a spring-forward gap time moves forward
// by the gap's width rather than being skipped.
function zonedTimeToUtc(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  timeZone: string
): number {
  const wall = Date.UTC(year, month - 1, day, hour, minute);
  const before = offsetAt(wall - DAY_MS, timeZone);
  const after = offsetAt(wall + DAY_MS, timeZone);
  if (before === after) return wall - before;
  for (const offset of [before, after]) {
    if (offsetAt(wall - offset, timeZone) === offset) return wall - offset;
  }
  return wall - before; // in a gap: forward by the gap's width, never skipped
}

// Rejects 2026-02-31 instead of letting Date.UTC roll it into March.
function realDate(year: number, month: number, day: number): boolean {
  const d = new Date(Date.UTC(year, month - 1, day));
  return d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day;
}

/**
 * A `datetime-local` value ("YYYY-MM-DDTHH:mm") read as a wall-clock time in
 * `timeZone` (the restaurant's, never the browser's), as the UTC instant. Null
 * for blank, malformed or non-calendar values, never a rolled-over date.
 */
export function parseDateTimeLocalInZone(value: string, timeZone: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  if (!m) return null;
  const [year, month, day, hour, minute] = m.slice(1).map(Number);
  if (!realDate(year, month, day) || hour > 23 || minute > 59) return null;
  return new Date(zonedTimeToUtc(year, month, day, hour, minute, timeZone));
}
