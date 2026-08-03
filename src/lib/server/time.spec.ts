import { describe, expect, it } from 'vitest';
import { dateTimeLocalInZone } from '../wall-clock';
import {
  endOfDayInZone,
  formatAge,
  formatDuration,
  formatOfferDate,
  formatTimestamp,
  offerExpiresAt,
  parseDateTimeLocalInZone
} from './time';

const NY = 'America/New_York';

/** What a UTC instant looks like on a wall clock in `zone`. */
function wallClock(instant: Date, zone: string): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23'
  }).format(instant);
}

describe('offerExpiresAt', () => {
  it('lands at the last moment of the local day, whatever time of day it is issued', () => {
    // 09:00 and 23:50 on the same local date must produce the same expiry —
    // the promise on the offer is a date, not a duration.
    const morning = offerExpiresAt(new Date('2026-07-22T13:00:00Z'), 7, NY); // 09:00 EDT
    const nearMidnight = offerExpiresAt(new Date('2026-07-23T03:50:00Z'), 7, NY); // 23:50 EDT Jul 22

    expect(wallClock(morning, NY)).toBe('2026-07-29, 23:59:59');
    expect(nearMidnight.getTime()).toBe(morning.getTime());
    expect(morning.getMilliseconds()).toBe(999);
  });

  it('counts local days across a spring-forward boundary', () => {
    // 2026-03-08 is the US DST change. Seven days from Mar 5 is Mar 12, and the
    // offset has moved from -05:00 to -04:00 in between — adding 7×86400000ms
    // would land an hour early and, at the wrong time of day, on Mar 11.
    const expiry = offerExpiresAt(new Date('2026-03-05T17:00:00Z'), 7, NY);
    expect(wallClock(expiry, NY)).toBe('2026-03-12, 23:59:59');
    expect(expiry.toISOString()).toBe('2026-03-13T03:59:59.999Z'); // -04:00, not -05:00
  });

  it('counts local days across a fall-back boundary', () => {
    // 2026-11-01: the day is 25 hours long and the offset goes -04:00 → -05:00.
    const expiry = offerExpiresAt(new Date('2026-10-29T16:00:00Z'), 7, NY);
    expect(wallClock(expiry, NY)).toBe('2026-11-05, 23:59:59');
    expect(expiry.toISOString()).toBe('2026-11-06T04:59:59.999Z');
  });

  it('rolls over months and years', () => {
    expect(wallClock(offerExpiresAt(new Date('2026-12-28T15:00:00Z'), 7, NY), NY)).toBe(
      '2027-01-04, 23:59:59'
    );
    expect(wallClock(offerExpiresAt(new Date('2026-01-30T15:00:00Z'), 1, NY), NY)).toBe(
      '2026-01-31, 23:59:59'
    );
  });

  it('treats zero days as end of today', () => {
    expect(wallClock(offerExpiresAt(new Date('2026-07-22T13:00:00Z'), 0, NY), NY)).toBe(
      '2026-07-22, 23:59:59'
    );
  });

  it('falls back to UTC for a zone it does not recognise rather than throwing', () => {
    const expiry = offerExpiresAt(new Date('2026-07-22T13:00:00Z'), 7, 'Mars/Olympus_Mons');
    expect(expiry.toISOString()).toBe('2026-07-29T23:59:59.999Z');
  });

  it('respects the zone it is given, not the machine running the test', () => {
    const at = new Date('2026-07-22T13:00:00Z');
    const ny = offerExpiresAt(at, 7, NY);
    const tokyo = offerExpiresAt(at, 7, 'Asia/Tokyo');
    // Same instant, same day count, different local midnights.
    expect(ny.getTime()).not.toBe(tokyo.getTime());
  });
});

