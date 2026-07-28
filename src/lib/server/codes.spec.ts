import { describe, expect, it } from 'vitest';
import { generateOfferCode, generateOfferToken, generateStaffPassword } from './codes';

// The alphabet deliberately omits 0/O and 1/I, because these get read aloud
// down a phone line and typed in by someone holding a plate.
const UNAMBIGUOUS = /^[2-9A-HJ-NP-Z]+$/;

describe('generateOfferCode', () => {
  it('is the prefix and six unambiguous characters', () => {
    const code = generateOfferCode('OV');
    expect(code).toMatch(/^OV-[2-9A-HJ-NP-Z]{6}$/);
  });

  it('never emits a character that could be misread', () => {
    const body = Array.from({ length: 200 }, () => generateOfferCode('T').split('-')[1]).join('');
    expect(body).toMatch(UNAMBIGUOUS);
    // The confusable pairs the charset was chosen to avoid: 0/O and 1/I.
    expect(body).not.toMatch(/[01OI]/);
  });

  it('does not repeat itself in any run a restaurant would plausibly issue', () => {
    const codes = new Set(Array.from({ length: 2000 }, () => generateOfferCode('T')));
    // 32^6 is ~1e9, so 2000 draws colliding would mean the generator is broken,
    // not unlucky. (Real collisions are handled by a retry on 23505.)
    expect(codes.size).toBe(2000);
  });
});

describe('generateStaffPassword', () => {
  it('is three unambiguous groups of four', () => {
    expect(generateStaffPassword()).toMatch(/^[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}$/);
  });

  it('differs every time', () => {
    const passwords = new Set(Array.from({ length: 500 }, generateStaffPassword));
    expect(passwords.size).toBe(500);
  });
});

describe('generateOfferToken', () => {
  it('is URL-safe base64 with no padding', () => {
    // It goes straight into /offer/<token>, so a + / or = would need escaping
    // somewhere and eventually would not get it.
    const token = generateOfferToken();
    expect(token).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(token).not.toContain('=');
  });

  it('carries enough entropy to be unguessable', () => {
    // 24 bytes → 32 base64 characters. This is the only thing protecting a
    // guest's offer page, which has no other authentication.
    expect(generateOfferToken()).toHaveLength(32);
  });

  it('differs every time', () => {
    const tokens = new Set(Array.from({ length: 2000 }, generateOfferToken));
    expect(tokens.size).toBe(2000);
  });
});
