import { describe, expect, it } from 'vitest';
import { countOf, formatCount, formatPercent, formatPhone, listAnd, listOr } from './format';

describe('format', () => {
  it('groups counts, rounds shares to whole percents and names a count singular only for one', () => {
    expect(formatCount(1204)).toBe('1,204');
    expect(formatPercent(0.376)).toBe('38%');
    expect([countOf(1, 'reminder'), countOf(0, 'reminder'), countOf(1204, 'guest')]).toEqual([
      '1 reminder',
      '0 reminders',
      '1,204 guests'
    ]);
  });

  it('joins a list the way a sentence does', () => {
    expect([[], ['a'], ['a', 'b'], ['a', 'b', 'c']].map(listAnd)).toEqual([
      '',
      'a',
      'a and b',
      'a, b and c'
    ]);
    expect(listOr(['a', 'b', 'c'])).toBe('a, b or c');
  });

  it('writes a North American number the way it is read, and leaves others alone', () => {
    expect(['+16175551933', '+442071838750', ''].map(formatPhone)).toEqual([
      '(617) 555-1933',
      '+442071838750',
      ''
    ]);
  });
});
