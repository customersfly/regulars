import { describe, expect, it } from 'vitest';
import { canEmail, canRequestReview, canSms, isPaused, offerBlocksSend } from './sending';

const open = { pausedAt: null };
const paused = { pausedAt: new Date() };

describe('isPaused', () => {
  it('is true only when a pause timestamp is set', () => {
    expect(isPaused(open)).toBe(false);
    expect(isPaused(paused)).toBe(true);
  });
});

describe('canEmail', () => {
  it('allows a consenting guest at an active restaurant', () => {
    expect(canEmail(open, { emailOptedOutAt: null })).toBe(true);
  });

  it('refuses an opted-out guest', () => {
    expect(canEmail(open, { emailOptedOutAt: new Date() })).toBe(false);
  });

  it('refuses everyone at a paused restaurant', () => {
    expect(canEmail(paused, { emailOptedOutAt: null })).toBe(false);
  });
});

describe('canSms', () => {
  it('requires an explicit opt-in, unlike email', () => {
    // The asymmetry is the point: signing up implies email consent, texting
    // needs the box ticked.
    expect(canSms(open, { smsConsentAt: null, smsOptedOutAt: null })).toBe(false);
    expect(canSms(open, { smsConsentAt: new Date(), smsOptedOutAt: null })).toBe(true);
  });

  it('refuses a guest who replied STOP even though they once consented', () => {
    expect(canSms(open, { smsConsentAt: new Date(), smsOptedOutAt: new Date() })).toBe(false);
  });

  it('refuses everyone at a paused restaurant', () => {
    expect(canSms(paused, { smsConsentAt: new Date(), smsOptedOutAt: null })).toBe(false);
  });
});

describe('canRequestReview', () => {
  it('needs somewhere to send the guest', () => {
    expect(canRequestReview({ ...open, googleReviewUrl: 'https://g.page/x' })).toBe(true);
    expect(canRequestReview({ ...open, googleReviewUrl: null })).toBe(false);
    expect(canRequestReview({ ...open, googleReviewUrl: '' })).toBe(false);
  });

  it('refuses while paused', () => {
    expect(canRequestReview({ ...paused, googleReviewUrl: 'https://g.page/x' })).toBe(false);
  });
});

describe('offerBlocksSend', () => {
  const now = new Date('2026-07-22T12:00:00Z');
  const live = { redeemedAt: null, expiresAt: new Date('2026-07-29T12:00:00Z') };
  const expired = { redeemedAt: null, expiresAt: new Date('2026-07-21T12:00:00Z') };
  const redeemed = { redeemedAt: new Date('2026-07-20T12:00:00Z'), expiresAt: live.expiresAt };

  it('lets a reminder through only for an offer the guest still holds', () => {
    expect(offerBlocksSend('reminder', live, now)).toBeNull();
    expect(offerBlocksSend('reminder', redeemed, now)).toBe('offer-redeemed');
    expect(offerBlocksSend('reminder', expired, now)).toBe('offer-expired');
  });

  it('is the mirror image for a review request, which needs the visit to have happened', () => {
    expect(offerBlocksSend('review-request', redeemed, now)).toBeNull();
    expect(offerBlocksSend('review-request', live, now)).toBe('offer-not-redeemed');
    // An expired-but-unredeemed offer means no visit, so still no review to ask
    // about — and expiry is not the reason to give.
    expect(offerBlocksSend('review-request', expired, now)).toBe('offer-not-redeemed');
  });

  it('treats a welcome or broadcast send like a reminder', () => {
    expect(offerBlocksSend('initial', live, now)).toBeNull();
    expect(offerBlocksSend('initial', redeemed, now)).toBe('offer-redeemed');
    expect(offerBlocksSend('initial', expired, now)).toBe('offer-expired');
  });

  it('treats the expiry instant itself as expired', () => {
    // The offer promises "valid until" that moment inclusive, and the stored
    // value is 23:59:59.999 — so equality means the moment has arrived.
    expect(offerBlocksSend('reminder', { redeemedAt: null, expiresAt: now }, now)).toBe(
      'offer-expired'
    );
  });

  it('checks redemption before expiry, so a redeemed offer never reads as expired', () => {
    const both = { redeemedAt: new Date('2026-07-19T12:00:00Z'), expiresAt: expired.expiresAt };
    expect(offerBlocksSend('reminder', both, now)).toBe('offer-redeemed');
  });
});
