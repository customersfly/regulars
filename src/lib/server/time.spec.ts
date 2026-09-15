import { describe, expect, it } from 'vitest';
import { dateTimeLocalInZone } from '../wall-clock';
import {
  formatAge,
  formatDuration,
  formatOfferDate,
  formatTimestamp,
  parseDateTimeLocalInZone
} from './time';

const NY = 'America/New_York';

describe('parseDateTimeLocalInZone', () => {
  it('reads the wall clock in the given zone, not the machine zone', () => {
    // On workerd (zone UTC) a bare `new Date('2026-08-15T18:00')` is 18:00Z.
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
    // Never rolled into March.
    expect(parseDateTimeLocalInZone('2026-02-31T10:00', NY)).toBeNull();
    expect(parseDateTimeLocalInZone('2026-08-15T25:00', NY)).toBeNull();
    // The grammar is exactly what the input emits: no seconds.
    expect(parseDateTimeLocalInZone('2026-08-15T18:00:30', NY)).toBeNull();
  });

  it('treats an unusable zone as UTC rather than throwing', () => {
    expect(parseDateTimeLocalInZone('2026-08-15T18:00', 'Mars/Olympus_Mons')!.toISOString()).toBe(
      '2026-08-15T18:00:00.000Z'
    );
  });

  it('shifts a spring-forward gap time forward by the gap, never skipping it', () => {
    // 02:30 on 2026-03-08 does not exist in New York; it lands where 03:30 EDT does.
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
    // Sampling the offset at the wall time resolves these the opposite way east of UTC.
    expect(parseDateTimeLocalInZone('2026-03-29T02:30', 'Europe/Paris')!.toISOString()).toBe(
      '2026-03-29T01:30:00.000Z' // 03:30 CEST, forward by the gap
    );
    expect(parseDateTimeLocalInZone('2026-10-25T02:30', 'Europe/Paris')!.toISOString()).toBe(
      '2026-10-25T00:30:00.000Z' // first occurrence, still CEST
    );
  });

  it('is exact for real times either side of a DST transition', () => {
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

describe('formatOfferDate', () => {
  it('renders the date as seen in the restaurant, not in UTC', () => {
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
