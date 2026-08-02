// Timezone-aware date helpers for offers. Every Intl call passes an explicit
// timeZone, so results are identical on the Node dev server and on workerd
// (whose default zone is UTC) — the email and offer/redeem pages then all show
// the same date instead of diverging by the viewer's or server's zone.

// Falls back to UTC for an invalid IANA name so a bad value never throws.
function safeZone(timeZone: string): string {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone });
    return timeZone;
  } catch {
    return 'UTC';
  }
}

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

// Wall-clock parts of an instant as seen in a timezone.
function partsInZone(date: Date, timeZone: string) {
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  });
  const p: Record<string, number> = {};
  for (const part of dtf.formatToParts(date)) {
    if (part.type !== 'literal') p[part.type] = Number(part.value);
  }
  return p as {
    year: number;
    month: number;
    day: number;
    hour: number;
    minute: number;
    second: number;
  };
}

const pad = (n: number) => String(n).padStart(2, '0');

/**
 * The calendar date an instant falls on in a timezone, as ISO `YYYY-MM-DD`.
 *
 * This is the rendering for columns that *mean* a date — an offer expiry is
 * stored as the last millisecond of a local day, so printing the UTC instant
 * would show the day after the one the owner picked.
 */
export function dateInZone(date: Date, timeZone: string): string {
  const p = partsInZone(date, safeZone(timeZone));
  return `${p.year}-${pad(p.month)}-${pad(p.day)}`;
}

/**
 * An instant as local wall-clock `YYYY-MM-DD HH:MM:SS` in a timezone — no
 * zone suffix, so a spreadsheet parses it and it sorts as a string. Use it
 * where the reader will compare against a `dateInZone` date; a UTC timestamp
 * next to a local date reintroduces the off-by-a-day the local date fixed.
 */
export function dateTimeInZone(date: Date, timeZone: string): string {
  const p = partsInZone(date, safeZone(timeZone));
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
  const p = partsInZone(now, safeZone(timeZone));
  return {
    date: `${p.year}-${pad(p.month)}-${pad(p.day)}`,
    month: p.month,
    day: p.day,
    hour: p.hour
  };
}

// UTC instant of a wall-clock time in a timezone. One offset-correction pass:
// exact except across a DST transition, which end-of-day never lands in.
function zonedTimeToUtc(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  second: number,
  timeZone: string
): number {
  const guess = Date.UTC(year, month - 1, day, hour, minute, second);
  const p = partsInZone(new Date(guess), timeZone);
  const asIfUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  const offset = asIfUtc - guess; // ms the zone is ahead of UTC at `guess`
  return guess - offset;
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
