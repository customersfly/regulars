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
  const unclicked = { clickedAt: null, redeemedAt: null };
  const clicked = { clickedAt: new Date('2026-07-20T12:00:00Z'), redeemedAt: null };
  const redeemed = { clickedAt: null, redeemedAt: new Date('2026-07-20T19:30:00Z') };
  const both = { clickedAt: clicked.clickedAt, redeemedAt: redeemed.redeemedAt };

  it('lets a reminder through only while the guest has not used their gift', () => {
    expect(offerBlocksSend('reminder', unclicked)).toBeNull();
    expect(offerBlocksSend('reminder', clicked)).toBe('offer-clicked');
    expect(offerBlocksSend('reminder', redeemed)).toBe('offer-redeemed');
    // Named for the click when both happened: the retry page wants one word,
    // and the click is the one the reminder has always been about.
    expect(offerBlocksSend('reminder', both)).toBe('offer-clicked');
  });

  it('is the mirror image for a review request, which needs a visit to have happened', () => {
    expect(offerBlocksSend('review-request', clicked)).toBeNull();
    expect(offerBlocksSend('review-request', redeemed)).toBeNull();
    expect(offerBlocksSend('review-request', both)).toBeNull();
    expect(offerBlocksSend('review-request', unclicked)).toBe('offer-not-clicked');
  });

  it('treats a welcome or broadcast send like a reminder', () => {
    expect(offerBlocksSend('initial', unclicked)).toBeNull();
    expect(offerBlocksSend('initial', clicked)).toBe('offer-clicked');
    expect(offerBlocksSend('initial', redeemed)).toBe('offer-redeemed');
  });
});