describe('parseDateTimeLocalInZone', () => {
  it('reads the wall clock in the given zone, not the machine zone', () => {
    // The broadcast composer's headline bug: on workerd (zone UTC) a bare
    // `new Date('2026-08-15T18:00')` was 18:00Z, four hours early for New York.
    expect(parseDateTimeLocalInZone('2026-08-15T18:00', NY)!.toISOString()).toBe(
      '2026-08-15T22:00:00.000Z'
    );
  });

  it('gives the same string a different instant in a different zone', () => {
    const ny = parseDateTimeLocalInZone('2026-08-15T18:00', NY)!;
    const tokyo = parseDateTimeLocalInZone('2026-08-15T18:00', 'Asia/Tokyo')!;
    expect(ny.getTime()).not.toBe(tokyo.getTime());
  });

  it('rejects blank, malformed, non-calendar and out-of-range values', () => {
    expect(parseDateTimeLocalInZone('', NY)).toBeNull();
    expect(parseDateTimeLocalInZone('tomorrow at noon', NY)).toBeNull();
    // Never rolled into March — a typo becomes a message, not a silent date.
    expect(parseDateTimeLocalInZone('2026-02-31T10:00', NY)).toBeNull();
    expect(parseDateTimeLocalInZone('2026-08-15T25:00', NY)).toBeNull();
    // The grammar is exactly what the input emits — no seconds.
    expect(parseDateTimeLocalInZone('2026-08-15T18:00:30', NY)).toBeNull();
  });

  it('treats an unusable zone as UTC rather than throwing', () => {
    expect(parseDateTimeLocalInZone('2026-08-15T18:00', 'Mars/Olympus_Mons')!.toISOString()).toBe(
      '2026-08-15T18:00:00.000Z'
    );
  });

  it('shifts a spring-forward gap time forward by the gap, never skipping it', () => {
    // 02:30 on 2026-03-08 does not exist in New York — the clock jumps
    // 02:00 → 03:00. The policy keeps the pre-transition offset, so the gap
    // time lands where 03:30 EDT does: an hour later on the wall, never lost.
    expect(parseDateTimeLocalInZone('2026-03-08T02:30', NY)!.toISOString()).toBe(
      '2026-03-08T07:30:00.000Z'
    );
  });

  it('resolves a fall-back time that happens twice to its first occurrence', () => {
    // 01:30 on 2026-11-01 exists at 05:30Z (EDT) and again at 06:30Z (EST).
    expect(parseDateTimeLocalInZone('2026-11-01T01:30', NY)!.toISOString()).toBe(
      '2026-11-01T05:30:00.000Z'
    );
  });

  it('applies the same DST policy east of UTC, where the naive math inverts', () => {
    // Paris jumps 02:00 → 03:00 on 2026-03-29 and falls back 03:00 → 02:00 on
    // 2026-10-25. Sampling the offset at the wall time (instead of around it)
    // resolves these in the opposite direction east of UTC — the regression
    // this test exists for.
    expect(parseDateTimeLocalInZone('2026-03-29T02:30', 'Europe/Paris')!.toISOString()).toBe(
      '2026-03-29T01:30:00.000Z' // 03:30 CEST — forward by the gap
    );
    expect(parseDateTimeLocalInZone('2026-10-25T02:30', 'Europe/Paris')!.toISOString()).toBe(
      '2026-10-25T00:30:00.000Z' // first occurrence, still CEST
    );
  });

  it('is exact for real times either side of a DST transition', () => {
    // Sampling the offset at a single instant gets these wrong by an hour,
    // which is why zonedTimeToUtc brackets the transition instead.
    expect(parseDateTimeLocalInZone('2026-03-08T03:00', NY)!.toISOString()).toBe(
      '2026-03-08T07:00:00.000Z'
    );
    expect(parseDateTimeLocalInZone('2026-03-08T01:59', NY)!.toISOString()).toBe(
      '2026-03-08T06:59:00.000Z'
    );
    expect(parseDateTimeLocalInZone('2026-03-29T03:30', 'Europe/Paris')!.toISOString()).toBe(
      '2026-03-29T01:30:00.000Z'
    );
    expect(parseDateTimeLocalInZone('2026-03-29T01:59', 'Europe/Paris')!.toISOString()).toBe(
      '2026-03-29T00:59:00.000Z'
    );
  });

  it("round-trips through the editor's inverse formatter", () => {
    // What keeps a saved schedule from drifting on every open-and-save.
    const picks = [
      '2026-08-15T18:00',
      '2026-03-08T01:59',
      '2026-03-08T03:00',
      '2026-11-01T00:30',
      '2026-12-31T23:59'
    ];
    for (const pick of picks) {
      expect(dateTimeLocalInZone(parseDateTimeLocalInZone(pick, NY)!, NY)).toBe(pick);
    }
  });
});

