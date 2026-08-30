import { describe, expect, it } from 'vitest';
import { segments, septets, SMS_LIMIT, STOP_NOTICE } from '$lib/sms';
import { BIRTHDAY_OFFER_DEFAULT } from '../../offers';
import { birthdaySms } from './birthday';
import { reminderSms } from './reminder';
import { reviewRequestSms } from './review-request';

/**
 * The three automated texts.
 *
 * Every one of them has to hold three things at once: one segment, the
 * restaurant's name (one toll-free number sends for every client, so the brand
 * line is the only sender identification), and the STOP notice. The long-input
 * cases are the ones worth writing down — a preview deployment's URL is ~35
 * characters longer than production's, so "it fitted locally" proves nothing.
 */

const PROD_URL = `https://customersfly.com/go/${'a'.repeat(32)}`;
const PREVIEW_URL = `https://pr-142-customersfly-com.pages.dev/go/${'a'.repeat(32)}`;
const LONG_NAME = 'The Extraordinarily Long Restaurant Name Company Limited';
const LONG_OFFER = 'A completely free three course dinner for two including a bottle of wine';

describe('reminderSms', () => {
  const base = {
    restaurantName: 'Testaurant',
    offerDescription: 'A free starter on your next visit',
    promoCode: 'BOGOPIZZA',
    offerUrl: PROD_URL
  };

  it('fits one segment and carries the code, the link and STOP', () => {
    const { body } = reminderSms(base);
    expect(segments(body)).toBe(1);
    expect(body).toContain('Code: BOGOPIZZA');
    expect(body).toContain(PROD_URL);
    expect(body).toContain(STOP_NOTICE);
  });

  it('carries the link alone when the campaign has no promo code', () => {
    const { body } = reminderSms({ ...base, promoCode: null });
    expect(body).not.toContain('Code:');
    expect(body).toContain(PROD_URL);
    expect(body).toContain(STOP_NOTICE);
  });

  it('says the thing that makes it a reminder rather than a welcome', () => {
    expect(reminderSms(base).body).toContain('still waiting');
  });

  it('still fits with a long name and a long offer', () => {
    const { body } = reminderSms({
      ...base,
      restaurantName: LONG_NAME,
      offerDescription: LONG_OFFER
    });
    expect(septets(body)).toBeLessThanOrEqual(SMS_LIMIT);
    // The description gives way; the code, the link and STOP never do.
    expect(body).toContain('Code: BOGOPIZZA');
    expect(body).toContain(PROD_URL);
    expect(body).toContain(STOP_NOTICE);
  });

  it('drops the offer description first when the link is a preview one', () => {
    // A preview deployment's offer URL is ~17 septets longer than production's,
    // which with the promo code is enough to cost the description.
    const { body } = reminderSms({ ...base, offerUrl: PREVIEW_URL });
    expect(segments(body)).toBe(1);
    expect(body).toContain('still waiting');
    expect(body).not.toContain('free starter');
  });

  it('drops the nudge itself before it pays for a second segment', () => {
    // The last thing to go, because it is what makes this a reminder rather
    // than a second welcome text — but it does go.
    const { body } = reminderSms({
      ...base,
      restaurantName: LONG_NAME,
      promoCode: 'LONGWEEKEND-2026',
      offerUrl: PREVIEW_URL
    });
    expect(segments(body)).toBe(1);
    expect(body).toContain(PREVIEW_URL);
    expect(body).toContain(STOP_NOTICE);
    expect(body).not.toContain('still waiting');
  });
});

describe('reviewRequestSms', () => {
  const base = {
    restaurantName: 'Testaurant',
    reviewUrl: `https://customersfly.com/review/${'a'.repeat(32)}`
  };

  it('fits one segment and asks for the review', () => {
    const { body } = reviewRequestSms(base);
    expect(segments(body)).toBe(1);
    expect(body).toContain('review');
    expect(body).toContain(base.reviewUrl);
    expect(body).toContain(STOP_NOTICE);
  });

  it('fits with a long restaurant name and a preview-length link', () => {
    const { body } = reviewRequestSms({
      restaurantName: LONG_NAME,
      reviewUrl: `https://pr-142-customersfly-com.pages.dev/review/${'a'.repeat(32)}`
    });
    expect(segments(body)).toBe(1);
    expect(body).toContain(STOP_NOTICE);
  });
});

describe('birthdaySms', () => {
  const base = {
    restaurantName: 'Testaurant',
    name: 'Nadia',
    offerDescription: 'A free dessert to celebrate your birthday',
    promoCode: 'BDAYTREAT',
    offerUrl: PROD_URL
  };

  it('fits one segment and greets the guest by name', () => {
    const { body } = birthdaySms(base);
    expect(segments(body)).toBe(1);
    expect(body).toContain('Happy birthday, Nadia!');
    expect(body).toContain('Code: BDAYTREAT');
    expect(body).toContain(STOP_NOTICE);
  });

  it('gives up the name before it gives up a segment', () => {
    // A birthday wish without the name beats one billed twice.
    const { body } = birthdaySms({
      ...base,
      restaurantName: LONG_NAME,
      promoCode: 'LONGWEEKEND-2026',
      offerUrl: PREVIEW_URL
    });
    expect(segments(body)).toBe(1);
    expect(body).toContain('Happy birthday!');
    expect(body).not.toContain('Nadia');
  });

  it('carries the default birthday offer whole, not clamped mid-sentence', () => {
    // `BIRTHDAY_OFFER_DEFAULT` is what an untouched campaign actually sends
    // (decisions.md §45), so it is the one offer text whose length is ours
    // rather than the restaurant's. A default trimmed to "Get 20% off your…"
    // would be a message we wrote and never read.
    const { body } = birthdaySms({
      ...base,
      offerDescription: BIRTHDAY_OFFER_DEFAULT,
      promoCode: null
    });
    expect(segments(body)).toBe(1);
    expect(body).toContain(BIRTHDAY_OFFER_DEFAULT);
  });

  it('emits only GSM-7, so one message stays one message', () => {
    const { body } = birthdaySms({
      ...base,
      restaurantName: 'Café Zoë — “Tiramisù”',
      name: 'Zoë',
      offerDescription: 'A free tiramisù — on us! 🎂'
    });
    expect(segments(body)).toBe(1);
  });
});
