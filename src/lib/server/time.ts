// Timezone-aware date helpers for offers. Every Intl call passes an explicit
// timeZone, so results are identical on the Node dev server and on workerd
// (whose default zone is UTC) — the email and offer/redeem pages then all show
// the same date instead of diverging by the viewer's or server's zone.

import { partsInZone, safeZone } from '$lib/wall-clock';

/** "July 29, 2026", rendered in the given timezone. */
export function formatOfferDate(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    timeZone: safeZone(timeZone)
  }).format(date);
}

/**
 * "July 29, 2026 at 14:07 UTC" — a date with its time, for operational mail.
 *
 * `formatOfferDate` is deliberately date-only: a guest reading an expiry does
 * not care about the hour. Someone reading an alert about a job that stopped
 * running cares about little else, so the zone is named rather than assumed.
 */
export function formatTimestamp(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZoneName: 'short',
    timeZone: safeZone(timeZone)
  })
    .format(date)
    // Only the comma before the clock time — "July 22, 2026, 21:30 UTC" has
    // two, and taking the first turns the year into "July 22 at 2026".
    .replace(/,\s(?=\d{1,2}:\d{2})/, ' at ');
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
  const p = partsInZone(now, safeZone(timeZone));
  const pad = (n: number) => String(n).padStart(2, '0');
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

// UTC instant of a wall-clock time in a timezone. Two offset-correction
// passes: the first samples the offset at the wrong instant, the second
// re-samples at the candidate, which pins down every wall clock that exists —
// including times within an offset's reach of a DST transition, where a single
// pass lands on the old offset. For the times DST makes strange, the policy
// is: a spring-forward gap time resolves to the same distance before the
// transition (02:30 in New York's gap becomes 01:30 EST — never skipped), and
// a fall-back time that occurs twice resolves to its first occurrence.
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
  const candidate = wall - offsetAt(wall, timeZone);
  return wall - offsetAt(candidate, timeZone);
}

/**
 * UTC instant of 23:59:59.999 on the local date `days` after `from`'s local
 * date in `timeZone`. So a 7-day offer issued any time on Jul 22 (local) is
 * valid through the end of Jul 29 (local).
 */
export function offerExpiresAt(from: Date, days: number, timeZone: string): Date {
  const tz = safeZone(timeZone);
  const p = partsInZone(from, tz);
  // Normalize the date arithmetic (month/year overflow) via a UTC calendar.
  const target = new Date(Date.UTC(p.year, p.month - 1, p.day + days));
  const inst = zonedTimeToUtc(
    target.getUTCFullYear(),
    target.getUTCMonth() + 1,
    target.getUTCDate(),
    23,
    59,
    59,
    tz
  );
  return new Date(inst + 999);
}

// A calendar date that actually exists — rejects 2026-02-31 instead of letting
// Date.UTC roll it into March.
function realDate(year: number, month: number, day: number): boolean {
  const d = new Date(Date.UTC(year, month - 1, day));
  return d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day;
}

/**
 * A `datetime-local` value ("YYYY-MM-DDTHH:mm", optionally ":ss") read as a
 * wall-clock time in `timeZone`, returned as the UTC instant. Null for blank,
 * malformed, or non-calendar values — never a rolled-over date. The zone is
 * the restaurant's, deliberately not the browser's: an admin composing from
 * another timezone still means the restaurant's 6 PM. DST oddities follow
 * `zonedTimeToUtc`'s policy.
 */
export function parseDateTimeLocalInZone(value: string, timeZone: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(value);
  if (!m) return null;
  const [year, month, day, hour, minute, second] = m.slice(1).map((n) => Number(n ?? 0));
  if (!realDate(year, month, day) || hour > 23 || minute > 59 || second > 59) return null;
  return new Date(zonedTimeToUtc(year, month, day, hour, minute, second, safeZone(timeZone)));
}

/**
 * A `date` value ("YYYY-MM-DD") as 23:59:59.999 of that day in `timeZone` —
 * the same end-of-day instant `offerExpiresAt` produces, so a fixed broadcast
 * end date and a counted one expire by the same rule. Null for blank,
 * malformed, or non-calendar values.
 */
export function endOfDayInZone(value: string, timeZone: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return null;
  const [year, month, day] = m.slice(1).map(Number);
  if (!realDate(year, month, day)) return null;
  return new Date(zonedTimeToUtc(year, month, day, 23, 59, 59, safeZone(timeZone)) + 999);
}
