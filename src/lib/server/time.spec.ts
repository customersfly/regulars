import { describe, expect, it } from 'vitest';
import { dateTimeLocalInZone } from '#lib/wall-clock.js';
import { formatAge, formatDate, parseDateTimeLocalInZone, todayInZone } from './time.ts';

const NY = 'America/New_York';
const iso = (value: string, zone = NY) => parseDateTimeLocalInZone(value, zone)?.toISOString();

describe('parseDateTimeLocalInZone', () => {
  it('reads the restaurant’s wall clock, not the machine’s, and round-trips', () => {
    expect(iso('2026-08-15T18:00')).toBe('2026-08-15T22:00:00.000Z');
    expect(dateTimeLocalInZone(new Date('2026-08-15T22:00:00Z'), NY)).toBe('2026-08-15T18:00');
  });

  it('refuses malformed and non-calendar values rather than rolling them over', () => {
    expect([iso(''), iso('2026-02-31T10:00'), iso('2026-08-15T25:00')]).toEqual([
      undefined,
      undefined,
      undefined,
    ]);
  });

  it('moves a spring-forward gap time forward and takes a doubled fall-back time’s first', () => {
    expect(iso('2026-03-08T02:30')).toBe('2026-03-08T07:30:00.000Z');
    expect(iso('2026-11-01T01:30')).toBe('2026-11-01T05:30:00.000Z');
    // The same policy east of UTC, where naive offset math inverts.
    expect(iso('2026-03-29T02:30', 'Europe/Paris')).toBe('2026-03-29T01:30:00.000Z');
    expect(iso('2026-10-25T02:30', 'Europe/Paris')).toBe('2026-10-25T00:30:00.000Z');
  });

  it('reads an unusable zone as UTC rather than throwing', () => {
    expect(iso('2026-08-15T18:00', 'Mars/Olympus_Mons')).toBe('2026-08-15T18:00:00.000Z');
  });
});

it('dates an instant in the restaurant’s zone', () => {
  const instant = new Date('2026-07-23T01:30:00Z');
  expect(formatDate(instant, NY)).toBe('July 22, 2026');
  expect(todayInZone(instant, NY)).toEqual({ date: '2026-07-22', month: 7, day: 22, hour: 21 });
});

it('ages round down and cross each unit at the right point', () => {
  expect([44, 45, 3599, 3600, 7199, 86_400].map(formatAge)).toEqual([
    'just now',
    '45 seconds ago',
    '59 minutes ago',
    '1 hour ago',
    '1 hour ago',
    '1 day ago',
  ]);
});
