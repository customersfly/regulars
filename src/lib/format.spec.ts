import { describe, expect, it } from 'vitest';
import { countOf, formatCount, formatPercent, formatPhone, listAnd, listOr } from './format';

describe('format', () => {
  it('groups counts and rounds shares to whole percents', () => {
    expect(formatCount(1204)).toBe('1,204');
    expect(formatPercent(0.376)).toBe('38%');
  });

  it('names a count with its noun, singular only for one', () => {
    expect(countOf(1, 'reminder')).toBe('1 reminder');
    expect(countOf(0, 'reminder')).toBe('0 reminders');
    expect(countOf(1204, 'guest')).toBe('1,204 guests');
  });

  it('joins a list the way a sentence does', () => {
    expect(listAnd([])).toBe('');
    expect(listAnd(['a'])).toBe('a');
    expect(listAnd(['a', 'b'])).toBe('a and b');
    expect(listAnd(['a', 'b', 'c'])).toBe('a, b and c');
    expect(listOr(['a', 'b', 'c'])).toBe('a, b or c');
  });

  it('writes a North American number the way it is read, and leaves others alone', () => {
    expect(formatPhone('+16175551933')).toBe('(617) 555-1933');
    expect(formatPhone('+442071838750')).toBe('+442071838750');
    expect(formatPhone('')).toBe('');
  });
});
