import { describe, expect, it } from 'vitest';
import { dateTimeLocalInZone, safeZone } from './wall-clock';

const NY = 'America/New_York';

describe('dateTimeLocalInZone', () => {
  it('renders the wall clock of the zone it is given, not the machine running it', () => {
    const instant = new Date('2026-08-15T22:00:00Z');
    expect(dateTimeLocalInZone(instant, NY)).toBe('2026-08-15T18:00');
    expect(dateTimeLocalInZone(instant, 'Asia/Tokyo')).toBe('2026-08-16T07:00');
    expect(dateTimeLocalInZone(instant, 'UTC')).toBe('2026-08-15T22:00');
  });

  it('slices to the date-input value, crossing midnight where the zone does', () => {
    // Late evening UTC is already the next day in Tokyo — the date input must
    // show the day the restaurant is living in.
    const instant = new Date('2026-07-30T22:30:00Z');
    expect(dateTimeLocalInZone(instant, 'Asia/Tokyo').slice(0, 10)).toBe('2026-07-31');
  });

  it('zero-pads every part, or the input rejects the value', () => {
    expect(dateTimeLocalInZone(new Date('2026-01-05T03:07:00Z'), 'UTC')).toBe('2026-01-05T03:07');
  });

  it('falls back to UTC for a zone it does not recognise rather than throwing', () => {
    expect(dateTimeLocalInZone(new Date('2026-08-15T22:00:00Z'), 'Mars/Olympus_Mons')).toBe(
      '2026-08-15T22:00'
    );
  });
});

describe('safeZone', () => {
  it('keeps a real zone and replaces an unusable one', () => {
    expect(safeZone(NY)).toBe(NY);
    expect(safeZone('nonsense')).toBe('UTC');
  });
});