describe('endOfDayInZone', () => {
  it('is the last moment of the picked day where the restaurant is', () => {
    const end = endOfDayInZone('2026-07-30', NY)!;
    expect(end.toISOString()).toBe('2026-07-31T03:59:59.999Z');
    expect(wallClock(end, NY)).toBe('2026-07-30, 23:59:59');
    expect(end.getMilliseconds()).toBe(999);
  });

  it('agrees with offerExpiresAt about what "end of day" means', () => {
    // A fixed broadcast end date and a counted expiry are the same promise;
    // if these two ever disagree, redemption honours one and the email states
    // the other.
    const noonThatDay = parseDateTimeLocalInZone('2026-07-30T12:00', NY)!;
    expect(endOfDayInZone('2026-07-30', NY)!.getTime()).toBe(
      offerExpiresAt(noonThatDay, 0, NY).getTime()
    );
  });

  it('renders in the email as the date the owner picked', () => {
    // The regression: parsed as UTC midnight, a "July 30" end date mailed as
    // "Valid until July 29" and refused redemption all day on the 30th.
    expect(formatOfferDate(endOfDayInZone('2026-07-30', NY)!, NY)).toBe('July 30, 2026');
  });

  it('ends the day where the day actually ends when DST swallows its last hour', () => {
    // Greenland springs forward straight over midnight: on 2026-03-28 the
    // Nuuk clock jumps 23:00 → 00:00, so 23:59:59 never happens. Naming that
    // wall clock would land an hour into March 29 — the email would promise
    // the wrong date. The next-day-minus-1ms definition ends the offer at
    // 22:59:59.999, the day's real last instant.
    const end = endOfDayInZone('2026-03-28', 'America/Nuuk')!;
    expect(end.toISOString()).toBe('2026-03-29T00:59:59.999Z');
    expect(formatOfferDate(end, 'America/Nuuk')).toBe('March 28, 2026');
  });

  it('keeps the replayed hour when DST doubles the end of the day', () => {
    // Chile falls back at midnight: 2026-04-04 reaches 24:00, then replays
    // 23:00–24:00. The offer stays redeemable through the *second* 23:59:59 —
    // every clock in the restaurant still shows April 4.
    const end = endOfDayInZone('2026-04-04', 'America/Santiago')!;
    expect(end.toISOString()).toBe('2026-04-05T03:59:59.999Z');
    expect(wallClock(end, 'America/Santiago')).toBe('2026-04-04, 23:59:59');
  });

  it('rejects blank, malformed and non-calendar values', () => {
    expect(endOfDayInZone('', NY)).toBeNull();
    expect(endOfDayInZone('07/30/2026', NY)).toBeNull();
    expect(endOfDayInZone('2026-02-30', NY)).toBeNull();
  });
});

describe('formatOfferDate', () => {
  it('renders the date as seen in the restaurant, not in UTC', () => {
    // 01:30 UTC on Jul 23 is still the evening of Jul 22 in New York, and the
    // guest's email has to agree with the staff member's screen.
    const instant = new Date('2026-07-23T01:30:00Z');
    expect(formatOfferDate(instant, NY)).toBe('July 22, 2026');
    expect(formatOfferDate(instant, 'UTC')).toBe('July 23, 2026');
  });

  it('does not throw on an unusable zone', () => {
    expect(formatOfferDate(new Date('2026-07-22T13:00:00Z'), 'nonsense')).toBe('July 22, 2026');
  });
});

describe('formatTimestamp', () => {
  it('carries the time and names the zone, which an ops alert needs', () => {
    const instant = new Date('2026-07-23T01:30:00Z');
    expect(formatTimestamp(instant, 'UTC')).toBe('July 23, 2026 at 01:30 UTC');
  });

  it('renders in the zone it was given', () => {
    // Same instant, the previous evening in New York — and the zone is named,
    // so the two readings can't be mistaken for each other.
    const shown = formatTimestamp(new Date('2026-07-23T01:30:00Z'), NY);
    expect(shown).toContain('July 22, 2026');
    expect(shown).toContain('21:30');
  });
});

describe('formatDuration', () => {
  it('carries no tense, so a caller can put it in either direction', () => {
    expect(formatDuration(119 * 60)).toBe('1 hour');
    expect(formatDuration(120 * 60)).toBe('2 hours');
  });

  it('is what formatAge appends "ago" to, not a separate implementation', () => {
    expect(formatAge(600)).toBe(`${formatDuration(600)} ago`);
  });
});

describe('formatAge', () => {
  it('rounds down, so an outage is never flattered', () => {
    // 119 minutes reported as "1 hour" understates the gap; that matters when
    // the number is how long the sends have been stopped.
    expect(formatAge(119 * 60)).toBe('1 hour ago');
    expect(formatAge(120 * 60)).toBe('2 hours ago');
  });

  it('crosses each unit at the right point', () => {
    expect(formatAge(0)).toBe('just now');
    expect(formatAge(44)).toBe('just now');
    expect(formatAge(45)).toBe('45 seconds ago');
    expect(formatAge(60)).toBe('1 minute ago');
    expect(formatAge(3599)).toBe('59 minutes ago');
    expect(formatAge(3600)).toBe('1 hour ago');
    expect(formatAge(86_399)).toBe('23 hours ago');
    expect(formatAge(86_400)).toBe('1 day ago');
    expect(formatAge(10 * 86_400)).toBe('10 days ago');
  });
});
