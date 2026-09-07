import { describe, expect, it } from 'vitest';
import {
  REDEMPTION_LABELS,
  REDEMPTION_MODES,
  parseRedemption,
  redeemsInStore,
  redeemsOnline,
  usedFor
} from './redemption';

describe('the redemption modes', () => {
  it('open the doors each mode names', () => {
    expect(redeemsOnline('online')).toBe(true);
    expect(redeemsInStore('online')).toBe(false);

    expect(redeemsOnline('in-store')).toBe(false);
    expect(redeemsInStore('in-store')).toBe(true);

    expect(redeemsOnline('both')).toBe(true);
    expect(redeemsInStore('both')).toBe(true);
  });

  it('parse a form value strictly', () => {
    for (const mode of REDEMPTION_MODES) expect(parseRedemption(mode)).toBe(mode);
    expect(parseRedemption('')).toBeNull();
    expect(parseRedemption(null)).toBeNull();
    expect(parseRedemption(undefined)).toBeNull();
    expect(parseRedemption('Online')).toBeNull();
    expect(parseRedemption('counter')).toBeNull();
  });

  it('rate each mode over the count its doors name', () => {
    const counts = { clicked: 40, redeemed: 5, used: 43 };
    expect(usedFor('online', counts)).toBe(40);
    expect(usedFor('in-store', counts)).toBe(5);
    expect(usedFor('both', counts)).toBe(43);
  });

  it('label every mode, so the select cannot draw a blank option', () => {
    for (const mode of REDEMPTION_MODES) expect(REDEMPTION_LABELS[mode]).toBeTruthy();
  });
});
