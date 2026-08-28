import { describe, expect, it } from 'vitest';
import { segments, septets, SMS_LIMIT, STOP_NOTICE } from '$lib/sms';
import { welcomeOfferSms } from './welcome-offer';

const base = {
  restaurantName: 'Testaurant',
  offerDescription: 'A free starter on your next visit',
  promoCode: 'BOGOPIZZA',
  offerUrl: 'https://customersfly.com/go/abcdefghijklmnopqrstuvwxyz012345'
};

describe('welcomeOfferSms', () => {
  it('fits a single segment, because every extra one is billed', () => {
    const { body } = welcomeOfferSms(base);
    expect(septets(body)).toBeLessThanOrEqual(SMS_LIMIT);
    expect(segments(body)).toBe(1);
  });

  it('always carries the code, the link and the STOP notice', () => {
    // These three are the message. Everything else is trimmable filler.
    const { body } = welcomeOfferSms(base);
    expect(body).toContain('Code: BOGOPIZZA');
    expect(body).toContain(base.offerUrl);
    expect(body).toContain(STOP_NOTICE);
  });

  it('carries the link alone when the campaign has no promo code', () => {
    const { body } = welcomeOfferSms({ ...base, promoCode: null });
    expect(body).not.toContain('Code:');
    expect(body).toContain(base.offerUrl);
    expect(body).toContain(STOP_NOTICE);
  });

  it('still fits when the restaurant name is long enough to crowd it out', () => {
    const { body } = welcomeOfferSms({
      ...base,
      restaurantName: 'The Extraordinarily Long Restaurant Name Company Limited'
    });
    expect(septets(body)).toBeLessThanOrEqual(SMS_LIMIT);
    expect(body).toContain('BOGOPIZZA');
    expect(body).toContain(STOP_NOTICE);
  });

  it('still fits when the offer description is long', () => {
    const { body } = welcomeOfferSms({
      ...base,
      offerDescription:
        'A completely free three course dinner for two people including a bottle of wine and dessert'
    });
    expect(septets(body)).toBeLessThanOrEqual(SMS_LIMIT);
    expect(body).toContain(base.offerUrl);
  });

  it('gives up the "VIP" flourish before it gives up the offer', () => {
    const short = welcomeOfferSms(base);
    expect(short.body).toContain('VIP');

    const long = welcomeOfferSms({
      ...base,
      restaurantName: 'The Extraordinarily Long Restaurant Name Company Limited'
    });
    expect(septets(long.body)).toBeLessThanOrEqual(SMS_LIMIT);
  });

  it('emits only GSM-7 characters, so one message stays one message', () => {
    // A single non-GSM character silently switches the whole SMS to UCS-2 and
    // halves the budget, which is how a one-segment message becomes three.
    const { body } = welcomeOfferSms({
      ...base,
      restaurantName: 'Café Zoë — “Tiramisù”',
      offerDescription: 'A free tiramisù — on us!'
    });
    expect(segments(body)).toBe(1);
    expect(septets(body)).toBeLessThanOrEqual(SMS_LIMIT);
  });
});
