import { describe, expect, it } from 'vitest';
import { generateOfferToken } from './codes';

describe('generateOfferToken', () => {
  it('is URL-safe base64 with no padding', () => {
    // It goes straight into /go/<token>, so a + / or = would need escaping
    // somewhere and eventually would not get it.
    const token = generateOfferToken();
    expect(token).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(token).not.toContain('=');
  });

  it('carries enough entropy to be unguessable', () => {
    // 24 bytes → 32 base64 characters. The token is a bearer credential for
    // the guest's tracked link, which has no other authentication.
    expect(generateOfferToken()).toHaveLength(32);
  });

  it('differs every time', () => {
    const tokens = new Set(Array.from({ length: 2000 }, generateOfferToken));
    expect(tokens.size).toBe(2000);
  });
});
