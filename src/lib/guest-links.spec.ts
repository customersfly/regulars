import { describe, expect, it } from 'vitest';
import {
  offerPath,
  offerUrl,
  referralUrl,
  resubscribeUrl,
  reviewUrl,
  signupUrl,
  unsubscribeUrl
} from './guest-links';

describe('guest links', () => {
  const origin = 'https://customersfly.com';

  it('spells each link a guest is sent in one place', () => {
    expect(signupUrl(origin, 'lisas')).toBe('https://customersfly.com/lisas/vip');
    expect(offerPath('tok_1')).toBe('/go/tok_1');
    expect(offerUrl(origin, 'tok_1')).toBe('https://customersfly.com/go/tok_1');
    expect(reviewUrl(origin, 'tok_1')).toBe('https://customersfly.com/review/tok_1');
    expect(referralUrl(origin, 'abc123')).toBe('https://customersfly.com/r/abc123');
    expect(unsubscribeUrl(origin, 'u-1')).toBe('https://customersfly.com/unsubscribe?token=u-1');
    expect(resubscribeUrl(origin, 'u-1')).toBe('https://customersfly.com/resubscribe?token=u-1');
  });

  it('keeps a token that is already URL-safe as it is', () => {
    // Offer and unsubscribe tokens are base64url; nothing to escape.
    expect(offerPath('a-b_C9')).toBe('/go/a-b_C9');
  });
});
