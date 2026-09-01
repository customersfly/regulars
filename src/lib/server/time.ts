// Timezone-aware date helpers. Every Intl call passes an explicit timeZone,
// so results are identical on the Node dev server and on workerd (whose
// default zone is UTC) — emails, exports and admin pages then all show the
// same date instead of diverging by the viewer's or server's zone.

import { partsInZone, zonedDateFormat } from '$lib/wall-clock';

/** "July 29, 2026", rendered in the given timezone. */
export function formatOfferDate(date: Date, timeZone: string): string {
  // Via zonedDateFormat for its cache as much as its fallback: the fan-out
  // formats an expiry per recipient, per body.
  return zonedDateFormat(timeZone, { month: 'long', day: 'numeric', year: 'numeric' }).format(date);
}

/**
 * "July 29, 2026 at 14:07 UTC" — a date with its time, for operational mail.
 *
 * `formatOfferDate` is deliberately date-only: a guest reading an expiry does
 * not care about the hour. Someone reading an alert about a job that stopped
 * running cares about little else, so the zone is named rather than assumed.
 */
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
      // Only the comma before the clock time — "July 22, 2026, 21:30 UTC" has
      // two, and taking the first turns the year into "July 22 at 2026".
      .replace(/,\s(?=\d{1,2}:\d{2})/, ' at ')
  );
}

/**
 * A duration as prose — "14 minutes", "3 hours", "2 days" — with no tense of
 * its own, so a caller can put it in either direction ("overdue by 14
 * minutes", "14 minutes ago", "back after 14 minutes").
 *
 * The file's every-Intl-call-passes-a-timeZone rule does not reach this one: a
 * duration has no wall clock, so there is no zone for it to disagree about.
 * Rounds down, because overstating a 119-minute gap as "1 hour" would flatter
 * exactly the outage this is used to describe.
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

/**
 * The calendar date an instant falls on in a timezone, as ISO `YYYY-MM-DD` —
 * the rendering for values that *mean* a date to their reader, where printing
 * the UTC instant could show the day either side of the one they lived.
 */
export function dateInZone(date: Date, timeZone: string): string {
  const p = partsInZone(date, timeZone);
  return `${p.year}-${pad(p.month)}-${pad(p.day)}`;
}

/**
 * An instant as local wall-clock `YYYY-MM-DD HH:MM:SS` in a timezone — no
 * zone suffix, so a spreadsheet parses it. Use it where the reader will
 * compare against a `dateInZone` date; a UTC timestamp next to a local date
 * reintroduces the off-by-a-day the local date fixed.
 *
 * The price of a bare wall clock: within a DST fall-back hour two instants an
 * hour apart render identically, and sorting by the string can disagree with
 * the true order there. Accepted — one ambiguous hour a year against an
 * off-by-a-day in every row.
 */
export function dateTimeInZone(date: Date, timeZone: string): string {
  const p = partsInZone(date, timeZone);
  return `${p.year}-${pad(p.month)}-${pad(p.day)} ${pad(p.hour)}:${pad(p.minute)}:${pad(p.second)}`;
}

/**
 * What day it is, and what hour, where the restaurant is.
 *
 * The birthday automation needs both: `month`/`day` to match a guest's
 * birthday, `date` as the key that makes "we already ran today" a unique index
 * rather than a guess, and `hour` so nobody is wished a happy birthday at one
 * minute past midnight.
 *
 * `date` is ISO `YYYY-MM-DD` so it sorts and compares as a string — it is
 * stored, not arithmetic. An invalid zone falls back to UTC rather than
 * throwing, like everything else here.
 */
export function todayInZone(
  now: Date,
  timeZone: string
): { date: string; month: number; day: number; hour: number } {
  const p = partsInZone(now, timeZone);
  return {
    date: `${p.year}-${pad(p.month)}-${pad(p.day)}`,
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

// UTC instant of a wall-clock time in a timezone. The offset cannot be read
// off a wall time directly — it depends on the instant — so it is sampled a
// day either side, wide enough to bracket any transition the wall time could
// sit near. When the samples agree there is no transition and the answer is
// exact. When they disagree, the candidate the zone confirms wins (a real
// time near a transition), pre-transition offset tried first — so a fall-back
// time that occurs twice resolves to its **first** occurrence. A
// spring-forward gap time confirms neither and keeps the pre-transition
// offset, which shifts it forward by the width of the gap: 02:30 in New
// York's gap becomes 03:30, never skipped. The same policy in every zone,
// east or west of UTC — the tests pin both New York and Paris.
function zonedTimeToUtc(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  second: number,
  timeZone: string
): number {
  const wall = Date.UTC(year, month - 1, day, hour, minute, second);
  const before = offsetAt(wall - DAY_MS, timeZone);
  const after = offsetAt(wall + DAY_MS, timeZone);
  if (before === after) return wall - before;
  for (const offset of [before, after]) {
    if (offsetAt(wall - offset, timeZone) === offset) return wall - offset;
  }
  return wall - before; // in a gap: forward by the gap's width, never skipped
}

// A calendar date that actually exists — rejects 2026-02-31 instead of letting
// Date.UTC roll it into March.
function realDate(year: number, month: number, day: number): boolean {
  const d = new Date(Date.UTC(year, month - 1, day));
  return d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day;
}

/**
 * A `datetime-local` value ("YYYY-MM-DDTHH:mm" — exactly the grammar the
 * composer's input emits and `dateTimeLocalInZone` renders) read as a
 * wall-clock time in `timeZone`, returned as the UTC instant. Null for blank,
 * malformed, or non-calendar values — never a rolled-over date. The zone is
 * the restaurant's, deliberately not the browser's: an admin composing from
 * another timezone still means the restaurant's 6 PM. DST oddities follow
 * `zonedTimeToUtc`'s policy.
 */
export function parseDateTimeLocalInZone(value: string, timeZone: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  if (!m) return null;
  const [year, month, day, hour, minute] = m.slice(1).map(Number);
  if (!realDate(year, month, day) || hour > 23 || minute > 59) return null;
  return new Date(zonedTimeToUtc(year, month, day, hour, minute, 0, timeZone));
}
