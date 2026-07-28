import { describe, expect, it } from 'vitest';
import { toE164 } from './phone';

describe('toE164', () => {
  it.each([
    ['(212) 555-0100', '+12125550100'],
    ['212-555-0100', '+12125550100'],
    ['212.555.0100', '+12125550100'],
    ['2125550100', '+12125550100'],
    ['  2125550100  ', '+12125550100'],
    // The country code typed without a plus.
    ['12125550100', '+12125550100'],
    ['1 (212) 555-0100', '+12125550100'],
    ['+1 212 555 0100', '+12125550100']
  ])('normalizes %s', (raw, expected) => {
    expect(toE164(raw)).toBe(expected);
  });

  it('holds a +1 number to the same rule as one typed without the plus', () => {
    // Otherwise typing the plus is a way past validation that the identical
    // digits would fail without it.
    expect(toE164('1125550100')).toBeNull();
    expect(toE164('+11125550100')).toBeNull();
  });

  it.each([
    ['', 'empty'],
    ['   ', 'whitespace'],
    ['5550100', 'too few digits'],
    ['21255501000', 'too many digits'],
    ['1125550100', 'area code starts with 1'],
    ['2121550100', 'exchange starts with 1'],
    ['0125550100', 'area code starts with 0'],
    ['not a phone', 'no digits'],
    ['+0123456789', 'country code starts with 0'],
    ['+123', 'too short for any country']
  ])('refuses %s (%s)', (raw) => {
    expect(toE164(raw)).toBeNull();
  });

  it('passes non-NANP numbers through on shape alone', () => {
    // We have no local rules for other countries, so the check is coarse
    // rather than absent — a wrong guess here means a guest simply is not
    // textable, which is the safe direction.
    expect(toE164('+44 20 7946 0958')).toBe('+442079460958');
    expect(toE164('+81 3 1234 5678')).toBe('+81312345678');
  });

  it('treats null and undefined as no phone at all', () => {
    expect(toE164(null)).toBeNull();
    expect(toE164(undefined)).toBeNull();
  });
});
