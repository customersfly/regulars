import { describe, expect, it } from 'vitest';
import { dateTimeLocalInZone, safeZone } from './wall-clock';

describe('wall-clock', () => {
  it('renders the zero-padded wall clock of the zone it is given, crossing midnight where the zone does', () => {
    // Not the machine running it. Late evening UTC is already tomorrow in Tokyo,
    // and `.slice(0, 10)` is the date-input value, so the day must be the zone's.
    const instant = new Date('2026-08-15T22:00:00Z');
    expect(
      ['America/New_York', 'Asia/Tokyo', 'UTC'].map((zone) => dateTimeLocalInZone(instant, zone))
    ).toEqual(['2026-08-15T18:00', '2026-08-16T07:00', '2026-08-15T22:00']);
    expect(dateTimeLocalInZone(new Date('2026-01-05T03:07:00Z'), 'UTC')).toBe('2026-01-05T03:07');
  });

  it('falls back to UTC for a zone it does not recognise rather than throwing', () => {
    expect(safeZone('America/New_York')).toBe('America/New_York');
    expect(safeZone('nonsense')).toBe('UTC');
    expect(dateTimeLocalInZone(new Date('2026-08-15T22:00:00Z'), 'Mars/Olympus_Mons')).toBe(
      '2026-08-15T22:00'
    );
  });
});
