import { describe, expect, it } from 'vitest';
import {
  REDEMPTION_LABELS,
  REDEMPTION_MODES,
  parseRedemption,
  redeemsInStore,
  redeemsOnline,
  modeOf,
  USE_WORDING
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

  it('read an unknown column value as online, the strict case', () => {
    for (const mode of REDEMPTION_MODES) expect(modeOf(mode)).toBe(mode);
    expect(modeOf('counter')).toBe('online');
    expect(modeOf(null)).toBe('online');
  });

  it('word every mode’s use in its own doors’ terms', () => {
    for (const mode of REDEMPTION_MODES) {
      const wording = USE_WORDING[mode];
      expect(wording.rateLabel && wording.counted && wording.engagement).toBeTruthy();
    }
    // A one-door restaurant never words a use through the door it lacks.
    expect(USE_WORDING.online.engagement).not.toMatch(/store/);
    expect(USE_WORDING['in-store'].counted).not.toMatch(/click/);
  });

  it('label every mode, so the select cannot draw a blank option', () => {
    for (const mode of REDEMPTION_MODES) expect(REDEMPTION_LABELS[mode]).toBeTruthy();
  });
});
