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
