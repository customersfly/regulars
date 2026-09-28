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

describe('guest-links', () => {
  it('spells each link a guest is sent on the given origin, keeping a URL-safe token as it is', () => {
    const origin = 'https://customersfly.com';
    // Offer and unsubscribe tokens are base64url; nothing to escape.
    expect([
      signupUrl(origin, 'lisas'),
      offerPath('a-b_C9'),
      offerUrl(origin, 'tok_1'),
      reviewUrl(origin, 'tok_1'),
      referralUrl(origin, 'abc123'),
      unsubscribeUrl(origin, 'u-1'),
      resubscribeUrl(origin, 'u-1')
    ]).toEqual([
      'https://customersfly.com/lisas/vip',
      '/go/a-b_C9',
      'https://customersfly.com/go/tok_1',
      'https://customersfly.com/review/tok_1',
      'https://customersfly.com/r/abc123',
      'https://customersfly.com/unsubscribe?token=u-1',
      'https://customersfly.com/resubscribe?token=u-1'
    ]);
  });
});
