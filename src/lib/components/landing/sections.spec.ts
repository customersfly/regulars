import { describe, expect, it } from 'vitest';
import { PRACTICE_LANDING, RESTAURANT_LANDING, isPractice } from './sections';

describe('isPractice', () => {
  // The practice palette and chrome follow this answer, so it has to hold for
  // the landing and its own call to action, and for nothing else.
  it.each([
    [PRACTICE_LANDING.path, true],
    [PRACTICE_LANDING.contact, true],
    ['/contact', false],
    ['/contact?for=restaurant', false],
    [RESTAURANT_LANDING.path, false],
    [`${RESTAURANT_LANDING.path}?for=practice`, false]
  ])('says whether %s is a practice page', (address, expected) => {
    const url = new URL(address, 'https://customersfly.test');

    expect(isPractice(url.pathname, url.searchParams)).toBe(expected);
  });
});
